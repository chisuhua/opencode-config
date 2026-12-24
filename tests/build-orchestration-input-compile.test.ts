/**
 * build-adapter D12 前置1：用户级输入编译 + handle 映射（纯核）。
 * 真源：`docs/adr/ADR-build-side-orchestration.md` D12（全量对齐 D3 路径）。
 */
import { describe, expect, test } from "bun:test"

import {
  buildEnvelopeFromLegacyOutcome,
  compileUserSubmit,
  slugifyKebab,
  TaskGenerationTracker,
} from "../lib/build-adapter.ts"
import { validateEnvelope } from "../lib/front-contract.ts"

const BASE = {
  project_dir: "/tmp/project",
  task: "implement the thing",
  goal: "Implement Thing",
  acceptance: "tests pass",
}

describe("compileUserSubmit: 用户级载荷 + 授权面", () => {
  test("合法用户级载荷 => compiled 内部派生字段（agent/kind/role_class/scope/goal_key）", () => {
    const r = compileUserSubmit(BASE)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.compiled.project_dir).toBe("/tmp/project")
    expect(r.compiled.task).toBe("implement the thing")
    expect(r.compiled.goal).toBe("Implement Thing")
    expect(r.compiled.acceptance).toBe("tests pass")
    expect(r.compiled.agent).toBe("build")
    expect(r.compiled.kind).toBe("engineering")
    expect(r.compiled.role_class).toBe("builder")
    expect(r.compiled.scope).toEqual(["."])
    expect(r.compiled.constraints).toBe("")
    expect(r.compiled.goal_key.intent).toBe("implement-thing")
    expect(r.compiled.remove).toBe(false)
  })

  test("grants / remove 原样透传（用户授权/确认面，不得由 adapter 派生）", () => {
    const grants = [{ action: "edit", resource: "x", effect: "allow" }]
    const r = compileUserSubmit({ ...BASE, grants, remove: true })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.compiled.grants).toEqual(grants)
    expect(r.compiled.remove).toBe(true)
    // 不给 grants 时不得凭空派生
    const r2 = compileUserSubmit(BASE)
    if (!r2.ok) return
    expect("grants" in r2.compiled).toBe(false)
  })

  test("idempotency_key：缺省合法；非法（空白/控制字符/超 128）=> rejected reason", () => {
    const ok = compileUserSubmit({ ...BASE, idempotency_key: "k-1" })
    expect(ok.ok).toBe(true)
    if (ok.ok) expect(ok.compiled.idempotency_key).toBe("k-1")

    for (const bad of ["", "has space", "a".repeat(129), "x\u0001y"]) {
      const r = compileUserSubmit({ ...BASE, idempotency_key: bad })
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.reason).toBe("idempotency_key_invalid")
    }
  })

  test("缺/非法必需用户级载荷 => ok:false + reason", () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ ...BASE, project_dir: "" }, "project_dir_required"],
      [{ ...BASE, project_dir: "relative/path" }, "project_dir_must_be_absolute"],
      [{ ...BASE, task: "   " }, "task_required"],
      [{ ...BASE, goal: undefined }, "goal_required"],
      [{ ...BASE, acceptance: "" }, "acceptance_required"],
      [{ ...BASE, remove: "yes" }, "remove_invalid"],
      [{ ...BASE, grants: { action: "x" } }, "grants_invalid"],
    ]
    for (const [input, reason] of cases) {
      const r = compileUserSubmit(input as any)
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.reason).toBe(reason)
    }
  })

  test("build 内部字段出现在用户输入对象里 => 不读取（不得当 override 采信）", () => {
    const r = compileUserSubmit({
      ...BASE,
      agent: "plan",
      scope: ["narrow"],
      role_class: "architect",
      base: "HEAD~1",
      goal_key: { intent: "evil" },
      plan_ref: "/x",
      resume_session: "ses_x",
      constraints: "override",
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.compiled.agent).toBe("build")
    expect(r.compiled.scope).toEqual(["."])
    expect(r.compiled.role_class).toBe("builder")
    expect(r.compiled.goal_key.intent).toBe("implement-thing")
    expect(r.compiled.base).toBeUndefined()
    expect(r.compiled.plan_ref).toBeUndefined()
    expect(r.compiled.resume_session).toBeUndefined()
    expect(r.compiled.constraints).toBe("")
  })

  test("内部 overrides（非 front 通道）可覆写 role_class / scope / base 等", () => {
    const r = compileUserSubmit(BASE, {
      role_class: "verifier",
      scope: ["src", "tests"],
      base: "abc1234",
      plan_ref: "/plans/x.md",
      constraints: "c",
      agent: "build",
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.compiled.role_class).toBe("verifier")
    expect(r.compiled.scope).toEqual(["src", "tests"])
    expect(r.compiled.base).toBe("abc1234")
    expect(r.compiled.plan_ref).toBe("/plans/x.md")
    expect(r.compiled.constraints).toBe("c")

    const bad = compileUserSubmit(BASE, { role_class: "invalid" })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.reason).toBe("role_class_invalid")

    const badScope = compileUserSubmit(BASE, { scope: [] })
    expect(badScope.ok).toBe(false)
    if (!badScope.ok) expect(badScope.reason).toBe("scope_invalid")
  })
})

