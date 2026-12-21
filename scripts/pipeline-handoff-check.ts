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
 *   派发行的 `recorded_at` 是**下游派发时刻**、`goal` 是**实际派发的目标文本**；
 *   终态行的 `recorded_at` 是**上游完成时刻**。⇒ 交接顺序与交接形态都可不依赖后端自述判定。
 *   节点与 ledger 的关联靠 **goal_key.intent**（RESULT.md 标识小节里的 `goal_key`）。
 *
 * 退出码: 0 无阻断 / 1 有阻断 / 2 用法错 / 3 trial 目录缺失或不可解析
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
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
}

export interface ParsedResult {
  nodeId?: string
  runId?: string
  goalKey?: string
  startedAt?: string
  completedAt?: string
  inputs: ParsedInput[]
  outputs: string[]
  acceptance: string[]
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
}

export interface TrialNode {
  id: string
  dir: string
  result?: ParsedResult
  manifest?: ParsedManifest
  briefReceived?: string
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

/** 默认简报体积上限（字节）—— 交接应是「指针 + 少量裁决」，不是转写正文 */
export const DEFAULT_MAX_BRIEF_BYTES = 4000

const SECTION_HEADING = /^##\s+(\d+)\.\s*(.+?)\s*$/
const FIELD_LINE = /^\s*[-*]\s*([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/
const INPUT_LINE = /^\s*[-*]\s*([A-Za-z0-9._-]+)\s*::\s*(\S+)(?:\s*::\s*(\S+))?\s*$/
const DECISION_LINE = /^\s*[-*]\s*(D[0-9]+)\s*::\s*(.*)$/
/** 下游契约行：`- <node_id>/<D-id> :: ...`（node_id 可含 `/`，取最后一个 `/` 前的部分） */
const CARRIED_LINE = /^\s*[-*]\s*(.+)\/(D[0-9]+)\s*::\s*(.*)$/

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
          else if (key === "started_at") res.startedAt = val
          else if (key === "completed_at") res.completedAt = val
        }
        break
      }
      case 2: {
        for (const line of lines) {
          const m = INPUT_LINE.exec(line)
          if (m) res.inputs.push({ nodeId: m[1], manifestPath: m[2], version: m[3] })
        }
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
}

export interface LedgerIndex {
  /** 每个后端 session 的行（按落盘顺序） */
  bySession: Map<string, LedgerRow[]>
  /** 后端 session → 派发行（event=dispatched） */
  dispatch: Map<string, LedgerRow>
  /** 后端 session → 终态行（带 outcome 且非 busy） */
  terminal: Map<string, LedgerRow>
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
  for (const row of rows) {
    const sid = row.backend_session_id
    if (!sid) continue
    const list = bySession.get(sid) ?? []
    list.push(row)
    bySession.set(sid, list)
    if (row.event === "dispatched") dispatch.set(sid, row)
    if (row.outcome !== undefined && row.outcome !== null && row.outcome !== "busy") terminal.set(sid, row)
  }
  return { bySession, dispatch, terminal, rows }
}

// ── 检查 ────────────────────────────────────────────────────────────────────
/**
 * 核心检查：返回违例清单 + 解析出的节点与边。
 * 边从**产物内容**派生（下游 RESULT 的 input_refs ⇒ 上游 node_id），不读旁路元数据。
 */
export function checkTrial(trialDir: string, opts: CheckOptions = {}): {
  violations: Violation[]
  nodes: TrialNode[]
  edges: { from: string; to: string }[]
} {
  const maxBriefBytes = opts.maxBriefBytes ?? DEFAULT_MAX_BRIEF_BYTES
  const violations: Violation[] = []
  const nodes: TrialNode[] = []
  const edges: { from: string; to: string }[] = []

  const nodeIds = listNodeDirs(trialDir)
  if (nodeIds.length === 0) {
    violations.push({
      code: "trial_empty",
      detail: "trial 目录下没有节点目录（至少要有一个节点目录）",
      severity: "blocking",
    })
    return { violations, nodes, edges }
  }

  // ── 逐节点解析 ──
  for (const id of nodeIds) {
    const dir = path.join(trialDir, id)
    const node: TrialNode = { id, dir }
    const resultPath = path.join(dir, "RESULT.md")
    const manifestPath = path.join(dir, "manifest.md")
    const briefPath = path.join(dir, "brief-received.md")
    if (existsSync(resultPath)) node.result = parseResult(readFileSync(resultPath, "utf8"))
    if (existsSync(manifestPath)) node.manifest = parseManifest(readFileSync(manifestPath, "utf8"))
    if (existsSync(briefPath)) node.briefReceived = readFileSync(briefPath, "utf8")
    nodes.push(node)
  }

  const byId = new Map(nodes.map((n) => [n.id, n]))

  // ── ledger 索引（可选）：node ↔ 后端 session 的映射靠 **goal_key.intent** ──
  const ledger = opts.ledgerText ? parseLedger(opts.ledgerText) : null
  const ledgerDispatchGoal = new Map<string, string>()
  const ledgerDispatchAt = new Map<string, string>()
  const ledgerTerminalAt = new Map<string, string>()
  if (ledger) {
    const intentToSession = new Map<string, string>()
    for (const [sid, rows] of ledger.bySession) {
      for (const row of rows) {
        const gk = row.goal_key
        const intent =
          typeof gk === "string" ? gk : gk && typeof gk === "object" ? (gk as any).intent : undefined
        if (typeof intent === "string" && intent.length > 0) intentToSession.set(intent, sid)
      }
    }
    for (const node of nodes) {
      const gk = node.result?.goalKey
      if (!gk) continue
      const sid = intentToSession.get(gk)
      if (!sid) continue
      const dispatchRow = ledger.dispatch.get(sid)
      if (dispatchRow) {
        if (typeof dispatchRow.goal === "string") ledgerDispatchGoal.set(node.id, dispatchRow.goal)
        if (dispatchRow.recorded_at) ledgerDispatchAt.set(node.id, dispatchRow.recorded_at)
      }
      const terminalRow = ledger.terminal.get(sid)
      if (terminalRow?.recorded_at) ledgerTerminalAt.set(node.id, terminalRow.recorded_at)
    }
  }

  // ── C1/C2：固定小节 + manifest ──
  for (const node of nodes) {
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
    if (node.result.nodeId && node.result.nodeId !== node.id) {
      violations.push({
        code: "result_node_id_mismatch",
        node: node.id,
        detail: `RESULT.md 的 node_id=${node.result.nodeId} 与目录名 ${node.id} 不一致`,
        severity: "blocking",
      })
    }
    if (!node.manifest) {
      // ⚠ manifest 是「上游给 front 的小索引」⇒ 只有**被下游引用**的上游节点才需要它；
      //   终端节点没有下游 ⇒ 不要求（否则会误伤链尾节点）。
      const referenced = nodes.some((n) => n.result?.inputs.some((i) => i.nodeId === node.id))
      if (referenced) {
        violations.push({
          code: "manifest_missing",
          node: node.id,
          detail: "缺少 manifest.md（front 只读小索引；缺它 front 只能读 RESULT 全文）",
          severity: "blocking",
        })
      }
    } else {
      if (node.manifest.nodeId && node.manifest.nodeId !== node.id) {
        violations.push({
          code: "manifest_node_id_mismatch",
          node: node.id,
          detail: `manifest.md 的 node_id=${node.manifest.nodeId} 与目录名 ${node.id} 不一致`,
          severity: "blocking",
        })
      }
      if (node.manifest.resultPath && !existsSync(path.resolve(node.dir, node.manifest.resultPath))) {
        violations.push({
          code: "manifest_result_path_missing",
          node: node.id,
          detail: `manifest.md 的 result_path 指向不存在的文件：${node.manifest.resultPath}`,
          severity: "blocking",
        })
      }
    }
  }

  // ── 边（从下游 RESULT 的 input_refs 派生）──
  for (const node of nodes) {
    if (!node.result) continue
    for (const input of node.result.inputs) {
      edges.push({ from: input.nodeId, to: node.id })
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
      if (!upstream.result) {
        violations.push({
          code: "upstream_missing",
          node: node.id,
          detail: `上游节点 ${input.nodeId} 没有 RESULT.md`,
          severity: "blocking",
        })
        continue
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

      // ── C3/C4：交接形态（指针 vs 转写）──
      // ⚠ **证据源优先级**：ledger 里的**实际派发 goal**（独立取证）＞ 后端自存的简报副本（自述）。
      const ledgerGoal = ledgerDispatchGoal.get(node.id)
      const shapeText = ledgerGoal ?? node.briefReceived
      const shapeSource = ledgerGoal !== undefined ? "ledger" : node.briefReceived !== undefined ? "self-report" : null
      if (shapeSource === null) {
        violations.push({
          code: "brief_missing",
          node: node.id,
          detail: "无法核验下游收到的简报：既无 ledger 派发记录，也无 brief-received.md 副本",
          severity: "blocking",
        })
      } else {
        if (!shapeText.includes(input.manifestPath)) {
          violations.push({
            code: "handoff_pointer_missing",
            node: node.id,
            detail: `下游简报（${shapeSource}）里没有上游 ${input.nodeId} 的 manifest 指针：${input.manifestPath}`,
            severity: "blocking",
          })
        }
        // 转写检测（**内容级**）：下游简报里出现上游 RESULT 的**内容行正文**
        // （决策 / 假设 / 开放问题 / 失败与未覆盖）⇒ 确证搬运了上游内容。
        //
        // ⚠ **为什么不用「小节标题」做判据**：两个节点通常**共用同一套 RESULT 骨架**
        //   （九个小节标题逐字相同）⇒ 下游简报里带自己的骨架标题是**合法形态**，
        //   用标题判定会把合法形态**必然误报**。内容才是上游独有的。
        const upstreamContent: string[] = [
          ...upstream.result.decisions.map((d) => d.text),
          ...upstream.result.assumptions,
          ...upstream.result.openQuestions,
          ...upstream.result.failures,
        ]
          .map((t) => t.trim())
          .filter((t) => t.length >= 8)
        const copied = upstreamContent.filter((t) => shapeText.includes(t))
        if (copied.length > 0) {
          violations.push({
            code: "handoff_content_copied",
            node: node.id,
            detail: `下游简报（${shapeSource}）里出现上游 ${input.nodeId} 的内容正文（确证搬运）：${copied.length} 条`,
            severity: "blocking",
          })
        }
        const bytes = Buffer.byteLength(shapeText, "utf8")
        if (bytes > maxBriefBytes) {
          violations.push({
            code: "handoff_brief_too_large",
            node: node.id,
            detail: `下游简报（${shapeSource}）${bytes} 字节 > 上限 ${maxBriefBytes} 字节（交接应是「指针 + 少量裁决」）`,
            severity: "blocking",
          })
        }
        if (shapeSource === "self-report") {
          violations.push({
            code: "handoff_shape_self_reported",
            node: node.id,
            detail: "交接形态由后端自存的简报副本判定（无 ledger 派发记录可比对）⇒ 自述证据",
            severity: "info",
          })
        }
      }

      // ── C5：顺序（A 终结早于 B 起跑）──
      // ⚠ **优先用 ledger 独立取证**（下游派发时刻 vs 上游完成时刻）；
      //   取不到才退回后端自述时间戳，并标注证据强度。
      const uDoneLedger = ledgerTerminalAt.get(input.nodeId)
      const dStartLedger = ledgerDispatchAt.get(node.id)
      if (uDoneLedger && dStartLedger) {
        const tu = Date.parse(uDoneLedger)
        const td = Date.parse(dStartLedger)
        if (Number.isFinite(tu) && Number.isFinite(td) && td < tu) {
          violations.push({
            code: "ledger_order_violation",
            node: node.id,
            detail:
              `ledger 独立取证：下游派发时刻 ${dStartLedger} 早于上游完成时刻 ${uDoneLedger}` +
              `（上游未终结就派了下游）`,
            severity: "blocking",
          })
        }
      } else {
        const uDone = upstream.result.completedAt
        const dStart = node.result.startedAt
        if (uDone && dStart) {
          const tu = Date.parse(uDone)
          const td = Date.parse(dStart)
          if (Number.isFinite(tu) && Number.isFinite(td) && td < tu) {
            violations.push({
              code: "order_violation",
              node: node.id,
              detail: `下游 started_at=${dStart} 早于上游 completed_at=${uDone}（上游未终结就派了下游；自述时间戳）`,
              severity: "blocking",
            })
          }
        } else if (uDone && !dStart) {
          violations.push({
            code: "downstream_started_at_missing",
            node: node.id,
            detail: "下游 RESULT 的标识小节缺 started_at（无法核验交接顺序）",
            severity: "blocking",
          })
        }
        if (ledger) {
          violations.push({
            code: "ledger_order_unavailable",
            node: node.id,
            detail:
              "该边的顺序无法用 ledger 独立取证（缺派发行或缺终态行）⇒ 退回后端自述时间戳判定",
            severity: "info",
          })
        }
      }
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
