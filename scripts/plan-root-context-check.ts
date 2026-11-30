#!/usr/bin/env bun
/**
 * plan-root-context-check.ts —— **V7 的判据载体**：根会话的**上下文增长** + 内容节点 RESULT 的 read 命中。
 *
 * 判据真源：`docs/adr/ADR-plan-synthesis-offload.md` 的 `## Verification` 的 **V7** 行
 * （根**上下文增长**增量 **≤ 60,000**（对照：自己做 = 114,842）；且根的 tool 调用中**无**
 * `nodes/n[1-7]/RESULT.md` 的 read）。**本文件不复制判据正文**，只实现它的**可机判载体**。
 *
 * 为什么需要它：V7 原先是**人工量测**（起新根会话 → 手工记两次快照 → 人工翻 tool 日志
 * 确认没读 `nodes/n<k>/RESULT.md`）⇒ 过程不可复算、结论不可复核。本载体把两件事都变成一次查询：
 *   ① 根**上下文大小**的差（起点人工给一次，终点从 DB 取）；
 *   ② `session_part` 里 `type='tool'` 且 `name='read'` 的调用路径。
 *
 * ## 口径（2026-11-30 用户裁决后的判据口径）
 *
 * **判据量测 = 根上下文增长** = (终点轮 assistant 的 `input + cache.read`) − (起点处的上下文大小)。
 *
 * - **上下文大小** = 某一轮 assistant 请求的**真实输入规模** = `tokens.input`（本轮**未命中缓存**的部分）
 *   + `tokens.cache.read`（本轮从供应商 prompt cache 读回的部分）——取自 `session_message` 的**消息级**
 *   token 分解。
 * - **起点** = 人工给的 `--start-ctx`（**唯一**人工输入）。⚠ 起点**值**可由 DB 某轮 assistant 的
 *   `input + cache.read` **复算**；不可机判的只是「**哪一轮**是派发前」⇒ 起点仍须人工确认（偏小 ⇒ 偏绿）。
 * - **终点** = 末轮**带 token 观测**的 assistant 消息（可用 `--end-seq` 钉住某一条，便于复算）。
 *   ⚠ 钉住的端点**不是**末轮 ⇒ 默认记 `deviation`（`evidenceValid = false`，终点可被钉早 ⇒ 增长可被做小）；
 *   复算历史证据须显式加 `--replay`（报告标 `replay: true`，并记 `latestObservedSeq`）。
 *
 * ⚠ **`session_v2.tokens_input` 的语义 —— 本文件此前写反了（2026-11-30 更正）**：
 * 它 = **Σ 每轮 assistant 未命中缓存的 `input`**（**累计值**），**不是**「当前上下文大小」。
 * ⇒ **上下文大小只能从消息级 token 分解取**（`input + cache.read`）；`tokens_input` 的增量在本载体里
 * **降级为观测项**（`tokensInputIncrement`），**不参与判定**。
 *
 * ⚠ **cache-miss 教训（载体改口径的直接原因；本次实测留痕）**：一次实测里，根因等待一个跑了 14 分钟的
 * worker 而**空闲 13.5 分钟** ⇒ 供应商 prompt cache 过期 ⇒ 下一轮**整个上下文被重发**
 * （143,205 token，占旧口径增量的 77%），而那一轮前后的**真实上下文大小几乎不变**
 * （142,533 → 143,392）⇒ **cache-miss 轮不计入上下文增长**（它没有新增内容，只是把同一份上下文重发一遍）。
 * ⚠ 旧口径（累计 `input` 之差）会把这次重发计成「增长」⇒ **对任何有空闲窗口的会话系统性误判 FAIL**
 * （而「派发外置」工作流**必然**让根空闲 ⇒ 必然可能跨过 cache TTL）。
 *
 * ⚠ **自包含**：不 import 本仓 `lib/**`（与 `plan-model-served-check.ts` / `plan-synthesis-check.ts` 同纪律）。
 *
 * ## 用法
 *
 * ```bash
 * bun scripts/plan-root-context-check.ts --session <root-id> --start-ctx <n> \
 *   [--start-tokens <n>] [--end-seq <seq>] [--replay] [--max-increment <n>] [--content-prefix <s>] \
 *   [--db <path>] [--json]
 * ```
 *
 * - `--start-ctx`：**起点处的上下文大小**（= 起点那一轮 assistant 的 `input + cache.read`）——
 *   本载体**唯一**的人工输入。⚠ 必须在派发前取，否则增量不可归因。
 * - `--start-tokens`：**legacy 仅观测**入参（原语义 = `session_v2.tokens_input` 的起点值 = Σ 每轮未命中
 *   缓存的 `input`）⇒ **不能单独给**（只给它 ⇒ `exit 2`）；与 `--start-ctx` 同给时**只填观测字段**
 *   `tokensInputIncrement`、**不参与判定**，并在 `deviations` 里记一条 ⇒ `evidenceValid = false`。
 * - `--end-seq`：钉住终点 assistant 消息的 `seq`（默认 = 末轮带 token 观测的 assistant）⇒ 便于复算。
 *   ⚠ 它不是末轮时默认记 `deviation`（防「把终点钉早、把增长做小」）；`--replay` 显式放行（回放历史证据）。
 * - `--replay`：显式声明「按历史端点回放」⇒ 允许 `--end-seq` 不是末轮（报告 `replay: true`，不改判据结果）。
 * - `--content-prefix`：内容节点的 id 前缀（默认 `n`）⇒ 匹配 `nodes/<prefix><k>/RESULT.md`（`k ≥ 1`）。
 *   合成节点用 `m` ⇒ 不在匹配范围内（V7 只禁内容节点的 RESULT read）。
 * - stdout = **机读 JSON**（报告）；stderr = 人读摘要。
 *
 * ## 退出码（与既有脚本同构）
 *
 * | 码 | 含义 |
 * |---|---|
 * | `0` | 两项都 PASS（上下文增长 ≤ 上限 且 无内容节点 RESULT 的 read）。⚠ 若 `deviations` 非空 ⇒ 证据**无效** |
 * | `1` | **判据 FAIL**（增长超限 或 有内容节点 RESULT 的 read）—— 打印是哪一项、差多少 |
 * | `2` | 用法错（缺 `--session` / 缺 `--start-ctx` / **只给 `--start-tokens`** / 非数字 / **`--start-ctx` ≥ 终点上下文大小**：等号 = 拿了终点值当起点 ⇒ 增量 0 ⇒ 假绿；大于 = 记错/记大；端点钉早的情形由 deviations 记，不在此） |
 * | `3` | **不可观测**（DB 不可读 / **查询期失败（表缺失 / 列改名）** / 会话不存在 / 无 assistant 消息 / 终点无 token 观测 / **零 tool part**）—— ⚠ **绝不静默当成全绿** |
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

/**
 * 一轮 assistant 消息的 token 分解（`session_message.data.tokens`）。
 *
 * ⚠ `input` = 本轮**未命中缓存**的输入；`cacheRead` = 本轮从供应商 prompt cache **读回**的部分；
 * **`ctx` = 两者之和 = 该轮的真实上下文大小**。
 */
