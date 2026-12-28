/**
 * build-side-orchestration 双协议 contract test（ADR-build-side-orchestration Task 3 / AC-4 / AC-5）。
 *
 * 基线 = `docs/front-user-interface-contract.md`（schema_version=3，唯一权威命名处）
 *        + 既有 `tests/front-contract.test.ts` / `tests/front-boundary-guard.test.ts`（V01/V07）。
 * 本文件补 build adapter 特定的双协议契约用例（不另写与规格漂移的第二份清单）：
 *   - D2/D3 关键契约边界（as_of 可选 / schema_version fail-closed / host_observed 写权 / 枚举冲突）
 *   - interrupted 三夹具（suspend / cancel / 来源不明）
 *   - task generation + terminal latch（A 终态→同 session 跑 B→查 A 仍 terminal）
 *   - 真实工具入口准入：旧 dispatch × D3 adapter 争同树 / 两 adapter 争同树 / 真 git worktree /
 *     陈旧回收 / 证据不足且 force 不可用 / 三入口停机守卫 / 并发墓碑 vs resume / force 遇 claim_gen 变化仍拒
 *   - 活跃写入者未排空回滚（拒绝）→ 释放后放行
 * ⚠ 控制结果映射与 role_class 失败分流不再用未接线纯函数（已删除；D9 场景验收层级规则）⇒ 全部走真实入口。
 */
import { afterAll, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

process.env.RDDF_CONSUME_TIMEOUT_MS = "200"
process.env.RDDF_STOP_TIMEOUT_MS = "300"

import {
  LEGACY_OUTCOME_MAPPING,
  isOpaqueTaskHandle,
  validateControlResult,
  validateEnvelope,
  validateProvenanceWrite,
  validateStatus,
  validateSubmitResult,
} from "../lib/front-contract.ts"
import {
  TaskGenerationTracker,
  issueTaskHandle,
  mapInterrupted,
  mapLegacyOutcome,
} from "../lib/build-adapter.ts"
import {
  cancelD3ToolDefinition,
  cancelToolDefinition,
  dispatchD3ToolDefinition,
  dispatchToolDefinition,
  releaseSlotAuthorized,
  setPairFields,
  suspendToolDefinition,
} from "../lib/delegate-async.ts"
import { readPairs, stopGuardAt } from "../lib/delegate-core.ts"

const TMP = mkdtempSync(path.join(tmpdir(), "build-orchestration-contract-"))
process.on("exit", () => rmSync(TMP, { recursive: true, force: true }))

const git = (args: string[], cwd: string) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })

let seq = 0
function repo(name: string): string {
  const dir = path.join(TMP, `${name}-${++seq}`)
  mkdirSync(dir, { recursive: true })
  git(["init", "-q"], dir)
  git(["config", "user.email", "t@t"], dir)
  git(["config", "user.name", "t"], dir)
  writeFileSync(path.join(dir, "a.txt"), "a\n")
  git(["add", "-A"], dir)
  git(["commit", "-qm", "init"], dir)
  return dir
}

interface FakeCtxOpts {
  wait?: "resolve" | "hold"
  interruptNoop?: boolean
  idPrefix?: string
}

