#!/usr/bin/env bun
/**
 * pipeline-handoff-check.ts —— 两节点工程交接的**机械判据载体**（front 编排 / build 执行）
 *
 * 用途：给「front 派发 A → A 落具名交付物 → front 派发 B（只带指针）→ B 回指决策」这条
 * 交接链提供**可机判**的检查，替代「靠 prompt 约定」的写法。
 *
 * ⚠ **自包含**：不 import `lib/**`、不 import `plugins/**` ⇒ 不触碰任何派发机制面。
 *   本脚本只读**产物文件**（后端写的 RESULT/manifest 与下游收到的简报副本），
 *   不读会话库、不改任何状态 ⇒ 试验期零风险。
 *
 * 试验目录布局（**每个节点一个目录；目录名 = node_id**）：
 *   <trial-dir>/
 *     A/
 *       RESULT.md          # A 的具名交付物（后端写）
 *       manifest.md        # A 给 front 的小索引（后端写；front 只读它）
 *     B/
 *       brief-received.md  # B 实际收到的简报副本（后端写）
 *       RESULT.md          # B 的具名交付物（后端写）
 *
 * ⚠ **边从产物派生，不来自旁路元数据文件** ⇒ front 不需要写任何东西
 *   （front 是 `edit: deny`），也不存在「第二份真相」。
 *
 * 用法:
 *   bun scripts/pipeline-handoff-check.ts <trial-dir> [--json] [--max-brief-bytes N] [--strict-time] [--ledger <ledger.jsonl>]
 *
 * ⚠ `--ledger`（delegate 插件的 `<stateRoot>/.rddf/state/ledger.jsonl`）⇒ **独立取证**：
 *   派发行带 `dispatched_at`（下游派发时刻，缺省回退 `recorded_at`）、`goal`（**实际派发的目标文本**）；
 *   终态行带 `completed_at`（上游完成时刻）、`settled`、`outcome`。
 *   ⇒ 交接顺序与交接形态都可不依赖后端自述判定。
 *   节点与 ledger 的关联靠 **dispatch_id**（RESULT.md §1 的 `dispatch_id` 精确唯一匹配）。
 *
 * 判据分层（ADR-front-engineering-pipeline-handoff 修订 D6–D8）：
 *   - D6 可消费排除项：HANDOFF 首行 / blocked_reason / out_of_scope_files / RESULT §4 / 结构封闭集；
 *   - D7 fail-closed：`manifest.result_path` 逃逸、顺序字段时间戳非法 ⇒ blocking；
 *   - D8 `result_sha256` 三方比对：manifest ↔ 当前 RESULT 字节 ↔ input_refs 第 4 段 ↔ goal 摘要 token。
 *
 * 退出码: 0 无阻断 / 1 有阻断 / 2 用法错 / 3 trial 目录缺失或不可解析
 */
import { createHash } from "node:crypto"
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs"
import path from "node:path"

// ── 类型 ────────────────────────────────────────────────────────────────────
export type Severity = "blocking" | "info"

export interface Violation {
  code: string
  node?: string
  detail: string
  severity: Severity
}

export interface ParsedInput {
  nodeId: string
  manifestPath: string
  version?: string
  /** D8：input_refs 第 4 段（下游实际消费的 RESULT 字节摘要） */
  resultSha256?: string
}

/** D6：RESULT §4 验收项的精确解析结果（`- <判据> :: PASS|FAIL :: <证据>`） */
export interface AcceptanceItem {
  criterion: string
  status: "PASS" | "FAIL"
  evidence: string
}

export interface ParsedResult {
  nodeId?: string
  runId?: string
  goalKey?: string
  dispatchId?: string
  startedAt?: string
  completedAt?: string
  inputs: ParsedInput[]
  /** §2 畸形原因（非空 ⇒ input_ref_malformed） */
  inputsMalformed?: string
  outputs: string[]
  acceptance: string[]
  /** §4 合法验收项（精确解析，非子串搜索） */
  acceptanceItems: AcceptanceItem[]
  /** §4 畸形行（不匹配 `- <判据> :: PASS|FAIL :: <证据>` 的行） */
  acceptanceMalformed: string[]
  decisions: { id: string; text: string }[]
  assumptions: string[]
  openQuestions: string[]
  failures: string[]
  carried: { nodeId: string; decisionId: string }[]
  /** 实际存在的小节标题（去掉编号前缀），如 "标识"、"决策" */
  sectionTitles: string[]
  /** 实际存在的**完整小节标题行**（含编号），如 "## 5. 决策" —— 转写检测用（避免裸词误判） */
  sectionHeadings: string[]
}

export interface ParsedManifest {
  nodeId?: string
  runId?: string
  resultPath?: string
  decisionIds: string[]
  version?: string
  dispatchId?: string
  /** D8：RESULT.md 字节级 sha256 */
  resultSha256?: string
  acceptance?: string
  openQuestions?: string
}

export interface TrialNode {
  id: string
  dir: string
  result?: ParsedResult
  manifest?: ParsedManifest
  briefReceived?: string
  /** 当前 RESULT.md 字节级 sha256（D8 用，不读自述） */
  resultSha256?: string
  /** 读取异常标记（core 传）：该节点产物不可读 ⇒ 由调用方按 `unobserved` 处理，谓词不重复判缺失 */
  readUnavailable?: boolean
}

export interface CheckOptions {
  maxBriefBytes?: number
  /** 时间戳为后端自述：默认只作 blocking 依据 + 额外产出 info 标注证据强度 */
  strictTime?: boolean
  /** delegate 插件的 ledger 原文（JSONL）⇒ 提供**独立取证**（派发时刻 + 实际派发的 goal） */
  ledgerText?: string
}

// ── 常量 ────────────────────────────────────────────────────────────────────
/** RESULT.md 的**固定小节**（编号 + 名称）—— 缺一即 blocking */
export const REQUIRED_SECTIONS: { no: number; title: string }[] = [
  { no: 1, title: "标识" },
  { no: 2, title: "输入" },
  { no: 3, title: "输出" },
  { no: 4, title: "验收" },
  { no: 5, title: "决策" },
  { no: 6, title: "假设" },
  { no: 7, title: "开放问题" },
  { no: 8, title: "失败与未覆盖" },
  { no: 9, title: "下游契约" },
]

