#!/usr/bin/env bun
/**
 * plan-root-context-check.ts —— **V7 的判据载体**：根会话的 per-topic 上下文增量 + 内容节点 RESULT 的 read 命中。
 *
 * 判据真源：`docs/adr/ADR-plan-synthesis-offload.md` 的 `## Verification` 的 **V7** 行
 * （根 `tokens_input` 增量 **≤ 60,000**（对照：自己做 = 114,842）；且根的 tool 调用中**无**
 * `nodes/n[1-7]/RESULT.md` 的 read）。**本文件不复制判据正文**，只实现它的**可机判载体**。
 *
 * 为什么需要它：V7 原先是**人工量测**（起新根会话 → 手工记两次 `tokens_input` → 人工翻 tool 日志
 * 确认没读 `nodes/n<k>/RESULT.md`）⇒ 过程不可复算、结论不可复核。本载体把两件事都变成一次查询：
 *   ① `session_v2.tokens_input`（**当前上下文大小**，不是累计）与派发前快照的差；
 *   ② `session_part` 里 `type='tool'` 且 `name='read'` 的调用路径。
 *
 * ⚠ **自包含**：不 import 本仓 `lib/**`（与 `plan-model-served-check.ts` / `plan-synthesis-check.ts` 同纪律）。
 *
 * ## 用法
 *
 * ```bash
 * bun scripts/plan-root-context-check.ts --session <root-id> --start-tokens <n> \
 *   [--max-increment <n>] [--content-prefix <s>] [--db <path>] [--json]
 * ```
 *
 * - `--start-tokens`：**派发前**的 `tokens_input` 快照（人工记一次；起点不可从 DB 回溯取）。
 *   ⚠ 这是本载体**唯一**的人工输入 —— 必须在派发前取，否则增量不可归因。
 * - `--content-prefix`：内容节点的 id 前缀（默认 `n`）⇒ 匹配 `nodes/<prefix><k>/RESULT.md`（`k ≥ 1`）。
 *   合成节点用 `m` ⇒ 不在匹配范围内（V7 只禁内容节点的 RESULT read）。
 * - stdout = **机读 JSON**（报告）；stderr = 人读摘要。
 *
 * ## 退出码（与既有脚本同构）
 *
 * | 码 | 含义 |
 * |---|---|
 * | `0` | 两项都 PASS（增量 ≤ 上限 且 无内容节点 RESULT 的 read） |
 * | `1` | **判据 FAIL**（增量超限 或 有内容节点 RESULT 的 read）—— 打印是哪一项、差多少 |
 * | `2` | 用法错（缺 `--session` / `--start-tokens` 非数字 / `--start-tokens` > 当前值） |
 * | `3` | **不可观测**（DB 不可读 / 表缺失 / 会话不存在 / `tokens_input` = 0）—— ⚠ **绝不静默当成全绿** |
 *
 * ⚠ **`glob` / `grep` 不算 read**：V7 字面只禁 `read`。前者命中会作为**佐证**列出（`probeReads`），
 * **不参与判定** —— 它们可能在读 `BRIEF` / `graph.json`，也可能在扫 RESULT，但判据没写就不加码。
 */

import { Database } from "bun:sqlite"
import { homedir } from "node:os"
import path from "node:path"

// ── 类型 ─────────────────────────────────────────────────────────────────────

export interface SessionRow {
  id: string
  title: string | null
  tokens_input: number
  tokens_output: number
}

export interface ToolCall {
  name: string
  path: string | null
}

export interface Report {
  ok: boolean
  exit: number
  session: SessionRow | null
  startTokens: number
  increment: number | null
  maxIncrement: number
  contentPrefix: string
  /** 命中内容节点 RESULT 的 `read`（判据 FAIL 的原因） */
  contentReads: string[]
  /** `glob` / `grep` 命中内容节点 RESULT 的调用（**佐证，不参与判定**） */
  probeReads: string[]
  /** 其它 read（`m*` / BRIEF / 其它）—— 便于人复核 */
  otherReads: string[]
  problems: string[]
}

// ── 纯函数（可单测，不碰 DB）────────────────────────────────────────────────

