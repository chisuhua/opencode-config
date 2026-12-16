/**
 * model-fallback **插件接线层**测试（`plugins/model-fallback.ts`）。
 *
 * ## 为什么需要一个接线层测试
 *
 * `tests/model-fallback-core.test.ts` 覆盖的是**纯逻辑**（组链 / 选段 / 分类 / 冷却）。
 * 接线层（插件 `setup` + `retry` 钩子 + `switchModel` 调用）**此前零覆盖** ⇒ 而接线层的坏法
 * 恰恰是「**静默失效型**」：
 *
 * - `setup()` 里引用一个**未定义变量** ⇒ 宿主加载插件时抛错 ⇒ **整个降级机制消失**
 *   （且只在插件加载日志里留一行，仓内单测**全绿**）；
 * - `retry` 钩子把段信息传错 ⇒ 降级落到错误的候选（同样全绿）。
 *
 * ⚠ **真实事故（2026-12-15）**：`setup()` 的加载日志行仍引用已被解构掉的 `candidates`
 *   ⇒ `Object.keys(undefined)` 抛错 ⇒ **插件加载失败 ⇒ 降级全失** ⇒
 *   撞额度墙的会话直接死（e2e 巡检的 `test_class_scope_runtime` CS-6 因此失败）。
 *   ⇒ 本文件就是为拦住这一类而存在。
 *
 * ## 配置注入缝
 *
 * 插件按 `MODEL_FALLBACK_CONFIG` 环境变量读配置文件（`plugins/model-fallback.ts` 的
 * `configPath()`）⇒ 测试用它指向 fixture，**不读用户真实配置**。
 * ⚠ 插件的日志落盘路径**没有注入缝**（写死 `~/.local/share/opencode/model-fallback.log`）
 *   ⇒ 本文件会在该日志里留几行（可接受：与 `tests/role-gate-plugin.test.ts` 同款取舍）。
 */
import { afterAll, describe, expect, mock, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { readHandoffMaterial, writeFreePhaseMarker } from "../lib/handoff.ts"
import { acquireLease } from "../lib/role-lease.ts"

// 宿主的 `@opencode/plugin` 是内建模块（本地装不上）⇒ 恒等替身；被测文件一字未改。
mock.module("@opencode/plugin", () => ({ Plugin: { define: (x: any) => x } }))

const PLUGIN_PATH = path.resolve(import.meta.dir, "..", "plugins", "model-fallback.ts")

const DIRS: string[] = []

afterAll(() => {
  for (const d of DIRS) rmSync(d, { recursive: true, force: true })
})

interface Hooks {
  retry?: (event: any) => Promise<void>
  prompt?: (event: any) => Promise<void> | void
}

/**
 * 假 ctx：只实现插件用到的三个面（`session.hook` / `session.switchModel` / `session.synthetic`）。
 * `switchModel` 记录调用序列，供断言「切到了哪个候选」。
 */
function makeCtx() {
  const hooks: Hooks = {}
  const switches: Array<{ sessionID: string; model: { providerID: string; id: string } }> = []
  const ctx = {
    session: {
      hook: async (name: string, fn: any) => {
        ;(hooks as any)[name] = fn
      },
      switchModel: async (input: any) => {
        switches.push({ sessionID: input.sessionID, model: input.model })
      },
      synthetic: async () => {},
    },
  }
  return { ctx, hooks, switches }
}

/** 写一份 fixture 配置：free 段 + 付费段各一个候选（agent = build）。 */
function writeFixtureConfig(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "mf-plugin-"))
  DIRS.push(dir)
  const file = path.join(dir, "model-fallback.json")
  writeFileSync(
    file,
    JSON.stringify({
      chains: { build: [{ providerID: "paid-provider", id: "paid-model" }] },
      free: { build: [{ providerID: "free-provider", id: "free-model" }] },
      policy: { maxSameModelRetries: 2, maxRateLimitWaits: 0, cooldownMs: 1000 },
      notify: "log",
    }),
  )
  return file
}

