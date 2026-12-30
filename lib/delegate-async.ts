/**
 * front-multi-backend 的**异步派发面**（ADR `ADR-front-multi-backend`，Accepted）。
 *
 * 四个工具：`dispatch` / `sessions` / `suspend` / `cancel`（D1）。
 *
 * 与既有 `delegate`（`lib/delegate-core.ts`）的关系：
 * - `delegate` 是**同步单发**面，既有语义与既有判据**全部不变**（AC50 只新增一条槽位检查）。
 * - 本文件是**异步派发 + 只读观测 + 单槽切换**面；两者**共用同一张槽位表**（D7.4）。
 *
 * 核心不变量（实现必须守）：
 * 1. **槽位键 = `workRoot`**（ADR D6.1）：同一仓的不同 worktree 各自一槽。
 * 2. **同一 workRoot 同一时刻只有一个占槽**（D6.2）；`dispatching` 也占槽（简报可能仍 pending）。
 * 3. **「投递 ≠ 消费」**（D7.2）：`prompt()` 返回即已入队，**不是**已消费；
 *    消费 = 该简报的 `message.id` 出现在 `session.context()` 的消息 id 集合里（Phase 0 实测）。
 * 4. **锁形态**（D7.1）：`withLock` 是同步 `() => void`、不可重入 ⇒
 *    一律「锁外查询 → 锁内重验 → 锁内翻转」，**锁内不得 await、不得调用自取锁的函数**。
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync } from "node:fs"
import path from "node:path"

import { acquireLeaseLocked, releaseLeaseLocked } from "./role-lease.ts"
import {
  appendLedger,
  appendLedgerLine,
  backfillPairEntry,
  buildBrief,
  canonicalRoot,
  contextMessageIds,
  describeHolder,
  fail,
  isRunning,
  isSlotState,
  lastMessageID,
  lookupPair,
  readPairs,
  classPermissions,
  slotOccupants,
  detectForeignInstances,
  ensureInstanceStamp,
  enterStopGuard,
  leaveStopGuard,
  lookupPairWithRoot,
  nextClaimGen,
  readClaimGen,
  removeInstanceStamp,
  appendPriorityBlocked,
  describeHolderByOwner,
  frontAlive,
  ownerAgentOf,
  assertRoleClassCompatible,
  assertVerifierBaseline,
  assertResumeRoleClass,
  ROLE_CLASS_DEFAULT,
  planRefRootLabels,
  resolveCallerAgent,
  validatePlanRef,
  stillRunning,
  stopGuardAt,
  toMillis,
  validateBrief,
  withLock,
  writePairs,
  writeRoleSession,
  writeJsonAtomic,
} from "./delegate-core.ts"
import type { GoalKey, SlotState } from "./delegate-core.ts"
import { randomUUID } from "node:crypto"
import {
  compileUserSubmit,
  issueTaskHandle,
  TaskGenerationTracker,
  mapInternalStateToD3,
  buildEnvelopeFromLegacyOutcome,
  type CompileOverrides,
  type GenerationPhase,
  type LegacyOutcome,
  type TaskGeneration,
  type UserSubmitInput,
} from "./build-adapter.ts"
import {
  SCHEMA_VERSION,
  isHandleExpired,
  isOpaqueTaskHandle,
  isValidTimestamp,
  submitIdempotencyScopeKey,
  controlIdempotencyScopeKey,
  validateControlResult,
  validateStatus,
  validateSubmitResult,
  type ControlResult,
  type DeliveryEvidence,
  type TaskState,
} from "./front-contract.ts"
import {
  attributeChanges,
  gitHeadSha,
  gitStatusPathsZ,
  gitTreeDiffPaths,
  observationWatermark,
  readObservations,
} from "./delegate-commit-attribution.ts"
import { sliceRoundMessages, summarizeDelivery } from "./delegate-core.ts"
import { stillRunning as stillRunningObservation } from "./delegate-core.ts"

// ── B-2（ADR-front-pipeline-orchestration D1.6）：adapter 内 runner 接线所需依赖 ──
import { createHash } from "node:crypto"
import { delegateToolDefinition, registerSession } from "./delegate-core.ts"
import {
  validatePipelinePlan,
  runPipelineCore,
  type CompiledBuildTask,
  type PipelineRunResult,
  type PipelineRunStatus,
  type ValidatedPipelineNode,
} from "./build-adapter.ts"
import {
  checkJoin as pipelineCheckJoin,
  auditRun as pipelineAuditRun,
  readLedgerForStateRoot,
  defaultRunRoot,
  generateRunId,
  checkRunRoot,
  checkRunRootFresh,
  checkGitignoreCoverage,
  realpathOrNearest,
  mapVerdictToUser,
  userTextForFinding,
} from "./pipeline-orchestration-check.ts"
import { parseResult as parsePipelineResult } from "../scripts/pipeline-handoff-check.ts"

// 槽位原语定义在 core（两个派发面共用，AC50①）；此处再导出便于调用方从一处取。
export { contextMessageIds, describeHolder, isRunning, stillRunning } from "./delegate-core.ts"

const ADAPTER_SUBMIT = Symbol("rddf.adapterSubmit")

export const TOOL_DISPATCH = "dispatch"
export const TOOL_SESSIONS = "sessions"
export const TOOL_SUSPEND = "suspend"
export const TOOL_CANCEL = "cancel"

export const ACTION_DISPATCH = "delegate_dispatch"
export const ACTION_SESSIONS = "delegate_sessions"
export const ACTION_SUSPEND = "delegate_suspend"
export const ACTION_CANCEL = "delegate_cancel"

/** 名册索引标记（ADR D2.3）：宿主 session metadata 上的 `delegated_by`。 */
export const DELEGATED_BY = "front-delegate"

/** 消费确认超时上限（Phase 0：判据 = message id ∈ context 消息 id 集合）。 */
export const CONSUME_TIMEOUT_MS = 30_000

/** 运行时取值（测试可用 `RDDF_CONSUME_TIMEOUT_MS` 缩短）。 */
export function consumeTimeoutMs(): number {
  const v = Number(process.env.RDDF_CONSUME_TIMEOUT_MS)
  return Number.isFinite(v) && v > 0 ? v : CONSUME_TIMEOUT_MS
}
/** 消费确认轮询间隔。 */
export const CONSUME_POLL_MS = 200

/** 全局并发上限（ADR D10 / AC31）；可用 `RDDF_MAX_ACTIVE_BACKENDS` 覆盖。 */
export const DEFAULT_MAX_ACTIVE_BACKENDS = 3

export function maxActiveBackends(): number {
  const v = Number(process.env.RDDF_MAX_ACTIVE_BACKENDS)
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : DEFAULT_MAX_ACTIVE_BACKENDS
}

// ───────────────────────────── 纯逻辑（可单测） ─────────────────────────────

