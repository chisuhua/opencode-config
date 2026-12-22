/**
 * model-fallback 的**纯逻辑内核**（无 opencode 宿主依赖，可独立单元测试）。
 *
 * 宿主接线（session retry hook 注册）只在 plugins/model-fallback.ts。
 *
 * 设计依据（2026-11-06 architect 设计，用户选定 D 方案）：
 *  - OpenCode v2.2.5 没有原生"模型链"配置；agent.model 是单值。
 *  - 但 SessionDomain 暴露了 `retry` 钩子（含 error / attempt / decision）与
 *    `switchModel`，足以实现"失败 → 换链上下一个模型 → 重试"。
 *  - 宿主插件沙箱只提供 `effect` 与 `@opencode/plugin` 两个外部包；node 内置模块
 *    （node:fs / node:os / node:path）可用。本文件**不得依赖任何第三方 npm 包**。
 *
 * 三条硬约束：
 *  1. 只对"模型/服务不可用"类错误降级；上下文超长、内容策略、工具调用错误一律不降级。
 *  2. 链耗尽即放弃（decision.retry = false），不循环、不无限重试。
 *  3. 降级必须可见 —— 由 plugins 层记日志 + 触发 session.model.selected（TUI 模型指示器
 *     立即变化）；会话内 synthetic 通知是可选的（实测会多触发一轮模型调用，默认关闭）。
 */

export interface ModelRef {
  providerID: string
  /** 模型 id。对应 opencode 的 Model.Ref.id（不是 modelID） */
  id: string
  variant?: string
}

export interface RetryError {
  type: string
  message: string
  status?: number
  response?: { body: string }
  /** 上游建议的重试等待（毫秒） */
  retryAfterMs?: number
}

export type ErrorClass = "model-unavailable" | "transient" | "rate-limited" | "client-error"

export type FallbackAction =
  | { kind: "none" }
  | { kind: "retry"; delay: number }
  | { kind: "switch"; from: ModelRef; to: ModelRef; delay: number }
  | { kind: "give-up"; from: ModelRef; reason: string }

export interface FallbackPolicy {
  /** 同一模型上允许的瞬时错误重试次数，超过后换链 */
  maxSameModelRetries: number
  /** 429 且未给 retryAfterMs 时，允许的原地等待次数 */
  maxRateLimitWaits: number
  baseDelayMs: number
  maxDelayMs: number
  /** 判定为不可用的模型在该时长内会被跳过 */
  cooldownMs: number
}

export interface FallbackState {
  /** 当前模型在链上的下标；-1 表示不在链上（首次降级会落到链首） */
  index: number
  sameModelRetries: number
  rateLimitWaits: number
  /**
   * **付费段**的换链次数（换链预算 `chain.length * 2` 只数它）。
   *
   * ⚠ ADR D3：free 段的切换**独立计数**（`freeSwitches`）⇒ 免费档的抖动不会提前
   *   掐断付费链的推进（否则 free 段耗尽 ⇒ 付费链也走不动 ⇒ 会话直接死）。
   */
  switches: number
  /** **free 段**的换链次数（不占付费链的换链预算） */
  freeSwitches: number
  /** modelKey -> 冷却截止 epoch ms */
  cooldownUntil: Map<string, number>
}

export const DEFAULT_POLICY: FallbackPolicy = {
  maxSameModelRetries: 2,
  maxRateLimitWaits: 2,
  baseDelayMs: 500,
  maxDelayMs: 15_000,
  cooldownMs: 5 * 60_000,
}

/**
 * 默认**后备**候选（不含链头）：同型号优先、provider 分散。
 * 链头 = 该 agent 在 opencode.jsonc 里配置的模型，由宿主运行时注入（见 buildChain）。
 */
export const DEFAULT_FALLBACKS: Record<string, ModelRef[]> = {
  build: [
    // ⚠ **2026-12-03 换线**：原首选 `commandcode/deepseek/deepseek-v4.1-flash` 在本账号**额度耗尽**
    //   （429「insufficient credits」）⇒ 配置文件缺失时这条内置链会**复活死候选**（降级只会被 429 打断）。
    //   下列候选均经**实跑探针**确认可用（`opencode run --model <provider/model> --agent general`）。
    { providerID: "opencode-go", id: "deepseek-v4.1-flash" },
    { providerID: "minimax-cn", id: "MiniMax-M3.1-Flash" },
    { providerID: "kimi-code", id: "kimi-for-coding" },
    { providerID: "opencode-go", id: "minimax-m3.1-flash" },
  ],
}

export type NotifyMode = "log" | "synthetic"

/** 交接配置（ADR-model-fallback-handoff-tier D12 / 第二刀）。`enabled` **缺省 false**（交付即未启用）。 */
export interface HandoffConfig {
  enabled: boolean
  /** 新会话首条 assistant 消息确认窗口（毫秒） */
  confirmTimeoutMs: number
  /** 收尾态冻结超时（自标记写入起，无论是否有在途尝试 ⇒ 删除标记） */
  freezeTimeoutMs: number
}

