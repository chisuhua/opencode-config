/**
 * build-side-orchestration 双协议 contract test（ADR-build-side-orchestration Task 3 / AC-4 / AC-5）。
 *
 * 基线 = `docs/front-user-interface-contract.md`（schema_version=3，唯一权威命名处）
 *        + 既有 `tests/front-contract.test.ts` / `tests/front-boundary-guard.test.ts`（V01/V07）。
 * 本文件补 build adapter 特定的双协议契约用例（不另写与规格漂移的第二份清单）：
 *   - D2/D3 关键契约边界（as_of 可选 / schema_version fail-closed / host_observed 写权 / 枚举冲突）
 *   - interrupted 三夹具（suspend / cancel / 来源不明）
 *   - task generation + terminal latch（A 终态→同 session 跑 B→查 A 仍 terminal）
 *   - 唯一原子准入点：新 adapter × 旧 dispatch 争同树 / 两 adapter 争同树 / 陈旧回收
 *   - 活跃写入者未排空回滚（拒绝）→ 释放后放行；证据不足且 force 不可用（rejected 且不释放）
 */
import { describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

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
  mapStopControlResult,
} from "../lib/build-adapter.ts"
import {
  admitBuildTask,
  claimSlot,
  releaseSlotAuthorized,
  setSlotState,
} from "../lib/delegate-async.ts"
import { readPairs } from "../lib/delegate-core.ts"

const TMP = mkdtempSync(path.join(tmpdir(), "build-orchestration-contract-"))
process.on("exit", () => rmSync(TMP, { recursive: true, force: true }))

let seq = 0
function freshRoots() {
  const n = ++seq
  return { stateRoot: path.join(TMP, `state-${n}`), workRoot: path.join(TMP, `work-${n}`) }
}

function fakeCtx() {
  return {
    session: {
      get: async () => ({ time: { busy: 0, idle: 0 } }),
      context: async () => [],
    },
  }
}

function fakeCtxRunning(running: string[]) {
  return {
    session: {
      get: async (input: any) => {
        const id = input?.sessionID
        return running.includes(id) ? { time: { busy: 10, idle: 5 } } : { time: { busy: 0, idle: 5 } }
      },
      context: async () => [],
    },
  }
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

function claim(args: {
  stateRoot: string
  workRoot: string
  sessionID: string
  busyOf?: Record<string, boolean>
}) {
  return claimSlot({
    stateRoot: args.stateRoot,
    workRoot: args.workRoot,
    busyOf: args.busyOf ?? {},
    sessionID: args.sessionID,
    frontSessionID: "front-1",
    agent: "build",
    kind: "engineering",
    register: true,
  })
}

function genOf(stateRoot: string, sessionID: string): number {
  return Number(readPairs(stateRoot)[sessionID]?.claim_gen ?? 0)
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
    expect(t.markRunning(a.handle)).toBe(false) // latch irreversible
  })
})

