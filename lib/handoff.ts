/**
 * handoff —— 第二刀（ADR-model-fallback-handoff-tier）的交接核心。
 *
 * 四个落点（规格 §4）：
 *   - 材料：`<stateRoot>/.rddf/state/handoff/<sid>.json`
 *   - 墓碑：`<stateRoot>/.rddf/state/handoff-tombstone/<sid>.json`
 *   - 收尾态：`<stateRoot>/.rddf/state/free-phase/<sid>.json`
 *   - 幂等锁：`<stateRoot>/.rddf/state/handoff-marker/<sid>.json`
 *
 * ⚠ 本文件不持有 `.role.lock` 跨 `await`（withLock 同步 + 10s 硬超时 + 非重入）。
 */
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"

import { withLock, writeJsonAtomic, writeSessionRolePartitionLocked } from "./delegate-core.ts"
import type { ModelRef } from "./model-fallback-core.ts"
import { ROLES, readSessionPartition, type Role } from "./role-identity.ts"
import { claimsPath, leaseKey, readClaims, roleLockDir, type LeaseClaim, type LeaseFile } from "./role-lease.ts"

const STATE_REL = path.join(".rddf", "state")

export function handoffDir(stateRoot: string): string {
  return path.join(stateRoot, STATE_REL, "handoff")
}

export function tombstoneDir(stateRoot: string): string {
  return path.join(stateRoot, STATE_REL, "handoff-tombstone")
}

export function freePhaseDir(stateRoot: string): string {
  return path.join(stateRoot, STATE_REL, "free-phase")
}

export function markerDir(stateRoot: string): string {
  return path.join(stateRoot, STATE_REL, "handoff-marker")
}

/** session id 只允许安全字符（防路径穿越；宿主 sid 恒形如 `ses_...`）。 */
function safeSid(sid: string): boolean {
  return typeof sid === "string" && /^[A-Za-z0-9._-]+$/.test(sid) && sid !== "." && sid !== ".."
}

export function handoffMaterialPath(stateRoot: string, sid: string): string {
  return path.join(handoffDir(stateRoot), `${sid}.json`)
}

export function tombstonePath(stateRoot: string, sid: string): string {
  return path.join(tombstoneDir(stateRoot), `${sid}.json`)
}

export function freePhasePath(stateRoot: string, sid: string): string {
  return path.join(freePhaseDir(stateRoot), `${sid}.json`)
}

export function markerPath(stateRoot: string, sid: string): string {
  return path.join(markerDir(stateRoot), `${sid}.json`)
}

function writeJsonFile(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeJsonAtomic(file, value, { cleanupOnError: true })
}

function readJsonFile(file: string): { status: "absent" | "ok" | "corrupt"; value?: any } {
  let raw: string
  try {
    raw = readFileSync(file, "utf8")
  } catch (e: any) {
    return { status: e?.code === "ENOENT" ? "absent" : "corrupt" }
  }
  try {
    const value = JSON.parse(raw)
    return value && typeof value === "object" ? { status: "ok", value } : { status: "corrupt" }
  } catch {
    return { status: "corrupt" }
  }
}

// ════════════════════════════════════════════════════════════════════════
// 墓碑（D11）
// ════════════════════════════════════════════════════════════════════════

export interface Tombstone {
  schema: "handoff-tombstone-v1"
  sid: string
  handed_to: string
  at: string
}

/**
 * 墓碑读点（D11）：**文件存在即墓碑**（内容损坏也不放行 ⇒ fail-closed）。
 * 读不到但错误不是 ENOENT（权限等）⇒ 保守判 true。
 */
export function isTombstoned(stateRoot: string, sid: string): boolean {
  if (!stateRoot || !safeSid(sid)) return false
  try {
    readFileSync(tombstonePath(stateRoot, sid))
    return true
  } catch (e: any) {
    return e?.code !== "ENOENT"
  }
}

export function writeTombstone(stateRoot: string, tombstone: Tombstone): void {
  if (!safeSid(tombstone.sid)) throw new Error(`handoff: 非法 session id「${tombstone.sid}」`)
  writeJsonFile(tombstonePath(stateRoot, tombstone.sid), tombstone)
}

// ════════════════════════════════════════════════════════════════════════
// 材料 JSON（D4）
// ════════════════════════════════════════════════════════════════════════

/** 材料来源：`auto` = free 收尾档自动交接；`manual` = `/handoff-save` 手动保存（待 `/handoff-resume` 接管）。 */
export type HandoffOrigin = "auto" | "manual"

export interface HandoffMaterial {
  schema: "handoff-v1"
  /** 缺省（存量材料）按 `auto` 处理 */
  origin?: HandoffOrigin
  from_session: string
  to_session: string | null
  /** 保存时所在 `workRoot`（手动材料记；接管时须同一 workRoot，否则租约键对不上） */
  work_root?: string
  agent: string
  role: string
  handoff_model: string
  handoff_depth: number
  generated_at: string
  git: { base: string; status: unknown[] }
  context: { recent_requests: unknown[]; tool_calls: unknown[] }
  summary: string
  tasks: unknown[]
  governance_tasks: unknown[]
}

export interface BuildHandoffMaterialInput {
  fromSession: string
  agent: string
  role: string
  handoffModel: string
  handoffDepth: number
  origin?: HandoffOrigin
  /** 手动保存用来记 `work_root`（自动路径不记） */
  workRoot?: string
  generatedAt?: string
  git?: { base?: string; status?: unknown[] }
  context?: { recent_requests?: unknown[]; tool_calls?: unknown[] }
  summary?: string
  tasks?: unknown[]
  governanceTasks?: unknown[]
}

export function buildHandoffMaterial(input: BuildHandoffMaterialInput): HandoffMaterial {
  return {
    schema: "handoff-v1",
    origin: input.origin ?? "auto",
    from_session: input.fromSession,
    to_session: null,
    ...(input.workRoot ? { work_root: path.resolve(input.workRoot) } : {}),
    agent: input.agent,
    role: input.role,
    handoff_model: input.handoffModel,
    handoff_depth: input.handoffDepth,
    generated_at: input.generatedAt ?? new Date().toISOString(),
    git: { base: input.git?.base ?? "", status: Array.isArray(input.git?.status) ? [...input.git!.status!] : [] },
    context: {
      recent_requests: Array.isArray(input.context?.recent_requests) ? [...input.context!.recent_requests!] : [],
      tool_calls: Array.isArray(input.context?.tool_calls) ? [...input.context!.tool_calls!] : [],
    },
    summary: typeof input.summary === "string" ? input.summary : "",
    tasks: Array.isArray(input.tasks) ? [...input.tasks] : [],
    governance_tasks: Array.isArray(input.governanceTasks) ? [...input.governanceTasks] : [],
  }
}

export function writeHandoffMaterial(stateRoot: string, material: HandoffMaterial): void {
  if (!safeSid(material.from_session)) throw new Error(`handoff: 非法 session id「${material.from_session}」`)
  writeJsonFile(handoffMaterialPath(stateRoot, material.from_session), material)
}

export function readHandoffMaterial(stateRoot: string, sid: string): HandoffMaterial | null {
  if (!safeSid(sid)) return null
  const r = readJsonFile(handoffMaterialPath(stateRoot, sid))
  return r.status === "ok" ? (r.value as HandoffMaterial) : null
}

/** 第二次写：`create` 之后**只回填 `to_session`**（保留其余字段）。 */
export function backfillToSession(stateRoot: string, fromSid: string, toSid: string): void {
  const material = readHandoffMaterial(stateRoot, fromSid)
  if (!material) throw new Error(`handoff: 材料不存在（${fromSid}）⇒ 无法回填 to_session`)
  const next: HandoffMaterial = { ...material, to_session: toSid }
  writeJsonFile(handoffMaterialPath(stateRoot, fromSid), next)
}

/** 前任交接深度（`to_session === sid` 的材料里的 `handoff_depth`；无 ⇒ 0）。 */
export function readHandoffDepthFor(stateRoot: string, sid: string): number {
  const dir = handoffDir(stateRoot)
  let max = 0
  try {
    for (const file of readdirSync(dir)) {
      if (!file.endsWith(".json")) continue
      const m = readJsonFile(path.join(dir, file))
      if (m.status === "ok" && m.value?.to_session === sid && typeof m.value?.handoff_depth === "number") {
        max = Math.max(max, m.value.handoff_depth)
      }
    }
  } catch {
    /* 目录不存在 ⇒ 0 */
  }
  return max
}

