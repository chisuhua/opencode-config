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
import { mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs"
import path from "node:path"

import { withLock, writeJsonAtomic, writeSessionRolePartitionLocked } from "./delegate-core.ts"
import type { ModelRef } from "./model-fallback-core.ts"
import { ROLES, type Role } from "./role-identity.ts"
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

export interface HandoffMaterial {
  schema: "handoff-v1"
  from_session: string
  to_session: string | null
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
    from_session: input.fromSession,
    to_session: null,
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

  // 幂等锁（盘级）
  const acquired = acquireHandoffMarker(stateRoot, fromSession, { now, ttlMs: opts.ttlMs })
  if (!acquired.ok) {
    // 终态 ②（交接确定不会发生）：尝试次数用尽 / 频率超限 / marker 损坏 / 已有墓碑 ⇒ 删除收尾态标记
    // （「交接进行中」不删：在途尝试仍需冻结）
    const terminal =
      isTombstoned(stateRoot, fromSession) || /尝试次数|频率超限|损坏/.test(acquired.reason ?? "")
    if (terminal) removeFreePhase(stateRoot, fromSession)
    log(`handoff aborted (marker): ${acquired.reason}`)
    return { status: "aborted", stage: "marker", reason: acquired.reason ?? "marker 被占" }
  }

  // 第一次写：骨架（create 前，含 handoff_depth）
  try {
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

  // 第二次写：只回填 to_session
  try {
    backfillToSession(stateRoot, fromSession, toSession)
    step("backfill")
  } catch (e: any) {
    const reason = `回填 to_session 失败：${String(e?.message ?? e)}`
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

  // 提交（单锁区内、纯同步）
  let commitFail: string | null = null
  let commitReason = ""
  let commitCrash: string | null = null
  try {
    withLock(roleLockDir(stateRoot), () => {
      const read = readClaims(stateRoot)
      if (read.corrupt) {
        commitFail = "lease-check"
        commitReason = `role-claims.json 损坏（${read.reason}）`
        return
      }
      const key = leaseKey(workRoot, opts.role)
      const claim = read.file.claims[key]
      if (!claim || claim.state !== "active" || claim.session_id !== fromSession) {
        commitFail = "lease-check"
        commitReason = `租约归属断言不通过：期望 active+${fromSession}，实际 ${
          claim ? `${claim.state}+${claim.session_id}` : "无 claim"
        }`
        return
      }
      // 写序固定 ① 分区 → ② claims（反序不得发生）
      opts.hooks?.beforePartitionWrite?.()
      writeSessionRolePartitionLocked(stateRoot, toSession, opts.role, {
        handoff_from: fromSession,
        handoff_depth: newDepth,
    })
    step("partition")
    opts.hooks?.beforeClaimsRedirect?.()
    const gen = (claim.claim_gen ?? 0) + 1
    const iso = now().toISOString()
    const redirected: LeaseClaim = {
      ...claim,
      work_root: path.resolve(workRoot),
      session_id: toSession,
      claim_gen: gen,
      state: "active",
      acquired_at: iso,
      heartbeat_at: iso,
    }
    read.file.claims[key] = redirected
    read.file.holders[toSession] = { work_root: path.resolve(workRoot), role: opts.role, claim_gen: gen }
    writeClaimsFile(stateRoot, read.file)
    step("claims")
    })
  } catch (e: any) {
    // 提交阶段注入的崩溃（模拟进程在两次写之间崩溃）：补偿后按 failed 返回
    commitCrash = String(e?.message ?? e)
  }

  if (commitCrash) {
    return compensateAndReturn("commit", `提交阶段异常（崩溃窗口）：${commitCrash}`)
  }

  if (commitFail) {
    const out = commitFail as string
    const reason = commitReason
    withLock(roleLockDir(stateRoot), () => compensateLocked({ stateRoot, workRoot, role: opts.role, fromSession, toSession, now }))
    log(`handoff aborted (${out}): ${reason}; 孤儿会话 ${toSession} 保留但不启动`)
    return { status: "aborted", stage: out, reason, createdSession: toSession }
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
