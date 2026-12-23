/**
 * front-contract（D2 用户级结果信封 / D3 通用任务控制协议）校验器单测。
 * 依据：`docs/adr/ADR-front-user-interface-boundary.md`；命名权威：`docs/front-user-interface-contract.md`。
 */
import { describe, expect, test } from "bun:test"

import {
  CONTROL_ACTIONS,
  CONTROL_RESULTS,
  LEGACY_OUTCOME_MAPPING,
  PROVENANCES,
  SCHEMA_VERSION,
  SUBMIT_RESULTS,
  TASK_STATES,
  TOKEN_DISPLAY_TRUNCATE,
  TOKEN_MAX_BYTES,
  USER_OUTCOMES,
  VERIFICATIONS,
  controlOutcomeForState,
  hasDuplicateCorrelationIds,
  isHandleExpired,
  isOpaqueTaskHandle,
  isStaleObservation,
  isTerminalTaskState,
  isValidTimestamp,
  truncateTokenForDisplay,
  validateControlResult,
  validateDecisionReply,
  validateEnvelope,
  validateProvenanceWrite,
  validateStatus,
  validateSubmitResult,
} from "../lib/front-contract.ts"

function baseEnvelope(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schema_version: SCHEMA_VERSION,
    user_outcome: "completed",
    terminal: true,
    summary: "done",
    decisions: [],
    open_questions: [],
    risks: [],
    needs_user_decision: [],
    verification: "verified",
    provenance: "backend_self_report",
    observed_at: "2026-12-23T00:00:00Z",
    ...overrides,
  }
}

function needItem(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    public_correlation_id: "q-1",
    question: "continue?",
    options: [{ label: "yes", cost: "none" }],
    requested_action: "dispatch next node",
    expires_at: "2026-12-24T00:00:00Z",
    ...overrides,
  }
}

describe("envelope (D2)", () => {
  test("valid envelope", () => {
    expect(validateEnvelope(baseEnvelope())).toEqual({ ok: true, errors: [] })
  })

  test("unknown fields are ignored (incl. injected authorized flag)", () => {
    const r = validateEnvelope(baseEnvelope({ authorized: true, __proto__hack: "x" }))
    expect(r.ok).toBe(true)
    expect(r.errors).toEqual([])
  })

  test("missing required field", () => {
    const e = baseEnvelope()
    delete e.summary
    const r = validateEnvelope(e)
    expect(r.ok).toBe(false)
    expect(r.errors).toContain("missing_field:summary")
  })

  test("unknown / non-number schema_version is fail-closed", () => {
    expect(validateEnvelope(baseEnvelope({ schema_version: 2 })).errors).toContain("unknown_schema_version:2")
    expect(validateEnvelope(baseEnvelope({ schema_version: "1" })).errors).toContain("schema_version_not_number")
  })

  test("invalid enums", () => {
    expect(validateEnvelope(baseEnvelope({ user_outcome: "done" })).errors).toContain("invalid_user_outcome:done")
    expect(validateEnvelope(baseEnvelope({ verification: "ok" })).errors).toContain("invalid_verification:ok")
    expect(validateEnvelope(baseEnvelope({ provenance: "host" })).errors).toContain("invalid_provenance:host")
  })

  test("observed_at / as_of timestamps are strict RFC3339 + real calendar", () => {
    expect(validateEnvelope(baseEnvelope({ observed_at: "2026-13-40T00:00:00Z" })).errors).toContain(
      "invalid_observed_at",
    )
    expect(validateEnvelope(baseEnvelope({ as_of: "not-a-date" })).errors).toContain("invalid_as_of")
    expect(isValidTimestamp("2026-02-30T00:00:00Z")).toBe(false)
    expect(isValidTimestamp("2026-12-23T00:00:00Z")).toBe(true)
    expect(isValidTimestamp("2026-12-23T00:00:00+08:00")).toBe(true)
  })

  test("enum conflicts: terminal × needs_user_decision", () => {
    const e = baseEnvelope({ terminal: true, user_outcome: "needs_user_decision", needs_user_decision: [needItem()] })
    expect(validateEnvelope(e).errors).toContain("conflict_terminal_needs_user_decision")
  })

  test("enum conflicts: needs_user_decision outcome requires items", () => {
    const e = baseEnvelope({ user_outcome: "needs_user_decision", needs_user_decision: [] })
    expect(validateEnvelope(e).errors).toContain("conflict_needs_user_decision_empty")
  })

  test("enum conflicts: not_applicable verification invalid for delivery outcomes", () => {
    const e = baseEnvelope({ verification: "not_applicable" })
    expect(validateEnvelope(e).errors).toContain("conflict_verification_not_applicable_for_delivery")
  })

  test("needs_user_decision item fields required", () => {
    const e = baseEnvelope({
      user_outcome: "needs_user_decision",
      terminal: false,
      verification: "not_applicable",
      needs_user_decision: [needItem({ public_correlation_id: "" })],
    })
    const r = validateEnvelope(e)
    expect(r.errors).toContain("need_missing_correlation_id:0")
    const e2 = baseEnvelope({
      user_outcome: "needs_user_decision",
      terminal: false,
      verification: "not_applicable",
      needs_user_decision: [needItem({ expires_at: "bad" })],
    })
    expect(validateEnvelope(e2).errors).toContain("need_invalid_expires_at:0")
  })

  test("provenance: host_observed only writable by host", () => {
    expect(validateProvenanceWrite("host_observed", "backend")).toBe(false)
    expect(validateProvenanceWrite("host_observed", "host")).toBe(true)
    expect(validateProvenanceWrite("backend_self_report", "backend")).toBe(true)
  })
})