/** 内容节点 RESULT 的路径正则（`nodes/n1/RESULT.md`…；`n0` 与 `n10` 的行为见测试）。 */
export function contentResultPattern(prefix: string): RegExp {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  // 允许前导 `./` 或任意目录前缀；`k ≥ 1`（`n0` 不是合法节点 id）
  return new RegExp(`(?:^|/)nodes/${escaped}[1-9][0-9]*/RESULT\\.md$`)
}

/** 从 `session_part.data`（JSON 文本）里抽 tool 调用；坏 JSON ⇒ `null`（调用方记 problem）。 */
export function parseToolCall(data: string): ToolCall | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(data)
  } catch {
    return null
  }
  if (typeof parsed !== "object" || parsed === null) return null
  const o = parsed as Record<string, unknown>
  if (o["type"] !== "tool") return null
  const name = typeof o["name"] === "string" ? o["name"] : null
  if (name === null) return null
  let p: string | null = null
  const state = o["state"]
  if (typeof state === "object" && state !== null) {
    const input = (state as Record<string, unknown>)["input"]
    if (typeof input === "object" && input !== null) {
      const raw = (input as Record<string, unknown>)["path"]
      if (typeof raw === "string") p = raw
    }
  }
  return { name, path: p }
}

/** 判定（纯函数）：返回 FAIL 原因；空数组 = PASS。 */
export function judge(
  increment: number | null,
  maxIncrement: number,
  contentReads: string[],
): string[] {
  const failures: string[] = []
  if (increment !== null && increment > maxIncrement) {
    failures.push(`根上下文增量 ${increment} > 上限 ${maxIncrement}（超 ${increment - maxIncrement}）`)
  }
  if (contentReads.length > 0) {
    failures.push(
      `根读过内容节点的 RESULT（${contentReads.length} 次）：${contentReads.slice(0, 5).join(", ")}${contentReads.length > 5 ? " …" : ""}`,
    )
  }
  return failures
}

// ── DB 侧 ────────────────────────────────────────────────────────────────────

export function fetchSession(db: Database, sessionID: string): SessionRow | null {
  const row = db
    .query("SELECT id, title, tokens_input, tokens_output FROM session_v2 WHERE id = ?")
    .get(sessionID) as SessionRow | undefined
  return row ?? null
}

export function fetchToolCalls(db: Database, sessionID: string): { calls: ToolCall[]; badRows: number } {
  const rows = db
    .query("SELECT data FROM session_part WHERE session_id = ? AND type = 'tool'")
    .all(sessionID) as Array<{ data: string }>
  const calls: ToolCall[] = []
  let badRows = 0
  for (const r of rows) {
    const c = parseToolCall(String(r.data))
    if (c === null) {
      // `WHERE type='tool'` 已保证行是 tool ⇒ 解析失败 = 形状变化（坏 JSON / 缺 name）
      // ⇒ 计入 badRows 并在 problems 里可见（不静默跳过）
      badRows++
      continue
    }
    calls.push(c)
  }
  return { calls, badRows }
}

// ── 主流程 ───────────────────────────────────────────────────────────────────

export function check(db: Database, opts: {
  sessionID: string
  startTokens: number
  maxIncrement: number
  contentPrefix: string
}): Report {
  const report: Report = {
    ok: false,
    exit: 3,
    session: null,
    startTokens: opts.startTokens,
    increment: null,
    maxIncrement: opts.maxIncrement,
    contentPrefix: opts.contentPrefix,
    contentReads: [],
    probeReads: [],
    otherReads: [],
    problems: [],
  }

  const session = fetchSession(db, opts.sessionID)
  if (session === null) {
    report.problems.push(`会话不存在：${opts.sessionID}`)
    return report
  }
  report.session = session
  if (!Number.isFinite(session.tokens_input) || session.tokens_input <= 0) {
    report.problems.push(`会话的 tokens_input = ${String(session.tokens_input)}（无观测）`)
    return report
  }
  if (opts.startTokens > session.tokens_input) {
    report.problems.push(
      `--start-tokens ${opts.startTokens} > 当前 tokens_input ${session.tokens_input}（起点快照不可能是派发后的值 ⇒ 用法错）`,
    )
    report.exit = 2
    return report
  }

  report.increment = session.tokens_input - opts.startTokens

  const { calls, badRows } = fetchToolCalls(db, opts.sessionID)
  if (badRows > 0) report.problems.push(`有 ${badRows} 条 tool part 的 data 无法解析（已跳过）`)

  const re = contentResultPattern(opts.contentPrefix)
  for (const c of calls) {
    if (c.path === null) continue
    if (c.name === "read") {
      if (re.test(c.path)) report.contentReads.push(c.path)
      else report.otherReads.push(c.path)
    } else if (c.name === "glob" || c.name === "grep") {
      if (re.test(c.path)) report.probeReads.push(`${c.name}:${c.path}`)
    }
  }

  const failures = judge(report.increment, opts.maxIncrement, report.contentReads)
  if (failures.length > 0) {
    report.problems.push(...failures)
    report.exit = 1
    return report
  }
  report.ok = true
  report.exit = 0
  return report
}

