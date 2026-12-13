/**
 * **V26②③⑤ 的 delegate 级回归**（⚠ **V26④ 仅夹具级覆盖**，见
 * `tests/commit-gate-undeclared-trace.test.ts` 的 linked worktree / prune 用例）：
 * 未声明仓的**门禁留痕**不得进入 delegate 的交付证据面
 * （`ADR-commit-verification-gate` SU 2026-12-11）。
 *
 * ## 为什么要有这一层（夹具级不够）
 *
 * `tests/commit-gate-undeclared-trace.test.ts` 只能证明「**留痕写在哪**」；它证明不了
 * 「**留痕不会出现在 delegate 的交付证据里**」—— 那要穿过 delegate 的采集链：
 * `gitStatusPathsZ` → `attributeChanges` → `out_of_scope_files` → `summarizeDelivery`。
 * ⇒ 本文件用**假宿主**驱动真实的 delegate 工具，并在窗口内**真的**触发门禁写留痕。
 *
 * ## 判别力（修复前必红）
 *
 * 旧实现把留痕写进**工作树**（`.rddf/state/commit-gate-notices.jsonl`）⇒ 它会进 `after \ before`
 * ⇒ 落进 A ⇒ 既抬高 `artifacts`，又成了一条**假越界**。
 * ⇒ 下面每个用例都断言「留痕路径**不在**三类字段里」，且 ⑤ 额外断言零交付仍判 `unverified`
 * （旧实现下留痕会把 `artifacts` 抬到 1 ⇒ `no_work_evidence` 被洗成 false）。
 *
 * ## 隔离
 *
 * - 观测目录用 `RDDF_COMMIT_OBSERVATIONS_DIR` 重定向到临时目录（免得写进真实的 `~/.local/share`）；
 * - 夹具是 `/tmp/opencode` 下的**真 git 仓**、**未声明** `commit-gate.json`（⇒ 门禁确实会写留痕）。
 */
import { describe, expect, mock, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"

mock.module("@opencode/plugin", () => ({ Plugin: { define: (x: any) => x } }))

import { appendObservation } from "../lib/delegate-commit-attribution.ts"
import { delegateToolDefinition } from "../lib/delegate-core.ts"
import { LEGACY_NOTICE_LEDGER, noticeLedgerPath } from "../lib/commit-gate.ts"

const PLUGIN_GATE = path.resolve(import.meta.dir, "..", "plugins", "commit-gate.ts")
const PLUGIN_OBSERVER = path.resolve(import.meta.dir, "..", "plugins", "commit-observer.ts")
const gateMod: any = await import(PLUGIN_GATE)
const observerMod: any = await import(PLUGIN_OBSERVER)

/** 观测目录隔离（否则测试会写进真实的 `~/.local/share/opencode/commit-observations/`）。 */
const OBS_DIR = mkdtempSync(path.join("/tmp/opencode", "ledger-obs-"))
process.env.RDDF_COMMIT_OBSERVATIONS_DIR = OBS_DIR

function git(cwd: string, args: string[]): string {
  return execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], {
    cwd,
    encoding: "utf8",
  }).trim()
}

/** 真 git 夹具（**未声明** `commit-gate.json` ⇒ 门禁会写留痕）。 */
function fixture(): string {
  const dest = mkdtempSync(path.join("/tmp/opencode", "ledger-fix-"))
  mkdirSync(path.join(dest, "tests"), { recursive: true })
  mkdirSync(path.join(dest, ".rddf", "state"), { recursive: true })
  writeFileSync(path.join(dest, "README.md"), "# fixture\n", "utf8")
  writeFileSync(path.join(dest, "tests", "existing.py"), "# existing\n", "utf8")
  git(dest, ["init", "-q"])
  git(dest, ["add", "-A"])
  git(dest, ["commit", "-qm", "fixture"])
  return dest
}