describe("generic task control protocol (D3)", () => {
  test("submit accepted requires a valid opaque handle", () => {
    expect(validateSubmitResult({ result: "accepted", task_handle: "t_abc123" })).toEqual({ ok: true, errors: [] })
    expect(validateSubmitResult({ result: "accepted" }).errors).toContain("accepted_missing_task_handle")
    expect(
      validateSubmitResult({ result: "accepted", task_handle: "manifest-deadbeef" }).errors,
    ).toContain("accepted_invalid_task_handle")
  })

  test("submit rejected: no handle, requires reason (capacity rejection; no queue)", () => {
    expect(validateSubmitResult({ result: "rejected", reason: "slot occupied" })).toEqual({ ok: true, errors: [] })
    expect(validateSubmitResult({ result: "rejected", task_handle: "t_abc", reason: "x" }).errors).toContain(
      "rejected_must_not_have_task_handle",
    )
    expect(validateSubmitResult({ result: "rejected" }).errors).toContain("rejected_missing_reason")
  })

  test("task_handle opacity constraints", () => {
    expect(isOpaqueTaskHandle("t_abc-123")).toBe(true)
    expect(isOpaqueTaskHandle("t_bad/slash")).toBe(false)
    expect(isOpaqueTaskHandle("t_manifest")).toBe(false)
    expect(isOpaqueTaskHandle("t_result_sha256")).toBe(false)
    expect(isOpaqueTaskHandle("t_input_refs")).toBe(false)
    expect(isOpaqueTaskHandle("t_decision_id")).toBe(false)
    expect(isOpaqueTaskHandle("t_supersedes")).toBe(false)
    expect(isOpaqueTaskHandle("t_run_id_1")).toBe(false)
    expect(isOpaqueTaskHandle("t_role_class")).toBe(false)
    expect(isOpaqueTaskHandle("t_pipeline_check")).toBe(false)
    expect(isOpaqueTaskHandle("t_single-slot")).toBe(false)
    expect(isOpaqueTaskHandle("x".repeat(TOKEN_MAX_BYTES + 1))).toBe(false)
    expect(isOpaqueTaskHandle("x".repeat(TOKEN_MAX_BYTES))).toBe(true)
    expect(TOKEN_DISPLAY_TRUNCATE).toBe(64)
  })

  test("token display truncation caps at 64 chars", () => {
    expect(truncateTokenForDisplay("short")).toBe("short")
    expect(truncateTokenForDisplay("x".repeat(80))).toBe("x".repeat(TOKEN_DISPLAY_TRUNCATE))
    expect(Array.from(truncateTokenForDisplay("汉".repeat(80))).length).toBe(TOKEN_DISPLAY_TRUNCATE)
  })

  test("status enum", () => {
    for (const s of TASK_STATES) expect(validateStatus({ state: s }).ok).toBe(true)
    expect(validateStatus({ state: "busy" }).errors).toContain("invalid_task_state:busy")
  })

  test("control action/result enum (partial not a control result)", () => {
    expect(validateControlResult({ action: "suspend", result: "succeeded" }).ok).toBe(true)
    expect(validateControlResult({ action: "cancel", result: "unsupported" }).ok).toBe(true)
    expect(validateControlResult({ action: "cancel", result: "partial" }).errors).toContain(
      "invalid_control_result:partial",
    )
    expect(validateControlResult({ action: "restart", result: "ok" }).errors).toContain(
      "invalid_control_action:restart",
    )
    expect(CONTROL_ACTIONS.length).toBe(3)
    expect(CONTROL_RESULTS.length).toBe(5)
    expect(SUBMIT_RESULTS).toEqual(["accepted", "rejected"])
  })

  test("legacy outcome mapping (D3.7)", () => {
    expect(LEGACY_OUTCOME_MAPPING["succeeded+verified"]).toEqual({ user_outcome: "completed", verification: "verified" })
    expect(LEGACY_OUTCOME_MAPPING.unverified).toEqual({ user_outcome: "partial", verification: "unverified" })
    expect(LEGACY_OUTCOME_MAPPING.no_work_evidence).toEqual({
      user_outcome: "partial",
      verification: "unverified",
    })
    expect(LEGACY_OUTCOME_MAPPING.unknown).toEqual({ verification: "unknown" })
    expect(LEGACY_OUTCOME_MAPPING.failed).toEqual({ user_outcome: "failed" })
    expect(LEGACY_OUTCOME_MAPPING.busy).toEqual({ submit: "rejected" })
  })
})

