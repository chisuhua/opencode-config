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
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import path from "node:path"
import { readHandoffMaterial, writeFreePhaseMarker } from "../lib/handoff.ts"
import { acquireLease, checkLeaseForWrite } from "../lib/role-lease.ts"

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
function makeCtx(opts: { failSwitchFor?: Set<string> } = {}) {
  const hooks: Hooks = {}
  const switches: Array<{ sessionID: string; model: { providerID: string; id: string } }> = []
  const ctx = {
    session: {
      hook: async (name: string, fn: any) => {
        ;(hooks as any)[name] = fn
      },
      switchModel: async (input: any) => {
        switches.push({ sessionID: input.sessionID, model: input.model })
        const key = `${input.model.providerID}/${input.model.id}`
        if (opts.failSwitchFor?.has(key)) throw new Error("switch rejected (fixture)")
      },
      synthetic: async () => {},
    },
  }
  return { ctx, hooks, switches }
}

interface FixtureOpts {
  free?: Array<{ providerID: string; id: string }>
  chains?: Record<string, Array<{ providerID: string; id: string }>>
  policy?: { cooldownMs?: number }
}

/** 写一份 fixture 配置：free 全局队列 + 付费段（agent = build）；队列文件路径同样隔离到临时目录。 */
function writeFixtureConfig(opts: FixtureOpts = {}): { config: string; queue: string } {
  const dir = mkdtempSync(path.join(tmpdir(), "mf-plugin-"))
  DIRS.push(dir)
  const config = path.join(dir, "model-fallback.json")
  const queue = path.join(dir, "free-queue.json")
  writeFileSync(
    config,
    JSON.stringify({
      chains: opts.chains ?? { build: [{ providerID: "paid-provider", id: "paid-model" }] },
      free: opts.free ?? [{ providerID: "free-provider", id: "free-model" }],
      policy: { maxSameModelRetries: 2, maxRateLimitWaits: 0, cooldownMs: opts.policy?.cooldownMs ?? 1000 },
      notify: "log",
    }),
  )
  return { config, queue }
}

/** 用指定 config / queue 路径执行 setup（供多阶段 / 故障注入用例复用）。 */
async function setupAt(config: string, queue: string, opts: { failSwitchFor?: Set<string> } = {}) {
  const prevCfg = process.env.MODEL_FALLBACK_CONFIG
  const prevQueue = process.env.MODEL_FALLBACK_QUEUE
  process.env.MODEL_FALLBACK_CONFIG = config
  process.env.MODEL_FALLBACK_QUEUE = queue
  const { ctx, hooks, switches } = makeCtx(opts)
  // ⚠ **动态导入**：宿主内建模块 `@opencode/plugin` 本地装不上 ⇒ 用 mock.module 替身
  //   （静态 import 会在 mock 生效前就解析失败 ⇒ 报 "Cannot find module"）
  const mod = await import(PLUGIN_PATH)
  try {
    await mod.default.setup(ctx as any)
  } finally {
    if (prevCfg === undefined) delete process.env.MODEL_FALLBACK_CONFIG
    else process.env.MODEL_FALLBACK_CONFIG = prevCfg
    if (prevQueue === undefined) delete process.env.MODEL_FALLBACK_QUEUE
    else process.env.MODEL_FALLBACK_QUEUE = prevQueue
  }
  return { hooks, switches }
}

