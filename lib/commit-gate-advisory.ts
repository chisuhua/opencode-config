/**
 * commit-gate 外部提交可观测性（ADR-commit-verification-gate SU 2026-12-19）—— 纯逻辑。
 *
 * advisory only：只写通知行到既有账本（<git-common-dir>/info/commit-gate-notices.jsonl），
 * 零阻断，不改任何门禁判定。所有时钟 / 常量注入走函数参数或测试 DI（不走 env）。
 */
import { readFileSync } from "node:fs"
import path from "node:path"

/** 提交类 reflog 动作（**共享单一真源**：commit-observer 与外部提交检测同用；见 commit-observer 注释）。 */
export const COMMIT_REFLOG_ACTION = /^(commit|merge|cherry-pick|pull|rebase|am|revert)\b/
/** fast-forward 的 reflog 动作（不产生提交 ⇒ 不算）。 */
export const FAST_FORWARD_REFLOG = /fast-forward/i

/** 该 reflog 动作是否**产生提交**（共享谓词）。纯移动条目不算。 */
export function isCommitCreatingReflogEntry(action: string): boolean {
  if (!COMMIT_REFLOG_ACTION.test(action)) return false
  if (FAST_FORWARD_REFLOG.test(action)) return false
  if (/^rebase \((?:start|finish|abort)\)/i.test(action)) return false
  return true
}

export const ADVISORY_GRACE_MS = 4000 // > COMMIT_TAIL_WINDOW_MS(2000)
export const ADVISORY_MAX_BATCH = 100
export const ADVISORY_DRAIN_BUDGET_MS = 15_000
export const ADVISORY_RETRIGGER_MAX = 3
export const ADVISORY_KINDS = [
  "unobserved-commit",
  "head-subset-red",
  "head-subset-undetermined",
  "baseline",
  "watermark",
] as const

export interface AdvisoryRecord {
  kind: string
  sha: string
  at: number
  worktree: string
  reason: string
  check?: string
  exit?: number
}

export function formatAdvisoryRecord(rec: AdvisoryRecord): string {
  return JSON.stringify(rec)
}

export function parseAdvisoryLedgerLine(line: string): AdvisoryRecord | null {
  const t = line.trim()
  if (!t.startsWith("{")) return null
  try {
    const o = JSON.parse(t) as Partial<AdvisoryRecord>
    if (typeof o.kind !== "string" || typeof o.sha !== "string") return null
    return {
      kind: o.kind,
      sha: o.sha,
      at: typeof o.at === "number" ? o.at : 0,
      worktree: typeof o.worktree === "string" ? o.worktree : "",
      reason: typeof o.reason === "string" ? o.reason : "",
      ...(typeof o.check === "string" ? { check: o.check } : {}),
      ...(typeof o.exit === "number" ? { exit: o.exit } : {}),
    }
  } catch {
    return null
  }
}

export function mapModelCatalogExitCode(code: number): "green" | "red" | "undetermined" {
  if (code === 0) return "green"
  if (code === 1 || code === 2) return "red"
  return "undetermined"
}

export function mapAnchorsExitCode(code: number): "green" | "red" | "undetermined" {
  if (code === 0) return "green"
  if (code === 2) return "red"
  return "undetermined"
}

export function ledgerRecords(text: string): AdvisoryRecord[] {
  const out: AdvisoryRecord[] = []
  for (const line of text.split("\n")) {
    const r = parseAdvisoryLedgerLine(line)
    if (r) out.push(r)
  }
  return out
}

export function readLedgerFile(file: string): string {
  try {
    return readFileSync(file, "utf8")
  } catch {
    return ""
  }
}

// ── reflog 差量 / 水位 / 周期 ────────────────────────────────────────────────

import { execFileSync } from "node:child_process"
import { appendFileSync, existsSync, mkdirSync, statSync } from "node:fs"
import { noticeLedgerPath } from "./commit-gate.ts"
import { readObservedShas } from "./delegate-commit-attribution.ts"

/** HEAD 是否 attached（detached HEAD ⇒ 静默跳过，零留痕）。 */
export function isHeadAttached(workRoot: string): boolean {
  return gitOut(workRoot, ["symbolic-ref", "-q", "HEAD"]) !== null
}

