/**
 * pipeline-orchestration-check.ts —— build 内部管线运行时编排的 checker core
 * （`ADR-front-pipeline-orchestration` v3：2026-12-29 用户裁决 B′，编排下沉 build 内部）
 *
 * 两个判定面（同 core，TS 调用与 build 侧 CLI 共用）：
 *   - join 预检：给定拟消费上游集，逐节点判定其可消费性；**不得**用「全 run 任一历史 blocking」直接当 join 结果
 *   - run 审计：全量检查（下游指针 / 顺序 / 图判据 / 代际）
 *
 * 只读、零 prompt、零写：只读 run 根下的 RESULT/manifest 与 canonical `stateRoot` 的 ledger。
 * ledger 由 **canonical 归一的 stateRoot** 推导（不接受调用方任意 `--ledger` 路径；与
 * `lib/delegate-core.ts::canonicalRoot` 同构 — 直接复用其 `canonicalRoot`）。
 *
 * `supersedes` 代际：单父 / 同 run / 禁自指 / 禁环（链自身）/ 禁同父分叉；每条链末端（tip）唯一、
 * run 可多链头；旧代际仅 audit 级不进 gate blocking；当前节点 input_refs 直接或传递闭包引用
 * 已 supersede 节点 ⇒ `stale` ⇒ current blocking；`supersedes` 不进依赖图（只由 input_refs 派生边）。
 *
 * 内部 finding → 用户级映射白名单（D3.3）：只做白名单枚举 → 固定用户级文案；
 * 禁止把内部 `code`/`detail` 原文拼进任何对外文本。
 */
import { execFileSync } from "node:child_process"
import { createHash, randomBytes } from "node:crypto"
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs"
import path from "node:path"

import { canonicalRoot, type GitRunner } from "./delegate-core.ts"
import {
  REQUIRED_SECTIONS,
  hasHandoffFirstLine,
  parseLedger,
  parseManifest,
  parseResult,
  splitSections,
  type LedgerIndex,
  type LedgerRow,
  type ParsedManifest,
  type ParsedResult,
} from "../scripts/pipeline-handoff-check.ts"

// ── 常量 ────────────────────────────────────────────────────────────────────

export const RUN_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/
export const NODE_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/
export const DEFAULT_RUNS_DIR = ".rddf/pipeline-runs"

/** 内部 finding：只有严重度在 gate 判定里分档，code/detail 永不进对外文本。 */
export type FindingSeverity = "current blocking" | "audit" | "unobserved" | "info"

export interface Finding {
  code: string
  node?: string
  detail: string
  severity: FindingSeverity
}

interface Issue {
  code: string
  detail: string
  node?: string
}

// ── run_id / node_id ────────────────────────────────────────────────────────

/** 字符集 + 长度 + 无 `..` / 尾随 `.`（防 `node_id` 作目录名时逃逸/歧义）。 */
export function isValidRunId(value: unknown): value is string {
  if (typeof value !== "string") return false
  if (!RUN_ID_RE.test(value)) return false
  if (value.includes("..")) return false
  if (value.endsWith(".")) return false
  return true
}

export function isValidNodeId(value: unknown): value is string {
  if (typeof value !== "string") return false
  if (!NODE_ID_RE.test(value)) return false
  if (value.includes("..")) return false
  if (value.endsWith(".")) return false
  return true
}

/**
 * 生成 `run_id`：`<slug>-<suffix>`。slug 规范化成合法字符集；suffix 缺省随机 hex（足够随机后缀）。
 * ⚠ 无跨 runner / 跨会话的原子唯一保证（ADR D1.1）。
 */
export function generateRunId(base = "run", suffix?: string): string {
  const slug =
    base
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^[^a-z0-9]+/, "")
      .replace(/\.+$/, "")
      .slice(0, 40) || "run"
  const rand = suffix ?? randomBytes(4).toString("hex")
  const id = `${slug}-${rand}`
  if (!isValidRunId(id)) throw new Error(`生成的 run_id 不合法: ${id}`)
  return id
}

// ── run 根 / allowed roots / .gitignore ────────────────────────────────────

export interface RootCheck {
  ok: boolean
  reason?: string
}

export function defaultRunRoot(workRoot: string, runId: string): string {
  return path.join(path.resolve(workRoot), DEFAULT_RUNS_DIR, runId)
}

