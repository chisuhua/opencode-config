/**
 * model-fallback 纯逻辑单元测试。
 *
 * 覆盖：错误分类、链推进、冷却、429 退避、不降级场景、链耗尽、状态不可变。
 *
 * 运行：bun test tests/
 */
import { readFileSync } from "node:fs"
import { describe, expect, test } from "bun:test"

import {
  DEFAULT_FALLBACKS,
  DEFAULT_POLICY,
  agentIds,
  buildChain,
  buildChainWithTiers,
  classifyError,
  createState,
  formatModel,
  isQueueMember,
  mergeFreeQueue,
  mergedCandidates,
  modelKey,
  parseConfig,
  pickPaidCandidate,
  planRetry,
  queueNeedsNormalization,
  resetState,
  rotateFreeModel,
  sameFreeQueue,
  type FallbackState,
  type ModelRef,
  type RetryError,
} from "../lib/model-fallback-core.ts"

const CHAIN: ModelRef[] = [
  { providerID: "p1", id: "m1" },
  { providerID: "p2", id: "m2" },
  { providerID: "p3", id: "m3" },
]

const POLICY = { ...DEFAULT_POLICY, cooldownMs: 60_000, baseDelayMs: 100 }

function err(partial: Partial<RetryError>): RetryError {
  return { type: "error", message: "", ...partial }
}

function plan(
  state: FallbackState,
  model: ModelRef,
  error: RetryError,
  now = 1_000_000,
) {
  return planRetry({ state, chain: CHAIN, model, error, now, policy: POLICY })
}

describe("classifyError", () => {
  test("401/403/404 是 model-unavailable", () => {
    expect(classifyError(err({ status: 401 }))).toBe("model-unavailable")
    expect(classifyError(err({ status: 403 }))).toBe("model-unavailable")
    expect(classifyError(err({ status: 404 }))).toBe("model-unavailable")
  })

  test("5xx 与网络类是 transient", () => {
    expect(classifyError(err({ status: 500 }))).toBe("transient")
    expect(classifyError(err({ status: 503 }))).toBe("transient")
    expect(classifyError(err({ type: "network", message: "fetch failed" }))).toBe("transient")
    expect(classifyError(err({ message: "request timed out" }))).toBe("transient")
  })

  test("429 与 rate limit 文案是 rate-limited", () => {
    expect(classifyError(err({ status: 429 }))).toBe("rate-limited")
    expect(classifyError(err({ message: "rate limit exceeded" }))).toBe("rate-limited")
  })

  test("额度耗尽的三种写法落同一类（model-unavailable）—— ADR D2 载荷表", () => {
    // ⚠ 现状：`quota exceeded` 被 RATE_LIMIT_PATTERN 截走、`insufficient_quota`（下划线）
    //   两条 pattern 都不命中 ⇒ 三种写法落两个类 ⇒ 额度耗尽被误判成「可退避的限流」⇒ 永远进不了 free 段。
    for (const message of ["insufficient_quota", "quota exceeded", "insufficient credits"]) {
      expect(classifyError(err({ status: 429, message }))).toBe("model-unavailable")
    }
    // ⚠ 对照：真正的速率限流**不得**被额度词条带走（否则会跳过退避重试、直接换链）
    expect(classifyError(err({ status: 429, message: "rate limit exceeded" }))).toBe("rate-limited")
  })

  test("中文「用量上限」文案也归额度耗尽（model-unavailable）", () => {
    const message =
      "当前已达到 Token Plan 用量上限。为避免调用中断，请升级 Token Plan 套餐，或购买积分补充用量并开启积分自动消耗。"
    expect(classifyError(err({ type: "provider.rate-limit", status: 429, message }))).toBe(
      "model-unavailable",
    )
  })

  test("中文「用量上限」收紧匹配：瞬时限流 / 上下文超限不误判", () => {
    expect(
      classifyError(err({ status: 429, message: "当前已达到每分钟 Token 用量上限，请稍后重试" })),
    ).toBe("rate-limited")
    expect(
      classifyError(err({ status: 429, message: "当前已达到每分钟用量上限，请升级套餐" })),
    ).toBe("rate-limited")
    expect(
      classifyError(err({ status: 400, message: "单次请求用量上限，请升级到长上下文模型" })),
    ).toBe("client-error")
  })

  test("文案里的模型级错误优先于 400", () => {
    expect(classifyError(err({ status: 400, message: "model not found" }))).toBe("model-unavailable")
    expect(classifyError(err({ status: 400, message: "invalid model id" }))).toBe("model-unavailable")
  })

  test("VariantUnavailable 也是 model-unavailable（换不带变体的候选）", () => {
    expect(
      classifyError(
        err({ type: "SessionRunnerModel.VariantUnavailableError", message: "Variant unavailable for kimi-code/k3.1-pro: max" }),
      ),
    ).toBe("model-unavailable")
    expect(classifyError(err({ message: "variant not supported: high" }))).toBe("model-unavailable")
  })

  test("上下文超长 / 参数错误 / 内容策略 都是 client-error（不降级）", () => {
    expect(classifyError(err({ status: 400, message: "context length exceeded" }))).toBe("client-error")
    expect(classifyError(err({ status: 422, message: "invalid tool schema" }))).toBe("client-error")
    expect(classifyError(err({ status: 400, message: "content policy violation" }))).toBe("client-error")
    expect(classifyError(err({ type: "unknown", message: "boom" }))).toBe("client-error")
  })

  test("内容策略文案里带 forbidden 也不降级（critic BLOCKER 1）", () => {
    expect(
      classifyError(err({ status: 400, message: "content policy violation: request forbidden" })),
    ).toBe("client-error")
    expect(classifyError(err({ status: 403, message: "request forbidden by policy" }))).toBe(
      "client-error",
    )
  })

  test("裸 403 Forbidden 仍要降级（订阅未配置等硬失败）", () => {
    expect(classifyError(err({ status: 403, message: "Forbidden" }))).toBe("model-unavailable")
    expect(classifyError(err({ status: 403, message: "403 Forbidden" }))).toBe("model-unavailable")
  })

  test("token limit exceeded 是上下文超限，不是限流（critic BLOCKER 1）", () => {
    expect(classifyError(err({ status: 400, message: "token limit exceeded, reduce input" }))).toBe(
      "client-error",
    )
    expect(classifyError(err({ status: 400, message: "maximum context length is 1000000" }))).toBe(
      "client-error",
    )
  })

  test("订阅额度不足属硬失败 → model-unavailable（换模型才有意义）", () => {
    expect(
      classifyError(
        err({ status: 403, message: "订阅额度不足或未配置订阅: subscription quota insufficient" }),
      ),
    ).toBe("model-unavailable")
    expect(classifyError(err({ status: 403, message: "insufficient balance" }))).toBe("model-unavailable")
  })

  test("真正的限流仍是 rate-limited", () => {
    expect(classifyError(err({ status: 429, message: "rate limit exceeded" }))).toBe("rate-limited")
    expect(classifyError(err({ message: "too many requests" }))).toBe("rate-limited")
  })

  test("真实日志：免费额度耗尽（usage limit）文案归 model-unavailable", () => {
    const cases = [
      {
        type: "provider.free-limit",
        status: 429,
        message:
          "Free usage limit reached. Connect a provider or subscribe to OpenCode Go to keep going, or switch models.",
      },
      {
        type: "provider.quota",
        status: 429,
        message:
          "Free usage limit reached. This workspace has OpenCode Go: switch to an OpenCode Go model to keep going (in OpenCode, /connect).",
      },
      {
        type: "provider.quota",
        status: 429,
        message:
          "You've reached your weekly (7-day) usage limit. Your quota will reset when the current 7-day window ends. To continue now, /connect.",
      },
      {
        type: "provider.quota",
        status: 429,
        message: "You've reached your 5-hour usage limit. Your quota will reset in 2h.",
      },
    ]
    for (const c of cases) expect(classifyError(err(c))).toBe("model-unavailable")
    // 错误类型本身就是额度耗尽信号（即使 message 为空）
    expect(classifyError(err({ type: "provider.free-limit", status: 429 }))).toBe("model-unavailable")
    expect(classifyError(err({ type: "provider.quota", status: 429 }))).toBe("model-unavailable")
    // 对照：普通速率限流 / 上游暂时不可用仍为 rate-limited（不误伤）
    expect(
      classifyError(err({ type: "provider.rate-limit", status: 429, message: "rate limit exceeded" })),
    ).toBe("rate-limited")
    expect(
      classifyError(
        err({ status: 429, message: "Upstream model provider is temporarily unavailable. Please try again in a moment." }),
      ),
    ).toBe("rate-limited")
  })
})