/**
 * 默认简报字节上限（`checkTrial` 契约默认，4000B）—— 交接应是「指针 + 少量裁决」，不是转写正文。
 * ⚠ 管线 core 的预算常量（12000B）在 `lib/pipeline-orchestration-check.ts`
 *   （`DEFAULT_PIPELINE_MAX_BRIEF_BYTES`，显式传入）—— 本常量只作 checkTrial / CLI 默认值，不随管线放宽。
 */
export const DEFAULT_MAX_BRIEF_BYTES = 4000

const SECTION_HEADING = /^##\s+(\d+)\.\s*(.+?)\s*$/
const FIELD_LINE = /^\s*[-*]\s*([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/
/** D8：input_refs 四段 —— `- <上游 node_id> :: <manifest 路径> :: <版本> :: <64 hex>`（大小写敏感） */
const INPUT_LINE =
  /^\s*[-*]\s*([A-Za-z0-9._-]+)\s*::\s*(\S+)\s*::\s*(\S+)\s*::\s*([0-9a-f]{64})\s*$/
/** D6：§4 验收项 —— `- <非空判据> :: PASS|FAIL :: <非空证据>`（整行匹配；状态只认第二段精确值） */
const ACCEPTANCE_LINE = /^\s*[-*]\s+(.+?)\s*::\s*(PASS|FAIL)\s*::\s*(.+?)\s*$/
const DECISION_LINE = /^\s*[-*]\s*(D[0-9]+)\s*::\s*(.*)$/
/** 下游契约行：`- <node_id>/<D-id> :: ...`（node_id 可含 `/`，取最后一个 `/` 前的部分） */
const CARRIED_LINE = /^\s*[-*]\s*(.+)\/(D[0-9]+)\s*::\s*(.*)$/

/** D8：manifest/input_refs 的摘要为 64 位小写 hex（字节级 sha256） */
export const SHA256_HEX_RE = /^[0-9a-f]{64}$/
/** D8：goal 里的摘要 token（词边界锚定；`xresult_sha256=` / 65 位 hex 不算） */
const GOAL_DIGEST_TOKEN_SRC = String.raw`\bresult_sha256=([0-9a-f]{64})\b`
/** D7：RFC 3339 / ISO 8601 子集（带 Z 或显式 offset） */
const RFC3339_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/

/** D6.5：结构校验封闭集（逐项枚举；不得出现「等」） */
export const STRUCTURE_CHECK_ITEMS = [
  "RESULT 结构",
  "run_id",
  "node_id",
  "manifest decision_ids 镜像",
  "result_path",
  "result_sha256",
  "§4",
] as const

/** D6.5 结构项对应的 blocking 违规码（上游命中即不可消费） */
const STRUCTURAL_BLOCKING_CODES = new Set([
  "result_missing",
  "manifest_missing",
  "result_sections_missing",
  "result_node_id_mismatch",
  "manifest_node_id_mismatch",
  "run_id_missing_or_mismatch",
  "manifest_decision_ids_mismatch",
  "input_ref_malformed",
  "manifest_result_path_missing",
  "manifest_result_path_escape",
  "manifest_result_sha_mismatch",
  "result_acceptance_invalid",
])

// ── 解析工具 ────────────────────────────────────────────────────────────────
/** 剥离围栏代码块 —— 产物里的**示例代码**不得被当成小节标题或标记行 */
export function stripFenced(text: string): string {
  return text.replace(/^```[\s\S]*?^```$/gm, "")
}

/** 拆出 `## N. 标题` 小节 → Map<编号, {title, body}> */
export function splitSections(text: string): Map<number, { title: string; body: string }> {
  const out = new Map<number, { title: string; body: string }>()
  const lines = stripFenced(text).split(/\r?\n/)
  let current: { no: number; title: string; lines: string[] } | null = null
  const flush = () => {
    if (current) out.set(current.no, { title: current.title, body: current.lines.join("\n") })
    current = null
  }
  for (const line of lines) {
    const m = SECTION_HEADING.exec(line)
    if (m) {
      flush()
      current = { no: Number(m[1]), title: m[2], lines: [] }
      continue
    }
    if (current) current.lines.push(line)
  }
  flush()
  return out
}

function bodyLines(body: string): string[] {
  return body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("<!--"))
}

/** 解析 RESULT.md */
export function parseResult(text: string): ParsedResult {
  const sections = splitSections(text)
  const res: ParsedResult = {
    inputs: [],
    outputs: [],
    acceptance: [],
    acceptanceItems: [],
    acceptanceMalformed: [],
    decisions: [],
    assumptions: [],
    openQuestions: [],
    failures: [],
    carried: [],
    sectionTitles: [],
    sectionHeadings: [],
  }
  for (const [no, sec] of sections) {
    res.sectionTitles.push(sec.title)
    res.sectionHeadings.push(`## ${no}. ${sec.title}`)
    const lines = bodyLines(sec.body)
    switch (no) {
      case 1: {
        for (const line of lines) {
          const m = FIELD_LINE.exec(line)
          if (!m) continue
          const key = m[1]
          const val = m[2].trim()
          if (key === "node_id") res.nodeId = val
          else if (key === "run_id") res.runId = val
          else if (key === "goal_key") res.goalKey = val
          else if (key === "dispatch_id") res.dispatchId = val
          else if (key === "started_at") res.startedAt = val
          else if (key === "completed_at") res.completedAt = val
        }
        break
      }
      case 2: {
        // 只校验 bullet 行（模板提示语等非 bullet 行忽略）
        let noneCount = 0
        let bullets = 0
        for (const line of lines) {
          if (!/^[-*]\s+/.test(line)) continue
          bullets += 1
          if (/^[-*]\s+\(none\)\s*$/.test(line)) {
            noneCount += 1
            continue
          }
          const m = INPUT_LINE.exec(line)
          if (m) res.inputs.push({ nodeId: m[1], manifestPath: m[2], version: m[3], resultSha256: m[4] })
          else res.inputsMalformed = res.inputsMalformed ?? `无法解析的 input_ref 行：${line}`
        }
        if (bullets === 0) res.inputsMalformed = res.inputsMalformed ?? "§2 输入区为空（无上游须写 `- (none)`）"
        else if (noneCount > 1) res.inputsMalformed = res.inputsMalformed ?? "§2 出现多条 `- (none)`"
        else if (noneCount > 0 && res.inputs.length > 0)
          res.inputsMalformed = res.inputsMalformed ?? "§2 同时出现 `- (none)` 与 input_ref"
        break
      }
      case 3: {
        for (const line of lines) {
          const m = /^\s*[-*]\s*(\S+)\s*$/.exec(line)
          if (m) res.outputs.push(m[1])
        }
        break
      }
      case 4: {
        res.acceptance.push(...lines)
        for (const line of lines) {
          const m = ACCEPTANCE_LINE.exec(line)
          if (!m || m[1].trim().length === 0 || m[3].trim().length === 0) {
            res.acceptanceMalformed.push(line)
            continue
          }
          res.acceptanceItems.push({
            criterion: m[1].trim(),
            status: m[2] as "PASS" | "FAIL",
            evidence: m[3].trim(),
          })
        }
        break
      }
      case 5: {
        for (const line of lines) {
          const m = DECISION_LINE.exec(line)
          if (m) res.decisions.push({ id: m[1], text: m[2] })
        }
        break
      }
      case 6: {
        res.assumptions.push(...lines)
        break
      }
      case 7: {
        res.openQuestions.push(...lines)
        break
      }
      case 8: {
        res.failures.push(...lines)
        break
      }
      case 9: {
        for (const line of lines) {
          const m = CARRIED_LINE.exec(line)
          if (m) res.carried.push({ nodeId: m[1], decisionId: m[2] })
        }
        break
      }
      default:
        break
    }
  }
  return res
}

/** 解析 manifest.md（front 只读它 ⇒ 它必须小且自足） */
export function parseManifest(text: string): ParsedManifest {
  const res: ParsedManifest = { decisionIds: [] }
  const lines = stripFenced(text)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
  for (const line of lines) {
    const m = FIELD_LINE.exec(line)
    if (m) {
      const key = m[1]
      const val = m[2].trim()
      if (key === "node_id") res.nodeId = val
      else if (key === "run_id") res.runId = val
      else if (key === "result_path") res.resultPath = val
      else if (key === "version") res.version = val
      else if (key === "dispatch_id") res.dispatchId = val
      else if (key === "result_sha256") res.resultSha256 = val
      else if (key === "acceptance") res.acceptance = val
      else if (key === "open_questions") res.openQuestions = val
      else if (key === "decision_ids") {
        res.decisionIds = val
          .split(/[,\s]+/)
          .map((s) => s.trim())
          .filter((s) => s.length > 0)
      }
      continue
    }
    const dm = DECISION_LINE.exec(line)
    if (dm) res.decisionIds.push(dm[1])
  }
  return res
}

/**
 * D7：时间戳格式校验（RFC 3339 / ISO 8601 子集）。
 * 只认带 `Z` 或显式 offset 的完整日期时间，并校验真实日历日期（不只 Date.parse）。
 */
export function isValidTimestamp(value: unknown): value is string {
  if (typeof value !== "string") return false
  const m = RFC3339_RE.exec(value)
  if (!m) return false
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  const hour = Number(m[4])
  const minute = Number(m[5])
  const second = Number(m[6])
  if (month < 1 || month > 12) return false
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
  if (day < 1 || day > daysInMonth) return false
  if (hour > 23 || minute > 59 || second > 59) return false
  const tz = m[7]
  if (tz !== "Z") {
    const oh = Number(tz.slice(1, 3))
    const om = Number(tz.slice(4, 6))
    if (oh > 23 || om > 59) return false
  }
  return Number.isFinite(Date.parse(value))
}

/** D8：从 goal 文本抽取 `result_sha256=<64hex>` token（词边界锚定） */
export function extractResultShaTokens(goal: string): string[] {
  const re = new RegExp(GOAL_DIGEST_TOKEN_SRC, "g")
  const out: string[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(goal)) !== null) out.push(m[1])
  return out
}