/** `candidate` 是否严格位于 `root` 之内（不含 root 本身）。 */
export function isWithinRoot(candidate: string, root: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(candidate))
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel)
}

/** realpath；路径不存在时向上找最近存在祖先并拼接剩余段。 */
export function realpathOrNearest(p: string): string {
  const abs = path.resolve(p)
  const tail: string[] = []
  let cur = abs
  for (;;) {
    try {
      return path.join(realpathSync(cur), ...tail.reverse())
    } catch {
      const parent = path.dirname(cur)
      if (parent === cur) return abs
      tail.push(path.basename(cur))
      cur = parent
    }
  }
}

/** run 根 basename 与给定 run_id 一致（ADR D1.3）。 */
export function checkRunRootIdentity(runRoot: string, runId: string): RootCheck {
  if (!isValidRunId(runId)) return { ok: false, reason: `非法 run_id: ${String(runId)}` }
  const base = path.basename(path.resolve(runRoot))
  if (base !== runId) return { ok: false, reason: "run 根 basename 与 run_id 不一致" }
  return { ok: true }
}

/** 根已存在 ⇒ 拒绝复用（ADR D1.1）。 */
export function checkRunRootFresh(runRoot: string): RootCheck {
  if (existsSync(runRoot)) return { ok: false, reason: "run 根已存在（拒绝复用）" }
  return { ok: true }
}

/**
 * allowed roots 校验（默认根或 `workRoot` 内显式版本化根；越出 `workRoot` 拒绝）：
 * 拒绝 `..` 段 / 绝对外部路径 / symlink 逃逸 / 文件冒充目录。
 */
export function checkRunRoot(runRoot: string, workRoot: string, runId?: string): RootCheck {
  if (typeof runRoot !== "string" || runRoot.trim() === "") return { ok: false, reason: "run 根为空" }
  if (runRoot.split(/[\\/]+/).includes("..")) return { ok: false, reason: "run 根含 `..` 段" }
  const absRoot = path.resolve(runRoot)
  const absWork = realpathOrNearest(workRoot)
  const realRoot = realpathOrNearest(absRoot)
  if (!isWithinRoot(realRoot, absWork)) return { ok: false, reason: "run 根越出 workRoot" }
  if (existsSync(absRoot)) {
    let st
    try {
      st = lstatSync(absRoot)
    } catch {
      return { ok: false, reason: "run 根不可读" }
    }
    if (st.isSymbolicLink()) return { ok: false, reason: "run 根是 symlink（逃逸）" }
    if (!statSync(absRoot).isDirectory()) return { ok: false, reason: "run 根是普通文件（冒充目录）" }
  }
  if (runId !== undefined) {
    const ident = checkRunRootIdentity(absRoot, runId)
    if (!ident.ok) return ident
  }
  return { ok: true }
}

export type GitIgnoreProbe = (runRoot: string, workRoot: string) => boolean

const defaultGitIgnoreProbe: GitIgnoreProbe = (runRoot, workRoot) => {
  const rel = path.relative(path.resolve(workRoot), path.resolve(runRoot))
  if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) return false
  try {
    // 在**目标 workRoot 仓**核验 ignore 规则（worktree 下即 worktree 仓）
    execFileSync("git", ["-C", workRoot, "check-ignore", "-q", "--", rel], { stdio: "ignore" })
    return true
  } catch {
    return false
  }
}

/** `.gitignore` 覆盖核验：未命中 ⇒ 拒绝在该根启动（或显式降级并告知，不得默认声称已 ignored）。 */
export function checkGitignoreCoverage(
  workRoot: string,
  runRoot: string,
  probe: GitIgnoreProbe = defaultGitIgnoreProbe,
): RootCheck {
  if (!isWithinRoot(runRoot, workRoot)) return { ok: false, reason: "run 根不在 workRoot 内" }
  return probe(runRoot, workRoot)
    ? { ok: true }
    : { ok: false, reason: "目标工程 .gitignore 未覆盖 run 根（拒绝启动或显式降级告知）" }
}

/** 该节点内部 `Brief.scope` 必须包含 `<run-root>/<node_id>/`（ADR D2）。 */
export function buildNodeScope(runRoot: string, nodeId: string, extra: string[] = []): string[] {
  if (!isValidNodeId(nodeId)) throw new Error(`非法 node_id: ${String(nodeId)}`)
  return [`${runRoot.replace(/\/+$/, "")}/${nodeId}/`, ...extra]
}