export interface AssistantTurn {
  /** `session_message.seq`（会话内消息序） */
  seq: number
  /** `tokens.input`；null = 该消息**无 token 观测** */
  input: number | null
  /** `tokens.cache.read`；null = 无该字段 */
  cacheRead: number | null
  /** **上下文大小** = `input + cache.read`；null = 该消息**无 token 观测** */
  ctx: number | null
}

export interface Report {
  ok: boolean
  exit: number
  session: SessionRow | null
  /**
   * 判定用的**起点**上下文大小（= `--start-ctx` 入参）。
   * ⚠ 起点**值**可由 DB 某轮 assistant 的 `input + cache.read` 复算；不可机判的只是「哪一轮是派发前」
   * ⇒ 起点仍须人工确认（偏小 ⇒ 增长被低估 ⇒ 偏绿）。
   */
  ctxStart: number | null
  /** 判定用的**终点**上下文大小（终点 assistant 消息的 `input + cache.read`，实测） */
  ctxEnd: number | null
  /** **判定量** = 根上下文增长 = `ctxEnd` − `ctxStart` */
  ctxIncrement: number | null
  /** `--start-ctx` 入参回显（与 `ctxStart` 同值：一个是入参，一个是判定实际使用的量） */
  startCtx: number | null
  /** 终点 assistant 消息的 `seq`（null = 未观测到终点） */
  endSeq: number | null
  /** 该会话**末轮带 token 观测**的 assistant seq（用于核 `--end-seq` 是否钉早） */
  latestObservedSeq: number | null
  /** 是否为显式回放（`--replay` 且 `--end-seq` 不是末轮） */
  replay: boolean
  /** 终点那一轮的原始 token 分解（便于复核 `ctxEnd`） */
  endTokens: { input: number | null; cacheRead: number | null } | null
  maxIncrement: number
  contentPrefix: string
  /** legacy 观测的起点值回显（`--start-tokens`） */
  startTokens: number | null
  /**
   * legacy **观测值**（口径1）：根 `session_v2.tokens_input` 的增量。
   * ⚠ **已降级为观测项**（不作判据依据）；null = 未给 `--start-tokens` 或该观测不可得。
   */
  tokensInputIncrement: number | null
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

/**
 * 从 `session_message.data`（JSON 文本）里抽**一轮 assistant 的 token 分解**。
 *
 * - 坏 JSON ⇒ `null`（调用方记 problem，不静默跳过）；
 * - 无 `tokens` 段（如空 assistant 消息）⇒ **有**返回，但 `ctx = null`（**无 token 观测** ⇒ 不可作终点）。
 *
 * ⚠ **`ctx = input + cache.read` 才是上下文大小**：`input` 单独只是本轮**未命中缓存**的部分
 * （实测同刻 `input` = 1,603 而 `cache.read` = 97,152 ⇒ 和 ≈ 98,755 才是真实上下文）。
 */
export function parseAssistantTurn(seq: number, data: string): AssistantTurn | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(data)
  } catch {
    return null
  }
  if (typeof parsed !== "object" || parsed === null) return null
  const o = parsed as Record<string, unknown>
  const tokens = o["tokens"]
  if (typeof tokens !== "object" || tokens === null) {
    return { seq, input: null, cacheRead: null, ctx: null }
  }
  const t = tokens as Record<string, unknown>
  const input = typeof t["input"] === "number" && Number.isFinite(t["input"]) ? t["input"] : null
  const cache = t["cache"]
  const cacheRead =
    typeof cache === "object" && cache !== null
      ? (cache as Record<string, unknown>)["read"]
      : undefined
  const cacheReadNum =
    typeof cacheRead === "number" && Number.isFinite(cacheRead) ? cacheRead : null
  const ctx = input === null ? cacheReadNum : input + (cacheReadNum ?? 0)
  return { seq, input, cacheRead: cacheReadNum, ctx }
}

