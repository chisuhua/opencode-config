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
 * | `0` | 两项都 PASS（增量 ≤ 上限 且 无内容节点 RESULT 的 read）。⚠ 若 `deviations` 非空 ⇒ 证据**无效** |
 * | `1` | **判据 FAIL**（增量超限 或 有内容节点 RESULT 的 read）—— 打印是哪一项、差多少 |
 * | `2` | 用法错（缺 `--session` / `--start-tokens` 非数字 / **`--start-tokens` ≥ 当前值**：等号 = 忘了派发前快照、拿当前值当起点；大于 = 记错/记大/会话压缩） |
 * | `3` | **不可观测**（DB 不可读 / **查询期失败（表缺失 / 列改名）** / 会话不存在 / `tokens_input` = 0 / **零 tool part**）—— ⚠ **绝不静默当成全绿** |
 *
 * ⚠ **非 `read` 通道不算判据**：V7 字面只禁 `read`。`bash cat` / `grep` / `execute` 命中内容节点 RESULT
 * 会作为**佐证**（`probeHits`）列出、**不参与判定**，但 runbook 要求逐条人工裁决。
 * ⚠ **`evidenceValid` 与 `ok` 正交**：`ok=true && evidenceValid=false` = 「按被覆盖的口径算过了，但这份报告不能当 V7 证据」。
 * ⚠ **`exit 3` 时 `evidenceValid` 也为 false**，但那表示「不可观测」而非「口径偏离」（stderr 按 exit 分文案）。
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
  /**
   * **佐证（不参与判定）**：任意 tool 调用的 `state.input` 里出现了内容节点 RESULT 路径
   * （`bash cat …/RESULT.md` / `grep pattern nodes/n1/RESULT.md` / `execute` 的 code 等）。
   * ⚠ 这些不是 `read`，V7 字面不判它们 ⇒ 只列出来供人工裁决。
   */
  probeHits: string[]
  /** 其它 read（`m*` / BRIEF / 其它）—— 便于人复核 */
  otherReads: string[]
  /** 偏离 V7 判据口径的入参（非空 ⇒ 本报告**不得**作为 V7 证据） */
  deviations: string[]
  /**
   * 证据有效性。⚠ 与 `ok`（判据结果）**正交**：`ok=true && evidenceValid=false` = 「按被覆盖的口径算过了，
   * 但这份报告不能当 V7 证据」。
   * - `deviations` 非空 ⇒ **口径被覆盖** ⇒ false；
   * - `exit === 3`（不可观测）⇒ 也 false，但那是**另一回事**（没有观测，不是口径偏离）⇒ stderr 按 `exit` 分文案。
   */
  evidenceValid: boolean
  problems: string[]
}

// ── 纯函数（可单测，不碰 DB）────────────────────────────────────────────────

/** 内容节点 RESULT 的路径正则（`nodes/n1/RESULT.md`…；`n0` 与 `n10` 的行为见测试）。 */
export function contentResultPattern(prefix: string): RegExp {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  // 允许前导 `./` 或任意目录前缀；`k ≥ 1`（**V7 字面**写的是 `n[1-7]`，载体按 `k ≥ 1` 实现 ⇒
  // 比字面**宽**：`n8`+ 也命中）。⚠ `n0` / `n01` / `n-1` 在 `NODE_ID_RE`（`^[a-z0-9][a-z0-9._-]{0,63}$`）
  // 下**是**合法内容节点 id ⇒ 它们的 RESULT read **不可判**（本载体与 V7 字面共同的盲区，登记在 ADR）。
  return new RegExp(`(?:^|/)nodes/${escaped}[1-9][0-9]*/RESULT\\.md$`)
}

/**
 * **全文引用**正则（不带 `$`）：用于「佐证」桶 —— 整段 `state.input` JSON 里出现该路径即算旁路命中。
 * ⚠ 与 `contentResultPattern` 的差别只在尾部断言：路径字段要求**结尾**是该路径（避免 `RESULT.md.bak`），
 * 而整段 JSON 以 `}` 结尾 ⇒ 必须去掉 `$`。两者都只用于「列出」；判定只用前者。
 */
