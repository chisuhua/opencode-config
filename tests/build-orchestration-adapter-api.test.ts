/**
 * build adapter 编排 API（D12 前置1）：submit / status / control 的 D3 协议面 + handle 映射。
 * 真源：`docs/adr/ADR-build-side-orchestration.md` D12；命名权威：`docs/front-user-interface-contract.md`。
 */
import { afterAll, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

process.env.RDDF_CONSUME_TIMEOUT_MS = "200"
process.env.RDDF_STOP_TIMEOUT_MS = "300"

import {
  submitBuildTask,
  queryBuildTasks,
  controlBuildTask,
  classifySubmitOutcome,
  getTaskHandlePersistenceDiagnostics,
  __resetTaskHandlePersistenceDiagnosticsForTest,
  __taskHandleStoreForTest,
} from "../lib/delegate-async.ts"
import { isOpaqueTaskHandle } from "../lib/front-contract.ts"

const TMP = mkdtempSync(path.join(tmpdir(), "build-orch-adapter-"))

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

function createFakeCtx(opts: { promptThrow?: boolean; notConsume?: boolean; interruptNoop?: boolean; idPrefix?: string } = {}) {
  const sessions = new Map<string, any>()
  let counter = 0
  const ctx: any = {
    session: {
      create: async (input: any) => {
        counter++
        const id = `${opts.idPrefix ?? "ses_fake"}_${counter}`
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
        if (opts.notConsume) return { id: input.id }
        s.messages.push({ id: input.id ?? `msg_auto_${s.messages.length}`, type: "user", text: input.text, time: { created: Date.now() } })
        s.busy = true
        return { id: input.id }
      },
      wait: async () => ({}),
      get: async (input: any) => {
        const s = sessions.get(input.sessionID)
        if (!s) {
          const e: any = new Error(`Session.NotFoundError: session not found: ${input.sessionID}`)
          e._tag = "Session.NotFoundError"
          throw e
        }
        const time = s.time
          ? { ...s.time, updated: s.updated }
          : {
              idle: s.busy ? 0 : s.idle || Date.now(),
              updated: s.updated,
              ...(s.busy ? { busy: Date.now() } : {}),
            }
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
          if (s.time) s.time = { idle: s.idle }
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
  return { ctx, sessions }
}

const userInput = (dir: string, extra: Record<string, unknown> = {}) => ({
  project_dir: dir,
  task: "把 a.txt 改成 b",
  goal: "改 a.txt",
  acceptance: "a.txt 内容为 b",
  ...extra,
})

async function ctxNoopEnsureDir(dir: string): Promise<void> {
  mkdirSync(path.join(dir, ".rddf", "state"), { recursive: true })
}

const NOT_INTERNAL = /ses_|run_id|node_id|role_class|pipeline_check|supersedes|slot_already_released|wait_no_op|cancel_pending/

afterAll(() => rmSync(TMP, { recursive: true, force: true }))

describe("submitBuildTask（D3 submit）", () => {
  test("用户级载荷 => accepted + 合法 opaque task_handle（不含内部标识）", async () => {
    const dir = repo("submit-ok")
    const { ctx } = createFakeCtx()
    const tc = { sessionID: "ses_front_1" }
    const r = await submitBuildTask(ctx, userInput(dir), { toolContext: tc })
    expect(r.result).toBe("accepted")
    if (r.result !== "accepted") return
    expect(isOpaqueTaskHandle(r.task_handle)).toBe(true)
    expect(JSON.stringify(r)).not.toMatch(NOT_INTERNAL)
  })

  test("compile 失败（缺 acceptance）=> rejected 无 handle", async () => {
    const dir = repo("submit-missing")
    const { ctx } = createFakeCtx()
    const r = await submitBuildTask(ctx, { project_dir: dir, task: "t", goal: "g" }, { toolContext: { sessionID: "ses_front_2" } })
    expect(r).toEqual({ result: "rejected", reason: "acceptance_required" })
  })

  test("同一 workRoot 第二 submit => rejected（无 handle、不排队）", async () => {
    const dir = repo("submit-busy")
    const { ctx } = createFakeCtx()
    const tc = { sessionID: "ses_front_3" }
    const r1 = await submitBuildTask(ctx, userInput(dir), { toolContext: tc })
    expect(r1.result).toBe("accepted")
    const r2 = await submitBuildTask(ctx, { ...userInput(dir), goal: "另一个目标" }, { toolContext: tc })
    expect(r2.result).toBe("rejected")
    expect("task_handle" in r2).toBe(false)
  })

  test("post-submit 未知（投递失败）=> 仍 accepted + handle（不得 rejected）", async () => {
    const dir = repo("submit-unknown")
    const { ctx } = createFakeCtx({ promptThrow: true })
    const r = await submitBuildTask(ctx, userInput(dir), { toolContext: { sessionID: "ses_front_4" } })
    expect(r.result).toBe("accepted")
    if (r.result === "accepted") expect(isOpaqueTaskHandle(r.task_handle)).toBe(true)
    // status 可查（state 可为 accepted/unknown，不得崩）
    const q = await queryBuildTasks(ctx, { task_handle: r.result === "accepted" ? r.task_handle : "" }, { toolContext: { sessionID: "ses_front_4" } })
    expect(["accepted", "running", "unknown"]).toContain(q.tasks[0].state)
  })

  test("幂等：同 key 同指纹 => 返回同一结果；同 key 异指纹 => rejected 冲突；缺 key 不去重", async () => {
    const dir = repo("submit-idem")
    const { ctx, sessions } = createFakeCtx({ idPrefix: "ses_idem" })
    const tc = { sessionID: "ses_front_5" }
    const r1 = await submitBuildTask(ctx, userInput(dir, { idempotency_key: "k1" }), { toolContext: tc })
    expect(r1.result).toBe("accepted")
    const r2 = await submitBuildTask(ctx, userInput(dir, { idempotency_key: "k1" }), { toolContext: tc })
    expect(r2).toEqual(r1)
    expect(sessions.size).toBe(1)

    const conflict = await submitBuildTask(ctx, userInput(dir, { idempotency_key: "k1", goal: "改 b.txt" }), { toolContext: tc })
    expect(conflict.result).toBe("rejected")
    if (conflict.result === "rejected") expect(conflict.reason).toBe("idempotency_key_conflict")
  })
})

describe("queryBuildTasks（D3 status 只读面）", () => {
  test("名册 / 单任务 / 未知或伪造 handle => unknown；输出不含 build 内部标识", async () => {
    const dir = repo("query-ok")
    const { ctx } = createFakeCtx({ idPrefix: "ses_query" })
    const tc = { sessionID: "ses_front_q1" }
    const r = await submitBuildTask(ctx, userInput(dir), { toolContext: tc })
    if (r.result !== "accepted") throw new Error("submit failed")

    const roster = await queryBuildTasks(ctx, {}, { toolContext: tc })
    expect(roster.tasks.length).toBeGreaterThanOrEqual(1)
    const item = roster.tasks.find((t) => t.task_handle === r.task_handle)!
    expect(item).toBeTruthy()
    expect(["accepted", "running", "suspended", "terminal", "unknown"]).toContain(item.state)
    expect(typeof item.observed_at).toBe("string")
    expect(JSON.stringify(roster)).not.toMatch(NOT_INTERNAL)
    expect(Object.keys(item).sort()).toEqual(["observed_at", "state", "summary", "task_handle"])

    const single = await queryBuildTasks(ctx, { task_handle: r.task_handle }, { toolContext: tc })
    expect(single.tasks.length).toBe(1)
    expect(single.tasks[0].task_handle).toBe(r.task_handle)

    for (const bad of ["v1_forged_handle_0000000000000", "not-a-handle", "v2_aaaaaaaaaaaaaaaaaaaaaaaaaaaa"]) {
      const q = await queryBuildTasks(ctx, { task_handle: bad }, { toolContext: tc })
      expect(q.tasks[0].state).toBe("unknown")
    }
    // 跨 front session ⇒ unknown
    const other = await queryBuildTasks(ctx, { task_handle: r.task_handle }, { toolContext: { sessionID: "ses_other" } })
    expect(other.tasks[0].state).toBe("unknown")
  })
})

describe("controlBuildTask（D3 控制动作）", () => {
  test("suspend 成功 => succeeded；cancel 成功 => succeeded + terminal latch（重复控制幂等）", async () => {
    const dir = repo("control-ok")
    const { ctx } = createFakeCtx({ idPrefix: "ses_ctl" })
    const tc = { sessionID: "ses_front_c1" }
    const r = await submitBuildTask(ctx, userInput(dir), { toolContext: tc })
    if (r.result !== "accepted") throw new Error("submit failed")

    const s = await controlBuildTask(ctx, { action: "suspend", task_handle: r.task_handle }, { toolContext: tc })
    expect(s.action).toBe("suspend")
    expect(s.result).toBe("succeeded")
    expect(JSON.stringify(s)).not.toMatch(NOT_INTERNAL)
    expect((await queryBuildTasks(ctx, { task_handle: r.task_handle }, { toolContext: tc })).tasks[0].state).toBe("suspended")

    // 槽位已释放 ⇒ 同 workRoot 可再 submit 一个新任务；cancel 成功 ⇒ terminal latch
    const r2 = await submitBuildTask(ctx, { ...userInput(dir), goal: "另一个目标" }, { toolContext: tc })
    if (r2.result !== "accepted") throw new Error("submit2 failed")
    const c = await controlBuildTask(ctx, { action: "cancel", task_handle: r2.task_handle }, { toolContext: tc })
    expect(c.action).toBe("cancel")
    expect(c.result).toBe("succeeded")
    expect((await queryBuildTasks(ctx, { task_handle: r2.task_handle }, { toolContext: tc })).tasks[0].state).toBe("terminal")
    const c2 = await controlBuildTask(ctx, { action: "cancel", task_handle: r2.task_handle }, { toolContext: tc })
    expect(c2.result).toBe("succeeded")
  }, { timeout: 30_000 })

  test("证据不足且 force 不可用 => rejected（带 forcedAvailable）；force 成功 => succeeded + verification=unknown + 风险文案", async () => {
    const dir = repo("control-force")
    const { ctx } = createFakeCtx({ idPrefix: "ses_force", interruptNoop: true })
    const tc = { sessionID: "ses_front_c2" }
    const r = await submitBuildTask(ctx, userInput(dir), { toolContext: tc })
    if (r.result !== "accepted") throw new Error("submit failed")

    const c = await controlBuildTask(ctx, { action: "cancel", task_handle: r.task_handle }, { toolContext: tc })
    expect(c.result).toBe("rejected")
    expect(c.forcedAvailable).toBe(true)

    const cf = await controlBuildTask(ctx, { action: "cancel", task_handle: r.task_handle, force: true }, { toolContext: tc })
    expect(cf.result).toBe("succeeded")
    expect(cf.envelopeVerification).toBe("unknown")
    expect(typeof cf.riskText).toBe("string")
  })

  test("非法 action / 伪造 handle / 跨会话 handle => rejected/unknown 不崩", async () => {
    const dir = repo("control-bad")
    const { ctx } = createFakeCtx({ idPrefix: "ses_bad" })
    const tc = { sessionID: "ses_front_c3" }
    const badAction = await controlBuildTask(ctx, { action: "resume", task_handle: "v1_x" }, { toolContext: tc })
    expect(badAction.result).toBe("rejected")

    const badHandle = await controlBuildTask(ctx, { action: "cancel", task_handle: "not-a-handle" }, { toolContext: tc })
    expect(badHandle.result).toBe("rejected")

    const unknownHandle = await controlBuildTask(ctx, { action: "cancel", task_handle: "v1_forged_handle_0000000000000" }, { toolContext: tc })
    expect(["unknown", "rejected"]).toContain(unknownHandle.result)

    const r = await submitBuildTask(ctx, userInput(dir), { toolContext: tc })
    if (r.result !== "accepted") throw new Error("submit failed")
    const cross = await controlBuildTask(ctx, { action: "cancel", task_handle: r.task_handle }, { toolContext: { sessionID: "ses_other" } })
    expect(cross.result).toBe("unknown")
  })
})


describe("submit 分流 / front 身份 / 持久化诊断（治理面修复）", () => {
  test("classifySubmitOutcome：已 claim 且未明确拒绝 ⇒ accepted/accepted_unknown；其余 rejected", () => {
    expect(classifySubmitOutcome({ persisted: true, claimAttempted: true, claimRejected: false, payloadHasSession: true })).toBe("accepted")
    // 占槽/投递后返回 {} 或缺 session_id ⇒ accepted_unknown（不得 rejected）
    expect(classifySubmitOutcome({ persisted: true, claimAttempted: true, claimRejected: false, payloadHasSession: false })).toBe("accepted_unknown")
    expect(classifySubmitOutcome({ persisted: true, claimAttempted: true, claimRejected: true, payloadHasSession: true })).toBe("rejected")
    expect(classifySubmitOutcome({ persisted: false, claimAttempted: false, claimRejected: false, payloadHasSession: true })).toBe("rejected")
  })

  test("缺 front sessionID ⇒ fail-closed（submit rejected / control rejected / query unknown）", async () => {
    const dir = repo("front-missing")
    const { ctx } = createFakeCtx({ idPrefix: "ses_fm" })
    const r = await submitBuildTask(ctx, userInput(dir), {})
    expect(r).toEqual({ result: "rejected", reason: "front_session_missing" })
    const c = await controlBuildTask(ctx, { action: "cancel", task_handle: "v1_forged_handle_0000000000000" }, {})
    expect(c.result).toBe("rejected")
    const q = await queryBuildTasks(ctx, { task_handle: "v1_forged_handle_0000000000000" }, {})
    expect(q.tasks[0].state).toBe("unknown")
  })

  test("update 时记录缺失 ⇒ false + 诊断 update_record_failed", async () => {
    __resetTaskHandlePersistenceDiagnosticsForTest()
    const dir = repo("diag-missing-record")
    await ctxNoopEnsureDir(dir)
    const ok = __taskHandleStoreForTest.updatePersistedTask(dir, "v1_forged_handle_0000000000000", (cur) => cur)
    expect(ok).toBe(false)
    const diag = getTaskHandlePersistenceDiagnostics()
    expect(diag.degraded).toBe(true)
    expect(diag.events.join("\n")).toContain("update_record_failed")
    __resetTaskHandlePersistenceDiagnosticsForTest()
  })

  test("持久化更新失败不静默：control 返回 persistenceDegraded + 诊断 degraded", async () => {
    __resetTaskHandlePersistenceDiagnosticsForTest()
    const dir = repo("diag-degraded")
    const { ctx } = createFakeCtx({ idPrefix: "ses_dg" })
    const tc = { sessionID: "ses_front_dg" }
    const r = await submitBuildTask(ctx, userInput(dir), { toolContext: tc })
    if (r.result !== "accepted") throw new Error("submit failed")
    const storeDir = path.join(dir, ".rddf", "state", "task-handles")
    chmodSync(storeDir, 0o500)
    try {
      const c = await controlBuildTask(ctx, { action: "cancel", task_handle: r.task_handle }, { toolContext: tc })
      expect(c.result).toBe("succeeded")
      expect(c.persistenceDegraded).toBe(true)
      expect(getTaskHandlePersistenceDiagnostics().degraded).toBe(true)
    } finally {
      chmodSync(storeDir, 0o700)
      __resetTaskHandlePersistenceDiagnosticsForTest()
    }
  })
})
