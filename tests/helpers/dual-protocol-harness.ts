/**
 * 双协议同构 harness（AC-9 / W2）：同一 protocol-only front 呈现驱动「真实 build adapter」
 * 与「非 build mock」的输出并比较 FrontView。
 * front = 只按协议字段分支：validateSubmitResult / validateStatus / isStaleObservation /
 * validateControlResult / validateEnvelope / validateDecisionReply。
 * ⚠ 入参类型**不含** `kind` / `name`（结构性排除 backend 特判）。
 */
import {
  isOpaqueTaskHandle,
  isStaleObservation,
  validateControlResult,
  validateDecisionReply,
  validateEnvelope,
  validateStatus,
  validateSubmitResult,
} from "../../lib/front-contract.ts"

export interface DecisionProbe {
  item: Record<string, unknown>
  reply: { channel: string; correlation_id: string }
}

export interface FrontInputs {
  submit?: unknown
  status?: unknown
  control?: unknown
  envelope?: unknown
  decision?: DecisionProbe
  nowMs: number
  maxAgeMs?: number
}

export interface FrontView {
  submitOk: boolean
  handleOpaque: boolean
  state: string
  stale: boolean
  controlResult: string
  envelopeOk: boolean
  userOutcome: string | null
  verification: string | null
  provenance: string | null
  decisionAccepted: boolean | null
}

export function present(input: FrontInputs): FrontView {
  const submitOk = validateSubmitResult(input.submit).ok
  const rawHandle = submitOk ? (input.submit as { task_handle?: unknown } | undefined)?.task_handle : undefined
  const handleOpaque = isOpaqueTaskHandle(rawHandle)

  const statusOk = validateStatus(input.status).ok
  const stale = isStaleObservation(
    (input.status as { observed_at?: unknown } | undefined)?.observed_at,
    input.nowMs,
    input.maxAgeMs ?? 3_600_000,
  )
  const state = statusOk && !stale ? String((input.status as { state?: unknown }).state) : "unknown"

  const controlOk = validateControlResult(input.control).ok
  const controlResult = controlOk ? String((input.control as { result?: unknown }).result) : "unknown"

  const envOk = validateEnvelope(input.envelope).ok
  const env = (input.envelope ?? {}) as Record<string, unknown>

  const decisionAccepted = input.decision
    ? validateDecisionReply(input.decision.item, input.decision.reply, input.nowMs).accepted
    : null

  return {
    submitOk,
    handleOpaque,
    state,
    stale,
    controlResult,
    envelopeOk: envOk,
    userOutcome: envOk ? (env.user_outcome as string) : null,
    verification: envOk ? (env.verification as string) : null,
    provenance: envOk ? (env.provenance as string) : null,
    decisionAccepted,
  }
}

/** 归一化（FrontView 只含协议语义字段 + 注入 nowMs 派生值 ⇒ 恒等）。 */
export function normalize(view: FrontView): FrontView {
  return { ...view }
}
