/**
 * build-adapter —— build 侧 adapter 纯核（ADR-build-side-orchestration Task 1）。
 *
 * 只做映射 / token 签发 / task generation 闸门：**无 I/O、无锁、无持久状态**。
 * 真源：`docs/adr/ADR-build-side-orchestration.md`（D3 内部态→D3 状态 + task generation / terminal latch；
 *       D5 停机/取消控制结果；D6 交付证据→D2 信封）；
 *       命名权威：`docs/front-user-interface-contract.md`（schema_version=3 / token v1 形态）。
 *
 * 注：过渡期唯一原子准入点（pair/.role.lock 单写者 API）与 D5 八项安全不变量属 Task 2；
 * 双协议 contract test 属 Task 3。本模块不含锁/登记/持久化。
 */
import { createHash, randomBytes } from "node:crypto"

import {
  CONTROL_ACTIONS,
  SCHEMA_VERSION,
  isOpaqueTaskHandle,
  isValidScopeId,
  validateEnvelope,
  type ControlResult,
  type DeliveryEvidence,
  type TaskState,
  type UserOutcome,
  type Verification,
} from "./front-contract.ts"

export type InternalSlotState = "dispatching" | "active" | "idle" | "suspended" | "tombstone"
export type GenerationPhase = "pending" | "running" | "finished"

export type AdapterRoleClass = "builder" | "architect" | "verifier"
const ADAPTER_ROLE_CLASSES: readonly AdapterRoleClass[] = ["builder", "architect", "verifier"]

/** task_handle ↔ (session_id, work_root, dispatch_id… / generation) 映射（仅 adapter 持有；D12 前置2 落持久化另案）。 */
export interface TaskBinding {
  sessionId: string
  workRoot?: string
  stateRoot?: string
  dispatchId?: string
}

export interface TaskGeneration {
  readonly handle: string
  readonly frontSessionId: string
  readonly generation: number
  phase: GenerationPhase
  terminal: boolean
  binding?: TaskBinding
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

  /** handle 解析（未知/伪造/截断 handle ⇒ `undefined`）。 */
  lookup(handle: string): TaskGeneration | undefined {
    return this.tasks.get(handle)
  }

  /** 绑定 handle ↔ 内部 session / workRoot 映射（仅 adapter 持有；不落盘）。 */
  bind(handle: string, binding: TaskBinding): boolean {
    const g = this.tasks.get(handle)
    if (!g) return false
    if (typeof binding?.sessionId !== "string" || binding.sessionId.length === 0) return false
    g.binding = { ...binding }
    return true
  }