describe("planRetry — 不降级路径", () => {
  test("client-error 返回 none，且不推进链", () => {
    const state = createState()
    const result = plan(state, CHAIN[0], err({ status: 400, message: "context length exceeded" }))
    expect(result.action.kind).toBe("none")
    expect(result.state.index).toBe(-1)
    expect(result.state.switches).toBe(0)
  })
})

describe("planRetry — 即时换链", () => {
  test("401 直接切到下一个模型", () => {
    const result = plan(createState(), CHAIN[0], err({ status: 401 }))
    expect(result.action.kind).toBe("switch")
    if (result.action.kind !== "switch") throw new Error("unreachable")
    expect(modelKey(result.action.from)).toBe("p1/m1")
    expect(modelKey(result.action.to)).toBe("p2/m2")
    expect(result.action.delay).toBe(0)
    expect(result.state.index).toBe(1)
    expect(result.state.switches).toBe(1)
  })

  test("链外模型首次失败会落到链首", () => {
    const foreign = { providerID: "other", id: "x" }
    const result = plan(createState(), foreign, err({ status: 403 }))
    expect(result.action.kind).toBe("switch")
    if (result.action.kind !== "switch") throw new Error("unreachable")
    expect(modelKey(result.action.to)).toBe("p1/m1")
  })
})

describe("planRetry — 瞬态错误先原地重试", () => {
  test("503 首次原地退避，超过上限后换链", () => {
    let state = createState()
    const first = plan(state, CHAIN[0], err({ status: 503 }))
    expect(first.action).toEqual({ kind: "retry", delay: POLICY.baseDelayMs })
    expect(first.state.sameModelRetries).toBe(1)

    state = first.state
    const second = plan(state, CHAIN[0], err({ status: 503 }))
    expect(second.action.kind).toBe("retry")
    expect(second.state.sameModelRetries).toBe(2)

    state = second.state
    const third = plan(state, CHAIN[0], err({ status: 503 }))
    expect(third.action.kind).toBe("switch")
    if (third.action.kind !== "switch") throw new Error("unreachable")
    expect(modelKey(third.action.to)).toBe("p2/m2")
  })
})