/** 生成一个调用方自定的 message id（上游要求 `msg_` 前缀，`SessionMessage.ID`）。 */
export function newBriefMessageID(): string {
  return `msg_fd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

/**
 * 名册条目聚合（ADR D5 / AC23）：整体 = 最差的那个，且**明细永远列出**。
 *
 * - 任一 running ⇒ 整体「进行中」，且**不进入 worst-of**（只对已终结后端算）。
 * - 全部已终结后端 `unverified` ⇒ 「无可验证交付」（措辞**不含**「没有产出」）。
 */
/**
 * AC54：steer 残留检测。
 *
 * 输入：恢复后的 `context`、**暂停时**的基线 message id、本次投递的简报 message id。
 * 判据：基线之后的**新增消息**里，除本次简报外是否还有 `user`/`synthetic` 消息
 * —— 陈旧的 steer 被提升后就是一条 `user` 消息。
 *
 * - 基线不在 context 里（历史被截断/删除）⇒ `undetectable`
 * - 有额外 `user`/`synthetic` ⇒ `suspected`
 * - 否则 ⇒ `none`
 *
 * ⚠️ 这是**事后检测**，拦不住执行本身（ADR D9 的残余风险）；`undetectable` 必须如实报，不得当成 `none`。
 */
export function detectSteerResidue(
  messages: any,
  baselineID: string,
  briefMessageID: string,
): "none" | "suspected" | "undetectable" {
  const arr = Array.isArray(messages) ? messages : []
  const idx = arr.findIndex((m) => m?.id === baselineID)
  if (idx < 0) return "undetectable"
  const extra = arr
    .slice(idx + 1)
    .filter((m) => m?.id !== briefMessageID && (m?.type === "user" || m?.type === "synthetic"))
  return extra.length > 0 ? "suspected" : "none"
}

/** AC48：登记 front 是否仍存活（`get` 抛错 ⇒ 视为亡主）。 */
// owner 判活的**唯一实现**在 core（`ADR-plan-delegate-engineering-session` D7.2/D7.3：
// 不另写第二份「owner 是否消亡」的判断）；此处仅转出，保持既有导出面不变。
export { frontAlive }

export function aggregateStates(
  items: Array<{ state: string; running: boolean; outcome?: string | null }>,
): { overall: "completed" | "partial_unverified" | "in_progress" | "no_verifiable_delivery"; headline: string } {
  const total = items.length
  if (total === 0) return { overall: "completed", headline: "本会话名下没有后端" }
  const running = items.filter((i) => i.running).length
  const finished = items.filter((i) => !i.running)
  const unverified = finished.filter((i) => i.outcome === "unverified").length
  const allUnverified = finished.length > 0 && finished.every((i) => i.outcome === "unverified")
  if (running > 0) {
    const suspect = unverified > 0 ? `（含 ${unverified} 项交付存疑）` : ""
    return { overall: "in_progress", headline: `进行中${suspect}：${running} 个后端在跑，共 ${total} 个` }
  }
  if (allUnverified) {
    return { overall: "no_verifiable_delivery", headline: `无可验证交付：${total} 个后端均无可验证产物` }
  }
  // ADR D5：任一后端 `unverified` ⇒ **不得声称整体完成**（混有 succeeded 也不行）
  if (unverified > 0) {
    return {
      overall: "partial_unverified",
      headline: `已终结但交付存疑：${total} 个后端中 ${unverified} 项 unverified`,
    }
  }
  return { overall: "completed", headline: `已终结：共 ${total} 个后端` }
}

/**
 * 按 `work_root` 分组（AC43「按 work_root 分组」/ AC57「同组列出」）。
 *
 * 分组键缺失的条目归入 `null` 组（不丢弃）；输出按 `work_root` 字典序 ⇒ 确定性。
 */
export function groupByWorkRoot(items: Array<{ session_id: string; work_root: string | null }>): Array<{
  work_root: string | null
  session_ids: string[]
}> {
  const map = new Map<string | null, string[]>()
  for (const it of items) {
    const key = typeof it.work_root === "string" && it.work_root.length > 0 ? it.work_root : null
    const arr = map.get(key)
    if (arr) arr.push(it.session_id)
    else map.set(key, [it.session_id])
  }
  return [...map.entries()]
    .sort((a, b) => {
      // `null` 组（work_root 缺失）排最后
      if (a[0] === null) return 1
      if (b[0] === null) return -1
      return a[0].localeCompare(b[0])
    })
    .map(([work_root, session_ids]) => ({ work_root, session_ids }))
}

/** 全局上限判定（AC31）。 */
export function exceedsLimit(active: number, limit: number): boolean {
  return active >= limit
}

// ─────────────────── 存活推导：stalled 与悬挂标记（AC25 / AC47③） ───────────────────

/**
 * `stalled` 阈值默认值：5 分钟（AC25）。
 *
 * 可用 `RDDF_STALLED_THRESHOLD_MS` 覆盖（**默认常量 + 配置项**，两者都有单测）。
 */
export const DEFAULT_STALLED_THRESHOLD_MS = 5 * 60 * 1000

export function stalledThresholdMs(): number {
  const v = Number(process.env.RDDF_STALLED_THRESHOLD_MS)
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : DEFAULT_STALLED_THRESHOLD_MS
}

/**
 * `stalled` = **仍在跑** 且 距上次活动超过阈值（ADR D4 / AC25）。
 *
 * **查询时推导态、不落盘**（写进 `pair.json` 会变成第二份真相）。
 * 边界：`elapsed === threshold` **不算** stalled（严格大于）。
 */
export function isStalled(input: {
  running: boolean
  lastActivityAt: number
  now?: number
  thresholdMs?: number
}): boolean {
  if (!input.running) return false
  const last = toMillis(input.lastActivityAt)
  if (last <= 0) return false
  const now = input.now ?? Date.now()
  const threshold = input.thresholdMs ?? stalledThresholdMs()
  return now - last > threshold
}

/**
 * 槽位悬挂标记（AC47③）：`state` 仍在占槽，但**实际已不在跑**且已超 `stalled` 阈值。
 *
 * 与 `isStalled` 的区别：`stalled` 描述「在跑但没进展」，`dangling` 描述
 * 「登记说占槽、实际没在跑」——后者是**登记态与观测态不一致**的信号。
 * 展示层信号，**不承担回收职责**（回收由 reconcile-on-read 完成，D7.3）。
 */
export function isDangling(input: {
  state: string
  running: boolean
  lastActivityAt: number
  now?: number
  thresholdMs?: number
}): boolean {
  if (input.state !== "active" && input.state !== "dispatching") return false
  if (input.running) return false
  const last = toMillis(input.lastActivityAt)
  if (last <= 0) return false
  const now = input.now ?? Date.now()
  const threshold = input.thresholdMs ?? stalledThresholdMs()
  return now - last > threshold
}


// ───────────────────────────── 内部工具 ─────────────────────────────

/**
 * 停机确认窗口（`suspend` 等后端真正停下）：默认 8s。
 *
 * **取值依据**：上游 `interrupt` 的清理是**异步 settle**（`execution.ts:27-31`）⇒ 必须给它时间。
 * ⚠️ 观测到的 settle 延迟来自**假夹具**（300ms 内 settle）与**一次 E2E**（L2-22 的 `suspend` 在窗口内
 * 成功、未触发超时）——**不是上游 settle 延迟分布的实测** ⇒ 取 **8s** 是「按夹具量级留两个数量级余量」
 * 的保守取值，而非实测推导。上游若改变 settle 时序需重新观测。可配 `RDDF_STOP_TIMEOUT_MS` 覆盖。
 */
export const DEFAULT_STOP_TIMEOUT_MS = 8_000
/** 上界钳制：`suspend` 是 front 回合内的同步等待，不能被配置成无限期（ADR D1 的有界要求）。 */
export const MAX_STOP_TIMEOUT_MS = 60_000

/**
 * 停机确认窗口（单一预算：`wait` 与判活轮询**共用**这一个 W）。
 *
 * **取值依据**：上游 `interrupt` 的清理是**异步 settle**（`execution.ts:27-31`）⇒ 必须给它时间。
 * ⚠️ 观测到的 settle 延迟来自**假夹具**与**一次 E2E**——**不是上游分布实测** ⇒ 8s 是「按夹具量级
 * 留两个数量级余量」的保守取值。上界钳制 60s（见 `MAX_STOP_TIMEOUT_MS`）。
 */
export function stopTimeoutMs(): number {
  const v = Number(process.env.RDDF_STOP_TIMEOUT_MS)
  const base = Number.isFinite(v) && v > 0 ? Math.floor(v) : DEFAULT_STOP_TIMEOUT_MS
  return Math.min(base, MAX_STOP_TIMEOUT_MS)
}

/** 显式赎回「无正面证据也放行」的退化路径（ADR D4）。默认**关闭**（保守侧）。 */
export function allowDegradedSuspend(): boolean {
  return process.env.RDDF_SUSPEND_ALLOW_DEGRADED === "1"
}

/**
 * 读一个 session 的消息。
 *
 * ⚠️ **读失败 ≠ 「没有未终结消息」**：D4 的第二级兜底靠消息时间判断「busy 未投影但仍有活动」，
 * 若把失败当成空消息，该兜底会**失效** ⇒ 可能把仍在跑的后端判成停机 ⇒ 误放槽 ⇒ 并发写。
 * ⇒ 失败必须**显式**返回 `ok:false`，由调用方走保守侧（ADR D11.3「读失败 ⇒ 保守当未停机」）。
 */
async function readSessionMessages(ctx: any, sessionID: string): Promise<{ messages: any[]; ok: boolean }> {
  try {
    const messages = await ctx.session.context({ sessionID })
    return { messages: Array.isArray(messages) ? messages : [], ok: true }
  } catch {
    return { messages: [], ok: false }
  }
}

/**
 * 停机判据的**基线**（ADR `D11.3`）：必须在 `interrupt` **之前**取。
 */
export type StopBaseline = {
  /** `interrupt` 前的 `time.idle` 水位线（0 = 未定义）。 */
  idle: number
  /** `interrupt` 前是否在跑（D4 的判活口径）。 */
  running: boolean
}

/**
 * 取停机判据的基线（**必须在 `interrupt` 之前**调用，见 ADR D11.3）。
 *
 * 返回 `null` = 读失败且**原因不明** ⇒ 调用方**不得**释放槽位（保守侧：宁可判不出停机，
 * 也不能把仍在写的后端放出去 ⇒ 两个后端并发写同一工作树）。
 */
export async function snapshotStopBaseline(ctx: any, sessionID: string): Promise<StopBaseline | null> {
  const { info, missing, unknown } = await readSessionInfo(ctx, sessionID)
  if (missing) return { idle: 0, running: false } // 已不存在 ⇒ 没有东西可等
  if (unknown) return null
  const { messages, ok } = await readSessionMessages(ctx, sessionID)
  if (!ok) return null // 判活算不出来 ⇒ 基线取不到 ⇒ 调用方不释放槽位（保守侧）
  return { idle: toMillis(info?.time?.idle), running: isRunning(info, messages) }
}

/**
 * 等一个后端**确认停机**（ADR `D11.3` 的判据）。
 *
 * ⚠️ **`interrupt` 的返回值不是停机判据**（上游 `run-coordinator.ts:142-162`）：
 * `true` 只表示**已接受**中断——清理**异步 settle**（`execution.ts:27-31`）⇒ 它**可能还在跑**；
 * `false` 有**三种**成因：无执行 / 已在停机过程中（**仍在跑**）/ settle 窗口（fiber 已退、
 * 终态未发布）。两者都不能用来推断「停了」。
 *
 * ⇒ 判据 = 「**判活为假**」+ 基线在跑时再要求「**终态水位线前移**」：
 * - `baseline.running === false`（本来就没在跑）⇒ 判活为假即可（没有 execution 可等，
 *   水位线**不会**前移，不得因此判超时——否则最常见的「挂起一个空闲后端」必然失败）；
 * - `baseline.running === true`（本次中断一个在跑的 execution）⇒ 还要求 `time.idle > baseline.idle`。
 *   `time.idle` 是运行期**唯一写入点**的**严格单调**水位线（`projector.ts:527`），只在
 *   `Execution.Succeeded/Failed/Interrupted` 投影时前移 ⇒ 前移 ⇔ fiber 已跑完 finalizer。
 *   「看起来不忙」**不够**：fiber 已退、finalizer 仍在跑时同样「不忙」。
 *
 * 返回 true = 已确认停机；false = 窗口内仍未确认（读失败 / 判不出来 / 超时）
 * ⇒ 调用方**不得**释放槽位。
 */
export type StopJudge = "wait" | "degraded" | "degraded-forced"

export interface StopOutcome {
  stopped: boolean
  judge: StopJudge
  /** 未停机/降级的原因（诊断用）。 */
  reason?: string
  /** 最后一次判活所用到的消息（供 AC54 的 `suspended_at_message_id` 复用，**不额外读一次**）。 */
  messages?: any[]
}

const WAIT_TIMEOUT = Symbol("wait-timeout")

/**
 * 等一个后端**确认停机**（`ADR-front-stop-confirmation` D1/D3/D4 的判据）。
 *
 * 三条件**合取**：① `ctx.session.wait` 有界返回（execution 级证据，覆盖「清理期间的后继」）；
 * ② 判活为假；③（**仅当基线在跑时**）`time.idle` 相对快照前移（DB 终态可见）。
 *
 * 退化（ADR D4）：`wait` 缺失**或调用失败** ⇒ `judge="degraded"`：
 * - 基线**在跑** ⇒ 水位线前移是正面证据 ⇒ 允许判停机（交给调用方决定是否放行）；
 * - 基线**不在跑** ⇒ **没有正面证据** ⇒ `stopped:false`（`reason:"degraded_no_evidence"`）。
 * 调用方可用 `RDDF_SUSPEND_ALLOW_DEGRADED=1` 显式赎回（`judge` 变 `degraded-forced` + ledger 留痕）。
 */
export async function waitStopped(
  ctx: any,
  sessionID: string,
  baseline: StopBaseline,
  timeoutMs = stopTimeoutMs(),
  /**
   * `strict` = **多实例部署**（`ADR-front-stop-ownership` D2）：`wait` 不提供任何
   * execution 级证据 ⇒ 即便基线**不在跑**也要求水位线前移（唯一跨实例正面证据），
   * 且 `stop_judge` 报 `"degraded"`（不得谎称拿到了 execution 级证据）。
   */
  opts?: { strict?: boolean },
): Promise<StopOutcome> {
  const deadline = Date.now() + timeoutMs
  const strict = opts?.strict === true
  const waitFn = typeof ctx?.session?.wait === "function" ? ctx.session.wait : undefined
  // 严格模式下「基线不在跑」这一支也走**退化族**的判据（无 execution 级证据）。
  let judge: StopJudge = strict && !baseline.running ? "degraded" : waitFn ? "wait" : "degraded"
  let waitSettled = false
  let waitErr: any
  let waitTimedOut = false

  if (waitFn) {
    let w: Promise<any>
    try {
      w = Promise.resolve(waitFn.call(ctx.session, { sessionID }))
    } catch (e) {
      w = Promise.reject(e)
    }
    // ⚠️ 先取原 promise、再分叉：`catch` 只用于消除 unhandled rejection，**不得**吞错
    // （否则分不出 `NotFound`（D3）与其它错误（退化））。
    w.catch(() => {})
    const outcome = await Promise.race([
      w.then(
        () => ({ ok: true as const }),
        (e) => ({ ok: false as const, e }),
      ),
      sleep(Math.max(0, deadline - Date.now())).then(() => WAIT_TIMEOUT),
    ])
    if (typeof outcome === "symbol") waitTimedOut = true
    else if (outcome.ok) waitSettled = true
    else waitErr = outcome.e
  }

  // D3：`wait` 的第一跳就是 `get` ⇒ 后端已删会抛 `NotFound` ⇒ **视为已停机**（按 D12 释放）
  if (waitErr && isSessionMissingError(waitErr)) return { stopped: true, judge, reason: "missing" }

  if (waitErr) judge = "degraded" // 端点存在但调用失败 ⇒ 不能当作正面证据
  if (waitTimedOut) return { stopped: false, judge, reason: "wait_timeout" }

  if (!waitSettled) {
    // 退化路径
    if (!baseline.running && !strict) return { stopped: false, judge, reason: "degraded_no_evidence" }
    // 基线在跑 ⇒ 用「判活为假 + 水位线前移」兜底（水位线是 DB 级的正面证据）
  }

  // ⑥/⑦：判活为假 +（基线在跑时）水位线前移；**各自至少判一次**（W 极小也不跳）
  let lastMessages: any[] | undefined
  let judged = false
  // **矛盾**：`wait` 已返回（有界）却仍判活为真 ⇒ 两个观测互相矛盾 ⇒ `wait` 没提供
  // 可用的信息（跨实例空转，或返回后又被唤起）⇒ reason 记 `wait_no_op`（≠ `still_running`）。
  let contradiction = false
  for (;;) {
    const { info, missing, unknown } = await readSessionInfo(ctx, sessionID)
    if (missing) return { stopped: true, judge, reason: "missing", messages: lastMessages }
    if (!unknown) {
      const { messages, ok } = await readSessionMessages(ctx, sessionID)
      if (ok) {
        lastMessages = messages
        judged = true
        const running = isRunning(info, messages)
        const idle = toMillis(info?.time?.idle)
        // 严格模式下，基线**不在跑**也要求水位线前移。
        const watermarkOk = baseline.running || strict ? idle > baseline.idle : true
        if (running && waitSettled) contradiction = true
        if (!running && watermarkOk) return { stopped: true, judge, messages }
      }
    }
    if (Date.now() >= deadline) break
    await sleep(200)
  }
  return {
    stopped: false,
    judge,
    reason: contradiction ? "wait_no_op" : judged ? "still_running" : "unreadable",
    messages: lastMessages,
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function stateDirOf(stateRoot: string): string {
  return path.join(stateRoot, ".rddf", "state")
}

function lockDirOf(stateRoot: string): string {
  return path.join(stateRoot, ".rddf", "state", ".role.lock")
}

/**
 * 判断一次 `session.get` 失败是否意味着「**该 session 确实不存在**」。
 *
 * ⚠️ **必须窄判**：上游对不存在的 session 抛 tagged `Session.NotFoundError`
 * （`packages/core/src/session/error.ts:10`），而**其它错误**（DB 抖动、权限、传输失败）
 * **不代表它已被删除**。
 *
 * 把所有错误都当成「已删除」的后果（都发生在同一条槽位路径上）：
 * - `planSlot` 会把一个**活着的**后端判成空闲 ⇒ reconcile 释放它的槽位 ⇒
 *   **两个后端并发写同一工作树**（破坏单写者不变式）；
 * - `dispatch(resume=…)` 会**误墓碑**一个活着的后端并新建重复后端。
 *
 * ⇒ 判不出来时一律走**保守侧**：当作「它还在」（占槽、不处置）。
 *
 * ⚠️ **不得裸判 `404` 子串 / 结构化 status**：传输层错误的消息里完全可能带 `404`
 * （如 `ECONNRESET after 404 bytes`），而 **`wait` 端点缺失**时上游同样给 404
 * （`HandlerNotFound`）——两者都**不是**「该 session 已删除」。把这类错误判成已删除会
 * 直接触发上面的误放槽，且会让 ADR S8 的「wait 4xx ⇒ degraded」失效。只认：
 * 1. 上游 tagged 错误（实测：`_tag: "SessionNotFoundError"`）；
 * 2. **session 语义**的消息措辞（`Session not found` / `no such session` / `notfound`）。
 * 两者都不命中 ⇒ `unknown` ⇒ 保守当「仍在」。
 */
export function isSessionMissingError(err: any): boolean {
  const tag = err?._tag ?? err?.tag ?? err?.constructor?._tag ?? err?.name
  if (typeof tag === "string" && /notfound/i.test(tag.replace(/[._\s]/g, ""))) return true
  const msg = String(err?.message ?? err ?? "")
  // `\b` 防止把 `HandlerNotFound` 这类「句柄缺失」误判成 session 缺失
  return /session[^.]{0,40}\bnot\s*found\b|session\.not\s*found|no\s+such\s+session/i.test(msg)
}

/**
 * 读一个 session 的信息，三态：
 * - `present`  —— 读到了；
 * - `missing`  —— **确认**不存在（上游 NotFoundError）；
 * - `unknown`  —— 读失败但**原因不明** ⇒ 保守当作「它还在」。
 */
export async function readSessionInfo(
  ctx: any,
  sessionID: string,
): Promise<{ info: any; missing: boolean; unknown: boolean }> {
  try {
    const info = await ctx.session.get({ sessionID })
    return { info, missing: false, unknown: false }
  } catch (e: any) {
    if (isSessionMissingError(e)) return { info: undefined, missing: true, unknown: false }
    return { info: undefined, missing: false, unknown: true }
  }
}

/**
 * 锁外：同 `workRoot` 的占槽候选 + 它们的活体判定。
 *
 * ⚠️ 活体查询是 async ⇒ **必须在锁外**（`withLock` 不可 await）。
 */
export async function planSlot(
  ctx: any,
  stateRoot: string,
  workRoot: string,
): Promise<{ candidates: Array<{ session_id: string; state: SlotState; work_root: string }>; busyOf: Record<string, boolean> }> {
  const pairs = readPairs(stateRoot)
  const candidates = slotOccupants(pairs, workRoot)
  const busyOf: Record<string, boolean> = {}
  for (const c of candidates) {
    const { info, missing, unknown } = await readSessionInfo(ctx, c.session_id)
    if (unknown) {
      // 读失败但原因不明 ⇒ **保守**：当作它还在（占槽，不释放）——否则一次抖动就会
      // 让两个后端并发写同一工作树。
      busyOf[c.session_id] = true
      continue
    }
    // 后端**确认**已消失 ⇒ 不再占槽（视为空闲，可回收）
    if (missing) {
      busyOf[c.session_id] = false
      continue
    }
    // 补 messages：`isRunning` 的第二级有 `busy === 0` 前置 ⇒ 会漏 stale-busy
    let messages: any[] | undefined
    try {
      messages = await ctx.session.context({ sessionID: c.session_id })
    } catch {
      messages = undefined
    }
    busyOf[c.session_id] = stillRunning(info, messages)
  }
  return { candidates, busyOf }
}

export interface SlotClaim {
  ok: boolean
  holder?: { session_id: string; state: SlotState; work_root: string; owner_agent: "front" | "plan"; owner_session_id: string | null }
  /** 被 reconcile 释放（翻转为 idle）的条目。 */
  released?: string[]
  /** 命中「该工作树正在停机」的进程内守卫（`ADR-front-stop-confirmation` D2）。 */
  stopping?: { backend_session_id: string; front_session_id?: string }
  /**
   * 命中「墓碑条目不可复活」写面守卫（`ADR-build-side-orchestration` D13.1）：
   * 目标条目的登记态是 `tombstone` ⇒ **拒绝认领**（不 bump、不写 `dispatching`）。
   */
  tombstoned?: { session_id: string }
  /**
   * 角色租约拒绝（ADR-role-aware-permissions D6 / AC18）：**指名持有者**。
   * 键 = `(workRoot, 工作角色)`；后端的工作角色 = 它的 `role_class`。
   */
  lease?: { reason: string; holder_session_id?: string; holder_work_root?: string }
}

/** 停机守卫命中时的拒绝文案（**不得**含「请先 suspend」，否则模型会循环重试）。 */
export function stopBlockedMessage(guard: { backend_session_id: string; front_session_id?: string }): string {
  return (
    `后端 ${guard.backend_session_id} 正在停机（由会话 ${guard.front_session_id ?? "另一会话"} 发起），` +
    `请等它结束再派发`
  )
}

/**
 * 锁内：reconcile（已空闲的 `active` → `idle`）+ 占槽判定 + 登记新条目。
 *
 * **同一次临界区**完成（AC26③）：检查与登记不可分两次锁（check-then-act 会双双通过）。
 * 锁内**只做同步读改写**（无 await、无自取锁的调用）。
 */
export function claimSlot(input: {
  stateRoot: string
  workRoot: string
  busyOf: Record<string, boolean>
  sessionID: string
  frontSessionID: string | undefined
  ownerAgent?: "front" | "plan"
  agent: string
  kind: string
  goalKey?: GoalKey
  register?: boolean
  /** role_class（能力画像）：与治理身份分开；resume 时以登记值为准（D6）。 */
  roleClass?: string
}): SlotClaim {
  const { stateRoot, workRoot, busyOf, sessionID } = input
  mkdirSync(stateDirOf(stateRoot), { recursive: true })
  let result: SlotClaim = { ok: true }
  withLock(lockDirOf(stateRoot), () => {
    // ⓪ 停机守卫（锁内**重验**：早拒与锁内之间仍可能被置上）
    const guard = stopGuardAt(stateRoot, workRoot)
    if (guard) {
      result = { ok: false, stopping: { backend_session_id: guard.backend_session_id, front_session_id: guard.front_session_id } }
      return
    }
    const pairs = readPairs(stateRoot)
    const released: string[] = []
    // ① reconcile：已空闲的占槽条目翻转为 idle（释放槽位）
    for (const c of slotOccupants(pairs, workRoot)) {
      if (c.session_id === sessionID) continue
      // ⚠️ `ADR-front-cancel-release` D3②：**被 `cancel_pending` 钉住的条目不得被自动放行**。
      // 钉住的含义 = 「刚才有一次 `cancel` 因证据不足被拒绝」⇒ 该后端**可能还在写**这个工作树
      // ⇒ reconcile 把它翻成 `idle` 会把槽位放掉 ⇒ 双写者从后门回来。
      // 出口只有三条：`cancel` 成功 / `cancel({force:true})` / 后端被删（ADR D3④ 崩溃恢复规则）。
      if (pairs[c.session_id]?.cancel_pending) continue
      if (busyOf[c.session_id] === false && c.state === "active") {
        // reconcile 释放 = **归属变更** ⇒ 归属版本 +1（否则旧快照仍会匹配）。
        pairs[c.session_id] = { ...pairs[c.session_id], state: "idle", claim_gen: nextClaimGen(pairs[c.session_id]) }
        released.push(c.session_id)
      }
    }
    // ①' 墓碑无出边（ADR D13.1 写面守卫）：墓碑条目**不可**被认领复活。
    //      锁内判定（与登记同临界区）⇒ 杜绝「锁外判活 → 锁内已被墓碑」的竞态。
    const existingForClaim = pairs[sessionID]
    if (existingForClaim && existingForClaim.state === "tombstone") {
      if (released.length > 0) writePairs(stateRoot, pairs)
      result = { ok: false, tombstoned: { session_id: sessionID } }
      return
    }
    // ② 占槽判定（重验：此刻仍占槽者 ⇒ 拒绝）
    const holder = slotOccupants(pairs, workRoot).find((c) => c.session_id !== sessionID)
    if (holder) {
      if (released.length > 0) writePairs(stateRoot, pairs)
      result = { ok: false, holder, released }
      return
    }
    // ②'0 租约随槽位释放：槽位**不占位**（idle / suspended / 已被 reconcile 翻 idle）
    //      ⇒ 其角色租约一并释放（**同临界区** ⇒ 用 `*Locked` 变体，锁内不得再取锁）。
    //      语义：租约 = 槽位在 `(workRoot, 角色)` 上的投影 ⇒ 槽位放了，租约也放。
    for (const [sid, entry] of Object.entries(pairs)) {
      if (!entry || typeof entry !== "object") continue
      const e = entry as any
      if (e.work_root !== workRoot) continue
      if (e.state === "dispatching" || e.state === "active") continue // 仍占槽 ⇒ 租约保留
      if (!e.role_class) continue
      releaseLeaseLocked({
        stateRoot,
        workRoot: e.work_root,
        role: e.role_class,
        sessionID: sid,
      })
    }
    // ②' 角色租约（**同一临界区** ⇒ 不得另取锁 ⇒ 用 `acquireLeaseLocked`）
    //     主会话 ↔ 后端**同角色** ⇒ 拒绝（ADR-role-aware-permissions D6 / AC18）。
    //     键 = `(workRoot, 工作角色)`；后端的工作角色 = `role_class`（不是 `current_role`）。
    if (input.roleClass) {
      const lease = acquireLeaseLocked({
        stateRoot,
        workRoot,
        role: input.roleClass as any,
        sessionID,
        kind: "backend",
        roleClass: input.roleClass,
      })
      if (!lease.ok) {
        result = {
          ok: false,
          lease: {
            reason: lease.reason,
            holder_session_id: lease.holder?.session_id,
            holder_work_root: lease.holder?.work_root,
          },
        }
        return
      }
    }
    // ③ 登记（state=dispatching：简报尚未确认消费）
    if (input.register !== false) {
      pairs[sessionID] = {
        ...(pairs[sessionID] ?? {}),
        // 认领 = **归属变更** ⇒ 归属版本 +1（既有条目保留并递增，不归零）。
        claim_gen: nextClaimGen(pairs[sessionID]),
        front_session_id: input.frontSessionID ?? null,
        // 归属主体（`ADR-plan-delegate-engineering-session` D5）；缺失一律按 front 解释
        owner_agent: input.ownerAgent ?? pairs[sessionID]?.owner_agent ?? "front",
        canonical_root: stateRoot,
        agent: input.agent,
        kind: input.kind,
        registered_at: pairs[sessionID]?.registered_at ?? new Date().toISOString(),
        last_used_at: new Date().toISOString(),
        work_root: workRoot,
        state: "dispatching" as SlotState,
        // role_class：登记值是 resume 的权威（未传入时沿用已有值；存量条目保持缺失）。
        ...(input.roleClass !== undefined ? { role_class: input.roleClass } : {}),
        ...(input.goalKey ? { goal_key: input.goalKey } : {}),
      }
      writePairs(stateRoot, pairs)
      // role.json 的 session 分区：**同一临界区**写入（工程 session 开局要读自己的角色）
      if (input.kind === "engineering") {
        writeRoleSession(
          stateRoot,
          sessionID,
          input.agent,
          (input.roleClass as any) ?? undefined,
        )
      }
    } else if (released.length > 0) {
      writePairs(stateRoot, pairs)
    }
    result = { ok: true, released }
  })
  return result
}

export interface BuildAdapterAdmissionInput {
  ctx: any
  stateRoot: string
  workRoot: string
  sessionID: string
  frontSessionID?: string
  /** 默认 `build`（ADR-build-side-orchestration D4：build adapter 在 build 侧）。 */
  agent?: string
  /** 默认 `engineering`。 */
  kind?: string
  roleClass?: string
  goalKey?: GoalKey
}

/**
 * build adapter 参与**唯一原子准入点**的单写者 API（ADR-build-side-orchestration D4/D5 过渡期）。
 *
 * 固定顺序：锁外 `planSlot` → 单次 `claimSlot` 临界区（检查与登记同一次锁内完成）。
 * **不并列第二套锁、不直写 `pair.json`/`ledger.jsonl`/`.role.lock`**；
 * 旧 `delegate`/`dispatch` 与所有 adapter 共用这一张槽位表 / 同一原子准入点。
 */
export async function admitBuildTask(input: BuildAdapterAdmissionInput): Promise<SlotClaim> {
  const { busyOf } = await planSlot(input.ctx, input.stateRoot, input.workRoot)
  return claimSlot({
    stateRoot: input.stateRoot,
    workRoot: input.workRoot,
    busyOf,
    sessionID: input.sessionID,
    frontSessionID: input.frontSessionID,
    agent: input.agent ?? "build",
    kind: input.kind ?? "engineering",
    ...(input.roleClass !== undefined ? { roleClass: input.roleClass } : {}),
    ...(input.goalKey ? { goalKey: input.goalKey } : {}),
  })
}

/**
 * 锁内：翻转某条目的 `state`（调用方必须已持有锁）。
 *
 * ⚠ ADR D13.1 写面守卫（墓碑无出边）：墓碑是终态 ⇒ **不得**被回翻成非墓碑态
 *   （否则旧 resume 路径可复活墓碑条目 ⇒ 后端持槽在写而 handle 已 latch `terminal`
 *   ⇒ 不可终止的幽灵写入者）⇒ 拒绝时**不写盘**、返回 `false`。
 */
export function setSlotState(stateRoot: string, sessionID: string, state: SlotState): boolean {
  const pairs = readPairs(stateRoot)
  if (!pairs[sessionID]) return false
  const prev = pairs[sessionID]
  if (prev.state === "tombstone" && state !== "tombstone") return false
  // 状态翻转 = **归属变更** ⇒ 归属版本 +1（`ADR-front-stop-ownership` D1）。
  const next: any = { ...prev, state, claim_gen: nextClaimGen(prev) }
  // 墓碑 = 终态 ⇒ **不得**带 `cancel_pending`（`ADR-front-cancel-release` D3④）：
  // 钉住只对「仍占槽、可能还在写」的条目有意义；墓碑条目不再占槽 ⇒ 钉住是残留状态。
  if (state === "tombstone") delete next.cancel_pending
  pairs[sessionID] = next
  writePairs(stateRoot, pairs)
  return true
}

/** 授权类 reason（释放被拒）——词汇表见 ADR D1，**不得**新增未列出的取值。 */
export type ReleaseReason =
  | "slot_reclaimed"
  | "slot_state_changed"
  | "slot_entry_gone"
  | "slot_already_released"

export interface ReleaseOutcome {
  ok: boolean
  reason?: ReleaseReason
  /** 释放后的归属版本（成功时）。 */
  gen?: number
}

/**
 * **授权释放**（`ADR-front-stop-ownership` D1）：锁内证明「我要释放的那份槽位
 * **仍然是我判读时的那一份**」，否则不释放。
 *
 * **判定顺序（写死，ADR AC15）**：
 * 1. 条目不存在 ⇒ `slot_entry_gone`；
 * 2. 状态已是 `idle`/`suspended` ⇒ `slot_already_released`（幂等、**不 bump、不 interrupt**）；
 * 3. `claim_gen ≠ 快照值` ⇒ `slot_reclaimed`；
 * 4. 状态不在期望集合 ⇒ `slot_state_changed`。
 *
 * ⚠️ 顺序 2 必须在 3 之前：`claimSlot` 的 reconcile 会把**别人**的 `active` 翻成 `idle`
 * 并 bump 其归属版本 ⇒ 先比代号会把「最常见的空闲 suspend」误报成「被别人认领」。
 */
export function releaseSlotAuthorized(input: {
  /** 条目**实际所在**的 `pair.json` 根（`lookupPairWithRoot` 给出）。 */
  pairRoot: string
  sessionID: string
  /** 判读时快照的归属版本。 */
  expectedGen: number
  /** 期望的状态集合（释放前必须仍是其中之一）。 */
  expectedStates: SlotState[]
  /**
   * ADR D13.1：是否允许把 `suspended` 条目翻成终态（墓碑）。
   * **默认 false** = 旧语义（`idle`/`suspended` ⇒ 幂等 no-op `slot_already_released`）
   * ⇒ legacy 路径（`plugins/delegate.ts` 注册的那个 `cancel`）**逐字不变**。
   */
  allowSuspendedTombstone?: boolean
  /** 释放后的新状态。 */
  newState: SlotState
  /** 同临界区一起回填的字段（如 `suspended_at_message_id`）。 */
  extraFields?: Record<string, unknown>
  /**
   * 同临界区落盘的 ledger 行（`ADR-front-cancel-release` 实现约束 4：
   * ledger append 与 pair 写在**同一次 `withLock`** ⇒ 杜绝「只写一半」的路径）。
   */
  ledgerRows?: any[]
  /** ledger 落盘根（默认 = `pairRoot`；存量 worktree 场景 ledger 仍在 canonical root）。 */
  ledgerRoot?: string
}): ReleaseOutcome {
  const { pairRoot, sessionID, expectedGen, expectedStates, newState, extraFields } = input
  let out: ReleaseOutcome = { ok: false }
  mkdirSync(stateDirOf(pairRoot), { recursive: true })
  withLock(lockDirOf(pairRoot), () => {
    const pairs = readPairs(pairRoot)
    const entry = pairs[sessionID]
    if (!entry) {
      out = { ok: false, reason: "slot_entry_gone" }
      return
    }
    const state = entry.state
    // ⚠ `suspended` 的早退在 `claim_gen` / `expectedStates` 判定**之前**
    //   （ADR D13.1「机制落点」②）⇒ **只扩期望状态集合不生效**。
    //   目标态须显式放行 `suspended`，其合法性改由 `expectedStates` + `claim_gen` 决定。
    if (state === "idle" || (state === "suspended" && !input.allowSuspendedTombstone)) {
      out = { ok: false, reason: "slot_already_released" }
      return
    }
    if (readClaimGen(entry) !== expectedGen) {
      out = { ok: false, reason: "slot_reclaimed" }
      return
    }
    if (!expectedStates.includes(state)) {
      out = { ok: false, reason: "slot_state_changed" }
      return
    }
    // 释放 + 字段回填 + bump ⇒ **同一次临界区**（杜绝「只写一半」的路径）。
    const gen = nextClaimGen(entry)
    pairs[sessionID] = { ...entry, ...(extraFields ?? {}), state: newState, claim_gen: gen }
    writePairs(pairRoot, pairs)
    // ledger 行同临界区落盘（`extraFields` 里的 `undefined` 值会被 JSON.stringify 丢弃
    // ⇒ `cancel_pending: undefined` 即「字段消失」）。
    if (input.ledgerRows?.length) {
      const lr = input.ledgerRoot ?? pairRoot
      for (const row of input.ledgerRows) appendLedgerLine(lr, row)
    }
    out = { ok: true, gen }
  })
  return out
}

/**
 * 钉住「一次被拒绝的 `cancel`」（`ADR-front-cancel-release` D3）。
 *
 * **为什么需要**：被拒绝的 `cancel` 说明「该后端可能还在写这个工作树」⇒ `claimSlot` 的
 * reconcile（把「已空闲的 `active`」翻成 `idle`）**不得**把它放掉 ⇒ 双写者会从后门回来。
 *
 * **判定顺序**（同 `releaseSlotAuthorized`，授权类优先）：
 * 1. 条目不存在 ⇒ `slot_entry_gone`；
 * 2. 状态已是 `idle`/`suspended` ⇒ `slot_already_released`（已不占槽 ⇒ 无需钉）；
 * 3. `claim_gen ≠ 快照值` ⇒ `slot_reclaimed`（**归属已变 ⇒ 不得钉**：钉住会挡住新占者的
 *    reconcile ⇒ 把新占者变成死槽 —— 那正是本篇要消灭的「砖死」的新形态，D3③）。
 *
 * ⚠️ **不 bump 归属版本**：钉住是**良性写**（不改槽位归属）⇒ 与 `setPairFields` 同口径。
 */
export function markCancelPending(input: {
  pairRoot: string
  sessionID: string
  expectedGen: number
  pending: { baseline_idle: number; baseline_running: boolean; at: string }
  /** 同临界区落盘的 ledger 行（单写者纪律）。 */
  ledgerRows?: any[] | ((res: { ok: boolean; reason?: ReleaseReason }) => any[])
  ledgerRoot?: string
}): { ok: boolean; reason?: ReleaseReason } {
  const { pairRoot, sessionID, expectedGen, pending } = input
  let out: { ok: boolean; reason?: ReleaseReason } = { ok: false }
  mkdirSync(stateDirOf(pairRoot), { recursive: true })
  withLock(lockDirOf(pairRoot), () => {
    const pairs = readPairs(pairRoot)
    const entry = pairs[sessionID]
    let res: { ok: boolean; reason?: ReleaseReason }
    if (!entry) {
      res = { ok: false, reason: "slot_entry_gone" }
    } else if (entry.state === "idle" || entry.state === "suspended") {
      res = { ok: false, reason: "slot_already_released" }
    } else if (readClaimGen(entry) !== expectedGen) {
      res = { ok: false, reason: "slot_reclaimed" }
    } else {
      pairs[sessionID] = { ...entry, cancel_pending: pending }
      writePairs(pairRoot, pairs)
      res = { ok: true }
    }
    out = res
    // ledger 行**无论钉住成败**都落盘（拒绝这件事本身必须留痕）；行内容可依赖钉住结果
    // （`ledgerRows` 传函数 ⇒ 在临界区内按最终结果生成）。
    const rows = typeof input.ledgerRows === "function" ? input.ledgerRows(res) : input.ledgerRows ?? []
    if (rows.length) {
      const lr = input.ledgerRoot ?? pairRoot
      for (const row of rows) appendLedgerLine(lr, row)
    }
  })
  return out
}

/**
 * 消费确认（ADR D7.2 / AC44 / Phase 0）：
 *
 * 判据 = **该简报的 `message.id` 出现在 `session.context()` 的消息 id 集合里**。
 *
 * ⚠️ `prompt()` 在**入队时**就返回并分配了 id ⇒ **「拿到 id」≠「已消费」**。
 */
export async function waitBriefConsumed(
  ctx: any,
  sessionID: string,
  messageID: string,
  timeoutMs = consumeTimeoutMs(),
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    let messages: any = []
    try {
      messages = await ctx.session.context({ sessionID })
    } catch {
      messages = []
    }
    if (contextMessageIds(messages).has(messageID)) return true
    if (Date.now() >= deadline) return false
    await sleep(CONSUME_POLL_MS)
  }
}

/** 名册索引 metadata（ADR D2.3；**整体替换语义** ⇒ 每次写必须回传完整对象）。 */
export function buildMetadata(input: {
  frontSessionID: string | undefined
  goalKey: GoalKey
  canonicalRoot: string
  workRoot: string
  projectDir: string
  baselineMessageID: string | undefined
  dispatchedAt: string
  state: SlotState
  ownerAgent?: "front" | "plan"
}): Record<string, unknown> {
  return {
    delegated_by: DELEGATED_BY,
    front_session_id: input.frontSessionID ?? null,
    owner_agent: input.ownerAgent ?? "front",
    goal_key: input.goalKey,
    canonical_root: input.canonicalRoot,
    work_root: input.workRoot,
    project_dir: input.projectDir,
    baseline_message_id: input.baselineMessageID ?? null,
    dispatched_at: input.dispatchedAt,
    state: input.state,
  }
}

/**
 * 列出宿主侧被本插件派发的后端（**兜底路径**：全库 list + cursor 续扫）。
 *
 * ⚠️ 必须**扫到全量**（ADR D2.4）：list 按 `time.updated` 降序、默认 limit=50 ⇒
 * 长期 idle 的后端会沉出窗口。⚠️ **不得用 `directory` 过滤**（重建时恰恰不知道有哪些目录）。
 */
export async function listDelegatedSessions(ctx: any): Promise<any[]> {
  const out: any[] = []
  let cursor: any = undefined
  for (let guard = 0; guard < 200; guard++) {
    const page = await ctx.session.list(cursor ? { cursor } : {})
    const data = Array.isArray(page?.data) ? page.data : []
    for (const item of data) {
      if (item?.metadata?.delegated_by === DELEGATED_BY) out.push(item)
    }
    const next = page?.cursor?.next
    if (!next) break
    cursor = next
  }
  return out
}

// ───────────────────────────── 状态与索引同步 ─────────────────────────────

/** 锁内合并写 pair 条目的若干字段（调用方无需持锁；内部自取）。 */
export function setPairFields(stateRoot: string, sessionID: string, fields: Record<string, unknown>): void {
  mkdirSync(stateDirOf(stateRoot), { recursive: true })
  withLock(lockDirOf(stateRoot), () => {
    const pairs = readPairs(stateRoot)
    if (!pairs[sessionID]) return
    pairs[sessionID] = { ...pairs[sessionID], ...fields }
    writePairs(stateRoot, pairs)
  })
}

/** 锁内翻转 + 自取锁的包装（独立步骤用；不可在已持锁时调用）。 */
export function updateSlotState(stateRoot: string, sessionID: string, state: SlotState): void {
  mkdirSync(stateDirOf(stateRoot), { recursive: true })
  withLock(lockDirOf(stateRoot), () => {
    setSlotState(stateRoot, sessionID, state)
  })
}

/**
 * 同步宿主 metadata 的 `state`（整体替换语义 ⇒ 必须先读回完整对象再写）。
 *
 * metadata 是**可丢弃索引**（ADR D2.1），权威态在 pair.json；本函数只保证展示态不漂移。
 */
export async function syncMetadataState(ctx: any, sessionID: string, state: SlotState): Promise<void> {
  try {
    const cur = await ctx.session.get({ sessionID })
    const md = { ...((cur as any)?.metadata ?? {}), state }
    await ctx.session.update({ sessionID, metadata: md })
  } catch {
    /* 后端已消失：索引随之消失即可（ADR D2.1「随 session 删除自动消失」） */
  }
}

/**
 * 全局活跃后端计数（AC31）：跨工作树的占槽后端数。
 *
 * ⚠️ **必须以 `pair.json` 的权威态为准**，不能只读 metadata 索引：
 * metadata 是**可丢弃索引**，可能过期（例如 reconcile 已把后端翻成 `idle`，
 * 或已被 suspend，但 metadata 仍是 `active`）⇒ 用过期值计数会**多算**，
 * 造成「并发上限已达」的**误拒**（E2E L2-22 实测踩到：已 `idle` 的后端仍占着额度）。
 *
 * 权威态的读法：metadata 里的 `canonical_root` = stateRoot ⇒ 读该仓的 `pair.json`
 * 取该 session 的 `state`；读不到（仓已删/条目缺失）时**退回** metadata 的值。
 */
function authoritativeSlotState(b: any): SlotState | undefined {
  const md = (b as any)?.metadata ?? {}
  let state = md.state
  const stateRoot = typeof md.canonical_root === "string" ? md.canonical_root : undefined
  const sid = (b as any)?.id
  if (stateRoot && typeof sid === "string") {
    try {
      const entry = lookupPair(stateRoot, sid)
      if (entry && isSlotState(entry.state)) state = entry.state
    } catch {
      /* 读不到就退回 metadata 的值 */
    }
  }
  return isSlotState(state) ? state : undefined
}

function holdsQuota(b: any): boolean {
  const state = authoritativeSlotState(b)
  return state === "active" || state === "dispatching"
}

/** 后端占槽的**工作树**（权威值在 `pair.json`；metadata 索引可能过期 ⇒ 只作兜底）。 */
function authoritativeWorkRoot(b: any): string {
  const md = (b as any)?.metadata ?? {}
  const stateRoot = typeof md.canonical_root === "string" ? md.canonical_root : undefined
  const sid = (b as any)?.id
  if (stateRoot && typeof sid === "string") {
    try {
      const entry = lookupPair(stateRoot, sid)
      const wr = entry?.work_root
      if (typeof wr === "string" && wr.length > 0) return wr
    } catch {
      /* 读不到就退回 metadata 的值 */
    }
  }
  return typeof md.work_root === "string" ? md.work_root : "?"
}

/**
 * 一个后端**当前**的槽位态（读权威态 `pair.json`，读不到才退回 metadata 索引）。
 *
 * metadata 是**可丢弃索引**、可能过期 ⇒ 判「谁占着额度」必须以 pair 为准。
 */
export async function countActiveBackends(ctx: any): Promise<number> {
  const backends = await listDelegatedSessions(ctx)
  let n = 0
  for (const b of backends) if (holdsQuota(b)) n++
  return n
}

/**
 * 插件侧记住的「后端 session_id → stateRoot」映射。
 *
 * **用途**：后端被外部删除后，`ctx.session.get` 拿不到 `location` ⇒ 无法反推它属于哪个
 * 工程仓 ⇒ 读不到它的 pair 条目 ⇒ 无法按 ADR D12 的矩阵处置（墓碑 / 落 vanished 行）。
 * 这个映射在**插件进程存活期间**补上这条缺口；跨进程重启会丢（此时靠调用方传
 * `project_dir` 兜底）。
 */
const backendRootCaches = new WeakMap<object, Map<string, string>>()

function rootCache(ctx: any): Map<string, string> {
  let m = backendRootCaches.get(ctx)
  if (!m) {
    m = new Map()
    backendRootCaches.set(ctx, m)
  }
  return m
}

/** 记住「后端 session_id → stateRoot」（按 ctx 隔离，避免跨实例/跨测试串味）。 */
export function rememberBackendRoot(ctx: any, sessionID: string, stateRoot: string): void {
  if (typeof sessionID === "string" && sessionID.length > 0) rootCache(ctx).set(sessionID, stateRoot)
}

/** 回查「后端 session_id → stateRoot」；未记住则 undefined。 */
export function recallBackendRoot(ctx: any, sessionID: string): string | undefined {
  return backendRootCaches.get(ctx)?.get(sessionID)
}

/** 定位一个后端所属的仓库根（stateRoot/workRoot）+ 其 pair 条目。 */
/**
 * 定位一个后端所属的仓库根（stateRoot/workRoot）+ 其 pair 条目。
 *
 * ⚠️ **不再抛错**（ADR D12）：已删后端拿不到 `location` ⇒ 可能定位不到 ⇒
 * 返回 `located:false` + `missing:true`，由调用方按 D12 矩阵返回**明确结果**，
 * **不得**抛「无法定位工作目录」把调用方逼死路。
 *
 * 定位来源（按优先级）：① 调用方给的 `project_dir` 提示；② session 自己的 `location`
 * （存活时）；③ 插件侧记忆映射（`rememberBackendRoot`）。
 */
export async function locateBackend(
  ctx: any,
  sessionID: string,
  hintDir?: string,
): Promise<{
  stateRoot?: string
  workRoot?: string
  /** 条目**实际所在**的 `pair.json` 根（释放必须写回同一个文件）。 */
  pairRoot?: string
  entry?: any
  info?: any
  missing: boolean
  unknown: boolean
  located: boolean
}> {
  const { info, missing, unknown } = await readSessionInfo(ctx, sessionID)
  let dir: string | undefined
  if (typeof hintDir === "string" && hintDir.length > 0) dir = hintDir
  if (!dir) {
    const loc = (info as any)?.location?.directory
    if (typeof loc === "string" && loc.length > 0) dir = loc
  }
  if (!dir) {
    const remembered = recallBackendRoot(ctx, sessionID)
    if (remembered) {
      const roots = canonicalRoot(remembered)
      const hit = lookupPairWithRoot(roots.stateRoot, sessionID, roots.workRoot)
      return { ...roots, entry: hit?.entry, pairRoot: hit?.root, info, missing, unknown, located: true }
    }
    return { info, missing, unknown, located: false }
  }
  const { stateRoot, workRoot } = canonicalRoot(dir)
  const hit = lookupPairWithRoot(stateRoot, sessionID, workRoot)
  rememberBackendRoot(ctx, sessionID, stateRoot)
  return { stateRoot, workRoot, entry: hit?.entry, pairRoot: hit?.root, info, missing, unknown, located: true }
}

/** 落一条「终态行」（**无 `event` 字段**；`outcome:"vanished"` = 后端被外部删除）。 */
export function appendVanishedRow(
  stateRoot: string,
  sessionID: string,
  entry: any,
  workRoot: string | undefined,
): void {
  appendLedger(stateRoot, {
    recorded_at: new Date().toISOString(),
    kind: entry?.kind ?? "engineering",
    front_session_id: entry?.front_session_id ?? null,
    backend_session_id: sessionID,
    agent: entry?.agent ?? null,
    goal: entry?.goal ?? null,
    scope: entry?.scope ?? [],
    goal_key: entry?.goal_key ?? null,
    work_root: workRoot ?? entry?.work_root ?? null,
    canonical_root: stateRoot,
    outcome: "vanished",
  })
}

// ───────────────────────────── 工具：dispatch（旧形状 · 回滚路径） ─────────────────────────
//
// ⚠ **旧形状实现 = 回滚路径**（D12 切换批的「切面」**已生效**，2026-12-27）：注册面已指向本文件末尾的
//   D3 形状实现（`dispatchD3ToolDefinition` 等）⇒ front 现在看到的是 **D3 协议形状**（用户级载荷 ↔
//   `task_handle`）。这四个旧形状实现**行为逐字不变**、**不再注册**，但仍被 adapter 内部调用
//   （单写者准入 / 槽位 / 停机证据 / ledger 语义**不回退**），并作**回滚锚点**
//   （回滚 = 把注册面指回这四个实现；配方见 `.rddf/reviews/front-switch-readiness.md` §5）。

export function dispatchToolDefinition(ctx: any): any {
  // ⚠ **description 的必填/选填清单必须派生**（从下方 schema 现算）——
  //   手抄清单会漂（参数增减时忘记同步），且它正是 `guard-authoring.md` §1 记的第一次复发形态。
  //   守卫：`config-guards` 的「async 工具 description 形态约束」+ 逐字比对。
  const input: any = {
      type: "object",
      properties: {
        project_dir: { type: "string", description: "工程根目录的绝对路径" },
        base: {
          type: "string",
          description:
            "本次派发的基线（git ref，如 HEAD~1 或 commit sha）。**role_class=verifier 时必填**" +
            "（取证要做基线对照）；其它类可省。resume 时由调用方重填 —— " +
            "要沿用同一基线请用 sha —— 简报里的 sha 不在返回契约（派发方拿不到）⇒ " +
                "派发方自己 git rev-parse 记一份。",
        },
        agent: { type: "string", description: "会话的 agent，默认 build" },
        task: { type: "string", description: "给工程 session 的任务原话" },
        goal: { type: "string", description: "一句话目标" },
        goal_key: {
          type: "object",
          properties: {
            intent: { type: "string", description: "目标的 kebab slug（同一目标续接时复用同一 slug）" },
            repo: { type: "string", description: "目标所属仓库（缺省按 canonical_root 填）" },
          },
          required: ["intent"],
          additionalProperties: false,
          description: "目标判等键（工程任务必填）",
        },
        scope: {
          type: "array",
          items: { type: "string" },
          description: "允许变更的路径前缀数组（相对工作树根）",
        },
        acceptance: { type: "string", description: "可判定的验收判据" },
        constraints: { type: "string", description: "额外约束（可选）" },
        resume_session: { type: "string", description: "续接既有工程 session 的 id（须同 goal_key）" },
        plan_ref: {
          type: "string",
          description:
            "计划文件引用（绝对路径，或相对 project_dir 的相对路径）。**plan 派发可写实施（agent=build）时必填**；" +
            `accepted roots: ${planRefRootLabels()}。可写 ≠ 可引用：不在清单内的路径会被拒`,
        },
        role_class: {
          type: "string",
          enum: ["builder", "architect", "verifier"],
          description:
            "本次派发允许后端做哪一类工作（缺省 builder）。builder=按 scope 实施；" +
            "architect=写改 ADR/架构文档；verifier=只取证与判决。scope 越出该类上限 ⇒ 派发被拒；" +
            "同一 session 内不允许换类（换类请新建 session）。",
        },
      },
      required: ["project_dir", "task", "goal", "goal_key", "scope", "acceptance"],
      additionalProperties: false,
  }
  const requiredNames = input.required as string[]
  const optionalNames = Object.keys(input.properties).filter((k) => !requiredNames.includes(k))

  return {
    name: TOOL_DISPATCH,
    description:
      "把一个工程任务异步派发到一个工程 session（建/复用），投递简报后**立即返回，不等待任务完成**。" +
      "同一工作树同时只允许一个后端在跑（单槽）；要换后端先用 suspend 暂停当前那个。" +
      `必填：${requiredNames.join("、")}（goal_key.intent 必须是 kebab slug）。` +
      `选填：${optionalNames.join("、")}。` +
      "base = 本次派发的基线（git ref，如 HEAD~1 或 commit sha）：**role_class=verifier 时必填**" +
      "（取证要做基线对照）；其它类可省；resume 时由调用方重填（要沿用同一基线 ⇒ 用当初简报里印出的 sha）。" +
      "返回：session_id / state / goal_key / work_root；**dispatch 返回 ≠ 任务完成**。",
    input,
    options: { permission: ACTION_DISPATCH, codemode: false },
    async execute(input: any, toolContext: any) {
      const brief = validateBrief(input)
      if (brief.kind === "engineering" && !brief.goal_key) {
        throw fail("goal_key 必填（工程 dispatch）：{intent: <kebab-slug>}")
      }
      // ⚠ `vcs` 必须解构：verifier 基线闸门要用它（非 git 工程 ⇒ 豁免，design D4）
      const { stateRoot, workRoot, vcs } = canonicalRoot(brief.project_dir)
      // 本轮**有效** role_class（resume 时以登记值为准；新派发 = 请求值）。
      let effectiveRoleClass = brief.role_class
      const frontSessionID = toolContext?.sessionID
      // 派发方身份（`ADR-plan-delegate-engineering-session` D1/D2/D5）
      const callerAgent = await resolveCallerAgent(ctx, toolContext?.sessionID)
      const ownerAgent = ownerAgentOf(callerAgent)
      const planRefCheck = validatePlanRef({
        planRef: brief.plan_ref,
        projectDir: brief.project_dir,
        required: callerAgent === "plan" && brief.kind === "engineering",
      })
      if (!planRefCheck.ok) throw fail(planRefCheck.message)

      // ── 停机守卫（`ADR-front-stop-confirmation` D2）：该工作树正在停机 ⇒ 拒绝 ──
      // 放在最前：两个判据（停机守卫 / 活体）同时命中时，**以停机守卫为准**（AC9）。
      const stopping = stopGuardAt(stateRoot, workRoot)
      if (stopping) throw fail(stopBlockedMessage(stopping))
      const goalKey: GoalKey = {
        repo: brief.goal_key?.repo || stateRoot,
        intent: brief.goal_key?.intent ?? "",
      }

      // —— resume 校验：pair 登记表既是 ACL 也是目标一致性的判据 ——
      let existing: any = undefined
      // resume 命中已删后端时：旧条目墓碑 + 落 vanished 行 + 按同一 goal_key **新建**（ADR D12）
      let resumedVanished = false
      if (brief.resume_session) {
        existing = lookupPair(stateRoot, brief.resume_session, workRoot)
        if (!existing) {
          throw fail(`resume_session 未登记: ${brief.resume_session}（只能续接本工程仓库 pair.json 中登记的 session）`)
        }
        if (existing.canonical_root !== stateRoot && existing.canonical_root !== workRoot) {
          throw fail(`resume_session 的 canonical_root 不匹配: ${existing.canonical_root} ∉ {${stateRoot}, ${workRoot}}`)
        }
        // 墓碑是终态（ADR D6.3）：不可 resume，再派必须新建
        if (existing.state === "tombstone") {
          throw fail(`后端 ${brief.resume_session} 已终止（墓碑），不可续接；请新建 session`)
        }
        // 同 goal_key 必须放行；异 goal_key 硬拒（AC16 / ADR D3）
        const prevIntent = existing.goal_key?.intent
        if (typeof prevIntent === "string" && prevIntent.length > 0 && prevIntent !== goalKey.intent) {
          throw fail(`resume_session 的 goal_key 不一致（${prevIntent} ≠ ${goalKey.intent}）：不同目标须新建 session`)
        }
        // role_class 一致性（D6）：登记值是权威（存量条目无登记值 ⇒ 按缺省 builder 解释，AC17）。
        // 不一致 ⇒ 硬拒（同一 session 内不允许换类；vanished 重建沿用原 class，AC19）。
        effectiveRoleClass = assertResumeRoleClass(
          existing,
          brief.role_class,
          brief.resume_session,
          brief.role_class_provided,
        )
        // 跨 owner-kind 的 resume ⇒ 硬拒（ADR D7.3）；owner 会话已亡 ⇒ 放行（亡主例外）。
        // ⚠️ 必须落在 vanished 墓碑处置**之前**，保住既有「拒绝零副作用」原则。
        const existingOwnerKind = existing.owner_agent === "plan" ? "plan" : "front"
        if (existingOwnerKind !== ownerAgent) {
          const ownerSessionID = typeof existing.front_session_id === "string" ? existing.front_session_id : ""
          const alive = ownerSessionID.length > 0 ? await frontAlive(ctx, ownerSessionID) : false
          if (alive) {
            appendPriorityBlocked(stateRoot, {
              path: "resume",
              callerKind: ownerAgent,
              holderKind: existingOwnerKind,
              holderState: String(existing.state ?? "unknown"),
              holderSessionID: brief.resume_session ?? "",
              workRoot,
              reason: "cross-owner-kind resume refused (owner session alive)",
            })
            throw fail(
              `后端 ${brief.resume_session} 归属于 ${existingOwnerKind}（owner 会话 ${ownerSessionID} 仍存活）：` +
                `按 ADR-plan-delegate-engineering-session D7.3，不得跨 owner-kind 接管该后端。` +
                `可选动作：① 让 ${existingOwnerKind} 侧自己处理；② 由用户协调；③ 等该 owner 会话结束后再接管`,
            )
          }
        }
        // ── ADR D12 派发面处置：resume 命中**已删**后端 ──
        // 上游 404 = **正面证据**（不是"看不到"）⇒ 必须处置，否则旧条目的
        // `state=dispatching` 会**永久占死该 workRoot**（cancel/suspend 也定位不到它）。
        const { info: targetInfo, missing: vanished, unknown: unknownState } = await readSessionInfo(ctx, brief.resume_session)
        if (unknownState) {
          // 读失败但原因不明 ⇒ **不处置**（不墓碑、不新建）：无法区分"已删"与"暂时查不到"
          throw fail(
            `无法确认后端 ${brief.resume_session} 是否仍存在（查询失败，原因不明）：为避免误墓碑，本次不续接；请稍后重试`,
          )
        }
        if (vanished) {
          updateSlotState(stateRoot, brief.resume_session, "tombstone")
          appendVanishedRow(stateRoot, brief.resume_session, existing, workRoot)
          resumedVanished = true
        }

        // ── AC19 / D8.1：**只向空闲会话投递**（与同步 `delegate` 同一谓词）──
        // 目标仍在跑 ⇒ 拒绝（不把新简报排进正在跑的会话；否则 `suspend(X)` 期间的
        // 这次投递会 ring 上游 doorbell ⇒ settle 时起后继 execution ⇒ 两个写入者）。
        // 落点刻意选在**这里**：尚未写墓碑、尚未 create、尚未判全局上限 ⇒ 拒绝零副作用。
        if (!vanished) {
          if (existing.state === "dispatching") {
            throw fail(
              `后端 ${brief.resume_session} 的简报尚未确认消费（dispatch 中），不可再追加简报；` +
                `请用 cancel 终止它，或等它进入 active 后再续接`,
            )
          }
          let targetMessages: any[] = []
          try {
            targetMessages = await ctx.session.context({ sessionID: brief.resume_session })
          } catch {
            targetMessages = []
          }
          if (stillRunning(targetInfo, targetMessages)) {
            throw fail(
              `无法向运行中的后端 ${brief.resume_session} 追加简报：请先 suspend 它，或等它跑完再续接`,
            )
          }
        }
      }

      // —— 全局上限：fail-fast，不排队（AC31）——
      const active = await countActiveBackends(ctx)
      const limit = maxActiveBackends()
      if (exceedsLimit(active, limit)) {
        // 诊断：把占额者报出来（否则「3/3」无法定位是谁占的）
        const holders = (await listDelegatedSessions(ctx))
          .filter((b: any) => holdsQuota(b))
          .map((b: any) => `${b.id}@${authoritativeWorkRoot(b)}`)
        throw fail(
          `并发上限已达（${active}/${limit}）：先 cancel 或 finish 某个后端再派发` +
            (holders.length ? `（占额：${holders.join(", ")}）` : ""),
        )
      }

      // —— create / 复用 ——
      // role_class × scope 相容性（D8 ②层）：用**有效 class**判定，硬拒早于 create / claimSlot。
      assertRoleClassCompatible({ role_class: effectiveRoleClass, scope: brief.scope }, workRoot)
      // verifier 基线闸门（design D3：**排在相容性校验之后** ⇒ 与同步面同层同序）
      const baseline = assertVerifierBaseline({
        roleClass: effectiveRoleClass,
        vcs,
        base: brief.base,
        workRoot,
      })
      // 权限组装（单一实现，D8）：与同步 `delegate` 共用 classPermissions，避免两链路漂移。
      const permissions = classPermissions({
        roleClass: effectiveRoleClass,
        workRoot,
        scope: brief.scope,
        kind: brief.kind,
        grants: brief.grants,
      })
      let sessionID = brief.resume_session as string | undefined
      let created = false
      if (!sessionID || resumedVanished) {
        const c = await ctx.session.create({
          location: { directory: brief.project_dir },
          agent: brief.agent,
          title: brief.goal.slice(0, 60),
          permissions,
        })
        sessionID = c.id
        created = true
        rememberBackendRoot(ctx, sessionID as string, stateRoot)
      }

      // —— 槽位：锁外活体查询 → 锁内重验 + 登记（AC26）——
      // TS 无法跨 await 收窄 `let sessionID`；此处已确定非空（create 成功或 resume 命中）。
      if (!sessionID) throw fail("内部错误：sessionID 未就绪")
      const sid: string = sessionID
      // ── D12 前置2：adapter durability hook（非 front 内部通道）──
      // 占槽/投递**之前**持久化 handle↔(sessionId, dispatchId, generation, roots) 完整绑定。
      const adapterHook = (toolContext as any)?.[ADAPTER_SUBMIT]
      if (adapterHook && typeof adapterHook.persist === "function") {
        const pr = await adapterHook.persist(sid, { stateRoot, workRoot })
        if (!pr || pr.ok !== true) {
          if (created) {
            try {
              await ctx.session.remove({ sessionID: sid })
            } catch {
              /* 清理失败不影响主错误 */
            }
          }
          throw fail("adapter_persist_failed")
        }
      }
      const plan = await planSlot(ctx, stateRoot, workRoot)
      if (adapterHook && typeof adapterHook.onClaimAttempted === "function") adapterHook.onClaimAttempted()
      const claim = claimSlot({
        stateRoot,
        workRoot,
        busyOf: plan.busyOf,
        sessionID: sid,
        frontSessionID,
        ownerAgent,
        agent: brief.agent,
        kind: brief.kind,
        goalKey,
        roleClass: effectiveRoleClass,
      })
      if (!claim.ok) {
        if (adapterHook && typeof adapterHook.onClaimRejected === "function") adapterHook.onClaimRejected()
        // 停机守卫（锁内重验命中）⇒ 专用文案（不得退化成「先 suspend 它」）
        if (claim.stopping) {
          if (created) {
            try {
              await ctx.session.remove({ sessionID })
            } catch {
              /* 清理失败不掩盖主错误 */
            }
          }
          throw fail(stopBlockedMessage(claim.stopping))
        }
        // 角色租约拒绝 ⇒ **回到调用方**（AC18）：工具错误直接抛出，并指名持有者 + workRoot
        if (claim.lease) {
          if (created) {
            try {
              await ctx.session.remove({ sessionID })
            } catch {
              /* 清理失败不掩盖主错误 */
            }
          }
          const who = claim.lease.holder_session_id
            ? `（持有者 session=${claim.lease.holder_session_id}，workRoot=${claim.lease.holder_work_root}）`
            : ""
          throw fail(`角色租约冲突：${claim.lease.reason}${who}`)
        }
        // 互斥拒绝 ⇒ 不得留下已创建的 session（AC26③）
        if (created) {
          try {
            await ctx.session.remove({ sessionID })
          } catch {
            /* 清理失败不掩盖主错误 */
          }
        }
        const holder = claim.holder!
        if (holder.owner_agent !== ownerAgent) {
          // 跨 owner-kind ⇒ plan 优先、不抢占（ADR D7.2/D7.4）
          appendPriorityBlocked(stateRoot, {
            path: "dispatch",
            callerKind: ownerAgent,
            holderKind: holder.owner_agent,
            holderState: holder.state,
            holderSessionID: holder.session_id,
            workRoot,
            reason: "cross-owner-kind slot conflict",
          })
          throw fail(describeHolderByOwner(holder, ownerAgent))
        }
        throw fail(describeHolder(holder))
      }

      const dispatchedAt = new Date().toISOString()
      const messageID = newBriefMessageID()

      // —— ledger dispatched 行（独立 event 字段，AC36）——
      appendLedger(stateRoot, {
        event: "dispatched",
        recorded_at: dispatchedAt,
        kind: brief.kind,
        front_session_id: frontSessionID ?? null,
        owner_agent: ownerAgent,
        backend_session_id: sessionID,
        agent: brief.agent,
        goal: brief.goal,
        scope: brief.scope,
        goal_key: goalKey,
        work_root: workRoot,
        canonical_root: stateRoot,
        outcome: null,
      })

      // —— 名册索引 metadata（整体替换语义）——
      try {
        await ctx.session.update({
          sessionID,
          metadata: buildMetadata({
            frontSessionID,
            ownerAgent,
            goalKey,
            canonicalRoot: stateRoot,
            workRoot,
            projectDir: brief.project_dir,
            baselineMessageID: undefined,
            dispatchedAt,
            state: "dispatching",
          }),
        })
      } catch {
        /* 索引写失败不影响派发（可丢弃索引） */
      }

      // —— 投递简报（显式 delivery:"queue"，AC6）——
      const briefText = buildBrief(
        { ...brief, role_class: effectiveRoleClass },
        workRoot,
        { vcs, base: baseline.raw && baseline.sha ? { raw: baseline.raw, sha: baseline.sha } : undefined },
      )
      try {
        await ctx.session.prompt({ sessionID, text: briefText, delivery: "queue", id: messageID })
      } catch (e: any) {
        // prompt 失败 ⇒ 投递结果未知：保留 session 与槽位（AC30/AC49），只可 cancel 后重派
        appendLedger(stateRoot, {
          event: "dispatch_failed",
          recorded_at: new Date().toISOString(),
          kind: brief.kind,
          front_session_id: frontSessionID ?? null,
          owner_agent: ownerAgent,
          backend_session_id: sessionID,
          agent: brief.agent,
          goal: brief.goal,
          scope: brief.scope,
          goal_key: goalKey,
          work_root: workRoot,
          canonical_root: stateRoot,
          outcome: null,
          error: String(e?.message ?? e),
        })
        return {
          content: JSON.stringify(
            {
              session_id: sessionID,
              state: "dispatching",
              delivery_known: false,
              message: "投递失败或结果未知：槽位已保留，请用 sessions 确认，或 cancel 后重派",
            },
            null,
            2,
          ),
        }
      }

      // —— 消费确认（AC44 / Phase 0：message id ∈ context 消息 id 集合）——
      const consumed = await waitBriefConsumed(ctx, sid, messageID)
      const finalState: SlotState = consumed ? "active" : "dispatching"
      if (consumed) {
        updateSlotState(stateRoot, sid, "active")
        await syncMetadataState(ctx, sid, "active")
      }

      // ── AC54：steer 残留检测（只在「续接曾被暂停的后端」时有基线可比）──
      let residue: "none" | "suspected" | "undetectable" = "none"
      const resumedEntry = lookupPair(stateRoot, sid, workRoot)
      const baselineID = resumedEntry?.suspended_at_message_id
      if (brief.resume_session && baselineID) {
        let msgs: any = []
        try {
          msgs = await ctx.session.context({ sessionID: sid })
        } catch {
          msgs = []
        }
        residue = detectSteerResidue(msgs, baselineID, messageID)
      } else if (brief.resume_session && !baselineID) {
        // 续接一个「没有暂停基线」的后端（例如上一次是 cancel 后重建）⇒ 无从比对
        residue = "undetectable"
      }
      if (residue !== "none") {
        setPairFields(stateRoot, sid, { steer_residue: residue })
      }
      // ⚠️ **暂停基线一次性消费**（`ADR-front-stop-ownership` 附带变化）：本轮简报已投递 ⇒
      // 旧的 `suspended_at_message_id` 基线**不再有效** ⇒ 必须清空。否则后续 resume 会拿
      // 远古基线去比对 ⇒ 误报 `steer_residue:"suspected"`。
      // （`registerSession` 改为保留式写后该字段会被保留 ⇒ 这里是它的配对清零点。）
      if (brief.resume_session && baselineID) {
        setPairFields(stateRoot, sid, { suspended_at_message_id: null })
      }

      return {
        content: JSON.stringify(
          {
            session_id: sessionID,
            state: finalState,
            goal_key: goalKey,
            work_root: workRoot,
            canonical_root: stateRoot,
            delivery_known: consumed,
            ...(resumedVanished
              ? {
                  recovered_from_vanished: brief.resume_session,
                  message: `原后端已被外部删除：已按 ADR D12 记墓碑 + 落 outcome:"vanished"，并按同一 goal_key 新建后端续接`,
                }
              : {}),
            ...(consumed ? {} : { message: "简报尚未被确认消费（仍在队列中）；该后端暂不可 suspend，请稍后重查或 cancel 后重派" }),
          },
          null,
          2,
        ),
      }
    },
  }
}

// ───────────────────────────── 工具：sessions（只读） ─────────────────────────────

export function sessionsToolDefinition(ctx: any): any {
  return {
    name: TOOL_SESSIONS,
    description:
      "**只读**列出**本会话名下**的后端工程 session 及其状态与证据（不投递任何 prompt，不污染后端）。" +
      "只列 owner = 调用方会话的后端（`ADR-plan-delegate-engineering-session` D3）；" +
      "返回：overall（聚合态）/ headline（一句话）/ items（逐项明细，永远列出）。",
    input: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    options: { permission: ACTION_SESSIONS, codemode: false },
    async execute(_input: any, toolContext: any) {
      // ⚠️ **绝不投递 prompt**（AC4）：本工具只读后端会话 + 读/写本地索引。
      // owner 过滤**只发生在本工具的展示层**（`ADR-plan-delegate-engineering-session` D3）：
      // `listDelegatedSessions` / `countActiveBackends` / dispatch 超限诊断保持 owner 无关。
      const ownerSessionID = toolContext?.sessionID
      const allBackends = await listDelegatedSessions(ctx)
      const backends = ownerSessionID
        ? allBackends.filter((b: any) => (b as any)?.metadata?.front_session_id === ownerSessionID)
        : allBackends
      const items: any[] = []
      for (const b of backends) {
        const md = (b as any)?.metadata ?? {}
        const sessionID = (b as any)?.id
        const stateRoot = typeof md.canonical_root === "string" ? md.canonical_root : undefined
        const workRoot = typeof md.work_root === "string" ? md.work_root : undefined

        // 活体判定（只读）
        const { info, missing } = await readSessionInfo(ctx, sessionID)
        let messages: any = []
        try {
          messages = await ctx.session.context({ sessionID })
        } catch {
          messages = []
        }
        const running = !missing && isRunning(info, messages)

        // 权威条目（pair.json）+ 存量回填（AC40：本地索引写，不算观测面污染）
        let entry: any = undefined
        if (stateRoot) {
          entry = lookupPair(stateRoot, sessionID)
          if (entry && (!entry.work_root || !isSlotState(entry.state))) {
            const filled = backfillPairEntry(entry, workRoot ?? stateRoot, running)
            try {
              mkdirSync(stateDirOf(stateRoot), { recursive: true })
              withLock(lockDirOf(stateRoot), () => {
                const pairs = readPairs(stateRoot)
                const cur = pairs[sessionID]
                if (!cur) return
                // ⚠️ **只补缺失字段**，**不得整条替换**（`ADR-front-stop-ownership` D1）：
                // 锁外读到的 `entry` 可能已经过时（`claim_gen` / `state` 都被别的写者改过）
                // ⇒ 整条替换会把**更新的归属版本**回滚（旧快照重新匹配 ⇒ lost update 复活）。
                const merged: any = { ...cur }
                if (merged.work_root === undefined && filled.work_root !== undefined) merged.work_root = filled.work_root
                if (!isSlotState(merged.state) && isSlotState(filled.state)) merged.state = filled.state
                if (merged.claim_gen === undefined && filled.claim_gen !== undefined) merged.claim_gen = filled.claim_gen
                pairs[sessionID] = merged
                writePairs(stateRoot, pairs)
              })
            } catch {
              /* 回填失败不阻塞观测 */
            }
            entry = filled
          }
        }

        const state = isSlotState(entry?.state) ? entry.state : "idle"
        const outcome = missing ? "vanished" : ((info as any)?.outcome ?? null)
        const lastActivity = toMillis((info as any)?.time?.updated ?? (info as any)?.time?.created)
        items.push({
          session_id: sessionID,
          goal_key: entry?.goal_key ?? md.goal_key ?? null,
          work_root: entry?.work_root ?? workRoot ?? null,
          canonical_root: entry?.canonical_root ?? stateRoot ?? null,
          state,
          running,
          outcome,
          last_activity_at: lastActivity,
          kind: entry?.kind ?? md.kind ?? null,
          front_session_id: entry?.front_session_id ?? md.front_session_id ?? null,
          // role_class（能力画像）：从 pair 登记回显（只读；存量条目缺字段 ⇒ 缺省 builder）。
          role_class: entry?.role_class ?? ROLE_CLASS_DEFAULT,
          evidence: { message_count: Array.isArray(messages) ? messages.length : 0, missing },
          slot: {
            key: entry?.work_root ?? workRoot ?? null,
            holder: state === "active" || state === "dispatching" ? sessionID : null,
            // AC47③：仅当「登记占槽 + 实际不 busy + 超 stalled 阈值」才报悬挂
            dangling: isDangling({ state, running, lastActivityAt: lastActivity }),
            stalled: isStalled({ running, lastActivityAt: lastActivity }),
          },
          // AC54：steer 残留可观测性（suspend 时记录基线，resume 时比对；无法判定时如实报 undetectable）
          steer_residue: entry?.steer_residue ?? "none",
          // `ADR-front-cancel-release` D3③：「钉住」必须**可见** —— 否则「砖死不是静默的」
          // 这条承诺没有落点（被钉住的条目不得被 reconcile 自动放行 ⇒ front 必须知道它需要显式处理）。
          cancel_pending: entry?.cancel_pending ?? null,
        })
      }
      const agg = aggregateStates(
        items.map((i) => ({ state: i.state, running: i.running, outcome: i.outcome })),
      )
      // AC43/AC57：按 work_root 分组（同工作树的常驻后端「列在一起」）
      const groups = groupByWorkRoot(
        items.map((i) => ({ session_id: i.session_id, work_root: i.work_root })),
      )
      return {
        content: JSON.stringify(
          { overall: agg.overall, headline: agg.headline, items, groups },
          null,
          2,
        ),
      }
    },
  }
}

// ───────────────────────────── 工具：suspend（暂停，可续） ─────────────────────────────

export function suspendToolDefinition(ctx: any): any {
  return {
    name: TOOL_SUSPEND,
    description:
      "**暂停**一个后端工程 session：中断它、让出工作树槽位，但**保留上下文**（之后仍可 dispatch/resume 续接）。" +
      "与 cancel 的区别：cancel 是终止（墓碑，永久不可续）。" +
      "用于「切到别的后端、稍后回来继续」。",
    input: {
      type: "object",
      properties: {
        session_id: { type: "string", description: "要暂停的后端 session id" },
        project_dir: {
          type: "string",
          description: "该后端所在工程仓的绝对路径（**仅当后端已被外部删除、需要定位其台账时需要**）",
        },
      },
      required: ["session_id"],
      additionalProperties: false,
    },
    options: { permission: ACTION_SUSPEND, codemode: false },
    async execute(input: any, _toolContext: any) {
      const sessionID = String(input?.session_id ?? "")
      if (!sessionID) throw fail("session_id 必填")
      const hintDir = typeof input?.project_dir === "string" && input.project_dir.length > 0 ? input.project_dir : undefined
      const located = await locateBackend(ctx, sessionID, hintDir)
      const { stateRoot, entry } = located
      const state = isSlotState(entry?.state) ? entry.state : "idle"

      // 定位不到工程仓（session 无 location 信息）属异常形态 ⇒ 明确返回，**不抛错**
      if (!stateRoot) {
        return {
          content: JSON.stringify(
            { session_id: sessionID, suspended: false, state, message: "无法定位该后端所属的工程仓（session 无 location 信息）" },
            null,
            2,
          ),
        }
      }

      // ── ADR D12：已删后端（上游 404 = 正面证据）——
      if (located.unknown) {
        // 查询失败但原因不明 ⇒ 不处置（不释放槽、不墓碑），返回明确结果
        return {
          content: JSON.stringify(
            {
              session_id: sessionID,
              suspended: false,
              state,
              message: "无法确认该后端是否仍存在（查询失败，原因不明）：未做任何处置，请稍后重试",
            },
            null,
            2,
          ),
        }
      }
      if (located.missing) {
        if (!located.located || !stateRoot) {
          // 定位不到它的工程仓 ⇒ 无法写 pair/ledger ⇒ **返回明确结果，不抛错**
          return {
            content: JSON.stringify(
              {
                session_id: sessionID,
                suspended: false,
                state,
                message:
                  "该后端已被外部删除，但无法定位该后端所属的工程仓（未提供 project_dir）⇒ 未做台账标记；" +
                  "如需标记请补 project_dir 后重试",
              },
              null,
              2,
            ),
          }
        }
        // D12 矩阵（已删）：
        //   dispatching/active ⇒ 释放槽位并置 suspended
        //   idle/suspended     ⇒ **幂等 no-op**（本就不占槽，state 不变）
        //   tombstone          ⇒ 拒绝（终态）
        if (state === "tombstone") {
          return {
            content: JSON.stringify(
              { session_id: sessionID, suspended: false, state, message: "该后端已是墓碑，无可暂停" },
              null,
              2,
            ),
          }
        }
        if (state === "idle" || state === "suspended") {
          return {
            content: JSON.stringify(
              {
                session_id: sessionID,
                suspended: false,
                idempotent: true,
                state,
                vanished: true,
                message: "该后端已被外部删除：它本就不占槽，幂等 no-op（state 不变）",
              },
              null,
              2,
            ),
          }
        }
        updateSlotState(stateRoot, sessionID, "suspended")
        await syncMetadataState(ctx, sessionID, "suspended")
        return {
          content: JSON.stringify(
            {
              session_id: sessionID,
              suspended: true,
              state: "suspended",
              vanished: true,
              message: "该后端已被外部删除：已按 ADR D12 释放其工作树槽位并置为 suspended",
            },
            null,
            2,
          ),
        }
      }

      // ── AC48：归属检查（旧 front 的 active 槽位**不被静默顶掉**）──
      // `front_session_id` 本来是软信号；但「回收别人的槽位」必须有据：
      // 登记 front 仍存活 ⇒ 拒绝；已消失（亡主）⇒ 允许回收并落 ledger 行。
      const ownerFront = entry?.front_session_id
      const me = _toolContext?.sessionID
      if (typeof ownerFront === "string" && ownerFront.length > 0 && ownerFront !== me) {
        const alive = await frontAlive(ctx, ownerFront)
        if (alive) {
          throw fail(
            `后端 ${sessionID} 归属于另一个 front（${ownerFront}）且该 front 仍存活：不可静默顶掉它的槽位；` +
              `如需接管，请先确认对方会话已结束`,
          )
        }
        // 亡主：允许回收，并落接管台账（之后仍按 state 分派继续）
        appendLedger(stateRoot, {
          event: "taken_over",
          recorded_at: new Date().toISOString(),
          backend_session_id: sessionID,
          previous_front_session_id: ownerFront,
          taken_by_front_session_id: me ?? null,
          canonical_root: stateRoot,
          work_root: entry?.work_root ?? null,
          outcome: null,
        })
      }

      // 按 state 分派（AC51）
      if (state === "tombstone") throw fail(`后端 ${sessionID} 已终止（墓碑），不可暂停`)
      if (state === "dispatching") {
        // 授权类/状态类拒绝 ⇒ **结构化返回，不抛错**（AC18）：调用方需要机读字段。
        return {
          content: JSON.stringify(
            {
              session_id: sessionID,
              suspended: false,
              state,
              reason: "slot_state_changed",
              message:
                `后端 ${sessionID} 的简报尚未确认消费（state=dispatching），不可暂停保留` +
                `（那份简报可能仍排队，恢复后会抢先执行）；请改用 cancel`,
            },
            null,
            2,
          ),
        }
      }

      // ── 授权快照（`ADR-front-stop-ownership` D1）：判读时的**归属版本** ──
      // 释放前必须在锁内比对；期间任何归属变更（认领 / reconcile / 他人释放）都会让它失效。
      const snapGen = readClaimGen(entry)

      // ── 跨实例 tripwire（ADR D2）：本进程留戳 ⇒ 判定是否多实例部署 ──
      ensureInstanceStamp(stateRoot)
      const foreign = detectForeignInstances(stateRoot)
      if (foreign) {
        appendLedger(stateRoot, {
          event: "foreign_instance",
          recorded_at: new Date().toISOString(),
          kind: entry?.kind ?? "engineering",
          front_session_id: _toolContext?.sessionID ?? null,
          backend_session_id: sessionID,
          canonical_root: stateRoot,
          work_root: located.workRoot ?? stateRoot,
          outcome: null,
        })
      }

      // ── 停机判据的基线必须在 interrupt **之前**取（ADR-front-stop-confirmation D1）──
      const stopBaseline = await snapshotStopBaseline(ctx, sessionID)
      if (!stopBaseline) {
        return {
          content: JSON.stringify(
            {
              session_id: sessionID,
              suspended: false,
              state,
              message:
                "无法读取后端状态（原因不明），未释放槽位（停机判不出来 ⇒ 保守当作仍在运行）；" +
                "请稍后重试或用 cancel",
            },
            null,
            2,
          ),
        }
      }

      // ── 准入守卫（ADR D2）：**interrupt 之前**置上；`finally` 必清（token 精确移除，只删自己）──
      const guardWorkRoot = located.workRoot ?? stateRoot
      const guardToken = enterStopGuard(stateRoot, guardWorkRoot, sessionID, _toolContext?.sessionID)
      try {
        // interrupt（不 resume：丢弃待提升的 steer）
        let interrupted = false
        try {
          const r = await ctx.session.interrupt({ sessionID, resume: false })
          interrupted = r?.interrupted === true
        } catch {
          interrupted = false
        }

        // ── 停机确认（AC53 / ADR D1）：`wait` + 判活为假 +（基线在跑时）水位线前移 ──
        const outcome = await waitStopped(ctx, sessionID, stopBaseline, stopTimeoutMs(), { strict: foreign })
        let stopped = outcome.stopped
        let judge = outcome.judge

        // ADR D4 退化：**无正面证据**时默认拒绝；可用环境变量显式赎回（并留痕）
        if (
          !stopped &&
          judge === "degraded" &&
          outcome.reason === "degraded_no_evidence" &&
          allowDegradedSuspend()
        ) {
          stopped = true
          judge = "degraded-forced"
          appendLedger(stateRoot, {
            event: "suspend_degraded",
            recorded_at: new Date().toISOString(),
            kind: entry?.kind ?? "engineering",
            front_session_id: _toolContext?.sessionID ?? null,
            backend_session_id: sessionID,
            canonical_root: stateRoot,
            work_root: guardWorkRoot,
            outcome: null,
          })
        }

        if (!stopped) {
          const hint =
            foreign
              ? "检测到**多实例部署**（本 state dir 有 ≥2 个存活实例）⇒ `session.wait` 看不到本实例之外的执行，" +
                "无法确认该后端已停 ⇒ 未释放槽位；请改用 cancel，或先确认该后端确实空闲"
              : outcome.reason === "degraded_no_evidence"
                ? "`session.wait` 不可用，且该后端当前无活跃执行（无正面证据）⇒ 未释放槽位；" +
                  "请用 cancel，或设置 RDDF_SUSPEND_ALLOW_DEGRADED=1 显式承担风险"
                : outcome.reason === "wait_no_op"
                  ? "停机确认后该后端**仍在运行**（`wait` 已返回但判活仍为真：可能被再次唤起）⇒ 未释放槽位；" +
                    "请勿反复 suspend，可改用 cancel"
                  : "后端在停机确认窗口内仍在运行（可能又被唤起），未释放槽位；" +
                    "请稍后重试（再次 suspend）或用 cancel"
          return {
            content: JSON.stringify(
              {
                session_id: sessionID,
                suspended: false,
                state,
                stop_judge: judge,
                reason: outcome.reason ?? null,
                ...(foreign ? { foreign_instance: true } : {}),
                message: hint,
              },
              null,
              2,
            ),
          }
        }

        // AC54 的基线：复用**最后一次判活**用到的消息（不再额外整段读一次 context）
        let suspendedAtMessageID: string | undefined
        try {
          suspendedAtMessageID = lastMessageID(outcome.messages ?? [])
        } catch {
          suspendedAtMessageID = undefined
        }
        // ── 释放槽位 + 标记 suspended（**授权释放**：锁内证明「仍是我判读时的那一份」）──
        // `claim_gen` + 字段回填在**同一次临界区**完成（杜绝「只写一半」的路径）。
        const release = releaseSlotAuthorized({
          pairRoot: located.pairRoot ?? stateRoot,
          sessionID,
          expectedGen: snapGen,
          expectedStates: ["active"],
          newState: "suspended",
          extraFields: {
            suspended_at_message_id: suspendedAtMessageID ?? null,
            steer_residue: "none",
          },
        })
        if (!release.ok) {
          // 授权被拒 ⇒ **不改写、不释放**（槽位归当前占者）。
          return {
            content: JSON.stringify(
              {
                session_id: sessionID,
                suspended: false,
                state,
                stop_judge: judge,
                reason: release.reason ?? "slot_state_changed",
                ...(foreign ? { foreign_instance: true } : {}),
                message:
                  release.reason === "slot_already_released"
                    ? "该后端已不在占槽（此前已释放）⇒ 未做处置；不必再次 suspend"
                    : release.reason === "slot_reclaimed"
                      ? "该后端的槽位归属在停机窗口内已变更（已被另一路派发认领）⇒ 未释放槽位；" +
                        "请先确认当前占槽者（用 sessions）再决定是否 cancel"
                      : "该后端的登记态在停机窗口内已变更 ⇒ 未释放槽位；请用 sessions 确认后再试",
              },
              null,
              2,
            ),
          }
        }
        await syncMetadataState(ctx, sessionID, "suspended")

        // ── ADR D5 ⑥：释放后复检（`claimSlot` 已放行、`prompt` 落在停机窗口内的残留）──
        // 这条窗口**轮询关不掉**（它是「未来」）⇒ 只能如实留痕，不得假装关掉。
        let raced = false
        try {
          const { info, missing, unknown } = await readSessionInfo(ctx, sessionID)
          if (!missing && !unknown) {
            const { messages, ok } = await readSessionMessages(ctx, sessionID)
            if (ok && stillRunning(info, messages)) {
              raced = true
              appendLedger(stateRoot, {
                event: "stop_raced",
                recorded_at: new Date().toISOString(),
                kind: entry?.kind ?? "engineering",
                front_session_id: _toolContext?.sessionID ?? null,
                backend_session_id: sessionID,
                canonical_root: stateRoot,
                work_root: guardWorkRoot,
                outcome: null,
              })
            }
          }
        } catch {
          /* 复检失败不影响「已确认停机」的结论 */
        }

        return {
          content: JSON.stringify(
            {
              session_id: sessionID,
              suspended: true,
              interrupted,
              state: "suspended",
              stop_judge: judge,
              ...(foreign ? { foreign_instance: true } : {}),
              ...(raced ? { stop_raced: true } : {}),
              message: "已暂停：上下文保留，之后可用 dispatch（同一 goal_key）恢复",
            },
            null,
            2,
          ),
        }
      } finally {
        // 守卫必清：成功/失败/异常都要清（否则同进程内该 workRoot 永久拒派）
        leaveStopGuard(stateRoot, guardWorkRoot, guardToken)
      }
    },
  }
}

// ───────────────────────────── 工具：cancel（终止，墓碑） ─────────────────────────────

/**
 * `cancel` 的**共享实现**（legacy 注册面与目标态 D3 控制路径共用）。
 *
 * ⚠ **ADR D13.1 隔离开关**：墓碑语义**只**作用于**目标态 D3 控制路径**。
 * 默认 `allowSuspendedTombstone = false` ⇒ legacy `cancel`（`plugins/delegate.ts` 注册的那一个）
 * **逐字保持 S5**（`suspended` ⇒ 幂等 no-op `slot_already_released`，不墓碑、不放槽）
 * ⇒ ① D9 过渡期声明（旧 Accepted ADR 仍是行为真源）不被提前推翻；
 * ② 回滚无损；③ 既有 legacy 用例（`tests/delegate-async.test.ts` AC12/AC13）不动。
 */
export function cancelToolDefinition(ctx: any, opts?: { allowSuspendedTombstone?: boolean }): any {
  const allowSuspendedTombstone = opts?.allowSuspendedTombstone === true
  return {
    name: TOOL_CANCEL,
    description:
      "**终止**一个后端工程 session：中断它、**确认它真的停了**、让出工作树槽位，并标为墓碑（**永久不可 resume**，再派必须新建）。" +
      "⚠️ 只有在**确认后端已停机**之后才会释放槽位（与 suspend 同一条判据）：若停机证据不足（该后端**可能还在写**这个工作树），" +
      "本次终止会被**拒绝**（不释放槽位、不墓碑），此时可显式加 force:true 强制放行（**该后端可能仍在写这个工作树**）。" +
      "只想切走、稍后继续 ⇒ 用 suspend。",
    input: {
      type: "object",
      properties: {
        session_id: { type: "string", description: "要终止的后端 session id" },
        remove: { type: "boolean", description: "是否同时删除该 session，默认 false（保留以便审计）" },
        force: {
          type: "boolean",
          description:
            "**危险**：跳过「已停机」的证据门控，直接墓碑 + 释放槽位（**授权门控仍然生效**）。" +
            "仅在停机证据不足、且你已向用户说明「该后端可能仍在写这个工作树」时使用。默认 false。",
        },
        project_dir: {
          type: "string",
          description: "该后端所在工程仓的绝对路径（**仅当后端已被外部删除、需要定位其台账时需要**）",
        },
      },
      required: ["session_id"],
      additionalProperties: false,
    },
    options: { permission: ACTION_CANCEL, codemode: false },
    async execute(input: any, _toolContext: any) {
      const sessionID = String(input?.session_id ?? "")
      if (!sessionID) throw fail("session_id 必填")
      const remove = input?.remove === true
      const force = input?.force === true
      const hintDir = typeof input?.project_dir === "string" && input.project_dir.length > 0 ? input.project_dir : undefined
      const located = await locateBackend(ctx, sessionID, hintDir)
      const { stateRoot, entry } = located
      const state = isSlotState(entry?.state) ? entry.state : "idle"

      // ── 跨 owner-kind 的 cancel ⇒ 硬拒（ADR D7.8）──
      // owner-alive 门控此前**只在 suspend 路径**存在 ⇒ front 可绕过优先级直接终止
      // plan 的活后端。D7.8 把同一门控**同构补到 cancel**：owner 会话仍存活 ⇒ 拒；
      // 已亡 ⇒ 放行（亡主接管语义不变）。
      if (entry) {
        const callerKind = ownerAgentOf(await resolveCallerAgent(ctx, _toolContext?.sessionID))
        const holderKind = entry.owner_agent === "plan" ? "plan" : "front"
        if (holderKind !== callerKind) {
          const ownerSessionID = typeof entry.front_session_id === "string" ? entry.front_session_id : ""
          const alive = ownerSessionID.length > 0 ? await frontAlive(ctx, ownerSessionID) : false
          if (alive) {
            appendPriorityBlocked(stateRoot, {
              path: "cancel",
              callerKind,
              holderKind,
              holderState: state,
              holderSessionID: sessionID,
              workRoot: typeof entry.work_root === "string" ? entry.work_root : "",
              reason: "cross-owner-kind cancel refused (owner session alive)",
            })
            return {
              content: JSON.stringify(
                {
                  session_id: sessionID,
                  interrupted: false,
                  state,
                  reason: "cross_owner_kind",
                  forced_available: false,
                  message:
                    `该后端归属于 ${holderKind}（owner 会话 ${ownerSessionID} 仍存活）：` +
                    `按 ADR-plan-delegate-engineering-session D7.8，不得跨 owner-kind 终止它。` +
                    `可选动作：① 让 ${holderKind} 侧自己 cancel；② 由用户协调；③ 等该 owner 会话结束后再接管`,
                },
                null,
                2,
              ),
            }
          }
        }
      }

      // ── ADR D12：已删后端（上游 404 = 正面证据）——
      if (located.unknown) {
        return {
          content: JSON.stringify(
            {
              session_id: sessionID,
              interrupted: false,
              state,
              message: "无法确认该后端是否仍存在（查询失败，原因不明）：未做任何处置，请稍后重试",
            },
            null,
            2,
          ),
        }
      }
      if (located.missing) {
        if (!located.located || !stateRoot) {
          // 定位不到它的工程仓 ⇒ 无法写 pair/ledger ⇒ **返回明确结果，不抛错**
          return {
            content: JSON.stringify(
              {
                session_id: sessionID,
                interrupted: false,
                state,
                message:
                  "该后端已被外部删除，但无法定位该后端所属的工程仓（未提供 project_dir）⇒ 未做台账标记；" +
                  "如需标记请补 project_dir 后重试",
              },
              null,
              2,
            ),
          }
        }
        if (state === "tombstone") {
          return {
            content: JSON.stringify(
              {
                session_id: sessionID,
                interrupted: false,
                state: "tombstone",
                reason: "slot_already_released",
                forced: false,
                message: "该后端已是墓碑，无需重复终止",
              },
              null,
              2,
            ),
          }
        }
        // D12 矩阵：已删 + 非墓碑 ⇒ 置墓碑 + 落 outcome:"vanished" 终态行
        updateSlotState(stateRoot, sessionID, "tombstone")
        appendVanishedRow(stateRoot, sessionID, entry, located.workRoot)
        await syncMetadataState(ctx, sessionID, "tombstone")
        return {
          content: JSON.stringify(
            {
              session_id: sessionID,
              interrupted: false,
              state: "tombstone",
              vanished: true,
              message: "该后端已被外部删除：已按 ADR D12 置为墓碑并落 outcome:\"vanished\" 终态行",
            },
            null,
            2,
          ),
        }
      }

      // 已墓碑 ⇒ 幂等 no-op（返回形状与其余分支一致：带 `reason` / `forced`）
      if (state === "tombstone") {
        return {
          content: JSON.stringify(
            {
              session_id: sessionID,
              interrupted: false,
              state: "tombstone",
              reason: "slot_already_released",
              forced: false,
              message: "该后端已是墓碑，无需重复终止",
            },
            null,
            2,
          ),
        }
      }

      if (!stateRoot) {
        return {
          content: JSON.stringify(
            { session_id: sessionID, interrupted: false, state, message: "无法定位该后端所属的工程仓（session 无 location 信息）" },
            null,
            2,
          ),
        }
      }

      // ── ⓪ 授权前置（`ADR-front-cancel-release` D1 ⓪）：**授权类优先于证据类** ──
      // 与 `releaseSlotAuthorized` 的判定顺序同构（条目不存在 → 已释放 → 代号 → 状态），
      // 但**提前**到证据采集之前 ⇒ 不占槽条目不会白跑一趟 `wait`（AC12 / AC13）。
      const pairRoot = located.pairRoot ?? stateRoot
      if (!entry) {
        return {
          content: JSON.stringify(
            {
              session_id: sessionID,
              interrupted: false,
              state,
              reason: "slot_entry_gone",
              forced_available: false,
              message: "该后端在台账里没有登记条目 ⇒ 未终止、未释放槽位；请用 sessions 确认后再试",
            },
            null,
            2,
          ),
        }
      }
      if (state === "idle" || (state === "suspended" && !allowSuspendedTombstone)) {
        // 不占槽条目 ⇒ 幂等 no-op（`ADR-front-stop-ownership` D1/S5：状态已是 idle/suspended
        // ⇒ `slot_already_released`，**不 bump、不墓碑**）。
        // ⚠ ADR D13.1：目标态 D3 路径放行 `suspended`（⇒ 走证据门 + 授权重验 ⇒ 可墓碑）。
        return {
          content: JSON.stringify(
            {
              session_id: sessionID,
              interrupted: false,
              state,
              idempotent: true,
              reason: "slot_already_released",
              forced_available: false,
              message: "该后端当前不占用工作树槽位（已释放 / 已暂停）⇒ 未终止、未墓碑（幂等 no-op）",
            },
            null,
            2,
          ),
        }
      }
      if (state !== "active" && state !== "dispatching" && !(allowSuspendedTombstone && state === "suspended")) {
        return {
          content: JSON.stringify(
            {
              session_id: sessionID,
              interrupted: false,
              state,
              reason: "slot_state_changed",
              forced_available: false,
              message: `该后端的登记态为 ${state}，不可终止；请用 sessions 确认后再试`,
            },
            null,
            2,
          ),
        }
      }

      // ── 快照：归属版本 + 停机基线（**必须在 interrupt 之前**取）──
      const snapGen = readClaimGen(entry)
      const stopBaseline = await snapshotStopBaseline(ctx, sessionID)
      if (!stopBaseline) {
        // 读失败（原因不明）⇒ 判不出来 ⇒ **证据类拒绝**（保守侧：宁可判不出停机，
        // 也不能把仍在写的后端放出去 ⇒ 两个后端并发写同一工作树）。
        const refused = refuseCancel({
          ctx,
          sessionID,
          state,
          entry,
          stateRoot,
          pairRoot,
          locatedWorkRoot: located.workRoot,
          snapGen,
          baseline: { idle: 0, running: false },
          evidenceReason: "unreadable",
          judge: "degraded",
          foreign: false,
          interrupted: false,
        })
        return { content: JSON.stringify(refused, null, 2) }
      }

      // ── 跨实例 tripwire（ADR D6）：命中 ⇒ 严格模式（`running0=false` 也要求水位线前移）──
      ensureInstanceStamp(stateRoot)
      const foreign = detectForeignInstances(stateRoot)
      if (foreign) {
        appendLedger(stateRoot, {
          event: "foreign_instance",
          recorded_at: new Date().toISOString(),
          kind: entry?.kind ?? "engineering",
          front_session_id: _toolContext?.sessionID ?? null,
          backend_session_id: sessionID,
          canonical_root: stateRoot,
          work_root: located.workRoot ?? stateRoot,
          outcome: null,
        })
      }

      // ── 准入守卫（`ADR-front-stop-confirmation` D2）：**interrupt 之前**置上；`finally` 必清 ──
      const guardWorkRoot = located.workRoot ?? stateRoot
      const guardToken = enterStopGuard(stateRoot, guardWorkRoot, sessionID, _toolContext?.sessionID)
      try {
        // ── interrupt（不 resume：丢弃待提升的 steer）──
        // ⚠️ 返回值**只作诊断字段**（`interrupted`）：它**不再**决定墓碑与放槽
        // （`ADR-front-stop-confirmation` D1：上游只保证「已接受」，清理异步 settle）。
        let interrupted = false
        try {
          const r = await ctx.session.interrupt({ sessionID, resume: false })
          interrupted = r?.interrupted === true
        } catch {
          interrupted = false
        }

        // ── 停机确认（与 `suspend` **同一条**判据：`wait` + 判活为假 + 水位线）──
        const outcome = await waitStopped(ctx, sessionID, stopBaseline, stopTimeoutMs(), { strict: foreign })
        const judge = outcome.judge

        // 后端在停机窗口内被外部删除 ⇒ 走 D12（墓碑 + `outcome:"vanished"` 终态行）
        if (outcome.reason === "missing") {
          updateSlotState(stateRoot, sessionID, "tombstone")
          appendVanishedRow(stateRoot, sessionID, entry, located.workRoot)
          await syncMetadataState(ctx, sessionID, "tombstone")
          return {
            content: JSON.stringify(
              {
                session_id: sessionID,
                interrupted,
                state: "tombstone",
                vanished: true,
                reason: null,
                forced: force,
                stop_judge: judge,
                ...(foreign ? { foreign_instance: true, strict_mode: true } : {}),
                message: "该后端在停机确认窗口内被外部删除：已按 ADR D12 置为墓碑并落 outcome:\"vanished\" 终态行",
              },
              null,
              2,
            ),
          }
        }

        // ── 证据门控（ADR D1/D2）：证据不足 ⇒ **整单拒绝**（不墓碑、不放槽）──
        // `force` **只**跳过这一道门控（**不跳过授权门控**，ADR D4）。
        if (!outcome.stopped && !force) {
          const refused = refuseCancel({
            ctx,
            sessionID,
            state,
            entry,
            stateRoot,
            pairRoot,
            locatedWorkRoot: located.workRoot,
            snapGen,
            baseline: stopBaseline,
            evidenceReason: outcome.reason ?? "still_running",
            judge,
            foreign,
            interrupted,
          })
          return { content: JSON.stringify(refused, null, 2) }
        }

        // ── 终止 ⇒ 墓碑 + 释放槽位（**授权释放**：`ADR-front-stop-ownership` D1）──
        // 归属已变 ⇒ **不墓碑、不释放**（槽位归当前占者）。
        const forced = force && !outcome.stopped
        const ledgerRow = forced
          ? {
              event: "cancel_forced",
              recorded_at: new Date().toISOString(),
              kind: entry?.kind ?? "engineering",
              front_session_id: entry?.front_session_id ?? null,
              backend_session_id: sessionID,
              agent: entry?.agent ?? null,
              goal: entry?.goal ?? null,
              scope: entry?.scope ?? [],
              goal_key: entry?.goal_key ?? null,
              work_root: entry?.work_root ?? located.workRoot ?? null,
              canonical_root: stateRoot,
              outcome: null,
              // 本篇新增字段（`ADR-front-cancel-release` D4）
              reason: outcome.reason ?? "still_running",
              forced: true,
              strict_mode: foreign,
              baseline_idle: stopBaseline.idle,
              baseline_running: stopBaseline.running,
              stop_judge: judge,
            }
          : {
              event: "cancelled",
              recorded_at: new Date().toISOString(),
              backend_session_id: sessionID,
              front_session_id: entry?.front_session_id ?? null,
              canonical_root: stateRoot,
              work_root: entry?.work_root ?? null,
              outcome: null,
            }
        const release = releaseSlotAuthorized({
          pairRoot,
          sessionID,
          expectedGen: snapGen,
          // ADR D13.1：目标态 D3 路径的期望状态集**含 `suspended`**（其墓碑合法性由此判定）。
          expectedStates: allowSuspendedTombstone ? ["active", "dispatching", "suspended"] : ["active", "dispatching"],
          allowSuspendedTombstone,
          newState: "tombstone",
          // 墓碑条目**不得**带 `cancel_pending`（ADR D3④）：`undefined` 会被 JSON.stringify 丢弃。
          extraFields: { cancel_pending: undefined },
          // ledger 与 pair **同临界区**落盘（实现约束 4）
          ledgerRows: [ledgerRow],
          ledgerRoot: stateRoot,
        })
        if (!release.ok) {
          // 授权类拒绝 ⇒ **不墓碑、不放槽**；**不得**钉 `cancel_pending`（ADR D3③：
          // 归属已变 ⇒ 钉住会挡住新占者的 reconcile ⇒ 把新占者变成死槽）。
          return {
            content: JSON.stringify(
              {
                session_id: sessionID,
                interrupted,
                state,
                reason: release.reason ?? "slot_state_changed",
                forced_available: false,
                ...(foreign ? { foreign_instance: true, strict_mode: true } : {}),
                message:
                  release.reason === "slot_already_released"
                    ? "该后端已不在占槽（此前已释放）⇒ 未做处置"
                    : release.reason === "slot_reclaimed"
                      ? "该后端的槽位归属已变更（已被另一路派发认领）⇒ 未终止、未释放槽位；请用 sessions 确认后再试"
                      : "该后端的登记态已变更 ⇒ 未终止、未释放槽位；请用 sessions 确认后再试",
              },
              null,
              2,
            ),
          }
        }
        await syncMetadataState(ctx, sessionID, "tombstone")
        if (remove) {
          try {
            await ctx.session.remove({ sessionID })
          } catch {
            /* 删除失败不掩盖终止事实 */
          }
        }
        return {
          content: JSON.stringify(
            {
              session_id: sessionID,
              interrupted,
              state: "tombstone",
              removed: remove,
              reason: null,
              forced,
              stop_judge: judge,
              ...(foreign ? { foreign_instance: true, strict_mode: true } : {}),
              message: forced
                ? "已**强制**终止（墓碑）：跳过了停机证据门控 —— **该后端可能仍在写这个工作树**；不可再 resume，再派须新建"
                : "已终止（墓碑）：不可再 resume，再派须新建",
            },
            null,
            2,
          ),
        }
      } finally {
        // 守卫必清：成功/失败/异常都要清（否则同进程内该 workRoot 永久拒派）
        leaveStopGuard(stateRoot, guardWorkRoot, guardToken)
      }
    },
  }
}

/**
 * 证据不足 ⇒ **整单拒绝**（`ADR-front-cancel-release` D2/D3）。
 *
 * 三件事同时发生：
 * 1. **不墓碑、不放槽**（条目保持原状 ⇒ 仍占槽、仍可 resume）；
 * 2. 落 `event:"cancel_refused"` ledger 行（否则 ledger 无法区分「从未尝试」与
 *    「尝试过但被拒」⇒ 审计断链）；
 * 3. **钉住**条目（写 `cancel_pending`）⇒ 挡住 `claimSlot` 的 reconcile 自动放行
 *    （否则「刚拒绝释放的后端」会被 reconcile 放掉 ⇒ 双写者从后门回来）。
 *
 * ⚠️ 钉住**只在证据类拒绝且归属未变时**写（D3③）：归属已变（`slot_reclaimed`）⇒
 * 不得钉（那会挡住新占者 ⇒ 新占者变死槽）。此时按「授权类优先」上报授权类 reason。
 */
function refuseCancel(input: {
  ctx: any
  sessionID: string
  state: string
  entry: any
  stateRoot: string
  pairRoot: string
  locatedWorkRoot: string | undefined
  snapGen: number
  baseline: { idle: number; running: boolean }
  /** 证据类 reason（拒绝的直接原因）。 */
  evidenceReason: string
  judge: string
  foreign: boolean
  interrupted: boolean
}): Record<string, unknown> {
  const { sessionID, state, entry, stateRoot, pairRoot, snapGen, baseline, evidenceReason, judge, foreign } = input
  const baseRow = (pin: { ok: boolean; reason?: ReleaseReason }) => ({
    event: "cancel_refused",
    recorded_at: new Date().toISOString(),
    kind: entry?.kind ?? "engineering",
    front_session_id: entry?.front_session_id ?? null,
    backend_session_id: sessionID,
    agent: entry?.agent ?? null,
    goal: entry?.goal ?? null,
    scope: entry?.scope ?? [],
    goal_key: entry?.goal_key ?? null,
    work_root: entry?.work_root ?? input.locatedWorkRoot ?? null,
    canonical_root: stateRoot,
    outcome: null,
    // 本篇新增字段（`ADR-front-cancel-release` D2/D3）
    reason: evidenceReason,
    forced_available: true,
    strict_mode: foreign,
    baseline_idle: baseline.idle,
    baseline_running: baseline.running,
    stop_judge: judge,
    pinned: pin.ok,
    ...(pin.ok ? {} : { pin_reason: pin.reason ?? null }),
  })
  const mark = markCancelPending({
    pairRoot,
    sessionID,
    expectedGen: snapGen,
    pending: { baseline_idle: baseline.idle, baseline_running: baseline.running, at: new Date().toISOString() },
    ledgerRows: (pin) => [baseRow(pin)],
    ledgerRoot: stateRoot,
  })
  // ⚠️ `reason` = **证据原因**（拒绝的直接原因）；钉不住（归属已变）是**另一件事实**
  // ⇒ 单列 `pinned` / `pin_reason`（不得用授权类 reason 覆盖证据原因：本次拒绝是由证据
  // 不足造成的，与归属变更无关）。
  const hint =
    evidenceReason === "wait_no_op"
      ? "停机确认后该后端**仍在运行**（`wait` 已返回但判活仍为真：可能被再次唤起）⇒ 未终止、未释放槽位"
      : evidenceReason === "still_running"
        ? "后端在停机确认窗口内仍在运行（可能又被唤起）⇒ 未终止、未释放槽位"
        : evidenceReason === "wait_timeout"
          ? "停机确认窗口内未拿到终态证据（wait 超时）⇒ 未终止、未释放槽位"
          : evidenceReason === "degraded_no_evidence"
            ? "`session.wait` 不可用，且该后端当前无活跃执行（无正面证据）⇒ 未终止、未释放槽位"
            : evidenceReason === "unreadable"
              ? "无法读取后端状态（原因不明）⇒ 未终止、未释放槽位（停机判不出来 ⇒ 保守当作仍在运行）"
              : "停机证据不足 ⇒ 未终止、未释放槽位"
  return {
    session_id: sessionID,
    interrupted: input.interrupted,
    state,
    reason: evidenceReason,
    stop_judge: judge,
    forced_available: true,
    pinned: mark.ok,
    ...(mark.ok ? {} : { pin_reason: mark.reason ?? null }),
    ...(foreign ? { foreign_instance: true, strict_mode: true } : {}),
    message:
      `${hint}。该后端**可能仍在写**这个工作树 ⇒ 槽位保持被占用。` +
      (mark.ok
        ? "可选：① 稍后重试 cancel；② 确认风险后用 force:true 强制放行（该后端可能仍在写这个工作树）。"
        : "⚠️ 该条目**未**被钉住（归属在停机窗口内已变更）⇒ 下一次派发的回收可能顺带释放它，请先用 sessions 确认占槽者。"),
  }
}

// ───────────────────────── D12 前置1/前置2：build adapter 编排 API + task_handle 持久化 ─────────────────────────
//
// D12 口径：front submit 输入 = 用户级载荷 + 用户授权/确认面；build 内部字段由 adapter 编译；
// 公开任务身份 = opaque `task_handle`；返回为 D2/D3 协议面。旧工具（dispatch/sessions/suspend/cancel）
// 暂保留旧 schema/输出（Phase B 切换），本层复用其核心单写者链路（不新建锁/登记面/持久状态机）。
// 前置2（另案评估通过）：`<stateRoot>/.rddf/state/task-handles/<handle>.json` 持久映射；
// 盘 = 共享真源（内存仅缓存，单调合并 terminal latch）；占槽/投递**之前**首写（durability point）。

/** 进程内 adapter 缓存（磁盘记录为共享真源；见 §5）。 */
const buildTaskTracker = new TaskGenerationTracker()
const submitIdempotencyStore = new Map<string, { fingerprint: string; result: SubmitBuildTaskResult }>()
const controlIdempotencyStore = new Map<string, ControlBuildTaskResult>()

/** 测试 / 演练：清空内存缓存（不影响磁盘记录）。 */
export function __resetBuildAdapterMemoryForTest(): void {
  buildTaskTracker.clear()
  submitIdempotencyStore.clear()
  controlIdempotencyStore.clear()
  pipelineRuntimes.clear()
  pipelineBeforeNodeHook = undefined
}

// ── 持久化降级诊断（readiness 信号；不静默吞掉写/清理失败）──
export interface TaskHandlePersistenceDiagnostics {
  degraded: boolean
  events: string[]
}
const persistenceDiagnostics: { events: string[] } = { events: [] }

function recordPersistenceDiagnostic(kind: string): void {
  try {
    persistenceDiagnostics.events.push(`${new Date().toISOString()} ${kind}`)
    if (persistenceDiagnostics.events.length > 50) persistenceDiagnostics.events.shift()
  } catch {
    /* 诊断失败不影响主流程 */
  }
}

/** 持久化诊断快照（readiness / 运维可消费；degraded=true ⇒ 不可宣称持久化正常）。
 *  ⚠ 容量压力（`over_capacity_active`）记入 events 但**不**触发 degraded（仅写/锁/清理失败触发）。 */
export function getTaskHandlePersistenceDiagnostics(): TaskHandlePersistenceDiagnostics {
  const events = [...persistenceDiagnostics.events]
  const degraded = events.some((e) => !e.endsWith(" over_capacity_active"))
  return { degraded, events }
}

/** 测试：清空诊断（不影响磁盘记录）。 */
export function __resetTaskHandlePersistenceDiagnosticsForTest(): void {
  persistenceDiagnostics.events.length = 0
}

/** 用户级错误摘要：收敛为固定用户级 reason（不暴露 session id / 路径 / 旧内部 reason 码）。 */
function userFacingReason(message: unknown): string {
  const raw = typeof message === "string" ? message : message instanceof Error ? message.message : String(message ?? "")
  if (!raw) return "submit_failed"
  if (/获取锁超时|lock|角色租约/.test(raw)) return raw.includes("角色租约") ? "lease_conflict" : "lock_timeout"
  if (/并发上限/.test(raw)) return "capacity"
  if (/停机|stop/i.test(raw)) return "stop_in_progress"
  if (/scope|role_class|目标|goal_key/.test(raw)) return "submit_rejected"
  return "submit_failed"
}

// ── 持久化 store（`<stateRoot>/.rddf/state/task-handles/`，每 handle 一文件）──

export const TASK_HANDLES_REL_DIR = path.join(".rddf", "state", "task-handles")
const TASK_HANDLES_CAP_DEFAULT = 1024
const TASK_HANDLES_TTL_DEFAULT = 7 * 24 * 60 * 60 * 1000
const PHASE_ORDER: Record<GenerationPhase, number> = { pending: 0, running: 1, finished: 2 }

export interface PersistedTaskHandleRecord {
  version: 1
  handle: string
  frontSessionId: string
  generation: number
  phase: GenerationPhase
  terminal: boolean
  terminalAt: string | null
  sessionId: string
  dispatchId: string
  workRoot: string
  stateRoot: string
  createdAt: string
  updatedAt: string
}

function taskHandlesDir(stateRoot: string): string {
  return path.join(stateRoot, TASK_HANDLES_REL_DIR)
}
function taskHandleLockDir(stateRoot: string): string {
  return path.join(stateRoot, ".rddf", "state", "task-handles.lock")
}
function taskHandleFilePath(stateRoot: string, handle: string): string {
  return path.join(taskHandlesDir(stateRoot), `${handle}.json`)
}
function taskHandleCap(): number {
  const raw = process.env.RDDF_TASK_HANDLE_CAP
  const n = raw ? Number(raw) : NaN
  return Number.isInteger(n) && n > 0 ? n : TASK_HANDLES_CAP_DEFAULT
}
function taskHandleTtlMs(): number {
  const raw = process.env.RDDF_TASK_HANDLE_TTL_MS
  const n = raw ? Number(raw) : NaN
  return Number.isFinite(n) && n > 0 ? n : TASK_HANDLES_TTL_DEFAULT
}

function isValidPersistedRecord(raw: any): raw is PersistedTaskHandleRecord {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false
  if (raw.version !== 1) return false
  if (typeof raw.handle !== "string" || !isOpaqueTaskHandle(raw.handle)) return false
  if (typeof raw.frontSessionId !== "string" || raw.frontSessionId.length === 0) return false
  if (typeof raw.generation !== "number" || !Number.isInteger(raw.generation) || raw.generation < 0) return false
  if (raw.phase !== "pending" && raw.phase !== "running" && raw.phase !== "finished") return false
  if (typeof raw.terminal !== "boolean") return false
  if (raw.terminal === true) {
    if (!isValidTimestamp(raw.terminalAt)) return false
  } else if (raw.terminalAt !== null) {
    return false
  }
  if (typeof raw.sessionId !== "string" || raw.sessionId.length === 0) return false
  if (typeof raw.dispatchId !== "string" || raw.dispatchId.length === 0) return false
  if (typeof raw.workRoot !== "string" || raw.workRoot.length === 0) return false
  if (typeof raw.stateRoot !== "string" || raw.stateRoot.length === 0) return false
  if (!isValidTimestamp(raw.createdAt) || !isValidTimestamp(raw.updatedAt)) return false
  return true
}

function readTaskHandleRecord(stateRoot: string, handle: string): PersistedTaskHandleRecord | undefined {
  if (!isOpaqueTaskHandle(handle)) return undefined
  try {
    const file = taskHandleFilePath(stateRoot, handle)
    if (!existsSync(file)) return undefined
    const raw = JSON.parse(readFileSync(file, "utf8"))
    if (!isValidPersistedRecord(raw)) return undefined
    if (raw.handle !== handle) return undefined
    return raw
  } catch {
    return undefined
  }
}

function recordExpired(rec: PersistedTaskHandleRecord, nowMs: number): boolean {
  return rec.terminal === true && isHandleExpired(rec.terminalAt, nowMs, taskHandleTtlMs())
}

/** 单调合并：terminal 不可逆、terminalAt 首设不可变、phase 单调取大、createdAt 保留最早。 */
function mergeRecords(cur: PersistedTaskHandleRecord, next: PersistedTaskHandleRecord): PersistedTaskHandleRecord {
  const terminal = cur.terminal || next.terminal
  const terminalAt = cur.terminalAt ?? (terminal ? (next.terminalAt ?? next.updatedAt) : null)
  const phase = PHASE_ORDER[cur.phase] >= PHASE_ORDER[next.phase] ? cur.phase : next.phase
  return {
    ...next,
    phase: terminal ? "finished" : phase,
    terminal,
    terminalAt,
    createdAt: cur.createdAt,
    generation: cur.generation,
    sessionId: cur.sessionId,
    dispatchId: cur.dispatchId,
  }
}

function rmRecordFile(stateRoot: string, handle: string): boolean {
  for (let i = 0; i < 2; i++) {
    try {
      unlinkSync(taskHandleFilePath(stateRoot, handle))
      return true
    } catch (e: any) {
      if (e?.code === "ENOENT") return true
    }
  }
  recordPersistenceDiagnostic("cleanup_delete_failed")
  return false
}

/** 锁内：扫描 — prune 过期 terminal — CAP 逐出最旧 terminal — 保留非 terminal。 */
function pruneTaskHandleRecordsLocked(stateRoot: string, nowMs: number, keepHandle?: string): void {
  const dir = taskHandlesDir(stateRoot)
  if (!existsSync(dir)) return
  try {
    const files = readdirSync(dir).filter((f) => f.endsWith(".json"))
    for (const f of files) {
      const h = f.slice(0, -5)
      if (keepHandle && h === keepHandle) continue
      const rec = readTaskHandleRecord(stateRoot, h)
      if (rec && recordExpired(rec, nowMs)) rmRecordFile(stateRoot, h)
    }
    let left = readdirSync(dir).filter((f) => f.endsWith(".json"))
    const cap = taskHandleCap()
    if (left.length > cap) {
      const terminalRecs = left
        .map((f) => ({ f, h: f.slice(0, -5), rec: readTaskHandleRecord(stateRoot, f.slice(0, -5)) }))
        .filter((x) => x.rec && x.rec.terminal && x.h !== keepHandle) as Array<{
        f: string
        h: string
        rec: PersistedTaskHandleRecord
      }>
      terminalRecs.sort((a, b) => String(a.rec.terminalAt ?? a.rec.updatedAt).localeCompare(String(b.rec.terminalAt ?? b.rec.updatedAt)))
      let excess = left.length - cap
      for (const x of terminalRecs) {
        if (excess <= 0) break
        rmRecordFile(stateRoot, x.h)
        excess--
      }
      left = readdirSync(dir).filter((f) => f.endsWith(".json"))
      if (left.length > cap) recordPersistenceDiagnostic("over_capacity_active")
    }
  } catch {
    recordPersistenceDiagnostic("prune_failed")
  }
}

function writeRecordUnderLock(stateRoot: string, rec: PersistedTaskHandleRecord, opts: { prune?: boolean } = {}): boolean {
  try {
    const lockDir = taskHandleLockDir(stateRoot)
    mkdirSync(path.dirname(lockDir), { recursive: true })
    let ok = true
    withLock(lockDir, () => {
      try {
        const cur = readTaskHandleRecord(stateRoot, rec.handle)
        const merged = cur ? mergeRecords(cur, rec) : rec
        mkdirSync(taskHandlesDir(stateRoot), { recursive: true })
        writeJsonAtomic(taskHandleFilePath(stateRoot, merged.handle), merged, { cleanupOnError: true })
        if (opts.prune) pruneTaskHandleRecordsLocked(stateRoot, Date.now(), merged.handle)
      } catch {
        ok = false
        recordPersistenceDiagnostic("write_record_failed")
      }
    })
    return ok
  } catch {
    recordPersistenceDiagnostic("lock_failed")
    return false
  }
}

function persistTaskRecord(stateRoot: string, rec: PersistedTaskHandleRecord): boolean {
  return writeRecordUnderLock(stateRoot, rec, { prune: true })
}

function updatePersistedTask(
  stateRoot: string,
  handle: string,
  mutate: (cur: PersistedTaskHandleRecord) => PersistedTaskHandleRecord,
): boolean {
  try {
    const lockDir = taskHandleLockDir(stateRoot)
    mkdirSync(path.dirname(lockDir), { recursive: true })
    let ok = true
    withLock(lockDir, () => {
      try {
        const cur = readTaskHandleRecord(stateRoot, handle)
        if (!cur) {
          ok = false
          recordPersistenceDiagnostic("update_record_failed")
          return
        }
        const next = mergeRecords(cur, mutate({ ...cur }))
        writeJsonAtomic(taskHandleFilePath(stateRoot, handle), next, { cleanupOnError: true })
      } catch {
        ok = false
        recordPersistenceDiagnostic("update_record_failed")
      }
    })
    return ok
  } catch {
    recordPersistenceDiagnostic("lock_failed")
    return false
  }
}

/** 测试 seams（仅测试可注入/断言持久化故障；生产不调用）。 */
export const __taskHandleStoreForTest = {
  updatePersistedTask,
  readTaskHandleRecord,
}

// ── stateRoot 解析（候选集合遍历；不命中继续下一候选，全部未命中 ⇒ unknown）──

async function resolveHandleStateRoots(ctx: any, frontSessionId: string, projectDirHint?: string): Promise<string[]> {
  const roots: string[] = []
  const push = (dir: unknown) => {
    if (typeof dir !== "string" || dir.trim().length === 0) return
    let sr = dir
    try {
      sr = canonicalRoot(dir).stateRoot || dir
    } catch {
      /* 非 git / 目录不存在：沿用原路径 */
    }
    if (!roots.includes(sr)) roots.push(sr)
  }
  push(projectDirHint)
  try {
    const list = await listDelegatedSessions(ctx)
    for (const b of list ?? []) {
      const md = (b as any)?.metadata ?? {}
      if (md.front_session_id === frontSessionId) {
        push(md.canonical_root)
        push(md.work_root)
      }
    }
  } catch {
    /* metadata 索引可丢弃 */
  }
  try {
    const info = await ctx?.session?.get?.({ sessionID: frontSessionId })
    push((info as any)?.location?.directory)
  } catch {
    /* 调用方 session 不可读 ⇒ 少一个候选 */
  }
  return roots
}

function hydrateAndMerge(rec: PersistedTaskHandleRecord, stateRoot: string): TaskGeneration {
  const root = rec.stateRoot || stateRoot
  const g = buildTaskTracker.hydrate({
    handle: rec.handle,
    frontSessionId: rec.frontSessionId,
    generation: rec.generation,
    phase: rec.phase,
    terminal: rec.terminal,
    binding: { sessionId: rec.sessionId, workRoot: rec.workRoot, stateRoot: root, dispatchId: rec.dispatchId },
  })!
  if (rec.terminal) buildTaskTracker.markTerminal(rec.handle)
  const cur = buildTaskTracker.lookup(rec.handle)!
  if (PHASE_ORDER[rec.phase] > PHASE_ORDER[cur.phase]) cur.phase = rec.phase
  return cur
}

export interface SubmitBuildTaskOptions {
  toolContext?: any
  overrides?: CompileOverrides
  /** B-2（ADR D1.6）：adapter 内部管线计划（不进 front 工具 schema / UserSubmitInput / 不落盘）。 */
  pipelinePlan?: unknown
}

export type SubmitBuildTaskResult =
  | { result: "accepted"; task_handle: string; persistenceDegraded?: true }
  | { result: "rejected"; reason: string }

const frontSessionIdOf = (toolContext: any): string | null => {
  const id = toolContext?.sessionID
  return typeof id === "string" && id.length > 0 ? id : null
}

export type SubmitOutcomeClass = "accepted" | "accepted_unknown" | "rejected"

/**
 * submit 最终分流（D12 前置2 安全语义）：
 * - 已持久化且**进入 claim 且未明确拒绝**（`claimAttempted && !claimRejected`）：
 *   即使返回 payload 缺 `session_id` 或投递/结果未知 ⇒ 仍 **accepted + handle**（不得 rejected）
 * - 其余（首写前失败 / `claim.ok===false` 明确拒绝 / 未持久化）⇒ rejected
 */
export function classifySubmitOutcome(input: {
  persisted: boolean
  claimAttempted: boolean
  claimRejected: boolean
  payloadHasSession: boolean
}): SubmitOutcomeClass {
  if (input.persisted && input.claimAttempted && !input.claimRejected) {
    return input.payloadHasSession ? "accepted" : "accepted_unknown"
  }
  return "rejected"
}

/**
 * D3 submit（`dispatch` = submit）：用户级载荷 → adapter 编译 → 既有单写者准入链路 → D3 submit 结果。
 * - accepted ⇒ `{result:"accepted", task_handle}`；rejected ⇒ `{result:"rejected", reason}`（无 handle、不排队）
 * - **post-submit 未知不得 rejected**：投递失败/结果未知 / claim 结果未知时仍返回 accepted + handle（后续 status=`unknown`）
 * - **durability point**：完整绑定在占槽/投递**之前**持久化；首写失败（未占槽/未投递）⇒ rejected
 * - 幂等：`submitIdempotencyScopeKey(frontSessionId, idempotency_key)`；同 key 异指纹 ⇒ rejected 冲突（**仅内存**：重启不去重=已知局限）
 */
export async function submitBuildTask(
  ctx: any,
  userInput: UserSubmitInput,
  opts: SubmitBuildTaskOptions = {},
): Promise<SubmitBuildTaskResult> {
  const compiledRes = compileUserSubmit(userInput ?? {}, opts.overrides ?? {})
  if (!compiledRes.ok) return { result: "rejected", reason: compiledRes.reason }
  const c = compiledRes.compiled
  const frontSessionId = frontSessionIdOf(opts.toolContext)
  if (!frontSessionId) return { result: "rejected", reason: "front_session_missing" }

  // B-2：带 pipelinePlan 的提交走管线 runner 分支（同一内部 submit 入口；不带则原行为不变）
  if (opts.pipelinePlan !== undefined) {
    return submitPipelineBuildTaskCore(ctx, c, opts, frontSessionId)
  }

  const scopeKey = c.idempotency_key ? submitIdempotencyScopeKey(frontSessionId, c.idempotency_key) : null
  const fingerprint = JSON.stringify({
    project_dir: c.project_dir,
    task: c.task,
    goal: c.goal,
    acceptance: c.acceptance,
    grants: c.grants ?? null,
    remove: c.remove,
  })
  if (scopeKey) {
    const prev = submitIdempotencyStore.get(scopeKey)
    if (prev) {
      if (prev.fingerprint === fingerprint) return prev.result
      return { result: "rejected", reason: "idempotency_key_conflict" }
    }
  }

  let stateRoot = c.project_dir
  let workRoot = c.project_dir
  let vcs = false
  try {
    const roots = canonicalRoot(c.project_dir)
    stateRoot = roots.stateRoot
    workRoot = roots.workRoot
    vcs = roots.vcs
  } catch {
    /* 非 git 目录：沿用 project_dir */
  }

  // 本轮交付证据窗口基线（D13.2）：提交观测水位 + 工作树状态 + 窗口首 HEAD。
  // ⚠ 必须在 dispatch（占槽/投递）**之前**捕获 —— 上一轮产物不得进入本轮 A。
  const baseHead = vcs ? gitHeadSha(workRoot) : null
  const statusBefore = vcs ? gitStatusPathsZ(workRoot) : []
  const obsWatermark = vcs ? observationWatermark(workRoot) : 0

  // 预留 handle + generation（handle 在 dispatch 前生成 ⇒ 可先持久化完整绑定）
  const g = buildTaskTracker.create(frontSessionId)
  const handle = g.handle
  const dispatchId = `dsp_${randomUUID().replace(/-/g, "").slice(0, 16)}`
  const createdAt = new Date().toISOString()
  let persisted: { stateRoot: string; workRoot: string; sessionId: string } | undefined
  let claimAttempted = false
  let claimRejected = false

  const apiToolContext = {
    ...(opts.toolContext ?? {}),
    [ADAPTER_SUBMIT]: {
      persist: async (sessionId: string, info: { stateRoot: string; workRoot: string }) => {
        const rec: PersistedTaskHandleRecord = {
          version: 1,
          handle,
          frontSessionId,
          generation: g.generation,
          phase: "pending",
          terminal: false,
          terminalAt: null,
          sessionId,
          dispatchId,
          workRoot: info.workRoot,
          stateRoot: info.stateRoot,
          createdAt,
          updatedAt: new Date().toISOString(),
        }
        if (!persistTaskRecord(info.stateRoot, rec)) return { ok: false }
        // 消息基线游标（本轮窗口起点）：须在简报投递**之前**捕获（否则本轮消息无法切片）。
        let messageBaselineId = ""
        let messageBaselineCount = 0
        try {
          const msgs = await ctx.session.context({ sessionID: sessionId })
          messageBaselineId = lastMessageID(msgs)
          messageBaselineCount = Array.isArray(msgs) ? msgs.length : 0
        } catch {
          /* 读不到消息上下文 ⇒ 基线空（保守：不切片） */
        }
        deliveryBaselines.set(handle, {
          sessionId,
          workRoot: info.workRoot,
          stateRoot: info.stateRoot,
          vcs,
          baseHead,
          statusBefore,
          obsWatermark,
          messageBaselineId,
          messageBaselineCount,
        })
        persisted = { stateRoot: info.stateRoot, workRoot: info.workRoot, sessionId }
        buildTaskTracker.bind(handle, { sessionId, workRoot: info.workRoot, stateRoot: info.stateRoot, dispatchId })
        return { ok: true }
      },
      onClaimAttempted: () => {
        claimAttempted = true
      },
      onClaimRejected: () => {
        claimRejected = true
      },
    },
  }

  const dispatchInput = {
    project_dir: c.project_dir,
    agent: c.agent,
    task: c.task,
    goal: c.goal,
    scope: c.scope,
    acceptance: c.acceptance,
    constraints: c.constraints,
    ...(c.grants !== undefined ? { grants: c.grants } : {}),
    ...(c.base !== undefined ? { base: c.base } : {}),
    ...(c.plan_ref !== undefined ? { plan_ref: c.plan_ref } : {}),
    ...(c.resume_session !== undefined ? { resume_session: c.resume_session } : {}),
    remove: c.remove,
    role_class: c.role_class,
    goal_key: { ...c.goal_key, repo: stateRoot },
  }

  const cleanupRejected = () => {
    buildTaskTracker.remove(handle)
    deliveryBaselines.delete(handle)
    if (persisted) rmRecordFile(persisted.stateRoot, handle)
  }

  let result: SubmitBuildTaskResult
  let degraded = false
  try {
    const r = await dispatchToolDefinition(ctx).execute(dispatchInput, apiToolContext)
    let payload: any = null
    try {
      payload = JSON.parse(String(r?.content ?? "{}"))
    } catch {
      payload = null
    }
    const hasSession = !!payload && typeof payload.session_id === "string"
    const cls = classifySubmitOutcome({
      persisted: !!persisted,
      claimAttempted,
      claimRejected,
      payloadHasSession: hasSession,
    })
    if (cls === "rejected") {
      cleanupRejected()
      result = { result: "rejected", reason: "submit_failed" }
    } else if (cls === "accepted_unknown") {
      // 已进入 claim 且未明确拒绝，但返回 payload 缺 session_id / 损坏 ⇒ 保留记录 + accepted + handle
      result = { result: "accepted", task_handle: handle, ...(degraded ? { persistenceDegraded: true } : {}) }
    } else {
      const running = payload.state === "active" || payload.delivery_known === true
      if (running) buildTaskTracker.markRunning(handle)
      const ok = updatePersistedTask(persisted!.stateRoot, handle, (cur) => ({
        ...cur,
        phase: running ? "running" : cur.phase,
        updatedAt: new Date().toISOString(),
      }))
      if (!ok) degraded = true
      result = { result: "accepted", task_handle: handle, ...(degraded ? { persistenceDegraded: true } : {}) }
    }
  } catch (e: any) {
    const cls = classifySubmitOutcome({
      persisted: !!persisted,
      claimAttempted,
      claimRejected,
      payloadHasSession: false,
    })
    if (cls === "accepted_unknown") {
      // claim 结果未知（claimSlot 抛错 / 锁超时 / writePairs 后 writeRoleSession 失败）
      // ⇒ **保留记录**，按 post-submit unknown 返回 accepted + handle（不得 rejected，D12）
      result = { result: "accepted", task_handle: handle }
    } else {
      // 可证明未占槽/未登记（首写前失败 / claim.ok===false 的明确拒绝 / 投递前失败）
      cleanupRejected()
      result = { result: "rejected", reason: userFacingReason(e?.message ?? e) }
    }
  }
  if (scopeKey) submitIdempotencyStore.set(scopeKey, { fingerprint, result })
  return result
}

export interface BuildTaskSummary {
  task_handle: string
  state: TaskState
  observed_at: string
  summary: string
}

export interface BuildTaskQueryInput {
  task_handle?: string
  /** 可选工程路径提示（跨工程 / 解析 stateRoot 用；非 front 必需字段）。 */
  project_dir?: string
}

const unknownSummary = (handle: string, observedAt: string): BuildTaskSummary => ({
  task_handle: handle,
  state: "unknown",
  observed_at: observedAt,
  summary: "",
})

/** 单任务摘要（以盘/内存合并后的 generation + `pair.json` 当前槽位态组合；terminal 优先）。 */
function summarizeGeneration(g: TaskGeneration, observedAt: string): BuildTaskSummary {
  const pipelineSummary = summarizePipelineGeneration(g, observedAt)
  if (pipelineSummary) return pipelineSummary
  const b = g.binding
  let state: TaskState = "unknown"
  let summary = ""
  if (b) {
    try {
      const entry = lookupPair(b.stateRoot ?? b.workRoot ?? "", b.sessionId, b.workRoot)
      if (entry) {
        const internal = isSlotState(entry.state) ? entry.state : "unknown"
        state = mapInternalStateToD3({ internalState: internal, generationPhase: g.phase, terminal: g.terminal })
        const intent = entry?.goal_key?.intent
        summary = typeof intent === "string" ? intent : typeof entry?.goal === "string" ? entry.goal : ""
        if (internal === "tombstone" && !g.terminal) {
          buildTaskTracker.markTerminal(g.handle)
          state = "terminal"
          if (b.stateRoot) {
            updatePersistedTask(b.stateRoot, g.handle, (cur) => ({
              ...cur,
              terminal: true,
              terminalAt: cur.terminalAt ?? new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            }))
          }
        }
      }
    } catch {
      state = "unknown"
    }
  }
  if (g.terminal) state = "terminal"
  return { task_handle: g.handle, state, observed_at: observedAt, summary }
}

/**
 * D3 status 只读面（`sessions` 的 adapter 等价面，**async**）：
 * - 无 `task_handle` ⇒ 本 front session 任务名册（跨候选根聚合）；带 `task_handle` ⇒ 单任务
 * - 盘为共享真源（每次重读并单调合并进内存缓存）；未知/伪造/截断/跨会话/过期 ⇒ `unknown`
 * - 输出不含 build 内部标识
 */
export async function queryBuildTasks(
  ctx: any,
  input: BuildTaskQueryInput = {},
  opts: { toolContext?: any } = {},
): Promise<{ tasks: BuildTaskSummary[] }> {
  const frontSessionId = frontSessionIdOf(opts.toolContext)
  const nowMs = Date.now()
  const observedAt = new Date(nowMs).toISOString()
  const handle = typeof input?.task_handle === "string" && input.task_handle.length > 0 ? input.task_handle : undefined
  if (!frontSessionId) {
    return { tasks: handle !== undefined ? [unknownSummary(handle, observedAt)] : [] }
  }
  const roots = await resolveHandleStateRoots(ctx, frontSessionId, input?.project_dir)
  const mem = handle ? buildTaskTracker.lookup(handle) : undefined
  if (mem?.binding?.stateRoot && !roots.includes(mem.binding.stateRoot)) roots.unshift(mem.binding.stateRoot)

  if (handle !== undefined) {
    if (!isOpaqueTaskHandle(handle)) return { tasks: [unknownSummary(handle, observedAt)] }
    for (const sr of roots) {
      const rec = readTaskHandleRecord(sr, handle)
      if (!rec) continue
      if (rec.frontSessionId !== frontSessionId || recordExpired(rec, nowMs))
        return { tasks: [unknownSummary(handle, observedAt)] }
      const g = hydrateAndMerge(rec, sr)
      return { tasks: [summarizeGeneration(g, observedAt)] }
    }
    // 候选根全部未命中 ⇒ 仅当无任何候选根可解析时回退同进程内存（不掩盖盘上缺失）
    if (roots.length === 0 && mem && mem.frontSessionId === frontSessionId) {
      return { tasks: [summarizeGeneration(mem, observedAt)] }
    }
    return { tasks: [unknownSummary(handle, observedAt)] }
  }

  // 名册：跨候选根聚合（按 handle 去重），再回退同进程内存（仅当无候选根）
  const seen = new Map<string, TaskGeneration>()
  for (const sr of roots) {
    const dir = taskHandlesDir(sr)
    let files: string[] = []
    try {
      files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")) : []
    } catch {
      files = []
    }
    for (const f of files) {
      const rec = readTaskHandleRecord(sr, f.slice(0, -5))
      if (!rec) continue
      if (rec.frontSessionId !== frontSessionId || recordExpired(rec, nowMs)) continue
      if (!seen.has(rec.handle)) seen.set(rec.handle, hydrateAndMerge(rec, sr))
    }
  }
  if (roots.length === 0) {
    for (const g of buildTaskTracker.listByFrontSession(frontSessionId)) seen.set(g.handle, g)
  }
  return { tasks: [...seen.values()].map((g) => summarizeGeneration(g, observedAt)) }
}

export interface ControlBuildTaskInput {
  action: unknown
  task_handle?: unknown
  idempotency_key?: unknown
  /** cancel 的 per-call force（显式；须先向用户说明风险）。 */
  force?: unknown
  /** cancel 时是否同时删除 session。 */
  remove?: unknown
  /** 可选工程路径提示（解析 stateRoot 用）。 */
  project_dir?: string
}

export interface ControlBuildTaskResult {
  action: "suspend" | "cancel"
  result: ControlResult
  /** force 成功：槽位已释放但未确认停机 ⇒ 对应 D2 `verification=unknown`。 */
  envelopeVerification?: "unknown"
  /** force 风险文案。 */
  riskText?: string
  /** 证据不足但 force 出口可用（不暴露内部 reason 码）。 */
  forcedAvailable?: boolean
  message?: string
  /** 状态持久化更新失败（诊断；readiness 不得据此宣称持久化正常）。 */
  persistenceDegraded?: true
}

/**
 * D3 控制动作（`suspend` / `cancel`）：以公开 `task_handle` 为入参，adapter 经候选根解析
 * `<stateRoot>/.rddf/state/task-handles/<handle>.json` → 内部 session → 既有单写者链路；
 * 盘为真源（每次重读并单调合并）；结果映射到 D3 控制结果枚举（不暴露旧内部 reason 码）。
 */
export async function controlBuildTask(
  ctx: any,
  input: ControlBuildTaskInput,
  opts: { toolContext?: any } = {},
): Promise<ControlBuildTaskResult> {
  const action = String(input?.action ?? "")
  if (action !== "suspend" && action !== "cancel") {
    return { action: action === "cancel" ? "cancel" : "suspend", result: "rejected", message: "control_action_invalid" }
  }
  const handle = typeof input.task_handle === "string" ? input.task_handle : ""
  if (!isOpaqueTaskHandle(handle)) {
    return { action, result: "rejected", message: "task_handle_invalid" }
  }
  const frontSessionId = frontSessionIdOf(opts.toolContext)
  if (!frontSessionId) return { action, result: "rejected", message: "front_session_missing" }
  const nowMs = Date.now()

  // 幂等键（control 作用域）；非法 key ⇒ rejected
  let scopeKey: string | null = null
  if (input.idempotency_key !== undefined && input.idempotency_key !== null) {
    try {
      scopeKey = controlIdempotencyScopeKey(
        frontSessionId,
        handle,
        action === "suspend" ? "suspend" : "cancel",
        input.idempotency_key as string,
      )
    } catch {
      return { action, result: "rejected", message: "idempotency_key_invalid" }
    }
    const prev = scopeKey ? controlIdempotencyStore.get(scopeKey) : undefined
    if (prev) return prev
  }

  const roots = await resolveHandleStateRoots(ctx, frontSessionId, input.project_dir)
  const mem = buildTaskTracker.lookup(handle)
  if (mem?.binding?.stateRoot && !roots.includes(mem.binding.stateRoot)) roots.unshift(mem.binding.stateRoot)

  let found: { rec: PersistedTaskHandleRecord; stateRoot: string } | undefined
  for (const sr of roots) {
    const rec = readTaskHandleRecord(sr, handle)
    if (!rec) continue
    if (rec.frontSessionId !== frontSessionId || recordExpired(rec, nowMs)) {
      return { action, result: "unknown", message: "task_handle_unknown" }
    }
    found = { rec, stateRoot: sr }
    break
  }
  if (!found) {
    if (roots.length === 0 && mem && mem.frontSessionId === frontSessionId) {
      // 无候选根（同进程测试/极简环境）⇒ 内存兜底
      if (mem.terminal) return { action, result: "succeeded", message: "task_already_terminal" }
      if (!mem.binding) return { action, result: "unknown", message: "task_binding_missing" }
      found = {
        rec: {
          version: 1,
          handle,
          frontSessionId,
          generation: mem.generation,
          phase: mem.phase,
          terminal: mem.terminal,
          terminalAt: null,
          sessionId: mem.binding.sessionId,
          dispatchId: mem.binding.dispatchId ?? "dsp_mem",
          workRoot: mem.binding.workRoot ?? "",
          stateRoot: mem.binding.stateRoot ?? "",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        stateRoot: mem.binding.stateRoot ?? "",
      }
    } else {
      return { action, result: "unknown", message: "task_handle_unknown" }
    }
  }

  const g = hydrateAndMerge(found.rec, found.stateRoot)
  if (g.terminal) return { action, result: "succeeded", message: "task_already_terminal" }
  const b = g.binding!
  // B-2：管线 handle 的控制路由到当前活动子执行体（不得只停 idle 的 S0）
  if (isPipelineHandleForControl(handle, b, found.rec.stateRoot || found.stateRoot)) {
    const out = await controlPipelineTask(ctx, handle, action as "suspend" | "cancel", input, opts, {
      binding: b,
      stateRoot: found.rec.stateRoot || found.stateRoot,
    })
    if (scopeKey) controlIdempotencyStore.set(scopeKey, out)
    return out
  }
  const stateRootForWrite = found.rec.stateRoot || found.stateRoot

  let out: ControlBuildTaskResult
  try {
    if (action === "suspend") {
      const r = await suspendToolDefinition(ctx).execute(
        { session_id: b.sessionId, ...(b.workRoot ? { project_dir: b.workRoot } : {}) },
        opts.toolContext,
      )
      const p = JSON.parse(String(r?.content ?? "{}"))
      out = mapSuspendPayload(handle, p)
      const suspendTombstone = p?.state === "tombstone"
      if (suspendTombstone) buildTaskTracker.markTerminal(handle)
      if (out.result === "succeeded") {
        if (!suspendTombstone) buildTaskTracker.markFinished(handle)
        if (stateRootForWrite) {
          const ok = updatePersistedTask(stateRootForWrite, handle, (cur) => ({
            ...cur,
            ...(suspendTombstone
              ? { terminal: true, terminalAt: cur.terminalAt ?? new Date().toISOString() }
              : {}),
            phase: "finished",
            updatedAt: new Date().toISOString(),
          }))
          if (!ok) out = { ...out, persistenceDegraded: true }
        }
      }
    } else {
      // ⚠ ADR D13.1：目标态 D3 控制路径**显式开启** `suspended` 的墓碑语义
      //   （legacy 注册路径不传该开关 ⇒ 保持 S5）。
      const r = await cancelToolDefinition(ctx, { allowSuspendedTombstone: true }).execute(
        {
          session_id: b.sessionId,
          ...(b.workRoot ? { project_dir: b.workRoot } : {}),
          ...(input.force === true ? { force: true } : {}),
          ...(input.remove === true ? { remove: true } : {}),
        },
        opts.toolContext,
      )
      const p = JSON.parse(String(r?.content ?? "{}"))
      out = mapCancelPayload(handle, p)
      const terminalNow = p?.state === "tombstone"
      if (terminalNow) {
        buildTaskTracker.markTerminal(handle)
        if (stateRootForWrite) {
          const ok = updatePersistedTask(stateRootForWrite, handle, (cur) => ({
            ...cur,
            terminal: true,
            terminalAt: cur.terminalAt ?? new Date().toISOString(),
            phase: "finished",
            updatedAt: new Date().toISOString(),
          }))
          if (!ok) out = { ...out, persistenceDegraded: true }
        }
      }
    }
  } catch (e: any) {
    out = { action, result: "unknown", message: userFacingReason(e?.message ?? e) }
  }

  if (scopeKey) controlIdempotencyStore.set(scopeKey, out)
  return out
}

/**
 * 旧 `suspend` 载荷 → D3 控制结果。
 *
 * ⚠ **不得把「动作没做」映射成 `succeeded`**（critic BLOCKER）：
 *   `succeeded` 在 D3 里意味着「成功停机并释放」⇒ 只在**确实暂停了**（`suspended === true`）
 *   或**任务已是终态**（`state === "tombstone"` ⇒ 终态幂等）时才成立。
 *   - `idempotent === true` = 旧面「后端已被外部删除 + 本就不占槽」的**幂等 no-op**（**未暂停**）
 *     ⇒ `unknown`（不可判：后端已消失，暂停与否无从确认）。
 *   - `reason === "slot_already_released"` = 授权释放被拒（「未做处置」）⇒ `rejected`（授权类）。
 */
function mapSuspendPayload(handle: string, p: any): ControlBuildTaskResult {
  void handle
  if (!p || typeof p !== "object") return { action: "suspend", result: "unknown" }
  if (p.suspended === true) return { action: "suspend", result: "succeeded" }
  // 终态幂等：已是墓碑 ⇒ 重复控制返回同结果（与首次终止一致）
  if (p.state === "tombstone") return { action: "suspend", result: "succeeded" }
  // 幂等 no-op（后端已被外部删除、本就不占槽）⇒ **未暂停** ⇒ 不可判
  if (p.idempotent === true) return { action: "suspend", result: "unknown", message: "backend_vanished" }
  // 授权释放被拒 ⇒ 未做处置 ⇒ 授权类拒绝
  if (p.reason === "slot_already_released") return { action: "suspend", result: "rejected", message: "suspend_not_allowed" }
  if (p.foreign_instance === true) return { action: "suspend", result: "unknown" }
  if (p.reason === "slot_state_changed" || p.reason === "slot_reclaimed" || p.reason === "slot_entry_gone") {
    return { action: "suspend", result: "rejected", message: "suspend_not_allowed" }
  }
  if (typeof p.stop_judge === "string") return { action: "suspend", result: "rejected", message: "stop_evidence_insufficient" }
  if (p.suspended === false) return { action: "suspend", result: "rejected", message: "suspend_rejected" }
  return { action: "suspend", result: "unknown" }
}

/**
 * 旧 `cancel` 载荷 → D3 控制结果。
 *
 * ⚠ **不得把「没终止」映射成 `succeeded`**（critic BLOCKER）：
 *   `succeeded` 意味着「已终止并让出工作目录」⇒ 只有 `state === "tombstone"`（真终态）才成立。
 *   旧面的 `idempotent === true`（状态已 idle / suspended ⇒ **未终止、未墓碑**）与
 *   `reason === "slot_already_released"`（授权释放被拒 ⇒ **未做处置**）都**没有**终止任务
 *   ⇒ 映射为 `rejected`（动作未执行），并**如实**说明「未终止」。
 *   ⚠ 副作用（须 architect 裁定，见 readiness §4.1 G-4）：**被暂停的任务无法被真正终止**
 *   （墓碑只由 `active`/`dispatching` 的授权释放产生）⇒ D12「suspended 可 cancel 终止」在
 *   现行单写者语义下**不成立** ⇒ 只能如实报 `rejected`，不得假装成功。
 */
function mapCancelPayload(handle: string, p: any): ControlBuildTaskResult {
  void handle
  if (!p || typeof p !== "object") return { action: "cancel", result: "unknown" }
  const authDenied =
    p.reason === "slot_reclaimed" ||
    p.reason === "slot_state_changed" ||
    p.reason === "slot_entry_gone" ||
    p.reason === "cross_owner_kind"
  // 成功/终态 = state === "tombstone"（`interrupted` 只是 interrupt 返回值，不代表已停机）
  if (p.state === "tombstone") {
    if (p.forced === true) {
      return {
        action: "cancel",
        result: "succeeded",
        envelopeVerification: "unknown",
        riskText: "槽位已释放但未确认停机（该后端可能仍在写这个工作树）",
      }
    }
    return { action: "cancel", result: "succeeded" }
  }
  // 幂等 no-op（idle / suspended ⇒ **未终止、未墓碑**）或授权释放被拒（**未做处置**）
  // ⇒ 都不是「终止成功」⇒ `rejected`（动作未执行；终态 latch 不闭合 ⇒ 状态面仍如实呈现 suspended）
  if (p.idempotent === true || p.reason === "slot_already_released") {
    return { action: "cancel", result: "rejected", message: "cancel_not_terminated" }
  }
  if (authDenied) return { action: "cancel", result: "rejected", message: "cancel_not_allowed" }
  if (p.forced_available === true) {
    return { action: "cancel", result: "rejected", forcedAvailable: true, message: "stop_evidence_insufficient" }
  }
  if (p.foreign_instance === true) return { action: "cancel", result: "unknown" }
  if (typeof p.stop_judge === "string" || typeof p.reason === "string") {
    return { action: "cancel", result: "rejected", message: "cancel_rejected" }
  }
  return { action: "cancel", result: "unknown" }
}

// ───────────────────── D12 front 工具面（D3 形状 · 当前注册面） ─────────────────────

/**
 * D12 front 工具面：`dispatch` / `sessions` / `suspend` / `cancel` 的 **D3 协议形状**实现。
 *
 * ✅ **当前注册面**（切面已生效，2026-12-27）：`plugins/delegate.ts` 注册的即本段四个实现
 *   （工具名仍是 5 个不变）；本段被 `tests/front-d3-tool-surface.test.ts` 逐项钉住（正/负向）。
 *
 * 真源：`docs/adr/ADR-build-side-orchestration.md` D12（前置1 用户级输入编译 + 工具面口径）；
 *       命名权威：`docs/front-user-interface-contract.md`（D3 submit/status/control 枚举）。
 *
 * 与旧形状的分工（**两段并存，不删旧路径**）：
 * - **本段（D3 形状）** = 当前注册面（用户级载荷 ↔ `task_handle`）；内部机制面复用旧实现的
 *   单写者准入 / 槽位 / 停机证据 / ledger 语义（**不变**）。
 * - **旧形状实现**（上方 `dispatchToolDefinition` 等）= 回滚路径（行为逐字不变，仍被 adapter 内部调用）。
 *
 * 不变式（实现必须守）：
 * 1. **公开身份只有 `task_handle`**（opaque）⇒ 输出不得出现 `session_id` / `run_id` / `role_class` /
 *    `pipeline_check` / 旧 reason 码（`slot_already_released` / `wait_no_op` / `cancel_pending` 等）。
 * 2. **post-submit 未知不得 `rejected`**（D12 工具面）⇒ 已占槽 / 投递未知 ⇒ `accepted` + handle。
 * 3. **控制结果只在契约枚举内**（`accepted|succeeded|rejected|unsupported|unknown`）；证据不足 ⇒ `rejected`，
 *    不可判 ⇒ `unknown`；**终态后重复控制幂等**（D3）。
 * 4. **fail-closed**：形状校验不过 ⇒ 降级为契约内的保守值（`unknown` / `rejected`），不崩、不外泄。
 */

/** D3 submit 结果的形状校验（fail-closed：不过 ⇒ `rejected`，不返回半合法对象）。 */
function submitShapeOrRejected(raw: unknown): { result: "accepted"; task_handle: string } | { result: "rejected"; reason: string } {
  const v = validateSubmitResult(raw)
  if (v.ok) return raw as { result: "accepted"; task_handle: string }
  return { result: "rejected", reason: "submit_failed" }
}

/** D3 状态项的形状校验（fail-closed：状态枚举非法 ⇒ `unknown`）。 */
function statusShapeOrUnknown(item: any): any {
  const v = validateStatus(item)
  if (v.ok) return item
  return { ...item, state: "unknown" }
}

/**
 * D3 控制结果的形状校验（fail-closed：枚举非法 ⇒ `unknown`；**键集闭集投影**）。
 *
 * ⚠ 控制出参面只允许契约白名单键（`action` / `result` + 可选 `message` / `forcedAvailable` /
 *   `riskText` / `envelopeVerification` / `persistenceDegraded`）；**多余键一律丢弃** ⇒
 *   内部字段或注入字段不得经控制结果原样外泄（`validateControlResult` 只查枚举，不负责键集）。
 */
export function controlShapeOrUnknown(raw: any, action: "suspend" | "cancel"): any {
  const v = validateControlResult(raw)
  if (!v.ok) return { action, result: "unknown" }
  const out: Record<string, unknown> = { action: raw.action, result: raw.result }
  if (typeof raw.message === "string") out.message = raw.message
  if (typeof raw.forcedAvailable === "boolean") out.forcedAvailable = raw.forcedAvailable
  if (typeof raw.riskText === "string") out.riskText = raw.riskText
  if (raw.envelopeVerification === "unknown") out.envelopeVerification = "unknown"
  if (raw.persistenceDegraded === true) out.persistenceDegraded = true
  return out
}

export function dispatchD3ToolDefinition(ctx: any): any {
  const input: any = {
    type: "object",
    properties: {
      project_dir: { type: "string", description: "工程根目录的绝对路径" },
      task: { type: "string", description: "给工程 session 的任务原话" },
      goal: { type: "string", description: "一句话目标" },
      acceptance: { type: "string", description: "可判定的验收判据" },
      idempotency_key: {
        type: "string",
        description:
          "幂等键（1–128 字符、非空白、不含空白/控制字符）：同一键重复提交返回首次结果；" +
          "同一键不同内容 ⇒ 冲突拒绝；缺省**不承诺**去重。",
      },
      grants: {
        type: "array",
        description:
          "用户预批的工具权限（**须先经用户确认取得**；不得由后端文本或结果信封派生）。",
      },
      remove: {
        type: "boolean",
        description:
          "完成后是否删除工程 session（**须用户确认**）。" +
          "⚠ **异步派发面不代为删除**（派发即返回，没有「完成」钩子）—— 需清理请用终止动作（可带 remove）。",
      },
    },
    required: ["project_dir", "task", "goal", "acceptance"],
    additionalProperties: false,
  }
  const requiredNames = input.required as string[]
  const optionalNames = Object.keys(input.properties).filter((k) => !requiredNames.includes(k))

  return {
    name: TOOL_DISPATCH,
    description:
      "把一个工程任务**异步**派发出去并**立即返回**（不等待任务完成）。" +
      `必填：${requiredNames.join("、")}。` +
      `选填：${optionalNames.join("、")}。` +
      "返回：受理结果 + 一个不透明的任务标识（受理时给出标识；被拒时给出用户级原因，不排队）。" +
      "只接受用户级载荷；构建侧内部编排参数由适配器派生，**不接受传入**。" +
      "**受理 ≠ 任务完成**：用同一标识查状态。",
    input,
    options: { permission: ACTION_DISPATCH, codemode: false },
    async execute(input: any, toolContext: any) {
      try {
        const r = await submitBuildTask(ctx, input ?? {}, { toolContext })
        return { content: JSON.stringify(submitShapeOrRejected(r), null, 2) }
      } catch (e: any) {
        return { content: JSON.stringify({ result: "rejected", reason: userFacingReason(e?.message ?? e) }, null, 2) }
      }
    },
  }
}

export function sessionsD3ToolDefinition(ctx: any): any {
  const input: any = {
    type: "object",
    properties: {
      task_handle: {
        type: "string",
        description: "要查询的任务标识（缺省 = 本会话名下全部任务的清单）。",
      },
    },
    additionalProperties: false,
  }

  return {
    name: TOOL_SESSIONS,
    description:
      "**只读**查询任务状态（不投递任何指令、不影响正在跑的任务）。" +
      "缺省列出本会话名下的全部任务；给出任务标识则只查该任务。" +
      "返回：每项含任务标识、状态、观测时刻与一句话摘要；" +
      "状态取值：受理中 / 执行中 / 已暂停 / 已终止 / 未知。",
    input,
    options: { permission: ACTION_SESSIONS, codemode: false },
    async execute(input: any, toolContext: any) {
      try {
        const r = await queryBuildTasks(ctx, { task_handle: input?.task_handle }, { toolContext })
        // ⚠ 非对象项（不可达：数据源只产对象）⇒ **丢弃**（不产出无 `task_handle` 的幽灵条目）
        const tasks = (r.tasks ?? [])
          .filter((t: any) => t && typeof t === "object")
          .map(statusShapeOrUnknown)
        return { content: JSON.stringify({ tasks }, null, 2) }
      } catch (e: any) {
        const handle = typeof input?.task_handle === "string" ? input.task_handle : ""
        return {
          content: JSON.stringify(
            { tasks: handle ? [{ task_handle: handle, state: "unknown", observed_at: new Date().toISOString(), summary: "" }] : [] },
            null,
            2,
          ),
        }
      }
    },
  }
}

export function suspendD3ToolDefinition(ctx: any): any {
  const input: any = {
    type: "object",
    properties: {
      task_handle: { type: "string", description: "要暂停的任务标识。" },
      idempotency_key: {
        type: "string",
        description: "幂等键（1–128 字符、非空白、不含空白/控制字符）；缺省**不承诺**去重。",
      },
    },
    required: ["task_handle"],
    additionalProperties: false,
  }

  return {
    name: TOOL_SUSPEND,
    description:
      "**暂停**一个正在跑的任务：中断它、让出工作目录的使用权，但**保留上下文**。" +
      "与终止的区别：终止是不可恢复的终态；暂停后仍可观察。" +
      "⚠ **异步面不含恢复入口**（本面无法把已暂停的任务恢复成运行态）。" +
      "返回：动作 + 结果（成功 / 被拒 / 未知等契约枚举）；" +
      "**停机证据不足时不会假装成功**（返回被拒或未知，并说明原因）。",
    input,
    options: { permission: ACTION_SUSPEND, codemode: false },
    async execute(input: any, toolContext: any) {
      try {
        const r = await controlBuildTask(
          ctx,
          { action: "suspend", task_handle: input?.task_handle, idempotency_key: input?.idempotency_key },
          { toolContext },
        )
        return { content: JSON.stringify(controlShapeOrUnknown(r, "suspend"), null, 2) }
      } catch (e: any) {
        return { content: JSON.stringify({ action: "suspend", result: "unknown", message: userFacingReason(e?.message ?? e) }, null, 2) }
      }
    },
  }
}

export function cancelD3ToolDefinition(ctx: any): any {
  const input: any = {
    type: "object",
    properties: {
      task_handle: { type: "string", description: "要终止的任务标识。" },
      idempotency_key: {
        type: "string",
        description: "幂等键（1–128 字符、非空白、不含空白/控制字符）；缺省**不承诺**去重。",
      },
      force: {
        type: "boolean",
        description:
          "**危险**：跳过「已停机」的证据门控，直接释放工作目录（授权门控仍然生效）。" +
          "仅在停机证据不足、且你已向用户说明「该后端可能仍在写这个工作树」时使用。缺省 false。",
      },
      remove: {
        type: "boolean",
        description: "是否同时删除该工程 session（缺省 false，保留以便审计）。",
      },
    },
    required: ["task_handle"],
    additionalProperties: false,
  }

  return {
    name: TOOL_CANCEL,
    description:
      "**终止**一个正在跑的任务：中断它、确认它真的停了、让出工作目录的使用权，并标为终态" +
      "（**不可恢复**，再派必须新建）。" +
      "⚠️ 只有在确认已停机之后才会让出工作目录：若停机证据不足（该后端**可能还在写**这个工作树），" +
      "本次终止会被**拒绝**；此时可显式加 force 强制放行（**该后端可能仍在写这个工作树**）。" +
      "⚠ 对**已暂停**的任务终止同样是真终止：**不可再续接**。",
    input,
    options: { permission: ACTION_CANCEL, codemode: false },
    async execute(input: any, toolContext: any) {
      try {
        const r = await controlBuildTask(
          ctx,
          {
            action: "cancel",
            task_handle: input?.task_handle,
            idempotency_key: input?.idempotency_key,
            force: input?.force,
            remove: input?.remove,
          },
          { toolContext },
        )
        return { content: JSON.stringify(controlShapeOrUnknown(r, "cancel"), null, 2) }
      } catch (e: any) {
        return { content: JSON.stringify({ action: "cancel", result: "unknown", message: userFacingReason(e?.message ?? e) }, null, 2) }
      }
    },
  }
}

// ── `delegate` = submit+wait 的 D2 信封映射（D12 K9 · 机制面能力） ──

export interface SubmitAndWaitBuildTaskOptions {
  toolContext?: any
  overrides?: CompileOverrides
  /** 等待终态的最长时长（毫秒）；缺省 = `delegateWaitTimeoutMs()`。 */
  waitTimeoutMs?: number
  /** 轮询间隔（毫秒）；缺省 = `DEFAULT_DELEGATE_POLL_INTERVAL_MS`。 */
  pollIntervalMs?: number
}

export type SubmitAndWaitBuildTaskResult =
  | { result: "rejected"; reason: string }
  | { result: "accepted"; task_handle: string; envelope: Record<string, unknown> }

/** 等待终态的默认上限（`delegate` = submit+wait 的等待窗）。 */
export const DEFAULT_DELEGATE_WAIT_TIMEOUT_MS = 120_000
/** 轮询间隔（状态面只读 ⇒ 轮询观测）。 */
export const DEFAULT_DELEGATE_POLL_INTERVAL_MS = 500

/** 运行时取值（测试可用 `RDDF_DELEGATE_WAIT_TIMEOUT_MS` 缩短）。 */
export function delegateWaitTimeoutMs(): number {
  const v = Number(process.env.RDDF_DELEGATE_WAIT_TIMEOUT_MS)
  return Number.isFinite(v) && v > 0 ? v : DEFAULT_DELEGATE_WAIT_TIMEOUT_MS
}

/**
 * `delegate` = submit+wait 的 D2 信封映射（D12 K9 / D13.2）。
 *
 * - submit 被拒 ⇒ `{result:"rejected", reason}`（**不**伪造 D2 信封；无 handle、不排队）。
 * - submit 受理 ⇒ 等待「本轮执行落定」（宿主会话判活 + 本轮终态）或 D3 终态或超时 ⇒ D2 信封
 *   （`schema_version=3`；`delivery_evidence` 非 `null`，子字段按契约 §1.3）。
 * - 三分支（D13.2）：落定且窗口内有交付证据 ⇒ `terminal=true`（无宿主证据提供方 ⇒
 *   `backend_self_report` + `partial`/`unverified`，不得升级 `verified`）；落定但无可归因交付 ⇒
 *   `partial`/`unverified` + `no_work_evidence=true`；仍在跑 / 超时 ⇒ `verification=unknown`
 *   + `still_running=true` + `no_work_evidence=false`，`terminal=false` 且顶层 `task_handle` 保留。
 */
export async function submitAndWaitBuildTask(
  ctx: any,
  userInput: UserSubmitInput,
  opts: SubmitAndWaitBuildTaskOptions = {},
): Promise<SubmitAndWaitBuildTaskResult> {
  const compiledForScope = compileUserSubmit(userInput ?? {}, opts.overrides ?? {})
  const scope = compiledForScope.ok ? compiledForScope.compiled.scope : ["."]

  const submitted = await submitBuildTask(ctx, userInput, {
    toolContext: opts.toolContext,
    ...(opts.overrides ? { overrides: opts.overrides } : {}),
  })
  if (submitted.result === "rejected") return { result: "rejected", reason: submitted.reason }
  const handle = submitted.task_handle

  const timeoutMs = opts.waitTimeoutMs ?? delegateWaitTimeoutMs()
  const pollMs = Math.max(50, opts.pollIntervalMs ?? DEFAULT_DELEGATE_POLL_INTERVAL_MS)
  const deadline = Date.now() + timeoutMs
  const baseline = deliveryBaselines.get(handle)

  let state: TaskState = "unknown"
  let terminalByState = false
  let settled = false
  let hostOutcome: string | null = null
  let lastMessages: any[] = []
  let sessionID = baseline?.sessionId ?? ""
  let workRoot = baseline?.workRoot ?? ""

  for (;;) {
    let items: Array<{ task_handle: string; state: TaskState }> = []
    try {
      const q = await queryBuildTasks(ctx, { task_handle: handle }, { toolContext: opts.toolContext })
      items = q.tasks ?? []
    } catch {
      items = []
    }
    if (items.length === 0) break // 状态面不可解析 ⇒ 不可判（不无限等）
    state = items.find((t) => t.task_handle === handle)?.state ?? "unknown"
    if (state === "terminal") {
      terminalByState = true
      break
    }

    // 完成判据（D13.2）：**不得以 D3 `state === "terminal"` 为唯一依据**（该态对正常完成不可达）⇒
    // 等待「本轮执行落定」：宿主会话判活为假 + 本轮有新活动 + 宿主结论有效。
    const binding = buildTaskTracker.lookup(handle)?.binding
    if (binding?.sessionId) {
      sessionID = binding.sessionId
      if (!workRoot && binding.workRoot) workRoot = binding.workRoot
      try {
        const info = await ctx.session.get({ sessionID })
        const messages = await ctx.session.context({ sessionID })
        lastMessages = Array.isArray(messages) ? messages : []
        const running = stillRunningObservation(info, lastMessages)
        const ho = (info as any)?.outcome
        hostOutcome = typeof ho === "string" ? ho : null
        const newActivity = baseline
          ? lastMessageID(lastMessages) !== baseline.messageBaselineId ||
            lastMessages.length !== baseline.messageBaselineCount
          : true
        if (!running && newActivity && hostOutcome !== null && hostOutcome !== "unknown") {
          settled = true
          break
        }
      } catch {
        /* 观测失败 ⇒ 继续轮询（到超时按未落定处理） */
      }
    }

    if (Date.now() >= deadline) break
    await new Promise<void>((resolve) => setTimeout(resolve, pollMs))
  }

  const observedAt = new Date().toISOString()
  const stillRunning = !settled && !terminalByState
  const roundMessages = baseline ? sliceRoundMessages(lastMessages, baseline.messageBaselineId) : lastMessages
  const deliveryEvidence = assembleDeliveryEvidence({
    ...(baseline ? { baseline } : {}),
    sessionID,
    workRoot,
    scope,
    stillRunning,
    hostOutcome,
    roundMessages,
    terminalOnly: terminalByState,
  })

  let outcome: LegacyOutcome
  let terminal: boolean
  if (settled && hostOutcome === "failed") {
    outcome = "failed"
    terminal = true
  } else if (settled) {
    // 无宿主证据提供方 ⇒ **不得**升级 `verified`（`completed` 须 `verified`）⇒ 一律降级 `unverified`。
    outcome = "unverified"
    terminal = true
  } else if (terminalByState) {
    // D6 中断/终止映射：cancel / force / tombstone ⇒ terminal=true + failed/unknown（不得 partial）
    outcome = "failed"
    terminal = true
  } else {
    outcome = "unknown"
    terminal = false
  }

  const summary = !terminal
    ? state === "unknown"
      ? "等待超时或状态不可判：任务未确认落定（不伪装完成）。"
      : "任务尚未落定（等待超时）：不伪装完成。"
    : settled && hostOutcome === "failed"
      ? "本轮已落定，宿主报失败（verification=unknown）。"
      : settled && deliveryEvidence.no_work_evidence
        ? "本轮已落定但无可归因交付（不得当完成，不得断言没有产出）；请告知重试还是换做法。"
        : settled
          ? "本轮已落定且有窗口内交付证据；无宿主证据提供方 ⇒ verification=unverified（不宣称已完成）；请告知重试还是换做法。"
          : "任务已被终止（终态）：按 D6 映射 failed / verification=unknown；状态面不携带交付证据与终止成因 ⇒ 不据此宣称完成，也不断言没有产出。"

  const built = buildEnvelopeFromLegacyOutcome({
    outcome,
    summary,
    observedAt,
    terminal,
    deliveryEvidence,
  })
  if (!built.ok) {
    // fail-closed：信封形状不合法 ⇒ 不返回半合法信封（构造等价的最小合法信封并标 unknown）
    return {
      result: "accepted",
      task_handle: handle,
      envelope: {
        schema_version: SCHEMA_VERSION,
        user_outcome: "partial",
        terminal: false,
        summary,
        decisions: [],
        open_questions: [],
        risks: [],
        needs_user_decision: [],
        verification: "unknown",
        provenance: "backend_self_report",
        observed_at: observedAt,
        delivery_evidence: deliveryEvidence,
      },
    }
  }
  return { result: "accepted", task_handle: handle, envelope: built.envelope }
}

// ── D13.2（G-1）交付证据：本轮基线（submit 捕获）+ 窗口归因（wait 段落定后切片）──

interface DeliveryWindowBaseline {
  sessionId: string
  workRoot: string
  stateRoot: string
  vcs: boolean
  baseHead: string | null
  statusBefore: string[]
  obsWatermark: number
  messageBaselineId: string
  messageBaselineCount: number
}

/** handle ↔ 本轮交付证据基线（仅内存；submit 受理时写入，wait 段消费）。 */
const deliveryBaselines = new Map<string, DeliveryWindowBaseline>()

/**
 * 组装 `envelope.delivery_evidence`（D13.2 字段类型表；未知 = `null`，不得伪造）。
 * - A/U 归因只在**本轮窗口**切片（`obsWatermark` + `statusBefore` 基线）⇒ 上一轮产物不回流
 * - 越界结论只认 `out_of_scope_files`；U（`changed_files_unattributed`）只报告
 * - `no_work_evidence` 仅在**已落定**且无可归因交付时为 true（在跑 ⇒ 不判定）
 */
function assembleDeliveryEvidence(args: {
  baseline?: DeliveryWindowBaseline
  sessionID: string
  workRoot: string
  scope: string[]
  stillRunning: boolean
  hostOutcome: string | null
  roundMessages: any[]
  /** 终止态观测（cancel/tombstone）而非落定轮次 ⇒ 不据此断言 `no_work_evidence`（不得断言没有产出）。 */
  terminalOnly?: boolean
}): DeliveryEvidence {
  const baseline = args.baseline
  const sessionID = baseline?.sessionId ?? args.sessionID
  const workRoot = baseline?.workRoot ?? args.workRoot
  const vcs = baseline?.vcs === true
  const baseHead = baseline?.baseHead ?? null
  const statusBefore = baseline?.statusBefore ?? []
  const obsWatermark = baseline?.obsWatermark ?? 0
  const rawAfterPaths = vcs && workRoot ? gitStatusPathsZ(workRoot) : []
  // ⚠ 编排自身在本轮窗口写下的状态记账（pair/role/ledger/task-handle…）**不得**被算作后端交付
  //   （同步路径靠「基线快照晚于登记」天然排除；异步路径基线在登记之前 ⇒ 这里按状态目录剔除）。
  const ownStateInWorkRoot =
    vcs && workRoot && baseline?.stateRoot && path.resolve(baseline.stateRoot) === path.resolve(workRoot)
  const afterPaths = ownStateInWorkRoot
    ? rawAfterPaths.filter((p) => {
        const n = p.replace(/\\/g, "/").replace(/^\.\//, "")
        return !(n === ".rddf/state" || n.startsWith(".rddf/state/"))
      })
    : rawAfterPaths
  const observations = vcs && workRoot ? readObservations(workRoot, obsWatermark) : []
  const attribution = attributeChanges({
    sessionID,
    beforePaths: statusBefore,
    afterPaths,
    observed: observations,
    treeDiffPaths: vcs && workRoot ? gitTreeDiffPaths(workRoot, baseHead) : [],
  })
  const changed = attribution.attributable
  const scopeAbs = args.scope.map((s) => {
    const t = s.replace(/^\.\//, "").replace(/\/+$/, "")
    return path.isAbsolute(t) ? path.resolve(t) : path.resolve(workRoot, t)
  })
  const outOfScope = changed.filter((file) => {
    const absolute = path.resolve(workRoot, file)
    return !scopeAbs.some((prefix) => absolute === prefix || absolute.startsWith(prefix + path.sep))
  })
  const evidenceBasis: DeliveryEvidence["evidence_basis"] = !vcs ? "no_repo" : baseHead === null ? "no_head" : "head"
  const evidenceBase = evidenceBasis === "head" ? baseHead : null
  const evidenceHead = evidenceBasis === "head" ? (gitHeadSha(workRoot) ?? baseHead) : null
  const delivery = summarizeDelivery(args.roundMessages, changed)
  return {
    changed_files: changed,
    out_of_scope_files: outOfScope,
    changed_files_unattributed: attribution.unattributable,
    evidence_base: evidenceBase,
    evidence_head: evidenceHead,
    evidence_basis: evidenceBasis,
    scope_check: vcs ? "ok" : "unavailable",
    host_outcome: args.hostOutcome,
    no_work_evidence: !args.stillRunning && args.terminalOnly !== true && changed.length === 0,
    still_running: args.stillRunning,
    artifacts: changed.length,
    write_tool_calls: delivery.write_tool_calls,
    model_switched: delivery.model_switched > 0,
    final_is_role_opening: delivery.final_is_role_opening,
  }
}

// ───────────────────────────── B-2 管线运行时（ADR-front-pipeline-orchestration D1.6） ─────────────────────────────
//
// adapter 内部 runner：submit 受理后立即返回 accepted + task_handle，runner 在后台逐节点串行调同步
// `delegate` 内核推进；内存计划按 (frontSessionId, task_handle) 隔离；计划不落盘。coordinator 实体
// `S0` 以 idle 登记（不占槽）；内部子节点 `front_session_id` 指向 S0；控制路由到当前活动子执行体。

export interface PipelineFinalResult {
  status: PipelineRunStatus
  /** 载体 B（Phase A 同步 delegate 旧 outcome）经映射白名单得出 */
  outcome: LegacyOutcome
  /** 用户级文案（白名单；不含内部标识） */
  summary: string
  executed: string[]
}

interface PipelineRuntime {
  handle: string
  frontSessionId: string
  coordinatorSessionId: string
  stateRoot: string
  workRoot: string
  runRoot: string
  plan: ValidatedPipelineNode[]
  grants?: unknown
  constraints: string
  running: boolean
  terminal: boolean
  stopRequested: boolean
  activeChildSessionId?: string
  result?: PipelineFinalResult
  done: Promise<void>
  resolveDone: () => void
}

/** 内存计划（按 handle 索引 + owner frontSessionId 隔离；不落盘）。 */
const pipelineRuntimes = new Map<string, PipelineRuntime>()

/** 测试 seam：节点间钩子（模拟「节点间隙」窗口，供控制路由用例使用；生产不设置）。 */
let pipelineBeforeNodeHook: ((nodeId: string) => Promise<void> | void) | undefined

export function __setPipelineBeforeNodeHookForTest(fn: ((nodeId: string) => Promise<void> | void) | undefined): void {
  pipelineBeforeNodeHook = fn
}

export const __pipelineRuntimeForTest = {
  get: (handle: string) => pipelineRuntimes.get(handle),
  drop: (handle: string) => pipelineRuntimes.delete(handle),
}

/** 管线 handle 的 D3 状态摘要（否则返回 null 交回既有映射）。计划丢失/换会话 ⇒ 保守 unknown。 */
function summarizePipelineGeneration(g: TaskGeneration, observedAt: string): BuildTaskSummary | null {
  const b = g.binding
  let entry: any = null
  if (b) {
    try {
      entry = lookupPair(b.stateRoot ?? b.workRoot ?? "", b.sessionId, b.workRoot)
    } catch {
      entry = null
    }
  }
  const rt = pipelineRuntimes.get(g.handle)
  const isPipeline = entry?.pipeline_coordinator === true || (rt !== undefined && rt.frontSessionId === g.frontSessionId)
  if (!isPipeline) return null
  const intent = entry?.goal_key?.intent
  const summary = typeof intent === "string" ? intent : ""
  if (g.terminal) return { task_handle: g.handle, state: "terminal", observed_at: observedAt, summary }
  if (rt && rt.frontSessionId === g.frontSessionId) {
    return { task_handle: g.handle, state: rt.running ? "running" : "accepted", observed_at: observedAt, summary }
  }
  // 计划丢失 / 跨会话 / 进程重启 ⇒ 活性不可判 ⇒ 保守 unknown（不得报假 terminal / 假成功）
  return { task_handle: g.handle, state: "unknown", observed_at: observedAt, summary }
}

function isPipelineHandleForControl(handle: string, binding: any, stateRoot: string): boolean {
  if (pipelineRuntimes.has(handle)) return true
  if (!binding) return false
  try {
    const entry = lookupPair(stateRoot, binding.sessionId, binding.workRoot)
    return entry?.pipeline_coordinator === true
  } catch {
    return false
  }
}

/** 当前活动子执行体（pair 中 front_session_id === 协调实体 S0 且占槽的子节点）。 */
function findPipelineActiveChildSession(stateRoot: string, coordinatorSessionId: string): string | undefined {
  try {
    const pairs = readPairs(stateRoot)
    for (const [sid, entry] of Object.entries(pairs)) {
      if (!entry || typeof entry !== "object") continue
      if ((entry as any).front_session_id !== coordinatorSessionId) continue
      const st = (entry as any).state
      if (st === "dispatching" || st === "active") return sid
    }
  } catch {
    /* 读不到 ⇒ 无可判活动子节点 */
  }
  return undefined
}

function readPipelineConsumedUpstreams(runRoot: string, nodeId: string): string[] | null {
  try {
    const p = path.join(runRoot, nodeId, "RESULT.md")
    if (!existsSync(p)) return null
    const parsed = parsePipelineResult(readFileSync(p, "utf8"))
    return parsed.inputs.map((i) => i.nodeId)
  } catch {
    return null
  }
}

function readPipelineResultSha(runRoot: string, nodeId: string): string | undefined {
  try {
    const p = path.join(runRoot, nodeId, "RESULT.md")
    if (!existsSync(p)) return undefined
    return createHash("sha256").update(readFileSync(p)).digest("hex")
  } catch {
    return undefined
  }
}

function pickBlockingCode(report: any): string | undefined {
  const findings = Array.isArray(report?.findings) ? report.findings : []
  const f = findings.find((x: any) => x?.severity === "current blocking")
  return typeof f?.code === "string" ? f.code : undefined
}

function mapPipelineFinalResult(
  rt: PipelineRuntime,
  res: PipelineRunResult,
  lastOutcome: string | undefined,
  lastGateReport: any,
): PipelineFinalResult {
  if (res.status === "completed") {
    const audit = pipelineAuditRun(rt.runRoot, {
      ledger: readLedgerForStateRoot(rt.stateRoot),
      planNodeIds: rt.plan.map((n) => n.nodeId),
    })
    if (audit.gate === "clear") {
      // 全计划成功：透传已由 ledger 核验为 succeeded 的末节点 legacy outcome（不升 verified）
      return {
        status: "completed",
        outcome: lastOutcome === "succeeded" ? "succeeded" : "unverified",
        summary: "管线各节点已依次完成。",
        executed: res.executed,
      }
    }
    const verdict = res.executed.length === 0 ? "current_blocking_no_artifact" : "current_blocking"
    return {
      status: "blocked",
      outcome: (mapVerdictToUser(verdict, "sync_outcome").value as LegacyOutcome) ?? "failed",
      summary: userTextForFinding(pickBlockingCode(audit) ?? "upstream_not_consumable"),
      executed: res.executed,
    }
  }
  if (res.status === "stopped") {
    return { status: "stopped", outcome: "failed", summary: "任务已被终止（终态）。", executed: res.executed }
  }
  const verdict = res.executed.length === 0 ? "current_blocking_no_artifact" : "current_blocking"
  const outcome = (mapVerdictToUser(verdict, "sync_outcome").value as LegacyOutcome) ?? "failed"
  const code = pickBlockingCode(lastGateReport)
  const summary = code ? userTextForFinding(code) : "任务未完成：执行中断。"
  return { status: res.status, outcome, summary, executed: res.executed }
}

function finalizePipelineRuntime(rt: PipelineRuntime, result: PipelineFinalResult): void {
  rt.running = false
  rt.terminal = true
  rt.activeChildSessionId = undefined
  rt.result = result
  try {
    buildTaskTracker.markTerminal(rt.handle)
  } catch {
    /* 内存 latch 已设（tracker 缺条目亦不致命） */
  }
  try {
    updatePersistedTask(rt.stateRoot, rt.handle, (cur) => ({
      ...cur,
      terminal: true,
      terminalAt: cur.terminalAt ?? new Date().toISOString(),
      phase: "finished",
      updatedAt: new Date().toISOString(),
    }))
  } catch {
    /* 持久化失败不阻断终态收口 */
  }
  rt.resolveDone()
}

async function runPipelineBackground(ctx: any, rt: PipelineRuntime): Promise<void> {
  let lastOutcome: string | undefined
  let lastGateReport: any
  try {
    const res = await runPipelineCore(
      {
        runRoot: rt.runRoot,
        dispatchNode: async ({ nodeId, brief }) => {
          if (pipelineBeforeNodeHook) await pipelineBeforeNodeHook(nodeId)
          if (rt.stopRequested || rt.terminal) return { outcome: "stopped" }
          const input = {
            project_dir: rt.workRoot,
            agent: "build",
            task: brief.task,
            goal: brief.goal,
            scope: brief.scope,
            acceptance: brief.acceptance,
            constraints: rt.constraints,
            ...(rt.grants !== undefined ? { grants: rt.grants } : {}),
            role_class: "builder",
            remove: false,
          }
          let out: any = null
          try {
            const r = await delegateToolDefinition(ctx).execute(input, { sessionID: rt.coordinatorSessionId })
            out = JSON.parse(String(r?.content ?? "{}"))
          } catch {
            out = null
          }
          rt.activeChildSessionId = undefined
          const outcome = typeof out?.outcome === "string" ? out.outcome : "unknown"
          lastOutcome = outcome
          return { outcome }
        },
        checkJoin: (upstreamIds) => {
          const report = pipelineCheckJoin(rt.runRoot, upstreamIds, {
            ledger: readLedgerForStateRoot(rt.stateRoot),
            planNodeIds: rt.plan.map((n) => n.nodeId),
          })
          lastGateReport = report
          return { gate: report.gate, blocking: report.blocking, unobserved: report.unobserved }
        },
        readConsumedUpstreams: (nodeId) => readPipelineConsumedUpstreams(rt.runRoot, nodeId),
        resultSha256Of: (nodeId) => readPipelineResultSha(rt.runRoot, nodeId),
        isStopped: () => rt.stopRequested || rt.terminal,
      },
      rt.plan,
    )
    finalizePipelineRuntime(rt, mapPipelineFinalResult(rt, res, lastOutcome, lastGateReport))
  } catch {
    finalizePipelineRuntime(rt, {
      status: "blocked",
      outcome: "failed",
      summary: "任务未完成：执行过程中出现异常。",
      executed: [],
    })
  }
}

/** 等待管线完成（内部完成通道；不进 JSON / 不进 sessions）。计划已丢失 ⇒ undefined。 */
export async function waitPipelineCompletion(
  handle: string,
  opts: { timeoutMs?: number } = {},
): Promise<PipelineFinalResult | undefined> {
  const rt = pipelineRuntimes.get(handle)
  if (!rt) return undefined
  if (!rt.terminal) {
    const timeoutMs = opts.timeoutMs ?? 600_000
    await Promise.race([rt.done, new Promise<void>((res) => setTimeout(res, timeoutMs))])
  }
  return rt.result
}

async function controlPipelineTask(
  ctx: any,
  handle: string,
  action: "suspend" | "cancel",
  input: ControlBuildTaskInput,
  opts: { toolContext?: any },
  info: { binding: any; stateRoot: string },
): Promise<ControlBuildTaskResult> {
  const rt = pipelineRuntimes.get(handle)
  const activeChild =
    rt?.activeChildSessionId ?? findPipelineActiveChildSession(info.stateRoot, info.binding.sessionId)
  if (!activeChild) {
    // 节点间隙：先置「停止后续派发」标志，再收尾（没有活动子节点可放任继续写）
    if (rt) {
      rt.stopRequested = true
      finalizePipelineRuntime(rt, {
        status: "stopped",
        outcome: "failed",
        summary: "任务已被终止（终态）。",
        executed: [],
      })
      return { action, result: "succeeded", message: "task_already_terminal" }
    }
    // 计划丢失 / 活性不可判 ⇒ unknown（不得只停 idle 的 S0 即宣称已停）；
    // 但若持久 handle 仍在且无活动子执行体，则按「节点间隙/无活动子体」收口 persistent terminal，
    // 让同 frontSessionId 的新 submit 不被孤儿 handle 永久拒（重启对账收口）。
    try {
      const rec = readTaskHandleRecord(info.stateRoot, handle)
      if (rec && !rec.terminal && rec.sessionId.startsWith("ses_pipe_")) {
        markPersistedHandleTerminal(info.stateRoot, handle)
        return { action, result: "succeeded", message: "task_already_terminal" }
      }
    } catch {
      /* 读/写失败 ⇒ 维持 unknown */
    }
    return { action, result: "unknown", message: "task_handle_unknown" }
  }
  try {
    let out: ControlBuildTaskResult
    if (action === "suspend") {
      const r = await suspendToolDefinition(ctx).execute(
        { session_id: activeChild, ...(info.binding.workRoot ? { project_dir: info.binding.workRoot } : {}) },
        opts.toolContext,
      )
      const p = JSON.parse(String(r?.content ?? "{}"))
      out = mapSuspendPayload(handle, p)
    } else {
      const r = await cancelToolDefinition(ctx, { allowSuspendedTombstone: true }).execute(
        {
          session_id: activeChild,
          ...(info.binding.workRoot ? { project_dir: info.binding.workRoot } : {}),
          ...(input.force === true ? { force: true } : {}),
          ...(input.remove === true ? { remove: true } : {}),
        },
        opts.toolContext,
      )
      const p = JSON.parse(String(r?.content ?? "{}"))
      out = mapCancelPayload(handle, p)
      // 重启后孤儿 handle（内存 runtime 丢失）：子会话已被实际 interrupt（或 tombstone）
      // ⇒ 显式收口持久 terminal，否则 hasInFlightPipeline 永远判在飞 ⇒ 同 frontSessionId 永久拒新 submit。
      if (!rt && (out.result === "succeeded" || p?.interrupted === true || p?.state === "tombstone")) {
        markPersistedHandleTerminal(info.stateRoot, handle)
        if (out.result !== "succeeded") out = { action, result: "succeeded" }
      }
    }
    if (out.result === "succeeded" && rt) rt.stopRequested = true
    return out
  } catch (e: any) {
    return { action, result: "unknown", message: userFacingReason(e?.message ?? e) }
  }
}

function markPersistedHandleTerminal(stateRoot: string, handle: string): void {
  try {
    updatePersistedTask(stateRoot, handle, (cur) => ({
      ...cur,
      terminal: true,
      terminalAt: cur.terminalAt ?? new Date().toISOString(),
      phase: "finished",
      updatedAt: new Date().toISOString(),
    }))
  } catch {
    /* 持久化失败不阻断控制返回 */
  }
}

/**
 * 在飞旧 pipeline 判定（D1.6 重派前置）：
 *   - 内存 `pipelineRuntimes`：同 frontSessionId 且 `!terminal` ⇒ 在飞；
 *   - 进程重启/内存丢失后的保守口径：持久化 task-handle 中同 frontSessionId、非 terminal、
 *     且 coordinator sessionId 以 `ses_pipe_` 标记 ⇒ 在飞。
 */
function hasInFlightPipeline(frontSessionId: string, stateRoot: string): boolean {
  for (const rt of pipelineRuntimes.values()) {
    if (rt.frontSessionId === frontSessionId && !rt.terminal) return true
  }
  let dir: string
  try {
    dir = taskHandlesDir(stateRoot)
    if (!existsSync(dir)) return false
    const files = readdirSync(dir)
    for (const f of files) {
      if (!f.endsWith(".json")) continue
      const handle = f.slice(0, -5)
      if (!isOpaqueTaskHandle(handle)) continue
      // ⚠ **严格读（不吞错）**：持久 handle 读不出 / 校验不过 ⇒ 无法确认终态与归属
      //   ⇒ 按在飞处理（fail-closed：拒新 submit，不得静默放行）。
      //   ⚠ 不可用 `readTaskHandleRecord`：它把读/解析/校验失败吞成 `undefined`
      //   ⇒ 会被当成「不是 handle」跳过 ⇒ 单条损坏记录即 fail-open（放行重派）。
      //   ⚠ 运维出路：损坏文件会**全局**挡住新 submit ⇒ 需人工核查并清理该
      //   `<stateRoot>/.rddf/state/task-handles/<handle>.json`（见回滚面评审留档）。
      let raw: unknown
      try {
        raw = JSON.parse(readFileSync(taskHandleFilePath(stateRoot, handle), "utf8"))
      } catch {
        return true
      }
      if (!isValidPersistedRecord(raw) || raw.handle !== handle) return true
      const rec = raw
      if (rec.frontSessionId !== frontSessionId) continue
      if (rec.terminal) continue
      if (!rec.sessionId.startsWith("ses_pipe_")) continue
      return true
    }
    return false
  } catch {
    // fail-closed（保守）：持久态读不出 ⇒ 按在飞处理（拒绝新 submit，不得静默放行）
    return true
  }
}

async function submitPipelineBuildTaskCore(
  ctx: any,
  c: CompiledBuildTask,
  opts: SubmitBuildTaskOptions,
  frontSessionId: string,
): Promise<SubmitBuildTaskResult> {
  if (c.role_class !== "builder") return { result: "rejected", reason: "pipeline_precondition_failed" }
  let stateRoot = c.project_dir
  let workRoot = c.project_dir
  let vcs = false
  try {
    const roots = canonicalRoot(c.project_dir)
    stateRoot = roots.stateRoot
    workRoot = roots.workRoot
    vcs = roots.vcs
  } catch {
    /* 非 git：沿用 project_dir */
  }
  if (!vcs) return { result: "rejected", reason: "pipeline_precondition_failed" }

  const runId = generateRunId()
  const runRoot = defaultRunRoot(workRoot, runId)

  // 预检（全部副作用之前；fail-closed）
  const planRes = validatePipelinePlan(opts.pipelinePlan, {
    workRoot,
    runRoot,
    resolveReal: realpathOrNearest,
    outerScope: c.scope,
  })
  if (!planRes.ok) return { result: "rejected", reason: "pipeline_plan_invalid" }
  if (!checkRunRoot(runRoot, workRoot, runId).ok) return { result: "rejected", reason: "pipeline_precondition_failed" }
  if (!checkRunRootFresh(runRoot).ok) return { result: "rejected", reason: "pipeline_precondition_failed" }
  if (!checkGitignoreCoverage(workRoot, runRoot).ok) {
    return { result: "rejected", reason: "pipeline_precondition_failed" }
  }

  // 幂等指纹含规范化后的有序 nodes（同 key 同指纹重放；异 plan 同 key ⇒ conflict）
  const rawNodes = (opts.pipelinePlan as any)?.nodes
  const normNodes = (Array.isArray(rawNodes) ? rawNodes : []).map((n: any) => ({
    task: typeof n?.task === "string" ? n.task : null,
    goal: typeof n?.goal === "string" ? n.goal : null,
    acceptance: typeof n?.acceptance === "string" ? n.acceptance : null,
    scope: Array.isArray(n?.scope) ? n.scope : null,
    slug: typeof n?.slug === "string" ? n.slug : null,
  }))
  const fingerprint = JSON.stringify({
    project_dir: c.project_dir,
    task: c.task,
    goal: c.goal,
    acceptance: c.acceptance,
    grants: c.grants ?? null,
    remove: c.remove,
    pipeline_plan: normNodes,
  })
  const scopeKey = c.idempotency_key ? submitIdempotencyScopeKey(frontSessionId, c.idempotency_key) : null
  if (scopeKey) {
    const prev = submitIdempotencyStore.get(scopeKey)
    if (prev) {
      if (prev.fingerprint === fingerprint) return prev.result
      return { result: "rejected", reason: "idempotency_key_conflict" }
    }
  }

  // ⚠ D1.6 重派（C 修订）：同 frontSessionId 存在未终态 pipeline ⇒ 拒新 submit（不并行跑两个 runtime 争单槽）
  if (hasInFlightPipeline(frontSessionId, stateRoot)) {
    return { result: "rejected", reason: "pipeline_in_flight" }
  }

  // —— 副作用开始：创建 run 根 + 持久化 handle + 登记协调实体 S0（idle，不占槽）——
  try {
    mkdirSync(runRoot, { recursive: true })
  } catch {
    return { result: "rejected", reason: "pipeline_precondition_failed" }
  }
  const g = buildTaskTracker.create(frontSessionId)
  const handle = g.handle
  const dispatchId = `dsp_${randomUUID().replace(/-/g, "").slice(0, 16)}`
  const coordinatorSessionId = `ses_pipe_${randomUUID().replace(/-/g, "").slice(0, 24)}`
  const createdAt = new Date().toISOString()
  const rec: PersistedTaskHandleRecord = {
    version: 1,
    handle,
    frontSessionId,
    generation: g.generation,
    phase: "running",
    terminal: false,
    terminalAt: null,
    sessionId: coordinatorSessionId,
    dispatchId,
    workRoot,
    stateRoot,
    createdAt,
    updatedAt: createdAt,
  }
  if (!persistTaskRecord(stateRoot, rec)) {
    buildTaskTracker.remove(handle)
    return { result: "rejected", reason: "submit_failed" }
  }
  buildTaskTracker.bind(handle, { sessionId: coordinatorSessionId, workRoot, stateRoot, dispatchId })
  buildTaskTracker.markRunning(handle)

  const coordinatorLedgerRow = {
    recorded_at: createdAt,
    kind: "engineering",
    front_session_id: frontSessionId,
    owner_agent: "front",
    backend_session_id: coordinatorSessionId,
    agent: "build",
    goal: c.goal,
    scope: c.scope,
    dispatch_id: dispatchId,
    dispatched_at: createdAt,
    outcome: null,
    settled: false,
    blocked_reason: null,
    out_of_scope_files: [],
    changed_files: [],
    last_assistant_text: "",
  }
  registerSession(
    stateRoot,
    coordinatorSessionId,
    frontSessionId,
    "build",
    "engineering",
    coordinatorLedgerRow,
    { work_root: workRoot, state: "idle", goal_key: { intent: c.goal }, role_class: "builder", owner_agent: "front" },
  )
  setPairFields(stateRoot, coordinatorSessionId, { pipeline_coordinator: true })

  let resolveDone!: () => void
  const done = new Promise<void>((res) => {
    resolveDone = res
  })
  const rt: PipelineRuntime = {
    handle,
    frontSessionId,
    coordinatorSessionId,
    stateRoot,
    workRoot,
    runRoot,
    plan: planRes.nodes,
    grants: c.grants,
    constraints: c.constraints,
    running: true,
    terminal: false,
    stopRequested: false,
    done,
    resolveDone,
  }
  pipelineRuntimes.set(handle, rt)
  void runPipelineBackground(ctx, rt)

  const result: SubmitBuildTaskResult = { result: "accepted", task_handle: handle }
  if (scopeKey) submitIdempotencyStore.set(scopeKey, { fingerprint, result })
  return result
}