/** D6：`last_assistant_text` 首行是否为 `HANDOFF:`（只看首行，不做子串搜索） */
export function hasHandoffFirstLine(text: unknown): boolean {
  if (typeof text !== "string") return false
  const firstLine = text.split(/\r?\n/, 1)[0] ?? ""
  return /^\s*HANDOFF:/.test(firstLine)
}

/** D6：`out_of_scope_files` 是否有内容（数组长度 > 0；字符串保守按非空） */
export function hasOutOfScopeFiles(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0
  if (typeof value === "string") return value.trim().length > 0
  return false
}

/**
 * D6 可消费终结排除项（单节点共享谓词；checkTrial 与 core 两判定面共调，禁止手抄比较逻辑）：
 * 返回空数组 = 可消费；非空 = 排除原因列表。
 */
export function ledgerConsumabilityProblems(row: LedgerRow): string[] {
  const out: string[] = []
  if (!(row.settled === true && row.outcome === "succeeded")) {
    out.push(`settled=${String(row.settled)}, outcome=${String(row.outcome)}（须 settled=true ∧ outcome="succeeded"）`)
  }
  // D6(1)：last_assistant_text 首行 HANDOFF:（单向排除证据；不判 kind/凭据/路由）
  if (hasHandoffFirstLine(row.last_assistant_text)) out.push("last_assistant_text 首行为 HANDOFF:（单向排除证据）")
  // D6(2)：blocked_reason 非空
  if (typeof row.blocked_reason === "string" && row.blocked_reason.trim().length > 0) out.push("blocked_reason 非空")
  // D6(3)：out_of_scope_files 非空
  if (hasOutOfScopeFiles(row.out_of_scope_files)) out.push("out_of_scope_files 非空")
  return out
}

/** 列出 trial 目录下的节点目录（按名排序） */
export function listNodeDirs(trialDir: string): string[] {
  return readdirSync(trialDir)
    .filter((name) => {
      const p = path.join(trialDir, name)
      try {
        return statSync(p).isDirectory()
      } catch {
        return false
      }
    })
    .sort()
}

// ── ledger 解析（独立取证） ─────────────────────────────────────────────────
export interface LedgerRow {
  recorded_at?: string
  event?: string
  outcome?: string | null
  backend_session_id?: string
  goal?: string
  scope?: string[]
  goal_key?: unknown
  work_root?: string
  dispatch_id?: string
  dispatched_at?: string
  completed_at?: string
  settled?: boolean
  /** D6 可消费排除项：delegate ledger 行已有的字段 */
  last_assistant_text?: string
  blocked_reason?: string | null
  out_of_scope_files?: string[]
}

export interface LedgerIndex {
  /** 每个后端 session 的行（按落盘顺序） */
  bySession: Map<string, LedgerRow[]>
  /** 后端 session → 派发行（event=dispatched） */
  dispatch: Map<string, LedgerRow>
  /** 后端 session → 终态行（带 outcome 且非 busy） */
  terminal: Map<string, LedgerRow>
  /** 执行级唯一关联键 dispatch_id → 行列表（>1 行 ⇒ 关联歧义） */
  byDispatchId: Map<string, LedgerRow[]>
  rows: LedgerRow[]
}