// ── stateRoot / ledger ──────────────────────────────────────────────────────

export type StateRootResult =
  | { stateRoot: string; workRoot: string; vcs: true }
  | { error: string }

/** canonical 归一的 `stateRoot`；非 git 仓 / `git rev-parse` 失败 ⇒ fail-closed。 */
export function resolvePipelineStateRoot(dir: string, gitRunner?: GitRunner): StateRootResult {
  const r = canonicalRoot(dir, gitRunner)
  if (!r.vcs) return { error: "无法推导 stateRoot（非 git 仓 / git rev-parse 失败）" }
  return { stateRoot: r.stateRoot, workRoot: r.workRoot, vcs: true }
}

export function ledgerPathFor(stateRoot: string): string {
  return path.join(path.resolve(stateRoot), ".rddf", "state", "ledger.jsonl")
}

export interface LedgerRead {
  status: "ok" | "unobserved"
  reason?: string
  path: string
  index?: LedgerIndex
}

/**
 * 严格 ledger 解析：空文件 / JSON 损坏 / 并发半行 / 无有效行 ⇒ `unobserved`。
 * （缺失 / EACCES 见 {@link readLedgerForStateRoot}）
 */
export function parseLedgerStrict(raw: string, p = ""): LedgerRead {
  if (raw.trim() === "") return { status: "unobserved", reason: "ledger 为空文件", path: p }
  const lines = raw.split(/\r?\n/)
  while (lines.length > 0 && lines[lines.length - 1].trim() === "") lines.pop()
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim()
    if (t === "") continue
    try {
      const v = JSON.parse(t)
      if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("non-object")
    } catch {
      return { status: "unobserved", reason: `ledger JSON 损坏 / 半行（第 ${i + 1} 行）`, path: p }
    }
  }
  const index = parseLedger(raw)
  if (index.rows.length === 0) return { status: "unobserved", reason: "ledger 无有效行", path: p }
  return { status: "ok", path: p, index }
}

export function readLedgerForStateRoot(stateRoot: string): LedgerRead {
  const p = ledgerPathFor(stateRoot)
  if (!existsSync(p)) return { status: "unobserved", reason: "ledger 缺失", path: p }
  let raw: string
  try {
    raw = readFileSync(p, "utf8")
  } catch {
    return { status: "unobserved", reason: "ledger 不可读（EACCES 等）", path: p }
  }
  return parseLedgerStrict(raw, p)
}

// ── 节点模型 ────────────────────────────────────────────────────────────────

export interface InputRef {
  nodeId: string
  manifestPath: string
  version?: string
  resultSha256?: string
}

export interface NodeModel {
  id: string
  dir: string
  hasResult: boolean
  hasManifest: boolean
  nodeId?: string
  runId?: string
  dispatchId?: string
  supersedes?: string
  result?: ParsedResult
  manifest?: ParsedManifest
  inputs: InputRef[]
  resultSha256?: string
  resultText?: string
}

const SUPERSEDES_LINE_RE = /^\s*[-*]\s*supersedes\s*:\s*(.*)$/

function parseSupersedesFromResult(text: string): string | undefined {
  const sec = splitSections(text).get(1)
  if (!sec) return undefined
  for (const line of sec.body.split(/\r?\n/)) {
    const m = SUPERSEDES_LINE_RE.exec(line)
    if (m) {
      const v = m[1].trim()
      return v === "" ? undefined : v
    }
  }
  return undefined
}

function parseSupersedesFromManifest(text: string): string | undefined {
  for (const line of text.split(/\r?\n/)) {
    const m = SUPERSEDES_LINE_RE.exec(line)
    if (m) {
      const v = m[1].trim()
      return v === "" ? undefined : v
    }
  }
  return undefined
}

function sha256Hex(buf: Buffer | string): string {
  return createHash("sha256").update(buf).digest("hex")
}