// ════════════════════════════════════════════════════════════════════════
// 手动接力（`/handoff-save` → `/handoff-resume`）—— 语义产出与自动收尾解绑
//
// - **保存**只写材料（JSON 真源 + `.md` 人读简报）；**不动租约 / 不建会话 / 不切模型 / 不写墓碑 / 不动收尾态**
//   ⇒ 旧会话照常可写（当前模型还能工作时由它产出手写语义，而不是交给 free 模型）。
// - **接管**把 `runHandoff` 的提交段（分区写 + 租约改指 + 墓碑）复用到「新会话 = 用户自己开的那一个」。
// - **互斥**：该旧会话有 pending manual 材料时，自动路径**让位**（不冻结、不派发）。
// - **上限**：`MAX_HANDOFF_DEPTH` 只约束自动路径；手动路径受「一个旧会话只交接一次」（墓碑）约束，
//   深度**照实记录**（手动链走深后，尾会话的自动交接会因 depth 超限被关掉 —— fail-safe 方向）。
// ════════════════════════════════════════════════════════════════════════

/** 人读简报落点：与 JSON 真源同目录（`.md` 不参与任何判定）。 */
export function handoffBriefingPath(stateRoot: string, sid: string): string {
  return path.join(handoffDir(stateRoot), `${sid}.md`)
}

function renderBriefingList(items: unknown[]): string {
  if (!Array.isArray(items) || items.length === 0) return "（无）"
  return items.map((it, i) => `${i + 1}. ${typeof it === "string" ? it : JSON.stringify(it)}`).join("\n")
}

/** 人读简报（可跨机粘贴）；**机器真源仍是同目录的 `<旧 sid>.json`**。 */
export function renderHandoffMarkdown(m: HandoffMaterial): string {
  const git = Array.isArray(m.git?.status) && m.git.status.length > 0 ? renderBriefingList(m.git.status) : "（无）"
  return [
    `# Handoff 简报（手动保存 / 人读）`,
    ``,
    `> 机器真源 = 同目录 \`${m.from_session}.json\`；本 .md 只是人读简报，不参与任何判定。`,
    ``,
    `| 字段 | 值 |`,
    `|---|---|`,
    `| 旧会话 | \`${m.from_session}\` |`,
    `| 角色 | ${m.role} |`,
    `| 模型 | ${m.handoff_model} |`,
    `| 交接深度 | ${m.handoff_depth} |`,
    `| 生成时间 | ${m.generated_at} |`,
    ``,
    `## 摘要（summary）`,
    ``,
    m.summary || "（无）",
    ``,
    `## 剩余任务（tasks）`,
    ``,
    renderBriefingList(m.tasks),
    ``,
    `## 治理面移交项（governance_tasks）`,
    ``,
    renderBriefingList(m.governance_tasks),
    ``,
    `## git 状态快照`,
    ``,
    git,
    ``,
  ].join("\n")
}

export function writeHandoffBriefing(stateRoot: string, sid: string, markdown: string): void {
  if (!safeSid(sid)) throw new Error(`handoff: 非法 session id「${sid}」`)
  const file = handoffBriefingPath(stateRoot, sid)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileAtomicUtf8(file, markdown)
}

function writeFileAtomicUtf8(file: string, text: string): void {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
  try {
    writeFileSync(tmp, text, "utf8")
    renameSync(tmp, file)
  } catch (e) {
    try {
      rmSync(tmp, { force: true })
    } catch {
      /* 清理失败不掩盖原始错误 */
    }
    throw e
  }
}

/** `role.json` 损坏判据（缺失 ⇒ false；解析失败 / 非对象 ⇒ true）。读盘的「安全守卫」：损坏时不得再写分区（会整文件覆盖）。 */
export function isRoleFileCorrupt(stateRoot: string): boolean {
  let raw: string
  try {
    raw = readFileSync(path.join(stateRoot, STATE_REL, "role.json"), "utf8")
  } catch (e: any) {
    return e?.code !== "ENOENT"
  }
  try {
    const doc = JSON.parse(raw)
    return !doc || typeof doc !== "object" || Array.isArray(doc)
  } catch {
    return true
  }
}

/** 自动交接是否在途（幂等 marker 仍持有且 TTL 内）—— 保存/让位判据用。 */
export function isHandoffInFlight(stateRoot: string, sid: string, nowMs: number = Date.now()): boolean {
  const m = readHandoffMarker(stateRoot, sid)
  if (m.status !== "ok") return false
  const mk = m.marker!
  if (!mk.holder) return false
  const since = Date.parse(mk.since ?? "")
  return mk.ttl > 0 && Number.isFinite(since) && nowMs - since < mk.ttl
}

/**
 * 待接管的手动材料判据：`schema === "handoff-v1"` ∧ `origin === "manual"` ∧ `to_session == null` ∧ `from_session` 为字符串。
 *
 * ⚠ schema 也要校验：坏 schema 的材料若判成「pending」⇒ 它会让自动交接无谓让位、而 `resumeHandoff` 又拒接 ⇒ 卡死。
 */
export function isManualPendingMaterial(m: HandoffMaterial | null | undefined): boolean {
  return (
    !!m &&
    m.schema === "handoff-v1" &&
    m.origin === "manual" &&
    m.to_session == null &&
    typeof m.from_session === "string" &&
    m.from_session.length > 0
  )
}

/** 该旧会话是否有待接管的手动材料（自动路径让位判据）；`from_session` 必须与入参一致。 */
export function hasPendingManualHandoff(stateRoot: string, fromSession: string): boolean {
  const m = readHandoffMaterial(stateRoot, fromSession)
  return isManualPendingMaterial(m) && (m as HandoffMaterial).from_session === fromSession
}

export interface PendingManualHandoff {
  from_session: string
  role: string
  generated_at: string
  handoff_depth: number
}

/** 本项目全部待接管的手动材料（按 `generated_at` 降序；缺省参数用最新一份）。 */
export function findPendingManualHandoffs(stateRoot: string): PendingManualHandoff[] {
  const dir = handoffDir(stateRoot)
  let files: string[]
  try {
    files = readdirSync(dir)
  } catch {
    return []
  }
  const out: PendingManualHandoff[] = []
  for (const file of files) {
    if (!file.endsWith(".json")) continue
    const r = readJsonFile(path.join(dir, file))
    if (r.status !== "ok") continue
    const m = r.value as Partial<HandoffMaterial>
    if (!isManualPendingMaterial(m as HandoffMaterial)) continue
    if (isTombstoned(stateRoot, m.from_session as string)) continue
    out.push({
      from_session: m.from_session as string,
      role: String(m.role ?? ""),
      generated_at: String(m.generated_at ?? ""),
      handoff_depth: typeof m.handoff_depth === "number" ? m.handoff_depth : 0,
    })
  }
  out.sort((a, b) => (a.generated_at < b.generated_at ? 1 : a.generated_at > b.generated_at ? -1 : 0))
  return out
}

/** 已接管到该会话的手动材料（`to_session === toSession`；用于重复 `/handoff-resume` 的幂等应答）。 */
export function findManualHandoffResumedTo(stateRoot: string, toSession: string): string | null {
  const dir = handoffDir(stateRoot)
  let files: string[]
  try {
    files = readdirSync(dir)
  } catch {
    return null
  }
  for (const file of files) {
    if (!file.endsWith(".json")) continue
    const r = readJsonFile(path.join(dir, file))
    if (r.status !== "ok") continue
    const m = r.value as Partial<HandoffMaterial>
    if (
      m?.schema === "handoff-v1" &&
      m?.origin === "manual" &&
      m?.to_session === toSession &&
      typeof m.from_session === "string"
    ) {
      return m.from_session
    }
  }
  return null
}

export interface SaveManualHandoffInput {
  stateRoot: string
  /** 工作树根（租约键的一半；缺省 ⇒ stateRoot） */
  workRoot?: string
  fromSession: string
  agent: string
  role: Role
  handoffModel: string
  git?: { base?: string; status?: unknown[] }
  summary?: string
  tasks?: unknown[]
  governanceTasks?: unknown[]
  now?: () => Date
}

export type SaveManualHandoffOutcome =
  | { status: "saved"; materialPath: string; briefingPath: string; handoffDepth: number; notice?: string }
  | { status: "aborted"; reason: string }