export const DEFAULT_HANDOFF_CONFIG: HandoffConfig = {
  enabled: false,
  confirmTimeoutMs: 120_000,
  freezeTimeoutMs: 600_000,
}

export interface FallbackConfig {
  /** 每个 agent 的后备候选（链头由 agent 自身配置决定） */
  chains: Record<string, ModelRef[]>
  /**
   * **全局唯一**的免费档候选队列（所有 agent 共享；顺序即队列顺序，头部最先尝试）。
   *
   * ⚠ **必须显式解析**：`parseConfig` 只认已知键 ⇒ **未知键静默忽略** ⇒ 漏解析 ⇒
   *   配置里的 `free` 段**静默不生效**（功能看起来「配了但没反应」）。
   * ⚠ **无内置默认**（与 `chains` 不同）⇒ 缺省即空 ⇒ 没有 free 档 ⇒ 行为与今天一致。
   * ⚠ 旧格式 `{ "<agent>": [...] }` 由 `parseConfig` 合并去重为全局数组并记入 `warnings`。
   */
  free: ModelRef[]
  /** 配置兼容告警（如旧 `{agent: [...]}` 形态的 free 段）；由调用方记录日志，解析本身不打印。 */
  warnings: string[]
  policy: Partial<FallbackPolicy>
  notify: NotifyMode
  /** 交接段（缺省 ⇒ `enabled=false` 等默认值） */
  handoff: HandoffConfig
}

/**
 * 组装最终链：agent 自身配置的模型永远在链首，其余按候选顺序追加，去重。
 * 改 agent 的默认模型 = 改链头；改后备 = 改配置文件。
 */
export function buildChain(head: ModelRef | undefined, candidates: readonly ModelRef[]): ModelRef[] {
  const out: ModelRef[] = []
  const seen = new Set<string>()
  for (const model of [head, ...candidates]) {
    if (!model || !model.providerID || !model.id) continue
    const key = modelKey(model)
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ ...model })
  }
  return out
}

/** 链上某一候选所属的段（ADR D1 的两段模型）。 */
export type ChainTier = "free" | "paid"

/** 组链结果：链 + 段标记 + free 候选集合（`design.md` §1 的段模型）。 */
export interface BuiltChain {
  /** 有效链（去重后，顺序 = `[当前模型] + free 段 + 付费段`） */
  chain: ModelRef[]
  /** 与 `chain` 等长的段标记（索引对齐） */
  tiers: ChainTier[]
  /** free 段的成员 key 集合（= 去重后的 free 段）⇒ 判「当前模型是否在 free 档」 */
  freeKeys: Set<string>
}

/**
 * 组链 + 段标记（ADR D1 / D2 的数据基础）。
 *
 * **去重方向 = 付费段归属优先**：同一模型同时出现在 `free` 与 `paid` 时，**丢弃 free 段的副本**
 * ⇒ 该模型留在付费段位置 ⇒ 付费段扫描得到它、free 段不被它吃空。
 * ⚠ **这条是「功能静默为零」的主要来源**：若不按此方向去重，`chains` 里的同名模型会先占位
 *   ⇒ free 段被整段吃空 ⇒ 配了 free 段却毫无效果（而 fixture 单测全绿）。见 `design.md` §5。
 *
 * **链首的 tier** 由「链首是否属于 free 段」决定（`freeKeys`）⇒ 当前模型本身是免费模型时，
 * 位置规则（已在 free 段内 ⇒ 不回落付费段）据此生效。
 */
export function buildChainWithTiers(
  head: ModelRef | undefined,
  free: readonly ModelRef[],
  paid: readonly ModelRef[],
  headTier: ChainTier = "paid",
): BuiltChain {
  const paidKeys = new Set(paid.map(modelKey))
  // free 段里与付费段重复的成员被丢弃（付费段归属优先）
  const freeOnly = free.filter((model) => !paidKeys.has(modelKey(model)))
  const freeKeys = new Set(freeOnly.map(modelKey))

  const chain: ModelRef[] = []
  const tiers: ChainTier[] = []
  const seen = new Set<string>()
  const push = (model: ModelRef | undefined, tier: ChainTier): void => {
    if (!model || !model.providerID || !model.id) return
    const key = modelKey(model)
    if (seen.has(key)) return
    seen.add(key)
    chain.push({ ...model })
    tiers.push(tier)
  }

  // ⚠ **链首（主模型）默认恒为 paid**（2026-12-15 verifier 验收 finding）：链首是「当前模型」，
  //   不属于任何段。此前按 freeKeys 判定 ⇒ 主模型本身是免费模型的 agent（explore / librarian /
  //   title / context-builder）**开局即被判「在 free 档内」** ⇒ 瞬时错误永不回落付费段 ⇒
  //   回归（改动前会降级到付费候选）。
  //   ⇒ 「在 free 档内」的唯一判据 = **当前模型在链上的位置属于 free 段**（见 switchPlan）。
  //
  // `headTier: "free"` 的唯一用途：**该会话此前已在 free 段内、仅因全局 free 队列重排而重建链**
  //   （`plugins/model-fallback.ts` retry 钩子按旧链的 `tiers` 传入）。此时链首仍是 free 段成员
  //   ⇒ 瞬时错误 / 429 继续在 free 段内换候选，不误落付费段。首次建链 / 用户 `/model` 切过
  //   仍用默认 `"paid"`（同上 verifier 不变式）。
  if (head) push(head, headTier)
  if (head && headTier === "free") freeKeys.add(modelKey(head))
  for (const model of freeOnly) push(model, "free")
  for (const model of paid) push(model, "paid")
  return { chain, tiers, freeKeys }
}