async function setupWithFixture() {
  const prev = process.env.MODEL_FALLBACK_CONFIG
  process.env.MODEL_FALLBACK_CONFIG = writeFixtureConfig()
  const { ctx, hooks, switches } = makeCtx()
  // ⚠ **动态导入**：宿主内建模块 `@opencode/plugin` 本地装不上 ⇒ 用 mock.module 替身
  //   （静态 import 会在 mock 生效前就解析失败 ⇒ 报 "Cannot find module"）
  const mod = await import(PLUGIN_PATH)
  try {
    await mod.default.setup(ctx as any)
  } finally {
    if (prev === undefined) delete process.env.MODEL_FALLBACK_CONFIG
    else process.env.MODEL_FALLBACK_CONFIG = prev
  }
  return { hooks, switches }
}

describe("model-fallback 插件接线层", () => {
  test("setup() 不抛错（接线层的未定义引用会让宿主加载插件失败 ⇒ 降级全失且仓内单测全绿）", async () => {
    const { hooks } = await setupWithFixture()
    expect(typeof hooks.retry, "retry 钩子未注册").toBe("function")
    expect(typeof hooks.prompt, "prompt 钩子未注册").toBe("function")
  })

  test("硬不可用（403）⇒ 切到 free 段的候选（而不是付费段）", async () => {
    const { hooks, switches } = await setupWithFixture()
    await hooks.retry!({
      sessionID: "ses_test0000000000000000",
      agent: "build",
      model: { providerID: "current-provider", id: "current-model" },
      error: { type: "error", message: "forbidden", status: 403 },
    })
    expect(switches.length, "没有发生模型切换").toBe(1)
    expect(switches[0]!.model.providerID).toBe("free-provider")
    expect(switches[0]!.model.id).toBe("free-model")
  })

  test("瞬时错误（500）⇒ 原地退避重试；退避用尽后切**付费段**（跳过 free 段，不误切弱模型）", async () => {
    const { hooks, switches } = await setupWithFixture()
    const event = {
      sessionID: "ses_test0000000000000001",
      agent: "build",
      model: { providerID: "current-provider", id: "current-model" },
      error: { type: "error", message: "internal server error", status: 500 },
    }
    // 前两次：原地退避（不切模型）
    await hooks.retry!({ ...event })
    expect(switches.length, "瞬时错误第一轮不该切模型").toBe(0)
    await hooks.retry!({ ...event })
    expect(switches.length, "瞬时错误第二轮仍不该切模型").toBe(0)
    // 第三次：退避用尽 ⇒ 换链 ⇒ **跳过 free 段** ⇒ 落付费段
    await hooks.retry!({ ...event })
    expect(switches.length, "退避用尽后应换链").toBe(1)
    expect(switches[0]!.model.providerID, "瞬时错误不得落 free 段").toBe("paid-provider")
  })

  test("只配 free 段的 agent 也有候选（chains ∪ free 任一非空 ⇒ 不被 early return 跳过）", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "mf-plugin-"))
    DIRS.push(dir)
    const file = path.join(dir, "model-fallback.json")
    writeFileSync(
      file,
      JSON.stringify({
        chains: {},
        free: { explore: [{ providerID: "free-provider", id: "explore-free" }] },
        policy: { maxSameModelRetries: 0, maxRateLimitWaits: 0, cooldownMs: 1000 },
        notify: "log",
      }),
    )
    const prev = process.env.MODEL_FALLBACK_CONFIG
    process.env.MODEL_FALLBACK_CONFIG = file
    const { ctx, hooks, switches } = makeCtx()
    const mod = await import(PLUGIN_PATH)
    try {
      await mod.default.setup(ctx as any)
    } finally {
      if (prev === undefined) delete process.env.MODEL_FALLBACK_CONFIG
      else process.env.MODEL_FALLBACK_CONFIG = prev
    }
    await hooks.retry!({
      sessionID: "ses_test0000000000000002",
      agent: "explore",
      model: { providerID: "current-provider", id: "current-model" },
      error: { type: "error", message: "forbidden", status: 403 },
    })
    expect(switches.length, "只配 free 段的 agent 被 early return 跳过了").toBe(1)
    expect(switches[0]!.model.id).toBe("explore-free")
  })
})