/**
 * 手动保存（`/handoff-save`）：写材料（JSON 真源 + `.md` 简报）。
 *
 * **零副作用面**：不写墓碑、不动租约、不建会话、不切模型、不动收尾态标记 ⇒ 旧会话照常可写。
 *
 * 预检（在 `.role.lock` 内做，与自动提交段互斥；任一不过 ⇒ `aborted` 且零写）：
 * ① `role.json` 未损坏（损坏 ⇒ 拒，防后续整文件覆盖）② 旧会话无墓碑 ③ 自动交接不在途（marker 持有中 ⇒ 拒）
 * ④ 旧会话仍是该角色 `active` 租约持有者（与 `resumeHandoff` 同一前提 ⇒ 「存得上就接得了」）。
 * 已 `pending` 的重复保存 ⇒ 覆盖（最后一次为准）。
 */
export function saveManualHandoff(input: SaveManualHandoffInput): SaveManualHandoffOutcome {
  const now = input.now ?? (() => new Date())
  const workRoot = input.workRoot ?? input.stateRoot
  if (!safeSid(input.fromSession)) return { status: "aborted", reason: `非法 session id「${input.fromSession}」` }
  if (!(ROLES as readonly string[]).includes(input.role) || input.role === "no-role") {
    return { status: "aborted", reason: `当前角色「${String(input.role)}」不可继承（no-role）⇒ 不保存手动 handoff 材料` }
  }
  let outcome: SaveManualHandoffOutcome = { status: "aborted", reason: "未执行" }
  withLock(roleLockDir(input.stateRoot), () => {
    if (isRoleFileCorrupt(input.stateRoot)) {
      outcome = { status: "aborted", reason: "role.json 损坏 ⇒ 拒绝保存（fail-closed；请先修复角色文件）" }
      return
    }
    if (isTombstoned(input.stateRoot, input.fromSession)) {
      outcome = { status: "aborted", reason: "该会话已交接（墓碑存在）⇒ 不可再保存 handoff 材料" }
      return
    }
    if (isHandoffInFlight(input.stateRoot, input.fromSession, now().getTime())) {
      outcome = { status: "aborted", reason: "自动交接正在进行中（幂等 marker 持有中）⇒ 暂不保存，稍后重试" }
      return
    }
    const claims = readClaims(input.stateRoot)
    if (claims.corrupt) {
      outcome = { status: "aborted", reason: `role-claims.json 损坏（${claims.reason}）⇒ 拒绝保存` }
      return
    }
    const claim = claims.file.claims[leaseKey(workRoot, input.role)]
    if (!claim || claim.state !== "active" || claim.session_id !== input.fromSession) {
      outcome = {
        status: "aborted",
        reason: `本会话未持有角色「${input.role}」的 active 租约（先完成一次写类工具调用会占用租约），或租约已被接管 ⇒ 不保存`,
      }
      return
    }
    // 覆盖提示：已补偿的自动交接材料（origin=auto）会被本次手动保存整体覆盖（其 to_session 取证回链丢失）
    const existing = readHandoffMaterial(input.stateRoot, input.fromSession)
    const overwriteAuto = !!existing && existing.origin !== "manual"
    // 谱系深度照实记录（手动路径不受 MAX_HANDOFF_DEPTH 约束）
    const depth = readHandoffDepthFor(input.stateRoot, input.fromSession) + 1
    const material = buildHandoffMaterial({
      fromSession: input.fromSession,
      agent: input.agent,
      role: input.role,
      handoffModel: input.handoffModel,
      handoffDepth: depth,
      generatedAt: now().toISOString(),
      git: input.git,
      summary: input.summary,
      tasks: input.tasks,
      governanceTasks: input.governanceTasks ?? [],
      origin: "manual",
      workRoot,
    })
    writeHandoffMaterial(input.stateRoot, material)
    writeHandoffBriefing(input.stateRoot, input.fromSession, renderHandoffMarkdown(material))
    outcome = {
      status: "saved",
      materialPath: handoffMaterialPath(input.stateRoot, input.fromSession),
      briefingPath: handoffBriefingPath(input.stateRoot, input.fromSession),
      handoffDepth: depth,
      ...(overwriteAuto
        ? { notice: "原有自动交接材料（origin=auto）已被本次手动保存覆盖（原 to_session 回链丢失）" }
        : {}),
    }
  })
  return outcome
}

/**
 * 撤销待接管的手动材料（`/handoff-save --discard`）：只删 `origin=manual ∧ to_session=null` 的
 * 材料 JSON 与同名 `.md` 简报。不动租约 / 墓碑 / 收尾态。
 */
export function discardManualHandoff(
  stateRoot: string,
  fromSession: string,
): { ok: boolean; reason?: string } {
  if (!safeSid(fromSession)) return { ok: false, reason: `非法 session id「${fromSession}」` }
  let res: { ok: boolean; reason?: string } = { ok: false, reason: "没有待接管的手动 handoff 材料" }
  withLock(roleLockDir(stateRoot), () => {
    const m = readHandoffMaterial(stateRoot, fromSession)
    if (!isManualPendingMaterial(m) || m!.from_session !== fromSession) return
    try {
      rmSync(handoffMaterialPath(stateRoot, fromSession), { force: true })
    } catch (e: any) {
      res = { ok: false, reason: `删除材料失败：${String(e?.message ?? e)}` }
      return
    }
    try {
      rmSync(handoffBriefingPath(stateRoot, fromSession), { force: true })
    } catch {
      /* 简报是附带件：删失败不影响撤销 */
    }
    res = { ok: true }
  })
  return res
}

// ════════════════════════════════════════════════════════════════════════
// 收尾态标记（D12）
// ════════════════════════════════════════════════════════════════════════

export interface FreePhaseMarker {
  schema: "free-phase-v1"
  sid: string
  since: string
  model: string
}

export function writeFreePhaseMarker(
  stateRoot: string,
  sid: string,
  model: string,
  now: () => Date = () => new Date(),
): void {
  if (!safeSid(sid)) throw new Error(`handoff: 非法 session id「${sid}」`)
  const marker: FreePhaseMarker = { schema: "free-phase-v1", sid, since: now().toISOString(), model }
  writeJsonFile(freePhasePath(stateRoot, sid), marker)
}

export function readFreePhaseMarker(
  stateRoot: string,
  sid: string,
): { status: "absent" | "present" | "unreadable"; marker?: FreePhaseMarker } {
  if (!safeSid(sid)) return { status: "unreadable" }
  const r = readJsonFile(freePhasePath(stateRoot, sid))
  if (r.status === "absent") return { status: "absent" }
  if (r.status === "corrupt") return { status: "unreadable" }
  if (typeof r.value?.since !== "string") return { status: "unreadable" }
  return { status: "present", marker: r.value as FreePhaseMarker }
}

/** 写门读它：**文件存在即冻结**；损坏 / 不可读 ⇒ fail-closed（D6）。 */
export function isFreePhaseFrozen(stateRoot: string, sid: string): boolean {
  return readFreePhaseMarker(stateRoot, sid).status !== "absent"
}

export function removeFreePhase(stateRoot: string, sid: string): void {
  if (!safeSid(sid)) return
  try {
    rmSync(freePhasePath(stateRoot, sid), { force: true })
  } catch {
    /* 删除失败不掩盖原始错误 */
  }
}

/**
 * 冻结超时终态（D10 ③）：自标记写入起超过 `freezeTimeoutMs` ⇒ 删除标记（**不论是否有在途尝试**）。
 * 不可读标记不做超时（判不出 since ⇒ 保持 fail-closed）。
 */
export function expireFreePhaseIfStale(
  stateRoot: string,
  sid: string,
  freezeTimeoutMs: number,
  now: () => Date = () => new Date(),
): boolean {
  const r = readFreePhaseMarker(stateRoot, sid)
  if (r.status !== "present") return false
  const since = Date.parse(r.marker!.since)
  if (!Number.isFinite(since)) return false
  if (now().getTime() - since > freezeTimeoutMs) {
    removeFreePhase(stateRoot, sid)
    return true
  }
  return false
}

// ════════════════════════════════════════════════════════════════════════
// 交接可行性预检（D9）—— 全过才冻结
// ════════════════════════════════════════════════════════════════════════

export interface HandoffFeasibility {
  enabled: boolean
  pairReadable: boolean
  role: string | null | undefined
  leaseHolderOk: boolean
  limitsOk: boolean
  isBuildMainSession: boolean
}