/**
 * 解析 `ledger.jsonl`。
 * ⚠ 依据（已核实）：
 *   - 派发行：`event: "dispatched"`，带 `recorded_at`（派发时刻）、`goal`（**实际派发的目标文本**）、
 *     `scope`、`backend_session_id`（`lib/delegate-async.ts:1455-1465`）；
 *   - 终态行：同步 `delegate` 收尾时写，带 `outcome` 与 `recorded_at`（**完成时刻**）
 *     （`lib/delegate-core.ts:2625-2634` + `:2738-2748`）。
 *   ⇒ **派发时刻 vs 完成时刻可得** ⇒ 交接顺序可**独立核验**（不依赖后端自述时间戳）。
 */
export function parseLedger(text: string): LedgerIndex {
  const rows: LedgerRow[] = []
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim()
    if (!t) continue
    try {
      const row = JSON.parse(t)
      if (row && typeof row === "object") rows.push(row as LedgerRow)
    } catch {
      // 坏行跳过（ledger 是追加写的，末行可能半写）
    }
  }
  const bySession = new Map<string, LedgerRow[]>()
  const dispatch = new Map<string, LedgerRow>()
  const terminal = new Map<string, LedgerRow>()
  const byDispatchId = new Map<string, LedgerRow[]>()
  for (const row of rows) {
    if (typeof row.dispatch_id === "string" && row.dispatch_id.length > 0) {
      const list = byDispatchId.get(row.dispatch_id) ?? []
      list.push(row)
      byDispatchId.set(row.dispatch_id, list)
    }
    const sid = row.backend_session_id
    if (!sid) continue
    const list = bySession.get(sid) ?? []
    list.push(row)
    bySession.set(sid, list)
    if (row.event === "dispatched") dispatch.set(sid, row)
    if (row.outcome !== undefined && row.outcome !== null && row.outcome !== "busy") terminal.set(sid, row)
  }
  return { bySession, dispatch, terminal, byDispatchId, rows }
}

// ── 检查 ────────────────────────────────────────────────────────────────────
/**
 * 核心检查：返回违例清单 + 解析出的节点与边。
 * 边从**产物内容**派生（下游 RESULT 的 input_refs ⇒ 上游 node_id），不读旁路元数据。
 */
export interface TrialPredicateOptions {
  trialDir: string
  maxBriefBytes?: number
  /** 增量共享：已解析 ledger 索引（core 传 strict 读得的 index；null = 无 ledger）。未给时按 ledgerText 解析。 */
  ledger?: LedgerIndex | null
  ledgerText?: string
  /** 严格模式（core）：node_id 缺失也判不一致（checkTrial 默认 false ⇒ 非空才比） */
  strictNodeId?: boolean
  /** 严格模式（core）：每节点必有 manifest（含链尾），严于 checkTrial 的「被下游引用才需」 */
  requireManifestForAllNodes?: boolean
  /**
   * 指针扫描域（AC-7 Brief 兼容）：默认恒等（checkTrial 行为不变）；
   * core 传「只取交接指针块」的提取函数，使协议说明段不进入 `input_ref_pointer_mismatch` 扫描域。
   */
  pointerScan?: (text: string, source: "self-report" | "ledger") => string
}

/**
 * **共享判据谓词**（checkTrial 与 build 内部 checker core 两判定面共同调用同一份逻辑；
 * 禁止 core 手抄比较逻辑 —— ADR-front-pipeline-orchestration D3.6 防漂移）。
 * 纯函数：不读写文件、不触 ledger 解析（已解析索引由调用方传入）。
 */