// ── handoff 接线（T9 / T10）────────────────────────────────────────────────

const NEW_SID = "ses_new_handoff_plugin_1"

function makeHandoffRepo(sid: string, opts: { lease?: boolean; role?: string | null } = {}): string {
  const dir = mkdtempSync(path.join(tmpdir(), "mf-handoff-repo-"))
  DIRS.push(dir)
  const state = path.join(dir, ".rddf", "state")
  mkdirSync(state, { recursive: true })
  const role = opts.role === undefined ? "builder" : opts.role
  writeFileSync(
    path.join(state, "role.json"),
    JSON.stringify(
      role === null
        ? { current_role: "general", session_id: "ses_other_mirror", history: [], auto_switch_window: null, sessions: {} }
        : {
            current_role: role,
            session_id: sid,
            history: [],
            auto_switch_window: null,
            sessions: {
              [sid]: { current_role: role, auto_switch_window: null, auto_answer: null },
            },
          },
    ),
  )
  // role=null 是「无分区 / 无镜像 ⇒ resolveRole 落 default→general」的模拟；
  // 显式 lease:true 时给该会话占一条 active general 租约（role-gate 放行后的真实形态）。
  if (opts.lease !== false && (role !== null || opts.lease === true)) {
    const leaseRole = role ?? "general"
    const r = acquireLease({ stateRoot: dir, workRoot: dir, role: leaseRole as any, sessionID: sid, kind: "main" })
    if (!r.ok) throw new Error(`seed lease 失败: ${r.reason}`)
  }
  return dir
}

function writeHandoffConfig(opts: { enabled?: boolean; freezeTimeoutMs?: number; tag?: string } = {}): string {
  const dir = mkdtempSync(path.join(tmpdir(), "mf-hcfg-"))
  DIRS.push(dir)
  const file = path.join(dir, "model-fallback.json")
  const t = opts.tag ?? ""
  writeFileSync(
    file,
    JSON.stringify({
      chains: { build: [{ providerID: `paid-provider${t}`, id: `paid-model${t}` }] },
      free: { build: [{ providerID: `free-provider${t}`, id: `free-model${t}` }] },
      policy: { maxSameModelRetries: 2, maxRateLimitWaits: 0, cooldownMs: 1000 },
      notify: "log",
      handoff: {
        enabled: opts.enabled ?? true,
        confirmTimeoutMs: 50,
        freezeTimeoutMs: opts.freezeTimeoutMs ?? 600_000,
      },
    }),
  )
  return file
}

function makeHandoffCtx(repo: string, agent = "build", tag = "") {
  const hooks: Record<string, any> = {}
  const tools: any[] = []
  const switches: any[] = []
  const created: any[] = []
  const prompts: any[] = []
  const interrupts: any[] = []
  const synthetics: any[] = []
  // 会话当前模型（近似宿主持久化字段 session.model；switchModel 会更新它）
  const sessionModels = new Map<string, { providerID: string; id: string }>()
  const sessionModel = (sid: string) =>
    sessionModels.get(sid) ?? { providerID: `free-provider${tag}`, id: `free-model${tag}` }
  const ctx = {
    session: {
      hook: async (name: string, fn: any) => {
        hooks[name] = fn
      },
      get: async ({ sessionID }: any) => ({
        id: sessionID,
        agent,
        model: sessionModel(sessionID),
        location: { directory: repo },
        permissions: undefined,
        parentID: null,
      }),
      switchModel: async (input: any) => {
        switches.push(input)
        sessionModels.set(input.sessionID, input.model)
      },
      synthetic: async (input: any) => {
        synthetics.push(input)
      },
      create: async (input: any) => {
        const s = { id: NEW_SID, agent: input.agent, location: input.location, permissions: input.permissions, parentID: null }
        created.push(s)
        return s
      },
      prompt: async (input: any) => {
        prompts.push(input)
      },
      context: async () => [{ type: "assistant", content: [] }],
      interrupt: async (input: any) => {
        interrupts.push(input)
      },
    },
    tool: {
      transform: async (fn: any) => {
        fn({ add: (t: any) => tools.push(t) })
      },
    },
    vcs: { status: async () => [{ path: "src/a.ts", status: "modified" }] },
  }
  return { ctx, hooks, tools, switches, created, prompts, interrupts, synthetics }
}