describe("planRetry — 429 退避", () => {
  test("带 retryAfterMs 时按上游建议等待", () => {
    const result = plan(createState(), CHAIN[0], err({ status: 429, retryAfterMs: 3_000 }))
    expect(result.action).toEqual({ kind: "retry", delay: 3_000 })
  })

  test("retryAfterMs 超过 maxDelayMs 时不再原地等待，直接换链", () => {
    const result = plan(createState(), CHAIN[0], err({ status: 429, retryAfterMs: POLICY.maxDelayMs + 1 }))
    expect(result.action.kind).toBe("switch")
  })

  test("连续 429 超过 maxRateLimitWaits 后换链", () => {
    let state = createState()
    for (let i = 0; i < POLICY.maxRateLimitWaits; i++) {
      const step = plan(state, CHAIN[0], err({ status: 429 }))
      expect(step.action.kind).toBe("retry")
      state = step.state
    }
    const final = plan(state, CHAIN[0], err({ status: 429 }))
    expect(final.action.kind).toBe("switch")
  })
})

describe("planRetry — 冷却与耗尽", () => {
  test("冷却中的模型会被跳过", () => {
    const state = createState()
    state.cooldownUntil.set("p2/m2", 2_000_000)
    const result = plan(state, CHAIN[0], err({ status: 401 }), 1_000_000)
    expect(result.action.kind).toBe("switch")
    if (result.action.kind !== "switch") throw new Error("unreachable")
    expect(modelKey(result.action.to)).toBe("p3/m3")
  })

  test("全部候选耗尽后 give-up", () => {
    const state = createState()
    state.index = CHAIN.length - 1
    state.cooldownUntil.set("p1/m1", 2_000_000)
    state.cooldownUntil.set("p2/m2", 2_000_000)
    const result = plan(state, CHAIN[2], err({ status: 401 }))
    expect(result.action.kind).toBe("give-up")
  })

  test("链尾失败且链首已恢复时绕回链首", () => {
    const state = createState()
    state.index = CHAIN.length - 1
    state.cooldownUntil.set("p2/m2", 2_000_000)
    const result = plan(state, CHAIN[2], err({ status: 401 }))
    expect(result.action.kind).toBe("switch")
    if (result.action.kind !== "switch") throw new Error("unreachable")
    expect(modelKey(result.action.to)).toBe("p1/m1")
  })

  test("switch 预算耗尽后 give-up（防状态漂移无限换链）", () => {
    const state = createState()
    state.switches = CHAIN.length * 2
    const result = plan(state, CHAIN[0], err({ status: 401 }))
    expect(result.action.kind).toBe("give-up")
  })
})

describe("planRetry — 纯函数", () => {
  test("不修改传入 state", () => {
    const state = createState()
    plan(state, CHAIN[0], err({ status: 401 }))
    expect(state.index).toBe(-1)
    expect(state.switches).toBe(0)
    expect(state.cooldownUntil.size).toBe(0)
  })
})

describe("DEFAULT_FALLBACKS", () => {
  test("build 后备首选是 opencode-go/deepseek-v4.1-flash，且无重复模型", () => {
    const build = DEFAULT_FALLBACKS.build
    // ⚠ 2026-12-03 换线：原首选 `commandcode/deepseek/deepseek-v4.1-flash` 在本账号**额度耗尽**（429）
    //   ⇒ 内置链（配置文件缺失时生效）不得复活死候选 ⇒ 首选改为实测可用的 opencode-go。
    expect(formatModel(build[0])).toBe("opencode-go/deepseek-v4.1-flash")
    const keys = build.map(modelKey)
    expect(new Set(keys).size).toBe(keys.length)
  })

  test("候选全部有 provider 与 id", () => {
    for (const chain of Object.values(DEFAULT_FALLBACKS)) {
      for (const model of chain) {
        expect(model.providerID.length).toBeGreaterThan(0)
        expect(model.id.length).toBeGreaterThan(0)
      }
    }
  })
})

describe("buildChain", () => {
  const head = { providerID: "minimax-cn", id: "MiniMax-M3.1-Flash" }

  test("agent 自身配置的模型永远在链首", () => {
    const chain = buildChain(head, DEFAULT_FALLBACKS.build)
    expect(formatModel(chain[0])).toBe("minimax-cn/MiniMax-M3.1-Flash")
    // ⚠ 2026-12-03：内置默认链首候选已换（`commandcode/deepseek/deepseek-v4.1-flash` 本账号 429 额度耗尽）
    expect(formatModel(chain[1])).toBe("opencode-go/deepseek-v4.1-flash")
  })

  test("链头已在候选里时不重复", () => {
    const chain = buildChain(DEFAULT_FALLBACKS.build[0], DEFAULT_FALLBACKS.build)
    expect(chain.length).toBe(DEFAULT_FALLBACKS.build.length)
    expect(formatModel(chain[0])).toBe("opencode-go/deepseek-v4.1-flash")
  })

  test("没有 agent 模型时以候选开头", () => {
    const chain = buildChain(undefined, DEFAULT_FALLBACKS.build)
    expect(formatModel(chain[0])).toBe("opencode-go/deepseek-v4.1-flash")
  })

  test("非法模型被丢弃", () => {
    const chain = buildChain(undefined, [
      { providerID: "", id: "x" },
      { providerID: "p", id: "y" },
    ] as ModelRef[])
    expect(chain.length).toBe(1)
    expect(formatModel(chain[0])).toBe("p/y")
  })
})

