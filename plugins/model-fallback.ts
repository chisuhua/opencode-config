/**
 * model-fallback 宿主接线：把 session 的 retry 钩子接到纯逻辑内核上。
 *
 * 只做三件事：
 *  1. 注册 `retry` 钩子：失败 → 决策 →（必要时）switchModel → 重试
 *  2. 注册 `prompt` 钩子：新用户轮重置降级状态（冷却表保留，避免立刻再撞同一模型）
 *  3. 记录每次切换（stderr + `~/.local/share/opencode/model-fallback.log`）
 *
 * 配置来源（优先级由高到低）：
 *  1. 环境变量 `MODEL_FALLBACK_CONFIG` 指向的 JSON 文件
 *  2. `~/.config/opencode/model-fallback.json`
 *  3. 内置默认值（lib/model-fallback-core.ts 的 DEFAULT_FALLBACKS）
 *
 * 文件格式：
 *   {
 *     "chains":  { "build": [{ "providerID": "minimax-cn", "id": "MiniMax-M3.1-Flash" }] },
 *     "free":    { "build": [{ "providerID": "opencode", "id": "deepseek-v4.1-flash-free" }] },
 *     "policy":  { "maxSameModelRetries": 2, "maxRateLimitWaits": 2, "cooldownMs": 300000 },
 *     "notify":  "log"
 *   }
 *
 * 链头不单独配：**失败时正在用的那个模型就是链首**（即 agent 的默认模型，或用户
 * 临时 /model 切过去的模型），文件里的 chains 是它后面的后备候选。
 *
 * **两段链（ADR D1）**：有效链 = `[当前模型] + free 段 + 付费段（chains）`。
 *  - `free` 段 = **免费档**候选（无内置默认 ⇒ 缺省即空 ⇒ 该 agent 无 free 档）。
 *  - 硬不可用（额度耗尽 / 401·403·404 / model-not-found）⇒ **先落 free 段**；
 *    瞬时错误与普通限流 ⇒ **跳过** free 段（原地退避后落付费段）。
 *  - ⚠ **去重以付费段归属优先**：同一模型同时出现在两段 ⇒ free 段副本被丢弃
 *    ⇒ 留在 `chains` 里的同名模型会**吃空** free 段（配了但没反应）⇒ 迁移时必须从 chains 移除。
 *
 * 可见性：切换模型会触发 session.model.selected，TUI 的模型指示器会立即变化；
 * 另有日志可追溯。默认**不**发 synthetic 消息 —— 实测它会被当作新输入再触发一轮
 * 模型调用，并在 prompt 钩子里重置降级状态（notify: "synthetic" 可显式开启）。
 *
 * 纯逻辑（分类 / 链推进 / 冷却 / 组链）全部在 lib/model-fallback-core.ts，可单测。
 *
 * 运行时装载约束：宿主插件沙箱只提供 `effect` 与 `@opencode/plugin` 两个外部包，
 * 但 **node 内置模块（node:fs / node:os / node:path）可用**（实测 e2e 通过）；
 * 相对路径 import 同目录的 ../lib/*.ts 也可用。
 */