// ── CLI ──────────────────────────────────────────────────────────────────────

function usage(msg: string): never {
  process.stderr.write(`${msg}\n`)
  process.stderr.write(
    "用法：bun scripts/plan-root-context-check.ts --session <root-id> --start-tokens <n> [--max-increment <n>] [--content-prefix <s>] [--db <path>] [--json]\n" +
      "  --start-tokens：**派发前**的 tokens_input 快照（唯一人工输入；起点不可从 DB 回溯）\n" +
      "  退出码：0 两项 PASS / 1 判据 FAIL / 2 用法错 / 3 不可观测\n",
  )
  process.exit(2)
}

function main(argv: string[]): void {
  let sessionID: string | null = null
  let startTokens: number | null = null
  let maxIncrement = 60_000
  let contentPrefix = "n"
  let dbPath: string | null = null
  let json = false

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === "--session") {
      const v = argv[++i]
      if (!v) usage("--session 需要 <id>")
      sessionID = v
    } else if (a === "--start-tokens") {
      const v = argv[++i]
      if (!v || !/^[0-9]+$/.test(v)) usage("--start-tokens 需要非负整数")
      startTokens = Number(v)
    } else if (a === "--max-increment") {
      const v = argv[++i]
      if (!v || !/^[0-9]+$/.test(v)) usage("--max-increment 需要非负整数")
      maxIncrement = Number(v)
    } else if (a === "--content-prefix") {
      const v = argv[++i]
      if (!v) usage("--content-prefix 需要 <s>")
      contentPrefix = v
    } else if (a === "--db") {
      const v = argv[++i]
      if (!v) usage("--db 需要 <path>")
      dbPath = v
    } else if (a === "--json") {
      json = true
    } else {
      usage(`未知参数：${a}`)
    }
  }

  if (sessionID === null) usage("缺 --session")
  if (startTokens === null) usage("缺 --start-tokens")

  const resolved =
    dbPath ?? process.env.OPENCODE_DB ?? path.join(homedir(), ".local/share/opencode/opencode.db")

  let db: Database
  try {
    db = new Database(resolved, { readonly: true })
  } catch {
    // 不可观测：DB 打不开
    const report: Report = {
      ok: false,
      exit: 3,
      session: null,
      startTokens,
      increment: null,
      maxIncrement,
      contentPrefix,
      contentReads: [],
      probeReads: [],
      otherReads: [],
      problems: [`DB 不可读：${resolved}`],
    }
    emit(report, json)
    process.exit(3)
  }

  const report = check(db, { sessionID, startTokens, maxIncrement, contentPrefix })
  emit(report, json)
  process.exit(report.exit)
}

function emit(report: Report, json: boolean): void {
  if (json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
    return
  }
  const s = report.session
  process.stderr.write(
    `会话：${s ? `${s.id}（${s.title ?? "-"}）` : "（未知）"}\n` +
      `tokens_input：${s ? s.tokens_input : "-"}｜起点：${report.startTokens}｜增量：${report.increment ?? "-"}（上限 ${report.maxIncrement}）\n` +
      `内容节点 RESULT 的 read：${report.contentReads.length} 次${report.contentReads.length ? `（${report.contentReads.slice(0, 3).join(", ")}）` : ""}\n` +
      (report.probeReads.length ? `佐证（glob/grep，不参与判定）：${report.probeReads.slice(0, 3).join(", ")}\n` : "") +
      (report.problems.length ? `问题：\n${report.problems.map((p) => `  - ${p}`).join("\n")}\n` : ""),
  )
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
}

if (import.meta.main) main(process.argv.slice(2))
