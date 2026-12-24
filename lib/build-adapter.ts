/**
 * build-adapter —— build 侧 adapter 纯核（ADR-build-side-orchestration Task 1）。
 *
 * 只做映射 / token 签发 / task generation 闸门：**无 I/O、无锁、无持久状态**。
 * 真源：`docs/adr/ADR-build-side-orchestration.md`（D3 内部态→D3 状态 + task generation / terminal latch；
 *       D5 停机/取消控制结果；D6 交付证据→D2 信封）；
 *       命名权威：`docs/front-user-interface-contract.md`（schema_version=2 / token v1 形态）。
 *
 * 注：过渡期唯一原子准入点（pair/.role.lock 单写者 API）与 D5 八项安全不变量属 Task 2；
 * 双协议 contract test 属 Task 3。本模块不含锁/登记/持久化。
 */
import { randomBytes } from "node:crypto"

import {
  CONTROL_ACTIONS,
  isOpaqueTaskHandle,
  type ControlResult,
  type TaskState,
  type UserOutcome,
  type Verification,
} from "./front-contract.ts"

export type InternalSlotState = "dispatching" | "active" | "idle" | "suspended" | "tombstone"
export type GenerationPhase = "pending" | "running" | "finished"

export interface TaskGeneration {
  readonly handle: string
  readonly frontSessionId: string
  readonly generation: number
  phase: GenerationPhase
  terminal: boolean
}

/** 签发 v1 opaque task_handle（`v1_` + ≥22 字符 CSPRNG 随机 body；满足 front 契约 v1 形态）。 */
export function issueTaskHandle(): string {
  for (let i = 0; i < 32; i++) {
    const handle = `v1_${randomBytes(18).toString("base64url")}`
    if (isOpaqueTaskHandle(handle)) return handle
  }
  throw new Error("issue_task_handle_failed")
}

export interface D3StatusInput {
  internalState: InternalSlotState | string
  generationPhase: GenerationPhase
  /** terminal latch（不可逆）：一旦为 true，状态恒 terminal（优先于 stale / internalState）。 */
  terminal: boolean
  stale?: boolean
}

/** 内部态 → D3 状态枚举（ADR-build-side-orchestration D3 映射表）。 */
export function mapInternalStateToD3(input: D3StatusInput): TaskState {
  if (input.terminal) return "terminal"
  if (input.stale) return "unknown"
  switch (input.internalState) {
    case "dispatching":
      return "accepted"
    case "active":
      return input.generationPhase === "running" ? "running" : "accepted"
    case "idle":
      return "accepted"
    case "suspended":
      return "suspended"
    case "tombstone":
      return "terminal"
    default:
      return "unknown"
  }
}

/**
 * task generation 绑定 + terminal latch（ADR D3）：
 * - 每次创建 = 新 generation（`task_handle ↔ (session_id, dispatch_id, generation)` 映射只在 adapter）
 * - 任务进入终态后 terminal latch 不可逆（后续 markRunning/markFinished 不得复活）
 * - 同 session 续接新任务（新 generation / 新 handle）不改变旧 handle 的状态
 */
export class TaskGenerationTracker {
  private tasks = new Map<string, TaskGeneration>()
  private seq = 0

  create(frontSessionId: string): TaskGeneration {
    if (typeof frontSessionId !== "string" || frontSessionId.length === 0) throw new Error("front_session_id_invalid")
    const handle = issueTaskHandle()
    const g: TaskGeneration = {
      handle,
      frontSessionId,
      generation: ++this.seq,
      phase: "pending",
      terminal: false,
    }
    this.tasks.set(handle, g)
    return g
  }

  get(handle: string): TaskGeneration | undefined {
    return this.tasks.get(handle)
  }

  markRunning(handle: string): boolean {
    const g = this.tasks.get(handle)
    if (!g || g.terminal) return false
    g.phase = "running"
    return true
  }

  markFinished(handle: string): boolean {
    const g = this.tasks.get(handle)
    if (!g || g.terminal) return false
    g.phase = "finished"
    return true
  }

  markTerminal(handle: string): boolean {
    const g = this.tasks.get(handle)
    if (!g) return false
    g.terminal = true
    g.phase = "finished"
    return true
  }

  status(handle: string, internalState: InternalSlotState | string, opts: { stale?: boolean } = {}): TaskState {
    const g = this.tasks.get(handle)
    if (!g) return "unknown"
    return mapInternalStateToD3({
      internalState,
      generationPhase: g.phase,
      terminal: g.terminal,
      ...(opts.stale ? { stale: true } : {}),
    })
  }
}

export type InterruptedSource = "suspend" | "cancel" | "force" | "tombstone" | "vanished" | "unknown"

export interface InterruptedMapping {
  d3State: TaskState
  envelope: { terminal: boolean; user_outcome?: UserOutcome; verification?: Verification } | null
  riskText?: string
}

/**
 * `interrupted` 按控制意图分支（ADR D6）——不得凭 outcome 字符串独立判终态：
 * - suspend（可续）⇒ D3 `suspended`，D2 阶段信封 `terminal=false`
 * - cancel / force / tombstone / vanished ⇒ 终态 `failed`/`unknown`；force 带风险文案
 * - 来源不明 ⇒ D3 `unknown`（不得猜测并生成终态信封，envelope = null）
 */