async function setupHandoff(opts: {
  sid: string
  agent?: string
  enabled?: boolean
  lease?: boolean
  freezeTimeoutMs?: number
  role?: string | null
  tag?: string
}) {
  const repo = makeHandoffRepo(opts.sid, { lease: opts.lease, role: opts.role })
  const cfg = writeHandoffConfig({
    enabled: opts.enabled,
    freezeTimeoutMs: opts.freezeTimeoutMs,
    tag: opts.tag,
  })
  const prev = process.env.MODEL_FALLBACK_CONFIG
  process.env.MODEL_FALLBACK_CONFIG = cfg
  const h = makeHandoffCtx(repo, opts.agent ?? "build", opts.tag ?? "")
  const mod = await import(PLUGIN_PATH)
  try {
    await mod.default.setup(h.ctx as any)
  } finally {
    if (prev === undefined) delete process.env.MODEL_FALLBACK_CONFIG
    else process.env.MODEL_FALLBACK_CONFIG = prev
  }
  const t = opts.tag ?? ""
  return {
    repo,
    ...h,
    freeModel: { providerID: `free-provider${t}`, id: `free-model${t}` },
    paidModel: { providerID: `paid-provider${t}`, id: `paid-model${t}` },
  }
}

const hardFailEvent = (sid: string, agent = "build") => ({
  sessionID: sid,
  agent,
  model: { providerID: "current-provider", id: "current-model" },
  error: { type: "error", message: "forbidden", status: 403 },
})