export function contentResultRefPattern(prefix: string): RegExp {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  // ⚠ 前导断言不能用 `(?:^|/)`：整段 JSON 里路径前面是引号（`"nodes/n1/RESULT.md"`）⇒ 会永不命中。
  // 用「非 word 字符或行首」：`"` / 空格 / `=` / `/` 都成立。
  return new RegExp(`(?:^|[^\\w])nodes/${escaped}[1-9][0-9]*/RESULT\\.md(?!\\w)`)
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

export interface ToolRow {
  call: ToolCall
  /** `state.input` 的 JSON 文本（供「佐证」全文匹配：bash / grep / execute 的正文都在里面） */
  inputJson: string
}

export function fetchToolCalls(
  db: Database,
  sessionID: string,
): { rows: ToolRow[]; badRows: number } {
  const raws = db
    .query("SELECT data FROM session_part WHERE session_id = ? AND type = 'tool' ORDER BY rowid")
    .all(sessionID) as Array<{ data: string }>
  const rows: ToolRow[] = []
  let badRows = 0
  for (const r of raws) {
    const text = String(r.data)
    const c = parseToolCall(text)
    if (c === null) {
      // `WHERE type='tool'` 已保证行是 tool ⇒ 解析失败 = 形状变化（坏 JSON / 缺 name）
      // ⇒ 计入 badRows 并在 problems 里可见（不静默跳过）
      badRows++
      continue
    }
    let inputJson = ""
    try {
      const o = JSON.parse(text) as Record<string, unknown>
      const st = o["state"]
      if (typeof st === "object" && st !== null) {
        const inp = (st as Record<string, unknown>)["input"]
        inputJson = inp === undefined ? "" : JSON.stringify(inp)
      }
    } catch {
      /* 已被 parseToolCall 覆盖；这里保持 empty */
    }
    rows.push({ call: c, inputJson })
  }
  return { rows, badRows }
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
    probeHits: [],
    otherReads: [],
    deviations: [],
    evidenceValid: true,
    problems: [],
  }

  // 偏离 V7 判据口径的入参 ⇒ 报告里必须可见（不改 exit：这是「证据有效性」而非「判据结果」）
  if (opts.maxIncrement !== 60_000) {
    report.deviations.push(
      `--max-increment = ${opts.maxIncrement}（V7 口径是 60,000）⇒ 本报告不得作为 V7 证据`,
    )
  }
  if (opts.contentPrefix !== "n") {
    report.deviations.push(
      `--content-prefix = "${opts.contentPrefix}"（V7 口径是内容节点 "n"）⇒ 本报告不得作为 V7 证据`,
    )
  }
  report.evidenceValid = report.deviations.length === 0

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
  // ⚠ 必须用 `>=`：等号 = 操作者忘了在派发前记快照、事后直接拿**当前值**当起点
  // （与他读到的终值天然相等）⇒ increment = 0 ⇒ 会得到假绿 PASS。
  if (opts.startTokens >= session.tokens_input) {
    report.problems.push(
      `--start-tokens ${opts.startTokens} ≥ 当前 tokens_input ${session.tokens_input}（起点必须**严格小于**当前值：等号 = 忘了派发前快照、拿当前值当起点；大于 = 记错/记大或会话压缩 ⇒ 增量不可归因）`,
    )
    report.exit = 2
    return report
  }

  report.increment = session.tokens_input - opts.startTokens

  const { rows, badRows } = fetchToolCalls(db, opts.sessionID)
  if (badRows > 0) report.problems.push(`有 ${badRows} 条 tool part 的 data 无法解析（已跳过）`)
  if (rows.length === 0) {
    // 空集为真 ≠ 已观测（与 V11b 载体「空会话 ⇒ exit 3」同纪律）
    report.problems.push("该会话 0 条 tool 调用 ⇒ read 项**无观测**（空集为真不等于没读过）")
    return report
  }

  const re = contentResultPattern(opts.contentPrefix)
  const refRe = contentResultRefPattern(opts.contentPrefix)
  for (const { call: c, inputJson } of rows) {
    if (c.name === "read") {
      if (c.path !== null && re.test(c.path)) report.contentReads.push(c.path)
      else if (c.path !== null) report.otherReads.push(c.path)
      continue
    }
    // 佐证：任何**非 read** 的 tool，只要 input 正文里出现内容节点 RESULT 路径就列出
    // （`bash cat …/RESULT.md`、`grep … nodes/n1/RESULT.md`、`execute` 的 code …）
    // ⚠ 不参与判定：V7 字面只禁 read；这里只让「旁路读」在报告里可见。
    if (inputJson !== "" && refRe.test(inputJson)) report.probeHits.push(`${c.name}: ${inputJson.slice(0, 160)}`)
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
      "  退出码：0 两项 PASS / 1 判据 FAIL / 2 用法错（起点 ≥ 当前值：**等号** = 忘了派发前快照、拿当前值当起点；大于 = 记错/记大/会话压缩）/ 3 不可观测\n" +
      "  ⚠ 派发后取起点**不会**被 exit 2 逮到（起点偏小 ⇒ 增量被低估 ⇒ 偏绿）⇒ 起点必须取自派发前\n",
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
      probeHits: [],
      otherReads: [],
      deviations: [],
      evidenceValid: false,
      problems: [`DB 不可读：${resolved}`],
    }
    emit(report, json)
    process.exit(3)
  }

  // H1：**查询期**的失败（表缺失 / 列改名 / 句柄坏）也必须走 exit 3
  // —— 否则未捕获异常会以非 3 的退出码结束，与「判据 FAIL（exit 1）」撞码。
  let report: Report
  try {
    report = check(db, { sessionID, startTokens, maxIncrement, contentPrefix })
  } catch (e) {
    report = {
      ok: false,
      exit: 3,
      session: null,
      startTokens,
      increment: null,
      maxIncrement,
      contentPrefix,
      contentReads: [],
      probeHits: [],
      otherReads: [],
      deviations: [],
      evidenceValid: false,
      problems: [`DB 查询失败（表/列缺失或形状变化）：${e instanceof Error ? e.message : String(e)}`],
    }
  }
  db.close()
  emit(report, json)
  process.exit(report.exit)
}

