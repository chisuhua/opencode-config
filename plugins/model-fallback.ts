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
 *     "free":    [{ "providerID": "opencode", "id": "deepseek-v4.1-flash-free" }],
 *     "policy":  { "maxSameModelRetries": 2, "maxRateLimitWaits": 2, "cooldownMs": 300000 },
 *     "notify":  "log"
 *   }
 *
 * `free` 是**全局唯一队列**（所有 agent 共享，旧 `{ "<agent>": [...] }` 形态仍兼容并合并去重 + 告警）。
 * 队列顺序持久化到 `~/.local/share/opencode/model-fallback-free-queue.json`（`MODEL_FALLBACK_QUEUE`
 * 可覆盖路径，测试隔离用）：硬不可用且失败模型是队列成员 ⇒ 该模型移到队尾（头部即下一个被选中者），
 * 并原子写盘供其它会话 / 进程共享；429 限流与 5xx 瞬时错误不调整队列。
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
import { appendFileSync, lstatSync, mkdirSync, readFileSync, realpathSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"

import { Plugin } from "@opencode/plugin"
import { canonicalRoot, withLock, writeJsonAtomic } from "../lib/delegate-core.ts"
import { readSessionPartition, resolveRole, type Role } from "../lib/role-identity.ts"
import { leaseKey, readClaims } from "../lib/role-lease.ts"
import {
  checkHandoffFeasibility,
  discardManualHandoff,
  enterFreePhase,
  expireFreePhaseIfStale,
  findManualHandoffResumedTo,
  findPendingManualHandoffs,
  hasPendingManualHandoff,
  handoffMaterialPath,
  isFreePhaseFrozen,
  isWithinHandoffLimits,
  readFreePhaseMarker,
  readHandoffMaterial,
  removeFreePhase,
  renderHandoffMarkdown,
  resumeHandoff,
  runHandoff,
  saveManualHandoff,
  type HandoffFeasibility,
  type HandoffOutcome,
} from "../lib/handoff.ts"
import {
  DEFAULT_POLICY,
  agentIds,
  buildChainWithTiers,
  classifyError,
  createState,
  formatModel,
  indexOfModel,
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
/** 全局 free 模型队列（跨会话共享、跨 server 重启保留）；测试用环境变量隔离。 */
const QUEUE_ENV = "MODEL_FALLBACK_QUEUE"
const DEFAULT_QUEUE_PATH = path.join(LOG_DIR, "model-fallback-free-queue.json")
const QUEUE_SCHEMA = "model-fallback-free-queue-v1"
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
/** sessionID -> 建链时的全局 free 队列签名（队列顺序变化时需重建链） */
const chainQueueSig = new Map<string, string>()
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
    for (const warning of config.warnings) log(`config: ${warning}`)
    const policy: FallbackPolicy = { ...DEFAULT_POLICY, ...config.policy }
    const notifyMode: NotifyMode = config.notify
    // ⚠ 合并逻辑在**内核**（可单测）⇒ 只配了 `free` 段的 agent 也不会被整段跳过
    const { free, paid } = mergedCandidates(config)
    const handoffCfg = config.handoff

    // ── 全局 free 队列（持久化到磁盘；所有会话 / 进程共享）───────────────────
    const queuePath = queueFilePath()
    const readQueue = (): { raw: unknown; error?: string } => readQueueDoc(queuePath)
    const initialRead = readQueue()
    if (initialRead.error) log(`queue: 读取失败（${queuePath}）: ${initialRead.error} ⇒ 回退配置种子`)
    let lastQueueError = initialRead.error ?? ""
    let freeQueue = mergeFreeQueue(free, initialRead.raw)
    // 写盘失败 ⇒ 队列在内存里保持轮转后的顺序（dirty），不被旧磁盘内容覆盖；
    // 下次成功写盘时落盘并清除 dirty（写盘失败期间跨进程共享不可用，见 ADR D1）。
    let queueDirty = false
    const queueSig = () => freeQueue.map(modelKey).join("|")
    /** 队列文件已存在但与「按当前 seed 规范化后的队列」不一致 ⇒ 写回规范化结果（锁内重读后复检）。 */
    const normalizeQueueOnDisk = (): void => {
      if (!queueNeedsNormalization(free, readQueue().raw)) return
      try {
        mkdirSync(path.dirname(queuePath), { recursive: true })
        withLock(`${queuePath}.lock`, () => {
          const raw = readQueue().raw
          if (!queueNeedsNormalization(free, raw)) return
          writeJsonAtomic(queuePath, { schema: QUEUE_SCHEMA, queue: mergeFreeQueue(free, raw) }, { cleanupOnError: true })
        })
      } catch (cause) {
        log(`queue: 规范化写盘失败（${queuePath}）: ${String(cause)}`)
      }
    }
    normalizeQueueOnDisk()
    const refreshQueue = (): void => {
      if (queueDirty) {
        // 上一次写盘失败 ⇒ 保留内存顺序（仅按 seed 增删规范化），不让旧磁盘内容回滚轮转
        const merged = mergeFreeQueue(free, freeQueue)
        if (!sameFreeQueue(freeQueue, merged)) freeQueue = merged
        return
      }
      const { raw, error } = readQueue()
      if (error && error !== lastQueueError) {
        log(`queue: 读取失败（${queuePath}）: ${error} ⇒ 回退配置种子`)
      }
      lastQueueError = error ?? ""
      const merged = mergeFreeQueue(free, raw)
      if (!sameFreeQueue(freeQueue, merged)) freeQueue = merged
    }
    const rotateQueueOnDisk = (model: ModelRef): void => {
      const dir = path.dirname(queuePath)
      try {
        mkdirSync(dir, { recursive: true })
      } catch (cause) {
        // 持久化失败不阻断本轮降级：仍把内存队列轮转一次（并在日志留痕）
        log(`queue: 创建目录失败（${dir}）: ${String(cause)}`)
        queueDirty = true
        freeQueue = rotateFreeModel(freeQueue, model)
        return
      }
      try {
        withLock(`${queuePath}.lock`, () => {
          // dirty ⇒ 以内存顺序为基准（否则旧磁盘会吃掉之前的轮转）；正常 ⇒ 锁内重读磁盘
          const base = queueDirty ? mergeFreeQueue(free, freeQueue) : mergeFreeQueue(free, readQueue().raw)
          const next = isQueueMember(base, model) ? rotateFreeModel(base, model) : base
          if (queueDirty || !sameFreeQueue(base, next)) {
            writeJsonAtomic(queuePath, { schema: QUEUE_SCHEMA, queue: next }, { cleanupOnError: true })
          }
          freeQueue = next
          queueDirty = false
        })
      } catch (cause) {
        // 持久化失败不阻断本轮降级：仍把内存队列轮转一次（并在日志留痕）
        log(`queue: 写盘失败（${queuePath}）: ${String(cause)}`)
        queueDirty = true
        freeQueue = rotateFreeModel(freeQueue, model)
      }
    }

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
        free: freeQueue,
        built: chains.get(sessionID),
        cooldown,
        nowMs: Date.now(),
      })
    }

    /**
     * 「build 主会话」判据（自动预检 ⑥ 与手动 `/handoff-save` / `/handoff-resume` 同一口径）：
     * `agent === "build"`、无 `parentID`、不在 `pair.json`、分区不带 `role_class`。
     */
    const isBuildMainSession = (r: { stateRoot: string; session: any }, agent: string, sessionID: string): boolean => {
      if (agent !== "build") return false
      if (r.session?.parentID) return false
      const pair = readPairInfo(r.stateRoot)
      if (!pair.readable) return false // pair.json 不可读 ⇒ fail-closed（ADR D13）
      if (pair.has(sessionID)) return false
      try {
        if (readSessionPartition(r.stateRoot, sessionID)?.roleClass) return false
      } catch {
        /* 分区读失败 ⇒ 按无 role_class（与 computeFeasibility 原口径一致） */
      }
      return true
    }

    /** git 事实来源 = `ctx.vcs`（不假定 child_process）；缺失 / 失败 ⇒ 空快照（不阻断）。 */
    const readGitFacts = async (): Promise<{ base?: string; status?: unknown[] }> => {
      try {
        const st = await (ctx as any).vcs?.status?.()
        if (Array.isArray(st)) return { base: "", status: st.slice(0, 50) }
      } catch {
        /* 事实缺失不阻断（骨架仍可用） */
      }
      return { base: "", status: [] }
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
      const isBuildMain = isBuildMainSession(r, agent, sessionID)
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
      // 手动优先（`/handoff-save` 已留 pending 材料）⇒ 自动收尾交接整段让位（不冻结、不注入收尾指令）
      const pre = await rootsFor(sessionID)
      if (!pre) return
      if (hasPendingManualHandoff(pre.stateRoot, sessionID)) {
        log(`handoff: 存在待接管的手动材料（origin=manual）⇒ 自动收尾交接让位（不冻结、不注入收尾指令）；session=${sessionID}`)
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
        const stillInFree =
          hasCurrentModel &&
          isQueueMember(free, { providerID: String(currentModel.providerID), id: String(currentModel.id) })
        if (!stillInFree) {
          removeFreePhase(r.stateRoot, sessionID)
          freeTierSessions.delete(sessionID)
          handoffInstructed.delete(sessionID)
          const reason = hasCurrentModel ? "会话当前模型已不在 free 段" : "会话当前模型不可得（session.model 缺失）"
          log(`handoff: ${reason} ⇒ 删除收尾态标记（不交接）；session=${sessionID}`)
          return { status: "aborted", stage: "free-phase", reason }
        }
        // 手动优先：pending manual 材料存在 ⇒ 自动路径让位（不派发；收尾态冻结也释放 —— 交接由用户手动接管，
        // 旧会话在 `/handoff-resume` 之前照常工作）
        if (hasPendingManualHandoff(r.stateRoot, sessionID)) {
          removeFreePhase(r.stateRoot, sessionID)
          freeTierSessions.delete(sessionID)
          handoffInstructed.delete(sessionID)
          log(`handoff: 存在待接管的手动材料（origin=manual）⇒ 自动交接让位（释放收尾态）；session=${sessionID}`)
          return { status: "aborted", stage: "manual-pending", reason: "存在待接管的手动 handoff 材料 ⇒ 自动交接让位" }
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
        const git = await readGitFacts()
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

    /** `handoff_save` 工具（`/handoff-save`）：手动保存材料；零副作用（不切模型 / 不建会话 / 不动租约 / 不写墓碑）。 */
    const handoffSaveTool = () => ({
      name: "handoff_save",
      description:
        "手动把当前会话的 handoff 材料保存为离线文件（/handoff-save）：只写材料（JSON 真源 + .md 简报），不切模型、不建会话、不动租约、不写墓碑；旧会话照常可写。`discard: true` = 撤销待接管的手动材料（/handoff-save --discard）。",
      input: {
        type: "object",
        properties: {
          summary: { type: "string", description: "语义摘要（当前进展 / 下一步 / 注意事项）" },
          tasks: { type: "array", description: "剩余任务列表（有序、可逐条执行）" },
          governance_tasks: { type: "array", description: "治理面待办（ADR / prompts / commands / 配置等，逐条列出）" },
          discard: { type: "boolean", description: "撤销本会话待接管的手动材料（删 JSON + .md），不保存" },
        },
        additionalProperties: false,
      },
      options: { codemode: false },
      async execute(input: any, toolContext: any) {
        const sessionID = typeof toolContext?.sessionID === "string" ? toolContext.sessionID : ""
        if (!sessionID) return { content: JSON.stringify({ ok: false, error: "缺 sessionID" }) }
        const r = await rootsFor(sessionID)
        if (!r) return { content: JSON.stringify({ ok: false, error: "取不到会话信息" }) }
        const agent = typeof r.session?.agent === "string" ? r.session.agent : ""
        if (!isBuildMainSession(r, agent, sessionID)) {
          const pair = readPairInfo(r.stateRoot)
          return {
            content: JSON.stringify({
              ok: false,
              error: !pair.readable
                ? "pair.json 不可读（fail-closed）⇒ 不保存"
                : "只支持 build 主会话（被派发后端 / 子代理 / 非 build agent 不保存手动交接材料）",
            }),
          }
        }
        const args = input && typeof input === "object" ? input : {}
        if (args.discard === true) {
          const res = discardManualHandoff(r.stateRoot, sessionID)
          return { content: JSON.stringify({ ok: res.ok, mode: "discard", ...(res.reason ? { error: res.reason } : {}) }) }
        }
        const resolved = resolveRole({ stateRoot: r.stateRoot, globalRoot: homedir(), sessionID, agent })
        if (resolved.warning) {
          return { content: JSON.stringify({ ok: false, error: `角色解析告警（${resolved.warning}）⇒ 不保存` }) }
        }
        if (resolved.role === "no-role") {
          return { content: JSON.stringify({ ok: false, error: "当前会话角色为 no-role ⇒ 不可交接" }) }
        }
        const model = r.session?.model
        const handoffModel =
          model?.providerID && model?.id
            ? formatModel({ providerID: String(model.providerID), id: String(model.id) })
            : "unknown" // session.model 缺失时不留空串字段
        const outcome = saveManualHandoff({
          stateRoot: r.stateRoot,
          workRoot: r.workRoot,
          fromSession: sessionID,
          agent,
          role: resolved.role,
          handoffModel,
          git: await readGitFacts(),
          summary: typeof args.summary === "string" ? args.summary : "",
          tasks: Array.isArray(args.tasks) ? args.tasks : [],
          governanceTasks: Array.isArray(args.governance_tasks) ? args.governance_tasks : [],
        })
        return { content: JSON.stringify({ ok: outcome.status === "saved", outcome }) }
      },
    })

    /**
     * `handoff_resume` 工具（`/handoff-resume`）：默认模式 = 接管（分区 + 租约改指 + 墓碑）；
     * `semantic_only` / `.md` 路径 = 只读语义、零写（跨机粘贴用）。
     */
    const handoffResumeTool = () => ({
      name: "handoff_resume",
      description:
        "在（新开的）会话里接手手动保存的 handoff 材料（/handoff-resume）：默认读材料并接管旧会话的角色与租约（写角色分区 + 改指租约 + 写墓碑）并返回 summary/tasks；semantic_only=true 或 .md 路径只读语义、零写（跨机粘贴：直接把 .md 文本贴进对话，或先把 .md 放进本项目 .rddf/state/handoff/ 后传路径）。",
      input: {
        type: "object",
        properties: {
          from_session: { type: "string", description: "旧 session id（与 path 二选一；都缺省 ⇒ 本项目最新 pending manual 材料）" },
          path: { type: "string", description: "材料文件路径（.json 材料 / .md 简报；.md 走 semantic_only）" },
          dry_run: { type: "boolean", description: "只预览将发生什么，不写任何状态" },
          semantic_only: { type: "boolean", description: "只读语义，不接管身份（零写）" },
        },
        additionalProperties: false,
      },
      options: { codemode: false },
      async execute(input: any, toolContext: any) {
        const sessionID = typeof toolContext?.sessionID === "string" ? toolContext.sessionID : ""
        if (!sessionID) return { content: JSON.stringify({ ok: false, error: "缺 sessionID" }) }
        const r = await rootsFor(sessionID)
        if (!r) return { content: JSON.stringify({ ok: false, error: "取不到会话信息" }) }
        const agent = typeof r.session?.agent === "string" ? r.session.agent : ""
        const cwd = typeof r.session?.location?.directory === "string" ? r.session.location.directory : ""
        const args = input && typeof input === "object" ? input : {}
        const dryRun = args.dry_run === true
        const semanticOnly = args.semantic_only === true
        const rawPath = typeof args.path === "string" && args.path.trim() ? args.path.trim() : ""
        const rawFrom = typeof args.from_session === "string" && args.from_session.trim() ? args.from_session.trim() : ""
        /** 材料文件白名单：只允许 `<stateRoot>/.rddf/state/handoff/` 目录内的 `.json` / `.md`（防任意路径读，绕开宿主 read 权限）。 */
        const materialDir = path.resolve(r.stateRoot, ".rddf", "state", "handoff")
        const resolveMaterialFile = (raw: string): { ok: true; abs: string } | { ok: false; error: string } => {
          const abs = path.resolve(cwd || process.cwd(), raw)
          if (path.dirname(abs) !== materialDir) {
            return { ok: false, error: `只允许 ${materialDir} 目录内的 handoff 材料文件（.json / .md）` }
          }
          if (!/\.(md|json)$/i.test(path.basename(abs))) {
            return { ok: false, error: "只允许 .json / .md 的 handoff 材料文件" }
          }
          try {
            // 拒符号链接：handoff 目录内的 symlink 会把白名单变成任意文件读（lstat 是对最终路径的、不跟随链接）
            if (lstatSync(abs).isSymbolicLink()) return { ok: false, error: "拒绝符号链接形式的材料文件" }
            const real = realpathSync(abs)
            const realDir = realpathSync(materialDir)
            if (path.dirname(real) !== realDir) {
              return { ok: false, error: `材料文件解析后不在 ${materialDir} 目录内（拒绝）` }
            }
          } catch (e: any) {
            return { ok: false, error: `读不到 ${abs}：${String(e?.message ?? e)}` }
          }
          return { ok: true, abs }
        }

        // ── semantic_only / .md：只读语义，零写 ──
        if (semanticOnly || rawPath.endsWith(".md")) {
          if (rawPath) {
            const file = resolveMaterialFile(rawPath)
            if (!file.ok) return { content: JSON.stringify({ ok: false, error: file.error }) }
            try {
              const text = readFileSync(file.abs, "utf8")
              return { content: JSON.stringify({ ok: true, mode: "semantic-only", path: file.abs, content: text }) }
            } catch (e: any) {
              return { content: JSON.stringify({ ok: false, error: `读不到 ${file.abs}：${String(e?.message ?? e)}` }) }
            }
          }
          let sid = rawFrom
          if (!sid) sid = findPendingManualHandoffs(r.stateRoot)[0]?.from_session ?? ""
          const m = sid ? readHandoffMaterial(r.stateRoot, sid) : null
          if (!m) return { content: JSON.stringify({ ok: false, error: "没有可读的手动 handoff 材料" }) }
          return {
            content: JSON.stringify({
              ok: true,
              mode: "semantic-only",
              from_session: sid,
              content: renderHandoffMarkdown(m),
            }),
          }
        }

        // ── 接管模式：只支持 build 主会话 ──
        if (!isBuildMainSession(r, agent, sessionID)) {
          const pair = readPairInfo(r.stateRoot)
          return {
            content: JSON.stringify({
              ok: false,
              error: !pair.readable
                ? "pair.json 不可读（fail-closed）⇒ 不接管"
                : "只支持 build 主会话接管（被派发后端 / 子代理 / 非 build agent 不接管）；跨机粘贴请直接把 .md 文本贴进对话，或先把 .md 放进本项目 .rddf/state/handoff/ 再用 semantic_only / .md 路径",
            }),
          }
        }
        // 目标会话身份可判（role.json 损坏 / 非法角色 ⇒ 告警 ⇒ 不接管；否则写分区会整文件覆盖损坏文件）
        const targetRole = resolveRole({ stateRoot: r.stateRoot, globalRoot: homedir(), sessionID, agent })
        if (targetRole.warning) {
          return {
            content: JSON.stringify({ ok: false, error: `目标会话角色解析告警（${targetRole.warning}）⇒ 不接管（fail-closed）` }),
          }
        }

        // ── 定位材料 ──
        let fromSession = rawFrom
        if (!fromSession && rawPath) {
          const file = resolveMaterialFile(rawPath)
          if (!file.ok) return { content: JSON.stringify({ ok: false, error: file.error }) }
          const abs = file.abs
          let doc: any
          try {
            doc = JSON.parse(readFileSync(abs, "utf8"))
          } catch (e: any) {
            return { content: JSON.stringify({ ok: false, error: `读不到 / 解析失败 ${abs}：${String(e?.message ?? e)}` }) }
          }
          fromSession = typeof doc?.from_session === "string" ? doc.from_session : ""
          if (!fromSession) return { content: JSON.stringify({ ok: false, error: `材料缺 from_session：${abs}` }) }
          if (handoffMaterialPath(r.stateRoot, fromSession) !== abs) {
            return {
              content: JSON.stringify({
                ok: false,
                error: "该 .json 不在本项目 state 目录 ⇒ 不可在本项目接管（跨机粘贴请直接把 .md 文本贴进对话，或用 semantic_only 传本目录内的 .md）",
                path: abs,
              }),
            }
          }
        }
        let pendingList: ReturnType<typeof findPendingManualHandoffs> = []
        if (!fromSession) {
          // 排除「本会话自己」的 pending（B 接管 A 后又自己 `/handoff-save` ⇒ 材料 from_session=B；裸 resume 不应自选）
          const allPending = findPendingManualHandoffs(r.stateRoot)
          pendingList = allPending.filter((p) => p.from_session !== sessionID)
          fromSession = pendingList[0]?.from_session ?? ""
          if (!fromSession) {
            // 无 pending ⇒ 本会话可能早已接管过（重复 `/handoff-resume`）⇒ 走幂等应答（already-resumed）
            fromSession = findManualHandoffResumedTo(r.stateRoot, sessionID) ?? ""
          }
          if (!fromSession) {
            const selfOnly = allPending.some((p) => p.from_session === sessionID)
            return {
              content: JSON.stringify({
                ok: false,
                error: selfOnly
                  ? "仅有本会话自己的待接管材料（不能在本会话接管自己）⇒ 请在新开的会话里执行 /handoff-resume"
                  : "本项目没有其它会话待接管的手动 handoff 材料（先在旧会话里 /handoff-save）",
              }),
            }
          }
        }

        const outcome = resumeHandoff({
          stateRoot: r.stateRoot,
          workRoot: r.workRoot,
          fromSession,
          toSession: sessionID,
          dryRun,
          log,
        })
        const ok = outcome.status === "resumed" || outcome.status === "already-resumed" || outcome.status === "dry-run"
        return {
          content: JSON.stringify({
            ok,
            outcome,
            ...(outcome.status !== "aborted" ? { material: outcome.material } : {}),
            ...(pendingList.length > 1
              ? { other_pending: pendingList.slice(1).map((p) => p.from_session) }
              : {}),
          }),
        }
      },
    })

    if (typeof (ctx as any).tool?.transform === "function") {
      await (ctx as any).tool.transform((editor: any) => {
        editor.add(handoffDispatchTool())
        editor.add(handoffSaveTool())
        editor.add(handoffResumeTool())
      })
    }

    if (!announced) {
      announced = true
      log(
        `loaded; config=${configPath()}; agents=${agentIds({ free, paid }).join(",")}; freeHead=${freeQueue[0] ? formatModel(freeQueue[0]) : "-"}; freeQueue=${queuePath}; notify=${notifyMode}`,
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

      refreshQueue()
      const agent = String(event?.agent ?? "")
      const paidCandidates = paid[agent] ?? []
      // ⚠ 「该 agent 是否有候选」= **free ∪ paid 任一非空**（只看 chains 会把只配 free 段的 agent 整段跳过）
      if (freeQueue.length === 0 && paidCandidates.length === 0) return

      const model: ModelRef = {
        providerID: String(event.model?.providerID ?? ""),
        id: String(event.model?.id ?? ""),
        ...(typeof event.model?.variant === "string" && event.model.variant !== "default"
          ? { variant: event.model.variant }
          : {}),
      }
      if (!model.providerID || !model.id) return
      const error: RetryError = event.error ?? { type: "unknown", message: "" }
      const cls = classifyError(error)

      // 全局 free 队列轮转：仅硬不可用（额度耗尽 / 401·403·404 / 模型不存在）且失败模型是队列成员
      if (cls === "model-unavailable" && isQueueMember(freeQueue, model)) {
        const before = freeQueue[0] ? formatModel(freeQueue[0]) : "-"
        rotateQueueOnDisk(model)
        const after = freeQueue[0] ? formatModel(freeQueue[0]) : "-"
        if (before !== after) {
          log(
            `free queue rotated: ${formatModel(model)} -> tail; before=${before}; head=${after}; session=${event.sessionID}; agent=${agent}; class=${cls}; ${describeError(error)}`,
          )
        }
      }

      // 链头 = 失败时正在用的模型；用户中途 /model 切过就重新构链
      let built = chains.get(event.sessionID)
      const sig = queueSig()
      const chainIndex = built ? indexOfModel(built.chain, model) : -1
      const modelInChain = chainIndex !== -1
      if (!built || !modelInChain || chainQueueSig.get(event.sessionID) !== sig) {
        // ⚠ 仅「全局队列重排」触发的重建：当前模型仍在旧链上时保留其段归属
        //   （此前已在 free 段 ⇒ 不能因链首默认 paid 而把 429/5xx 误导向付费段）
        const headTier = built && modelInChain && built.tiers[chainIndex] === "free" ? "free" : "paid"
        // ⚠ 段模型（ADR D1）：链 = [当前模型] + free 段（队长顺序） + 付费段，段标记随链返回
        built = buildChainWithTiers(model, freeQueue, paidCandidates, headTier)
        chains.set(event.sessionID, built)
        chainQueueSig.set(event.sessionID, sig)
        if (!modelInChain) {
          // 换了一条链（首次失败 / 用户 /model 切过）→ 旧的推进下标不再成立，重置推进状态（冷却表保留）
          const existing = states.get(event.sessionID)
          states.set(event.sessionID, existing ? resetState(existing) : createState(cooldown))
        }
      }
      const chain = built.chain
      if (chain.length < 2) return

      const current = stateFor(event.sessionID)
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
        log(`${agent}: give up (${plan.action.reason}); session=${event.sessionID}; class=${cls}; ${describeError(error)}`)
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
        log(
          `${agent}: switch ${formatModel(from)} -> ${formatModel(to)} failed; session=${event.sessionID}; class=${cls}; ${String(cause)}`,
        )
        event.decision = { retry: true, delay: policy.baseDelayMs }
        return
      }

      states.set(event.sessionID, plan.state)
      const tier = built.tiers[chain.indexOf(to)] === "free" ? "free" : "paid"
      log(
        `${agent}: ${formatModel(from)} -> ${formatModel(to)} [${tier}]; session=${event.sessionID}; class=${cls}; ${describeError(error)}`,
      )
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
      chainQueueSig.delete(sessionID)
    }
  }
}

function configPath(): string {
  return process.env[CONFIG_ENV] || DEFAULT_CONFIG_PATH
}

function queueFilePath(): string {
  return process.env[QUEUE_ENV] || DEFAULT_QUEUE_PATH
}

/** 读取全局 free 队列文件。文件缺失 = 正常（用配置种子）；其它读/解析失败 = 返回 error 供日志。 */
function readQueueDoc(file: string): { raw: unknown; error?: string } {
  try {
    return { raw: JSON.parse(readFileSync(file, "utf8")) }
  } catch (cause) {
    const code = (cause as NodeJS.ErrnoException)?.code
    if (code === "ENOENT") return { raw: undefined }
    return { raw: undefined, error: String(cause) }
  }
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