describe("冷却表跨 session 共享", () => {
  test("createState 传入的冷却表被原样共享（进程级冷却），内核不代写", () => {
    const shared = new Map<string, number>()
    const a = createState(shared)
    const b = createState(shared)
    const result = plan(a, CHAIN[0], err({ status: 401 }))
    expect(b.cooldownUntil).toBe(shared)
    // 内核保持纯函数：冷却条目由 plan.cooldown 带出，由调用方落盘
    expect(shared.size).toBe(0)
    expect(result.cooldown.size).toBe(1)
    expect(result.cooldown.get("p1/m1")).toBe(1_000_000 + POLICY.cooldownMs)
  })

  test("resetState 保留冷却表引用，不复制", () => {
    const shared = new Map<string, number>()
    const state = createState(shared)
    const reset = resetState(state)
    expect(reset.cooldownUntil).toBe(shared)
  })
})

describe("parseConfig", () => {
  test("读取 chains / policy / notify", () => {
    const parsed = parseConfig({
      chains: { build: [{ providerID: "p", id: "m" }] },
      policy: { maxSameModelRetries: 5, cooldownMs: 1000 },
      notify: "synthetic",
    })
    expect(parsed.chains.build?.length).toBe(1)
    expect(parsed.policy.maxSameModelRetries).toBe(5)
    expect(parsed.policy.cooldownMs).toBe(1000)
    expect(parsed.notify).toBe("synthetic")
  })

  test("非法项被忽略而不是抛错", () => {
    const parsed = parseConfig({
      chains: { build: "not-a-list", other: [{ providerID: "p" }] },
      policy: { maxSameModelRetries: -1, baseDelayMs: "x" },
      notify: "weird",
    })
    expect(parsed.chains.build).toBeUndefined()
    expect(parsed.chains.other).toBeUndefined()
    expect(parsed.policy.maxSameModelRetries).toBeUndefined()
    expect(parsed.policy.baseDelayMs).toBeUndefined()
    expect(parsed.notify).toBe("log")
  })

  test("非对象输入返回默认", () => {
    expect(parseConfig(undefined).chains).toEqual({})
    expect(parseConfig("x").notify).toBe("log")
  })
})

describe("parseConfig — free 全局队列（兼容旧按 agent 形态）", () => {
  test("解析 free 全局数组（未知键静默忽略 ⇒ 不显式解析则 free 段静默不生效）", () => {
    const cfg = parseConfig({ free: [{ providerID: "opencode", id: "x-free" }] })
    expect(cfg.free.map((m) => m.id)).toEqual(["x-free"])
    expect(cfg.warnings).toEqual([])
  })

  test("free 数组的非法项被过滤，重复项去重（顺序保留首次出现）", () => {
    const cfg = parseConfig({
      free: [
        { providerID: "opencode", id: "ok-free" },
        { id: "no-provider" },
        "junk",
        { providerID: "opencode", id: "ok-free" },
        { providerID: "opencode", id: "second" },
      ],
    })
    expect(cfg.free.map((m) => m.id)).toEqual(["ok-free", "second"])
  })

  test("旧 { agent: [...] } 形态：合并去重 + 记录 warning", () => {
    const cfg = parseConfig({
      free: {
        build: [{ providerID: "p", id: "f1" }, { providerID: "p", id: "f2" }],
        explore: [{ providerID: "p", id: "f2" }, { providerID: "p", id: "f3" }],
        other: "not-a-list",
      },
    })
    expect(cfg.free.map((m) => `${m.providerID}/${m.id}`)).toEqual(["p/f1", "p/f2", "p/f3"])
    expect(cfg.warnings.length).toBe(1)
    expect(cfg.warnings[0]).toContain("free")
  })

  test("free 缺省即空（无内置默认 ⇒ 无 free 档）", () => {
    const cfg = parseConfig({ chains: { build: [{ providerID: "p", id: "m" }] } })
    expect(cfg.free).toEqual([])
    expect(cfg.warnings).toEqual([])
  })

  test("free 非法形态（非数组非对象）⇒ 忽略 + warning", () => {
    const cfg = parseConfig({ free: "nope" })
    expect(cfg.free).toEqual([])
    expect(cfg.warnings.length).toBe(1)
  })
})