/** 门禁插件的 `execute.before` hook（真插件、真分支）。 */
async function gateHook(dir: string): Promise<(event: any) => Promise<void>> {
  let hook: any
  const pctx: any = {
    tool: {
      hook: (_name: string, fn: any) => {
        hook = fn
      },
    },
    session: { get: async () => ({ agent: "build", location: { directory: dir } }) },
  }
  await gateMod.default.setup(pctx)
  if (!hook) throw new Error("门禁插件未注册 execute.before hook")
  return hook
}

/** 观测插件的两个 hook（`execute.before` / `execute.after`）。 */
async function observerHooks(dir: string): Promise<Record<string, (event: any) => Promise<void>>> {
  const map: Record<string, (event: any) => Promise<void>> = {}
  const pctx: any = {
    tool: {
      hook: (name: string, fn: any) => {
        map[name] = fn
      },
    },
    session: { get: async () => ({ agent: "build", location: { directory: dir } }) },
  }
  await observerMod.default.setup(pctx)
  if (!map["execute.before"] || !map["execute.after"]) throw new Error("观测插件未注册两个 hook")
  return map
}

type FakeSession = {
  id: string
  agent: string
  directory: string
  messages: any[]
  outcome: string | null
  idle: number
  updated: number
  title: string
}

type Backend = (session: FakeSession, repo: string) => void

/** 假宿主（只实现 delegate 用到的 6 个 `ctx.session.*`）。 */
function createFakeCtx(onPrompt: Backend, assistantText: string) {
  const sessions = new Map<string, FakeSession>()
  let counter = 0
  const ctx: any = {
    session: {
      create: async (input: any) => {
        counter++
        const id = `ses_fake_${counter}`
        const session: FakeSession = {
          id,
          agent: input.agent,
          directory: input.location.directory,
          messages: [],
          outcome: null,
          idle: 0,
          updated: Date.now(),
          title: input.title,
        }
        sessions.set(id, session)
        return { id, agent: session.agent, location: { directory: session.directory } }
      },
      prompt: async (input: any) => {
        const session = sessions.get(input.sessionID)!
        session.messages.push({
          id: `msg_user_${session.messages.length}`,
          type: "user",
          time: { created: Date.now() },
          text: input.text,
        })
        onPrompt(session, session.directory)
        session.messages.push({
          id: `msg_assistant_${session.messages.length}`,
          type: "assistant",
          time: { created: Date.now() },
          content: [{ type: "text", text: assistantText }],
        })
        session.outcome = "succeeded"
        session.idle = Date.now()
        session.updated = session.idle
        return {}
      },
      wait: async () => {},
      get: async (input: any) => {
        const session = sessions.get(input.sessionID)!
        return {
          id: session.id,
          agent: session.agent,
          location: { directory: session.directory },
          outcome: session.outcome,
          time: { idle: session.idle, updated: session.updated },
        }
      },
      context: async (input: any) => sessions.get(input.sessionID)!.messages,
      remove: async () => ({}),
    },
  }
  return { ctx, sessions }
}

async function runDelegate(
  repo: string,
  onPrompt: Backend,
  opts: { assistantText?: string; scope?: string[] } = {},
) {
  const { ctx, sessions } = createFakeCtx(onPrompt, opts.assistantText ?? "已完成：落文件")
  const tool = delegateToolDefinition(ctx)
  const result = await tool.execute(
    {
      agent: "build",
      task: "在 tests/ 下新增一个用例文件",
      goal: "新增用例",
      scope: opts.scope ?? ["tests/"],
      acceptance: "新文件存在",
      project_dir: repo,
    },
    { sessionID: "ses_front_test" },
  )
  return { summary: JSON.parse(result.content), sessions }
}

/** 字段里是否出现了某个**绝对路径**（三类字段的条目是仓相对路径 ⇒ 须先归一再比）。 */
function containsPath(repo: string, entries: string[] | undefined, abs: string): boolean {
  return (entries ?? []).some((e) => path.resolve(repo, e) === path.resolve(abs))
}

