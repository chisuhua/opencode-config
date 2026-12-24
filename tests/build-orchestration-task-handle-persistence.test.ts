/**
 * D12 前置2：`task_handle ↔ (session_id, dispatch_id, generation…)` 映射持久化（另案）。
 * 落点：`<stateRoot>/.rddf/state/task-handles/<handle>.json`（每 handle 一文件）；
 * 盘=共享真源（内存仅缓存、单调合并 terminal latch）；占槽/投递前 durability point。
 */
import { afterAll, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

process.env.RDDF_CONSUME_TIMEOUT_MS = "200"
process.env.RDDF_STOP_TIMEOUT_MS = "300"

import {
  __resetBuildAdapterMemoryForTest,
  controlBuildTask,
  queryBuildTasks,
  submitBuildTask,
  TASK_HANDLES_REL_DIR,
} from "../lib/delegate-async.ts"
import { isOpaqueTaskHandle } from "../lib/front-contract.ts"

const TMP = mkdtempSync(path.join(tmpdir(), "build-orch-persist-"))
const git = (args: string[], cwd: string) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })

function repo(name: string): string {
  const dir = path.join(TMP, name)
  mkdirSync(dir, { recursive: true })
  git(["init", "-q"], dir)
  git(["config", "user.email", "t@t"], dir)
  git(["config", "user.name", "t"], dir)
  writeFileSync(path.join(dir, "a.txt"), "a\n")
  git(["add", "-A"], dir)
  git(["commit", "-qm", "init"], dir)
  return dir
}

function createFakeCtx(opts: { promptThrow?: boolean; interruptNoop?: boolean; idPrefix?: string } = {}) {
  const sessions = new Map<string, any>()
  let counter = 0
  const ctx: any = {
    session: {
      create: async (input: any) => {
        counter++
        const id = `${opts.idPrefix ?? "ses_p"}_${counter}`
        sessions.set(id, {
          id,
          agent: input.agent,
          location: { directory: input.location.directory },
          metadata: input.metadata ?? {},
          messages: [],
          busy: false,
          outcome: null,
          idle: 0,
          updated: Date.now(),
        })
        return { id }
      },
      prompt: async (input: any) => {
        if (opts.promptThrow) throw new Error("ECONNRESET: delivery unknown")
        const s = sessions.get(input.sessionID)
        if (!s) throw new Error(`未知 session: ${input.sessionID}`)
        s.messages.push({ id: input.id ?? `msg_auto_${s.messages.length}`, type: "user", text: input.text, time: { created: Date.now() } })
        s.busy = true
        return { id: input.id }
      },
      wait: async () => ({}),
      get: async (input: any) => {
        const s = sessions.get(input.sessionID)
        if (!s) {
          const e: any = new Error(`Session.NotFoundError: ${input.sessionID}`)
          e._tag = "Session.NotFoundError"
          throw e
        }
        const time = { idle: s.busy ? 0 : s.idle || Date.now(), updated: s.updated, ...(s.busy ? { busy: Date.now() } : {}) }
        return { id: s.id, agent: s.agent, location: s.location, metadata: s.metadata, outcome: s.outcome, time }
      },
      context: async (input: any) => {
        const s = sessions.get(input.sessionID)
        if (!s) throw new Error(`未知 session: ${input.sessionID}`)
        return s.messages
      },
      update: async (input: any) => {
        const s = sessions.get(input.sessionID)
        if (!s) throw new Error(`未知 session: ${input.sessionID}`)
        if (input.metadata !== undefined) s.metadata = input.metadata
        return {}
      },
      interrupt: async (input: any) => {
        const s = sessions.get(input.sessionID)
        if (!s) return { interrupted: false }
        if (!s.busy) return { interrupted: false }
        if (!opts.interruptNoop) {
          s.busy = false
          s.idle = Date.now()
        }
        return { interrupted: true }
      },
      remove: async (input: any) => {
        sessions.delete(input.sessionID)
        return {}
      },
      list: async () => ({ data: [...sessions.values()], cursor: undefined }),
    },
  }
  return { ctx, sessions, calls: { create: () => counter } }
}

const userInput = (dir: string, extra: Record<string, unknown> = {}) => ({
  project_dir: dir,
  task: "把 a.txt 改成 b",
  goal: "改 a.txt",
  acceptance: "a.txt 内容为 b",
  ...extra,
})

const handleFile = (dir: string, handle: string) => path.join(dir, TASK_HANDLES_REL_DIR, `${handle}.json`)

afterAll(() => rmSync(TMP, { recursive: true, force: true }))

