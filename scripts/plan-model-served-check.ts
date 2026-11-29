#!/usr/bin/env bun
/**
 * plan-model-served-check.ts —— **V11b 的判据载体**：provider **实际服务模型** vs 覆盖模型。
 *
 * 判据真源：`docs/adr/ADR-plan-synthesis-offload.md` 的 `## Verification` 的 **V11b** 行
 * （合成会话**全部** `type='assistant'` 消息的 `$.model.id` + `$.model.providerID` == 覆盖模型 ⇒ PASS；
 * 任一不同 ⇒ FAIL）。**本文件不复制判据正文**，只实现它的**可机判载体**。
 *
 * 为什么需要它（语义已确认、载体缺失）：`session_v2.model` 是**会话配置层**（V11 已实测），
 * 而 provider 可能**静默换模型**（model-fallback 的 429 切换）⇒ 只有**响应级**的
 * `session_message.data.model` 才反映**实际服务模型**（2026-11-26 实测：同一会话的 assistant 消息
 * 在切换前后分别是 `minimax-cn/MiniMax-M3.1-Flash` 与 `commandcode/deepseek/deepseek-v4.1-flash`）。
 *
 * ⚠ **自包含**：不 import `lib/plan-topics.ts`（与 `plan-synthesis-check.ts` 同纪律）。
 *
 * ## 用法
 *
 * ```bash
 * bun scripts/plan-model-served-check.ts --session <id> [--session <id>…] \
 *   --expect <providerID/modelID> [--db <path>] [--json]
 * ```
 *
 * - `--expect`：**期望模型**（覆盖模型），格式 `providerID/modelID`；按**第一个** `/` 切分
 *   （provider 不含 `/`，model 可能含 —— 如 `commandcode/deepseek/deepseek-v4.1-flash`）。
 *   ⚠ **只从命令行入参取**，**不读** `plan-models.json`（那是派发侧配置，不是判据输入）。
 * - stdout = **机读 JSON**（报告）；stderr = 人读摘要。
 *
 * ## 退出码（与既有脚本同构）
 *
 * | 码 | 含义 |
 * |---|---|
 * | `0` | 全部会话可观测，且全部 assistant 消息的实际服务模型 == 覆盖模型 |
 * | `1` | **有 mismatch**（实际服务模型 != 覆盖模型）⇒ 判据 FAIL |
 * | `2` | 用法错（缺 `--session` / `--expect` 格式错 / 未知参数） |
 * | `3` | **不可观测**（DB 不可读 / 表缺失 / 会话不存在 / 会话 0 条 assistant 消息 / 某条消息的 `data` 缺 `model` 字段 ⇒ 形状变化）—— ⚠ **绝不静默当成全绿** |
 *
 * ⚠ **空会话 ⇒ exit 3**：会话存在但 0 条 assistant 消息 = **无观测**（不是「没发现问题」）。
 */

import { Database } from "bun:sqlite"
import { homedir } from "node:os"
import path from "node:path"

// ── 类型 ─────────────────────────────────────────────────────────────────────

export interface ExpectModel {
  providerID: string
  modelID: string
  /**
   * 期望的**变体**（`model#variant` 形态的配置串里带；如 `opencode-go/kimi-k3.1-pro#high`）。
   * ⚠ **不参与判定**：V11b 的字面判据只比 `$.model.id` + `$.model.providerID` ⇒ 变体差异
   * 只在**模型分布**里可见（`models[].variant`），不构成 mismatch。
   */
  variant: string | null
}

export interface AssistantMessage {
  id: string
  sessionID: string
  seq: number
  timeCreated: number
  data: string
}

export interface ModelObservation {
  providerID: string
  id: string
  /** 变体（`data.model.variant`；缺 ⇒ null）。⚠ 不参与判定（V11b 只比 id + providerID） */
  variant: string | null
}

export interface Finding {
  messageID: string
  seq: number
  timeCreated: number
  actual: ModelObservation | null
  reason: string
}

export interface SessionReport {
  id: string
  messages: number
  models: Array<ModelObservation & { count: number }>
  /** mismatch 的**总数**（不受列出上限影响） */
  mismatchCount: number
  /** anomaly 的**总数**（不受列出上限影响） */
  anomalyCount: number
  mismatches: Finding[]
  anomalies: Finding[]
  /**
   * **佐证**（不参与判定）：该会话里 `type='model-switched'` 的记录（`previous` → `model`）。
   * ⚠ V11b 的判定只看 `type='assistant'` 消息的 `data.model`；这里只是让 FAIL **可解释**
   * （例如「provider 明确记录了一次切换」与「响应级出现了别的模型」不是一回事）。
   * ⚠ **尽力而为**：查不到该类型（上游改了 type 集合）⇒ 留空，**不影响判定**。
   */
  switches: ModelSwitch[]
}

