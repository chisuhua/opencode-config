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
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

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