const ROLE_OPENING = "【角色: builder | source: user】我可实施代码修改。"

describe("V26② · 未声明仓的门禁留痕不得进入交付证据面", () => {
  test("后端提交 scope 内文件：交付证据里只有真实产物，留痕不进三类字段", async () => {
    const repo = fixture()
    const gate = await gateHook(repo)
    const obs = await observerHooks(repo)

    const { summary } = await runDelegate(repo, async (session, dir) => {
      // ① 后端落一个 scope 内的文件并提交（真实 git）
      writeFileSync(path.join(dir, "tests", "unit_case.py"), "# new case\n", "utf8")
      git(dir, ["add", "tests/unit_case.py"])
      const event = {
        tool: "shell",
        id: "call-1",
        sessionID: session.id,
        input: { command: 'git commit -m "probe"', workdir: dir },
      }
      await obs["execute.before"]!(event)
      await gate(event) // 门禁：未声明 ⇒ 写留痕后放行
      git(dir, ["commit", '-qm', "probe"])
      await obs["execute.after"]!({ ...event, status: "completed" })
      // 后端的消息里带一个工具调用（bash ⇒ 非写工具）
      session.messages.push({
        id: "msg_tool",
        type: "assistant",
        time: { created: Date.now() },
        content: [{ type: "tool", name: "bash", state: { status: "completed", output: "" } }],
      })
    })

    const ledger = noticeLedgerPath(repo)!
    const legacy = path.join(repo, LEGACY_NOTICE_LEDGER)

    // 门禁确实写了留痕（否则本用例是空判）
    expect(existsSync(ledger)).toBe(true)
    expect(readFileSync(ledger, "utf8")).toContain("未声明")
    // 旧工作树路径不得出现
    expect(existsSync(legacy)).toBe(false)

    // 交付证据：只有真实产物
    expect(summary.changed_files).toContain("tests/unit_case.py")
    expect(summary.changed_files_unattributed).toEqual([])
    expect(summary.out_of_scope_files).toEqual([])
    expect(containsPath(repo, summary.changed_files, ledger)).toBe(false)
    expect(containsPath(repo, summary.out_of_scope_files, ledger)).toBe(false)
    expect(containsPath(repo, summary.changed_files_unattributed, ledger)).toBe(false)
    expect(summary.artifacts).toBe(summary.changed_files!.length)
    expect(summary.artifacts).toBe(1) // ⚠ 不是 2（旧实现：产物 + 门禁留痕）
    expect(summary.outcome).toBe("succeeded")
    rmSync(repo, { recursive: true, force: true })
  })
})

describe("V26③ · 后端自己写旧工作树路径 ⇒ 仍进越界证据（防「用路径黑名单替代本决策」）", () => {
  test("未提交形态：后端直写旧路径 ⇒ 进 out_of_scope_files", async () => {
    const repo = fixture()
    const { summary } = await runDelegate(repo, async (session, dir) => {
      const legacy = path.join(dir, LEGACY_NOTICE_LEDGER)
      mkdirSync(path.dirname(legacy), { recursive: true })
      writeFileSync(legacy, "后端自己写的\n", "utf8")
      session.messages.push({
        id: "msg_tool",
        type: "assistant",
        time: { created: Date.now() },
        content: [{ type: "tool", name: "write", state: { status: "completed", output: "" } }],
      })
    })

    expect(summary.changed_files).toContain(LEGACY_NOTICE_LEDGER)
    expect(summary.out_of_scope_files).toContain(LEGACY_NOTICE_LEDGER)
    rmSync(repo, { recursive: true, force: true })
  })

  test("已提交形态：后端直写旧路径并提交 ⇒ 仍进 out_of_scope_files", async () => {
    const repo = fixture()
    const obs = await observerHooks(repo)
    const { summary } = await runDelegate(repo, async (session, dir) => {
      const legacy = path.join(dir, LEGACY_NOTICE_LEDGER)
      mkdirSync(path.dirname(legacy), { recursive: true })
      writeFileSync(legacy, "后端自己写的\n", "utf8")
      git(dir, ["add", LEGACY_NOTICE_LEDGER])
      const event = {
        tool: "shell",
        id: "call-2",
        sessionID: session.id,
        input: { command: 'git commit -m "probe"', workdir: dir },
      }
      await obs["execute.before"]!(event)
      git(dir, ["commit", '-qm', "probe"])
      await obs["execute.after"]!({ ...event, status: "completed" })
      session.messages.push({
        id: "msg_tool",
        type: "assistant",
        time: { created: Date.now() },
        content: [{ type: "tool", name: "write", state: { status: "completed", output: "" } }],
      })
    })

    expect(summary.changed_files).toContain(LEGACY_NOTICE_LEDGER)
    expect(summary.out_of_scope_files).toContain(LEGACY_NOTICE_LEDGER)
    rmSync(repo, { recursive: true, force: true })
  })
})