function readNode(runRoot: string, nodeId: string): NodeModel {
  const dir = path.join(runRoot, nodeId)
  const resultPath = path.join(dir, "RESULT.md")
  const manifestPath = path.join(dir, "manifest.md")
  const model: NodeModel = {
    id: nodeId,
    dir,
    hasResult: existsSync(resultPath),
    hasManifest: existsSync(manifestPath),
    inputs: [],
  }
  if (model.hasResult) {
    try {
      const buf = readFileSync(resultPath)
      model.resultText = buf.toString("utf8")
      model.resultSha256 = sha256Hex(buf)
      model.result = parseResult(model.resultText)
      model.nodeId = model.result.nodeId
      model.runId = model.result.runId
      model.dispatchId = model.result.dispatchId
      model.inputs = model.result.inputs.map((i) => ({
        nodeId: i.nodeId,
        manifestPath: i.manifestPath,
        version: i.version,
        resultSha256: i.resultSha256,
      }))
      model.supersedes = parseSupersedesFromResult(model.resultText)
    } catch {
      // 读失败 ⇒ 按缺失处理（由调用方 issue 报告）
    }
  }
  if (model.hasManifest) {
    try {
      const text = readFileSync(manifestPath, "utf8")
      model.manifest = parseManifest(text)
      model.supersedes = model.supersedes ?? parseSupersedesFromManifest(text)
    } catch {
      // 同上
    }
  }
  return model
}

// ── 单节点 issue ────────────────────────────────────────────────────────────

function nodeIssues(m: NodeModel, runId: string): Issue[] {
  const issues: Issue[] = []
  if (!m.hasResult) issues.push({ code: "result_missing", detail: "RESULT 缺失" })
  if (!m.hasManifest) issues.push({ code: "manifest_missing", detail: "manifest 缺失" })
  if (m.result) {
    const titles = new Set(m.result.sectionTitles)
    for (const s of REQUIRED_SECTIONS) {
      if (!titles.has(s.title)) {
        issues.push({ code: "result_sections_missing", detail: `RESULT 缺小节 ${s.no}. ${s.title}` })
      }
    }
    if (m.result.nodeId !== m.id) {
      issues.push({ code: "node_id_mismatch", detail: "RESULT 的 node_id 与目录名不一致" })
    }
    if (m.result.runId !== runId) {
      issues.push({ code: "run_id_missing_or_mismatch", detail: "RESULT 的 run_id 与 run 根 basename 不一致" })
    }
    if (m.result.inputsMalformed) {
      issues.push({ code: "input_ref_malformed", detail: m.result.inputsMalformed })
    }
    if (m.result.acceptanceMalformed.length > 0) {
      issues.push({ code: "result_acceptance_invalid", detail: "RESULT §4 存在畸形验收行" })
    }
    if (m.result.acceptanceItems.some((a) => a.status === "FAIL")) {
      issues.push({ code: "acceptance_failed", detail: "RESULT §4 有 FAIL 验收项" })
    }
    if (m.result.dispatchId === undefined || m.result.dispatchId === "") {
      issues.push({ code: "dispatch_id_unresolved", detail: "RESULT 缺 dispatch_id ⇒ 无法关联 ledger" })
    }
  }
  if (m.manifest) {
    if (m.manifest.nodeId !== m.id) {
      issues.push({ code: "node_id_mismatch", detail: "manifest 的 node_id 与目录名不一致" })
    }
    if (m.manifest.runId !== runId) {
      issues.push({ code: "run_id_missing_or_mismatch", detail: "manifest 的 run_id 与 run 根 basename 不一致" })
    }
    const rp = m.manifest.resultPath
    if (rp !== undefined) {
      // result_path 不得逃逸节点目录
      const abs = path.resolve(m.dir, rp)
      if (!isWithinRoot(abs, m.dir)) {
        issues.push({ code: "result_path_escape", detail: "manifest.result_path 逃出节点目录" })
      }
    }
    if (m.manifest.resultSha256 !== undefined && m.resultSha256 !== undefined && m.manifest.resultSha256 !== m.resultSha256) {
      issues.push({ code: "manifest_result_sha_mismatch", detail: "manifest.result_sha256 与当前 RESULT 字节不一致" })
    }
  }
  // supersedes 镜像一致（RESULT §1 ↔ manifest）：RESULT 有 / manifest 无 / 值不同 ⇒ blocking
  if (m.result && m.manifest) {
    let fromResult: string | undefined
    if (m.resultText) {
      const sec = splitSections(m.resultText).get(1)
      if (sec) {
        for (const line of sec.body.split(/\r?\n/)) {
          const mm = SUPERSEDES_LINE_RE.exec(line)
          if (mm) {
            fromResult = mm[1].trim() || undefined
            break
          }
        }
      }
    }
    const manifestText = (() => {
      try {
        return readFileSync(path.join(m.dir, "manifest.md"), "utf8")
      } catch {
        return ""
      }
    })()
    const fromManifest = parseSupersedesFromManifest(manifestText)
    if ((fromResult ?? "") !== (fromManifest ?? "")) {
      issues.push({ code: "supersedes_mirror_mismatch", detail: "supersedes 在 RESULT §1 与 manifest 不一致" })
    }
  }
  return issues
}