describe("全局 free 队列：合并 / 轮转 / 成员判定", () => {
  const mk = (id: string): ModelRef => ({ providerID: "p", id })
  const seed = [mk("a"), mk("b"), mk("c")]

  test("mergeFreeQueue：无持久化 ⇒ 与种子同序（副本）", () => {
    const merged = mergeFreeQueue(seed, undefined)
    expect(merged.map((m) => m.id)).toEqual(["a", "b", "c"])
    expect(merged[0]).not.toBe(seed[0])
  })

  test("mergeFreeQueue：持久化顺序优先；种子新增项追加队尾；已移除成员丢弃；去重与非法项过滤", () => {
    const merged = mergeFreeQueue(seed, [
      mk("c"),
      mk("gone"),
      { id: "no-provider" },
      "junk",
      mk("c"),
      mk("a"),
    ])
    expect(merged.map((m) => m.id)).toEqual(["c", "a", "b"])
  })

  test("mergeFreeQueue：接受磁盘文档形态 { queue: [...] }", () => {
    const merged = mergeFreeQueue(seed, { schema: "model-fallback-free-queue-v1", queue: [mk("b"), mk("c"), mk("a")] })
    expect(merged.map((m) => m.id)).toEqual(["b", "c", "a"])
  })

  test("rotateFreeModel：失败模型移到队尾；非成员 / 已在队尾 / 单元素 ⇒ 不变；不修改入参", () => {
    const original = seed.map((m) => ({ ...m }))
    expect(rotateFreeModel(seed, mk("a")).map((m) => m.id)).toEqual(["b", "c", "a"])
    expect(rotateFreeModel(seed, mk("b")).map((m) => m.id)).toEqual(["a", "c", "b"])
    expect(rotateFreeModel(seed, mk("c")).map((m) => m.id)).toEqual(["a", "b", "c"])
    expect(rotateFreeModel(seed, mk("x")).map((m) => m.id)).toEqual(["a", "b", "c"])
    expect(rotateFreeModel([mk("a")], mk("a")).map((m) => m.id)).toEqual(["a"])
    expect(seed).toEqual(original)
  })

  test("isQueueMember / sameFreeQueue", () => {
    expect(isQueueMember(seed, mk("b"))).toBe(true)
    expect(isQueueMember(seed, mk("x"))).toBe(false)
    expect(sameFreeQueue(seed, [mk("a"), mk("b"), mk("c")])).toBe(true)
    expect(sameFreeQueue(seed, [mk("b"), mk("a"), mk("c")])).toBe(false)
    expect(sameFreeQueue(seed, [mk("a"), mk("b")])).toBe(false)
  })

  test("queueNeedsNormalization：无文档 / 已规范化 ⇒ false；含移除成员 / 重复 / 非法项 / 顺序差异 ⇒ true", () => {
    const doc = (queue: unknown[]) => ({ schema: "model-fallback-free-queue-v1", queue })
    expect(queueNeedsNormalization(seed, undefined)).toBe(false)
    expect(queueNeedsNormalization(seed, doc([mk("c"), mk("a"), mk("b")]))).toBe(false)
    // 含已从 seed 移除的成员 ⇒ 磁盘需回写（否则重加 seed 时复活历史位置）
    expect(queueNeedsNormalization(seed, doc([mk("c"), mk("gone"), mk("a")]))).toBe(true)
    // 重复项 / 非法项 ⇒ 规范化后长度不同
    expect(queueNeedsNormalization(seed, doc([mk("c"), mk("c"), mk("a"), mk("b")]))).toBe(true)
    expect(queueNeedsNormalization(seed, doc([mk("c"), { id: "bad" }, mk("a"), mk("b")]))).toBe(true)
  })
})

describe("mergedCandidates — 两段候选合并（ADR D1 / D13）", () => {
  test("free/paid 分列；配置覆盖内置默认；free 无内置默认", () => {
    const merged = mergedCandidates(parseConfig({ chains: { build: [{ providerID: "p", id: "paid-1" }] } }))
    // 配置里的 chains 覆盖内置默认（内置只有 build 的 4 个候选）
    expect(merged.paid.build?.map((m) => m.id)).toEqual(["paid-1"])
    expect(merged.free).toEqual([])
  })

  test("free 全局队列原样保留（所有 agent 共享同一份）", () => {
    const merged = mergedCandidates(parseConfig({ free: [{ providerID: "opencode", id: "x-free" }] }))
    expect(merged.free.map((m) => m.id)).toEqual(["x-free"])
  })

  test("未配置该 agent 时付费段没有它（全局 free 非空 ⇒ 所有 agent 都有候选可试）", () => {
    const merged = mergedCandidates(parseConfig({}))
    expect(merged.paid.explore).toBeUndefined()
    // 内置付费段只覆盖 build；agentIds 按付费段登记
    expect(agentIds(merged)).toEqual(["build"])
  })
})