export function checkHandoffFeasibility(f: HandoffFeasibility): { ok: boolean; failures: string[] } {
  const failures: string[] = []
  if (!f.enabled) failures.push("handoff.enabled=false")
  if (!f.pairReadable) failures.push("pair.json 不可读")
  if (typeof f.role !== "string" || !(ROLES as readonly string[]).includes(f.role) || f.role === "no-role") {
    failures.push("旧会话角色不可继承（读不到 / no-role）")
  }
  if (!f.leaseHolderOk) failures.push("租约持有者不是本会话或非 active")
  if (!f.limitsOk) failures.push("深度 / 频率 / 尝试次数超限")
  if (!f.isBuildMainSession) failures.push("非 build 主会话")
  return { ok: failures.length === 0, failures }
}

/** 预检全过 ⇒ 写收尾态标记；任一不过 ⇒ **不冻结**（不写标记）。 */
export function enterFreePhase(
  stateRoot: string,
  sid: string,
  model: string,
  feasibility: HandoffFeasibility,
  opts: { now?: () => Date } = {},
): { frozen: boolean; failures: string[] } {
  const check = checkHandoffFeasibility(feasibility)
  if (!check.ok) return { frozen: false, failures: check.failures }
  writeFreePhaseMarker(stateRoot, sid, model, opts.now)
  return { frozen: true, failures: [] }
}

// ════════════════════════════════════════════════════════════════════════
// 幂等 marker（D5）
// ════════════════════════════════════════════════════════════════════════

export interface HandoffMarker {
  holder: string | null
  since: string | null
  ttl: number
  attempts: number
  window: string[]
}

export const HANDOFF_MAX_ATTEMPTS = 2
export const HANDOFF_FREQUENCY_WINDOW_MS = 60 * 60 * 1000
export const HANDOFF_FREQUENCY_MAX = 3
export const HANDOFF_MARKER_TTL_MS = 10 * 60 * 1000

function normalizeMarker(value: any): HandoffMarker {
  return {
    holder: typeof value?.holder === "string" ? value.holder : null,
    since: typeof value?.since === "string" ? value.since : null,
    ttl: typeof value?.ttl === "number" ? value.ttl : 0,
    attempts: typeof value?.attempts === "number" ? value.attempts : 0,
    window: Array.isArray(value?.window) ? value.window.filter((x: unknown) => typeof x === "string") : [],
  }
}

export function readHandoffMarker(
  stateRoot: string,
  sid: string,
): { status: "absent" | "ok" | "corrupt"; marker?: HandoffMarker } {
  if (!safeSid(sid)) return { status: "corrupt" }
  const r = readJsonFile(markerPath(stateRoot, sid))
  if (r.status === "absent") return { status: "absent" }
  if (r.status === "corrupt") return { status: "corrupt" }
  return { status: "ok", marker: normalizeMarker(r.value) }
}

export function writeHandoffMarker(stateRoot: string, sid: string, marker: HandoffMarker): void {
  if (!safeSid(sid)) throw new Error(`handoff: 非法 session id「${sid}」`)
  writeJsonFile(markerPath(stateRoot, sid), marker)
}

export interface AcquireMarkerOptions {
  now?: () => Date
  ttlMs?: number
  frequencyWindowMs?: number
  frequencyMax?: number
  maxAttempts?: number
}

/**
 * 取幂等 marker（盘级 ⇒ 跨进程）。
 * - 持有者仍在 TTL 内 ⇒ 拒；
 * - `attempts >= maxAttempts` ⇒ 拒（上限 2）；
 * - 频率窗口内次数 >= frequencyMax ⇒ 拒；
 * - 已有墓碑 ⇒ 拒（同一旧会话只产生一个新会话）。
 */
export function acquireHandoffMarker(
  stateRoot: string,
  sid: string,
  opts: AcquireMarkerOptions = {},
): { ok: boolean; reason?: string; marker?: HandoffMarker } {
  if (isTombstoned(stateRoot, sid)) return { ok: false, reason: "该会话已交接（墓碑存在）" }
  const now = opts.now ?? (() => new Date())
  const nowIso = now().toISOString()
  const ttlMs = opts.ttlMs ?? HANDOFF_MARKER_TTL_MS
  const freqWindowMs = opts.frequencyWindowMs ?? HANDOFF_FREQUENCY_WINDOW_MS
  const freqMax = opts.frequencyMax ?? HANDOFF_FREQUENCY_MAX
  const maxAttempts = opts.maxAttempts ?? HANDOFF_MAX_ATTEMPTS

  const read = readHandoffMarker(stateRoot, sid)
  if (read.status === "corrupt") return { ok: false, reason: "handoff marker 损坏（fail-closed）" }
  let marker: HandoffMarker =
    read.status === "ok" ? read.marker! : { holder: null, since: null, ttl: 0, attempts: 0, window: [] }

  if (marker.attempts >= maxAttempts) {
    return { ok: false, reason: `交接尝试次数已用尽（attempts=${marker.attempts}，上限 ${maxAttempts}）` }
  }
  if (marker.holder) {
    const since = Date.parse(marker.since ?? "")
    const stillHeld = marker.ttl > 0 && Number.isFinite(since) && now().getTime() - since < marker.ttl
    if (stillHeld) return { ok: false, reason: `交接已在进行（持有者 ${marker.holder}）` }
  }
  const cutoff = now().getTime() - freqWindowMs
  const window = marker.window.filter((t) => {
    const ts = Date.parse(t)
    return Number.isFinite(ts) && ts > cutoff
  })
  if (window.length >= freqMax) {
    return { ok: false, reason: `交接频率超限（窗口内 ${window.length} 次，上限 ${freqMax}）` }
  }
  const next: HandoffMarker = {
    holder: sid,
    since: nowIso,
    ttl: ttlMs,
    attempts: marker.attempts,
    window: [...window, nowIso],
  }
  writeHandoffMarker(stateRoot, sid, next)
  return { ok: true, marker: next }
}

/**
 * 补偿时释放 marker：**不删文件**（否则 attempts 归零 ⇒ 上限退化为无限重试）；
 * 只重置 `holder` / `since` / `ttl`，`attempts` 不归零、+1，`window` 保留。
 */
export function compensateHandoffMarker(stateRoot: string, sid: string, now: () => Date = () => new Date()): HandoffMarker {
  const read = readHandoffMarker(stateRoot, sid)
  const base: HandoffMarker =
    read.status === "ok" ? read.marker! : { holder: null, since: null, ttl: 0, attempts: 0, window: [] }
  const next: HandoffMarker = {
    holder: null,
    since: null,
    ttl: 0,
    attempts: base.attempts + 1,
    window: base.window,
  }
  writeHandoffMarker(stateRoot, sid, next)
  return next
}

/**
 * 预检第 ⑤ 项（limitsOk）：谱系深度 ≤ 2、尝试次数 < 2、频率窗口未超限。
 * marker 损坏 / 已有墓碑 ⇒ false（fail-closed ⇒ 不冻结）。
 */
export function isWithinHandoffLimits(stateRoot: string, sid: string, nowMs: number = Date.now()): boolean {
  if (isTombstoned(stateRoot, sid)) return false
  if (readHandoffDepthFor(stateRoot, sid) + 1 > MAX_HANDOFF_DEPTH) return false
  const m = readHandoffMarker(stateRoot, sid)
  if (m.status === "corrupt") return false
  if (m.status === "ok") {
    const marker = m.marker!
    if (marker.attempts >= HANDOFF_MAX_ATTEMPTS) return false
    const cutoff = nowMs - HANDOFF_FREQUENCY_WINDOW_MS
    const count = marker.window.filter((t) => {
      const ts = Date.parse(t)
      return Number.isFinite(ts) && ts > cutoff
    }).length
    if (count >= HANDOFF_FREQUENCY_MAX) return false
  }
  return true
}

// ════════════════════════════════════════════════════════════════════════
// 交接事务（D8 / D9）：两阶段提交 + 补偿
// ════════════════════════════════════════════════════════════════════════

export const MAX_HANDOFF_DEPTH = 2
export const DEFAULT_CONFIRM_TIMEOUT_MS = 120_000
const DEFAULT_POLL_INTERVAL_MS = 1_500

export interface HandoffSessionCtx {
  session: {
    create(input: any): Promise<any>
    switchModel(input: any): Promise<any>
    prompt(input: any): Promise<any>
    context?: (input: any) => Promise<any>
    interrupt?: (input: any) => Promise<any>
  }
}