// ── 代际代数（supersedes） ──────────────────────────────────────────────────

export interface GenerationInfo {
  /** 被任何同 run 节点 `supersedes` 引用过（旧代际） */
  superseded: Set<string>
  /** 每条链末端（tip）—— 未被 supersede 的节点；run 可多 tip */
  tips: string[]
  /** 每个节点 ⇒ supersede 它的节点（tip 定位） */
  supersededBy: Map<string, string[]>
  /** 代际校验 issue（run 级，不含节点自身 issues） */
  issues: Issue[]
}

export function analyzeGenerations(nodes: Map<string, NodeModel>): GenerationInfo {
  const supersededBy = new Map<string, string[]>()
  const issues: Issue[] = []
  const link = new Map<string, string>() // node → old (valid single parent only)

  for (const [id, m] of nodes) {
    const s = m.supersedes
    if (s === undefined) continue
    if (!isValidNodeId(s)) {
      issues.push({ code: "supersedes_dangling", node: id, detail: `supersedes 目标非法: ${s}` })
      continue
    }
    if (s === id) {
      issues.push({ code: "supersedes_self", node: id, detail: "supersedes 禁自指" })
      continue
    }
    if (!nodes.has(s)) {
      issues.push({ code: "supersedes_dangling", node: id, detail: `supersedes 目标不存在于同 run: ${s}` })
      continue
    }
    const list = supersededBy.get(s) ?? []
    list.push(id)
    supersededBy.set(s, list)
  }

  // 同父分叉：同一 old 被 >1 节点引用
  for (const [old, by] of supersededBy) {
    if (by.length > 1) {
      for (const n of by) {
        issues.push({ code: "supersedes_fork", node: n, detail: `同父分叉：同一旧节点 ${old} 被多个节点引用` })
      }
    }
  }

  // 建立有效单边（仅当目标存在且非自指）供环检测
  for (const [id, m] of nodes) {
    const s = m.supersedes
    if (s !== undefined && s !== id && nodes.has(s)) link.set(id, s)
  }
  // 环检测（supersedes 链自身的环）
  const state = new Map<string, 0 | 1 | 2>() // 0 unvisited /1 visiting /2 done
  const inCycle = new Set<string>()
  const visit = (id: string, stack: string[]): void => {
    const st = state.get(id) ?? 0
    if (st === 2) return
    if (st === 1) {
      // 找到环：从 stack 里截出环
      const idx = stack.indexOf(id)
      for (const n of stack.slice(idx)) inCycle.add(n)
      return
    }
    state.set(id, 1)
    stack.push(id)
    const nxt = link.get(id)
    if (nxt !== undefined) visit(nxt, stack)
    stack.pop()
    state.set(id, 2)
  }
  for (const id of link.keys()) visit(id, [])
  for (const id of inCycle) {
    issues.push({ code: "supersedes_cycle", node: id, detail: "supersedes 链自身成环" })
  }

  const superseded = new Set<string>(supersededBy.keys())
  const tips = [...nodes.keys()].filter((id) => !superseded.has(id))
  return { superseded, tips, supersededBy, issues }
}

// ── ledger 关联（节点可消费性） ────────────────────────────────────────────

function ledgerIssuesForNode(m: NodeModel, index: LedgerIndex): Issue[] {
  const issues: Issue[] = []
  if (m.dispatchId === undefined || m.dispatchId === "") return issues
  const rows: LedgerRow[] = index.byDispatchId.get(m.dispatchId) ?? []
  if (rows.length !== 1) {
    issues.push({ code: "dispatch_id_unresolved", detail: `dispatch_id 在 ledger 中匹配到 ${rows.length} 行` })
    return issues
  }
  const row = rows[0]
  if (row.settled !== true || row.outcome !== "succeeded") {
    issues.push({ code: "dispatch_id_unresolved", detail: "ledger 行未 settled / outcome 非 succeeded" })
  }
  if (hasHandoffFirstLine(row.last_assistant_text)) {
    issues.push({ code: "handoff", detail: "HANDOFF 首行 ⇒ 不可消费" })
  }
  if (row.blocked_reason !== undefined && row.blocked_reason !== null && row.blocked_reason !== "") {
    issues.push({ code: "blocked_reason", detail: "blocked_reason 非空 ⇒ 不可消费" })
  }
  if (Array.isArray(row.out_of_scope_files) && row.out_of_scope_files.length > 0) {
    issues.push({ code: "out_of_scope_files", detail: "out_of_scope_files 非空 ⇒ 不可消费" })
  }
  return issues
}