async function setupWithFixture(opts: FixtureOpts = {}, ctxOpts: { failSwitchFor?: Set<string> } = {}) {
  const { config, queue } = writeFixtureConfig(opts)
  const { hooks, switches } = await setupAt(config, queue, ctxOpts)
  return { hooks, switches, queue }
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
        free: [{ providerID: "free-provider", id: "explore-free" }],
        policy: { maxSameModelRetries: 0, maxRateLimitWaits: 0, cooldownMs: 1000 },
        notify: "log",
      }),
    )
    const prev = process.env.MODEL_FALLBACK_CONFIG
    const prevQueue = process.env.MODEL_FALLBACK_QUEUE
    process.env.MODEL_FALLBACK_CONFIG = file
    process.env.MODEL_FALLBACK_QUEUE = path.join(dir, "free-queue.json")
    const { ctx, hooks, switches } = makeCtx()
    const mod = await import(PLUGIN_PATH)
    try {
      await mod.default.setup(ctx as any)
    } finally {
      if (prev === undefined) delete process.env.MODEL_FALLBACK_CONFIG
      else process.env.MODEL_FALLBACK_CONFIG = prev
      if (prevQueue === undefined) delete process.env.MODEL_FALLBACK_QUEUE
      else process.env.MODEL_FALLBACK_QUEUE = prevQueue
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

describe("model-fallback 插件接线层 — 全局 free 队列轮转与持久化", () => {
  test("硬不可用：失败 free 模型移到队尾并原子写盘；后续失败继续轮转", async () => {
    const prefix = "rot-free"
    const { hooks, switches, queue } = await setupWithFixture({
      free: [
        { providerID: prefix, id: "f1" },
        { providerID: prefix, id: "f2" },
        { providerID: prefix, id: "f3" },
      ],
      chains: { build: [{ providerID: `${prefix}-paid`, id: "p1" }] },
    })
    const sid = "ses_rot0000000000000001"
    const hardFail = (model: { providerID: string; id: string }) => ({
      sessionID: sid,
      agent: "build",
      model,
      error: { type: "error", message: "forbidden", status: 403 },
    })
    // 1) 当前付费模型硬失败 ⇒ 落全局队列头部 f1（此时尚未轮转 ⇒ 队列文件未写）
    await hooks.retry!(hardFail({ providerID: `${prefix}-cur`, id: "cur" }))
    expect(switches.map((s) => s.model.id)).toEqual(["f1"])
    expect(existsSync(queue), "未发生轮转前不应写队列文件").toBe(false)

    // 2) f1 硬不可用 ⇒ f1 移到队尾，新头部 f2 被选中
    await hooks.retry!(hardFail({ providerID: prefix, id: "f1" }))
    expect(switches.map((s) => s.model.id)).toEqual(["f1", "f2"])
    const doc1 = JSON.parse(readFileSync(queue, "utf8"))
    expect(doc1.schema).toBe("model-fallback-free-queue-v1")
    expect(doc1.queue.map((m: any) => m.id)).toEqual(["f2", "f3", "f1"])

    // 3) f2 硬不可用 ⇒ f2 移到队尾，新头部 f3 被选中
    await hooks.retry!(hardFail({ providerID: prefix, id: "f2" }))
    expect(switches.map((s) => s.model.id)).toEqual(["f1", "f2", "f3"])
    const doc2 = JSON.parse(readFileSync(queue, "utf8"))
    expect(doc2.queue.map((m: any) => m.id)).toEqual(["f3", "f1", "f2"])
  })

  test("429 限流（rate-limited）不调整队列：继续按原链顺序推进", async () => {
    const prefix = "rot429"
    const { hooks, switches, queue } = await setupWithFixture({
      free: [
        { providerID: prefix, id: "f1" },
        { providerID: prefix, id: "f2" },
        { providerID: prefix, id: "f3" },
      ],
      chains: { build: [{ providerID: `${prefix}-paid`, id: "p1" }] },
    })
    const sid = "ses_rot429000000000000001"
    const ev = (model: { providerID: string; id: string }, error: any) => ({
      sessionID: sid,
      agent: "build",
      model,
      error,
    })
    await hooks.retry!(ev({ providerID: `${prefix}-cur`, id: "cur" }, { type: "error", message: "forbidden", status: 403 }))
    expect(switches.map((s) => s.model.id)).toEqual(["f1"])
    // f1 限流 ⇒ 不轮转，链上下一 free 候选 f2（若误轮转会去 f1 之后的 f3 或重建后顺序）
    await hooks.retry!(ev({ providerID: prefix, id: "f1" }, { type: "error", message: "rate limit exceeded", status: 429 }))
    expect(switches.map((s) => s.model.id)).toEqual(["f1", "f2"])
    // f2 限流：若队列被轮转过（f2→队尾）会落到 f1；未轮转 ⇒ 顺序推进到 f3
    await hooks.retry!(ev({ providerID: prefix, id: "f2" }, { type: "error", message: "rate limit exceeded", status: 429 }))
    expect(switches.map((s) => s.model.id)).toEqual(["f1", "f2", "f3"])
    expect(existsSync(queue), "429 限流不得调整队列或写盘").toBe(false)
  })

  test("真实配额文案 Free usage limit reached 归硬不可用：free 档内轮转队列并切到下一 free（不 give-up），日志带 session/class", async () => {
    const prefix = "quota429"
    const { hooks, switches, queue } = await setupWithFixture({
      free: [
        { providerID: prefix, id: "f1" },
        { providerID: prefix, id: "f2" },
        { providerID: prefix, id: "f3" },
      ],
      chains: { build: [{ providerID: `${prefix}-paid`, id: "p1" }] },
    })
    const sid = "ses_quota429_0001"
    const ev = (model: { providerID: string; id: string }, error: any) => ({
      sessionID: sid,
      agent: "build",
      model,
      error,
    })
    await hooks.retry!(ev({ providerID: `${prefix}-cur`, id: "cur" }, { type: "error", message: "forbidden", status: 403 }))
    expect(switches.map((s) => s.model.id)).toEqual(["f1"])
    // 真实日志文案（provider.quota/429）：修复前被判 rate-limited ⇒ free 段耗尽后 give-up（25 例），不轮转
    await hooks.retry!(
      ev(
        { providerID: prefix, id: "f1" },
        {
          type: "provider.quota",
          status: 429,
          message:
            "Free usage limit reached. This workspace has OpenCode Go: switch to an OpenCode Go model to keep going (in OpenCode, /connect).",
        },
      ),
    )
    expect(switches.map((s) => s.model.id)).toEqual(["f1", "f2"])
    expect(JSON.parse(readFileSync(queue, "utf8")).queue.map((m: any) => m.id)).toEqual(["f2", "f3", "f1"])

    // P1-1 日志字段：换链 / 轮转行带 session= 与 class=
    const logFile = path.join(homedir(), ".local", "share", "opencode", "model-fallback.log")
    const logLines = readFileSync(logFile, "utf8").split("\n")
    expect(
      logLines.find((l) =>
        l.includes(`build: ${prefix}/f1 -> ${prefix}/f2 [free]; session=${sid}; class=model-unavailable`),
      ),
    ).toBeTruthy()
    expect(
      logLines.find((l) =>
        l.includes(
          `free queue rotated: ${prefix}/f1 -> tail; before=${prefix}/f1; head=${prefix}/f2; session=${sid}; agent=build; class=model-unavailable`,
        ),
      ),
    ).toBeTruthy()
  })

  test("主模型是队列成员的 agent 遇 Free usage limit reached：落 free 候选而非付费段（真实日志 45 例）", async () => {
    const prefix = "quota429main"
    const { hooks, switches } = await setupWithFixture({
      free: [
        { providerID: prefix, id: "f1" },
        { providerID: prefix, id: "f2" },
      ],
      chains: { explore: [{ providerID: `${prefix}-paid`, id: "p1" }] },
    })
    // explore 的默认主模型是队列成员 f1：修复前被判 rate-limited + 链首 paid ⇒ 误跳付费 p1
    await hooks.retry!({
      sessionID: "ses_quota429main_0001",
      agent: "explore",
      model: { providerID: prefix, id: "f1" },
      error: {
        type: "provider.free-limit",
        status: 429,
        message:
          "Free usage limit reached. Connect a provider or subscribe to OpenCode Go to keep going, or switch models.",
      },
    })
    expect(switches.map((s) => s.model.id)).toEqual(["f2"])
  })

  test("跨 agent 共享同一全局队列：explore 轮转后 build 也从新头部开始", async () => {
    const prefix = "shared"
    const { hooks, switches } = await setupWithFixture({
      free: [
        { providerID: prefix, id: "f1" },
        { providerID: prefix, id: "f2" },
        { providerID: prefix, id: "f3" },
      ],
      chains: { build: [{ providerID: `${prefix}-paid`, id: "p1" }] },
    })
    const fail = (sessionID: string, agent: string, model: { providerID: string; id: string }) => ({
      sessionID,
      agent,
      model,
      error: { type: "error", message: "forbidden", status: 403 },
    })
    await hooks.retry!(fail("ses_shared_explore_0001", "explore", { providerID: `${prefix}-cur`, id: "cur" }))
    expect(switches.map((s) => s.model.id)).toEqual(["f1"])
    await hooks.retry!(fail("ses_shared_explore_0001", "explore", { providerID: prefix, id: "f1" }))
    expect(switches.map((s) => s.model.id)).toEqual(["f1", "f2"])
    // build（另一个会话 / 另一个 agent）读同一全局队列 ⇒ 从新头部 f2 开始
    await hooks.retry!(fail("ses_shared_build_0002", "build", { providerID: `${prefix}-cur`, id: "cur" }))
    expect(switches.map((s) => s.model.id)).toEqual(["f1", "f2", "f2"])
  })

  test("跨会话队列重排后，已在 free 档的会话遇 429 仍在 free 段换候选（不因重建链误落付费段）", async () => {
    const prefix = "tierkeep"
    const { hooks, switches } = await setupWithFixture({
      free: [
        { providerID: prefix, id: "f1" },
        { providerID: prefix, id: "f2" },
        { providerID: prefix, id: "f3" },
      ],
      chains: { build: [{ providerID: `${prefix}-paid`, id: "p1" }] },
    })
    const ev = (sessionID: string, model: { providerID: string; id: string }, error: any) => ({
      sessionID,
      agent: "build",
      model,
      error,
    })
    const s1 = "ses_tierkeep_s1_0001"
    const s2 = "ses_tierkeep_s2_0002"
    // S1 硬不可用 ⇒ 落 free 头部 f1
    await hooks.retry!(ev(s1, { providerID: `${prefix}-cur`, id: "cur" }, { type: "error", message: "forbidden", status: 403 }))
    expect(switches.map((s) => s.model.id)).toEqual(["f1"])
    // S2 在 f1 上硬不可用 ⇒ 全局队列轮转 [f2, f3, f1]
    await hooks.retry!(ev(s2, { providerID: prefix, id: "f1" }, { type: "error", message: "forbidden", status: 403 }))
    expect(switches.map((s) => s.model.id)).toEqual(["f1", "f2"])
    // S1 仍在 f1 上遇 429 ⇒ 队列签名变化触发重建链，但段归属须保持 free ⇒ 选 f2，不是付费 p1
    await hooks.retry!(ev(s1, { providerID: prefix, id: "f1" }, { type: "error", message: "rate limit exceeded", status: 429 }))
    expect(switches.at(-1)!.model.id, "重建链后 429 不得把 free 档会话导向付费段").toBe("f2")
  })

  test("轮转后 switchModel 失败：会话仍在原 free 模型上，下一次 429 仍按 free 段处理", async () => {
    const prefix = "swfail"
    const { hooks, switches } = await setupWithFixture(
      {
        free: [
          { providerID: prefix, id: "f1" },
          { providerID: prefix, id: "f2" },
          { providerID: prefix, id: "f3" },
        ],
        chains: { build: [{ providerID: `${prefix}-paid`, id: "p1" }] },
      },
      { failSwitchFor: new Set([`${prefix}/f2`]) },
    )
    const sid = "ses_swfail_s1_0001"
    const ev = (model: { providerID: string; id: string }, error: any) => ({
      sessionID: sid,
      agent: "build",
      model,
      error,
    })
    await hooks.retry!(ev({ providerID: `${prefix}-cur`, id: "cur" }, { type: "error", message: "forbidden", status: 403 }))
    expect(switches.map((s) => s.model.id)).toEqual(["f1"])
    // f1 硬不可用 ⇒ 轮转到队尾；目标 f2 的 switchModel 抛错 ⇒ 会话仍停在 f1
    await hooks.retry!(ev({ providerID: prefix, id: "f1" }, { type: "error", message: "forbidden", status: 403 }))
    expect(switches.at(-1)!.model.id).toBe("f2")
    // 仍在 f1 上遇 429：重建链后的 f1 仍属 free 段 ⇒ 目标仍是 free 候选 f2（不是付费 p1）
    await hooks.retry!(ev({ providerID: prefix, id: "f1" }, { type: "error", message: "rate limit exceeded", status: 429 }))
    expect(switches.at(-1)!.model.id).toBe("f2")
  })

  test("配置移除成员后 setup 回写规范化队列：重加成员按新增追加队尾（不复活历史位置）", async () => {
    const prefix = "normq"
    const { config, queue } = writeFixtureConfig({
      free: [
        { providerID: prefix, id: "f1" },
        { providerID: prefix, id: "f2" },
      ],
      chains: { build: [{ providerID: `${prefix}-paid`, id: "p1" }] },
    })
    writeFileSync(
      queue,
      JSON.stringify({
        schema: "model-fallback-free-queue-v1",
        queue: [
          { providerID: prefix, id: "f2" },
          { providerID: prefix, id: "f3" },
          { providerID: prefix, id: "f1" },
        ],
      }),
    )
    // 种子 [f1, f2]（已移除 f3）⇒ setup 应把磁盘队列规范化为 [f2, f1]（丢弃 f3）
    await setupAt(config, queue)
    expect(JSON.parse(readFileSync(queue, "utf8")).queue.map((m: any) => m.id)).toEqual(["f2", "f1"])
    // 重新把 f3 加回配置种子 ⇒ f3 按新增追加队尾（不是回到历史位置 f2 之后、f1 之前）
    writeFileSync(
      config,
      JSON.stringify({
        chains: { build: [{ providerID: `${prefix}-paid`, id: "p1" }] },
        free: [
          { providerID: prefix, id: "f1" },
          { providerID: prefix, id: "f2" },
          { providerID: prefix, id: "f3" },
        ],
        policy: { maxSameModelRetries: 2, maxRateLimitWaits: 0, cooldownMs: 1000 },
        notify: "log",
      }),
    )
    const { hooks, switches } = await setupAt(config, queue)
    const ev = (model: { providerID: string; id: string }, error: any) => ({
      sessionID: "ses_normq000000000001",
      agent: "build",
      model,
      error,
    })
    // f2 头部 → f2 硬失败轮转 ⇒ 下一头部应是 f1（若 f3 复活历史位置则会选 f3）
    await hooks.retry!(ev({ providerID: `${prefix}-cur`, id: "cur" }, { type: "error", message: "forbidden", status: 403 }))
    await hooks.retry!(ev({ providerID: prefix, id: "f2" }, { type: "error", message: "forbidden", status: 403 }))
    expect(switches.map((s) => s.model.id)).toEqual(["f2", "f1"])
  })

  test("队列写盘失败：内存队列保持轮转顺序（dirty），下一次重试不被旧磁盘/种子回滚", async () => {
    const prefix = "dirtyq"
    const { config, queue } = writeFixtureConfig({
      free: [
        { providerID: prefix, id: "f1" },
        { providerID: prefix, id: "f2" },
        { providerID: prefix, id: "f3" },
      ],
      chains: { build: [{ providerID: `${prefix}-paid`, id: "p1" }] },
      policy: { cooldownMs: 0 },
    })
    mkdirSync(queue, { recursive: true }) // 队列路径是目录 ⇒ 写盘/读盘失败 ⇒ 触发内存降级
    const { hooks, switches } = await setupAt(config, queue)
    const sid = "ses_dirtyq000000000001"
    const ev = (model: { providerID: string; id: string }, error: any) => ({
      sessionID: sid,
      agent: "build",
      model,
      error,
    })
    await hooks.retry!(ev({ providerID: `${prefix}-cur`, id: "cur" }, { type: "error", message: "forbidden", status: 403 }))
    expect(switches.map((s) => s.model.id)).toEqual(["f1"])
    // f1 硬不可用 ⇒ 写盘失败，内存轮转 [f2, f3, f1] ⇒ 选 f2
    await hooks.retry!(ev({ providerID: prefix, id: "f1" }, { type: "error", message: "forbidden", status: 403 }))
    expect(switches.map((s) => s.model.id)).toEqual(["f1", "f2"])
    // f2 遇 429：若内存队列被旧种子回滚，重建链会选 f1；保持 dirty 内存顺序则继续按 [f2,f3,f1] 选 f3
    await hooks.retry!(ev({ providerID: prefix, id: "f2" }, { type: "error", message: "rate limit exceeded", status: 429 }))
    expect(switches.map((s) => s.model.id)).toEqual(["f1", "f2", "f3"])
  })

  test("重启后从磁盘队列恢复顺序：新 setup 读取持久化队列（头部 f2）", async () => {
    const prefix = "rotpersist"
    const { config, queue } = writeFixtureConfig({
      free: [
        { providerID: prefix, id: "f1" },
        { providerID: prefix, id: "f2" },
        { providerID: prefix, id: "f3" },
      ],
      chains: { build: [{ providerID: `${prefix}-paid`, id: "p1" }] },
    })
    writeFileSync(
      queue,
      JSON.stringify({
        schema: "model-fallback-free-queue-v1",
        queue: [
          { providerID: prefix, id: "f2" },
          { providerID: prefix, id: "f3" },
          { providerID: prefix, id: "f1" },
        ],
      }),
    )
    const prevCfg = process.env.MODEL_FALLBACK_CONFIG
    const prevQueue = process.env.MODEL_FALLBACK_QUEUE
    process.env.MODEL_FALLBACK_CONFIG = config
    process.env.MODEL_FALLBACK_QUEUE = queue
    const { ctx, hooks, switches } = makeCtx()
    const mod = await import(PLUGIN_PATH)
    try {
      await mod.default.setup(ctx as any)
    } finally {
      if (prevCfg === undefined) delete process.env.MODEL_FALLBACK_CONFIG
      else process.env.MODEL_FALLBACK_CONFIG = prevCfg
      if (prevQueue === undefined) delete process.env.MODEL_FALLBACK_QUEUE
      else process.env.MODEL_FALLBACK_QUEUE = prevQueue
    }
    await hooks.retry!({
      sessionID: "ses_rotpersist000000000001",
      agent: "build",
      model: { providerID: `${prefix}-cur`, id: "cur" },
      error: { type: "error", message: "forbidden", status: 403 },
    })
    expect(switches.map((s) => s.model.id), "应从持久化队列头部 f2 开始").toEqual(["f2"])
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
      free: [{ providerID: `free-provider${t}`, id: `free-model${t}` }],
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
  const prevQueue = process.env.MODEL_FALLBACK_QUEUE
  process.env.MODEL_FALLBACK_CONFIG = cfg
  process.env.MODEL_FALLBACK_QUEUE = path.join(path.dirname(cfg), "free-queue.json")
  const h = makeHandoffCtx(repo, opts.agent ?? "build", opts.tag ?? "")
  const mod = await import(PLUGIN_PATH)
  try {
    await mod.default.setup(h.ctx as any)
  } finally {
    if (prev === undefined) delete process.env.MODEL_FALLBACK_CONFIG
    else process.env.MODEL_FALLBACK_CONFIG = prev
    if (prevQueue === undefined) delete process.env.MODEL_FALLBACK_QUEUE
    else process.env.MODEL_FALLBACK_QUEUE = prevQueue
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

// ── 手动接力工具（handoff_save / handoff_resume）────────────────────────────

describe("手动接力工具（handoff_save / handoff_resume）", () => {
  const TOOL_OLD = "ses_hp_manual_save_0020"
  const TOOL_NEW = "ses_hp_manual_resume_0020"

  test("handoff_save：写 manual 材料 + .md 简报；不动租约 / 无墓碑 / 不建会话；旧会话仍可写", async () => {
    const { repo, tools, created } = await setupHandoff({ sid: TOOL_OLD })
    const saveTool = tools.find((t) => t.name === "handoff_save")
    expect(saveTool, "handoff_save 未注册").toBeTruthy()

    const res = await saveTool.execute(
      { summary: "进展 A", tasks: ["T1"], governance_tasks: ["改 ADR"] },
      { sessionID: TOOL_OLD },
    )
    const parsed = JSON.parse(res.content)
    expect(parsed.ok).toBe(true)
    expect(parsed.outcome.status).toBe("saved")
    const m = readHandoffMaterial(repo, TOOL_OLD)!
    expect(m.origin).toBe("manual")
    expect(m.to_session).toBeNull()
    expect(m.handoff_depth).toBe(1)
    expect(m.role).toBe("builder")
    expect(m.summary).toBe("进展 A")
    expect(m.tasks).toEqual(["T1"])
    expect(m.governance_tasks).toEqual(["改 ADR"])
    expect(existsSync(path.join(repo, ".rddf", "state", "handoff", `${TOOL_OLD}.md`))).toBe(true)
    expect(existsSync(path.join(repo, ".rddf", "state", "handoff-tombstone", `${TOOL_OLD}.json`))).toBe(false)
    expect(existsSync(path.join(repo, ".rddf", "state", "free-phase", `${TOOL_OLD}.json`))).toBe(false)
    expect(created).toEqual([])
    // 租约仍归旧会话（旧会话照常可写）
    expect(
      checkLeaseForWrite({ stateRoot: repo, workRoot: repo, role: "builder", sessionID: TOOL_OLD }).ok,
    ).toBe(true)
  })

  test("pending manual 材料存在 ⇒ 进入 free 档不冻结、不注入收尾指令；idle 不派发（自动路径让位）", async () => {
    const sid = "ses_hp_manual_yield_0021"
    // 独立 tag：模型级冷却是**进程级**的（前序用例用过的同名模型可能仍在冷却）
    const { repo, tools, hooks, synthetics, created, switches } = await setupHandoff({ sid, tag: "-y2" })
    const saveTool = tools.find((t) => t.name === "handoff_save")
    await saveTool.execute({ summary: "s" }, { sessionID: sid })

    await hooks.retry!(hardFailEvent(sid))
    expect(switches.length).toBe(1)
    expect(switches[0]!.model.providerID).toBe("free-provider-y2")
    expect(existsSync(path.join(repo, ".rddf", "state", "free-phase", `${sid}.json`))).toBe(false)
    expect(synthetics).toEqual([])

    await hooks["experimental.idle"]({ sessionID: sid })
    expect(created).toEqual([])
    expect(existsSync(path.join(repo, ".rddf", "state", "handoff-tombstone", `${sid}.json`))).toBe(false)
    // 自动交接没有覆盖手动材料
    expect(readHandoffMaterial(repo, sid)!.origin).toBe("manual")
  })

  test("handoff_resume：新会话接管（角色继承 + 租约改指 + 墓碑 + 材料回填）并返回 material", async () => {
    const sid = "ses_hp_manual_resume_0022"
    const newSid = "ses_hp_manual_resume_new_0022"
    const { repo, tools } = await setupHandoff({ sid, tag: "-r2" })
    const saveTool = tools.find((t) => t.name === "handoff_save")
    const resumeTool = tools.find((t) => t.name === "handoff_resume")
    expect(resumeTool, "handoff_resume 未注册").toBeTruthy()
    await saveTool.execute({ summary: "进展 B", tasks: ["T1", "T2"], governance_tasks: ["改 ADR"] }, { sessionID: sid })

    const res = await resumeTool.execute({}, { sessionID: newSid })
    const parsed = JSON.parse(res.content)
    expect(parsed.ok).toBe(true)
    expect(parsed.outcome.status).toBe("resumed")
    expect(parsed.material.summary).toBe("进展 B")
    expect(parsed.material.tasks).toEqual(["T1", "T2"])

    const roleDoc = JSON.parse(readFileSync(path.join(repo, ".rddf", "state", "role.json"), "utf8"))
    expect(roleDoc.sessions[newSid].current_role).toBe("builder")
    expect(roleDoc.sessions[newSid].handoff_from).toBe(sid)
    expect(roleDoc.sessions[newSid].handoff_depth).toBe(1)
    expect(roleDoc.sessions[newSid]).not.toHaveProperty("role_class")
    const claims = JSON.parse(readFileSync(path.join(repo, ".rddf", "state", "role-claims.json"), "utf8"))
    expect(claims.claims[`${path.resolve(repo)}|builder`].session_id).toBe(newSid)
    expect(existsSync(path.join(repo, ".rddf", "state", "handoff-tombstone", `${sid}.json`))).toBe(true)
    expect(readHandoffMaterial(repo, sid)!.to_session).toBe(newSid)
    expect(checkLeaseForWrite({ stateRoot: repo, workRoot: repo, role: "builder", sessionID: newSid }).ok).toBe(true)
    expect(checkLeaseForWrite({ stateRoot: repo, workRoot: repo, role: "builder", sessionID: sid }).ok).toBe(false)

    // 重复执行 ⇒ already-resumed（幂等）
    const again = JSON.parse((await resumeTool.execute({}, { sessionID: newSid })).content)
    expect(again.ok).toBe(true)
    expect(again.outcome.status).toBe("already-resumed")
  })

  test("handoff_resume dry_run / semantic_only / .md 路径：零写、不接管", async () => {
    const sid = "ses_hp_manual_modes_0023"
    const newSid = "ses_hp_manual_modes_new_0023"
    const { repo, tools } = await setupHandoff({ sid })
    const saveTool = tools.find((t) => t.name === "handoff_save")
    const resumeTool = tools.find((t) => t.name === "handoff_resume")
    await saveTool.execute({ summary: "进展 C", tasks: ["T9"] }, { sessionID: sid })

    const dry = JSON.parse((await resumeTool.execute({ dry_run: true }, { sessionID: newSid })).content)
    expect(dry.ok).toBe(true)
    expect(dry.outcome.status).toBe("dry-run")

    const sem = JSON.parse((await resumeTool.execute({ semantic_only: true }, { sessionID: newSid })).content)
    expect(sem.ok).toBe(true)
    expect(sem.mode).toBe("semantic-only")
    expect(sem.content).toContain("进展 C")

    const mdPath = `.rddf/state/handoff/${sid}.md`
    const md = JSON.parse((await resumeTool.execute({ path: mdPath }, { sessionID: newSid })).content)
    expect(md.ok).toBe(true)
    expect(md.mode).toBe("semantic-only")
    expect(md.content).toContain("进展 C")

    // 零写：租约仍归旧会话、无新分区、无墓碑、材料仍 pending
    expect(checkLeaseForWrite({ stateRoot: repo, workRoot: repo, role: "builder", sessionID: sid }).ok).toBe(true)
    const roleDoc = JSON.parse(readFileSync(path.join(repo, ".rddf", "state", "role.json"), "utf8"))
    expect(roleDoc.sessions[newSid]).toBeUndefined()
    expect(existsSync(path.join(repo, ".rddf", "state", "handoff-tombstone", `${sid}.json`))).toBe(false)
    expect(readHandoffMaterial(repo, sid)!.to_session).toBeNull()
  })

  test("非 build 主会话不保存（agent≠build）", async () => {
    const sid = "ses_hp_manual_agent_0024"
    const { tools } = await setupHandoff({ sid, agent: "explore" })
    const saveTool = tools.find((t) => t.name === "handoff_save")
    const parsed = JSON.parse((await saveTool.execute({ summary: "x" }, { sessionID: sid })).content)
    expect(parsed.ok).toBe(false)
  })

  test("没有 pending 材料时 handoff_resume 报错且零写", async () => {
    const sid = "ses_hp_manual_empty_0025"
    const newSid = "ses_hp_manual_empty_new_0025"
    const { tools } = await setupHandoff({ sid })
    const resumeTool = tools.find((t) => t.name === "handoff_resume")
    const parsed = JSON.parse((await resumeTool.execute({}, { sessionID: newSid })).content)
    expect(parsed.ok).toBe(false)
    expect(String(parsed.error)).toContain("没有其它会话待接管")
  })

  test("只有本会话自己的 pending 材料 ⇒ 报错指出不能自接管（不误报「没有其它会话」）", async () => {
    const sid = "ses_hp_manual_self_0026"
    const { tools } = await setupHandoff({ sid })
    const saveTool = tools.find((t) => t.name === "handoff_save")
    const resumeTool = tools.find((t) => t.name === "handoff_resume")
    await saveTool.execute({ summary: "s" }, { sessionID: sid })
    const parsed = JSON.parse((await resumeTool.execute({}, { sessionID: sid })).content)
    expect(parsed.ok).toBe(false)
    expect(String(parsed.error)).toContain("本会话自己")
  })

  test("session.model 缺失 ⇒ handoff_model 记为 unknown（不留空串）", async () => {
    const sid = "ses_hp_manual_nomodel_0027"
    const { repo, tools, ctx } = await setupHandoff({ sid })
    const origGet = ctx.session.get
    ctx.session.get = async (arg: any) => ({ ...(await origGet(arg)), model: undefined })
    const saveTool = tools.find((t) => t.name === "handoff_save")
    const parsed = JSON.parse((await saveTool.execute({ summary: "s" }, { sessionID: sid })).content)
    expect(parsed.ok).toBe(true)
    expect(readHandoffMaterial(repo, sid)!.handoff_model).toBe("unknown")
  })
})

// ── 手动接力边界（oracle BLOCK 收口）：路径白名单 / fail-closed / 撤销 / 让位释放冻结 ──

describe("手动接力边界：路径白名单 / fail-closed / 撤销 / 让位冻结", () => {
  test("handoff_resume 的 path 只允许 handoff 目录内的 .json/.md（.env / /etc/passwd / 穿越 / 非白名单后缀 ⇒ 拒）", async () => {
    const sid = "ses_hp_bound_path_0030"
    const newSid = "ses_hp_bound_path_new_0030"
    const { tools } = await setupHandoff({ sid })
    const resumeTool = tools.find((t) => t.name === "handoff_resume")
    for (const bad of [".env", "/etc/passwd", "../evil.md", ".rddf/state/role.json", ".rddf/state/handoff/evil.txt"]) {
      const parsed = JSON.parse((await resumeTool.execute({ path: bad, semantic_only: true }, { sessionID: newSid })).content)
      expect(parsed.ok, `path=${bad} 应被拒`).toBe(false)
      expect(String(parsed.error)).toContain("只允许")
    }
  })

  test("pair.json 不可读 ⇒ handoff_save / handoff_resume 均拒（fail-closed，同自动预检口径）", async () => {
    const sid = "ses_hp_bound_pair_0031"
    const newSid = "ses_hp_bound_pair_new_0031"
    const { repo, tools } = await setupHandoff({ sid })
    const saveTool = tools.find((t) => t.name === "handoff_save")
    const resumeTool = tools.find((t) => t.name === "handoff_resume")
    await saveTool.execute({ summary: "s" }, { sessionID: sid })
    writeFileSync(path.join(repo, ".rddf", "state", "pair.json"), "{ broken")
    const saved = JSON.parse((await saveTool.execute({ summary: "s2" }, { sessionID: sid })).content)
    expect(saved.ok).toBe(false)
    expect(String(saved.error)).toContain("pair.json")
    const resumed = JSON.parse((await resumeTool.execute({}, { sessionID: newSid })).content)
    expect(resumed.ok).toBe(false)
    expect(String(resumed.error)).toContain("pair.json")
    // 零写：租约仍归旧会话、无墓碑
    expect(checkLeaseForWrite({ stateRoot: repo, workRoot: repo, role: "builder", sessionID: sid }).ok).toBe(true)
    expect(existsSync(path.join(repo, ".rddf", "state", "handoff-tombstone", `${sid}.json`))).toBe(false)
  })

  test("目标会话 role.json 损坏（解析告警）⇒ 不接管（避免写分区时整文件覆盖）", async () => {
    const sid = "ses_hp_bound_rolecorrupt_0032"
    const newSid = "ses_hp_bound_rolecorrupt_new_0032"
    const { repo, tools } = await setupHandoff({ sid })
    const saveTool = tools.find((t) => t.name === "handoff_save")
    const resumeTool = tools.find((t) => t.name === "handoff_resume")
    await saveTool.execute({ summary: "s" }, { sessionID: sid })
    writeFileSync(path.join(repo, ".rddf", "state", "role.json"), "{ broken")
    const resumed = JSON.parse((await resumeTool.execute({}, { sessionID: newSid })).content)
    expect(resumed.ok).toBe(false)
    expect(String(resumed.error)).toContain("告警")
    expect(readFileSync(path.join(repo, ".rddf", "state", "role.json"), "utf8")).toBe("{ broken")
  })

  test("收尾态已冻结 + manual pending ⇒ idle 让位并释放冻结标记（不白冻 10 min）", async () => {
    const sid = "ses_hp_bound_frozen_0033"
    const { repo, tools, hooks, created } = await setupHandoff({ sid })
    const saveTool = tools.find((t) => t.name === "handoff_save")
    await saveTool.execute({ summary: "s" }, { sessionID: sid })
    writeFreePhaseMarker(repo, sid, "free-provider/free-model")
    const marker = path.join(repo, ".rddf", "state", "free-phase", `${sid}.json`)
    expect(existsSync(marker)).toBe(true)
    await hooks["experimental.idle"]({ sessionID: sid })
    expect(existsSync(marker)).toBe(false)
    expect(created).toEqual([])
    expect(existsSync(path.join(repo, ".rddf", "state", "handoff-tombstone", `${sid}.json`))).toBe(false)
    expect(readHandoffMaterial(repo, sid)!.origin).toBe("manual")
  })

  test("handoff_save discard：撤销 pending 材料（JSON + .md），第二次撤销报无材料", async () => {
    const sid = "ses_hp_bound_discard_0034"
    const { repo, tools } = await setupHandoff({ sid })
    const saveTool = tools.find((t) => t.name === "handoff_save")
    await saveTool.execute({ summary: "s" }, { sessionID: sid })
    expect(existsSync(path.join(repo, ".rddf", "state", "handoff", `${sid}.json`))).toBe(true)
    const d1 = JSON.parse((await saveTool.execute({ discard: true }, { sessionID: sid })).content)
    expect(d1.ok).toBe(true)
    expect(readHandoffMaterial(repo, sid)).toBeNull()
    expect(existsSync(path.join(repo, ".rddf", "state", "handoff", `${sid}.md`))).toBe(false)
    const d2 = JSON.parse((await saveTool.execute({ discard: true }, { sessionID: sid })).content)
    expect(d2.ok).toBe(false)
    // 租约未动 ⇒ 旧会话仍可写
    expect(checkLeaseForWrite({ stateRoot: repo, workRoot: repo, role: "builder", sessionID: sid }).ok).toBe(true)
  })

  test("自己的 pending 不被裸 resume 自选：B 接管 A 后自己保存 ⇒ B 里裸 resume 走 already-resumed（不是 args 报错）", async () => {
    const sid = "ses_hp_bound_own_a_0035"
    const newSid = "ses_hp_bound_own_b_0035"
    const { tools } = await setupHandoff({ sid })
    const saveTool = tools.find((t) => t.name === "handoff_save")
    const resumeTool = tools.find((t) => t.name === "handoff_resume")
    await saveTool.execute({ summary: "A" }, { sessionID: sid })
    const r1 = JSON.parse((await resumeTool.execute({}, { sessionID: newSid })).content)
    expect(r1.ok).toBe(true)
    expect(r1.outcome.status).toBe("resumed")
    // B 自己保存（B 已持 builder 租约）
    const bSaved = JSON.parse((await saveTool.execute({ summary: "B" }, { sessionID: newSid })).content)
    expect(bSaved.ok, "B 自己保存应成功").toBe(true)
    // B 里裸 resume：排除自己的 pending ⇒ 命中 findManualHandoffResumedTo ⇒ 幂等应答
    const r2 = JSON.parse((await resumeTool.execute({}, { sessionID: newSid })).content)
    expect(r2.ok).toBe(true)
    expect(r2.outcome.status).toBe("already-resumed")
    expect(r2.outcome.fromSession).toBe(sid)
  })

  test("path 白名单拒符号链接（handoff 目录内 symlink 指向仓外 ⇒ 不读回内容）", async () => {
    const sid = "ses_hp_bound_symlink_0036"
    const newSid = "ses_hp_bound_symlink_new_0036"
    const { repo, tools } = await setupHandoff({ sid })
    const saveTool = tools.find((t) => t.name === "handoff_save")
    const resumeTool = tools.find((t) => t.name === "handoff_resume")
    await saveTool.execute({ summary: "s" }, { sessionID: sid })
    const dir = path.join(repo, ".rddf", "state", "handoff")
    const outside = path.join(repo, "outside-secret.md")
    writeFileSync(outside, "SECRET-CONTENT")
    symlinkSync(outside, path.join(dir, "leak.md"))
    const parsed = JSON.parse((await resumeTool.execute({ path: ".rddf/state/handoff/leak.md" }, { sessionID: newSid })).content)
    expect(parsed.ok).toBe(false)
    expect(String(parsed.error)).toContain("符号链接")
    expect(JSON.stringify(parsed)).not.toContain("SECRET-CONTENT")
  })
})