export type HandoffStep =
  | "material"
  | "create"
  | "backfill"
  | "partition"
  | "claims"
  | "switchModel"
  | "prompt"
  | "confirm"
  | "tombstone"
  | "remove-free-phase"
  | "interrupt"

export type HandoffOutcome =
  | { status: "handed-off"; toSession: string; handoffDepth: number }
  | { status: "aborted"; stage: string; reason: string; createdSession?: string }
  | { status: "failed"; stage: string; reason: string; createdSession?: string; compensationFailed?: boolean }

export interface RunHandoffOptions {
  ctx: HandoffSessionCtx
  stateRoot: string
  workRoot: string
  fromSession: string
  agent: string
  role: Role
  /** 旧会话的完整 location ref（新会话须完整相等） */
  location: unknown
  /** 旧会话 permissions（含双 undefined 两态） */
  permissions?: unknown
  /** 付费段下一候选模型（新会话被 switchModel 到它） */
  targetModel: ModelRef
  git?: { base?: string; status?: unknown[] }
  context?: { recent_requests?: unknown[]; tool_calls?: unknown[] }
  summary?: string
  tasks?: unknown[]
  governanceTasks?: unknown[]
  handoffDepth?: number
  confirmTimeoutMs?: number
  pollIntervalMs?: number
  /** 确认判据注入（测试用）；缺省 = 轮询 `ctx.session.context` 找首条 assistant 消息 */
  confirmFn?: (newSessionID: string) => Promise<boolean>
  now?: () => Date
  ttlMs?: number
  maxHandoffDepth?: number
  hooks?: {
    onStep?: (step: HandoffStep) => void
    /** 崩溃窗口注入：在 ① 写 role.json 分区之前 / 之后（抛错模拟崩溃） */
    beforePartitionWrite?: () => void
    beforeClaimsRedirect?: () => void
  }
  /** 写序（固定 ① partition → ② claims；任何其它值 ⇒ 判红且不写任何东西） */
  writeOrder?: string
  log?: (line: string) => void
}

function stableJson(value: unknown): string {
  if (value === undefined) return "undefined"
  if (value === null || typeof value !== "object") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`
  const obj = value as Record<string, unknown>
  return `{${Object.keys(obj)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableJson(obj[k])}`)
    .join(",")}}`
}

function sameValue(a: unknown, b: unknown): boolean {
  return stableJson(a) === stableJson(b)
}

export function buildHandoffPrompt(materialPath: string, fromSession: string): string {
  return (
    `[handoff] 你是接手会话：旧会话 ${fromSession} 已交接给你。` +
    `请先读取 ${materialPath}（handoff 上下文：summary / tasks / governance_tasks），再继续推进。` +
    `治理面任务只按 governance_tasks 逐项执行。`
  )
}

/** 确认判据：轮询 `ctx.session.context` 找首条 assistant 消息（探针 P2 实测可观测）。 */
async function pollAssistantMessage(
  ctx: HandoffSessionCtx,
  sessionID: string,
  timeoutMs: number,
  pollMs: number,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    try {
      const msgs = await ctx.session.context?.({ sessionID })
      if (Array.isArray(msgs) && msgs.some((m: any) => (m?.type ?? m?.role) === "assistant")) return true
    } catch {
      /* 读失败按未确认继续轮询到截止 */
    }
    const left = deadline - Date.now()
    if (left <= 0) return false
    await new Promise((r) => setTimeout(r, Math.min(pollMs, left)))
  }
}

function writeClaimsFile(stateRoot: string, file: LeaseFile): void {
  writeJsonAtomic(claimsPath(stateRoot), file, { cleanupOnError: true })
}

/** 补偿（锁内纯同步）：claim 回指旧 sid + holders 同步 + 删收尾态 + marker 释放持有者（attempts + 1）。 */
function compensateLocked(input: {
  stateRoot: string
  workRoot: string
  role: Role
  fromSession: string
  toSession: string
  now: () => Date
}): { ok: boolean; reason?: string } {
  const { stateRoot, workRoot, role, fromSession, toSession } = input
  const iso = input.now().toISOString()
  let ok = true
  let reason: string | undefined
  const read = readClaims(stateRoot)
  if (read.corrupt) {
    ok = false
    reason = `role-claims.json 损坏（${read.reason}）⇒ 补偿无法回指 claim`
  } else {
    const key = leaseKey(workRoot, role)
    const claim = read.file.claims[key]
    if (claim && claim.session_id === toSession && claim.state === "active") {
      const gen = (claim.claim_gen ?? 0) + 1
      const restored: LeaseClaim = {
        ...claim,
        session_id: fromSession,
        claim_gen: gen,
        state: "active",
        heartbeat_at: iso,
      }
      read.file.claims[key] = restored
      read.file.holders[fromSession] = {
        work_root: path.resolve(workRoot),
        role,
        claim_gen: gen,
      }
      writeClaimsFile(stateRoot, read.file)
    }
  }
  // ② 的「确定不会发生」终态：释放收尾态（治理面恢复可写）
  removeFreePhase(stateRoot, fromSession)
  // marker：不删文件、只释放持有者、attempts + 1
  compensateHandoffMarker(stateRoot, fromSession, input.now)
  return { ok, ...(reason ? { reason } : {}) }
}

/**
 * 交接「提交段」（ADR D8）：**单锁区内纯同步**，写序固定 ① `role.json` 新 sid 分区 → ② 改指 `role-claims.json`。
 *
 * 复用者：自动交接（`runHandoff`）与手动接管（`resumeHandoff`）—— **不得复刻第二套**。
 * 租约归属断言：`claims[workRoot|role]` 必须 `active` 且 `session_id === fromSession`（否则拒、不写任何东西）。
 * 调用方**不得持 `.role.lock`**（`withLock` 非重入）。
 */
export interface CommitOwnershipInput {
  stateRoot: string
  workRoot: string
  fromSession: string
  toSession: string
  role: Role
  handoffDepth: number
  now?: () => Date
  /**
   * 自动路径（`runHandoff`）：锁内复检「该旧会话出现 pending manual 材料 ⇒ 让位」。
   * 手动接管（`resumeHandoff`）传 false/省略 —— 它自己的材料就是 manual。
   */
  rejectManualPending?: boolean
  /**
   * 手动接管（`resumeHandoff`）：锁内复检「材料仍是 pending manual（未被 `/handoff-save --discard` 撤销 / 未被回填）」
   * ⇒ 预检与提交之间的丢弃竞态不会产出「租约已改指但材料没了」的不可重入半成品。
   */
  requireManualPending?: boolean
  hooks?: {
    beforePartitionWrite?: () => void
    beforeClaimsRedirect?: () => void
    /** 分区写完之后（自动路径用来发 `partition` 步骤事件） */
    afterPartitionWrite?: () => void
    /** claims 写完之后（自动路径用来发 `claims` 步骤事件） */
    afterClaimsWrite?: () => void
  }
}

export type CommitOwnershipResult =
  | { ok: true }
  | { ok: false; stage: "lease-check"; reason: string }
  | { ok: false; stage: "manual-pending"; reason: string }
  | { ok: false; stage: "material"; reason: string }
  | { ok: false; stage: "role-file"; reason: string }
  | { ok: false; stage: "commit"; reason: string }

