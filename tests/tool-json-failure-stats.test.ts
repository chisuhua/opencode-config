/**
 * tool-json-failure-stats —— 只读统计脚本的层 1 冒烟测试。
 *
 * 用一个**临时构造的会话库**跑 CLI，断言：
 *   - `--json` 的计数口径（calls / input-json / empty-args / byModel / byAgent）
 *   - **双布局**：宿主 2026-11-25 起把 tool part 写进 `session_part`（**主源**），
 *     之前内嵌在 `session_message.data.content`（**兼容源**）⇒ 迁移窗口两者并存时**只计一次**。
 *   - 参数校验（`--days` 非正整数 ⇒ exit 2）
 *
 * ⚠ 不读真实会话库（`~/.local/share/opencode/opencode.db` 是用户数据）。
 */
import { describe, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

const SCRIPT = path.join(import.meta.dir, "..", "scripts", "tool-json-failure-stats.ts")

type Row = { at: number; agent: string; provider: string; model: string; parts: unknown[] }

/**
 * 建临时库。
 * @param legacyOnly 只写**旧内嵌布局**（不写 `session_part`）⇒ 验兼容路径确实读得到。
 * @param embed 是否把 part **内嵌**进 `session_message.data.content`（默认 true；
 *   样本 > 500 个 part 时自动关闭内嵌以省写入耗时 —— judge 大样本用例走这条路，
 *   两种布局并存时的**去重**由独立小样本用例覆盖）。
 * @param splitIds 让两种布局的 call id **取不同值**（内嵌 = `emb_…` / `session_part` = `call_…`）
 *   ⇒ 用来钉死「去重按 call id，而不是按消息 / 序号」——若脚本改成按别的东西去重，这条会红。
 */
function makeDb(
  rows: Row[],
  opts?: { legacyOnly?: boolean; embed?: boolean; splitIds?: boolean },
): { dir: string; file: string } {
  const dir = mkdtempSync(path.join(tmpdir(), "tjfs-"))
  const file = path.join(dir, "opencode.db")
  const db = new Database(file, { create: true })
  db.run(
    `CREATE TABLE session_message (
       id text PRIMARY KEY, session_id text NOT NULL, type text NOT NULL, seq integer NOT NULL,
       time_created integer NOT NULL, time_updated integer NOT NULL, data text NOT NULL)`,
  )
  db.run(
    `CREATE TABLE session_part (
       message_id text NOT NULL, session_id text NOT NULL, ordinal integer NOT NULL, type text NOT NULL,
       call_id text, time_created integer NOT NULL, time_updated integer NOT NULL, data text NOT NULL)`,
  )
  // ⚠ 脚本的取数走 `INDEXED BY session_part_session_message_idx` ⇒ fixture 必须带**同名同列序**索引
  db.run(
    `CREATE INDEX session_part_session_message_idx ON session_part (session_id, message_id, ordinal)`,
  )
  const embed = opts?.embed !== false && rows.reduce((n, r) => n + r.parts.length, 0) <= 500
  // ⚠ 大样本（judge 用例 5,000+ part）⇒ 单事务写入，否则逐行 insert 会超时
  const write = db.transaction(() => {
    rows.forEach((r, i) => {
      const msgId = `msg_${i}`
      const sid = "ses_test"
      // ⚠ 两种布局默认带**同一个 call id** ⇒ 脚本按 `session_id:call_id` 去重 ⇒ 只计一次
      //   （真实数据里两者确实相等：宿主把 tool part 的 `id` 字段写成 `call_…`）；
      //   `splitIds` 让**内嵌**侧用 `emb_…`、`session_part` 侧用 `call_…` ⇒ 钉死「去重按 call id 本身」
      const parts = r.parts.map((p, ord) => ({
        ...(p as object),
        id: opts?.splitIds ? `emb_${i}_${ord}` : `call_${i}_${ord}`,
      }))
      const partRows = r.parts.map((p, ord) => ({
        ...(p as object),
        id: `call_${i}_${ord}`,
      }))
      db.run(
        "INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?,?,?,?,?,?,?)",
        [
          msgId,
          sid,
          "assistant",
          i,
          r.at,
          r.at,
          JSON.stringify({
            agent: r.agent,
            model: { providerID: r.provider, id: r.model },
            content: embed ? parts : [],
          }),
        ],
      )
      if (opts?.legacyOnly) return
      partRows.forEach((p, ord) => {
        db.run(
          "INSERT INTO session_part (message_id, session_id, ordinal, type, call_id, time_created, time_updated, data) VALUES (?,?,?,?,?,?,?,?)",
          [msgId, sid, ord, "tool", (p as { id: string }).id, r.at, r.at, JSON.stringify(p)],
        )
      })
    })
  })
  write()
  db.close()
  return { dir, file }
}

const okTool = (name: string) => ({ type: "tool", name, state: { status: "completed" } })
const badTool = (name: string) => ({
  type: "tool",
  name,
  state: { status: "error", error: { type: "tool.input-json", message: "The tool input could not be parsed as JSON" } },
})
/** **空参数载荷**（2026-12-03 现场形态）：`state.input` 是空对象 ⇒ 工具带着空参数被执行。 */
const emptyArgsTool = (name: string) => ({
  type: "tool",
  name,
  state: { status: "error", input: {}, error: { type: "unknown", message: "commit-gate: 取不到 shell 命令 ⇒ 拒绝（fail-closed）" } },
})

function run(args: string[]): { code: number; stdout: string; stderr: string } {
  const p = Bun.spawnSync(["bun", SCRIPT, ...args], { stdout: "pipe", stderr: "pipe" })
  return { code: p.exitCode ?? -1, stdout: p.stdout.toString(), stderr: p.stderr.toString() }
}

describe("tool-json-failure-stats：计数口径与参数校验", () => {
  test("--json 输出按天/按模型/按 agent 的 calls 与 input-json 计数", () => {
    const now = Date.now() - 1_000
    const { dir, file } = makeDb([
      { at: now, agent: "build", provider: "minimax-cn", model: "MiniMax-M3.1-Flash", parts: [okTool("shell"), badTool("edit")] },
      { at: now, agent: "build", provider: "minimax-cn", model: "MiniMax-M3.1-Flash", parts: [okTool("read")] },
      { at: now, agent: "explore", provider: "opencode-go", model: "deepseek-v4.1-flash", parts: [okTool("grep")] },
    ])
    try {
      const r = run(["--db", file, "--json"])
      expect(r.code).toBe(0)
      const out = JSON.parse(r.stdout)
      expect(out.total.calls).toBe(4)
      expect(out.total.json).toBe(1)
      expect(out.rate).toBeCloseTo(0.25, 6)
      expect(out.byModel["minimax-cn/MiniMax-M3.1-Flash"].calls).toBe(3)
      expect(out.byModel["minimax-cn/MiniMax-M3.1-Flash"].json).toBe(1)
      expect(out.byModel["opencode-go/deepseek-v4.1-flash"].json).toBe(0)
      expect(out.byAgent.build.calls).toBe(3)
      expect(out.byAgent.build.json).toBe(1)
      expect(out.byAgent.explore.calls).toBe(1)
      // 失败明细带 tool 名与 error 类型
      expect(out.failures[0].tool).toBe("edit")
      expect(out.failures[0].error).toBe("tool.input-json")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("--days 非正整数 ⇒ exit 2 + 可读错误（不静默按默认值跑）", () => {
    const r = run(["--days", "abc"])
    expect(r.code).toBe(2)
    expect(r.stderr).toContain("--days")
  })

  test("--since 非法日期 ⇒ exit 2", () => {
    const r = run(["--since", "not-a-date"])
    expect(r.code).toBe(2)
    expect(r.stderr).toContain("--since")
  })

  test("库不存在 ⇒ exit 2（不抛栈）", () => {
    const r = run(["--db", "/nonexistent/opencode.db"])
    expect(r.code).toBe(2)
    expect(r.stderr).toContain("会话库不存在")
  })
})

// ── --judge：A/B 判据（`docs/CHANGELOG.md` v2.60 / review §2）─────────────────
/** 本地时区「daysAgo 天前的正午」——避开日界与夏令时。 */
function atNoon(daysAgo: number): number {
  const d = new Date()
  d.setHours(12, 0, 0, 0)
  d.setDate(d.getDate() - daysAgo)
  return d.getTime()
}
const N = 1_700
const OK_MODEL = "minimax-cn-openai/MiniMax-M3.1-Flash"
const manyOk = (n: number) => Array.from({ length: n }, () => okTool("shell"))
const manyBad = (n: number) => Array.from({ length: n }, () => badTool("edit"))
const day = (daysAgo: number, agent: string, calls: number, bad = 0): Row => ({
  at: atNoon(daysAgo),
  agent,
  provider: "minimax-cn-openai",
  model: "MiniMax-M3.1-Flash",
  parts: [...manyOk(Math.max(0, calls - bad)), ...manyBad(bad)],
})

describe("tool-json-failure-stats：--judge 判据", () => {
  test("缺 --model ⇒ exit 2（判据只对单一路径的桶成立）", () => {
    const r = run(["--judge"])
    expect(r.code).toBe(2)
    expect(r.stderr).toContain("--model")
  })

  test("PASS：3 个活跃日 × 1,700 calls、总率 0.06% ⇒ exit 0，四条判据全 PASS", () => {
    const { dir, file } = makeDb([day(0, "build", N, 1), day(1, "build", N, 1), day(2, "build", N, 1)])
    try {
      const r = run(["--db", file, "--judge", "--model", OK_MODEL, "--agent", "build", "--days", "5", "--json"])
      expect(r.code).toBe(0)
      const out = JSON.parse(r.stdout)
      expect(out.verdict).toBe("pass")
      expect(out.early).toBe(false)
      expect(out.model).toBe(OK_MODEL)
      expect(out.agent).toBe("build")
      expect(out.total.calls).toBe(3 * N)
      expect(out.criteria.map((x: { id: string; ok: boolean }) => [x.id, x.ok])).toEqual([
        ["C1", true],
        ["C2", true],
        ["C3", true],
        ["C4", false],
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("C4 提前通过：单日 5,000 calls 0 失败 ⇒ PASS（C1 不足 3 活跃日）", () => {
    const { dir, file } = makeDb([day(0, "build", 5_000)])
    try {
      const r = run(["--db", file, "--judge", "--model", OK_MODEL, "--agent", "build", "--days", "5", "--json"])
      expect(r.code).toBe(0)
      const out = JSON.parse(r.stdout)
      expect(out.verdict).toBe("pass")
      expect(out.early).toBe(true)
      expect(out.criteria.find((x: { id: string }) => x.id === "C1").ok).toBe(false)
      expect(out.criteria.find((x: { id: string }) => x.id === "C4").ok).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("C2 单日熔断：总率达标但某活跃日 0.6% ⇒ exit 1（C2 FAIL、C3 PASS）", () => {
    const { dir, file } = makeDb([
      day(0, "build", 1_000, 6), // 0.6% > 0.5%
      day(1, "build", 1_000),
      day(2, "build", 1_000),
      day(3, "build", 2_000),
    ])
    try {
      const r = run(["--db", file, "--judge", "--model", OK_MODEL, "--agent", "build", "--days", "5", "--json"])
      expect(r.code).toBe(1)
      const out = JSON.parse(r.stdout)
      expect(out.verdict).toBe("fail")
      const c = (id: string) => out.criteria.find((x: { id: string }) => x.id === id)
      expect(c("C1").ok).toBe(true)
      expect(c("C2").ok).toBe(false)
      expect(c("C3").ok).toBe(true)
      expect(c("C2").detail).toContain("单日熔断")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("只判 --model 桶：别的 provider 的失败不计入", () => {
    const { dir, file } = makeDb([
      day(0, "build", N),
      day(1, "build", N),
      day(2, "build", N),
      { at: atNoon(0), agent: "build", provider: "minimax-cn", model: "MiniMax-M3.1-Flash", parts: [...manyOk(900), ...manyBad(100)] },
    ])
    try {
      const r = run(["--db", file, "--judge", "--model", OK_MODEL, "--agent", "build", "--days", "5", "--json"])
      expect(r.code).toBe(0)
      const out = JSON.parse(r.stdout)
      expect(out.total.calls).toBe(3 * N)
      expect(out.total.json).toBe(0)
      expect(out.byDay[Object.keys(out.byDay)[0]].calls).toBeLessThanOrEqual(N)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("--agent 收窄：同一模型下 other agent 的失败不计入", () => {
    const { dir, file } = makeDb([
      day(0, "build", N),
      day(1, "build", N),
      day(2, "build", N),
      { at: atNoon(0), agent: "plan", provider: "minimax-cn-openai", model: "MiniMax-M3.1-Flash", parts: [...manyOk(400), ...manyBad(20)] },
    ])
    try {
      const r = run(["--db", file, "--judge", "--model", OK_MODEL, "--agent", "build", "--days", "5", "--json"])
      expect(r.code).toBe(0)
      expect(JSON.parse(r.stdout).total.json).toBe(0)
      // 不加 --agent 时这些失败会进来 ⇒ 判据变红，证明收窄确实生效
      const all = run(["--db", file, "--judge", "--model", OK_MODEL, "--days", "5", "--json"])
      expect(all.code).toBe(1)
      expect(JSON.parse(all.stdout).total.json).toBe(20)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("样本不足：0 失败但 n < 5,000 ⇒ exit 1（低样本 0 失败不算通过证据）", () => {
    const { dir, file } = makeDb([day(0, "build", 100)])
    try {
      const r = run(["--db", file, "--judge", "--model", OK_MODEL, "--agent", "build", "--days", "5", "--json"])
      expect(r.code).toBe(1)
      expect(JSON.parse(r.stdout).criteria.find((x: { id: string }) => x.id === "C4").ok).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("零样本：该 model 在窗口内没有任何调用 ⇒ exit 1（不静默判过）", () => {
    const { dir, file } = makeDb([day(0, "build", 100)])
    try {
      const r = run(["--db", file, "--judge", "--model", "no-such-provider/no-such-model", "--days", "5", "--json"])
      expect(r.code).toBe(1)
      const out = JSON.parse(r.stdout)
      expect(out.total.calls).toBe(0)
      expect(out.verdict).toBe("fail")
      const c3 = out.criteria.find((x: { id: string }) => x.id === "C3")
      expect(c3.ok).toBe(false)
      expect(c3.detail).toContain("0 calls")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("非 judge 模式下 --model 也收窄（byModel 只剩被选中的模型）", () => {
    const { dir, file } = makeDb([
      { at: atNoon(0), agent: "build", provider: "minimax-cn-openai", model: "MiniMax-M3.1-Flash", parts: [okTool("shell")] },
      { at: atNoon(0), agent: "build", provider: "minimax-cn", model: "MiniMax-M3.1-Flash", parts: [okTool("shell"), okTool("read")] },
    ])
    try {
      const r = run(["--db", file, "--json", "--model", OK_MODEL])
      expect(r.code).toBe(0)
      const out = JSON.parse(r.stdout)
      expect(Object.keys(out.byModel)).toEqual([OK_MODEL])
      expect(out.total.calls).toBe(1)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

// ── 空参数载荷（`state.input` = `{}`）与双布局去重（2026-12-03 现场形态）──────
describe("tool-json-failure-stats：空参数口径 + 双布局去重", () => {
  test("empty-args 单独计数（不混入 input-json），按天/按模型/按 agent 都可见", () => {
    const { dir, file } = makeDb([
      {
        at: atNoon(0),
        agent: "build",
        provider: "alibaba-cn",
        model: "qwen3.7-flash",
        parts: [okTool("shell"), emptyArgsTool("write"), emptyArgsTool("shell")],
      },
    ])
    try {
      const r = run(["--db", file, "--json"])
      expect(r.code).toBe(0)
      const out = JSON.parse(r.stdout)
      expect(out.total.calls).toBe(3)
      expect(out.total.empty).toBe(2)
      expect(out.total.json).toBe(0)
      expect(out.byModel["alibaba-cn/qwen3.7-flash"].empty).toBe(2)
      expect(out.byAgent.build.empty).toBe(2)
      // 空参数也进失败明细（error 标签 = empty-args）
      expect(out.failures.map((f: { error: string }) => f.error)).toContain("empty-args")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("两种布局并存 ⇒ 按 call_id 去重，**只计一次**", () => {
    const { dir, file } = makeDb([
      { at: atNoon(0), agent: "build", provider: "minimax-cn", model: "MiniMax-M3.1-Flash", parts: [okTool("shell"), badTool("edit")] },
    ])
    try {
      const r = run(["--db", file, "--json"])
      expect(r.code).toBe(0)
      const out = JSON.parse(r.stdout)
      // 2 个 part（消息内嵌 + session_part 各一份）⇒ 去重后仍为 2
      expect(out.total.calls).toBe(2)
      expect(out.total.json).toBe(1)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("去重按 call id 本身：两种布局的 call id 不同 ⇒ **不得**合并（钉死去重键）", () => {
    // 判别力：若脚本改成按「消息 / 序号 / 工具名」之类去重，本例会红（合并成 1 而不是 2）
    const { dir, file } = makeDb(
      [{ at: atNoon(0), agent: "build", provider: "minimax-cn", model: "MiniMax-M3.1-Flash", parts: [okTool("shell")] }],
      { splitIds: true },
    )
    try {
      const r = run(["--db", file, "--json"])
      expect(r.code).toBe(0)
      const out = JSON.parse(r.stdout)
      expect(out.total.calls).toBe(2)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("只有旧内嵌布局（无 session_part 行）⇒ 兼容路径仍读得到", () => {
    const { dir, file } = makeDb(
      [
        { at: atNoon(0), agent: "build", provider: "minimax-cn", model: "MiniMax-M3.1-Flash", parts: [okTool("shell"), emptyArgsTool("write")] },
      ],
      { legacyOnly: true },
    )
    try {
      const r = run(["--db", file, "--json"])
      expect(r.code).toBe(0)
      const out = JSON.parse(r.stdout)
      expect(out.total.calls).toBe(2)
      expect(out.total.empty).toBe(1)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("合法无参调用（input = {} 且**成功**）⇒ 不计入 empty-args（否则把「工具本来就无参」误报成失败）", () => {
    // 形如 `list_projects({})` / `worktree_list()`：入参天然为空对象，且调用成功
    const noArgOk = { type: "tool", name: "list_projects", state: { status: "completed", input: {} } }
    const { dir, file } = makeDb([
      { at: atNoon(0), agent: "build", provider: "alibaba-cn", model: "qwen3.8-flash", parts: [noArgOk, emptyArgsTool("shell")] },
    ])
    try {
      const r = run(["--db", file, "--json"])
      expect(r.code).toBe(0)
      const out = JSON.parse(r.stdout)
      expect(out.total.calls).toBe(2)
      expect(out.total.empty).toBe(1)
      // 失败明细里只出现那条**被拒**的空参数调用
      expect(out.failures.filter((f: { error: string }) => f.error === "empty-args").length).toBe(1)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