export function evaluateTrialPredicates(
  nodes: TrialNode[],
  opts: TrialPredicateOptions,
): { violations: Violation[]; edges: { from: string; to: string }[] } {
  const trialDir = opts.trialDir
  const maxBriefBytes = opts.maxBriefBytes ?? DEFAULT_MAX_BRIEF_BYTES
  const strictNodeId = opts.strictNodeId === true
  const requireManifestForAllNodes = opts.requireManifestForAllNodes === true
  const violations: Violation[] = []
  const edges: { from: string; to: string }[] = []
  const byId = new Map(nodes.map((n) => [n.id, n]))

  // ── run_id 一致性（RESULT §1 与 manifest 双向）──
  const runNodes = nodes.filter((n) => n.result)
  const seenRunIds = new Set<string>()
  for (const node of runNodes) {
    const rid = node.result!.runId
    if (!rid) {
      violations.push({
        code: "run_id_missing_or_mismatch",
        node: node.id,
        detail: "RESULT.md §1 缺 run_id",
        severity: "blocking",
      })
    } else {
      seenRunIds.add(rid)
    }
    if (node.manifest && node.manifest.runId !== rid) {
      violations.push({
        code: "run_id_missing_or_mismatch",
        node: node.id,
        detail: `manifest.md 的 run_id=${node.manifest.runId ?? "(缺失)"} 与 RESULT.md §1 的 ${rid ?? "(缺失)"} 不一致`,
        severity: "blocking",
      })
    }
  }
  if (seenRunIds.size > 1) {
    violations.push({
      code: "run_id_missing_or_mismatch",
      detail: `同一 trial 内节点的 run_id 不一致：${[...seenRunIds].join(", ")}`,
      severity: "blocking",
    })
  }

  // ── manifest.decision_ids 镜像一致性（RESULT §5 为真源）──
  for (const node of nodes) {
    if (!node.result || !node.manifest) continue
    const truth = new Set(node.result.decisions.map((d) => d.id))
    const mirror = new Set(node.manifest.decisionIds)
    const same = truth.size === mirror.size && [...truth].every((id) => mirror.has(id))
    if (!same) {
      violations.push({
        code: "manifest_decision_ids_mismatch",
        node: node.id,
        detail:
          `manifest.md 的 decision_ids=[${[...mirror].join(",")}] 与 RESULT.md §5 决策 ID=[${[...truth].join(",")}] 不一致`,
        severity: "blocking",
      })
    }
  }

  // ── ledger 索引（可选）：节点 ↔ ledger 行按 **dispatch_id** 精确唯一关联 ──
  const ledger = opts.ledger !== undefined ? opts.ledger : opts.ledgerText ? parseLedger(opts.ledgerText) : null
  const nodeLedger = new Map<string, LedgerRow>()
  if (ledger) {
    for (const node of nodes) {
      if (!node.result) continue
      const did = node.result.dispatchId
      if (!did) {
        violations.push({
          code: "ledger_association_missing",
          node: node.id,
          detail: "RESULT.md §1 缺 dispatch_id，无法与 ledger 独立取证关联",
          severity: "blocking",
        })
        continue
      }
      const rows = ledger.byDispatchId.get(did) ?? []
      if (rows.length === 0) {
        violations.push({
          code: "ledger_association_missing",
          node: node.id,
          detail: `ledger 中找不到 dispatch_id=${did} 的行`,
          severity: "blocking",
        })
        continue
      }
      if (rows.length > 1) {
        violations.push({
          code: "ledger_association_ambiguous",
          node: node.id,
          detail: `ledger 中 dispatch_id=${did} 匹配到 ${rows.length} 行（必须唯一）`,
          severity: "blocking",
        })
        continue
      }
      nodeLedger.set(node.id, rows[0])
    }
  }

  // ── C1/C2：固定小节 + manifest ──
  for (const node of nodes) {
    if (node.readUnavailable) continue
    if (!node.result) {
      violations.push({
        code: "result_missing",
        node: node.id,
        detail: "缺少 RESULT.md（该节点的具名交付物不存在）",
        severity: "blocking",
      })
      continue
    }
    const present = new Set(node.result.sectionTitles)
    const missing = REQUIRED_SECTIONS.filter((s) => !present.has(s.title)).map((s) => `${s.no}. ${s.title}`)
    if (missing.length > 0) {
      violations.push({
        code: "result_sections_missing",
        node: node.id,
        detail: `RESULT.md 缺固定小节：${missing.join("、")}`,
        severity: "blocking",
      })
    }
    if (strictNodeId ? node.result.nodeId !== node.id : node.result.nodeId && node.result.nodeId !== node.id) {
      violations.push({
        code: "result_node_id_mismatch",
        node: node.id,
        detail: `RESULT.md 的 node_id=${node.result.nodeId} 与目录名 ${node.id} 不一致`,
        severity: "blocking",
      })
    }
    if (node.result.inputsMalformed) {
      violations.push({
        code: "input_ref_malformed",
        node: node.id,
        detail: node.result.inputsMalformed,
        severity: "blocking",
      })
    }
    // ── D6(4)：RESULT §4 验收项的精确解析（空 / 畸形行 / 任一 FAIL ⇒ blocking）──
    {
      const accProblems: string[] = []
      if (node.result.acceptanceItems.length === 0 && node.result.acceptanceMalformed.length === 0) {
        accProblems.push("§4 为空（无可判验收项）")
      }
      if (node.result.acceptanceMalformed.length > 0) {
        accProblems.push(`§4 畸形行 ${node.result.acceptanceMalformed.length} 条（须为 \`- <判据> :: PASS|FAIL :: <证据>\`）`)
      }
      const failed = node.result.acceptanceItems.filter((i) => i.status === "FAIL")
      if (failed.length > 0) accProblems.push(`§4 有 FAIL 验收项 ${failed.length} 条`)
      if (accProblems.length > 0) {
        violations.push({
          code: "result_acceptance_invalid",
          node: node.id,
          detail: `RESULT.md §4 验收项不合格：${accProblems.join("；")}`,
          severity: "blocking",
        })
      }
    }
    if (!node.manifest) {
      // ⚠ manifest 是「上游给 front 的小索引」⇒ 只有**被下游引用**的上游节点才需要它；
      //   终端节点没有下游 ⇒ 不要求（否则会误伤链尾节点）。
      const referenced = nodes.some((n) => n.result?.inputs.some((i) => i.nodeId === node.id))
      if (referenced || requireManifestForAllNodes) {
        violations.push({
          code: "manifest_missing",
          node: node.id,
          detail: "缺少 manifest.md（front 只读小索引；缺它 front 只能读 RESULT 全文）",
          severity: "blocking",
        })
      }
    } else {
      if (strictNodeId ? node.manifest.nodeId !== node.id : node.manifest.nodeId && node.manifest.nodeId !== node.id) {
        violations.push({
          code: "manifest_node_id_mismatch",
          node: node.id,
          detail: `manifest.md 的 node_id=${node.manifest.nodeId} 与目录名 ${node.id} 不一致`,
          severity: "blocking",
        })
      }
      // ── D7(1)：manifest.result_path 必须存在、为字符串，且归一后恰好解析到本节点 RESULT.md ──
      const rp = node.manifest.resultPath
      if (rp === undefined || rp.trim() === "") {
        violations.push({
          code: "manifest_result_path_missing",
          node: node.id,
          detail: "manifest.md 缺 result_path（或为空 / 非字符串）",
          severity: "blocking",
        })
      } else {
        const expectedAbs = path.join(node.dir, "RESULT.md")
        const resolvedAbs = path.resolve(node.dir, rp)
        let escape = resolvedAbs !== expectedAbs
        if (!escape) {
          try {
            const realResolved = realpathSync(resolvedAbs)
            const realExpected = path.join(realpathSync(node.dir), "RESULT.md")
            if (realResolved !== realExpected) escape = true
          } catch {
            violations.push({
              code: "manifest_result_path_missing",
              node: node.id,
              detail: `manifest.md 的 result_path 指向不存在的文件：${rp}`,
              severity: "blocking",
            })
          }
        }
        if (escape) {
          violations.push({
            code: "manifest_result_path_escape",
            node: node.id,
            detail: `manifest.md 的 result_path=${rp} 解析为 ${resolvedAbs}，未恰好指向本节点 RESULT.md（逃逸 / 指向他处）`,
            severity: "blocking",
          })
        }
      }
      // ── D8(1)：manifest.result_sha256 必须存在且等于当前 RESULT 字节摘要 ──
      const mSha = node.manifest.resultSha256
      if (mSha === undefined || mSha.trim() === "") {
        violations.push({
          code: "manifest_result_sha_mismatch",
          node: node.id,
          detail: "manifest.md 缺 result_sha256（D8 要求上游发布时携带）",
          severity: "blocking",
        })
      } else if (!SHA256_HEX_RE.test(mSha)) {
        violations.push({
          code: "manifest_result_sha_mismatch",
          node: node.id,
          detail: `manifest.md 的 result_sha256 畸形（须 64 位小写 hex）：${mSha}`,
          severity: "blocking",
        })
      } else if (node.resultSha256 && mSha !== node.resultSha256) {
        violations.push({
          code: "manifest_result_sha_mismatch",
          node: node.id,
          detail: `当前 RESULT.md 字节摘要 ${node.resultSha256} ≠ manifest.result_sha256 ${mSha}`,
          severity: "blocking",
        })
      }
    }
  }

  // D6.5 结构校验封闭集：节点级 blocking 问题 ⇒ 该节点不可消费（供上游边聚合）
  const nodeStructuralProblems = new Map<string, string[]>()
  for (const v of violations) {
    if (!v.node || v.severity !== "blocking" || !STRUCTURAL_BLOCKING_CODES.has(v.code)) continue
    const list = nodeStructuralProblems.get(v.node) ?? []
    list.push(v.code)
    nodeStructuralProblems.set(v.node, list)
  }

  // ── 边（从下游 RESULT 的 input_refs 派生）──
  for (const node of nodes) {
    if (node.readUnavailable) continue
    if (!node.result) continue
    const hasInputs = node.result.inputs.length > 0
    // 有上游的节点必需 brief-received.md（有 ledger 也不豁免）
    if (hasInputs && node.briefReceived === undefined) {
      violations.push({
        code: "brief_missing",
        node: node.id,
        detail: "有上游的节点缺 brief-received.md（完整简报副本；ledger 记录不得替代它）",
        severity: "blocking",
      })
    }
    // 形态证据面：完整简报（自述）与 ledger goal（独立证据）分别核验
    const shapeSources: { source: "self-report" | "ledger"; text: string }[] = []
    if (node.briefReceived !== undefined) shapeSources.push({ source: "self-report", text: node.briefReceived })
    const ownLedgerRow = nodeLedger.get(node.id)
    if (ownLedgerRow && typeof ownLedgerRow.goal === "string") {
      shapeSources.push({ source: "ledger", text: ownLedgerRow.goal })
    }
    if (!ledger && node.briefReceived !== undefined && hasInputs) {
      violations.push({
        code: "handoff_shape_self_reported",
        node: node.id,
        detail: "交接形态由后端自存的简报副本判定（无 ledger 派发记录可比对）⇒ 自述证据",
        severity: "info",
      })
    }

    // 指针集合一致：goal/brief 中出现的 manifest 指针集合 == input_refs.manifestPath 集合
    const expectedPointers = new Set(node.result.inputs.map((i) => i.manifestPath))
    for (const { source, text } of shapeSources) {
      const scanText = opts.pointerScan ? opts.pointerScan(text, source) : text
      const found = new Set(scanText.match(/[A-Za-z0-9._\/-]*manifest\.md/g) ?? [])
      const same = found.size === expectedPointers.size && [...found].every((p) => expectedPointers.has(p))
      if (!same) {
        violations.push({
          code: "input_ref_pointer_mismatch",
          node: node.id,
          detail:
            `下游简报（${source}）的 manifest 指针集合 [${[...found].join(", ")}] 与 input_refs ` +
            `[${[...expectedPointers].join(", ")}] 不一致`,
          severity: "blocking",
        })
      }
    }

    for (const input of node.result.inputs) {
      edges.push({ from: input.nodeId, to: node.id })

      // manifestPath 基准 = trial 根，规范化后必须恰好解析到 <trial-root>/<上游>/manifest.md
      const actualAbs = path.resolve(trialDir, input.manifestPath)
      const expectedAbs = path.resolve(trialDir, input.nodeId, "manifest.md")
      if (actualAbs !== expectedAbs) {
        violations.push({
          code: "input_ref_path_mismatch",
          node: node.id,
          detail: `input_refs 的 manifestPath=${input.manifestPath} 解析为 ${actualAbs}，应指向 ${expectedAbs}`,
          severity: "blocking",
        })
      }

      const upstream = byId.get(input.nodeId)
      if (!upstream) {
        violations.push({
          code: "upstream_missing",
          node: node.id,
          detail: `input_refs 指向的上游节点 ${input.nodeId} 在 trial 目录中不存在`,
          severity: "blocking",
        })
        continue
      }
      if (upstream.readUnavailable) continue
      if (!upstream.result) {
        violations.push({
          code: "upstream_missing",
          node: node.id,
          detail: `上游节点 ${input.nodeId} 没有 RESULT.md`,
          severity: "blocking",
        })
        violations.push({
          code: "upstream_not_consumable",
          node: node.id,
          detail: `上游 ${input.nodeId} 缺 RESULT.md（D6 排除项）`,
          severity: "blocking",
        })
        continue
      }
      // ── D6(5)：上游本地可算的结构校验封闭集（命中 ⇒ 不可消费） ──
      const structural = nodeStructuralProblems.get(input.nodeId)
      if (structural && structural.length > 0) {
        violations.push({
          code: "upstream_not_consumable",
          node: node.id,
          detail: `上游 ${input.nodeId} 结构校验不过（D6 封闭集）：${Array.from(new Set(structural)).join(", ")}`,
          severity: "blocking",
        })
      }
      if (upstream.manifest && (!upstream.manifest.version || input.version !== upstream.manifest.version)) {
        violations.push({
          code: "input_ref_version_mismatch",
          node: node.id,
          detail:
            `input_refs.version=${input.version ?? "(缺失)"} 与上游 ${input.nodeId} manifest.version=` +
            `${upstream.manifest.version ?? "(缺失)"} 不一致`,
          severity: "blocking",
        })
      }
      // ── D8：当前 RESULT 字节摘要 vs 下游 input_refs 第 4 段 ──
      if (input.resultSha256 && upstream.resultSha256 && input.resultSha256 !== upstream.resultSha256) {
        violations.push({
          code: "input_content_stale",
          node: node.id,
          detail:
            `input_refs 摘要 ${input.resultSha256} ≠ 上游 ${input.nodeId} 当前 RESULT.md 字节摘要 ` +
            `${upstream.resultSha256}（同 version 内容已漂移）`,
          severity: "blocking",
        })
      }

      // ── C2：决策回指覆盖 ──
      const upstreamDecisions = upstream.result.decisions.map((d) => d.id)
      const carried = new Set(
        node.result.carried.filter((c) => c.nodeId === input.nodeId).map((c) => c.decisionId),
      )
      for (const did of upstreamDecisions) {
        if (!carried.has(did)) {
          violations.push({
            code: "decision_not_carried",
            node: node.id,
            detail: `未回指上游 ${input.nodeId} 的决策 ${did}（下游契约小节缺「${input.nodeId}/${did}」条目）`,
            severity: "blocking",
          })
        }
      }
      for (const c of node.result.carried) {
        if (c.nodeId === input.nodeId && !upstreamDecisions.includes(c.decisionId)) {
          violations.push({
            code: "carry_unknown_decision",
            node: node.id,
            detail: `回指了上游 ${input.nodeId} 不存在的决策 ${c.decisionId}（ID 编造或上游已改）`,
            severity: "blocking",
          })
        }
      }

      // ── C3/C4：交接形态（指针 vs 转写）── 两个证据面分别核验
      const PLACEHOLDER = /^[-*]?\s*\(?\s*(none|无)\s*\)?$/i
      const upstreamContent: string[] = [
        ...upstream.result.decisions.map((d) => d.text),
        ...upstream.result.assumptions,
        ...upstream.result.openQuestions,
        ...upstream.result.failures,
      ]
        .map((t) => t.trim())
        // 占位行（`- (none)` / `- 无`）不计「搬运正文」：协议模板自身含 `- (none)` 字样
        .filter((t) => t.length >= 8 && !PLACEHOLDER.test(t))
      for (const { source, text } of shapeSources) {
        if (!text.includes(input.manifestPath)) {
          violations.push({
            code: "handoff_pointer_missing",
            node: node.id,
            detail: `下游简报（${source}）里没有上游 ${input.nodeId} 的 manifest 指针：${input.manifestPath}`,
            severity: "blocking",
          })
        }
        const copied = upstreamContent.filter((t) => text.includes(t))
        if (copied.length > 0) {
          violations.push({
            code: "handoff_content_copied",
            node: node.id,
            detail: `下游简报（${source}）里出现上游 ${input.nodeId} 的内容正文（确证搬运）：${copied.length} 条`,
            severity: "blocking",
          })
        }
        const bytes = Buffer.byteLength(text, "utf8")
        if (bytes > maxBriefBytes) {
          violations.push({
            code: "handoff_brief_too_large",
            node: node.id,
            detail: `下游简报（${source}）${bytes} 字节 > 上限 ${maxBriefBytes} 字节（交接应是「指针 + 少量裁决」）`,
            severity: "blocking",
          })
        }
      }

      // ── C5：顺序与可消费性（D6 排除项 / D7 fail-closed）──
      if (ledger) {
        const upRow = nodeLedger.get(input.nodeId)
        const downRow = nodeLedger.get(node.id)
        if (upRow) {
          const notConsumable = ledgerConsumabilityProblems(upRow)
          if (notConsumable.length > 0) {
            violations.push({
              code: "upstream_not_consumable",
              node: node.id,
              detail: `上游 ${input.nodeId} 不是可消费终结：${notConsumable.join("；")}`,
              severity: "blocking",
            })
          }
          const upDone = upRow.completed_at
          const downStart = downRow ? (downRow.dispatched_at ?? downRow.recorded_at) : undefined
          if (!isValidTimestamp(upDone)) {
            violations.push({
              code: "timestamp_invalid",
              node: input.nodeId,
              detail: `上游 ${input.nodeId} 的 ledger completed_at 缺失 / 空 / 类型错 / 非法日期：${String(upDone)}`,
              severity: "blocking",
            })
          }
          if (downRow && !isValidTimestamp(downStart)) {
            violations.push({
              code: "timestamp_invalid",
              node: node.id,
              detail: `下游 ${node.id} 的 ledger dispatched_at/recorded_at 缺失 / 空 / 类型错 / 非法日期：${String(downStart)}`,
              severity: "blocking",
            })
          }
          if (isValidTimestamp(upDone) && isValidTimestamp(downStart)) {
            const tu = Date.parse(upDone)
            const td = Date.parse(downStart)
            if (td < tu) {
              violations.push({
                code: "ledger_order_violation",
                node: node.id,
                detail:
                  `ledger 独立取证：下游派发时刻 ${downStart} 早于上游完成时刻 ${upDone}` +
                  `（上游未终结就派了下游）`,
                severity: "blocking",
              })
            }
          }
        }
      } else {
        const uDone = upstream.result.completedAt
        const dStart = node.result.startedAt
        if (!isValidTimestamp(uDone)) {
          violations.push({
            code: "timestamp_invalid",
            node: input.nodeId,
            detail: `上游 ${input.nodeId} 的 completed_at 缺失 / 空 / 类型错 / 非法日期：${String(uDone)}`,
            severity: "blocking",
          })
        }
        if (!isValidTimestamp(dStart)) {
          violations.push({
            code: "timestamp_invalid",
            node: node.id,
            detail: `下游 ${node.id} 的 started_at 缺失 / 空 / 类型错 / 非法日期：${String(dStart)}`,
            severity: "blocking",
          })
        }
        if (isValidTimestamp(uDone) && isValidTimestamp(dStart)) {
          const tu = Date.parse(uDone)
          const td = Date.parse(dStart)
          if (td < tu) {
            violations.push({
              code: "order_violation",
              node: node.id,
              detail: `下游 started_at=${dStart} 早于上游 completed_at=${uDone}（上游未终结就派了下游；自述时间戳）`,
              severity: "blocking",
            })
          }
        }
      }
    }
  }

  // ── D8：input_refs 摘要 vs ledger goal 摘要 token（无 --ledger 时第三项不可算）──
  if (ledger) {
    for (const node of nodes) {
      if (!node.result || node.result.inputs.length === 0) continue
      const downRow = nodeLedger.get(node.id)
      if (!downRow) continue
      const goal = typeof downRow.goal === "string" ? downRow.goal : ""
      const tokens = extractResultShaTokens(goal)
      const expected = new Set(
        node.result.inputs.map((i) => i.resultSha256).filter((s): s is string => !!s),
      )
      if (tokens.length === 0) {
        violations.push({
          code: "goal_digest_malformed",
          node: node.id,
          detail: "ledger goal 缺 result_sha256=<64hex> 摘要 token（须携带每条上游的摘要）",
          severity: "blocking",
        })
        continue
      }
      const tokenSet = new Set(tokens)
      if (tokenSet.size !== tokens.length) {
        violations.push({
          code: "goal_digest_malformed",
          node: node.id,
          detail: `ledger goal 的 result_sha256 token 重复（${tokens.length} 个 token / ${tokenSet.size} 个不同）`,
          severity: "blocking",
        })
        continue
      }
      const same = tokenSet.size === expected.size && [...expected].every((s) => tokenSet.has(s))
      if (!same) {
        violations.push({
          code: "goal_digest_mismatch",
          node: node.id,
          detail:
            `ledger goal 的摘要集合 [${[...tokenSet].join(", ")}] 与 input_refs 摘要集合 ` +
            `[${[...expected].join(", ")}] 不一致`,
          severity: "blocking",
        })
      }
    }
  }

  // ── 依赖图成环检测（由 input_refs 派生的边）──
  {
    const adj = new Map<string, string[]>()
    for (const e of edges) {
      const list = adj.get(e.from) ?? []
      list.push(e.to)
      adj.set(e.from, list)
    }
    const color = new Map<string, 0 | 1 | 2>()
    let cycle = false
    const dfs = (u: string): void => {
      color.set(u, 1)
      for (const v of adj.get(u) ?? []) {
        const c = color.get(v) ?? 0
        if (c === 1) cycle = true
        else if (c === 0) dfs(v)
      }
      color.set(u, 2)
    }
    for (const id of nodes.map((n) => n.id)) if ((color.get(id) ?? 0) === 0) dfs(id)
    if (cycle) {
      violations.push({
        code: "dep_cycle",
        detail: "由 input_refs 派生的节点依赖图成环",
        severity: "blocking",
      })
    }
  }

  // ── 证据强度标注（info）：时间戳为后端自述 ──
  if (nodes.some((n) => n.result?.startedAt || n.result?.completedAt)) {
    violations.push({
      code: "evidence_self_reported",
      detail:
        "RESULT.md 里的时间戳来自后端自述 ⇒ 可机械核验但**非独立取证**；" +
        "提供 --ledger 后，顺序判据优先用 ledger 的派发/完成时刻独立取证",
      severity: "info",
    })
  }

  return { violations, nodes, edges }
}