describe("真实配置（model-fallback.json）—— free 全局队列迁移不变量（AC11 / AC12）", () => {
  const realConfig = () =>
    parseConfig(JSON.parse(readFileSync(new URL("../model-fallback.json", import.meta.url), "utf8")))

  test("真实配置使用全局数组（无兼容 warning），free 队列非空且不与任何 agent 的 chains 重叠", () => {
    const cfg = realConfig()
    expect(cfg.warnings).toEqual([])
    const merged = mergedCandidates(cfg)
    expect(merged.free.length).toBeGreaterThan(0)
    for (const [agent, paidList] of Object.entries(merged.paid)) {
      const paidKeys = new Set(paidList.map(modelKey))
      for (const f of merged.free) {
        expect(paidKeys.has(modelKey(f)), `${agent} 的 chains 含 free 候选 ${modelKey(f)} ⇒ 会被 dedup 吃掉`).toBe(false)
      }
    }
  })

  test("负例①：free 段缺省 ⇒ 该 agent 的链与今天逐字相等（无 free 档）", () => {
    const cfg = realConfig()
    const merged = mergedCandidates(parseConfig({ chains: cfg.chains }))
    const head = { providerID: "p", id: "head" }
    const built = buildChainWithTiers(head, [], merged.paid.explore ?? [])
    expect(built.chain).toEqual(buildChain(head, merged.paid.explore ?? []))
    expect(built.tiers.every((t) => t === "paid")).toBe(true)
  })

  test("AC13：真实配置下硬不可用 ⇒ 每个 agent 都落全局 free 首候选", () => {
    const merged = mergedCandidates(realConfig())
    const head = { providerID: "x", id: "any-head" }
    for (const agent of Object.keys(merged.paid)) {
      const built = buildChainWithTiers(head, merged.free, merged.paid[agent] ?? [])
      const plan = planRetry({
        state: createState(),
        chain: built.chain,
        tiers: built.tiers,
        model: head,
        error: err({ status: 429, message: "insufficient_quota" }),
        now: 1_000_000,
        policy: POLICY,
      })
      expect(plan.action.kind, `${agent}: 硬不可用应换链`).toBe("switch")
      if (plan.action.kind !== "switch") throw new Error("unreachable")
      expect(modelKey(plan.action.to), `${agent}: 硬不可用应落 free 首候选`).toBe(modelKey(merged.free[0]))
    }
  })

  test("AC4-②：真实配置下 chains 的每个 id 都落在付费段（free 段没把它吃空）", () => {
    const merged = mergedCandidates(realConfig())
    const head = { providerID: "x", id: "any-head" }
    for (const [agent, paidList] of Object.entries(merged.paid)) {
      const built = buildChainWithTiers(head, merged.free, paidList)
      for (const m of paidList) {
        const i = built.chain.findIndex((c) => modelKey(c) === modelKey(m))
        expect(i, `${agent}: chains 的 ${modelKey(m)} 不在链上`).toBeGreaterThan(-1)
        expect(built.tiers[i], `${agent}: chains 的 ${modelKey(m)} 不在付费段`).toBe("paid")
      }
    }
  })

  test("负例②：某 free 候选同时留在 chains ⇒ free 段被 dedup 削短（迁移漏做的形态）", () => {
    const cfg = realConfig()
    const agent = "explore"
    const first = cfg.free[0]
    const polluted = parseConfig({
      chains: { ...cfg.chains, [agent]: [...cfg.chains[agent], first] },
      free: cfg.free,
    })
    const merged = mergedCandidates(polluted)
    const built = buildChainWithTiers(
      { providerID: "p", id: "head" },
      merged.free,
      merged.paid[agent],
    )
    // 该模型同时在付费段 ⇒ free 段的副本被丢弃 ⇒ free 段少一个
    expect(built.tiers.filter((t) => t === "free").length).toBe(merged.free.length - 1)
  })
})

