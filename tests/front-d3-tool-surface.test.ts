/**
 * front 工具面的 **D3 协议形状**（ADR-build-side-orchestration D12 · 切换批）。
 *
 * 钉四件事：
 * 1. **入参面 = 用户级载荷**（`project_dir` / `task` / `goal` / `acceptance` / `idempotency_key?`
 *    + 用户授权/确认面 `grants` / `remove`）；build 内部字段**不在 schema 里**，且**注入不被采信**。
 * 2. **出参面 = D3**：submit `{result, task_handle}`、status `{task_handle, state, observed_at, summary}`、
 *    control `{action, result}`；**不出现** build 内部标识与旧 reason 码。
 * 3. **安全语义不回退**：post-submit 未知不得 `rejected`；证据不足不得假装成功；
 *    终态后重复控制幂等；伪造/截断/跨会话 handle ⇒ `unknown`/`rejected` 不崩。
 * 4. **注册面仍是 5 个工具**（不新增 `task`/`status` 工具；`resume` 不进控制动作闭集）。
 *
 * 真源：`docs/adr/ADR-build-side-orchestration.md` D12；命名权威：`docs/front-user-interface-contract.md`。
 * 运行：bun test tests/
 */
import { afterAll, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

process.env.RDDF_CONSUME_TIMEOUT_MS = "200"
process.env.RDDF_STOP_TIMEOUT_MS = "300"

// ⚠ 导入的是 **D3 形状**的工具定义（`dispatchD3ToolDefinition` 等）—— 它们**当前未注册**
//   （切面未生效；见 `.rddf/reviews/front-switch-readiness.md` §5）⇒ 本文件直接调用它们来钉住契约面。
import {
  cancelD3ToolDefinition,
  controlShapeOrUnknown,
  dispatchD3ToolDefinition,
  sessionsD3ToolDefinition,
  submitAndWaitBuildTask,
  suspendD3ToolDefinition,
} from "../lib/delegate-async.ts"
import { CONTROL_ACTIONS, isOpaqueTaskHandle, validateControlResult, validateEnvelope, validateStatus } from "../lib/front-contract.ts"

const TMP = mkdtempSync(path.join(tmpdir(), "front-d3-surface-"))

const git = (args: string[], cwd: string) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })

function repo(name: string, withArch = false): string {
  const dir = path.join(TMP, name)
  mkdirSync(dir, { recursive: true })
  git(["init", "-q"], dir)
  git(["config", "user.email", "t@t"], dir)
  git(["config", "user.name", "t"], dir)
  writeFileSync(path.join(dir, "a.txt"), "a\n")
  if (withArch) {
    mkdirSync(path.join(dir, "docs", "adr"), { recursive: true })
    writeFileSync(path.join(dir, "docs", "adr", "ADR-x.md"), "# ADR-x\n\nStatus: Draft\n")
  }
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
          : { idle: s.busy ? 0 : s.idle || Date.now(), updated: s.updated, ...(s.busy ? { busy: Date.now() } : {}) }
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

const payload = (dir: string, extra: Record<string, unknown> = {}) => ({
  project_dir: dir,
  task: "把 a.txt 改成 b",
  goal: "改 a.txt",
  acceptance: "a.txt 内容为 b",
  ...extra,
})

async function runTool(tool: any, input: any, toolContext: any): Promise<any> {
  const r = await tool.execute(input, toolContext)
  return JSON.parse(String(r?.content ?? "{}"))
}

const pairOf = (dir: string): any => {
  const p = path.join(dir, ".rddf", "state", "pair.json")
  try {
    return JSON.parse(readFileSync(p, "utf8")).pairs ?? {}
  } catch {
    return {}
  }
}

/** 旧内部 reason 码 / build 内部标识（不得出现在 front 可见出参面）。 */
const INTERNAL_LEAK = /ses_|run_id|node_id|role_class|pipeline_check|supersedes|slot_already_released|wait_no_op|cancel_pending|stop_judge|claim_gen|session_id|goal_key|dispatch_id/

afterAll(() => rmSync(TMP, { recursive: true, force: true }))

describe("D3 工具面 · 入参 = 用户级载荷（内部字段不进 schema、注入不被采信）", () => {
  test("四个工具的 schema 不声明 build 内部字段", () => {
    const internal = ["agent", "scope", "role_class", "base", "goal_key", "plan_ref", "resume_session", "constraints", "kind"]
    for (const tool of [dispatchD3ToolDefinition({} as any), sessionsD3ToolDefinition({} as any), suspendD3ToolDefinition({} as any), cancelD3ToolDefinition({} as any)]) {
      const props = Object.keys(tool.input?.properties ?? {})
      for (const bad of internal) expect(props, `${tool.name} 的 schema 出现了内部字段 ${bad}`).not.toContain(bad)
      expect(tool.input?.additionalProperties).toBe(false)
    }
  })

  test("dispatch 的入参 = 用户级载荷 + 用户授权/确认面", () => {
    const props = dispatchD3ToolDefinition({} as any).input?.properties ?? {}
    expect(Object.keys(props).sort()).toEqual(["acceptance", "goal", "grants", "idempotency_key", "project_dir", "remove", "task"])
    expect(dispatchD3ToolDefinition({} as any).input?.required?.sort()).toEqual(["acceptance", "goal", "project_dir", "task"])
  })

  test("注入内部字段不被采信（role_class/scope/goal_key 一律按编译默认值）", async () => {
    const dir = repo("inject", true)
    const { ctx } = createFakeCtx({ idPrefix: "ses_inject" })
    const r = await runTool(
      dispatchD3ToolDefinition(ctx),
      payload(dir, { role_class: "architect", scope: ["docs/adr"], goal_key: { intent: "injected" }, agent: "plan", base: "HEAD~1" }),
      { sessionID: "ses_front_inject" },
    )
    expect(r.result).toBe("accepted")
    const pairs = pairOf(dir)
    const entry = Object.values(pairs)[0] as any
    // 注入的 role_class 未被采信 ⇒ 仍是默认 builder
    expect(entry?.role_class ?? "builder").toBe("builder")
    // 注入的 goal_key 未被采信 ⇒ intent 由 goal 派生（kebab slug）
    expect(entry?.goal_key?.intent).toBe("a-txt")
    expect(entry?.goal_key?.intent).not.toBe("injected")
  })

  test("注册面 = 5 个工具（4 个 D3 形状 + 同步 delegate；不新增 task/status 工具；resume 不进控制动作闭集）", () => {
    const source = readFileSync(path.join(import.meta.dir, "..", "plugins", "delegate.ts"), "utf8")
    const registered = [...source.matchAll(/editor\.add\((\w+)\(/g)].map((m) => m[1])
    // ⚠ **切面已生效**（D12 切换批，2026-12-27）⇒ 注册面 = 4 个 `*D3ToolDefinition` + 同步 `delegateToolDefinition`
    //   （旧形状实现 `*ToolDefinition` 降为**回滚路径**，不再注册）。
    expect(registered.sort()).toEqual([
      "cancelD3ToolDefinition",
      "delegateToolDefinition",
      "dispatchD3ToolDefinition",
      "sessionsD3ToolDefinition",
      "suspendD3ToolDefinition",
    ])
    expect(CONTROL_ACTIONS).not.toContain("resume")
  })
})

describe("D3 工具面 · dispatch（D3 submit）", () => {
  test("受理 ⇒ {result:'accepted', task_handle}（合法 opaque token）", async () => {
    const dir = repo("submit-accepted")
    const { ctx } = createFakeCtx({ idPrefix: "ses_d3s" })
    const r = await runTool(dispatchD3ToolDefinition(ctx), payload(dir), { sessionID: "ses_front_s1" })
    expect(r.result).toBe("accepted")
    expect(isOpaqueTaskHandle(r.task_handle)).toBe(true)
    expect(Object.keys(r).sort()).toEqual(["result", "task_handle"])
    expect(JSON.stringify(r)).not.toMatch(INTERNAL_LEAK)
  })

  test("被拒 ⇒ {result:'rejected', reason}（无 handle、不排队）", async () => {
    const dir = repo("submit-rejected")
    const { ctx } = createFakeCtx({ idPrefix: "ses_d3r" })
    const r = await runTool(dispatchD3ToolDefinition(ctx), { project_dir: dir, task: "t", goal: "g" }, { sessionID: "ses_front_s2" })
    expect(r.result).toBe("rejected")
    expect(typeof r.reason).toBe("string")
    expect("task_handle" in r).toBe(false)
  })

  test("post-submit 未知（投递失败）⇒ 仍 accepted + handle（不得 rejected）", async () => {
    const dir = repo("submit-unknown")
    const { ctx } = createFakeCtx({ idPrefix: "ses_d3u", promptThrow: true })
    const r = await runTool(dispatchD3ToolDefinition(ctx), payload(dir), { sessionID: "ses_front_s3" })
    expect(r.result).toBe("accepted")
    expect(isOpaqueTaskHandle(r.task_handle)).toBe(true)
  })

  test("`remove` 是确认面而非删除动作：异步面**不代为删除**后端 session（如实钉住该功能差异）", async () => {
    const dir = repo("submit-remove")
    const { ctx, sessions } = createFakeCtx({ idPrefix: "ses_d3rm" })
    const r = await runTool(dispatchD3ToolDefinition(ctx), payload(dir, { remove: true }), { sessionID: "ses_front_s4" })
    expect(r.result).toBe("accepted")
    // 异步派发即返回 ⇒ 宿主侧没有「完成」钩子 ⇒ 后端 session **仍在**（清理走 cancel + remove）
    expect(sessions.size).toBe(1)
    const d = dispatchD3ToolDefinition({} as any)
    expect(String(d.input?.properties?.remove?.description ?? "")).toContain("不代为删除")
  })
})

describe("D3 工具面 · sessions（D3 status 只读面）", () => {
  test("无参 = 名册；带标识 = 单任务；出参键集固定且不含内部标识", async () => {
    const dir = repo("status-roster")
    const { ctx } = createFakeCtx({ idPrefix: "ses_d3t" })
    const tc = { sessionID: "ses_front_t1" }
    const submitted = await runTool(dispatchD3ToolDefinition(ctx), payload(dir), tc)
    expect(submitted.result).toBe("accepted")

    const roster = await runTool(sessionsD3ToolDefinition(ctx), {}, tc)
    expect(Array.isArray(roster.tasks)).toBe(true)
    expect(roster.tasks.length).toBeGreaterThanOrEqual(1)
    const item = roster.tasks.find((t: any) => t.task_handle === submitted.task_handle)
    expect(item).toBeTruthy()
    expect(Object.keys(item).sort()).toEqual(["observed_at", "state", "summary", "task_handle"])
    expect(validateStatus(item).ok).toBe(true)
    expect(JSON.stringify(roster)).not.toMatch(INTERNAL_LEAK)

    const single = await runTool(sessionsD3ToolDefinition(ctx), { task_handle: submitted.task_handle }, tc)
    expect(single.tasks.length).toBe(1)
    expect(single.tasks[0].task_handle).toBe(submitted.task_handle)
  })

  test("伪造 / 截断 / 未知版本 / 跨会话标识 ⇒ unknown（不崩）", async () => {
    const dir = repo("status-unknown")
    const { ctx } = createFakeCtx({ idPrefix: "ses_d3b" })
    const tc = { sessionID: "ses_front_t2" }
    const submitted = await runTool(dispatchD3ToolDefinition(ctx), payload(dir), tc)
    expect(submitted.result).toBe("accepted")

    for (const bad of ["not-a-handle", "v1_forged_handle_0000000000000", "v2_aaaaaaaaaaaaaaaaaaaaaaaaaaaa", "v1_short"]) {
      const q = await runTool(sessionsD3ToolDefinition(ctx), { task_handle: bad }, tc)
      expect(q.tasks.length).toBe(1)
      expect(q.tasks[0].state).toBe("unknown")
    }
    const cross = await runTool(sessionsD3ToolDefinition(ctx), { task_handle: submitted.task_handle }, { sessionID: "ses_other" })
    expect(cross.tasks[0].state).toBe("unknown")
  })
})

describe("D3 工具面 · suspend / cancel（D3 控制动作）", () => {
  test("暂停成功 ⇒ {action:'suspend', result:'succeeded'}；出参不含旧 reason 码", async () => {
    const dir = repo("ctl-suspend")
    const { ctx } = createFakeCtx({ idPrefix: "ses_d3c" })
    const tc = { sessionID: "ses_front_c1" }
    const submitted = await runTool(dispatchD3ToolDefinition(ctx), payload(dir), tc)
    expect(submitted.result).toBe("accepted")

    const s = await runTool(suspendD3ToolDefinition(ctx), { task_handle: submitted.task_handle }, tc)
    expect(s.action).toBe("suspend")
    expect(s.result).toBe("succeeded")
    expect(validateControlResult(s).ok).toBe(true)
    expect(JSON.stringify(s)).not.toMatch(INTERNAL_LEAK)

    const q = await runTool(sessionsD3ToolDefinition(ctx), { task_handle: submitted.task_handle }, tc)
    expect(q.tasks[0].state).toBe("suspended")
  })

  test("终止成功 ⇒ succeeded；终态后重复控制幂等", async () => {
    const dir = repo("ctl-cancel")
    const { ctx } = createFakeCtx({ idPrefix: "ses_d3k" })
    const tc = { sessionID: "ses_front_c2" }
    const submitted = await runTool(dispatchD3ToolDefinition(ctx), payload(dir), tc)
    expect(submitted.result).toBe("accepted")

    const c = await runTool(cancelD3ToolDefinition(ctx), { task_handle: submitted.task_handle }, tc)
    expect(c.action).toBe("cancel")
    expect(c.result).toBe("succeeded")
    expect(validateControlResult(c).ok).toBe(true)
    expect(JSON.stringify(c)).not.toMatch(INTERNAL_LEAK)

    const q = await runTool(sessionsD3ToolDefinition(ctx), { task_handle: submitted.task_handle }, tc)
    expect(q.tasks[0].state).toBe("terminal")

    const again = await runTool(cancelD3ToolDefinition(ctx), { task_handle: submitted.task_handle }, tc)
    expect(again.result).toBe("succeeded")
  }, { timeout: 30_000 })

  test("证据不足且 force 不可用 ⇒ rejected（带 force 出口提示）；force ⇒ succeeded + 风险文案 + verification=unknown", async () => {
    const dir = repo("ctl-force")
    const { ctx } = createFakeCtx({ idPrefix: "ses_d3f", interruptNoop: true })
    const tc = { sessionID: "ses_front_c3" }
    const submitted = await runTool(dispatchD3ToolDefinition(ctx), payload(dir), tc)
    expect(submitted.result).toBe("accepted")

    const refused = await runTool(cancelD3ToolDefinition(ctx), { task_handle: submitted.task_handle }, tc)
    expect(refused.result).toBe("rejected")
    expect(refused.forcedAvailable).toBe(true)
    expect(JSON.stringify(refused)).not.toMatch(INTERNAL_LEAK)

    const forced = await runTool(cancelD3ToolDefinition(ctx), { task_handle: submitted.task_handle, force: true }, tc)
    expect(forced.result).toBe("succeeded")
    expect(forced.envelopeVerification).toBe("unknown")
    expect(typeof forced.riskText).toBe("string")
    expect(forced.riskText.length).toBeGreaterThan(0)
  }, { timeout: 30_000 })

  test("伪造 / 跨会话标识 ⇒ rejected/unknown（不崩、不放槽）", async () => {
    const dir = repo("ctl-bad")
    const { ctx } = createFakeCtx({ idPrefix: "ses_d3x" })
    const tc = { sessionID: "ses_front_c4" }
    const submitted = await runTool(dispatchD3ToolDefinition(ctx), payload(dir), tc)
    expect(submitted.result).toBe("accepted")

    const bad = await runTool(cancelD3ToolDefinition(ctx), { task_handle: "not-a-handle" }, tc)
    expect(["rejected", "unknown"]).toContain(bad.result)
    const forged = await runTool(cancelD3ToolDefinition(ctx), { task_handle: "v1_forged_handle_0000000000000" }, tc)
    expect(["rejected", "unknown"]).toContain(forged.result)
    const cross = await runTool(cancelD3ToolDefinition(ctx), { task_handle: submitted.task_handle }, { sessionID: "ses_other" })
    expect(["rejected", "unknown"]).toContain(cross.result)
  })

  test("控制结果与 D3 状态面**必须一致**：暂停后再终止 ⇒ 目标态真终止（墓碑）⇒ succeeded 且状态面转 terminal", async () => {
    // ADR D13.1：目标态 D3 控制路径的 `cancel` 对 `suspended` 条目**真终止**（墓碑）⇒
    // 控制结果 `succeeded` + 状态面转 `terminal`（两者一致）。
    // ⚠ **legacy 注册路径不受此影响**（仍 S5 幂等 no-op、不墓碑）⇒ 隔离断言见
    //   `tests/delegate-async.test.ts` AC13b（同一实现、开关开/关两条路径）。
    const dir = repo("ctl-suspend-then-cancel")
    const { ctx } = createFakeCtx({ idPrefix: "ses_d3sc" })
    const tc = { sessionID: "ses_front_c5" }
    const submitted = await runTool(dispatchD3ToolDefinition(ctx), payload(dir), tc)
    expect(submitted.result).toBe("accepted")

    const s = await runTool(suspendD3ToolDefinition(ctx), { task_handle: submitted.task_handle }, tc)
    expect(s.result).toBe("succeeded")
    const afterSuspend = await runTool(sessionsD3ToolDefinition(ctx), { task_handle: submitted.task_handle }, tc)
    expect(afterSuspend.tasks[0].state).toBe("suspended")

    // 暂停态上的终止：**真终止**（墓碑）⇒ 报 succeeded，且状态面同步转 terminal
    const c = await runTool(cancelD3ToolDefinition(ctx), { task_handle: submitted.task_handle }, tc)
    expect(c.result).toBe("succeeded")
    const afterCancel = await runTool(sessionsD3ToolDefinition(ctx), { task_handle: submitted.task_handle }, tc)
    expect(afterCancel.tasks[0].state).toBe("terminal")
    // 终态幂等：重复控制返回同结果
    const again = await runTool(cancelD3ToolDefinition(ctx), { task_handle: submitted.task_handle }, tc)
    expect(again.result).toBe("succeeded")
  }, { timeout: 30_000 })

  test("真正终止（active 态）⇒ succeeded 且状态面转 terminal（两者一致）", async () => {
    const dir = repo("ctl-cancel-terminal")
    const { ctx } = createFakeCtx({ idPrefix: "ses_d3ct" })
    const tc = { sessionID: "ses_front_c6" }
    const submitted = await runTool(dispatchD3ToolDefinition(ctx), payload(dir), tc)
    expect(submitted.result).toBe("accepted")

    const c = await runTool(cancelD3ToolDefinition(ctx), { task_handle: submitted.task_handle }, tc)
    expect(c.result).toBe("succeeded")
    const after = await runTool(sessionsD3ToolDefinition(ctx), { task_handle: submitted.task_handle }, tc)
    expect(after.tasks[0].state).toBe("terminal")
  }, { timeout: 30_000 })

  test("controlShapeOrUnknown：键集闭集投影（多余/注入键丢弃）+ 枚举/类型非法 ⇒ fail-closed", () => {
    const injected = {
      action: "cancel",
      result: "rejected",
      forcedAvailable: true,
      message: "stop_evidence_insufficient",
      session_id: "ses_leak_123",
      role_class: "architect",
      injected: "architect",
      run_id: "r-1",
      pipeline_check: true,
    }
    const out = controlShapeOrUnknown(injected, "cancel")
    expect(Object.keys(out).sort()).toEqual(["action", "forcedAvailable", "message", "result"])
    expect(JSON.stringify(out)).not.toMatch(INTERNAL_LEAK)
    expect(JSON.stringify(out)).not.toContain("architect")
    expect(JSON.stringify(out)).not.toContain("injected")
    // 枚举非法 ⇒ fail-closed unknown（不保留任何附加字段）
    expect(controlShapeOrUnknown({ action: "cancel", result: "partial", message: "x", forcedAvailable: true }, "cancel")).toEqual({
      action: "cancel",
      result: "unknown",
    })
    // 可选字段类型/取值非法 ⇒ 丢弃
    expect(
      controlShapeOrUnknown(
        { action: "suspend", result: "succeeded", forcedAvailable: "yes", envelopeVerification: "verified", message: 42 },
        "suspend",
      ),
    ).toEqual({ action: "suspend", result: "succeeded" })
    // 允许的可选字段保留
    expect(
      controlShapeOrUnknown(
        { action: "cancel", result: "succeeded", envelopeVerification: "unknown", riskText: "r", persistenceDegraded: true },
        "cancel",
      ),
    ).toEqual({
      action: "cancel",
      result: "succeeded",
      envelopeVerification: "unknown",
      riskText: "r",
      persistenceDegraded: true,
    })
  })
})

describe("D3 工具面 · delegate = submit+wait 的 D2 信封映射（机制面能力）", () => {
  test("submit 被拒 ⇒ {result:'rejected', reason}（不伪造信封）", async () => {
    const dir = repo("sw-rejected")
    const { ctx } = createFakeCtx({ idPrefix: "ses_sw" })
    const r = await submitAndWaitBuildTask(ctx, { project_dir: dir, task: "t", goal: "g" } as any, { toolContext: { sessionID: "ses_front_sw1" } })
    expect(r.result).toBe("rejected")
    expect("envelope" in r).toBe(false)
  })

  test("受理后未达终态 ⇒ 信封 terminal=false + verification=unknown（不伪装完成）＋ V27 超时分支 delivery_evidence", async () => {
    const dir = repo("sw-timeout")
    const { ctx } = createFakeCtx({ idPrefix: "ses_sw2" })
    const r = await submitAndWaitBuildTask(
      ctx,
      payload(dir) as any,
      { toolContext: { sessionID: "ses_front_sw2" }, waitTimeoutMs: 300, pollIntervalMs: 100 },
    )
    expect(r.result).toBe("accepted")
    if (r.result !== "accepted") return
    expect(validateEnvelope(r.envelope).ok).toBe(true)
    expect(r.envelope.terminal).toBe(false)
    expect(r.envelope.verification).toBe("unknown")
    expect(r.envelope.user_outcome).toBe("partial")
    expect(r.envelope.provenance).toBe("backend_self_report")
    // V27 ③ 超时分支：delivery_evidence 非 null；still_running=true、no_work_evidence=false；标志位不在顶层
    const de = r.envelope.delivery_evidence as any
    expect(de && typeof de === "object" && !Array.isArray(de)).toBe(true)
    expect(de.still_running).toBe(true)
    expect(de.no_work_evidence).toBe(false)
    expect("still_running" in r.envelope).toBe(false)
    expect("no_work_evidence" in r.envelope).toBe(false)
  })

  test("受理后达终态 ⇒ 信封 terminal=true（仍不得宣称 completed/verified）", async () => {
    const dir = repo("sw-terminal")
    const { ctx } = createFakeCtx({ idPrefix: "ses_sw3" })
    const tc = { sessionID: "ses_front_sw3" }
    // 先起 submit+wait（不 await）⇒ 待其进入轮询后再从外部终止 ⇒ 状态面观测到 terminal
    const pending = submitAndWaitBuildTask(ctx, payload(dir) as any, { toolContext: tc, waitTimeoutMs: 8000, pollIntervalMs: 100 })
    await new Promise((r) => setTimeout(r, 600))
    const handleFile = readdirSync(path.join(dir, ".rddf", "state", "task-handles")).find((f) => f.endsWith(".json"))!
    const handle = handleFile.replace(/\.json$/, "")
    const c = await runTool(cancelD3ToolDefinition(ctx), { task_handle: handle }, tc)
    expect(c.result).toBe("succeeded")

    const r = await pending
    expect(r.result).toBe("accepted")
    if (r.result !== "accepted") return
    expect(validateEnvelope(r.envelope).ok).toBe(true)
    expect(r.envelope.terminal).toBe(true)
    // D6 中断/终止映射：cancel / tombstone ⇒ failed/unknown（不得 partial）
    expect(r.envelope.verification).toBe("unknown")
    expect(r.envelope.user_outcome).toBe("failed")
    expect(String(r.envelope.summary)).toContain("failed")
    // 终止态观测不是「落定轮次」⇒ 不得断言 no_work_evidence（不得断言没有产出）
    const de = r.envelope.delivery_evidence as any
    expect(de.still_running).toBe(false)
    expect(de.no_work_evidence).toBe(false)
  }, { timeout: 30_000 })

  // ── V27 ③ 行为判据（D13.2 假绿防线）：落定判据 / 有交付 / 零交付 / 非 null 子字段齐全 ──

  const waitForSession = async (sessions: Map<string, any>, pred: (s: any) => boolean) => {
    const end = Date.now() + 4000
    while (Date.now() < end) {
      for (const s of sessions.values()) if (pred(s)) return s
      await new Promise((r) => setTimeout(r, 20))
    }
    throw new Error("waitForSession timeout")
  }

  const completeSession = (s: any, outcome: string, messages: any[]) => {
    for (const m of messages) s.messages.push(m)
    s.busy = false
    s.idle = Date.now() + 1000
    s.outcome = outcome
  }

  const expectDeliveryEvidenceShape = (de: any) => {
    expect(de && typeof de === "object" && !Array.isArray(de)).toBe(true)
    for (const k of [
      "changed_files",
      "out_of_scope_files",
      "changed_files_unattributed",
      "evidence_base",
      "evidence_head",
      "evidence_basis",
      "scope_check",
      "host_outcome",
      "no_work_evidence",
      "still_running",
      "artifacts",
      "write_tool_calls",
      "model_switched",
      "final_is_role_opening",
    ]) {
      expect(Object.prototype.hasOwnProperty.call(de, k), `delivery_evidence 缺 ${k}`).toBe(true)
    }
  }

  test("V27 ③ 窗口内有交付的正常完成 ⇒ terminal=true / still_running=false / delivery_evidence 非空；耗时 < wait 窗 W", async () => {
    const dir = repo("sw-settled-delivery")
    const { ctx, sessions } = createFakeCtx({ idPrefix: "ses_swd" })
    const tc = { sessionID: "ses_front_swd" }
    const W = 6000
    const started = Date.now()
    const pending = submitAndWaitBuildTask(ctx, payload(dir) as any, { toolContext: tc, waitTimeoutMs: W, pollIntervalMs: 100 })
    // 待简报投递后模拟本轮完成（写盘 + 宿主落定）
    const s = await waitForSession(sessions, (x) => x.messages.length > 0)
    writeFileSync(path.join(dir, "b.txt"), "b\n")
    completeSession(s, "succeeded", [
      { id: "msg_a1", type: "assistant", content: [{ type: "tool", name: "write" }] },
    ])
    const r = await pending
    const elapsed = Date.now() - started
    expect(r.result).toBe("accepted")
    if (r.result !== "accepted") return
    expect(elapsed).toBeLessThan(W)
    expect(validateEnvelope(r.envelope).ok).toBe(true)
    expect(r.envelope.terminal).toBe(true)
    // 无 host_observed 提供方 ⇒ 不得升级 verified；保持 backend_self_report + partial/unverified
    expect(r.envelope.user_outcome).toBe("partial")
    expect(r.envelope.verification).toBe("unverified")
    expect(r.envelope.provenance).toBe("backend_self_report")
    // unverified 询问义务（不得当完成 / 不得断言没有产出 / 问用户重试还是换做法）
    expect(r.envelope.open_questions).toContain("重试还是换做法？")
    expect(String(r.envelope.summary)).toContain("重试还是换做法")
    const de = r.envelope.delivery_evidence as any
    expectDeliveryEvidenceShape(de)
    expect(de.still_running).toBe(false)
    expect(de.no_work_evidence).toBe(false)
    expect(de.artifacts).toBe(1)
    expect(de.changed_files).toEqual(["b.txt"])
    expect(de.out_of_scope_files).toEqual([])
    expect(de.evidence_basis).toBe("head")
    expect(typeof de.evidence_base).toBe("string")
    expect(typeof de.evidence_head).toBe("string")
    expect(de.scope_check).toBe("ok")
    expect(de.host_outcome).toBe("succeeded")
    expect(de.write_tool_calls).toBe(1)
    expect(typeof r.task_handle).toBe("string")
  }, { timeout: 30_000 })

  test("V27 ③ 本轮落定但零交付 ⇒ partial/unverified + delivery_evidence.no_work_evidence=true", async () => {
    const dir = repo("sw-settled-zero")
    const { ctx, sessions } = createFakeCtx({ idPrefix: "ses_swz" })
    const tc = { sessionID: "ses_front_swz" }
    const pending = submitAndWaitBuildTask(ctx, payload(dir) as any, { toolContext: tc, waitTimeoutMs: 6000, pollIntervalMs: 100 })
    const s = await waitForSession(sessions, (x) => x.messages.length > 0)
    // 本轮零交付：无文件变更 / 无写盘调用
    completeSession(s, "succeeded", [
      { id: "msg_z1", type: "assistant", content: [{ type: "text", text: "【角色: builder】我可实施代码修改。" }] },
    ])
    const r = await pending
    expect(r.result).toBe("accepted")
    if (r.result !== "accepted") return
    expect(validateEnvelope(r.envelope).ok).toBe(true)
    expect(r.envelope.terminal).toBe(true)
    expect(r.envelope.user_outcome).toBe("partial")
    expect(r.envelope.verification).toBe("unverified")
    expect(r.envelope.open_questions).toContain("重试还是换做法？")
    expect(String(r.envelope.summary)).toContain("重试还是换做法")
    const de = r.envelope.delivery_evidence as any
    expectDeliveryEvidenceShape(de)
    expect(de.still_running).toBe(false)
    expect(de.no_work_evidence).toBe(true)
    expect(de.artifacts).toBe(0)
    expect(de.changed_files).toEqual([])
    expect(de.final_is_role_opening).toBe(true)
  }, { timeout: 30_000 })

  test("V27 ③ 超时分支与落定分支可机判区分：超时耗时 ≈ W 且 still_running=true", async () => {
    const dir = repo("sw-timeout-vs-settled")
    const { ctx } = createFakeCtx({ idPrefix: "ses_swt" })
    const W = 600
    const started = Date.now()
    const r = await submitAndWaitBuildTask(ctx, payload(dir) as any, {
      toolContext: { sessionID: "ses_front_swt" },
      waitTimeoutMs: W,
      pollIntervalMs: 100,
    })
    const elapsed = Date.now() - started
    expect(r.result).toBe("accepted")
    if (r.result !== "accepted") return
    expect(elapsed).toBeGreaterThanOrEqual(W)
    // 有上下界：超时后应立即返回（不得无限挂起/拖到远超 W）
    expect(elapsed).toBeLessThan(W + 1500)
    const de = r.envelope.delivery_evidence as any
    expectDeliveryEvidenceShape(de)
    expect(de.still_running).toBe(true)
    expect(r.envelope.terminal).toBe(false)
  }, { timeout: 30_000 })

  test("V27 ③ resume 后本轮零工作 ⇒ no_work_evidence=true（上一轮交付不进入本轮窗口切片）", async () => {
    const dir = repo("sw-resume-zero")
    const { ctx, sessions } = createFakeCtx({ idPrefix: "ses_swrz" })
    const tc = { sessionID: "ses_front_swrz" }

    // 第一轮：有交付（写 b.txt）并落定
    const p1 = submitAndWaitBuildTask(ctx, payload(dir) as any, {
      toolContext: tc,
      waitTimeoutMs: 6000,
      pollIntervalMs: 100,
    })
    const s = await waitForSession(sessions, (x) => x.messages.length > 0)
    writeFileSync(path.join(dir, "b.txt"), "b\n")
    completeSession(s, "succeeded", [
      { id: "msg_r1", type: "assistant", content: [{ type: "text", text: "done" }] },
    ])
    const r1 = await p1
    expect(r1.result).toBe("accepted")
    if (r1.result !== "accepted") return
    const de1 = r1.envelope.delivery_evidence as any
    expect(de1.no_work_evidence).toBe(false)
    expect(de1.changed_files).toContain("b.txt")

    // 第二轮：resume 同一 session，本轮零工作（无新文件变更 / 无写盘调用）
    const sid = [...sessions.keys()][0]
    const p2 = submitAndWaitBuildTask(ctx, payload(dir) as any, {
      toolContext: tc,
      overrides: { resume_session: sid },
      waitTimeoutMs: 6000,
      pollIntervalMs: 100,
    })
    // 第一轮已有 2 条消息（简报 + 落定回复）⇒ 等第二轮简报投递（≥3）再落定
    const s2 = await waitForSession(sessions, (x) => x.messages.length >= 3)
    completeSession(s2, "succeeded", [
      { id: "msg_r2", type: "assistant", content: [{ type: "text", text: "【角色: builder】我可实施代码修改。" }] },
    ])
    const r2 = await p2
    expect(r2.result).toBe("accepted")
    if (r2.result !== "accepted") return
    expect(sessions.size).toBe(1) // resume 复用同一 session（未新建）
    expect(validateEnvelope(r2.envelope).ok).toBe(true)
    expect(r2.envelope.terminal).toBe(true)
    expect(r2.envelope.user_outcome).toBe("partial")
    expect(r2.envelope.verification).toBe("unverified")
    const de2 = r2.envelope.delivery_evidence as any
    expectDeliveryEvidenceShape(de2)
    // 上一轮交付的 b.txt 不得计入本轮切片 ⇒ 本轮零工作
    expect(de2.no_work_evidence).toBe(true)
    expect(de2.changed_files).toEqual([])
    expect(de2.artifacts).toBe(0)
    expect(de2.still_running).toBe(false)
    expect(de2.final_is_role_opening).toBe(true)
  }, { timeout: 30_000 })
})