describe("V26⑤ · 零交付 + 早停 ⇒ 不得被门禁留痕洗绿", () => {
  test("后端只尝试提交（触发门禁写留痕）但零交付 ⇒ no_work_evidence=true / outcome=unverified", async () => {
    const repo = fixture()
    const gate = await gateHook(repo)
    const { summary } = await runDelegate(
      repo,
      async (session, dir) => {
        // 触发门禁写留痕（但**不**产生任何交付）
        await gate({
          tool: "shell",
          id: "call-3",
          sessionID: session.id,
          input: { command: 'git commit -m "nothing"', workdir: dir },
        })
      },
      { assistantText: ROLE_OPENING },
    )

    const ledger = noticeLedgerPath(repo)!
    expect(existsSync(ledger)).toBe(true) // 门禁确实写了留痕（否则本用例是空判）
    expect(summary.changed_files).toEqual([])
    expect(summary.out_of_scope_files).toEqual([])
    expect(summary.artifacts).toBe(0)
    expect(summary.no_work_evidence).toBe(true)
    expect(summary.outcome).toBe("unverified")
    rmSync(repo, { recursive: true, force: true })
  })
})


describe("V26⑤ · 零交付 + 早停 ⇒ 不得被门禁留痕洗绿（「已跟踪干净账本」前置态）", () => {
  test("账本**已跟踪且委托前干净** ⇒ 门禁追加它也不该进交付证据（不得抬高 artifacts）", async () => {
    const repo = fixture()
    const gate = await gateHook(repo)
    // 前置态：旧工作树路径的账本**已跟踪且干净**（committed ⇒ 不在 beforeSet 里）
    const legacy = path.join(repo, LEGACY_NOTICE_LEDGER)
    mkdirSync(path.dirname(legacy), { recursive: true })
    writeFileSync(legacy, "旧的已跟踪账本\n", "utf8")
    execFileSync("git", ["add", "-A"], { cwd: repo })
    execFileSync("git", ["commit", "-qm", "track legacy ledger"], { cwd: repo })

    const { summary } = await runDelegate(
      repo,
      async (session, dir) => {
        // 触发门禁写留痕（**不**产生任何交付）
        await gate({
          tool: "shell",
          id: "call-4",
          sessionID: session.id,
          input: { command: 'git commit -m "nothing"', workdir: dir },
        })
      },
      { assistantText: ROLE_OPENING },
    )

    // 门禁确实写了留痕（新落点）
    const ledger = noticeLedgerPath(repo)!
    expect(existsSync(ledger)).toBe(true)
    // ⚠ **旧路径必须字节不变**（门禁不再写它）⇒ 它不进工作树差集 ⇒ 不抬高 artifacts
    expect(readFileSync(legacy, "utf8")).toBe("旧的已跟踪账本\n")
    expect(summary.changed_files).toEqual([])
    expect(summary.out_of_scope_files).toEqual([])
    expect(summary.artifacts).toBe(0)
    expect(summary.no_work_evidence).toBe(true)
    expect(summary.outcome).toBe("unverified")
    rmSync(repo, { recursive: true, force: true })
  })
})