/** 单个候选的严格解析（非法项 ⇒ null）。 */
function coerceModel(item: unknown): ModelRef | null {
  if (!item || typeof item !== "object") return null
  const m = item as Record<string, unknown>
  if (typeof m.providerID !== "string" || typeof m.id !== "string") return null
  if (!m.providerID || !m.id) return null
  const out: ModelRef = { providerID: m.providerID, id: m.id }
  if (typeof m.variant === "string" && m.variant.length > 0 && m.variant !== "default") out.variant = m.variant
  return out
}

function dedupeModels(models: readonly ModelRef[]): ModelRef[] {
  const out: ModelRef[] = []
  const seen = new Set<string>()
  for (const model of models) {
    const key = modelKey(model)
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ ...model })
  }
  return out
}

/** 解析用户配置文件；任何非法项一律忽略，不让坏配置炸掉插件加载。 */
export function parseConfig(raw: unknown): FallbackConfig {
  const result: FallbackConfig = {
    chains: {},
    free: [],
    warnings: [],
    policy: {},
    notify: "log",
    handoff: { ...DEFAULT_HANDOFF_CONFIG },
  }
  if (!raw || typeof raw !== "object") return result
  const source = raw as Record<string, unknown>

  if (source.notify === "synthetic") result.notify = "synthetic"

  // handoff 段（缺省 enabled=false；数值合法性：有限且 > 0，否则回落默认）
  const handoff = source.handoff
  if (handoff && typeof handoff === "object") {
    const h = handoff as Record<string, unknown>
    if (h.enabled === true) result.handoff.enabled = true
    const confirm = h.confirmTimeoutMs
    if (typeof confirm === "number" && Number.isFinite(confirm) && confirm > 0) result.handoff.confirmTimeoutMs = confirm
    const freeze = h.freezeTimeoutMs
    if (typeof freeze === "number" && Number.isFinite(freeze) && freeze > 0) result.handoff.freezeTimeoutMs = freeze
  }

  const policy = source.policy
  if (policy && typeof policy === "object") {
    const p = policy as Record<string, unknown>
    const numbers: Array<keyof FallbackPolicy> = [
      "maxSameModelRetries",
      "maxRateLimitWaits",
      "baseDelayMs",
      "maxDelayMs",
      "cooldownMs",
    ]
    for (const key of numbers) {
      const value = p[key]
      if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
        ;(result.policy as Record<string, number>)[key] = value
      }
    }
  }

  /** 逐 agent 收集候选（过滤非法项；空数组不落键 ⇒ 「该 agent 未配置」可判） */
  const collect = (raw: unknown): Record<string, ModelRef[]> => {
    const out: Record<string, ModelRef[]> = {}
    if (!raw || typeof raw !== "object") return out
    for (const [agent, list] of Object.entries(raw as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue
      const models = list.filter(
        (item): item is ModelRef =>
          !!item &&
          typeof item === "object" &&
          typeof (item as ModelRef).providerID === "string" &&
          typeof (item as ModelRef).id === "string",
      )
      if (models.length > 0) out[agent] = models.map((model) => ({ ...model }))
    }
    return out
  }

  result.chains = collect(source.chains)
  // `free` 段 = **全局数组**（全局唯一队列）；兼容旧 `{ agent: [...] }` 形态（合并去重 + 告警）
  const rawFree = source.free
  if (Array.isArray(rawFree)) {
    result.free = dedupeModels(rawFree.map(coerceModel).filter((m): m is ModelRef => m !== null))
  } else if (rawFree && typeof rawFree === "object") {
    const legacy = collect(rawFree)
    const merged: ModelRef[] = []
    for (const list of Object.values(legacy)) merged.push(...list)
    result.free = dedupeModels(merged)
    if (Object.keys(legacy).length > 0) {
      result.warnings.push(
        `free 使用了旧的按 agent 对象形态（已合并去重为全局队列，顺序 = 各 agent 首次出现顺序）；请改为全局数组 free: [...]`,
      )
    }
  } else if (rawFree !== undefined && rawFree !== null) {
    result.warnings.push(`free 段形态非法（既非数组也非对象）⇒ 已忽略`)
  }

  return result
}