describe("planRetry — 选段与两态（ADR D2 / D3）", () => {
  const FREE = [
    { providerID: "opencode", id: "free-1" },
    { providerID: "opencode", id: "free-2" },
  ]
  const PAID = [
    { providerID: "p", id: "paid-1" },
    { providerID: "p", id: "paid-2" },
  ]
  const HEAD = { providerID: "p", id: "head" }
  const QUOTA = err({ status: 429, message: "insufficient_quota" })
  const TRANSIENT = err({ status: 503 })

  const planSeg = (
    state: FallbackState,
    model: ModelRef,
    error: RetryError,
    built = buildChainWithTiers(HEAD, FREE, PAID),
    now = 1_000_000,
  ) =>
    planRetry({
      state,
      chain: built.chain,
      tiers: built.tiers,
      model,
      error,
      now,
      policy: POLICY,
    })

  test("硬不可用 ⇒ 先落 free 段（额度耗尽的第一落点）", () => {
    const result = planSeg(createState(), HEAD, QUOTA)
    expect(result.action.kind).toBe("switch")
    if (result.action.kind !== "switch") throw new Error("unreachable")
    expect(modelKey(result.action.to)).toBe("opencode/free-1")
  })

  test("中文用量上限 ⇒ 先落 free 段", () => {
    const message =
      "当前已达到 Token Plan 用量上限。为避免调用中断，请升级 Token Plan 套餐，或购买积分补充用量并开启积分自动消耗。"
    const result = planSeg(createState(), HEAD, err({ type: "provider.rate-limit", status: 429, message }))
    expect(result.action.kind).toBe("switch")
    if (result.action.kind !== "switch") throw new Error("unreachable")
    expect(modelKey(result.action.to)).toBe("opencode/free-1")
  })

  test("瞬时错误 ⇒ 跳过 free 段（退避用尽后落付费段）", () => {
    let state = createState()
    for (let i = 0; i < POLICY.maxSameModelRetries; i++) {
      const step = planSeg(state, HEAD, TRANSIENT)
      expect(step.action.kind).toBe("retry")
      state = step.state
    }
    const final = planSeg(state, HEAD, TRANSIENT)
    expect(final.action.kind).toBe("switch")
    if (final.action.kind !== "switch") throw new Error("unreachable")
    expect(modelKey(final.action.to)).toBe("p/paid-1")
  })

  test("已在 free 段内（经硬不可用切进来）+ 瞬时 ⇒ 换链落 free 段内的下一个（不回落付费段）", () => {
    // ① 硬不可用 ⇒ 切进 free 段（free-1）
    const entered = planSeg(createState(), HEAD, QUOTA)
    expect(entered.action.kind).toBe("switch")
    if (entered.action.kind !== "switch") throw new Error("unreachable")
    const inFreeModel = entered.action.to
    expect(modelKey(inFreeModel)).toBe("opencode/free-1")
    // ② 现在当前模型在链上的位置属 free 段 ⇒ 瞬时错误：退避用尽后仍在 free 段内换候选
    let state = { ...entered.state, sameModelRetries: POLICY.maxSameModelRetries }
    const final = planSeg(state, inFreeModel, TRANSIENT)
    expect(final.action.kind).toBe("switch")
    if (final.action.kind !== "switch") throw new Error("unreachable")
    expect(modelKey(final.action.to)).toBe("opencode/free-2")
  })

  test("已在 free 段内 + 瞬时 + free 段候选全冷却 ⇒ give-up（不回落付费段）", () => {
    const entered = planSeg(createState(), HEAD, QUOTA)
    expect(entered.action.kind).toBe("switch")
    if (entered.action.kind !== "switch") throw new Error("unreachable")
    const state = {
      ...entered.state,
      sameModelRetries: POLICY.maxSameModelRetries,
      cooldownUntil: new Map([["opencode/free-2", 9_999_999]]),
    }
    const result = planSeg(state, entered.action.to, TRANSIENT)
    expect(result.action.kind).toBe("give-up")
  })

  test("AC6（429 分支）：普通限流 + 段信息 ⇒ 退避用尽后落**付费段**（不落 free 段）", () => {
    const state = { ...createState(), rateLimitWaits: POLICY.maxRateLimitWaits }
    const result = planSeg(state, HEAD, err({ status: 429, message: "rate limit exceeded" }))
    expect(result.action.kind).toBe("switch")
    if (result.action.kind !== "switch") throw new Error("unreachable")
    expect(modelKey(result.action.to)).toBe("p/paid-1")
  })

  test("AC16（verifier 2026-12-15 finding）：主模型本身是免费模型 ⇒ **开局不算「在 free 档内」** ⇒ 瞬时空 free 段后仍落付费段", () => {
    // head 是 free-1（主模型 = 免费模型）；free 段还有 free-1/free-2
    const head = { providerID: "opencode", id: "free-1" }
    const built = buildChainWithTiers(head, FREE, PAID)
    expect(built.tiers[0], "链首（主模型）恒为 paid —— 它不属于任何段").toBe("paid")
    const state = { ...createState(), sameModelRetries: POLICY.maxSameModelRetries }
    const result = planSeg(state, head, TRANSIENT, built)
    expect(result.action.kind, "主模型是免费模型不该导致 give-up（改动前的回归）").toBe("switch")
    if (result.action.kind !== "switch") throw new Error("unreachable")
    expect(modelKey(result.action.to)).toBe("p/paid-1")
  })

  test("两态：硬不可用 + free 段全冷却 ⇒ 落付费段首候选（不是 give-up）", () => {
    const state = createState(
      new Map([
        ["opencode/free-1", 2_000_000],
        ["opencode/free-2", 2_000_000],
      ]),
    )
    const result = planSeg(state, HEAD, QUOTA)
    expect(result.action.kind).toBe("switch")
    if (result.action.kind !== "switch") throw new Error("unreachable")
    expect(modelKey(result.action.to)).toBe("p/paid-1")
  })

  test("free 段独立计数：free 段的切换不吃付费链的换链预算", () => {
    const first = planSeg(createState(), HEAD, QUOTA)
    expect(first.action.kind).toBe("switch")
    // 切进 free 段 ⇒ 只增 free 计数，付费链的 switches 保持 0
    expect(first.state.switches).toBe(0)
    expect(first.state.freeSwitches).toBe(1)
  })
})