/** 判定（纯函数）：返回 FAIL 原因；空数组 = PASS。 */
export function judge(
  ctxIncrement: number | null,
  maxIncrement: number,
  contentReads: string[],
): string[] {
  const failures: string[] = []
  if (ctxIncrement !== null && ctxIncrement > maxIncrement) {
    failures.push(`根上下文增长 ${ctxIncrement} > 上限 ${maxIncrement}（超 ${ctxIncrement - maxIncrement}）`)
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

/** 取某条消息的 `type`（用于把「seq 不存在」与「seq 不是 assistant」区分开）；不存在 ⇒ null。 */
export function fetchMessageType(db: Database, sessionID: string, seq: number): string | null {
  const row = db
    .query("SELECT type FROM session_message WHERE session_id = ? AND seq = ?")
    .get(sessionID, seq) as { type: string } | undefined
  return row ? row.type : null
}

/** 取该会话**全部** assistant 消息的 token 分解（按 seq 升序）。 */
export function fetchAssistantTurns(
  db: Database,
  sessionID: string,
): { turns: AssistantTurn[]; badRows: number } {
  const raws = db
    .query("SELECT seq, data FROM session_message WHERE session_id = ? AND type = 'assistant' ORDER BY seq")
    .all(sessionID) as Array<{ seq: number; data: string }>
  const turns: AssistantTurn[] = []
  let badRows = 0
  for (const raw of raws) {
    const t = parseAssistantTurn(Number(raw.seq), String(raw.data))
    if (t === null) {
      // 形状变化（坏 JSON）⇒ 计入 badRows 并在 problems 里可见（不静默跳过）
      badRows++
      continue
    }
    turns.push(t)
  }
  return { turns, badRows }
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
  for (const raw of raws) {
    const text = String(raw.data)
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

/** 报告骨架（三处失败路径与 `check()` 共用，避免字段漂移）。 */
export function blankReport(opts: {
  startCtx: number | null
  startTokens: number | null
  maxIncrement: number
  contentPrefix: string
  evidenceValid: boolean
}): Report {
  return {
    ok: false,
    exit: 3,
    session: null,
    ctxStart: null,
    ctxEnd: null,
    ctxIncrement: null,
    startCtx: opts.startCtx,
    endSeq: null,
    latestObservedSeq: null,
    replay: false,
    endTokens: null,
    maxIncrement: opts.maxIncrement,
    contentPrefix: opts.contentPrefix,
    startTokens: opts.startTokens,
    tokensInputIncrement: null,
    contentReads: [],
    probeHits: [],
    otherReads: [],
    deviations: [],
    evidenceValid: opts.evidenceValid,
    problems: [],
  }
}

export function check(db: Database, opts: {
  sessionID: string
  /** 起点处的上下文大小（人工输入） */
  startCtx: number
  /** legacy 观测入参（原口径 = `session_v2.tokens_input` 起点值）；null = 未给 */
  startTokens: number | null
  /** 钉住终点 assistant 消息的 seq；null = 默认末轮 */
  endSeq: number | null
  /** 显式回放：允许 `--end-seq` 不是末轮（报告标 `replay: true`） */
  replay: boolean
  maxIncrement: number
  contentPrefix: string
}): Report {
  const report = blankReport({
    startCtx: opts.startCtx,
    startTokens: opts.startTokens,
    maxIncrement: opts.maxIncrement,
    contentPrefix: opts.contentPrefix,
    evidenceValid: true,
  })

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
  if (opts.startTokens !== null) {
    report.deviations.push(
      `给了 legacy --start-tokens ${opts.startTokens}（= \`session_v2.tokens_input\` 起点值 = Σ 每轮 assistant **未命中缓存**的 \`input\`）⇒ 只填观测字段 \`tokensInputIncrement\`、**不参与判定**（V7 判据口径 = 根上下文增长）`,
    )
  }
  report.evidenceValid = report.deviations.length === 0

  const session = fetchSession(db, opts.sessionID)
  if (session === null) {
    report.problems.push(`会话不存在：${opts.sessionID}`)
    return report
  }
  report.session = session

  // ── 终点：assistant 消息级 token 分解（上下文大小 = input + cache.read）──
  const { turns, badRows } = fetchAssistantTurns(db, opts.sessionID)
  if (badRows > 0) report.problems.push(`有 ${badRows} 条 assistant message 的 data 无法解析（已跳过）`)
  if (turns.length === 0) {
    report.problems.push("该会话 0 条 assistant 消息 ⇒ 上下文大小**无观测**（空集为真不等于没增长）")
    return report
  }

  let endTurn: AssistantTurn | undefined
  if (opts.endSeq !== null) {
    endTurn = turns.find((t) => t.seq === opts.endSeq)
    if (endTurn === undefined) {
      const type = fetchMessageType(db, opts.sessionID, opts.endSeq)
      report.problems.push(
        type === null
          ? `终点 seq=${opts.endSeq}：该会话没有这条消息`
          : `终点 seq=${opts.endSeq}：该消息的 type = ${type}（不是 assistant）`,
      )
      return report
    }
    if (endTurn.ctx === null) {
      report.problems.push(`终点 seq=${opts.endSeq}：该 assistant 消息**无 token 观测**（缺 \`tokens\` 段）`)
      return report
    }
  } else {
    // 默认终点 = 末轮**带 token 观测**的 assistant 消息
    // （⚠ 末轮 assistant 可能是空消息、无 `tokens` 段 ⇒ 不能作终点）
    for (let i = turns.length - 1; i >= 0; i--) {
      if (turns[i].ctx !== null) {
        endTurn = turns[i]
        break
      }
    }
    if (endTurn === undefined) {
      report.problems.push("该会话没有带 token 观测的 assistant 消息 ⇒ 终点**无观测**")
      return report
    }
  }
  report.endSeq = endTurn.seq
  report.endTokens = { input: endTurn.input, cacheRead: endTurn.cacheRead }
  report.ctxEnd = endTurn.ctx

  // ── 止点纪律：`--end-seq` 不是末轮 ⇒ 终点被钉早（增长可被做小）──
  // 末轮 = **末条带 token 观测**的 assistant（更晚的空 assistant 不改变上下文大小）。
  const lastObserved = [...turns].reverse().find((t) => t.ctx !== null)
  report.latestObservedSeq = lastObserved === undefined ? null : lastObserved.seq
  if (lastObserved !== undefined && endTurn.seq !== lastObserved.seq) {
    if (opts.replay) {
      report.replay = true
    } else {
      report.deviations.push(
        `--end-seq ${endTurn.seq} 不是末轮带 token 观测的 assistant（末轮 = seq ${lastObserved.seq}）⇒ 终点被钉早，增长可被做小；复算历史证据请显式加 --replay`,
      )
    }
  }
  report.evidenceValid = report.deviations.length === 0

  // ── 起点（人工输入）──
  report.ctxStart = opts.startCtx
  // ⚠ 必须用 `>=`：等号 = 操作者拿了**终点**的值当起点（事后取起点 / 端点钉错）
  // ⇒ 增长 = 0 ⇒ 会得到假绿 PASS。
  if (report.ctxStart >= report.ctxEnd) {
    report.problems.push(
      `--start-ctx ${report.ctxStart} ≥ 终点上下文大小 ${report.ctxEnd}（seq=${endTurn.seq}）（起点必须**严格小于**终点：等号 = 拿了终点值当起点 ⇒ 增长 0 ⇒ 假绿；大于 = 记错/记大；端点钉早的情形由 deviations 记，不在此）`,
    )
    report.exit = 2
    return report
  }
  report.ctxIncrement = report.ctxEnd - report.ctxStart

  // ── legacy 观测（口径1，已降级为观测项）──
  if (opts.startTokens !== null) {
    if (!Number.isFinite(session.tokens_input) || session.tokens_input <= 0) {
      report.problems.push(
        `会话的 tokens_input = ${String(session.tokens_input)} ⇒ legacy 观测值不可得（口径1 已降级为观测项，不影响判定）`,
      )
    } else if (opts.startTokens >= session.tokens_input) {
      report.problems.push(
        `legacy 观测不可得：--start-tokens ${opts.startTokens} ≥ 当前 tokens_input ${session.tokens_input}（起点必须严格小于当前值）`,
      )
    } else {
      report.tokensInputIncrement = session.tokens_input - opts.startTokens
    }
  }

  // ── read 项（路径模式匹配与 2026-11-29 版**逐字不变**；probeHits 仍只作佐证）──
  const { rows, badRows: badToolRows } = fetchToolCalls(db, opts.sessionID)
  if (badToolRows > 0) report.problems.push(`有 ${badToolRows} 条 tool part 的 data 无法解析（已跳过）`)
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

  const failures = judge(report.ctxIncrement, opts.maxIncrement, report.contentReads)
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
    "用法：bun scripts/plan-root-context-check.ts --session <root-id> --start-ctx <n> [--start-tokens <n>] [--end-seq <seq>] [--replay] [--max-increment <n>] [--content-prefix <s>] [--db <path>] [--json]\n" +
      "  --start-ctx：**起点处**的上下文大小（= 那一轮 assistant 的 `input + cache.read`）—— **唯一**人工输入\n" +
      "  --start-tokens：legacy **仅观测**入参（原口径 = `session_v2.tokens_input` 起点值）⇒ **不能单独给**（exit 2）；与 --start-ctx 同给时只填 `tokensInputIncrement`、不参与判定，并记入 `deviations`\n" +
      "  --end-seq：钉住终点 assistant 消息的 `seq`（默认 = 末轮带 token 观测的 assistant）⇒ 便于复算；不是末轮 ⇒ 记 deviation（防钉早）\n" +
      "  --replay：显式按历史端点回放（允许 --end-seq 不是末轮；报告 replay: true）\n" +
      "  退出码：0 两项 PASS / 1 判据 FAIL / 2 用法错（只给 --start-tokens；**起点 ctx ≥ 终点 ctx**：**等号** = 拿了终点值当起点 ⇒ 增长 0 ⇒ 假绿；大于 = 记错/记大；端点钉早的情形由 `deviations` 记，不在此）/ 3 不可观测\n" +
      "  ⚠ 起点必须在派发前取（起点偏小 ⇒ 增长被低估 ⇒ 偏绿）\n",
  )
  process.exit(2)
}

function main(argv: string[]): void {
  let sessionID: string | null = null
  let startCtx: number | null = null
  let startTokens: number | null = null
  let endSeq: number | null = null
  let replay = false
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
    } else if (a === "--start-ctx") {
      const v = argv[++i]
      if (!v || !/^[0-9]+$/.test(v)) usage("--start-ctx 需要非负整数")
      startCtx = Number(v)
    } else if (a === "--start-tokens") {
      const v = argv[++i]
      if (!v || !/^[0-9]+$/.test(v)) usage("--start-tokens 需要非负整数")
      startTokens = Number(v)
    } else if (a === "--end-seq") {
      const v = argv[++i]
      if (!v || !/^[0-9]+$/.test(v)) usage("--end-seq 需要非负整数")
      endSeq = Number(v)
    } else if (a === "--replay") {
      replay = true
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

  if (replay && endSeq === null) usage("--replay 需要与 --end-seq 同用（显式回放某一历史端点）")
  if (sessionID === null) usage("缺 --session")
  if (startCtx === null) {
    if (startTokens !== null) {
      usage(
        "只给了 --start-tokens ⇒ 用法错：--start-tokens 是 **legacy 仅观测**入参（原口径 = `session_v2.tokens_input` 起点值 = Σ 每轮 assistant 未命中缓存的 `input`）⇒ **不能**单独用于判定；V7 判据口径 = **根上下文增长** ⇒ 请给 --start-ctx <起点处的上下文大小>",
      )
    }
    usage("缺 --start-ctx（起点处的上下文大小 = 那一轮 assistant 的 `input + cache.read`）—— **唯一**人工输入")
  }

  const resolved =
    dbPath ?? process.env.OPENCODE_DB ?? path.join(homedir(), ".local/share/opencode/opencode.db")

  let db: Database
  try {
    db = new Database(resolved, { readonly: true })
  } catch {
    // 不可观测：DB 打不开
    const report = blankReport({
      startCtx,
      startTokens,
      maxIncrement,
      contentPrefix,
      evidenceValid: false,
    })
    report.problems.push(`DB 不可读：${resolved}`)
    emit(report, json)
    process.exit(3)
  }

  // H1：**查询期**的失败（表缺失 / 列改名 / 句柄坏）也必须走 exit 3
  // —— 否则未捕获异常会以非 3 的退出码结束，与「判据 FAIL（exit 1）」撞码。
  let report: Report
  try {
    report = check(db, { sessionID, startCtx, startTokens, endSeq, replay, maxIncrement, contentPrefix })
  } catch (e) {
    report = blankReport({
      startCtx,
      startTokens,
      maxIncrement,
      contentPrefix,
      evidenceValid: false,
    })
    report.problems.push(`DB 查询失败（表/列缺失或形状变化）：${e instanceof Error ? e.message : String(e)}`)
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
  const end = report.endTokens
  process.stderr.write(
    `会话：${s ? `${s.id}（${s.title ?? "-"}）` : "（未知）"}\n` +
      `上下文大小：起点 ${report.ctxStart ?? "-"}（人工入参 --start-ctx）｜终点 ${report.ctxEnd ?? "-"}（seq=${report.endSeq ?? "-"}${end ? `；input=${end.input ?? "-"} + cache.read=${end.cacheRead ?? "-"}` : ""}）｜增长 ${report.ctxIncrement ?? "-"}（上限 ${report.maxIncrement}）\n` +
      `legacy 观测（口径1，已降级为观测项）：tokens_input 增量 ${report.tokensInputIncrement ?? "-"}\n` +
      `内容节点 RESULT 的 read：${report.contentReads.length} 次${report.contentReads.length ? `（${report.contentReads.slice(0, 3).join(", ")}）` : ""}\n` +
      (report.probeHits.length ? `佐证（非 read 通道命中，不参与判定，须人工裁决）：\n${report.probeHits.map((p) => `  - ${p}`).join("\n")}\n` : "") +
      (report.deviations.length ? `偏离 V7 判据口径（evidenceValid=${report.evidenceValid}）：\n${report.deviations.map((p) => `  - ${p}`).join("\n")}\n` : "") +
      (report.problems.length ? `问题：\n${report.problems.map((p) => `  - ${p}`).join("\n")}\n` : ""),
  )
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
}

if (import.meta.main) main(process.argv.slice(2))