import { appendFileSync, mkdirSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"

import { Plugin } from "@opencode/plugin"
import { canonicalRoot } from "../lib/delegate-core.ts"
import { readSessionPartition, resolveRole, type Role } from "../lib/role-identity.ts"
import { leaseKey, readClaims } from "../lib/role-lease.ts"
import {
  checkHandoffFeasibility,
  enterFreePhase,
  expireFreePhaseIfStale,
  isFreePhaseFrozen,
  isWithinHandoffLimits,
  readFreePhaseMarker,
  removeFreePhase,
  runHandoff,
  type HandoffFeasibility,
  type HandoffOutcome,
} from "../lib/handoff.ts"
import {
  DEFAULT_POLICY,
  agentIds,
  buildChainWithTiers,
  createState,
  formatModel,
  indexOfModel,
  mergedCandidates,
  modelKey,
  parseConfig,
  pickPaidCandidate,
  planRetry,
  resetState,
  type BuiltChain,
  type FallbackPolicy,
  type FallbackState,
  type ModelRef,
  type NotifyMode,
  type RetryError,
} from "../lib/model-fallback-core.ts"

const LOG_PREFIX = "[model-fallback]"
const LOG_DIR = path.join(homedir(), ".local", "share", "opencode")
const LOG_FILE = path.join(LOG_DIR, "model-fallback.log")
const CONFIG_ENV = "MODEL_FALLBACK_CONFIG"
const DEFAULT_CONFIG_PATH = path.join(homedir(), ".config", "opencode", "model-fallback.json")
/** 空闲超过该时长的 session 状态被淘汰，避免长驻 server 下 Map 单调增长。 */
const SESSION_TTL_MS = 30 * 60_000

/**
 * 插件按 location 重复 setup（同一进程可能为多个 location 各建一份 hook）。
 * 状态因此放在**模块级**：多份 hook 共享同一份 session 状态与冷却表，
 * 并用事件级标记保证同一个 retry 事件只被处理一次。
 */
const states = new Map<string, FallbackState>()
/** 每个 session 的降级链（首次失败时按"当时正在用的模型"构链；含段标记） */
const chains = new Map<string, BuiltChain>()
/** 进程级冷却表：provider 挂了就是挂了，不该每个 session 各记一份 */
const cooldown = new Map<string, number>()
/** sessionID -> 最近活跃时间，用于淘汰过期状态 */
const touched = new Map<string, number>()
/** 插件在 server 启动时加载；启动日志只打一次 */
let announced = false

/** 交接收尾指令已注入的会话（每会话一次；避免每轮重发） */
const handoffInstructed = new Set<string>()
/** 交接进行中的会话（同进程并发保护；盘级还有 marker） */
const handoffInFlight = new Set<string>()
/** 已切到 free 段的会话（用户手动 /model 切回不可观测 ⇒ 仅在本插件观测到的切换上维护） */
const freeTierSessions = new Map<string, ModelRef>()

export default Plugin.define({
  id: "model-fallback",
  async setup(ctx: any) {
    const log = (line: string) => {
      const text = `${new Date().toISOString()} ${line}\n`
      try {
        mkdirSync(LOG_DIR, { recursive: true })
        appendFileSync(LOG_FILE, text)
      } catch {
        // 日志失败不能影响重试链路
      }
      try {
        console.error(`${LOG_PREFIX} ${line}`)
      } catch {
        // 同上
      }
    }

    const config = parseConfig(loadConfig())
    const policy: FallbackPolicy = { ...DEFAULT_POLICY, ...config.policy }
    const notifyMode: NotifyMode = config.notify
    // ⚠ 合并逻辑在**内核**（可单测）⇒ 只配了 `free` 段的 agent 也不会被整段跳过
    const { free, paid } = mergedCandidates(config)
    const handoffCfg = config.handoff

    // ── handoff（第二刀：ADR-model-fallback-handoff-tier）────────────────────
    const rootsFor = async (sessionID: string): Promise<{ stateRoot: string; workRoot: string; session: any } | null> => {
      try {
        const get = (ctx as any).session?.get
        if (typeof get !== "function") return null
        const session = await get({ sessionID })
        const cwd = session?.location?.directory
        if (typeof cwd !== "string" || cwd.length === 0) return null
        const { stateRoot, workRoot } = canonicalRoot(cwd)
        return { stateRoot, workRoot, session }
      } catch (e: any) {
        log(`handoff: 取会话根失败 (${sessionID}): ${String(e?.message ?? e)}`)
        return null
      }
    }

    /** `pair.json` 可读性（缺失视作空表可读；损坏 / 读失败 ⇒ 不可读 ⇒ fail-closed）。 */
    const readPairInfo = (stateRoot: string): { readable: boolean; has: (sid: string) => boolean } => {
      try {
        const raw = readFileSync(path.join(stateRoot, ".rddf", "state", "pair.json"), "utf8")
        const doc = JSON.parse(raw)
        if (!doc || typeof doc !== "object") return { readable: false, has: () => false }
        const pairs = doc.pairs && typeof doc.pairs === "object" ? doc.pairs : {}
        return { readable: true, has: (sid) => sid in pairs }
      } catch (e: any) {
        if (e?.code === "ENOENT") return { readable: true, has: () => false }
        return { readable: false, has: () => false }
      }
    }

    /** 付费段下一候选（跳过冷却中的候选；不得取 free 段候选）。 */
    const pickPaidTarget = (agent: string, sessionID: string): ModelRef | null => {
      return pickPaidCandidate({
        agent,
        paid,
        free,
        built: chains.get(sessionID),
        cooldown,
        nowMs: Date.now(),
      })
    }

    const computeFeasibility = async (
      sessionID: string,
      agent: string,
    ): Promise<{
      stateRoot: string
      workRoot: string
      session: any
      role: Role | null
      feasibility: HandoffFeasibility
    } | null> => {
      const r = await rootsFor(sessionID)
      if (!r) return null
      const pair = readPairInfo(r.stateRoot)
      let partitionRoleClass: string | null = null
      try {
        partitionRoleClass = readSessionPartition(r.stateRoot, sessionID)?.roleClass ?? null
      } catch {
        partitionRoleClass = null
      }
      const isBuildMain = agent === "build" && !r.session?.parentID && !pair.has(sessionID) && !partitionRoleClass
      const resolved = resolveRole({
        stateRoot: r.stateRoot,
        globalRoot: homedir(),
        sessionID,
        agent,
      })
      // 告警（保守 no-role）⇒ null ⇒ 预检不过。
      // default 落 general 与 role-gate 同口径（该会话按 general 放行并有写权）；是否可继承
      // 仍由下方租约校验把关（必须持 active 的本会话 general 租约）。
      const role: Role | null = resolved.warning ? null : (resolved.role as Role)
      const claims = readClaims(r.stateRoot)
      let leaseHolderOk = false
      if (!claims.corrupt && role && role !== "no-role") {
        const claim = claims.file.claims[leaseKey(r.workRoot, role)]
        leaseHolderOk = !!claim && claim.state === "active" && claim.session_id === sessionID
      }
      const feasibility: HandoffFeasibility = {
        enabled: handoffCfg.enabled,
        pairReadable: pair.readable,
        role: role ?? null,
        leaseHolderOk,
        limitsOk: isWithinHandoffLimits(r.stateRoot, sessionID, Date.now()),
        isBuildMainSession: isBuildMain,
      }
      return { ...r, role, feasibility }
    }

    const onEnteredFreeTier = async (sessionID: string, agent: string, to: ModelRef): Promise<void> => {
      freeTierSessions.set(sessionID, { ...to })
      if (!handoffCfg.enabled) {
        log(`handoff: handoff.enabled=false ⇒ 不冻结（free 收尾照常）；session=${sessionID}`)
        return
      }
      const info = await computeFeasibility(sessionID, agent)
      if (!info) return
      const check = checkHandoffFeasibility(info.feasibility)
      const target = pickPaidTarget(agent, sessionID)
      if (!check.ok || !target) {
        log(
          `handoff: 预检不过 ⇒ 不冻结（${[...check.failures, ...(target ? [] : ["付费段无可选候选"])].join("; ")}）；session=${sessionID}`,
        )
        return
      }
      const res = enterFreePhase(info.stateRoot, sessionID, formatModel(to), info.feasibility)
      if (!res.frozen) {
        log(`handoff: 进入 free 收尾态失败（${res.failures.join("; ")}）`)
        return
      }
      log(`handoff: free 收尾态冻结（role=${info.role}, target=${formatModel(target)}）；session=${sessionID}`)
      if (!handoffInstructed.has(sessionID)) {
        handoffInstructed.add(sessionID)
        await sendNotice(
          ctx,
          sessionID,
          `[handoff] 当前已切到免费模型收尾档。请先完成在飞任务收尾；完成后调用 handoff_dispatch 工具并给出 summary / tasks / governance_tasks。` +
            `收尾期不得直接修改治理面文件 —— 治理任务一律写入 governance_tasks 移交。`,
          log,
        )
      }
    }

    const performHandoff = async (
      sessionID: string,
      extra: { summary?: string; tasks?: unknown[]; governanceTasks?: unknown[] },
    ): Promise<HandoffOutcome> => {
      if (handoffInFlight.has(sessionID)) {
        return { status: "aborted", stage: "in-flight", reason: "该会话交接已在进行中" }
      }
      handoffInFlight.add(sessionID)
      try {
        const r = await rootsFor(sessionID)
        if (!r) return { status: "aborted", stage: "session", reason: "取不到会话信息" }
        const agent = typeof r.session?.agent === "string" ? r.session.agent : ""
        // 用户手动 /model 切回（插件观测不到切换事件）⇒ 以会话当前模型为准：
        // 不再属于该 agent 的 free 段 ⇒ 收尾期结束，删除标记且不交接（避免 idle 强杀健康会话）。
        const currentModel = r.session?.model
        const hasCurrentModel = !!(currentModel?.providerID && currentModel?.id)
        const freeCandidates = free[agent] ?? []
        const stillInFree =
          hasCurrentModel &&
          freeCandidates.some(
            (m) =>
              modelKey(m) ===
              modelKey({ providerID: String(currentModel.providerID), id: String(currentModel.id) }),
          )
        if (!stillInFree) {
          removeFreePhase(r.stateRoot, sessionID)
          freeTierSessions.delete(sessionID)
          handoffInstructed.delete(sessionID)
          const reason = hasCurrentModel ? "会话当前模型已不在 free 段" : "会话当前模型不可得（session.model 缺失）"
          log(`handoff: ${reason} ⇒ 删除收尾态标记（不交接）；session=${sessionID}`)
          return { status: "aborted", stage: "free-phase", reason }
        }
        const info = await computeFeasibility(sessionID, agent)
        if (!info) return { status: "aborted", stage: "session", reason: "取不到会话信息" }
        const check = checkHandoffFeasibility(info.feasibility)
        if (!check.ok || !info.role) {
          // 终态 ②：交接确定不会发生（预检复检不过）⇒ 删除收尾态标记（治理面恢复可写）
          removeFreePhase(info.stateRoot, sessionID)
          return { status: "aborted", stage: "precheck", reason: `预检不过：${check.failures.join("; ")}` }
        }
        const target = pickPaidTarget(agent, sessionID)
        if (!target) {
          removeFreePhase(info.stateRoot, sessionID)
          return { status: "aborted", stage: "target", reason: "付费段无可选候选（全部冷却或未配置）" }
        }
        // git 事实来源 = ctx.vcs（探针 P4：不假定 child_process）
        let git: { base?: string; status?: unknown[] } = { base: "", status: [] }
        try {
          const st = await (ctx as any).vcs?.status?.()
          if (Array.isArray(st)) git = { ...git, status: st.slice(0, 50) }
        } catch {
          /* 事实缺失不阻断交接（骨架仍可用） */
        }
        const outcome = await runHandoff({
          ctx,
          stateRoot: info.stateRoot,
          workRoot: info.workRoot,
          fromSession: sessionID,
          agent,
          role: info.role,
          location: info.session?.location,
          permissions: (info.session as any)?.permissions,
          targetModel: target,
          git,
          summary: typeof extra.summary === "string" ? extra.summary : "",
          tasks: Array.isArray(extra.tasks) ? extra.tasks : [],
          governanceTasks: Array.isArray(extra.governanceTasks) ? extra.governanceTasks : [],
          confirmTimeoutMs: handoffCfg.confirmTimeoutMs,
          now: () => new Date(),
          log,
        })
        if (outcome.status === "handed-off") {
          freeTierSessions.delete(sessionID)
          handoffInstructed.delete(sessionID)
        }
        return outcome
      } finally {
        handoffInFlight.delete(sessionID)
      }
    }

    const handleIdle = async (sessionID: string): Promise<void> => {
      // ⚠ 探针 P1：`experimental.idle` 对**每个会话每次空闲**都触发 ⇒ 必须先判收尾态
      if (handoffInFlight.has(sessionID)) return
      const r = await rootsFor(sessionID)
      if (!r) return
      const fp = readFreePhaseMarker(r.stateRoot, sessionID)
      if (fp.status === "absent") return
      if (fp.status === "present") {
        if (expireFreePhaseIfStale(r.stateRoot, sessionID, handoffCfg.freezeTimeoutMs)) {
          log(`handoff: 冻结超时 ⇒ 删除收尾态标记；session=${sessionID}`)
          return
        }
      }
      if (!handoffCfg.enabled) return
      const agent = typeof r.session?.agent === "string" ? r.session.agent : ""
      if (agent !== "build") return
      const outcome = await performHandoff(sessionID, {})
      log(`handoff: idle 兜底 ⇒ ${outcome.status}${outcome.status === "handed-off" ? ` (${outcome.toSession})` : `: ${outcome.reason}`}`)
    }

    /** `handoff_dispatch` 工具（T10；先例 `plugins/delegate.ts` 的 `ctx.tool.transform`）。 */
    const handoffDispatchTool = () => ({
      name: "handoff_dispatch",
      description:
        "在 free 收尾档完成在飞任务后调用：提交 handoff 语义摘要并派发新会话接手（summary / tasks / governance_tasks 均可选）。",
      input: {
        type: "object",
        properties: {
          summary: { type: "string", description: "语义收尾摘要（当前进展 / 下一步 / 注意事项）" },
          tasks: { type: "array", description: "剩余任务列表" },
          governance_tasks: { type: "array", description: "治理面移交项（free 收尾期不得做治理面动作）" },
        },
        additionalProperties: false,
      },
      options: { codemode: false },
      async execute(input: any, toolContext: any) {
        const sessionID = typeof toolContext?.sessionID === "string" ? toolContext.sessionID : ""
        if (!sessionID) return { content: JSON.stringify({ ok: false, error: "缺 sessionID" }) }
        const r = await rootsFor(sessionID)
        if (!r) return { content: JSON.stringify({ ok: false, error: "取不到会话信息" }) }
        const frozen = isFreePhaseFrozen(r.stateRoot, sessionID)
        if (!frozen && !freeTierSessions.has(sessionID)) {
          return { content: JSON.stringify({ ok: false, error: "当前会话不在 free 收尾态" }) }
        }
        const args = input && typeof input === "object" ? input : {}
        const outcome = await performHandoff(sessionID, {
          summary: typeof args.summary === "string" ? args.summary : "",
          tasks: Array.isArray(args.tasks) ? args.tasks : [],
          governanceTasks: Array.isArray(args.governance_tasks) ? args.governance_tasks : [],
        })
        return { content: JSON.stringify({ ok: outcome.status === "handed-off", outcome }) }
      },
    })

    if (typeof (ctx as any).tool?.transform === "function") {
      await (ctx as any).tool.transform((editor: any) => {
        editor.add(handoffDispatchTool())
      })
    }

    if (!announced) {
      announced = true
      log(
        `loaded; config=${configPath()}; agents=${agentIds({ free, paid }).join(",")}; notify=${notifyMode}`,
      )
    }

    const stateFor = (sessionID: string): FallbackState => {
      touched.set(sessionID, Date.now())
      const existing = states.get(sessionID)
      if (existing) return existing
      const created = createState(cooldown)
      states.set(sessionID, created)
      return created
    }

    await ctx.session.hook("retry", async (event: any) => {
      // 多份 hook（按 location 重复 setup）时，同一事件只处理一次
      if (event?.__modelFallbackHandled) return
      try {
        event.__modelFallbackHandled = true
      } catch {
        // 宿主传入冻结的事件对象：无法去重，退化为单份 hook 语义
      }

      const agent = String(event?.agent ?? "")
      const freeCandidates = free[agent] ?? []
      const paidCandidates = paid[agent] ?? []
      // ⚠ 「该 agent 是否有候选」= **free ∪ paid 任一非空**（只看 chains 会把只配 free 段的 agent 整段跳过）
      if (freeCandidates.length === 0 && paidCandidates.length === 0) return

      const model: ModelRef = {
        providerID: String(event.model?.providerID ?? ""),
        id: String(event.model?.id ?? ""),
        ...(typeof event.model?.variant === "string" && event.model.variant !== "default"
          ? { variant: event.model.variant }
          : {}),
      }
      if (!model.providerID || !model.id) return

      // 链头 = 失败时正在用的模型；用户中途 /model 切过就重新构链
      let built = chains.get(event.sessionID)
      if (!built || indexOfModel(built.chain, model) === -1) {
        // ⚠ 段模型（ADR D1）：链 = [当前模型] + free 段 + 付费段，段标记随链返回
        built = buildChainWithTiers(model, freeCandidates, paidCandidates)
        chains.set(event.sessionID, built)
        // 换了一条链 → 旧的推进下标不再成立，重置推进状态（冷却表保留）
        const existing = states.get(event.sessionID)
        states.set(event.sessionID, existing ? resetState(existing) : createState(cooldown))
      }
      const chain = built.chain
      if (chain.length < 2) return

      const current = stateFor(event.sessionID)
      const error: RetryError = event.error ?? { type: "unknown", message: "" }
      const plan = planRetry({
        state: current,
        chain,
        tiers: built.tiers,
        model,
        error,
        now: Date.now(),
        policy,
      })

      if (plan.action.kind === "none") return

      // 冷却条目由调用方落盘（内核保持纯函数）：写进进程级冷却表
      for (const [key, until] of plan.cooldown) cooldown.set(key, until)

      if (plan.action.kind === "give-up") {
        states.set(event.sessionID, plan.state)
        log(`${agent}: give up (${plan.action.reason}); ${describeError(error)}`)
        event.decision = { retry: false }
        return
      }

      if (plan.action.kind === "retry") {
        states.set(event.sessionID, plan.state)
        event.decision = { retry: true, delay: plan.action.delay }
        return
      }

      const { from, to } = plan.action
      try {
        await ctx.session.switchModel({ sessionID: event.sessionID, model: to })
      } catch (cause) {
        // 切换失败：保留旧 state，原地退避重试，不中断会话
        log(`${agent}: switch ${formatModel(from)} -> ${formatModel(to)} failed: ${String(cause)}`)
        event.decision = { retry: true, delay: policy.baseDelayMs }
        return
      }

      states.set(event.sessionID, plan.state)
      const tier = built.tiers[chain.indexOf(to)] === "free" ? "free" : "paid"
      log(`${agent}: ${formatModel(from)} -> ${formatModel(to)} [${tier}]; ${describeError(error)}`)
      if (tier === "free") {
        await onEnteredFreeTier(event.sessionID, agent, to)
      } else {
        // 终态 ④：会话离开 free 段 ⇒ 删除收尾态标记
        freeTierSessions.delete(event.sessionID)
        const r = await rootsFor(event.sessionID)
        if (r) removeFreePhase(r.stateRoot, event.sessionID)
      }
      if (notifyMode === "synthetic") {
        await sendNotice(
          ctx,
          event.sessionID,
          `[model-fallback] ${agent} 的 ${formatModel(from)} 不可用（${describeError(error)}），本轮已切换到 ${formatModel(to)}；如需改回请用 /model。`,
          log,
        )
      }
      event.decision = { retry: true, delay: plan.action.delay }
    })

    await ctx.session.hook("prompt", (event: any) => {
      if (!event?.sessionID) return
      const existing = states.get(event.sessionID)
      states.set(event.sessionID, existing ? resetState(existing) : createState(cooldown))
      touched.set(event.sessionID, Date.now())
      pruneSessions()
    })

    // 空闲兜底（D5）：⚠ 探针 P1 实测 idle 对**每个会话每次空闲**都触发 ⇒ handleIdle 先判收尾态
    if (typeof (ctx as any).session?.hook === "function") {
      await (ctx as any).session.hook("experimental.idle", async (event: any) => {
        const sessionID = typeof event?.sessionID === "string" ? event.sessionID : ""
        if (!sessionID) return
        await handleIdle(sessionID)
      })
    }
  },
})

/** 淘汰长时间不活跃的 session 状态，避免长驻 server 下 Map 单调增长。 */
function pruneSessions(): void {
  const now = Date.now()
  for (const [sessionID, at] of touched) {
    if (now - at > SESSION_TTL_MS) {
      touched.delete(sessionID)
      states.delete(sessionID)
      chains.delete(sessionID)
    }
  }
}

function configPath(): string {
  return process.env[CONFIG_ENV] || DEFAULT_CONFIG_PATH
}

function loadConfig(): unknown {
  const file = configPath()
  try {
    return JSON.parse(readFileSync(file, "utf8"))
  } catch (cause) {
    const code = (cause as NodeJS.ErrnoException)?.code
    if (code !== "ENOENT") {
      console.error(`${LOG_PREFIX} config ${file} unreadable: ${String(cause)}`)
    }
    return undefined
  }
}

function describeError(error: RetryError): string {
  const status = typeof error.status === "number" ? `/${error.status}` : ""
  const type = error.type || "error"
  const message = (error.message ?? "").slice(0, 120)
  return message ? `${type}${status}: ${message}` : `${type}${status}`
}

async function sendNotice(
  ctx: any,
  sessionID: string,
  text: string,
  log: (line: string) => void,
): Promise<void> {
  try {
    await ctx.session.synthetic({
      sessionID,
      text,
      description: "model-fallback",
      delivery: "queue",
    })
  } catch (cause) {
    log(`notice failed: ${String(cause)}`)
  }
}