function isDeclaredAtRoot(wroot: string): boolean {
  if (!existsSync(path.join(wroot, ".rddf", "commit-gate.json"))) return false
  if (!isTracked(wroot, ".rddf/commit-gate.json")) return false
  return isHeadAttached(wroot)
}

/** 只对声明了 `.rddf/commit-gate.json`（且 tracked、HEAD attached）的仓运行。 */
export function isDeclaredRepo(workRoot: string): boolean {
  const wroot = resolveWorkRoot(workRoot)
  if (!wroot) return false
  return isDeclaredAtRoot(wroot)
}

/**
 * 本地 reflog 文件（`logs/HEAD`）的 mtime —— **真实写入时刻**。
 * 承 AC-4：git 把 committer date 写进 reflog 条目时间戳 ⇒ `GIT_COMMITTER_DATE` 伪造会把它改旧；
 * 本机写入时刻不可被 `GIT_COMMITTER_DATE` 伪造 ⇒ grace 取两者较大值（保守侧）。
 */
function reflogMtimeMs(wroot: string): number {
  const rel = gitOut(wroot, ["rev-parse", "--git-path", "logs/HEAD"])
  if (!rel) return 0
  try {
    return statSync(path.resolve(wroot, rel.trim())).mtimeMs
  } catch {
    return 0
  }
}

export function readAdvisoryRecords(workRoot: string): AdvisoryRecord[] {
  const ledger = noticeLedgerPath(workRoot)
  if (!ledger) return []
  return ledgerRecords(readLedgerFile(ledger))
}

export function appendAdvisoryRecord(workRoot: string, rec: AdvisoryRecord): boolean {
  const wroot = resolveWorkRoot(workRoot) ?? path.resolve(workRoot)
  const ledger = noticeLedgerPath(wroot)
  if (!ledger) return false
  try {
    mkdirSync(path.dirname(ledger), { recursive: true })
    appendFileSync(ledger, formatAdvisoryRecord(rec) + "\n", "utf8")
    return true
  } catch {
    return false
  }
}

function gitOut(workRoot: string, args: string[], timeout = 15000): string | null {
  try {
    return execFileSync("git", args, {
      cwd: workRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout,
    })
  } catch {
    return null
  }
}

export function resolveWorkRoot(dir: string): string | null {
  const out = gitOut(dir, ["rev-parse", "--show-toplevel"])
  const root = out?.trim()
  return root && root.length > 0 ? root : null
}

function isTracked(workRoot: string, rel: string): boolean {
  return gitOut(workRoot, ["ls-files", "--error-unmatch", "--", rel]) !== null
}

export interface ReflogEntry {
  sha: string
  action: string
  timeMs: number
}

export function parseReflogOutput(out: string): ReflogEntry[] {
  const entries: ReflogEntry[] = []
  for (const line of out.split("\n")) {
    if (!line.trim()) continue
    const parts = line.split("\t")
    if (parts.length < 3) continue
    const [sha, gd, gs] = parts
    if (!sha || !gd || !gs) continue
    if (!isCommitCreatingReflogEntry(gs)) continue
    const m = /@\{(\d+)\}/.exec(gd)
    entries.push({ sha, action: gs, timeMs: m ? Number(m[1]) * 1000 : 0 })
  }
  return entries // newest first（与 git reflog 输出一致）
}

export interface CycleDeps {
  workRoot: string
  now: number
  observations: Set<string>
}

export interface CycleResult {
  wrote: number
  more: boolean
}

/**
 * 一次外部提交检测周期（advisory）：
 * - 只对**声明了** `.rddf/commit-gate.json`（且 tracked）的仓运行；
 * - 首跑写一行 baseline（忽略历史，不回溯）；
 * - 只扫 watermark（或 baseline）之后的条目；水位只推进到「已过 grace 且已完成判定」；
 * - 未过 grace ⇒ 不判、不推进、返回 more=true；
 * - 已有 `(kind,sha)` 去重。
 */