describe("AC-5 build 特定：唯一原子准入点（跨 adapter / 旧 dispatch / 陈旧回收 / 排空回滚）", () => {
  test("新 adapter × 旧 dispatch 争同树：同一槽位表，仅一个活跃写入者", async () => {
    const { stateRoot, workRoot } = freshRoots()
    const ctx = fakeCtx()
    // 旧 dispatch 面（同一 claimSlot 单写者 API）先占
    expect(claim({ stateRoot, workRoot, sessionID: "ses-legacy" }).ok).toBe(true)
    const adm = await admitBuildTask({ ctx, stateRoot, workRoot, sessionID: "ses-adapter", frontSessionID: "front-1" })
    expect(adm.ok).toBe(false)
    expect(adm.holder?.session_id).toBe("ses-legacy")
    // 反向：adapter 先占，旧 dispatch 面被拒
    const r2 = freshRoots()
    const adm2 = await admitBuildTask({
      ctx,
      stateRoot: r2.stateRoot,
      workRoot: r2.workRoot,
      sessionID: "ses-adapter",
      frontSessionID: "front-1",
    })
    expect(adm2.ok).toBe(true)
    expect(claim({ stateRoot: r2.stateRoot, workRoot: r2.workRoot, sessionID: "ses-legacy" }).ok).toBe(false)
  })

  test("两 adapter 争同树：仅一个准入；不同 workRoot 可各自准入", async () => {
    const { stateRoot, workRoot } = freshRoots()
    const ctx = fakeCtx()
    const a = await admitBuildTask({ ctx, stateRoot, workRoot, sessionID: "ses-a1", frontSessionID: "front-1" })
    const b = await admitBuildTask({ ctx, stateRoot, workRoot, sessionID: "ses-a2", frontSessionID: "front-2" })
    expect(a.ok).toBe(true)
    expect(b.ok).toBe(false)
    expect(b.holder?.session_id).toBe("ses-a1")
    const c = await admitBuildTask({
      ctx,
      stateRoot,
      workRoot: `${workRoot}-other`,
      sessionID: "ses-a3",
      frontSessionID: "front-2",
    })
    expect(c.ok).toBe(true)
  })

  test("陈旧回收：active holder 确认空闲 => 下一次准入 reconcile 放行", async () => {
    const { stateRoot, workRoot } = freshRoots()
    expect(claim({ stateRoot, workRoot, sessionID: "ses-old" }).ok).toBe(true)
    setSlotState(stateRoot, "ses-old", "active")
    // busyOf 说 ses-old 已空闲 ⇒ reconcile 翻 idle 并放行新准入
    const c2 = claim({ stateRoot, workRoot, sessionID: "ses-new", busyOf: { "ses-old": false } })
    expect(c2.ok).toBe(true)
    expect(readPairs(stateRoot)["ses-old"].state).toBe("idle")
  })

  test("活跃写入者未排空 => 回滚/新准入仍被拒；释放（排空）后放行", async () => {
    const { stateRoot, workRoot } = freshRoots()
    const ctx = fakeCtxRunning(["ses-active"])
    expect(claim({ stateRoot, workRoot, sessionID: "ses-active" }).ok).toBe(true)
    setSlotState(stateRoot, "ses-active", "active")
    const g = genOf(stateRoot, "ses-active")
    // 未排空 ⇒ 新准入拒绝（回滚前必须先停止新提交并排空）
    const blocked = await admitBuildTask({ ctx, stateRoot, workRoot, sessionID: "ses-next", frontSessionID: "front-1" })
    expect(blocked.ok).toBe(false)
    expect(blocked.holder?.session_id).toBe("ses-active")
    // 排空：授权释放到 suspended
    const rel = releaseSlotAuthorized({
      pairRoot: stateRoot,
      sessionID: "ses-active",
      expectedGen: g,
      expectedStates: ["active"],
      newState: "suspended",
    })
    expect(rel.ok).toBe(true)
    const allowed = await admitBuildTask({ ctx, stateRoot, workRoot, sessionID: "ses-next", frontSessionID: "front-1" })
    expect(allowed.ok).toBe(true)
  })

  test("证据不足且 force 不可用 => cancel 控制结果 rejected，槽位保持占用（不释放）", () => {
    const { stateRoot, workRoot } = freshRoots()
    expect(claim({ stateRoot, workRoot, sessionID: "ses-a" }).ok).toBe(true)
    setSlotState(stateRoot, "ses-a", "active")
    const mapped = mapStopControlResult({ action: "cancel", outcome: "evidence_insufficient", forcedAvailable: false })
    expect(mapped).toEqual({ result: "rejected" })
    expect("forcedAvailable" in mapped).toBe(false)
    // 槽位仍被占 ⇒ 新准入拒绝
    expect(claim({ stateRoot, workRoot, sessionID: "ses-b" }).ok).toBe(false)
  })
})