// ── 运行分析（全量 findings + 代际分档） ──────────────────────────────────

export interface RunAnalysis {
  runRoot: string
  runId: string
  nodes: Map<string, NodeModel>
  generations: GenerationInfo
  /** 节点级 issues：旧代际 ⇒ audit；当前代际 ⇒ current blocking */
  findings: Finding[]
  /** 归入不依赖节点的 unobserved（ledger 不可读等） */
  unobserved: Finding[]
  ledger: LedgerRead
}

function listNodeDirs(runRoot: string): string[] {
  if (!existsSync(runRoot)) return []
  let entries: string[]
  try {
    entries = readdirSync(runRoot)
  } catch {
    return []
  }
  const out: string[] = []
  for (const name of entries) {
    if (name.startsWith(".")) continue
    try {
      if (statSync(path.join(runRoot, name)).isDirectory()) out.push(name)
    } catch {
      /* skip */
    }
  }
  return out.sort()
}

function staleInputsForNode(id: string, nodes: Map<string, NodeModel>, superseded: Set<string>): Issue[] {
  // input_refs 直接或传递闭包引用已 supersede 节点 ⇒ stale
  const seen = new Set<string>()
  const stack = [...(nodes.get(id)?.inputs.map((i) => i.nodeId) ?? [])]
  const hit = new Set<string>()
  while (stack.length > 0) {
    const cur = stack.pop()!
    if (seen.has(cur)) continue
    seen.add(cur)
    if (superseded.has(cur)) hit.add(cur)
    const m = nodes.get(cur)
    if (m) for (const inp of m.inputs) stack.push(inp.nodeId)
  }
  return hit.size > 0
    ? [{ code: "stale", detail: `输入直接或传递闭包引用了已 supersede 节点: ${[...hit].join(",")}` }]
    : []
}

export function analyzeRun(
  runRoot: string,
  opts: { ledger?: LedgerRead } = {},
): RunAnalysis {
  const runId = path.basename(path.resolve(runRoot))
  const ledger: LedgerRead = opts.ledger ?? { status: "unobserved", reason: "ledger 未提供", path: "" }
  const nodes = new Map<string, NodeModel>()
  const entryFindings: Finding[] = []

  if (!isValidRunId(runId)) {
    entryFindings.push({
      code: "run_root_invalid",
      detail: "run 根 basename 不是合法 run_id",
      severity: "current blocking",
    })
  }
  if (!existsSync(runRoot) || !statSync(runRoot).isDirectory()) {
    entryFindings.push({
      code: "run_root_invalid",
      detail: "run 根不存在或不是目录（未观测，不自动创建）",
      severity: "unobserved",
    })
  } else {
    for (const name of listNodeDirs(runRoot)) {
      if (!isValidNodeId(name)) {
        entryFindings.push({
          code: "node_id_invalid",
          node: name,
          detail: "节点目录名不是合法 node_id",
          severity: "current blocking",
        })
        continue
      }
      nodes.set(name, readNode(runRoot, name))
    }
  }

  const generations = analyzeGenerations(nodes)
  const findings: Finding[] = [...entryFindings]

  for (const gIssue of generations.issues) {
    findings.push({
      code: gIssue.code,
      node: gIssue.node,
      detail: gIssue.detail,
      severity: "current blocking",
    })
  }

  for (const [id, m] of nodes) {
    const isOld = generations.superseded.has(id)
    const sev: FindingSeverity = isOld ? "audit" : "current blocking"
    for (const iss of nodeIssues(m, runId)) {
      findings.push({ code: iss.code, node: id, detail: iss.detail, severity: sev })
    }
    if (!isOld) {
      for (const iss of staleInputsForNode(id, nodes, generations.superseded)) {
        findings.push({ code: iss.code, node: id, detail: iss.detail, severity: "current blocking" })
      }
    }
    if (ledger.status === "ok" && ledger.index) {
      for (const iss of ledgerIssuesForNode(m, ledger.index)) {
        findings.push({ code: iss.code, node: id, detail: iss.detail, severity: sev })
      }
    }
    // 下游 input_refs 的 sha 与上游实际 RESULT sha 比对（仅当二者可得）
    if (!isOld) {
      for (const inp of m.inputs) {
        const up = nodes.get(inp.nodeId)
        if (up && inp.resultSha256 && up.resultSha256 && inp.resultSha256 !== up.resultSha256) {
          findings.push({
            code: "input_ref_sha_mismatch",
            node: id,
            detail: `input_refs 摘要与上游 RESULT 实际字节不一致（上游 ${inp.nodeId}）`,
            severity: "current blocking",
          })
        }
      }
    }
  }

  const unobserved: Finding[] = []
  if (ledger.status === "unobserved") {
    unobserved.push({
      code: "ledger_unobserved",
      detail: ledger.reason ?? "ledger 不可读",
      severity: "unobserved",
    })
  }

  return { runRoot, runId, nodes, generations, findings, unobserved, ledger }
}