/**
 * `free` 是**全局唯一队列**：
 *  - `isQueueMember(queue, model)`：失败模型是否属于该队列；
 *  - `mergeFreeQueue(seed, persisted)`：配置种子 + 磁盘持久化队列 ⇒ 有效队列
 *    （持久化顺序优先；只保留仍在种子里的成员；种子新增成员按种子顺序追加到队尾）；
 *  - `rotateFreeModel(queue, model)`：把失败模型移到队尾（非成员 / 单元素 ⇒ 不变）；
 *  - `sameFreeQueue(a, b)`：顺序是否一致（链缓存是否需重建的判据）；
 *  - `queueDocList(raw)` / `queueNeedsNormalization(seed, persisted)`：持久化文档形态解析 /
 *    「磁盘队列需按当前 seed 规范化回写」判据（防配置删成员后磁盘残留令重加复活历史位置）。
 */
export function isQueueMember(queue: readonly ModelRef[], model: ModelRef): boolean {
  const key = modelKey(model)
  return queue.some((m) => modelKey(m) === key)
}

export function sameFreeQueue(a: readonly ModelRef[], b: readonly ModelRef[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (modelKey(a[i]!) !== modelKey(b[i]!)) return false
  }
  return true
}

/** 持久化文档里的队列原始列表（数组形态 或 `{ schema, queue }`；非法形态 ⇒ null）。 */
export function queueDocList(raw: unknown): unknown[] | null {
  if (Array.isArray(raw)) return raw
  if (raw && typeof raw === "object" && Array.isArray((raw as { queue?: unknown }).queue)) {
    return (raw as { queue: unknown[] }).queue
  }
  return null
}

/**
 * 持久化文档是否与「按当前 seed 规范化后的队列」不一致（需要回写）：
 * 含已从 seed 移除的成员 / 非法项 / 重复项 / 顺序差异 ⇒ true；无文档（null）⇒ false。
 *
 * 用途：配置删除成员后若只在内存过滤、不回写磁盘，磁盘里的旧成员会一直留着 ⇒
 * 之后重新加回 seed 时会复活到历史位置，而不是按「新增成员追加队尾」语义入队。
 */
export function queueNeedsNormalization(seed: readonly ModelRef[], persisted: unknown): boolean {
  const list = queueDocList(persisted)
  if (list === null) return false
  const merged = mergeFreeQueue(seed, persisted)
  if (list.length !== merged.length) return true
  const coerced = list.map((item) => coerceModel(item)).filter((m): m is ModelRef => m !== null)
  return !sameFreeQueue(merged, coerced)
}

export function mergeFreeQueue(seed: readonly ModelRef[], persisted: unknown): ModelRef[] {
  const seedModels = dedupeModels(seed.map((m) => coerceModel(m)).filter((m): m is ModelRef => m !== null))
  const seedByKey = new Map(seedModels.map((m) => [modelKey(m), m]))
  const rawList: unknown[] = queueDocList(persisted) ?? []
  const out: ModelRef[] = []
  const seen = new Set<string>()
  for (const item of rawList) {
    const parsed = coerceModel(item)
    if (!parsed) continue
    const key = modelKey(parsed)
    if (seen.has(key)) continue
    const seedModel = seedByKey.get(key)
    if (!seedModel) continue // 已从配置种子移除 ⇒ 从队列丢弃
    seen.add(key)
    out.push({ ...seedModel })
  }
  for (const model of seedModels) {
    const key = modelKey(model)
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ ...model })
  }
  return out
}

export function rotateFreeModel(queue: readonly ModelRef[], model: ModelRef): ModelRef[] {
  const key = modelKey(model)
  const copy = queue.map((m) => ({ ...m }))
  const index = copy.findIndex((m) => modelKey(m) === key)
  if (index === -1 || copy.length <= 1) return copy
  if (index === copy.length - 1) return copy
  const [item] = copy.splice(index, 1)
  copy.push(item!)
  return copy
}

export function modelKey(model: ModelRef): string {
  return `${model.providerID}/${model.id}`
}

/** 两段候选合并的结果（ADR D1）。 */
export interface MergedCandidates {
  /** **全局**免费档队列（只来自配置；**无内置默认** ⇒ 缺省即空） */
  free: ModelRef[]
  /** 每个 agent 的**付费**候选（配置覆盖内置默认） */
  paid: Record<string, ModelRef[]>
}

/**
 * 付费候选里出现过的全部 agent 名（升序去重）。
 *
 * ⚠ **抽成内核函数的理由**：这行以前写在插件的加载日志里、直接引用插件内的局部变量 ⇒
 *   该变量一旦被改名 / 被解构掉，**加载日志行会在 `setup()` 里抛错** ⇒
 *   **宿主加载插件失败 ⇒ 整个降级机制消失**（而仓内单测全绿 —— 真实事故 2026-12-15）。
 *   放进内核 + 单测 ⇒ 这类「接线层静默失效」有机械判据。
 */
export function agentIds(merged: MergedCandidates): string[] {
  return [...new Set(Object.keys(merged.paid))].sort()
}