export function checkTrial(trialDir: string, opts: CheckOptions = {}): {
  violations: Violation[]
  nodes: TrialNode[]
  edges: { from: string; to: string }[]
} {
  const nodes: TrialNode[] = []

  const nodeIds = listNodeDirs(trialDir)
  if (nodeIds.length === 0) {
    return {
      violations: [
        {
          code: "trial_empty",
          detail: "trial 目录下没有节点目录（至少要有一个节点目录）",
          severity: "blocking",
        },
      ],
      nodes,
      edges: [],
    }
  }

  // ── 逐节点解析 ──
  for (const id of nodeIds) {
    const dir = path.join(trialDir, id)
    const node: TrialNode = { id, dir }
    const resultPath = path.join(dir, "RESULT.md")
    const manifestPath = path.join(dir, "manifest.md")
    const briefPath = path.join(dir, "brief-received.md")
    if (existsSync(resultPath)) {
      const raw = readFileSync(resultPath)
      node.resultSha256 = createHash("sha256").update(raw).digest("hex")
      node.result = parseResult(raw.toString("utf8"))
    }
    if (existsSync(manifestPath)) node.manifest = parseManifest(readFileSync(manifestPath, "utf8"))
    if (existsSync(briefPath)) node.briefReceived = readFileSync(briefPath, "utf8")
    nodes.push(node)
  }

  const r = evaluateTrialPredicates(nodes, {
    trialDir,
    ...(opts.maxBriefBytes !== undefined ? { maxBriefBytes: opts.maxBriefBytes } : {}),
    ...(opts.ledgerText !== undefined ? { ledgerText: opts.ledgerText } : {}),
  })
  return { violations: r.violations, nodes, edges: r.edges }
}