export interface ModelSwitch {
  messageID: string
  seq: number
  timeCreated: number
  from: ModelObservation | null
  to: ModelObservation | null
}

/** 报告里**逐条列出**的上限（总数仍完整统计）—— 真实会话动辄数千条消息，不截断会产出多 MB JSON */
export const MAX_LISTED = 20

export interface CheckReport {
  ok: boolean
  exit: number
  expect: ExpectModel | null
  sessions: SessionReport[]
  /** 不可观测原因（逐会话；非空 ⇒ 判据不可判 ⇒ exit 3） */
  problems: string[]
}

// ── 纯函数（可被测试直接喂 fixture） ─────────────────────────────────────────

/** 解析 `--expect` 的 `providerID/modelID`；格式错 ⇒ null（调用方 ⇒ exit 2） */
export function parseExpect(raw: string): ExpectModel | null {
  const i = raw.indexOf("/")
  if (i <= 0 || i === raw.length - 1) return null
  const providerID = raw.slice(0, i)
  let modelID = raw.slice(i + 1)
  const hash = modelID.indexOf("#")
  const variant = hash >= 0 ? modelID.slice(hash + 1) : null
  if (hash >= 0) modelID = modelID.slice(0, hash)
  if (modelID.length === 0) return null
  return { providerID, modelID, variant }
}

/** 从一条 assistant 消息的 `data` 里取实际服务模型；取不到 ⇒ null（形状变化） */
export function extractModel(data: string): { model: ModelObservation | null; reason: string | null } {
  let parsed: unknown
  try {
    parsed = JSON.parse(data)
  } catch (e) {
    return { model: null, reason: `data 不是合法 JSON（${(e as Error).message}）` }
  }
  const m = (parsed as { model?: unknown } | null)?.model
  if (!m || typeof m !== "object") return { model: null, reason: "data 缺 model 字段（形状变化）" }
  const rec = m as Record<string, unknown>
  const id = typeof rec.id === "string" ? rec.id : null
  const providerID = typeof rec.providerID === "string" ? rec.providerID : null
  if (!id || !providerID) return { model: null, reason: "data.model 缺 id / providerID（形状变化）" }
  const variant = typeof rec.variant === "string" ? rec.variant : null
  return { model: { id, providerID, variant }, reason: null }
}

/**
 * 判定一个会话：逐条 assistant 消息比对实际服务模型。
 *
 * - `mismatches` = 可观测但与期望不同 ⇒ 判据 FAIL（exit 1）。
 * - `anomalies` = **不可观测**（形状变化）⇒ 该会话不可判 ⇒ exit 3。
 */
export function evaluateSession(
  id: string,
  messages: AssistantMessage[],
  expect: ExpectModel,
): SessionReport {
  const mismatches: Finding[] = []
  const anomalies: Finding[] = []
  const counts = new Map<string, ModelObservation & { count: number }>()

  for (const msg of messages) {
    const { model, reason } = extractModel(msg.data)
    if (model === null) {
      anomalies.push({
        messageID: msg.id,
        seq: msg.seq,
        timeCreated: msg.timeCreated,
        actual: null,
        reason: reason ?? "未知异常",
      })
      continue
    }
    const key = model.variant ? `${model.providerID}/${model.id}#${model.variant}` : `${model.providerID}/${model.id}`
    const hit = counts.get(key)
    if (hit) hit.count += 1
    else counts.set(key, { providerID: model.providerID, id: model.id, variant: model.variant, count: 1 })
    if (model.providerID !== expect.providerID || model.id !== expect.modelID) {
      mismatches.push({
        messageID: msg.id,
        seq: msg.seq,
        timeCreated: msg.timeCreated,
        actual: model,
        reason: `实际服务模型 ${key} != 期望 ${expect.providerID}/${expect.modelID}`,
      })
    }
  }

  return {
    id,
    messages: messages.length,
    models: [...counts.values()].sort((a, b) => (a.providerID === b.providerID ? a.id.localeCompare(b.id) : a.providerID.localeCompare(b.providerID))),
    mismatchCount: mismatches.length,
    anomalyCount: anomalies.length,
    mismatches: mismatches.slice(0, MAX_LISTED),
    anomalies: anomalies.slice(0, MAX_LISTED),
    switches: [],
  }
}

// ── DB 侧 ────────────────────────────────────────────────────────────────────

/** 取某会话的全部 assistant 消息（按 seq 升序） */
export function fetchAssistantMessages(db: Database, sessionID: string): AssistantMessage[] {
  const rows = db
    .query(
      "SELECT id, session_id, seq, time_created, data FROM session_message WHERE session_id = ? AND type = 'assistant' ORDER BY seq ASC",
    )
    .all(sessionID) as Array<{ id: string; session_id: string; seq: number; time_created: number; data: string }>
  return rows.map((r) => ({
    id: r.id,
    sessionID: r.session_id,
    seq: r.seq,
    timeCreated: r.time_created,
    data: r.data,
  }))
}