/**
 * 两段候选合并（ADR D1）：`free` 段（全局免费队列）与 `paid` 段（按 agent 的付费链）。
 *
 * ⚠ **落在内核而不是插件**：插件里的合并函数是**模块私有**的 ⇒ 宿主层「该 agent 是否有候选」
 *   的判定**无法被单测覆盖** ⇒ 只配了 `free` 的 agent 曾被整段跳过（early return）而**无任何红灯**。
 *   移到内核才可机判（ADR D13：free 段对所有 agent 生效）。
 */
export function mergedCandidates(config: FallbackConfig): MergedCandidates {
  const free = config.free.map((model) => ({ ...model }))
  const paid: Record<string, ModelRef[]> = {}
  for (const [agent, list] of Object.entries(DEFAULT_FALLBACKS)) {
    paid[agent] = list.map((model) => ({ ...model }))
  }
  for (const [agent, list] of Object.entries(config.chains)) {
    paid[agent] = list.map((model) => ({ ...model }))
  }
  return { free, paid }
}

export function formatModel(model: ModelRef): string {
  return modelKey(model)
}

/**
 * 交接目标模型（AC7）：**付费段下一候选** —— 必须不属于 free 段候选集，
 * 并沿用既有链推进语义（**跳过冷却中的候选**）。
 * 候选来源：已建链的付费段（index 0 链头除外）∪ `paid[agent]`（去重）。
 */
export function pickPaidCandidate(input: {
  agent: string
  paid: Record<string, ModelRef[]>
  free: readonly ModelRef[]
  built?: BuiltChain
  cooldown: Map<string, number>
  nowMs: number
}): ModelRef | null {
  const candidates: ModelRef[] = []
  const paidKeys = new Set<string>()
  if (input.built) {
    input.built.chain.forEach((m, i) => {
      if (i > 0 && input.built!.tiers[i] === "paid") {
        candidates.push(m)
        paidKeys.add(modelKey(m))
      }
    })
  }
  for (const m of input.paid[input.agent] ?? []) {
    paidKeys.add(modelKey(m))
    if (!candidates.some((x) => modelKey(x) === modelKey(m))) candidates.push(m)
  }
  // 去重以付费段归属优先（ADR D1）：同一模型两段都写 ⇒ 归属付费段 ⇒ 不得被 freeKeys 排除
  const freeKeys = new Set((input.free ?? []).map(modelKey).filter((k) => !paidKeys.has(k)))
  for (const m of candidates) {
    const key = modelKey(m)
    if (freeKeys.has(key)) continue
    const until = input.cooldown.get(key)
    if (until !== undefined && until > input.nowMs) continue
    return m
  }
  return null
}

/**
 * 创建会话状态。`cooldownUntil` 可传入**跨会话共享**的 Map —— 某个 provider 挂了
 * 对所有会话都是挂了，冷却表应当是进程级的，不该每个 session 各一份。
 */
export function createState(cooldownUntil: Map<string, number> = new Map()): FallbackState {
  return { index: -1, sameModelRetries: 0, rateLimitWaits: 0, switches: 0, freeSwitches: 0, cooldownUntil }
}

/** 新用户轮开始时重置推进状态，但保留冷却表（避免立刻再撞刚失败的模型）。 */
export function resetState(state: FallbackState): FallbackState {
  return {
    index: -1,
    sameModelRetries: 0,
    rateLimitWaits: 0,
    switches: 0,
    freeSwitches: 0,
    cooldownUntil: state.cooldownUntil,
  }
}

/** 明确不可降级：内容策略 / 拒绝回答。命中即短路，哪怕文案里带 forbidden。 */
// 注意：不能把裸 "forbidden" 算进来 —— provider 的 403 Forbidden（订阅未配置等）
// 恰恰是要降级的场景。只有出现 policy / content / safety 这类"被拒绝"语义才短路。
const CONTENT_POLICY_PATTERN =
  /(content[ _-]?polic|safety|moderation|policy[ _-]?violation|policy[ _-]?(forbidden|denied|reject|block)|(forbidden|denied|reject|block).{0,20}policy|refused to (answer|comply))/i
/** 明确不可降级：上下文 / 输入长度超限。该压缩上下文，不是模型坏了。 */
const CONTEXT_LIMIT_PATTERN =
  /(context[ _-]?(length|window|limit)|maximum context|context_length_exceeded|too many tokens|token[ _-]?limit|input[ _-]?too[ _-]?long|prompt[ _-]?too[ _-]?long|max_tokens|request too large)/i