describe("task_handle 持久化：落点 / schema / 重启恢复", () => {
  test("submit 在 <stateRoot>/.rddf/state/task-handles/<handle>.json 写入 v1 记录（terminalAt=null）", async () => {
    const dir = repo("persist-write")
    const { ctx } = createFakeCtx({ idPrefix: "ses_w" })
    const tc = { sessionID: "front-w" }
    const r = await submitBuildTask(ctx, userInput(dir), { toolContext: tc })
    expect(r.result).toBe("accepted")
    if (r.result !== "accepted") return
    const file = handleFile(dir, r.task_handle)
    expect(existsSync(file)).toBe(true)
    const rec = JSON.parse(readFileSync(file, "utf8"))
    expect(rec.version).toBe(1)
    expect(rec.handle).toBe(r.task_handle)
    expect(rec.frontSessionId).toBe("front-w")
    expect(rec.terminal).toBe(false)
    expect(rec.terminalAt).toBeNull()
    expect(rec.dispatchId).toMatch(/^dsp_[0-9a-f]{16}$/)
    expect(typeof rec.sessionId).toBe("string")
    expect(rec.workRoot).toBe(dir)
    expect(rec.stateRoot).toBe(dir)
  })

  test("重启恢复（内存清空）：单任务查询 + 名册 + 控制 都从盘上水化（A front → B 工程跨根）", async () => {
    const dirA = repo("persist-cross-a")
    const dirB = repo("persist-cross-b")
    const { ctx } = createFakeCtx({ idPrefix: "ses_x" })
    // front session 位于 A；任务派到 B
    const front = await ctx.session.create({ location: { directory: dirA }, agent: "front" })
    const tc = { sessionID: front.id }
    const r = await submitBuildTask(ctx, userInput(dirB), { toolContext: tc })
    expect(r.result).toBe("accepted")
    if (r.result !== "accepted") return
    expect(existsSync(handleFile(dirB, r.task_handle))).toBe(true)

    __resetBuildAdapterMemoryForTest()
    // 无 hint：候选根（front 名下后端 metadata canonical_root=B）命中
    const single = await queryBuildTasks(ctx, { task_handle: r.task_handle }, { toolContext: tc })
    expect(single.tasks.length).toBe(1)
    expect(["accepted", "running"]).toContain(single.tasks[0].state)

    const roster = await queryBuildTasks(ctx, {}, { toolContext: tc })
    expect(roster.tasks.map((t) => t.task_handle)).toContain(r.task_handle)

    // 重启后控制（suspend）也能水化 → succeeded
    const s = await controlBuildTask(ctx, { action: "suspend", task_handle: r.task_handle }, { toolContext: tc })
    expect(s.result).toBe("succeeded")
  })

  test("terminal latch 跨重启/新任务不复活；terminalAt 保持不可变", async () => {
    const dir = repo("persist-latch")
    const { ctx } = createFakeCtx({ idPrefix: "ses_l" })
    const tc = { sessionID: "front-l" }
    const r1 = await submitBuildTask(ctx, userInput(dir), { toolContext: tc })
    if (r1.result !== "accepted") throw new Error("submit failed")
    const c1 = await controlBuildTask(ctx, { action: "cancel", task_handle: r1.task_handle }, { toolContext: tc })
    expect(c1.result).toBe("succeeded")
    const rec1 = JSON.parse(readFileSync(handleFile(dir, r1.task_handle), "utf8"))
    expect(rec1.terminal).toBe(true)
    expect(typeof rec1.terminalAt).toBe("string")

    __resetBuildAdapterMemoryForTest()
    // 同 repo 再 submit 新任务（旧 handle 不复活）
    const r2 = await submitBuildTask(ctx, { ...userInput(dir), goal: "另一个目标" }, { toolContext: tc })
    expect(r2.result).toBe("accepted")
    if (r2.result !== "accepted") return

    const old = await queryBuildTasks(ctx, { task_handle: r1.task_handle }, { toolContext: tc })
    expect(old.tasks[0].state).toBe("terminal")
    const rec1b = JSON.parse(readFileSync(handleFile(dir, r1.task_handle), "utf8"))
    expect(rec1b.terminalAt).toBe(rec1.terminalAt)
    expect(rec1b.generation).toBe(rec1.generation)
  })

  test("异常版本/字段/跨 front ⇒ unknown（fail-closed）", async () => {
    const dir = repo("persist-invalid")
    const { ctx } = createFakeCtx({ idPrefix: "ses_i" })
    const tc = { sessionID: "front-i" }
    const r = await submitBuildTask(ctx, userInput(dir), { toolContext: tc })
    if (r.result !== "accepted") throw new Error("submit failed")
    __resetBuildAdapterMemoryForTest()

    // 未知版本
    const f = handleFile(dir, r.task_handle)
    const good = JSON.parse(readFileSync(f, "utf8"))
    writeFileSync(f, JSON.stringify({ ...good, version: 2 }))
    const q2 = await queryBuildTasks(ctx, { task_handle: r.task_handle }, { toolContext: tc })
    expect(q2.tasks[0].state).toBe("unknown")
    // terminal=true 但 terminalAt 非法
    writeFileSync(f, JSON.stringify({ ...good, terminal: true, terminalAt: "bad" }))
    const q3 = await queryBuildTasks(ctx, { task_handle: r.task_handle }, { toolContext: tc })
    expect(q3.tasks[0].state).toBe("unknown")
    // 恢复合法记录后，跨 front session ⇒ unknown
    writeFileSync(f, JSON.stringify(good))
    const q4 = await queryBuildTasks(ctx, { task_handle: r.task_handle }, { toolContext: { sessionID: "other-front" } })
    expect(q4.tasks[0].state).toBe("unknown")
  })
})