/**
 * 取该会话的 `type='model-switched'` 记录（**尽力而为** ⇒ 失败/无此类型 ⇒ 空数组）。
 *
 * ⚠ 纯**佐证**：V11b 的判定只看 `type='assistant'` 消息的 `data.model`；这里只让 FAIL 可解释。
 */
export function fetchModelSwitches(db: Database, sessionID: string): ModelSwitch[] {
  let rows: Array<{ id: string; seq: number; time_created: number; data: string }>
  try {
    rows = db
      .query(
        "SELECT id, seq, time_created, data FROM session_message WHERE session_id = ? AND type = 'model-switched' ORDER BY seq ASC",
      )
      .all(sessionID) as Array<{ id: string; seq: number; time_created: number; data: string }>
  } catch {
    return []
  }
  const out: ModelSwitch[] = []
  for (const r of rows) {
    let parsed: { model?: unknown; previous?: unknown } | null = null
    try {
      parsed = JSON.parse(r.data) as { model?: unknown; previous?: unknown }
    } catch {
      continue
    }
    const pick = (v: unknown): ModelObservation | null => {
      if (!v || typeof v !== "object") return null
      const o = v as Record<string, unknown>
      if (typeof o.id !== "string" || typeof o.providerID !== "string") return null
      return { id: o.id, providerID: o.providerID, variant: typeof o.variant === "string" ? o.variant : null }
    }
    out.push({
      messageID: r.id,
      seq: r.seq,
      timeCreated: r.time_created,
      from: pick(parsed?.previous),
      to: pick(parsed?.model),
    })
  }
  return out
}

/** 会话是否存在（`session_v2`；表缺失 ⇒ 抛错 ⇒ 调用方 exit 3） */
export function sessionExists(db: Database, sessionID: string): boolean {
  const row = db.query("SELECT id FROM session_v2 WHERE id = ?").get(sessionID)
  return row !== null && row !== undefined
}

/**
 * 判据本体：对一组会话逐个取 assistant 消息并比对期望模型。
 *
 * 退出码：`0` 全绿 / `1` 有 mismatch / `3` 不可观测（`problems` 非空 ⇒ 不可判）。
 */
export function checkSessions(
  db: Database,
  sessionIDs: string[],
  expect: ExpectModel,
): CheckReport {
  const sessions: SessionReport[] = []
  const problems: string[] = []

  for (const id of sessionIDs) {
    let exists = false
    try {
      exists = sessionExists(db, id)
    } catch (e) {
      problems.push(`会话 ${id}：查 session_v2 失败（${(e as Error).message}）`)
      sessions.push({
          id,
          messages: 0,
          models: [],
          mismatchCount: 0,
          anomalyCount: 0,
          mismatches: [],
          anomalies: [],
          switches: [],
        })
      continue
    }
    if (!exists) {
      problems.push(`会话 ${id}：不存在（无观测）`)
      sessions.push({
          id,
          messages: 0,
          models: [],
          mismatchCount: 0,
          anomalyCount: 0,
          mismatches: [],
          anomalies: [],
          switches: [],
        })
      continue
    }
    let messages: AssistantMessage[] = []
    try {
      messages = fetchAssistantMessages(db, id)
    } catch (e) {
      problems.push(`会话 ${id}：查 session_message 失败（${(e as Error).message}）`)
      sessions.push({
          id,
          messages: 0,
          models: [],
          mismatchCount: 0,
          anomalyCount: 0,
          mismatches: [],
          anomalies: [],
          switches: [],
        })
      continue
    }
    if (messages.length === 0) {
      // ⚠ 空会话 = **无观测**（不是「没发现问题」）⇒ 不可判
      problems.push(`会话 ${id}：0 条 assistant 消息（无观测）`)
      sessions.push({
          id,
          messages: 0,
          models: [],
          mismatchCount: 0,
          anomalyCount: 0,
          mismatches: [],
          anomalies: [],
          switches: [],
        })
      continue
    }
    const report = evaluateSession(id, messages, expect)
    try {
      report.switches = fetchModelSwitches(db, id)
    } catch {
      report.switches = []
    }
    sessions.push(report)
    if (report.anomalyCount > 0) {
      const kinds = [...new Set(report.anomalies.map((a) => a.reason))]
      problems.push(`会话 ${id}：${report.anomalyCount} 条 assistant 消息不可观测（${kinds.join(" / ")}）`)
    }
  }

  // ⚠ **mismatch 优先**：已观测到的**真 FAIL** 不该被降级成「不可判」（可重试项）⇒
  //   判据「任一不同 ⇒ FAIL」优先于「另有一处没测到」；两者都在报告里列出。
  const hasMismatch = sessions.some((s) => s.mismatchCount > 0)
  const exit = hasMismatch ? 1 : problems.length > 0 ? 3 : 0
  return { ok: exit === 0, exit, expect, sessions, problems }
}