/**
 * 订阅 / 额度耗尽型硬失败：换模型才有意义（原地等也等不来）。
 *
 * ⚠ **额度系词条一律归本条**（`quota exceeded` / `insufficient[ _-]?(quota|balance|credit)`）
 *   —— `RATE_LIMIT_PATTERN` **不**收额度词条。
 *   理由（ADR D2 载荷表）：额度耗尽是「付费墙」⇒ 必须进 **free 段**；而速率限流是「等一会儿就好」
 *   ⇒ 应当原地退避重试。若两者混在同一类，要么额度耗尽永远进不了 free 段（继续烧付费额度），
 *   要么速率限流被误升级成硬失败（跳过退避、直接换链）。
 *   ⚠ 2026-12-14 改：原 `RATE_LIMIT_PATTERN` 认 `quota exceeded`、`insufficient` 只认空格形态
 *   ⇒ 三种常见写法落两个类（实测 `insufficient_quota` / `quota exceeded` 均落 `rate-limited`）。
 *   ⚠ 中文「用量上限」要求带套餐/账户语义（如 `Token Plan 用量上限` / `套餐用量上限`）
 *   ⇒ 避免把「每分钟用量上限」这类瞬时限流或「请求用量上限」这类上下文超限误归硬失败。
 */
const SUBSCRIPTION_PATTERN =
  /(subscription (quota|not (configured|active|enabled)|expired)|quota exceeded|insufficient[ _-]?(quota|balance|credit)|not configured subscription|订阅额度|未配置订阅|额度不足|(?:token plan|套餐|账户|账号)[^。；;\n]{0,16}用量上限)/i
/**
 * 通用「用量 / 配额耗尽」文案（2026-12-22 真实日志补全）：
 *   - `Free usage limit reached. This workspace has OpenCode Go: ...`（`provider.quota/429`）
 *   - `Free usage limit reached. Connect a provider or subscribe to ...`（`provider.free-limit/429`）
 *   - `You've reached your weekly (7-day) usage limit...` / `5-hour usage limit`（`provider.quota/429`）
 * ⚠ **不得**匹配普通速率限流文案（`rate limit` / `too many requests`）—— 那是可退避的瞬时类。
 */
const USAGE_LIMIT_PATTERN =
  /(usage[ _-]?limit[ _-]?(?:reached|exceeded)|(?:reached|exceeded)[^.\n]{0,40}usage[ _-]?limit|free[ _-]?limit[ _-]?(?:reached|exceeded))/i
/**
 * 宿主内部错误类型本身就是额度耗尽信号：`provider.quota` / `provider.free-limit`
 * ⇒ 即使 message 为空也归 `model-unavailable`（真实日志里这两类均为额度/配额耗尽）。
 * ⚠ 不含 `provider.rate-limit`（那是速率限流类）。
 */
const QUOTA_ERROR_TYPE_PATTERN = /^(?:provider\.)?(?:quota|free[ _-]?limit)$/i
/** 明确的模型级信号：只在文案直接点名"模型"时才命中，泛化的 forbidden/unauthorized 不算。 */
const MODEL_UNAVAILABLE_PATTERN =
  /(model[ _-]?(not[ _-]?(found|available|supported|enabled|exist)|does not exist|unavailable)|no such model|unknown[ _-]?model|invalid[ _-]?model|unsupported[ _-]?model|model_not_found|model[ _-]?disabled)/i
/**
 * 变体不可用：宿主报 `VariantUnavailableError: Variant unavailable for <provider>/<model>: <variant>`。
 * 文案里没有 "model unavailable"（中间隔着 `Variant`）⇒ 上面的 MODEL_UNAVAILABLE_PATTERN 不命中 ⇒
 * 会被归成 client-error、不触发降级。
 *
 * ⚠ **作用域（2026-12-09 oracle 指出）**：本分类只在 `session.retry` 钩子收到的错误上生效。
 *   `VariantUnavailableError` 若在**模型解析阶段**抛出（`SessionContext.load`，早于 retry 钩子）
 *   ⇒ 这里**接不住**（与 `ModelUnavailableError` 同）。该情形的正确修法在配置侧：不要给未声明
 *   `variants` 的模型 pin 变体（见 `docs/model-fallback-usage.md` §6.1）。保留本模式用于
 *   **请求期** provider 返回的 variant 错误。
 */
const VARIANT_UNAVAILABLE_PATTERN =
  /(variant[ _-]?(not[ _-]?(found|available|supported|enabled|exist)|does not exist|unavailable)|no such variant|unknown[ _-]?variant|invalid[ _-]?variant|unsupported[ _-]?variant)/i
/**
 * 速率限流：等一会儿就好 ⇒ 原地退避重试（`maxRateLimitWaits`）后才换链。
 * ⚠ **不收额度词条**（`quota exceeded` / `insufficient quota` 等归 `SUBSCRIPTION_PATTERN`）——
 *   否则「付费墙」会被当成「等一下就好」⇒ 永远进不了 free 段。
 */
const RATE_LIMIT_PATTERN = /(rate[ _-]?limit|too many requests|并发.{0,4}限|限流)/i
const TRANSIENT_PATTERN =
  /(network|timeout|timed out|econn|socket|fetch failed|connection (reset|refused)|overloaded|service unavailable|internal server|bad gateway|gateway timeout)/i

