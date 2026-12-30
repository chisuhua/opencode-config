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
import path from "node:path"

import { normalizeScopePath } from "./delegate-core.ts"
import {
  HANDOFF_POINTERS_BEGIN,
  HANDOFF_POINTERS_END,
  buildNodeScope,
  composeHandoffPointerBlock,
  isValidNodeId,
} from "./pipeline-orchestration-check.ts"
import {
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

// ── 管线计划（PipelinePlan）与 runner 纯核（ADR-front-pipeline-orchestration v3 D1.6）──

export const MAX_PIPELINE_NODES = 8

export interface PipelineNodeSpec {
  task: string
  goal: string
  acceptance: string
  scope?: string[]
  slug?: string
}
export interface PipelinePlan {
  nodes: PipelineNodeSpec[]
}
export interface ValidatedPipelineNode {
  nodeId: string
  spec: PipelineNodeSpec
  extraScope: string[]
}
export type ValidatePipelinePlanResult =
  | { ok: true; nodes: ValidatedPipelineNode[] }
  | { ok: false; reason: string }

export interface PipelinePlanContext {
  workRoot: string
  runRoot: string
  /** 符号链接归一（默认恒等 ⇒ 纯函数；调用方传 realpathNearest） */
  resolveReal?: (abs: string) => string
  /** 外层用户已授权 scope（可选；给了则每个 scope 项必须被其中之一包含） */
  outerScope?: string[]
}

export function derivePipelineNodeId(index: number): string {
  return `n${index + 1}`
}

const isWithinPath = (child: string, parent: string): boolean => {
  const rel = path.relative(path.resolve(parent), path.resolve(child))
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel)
}

function scopeItemProblem(
  raw: string,
  ctx: PipelinePlanContext,
  nodeId: string,
  allNodeIds: string[],
): string | null {
  if (typeof raw !== "string" || raw.trim() === "") return "scope 项为空"
  const norm = normalizeScopePath(ctx.workRoot, raw)
  if (norm === null) return `scope 项在工程外或不可归一: ${raw}`
  if (norm === "." || norm === "") return "scope 项指向全工程根"
  const real = (ctx.resolveReal ?? ((p: string) => p))(path.resolve(ctx.workRoot, norm))
  const realWork = (ctx.resolveReal ?? ((p: string) => p))(path.resolve(ctx.workRoot))
  const realRun = (ctx.resolveReal ?? ((p: string) => p))(path.resolve(ctx.runRoot))
  if (real !== realWork && !isWithinPath(real, realWork)) return `scope 项经解析后逃逸 workRoot: ${raw}`
  // 不得等于 run 根或为其祖先
  if (real === realRun || isWithinPath(realRun, real)) return `scope 项为 run 根或其祖先: ${raw}`
  // 不得与任何其它节点目录重叠（相等/祖先/后代，含其内部文件）
  for (const other of allNodeIds) {
    if (other === nodeId) continue
    const otherDir = (ctx.resolveReal ?? ((p: string) => p))(path.resolve(ctx.runRoot, other))
    if (real === otherDir || isWithinPath(real, otherDir) || isWithinPath(otherDir, real)) {
      return `scope 项与其它节点目录重叠（${other}）: ${raw}`
    }
  }
  // ⚠ C 修订 D1.6：位于 <run-root>/ 内时，必须等于/位于本节点目录 <run-root>/<nodeId> 内
  //   （<run-root>/shared/ 等非本节点目录一律拒 —— 防 listNodeDirs 污染 + 共享暂存侧信道）
  const ownNodeDir = (ctx.resolveReal ?? ((p: string) => p))(path.resolve(ctx.runRoot, nodeId))
  if (isWithinPath(real, realRun) || real === realRun) {
    if (!(real === ownNodeDir || isWithinPath(real, ownNodeDir))) {
      return `scope 项位于 run 根内但非本节点目录: ${raw}`
    }
  }
  if (ctx.outerScope && ctx.outerScope.length > 0) {
    const okOuter = ctx.outerScope.some((o) => {
      const on = normalizeScopePath(ctx.workRoot, o)
      if (on === null) return false
      const oa = path.resolve(ctx.workRoot, on)
      return real === oa || isWithinPath(real, oa)
    })
    if (!okOuter) return `scope 项超出外层授权 scope: ${raw}`
  }
  return null
}