describe("slugifyKebab: goal_key.intent 派生", () => {
  test("ASCII/punct 规范化", () => {
    expect(slugifyKebab("Implement Thing")).toBe("implement-thing")
    expect(slugifyKebab("  Fix: A/B  bug!! ")).toBe("fix-a-b-bug")
  })

  test("纯非 ASCII 回退 task-<sha8>（确定性）", () => {
    const s1 = slugifyKebab("修复登录问题")
    const s2 = slugifyKebab("修复登录问题")
    expect(s1).toBe(s2)
    expect(s1).toMatch(/^task-[0-9a-f]{8}$/)
  })

  test("超长截断到 <=64 且不以 - 结尾", () => {
    const s = slugifyKebab("a".repeat(80))
    expect(s.length).toBeLessThanOrEqual(64)
    expect(s.endsWith("-")).toBe(false)
  })
})

describe("TaskGenerationTracker: handle ↔ 内部映射（内存，不持久化）", () => {
  test("bind / lookup / listByFrontSession", () => {
    const t = new TaskGenerationTracker()
    const a = t.create("front-1")
    const b = t.create("front-1")
    const c = t.create("front-2")
    expect(t.bind(a.handle, { sessionId: "ses_a", workRoot: "/w", stateRoot: "/w" })).toBe(true)
    expect(t.bind("v1_missing_handle_0000000000", { sessionId: "ses_x" })).toBe(false)
    expect(t.bind(b.handle, { sessionId: "" })).toBe(false)

    const got = t.lookup(a.handle)
    expect(got?.binding?.sessionId).toBe("ses_a")
    expect(t.lookup(c.handle)?.binding).toBeUndefined()
    expect(t.lookup("v1_forged_handle_0000000000000")).toBeUndefined()

    expect(t.listByFrontSession("front-1").map((g) => g.handle)).toEqual([a.handle, b.handle])
    expect(t.listByFrontSession("front-2").map((g) => g.handle)).toEqual([c.handle])
  })

  test("terminal latch 与映射正交：terminal 后 lookup 仍可解析且 status 恒 terminal", () => {
    const t = new TaskGenerationTracker()
    const g = t.create("front-1")
    t.bind(g.handle, { sessionId: "ses_a" })
    t.markTerminal(g.handle)
    expect(t.lookup(g.handle)?.binding?.sessionId).toBe("ses_a")
    expect(t.status(g.handle, "active")).toBe("terminal")
    expect(t.markRunning(g.handle)).toBe(false)
  })
})