describe("task_handle 持久化：TTL / CAP / 失败分流", () => {
  test("TTL 基于不可变 terminalAt：过期 terminal ⇒ unknown", async () => {
    const prev = process.env.RDDF_TASK_HANDLE_TTL_MS
    process.env.RDDF_TASK_HANDLE_TTL_MS = "1"
    try {
      const dir = repo("persist-ttl")
      const { ctx } = createFakeCtx({ idPrefix: "ses_ttl" })
      const tc = { sessionID: "front-ttl" }
      const r = await submitBuildTask(ctx, userInput(dir), { toolContext: tc })
      if (r.result !== "accepted") throw new Error("submit failed")
      await controlBuildTask(ctx, { action: "cancel", task_handle: r.task_handle }, { toolContext: tc })
      await new Promise((res) => setTimeout(res, 10))
      const q = await queryBuildTasks(ctx, { task_handle: r.task_handle }, { toolContext: tc })
      expect(q.tasks[0].state).toBe("unknown")
    } finally {
      if (prev === undefined) delete process.env.RDDF_TASK_HANDLE_TTL_MS
      else process.env.RDDF_TASK_HANDLE_TTL_MS = prev
    }
  })

  test("CAP 逐出最旧 terminal（不逐出 active）", async () => {
    const prev = process.env.RDDF_TASK_HANDLE_CAP
    process.env.RDDF_TASK_HANDLE_CAP = "1"
    try {
      const dir = repo("persist-cap")
      const { ctx } = createFakeCtx({ idPrefix: "ses_cap" })
      const tc = { sessionID: "front-cap" }
      const r1 = await submitBuildTask(ctx, userInput(dir), { toolContext: tc })
      if (r1.result !== "accepted") throw new Error("submit1 failed")
      await controlBuildTask(ctx, { action: "cancel", task_handle: r1.task_handle }, { toolContext: tc })
      expect(existsSync(handleFile(dir, r1.task_handle))).toBe(true)

      const r2 = await submitBuildTask(ctx, { ...userInput(dir), goal: "第二个目标" }, { toolContext: tc })
      if (r2.result !== "accepted") throw new Error("submit2 failed")
      // 新 submit 后在锁内 prune：最旧 terminal（r1）被逐出，cap=1 ⇒ 只剩 r2
      expect(existsSync(handleFile(dir, r1.task_handle))).toBe(false)
      expect(existsSync(handleFile(dir, r2.task_handle))).toBe(true)
      const files = readdirSync(path.join(dir, TASK_HANDLES_REL_DIR)).filter((f) => f.endsWith(".json"))
      expect(files.length).toBe(1)
    } finally {
      if (prev === undefined) delete process.env.RDDF_TASK_HANDLE_CAP
      else process.env.RDDF_TASK_HANDLE_CAP = prev
    }
  })

  test("明确拒绝（同 workRoot 占槽）⇒ rejected 且不残留 handle 记录", async () => {
    const dir = repo("persist-reject")
    const { ctx } = createFakeCtx({ idPrefix: "ses_rej" })
    const tc = { sessionID: "front-rej" }
    const r1 = await submitBuildTask(ctx, userInput(dir), { toolContext: tc })
    expect(r1.result).toBe("accepted")
    const r2 = await submitBuildTask(ctx, { ...userInput(dir), goal: "冲突目标" }, { toolContext: tc })
    expect(r2.result).toBe("rejected")
    const files = readdirSync(path.join(dir, TASK_HANDLES_REL_DIR)).filter((f) => f.endsWith(".json"))
    expect(files.length).toBe(1)
  })

  test("claim 结果未知（pair 已写 dispatching 后 role 写失败）⇒ 记录保留 + accepted + handle（不得 rejected）", async () => {
    const dir = repo("persist-claim-unknown")
    // 让 writeRoleSession 失败：把 role.json 变成目录
    mkdirSync(path.join(dir, ".rddf", "state", "role.json"), { recursive: true })
    const { ctx } = createFakeCtx({ idPrefix: "ses_unk" })
    const tc = { sessionID: "front-unk" }
    const r = await submitBuildTask(ctx, userInput(dir), { toolContext: tc })
    expect(r.result).toBe("accepted")
    if (r.result !== "accepted") return
    expect(isOpaqueTaskHandle(r.task_handle)).toBe(true)
    expect(existsSync(handleFile(dir, r.task_handle))).toBe(true)
  })
})