/** 启动前计划静态校验（全部副作用之前；fail-closed）。 */
export function validatePipelinePlan(plan: unknown, ctx: PipelinePlanContext): ValidatePipelinePlanResult {
  if (!plan || typeof plan !== "object" || Array.isArray(plan)) return { ok: false, reason: "plan 不是对象" }
  const nodesRaw = (plan as any).nodes
  if (!Array.isArray(nodesRaw)) return { ok: false, reason: "plan.nodes 不是数组" }
  if (nodesRaw.length === 0) return { ok: false, reason: "空计划（nodes 为空）" }
  if (nodesRaw.length > MAX_PIPELINE_NODES) return { ok: false, reason: `nodes 超过上限 ${MAX_PIPELINE_NODES}` }
  const nodeIds = nodesRaw.map((_: unknown, i: number) => derivePipelineNodeId(i))
  const out: ValidatedPipelineNode[] = []
  for (let i = 0; i < nodesRaw.length; i++) {
    const n = nodesRaw[i]
    const nodeId = nodeIds[i]
    if (!n || typeof n !== "object" || Array.isArray(n)) return { ok: false, reason: `${nodeId}: 节点不是对象` }
    if (Object.prototype.hasOwnProperty.call(n, "node_id")) {
      return { ok: false, reason: `${nodeId}: 输入不得夹带 node_id（node_id 由 runner 派生）` }
    }
    for (const k of ["task", "goal", "acceptance"] as const) {
      const v = (n as any)[k]
      if (typeof v !== "string" || v.trim() === "") return { ok: false, reason: `${nodeId}: ${k} 必须为非空字符串` }
    }
    if ((n as any).scope !== undefined) {
      const s = (n as any).scope
      if (!Array.isArray(s) || s.length === 0 || !s.every((x: unknown) => typeof x === "string" && x.trim() !== "")) {
        return { ok: false, reason: `${nodeId}: scope 必须为非空字符串数组` }
      }
    }
    if ((n as any).slug !== undefined) {
      if (typeof (n as any).slug !== "string" || !isValidNodeId((n as any).slug)) {
        return { ok: false, reason: `${nodeId}: slug 非法（须过 isValidNodeId）` }
      }
    }
    const extraScope: string[] = (n as any).scope ?? []
    for (const item of extraScope) {
      const p = scopeItemProblem(item, ctx, nodeId, nodeIds)
      if (p) return { ok: false, reason: `${nodeId}: ${p}` }
    }
    out.push({ nodeId, spec: n as PipelineNodeSpec, extraScope })
  }
  return { ok: true, nodes: out }
}

export interface PipelineUpstreamRef {
  nodeId: string
  resultSha256: string
}

/**
 * `node.goal` 是基础目标；最终 Brief.goal 追加确定性交接块（上游 manifest 指针 + 唯一摘要 token）。
 * 交接块用**固定起止标记**包裹（AC-7：checker 的 `input_ref_pointer_mismatch` 只扫描块内指针，
 * 基础 goal 里自然提及的 `manifest.md` 不进扫描域）。
 */
export function buildNodeGoal(baseGoal: string, upstream: PipelineUpstreamRef[]): string {
  if (upstream.length === 0) return baseGoal
  const block = composeHandoffPointerBlock(upstream)
  return `${baseGoal}\n\n${block}`
}

export const PIPELINE_NODE_PROTOCOL = [
  "",
  "[管线产物协议]",
  "在本节点目录写 RESULT.md（九节：1 标识 / 2 输入 / 3 输出 / 4 验收 / 5 决策 / 6 假设 / 7 开放问题 / 8 失败与未覆盖 / 9 下游契约）与 manifest.md（node_id / run_id / result_path: RESULT.md / version / dispatch_id / result_sha256 / decision_ids）。",
  "§1 写 node_id、run_id、dispatch_id；§2 写 input_refs 四段行 `- <上游 node_id> :: <上游 node_id>/manifest.md :: v1 :: <64hex>`（首节点写 `- (none)`）；§4 写 `- <判据> :: PASS|FAIL :: <证据>`；§5 写 `- D1 :: ...`；§9 回指上游决策；非首节点写 brief-received.md。",
  `brief-received.md 是完整简报副本，必须原样包含 goal 中的固定交接指针块（以 \`${HANDOFF_POINTERS_BEGIN}\` 与 \`${HANDOFF_POINTERS_END}\` 两行包裹，块内每行 \`- <上游 node_id>/manifest.md :: result_sha256=<64hex>\`）；块外不得写裸 manifest 指针。`,
  "不得把上游正文搬进简报；只带指针与摘要 token。",
].join("\n")

