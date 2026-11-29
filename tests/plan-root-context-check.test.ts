/**
 * plan-root-context-check.ts —— V7 判据载体的单测
 *
 * 全部用**临时 SQLite**（不依赖真实 opencode.db）；只建脚本实际查询的两张表。
 */
import { afterAll, describe, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { mkdtempSync, rmSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { tmpdir } from "node:os"
import path from "node:path"
import {
  check,
  contentResultPattern,
  judge,
  parseToolCall,
  type Report,
} from "../scripts/plan-root-context-check.ts"

const dirs: string[] = []
const SCRIPT = path.resolve(import.meta.dir, "..", "scripts", "plan-root-context-check.ts")

afterAll(() => {
  for (const d of dirs) {
    try {
      rmSync(d, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
  }
})

// ── fixtures ──────────────────────────────────────────────────────────────────

function makeDb(opts: {
  session?: { id: string; title?: string; tokens_input: number; tokens_output?: number } | null
  parts?: Array<{ name: string; path?: string; input?: Record<string, unknown> } | string>
}): Database {
  const d = mkdtempSync(path.join(tmpdir(), "root-ctx-"))
  dirs.push(d)
  const db = new Database(path.join(d, "t.db"))
  db.run("CREATE TABLE session_v2 (id TEXT PRIMARY KEY, title TEXT, tokens_input INTEGER, tokens_output INTEGER)")
  db.run("CREATE TABLE session_part (session_id TEXT, type TEXT, data TEXT)")
  if (opts.session) {
    db.run("INSERT INTO session_v2 (id, title, tokens_input, tokens_output) VALUES (?, ?, ?, ?)", [
      opts.session.id,
      opts.session.title ?? null,
      opts.session.tokens_input,
      opts.session.tokens_output ?? 0,
    ])
  }
  for (const p of opts.parts ?? []) {
    const data =
      typeof p === "string"
        ? p
        : JSON.stringify({
            type: "tool",
            name: p.name,
            state: { status: "completed", input: p.input ?? { path: p.path } },
          })
    db.run("INSERT INTO session_part (session_id, type, data) VALUES (?, 'tool', ?)", [opts.session?.id ?? "ses_x", data])
  }
  return db
}

const base = { sessionID: "ses_root", startTokens: 100_000, maxIncrement: 60_000, contentPrefix: "n" }

function run(db: Database, over: Partial<typeof base> = {}): Report {
  return check(db, { ...base, ...over })
}

// ── 纯函数 ────────────────────────────────────────────────────────────────────

describe("contentResultPattern", () => {
  test("命中 n1..n10 的 RESULT", () => {
    const re = contentResultPattern("n")
    expect(re.test("nodes/n1/RESULT.md")).toBe(true)
    expect(re.test("nodes/n10/RESULT.md")).toBe(true)
    expect(re.test("./nodes/n7/RESULT.md")).toBe(true)
    expect(re.test("/abs/x/nodes/n2/RESULT.md")).toBe(true)
  })

  test("不命中 n0 / m1 / 非 RESULT 文件名", () => {
    const re = contentResultPattern("n")
    expect(re.test("nodes/n0/RESULT.md")).toBe(false)
    expect(re.test("nodes/m1/RESULT.md")).toBe(false)
    expect(re.test("nodes/n1/BRIEF.md")).toBe(false)
    expect(re.test("nodes/n1/RESULT.md.bak")).toBe(false)
    expect(re.test("nodes/n1/RESULT.md"))!==null // keep ts happy
  })

  test("prefix 可自定义，且正则元字符被转义", () => {
    expect(contentResultPattern("c").test("nodes/c3/RESULT.md")).toBe(true)
    expect(contentResultPattern("c").test("nodes/n3/RESULT.md")).toBe(false)
    expect(contentResultPattern("a.b").test("nodes/aXb1/RESULT.md")).toBe(false)
  })
})

describe("parseToolCall", () => {
  test("抽 name + state.input.path", () => {
    const c = parseToolCall(
      JSON.stringify({ type: "tool", name: "read", state: { input: { path: "nodes/n1/RESULT.md" } } }),
    )
    expect(c).toEqual({ name: "read", path: "nodes/n1/RESULT.md" })
  })

  test("坏 JSON / 非 tool / 无 path ⇒ null 或 path=null", () => {
    expect(parseToolCall("{not json")).toBeNull()
    expect(parseToolCall(JSON.stringify({ type: "text", text: "x" }))).toBeNull()
    expect(parseToolCall(JSON.stringify({ type: "tool", name: "glob" }))).toEqual({ name: "glob", path: null })
  })
})

describe("judge", () => {
  test("两项都过 ⇒ 空", () => {
    expect(judge(50_000, 60_000, [])).toEqual([])
  })
  test("增量超限 ⇒ 一条失败（含超出量）", () => {
    const f = judge(70_000, 60_000, [])
    expect(f.length).toBe(1)
    expect(f[0]).toContain("超 10000")
  })
  test("内容节点 read ⇒ 一条失败（列出前几个）", () => {
    const f = judge(10_000, 60_000, ["nodes/n1/RESULT.md", "nodes/n2/RESULT.md"])
    expect(f.length).toBe(1)
    expect(f[0]).toContain("2 次")
  })
  test("两项都失败 ⇒ 两条", () => {
    expect(judge(70_000, 60_000, ["nodes/n1/RESULT.md"]).length).toBe(2)
  })
})

// ── 端到端（临时 DB）─────────────────────────────────────────────────────────

describe("check（端到端）", () => {
  test("PASS：增量 50k 且只读 m1 / BRIEF", () => {
    const db = makeDb({
      session: { id: "ses_root", title: "v7 根", tokens_input: 150_000 },
      parts: [
        { name: "read", path: ".rddf/plan-topics/t/nodes/m1/RESULT.md" },
        { name: "read", path: ".rddf/plan-topics/t/nodes/n1/BRIEF.md" },
        { name: "read", path: ".rddf/plan-topics/t/TOPIC.md" },
      ],
    })
    const r = run(db)
    expect(r.exit).toBe(0)
    expect(r.ok).toBe(true)
    expect(r.increment).toBe(50_000)
    expect(r.contentReads).toEqual([])
    expect(r.otherReads.length).toBe(3)
  })

  test("FAIL：增量超限", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 180_000 },
      parts: [{ name: "read", path: "nodes/m1/RESULT.md" }],
    })
    const r = run(db)
    expect(r.exit).toBe(1)
    expect(r.ok).toBe(false)
    expect(r.problems.join(" ")).toContain("80000")
  })

  test("FAIL：读了内容节点 RESULT（多位数也命中）", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 120_000 },
      parts: [
        { name: "read", path: "nodes/n3/RESULT.md" },
        { name: "read", path: "nodes/n10/RESULT.md" },
      ],
    })
    const r = run(db)
    expect(r.exit).toBe(1)
    expect(r.contentReads).toEqual(["nodes/n3/RESULT.md", "nodes/n10/RESULT.md"])
  })

  test("非 read 通道（glob / grep / bash cat）只作佐证，不参与判定", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 110_000 },
      parts: [
        { name: "glob", path: "nodes/n2/RESULT.md" },
        { name: "grep", input: { path: "nodes/", pattern: "nodes/n4/RESULT.md" } },
        { name: "bash", input: { command: "cat nodes/n5/RESULT.md" } },
      ],
    })
    const r = run(db)
    expect(r.exit).toBe(0)
    // 三条都命中「佐证」（含 bash cat —— 这正是 oracle 指出的旁路）
    expect(r.probeHits.length).toBe(3)
    expect(r.contentReads).toEqual([])
  })

  test("m* 的 RESULT 不计入", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 110_000 },
      parts: [{ name: "read", path: "nodes/m1/RESULT.md" }],
    })
    expect(run(db).exit).toBe(0)
  })

  test("会话不存在 ⇒ exit 3", () => {
    const db = makeDb({ session: null })
    const r = run(db)
    expect(r.exit).toBe(3)
    expect(r.problems.join(" ")).toContain("会话不存在")
  })

  test("tokens_input = 0 ⇒ exit 3（无观测）", () => {
    const db = makeDb({ session: { id: "ses_root", tokens_input: 0 } })
    expect(run(db).exit).toBe(3)
  })

  test("start > tokens_input ⇒ exit 2（用法错）", () => {
    const db = makeDb({ session: { id: "ses_root", tokens_input: 120_000 } })
    const r = run(db, { startTokens: 200_000 })
    expect(r.exit).toBe(2)
  })

  test("B1：start === tokens_input ⇒ exit 2（拿当前值当起点 = 假绿方向）", () => {
    // 忘了在派发前记快照、事后直接拿当前值当起点 ⇒ 增量 0 ⇒ 若不拦会是 PASS
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 120_000 },
      parts: [{ name: "read", path: "nodes/m1/RESULT.md" }],
    })
    const r = run(db, { startTokens: 120_000 })
    expect(r.exit).toBe(2)
    expect(r.problems.join(" ")).toContain("严格小于")
  })

  test("坏 JSON part ⇒ 记 problem，但判定照常", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 110_000 },
      parts: ["{not json", JSON.stringify({ type: "tool", name: "read", state: { input: { path: "nodes/n1/RESULT.md" } } })],
    })
    const r = run(db)
    expect(r.exit).toBe(1) // 那条有效 read 命中
    expect(r.problems.join(" ")).toContain("无法解析")
  })

  test("零 tool part ⇒ exit 3（read 项无观测；空集为真 ≠ 已观测）", () => {
    const db = makeDb({ session: { id: "ses_root", tokens_input: 130_000 }, parts: [] })
    const r = run(db)
    expect(r.exit).toBe(3)
    expect(r.increment).toBe(30_000) // 增量仍算出，但 read 项无观测 ⇒ 不判 PASS
    expect(r.problems.join(" ")).toContain("无观测")
  })

  test("自定义 contentPrefix 生效", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 110_000 },
      parts: [{ name: "read", path: "nodes/c2/RESULT.md" }],
    })
    expect(run(db, { contentPrefix: "c" }).exit).toBe(1)
    expect(run(db).exit).toBe(0)
  })

  test("H1：查询期失败（表缺失）⇒ exit 3，不与判据 FAIL 撞码", () => {
    const d = mkdtempSync(path.join(tmpdir(), "root-ctx-h1-"))
    dirs.push(d)
    const dbPath = path.join(d, "t.db")
    const db = new Database(dbPath)
    // 只建 session_v2，**不建** session_part ⇒ 查询期抛错
    db.run("CREATE TABLE session_v2 (id TEXT PRIMARY KEY, title TEXT, tokens_input INTEGER, tokens_output INTEGER)")
    db.run("INSERT INTO session_v2 VALUES ('ses_root', 'x', 110000, 0)")
    db.close()
    const r = spawnSync("bun", [SCRIPT, "--session", "ses_root", "--start-tokens", "0", "--db", dbPath, "--json"], {
      encoding: "utf8",
    })
    expect(r.status).toBe(3)
    const report = JSON.parse(r.stdout) as Report
    expect(report.problems.join(" ")).toContain("查询失败")
  })

  test("M4：--max-increment 偏离 60,000 ⇒ deviations 非空（不改 exit）", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 110_000 },
      parts: [{ name: "read", path: "nodes/m1/RESULT.md" }],
    })
    const r = run(db, { maxIncrement: 999_999_999 })
    expect(r.exit).toBe(0) // 判据结果（按被覆盖的口径算）
    expect(r.deviations.length).toBe(1)
    expect(r.deviations[0]).toContain("不得作为 V7 证据")
    expect(r.evidenceValid).toBe(false) // 但证据无效（与 ok 正交）
  })
})