// ── gate 判定 ───────────────────────────────────────────────────────────────

export interface GateReport {
  gate: "clear" | "blocking"
  findings: Finding[]
  blocking: number
  audit: number
  unobserved: number
}

function toGate(findings: Finding[], unobserved: Finding[]): GateReport {
  const all = [...findings, ...unobserved]
  const blocking = all.filter((f) => f.severity === "current blocking").length
  const unobs = all.filter((f) => f.severity === "unobserved").length
  return {
    gate: blocking > 0 || unobs > 0 ? "blocking" : "clear",
    findings: all,
    blocking,
    audit: all.filter((f) => f.severity === "audit").length,
    unobserved: unobs,
  }
}

/**
 * join 预检：给定拟消费上游集。**只判这些上游节点（及其代际/输入链）**——
 * 不得用「全 run 任一历史 blocking」直接当 join 结果（无关旧红节点不阻断合法上游）。
 * 另：ledger 不可读 ⇒ 全局 `unobserved` ⇒ gate 恒 blocking（fail-closed）。
 */
export function checkJoin(
  runRoot: string,
  upstream: string[],
  opts: { ledger?: LedgerRead } = {},
): GateReport {
  const a = analyzeRun(runRoot, opts)
  const selected = new Set(upstream)
  const findings: Finding[] = []
  for (const id of upstream) {
    if (!a.nodes.has(id)) {
      findings.push({
        code: "result_missing",
        node: id,
        detail: "上游节点不存在 / 未创建",
        severity: "current blocking",
      })
    }
  }
  for (const f of a.findings) {
    if (f.node !== undefined && selected.has(f.node)) findings.push(f)
    else if (f.node === undefined) findings.push(f) // run 级（run_root_invalid 等）
  }
  return toGate(findings, a.unobserved)
}

/** run 审计：全量 findings（当前代际 current blocking；旧代际 audit）。 */
export function auditRun(runRoot: string, opts: { ledger?: LedgerRead } = {}): GateReport {
  const a = analyzeRun(runRoot, opts)
  return toGate(a.findings, a.unobserved)
}

// ── 只读 run 投影 ───────────────────────────────────────────────────────────

export interface RunProjection {
  runRoot: string
  runId: string
  nodes: Array<{
    id: string
    observed: boolean
    current: boolean
    supersededBy: string[]
    consumable: boolean | null
  }>
  edges: Array<{ from: string; to: string }>
  unobserved: string[]
  planKnown: false
  converged: false
  autonomous: "stopped"
}

/** 只读派生：不新增持久文件、不改 `sessions` 形状；无计划真源不报 converged=true。 */
export function projectRun(runRoot: string, opts: { ledger?: LedgerRead } = {}): RunProjection {
  const a = analyzeRun(runRoot, opts)
  const nodes = [...a.nodes.values()].map((m) => {
    const own = a.findings.filter((f) => f.node === m.id && f.severity === "current blocking")
    const observed = m.hasResult || m.hasManifest
    return {
      id: m.id,
      observed,
      current: !a.generations.superseded.has(m.id),
      supersededBy: a.generations.supersededBy.get(m.id) ?? [],
      consumable: observed ? own.length === 0 : null,
    }
  })
  const edges: Array<{ from: string; to: string }> = []
  for (const m of a.nodes.values()) {
    for (const inp of m.inputs) edges.push({ from: inp.nodeId, to: m.id })
  }
  return {
    runRoot,
    runId: a.runId,
    nodes,
    edges,
    unobserved: a.unobserved.map((f) => f.code),
    planKnown: false,
    converged: false,
    autonomous: "stopped",
  }
}

