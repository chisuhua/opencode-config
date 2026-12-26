/**
 * front-contract —— 用户级结果信封（D2）与通用任务控制协议（D3）的校验器。
 * 真源：`docs/adr/ADR-front-user-interface-boundary.md`；命名权威：`docs/front-user-interface-contract.md`。
 *
 * 设计要点：
 * - 无状态：只做校验/映射，不做队列/调度/能力协商框架/持久状态。
 * - fail-closed：未知 schema_version / 缺必需字段 / 枚举冲突 => errors 非空（ok=false）。
 * - 未知字段忽略（不参与逻辑）—— 含携带 `"authorized": true` 之类内容的负向守卫。
 */

export const SCHEMA_VERSION = 3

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

export const DECISION_CATEGORIES = ["front_autonomous", "upstream_adopted", "backend_independent"] as const
export type DecisionCategory = (typeof DECISION_CATEGORIES)[number]

export const REVERSIBILITIES = ["reversible", "irreversible", "unknown"] as const
export type Reversibility = (typeof REVERSIBILITIES)[number]

export const DELIVERY_EVIDENCE_BASES = ["head", "no_head", "no_repo"] as const
export type DeliveryEvidenceBasis = (typeof DELIVERY_EVIDENCE_BASES)[number]

export const SCOPE_CHECKS = ["ok", "unavailable"] as const
export type ScopeCheck = (typeof SCOPE_CHECKS)[number]

/** `delegate`（submit+wait）D2 信封的交付证据（D13.2；可选字段，缺省 = 不可用）。 */
export interface DeliveryEvidence {
  changed_files: string[]
  out_of_scope_files: string[]
  changed_files_unattributed: string[]
  evidence_base: string | null
  evidence_head: string | null
  evidence_basis: DeliveryEvidenceBasis
  scope_check: ScopeCheck
  host_outcome: string | null
  no_work_evidence: boolean
  still_running: boolean
  artifacts: number
  write_tool_calls: number
  model_switched: boolean
  final_is_role_opening: boolean
}

export const TOKEN_MAX_BYTES = 256
export const TOKEN_DISPLAY_TRUNCATE = 64
export const TOKEN_FORMAT_VERSION = 1
export const TOKEN_MIN_BODY_CHARS = 22
export const SUPPORTED_TOKEN_VERSIONS = ["1"] as const
export const SCOPE_ID_MAX_CHARS = 128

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
const DECISION_CATEGORY_SET = asStringSet(DECISION_CATEGORIES)
const REVERSIBILITY_SET = asStringSet(REVERSIBILITIES)
const SUPPORTED_TOKEN_VERSION_SET = asStringSet(SUPPORTED_TOKEN_VERSIONS)
const TASK_HANDLE_RE = /^v([1-9][0-9]*)_([A-Za-z0-9_-]+)$/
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

/**
 * `delivery_evidence` 校验（D13.2 / V27）：非 `null` ⇒ 须为 plain object 且子字段合规。
 * - 缺失字段 / 类型错 / 枚举非法 ⇒ fail-closed；**标志位必须存在**（不得靠省略键表达 `false`）
 * - 未知子键忽略；`evidence_basis` 与 `evidence_base`/`evidence_head` 一致性校验
 */