export interface ComposedNodeBrief {
  nodeId: string
  task: string
  goal: string
  acceptance: string
  scope: string[]
}

export function composeNodeBrief(
  spec: PipelineNodeSpec,
  nodeId: string,
  runRoot: string,
  upstream: PipelineUpstreamRef[],
): ComposedNodeBrief {
  return {
    nodeId,
    task: spec.task + PIPELINE_NODE_PROTOCOL,
    goal: buildNodeGoal(spec.goal, upstream),
    acceptance: spec.acceptance + PIPELINE_NODE_PROTOCOL,
    scope: buildNodeScope(runRoot, nodeId, spec.scope ?? []),
  }
}

// ── runner 主循环（依赖注入纯核；真实接线由 adapter 调用方提供 deps） ──────

export interface PipelineGateLike {
  gate: "clear" | "blocking"
  blocking: number
  unobserved: number
}

export interface PipelineRunnerDeps {
  runRoot: string
  dispatchNode(input: { nodeId: string; brief: ComposedNodeBrief }): Promise<{ outcome: string }>
  /** 必须显式传 ledger 的 checkJoin 包装（D1.6：report.gate === "blocking" 即停） */
  checkJoin(upstreamIds: string[]): PipelineGateLike
  /** 刚完成节点 RESULT 的实际 input_refs 上游集合（null = 不可读 ⇒ 视为不符） */
  readConsumedUpstreams(nodeId: string): string[] | null
  resultSha256Of(nodeId: string): string | undefined
  isStopped(): boolean
  onBlockedGate?(report: PipelineGateLike): void
}

export type PipelineRunStatus = "completed" | "blocked" | "stopped" | "input_refs_mismatch"
export interface PipelineRunResult {
  status: PipelineRunStatus
  executed: string[]
  lastNode?: string
  detail?: string
}

export async function runPipelineCore(
  deps: PipelineRunnerDeps,
  nodes: ValidatedPipelineNode[],
): Promise<PipelineRunResult> {
  const executed: string[] = []
  const upstreamRefs: PipelineUpstreamRef[] = []
  for (const node of nodes) {
    if (deps.isStopped()) return { status: "stopped", executed }
    const upstreamIds = upstreamRefs.map((u) => u.nodeId)
    const report = deps.checkJoin(upstreamIds)
    if (report.gate === "blocking") {
      deps.onBlockedGate?.(report)
      return { status: "blocked", executed, lastNode: node.nodeId, detail: "join gate blocking" }
    }
    const brief = composeNodeBrief(node.spec, node.nodeId, deps.runRoot, upstreamRefs)
    const r = await deps.dispatchNode({ nodeId: node.nodeId, brief })
    // 控制动作（cancel/suspend）在节点执行中到达 ⇒ 收口为 stopped（不等 outcome 判定）
    if (deps.isStopped()) return { status: "stopped", executed, lastNode: node.nodeId }
    if (r.outcome !== "succeeded") {
      return { status: "blocked", executed, lastNode: node.nodeId, detail: `node outcome: ${r.outcome}` }
    }
    const consumed = deps.readConsumedUpstreams(node.nodeId)
    const want = [...upstreamIds].sort().join(",")
    const got = consumed === null ? "\u0000" : [...consumed].sort().join(",")
    if (got !== want) {
      return {
        status: "input_refs_mismatch",
        executed,
        lastNode: node.nodeId,
        detail: "actual input_refs != declared upstream",
      }
    }
    const sha = deps.resultSha256Of(node.nodeId)
    if (!sha) return { status: "blocked", executed, lastNode: node.nodeId, detail: "missing result sha" }
    upstreamRefs.push({ nodeId: node.nodeId, resultSha256: sha })
    executed.push(node.nodeId)
  }
  return { status: "completed", executed, lastNode: executed[executed.length - 1] }
}
