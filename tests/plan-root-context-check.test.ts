/**
 * plan-root-context-check.ts —— V7 判据载体的单测
 *
 * 全部用**临时 SQLite**（不依赖真实 opencode.db）；只建脚本实际查询的三张表
 * （`session_v2` / `session_message` / `session_part`）。
 *
 * 判据口径（2026-11-30 用户裁决后）= **根上下文增长**（终点轮 assistant 的 `input + cache.read`
 * 减起点处的上下文大小）≤ 60,000；且根无 `nodes/n<k>/RESULT.md` 的 read。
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
  parseAssistantTurn,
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

interface TurnSpec {
  seq: number
  input?: number | null
  cacheRead?: number | null
  /** 该 assistant 消息**没有** `tokens` 段（无 token 观测） */
  noTokens?: boolean
}

function turnData(spec: TurnSpec): string {
  if (spec.noTokens === true) return JSON.stringify({ type: "assistant", content: [] })
  return JSON.stringify({
    type: "assistant",
    tokens: {
      input: spec.input ?? 0,
      output: 10,
      reasoning: 0,
      cache: { read: spec.cacheRead ?? 0, write: 0 },
    },
  })
}

function makeDb(opts: {
  session?: { id: string; title?: string; tokens_input: number; tokens_output?: number } | null
  /** assistant 消息（带 token 分解） */
  turns?: TurnSpec[]
  /** 其它类型的消息（`type` ≠ assistant；只用于「--end-seq 指向非 assistant」这类用例） */
  messages?: Array<{ seq: number; type: string }>
  parts?: Array<{ name: string; path?: string; input?: Record<string, unknown> } | string>
}): Database {
  const d = mkdtempSync(path.join(tmpdir(), "root-ctx-"))
  dirs.push(d)
  const db = new Database(path.join(d, "t.db"))
  db.run("CREATE TABLE session_v2 (id TEXT PRIMARY KEY, title TEXT, tokens_input INTEGER, tokens_output INTEGER)")
  db.run(
    "CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, time_updated INTEGER, data TEXT)",
  )
  db.run("CREATE TABLE session_part (session_id TEXT, type TEXT, data TEXT)")
  if (opts.session) {
    db.run("INSERT INTO session_v2 (id, title, tokens_input, tokens_output) VALUES (?, ?, ?, ?)", [
      opts.session.id,
      opts.session.title ?? null,
      opts.session.tokens_input,
      opts.session.tokens_output ?? 0,
    ])
  }
  for (const t of opts.turns ?? []) {
    db.run(
      "INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, 'assistant', ?, 0, 0, ?)",
      [`msg_${t.seq}`, opts.session?.id ?? "ses_x", t.seq, turnData(t)],
    )
  }
  for (const m of opts.messages ?? []) {
    db.run(
      "INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, 0, 0, '{}')",
      [`msg_${m.seq}`, opts.session?.id ?? "ses_x", m.type, m.seq],
    )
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

/** 起点 ctx = 100,000；终点 ctx = 150,000 ⇒ 增长 50,000（≤ 60,000 ⇒ PASS） */
const base: {
  sessionID: string
  startCtx: number
  startTokens: number | null
  endSeq: number | null
  replay: boolean
  maxIncrement: number
  contentPrefix: string
} = {
  sessionID: "ses_root",
  startCtx: 100_000,
  startTokens: null,
  endSeq: null,
  replay: false,
  maxIncrement: 60_000,
  contentPrefix: "n",
}

function run(db: Database, over: Partial<typeof base> = {}): Report {
  return check(db, { ...base, ...over })
}

/** 端点 ctx = 150,000 的一轮 assistant（配合 base.startCtx = 100,000 ⇒ 增长 50,000） */
const ONE_TURN: TurnSpec[] = [{ seq: 10, input: 0, cacheRead: 150_000 }]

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

describe("parseAssistantTurn", () => {
  test("上下文大小 = input + cache.read（input 单独不是上下文大小）", () => {
    const t = parseAssistantTurn(
      7,
      JSON.stringify({ type: "assistant", tokens: { input: 1_603, cache: { read: 97_152, write: 0 } } }),
    )
    expect(t).toEqual({ seq: 7, input: 1_603, cacheRead: 97_152, ctx: 98_755 })
  })

  test("无 `tokens` 段 ⇒ ctx = null（无 token 观测，不可作终点）", () => {
    const t = parseAssistantTurn(9, JSON.stringify({ type: "assistant", content: [] }))
    expect(t).toEqual({ seq: 9, input: null, cacheRead: null, ctx: null })
  })

  test("坏 JSON ⇒ null", () => {
    expect(parseAssistantTurn(3, "{not json")).toBeNull()
  })

  test("无 cache 段 ⇒ ctx = input；只有 cache.read ⇒ ctx = cache.read", () => {
    const a = parseAssistantTurn(1, JSON.stringify({ type: "assistant", tokens: { input: 500 } }))
    expect(a?.ctx).toBe(500)
    const b = parseAssistantTurn(2, JSON.stringify({ type: "assistant", tokens: { cache: { read: 900 } } }))
    expect(b?.ctx).toBe(900)
  })
})

describe("judge", () => {
  test("两项都过 ⇒ 空", () => {
    expect(judge(50_000, 60_000, [])).toEqual([])
  })
  test("增长超限 ⇒ 一条失败（含超出量）", () => {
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
  test("PASS：上下文增长 50k 且只读 m1 / BRIEF", () => {
    const db = makeDb({
      session: { id: "ses_root", title: "v7 根", tokens_input: 150_000 },
      turns: ONE_TURN,
      parts: [
        { name: "read", path: ".rddf/plan-topics/t/nodes/m1/RESULT.md" },
        { name: "read", path: ".rddf/plan-topics/t/nodes/n1/BRIEF.md" },
        { name: "read", path: ".rddf/plan-topics/t/TOPIC.md" },
      ],
    })
    const r = run(db)
    expect(r.exit).toBe(0)
    expect(r.ok).toBe(true)
    expect(r.ctxIncrement).toBe(50_000)
    expect(r.ctxStart).toBe(100_000)
    expect(r.ctxEnd).toBe(150_000)
    expect(r.contentReads).toEqual([])
    expect(r.otherReads.length).toBe(3)
  })

  test("FAIL：上下文增长超限", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 180_000 },
      turns: [{ seq: 10, input: 0, cacheRead: 180_000 }],
      parts: [{ name: "read", path: "nodes/m1/RESULT.md" }],
    })
    const r = run(db)
    expect(r.exit).toBe(1)
    expect(r.ok).toBe(false)
    expect(r.problems.join(" ")).toContain("80000")
    expect(r.problems.join(" ")).toContain("超 20000")
  })

  test("FAIL：读了内容节点 RESULT（多位数也命中）", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 120_000 },
      turns: ONE_TURN,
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
      turns: ONE_TURN,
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
      turns: ONE_TURN,
      parts: [{ name: "read", path: "nodes/m1/RESULT.md" }],
    })
    expect(run(db).exit).toBe(0)
  })

  test("会话不存在 ⇒ exit 3", () => {
    const db = makeDb({ session: null, turns: ONE_TURN })
    const r = run(db)
    expect(r.exit).toBe(3)
    expect(r.problems.join(" ")).toContain("会话不存在")
  })

  test("0 条 assistant 消息 ⇒ exit 3（上下文大小无观测）", () => {
    const db = makeDb({ session: { id: "ses_root", tokens_input: 150_000 }, turns: [] })
    const r = run(db)
    expect(r.exit).toBe(3)
    expect(r.problems.join(" ")).toContain("0 条 assistant 消息")
  })

  test("assistant 消息都无 token 观测 ⇒ exit 3（终点无观测）", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 150_000 },
      turns: [{ seq: 10, noTokens: true }],
    })
    const r = run(db)
    expect(r.exit).toBe(3)
    expect(r.problems.join(" ")).toContain("终点")
  })

  test("起点 ctx > 终点 ctx ⇒ exit 2（用法错）", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 120_000 },
      turns: ONE_TURN,
      parts: [{ name: "read", path: "nodes/m1/RESULT.md" }],
    })
    const r = run(db, { startCtx: 200_000 })
    expect(r.exit).toBe(2)
    expect(r.problems.join(" ")).toContain("严格小于")
  })

  test("起点 ctx === 终点 ctx ⇒ exit 2（拿终点值当起点 = 假绿方向）", () => {
    // 忘了在派发前记快照、事后直接拿**终点**的值当起点 ⇒ 增长 0 ⇒ 若不拦会是 PASS
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 120_000 },
      turns: ONE_TURN,
      parts: [{ name: "read", path: "nodes/m1/RESULT.md" }],
    })
    const r = run(db, { startCtx: 150_000 })
    expect(r.exit).toBe(2)
    expect(r.problems.join(" ")).toContain("严格小于")
  })

  test("坏 JSON part ⇒ 记 problem，但判定照常", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 110_000 },
      turns: ONE_TURN,
      parts: ["{not json", JSON.stringify({ type: "tool", name: "read", state: { input: { path: "nodes/n1/RESULT.md" } } })],
    })
    const r = run(db)
    expect(r.exit).toBe(1) // 那条有效 read 命中
    expect(r.problems.join(" ")).toContain("无法解析")
  })

  test("零 tool part ⇒ exit 3（read 项无观测；空集为真 ≠ 已观测）", () => {
    const db = makeDb({ session: { id: "ses_root", tokens_input: 130_000 }, turns: ONE_TURN, parts: [] })
    const r = run(db)
    expect(r.exit).toBe(3)
    expect(r.ctxIncrement).toBe(50_000) // 增长仍算出，但 read 项无观测 ⇒ 不判 PASS
    expect(r.problems.join(" ")).toContain("无观测")
  })

  test("自定义 contentPrefix 生效", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 110_000 },
      turns: ONE_TURN,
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
    // 只建 session_v2，**不建** session_message / session_part ⇒ 查询期抛错
    db.run("CREATE TABLE session_v2 (id TEXT PRIMARY KEY, title TEXT, tokens_input INTEGER, tokens_output INTEGER)")
    db.run("INSERT INTO session_v2 VALUES ('ses_root', 'x', 110000, 0)")
    db.close()
    const r = spawnSync("bun", [SCRIPT, "--session", "ses_root", "--start-ctx", "0", "--db", dbPath, "--json"], {
      encoding: "utf8",
    })
    expect(r.status).toBe(3)
    const report = JSON.parse(r.stdout) as Report
    expect(report.problems.join(" ")).toContain("查询失败")
  })

  test("M4：--max-increment 偏离 60,000 ⇒ deviations 非空（不改 exit）", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 110_000 },
      turns: ONE_TURN,
      parts: [{ name: "read", path: "nodes/m1/RESULT.md" }],
    })
    const r = run(db, { maxIncrement: 999_999_999 })
    expect(r.exit).toBe(0) // 判据结果（按被覆盖的口径算）
    expect(r.deviations.length).toBe(1)
    expect(r.deviations[0]).toContain("不得作为 V7 证据")
    expect(r.evidenceValid).toBe(false) // 但证据无效（与 ok 正交）
  })

  // ── 新口径专用（2026-11-30）──────────────────────────────────────────────

  test("cache-miss 轮（整上下文重发）不计入上下文增长", () => {
    // 复刻实测现场：根空闲 13.5 分钟等 worker ⇒ 供应商 prompt cache 过期
    // ⇒ 下一轮**整个上下文被重发**（input=143,205 / cache.read=187）
    // ⇒ 而真实上下文大小几乎不变（142,298 → 143,392 → 144,214）
    const db = makeDb({
      session: { id: "ses_root", title: "v7 根", tokens_input: 300_000 },
      turns: [
        { seq: 10, input: 445, cacheRead: 141_853 }, // ctx = 142,298
        { seq: 20, input: 143_205, cacheRead: 187 }, // cache-miss 轮：ctx = 143,392（重发，非新增）
        { seq: 30, input: 823, cacheRead: 143_391 }, // 缓存重建：ctx = 144,214
      ],
      parts: [{ name: "read", path: "nodes/m1/RESULT.md" }],
    })
    const r = run(db, { startCtx: 142_298 })
    expect(r.exit).toBe(0)
    expect(r.ctxEnd).toBe(144_214)
    // ⚠ 关键：143,205 的重发**不计入**增长（否则旧口径会系统性误判 FAIL）
    expect(r.ctxIncrement).toBe(1_916)
    expect(r.ctxIncrement!).toBeLessThan(2_000)
  })

  test("--end-seq 钉住末轮 ⇒ 可复算且证据有效", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 320_634 },
      turns: [
        { seq: 484, input: 5_305, cacheRead: 123_964 }, // ctx = 129,269（起点）
        { seq: 912, input: 8_457, cacheRead: 177_360 }, // ctx = 185,817（末轮）
      ],
      parts: [{ name: "read", path: "nodes/m1/RESULT.md" }],
    })
    const r = run(db, { startCtx: 129_269, endSeq: 912 })
    expect(r.exit).toBe(0)
    expect(r.endSeq).toBe(912)
    expect(r.latestObservedSeq).toBe(912)
    expect(r.ctxEnd).toBe(185_817)
    expect(r.ctxIncrement).toBe(56_548)
    expect(r.endTokens).toEqual({ input: 8_457, cacheRead: 177_360 })
    expect(r.deviations).toEqual([])
    expect(r.evidenceValid).toBe(true)
    expect(r.replay).toBe(false)
  })

  test("--end-seq 钉早（后面还有带 token 的末轮）⇒ deviation + 证据无效（防把增量做小）", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 320_634 },
      turns: [
        { seq: 484, input: 5_305, cacheRead: 123_964 }, // ctx = 129,269（起点）
        { seq: 912, input: 8_457, cacheRead: 177_360 }, // ctx = 185,817（被钉住的早端点）
        { seq: 1000, input: 9_000, cacheRead: 200_000 }, // ctx = 209,000（真实末轮）
      ],
      parts: [{ name: "read", path: "nodes/m1/RESULT.md" }],
    })
    // 默认终点 = 末轮带 token 观测的 assistant
    expect(run(db, { startCtx: 129_269 }).ctxEnd).toBe(209_000)
    // 钉住 seq=912 ⇒ 判据按 56,548 算（仍是 0），但**证据无效**且 deviation 点名末轮
    const r = run(db, { startCtx: 129_269, endSeq: 912 })
    expect(r.exit).toBe(0)
    expect(r.endSeq).toBe(912)
    expect(r.latestObservedSeq).toBe(1000)
    expect(r.ctxIncrement).toBe(56_548)
    expect(r.deviations.length).toBe(1)
    expect(r.deviations[0]).toContain("不是末轮")
    expect(r.deviations[0]).toContain("seq 1000")
    expect(r.deviations[0]).toContain("--replay")
    expect(r.evidenceValid).toBe(false)
  })

  test("--replay 显式回放：允许钉早，报告 replay=true 且证据有效", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 320_634 },
      turns: [
        { seq: 484, input: 5_305, cacheRead: 123_964 },
        { seq: 912, input: 8_457, cacheRead: 177_360 },
        { seq: 1000, input: 9_000, cacheRead: 200_000 },
      ],
      parts: [{ name: "read", path: "nodes/m1/RESULT.md" }],
    })
    const r = run(db, { startCtx: 129_269, endSeq: 912, replay: true })
    expect(r.exit).toBe(0)
    expect(r.replay).toBe(true)
    expect(r.latestObservedSeq).toBe(1000)
    expect(r.ctxIncrement).toBe(56_548)
    expect(r.deviations).toEqual([])
    expect(r.evidenceValid).toBe(true)
  })

  test("默认终点（不钉）⇒ replay=false、无 deviation", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 320_634 },
      turns: [
        { seq: 484, input: 5_305, cacheRead: 123_964 },
        { seq: 912, input: 8_457, cacheRead: 177_360 },
        { seq: 1000, input: 9_000, cacheRead: 200_000 },
      ],
      parts: [{ name: "read", path: "nodes/m1/RESULT.md" }],
    })
    const r = run(db, { startCtx: 129_269 })
    expect(r.endSeq).toBe(1000)
    expect(r.latestObservedSeq).toBe(1000)
    expect(r.replay).toBe(false)
    expect(r.deviations).toEqual([])
    expect(r.evidenceValid).toBe(true)
  })

  test("--end-seq 指向不存在的 seq ⇒ exit 3（终点无观测）", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 150_000 },
      turns: ONE_TURN,
      parts: [{ name: "read", path: "nodes/m1/RESULT.md" }],
    })
    const r = run(db, { endSeq: 999 })
    expect(r.exit).toBe(3)
    expect(r.problems.join(" ")).toContain("没有这条消息")
  })

  test("--end-seq 指向非 assistant 消息 ⇒ exit 3", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 150_000 },
      turns: ONE_TURN,
      messages: [{ seq: 20, type: "user" }],
      parts: [{ name: "read", path: "nodes/m1/RESULT.md" }],
    })
    const r = run(db, { endSeq: 20 })
    expect(r.exit).toBe(3)
    expect(r.problems.join(" ")).toContain("不是 assistant")
  })

  test("legacy --start-tokens 只填观测字段、不参与判定，并记入 deviations", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 320_634 },
      turns: ONE_TURN,
      parts: [{ name: "read", path: "nodes/m1/RESULT.md" }],
    })
    const r = run(db, { startTokens: 124_386 })
    expect(r.exit).toBe(0)
    // 判定量仍 = 上下文增长（与 legacy 无关）
    expect(r.ctxIncrement).toBe(50_000)
    // legacy 观测值 = tokens_input 增量
    expect(r.tokensInputIncrement).toBe(320_634 - 124_386)
    // 但它进了 deviations ⇒ 证据无效
    expect(r.deviations.length).toBe(1)
    expect(r.deviations[0]).toContain("不参与判定")
    expect(r.evidenceValid).toBe(false)
  })

  test("未给 --start-tokens ⇒ tokensInputIncrement = null（口径1 不可得）", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 320_634 },
      turns: ONE_TURN,
      parts: [{ name: "read", path: "nodes/m1/RESULT.md" }],
    })
    const r = run(db)
    expect(r.exit).toBe(0)
    expect(r.tokensInputIncrement).toBeNull()
    expect(r.deviations).toEqual([])
    expect(r.evidenceValid).toBe(true)
  })
})