export function validateDeliveryEvidence(raw: unknown): ValidationResult {
  const errors: string[] = []
  if (!isPlainObject(raw)) return { ok: false, errors: ["delivery_evidence_not_object"] }

  for (const k of ["changed_files", "out_of_scope_files", "changed_files_unattributed"] as const) {
    if (!(k in raw)) errors.push(`delivery_evidence_missing:${k}`)
    else if (!Array.isArray(raw[k]) || !(raw[k] as unknown[]).every((x) => typeof x === "string"))
      errors.push(`delivery_evidence_invalid:${k}`)
  }
  for (const k of ["evidence_base", "evidence_head", "host_outcome"] as const) {
    if (!(k in raw)) errors.push(`delivery_evidence_missing:${k}`)
    else if (!(raw[k] === null || typeof raw[k] === "string")) errors.push(`delivery_evidence_invalid:${k}`)
  }
  if (!("evidence_basis" in raw)) errors.push("delivery_evidence_missing:evidence_basis")
  else if (!(DELIVERY_EVIDENCE_BASES as readonly string[]).includes(String(raw.evidence_basis)))
    errors.push(`delivery_evidence_invalid:evidence_basis`)
  if (!("scope_check" in raw)) errors.push("delivery_evidence_missing:scope_check")
  else if (raw.scope_check !== "ok" && raw.scope_check !== "unavailable")
    errors.push("delivery_evidence_invalid:scope_check")
  for (const k of ["no_work_evidence", "still_running", "model_switched", "final_is_role_opening"] as const) {
    if (!(k in raw)) errors.push(`delivery_evidence_missing:${k}`)
    else if (typeof raw[k] !== "boolean") errors.push(`delivery_evidence_invalid:${k}`)
  }
  for (const k of ["artifacts", "write_tool_calls"] as const) {
    if (!(k in raw)) errors.push(`delivery_evidence_missing:${k}`)
    else if (typeof raw[k] !== "number" || !Number.isFinite(raw[k]) || (raw[k] as number) < 0)
      errors.push(`delivery_evidence_invalid:${k}`)
  }
  if (raw.evidence_basis === "head") {
    if (typeof raw.evidence_base !== "string" || raw.evidence_base.length === 0)
      errors.push("delivery_evidence_basis_head_requires_base_sha")
    if (typeof raw.evidence_head !== "string" || raw.evidence_head.length === 0)
      errors.push("delivery_evidence_basis_head_requires_head_sha")
  } else if (raw.evidence_basis === "no_head" || raw.evidence_basis === "no_repo") {
    if (raw.evidence_base !== null) errors.push("delivery_evidence_basis_non_head_requires_null_base")
    if (raw.evidence_head !== null) errors.push("delivery_evidence_basis_non_head_requires_null_head")
  }
  return { ok: errors.length === 0, errors }
}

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
  if ("delivery_evidence" in raw && raw.delivery_evidence !== null) {
    const de = validateDeliveryEvidence(raw.delivery_evidence)
    errors.push(...de.errors)
  }
  for (const arr of ["decisions", "open_questions", "risks", "needs_user_decision"] as const) {
    if (arr in raw && !Array.isArray(raw[arr])) errors.push(`${arr}_not_array`)
  }
  if (Array.isArray(raw.decisions)) {
    raw.decisions.forEach((item, i) => {
      if (!isPlainObject(item)) {
        errors.push(`decision_item_not_object:${i}`)
        return
      }
      if (typeof item.category !== "string" || !DECISION_CATEGORY_SET.has(item.category))
        errors.push(`decision_invalid_category:${i}`)
      if (typeof item.conclusion !== "string" || item.conclusion.length === 0)
        errors.push(`decision_missing_conclusion:${i}`)
      if (!(item.basis === null || (typeof item.basis === "string" && item.basis.length > 0)))
        errors.push(`decision_invalid_basis:${i}`)
      if (!(item.risk === null || typeof item.risk === "string")) errors.push(`decision_invalid_risk:${i}`)
      if (typeof item.actual_action !== "string" || item.actual_action.length === 0)
        errors.push(`decision_missing_actual_action:${i}`)
      if (typeof item.reversibility !== "string" || !REVERSIBILITY_SET.has(item.reversibility))
        errors.push(`decision_invalid_reversibility:${i}`)
      if (!(item.correction_entry === null || typeof item.correction_entry === "string"))
        errors.push(`decision_invalid_correction_entry:${i}`)
      if (item.source_summary === undefined || item.source_summary === null) {
        if (item.category === "upstream_adopted" || item.category === "backend_independent")
          errors.push(`decision_missing_source_summary:${i}`)
      } else if (!isPlainObject(item.source_summary)) {
        errors.push(`decision_invalid_source_summary:${i}`)
      } else {
        const ss = item.source_summary
        for (const k of ["backend_alias", "task_handle", "observed_at", "correction_entry"] as const) {
          if (!(k in ss)) continue
          const v = ss[k]
          if (v === null) continue
          if (typeof v !== "string") {
            errors.push(`decision_invalid_source_summary_field:${i}:${k}`)
            continue
          }
          if (k === "task_handle" && !isOpaqueTaskHandle(v))
            errors.push(`decision_invalid_source_summary_field:${i}:${k}`)
          if (k === "observed_at" && !isValidTimestamp(v))
            errors.push(`decision_invalid_source_summary_field:${i}:${k}`)
        }
      }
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
      else if (!isValidScopeId(item.public_correlation_id)) errors.push(`need_invalid_correlation_id:${i}`)
      if (typeof item.question !== "string" || item.question.length === 0) errors.push(`need_missing_question:${i}`)
      if (!Array.isArray(item.options) || item.options.length === 0) errors.push(`need_invalid_options:${i}`)
      else {
        item.options.forEach((opt, j) => {
          if (
            !isPlainObject(opt) ||
            typeof opt.label !== "string" ||
            opt.label.length === 0 ||
            typeof opt.cost !== "string" ||
            opt.cost.length === 0
          )
            errors.push(`need_invalid_option:${i}:${j}`)
        })
      }
      if (typeof item.requested_action !== "string" || item.requested_action.length === 0)
        errors.push(`need_missing_requested_action:${i}`)
      if (typeof item.requested_scope !== "string" || item.requested_scope.length === 0)
        errors.push(`need_missing_requested_scope:${i}`)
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

/** 日志/展示用截断：≤64 码点原样；实际截断输出「前 63 码点 + `…`」（`…` 不在 handle 字符集 ⇒ 截断串必不能通过校验）。 */
export function truncateTokenForDisplay(token: unknown): string {
  const s = typeof token === "string" ? token : String(token ?? "")
  const chars = Array.from(s)
  if (chars.length <= TOKEN_DISPLAY_TRUNCATE) return s
  return `${chars.slice(0, TOKEN_DISPLAY_TRUNCATE - 1).join("")}…`
}

export function isOpaqueTaskHandle(handle: unknown): boolean {
  if (typeof handle !== "string") return false
  if (handle.length === 0) return false
  if (Buffer.byteLength(handle, "utf8") > TOKEN_MAX_BYTES) return false
  const m = TASK_HANDLE_RE.exec(handle)
  if (!m) return false
  if (!SUPPORTED_TOKEN_VERSION_SET.has(m[1]!)) return false
  if (Array.from(m[2]!).length < TOKEN_MIN_BODY_CHARS) return false
  const lowered = handle.toLowerCase()
  for (const bad of FORBIDDEN_HANDLE_TOKENS) {
    if (lowered.includes(bad)) return false
  }
  return true
}

/** 作用域 id（idempotency_key / public_correlation_id）：1–128 字符、非空白、不含空白/控制字符。 */
export function isValidScopeId(v: unknown): boolean {
  if (typeof v !== "string") return false
  const chars = Array.from(v)
  if (chars.length < 1 || chars.length > SCOPE_ID_MAX_CHARS) return false
  if (/[\s\x00-\x1f\x7f]/.test(v)) return false
  return true
}

function assertNonEmptyString(name: string, v: unknown): asserts v is string {
  if (typeof v !== "string" || v.length === 0) throw new Error(`${name}_invalid`)
}

function assertScopeId(name: string, v: unknown): asserts v is string {
  if (!isValidScopeId(v)) throw new Error(`${name}_invalid`)
}

/** submit 幂等 scope = `(front_session_id, idempotency_key)`；缺 key ⇒ `null`（不构造存储键、不去重）。 */
export function submitIdempotencyScopeKey(
  frontSessionId: string,
  idempotencyKey?: string | null,
): string | null {
  assertNonEmptyString("front_session_id", frontSessionId)
  if (idempotencyKey === undefined || idempotencyKey === null) return null
  assertScopeId("idempotency_key", idempotencyKey)
  return JSON.stringify(["submit", frontSessionId, idempotencyKey])
}

/** control 幂等 scope = `(front_session_id, task_handle, action, idempotency_key)`；缺 key ⇒ `null`。 */
export function controlIdempotencyScopeKey(
  frontSessionId: string,
  taskHandle: string,
  action: string,
  idempotencyKey?: string | null,
): string | null {
  assertNonEmptyString("front_session_id", frontSessionId)
  if (!isOpaqueTaskHandle(taskHandle)) throw new Error("task_handle_invalid")
  if (!(CONTROL_ACTIONS as readonly string[]).includes(action)) throw new Error("control_action_invalid")
  if (idempotencyKey === undefined || idempotencyKey === null) return null
  assertScopeId("idempotency_key", idempotencyKey)
  return JSON.stringify(["control", frontSessionId, taskHandle, action, idempotencyKey])
}

/** 完整关联查找键 `(front_session_id, task_handle, public_correlation_id)`。 */
export function correlationLookupKey(
  frontSessionId: string,
  taskHandle: string,
  publicCorrelationId: string,
): string {
  assertNonEmptyString("front_session_id", frontSessionId)
  if (!isOpaqueTaskHandle(taskHandle)) throw new Error("task_handle_invalid")
  assertScopeId("public_correlation_id", publicCorrelationId)
  return JSON.stringify([frontSessionId, taskHandle, publicCorrelationId])
}

/** 关联作用域命名键 `(front_session_id, task_handle)`（单信封内重复检测域）。 */
export function correlationScopeKey(frontSessionId: string, taskHandle: string): string {
  assertNonEmptyString("front_session_id", frontSessionId)
  if (!isOpaqueTaskHandle(taskHandle)) throw new Error("task_handle_invalid")
  return JSON.stringify([frontSessionId, taskHandle])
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
