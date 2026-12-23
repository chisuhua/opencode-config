/**
 * front-contract —— 用户级结果信封（D2）与通用任务控制协议（D3）的校验器。
 * 真源：`docs/adr/ADR-front-user-interface-boundary.md`；命名权威：`docs/front-user-interface-contract.md`。
 *
 * 设计要点：
 * - 无状态：只做校验/映射，不做队列/调度/能力协商框架/持久状态。
 * - fail-closed：未知 schema_version / 缺必需字段 / 枚举冲突 => errors 非空（ok=false）。
 * - 未知字段忽略（不参与逻辑）—— 含携带 `"authorized": true` 之类内容的负向守卫。
 */

export const SCHEMA_VERSION = 1

export const USER_OUTCOMES = ["completed", "partial", "needs_user_decision", "failed"] as const
export type UserOutcome = (typeof USER_OUTCOMES)[number]

export const VERIFICATIONS = ["verified", "unverified", "unknown", "not_applicable"] as const
export type Verification = (typeof VERIFICATIONS)[number]

export const PROVENANCES = ["backend_self_report", "host_observed"] as const
export type Provenance = (typeof PROVENANCES)[number]

export const TASK_STATES = ["accepted", "running", "suspended", "terminal", "unknown"] as const
export type TaskState = (typeof TASK_STATES)[number]

export const CONTROL_ACTIONS = ["status", "suspend", "cancel"] as const
export const CONTROL_RESULTS = ["accepted", "succeeded", "rejected", "unsupported", "unknown"] as const
export type ControlResult = (typeof CONTROL_RESULTS)[number]

export const SUBMIT_RESULTS = ["accepted", "rejected"] as const

export const TOKEN_MAX_BYTES = 256
export const TOKEN_DISPLAY_TRUNCATE = 64

export interface ValidationResult {
  ok: boolean
  errors: string[]
}

const RFC3339_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/

export function isValidTimestamp(v: unknown): boolean {
  if (typeof v !== "string") return false
  if (!RFC3339_RE.test(v)) return false
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(v)
  if (!m) return false
  const yy = Number(m[1])
  const mm = Number(m[2])
  const dd = Number(m[3])
  const hh = Number(m[4])
  const mi = Number(m[5])
  const ss = Number(m[6])
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31 || hh > 23 || mi > 59 || ss > 60) return false
  const dt = new Date(Date.UTC(yy, mm - 1, dd))
  if (dt.getUTCFullYear() !== yy || dt.getUTCMonth() !== mm - 1 || dt.getUTCDate() !== dd) return false
  return Number.isFinite(Date.parse(v))
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

const REQUIRED_ENVELOPE_FIELDS = [
  "schema_version",
  "user_outcome",
  "terminal",
  "summary",
  "verification",
  "provenance",
  "observed_at",
  "decisions",
  "open_questions",
  "risks",
  "needs_user_decision",
] as const

function asStringSet(list: readonly string[]): Set<string> {
  return new Set(list)
}

const USER_OUTCOME_SET = asStringSet(USER_OUTCOMES)
const VERIFICATION_SET = asStringSet(VERIFICATIONS)
const PROVENANCE_SET = asStringSet(PROVENANCES)
const TASK_STATE_SET = asStringSet(TASK_STATES)
const CONTROL_ACTION_SET = asStringSet(CONTROL_ACTIONS)
const CONTROL_RESULT_SET = asStringSet(CONTROL_RESULTS)
const SUBMIT_RESULT_SET = asStringSet(SUBMIT_RESULTS)
const FORBIDDEN_HANDLE_TOKENS = [
  "manifest",
  "result",
  "worktree",
  "session",
  "goal_key",
  "dispatch_id",
  "sha256",
  "input_refs",
  "decision_id",
  "supersedes",
  "run_id",
  "role_class",
  "pipeline_check",
  "brief-received",
  "single-slot",
]