// ── CLI（端到端，含退出码）───────────────────────────────────────────────────

describe("CLI", () => {
  test("只给 --start-tokens（不给 --start-ctx）⇒ exit 2（用法错）", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 150_000 },
      turns: ONE_TURN,
      parts: [{ name: "read", path: "nodes/m1/RESULT.md" }],
    })
    const r = spawnSync("bun", [SCRIPT, "--session", "ses_root", "--start-tokens", "100000", "--db", db.filename, "--json"], {
      encoding: "utf8",
    })
    expect(r.status).toBe(2)
    expect(r.stderr).toContain("--start-ctx")
  })

  test("--start-ctx + --end-seq（末轮）⇒ exit 0 且 JSON 含判定量", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 320_634 },
      turns: [
        { seq: 484, input: 5_305, cacheRead: 123_964 },
        { seq: 912, input: 8_457, cacheRead: 177_360 },
      ],
      parts: [{ name: "read", path: "nodes/m1/RESULT.md" }],
    })
    const r = spawnSync(
      "bun",
      [SCRIPT, "--session", "ses_root", "--start-ctx", "129269", "--end-seq", "912", "--db", db.filename, "--json"],
      { encoding: "utf8" },
    )
    expect(r.status).toBe(0)
    const report = JSON.parse(r.stdout) as Report
    expect(report.ctxIncrement).toBe(56_548)
    expect(report.ctxStart).toBe(129_269)
    expect(report.ctxEnd).toBe(185_817)
    expect(report.endSeq).toBe(912)
    expect(report.latestObservedSeq).toBe(912)
    expect(report.startCtx).toBe(129_269)
    expect(report.contentReads).toEqual([])
    expect(report.evidenceValid).toBe(true)
    expect(report.replay).toBe(false)
    expect(report.problems).toEqual([])
  })

  test("--end-seq 钉早但不给 --replay ⇒ exit 0 但 evidenceValid=false，stderr 点名 --replay", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 320_634 },
      turns: [
        { seq: 484, input: 5_305, cacheRead: 123_964 },
        { seq: 912, input: 8_457, cacheRead: 177_360 },
        { seq: 1000, input: 9_000, cacheRead: 200_000 },
      ],
      parts: [{ name: "read", path: "nodes/m1/RESULT.md" }],
    })
    const r = spawnSync(
      "bun",
      [SCRIPT, "--session", "ses_root", "--start-ctx", "129269", "--end-seq", "912", "--db", db.filename, "--json"],
      { encoding: "utf8" },
    )
    expect(r.status).toBe(0)
    const report = JSON.parse(r.stdout) as Report
    expect(report.latestObservedSeq).toBe(1000)
    expect(report.evidenceValid).toBe(false)
    expect(report.replay).toBe(false)
    expect(report.deviations.join(" ")).toContain("不是末轮")
    expect(r.stderr).toContain("--replay")
  })

  test("--replay 但没给 --end-seq ⇒ exit 2（拒绝静默 no-op）", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 150_000 },
      turns: ONE_TURN,
      parts: [{ name: "read", path: "nodes/m1/RESULT.md" }],
    })
    const r = spawnSync(
      "bun",
      [SCRIPT, "--session", "ses_root", "--start-ctx", "100000", "--replay", "--db", db.filename, "--json"],
      { encoding: "utf8" },
    )
    expect(r.status).toBe(2)
    expect(r.stderr).toContain("--end-seq")
  })

  test("--replay ⇒ 允许钉早，JSON replay=true 且证据有效", () => {
    const db = makeDb({
      session: { id: "ses_root", tokens_input: 320_634 },
      turns: [
        { seq: 484, input: 5_305, cacheRead: 123_964 },
        { seq: 912, input: 8_457, cacheRead: 177_360 },
        { seq: 1000, input: 9_000, cacheRead: 200_000 },
      ],
      parts: [{ name: "read", path: "nodes/m1/RESULT.md" }],
    })
    const r = spawnSync(
      "bun",
      [SCRIPT, "--session", "ses_root", "--start-ctx", "129269", "--end-seq", "912", "--replay", "--db", db.filename, "--json"],
      { encoding: "utf8" },
    )
    expect(r.status).toBe(0)
    const report = JSON.parse(r.stdout) as Report
    expect(report.replay).toBe(true)
    expect(report.latestObservedSeq).toBe(1000)
    expect(report.ctxIncrement).toBe(56_548)
    expect(report.deviations).toEqual([])
    expect(report.evidenceValid).toBe(true)
  })
})