describe(".gitignore 登记（AC-6）", () => {
  test(".rddf/state/task-handles/ 与锁目录被 .gitignore 覆盖（逐项登记 + 既有 *.lock）", () => {
    const root = path.join(import.meta.dir, "..")
    const gi = readFileSync(path.join(root, ".gitignore"), "utf8")
    expect(gi).toContain(".rddf/state/task-handles/")
    expect(gi).toContain(".rddf/**/*.lock")
    const r = Bun.spawnSync(["git", "check-ignore", "-v", ".rddf/state/task-handles/v1_x.json", ".rddf/state/task-handles.lock/x"], {
      cwd: root,
      stdout: "pipe",
      stderr: "pipe",
    })
    expect(r.exitCode).toBe(0)
    const out = r.stdout.toString()
    expect(out).toContain(".rddf/state/task-handles/v1_x.json")
    expect(out).toContain(".rddf/state/task-handles.lock/x")
  })
})


describe("评估 §10 剩余验证：可见性反例 / linked-worktree 布局", () => {
  test("强制跟踪后 .gitignore 不覆盖已跟踪文件 ⇒ 更新/删除仍 Git 可见（③ 类残余判别力）", () => {
    const dir = repo("tracked-counterexample")
    writeFileSync(path.join(dir, ".gitignore"), readFileSync(path.join(import.meta.dir, "..", ".gitignore"), "utf8"))
    git(["add", ".gitignore"], dir)
    git(["commit", "-qm", "gitignore"], dir)
    const rel = path.join(".rddf", "state", "task-handles", "v1_tracked_handle_000000000.json")
    mkdirSync(path.join(dir, ".rddf", "state", "task-handles"), { recursive: true })
    writeFileSync(path.join(dir, rel), "{}")
    // 默认未跟踪：被 ignore ⇒ 不出现在 status
    const st0 = git(["status", "--porcelain", "-uall"], dir)
    expect(st0).not.toContain("v1_tracked_handle_000000000.json")
    // 强制跟踪后：.gitignore 不再隐藏它；再改它仍可见（可见性反例）
    git(["add", "-f", rel], dir)
    git(["commit", "-qm", "force track"], dir)
    writeFileSync(path.join(dir, rel), '{"changed":true}')
    const st1 = git(["status", "--porcelain", "-uall"], dir)
    expect(st1).toContain("v1_tracked_handle_000000000.json")
  })

  test("linked worktree：落点在共享主仓 stateRoot（不在该后端 workRoot 内）", async () => {
    const main = repo("wt-main")
    const wt = path.join(TMP, "wt-linked")
    git(["worktree", "add", wt, "-b", "linked-branch"], main)
    const { ctx } = createFakeCtx({ idPrefix: "ses_wt" })
    const tc = { sessionID: "front-wt" }
    const r = await submitBuildTask(ctx, userInput(wt), { toolContext: tc })
    expect(r.result).toBe("accepted")
    if (r.result !== "accepted") return
    // stateRoot = 主仓 ⇒ 记录落在主仓 .rddf/state/task-handles
    expect(existsSync(path.join(main, TASK_HANDLES_REL_DIR, `${r.task_handle}.json`))).toBe(true)
    // 不在该后端 workRoot（linked worktree）内
    expect(existsSync(path.join(wt, TASK_HANDLES_REL_DIR, `${r.task_handle}.json`))).toBe(false)
  })
})