export function commitHandoffOwnership(input: CommitOwnershipInput): CommitOwnershipResult {
  const now = input.now ?? (() => new Date())
  const key = leaseKey(input.workRoot, input.role)
  let leaseFail: string | null = null
  let manualPending: string | null = null
  let materialChanged: string | null = null
  let roleFileFail: string | null = null
  let crash: string | null = null
  try {
    withLock(roleLockDir(input.stateRoot), () => {
      // 纵深防御：预检后 role.json 损坏 ⇒ 拒（`writeSessionRolePartitionLocked` 用 `readJson(...) ?? {}` ⇒ 会整文件覆盖损坏文件）
      if (isRoleFileCorrupt(input.stateRoot)) {
        roleFileFail = "role.json 损坏 ⇒ 拒绝提交（fail-closed；请先修复角色文件）"
        return
      }
      // 自动路径：锁内复检手动优先（与 `saveManualHandoff` 共用 `.role.lock` ⇒ 保存不会在 create / confirm 窗口并发插入）
      if (input.rejectManualPending && hasPendingManualHandoff(input.stateRoot, input.fromSession)) {
        manualPending = "存在待接管的手动 handoff 材料（origin=manual）⇒ 自动交接让位"
        return
      }
      // 手动路径：锁内复检材料仍在（防预检后被 `/handoff-save --discard` 撤销 ⇒ 半成品不可重入）
      if (input.requireManualPending) {
        const m = readHandoffMaterial(input.stateRoot, input.fromSession)
        if (!isManualPendingMaterial(m) || m!.from_session !== input.fromSession) {
          materialChanged = "待接管的手动材料在预检后已变化（被撤销 / 已回填 / 损坏）⇒ 不提交"
          return
        }
      }
      const read = readClaims(input.stateRoot)
      if (read.corrupt) {
        leaseFail = `role-claims.json 损坏（${read.reason}）`
        return
      }
      const claim = read.file.claims[key]
      if (!claim || claim.state !== "active" || claim.session_id !== input.fromSession) {
        leaseFail = `租约归属断言不通过：期望 active+${input.fromSession}，实际 ${
          claim ? `${claim.state}+${claim.session_id}` : "无 claim"
        }`
        return
      }
      // 写序固定 ① 分区 → ② claims（反序不得发生）
      input.hooks?.beforePartitionWrite?.()
      writeSessionRolePartitionLocked(input.stateRoot, input.toSession, input.role, {
        handoff_from: input.fromSession,
        handoff_depth: input.handoffDepth,
      })
      input.hooks?.afterPartitionWrite?.()
      input.hooks?.beforeClaimsRedirect?.()
      const gen = (claim.claim_gen ?? 0) + 1
      const iso = now().toISOString()
      const redirected: LeaseClaim = {
        ...claim,
        work_root: path.resolve(input.workRoot),
        session_id: input.toSession,
        claim_gen: gen,
        state: "active",
        acquired_at: iso,
        heartbeat_at: iso,
      }
      read.file.claims[key] = redirected
      read.file.holders[input.toSession] = { work_root: path.resolve(input.workRoot), role: input.role, claim_gen: gen }
      writeClaimsFile(input.stateRoot, read.file)
      input.hooks?.afterClaimsWrite?.()
    })
  } catch (e: any) {
    // 提交阶段注入的崩溃 / 磁盘错误：调用方按崩溃窗口补偿
    crash = String(e?.message ?? e)
  }
  if (manualPending) return { ok: false, stage: "manual-pending", reason: manualPending }
  if (materialChanged) return { ok: false, stage: "material", reason: materialChanged }
  if (roleFileFail) return { ok: false, stage: "role-file", reason: roleFileFail }
  if (leaseFail) return { ok: false, stage: "lease-check", reason: leaseFail }
  if (crash) return { ok: false, stage: "commit", reason: crash }
  return { ok: true }
}

// ════════════════════════════════════════════════════════════════════════
// 手动接管（`/handoff-resume`）：把提交段复用到「新会话 = 用户自己开的那一个」
// ════════════════════════════════════════════════════════════════════════

export interface ResumeHandoffInput {
  stateRoot: string
  workRoot: string
  fromSession: string
  toSession: string
  /** 只预览，不写任何状态 */
  dryRun?: boolean
  now?: () => Date
  log?: (line: string) => void
}

export type ResumeHandoffOutcome =
  | { status: "resumed"; fromSession: string; toSession: string; role: Role; handoffDepth: number; material: HandoffMaterial }
  | { status: "already-resumed"; fromSession: string; toSession: string; role: Role; material: HandoffMaterial }
  | { status: "dry-run"; fromSession: string; toSession: string; role: Role; handoffDepth: number; material: HandoffMaterial }
  | { status: "aborted"; stage: string; reason: string }

/** 终态三步（可重入）：写墓碑（关旧会话写面）→ 回填 `to_session` → 删收尾态标记。 */
function finalizeResume(
  stateRoot: string,
  fromSession: string,
  toSession: string,
  now: () => Date,
): { ok: boolean; reason?: string } {
  try {
    writeTombstone(stateRoot, {
      schema: "handoff-tombstone-v1",
      sid: fromSession,
      handed_to: toSession,
      at: now().toISOString(),
    })
    backfillToSession(stateRoot, fromSession, toSession)
    removeFreePhase(stateRoot, fromSession)
    return { ok: true }
  } catch (e: any) {
    return { ok: false, reason: String(e?.message ?? e) }
  }
}

/**
 * 手动接管（`/handoff-resume`）：读 pending manual 材料 → 预检 → 提交（分区 + 租约改指）→ 终态（回填 + 墓碑 + 释放收尾态）。
 *
 * 预检（任一不过 ⇒ `aborted` 且**零写**）：材料存在 / schema / `origin==="manual"` / 未交接给别的会话 /
 * 角色可继承（非 `no-role`）/ 无墓碑 / 目标会话不是派发后端且没有别的角色 / 旧会话仍是该角色 active 租约持有者 /
 * 目标会话未持有任何 active 租约。
 *
 * 可重入：提交成功但终态没写完（崩溃 / 写失败）⇒ 再跑一次补齐终态（`already-resumed`）。
 * 材料 `handoff_depth` 照实带入新分区；手动路径不受 `MAX_HANDOFF_DEPTH` 约束（「一个旧会话只交接一次」= 墓碑）。
 */
export function resumeHandoff(input: ResumeHandoffInput): ResumeHandoffOutcome {
  const now = input.now ?? (() => new Date())
  const { stateRoot, workRoot, fromSession, toSession } = input
  const log = (line: string) => input.log?.(line)
  const abort = (stage: string, reason: string): ResumeHandoffOutcome => {
    log(`handoff(resume) aborted (${stage}): ${reason}`)
    return { status: "aborted", stage, reason }
  }

  if (!safeSid(fromSession) || !safeSid(toSession)) return abort("args", "非法 session id")
  if (fromSession === toSession) return abort("args", "旧会话与目标会话不能是同一个")

  const material = readHandoffMaterial(stateRoot, fromSession)
  if (!material) return abort("material", `handoff 材料不存在：${fromSession}`)
  if (material.schema !== "handoff-v1") return abort("material", `材料 schema 非法（${String(material.schema)}）`)
  if (material.origin !== "manual") {
    return abort("material", "不是手动保存的材料（origin≠manual）⇒ 自动交接材料不得经 /handoff-resume 接管")
  }
  if (material.to_session != null && material.to_session !== toSession) {
    return abort("material", `该材料已交接给会话 ${material.to_session}`)
  }
  if (isRoleFileCorrupt(stateRoot)) {
    return abort("role-file", "role.json 损坏 ⇒ 不能写角色分区（fail-closed；请先修复角色文件）")
  }
  if (material.work_root && path.resolve(material.work_root) !== path.resolve(workRoot)) {
    return abort(
      "work-root",
      `材料保存于 workRoot ${material.work_root} ≠ 本会话 workRoot ${path.resolve(workRoot)} ⇒ 请在同一个 worktree 的新会话里接管`,
    )
  }

  const role = material.role as Role
  if (!(ROLES as readonly string[]).includes(role) || role === "no-role") {
    return abort("role", `材料里的角色「${String(material.role)}」不可继承（no-role / 非法）`)
  }
  const depth = typeof material.handoff_depth === "number" ? material.handoff_depth : 1

  // 目标会话资格：全新会话（无其它角色）且不是派发后端（分区字段取自 `role.json`；缺失 ⇒ 按无分区）
  const part = readSessionPartition(stateRoot, toSession)
  if (part?.roleClass) return abort("target", "目标会话是派发后端（分区带 role_class）⇒ 不能接管主会话交接")
  if (part?.role && part.role !== role) {
    return abort("target", `目标会话已有角色「${part.role}」（≠ 材料角色 ${role}）⇒ 请在新会话里重试`)
  }

  const claimsRead = readClaims(stateRoot)
  if (claimsRead.corrupt) return abort("claims", `role-claims.json 损坏（${claimsRead.reason}）`)
  const claims = claimsRead.file.claims
  const key = leaseKey(workRoot, role)
  const claim = claims[key]

  // 已由本会话接管过（含「提交成功、终态未写完」的恢复）：
  //   判据 = 租约已指向本会话 **且**（材料已回填本会话 ‖ 分区 `handoff_from` 记着本旧会话）
  //   ⚠ 不得只看「租约指向本会话」：本会话可能早已接管过**另一个**旧会话（同角色）⇒ 会把无关旧会话误墓碑。
  const ownsRole = !!(claim && claim.state === "active" && claim.session_id === toSession)
  if (ownsRole && (material.to_session === toSession || part?.handoffFrom === fromSession)) {
    if (input.dryRun) {
      return { status: "dry-run", fromSession, toSession, role, handoffDepth: depth, material }
    }
    const fin = finalizeResume(stateRoot, fromSession, toSession, now)
    if (!fin.ok) return abort("finalize", `终态补齐失败（${fin.reason}）⇒ 重跑 /handoff-resume 可重试`)
    log(`handoff(resume): ${fromSession} -> ${toSession} 已接管（幂等，role=${role}, depth=${depth}）`)
    return { status: "already-resumed", fromSession, toSession, role, material }
  }

  if (isTombstoned(stateRoot, fromSession)) return abort("tombstone", `旧会话已交接（墓碑存在）：${fromSession}`)
  if (!claim || claim.state !== "active" || claim.session_id !== fromSession) {
    return abort(
      "lease-check",
      `租约归属断言不通过：期望 active+${fromSession}，实际 ${claim ? `${claim.state}+${claim.session_id}` : "无 claim"}`,
    )
  }
  for (const [k, c] of Object.entries(claims)) {
    if (k !== key && c.state === "active" && c.session_id === toSession) {
      return abort("target", "目标会话已持有其它角色的 active 租约 ⇒ 不是全新会话")
    }
  }

  if (input.dryRun) {
    return { status: "dry-run", fromSession, toSession, role, handoffDepth: depth, material }
  }

  const commit = commitHandoffOwnership({
    stateRoot,
    workRoot,
    fromSession,
    toSession,
    role,
    handoffDepth: depth,
    now,
    requireManualPending: true,
  })
  if (!commit.ok) return abort(commit.stage, commit.reason)

  const fin = finalizeResume(stateRoot, fromSession, toSession, now)
  if (!fin.ok) {
    return abort("finalize", `终态写入失败（${fin.reason}）⇒ 租约已改指本会话；重跑 /handoff-resume 可补齐终态`)
  }
  log(`handoff(resume): ${fromSession} -> ${toSession} (role=${role}, depth=${depth})`)
  return { status: "resumed", fromSession, toSession, role, handoffDepth: depth, material }
}