  /** 按 front session 列举该会话名下任务（创建顺序）。 */
  listByFrontSession(frontSessionId: string): TaskGeneration[] {
    const out: TaskGeneration[] = []
    for (const g of this.tasks.values()) {
      if (g.frontSessionId === frontSessionId) out.push(g)
    }
    return out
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

  /**
   * 从持久记录水化（D12 前置2）：校验 handle 形态/generation/phase，已存在则返回已有条目。
   * ⚠ generation 作用域 = `(handle, dispatchId)` 内标识一次提交（允许跨 handle 重号）；
   *   此处 `seq = max(seq, generation)` 仅为本进程内便捷，不作跨重启单调承诺。
   */
  hydrate(record: {
    handle: string
    frontSessionId: string
    generation: number
    phase: GenerationPhase
    terminal: boolean
    binding?: TaskBinding
  }): TaskGeneration | undefined {
    if (!isOpaqueTaskHandle(record?.handle)) return undefined
    if (typeof record.frontSessionId !== "string" || record.frontSessionId.length === 0) return undefined
    if (typeof record.generation !== "number" || !Number.isInteger(record.generation) || record.generation < 0)
      return undefined
    if (record.phase !== "pending" && record.phase !== "running" && record.phase !== "finished") return undefined
    const existing = this.tasks.get(record.handle)
    if (existing) return existing
    const g: TaskGeneration = {
      handle: record.handle,
      frontSessionId: record.frontSessionId,
      generation: record.generation,
      phase: record.phase,
      terminal: record.terminal === true,
      ...(record.binding ? { binding: { ...record.binding } } : {}),
    }
    this.tasks.set(record.handle, g)
    if (record.generation > this.seq) this.seq = record.generation
    return g
  }

  /** 移除条目（仅用于 submit rejected 后的清理；terminal 记录不得被正常流程移除）。 */
  remove(handle: string): boolean {
    return this.tasks.delete(handle)
  }

  /** 清空内存缓存（测试 / 演练重启用；不影响磁盘持久记录）。 */
  clear(): void {
    this.tasks.clear()
    this.seq = 0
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

// ───────────────────────────── D12 前置1：用户级输入编译 ─────────────────────────────

/**
 * front submit 的**用户级载荷** + **用户授权/确认面**（D12 前置1）。
 * ⚠ build 内部字段（`agent` / `scope` / `constraints` / `role_class` / `base` / `goal_key` /
 *   `plan_ref` / `resume_session`）**不是** front 可见输入 ⇒ 即使出现在对象里也**不读取**（未知字段忽略）。
 */
export interface UserSubmitInput {
  project_dir?: unknown
  task?: unknown
  goal?: unknown
  acceptance?: unknown
  idempotency_key?: unknown
  grants?: unknown
  remove?: unknown
}

/** 非 front 内部通道（测试 / 非 front 调用方）可覆盖的编译结果；不进 front 可见 schema。 */
export interface CompileOverrides {
  role_class?: unknown
  scope?: unknown
  agent?: unknown
  constraints?: unknown
  base?: unknown
  plan_ref?: unknown
  resume_session?: unknown
}

export interface CompiledBuildTask {
  project_dir: string
  task: string
  goal: string
  acceptance: string
  idempotency_key?: string
  /** 用户授权/确认面（原样透传，**不得**由 adapter 从原话派生；语义校验在 validateGrants）。 */
  grants?: unknown
  remove: boolean
  // build 内部派生字段
  agent: string
  kind: "engineering"
  role_class: AdapterRoleClass
  scope: string[]
  constraints: string
  goal_key: { intent: string }
  base?: string
  plan_ref?: string
  resume_session?: string
}

export type CompileUserSubmitResult =
  | { ok: true; compiled: CompiledBuildTask }
  | { ok: false; reason: string }

/** 确定性 kebab slug：小写 + 非字母数字压缩为 `-`；纯非 ASCII 时回退 `task-<sha8>`；超长截断到 64。 */
export function slugifyKebab(text: string): string {
  const raw = String(text ?? "").toLowerCase()
  let slug = raw.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
  if (slug.length === 0) {
    const hash = createHash("sha256").update(raw).digest("hex").slice(0, 8)
    return `task-${hash}`
  }
  if (slug.length > 64) {
    slug = slug.slice(0, 64).replace(/-+$/g, "")
    if (slug.length === 0) slug = "task"
  }
  return slug
}

function nonEmptyTrimmed(v: unknown): string | null {
  if (typeof v !== "string") return null
  const t = v.trim()
  return t.length > 0 ? t : null
}

/**
 * 用户级载荷 → build 内部 brief 的**编译入口**（纯函数；无 I/O）。
 * - 用户级载荷：`project_dir` / `task` / `goal` / `acceptance` / `idempotency_key?`
 * - 用户授权/确认面：`grants` / `remove`（原样透传，不得派生）
 * - build 内部派生：`agent="build"` / `kind="engineering"` / `role_class`（默认 builder）/ `scope`（默认 `["."]`）/ `goal_key.intent`（由 goal 回退 task 派生）
 */
export function compileUserSubmit(input: UserSubmitInput, overrides: CompileOverrides = {}): CompileUserSubmitResult {
  const raw = (input ?? {}) as Record<string, unknown>
  const projectDir = typeof raw.project_dir === "string" ? raw.project_dir.trim() : ""
  if (projectDir.length === 0) return { ok: false, reason: "project_dir_required" }
  if (!projectDir.startsWith("/")) return { ok: false, reason: "project_dir_must_be_absolute" }
  if (projectDir.includes("\0")) return { ok: false, reason: "project_dir_invalid" }

  const task = nonEmptyTrimmed(raw.task)
  if (task === null) return { ok: false, reason: "task_required" }
  const goal = nonEmptyTrimmed(raw.goal)
  if (goal === null) return { ok: false, reason: "goal_required" }
  const acceptance = nonEmptyTrimmed(raw.acceptance)
  if (acceptance === null) return { ok: false, reason: "acceptance_required" }

  let idempotencyKey: string | undefined
  if (raw.idempotency_key !== undefined && raw.idempotency_key !== null) {
    if (!isValidScopeId(raw.idempotency_key)) return { ok: false, reason: "idempotency_key_invalid" }
    idempotencyKey = raw.idempotency_key as string
  }

  if (raw.remove !== undefined && typeof raw.remove !== "boolean") return { ok: false, reason: "remove_invalid" }
  const remove = raw.remove === true

  if (raw.grants !== undefined && raw.grants !== null && !Array.isArray(raw.grants))
    return { ok: false, reason: "grants_invalid" }
  const grants = raw.grants

  // ── build 内部派生（front 不可见）──
  let roleClass: AdapterRoleClass = "builder"
  if (overrides.role_class !== undefined) {
    if (!ADAPTER_ROLE_CLASSES.includes(overrides.role_class as AdapterRoleClass))
      return { ok: false, reason: "role_class_invalid" }
    roleClass = overrides.role_class as AdapterRoleClass
  }

  let scope: string[] = ["."]
  if (overrides.scope !== undefined) {
    if (!Array.isArray(overrides.scope) || overrides.scope.length === 0)
      return { ok: false, reason: "scope_invalid" }
    const list: string[] = []
    for (const item of overrides.scope) {
      const s = nonEmptyTrimmed(item)
      if (s === null) return { ok: false, reason: "scope_invalid" }
      list.push(s)
    }
    scope = list
  }

  const agent = overrides.agent !== undefined ? String(overrides.agent) : "build"

  const compiled: CompiledBuildTask = {
    project_dir: projectDir,
    task,
    goal,
    acceptance,
    ...(idempotencyKey !== undefined ? { idempotency_key: idempotencyKey } : {}),
    ...(grants !== undefined && grants !== null ? { grants } : {}),
    remove,
    agent,
    kind: "engineering",
    role_class: roleClass,
    scope,
    constraints: overrides.constraints !== undefined ? String(overrides.constraints) : "",
    goal_key: { intent: slugifyKebab(goal) || slugifyKebab(task) },
    ...(overrides.base !== undefined ? { base: String(overrides.base) } : {}),
    ...(overrides.plan_ref !== undefined ? { plan_ref: String(overrides.plan_ref) } : {}),
    ...(overrides.resume_session !== undefined ? { resume_session: String(overrides.resume_session) } : {}),
  }
  return { ok: true, compiled }
}


// ───────────────────────── D12 前置1 / Task 4：legacy outcome → D2 用户级结果信封 ─────────────────────────

export interface LegacyOutcomeEnvelopeInput {
  outcome: LegacyOutcome
  verified?: boolean
  interruptedSource?: InterruptedSource
  hasVerifiableEvidence?: boolean
  /** 用户级摘要（必需字段）。 */
  summary: string
  /** RFC3339 观测时刻（必需；非法 ⇒ fail-closed）。 */
  observedAt: string
  /** 风险文案（如 force 路径「槽位已释放但未确认停机」）。 */
  riskText?: string
  /**
   * 调用方的**权威终态判定**（覆盖由 outcome 推导的默认值）。
   *
   * ⚠ 只在「终态事实已由权威来源确认、但 outcome 语义不足以推导」时使用
   *   （例：D3 状态面观测到 `terminal`，但无法区分「取消」与「自然结束」⇒ 交付证据不可判）。
   *   不得用它把**非终态**说成终态。
   * ⚠ 反向（`terminal:false` 把已推导出的真终态**下调**为非终态）只允许作 **fail-closed** 用法
   *   （证据不足 ⇒ 不呈现终态）；不得用它把**已确认的终态**说成非终态而掩盖事实。
   */
  terminal?: boolean
  /** D13.2 交付证据通道：给出且非 `null` ⇒ 信封携带 `delivery_evidence`；缺省 ⇒ 省略（不可用）。 */
  deliveryEvidence?: DeliveryEvidence | null
  /** 未决问题（可选；缺省见 `open_questions` 默认规则）。 */
  openQuestions?: string[]
}

/**
 * `unverified` 的**询问义务**（`ADR-delegate-delivery-evidence` D1 消费方契约）：不得当完成、
 * 不得断言「没有产出」，并**问用户重试还是换做法**。`unverified` / `no_work_evidence` ⇒ envelope 的
 * `open_questions` 至少含本问句（调用方未显式给 `openQuestions` 时默认写入）。
 */
export const UNVERIFIED_USER_QUESTION = "重试还是换做法？"

export type LegacyOutcomeEnvelopeResult =
  | { submit: "rejected" }
  | { ok: true; envelope: Record<string, unknown>; d3State?: TaskState }
  | { ok: false; errors: string[] }

/**
 * `delegate` = submit+wait 的 D2 信封最小映射（D6 / contract §3）：
 * - `busy` ⇒ submit rejected（无 handle、不排队；**不**生成 D2 信封）
 * - succeeded∧verified ⇒ completed/verified；unverified/no_work_evidence ⇒ partial/unverified；
 *   failed ⇒ failed；unknown ⇒ verification=unknown（user_outcome 取 partial，不伪装完成）
 * - interrupted 按控制意图分支：suspend ⇒ terminal=false；cancel/force/tombstone/vanished ⇒ terminal failed/unknown
 * - provenance 恒 `backend_self_report`（adapter 不得写 `host_observed`）；observed_at 非法 ⇒ fail-closed
 */
export function buildEnvelopeFromLegacyOutcome(input: LegacyOutcomeEnvelopeInput): LegacyOutcomeEnvelopeResult {
  const mapped = mapLegacyOutcome({
    outcome: input.outcome,
    verified: input.verified,
    ...(input.interruptedSource ? { interruptedSource: input.interruptedSource } : {}),
    ...(input.hasVerifiableEvidence ? { hasVerifiableEvidence: true } : {}),
  })
  if (mapped.submit === "rejected") return { submit: "rejected" }

  // D2/D12：unknown / 来源不明 interrupted **不得**生成终态信封（terminal=false）；
  // 仅明确映射为终态（cancel/force/tombstone/vanished、succeeded/unverified/failed）才 terminal=true。
  // ⚠ 调用方给出的权威终态判定（`terminal`）优先于推导值 —— 但只允许「确认是终态」方向的覆盖。
  const derivedTerminal =
    mapped.terminal === true
      ? true
      : mapped.terminal === false
        ? false
        : input.outcome === "unknown" || input.outcome === "interrupted"
          ? false
          : true
  const terminal = input.terminal === true ? true : input.terminal === false ? false : derivedTerminal
  const userOutcome = mapped.user_outcome ?? "partial"
  const verification = mapped.verification ?? "unknown"
  const risks: string[] = []
  if (input.riskText) risks.push(input.riskText)
  else if (mapped.riskText) risks.push(mapped.riskText)

  const unverified = userOutcome === "partial" && verification === "unverified"
  const openQuestions = input.openQuestions ?? (unverified ? [UNVERIFIED_USER_QUESTION] : [])
  const envelope: Record<string, unknown> = {
    schema_version: SCHEMA_VERSION,
    user_outcome: userOutcome,
    terminal,
    summary: input.summary,
    decisions: [],
    open_questions: openQuestions,
    risks,
    needs_user_decision: [],
    verification,
    provenance: "backend_self_report",
    observed_at: input.observedAt,
    ...(input.deliveryEvidence !== undefined ? { delivery_evidence: input.deliveryEvidence } : {}),
  }
  const v = validateEnvelope(envelope)
  if (!v.ok) return { ok: false, errors: v.errors }
  return { ok: true, envelope, ...(mapped.d3State ? { d3State: mapped.d3State } : {}) }
}