describe("buildEnvelopeFromLegacyOutcome: delegate=submit+wait 的 D2 映射（Task 4）", () => {
  const base = { summary: "done", observedAt: "2026-12-24T00:00:00Z" }

  test("busy => submit rejected（不生成 D2 信封）", () => {
    expect(buildEnvelopeFromLegacyOutcome({ ...base, outcome: "busy" })).toEqual({ submit: "rejected" })
  })

  test("succeeded+verified => completed/verified；unverified/no_work_evidence => partial/unverified", () => {
    const ok = buildEnvelopeFromLegacyOutcome({ ...base, outcome: "succeeded", verified: true })
    expect(ok.ok).toBe(true)
    if (!ok.ok) return
    expect(ok.envelope.user_outcome).toBe("completed")
    expect(ok.envelope.verification).toBe("verified")
    expect(ok.envelope.terminal).toBe(true)
    expect(ok.envelope.provenance).toBe("backend_self_report")
    expect(validateEnvelope(ok.envelope).ok).toBe(true)

    for (const outcome of ["unverified", "no_work_evidence"] as const) {
      const r = buildEnvelopeFromLegacyOutcome({ ...base, outcome })
      if (!r.ok) throw new Error("expected ok")
      expect(r.envelope.user_outcome).toBe("partial")
      expect(r.envelope.verification).toBe("unverified")
      expect(validateEnvelope(r.envelope).ok).toBe(true)
    }
  })

  test("failed / unknown / interrupted 按控制意图分支；force 带风险文案", () => {
    const failed = buildEnvelopeFromLegacyOutcome({ ...base, outcome: "failed" })
    if (!failed.ok) throw new Error("expected ok")
    expect(failed.envelope.user_outcome).toBe("failed")

    const unknown = buildEnvelopeFromLegacyOutcome({ ...base, outcome: "unknown" })
    if (!unknown.ok) throw new Error("expected ok")
    expect(unknown.envelope.verification).toBe("unknown")
    expect(unknown.envelope.user_outcome).not.toBe("completed")
    // D12：unknown / 超时 ⇒ terminal=false（不得生成终态信封）
    expect(unknown.envelope.terminal).toBe(false)

    const susp = buildEnvelopeFromLegacyOutcome({ ...base, outcome: "interrupted", interruptedSource: "suspend" })
    if (!susp.ok) throw new Error("expected ok")
    expect(susp.envelope.terminal).toBe(false)
    expect(susp.d3State).toBe("suspended")

    const cancel = buildEnvelopeFromLegacyOutcome({ ...base, outcome: "interrupted", interruptedSource: "cancel" })
    if (!cancel.ok) throw new Error("expected ok")
    expect(cancel.envelope.terminal).toBe(true)
    expect(cancel.envelope.user_outcome).toBe("failed")
    expect(validateEnvelope(cancel.envelope).ok).toBe(true)

    const force = buildEnvelopeFromLegacyOutcome({ ...base, outcome: "interrupted", interruptedSource: "force" })
    if (!force.ok) throw new Error("expected ok")
    expect((force.envelope.risks as string[]).join("")).toMatch(/槽位已释放但未确认停机/)

    const srcUnknown = buildEnvelopeFromLegacyOutcome({ ...base, outcome: "interrupted" })
    if (!srcUnknown.ok) throw new Error("expected ok")
    expect(srcUnknown.envelope.user_outcome).not.toBe("completed")
    // D12：来源不明 interrupted ⇒ 不得 terminal:true
    expect(srcUnknown.envelope.terminal).toBe(false)
  })

  test("observed_at 非法 => fail-closed（errors 非空）", () => {
    const r = buildEnvelopeFromLegacyOutcome({ outcome: "succeeded", verified: true, summary: "x", observedAt: "not-a-time" })
    expect(r.ok).toBe(false)
    if (!r.ok && "errors" in r) expect(r.errors.length).toBeGreaterThan(0)
  })
})