// ── CLI ─────────────────────────────────────────────────────────────────────
export function formatText(result: {
  violations: Violation[]
  nodes: TrialNode[]
  edges: { from: string; to: string }[]
}): string {
  const lines: string[] = []
  const blocking = result.violations.filter((v) => v.severity === "blocking")
  const infos = result.violations.filter((v) => v.severity === "info")
  lines.push(`节点：${result.nodes.map((n) => n.id).join(", ") || "（无）"}`)
  lines.push(`边：${result.edges.map((e) => `${e.from}->${e.to}`).join(", ") || "（无）"}`)
  lines.push(`阻断项：${blocking.length}　提示项：${infos.length}`)
  for (const v of result.violations) {
    lines.push(`[${v.severity === "blocking" ? "BLOCK" : "INFO"}] ${v.code}${v.node ? ` (${v.node})` : ""}: ${v.detail}`)
  }
  return lines.join("\n")
}

function main(argv: string[]): number {
  const args = argv.slice(2)
  if (args.length === 0) {
    process.stderr.write(
      "用法: bun scripts/pipeline-handoff-check.ts <trial-dir> [--json] [--max-brief-bytes N] [--strict-time]\n",
    )
    return 2
  }
  const trialDir = args[0]
  let json = false
  let strictTime = false
  let maxBriefBytes = DEFAULT_MAX_BRIEF_BYTES
  let ledgerPath: string | undefined
  for (let i = 1; i < args.length; i++) {
    const a = args[i]
    if (a === "--json") json = true
    else if (a === "--strict-time") strictTime = true
    else if (a === "--ledger") {
      const p = args[++i]
      if (!p) {
        process.stderr.write("--ledger 需要路径\n")
        return 2
      }
      ledgerPath = p
    } else if (a === "--max-brief-bytes") {
      const v = Number(args[++i])
      if (!Number.isFinite(v) || v <= 0) {
        process.stderr.write("--max-brief-bytes 需要正整数\n")
        return 2
      }
      maxBriefBytes = Math.floor(v)
    } else {
      process.stderr.write(`未知参数: ${a}\n`)
      return 2
    }
  }
  if (!existsSync(trialDir) || !statSync(trialDir).isDirectory()) {
    process.stderr.write(`trial 目录不存在或不是目录: ${trialDir}\n`)
    return 3
  }
  let ledgerText: string | undefined
  if (ledgerPath) {
    if (!existsSync(ledgerPath)) {
      process.stderr.write(`ledger 不存在: ${ledgerPath}\n`)
      return 3
    }
    ledgerText = readFileSync(ledgerPath, "utf8")
  }
  const result = checkTrial(trialDir, { maxBriefBytes, strictTime, ledgerText })
  const blocking = result.violations.filter((v) => v.severity === "blocking").length
  if (json) {
    process.stdout.write(
      JSON.stringify(
        {
          trial_dir: trialDir,
          blocking,
          infos: result.violations.filter((v) => v.severity === "info").length,
          nodes: result.nodes.map((n) => n.id),
          edges: result.edges,
          violations: result.violations,
        },
        null,
        2,
      ) + "\n",
    )
  } else {
    process.stdout.write(formatText(result) + "\n")
  }
  return blocking > 0 ? 1 : 0
}

if (import.meta.main) {
  process.exit(main(process.argv))
}
