/**
 * plan-model-served-check —— **V11b 判据载体**的单测。
 *
 * 判据真源：`docs/adr/ADR-plan-synthesis-offload.md` 的 `## Verification` 的 V11b 行
 * （合成会话**全部** `type='assistant'` 消息的 `$.model.id` + `$.model.providerID` == 覆盖模型）。
 *
 * 覆盖面：解析 / 取模型 / 逐条比对 / 报告（分布 + 上限）/ **四值退出码**（含 CLI 端到端）/ DB 不可观测路径。
 * ⚠ **不依赖真实 `opencode.db`**：全部用**临时 SQLite**（`session_v2` + `session_message` 两张最小表）。
 */
import { describe, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import {
  MAX_LISTED,
  checkSessions,
  evaluateSession,
  extractModel,
  parseExpect,
  type AssistantMessage,
  type ExpectModel,
} from "../scripts/plan-model-served-check.ts"

const SCRIPT = path.join(import.meta.dir, "..", "scripts", "plan-model-served-check.ts")
const EXPECT: ExpectModel = { providerID: "minimax-cn", modelID: "MiniMax-M3.1-Flash", variant: null }

// ── fixture 工具 ─────────────────────────────────────────────────────────────

interface Row {
  id: string
  session_id: string
  type: string
  seq: number
  data: string
}

/** 建一个临时 SQLite（`session_v2` + `session_message` 两张最小表）；返回 db 路径 */
function makeDb(rows: Row[], sessions: string[] = rows.map((r) => r.session_id)): string {
  const dir = mkdtempSync(path.join(tmpdir(), "plan-model-served-"))
  const dbPath = path.join(dir, "test.db")
  const db = new Database(dbPath)
  db.run("CREATE TABLE session_v2 (id TEXT PRIMARY KEY)")
  db.run(
    "CREATE TABLE session_message (id TEXT, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, time_updated INTEGER, data TEXT)",
  )
  for (const s of new Set(sessions)) db.run("INSERT INTO session_v2 (id) VALUES (?)", [s])
  for (const r of rows) {
    db.run(
      "INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [r.id, r.session_id, r.type, r.seq, 1_700_000_000_000 + r.seq, 1_700_000_000_000 + r.seq, r.data],
    )
  }
  db.close()
  return dbPath
}

function assistant(id: string, providerID: string, modelID: string, seq = 1): Row {
  return {
    id,
    session_id: "ses_x",
    type: "assistant",
    seq,
    data: JSON.stringify({ time: { created: 1 }, agent: "build", model: { id: modelID, providerID } }),
  }
}

function msg(id: string, data: string, seq = 1): AssistantMessage {
  return { id, sessionID: "ses_x", seq, timeCreated: 1_700_000_000_000 + seq, data }
}

// ── 解析 ────────────────────────────────────────────────────────────────────

describe("§1 解析", () => {
  test("parseExpect：providerID/modelID（按第一个 / 切分）", () => {
    expect(parseExpect("minimax-cn/MiniMax-M3.1-Flash")).toEqual({
      providerID: "minimax-cn",
      modelID: "MiniMax-M3.1-Flash",
      variant: null,
    })
    // model 自身可含 /（provider 不含）⇒ 按第一个 / 切
    expect(parseExpect("commandcode/deepseek/deepseek-v4.1-flash")).toEqual({
      providerID: "commandcode",
      modelID: "deepseek/deepseek-v4.1-flash",
      variant: null,
    })
    // 配置串的 `model#variant` 形态 ⇒ 变体被剥出（⚠ 不参与判定）
    expect(parseExpect("opencode-go/kimi-k3.1-pro#high")).toEqual({
      providerID: "opencode-go",
      modelID: "kimi-k3.1-pro",
      variant: "high",
    })
  })

  test("parseExpect：格式错一律 null（⇒ 调用方 exit 2）", () => {
    expect(parseExpect("minimax-cn")).toBeNull()
    expect(parseExpect("/MiniMax")).toBeNull()
    expect(parseExpect("minimax-cn/")).toBeNull()
    expect(parseExpect("")).toBeNull()
  })

  test("extractModel：正常 / 缺字段 / 非法 JSON", () => {
    const ok = extractModel(JSON.stringify({ model: { id: "m", providerID: "p" } }))
    expect(ok.model).toEqual({ id: "m", providerID: "p", variant: null })
    expect(extractModel(JSON.stringify({ model: { id: "m", providerID: "p", variant: "high" } })).model).toEqual({
      id: "m",
      providerID: "p",
      variant: "high",
    })
    expect(ok.reason).toBeNull()
    expect(extractModel(JSON.stringify({ model: { id: "m" } })).model).toBeNull()
    expect(extractModel(JSON.stringify({})).model).toBeNull()
    expect(extractModel("not json").model).toBeNull()
    expect(extractModel("not json").reason).toContain("JSON")
  })
})

// ── 逐条比对 ────────────────────────────────────────────────────────────────

describe("§2 逐条比对", () => {
  test("全部一致 ⇒ 无 mismatch", () => {
    const r = evaluateSession(
      "ses_x",
      [
        msg("m1", JSON.stringify({ model: { id: EXPECT.modelID, providerID: EXPECT.providerID } })),
        msg("m2", JSON.stringify({ model: { id: EXPECT.modelID, providerID: EXPECT.providerID } }), 2),
      ],
      EXPECT,
    )
    expect(r.mismatchCount).toBe(0)
    expect(r.anomalyCount).toBe(0)
    expect(r.models).toEqual([{ providerID: EXPECT.providerID, id: EXPECT.modelID, variant: null, count: 2 }])
  })

  test("任一不同 ⇒ mismatch（provider 不同 / model 不同 都算）", () => {
    const r = evaluateSession(
      "ses_x",
      [
        msg("m1", JSON.stringify({ model: { id: EXPECT.modelID, providerID: EXPECT.providerID } })),
        msg("m2", JSON.stringify({ model: { id: "other", providerID: EXPECT.providerID } }), 2),
        msg("m3", JSON.stringify({ model: { id: EXPECT.modelID, providerID: "other" } }), 3),
      ],
      EXPECT,
    )
    expect(r.mismatchCount).toBe(2)
    expect(r.mismatches.map((m) => m.messageID)).toEqual(["m2", "m3"])
    expect(r.models.length).toBe(3)
  })

  test("形状变化 ⇒ anomaly（**不**当 mismatch，也**不**当全绿）", () => {
    const r = evaluateSession(
      "ses_x",
      [msg("m1", JSON.stringify({ model: { id: EXPECT.modelID, providerID: EXPECT.providerID } })), msg("m2", JSON.stringify({}), 2)],
      EXPECT,
    )
    expect(r.anomalyCount).toBe(1)
    expect(r.anomalies[0]!.reason).toContain("缺 model")
    expect(r.mismatchCount).toBe(0)
  })

  test("列出上限：总数完整、逐条最多 MAX_LISTED 条", () => {
    const many = Array.from({ length: MAX_LISTED + 5 }, (_, i) =>
      msg(`m${i}`, JSON.stringify({ model: { id: "other", providerID: "p" } }), i + 1),
    )
    const r = evaluateSession("ses_x", many, EXPECT)
    expect(r.mismatchCount).toBe(MAX_LISTED + 5)
    expect(r.mismatches.length).toBe(MAX_LISTED)
  })

  test("变体差异**不**算 mismatch（V11b 只比 id + providerID）", () => {
    const expectWithVariant: ExpectModel = {
      providerID: "opencode-go",
      modelID: "kimi-k3.1-pro",
      variant: "high",
    }
    const r = evaluateSession(
      "ses_x",
      [msg("m1", JSON.stringify({ model: { id: "kimi-k3.1-pro", providerID: "opencode-go", variant: "low" } }))],
      expectWithVariant,
    )
    expect(r.mismatchCount).toBe(0)
    // 变体差异只在**分布**里可见
    expect(r.models[0]!.variant).toBe("low")
  })
})

// ── 判据本体（临时 SQLite） ─────────────────────────────────────────────────

describe("§3 判据本体（临时 DB）", () => {
  test("全绿 ⇒ exit 0", () => {
    const dbPath = makeDb([assistant("m1", EXPECT.providerID, EXPECT.modelID)])
    const db = new Database(dbPath, { readonly: true })
    const report = checkSessions(db, ["ses_x"], EXPECT)
    db.close()
    expect(report.exit).toBe(0)
    expect(report.ok).toBe(true)
    expect(report.problems).toEqual([])
  })

  test("有 mismatch ⇒ exit 1", () => {
    const dbPath = makeDb([
      assistant("m1", EXPECT.providerID, EXPECT.modelID),
      assistant("m2", "commandcode", "deepseek/deepseek-v4.1-flash", 2),
    ])
    const db = new Database(dbPath, { readonly: true })
    const report = checkSessions(db, ["ses_x"], EXPECT)
    db.close()
    expect(report.exit).toBe(1)
    expect(report.ok).toBe(false)
    expect(report.problems).toEqual([])
    expect(report.sessions[0]!.mismatchCount).toBe(1)
  })

  test("会话不存在 ⇒ exit 3（无观测，**不**当全绿）", () => {
    const dbPath = makeDb([assistant("m1", EXPECT.providerID, EXPECT.modelID)], ["ses_other"])
    const db = new Database(dbPath, { readonly: true })
    const report = checkSessions(db, ["ses_missing"], EXPECT)
    db.close()
    expect(report.exit).toBe(3)
    expect(report.problems.join()).toContain("不存在")
  })

  test("0 条 assistant 消息 ⇒ exit 3（空会话 = 无观测）", () => {
    const dbPath = makeDb(
      [{ id: "u1", session_id: "ses_x", type: "user", seq: 1, data: "{}" }],
      ["ses_x"],
    )
    const db = new Database(dbPath, { readonly: true })
    const report = checkSessions(db, ["ses_x"], EXPECT)
    db.close()
    expect(report.exit).toBe(3)
    expect(report.problems.join()).toContain("0 条 assistant 消息")
  })

  test("某条消息缺 model 字段 ⇒ exit 3（形状变化）", () => {
    const dbPath = makeDb([
      assistant("m1", EXPECT.providerID, EXPECT.modelID),
      { id: "m2", session_id: "ses_x", type: "assistant", seq: 2, data: JSON.stringify({ agent: "build" }) },
    ])
    const db = new Database(dbPath, { readonly: true })
    const report = checkSessions(db, ["ses_x"], EXPECT)
    db.close()
    expect(report.exit).toBe(3)
    expect(report.problems.join()).toContain("形状变化")
  })

  test("mismatch 与形状变化并存 ⇒ **exit 1**（真 FAIL 不被降级成「不可判」）", () => {
    const dbPath = makeDb([
      assistant("m1", EXPECT.providerID, EXPECT.modelID),
      assistant("m2", "commandcode", "deepseek", 2), // 真 mismatch
      { id: "m3", session_id: "ses_x", type: "assistant", seq: 3, data: JSON.stringify({ agent: "build" }) }, // 形状变化
    ])
    const db = new Database(dbPath, { readonly: true })
    const report = checkSessions(db, ["ses_x"], EXPECT)
    db.close()
    expect(report.exit).toBe(1) // ← 不是 3
    expect(report.sessions[0]!.mismatchCount).toBe(1)
    expect(report.problems.length).toBeGreaterThan(0) // 形状变化仍如实登记
  })

  test("model-switched 记录 ⇒ 进佐证、**不**参与判定", () => {
    const dbPath = makeDb([
      assistant("m1", EXPECT.providerID, EXPECT.modelID),
      {
        id: "sw1",
        session_id: "ses_x",
        type: "model-switched",
        seq: 5,
        data: JSON.stringify({
          model: { id: EXPECT.modelID, providerID: EXPECT.providerID },
          previous: { id: "kimi-for-coding", providerID: "kimi-code" },
        }),
      },
    ])
    const db = new Database(dbPath, { readonly: true })
    const report = checkSessions(db, ["ses_x"], EXPECT)
    db.close()
    expect(report.exit).toBe(0) // 判定只看 assistant 消息 ⇒ 仍全绿
    expect(report.sessions[0]!.switches.length).toBe(1)
    expect(report.sessions[0]!.switches[0]!.from).toEqual({
      id: "kimi-for-coding",
      providerID: "kimi-code",
      variant: null,
    })
  })
})

// ── CLI 端到端（四值退出码） ────────────────────────────────────────────────

describe("§4 CLI 退出码", () => {
  function run(args: string[]) {
    const p = Bun.spawnSync(["bun", SCRIPT, ...args], { stdout: "pipe", stderr: "pipe" })
    return { code: p.exitCode, stdout: p.stdout.toString(), stderr: p.stderr.toString() }
  }

  test("用法错 ⇒ exit 2（缺 --session / 缺 --expect / --expect 格式错 / 未知参数）", () => {
    expect(run([]).code).toBe(2)
    expect(run(["--expect", "p/m"]).code).toBe(2)
    expect(run(["--session", "ses_x"]).code).toBe(2)
    expect(run(["--session", "ses_x", "--expect", "no-slash"]).code).toBe(2)
    expect(run(["--session", "ses_x", "--expect", "p/m", "--wat"]).code).toBe(2)
  })

  test("DB 不可读 ⇒ exit 3（**不**静默全绿）", () => {
    const r = run(["--session", "ses_x", "--expect", "p/m", "--db", "/nonexistent/dir/x.db"])
    expect(r.code).toBe(3)
    expect(r.stdout).toContain('"exit": 3')
  })

  test("stdout 是机读 JSON；exit 0 / 1 / 3 三条路径", () => {
    const dbPath = makeDb([
      assistant("m1", EXPECT.providerID, EXPECT.modelID),
      assistant("m2", "commandcode", "deepseek", 2),
    ])
    const ok = run(["--session", "ses_x", "--expect", `${EXPECT.providerID}/${EXPECT.modelID}`, "--db", dbPath])
    expect(ok.code).toBe(1)
    const parsed = JSON.parse(ok.stdout) as { exit: number; sessions: Array<{ mismatchCount: number }> }
    expect(parsed.exit).toBe(1)
    expect(parsed.sessions[0]!.mismatchCount).toBe(1)

    const bad = run(["--session", "ses_nope", "--expect", `${EXPECT.providerID}/${EXPECT.modelID}`, "--db", dbPath])
    expect(bad.code).toBe(3)
    expect(JSON.parse(bad.stdout).problems.length).toBeGreaterThan(0)
  })
})