describe("handoff 接线（T9 / T10）", () => {
  test("预检不过（handoff.enabled=false）⇒ 不冻结（不写收尾态）、不建新会话", async () => {
    const sid = "ses_hp_disabled_0001"
    const { repo, hooks, switches, created, synthetics } = await setupHandoff({ sid, enabled: false })
    await hooks.retry!(hardFailEvent(sid))
    expect(switches.length).toBe(1)
    expect(switches[0]!.model.providerID).toBe("free-provider")
    expect(existsSync(path.join(repo, ".rddf", "state", "free-phase", `${sid}.json`))).toBe(false)
    expect(created).toEqual([])
    expect(synthetics).toEqual([])
  })

  test("预检不过（租约不在本会话）⇒ 不冻结", async () => {
    const sid = "ses_hp_nolease_0002"
    const { repo, hooks, switches, created } = await setupHandoff({ sid, lease: false })
    await hooks.retry!(hardFailEvent(sid))
    expect(switches.length).toBe(1)
    expect(existsSync(path.join(repo, ".rddf", "state", "free-phase", `${sid}.json`))).toBe(false)
    expect(created).toEqual([])
  })

  test("预检全过 ⇒ 写收尾态 + 注入一次收尾指令（尚未建新会话）", async () => {
    const sid = "ses_hp_freeze_0003"
    const { repo, hooks, synthetics, created } = await setupHandoff({ sid })
    await hooks.retry!(hardFailEvent(sid))
    expect(existsSync(path.join(repo, ".rddf", "state", "free-phase", `${sid}.json`))).toBe(true)
    expect(synthetics.length).toBe(1)
    expect(synthetics[0].text).toContain("handoff_dispatch")
    expect(created).toEqual([])
  })

  test("idle 钩子：无收尾态的会话不交接（探针 P1：idle 对每个会话都触发）", async () => {
    const sid = "ses_hp_idle_no_0004"
    const { hooks, created } = await setupHandoff({ sid })
    await hooks["experimental.idle"]({ sessionID: sid })
    expect(created).toEqual([])
  })

  test("idle 兜底：收尾态会话 ⇒ 建新会话 + 切付费候选 + 墓碑 + 删收尾态 + 停旧会话", async () => {
    const sid = "ses_hp_idle_yes_0005"
    const { repo, hooks, switches, created, prompts, interrupts } = await setupHandoff({ sid })
    writeFreePhaseMarker(repo, sid, "free-provider/free-model")
    await hooks["experimental.idle"]({ sessionID: sid })
    expect(created.length).toBe(1)
    expect(switches.some((s) => s.sessionID === NEW_SID && s.model.providerID === "paid-provider" && s.model.id === "paid-model")).toBe(true)
    expect(prompts.some((p) => p.sessionID === NEW_SID)).toBe(true)
    expect(interrupts.some((i) => i.sessionID === sid)).toBe(true)
    expect(existsSync(path.join(repo, ".rddf", "state", "handoff-tombstone", `${sid}.json`))).toBe(true)
    expect(existsSync(path.join(repo, ".rddf", "state", "free-phase", `${sid}.json`))).toBe(false)
    const material = readHandoffMaterial(repo, sid)
    expect(material?.to_session).toBe(NEW_SID)
    expect(material?.handoff_depth).toBe(1)
    expect(material?.governance_tasks).toEqual([])
    expect(material?.git.status.length).toBeGreaterThan(0)
  })

  test("冻结超时 ⇒ 删除收尾态、不交接", async () => {
    const sid = "ses_hp_timeout_0006"
    const { repo, hooks, created } = await setupHandoff({ sid, freezeTimeoutMs: 5 })
    const dir = path.join(repo, ".rddf", "state", "free-phase")
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      path.join(dir, `${sid}.json`),
      JSON.stringify({
        schema: "free-phase-v1",
        sid,
        since: new Date(Date.now() - 60_000).toISOString(),
        model: "free-provider/free-model",
      }),
    )
    await hooks["experimental.idle"]({ sessionID: sid })
    expect(existsSync(path.join(dir, `${sid}.json`))).toBe(false)
    expect(created).toEqual([])
  })

  test("handoff_dispatch 工具已注册；非收尾态拒绝；收尾态交接并落语义字段", async () => {
    const sid = "ses_hp_tool_0007"
    const { repo, hooks, tools, switches, created } = await setupHandoff({ sid })
    const tool = tools.find((t) => t.name === "handoff_dispatch")
    expect(tool, "handoff_dispatch 未注册").toBeTruthy()

    const rejected = await tool.execute({ summary: "x" }, { sessionID: sid })
    expect(JSON.parse(rejected.content).ok).toBe(false)
    expect(created).toEqual([])

    await hooks.retry!(hardFailEvent(sid))
    writeFreePhaseMarker(repo, sid, "free-provider/free-model")
    const res = await tool.execute(
      { summary: "进展 A；下一步 B", tasks: ["T1"], governance_tasks: ["改 ADR"] },
      { sessionID: sid },
    )
    const parsed = JSON.parse(res.content)
    expect(parsed.ok).toBe(true)
    const material = readHandoffMaterial(repo, sid)!
    expect(material.summary).toBe("进展 A；下一步 B")
    expect(material.tasks).toEqual(["T1"])
    expect(material.governance_tasks).toEqual(["改 ADR"])
    expect(switches.some((s) => s.sessionID === NEW_SID && s.model.id === "paid-model")).toBe(true)
  })

  test("角色继承（AC3）：旧角色读不到 / no-role ⇒ 不冻结；general ⇒ 照常冻结", async () => {
    for (const [sid, role] of [
      ["ses_hp_norole_0008", null],
      ["ses_hp_no_role_0009", "no-role"],
    ] as const) {
      const { repo, hooks, switches, created } = await setupHandoff({ sid, role })
      await hooks.retry!(hardFailEvent(sid))
      expect(switches.length, `${sid} 应仍切 free`).toBe(1)
      expect(existsSync(path.join(repo, ".rddf", "state", "free-phase", `${sid}.json`)), `${sid} 不得冻结`).toBe(false)
      expect(created).toEqual([])
    }
    const sid = "ses_hp_general_0010"
    const { repo, hooks, synthetics } = await setupHandoff({ sid, role: "general" })
    await hooks.retry!(hardFailEvent(sid))
    expect(existsSync(path.join(repo, ".rddf", "state", "free-phase", `${sid}.json`))).toBe(true)
    expect(synthetics.length).toBe(1)
  })

  test("终态 ②：收尾态会话预检复检不过（租约不在本会话）⇒ idle 兜底删除收尾态、不建新会话", async () => {
    const sid = "ses_hp_idle_precheck_0012"
    const { repo, hooks, created } = await setupHandoff({ sid, lease: false })
    writeFreePhaseMarker(repo, sid, "free-provider/free-model")
    const marker = path.join(repo, ".rddf", "state", "free-phase", `${sid}.json`)
    await hooks["experimental.idle"]({ sessionID: sid })
    expect(existsSync(marker)).toBe(false)
    expect(created).toEqual([])
  })

  test("终态 ④：会话离开 free 段（switch 到 paid）⇒ 删除收尾态标记", async () => {
    const sid = "ses_hp_leave_0011"
    const { repo, hooks, switches } = await setupHandoff({ sid })
    writeFreePhaseMarker(repo, sid, "free-provider/free-model")
    const marker = path.join(repo, ".rddf", "state", "free-phase", `${sid}.json`)
    expect(existsSync(marker)).toBe(true)
    await hooks.retry!({
      sessionID: sid,
      agent: "build",
      model: { providerID: "free-provider", id: "free-model" },
      error: { type: "error", message: "forbidden", status: 403 },
    })
    expect(switches.some((s) => s.model.providerID === "paid-provider" && s.model.id === "paid-model")).toBe(true)
    expect(existsSync(marker)).toBe(false)
  })

  test("真实 429 + 中文用量上限 + 无分区 default→general 主会话（持 general 租约）⇒ 落 free 且冻结", async () => {
    const sid = "ses_hp_default_general_0013"
    const { repo, hooks, switches, synthetics, freeModel } = await setupHandoff({ sid, role: null, lease: true, tag: "-q1" })
    await hooks.retry!({
      sessionID: sid,
      agent: "build",
      model: { providerID: "current-provider", id: "current-model" },
      error: {
        type: "provider.rate-limit",
        status: 429,
        message:
          "当前已达到 Token Plan 用量上限。为避免调用中断，请升级 Token Plan 套餐，或购买积分补充用量并开启积分自动消耗。",
      },
    })
    expect(switches.length).toBe(1)
    expect(switches[0]!.model).toEqual(freeModel)
    expect(existsSync(path.join(repo, ".rddf", "state", "free-phase", `${sid}.json`))).toBe(true)
    expect(synthetics.length).toBe(1)
  })

  test("收尾态下手动 /model 切回付费 ⇒ idle 不交接、不写墓碑、删除标记", async () => {
    const sid = "ses_hp_manual_paid_0014"
    const { repo, hooks, ctx, created, interrupts, paidModel } = await setupHandoff({ sid, tag: "-m1" })
    await hooks.retry!(hardFailEvent(sid))
    const marker = path.join(repo, ".rddf", "state", "free-phase", `${sid}.json`)
    expect(existsSync(marker)).toBe(true)
    // 模拟用户手动 /model 切回付费模型（不经过插件的降级切换路径）
    await ctx.session.switchModel({ sessionID: sid, model: paidModel })
    await hooks["experimental.idle"]({ sessionID: sid })
    expect(created).toEqual([])
    expect(interrupts).toEqual([])
    expect(existsSync(path.join(repo, ".rddf", "state", "handoff-tombstone", `${sid}.json`))).toBe(false)
    expect(existsSync(marker)).toBe(false)
  })
})