// ── AC12 / AC13（`ADR-delegate-committed-change-evidence`）───────────────────
//
// AC12：U（不可归因集）**只报告** ⇒ 不得进 `ledger.jsonl` 任何行。
// AC13：`evidence_base` / `evidence_head` 与窗口首尾 HEAD 一致 ⇒ 复核命令可复算。

describe("AC12 · U 是只报告通道 ⇒ 不得进 ledger", () => {
  test("窗口内他 session 的提交观测 ⇒ 进 changed_files_unattributed，但 ledger 任何行都不含它", async () => {
    const repo = fixture()
    const { summary } = await runDelegate(repo, (_session, dir) => {
      // 造一个**他人 session** 的提交观测：路径同时出现在窗口树差分里 ⇒ 归因不到本 session ⇒ 进 U
      mkdirSync(path.join(dir, "notes"), { recursive: true })
      writeFileSync(path.join(dir, "notes", "u.txt"), "u\n", "utf8")
      git(dir, ["add", "-A"])
      git(dir, ["commit", "-qm", "other session commit"])
      appendObservation({
        workRoot: dir,
        sessionID: "ses_other_front",
        sha: git(dir, ["rev-parse", "HEAD"]),
        paths: ["notes/u.txt"],
        at: Date.now(),
      })
    })

    // 前置自检：U 确实非空（否则本用例是空判）
    expect(summary.changed_files_unattributed).toContain("notes/u.txt")
    // A 不得含它（归因不到本 session）
    expect(summary.changed_files).not.toContain("notes/u.txt")

    const rows = readFileSync(path.join(repo, ".rddf/state/ledger.jsonl"), "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l))
    expect(rows.length).toBeGreaterThan(0) // 确实落了账（否则「不含」是空判）
    for (const row of rows) {
      // 字段面：ledger 行**没有** U 这个键（结构上就不该存在）
      expect(Object.keys(row)).not.toContain("changed_files_unattributed")
      // 值面：任何字段都不能出现 U 的路径
      expect(JSON.stringify(row)).not.toContain("notes/u.txt")
    }
    rmSync(repo, { recursive: true, force: true })
  })
})

describe("AC13 · evidence_base / evidence_head 与窗口首尾 HEAD 一致（可复算）", () => {
  test("后端提交 ⇒ base = 派发前 HEAD、head = 返回时 HEAD", async () => {
    const repo = fixture()
    const head0 = git(repo, ["rev-parse", "HEAD"])
    const { summary } = await runDelegate(repo, (_session, dir) => {
      writeFileSync(path.join(dir, "tests", "new.py"), "# new\n", "utf8")
      git(dir, ["add", "-A"])
      git(dir, ["commit", "-qm", "backend commit"])
    })
    const head1 = git(repo, ["rev-parse", "HEAD"])
    expect(head1).not.toBe(head0) // 前置自检：窗口内确有新提交
    expect(summary.evidence_base).toBe(head0)
    expect(summary.evidence_head).toBe(head1)
    // 复算：窗口内的提交确实动过该文件（派发方按这对 sha 能重演）
    const ranged = git(repo, ["log", `${summary.evidence_base}..${summary.evidence_head}`, "--name-only", "--pretty=format:"])
    expect(ranged).toContain("tests/new.py")
    rmSync(repo, { recursive: true, force: true })
  })

  test("零提交 ⇒ 两者相等（窗口为空，复核命令退化为空集）", async () => {
    const repo = fixture()
    const head0 = git(repo, ["rev-parse", "HEAD"])
    const { summary } = await runDelegate(repo, () => {})
    expect(summary.evidence_base).toBe(head0)
    expect(summary.evidence_head).toBe(head0)
    rmSync(repo, { recursive: true, force: true })
  })
})