// ── CLI ──────────────────────────────────────────────────────────────────────

function usage(msg: string): never {
  process.stderr.write(`${msg}\n`)
  process.stderr.write(
    "用法：bun scripts/plan-model-served-check.ts --session <id> [--session <id>…] --expect <providerID/modelID> [--db <path>]\n" +
      "  --expect 的**覆盖模型**来自**判定侧入参**（本次派发实际声明的模型）⇒ ⚠ **不读** plan-models.json（那是**派发侧**配置，不是判据输入）\n",
  )
  process.exit(2)
}

function main(argv: string[]): number {
  const sessionIDs: string[] = []
  let expectRaw: string | null = null
  let dbPath: string | null = null

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === "--session") {
      const v = argv[++i]
      if (!v) usage("--session 需要 <id>")
      sessionIDs.push(v)
    } else if (a === "--expect") {
      const v = argv[++i]
      if (!v) usage("--expect 需要 <providerID/modelID>")
      expectRaw = v
    } else if (a === "--db") {
      const v = argv[++i]
      if (!v) usage("--db 需要 <path>")
      dbPath = v
    } else {
      usage(`未知参数：${a}`)
    }
  }
  if (sessionIDs.length === 0) usage("至少需要一个 --session <id>")
  if (!expectRaw) usage("必须给 --expect <providerID/modelID>")
  const expect = parseExpect(expectRaw)
  if (!expect) usage(`--expect 格式错（应 providerID/modelID）：${expectRaw}`)

  const resolved = dbPath ?? process.env.OPENCODE_DB ?? path.join(homedir(), ".local/share/opencode/opencode.db")

  let db: Database
  try {
    db = new Database(resolved, { readonly: true })
  } catch (e) {
    const report: CheckReport = {
      ok: false,
      exit: 3,
      expect,
      sessions: [],
      problems: [`DB 不可读（${resolved}）：${(e as Error).message}`],
    }
    process.stdout.write(JSON.stringify(report, null, 2) + "\n")
    process.stderr.write(`FAIL（不可观测）：DB 不可读：${resolved}\n`)
    return 3
  }

  let report: CheckReport
  try {
    report = checkSessions(db, sessionIDs, expect)
  } catch (e) {
    report = {
      ok: false,
      exit: 3,
      expect,
      sessions: [],
      problems: [`查询失败：${(e as Error).message}`],
    }
  } finally {
    db.close()
  }

  process.stdout.write(JSON.stringify(report, null, 2) + "\n")
  const lines: string[] = []
  for (const s of report.sessions) {
    lines.push(
      `会话 ${s.id}：${s.messages} 条 assistant 消息；模型分布 ${s.models.map((m) => `${m.providerID}/${m.id}${m.variant ? `#${m.variant}` : ""}×${m.count}`).join(", ") || "—"}`,
    )
    if (s.mismatchCount > s.mismatches.length) {
      lines.push(`  ✗ … 共 ${s.mismatchCount} 条 mismatch，仅列前 ${s.mismatches.length} 条`)
    }
    for (const mm of s.mismatches) {
      lines.push(`  ✗ ${mm.messageID}（seq ${mm.seq}）：${mm.reason}`)
    }
    for (const an of s.anomalies) {
      lines.push(`  ? ${an.messageID}（seq ${an.seq}）：${an.reason}`)
    }
    for (const sw of s.switches) {
      const from = sw.from ? `${sw.from.providerID}/${sw.from.id}` : "—"
      const to = sw.to ? `${sw.to.providerID}/${sw.to.id}` : "—"
      lines.push(`  ↪ 佐证（不参与判定）：seq ${sw.seq} 有 model-switched 记录 ${from} → ${to}`)
    }
  }
  for (const p of report.problems) lines.push(`  ! ${p}`)
  lines.push(
    report.exit === 0
      ? `PASS：全部会话的实际服务模型 == 期望 ${expect.providerID}/${expect.modelID}`
      : report.exit === 1
        ? `FAIL：存在实际服务模型 != 期望 ${expect.providerID}/${expect.modelID} 的消息`
        : `不可判（exit 3）：${report.problems.length} 项不可观测`,
  )
  process.stderr.write(lines.join("\n") + "\n")
  return report.exit
}

if (import.meta.main) {
  process.exit(main(process.argv.slice(2)))
}