/**
 * 交接事务（D8 / D9）。
 *
 * 写序固定：① `role.json` 新 sid 分区 → ② 改指 `role-claims.json`（单锁区内纯同步写）。
 * `create` 在锁外；`switchModel` / `prompt` / 确认在提交之后（**不持锁跨 await**）。
 * 任一步失败或确认未过 ⇒ 补偿（claim 回指旧 sid + holders 同步 + 释放收尾态 + marker 持有者释放）。
 */
export async function runHandoff(opts: RunHandoffOptions): Promise<HandoffOutcome> {
  const stateRoot = opts.stateRoot
  const workRoot = opts.workRoot
  const fromSession = opts.fromSession
  const now = opts.now ?? (() => new Date())
  const log = (line: string) => opts.log?.(line)
  const step = (s: HandoffStep) => opts.hooks?.onStep?.(s)

  if (opts.writeOrder !== undefined && opts.writeOrder !== "partition-then-claims") {
    const reason = `写序非法（${String(opts.writeOrder)}）：写序固定 ① role.json 分区 → ② 改指 role-claims.json`
    log(`handoff aborted: ${reason}`)
    return { status: "failed", stage: "commit", reason }
  }

  // 手动优先：`/handoff-save` 留下的 pending 材料 ⇒ 自动路径让位（不派发、零写；D12② 终态：删收尾态标记）。
  // ⚠ 这是快速路径；**权威判定**在下方 `.role.lock` 内（与 `saveManualHandoff` 同一把锁）。
  if (hasPendingManualHandoff(stateRoot, fromSession)) {
    const reason = "存在待接管的手动 handoff 材料（origin=manual）⇒ 自动交接让位"
    removeFreePhase(stateRoot, fromSession)
    log(`handoff aborted (manual-pending): ${reason}`)
    return { status: "aborted", stage: "manual-pending", reason }
  }

  // 谱系深度：old + 1；超上限 ⇒ 不交接
  const maxDepth = opts.maxHandoffDepth ?? MAX_HANDOFF_DEPTH
  const oldDepth = opts.handoffDepth ?? readHandoffDepthFor(stateRoot, fromSession)
  const newDepth = oldDepth + 1
  if (newDepth > maxDepth) {
    const reason = `交接谱系深度超限（${newDepth} > ${maxDepth}）`
    log(`handoff aborted: ${reason}`)
    removeFreePhase(stateRoot, fromSession)
    return { status: "aborted", stage: "depth", reason }
  }

  // 「手动优先复检 + 幂等 marker + 骨架写」收进**同一 `.role.lock` 纯同步段**（与 `saveManualHandoff` 互斥）：
  // 否则 `/handoff-save` 可在检查之后、取 marker 之前插进来，骨架（origin=auto）随即覆盖手动材料 ⇒ 手动让位被打破。
  type PreLockResult = { kind: "ok" } | { kind: "manual-pending" } | { kind: "marker"; reason: string }
  let preLock: PreLockResult = { kind: "ok" }
  let materialErr: string | null = null
  let markerAcquired = false
  try {
    withLock(roleLockDir(stateRoot), () => {
      if (hasPendingManualHandoff(stateRoot, fromSession)) {
        preLock = { kind: "manual-pending" }
        return
      }
      // 幂等锁（盘级）
      const acquired = acquireHandoffMarker(stateRoot, fromSession, { now, ttlMs: opts.ttlMs })
      if (!acquired.ok) {
        preLock = { kind: "marker", reason: acquired.reason ?? "marker 被占" }
        return
      }
      markerAcquired = true
      // 第一次写：骨架（create 前，含 handoff_depth）
      const material = buildHandoffMaterial({
        fromSession,
        agent: opts.agent,
        role: opts.role,
        handoffModel: `${opts.targetModel.providerID}/${opts.targetModel.id}`,
        handoffDepth: newDepth,
        generatedAt: now().toISOString(),
        git: opts.git,
        context: opts.context,
        summary: opts.summary,
        tasks: opts.tasks,
        governanceTasks: opts.governanceTasks ?? [],
      })
      writeHandoffMaterial(stateRoot, material)
    })
  } catch (e: any) {
    materialErr = `handoff 材料写失败：${String(e?.message ?? e)}`
  }
  if (preLock.kind === "manual-pending") {
    const reason = "存在待接管的手动 handoff 材料（origin=manual）⇒ 自动交接让位"
    removeFreePhase(stateRoot, fromSession)
    log(`handoff aborted (manual-pending): ${reason}`)
    return { status: "aborted", stage: "manual-pending", reason }
  }
  if (preLock.kind === "marker") {
    // 终态 ②（交接确定不会发生）：尝试次数用尽 / 频率超限 / marker 损坏 / 已有墓碑 ⇒ 删除收尾态标记
    // （「交接进行中」不删：在途尝试仍需冻结）
    const terminal = isTombstoned(stateRoot, fromSession) || /尝试次数|频率超限|损坏/.test(preLock.reason)
    if (terminal) removeFreePhase(stateRoot, fromSession)
    log(`handoff aborted (marker): ${preLock.reason}`)
    return { status: "aborted", stage: "marker", reason: preLock.reason }
  }
  if (materialErr) {
    // marker 已取得 ⇒ 补偿释放持有者（attempts+1）；未取得（如 withLock 超时）⇒ 不白写 marker
    if (markerAcquired) {
      withLock(roleLockDir(stateRoot), () => compensateLocked({ stateRoot, workRoot, role: opts.role, fromSession, toSession: "", now }))
    }
    log(`handoff failed (material): ${materialErr}`)
    return { status: "failed", stage: "material", reason: materialErr }
  }
  try {
    step("material")
  } catch (e: any) {
    const reason = `handoff 材料写失败：${String(e?.message ?? e)}`
    withLock(roleLockDir(stateRoot), () => compensateLocked({ stateRoot, workRoot, role: opts.role, fromSession, toSession: "", now }))
    log(`handoff failed (material): ${reason}`)
    return { status: "failed", stage: "material", reason }
  }

  // 第二阶段准备：create（锁外，不带 prompt / 租约 / 角色分区）
  let created: any
  try {
    created = await opts.ctx.session.create({
      location: opts.location,
      agent: "build",
      ...(opts.permissions !== undefined ? { permissions: opts.permissions } : {}),
    })
    step("create")
  } catch (e: any) {
    const reason = `create 新会话失败：${String(e?.message ?? e)}`
    withLock(roleLockDir(stateRoot), () => compensateLocked({ stateRoot, workRoot, role: opts.role, fromSession, toSession: "", now }))
    log(`handoff failed (create): ${reason}`)
    return { status: "failed", stage: "create", reason }
  }
  const toSession = typeof created?.id === "string" ? created.id : ""
  if (!toSession) {
    const reason = "create 返回的会话无 id"
    withLock(roleLockDir(stateRoot), () => compensateLocked({ stateRoot, workRoot, role: opts.role, fromSession, toSession: "", now }))
    log(`handoff failed (create): ${reason}`)
    return { status: "failed", stage: "create", reason }
  }

  // D7 三禁则 + location / permissions 判据（不满足 ⇒ 保留孤儿会话但不 prompt）
  const violates = (reason: string): HandoffOutcome => {
    log(`handoff aborted (${reason}); 孤儿会话 ${toSession} 保留但不启动`)
    withLock(roleLockDir(stateRoot), () => compensateLocked({ stateRoot, workRoot, role: opts.role, fromSession, toSession: "", now }))
    return { status: "aborted", stage: "precondition", reason, createdSession: toSession }
  }
  if (created?.parentID != null) return violates("新会话带 parentID（D7 禁则 ①）")
  if (created && "location" in created && !sameValue(created.location, opts.location)) {
    return violates("新会话 location 与旧会话不完全相等")
  }
  if (created && "permissions" in created && !sameValue(created.permissions, opts.permissions)) {
    return violates("新会话 permissions 与旧会话不相等")
  }
  if (pairContainsSession(stateRoot, toSession)) return violates("新会话出现在 pair.json（D7 禁则 ②）")

  // 第二次写：只回填 to_session。
  // ⚠ 锁内先复检 manual pending：`create` 期间若 marker TTL 过期 ⇒ `/handoff-save` 可写入手动材料 ⇒
  //   **不得回填**（否则 `to_session` 被填上 ⇒ 手动材料不再是 pending ⇒ 手动优先让位被掩盖）⇒ 让位 + 补偿。
  let backfillConflict = false
  let backfillErr: string | null = null
  try {
    withLock(roleLockDir(stateRoot), () => {
      if (hasPendingManualHandoff(stateRoot, fromSession)) {
        backfillConflict = true
        return
      }
      backfillToSession(stateRoot, fromSession, toSession)
    })
  } catch (e: any) {
    backfillErr = String(e?.message ?? e)
  }
  if (backfillConflict) {
    const reason = "存在待接管的手动 handoff 材料（origin=manual）⇒ 自动交接让位"
    withLock(roleLockDir(stateRoot), () => compensateLocked({ stateRoot, workRoot, role: opts.role, fromSession, toSession: "", now }))
    log(`handoff aborted (manual-pending): ${reason}; 孤儿会话 ${toSession} 保留但不启动`)
    return { status: "aborted", stage: "manual-pending", reason, createdSession: toSession }
  }
  if (!backfillErr) {
    try {
      step("backfill")
    } catch (e: any) {
      backfillErr = String(e?.message ?? e)
    }
  }
  if (backfillErr) {
    const reason = `回填 to_session 失败：${backfillErr}`
    withLock(roleLockDir(stateRoot), () => compensateLocked({ stateRoot, workRoot, role: opts.role, fromSession, toSession: "", now }))
    log(`handoff failed (backfill): ${reason}; 孤儿会话 ${toSession} 保留但不启动`)
    return { status: "failed", stage: "backfill", reason, createdSession: toSession }
  }

  const compensateAndReturn = (stage: string, reason: string): HandoffOutcome => {
    let compOk = true
    let compReason: string | undefined
    withLock(roleLockDir(stateRoot), () => {
      const res = compensateLocked({ stateRoot, workRoot, role: opts.role, fromSession, toSession, now })
      compOk = res.ok
      compReason = res.reason
    })
    log(`handoff failed (${stage}): ${reason}; 已补偿${compOk ? "" : `（补偿失败：${compReason}）`}`)
    return {
      status: "failed",
      stage,
      reason,
      createdSession: toSession,
      ...(compOk ? {} : { compensationFailed: true }),
    }
  }

  // 提交（单锁区内、纯同步）—— 与手动接管共用 `commitHandoffOwnership`（不得复刻第二套）
  const commitRes = commitHandoffOwnership({
    stateRoot,
    workRoot,
    fromSession,
    toSession,
    role: opts.role,
    handoffDepth: newDepth,
    now,
    rejectManualPending: true,
    hooks: {
      beforePartitionWrite: opts.hooks?.beforePartitionWrite,
      beforeClaimsRedirect: opts.hooks?.beforeClaimsRedirect,
      afterPartitionWrite: () => step("partition"),
      afterClaimsWrite: () => step("claims"),
    },
  })
  if (!commitRes.ok && commitRes.stage === "commit") {
    // 提交阶段注入的崩溃（模拟进程在两次写之间崩溃）：补偿后按 failed 返回
    return compensateAndReturn("commit", `提交阶段异常（崩溃窗口）：${commitRes.reason}`)
  }
  if (!commitRes.ok) {
    // lease-check / manual-pending：决定不提交 ⇒ 补偿后 aborted（stage 照实回传）
    withLock(roleLockDir(stateRoot), () => compensateLocked({ stateRoot, workRoot, role: opts.role, fromSession, toSession, now }))
    log(`handoff aborted (${commitRes.stage}): ${commitRes.reason}; 孤儿会话 ${toSession} 保留但不启动`)
    return { status: "aborted", stage: commitRes.stage, reason: commitRes.reason, createdSession: toSession }
  }
  // 提交后的步骤：switchModel → prompt → 确认
  try {
    await opts.ctx.session.switchModel({ sessionID: toSession, model: opts.targetModel })
    step("switchModel")
  } catch (e: any) {
    return compensateAndReturn("switchModel", `switchModel 失败：${String(e?.message ?? e)}`)
  }

  try {
    await opts.ctx.session.prompt({
      sessionID: toSession,
      text: buildHandoffPrompt(handoffMaterialPath(stateRoot, fromSession), fromSession),
      delivery: "queue",
    })
    step("prompt")
  } catch (e: any) {
    return compensateAndReturn("prompt", `prompt 投递失败：${String(e?.message ?? e)}`)
  }

  let confirmed = false
  try {
    confirmed = opts.confirmFn
      ? await opts.confirmFn(toSession)
      : await pollAssistantMessage(
          opts.ctx,
          toSession,
          opts.confirmTimeoutMs ?? DEFAULT_CONFIRM_TIMEOUT_MS,
          opts.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS,
        )
    step("confirm")
  } catch (e: any) {
    log(`handoff: 确认判据异常：${String(e?.message ?? e)}`)
    confirmed = false
  }
  if (!confirmed) {
    return compensateAndReturn("confirm", `确认超时（新会话 ${toSession} 未出现首条 assistant 消息）`)
  }

  // 终态：先写墓碑、后删收尾态标记（D7）；再停旧会话
  writeTombstone(stateRoot, {
    schema: "handoff-tombstone-v1",
    sid: fromSession,
    handed_to: toSession,
    at: now().toISOString(),
  })
  step("tombstone")
  removeFreePhase(stateRoot, fromSession)
  step("remove-free-phase")
  try {
    await opts.ctx.session.interrupt?.({ sessionID: fromSession })
  } catch (e: any) {
    log(`handoff: interrupt 旧会话失败（不改变已成立事实）：${String(e?.message ?? e)}`)
  }
  step("interrupt")
  log(`handoff handed-off: ${fromSession} -> ${toSession} (depth=${newDepth})`)
  return { status: "handed-off", toSession, handoffDepth: newDepth }
}

function pairContainsSession(stateRoot: string, sid: string): boolean {
  try {
    const raw = readFileSync(path.join(stateRoot, STATE_REL, "pair.json"), "utf8")
    const doc = JSON.parse(raw)
    return !!(doc?.pairs && typeof doc.pairs === "object" && sid in doc.pairs)
  } catch {
    return false
  }
}