describe("exported vocabularies", () => {
  test("enums are exactly the ADR vocabulary", () => {
    expect(USER_OUTCOMES).toEqual(["completed", "partial", "needs_user_decision", "failed"])
    expect(VERIFICATIONS).toEqual(["verified", "unverified", "unknown", "not_applicable"])
    expect(PROVENANCES).toEqual(["backend_self_report", "host_observed"])
  })
})

describe("decisions[] structure + enum conflict cases (D2)", () => {
  test("decisions items require conclusion + actual_action", () => {
    expect(validateEnvelope(baseEnvelope({ decisions: [{ conclusion: "done", actual_action: "commit" }] })).ok).toBe(
      true,
    )
    expect(validateEnvelope(baseEnvelope({ decisions: [{ actual_action: "x" }] })).errors).toContain(
      "decision_missing_conclusion:0",
    )
    expect(validateEnvelope(baseEnvelope({ decisions: [{ conclusion: "c" }] })).errors).toContain(
      "decision_missing_actual_action:0",
    )
  })

  test("missing array vs empty array; verification×partial conflict", () => {
    const e = baseEnvelope()
    delete e.decisions
    expect(validateEnvelope(e).errors).toContain("missing_field:decisions")
    expect(validateEnvelope(baseEnvelope({ decisions: [] })).ok).toBe(true)
    expect(validateEnvelope(baseEnvelope({ user_outcome: "partial", verification: "not_applicable" })).errors).toContain(
      "conflict_verification_not_applicable_for_delivery",
    )
  })
})