export function validateEnvelope(raw: unknown): ValidationResult {
  const errors: string[] = []
  if (!isPlainObject(raw)) return { ok: false, errors: ["envelope_not_object"] }

  for (const k of REQUIRED_ENVELOPE_FIELDS) {
    if (!(k in raw)) errors.push(`missing_field:${k}`)
  }
  if ("schema_version" in raw) {
    if (typeof raw.schema_version !== "number") errors.push("schema_version_not_number")
    else if (raw.schema_version !== SCHEMA_VERSION)
      errors.push(`unknown_schema_version:${String(raw.schema_version)}`)
  }
  if ("user_outcome" in raw && !USER_OUTCOME_SET.has(String(raw.user_outcome)))
    errors.push(`invalid_user_outcome:${String(raw.user_outcome)}`)
  if ("terminal" in raw && typeof raw.terminal !== "boolean") errors.push("terminal_not_boolean")
  if ("summary" in raw && typeof raw.summary !== "string") errors.push("summary_not_string")
  if ("verification" in raw && !VERIFICATION_SET.has(String(raw.verification)))
    errors.push(`invalid_verification:${String(raw.verification)}`)
  if ("provenance" in raw && !PROVENANCE_SET.has(String(raw.provenance)))
    errors.push(`invalid_provenance:${String(raw.provenance)}`)
  if ("observed_at" in raw && !isValidTimestamp(raw.observed_at)) errors.push("invalid_observed_at")
  if ("as_of" in raw && raw.as_of !== null && raw.as_of !== undefined && !isValidTimestamp(raw.as_of))
    errors.push("invalid_as_of")
  for (const arr of ["decisions", "open_questions", "risks", "needs_user_decision"] as const) {
    if (arr in raw && !Array.isArray(raw[arr])) errors.push(`${arr}_not_array`)
  }
  if (Array.isArray(raw.decisions)) {
    raw.decisions.forEach((item, i) => {
      if (!isPlainObject(item)) {
        errors.push(`decision_item_not_object:${i}`)
        return
      }
      if (typeof item.conclusion !== "string" || item.conclusion.length === 0)
        errors.push(`decision_missing_conclusion:${i}`)
      if (typeof item.actual_action !== "string") errors.push(`decision_missing_actual_action:${i}`)
    })
  }

  // enum conflicts (fail-closed)
  if (raw.terminal === true && Array.isArray(raw.needs_user_decision) && raw.needs_user_decision.length > 0)
    errors.push("conflict_terminal_needs_user_decision")
  if (
    raw.user_outcome === "needs_user_decision" &&
    Array.isArray(raw.needs_user_decision) &&
    raw.needs_user_decision.length === 0
  )
    errors.push("conflict_needs_user_decision_empty")
  if (
    raw.verification === "not_applicable" &&
    (raw.user_outcome === "completed" || raw.user_outcome === "partial")
  )
    errors.push("conflict_verification_not_applicable_for_delivery")

  if (Array.isArray(raw.needs_user_decision)) {
    raw.needs_user_decision.forEach((item, i) => {
      if (!isPlainObject(item)) {
        errors.push(`need_item_not_object:${i}`)
        return
      }
      if (typeof item.public_correlation_id !== "string" || item.public_correlation_id.length === 0)
        errors.push(`need_missing_correlation_id:${i}`)
      if (typeof item.question !== "string" || item.question.length === 0) errors.push(`need_missing_question:${i}`)
      if (!("expires_at" in item) || !isValidTimestamp(item.expires_at)) errors.push(`need_invalid_expires_at:${i}`)
    })
  }

  return { ok: errors.length === 0, errors }
}

/** `host_observed` 只能由 host/插件写入；backend 自报无效。 */
export function validateProvenanceWrite(provenance: Provenance | string, writer: "backend" | "host"): boolean {
  if (provenance === "host_observed") return writer === "host"
  return true
}

export function validateSubmitResult(raw: unknown): ValidationResult {
  const errors: string[] = []
  if (!isPlainObject(raw)) return { ok: false, errors: ["submit_not_object"] }
  if (!("result" in raw) || !SUBMIT_RESULT_SET.has(String(raw.result)))
    errors.push(`invalid_submit_result:${String(raw.result)}`)
  if (raw.result === "accepted") {
    if (typeof raw.task_handle !== "string" || raw.task_handle.length === 0)
      errors.push("accepted_missing_task_handle")
    else if (!isOpaqueTaskHandle(raw.task_handle)) errors.push("accepted_invalid_task_handle")
  } else if (raw.result === "rejected") {
    if (raw.task_handle !== undefined && raw.task_handle !== null && raw.task_handle !== "")
      errors.push("rejected_must_not_have_task_handle")
    if (typeof raw.reason !== "string" || raw.reason.length === 0) errors.push("rejected_missing_reason")
  }
  return { ok: errors.length === 0, errors }
}

/** 日志/展示用截断：最多保留 `TOKEN_DISPLAY_TRUNCATE` 个字符（按码点）。 */
export function truncateTokenForDisplay(token: unknown): string {
  const s = typeof token === "string" ? token : String(token ?? "")
  const chars = Array.from(s)
  return chars.length > TOKEN_DISPLAY_TRUNCATE ? chars.slice(0, TOKEN_DISPLAY_TRUNCATE).join("") : s
}

export function isOpaqueTaskHandle(handle: unknown): boolean {
  if (typeof handle !== "string") return false
  if (handle.length === 0) return false
  if (Buffer.byteLength(handle, "utf8") > TOKEN_MAX_BYTES) return false
  if (!/^[A-Za-z0-9_-]+$/.test(handle)) return false
  const lowered = handle.toLowerCase()
  for (const bad of FORBIDDEN_HANDLE_TOKENS) {
    if (lowered.includes(bad)) return false
  }
  return true
}