export function mapInterrupted(source: InterruptedSource): InterruptedMapping {
  switch (source) {
    case "suspend":
      return { d3State: "suspended", envelope: { terminal: false } }
    case "cancel":
    case "tombstone":
    case "vanished":
      return { d3State: "terminal", envelope: { terminal: true, user_outcome: "failed", verification: "unknown" } }
    case "force":
      return {
        d3State: "terminal",
        envelope: { terminal: true, user_outcome: "failed", verification: "unknown" },
        riskText: "槽位已释放但未确认停机（该后端可能仍在写这个工作树）",
      }
    default:
      return { d3State: "unknown", envelope: null }
  }
}

export type LegacyOutcome =
  | "succeeded"
  | "unverified"
  | "no_work_evidence"
  | "failed"
  | "interrupted"
  | "unknown"
  | "busy"

export interface LegacyOutcomeInput {
  outcome: LegacyOutcome
  verified?: boolean
  interruptedSource?: InterruptedSource
  hasVerifiableEvidence?: boolean
}

export interface OutcomeMapping {
  user_outcome?: UserOutcome
  verification?: Verification
  terminal?: boolean
  d3State?: TaskState
  submit?: "rejected"
  riskText?: string
}

/** 交付证据 → D2 信封最小映射（ADR D6 / contract D3.7）。 */
export function mapLegacyOutcome(input: LegacyOutcomeInput): OutcomeMapping {
  switch (input.outcome) {
    case "succeeded":
      return input.verified === true
        ? { user_outcome: "completed", verification: "verified" }
        : { user_outcome: "partial", verification: "unverified" }
    case "unverified":
    case "no_work_evidence":
      return { user_outcome: "partial", verification: "unverified" }
    case "failed":
      return { user_outcome: "failed" }
    case "unknown":
      return { verification: "unknown" }
    case "busy":
      return { submit: "rejected" }
    case "interrupted": {
      const source = input.interruptedSource ?? "unknown"
      const m = mapInterrupted(source)
      if (m.envelope === null) return { d3State: "unknown" }
      if (source === "suspend") return { d3State: "suspended", terminal: false }
      return {
        d3State: "terminal",
        terminal: true,
        user_outcome: input.hasVerifiableEvidence ? "partial" : "failed",
        verification: input.hasVerifiableEvidence ? "unverified" : "unknown",
        ...(m.riskText ? { riskText: m.riskText } : {}),
      }
    }
    default:
      return {}
  }
}

export type StopControlOutcome =
  | "success"
  | "evidence_insufficient"
  | "authorization_denied"
  | "stale_or_unknown"
  | "partial"
  | "unsupported"

export interface StopControlMappingInput {
  action: string
  outcome: StopControlOutcome
  /** per-call cancel force 成功：只跳过证据门控 ⇒ `verification=unknown` + 风险文案（墓碑≠已停机）。 */
  forced?: boolean
  forcedAvailable?: boolean
}

export interface StopControlMapping {
  result: ControlResult
  envelopeVerification?: Verification
  riskText?: string
  forcedAvailable?: boolean
}

/** 停机/取消 → D3 控制结果枚举（ADR D5）。 */
export function mapStopControlResult(input: StopControlMappingInput): StopControlMapping {
  if (!(CONTROL_ACTIONS as readonly string[]).includes(input.action)) throw new Error("control_action_invalid")
  switch (input.outcome) {
    case "success":
      if (input.forced) {
        return {
          result: "succeeded",
          envelopeVerification: "unknown",
          riskText: "槽位已释放但未确认停机（该后端可能仍在写这个工作树）",
        }
      }
      return { result: "succeeded" }
    case "evidence_insufficient":
      return { result: "rejected", ...(input.forcedAvailable ? { forcedAvailable: true } : {}) }
    case "authorization_denied":
      return { result: "rejected" }
    case "stale_or_unknown":
      return { result: "unknown" }
    case "partial":
      return { result: "unknown" }
    case "unsupported":
      return { result: "unsupported" }
    default:
      return { result: "unknown" }
  }
}

/** 释放授权结果 → D3 控制结果（ADR D5 映射）：成功 / 幂等 no-op ⇒ succeeded；授权类拒绝 ⇒ rejected。 */
export function mapReleaseAuthToControl(outcome: { ok: boolean; reason?: string }): ControlResult {
  if (outcome.ok) return "succeeded"
  if (outcome.reason === "slot_already_released") return "succeeded"
  if (
    outcome.reason === "slot_reclaimed" ||
    outcome.reason === "slot_state_changed" ||
    outcome.reason === "slot_entry_gone"
  )
    return "rejected"
  return "unknown"
}

export type RoleClassFailurePhase = "pre_submit" | "post_submit"

/**
 * `role_class` 校验失败分流（ADR D3）：
 * - 提交前校验失败 ⇒ submit `rejected`（无 handle、不排队）
 * - 提交后执行期失败 ⇒ D2 `failed`/`verification=unknown`（不得追溯改判为 submit rejected）
 */
export function mapRoleClassFailure(phase: RoleClassFailurePhase): {
  submit?: "rejected"
  user_outcome?: UserOutcome
  verification?: Verification
} {
  return phase === "pre_submit"
    ? { submit: "rejected" }
    : { user_outcome: "failed", verification: "unknown" }
}