describe("control idempotency / capability negotiation / handle expiry", () => {
  test("controlOutcomeForState: unsupported capability / terminal idempotent / suspend idempotent / unknown action", () => {
    expect(controlOutcomeForState({ state: "running", action: "suspend", capabilities: ["cancel"] })).toBe(
      "unsupported",
    )
    expect(controlOutcomeForState({ state: "terminal", action: "cancel", capabilities: ["cancel"] })).toBe(
      "succeeded",
    )
    expect(controlOutcomeForState({ state: "suspended", action: "suspend", capabilities: ["suspend"] })).toBe(
      "succeeded",
    )
    expect(controlOutcomeForState({ state: "running", action: "restart", capabilities: ["restart"] })).toBe(
      "rejected",
    )
    expect(controlOutcomeForState({ state: "running", action: "cancel", capabilities: ["cancel"] })).toBe("accepted")
    expect(isTerminalTaskState("terminal")).toBe(true)
    expect(isTerminalTaskState("running")).toBe(false)
  })

  test("isHandleExpired: expired / fresh / invalid timestamps (fail-closed)", () => {
    expect(isHandleExpired("2026-12-23T00:00:00Z", Date.parse("2026-12-23T01:00:00Z"), 3600_000)).toBe(false)
    expect(isHandleExpired("2026-12-23T00:00:00Z", Date.parse("2026-12-23T02:00:00Z"), 3600_000)).toBe(true)
    expect(isHandleExpired("bad", Date.parse("2026-12-23T01:00:00Z"), 3600_000)).toBe(true)
  })

  test("decision reply: terminal / cancelled / duplicate rejected; duplicate correlation ids detected", () => {
    const item = { public_correlation_id: "q1", expires_at: "2026-12-24T00:00:00Z" }
    const reply = { channel: "user_message", correlation_id: "q1" }
    const now = Date.parse("2026-12-23T12:00:00Z")
    expect(validateDecisionReply(item, reply, now, { terminal: true }).reason).toBe("task_terminal")
    expect(validateDecisionReply(item, reply, now, { cancelled: true }).reason).toBe("task_cancelled")
    expect(validateDecisionReply(item, reply, now, { answered: true }).reason).toBe("reply_duplicate")
    expect(hasDuplicateCorrelationIds([{ public_correlation_id: "q1" }, { public_correlation_id: "q1" }])).toBe(true)
    expect(hasDuplicateCorrelationIds([{ public_correlation_id: "q1" }, { public_correlation_id: "q2" }])).toBe(false)
  })

  test("isStaleObservation explicit + token negatives (blank/unicode/authorized text)", () => {
    const now = Date.parse("2026-12-23T12:00:00Z")
    expect(isStaleObservation("2026-12-23T11:59:00Z", now, 3600_000)).toBe(false)
    expect(isStaleObservation("2020-01-01T00:00:00Z", now, 3600_000)).toBe(true)
    expect(isStaleObservation("bad", now, 3600_000)).toBe(true)
    // 无阈值配置/非法阈值 ⇒ fail-closed（unknown，不得当有效）
    expect(isStaleObservation("2026-12-23T11:59:00Z", now, undefined as any)).toBe(true)
    expect(isStaleObservation("2026-12-23T11:59:00Z", now, Number.NaN)).toBe(true)
    expect(isStaleObservation("2026-12-23T11:59:00Z", now, -1)).toBe(true)
    expect(isStaleObservation("2026-12-23T11:59:00Z", Number.NaN, 3600_000)).toBe(true)
    expect(isOpaqueTaskHandle("")).toBe(false)
    expect(isOpaqueTaskHandle("t handle")).toBe(false)
    expect(isOpaqueTaskHandle("t_authorized=true")).toBe(false)
    expect(isOpaqueTaskHandle("t_中文")).toBe(false)
  })
})