function emit(report: Report, json: boolean): void {
  if (json) {
    // `--json`：stdout 纯 JSON；⚠ 但 stderr **仍要**打偏离警告 —— 否则按退出码取结论的
    // 消费方只看到 exit 0，会把「口径被覆盖」静默当成 V7 证据。
    if (report.deviations.length > 0) {
      process.stderr.write(
        `⚠ 证据无效（偏离 V7 判据口径）：\n${report.deviations.map((d) => `  - ${d}`).join("\n")}\n` +
          "⚠ 本报告**不得**作为 V7 证据。\n",
      )
    } else if (report.exit === 3) {
      process.stderr.write("⚠ 不可观测（无观测 ≠ 全绿）：本报告**不得**作为 V7 证据。\n")
    }
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
    return
  }
  const s = report.session
  process.stderr.write(
    `会话：${s ? `${s.id}（${s.title ?? "-"}）` : "（未知）"}\n` +
      `tokens_input：${s ? s.tokens_input : "-"}｜起点：${report.startTokens}｜增量：${report.increment ?? "-"}（上限 ${report.maxIncrement}）\n` +
      `内容节点 RESULT 的 read：${report.contentReads.length} 次${report.contentReads.length ? `（${report.contentReads.slice(0, 3).join(", ")}）` : ""}\n` +
      (report.probeHits.length ? `佐证（非 read 通道命中，不参与判定，须人工裁决）：\n${report.probeHits.map((p) => `  - ${p}`).join("\n")}\n` : "") +
      (report.deviations.length ? `偏离 V7 判据口径（evidenceValid=${report.evidenceValid}）：\n${report.deviations.map((p) => `  - ${p}`).join("\n")}\n` : "") +
      (report.problems.length ? `问题：\n${report.problems.map((p) => `  - ${p}`).join("\n")}\n` : ""),
  )
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
}

if (import.meta.main) main(process.argv.slice(2))