export function runAdvisoryCycle(deps: CycleDeps): CycleResult {
  const wroot = resolveWorkRoot(deps.workRoot)
  if (!wroot) return { wrote: 0, more: false }
  if (!isDeclaredAtRoot(wroot)) return { wrote: 0, more: false }
  const ledger = noticeLedgerPath(wroot)
  if (!ledger) return { wrote: 0, more: false }

  const reflogRaw = gitOut(wroot, ["reflog", "--date=unix", "--format=%H%x09%gd%x09%gs"])
  if (reflogRaw === null) return { wrote: 0, more: false }
  const newestFirst = parseReflogOutput(reflogRaw)
  if (newestFirst.length === 0) return { wrote: 0, more: false }
  const chrono = [...newestFirst].reverse() // oldest → newest

  const records = ledgerRecords(readLedgerFile(ledger))
  const mine = records.filter((r) => path.resolve(r.worktree) === wroot)

  let wrote = 0
  const append = (rec: AdvisoryRecord): boolean => {
    try {
      mkdirSync(path.dirname(ledger), { recursive: true })
      appendFileSync(ledger, formatAdvisoryRecord(rec) + "\n", "utf8")
      return true
    } catch {
      return false
    }
  }

  const baseline = mine.filter((r) => r.kind === "baseline").at(-1)
  if (!baseline) {
    const newest = chrono[chrono.length - 1]!
    const ok = append({
      kind: "baseline",
      sha: newest.sha,
      at: deps.now,
      worktree: wroot,
      reason: `基线初始化：忽略 ${chrono.length} 条历史条目`,
    })
    return { wrote: ok ? 1 : 0, more: false }
  }

  const wm = mine.filter((r) => r.kind === "watermark").at(-1)
  const idxOf = (sha: string | undefined): number =>
    sha ? chrono.findIndex((e) => e.sha === sha) : -1
  let start = 0
  const wi = wm ? idxOf(wm.sha) : -1
  if (wi >= 0) {
    start = wi + 1
  } else {
    const bi = idxOf(baseline.sha)
    start = bi >= 0 ? bi + 1 : 0 // 基线 sha 已不在 reflog（过期）⇒ 全量重扫（去重兜底）
  }

  const seenNotice = new Set(mine.filter((r) => r.kind === "unobserved-commit").map((r) => r.sha))
  const logMtime = reflogMtimeMs(wroot)
  let lastJudged: ReflogEntry | null = null
  let more = false
  let processed = 0
  for (let i = start; i < chrono.length; i++) {
    const e = chrono[i]!
    if (processed >= ADVISORY_MAX_BATCH) {
      more = true
      break
    }
    // grace：reflog 条目时间戳 + 本地 reflog 写入时刻（mtime）取较大值 ⇒ GIT_COMMITTER_DATE 伪造不翻转判定
    if (deps.now - Math.max(e.timeMs, logMtime) < ADVISORY_GRACE_MS) {
      more = true
      break // 未过 grace ⇒ 不判、不推进水位（含观测命中）
    }
    if (deps.observations.has(e.sha)) {
      lastJudged = e
      processed++
      continue
    }
    processed++
    if (!seenNotice.has(e.sha)) {
      const ok = append({
        kind: "unobserved-commit",
        sha: e.sha,
        at: deps.now,
        worktree: wroot,
        reason: "未观测提交（疑似绕过）",
      })
      if (ok) {
        wrote++
        seenNotice.add(e.sha)
      }
    }
    lastJudged = e
  }
  if (lastJudged && lastJudged.sha !== wm?.sha) {
    append({
      kind: "watermark",
      sha: lastJudged.sha,
      at: deps.now,
      worktree: wroot,
      reason: "已扫至",
    })
  }
  return { wrote, more }
}

// ── pending 标记（按 worktree 键控）──────────────────────────────────────────

import { createHash } from "node:crypto"
import { readdirSync, unlinkSync, writeFileSync } from "node:fs"

export function advisoryInfoDir(workRoot: string): string | null {
  const ledger = noticeLedgerPath(workRoot)
  return ledger ? path.dirname(ledger) : null
}

export function pendingFilePath(workRoot: string): string | undefined {
  const wroot = resolveWorkRoot(workRoot) ?? path.resolve(workRoot)
  const info = advisoryInfoDir(wroot)
  if (!info) return undefined
  const key = createHash("sha1").update(wroot).digest("hex").slice(0, 16)
  return path.join(info, `commit-gate-pending-${key}.json`)
}

export interface PendingState {
  workRoot: string
  seq: number
}