// ── 内部 finding → 用户级映射白名单（D3.3） ────────────────────────────────

export type Carrier = "D3_state" | "sync_outcome" | "D2_user_outcome"
export type InternalVerdict =
  | "current_blocking"
  | "current_blocking_no_artifact"
  | "unobserved"
  | "audit"
  | "info"

/** 内部 code 闭集（白名单枚举）。新 code 必须在此登记；未知 code 走兜底。 */
export const INTERNAL_CODES = [
  "run_root_invalid",
  "run_id_missing_or_mismatch",
  "node_id_invalid",
  "node_id_mismatch",
  "result_missing",
  "manifest_missing",
  "result_sections_missing",
  "result_path_escape",
  "manifest_result_sha_mismatch",
  "acceptance_failed",
  "result_acceptance_invalid",
  "input_ref_malformed",
  "input_ref_sha_mismatch",
  "handoff",
  "blocked_reason",
  "out_of_scope_files",
  "dispatch_id_unresolved",
  "ledger_unobserved",
  "supersedes_mirror_mismatch",
  "supersedes_dangling",
  "supersedes_self",
  "supersedes_cycle",
  "supersedes_fork",
  "stale",
] as const

const USER_TEXT: Record<string, string> = {
  run_root_invalid: "运行记录无法使用",
  run_id_missing_or_mismatch: "运行记录身份不一致",
  node_id_invalid: "节点标识不合法",
  node_id_mismatch: "节点标识不一致",
  result_missing: "上游产物缺失",
  manifest_missing: "上游索引缺失",
  result_sections_missing: "上游产物结构不完整",
  result_path_escape: "上游索引路径越界",
  manifest_result_sha_mismatch: "上游产物与索引不一致",
  acceptance_failed: "上游验收未通过",
  result_acceptance_invalid: "上游验收记录格式无效",
  input_ref_malformed: "上游输入引用格式无效",
  input_ref_sha_mismatch: "上游输入引用与产物不一致",
  handoff: "上游未完成交接",
  blocked_reason: "上游受阻",
  out_of_scope_files: "上游超出范围",
  dispatch_id_unresolved: "上游执行记录无法核对",
  ledger_unobserved: "执行记录不可读，无法判定",
  supersedes_mirror_mismatch: "代际标记在产物与索引间不一致",
  supersedes_dangling: "代际引用目标缺失",
  supersedes_self: "代际引用自指",
  supersedes_cycle: "代际引用成环",
  supersedes_fork: "代际引用分叉",
  stale: "上游引用了已过期的产物",
}

/**
 * 内部 code → 固定用户级文案（白名单枚举）。**未知 code 走兜底**且**不回显原文**
 * （禁止把内部 `code`/`detail` 原文拼进对外文本）。
 */
export function userTextForFinding(code: string): string {
  return USER_TEXT[code] ?? "存在无法判定的检查项"
}

export interface UserMapping {
  /** 用户级枚举值；`null` = 不改变任何载体结论（audit / info no-op） */
  value: string | null
  /** 仅 unobserved 的 D2 载体给 `unknown`（D13.2 前不得写 `verified`） */
  verification?: string
  terminal?: boolean
}

/**
 * D3.3 映射表（按载体分列）：三载体 × 四判定类（current blocking 两子情形 / unobserved / audit / info）。
 * ⚠ `verification` 在宿主证据提供方（D13.2）落地前**不得**写 `verified`。
 */
export function mapVerdictToUser(verdict: InternalVerdict, carrier: Carrier): UserMapping {
  switch (verdict) {
    case "current_blocking":
      if (carrier === "D3_state") return { value: "terminal" }
      if (carrier === "sync_outcome") return { value: "failed" }
      return { value: "partial" }
    case "current_blocking_no_artifact":
      if (carrier === "D3_state") return { value: "terminal" }
      if (carrier === "sync_outcome") return { value: "failed" }
      return { value: "failed" }
    case "unobserved":
      if (carrier === "D3_state") return { value: "unknown" }
      if (carrier === "sync_outcome") return { value: "unknown" }
      return { value: null, verification: "unknown", terminal: false }
    case "audit":
    case "info":
      return { value: null }
  }
}