function createFakeCtx(opts: FakeCtxOpts = {}) {
  const sessions = new Map<string, any>()
  const waitResolvers: Array<() => void> = []
  let counter = 0
  const ctx: any = {
    session: {
      create: async (input: any) => {
        counter++
        const id = `${opts.idPrefix ?? "ses_bso"}_${counter}`
        sessions.set(id, {
          id,
          agent: input.agent,
          location: { directory: input.location?.directory },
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
        const s = sessions.get(input.sessionID)
        if (!s) throw new Error(`未知 session: ${input.sessionID}`)
        s.messages.push({
          id: input.id ?? `msg_${s.messages.length}`,
          type: "user",
          text: input.text,
          time: { created: Date.now() },
        })
        s.busy = true
        return { id: input.id }
      },
      wait: async (input: any) => {
        if (opts.wait === "hold") {
          await new Promise<void>((res) => waitResolvers.push(res))
        }
        if (!sessions.has(input?.sessionID) && opts.wait === "hold") {
          const e: any = new Error(`Session.NotFoundError: ${input?.sessionID}`)
          e._tag = "Session.NotFoundError"
          throw e
        }
        return {}
      },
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
  const releaseWaits = () => {
    for (const r of waitResolvers.splice(0)) r()
  }
  return { ctx, sessions, releaseWaits }
}

const legacyInput = (dir: string, intent = "fix-readme") => ({
  project_dir: dir,
  task: "把 a.txt 改成 b",
  goal: "改 a.txt",
  goal_key: { intent },
  scope: ["a.txt"],
  acceptance: "a.txt 内容为 b",
})

const payload = (dir: string, extra: Record<string, unknown> = {}) => ({
  project_dir: dir,
  task: "把 a.txt 改成 b",
  goal: "改 a.txt",
  acceptance: "a.txt 内容为 b",
  ...extra,
})

async function run(tool: any, input: any, toolContext: any = { sessionID: "ses_front_test" }): Promise<any> {
  const r = await tool.execute(input, toolContext)
  return JSON.parse(String(r?.content ?? "{}"))
}

async function rejectionMessage(p: Promise<unknown>): Promise<string> {
  try {
    await p
    return ""
  } catch (e: any) {
    return String(e?.message ?? e)
  }
}

const handleFiles = (dir: string): string[] => {
  const d = path.join(dir, ".rddf", "state", "task-handles")
  return existsSync(d) ? readdirSync(d).filter((f) => f.endsWith(".json")) : []
}

const waitForGuard = async (stateRoot: string, workRoot: string) => {
  const end = Date.now() + 2000
  while (Date.now() < end) {
    if (stopGuardAt(stateRoot, workRoot)) return
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error("stop guard not set in time")
}

function envelope(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schema_version: 3,
    user_outcome: "completed",
    terminal: true,
    summary: "done",
    decisions: [],
    open_questions: [],
    risks: [],
    needs_user_decision: [],
    verification: "verified",
    provenance: "backend_self_report",
    observed_at: "2026-12-24T00:00:00Z",
    ...overrides,
  }
}

function needItem(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    public_correlation_id: "q-1",
    question: "continue?",
    options: [{ label: "yes", cost: "none" }],
    requested_action: "dispatch next node",
    requested_scope: "worktree W1",
    expires_at: "2026-12-25T00:00:00Z",
    ...overrides,
  }
}

describe("AC-4 双协议契约基线（D2 信封 / D3 控制）", () => {
  test("D2: schema_version=3 必备且 v1/v2/未知 fail-closed；as_of 可选（缺省=observed_at）", () => {
    expect(validateEnvelope(envelope()).ok).toBe(true) // as_of omitted => passes
    expect(validateEnvelope(envelope({ as_of: "2026-12-24T00:00:00Z" })).ok).toBe(true)
    expect(validateEnvelope(envelope({ as_of: "not-a-date" })).errors).toContain("invalid_as_of")
    const noVer = envelope()
    delete noVer.schema_version
    expect(validateEnvelope(noVer).errors).toContain("missing_field:schema_version")
    expect(validateEnvelope(envelope({ schema_version: 1 })).errors).toContain("unknown_schema_version:1")
    expect(validateEnvelope(envelope({ schema_version: 2 })).errors).toContain("unknown_schema_version:2")
    expect(validateEnvelope(envelope({ schema_version: 99 })).errors).toContain("unknown_schema_version:99")
    expect(validateEnvelope(envelope({ observed_at: "bad" })).errors).toContain("invalid_observed_at")
    // V27 ⑤ 同构：非 build mock 的 v3 信封（无 delivery_evidence / 为 null）通过
    expect(validateEnvelope(envelope()).ok).toBe(true)
    expect(validateEnvelope(envelope({ delivery_evidence: null })).ok).toBe(true)
  })

  test("D2: 未知字段忽略；枚举冲突 fail-closed；信封不是授权", () => {
    expect(validateEnvelope(envelope({ authorized: true, extra: "x" })).ok).toBe(true)
    expect(
      validateEnvelope(envelope({ terminal: true, needs_user_decision: [needItem()] })).errors,
    ).toContain("conflict_terminal_needs_user_decision")
    expect(
      validateEnvelope(envelope({ user_outcome: "needs_user_decision", terminal: false, verification: "not_applicable" }))
        .errors,
    ).toContain("conflict_needs_user_decision_empty")
    expect(
      validateEnvelope(envelope({ verification: "not_applicable", user_outcome: "completed" })).errors,
    ).toContain("conflict_verification_not_applicable_for_delivery")
  })

  test("D2: host_observed 写权负向（仅 host/插件可写；backend 自报无效）", () => {
    expect(validateProvenanceWrite("host_observed", "backend")).toBe(false)
    expect(validateProvenanceWrite("host_observed", "host")).toBe(true)
    expect(validateProvenanceWrite("backend_self_report", "backend")).toBe(true)
  })

  test("D3: submit accepted(bad handle) / rejected(no handle) / busy=>rejected / status & control enums", () => {
    const h = issueTaskHandle()
    expect(isOpaqueTaskHandle(h)).toBe(true)
    expect(validateSubmitResult({ result: "accepted", task_handle: h }).ok).toBe(true)
    expect(validateSubmitResult({ result: "accepted", task_handle: "bad handle" }).errors).toContain(
      "accepted_invalid_task_handle",
    )
    expect(validateSubmitResult({ result: "rejected", reason: "slot occupied" }).ok).toBe(true)
    expect(validateSubmitResult({ result: "rejected", task_handle: h, reason: "x" }).errors).toContain(
      "rejected_must_not_have_task_handle",
    )
    expect(LEGACY_OUTCOME_MAPPING.busy).toEqual({ submit: "rejected" })
    for (const s of ["accepted", "running", "suspended", "terminal", "unknown"]) {
      expect(validateStatus({ state: s }).ok).toBe(true)
    }
    expect(validateControlResult({ action: "cancel", result: "unknown" }).ok).toBe(true)
    expect(validateControlResult({ action: "cancel", result: "partial" }).ok).toBe(false)
  })
})

describe("AC-5 build 特定：interrupted 三夹具（不得凭字符串独立判终态）", () => {
  test("suspend-interrupted => suspended / terminal=false；cancel-interrupted => terminal failed；来源不明 => unknown", () => {
    expect(mapLegacyOutcome({ outcome: "interrupted", interruptedSource: "suspend" })).toEqual({
      d3State: "suspended",
      terminal: false,
    })
    expect(mapLegacyOutcome({ outcome: "interrupted", interruptedSource: "cancel" })).toEqual({
      d3State: "terminal",
      terminal: true,
      user_outcome: "failed",
      verification: "unknown",
    })
    expect(mapLegacyOutcome({ outcome: "interrupted" })).toEqual({ d3State: "unknown" })
    expect(mapInterrupted("unknown").envelope).toBeNull()
    // 同一条 interrupted 证据：source 不同 ⇒ 结局不同（判别力）
    const a = mapLegacyOutcome({ outcome: "interrupted", interruptedSource: "suspend" })
    const b = mapLegacyOutcome({ outcome: "interrupted", interruptedSource: "cancel" })
    expect(a.terminal).not.toBe(b.terminal)
  })
})

describe("AC-5 build 特定：task generation + terminal latch", () => {
  test("A terminal -> same session task B running -> query A still terminal（不复活）", () => {
    const t = new TaskGenerationTracker()
    const a = t.create("ses-front-1")
    t.markRunning(a.handle)
    t.markTerminal(a.handle)
    const b = t.create("ses-front-1")
    expect(t.markRunning(b.handle)).toBe(true)
    expect(t.status(b.handle, "active")).toBe("running")
    expect(t.status(a.handle, "idle")).toBe("terminal")
    expect(t.status(a.handle, "active")).toBe("terminal")
    expect(t.markRunning(a.handle)).toBe(false) // plate latch irreversible
  })
})

describe("AC-5 / AC-3 真实工具入口：唯一原子准入点（旧 dispatch / D3 dispatch / 真 worktree / 陈旧回收）", () => {
  test("旧 dispatch × D3 adapter 争同树：旧工具入口先占 ⇒ D3 dispatch 拒绝（无 handle、无残留记录）；反向旧入口报错", async () => {
    const dir = repo("entries-legacy-first")
    const { ctx } = createFakeCtx({ idPrefix: "ses_lf" })
    const tcLegacy = { sessionID: "ses_front_legacy" }
    const tcD3 = { sessionID: "ses_front_d3" }

    // ① 旧工具入口（真实 `dispatchToolDefinition`）先占
    const legacy = await run(dispatchToolDefinition(ctx), legacyInput(dir, "goal-a"), tcLegacy)
    expect(typeof legacy.session_id).toBe("string")
    expect(readPairs(dir)[legacy.session_id].state).toBe("active")

    // ② D3 入口（真实 `dispatchD3ToolDefinition`）同树 ⇒ 被拒（不排队、无 handle、无记录残留）
    const d3 = await run(dispatchD3ToolDefinition(ctx), payload(dir), tcD3)
    expect(d3.result).toBe("rejected")
    expect("task_handle" in d3).toBe(false)
    expect(handleFiles(dir)).toEqual([])
    expect(readPairs(dir)[legacy.session_id].state).toBe("active")

    // ③ 反向：D3 入口先占 ⇒ 旧入口报错（含占槽者 id）
    const dir2 = repo("entries-d3-first")
    const { ctx: ctx2, sessions: sessions2 } = createFakeCtx({ idPrefix: "ses_df" })
    const d3First = await run(dispatchD3ToolDefinition(ctx2), payload(dir2), tcD3)
    expect(d3First.result).toBe("accepted")
    expect(isOpaqueTaskHandle(d3First.task_handle)).toBe(true)
    const d3SessionId = [...sessions2.keys()][0]
    const msg = await rejectionMessage(
      Promise.resolve().then(() => dispatchToolDefinition(ctx2).execute(legacyInput(dir2, "goal-b"), tcLegacy)),
    )
    expect(msg).toContain(d3SessionId)
  }, { timeout: 30_000 })

  test("两 adapter 争同树（真实 D3 dispatch 入口）：仅一个准入", async () => {
    const dir = repo("entries-two-d3")
    const { ctx } = createFakeCtx({ idPrefix: "ses_two" })
    const a = await run(dispatchD3ToolDefinition(ctx), payload(dir), { sessionID: "ses_front_a" })
    expect(a.result).toBe("accepted")
    const b = await run(dispatchD3ToolDefinition(ctx), payload(dir, { goal: "另一个目标" }), { sessionID: "ses_front_b" })
    expect(b.result).toBe("rejected")
    expect("task_handle" in b).toBe(false)
    expect(handleFiles(dir).filter((f) => f === `${a.task_handle}.json`).length).toBe(1)
    expect(handleFiles(dir).length).toBe(1) // 被拒那次的预留记录已清理
  }, { timeout: 30_000 })

  test("真 git worktree：不同 workRoot 可各自准入（共享 stateRoot 落点），同树仍互斥", async () => {
    const main = repo("entries-wt-main")
    const wt = path.join(TMP, `entries-wt-linked-${++seq}`)
    git(["worktree", "add", wt, "-b", "linked-branch"], main)
    const { ctx } = createFakeCtx({ idPrefix: "ses_wt" })
    const tc = { sessionID: "ses_front_wt" }

    const a = await run(dispatchD3ToolDefinition(ctx), payload(main), tc)
    expect(a.result).toBe("accepted")
    const b = await run(dispatchD3ToolDefinition(ctx), payload(wt, { goal: "另一个目标" }), tc)
    expect(b.result).toBe("accepted")
    // 同 repo 共享 stateRoot ⇒ 两 handle 落主仓 .rddf/state/task-handles
    expect(handleFiles(main)).toContain(`${a.task_handle}.json`)
    expect(handleFiles(main)).toContain(`${b.task_handle}.json`)
    expect(handleFiles(wt)).toEqual([])
    const pairs = readPairs(main)
    expect(pairs[[...Object.keys(pairs)].find((k) => pairs[k].work_root === main)!]).toBeTruthy()
    expect(pairs[[...Object.keys(pairs)].find((k) => pairs[k].work_root === wt)!]).toBeTruthy()
    // 同一 workRoot 仍互斥
    const c = await run(dispatchD3ToolDefinition(ctx), payload(main, { goal: "第三个目标" }), tc)
    expect(c.result).toBe("rejected")
  }, { timeout: 30_000 })

  test("陈旧回收（真实入口）：active holder 确认空闲 ⇒ 下一次准入 reconcile 放行", async () => {
    const dir = repo("entries-stale")
    const { ctx, sessions } = createFakeCtx({ idPrefix: "ses_stale" })
    const tc = { sessionID: "ses_front_stale" }
    const a = await run(dispatchD3ToolDefinition(ctx), payload(dir), tc)
    expect(a.result).toBe("accepted")
    // 后端确认空闲（不再占槽）⇒ 下一次准入 reconcile 翻转旧条目并放行
    const s = sessions.get([...sessions.keys()][0])!
    s.busy = false
    s.idle = Date.now() + 1000
    const b = await run(dispatchD3ToolDefinition(ctx), payload(dir, { goal: "另一个目标" }), tc)
    expect(b.result).toBe("accepted")
    const pairs = readPairs(dir)
    const states = Object.values(pairs).map((p: any) => p.state)
    expect(states).toContain("idle")
    expect(states.filter((st) => st === "active" || st === "dispatching").length).toBe(1)
  }, { timeout: 30_000 })

  test("证据不足且 force 不可用 ⇒ 真实 cancel 入口 rejected（带 force 出口提示），槽位保持占用", async () => {
    const dir = repo("ctl-evidence-insufficient")
    const { ctx } = createFakeCtx({ interruptNoop: true, idPrefix: "ses_evi" })
    const tc = { sessionID: "ses_front_evi" }
    const a = await run(dispatchD3ToolDefinition(ctx), payload(dir), tc)
    expect(a.result).toBe("accepted")

    const c = await run(cancelD3ToolDefinition(ctx), { task_handle: a.task_handle }, tc)
    expect(c.action).toBe("cancel")
    expect(c.result).toBe("rejected")
    expect(c.forcedAvailable).toBe(true)
    expect(c.result).not.toBe("succeeded")
    // 槽位仍被占 ⇒ 新准入拒绝
    const pairs = readPairs(dir)
    expect(Object.values(pairs).some((p: any) => p.state === "active")).toBe(true)
    const second = await run(dispatchD3ToolDefinition(ctx), payload(dir, { goal: "另一个目标" }), tc)
    expect(second.result).toBe("rejected")
  }, { timeout: 30_000 })
})

describe("AC-2 三入口停机守卫（真实入口：fresh dispatch / D3 dispatch / dispatch(resume)）", () => {
  test("停机确认窗口内三入口均被拒（文案含“正在停机”/用户级 stop_in_progress），窗口释放后恢复", async () => {
    const dir = repo("stop-guard-entries")
    const { ctx, releaseWaits } = createFakeCtx({ wait: "hold", idPrefix: "ses_sg" })
    const tc = { sessionID: "ses_front_sg" }
    const a = await run(dispatchToolDefinition(ctx), legacyInput(dir, "goal-a"), tc)
    expect(typeof a.session_id).toBe("string")

    // 起一个 suspend：进入停机守卫后卡在 wait（hold）⇒ 守卫窗口持续
    const suspP = Promise.resolve().then(() => run(suspendToolDefinition(ctx), { session_id: a.session_id }, tc))
    await waitForGuard(dir, dir)
    try {
      // ① fresh legacy dispatch
      const freshMsg = await rejectionMessage(
        Promise.resolve().then(() => dispatchToolDefinition(ctx).execute(legacyInput(dir, "goal-fresh"), tc)),
      )
      expect(freshMsg).toContain("正在停机")
      // ② D3 dispatch（当前注册面）：用户级 rejected + stop_in_progress，无 handle
      const d3 = await run(dispatchD3ToolDefinition(ctx), payload(dir, { goal: "另一个目标" }), tc)
      expect(d3.result).toBe("rejected")
      expect(d3.reason).toBe("stop_in_progress")
      expect("task_handle" in d3).toBe(false)
      // ③ dispatch(resume)
      const resumeMsg = await rejectionMessage(
        Promise.resolve().then(() =>
          dispatchToolDefinition(ctx).execute(
            { ...legacyInput(dir, "goal-a"), resume_session: a.session_id },
            tc,
          ),
        ),
      )
      expect(resumeMsg).toContain("正在停机")
    } finally {
      releaseWaits()
    }
    const susp = await suspP
    expect(susp.suspended).toBe(true)
    expect(stopGuardAt(dir, dir)).toBeUndefined()
    // 窗口释放后同树可再派发
    const after = await run(dispatchD3ToolDefinition(ctx), payload(dir, { goal: "另一个目标" }), tc)
    expect(after.result).toBe("accepted")
  }, { timeout: 30_000 })
})

describe("AC-2 / V26 并发墓碑 vs resume（不得复活）与 force 遇 claim_gen 变化仍拒", () => {
  test("并发墓碑 vs resume：resume 校验通过后槽位被并发墓碑 ⇒ 本次 resume 拒绝且墓碑不复活", async () => {
    const dir = repo("concurrent-tomb-resume")
    const { ctx, sessions } = createFakeCtx({ idPrefix: "ses_ctr" })
    const tc = { sessionID: "ses_front_ctr" }
    const a = await run(dispatchToolDefinition(ctx), legacyInput(dir, "goal-a"), tc)
    const sid = a.session_id
    // 让目标可 resume（空闲）且有 pair 登记（active）
    const s = sessions.get(sid)!
    s.busy = false
    s.idle = Date.now() + 1000
    expect(readPairs(dir)[sid].state).toBe("active")

    // 在 resume 校验（读 pair / 判活）之后、claimSlot 之前注入墓碑（模拟并发 cancel 胜出）
    let injected = false
    const origList = ctx.session.list
    ctx.session.list = async (input: any) => {
      const res = await origList(input)
      if (!injected) {
        injected = true
        setPairFields(dir, sid, { state: "tombstone" })
      }
      return res
    }
    const before = sessions.size
    await expect(
      Promise.resolve().then(() =>
        dispatchToolDefinition(ctx).execute({ ...legacyInput(dir, "goal-a"), resume_session: sid }, tc),
      ),
    ).rejects.toThrow()
    expect(injected).toBe(true)
    expect(readPairs(dir)[sid].state).toBe("tombstone")
    expect(sessions.size).toBe(before) // 未新建后端 / 未复活
    expect(Object.values(readPairs(dir)).filter((p: any) => p.state === "active" || p.state === "dispatching").length).toBe(0)
  }, { timeout: 30_000 })

  test("force 只跳证据门、不跳授权门：wait 期间 claim_gen 变化 ⇒ 仍拒（不墓碑、不放槽）", async () => {
    const dir = repo("force-claim-gen")
    const { ctx, sessions } = createFakeCtx({ interruptNoop: true, idPrefix: "ses_fcg" })
    const tc = { sessionID: "ses_front_fcg" }
    const a = await run(dispatchToolDefinition(ctx), legacyInput(dir, "goal-a"), tc)
    const sid = a.session_id
    const gen0 = Number(readPairs(dir)[sid].claim_gen ?? 0)

    // 停机确认窗口内归属版本变化（并发认领 / reconcile）⇒ 释放前脚必须比对 claim_gen
    let bumped = false
    const origWait = ctx.session.wait
    ctx.session.wait = async (input: any) => {
      if (!bumped) {
        bumped = true
        setPairFields(dir, sid, { claim_gen: gen0 + 1 })
      }
      return origWait(input)
    }
    const r = await run(cancelToolDefinition(ctx), { session_id: sid, force: true }, tc)
    expect(bumped).toBe(true)
    expect(r.state).not.toBe("tombstone")
    expect(r.reason).toBe("slot_reclaimed")
    expect(readPairs(dir)[sid].state).toBe("active")
    expect(Object.values(readPairs(dir)).some((p: any) => p.state === "tombstone")).toBe(false)
    // 槽位仍被占 ⇒ 新准入拒绝
    expect(sessions.has(sid)).toBe(true)
    const second = await run(dispatchD3ToolDefinition(ctx), payload(dir, { goal: "另一个目标" }), tc)
    expect(second.result).toBe("rejected")
  }, { timeout: 30_000 })
})

describe("AC-5 build 特定：活跃写入者未排空 => 新准入拒绝；授权释放（排空）后放行", () => {
  test("真实 D3 dispatch：未排空 ⇒ 新准入拒绝；授权释放到 suspended 后放行", async () => {
    const dir = repo("rollback-drain-gate")
    const { ctx } = createFakeCtx({ idPrefix: "ses_dr" })
    const tc = { sessionID: "ses_front_dr" }
    const a = await run(dispatchD3ToolDefinition(ctx), payload(dir), tc)
    expect(a.result).toBe("accepted")
    const sid = [...Object.keys(readPairs(dir))][0]
    expect(readPairs(dir)[sid].state).toBe("active")
    // 未排空 ⇒ 新准入拒绝（回滚前必须先停止新提交并排空）
    const blocked = await run(dispatchD3ToolDefinition(ctx), payload(dir, { goal: "另一个目标" }), tc)
    expect(blocked.result).toBe("rejected")
    // 排空：授权释放到 suspended（归属版本匹配）
    const gen = Number(readPairs(dir)[sid].claim_gen ?? 0)
    const rel = releaseSlotAuthorized({
      pairRoot: dir,
      sessionID: sid,
      expectedGen: gen,
      expectedStates: ["active"],
      newState: "suspended",
    })
    expect(rel.ok).toBe(true)
    expect(readPairs(dir)[sid].state).toBe("suspended")
    // 排空后放行
    const allowed = await run(dispatchD3ToolDefinition(ctx), payload(dir, { goal: "另一个目标" }), tc)
    expect(allowed.result).toBe("accepted")
  }, { timeout: 30_000 })
})
