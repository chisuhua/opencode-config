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
  isOpaqueTaskHandle,
  isValidTimestamp,
  validateControlResult,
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
    expect(isOpaqueTaskHandle("x".repeat(TOKEN_MAX_BYTES + 1))).toBe(false)
    expect(isOpaqueTaskHandle("x".repeat(TOKEN_MAX_BYTES))).toBe(true)
    expect(TOKEN_DISPLAY_TRUNCATE).toBe(64)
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