/**
 * 错误分类。判定顺序刻意固定：
 *   1. 明确的"不可降级"信号（内容策略 / 上下文超限）先短路 —— 换弱模型重试这些
 *      既无意义又危险（上下文超限该走 compaction，内容策略该直接报错）。
 *   2. 订阅/额度硬失败 → 模型不可用（换模型才有意义）。
 *   3. 明确的模型级文案 → 模型不可用。
 *   4. 限流文案 → 限流。
 *   5. HTTP 状态兜底。
 *   6. 其余 → client-error（不降级）。
 */
export function classifyError(error: RetryError): ErrorClass {
  const text = `${error.type ?? ""} ${error.message ?? ""}`

  if (CONTENT_POLICY_PATTERN.test(text)) return "client-error"
  if (CONTEXT_LIMIT_PATTERN.test(text)) return "client-error"
  if (QUOTA_ERROR_TYPE_PATTERN.test(error.type ?? "")) return "model-unavailable"
  if (USAGE_LIMIT_PATTERN.test(text)) return "model-unavailable"
  if (SUBSCRIPTION_PATTERN.test(text)) return "model-unavailable"
  if (MODEL_UNAVAILABLE_PATTERN.test(text)) return "model-unavailable"
  if (VARIANT_UNAVAILABLE_PATTERN.test(text)) return "model-unavailable"
  if (RATE_LIMIT_PATTERN.test(text)) return "rate-limited"

  const status = error.status
  if (status === 429) return "rate-limited"
  if (status === 401 || status === 403 || status === 404) return "model-unavailable"
  if (status === 408) return "transient"
  if (typeof status === "number" && status >= 500) return "transient"
  if (status === 400 || status === 413 || status === 422) return "client-error"

  if (TRANSIENT_PATTERN.test(text)) return "transient"
  return "client-error"
}

function backoff(attempt: number, policy: FallbackPolicy): number {
  const n = Math.max(1, attempt)
  return Math.min(policy.baseDelayMs * 2 ** (n - 1), policy.maxDelayMs)
}

export function indexOfModel(chain: readonly ModelRef[], model: ModelRef): number {
  const key = modelKey(model)
  return chain.findIndex((candidate) => modelKey(candidate) === key)
}

function currentIndex(state: FallbackState, chain: readonly ModelRef[], model: ModelRef): number {
  const found = indexOfModel(chain, model)
  return found !== -1 ? found : state.index
}

/**
 * 段扫描结果（ADR D2 的两态 + 三态）：
 * - `hit`：**首选段**内命中的下标；
 * - `otherHit`：首选段内没有可用候选，但**另一段**还有 ⇒ 「段耗尽」（可回落）；
 * - 两者皆无 ⇒ 「全链耗尽」⇒ give-up。
 */
interface SegmentScan {
  hit?: number
  otherHit?: number
}

/**
 * 段感知候选扫描（ADR D2）。
 *
 * - **只在首选段内**选下一个未冷却候选；走到段尾后**在段内绕回**（跳过当前模型与冷却中的候选）；
 * - 首选段内没有 ⇒ 再看**另一段**（`otherHit`）⇒ 调用方据此区分「段耗尽」与「全链耗尽」。
 *
 * ⚠ **段内绕回保留了既有「绕回链首」的语义**：链首的段归属由 `freeKeys` 判定 ⇒ 典型形态
 *   （当前模型是付费模型）下链首属付费段 ⇒ 付费段绕回会经过它。
 * ⚠ **无段信息时（`tiers` 缺省）全部按 `paid` 处理** ⇒ 行为与今天一致（向后兼容）。
 */
function scanSegments(
  state: FallbackState,
  chain: readonly ModelRef[],
  fromIndex: number,
  now: number,
  tiers: readonly ChainTier[] | undefined,
  prefer: ChainTier,
): SegmentScan {
  const tierAt = (i: number): ChainTier => (tiers && tiers[i] === "free" ? "free" : "paid")
  const scan = (want: ChainTier): number | undefined => {
    const start = fromIndex < 0 ? -1 : fromIndex
    for (let step = 1; step <= chain.length; step++) {
      const i = (start + step + chain.length) % chain.length
      if (i === fromIndex) continue
      if (tierAt(i) !== want) continue
      const key = modelKey(chain[i])
      const until = state.cooldownUntil.get(key) ?? 0
      if (until <= now) return i
    }
    return undefined
  }
  const hit = scan(prefer)
  if (hit !== undefined) return { hit }
  const other: ChainTier = prefer === "free" ? "paid" : "free"
  const otherHit = scan(other)
  return otherHit !== undefined ? { otherHit } : {}
}

export interface RetryInput {
  state: FallbackState
  chain: readonly ModelRef[]
  model: ModelRef
  error: RetryError
  now: number
  policy?: FallbackPolicy
  /**
   * 链的**段标记**（与 `chain` 等长；ADR D1）。
   *
   * ⚠ **缺省 = 无段信息** ⇒ 全部候选按 `paid` 处理 ⇒ 行为与今天一致（向后兼容）。
   */
  tiers?: readonly ChainTier[]
}

export interface RetryPlan {
  action: FallbackAction
  state: FallbackState
  /** 本次决策要写入冷却表的条目（modelKey -> 截止 epoch ms）。由调用方落盘，保持本函数纯。 */
  cooldown: Map<string, number>
}