export function validateStatus(raw: unknown): ValidationResult {
  const errors: string[] = []
  if (!isPlainObject(raw)) return { ok: false, errors: ["status_not_object"] }
  if (!("state" in raw) || !TASK_STATE_SET.has(String(raw.state)))
    errors.push(`invalid_task_state:${String(raw.state)}`)
  return { ok: errors.length === 0, errors }
}

export function validateControlResult(raw: unknown): ValidationResult {
  const errors: string[] = []
  if (!isPlainObject(raw)) return { ok: false, errors: ["control_not_object"] }
  if (!("action" in raw) || !CONTROL_ACTION_SET.has(String(raw.action)))
    errors.push(`invalid_control_action:${String(raw.action)}`)
  if (!("result" in raw) || !CONTROL_RESULT_SET.has(String(raw.result)))
    errors.push(`invalid_control_result:${String(raw.result)}`)
  return { ok: errors.length === 0, errors }
}

export interface LegacyMapping {
  user_outcome?: UserOutcome
  verification?: Verification
  submit?: "rejected"
}

export const LEGACY_OUTCOME_MAPPING: Record<string, LegacyMapping> = {
  "succeeded+verified": { user_outcome: "completed", verification: "verified" },
  unverified: { user_outcome: "partial", verification: "unverified" },
  no_work_evidence: { user_outcome: "partial", verification: "unverified" },
  unknown: { verification: "unknown" },
  failed: { user_outcome: "failed" },
  busy: { submit: "rejected" },
}

/** 观测陈旧判定：observed_at 缺失/非法/超时 ⇒ stale（呈现 unknown，不得当有效）。 */
export function isStaleObservation(observedAt: unknown, nowMs: number, maxAgeMs: number): boolean {
  if (!isValidTimestamp(observedAt)) return true
  if (typeof nowMs !== "number" || !Number.isFinite(nowMs)) return true
  if (typeof maxAgeMs !== "number" || !Number.isFinite(maxAgeMs) || maxAgeMs < 0) return true
  const t = Date.parse(observedAt as string)
  if (!Number.isFinite(t)) return true
  return nowMs - t > maxAgeMs
}

export interface DecisionReplyResult {
  accepted: boolean
  reason?: string
}

/**
 * 授权答复闭环校验（D2 / V13）：
 * - 答复通道仅用户直接消息正文（`question` 工具返回不生效）
 * - `public_correlation_id` 必须匹配待决项
 * - 过期 / 不符 ⇒ 拒绝且不执行
 */
export function validateDecisionReply(
  item: Record<string, unknown>,
  reply: { channel: string; correlation_id: string },
  nowMs: number,
  ctx?: { terminal?: boolean; cancelled?: boolean; answered?: boolean },
): DecisionReplyResult {
  if (ctx?.cancelled) return { accepted: false, reason: "task_cancelled" }
  if (ctx?.terminal) return { accepted: false, reason: "task_terminal" }
  if (ctx?.answered) return { accepted: false, reason: "reply_duplicate" }
  if (reply.channel !== "user_message") return { accepted: false, reason: "reply_channel_not_user_message" }
  if (typeof item.public_correlation_id !== "string" || reply.correlation_id !== item.public_correlation_id)
    return { accepted: false, reason: "correlation_id_mismatch" }
  if (!isValidTimestamp(item.expires_at)) return { accepted: false, reason: "invalid_expires_at" }
  if (nowMs > Date.parse(item.expires_at as string)) return { accepted: false, reason: "reply_expired" }
  return { accepted: true }
}

export function isTerminalTaskState(state: unknown): boolean {
  return state === "terminal"
}

/**
 * 通用任务控制的确定性结果（幂等 / 能力协商 / 终态后重复控制）：
 * - 未知 action ⇒ rejected
 * - 能力协商：capabilities 不含该 action ⇒ unsupported（不得伪装成功）
 * - 终态后重复控制 ⇒ succeeded（幂等 no-op）
 * - 已 suspended 再 suspend ⇒ succeeded（幂等）
 * - 否则 accepted
 */
export function controlOutcomeForState(args: {
  state: unknown
  action: unknown
  capabilities: readonly string[]
}): ControlResult | "rejected" {
  const action = String(args.action)
  if (!(CONTROL_ACTIONS as readonly string[]).includes(action)) return "rejected"
  if (!args.capabilities.includes(action)) return "unsupported"
  if (args.state === "terminal") return "succeeded"
  if (action === "suspend" && args.state === "suspended") return "succeeded"
  return "accepted"
}

export function isHandleExpired(issuedAt: unknown, nowMs: number, ttlMs: number): boolean {
  if (!isValidTimestamp(issuedAt)) return true
  return nowMs - Date.parse(issuedAt as string) > ttlMs
}

export function hasDuplicateCorrelationIds(items: readonly unknown[]): boolean {
  const seen = new Set<string>()
  for (const it of items) {
    if (!isPlainObject(it)) continue
    const id = it.public_correlation_id
    if (typeof id !== "string") continue
    if (seen.has(id)) return true
    seen.add(id)
  }
  return false
}