export function readPending(workRoot: string): PendingState | null {
  const f = pendingFilePath(workRoot)
  if (!f) return null
  try {
    const o = JSON.parse(readFileSync(f, "utf8")) as Partial<PendingState>
    if (typeof o.workRoot !== "string") return null
    return { workRoot: o.workRoot, seq: typeof o.seq === "number" ? o.seq : 0 }
  } catch {
    return null
  }
}

export function markPending(workRoot: string, now = Date.now()): PendingState | null {
  const wroot = resolveWorkRoot(workRoot) ?? path.resolve(workRoot)
  const f = pendingFilePath(wroot)
  if (!f) return null
  const prev = readPending(wroot)
  const state: PendingState = { workRoot: wroot, seq: (prev?.seq ?? 0) + 1 }
  try {
    mkdirSync(path.dirname(f), { recursive: true })
    writeFileSync(f, JSON.stringify(state), "utf8")
    return state
  } catch {
    return null
  }
}

export function clearPendingIfUnchanged(workRoot: string, seq: number): boolean {
  const cur = readPending(workRoot)
  if (!cur || cur.seq !== seq) return false // 清除前再现（seq 变了）⇒ 不清、下一轮继续排空
  const f = pendingFilePath(workRoot)
  if (!f) return false
  try {
    unlinkSync(f)
    return true
  } catch {
    return false
  }
}

export function listPendingWorktrees(infoDir: string): string[] {
  const out: string[] = []
  let names: string[] = []
  try {
    names = readdirSync(infoDir)
  } catch {
    return out
  }
  for (const n of names) {
    if (!n.startsWith("commit-gate-pending-") || !n.endsWith(".json")) continue
    try {
      const o = JSON.parse(readFileSync(path.join(infoDir, n), "utf8")) as { workRoot?: unknown }
      if (typeof o.workRoot === "string" && o.workRoot.length > 0) out.push(o.workRoot)
    } catch {
      // ignore
    }
  }
  return out
}

export interface DrainDeps {
  workRoot: string
  now?: () => number
  sleep?: (ms: number) => void
  observations?: (wt: string) => Set<string>
  maxRounds?: number
}

/**
 * 持锁 worker 的排空循环（注入 now / sleep 以便测试；生产用真实时钟）。
 * - 先等一次 grace（让 execute.after 的 observation 有机会落盘）；
 * - 对带 pending 的 worktree 跑 `runAdvisoryCycle`；若返回 more（还有 grace 内未判条目）⇒ 下一轮补等；
 * - 清除 pending：仅当 seq 未变（`clearPendingIfUnchanged`）；清除前再现 ⇒ 不清、继续排空。
 * - 退出前置条件：无 pending 且无 more 才退出。
 */
export function drainPendingWorktrees(deps: DrainDeps): { rounds: number; remaining: string[] } {
  const now = deps.now ?? (() => Date.now())
  const sleep =
    deps.sleep ??
    ((ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms))
  const obs = deps.observations ?? ((wt: string) => readObservedShas(wt))
  const maxRounds = deps.maxRounds ?? 4
  const info = advisoryInfoDir(deps.workRoot)
  if (!info) return { rounds: 0, remaining: [] }
  let carry: string[] = []
  let rounds = 0
  for (; rounds < maxRounds; rounds++) {
    const pendingWts = listPendingWorktrees(info)
    const wts = [...new Set([...pendingWts, ...carry])]
    if (wts.length === 0) break
    const states = wts.map((wt) => ({ wt, seq: readPending(wt)?.seq ?? 0, fromPending: pendingWts.includes(wt) }))
    sleep(ADVISORY_GRACE_MS)
    carry = []
    const results = new Map<string, boolean>()
    for (const { wt } of states) {
      const r = runAdvisoryCycle({ workRoot: wt, now: now(), observations: obs(wt) })
      results.set(wt, r.more)
      if (r.more) carry.push(wt)
    }
    for (const { wt, seq, fromPending } of states) {
      // 退出前置条件：水位后仍有未判条目（more）⇒ 不得清 pending
      if (fromPending && !results.get(wt)) clearPendingIfUnchanged(wt, seq)
    }
    if (carry.length === 0 && listPendingWorktrees(info).length === 0) break
  }
  return { rounds, remaining: [...new Set([...carry, ...listPendingWorktrees(info)])] }
}