/**
 * 纯函数决策：不修改入参 state，返回新 state。
 *
 * 调用方（plugins 层）在 `switchModel` 成功后采用 nextState；失败则保留旧 state
 * 并自行降级为 retry（见 plugins/model-fallback.ts）。
 */
export function planRetry(input: RetryInput): RetryPlan {
  const policy = input.policy ?? DEFAULT_POLICY
  const state = cloneState(input.state)
  const chain = input.chain
  const cls = classifyError(input.error)

  if (cls === "client-error") {
    return { action: { kind: "none" }, state, cooldown: new Map() }
  }

  const index = currentIndex(state, chain, input.model)

  if (cls === "rate-limited") {
    if (state.rateLimitWaits < policy.maxRateLimitWaits) {
      const delay = input.error.retryAfterMs ?? backoff(state.rateLimitWaits + 1, policy)
      if (delay <= policy.maxDelayMs) {
        state.rateLimitWaits += 1
        return { action: { kind: "retry", delay }, state, cooldown: new Map() }
      }
    }
    return switchPlan(state, chain, index, input, policy, cls)
  }

  if (cls === "transient") {
    if (state.sameModelRetries < policy.maxSameModelRetries) {
      state.sameModelRetries += 1
      return {
        action: { kind: "retry", delay: backoff(state.sameModelRetries, policy) },
        state,
        cooldown: new Map(),
      }
    }
    return switchPlan(state, chain, index, input, policy, cls)
  }

  // model-unavailable：不原地重试，直接换链
  return switchPlan(state, chain, index, input, policy, cls)
}

/**
 * 换链决策（段选择 + 两态处理；ADR D2 / D3）。
 *
 * **选段规则**（见 `design.md` §2）：
 *
 * | 错误类 | 当前模型在链上的位置 ∈ free 段 | 首选段 | 段耗尽时 |
 * |---|---|---|---|
 * | `model-unavailable`（硬不可用） | 任意 | **free** | **落另一段**（付费段） |
 * | `transient` / `rate-limited` | 是（经降级进入 free 段） | free | **give-up**（不回落付费段） |
 * | `transient` / `rate-limited` | 否（含链首 / 主模型） | **paid** | **give-up**（跳过 free 段） |
 */
function switchPlan(
  state: FallbackState,
  chain: readonly ModelRef[],
  index: number,
  input: RetryInput,
  policy: FallbackPolicy,
  cls: ErrorClass,
): RetryPlan {
  const from = input.model
  // 冷却条目不在这里落盘：交给调用方写进进程级冷却表，保持本函数纯
  const cooldown = new Map<string, number>([
    [modelKey(from), input.now + policy.cooldownMs],
  ])

  // 防止状态漂移导致无限换链（预算只数**付费段**的切换 ⇒ free 段不挤占它）
  if (state.switches >= chain.length * 2) {
    return {
      action: { kind: "give-up", from, reason: "switch budget exhausted" },
      state,
      cooldown,
    }
  }

  // 「已在 free 档内」= **当前模型在链上的位置属于 free 段**（不是「当前模型是免费模型」——
  //   主模型本身是免费模型的 agent 因此不再被误判，verifier 2026-12-15 finding）
  const inFree = !!input.tiers && index >= 0 && input.tiers[index] === "free"
  const prefer: ChainTier = cls === "model-unavailable" || inFree ? "free" : "paid"
  // 硬不可用才允许「首选段耗尽 ⇒ 落另一段」；位置规则（已在 free 档）**不回落**付费段
  const allowOtherSegment = cls === "model-unavailable"

  const scan = scanSegments(state, chain, index, input.now, input.tiers, prefer)
  let target = scan.hit
  if (target === undefined && scan.otherHit !== undefined && allowOtherSegment) {
    target = scan.otherHit
  }
  if (target === undefined) {
    const reason =
      scan.otherHit !== undefined
        ? `${prefer === "free" ? "free" : "付费"} 段耗尽（不回落另一段）`
        : "no available fallback model"
    return {
      action: { kind: "give-up", from, reason },
      state,
      cooldown,
    }
  }

  state.index = target
  // ⚠ ADR D3：free 段的切换**独立计数** ⇒ 不吃付费链的换链预算
  if (input.tiers && input.tiers[target] === "free") {
    state.freeSwitches += 1
  } else {
    state.switches += 1
  }
  state.sameModelRetries = 0
  state.rateLimitWaits = 0
  return { action: { kind: "switch", from, to: chain[target], delay: 0 }, state, cooldown }
}

function cloneState(state: FallbackState): FallbackState {
  return {
    index: state.index,
    sameModelRetries: state.sameModelRetries,
    rateLimitWaits: state.rateLimitWaits,
    switches: state.switches,
    freeSwitches: state.freeSwitches,
    // 冷却表按引用共享：决策是纯函数，但冷却语义是进程级的
    cooldownUntil: state.cooldownUntil,
  }
}