describe("buildChainWithTiers — 段标记与付费归属优先去重（ADR D1）", () => {
  test("段标记与链等长；付费归属优先（同一模型在两段 ⇒ free 副本被丢弃）", () => {
    const built = buildChainWithTiers(
      { providerID: "paid0", id: "m0" },
      [{ providerID: "paid0", id: "dup" }, { providerID: "opencode", id: "only-free" }],
      [{ providerID: "paid0", id: "dup" }, { providerID: "paid0", id: "m1" }],
    )
    // 「dup」在两段都有（同一 provider+id）⇒ 按付费段归属 ⇒ free 副本被丢弃 ⇒ 它留在付费段位置
    expect(built.chain.map((m) => m.id)).toEqual(["m0", "only-free", "dup", "m1"])
    expect(built.tiers).toEqual(["paid", "free", "paid", "paid"])
    expect([...built.freeKeys].sort()).toEqual(["opencode/only-free"])
  })

  test("链首（主模型）的 tier **恒为 paid**；主模型即使是免费模型也不属于 free 段（AC16）", () => {
    const built = buildChainWithTiers(
      { providerID: "opencode", id: "only-free" },
      [{ providerID: "opencode", id: "only-free" }, { providerID: "opencode", id: "f2" }],
      [{ providerID: "paid0", id: "m1" }],
    )
    // ⚠ 「在 free 档内」的判据是**链上位置**（tiers[index]），不是「当前模型是免费模型」
    expect(built.chain.map((m) => m.id)).toEqual(["only-free", "f2", "m1"])
    expect(built.tiers).toEqual(["paid", "free", "paid"])
  })

  test("headTier=free：仅队列重排触发的重建保持当前模型在 free 段内", () => {
    const built = buildChainWithTiers(
      { providerID: "opencode", id: "f1" },
      [{ providerID: "opencode", id: "f2" }, { providerID: "opencode", id: "f1" }],
      [{ providerID: "paid0", id: "m1" }],
      "free",
    )
    expect(built.chain.map((m) => m.id)).toEqual(["f1", "f2", "m1"])
    expect(built.tiers).toEqual(["free", "free", "paid"])
    expect(built.freeKeys.has("opencode/f1")).toBe(true)
  })

  test("free 段缺省时：全部是 paid（行为与今天一致）", () => {
    const built = buildChainWithTiers({ providerID: "p", id: "m0" }, [], [{ providerID: "p", id: "m1" }])
    expect(built.tiers).toEqual(["paid", "paid"])
    expect(built.freeKeys.size).toBe(0)
  })

  test("成员集合与既有 buildChain 相同（段标记只改顺序与去重方向，不丢候选）", () => {
    const head = { providerID: "p", id: "m0" }
    const free = [{ providerID: "p", id: "dup" }, { providerID: "opencode", id: "f" }]
    const paid = [{ providerID: "p", id: "dup" }, { providerID: "p", id: "m1" }]
    const legacy = buildChain(head, [...free, ...paid])
    const built = buildChainWithTiers(head, free, paid)
    expect(new Set(built.chain.map(modelKey))).toEqual(new Set(legacy.map(modelKey)))
    // ⚠ **顺序会变**：既有 buildChain 是「首次出现即占位」⇒ 「dup」留在 free 段位置；
    //   新组链按**付费段归属优先** ⇒ 「dup」移到付费段位置（free 段不被它吃空）。
    expect(built.chain.map((m) => m.id)).toEqual(["m0", "f", "dup", "m1"])
    expect(built.tiers).toEqual(["paid", "free", "paid", "paid"])
  })
})

describe("parseConfig — handoff 段（第二刀）", () => {
  test("缺省 ⇒ enabled=false / confirmTimeoutMs=120000 / freezeTimeoutMs=600000", () => {
    const cfg = parseConfig({})
    expect(cfg.handoff).toEqual({ enabled: false, confirmTimeoutMs: 120_000, freezeTimeoutMs: 600_000 })
  })

  test("显式配置生效；非法数值回落默认", () => {
    const cfg = parseConfig({
      handoff: { enabled: true, confirmTimeoutMs: 5000, freezeTimeoutMs: -1 },
    })
    expect(cfg.handoff.enabled).toBe(true)
    expect(cfg.handoff.confirmTimeoutMs).toBe(5000)
    expect(cfg.handoff.freezeTimeoutMs).toBe(600_000)
  })

  test("真实配置 model-fallback.json：handoff 段存在且已启用", () => {
    const real = parseConfig(JSON.parse(readFileSync(new URL("../model-fallback.json", import.meta.url), "utf8")))
    expect(real.handoff.enabled).toBe(true)
    expect(real.handoff.confirmTimeoutMs).toBe(120_000)
    expect(real.handoff.freezeTimeoutMs).toBe(600_000)
  })
})

describe("pickPaidCandidate（AC7：付费段下一候选；跳过冷却；不得取 free）", () => {
  const free: ModelRef[] = [{ providerID: "free", id: "f1" }]
  const paid = {
    build: [
      { providerID: "paid", id: "p1" },
      { providerID: "paid", id: "p2" },
    ],
  }

  test("跳过冷却中的候选；不取 free 候选", () => {
    const cooldown = new Map<string, number>([["paid/p1", 9999]])
    const picked = pickPaidCandidate({ agent: "build", paid, free, cooldown, nowMs: 1000 })
    expect(picked).toEqual({ providerID: "paid", id: "p2" })
  })

  test("已建链：index 0 链头不得作为目标（即便 tier 标记为 paid）；free 候选集内的模型被排除", () => {
    const head = { providerID: "head", id: "h0" }
    const built = buildChainWithTiers(head, free, paid.build)
    const picked = pickPaidCandidate({ agent: "build", paid, free, built, cooldown: new Map(), nowMs: 1000 })
    expect(picked).toEqual({ providerID: "paid", id: "p1" })
  })

  test("同模型同时出现在 free 与 paid ⇒ 付费归属优先（不因 freeKeys 被排除）", () => {
    const overlapFree: ModelRef[] = [{ providerID: "paid", id: "p1" }]
    const overlapPaid = { build: [{ providerID: "paid", id: "p1" }] }
    const picked = pickPaidCandidate({ agent: "build", paid: overlapPaid, free: overlapFree, cooldown: new Map(), nowMs: 1000 })
    expect(picked).toEqual({ providerID: "paid", id: "p1" })
  })

  test("全部冷却 / 无候选 ⇒ null", () => {
    const cooldown = new Map<string, number>([
      ["paid/p1", 9999],
      ["paid/p2", 9999],
    ])
    expect(pickPaidCandidate({ agent: "build", paid, free, cooldown, nowMs: 1000 })).toBeNull()
  })
})
