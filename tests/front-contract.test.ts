/**
 * front-contract（D2 用户级结果信封 / D3 通用任务控制协议）校验器单测。
 * 依据：`docs/adr/ADR-front-user-interface-boundary.md`；命名权威：`docs/front-user-interface-contract.md`。
 */
import { describe, expect, test } from "bun:test"

import {
  CONTROL_ACTIONS,
  CONTROL_RESULTS,
  DECISION_CATEGORIES,
  LEGACY_OUTCOME_MAPPING,
  PROVENANCES,
  REVERSIBILITIES,
  SCHEMA_VERSION,
  SUBMIT_RESULTS,
  TASK_STATES,
  TOKEN_DISPLAY_TRUNCATE,
  TOKEN_MAX_BYTES,
  TOKEN_MIN_BODY_CHARS,
  USER_OUTCOMES,
  VERIFICATIONS,
  controlIdempotencyScopeKey,
  controlOutcomeForState,
  correlationLookupKey,
  correlationScopeKey,
  hasDuplicateCorrelationIds,
  isHandleExpired,
  isOpaqueTaskHandle,
  isStaleObservation,
  isTerminalTaskState,
  isValidScopeId,
  isValidTimestamp,
  submitIdempotencyScopeKey,
  truncateTokenForDisplay,
  validateControlResult,
  validateDecisionReply,
  validateEnvelope,
  validateProvenanceWrite,
  validateStatus,
  validateSubmitResult,
} from "../lib/front-contract.ts"

/** v1 token: `v1_` + 22-char body. */
const V1_HANDLE = `v1_${"x".repeat(22)}`
const handleWithBody = (body: string) => `v1_${body}`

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
    requested_scope: "worktree W1",
    expires_at: "2026-12-24T00:00:00Z",
    ...overrides,
  }
}

function decisionItem(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    category: "front_autonomous",
    conclusion: "done",
    basis: "plan step 1",
    risk: "",
    actual_action: "commit",
    reversibility: "reversible",
    correction_entry: "",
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

  test("schema_version=3 current; v1/v2 / unknown / non-number are fail-closed", () => {
    expect(SCHEMA_VERSION).toBe(3)
    expect(validateEnvelope(baseEnvelope())).toEqual({ ok: true, errors: [] })
    expect(validateEnvelope(baseEnvelope({ schema_version: 1 })).errors).toContain("unknown_schema_version:1")
    expect(validateEnvelope(baseEnvelope({ schema_version: 2 })).errors).toContain("unknown_schema_version:2")
    expect(validateEnvelope(baseEnvelope({ schema_version: 99 })).errors).toContain("unknown_schema_version:99")
    expect(validateEnvelope(baseEnvelope({ schema_version: "3" })).errors).toContain("schema_version_not_number")
  })

  test("v3 同构：无 delivery_evidence 的信封通过（非 build mock 形态，V27 ⑤）", () => {
    expect(validateEnvelope(baseEnvelope())).toEqual({ ok: true, errors: [] })
    expect(validateEnvelope(baseEnvelope({ delivery_evidence: null }))).toEqual({ ok: true, errors: [] })
  })

  test("V27 ② delivery_evidence 子字段契约：非 null ⇒ 全字段必填/类型枚举/basis 一致性（未知子键忽略）", () => {
    const de = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
      changed_files: ["a.txt"],
      out_of_scope_files: [],
      changed_files_unattributed: [],
      evidence_base: "1111111111111111111111111111111111111111",
      evidence_head: "2222222222222222222222222222222222222222",
      evidence_basis: "head",
      scope_check: "ok",
      host_outcome: "succeeded",
      no_work_evidence: false,
      still_running: false,
      artifacts: 1,
      write_tool_calls: 1,
      model_switched: false,
      final_is_role_opening: false,
      ...overrides,
    })
    const withEvidence = (overrides: Record<string, unknown> = {}) =>
      validateEnvelope(baseEnvelope({ delivery_evidence: de(overrides) }))

    expect(withEvidence()).toEqual({ ok: true, errors: [] })
    // 未知子键忽略
    expect(withEvidence({ unknown_key: "x" })).toEqual({ ok: true, errors: [] })

    // 缺失字段 / 标志位不得省略（fail-closed）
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
      const item = de()
      delete item[k]
      const r = validateEnvelope(baseEnvelope({ delivery_evidence: item }))
      expect(r.ok, `缺 ${k} 应 fail-closed`).toBe(false)
      expect(r.errors).toContain(`delivery_evidence_missing:${k}`)
    }

    // 类型错 / 枚举非法 / artifacts 非数组须 number
    expect(withEvidence({ changed_files: "a.txt" }).ok).toBe(false)
    expect(withEvidence({ artifacts: [1] }).ok).toBe(false)
    expect(withEvidence({ artifacts: -1 }).ok).toBe(false)
    expect(withEvidence({ write_tool_calls: "1" }).ok).toBe(false)
    expect(withEvidence({ still_running: "false" }).ok).toBe(false)
    expect(withEvidence({ evidence_basis: "unknown" }).errors).toContain("delivery_evidence_invalid:evidence_basis")
    expect(withEvidence({ scope_check: "maybe" }).errors).toContain("delivery_evidence_invalid:scope_check")
    expect(validateEnvelope(baseEnvelope({ delivery_evidence: "nope" })).ok).toBe(false)
    expect(validateEnvelope(baseEnvelope({ delivery_evidence: [] })).ok).toBe(false)

    // basis / head 一致性
    expect(withEvidence({ evidence_base: null }).errors).toContain("delivery_evidence_basis_head_requires_base_sha")
    expect(withEvidence({ evidence_head: null }).errors).toContain("delivery_evidence_basis_head_requires_head_sha")
    expect(withEvidence({ evidence_basis: "no_head" }).errors).toContain(
      "delivery_evidence_basis_non_head_requires_null_base",
    )
    expect(withEvidence({ evidence_basis: "no_head", evidence_base: null, evidence_head: null }).ok).toBe(true)
    expect(withEvidence({ evidence_basis: "no_repo", evidence_base: null, evidence_head: null }).ok).toBe(true)
    expect(withEvidence({ evidence_basis: "no_repo", evidence_base: "1111" }).ok).toBe(false)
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
    const mk = (overrides: Record<string, unknown> = {}) =>
      baseEnvelope({
        user_outcome: "needs_user_decision",
        terminal: false,
        verification: "not_applicable",
        needs_user_decision: [needItem(overrides)],
      })
    expect(validateEnvelope(mk({ public_correlation_id: "" })).errors).toContain("need_missing_correlation_id:0")
    expect(validateEnvelope(mk({ public_correlation_id: "q 1" })).errors).toContain(
      "need_invalid_correlation_id:0",
    )
    expect(validateEnvelope(mk({ public_correlation_id: "q".repeat(129) })).errors).toContain(
      "need_invalid_correlation_id:0",
    )
    expect(validateEnvelope(mk({ expires_at: "bad" })).errors).toContain("need_invalid_expires_at:0")
    expect(validateEnvelope(mk({ question: "" })).errors).toContain("need_missing_question:0")
    expect(validateEnvelope(mk({ options: [] })).errors).toContain("need_invalid_options:0")
    expect(validateEnvelope(mk({ options: [{ label: "", cost: "x" }] })).errors).toContain(
      "need_invalid_option:0:0",
    )
    expect(validateEnvelope(mk({ options: [{ label: "yes", cost: "" }] })).errors).toContain(
      "need_invalid_option:0:0",
    )
    expect(validateEnvelope(mk({ requested_action: "" })).errors).toContain("need_missing_requested_action:0")
    expect(validateEnvelope(mk({ requested_scope: "" })).errors).toContain("need_missing_requested_scope:0")
    const missingScope = needItem()
    delete missingScope.requested_scope
    expect(
      validateEnvelope(
        baseEnvelope({
          user_outcome: "needs_user_decision",
          terminal: false,
          verification: "not_applicable",
          needs_user_decision: [missingScope],
        }),
      ).errors,
    ).toContain("need_missing_requested_scope:0")
  })

  test("provenance: host_observed only writable by host", () => {
    expect(validateProvenanceWrite("host_observed", "backend")).toBe(false)
    expect(validateProvenanceWrite("host_observed", "host")).toBe(true)
    expect(validateProvenanceWrite("backend_self_report", "backend")).toBe(true)
  })
})

describe("generic task control protocol (D3)", () => {
  test("submit accepted requires a valid opaque handle", () => {
    expect(validateSubmitResult({ result: "accepted", task_handle: V1_HANDLE })).toEqual({ ok: true, errors: [] })
    expect(validateSubmitResult({ result: "accepted" }).errors).toContain("accepted_missing_task_handle")
    expect(
      validateSubmitResult({ result: "accepted", task_handle: "manifest-deadbeef" }).errors,
    ).toContain("accepted_invalid_task_handle")
    expect(
      validateSubmitResult({ result: "accepted", task_handle: "t_abc123" }).errors,
    ).toContain("accepted_invalid_task_handle")
  })

  test("submit rejected: no handle, requires reason (capacity rejection; no queue)", () => {
    expect(validateSubmitResult({ result: "rejected", reason: "slot occupied" })).toEqual({ ok: true, errors: [] })
    expect(validateSubmitResult({ result: "rejected", task_handle: V1_HANDLE, reason: "x" }).errors).toContain(
      "rejected_must_not_have_task_handle",
    )
    expect(validateSubmitResult({ result: "rejected" }).errors).toContain("rejected_missing_reason")
  })

  test("task_handle v1 version + opacity constraints", () => {
    expect(isOpaqueTaskHandle(V1_HANDLE)).toBe(true)
    expect(isOpaqueTaskHandle(`${"v1_"}${"x".repeat(253)}`)).toBe(true) // total 256 bytes
    expect(isOpaqueTaskHandle(`${"v1_"}${"x".repeat(254)}`)).toBe(false) // total 257 bytes
    expect(handleWithBody("a".repeat(22))).toBe(`v1_${"a".repeat(22)}`)
    // version field: missing / leading zero / unsupported version
    expect(isOpaqueTaskHandle("t_abc123")).toBe(false) // no version prefix (old form)
    expect(isOpaqueTaskHandle("v1_" + "x".repeat(TOKEN_MIN_BODY_CHARS - 1))).toBe(false) // short body
    expect(isOpaqueTaskHandle("v01_" + "x".repeat(22))).toBe(false) // leading zero
    expect(isOpaqueTaskHandle("v2_" + "x".repeat(22))).toBe(false) // unsupported version
    expect(isOpaqueTaskHandle("v1_" + "x".repeat(22))).toBe(true)
    expect(isOpaqueTaskHandle("v1_" + "x".repeat(22) + "/slash")).toBe(false)
    // forbidden substrings (case-insensitive) still rejected with valid version+length
    for (const bad of ["manifest", "result", "input_refs", "decision_id", "supersedes", "run_id", "role_class", "pipeline_check", "single-slot"]) {
      expect(isOpaqueTaskHandle(`v1_${bad}${"x".repeat(Math.max(0, 22 - bad.length))}`)).toBe(false)
    }
    expect(TOKEN_DISPLAY_TRUNCATE).toBe(64)
  })

  test("token display truncation: <=64 unchanged; truncated => 63 code points + ellipsis (not valid handle)", () => {
    expect(truncateTokenForDisplay("short")).toBe("short")
    const t = truncateTokenForDisplay("x".repeat(80))
    expect(t).toBe(`${"x".repeat(63)}…`)
    expect(Array.from(t).length).toBe(TOKEN_DISPLAY_TRUNCATE)
    const ct = truncateTokenForDisplay("汉".repeat(80))
    expect(Array.from(ct).length).toBe(TOKEN_DISPLAY_TRUNCATE)
    expect(ct.endsWith("…")).toBe(true)
    // truncated handle must never pass validation
    const longHandle = `v1_${"a".repeat(100)}`
    expect(isOpaqueTaskHandle(longHandle)).toBe(true)
    expect(isOpaqueTaskHandle(truncateTokenForDisplay(longHandle))).toBe(false)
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
    expect(DECISION_CATEGORIES).toEqual(["front_autonomous", "upstream_adopted", "backend_independent"])
    expect(REVERSIBILITIES).toEqual(["reversible", "irreversible", "unknown"])
  })
})

describe("decisions[] structure + enum conflict cases (D2)", () => {
  test("decisions items require all D2 fields", () => {
    expect(validateEnvelope(baseEnvelope({ decisions: [decisionItem()] })).ok).toBe(true)
    expect(validateEnvelope(baseEnvelope({ decisions: [decisionItem({ category: "nope" })] })).errors).toContain(
      "decision_invalid_category:0",
    )
    expect(
      validateEnvelope(baseEnvelope({ decisions: [decisionItem({ reversibility: "maybe" })] })).errors,
    ).toContain("decision_invalid_reversibility:0")
    expect(validateEnvelope(baseEnvelope({ decisions: [decisionItem({ conclusion: "" })] })).errors).toContain(
      "decision_missing_conclusion:0",
    )
    expect(validateEnvelope(baseEnvelope({ decisions: [decisionItem({ basis: "" })] })).errors).toContain(
      "decision_invalid_basis:0",
    )
    expect(validateEnvelope(baseEnvelope({ decisions: [decisionItem({ basis: null })] })).ok).toBe(true)
    expect(validateEnvelope(baseEnvelope({ decisions: [decisionItem({ risk: null })] })).ok).toBe(true)
    expect(validateEnvelope(baseEnvelope({ decisions: [decisionItem({ risk: 1 })] })).errors).toContain(
      "decision_invalid_risk:0",
    )
    expect(validateEnvelope(baseEnvelope({ decisions: [decisionItem({ actual_action: "" })] })).errors).toContain(
      "decision_missing_actual_action:0",
    )
    expect(validateEnvelope(baseEnvelope({ decisions: [decisionItem({ correction_entry: null })] })).ok).toBe(true)
    expect(validateEnvelope(baseEnvelope({ decisions: [decisionItem({ correction_entry: 1 })] })).errors).toContain(
      "decision_invalid_correction_entry:0",
    )
    const missingBasis = decisionItem()
    delete missingBasis.basis
    expect(validateEnvelope(baseEnvelope({ decisions: [missingBasis] })).errors).toContain(
      "decision_invalid_basis:0",
    )
  })

  test("decision.source_summary required per category + allowed fields validated", () => {
    for (const category of ["upstream_adopted", "backend_independent"]) {
      expect(validateEnvelope(baseEnvelope({ decisions: [decisionItem({ category })] })).errors).toContain(
        "decision_missing_source_summary:0",
      )
      expect(
        validateEnvelope(
          baseEnvelope({ decisions: [decisionItem({ category, source_summary: { backend_alias: "b" } })] }),
        ).ok,
      ).toBe(true)
    }
    expect(
      validateEnvelope(
        baseEnvelope({ decisions: [decisionItem({ source_summary: { backend_alias: null, observed_at: null } })] }),
      ).ok,
    ).toBe(true)
    expect(
      validateEnvelope(
        baseEnvelope({ decisions: [decisionItem({ source_summary: { task_handle: "not-a-handle" } })] }),
      ).errors,
    ).toContain("decision_invalid_source_summary_field:0:task_handle")
    expect(
      validateEnvelope(
        baseEnvelope({ decisions: [decisionItem({ source_summary: { task_handle: V1_HANDLE, observed_at: "2026-12-24T00:00:00Z" } })] }),
      ).ok,
    ).toBe(true)
    expect(
      validateEnvelope(baseEnvelope({ decisions: [decisionItem({ source_summary: { observed_at: "bad" } })] })).errors,
    ).toContain("decision_invalid_source_summary_field:0:observed_at")
    expect(
      validateEnvelope(baseEnvelope({ decisions: [decisionItem({ source_summary: { backend_alias: 1 } })] })).errors,
    ).toContain("decision_invalid_source_summary_field:0:backend_alias")
    // unknown fields inside source_summary are ignored
    expect(
      validateEnvelope(baseEnvelope({ decisions: [decisionItem({ source_summary: { backend_alias: "b", extra: "x" } })] })).ok,
    ).toBe(true)
    expect(validateEnvelope(baseEnvelope({ decisions: [decisionItem({ source_summary: "nope" })] })).errors).toContain(
      "decision_invalid_source_summary:0",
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

describe("scope id + idempotency / correlation key builders (D3, pure functions)", () => {
  test("isValidScopeId: 1–128 chars, no whitespace/control", () => {
    expect(isValidScopeId("q-1")).toBe(true)
    expect(isValidScopeId("x".repeat(128))).toBe(true)
    expect(isValidScopeId("x".repeat(129))).toBe(false)
    expect(isValidScopeId("")).toBe(false)
    expect(isValidScopeId("q 1")).toBe(false)
    expect(isValidScopeId("q\t1")).toBe(false)
    expect(isValidScopeId("q\u00001")).toBe(false)
    expect(isValidScopeId(1)).toBe(false)
  })

  test("submitIdempotencyScopeKey: deterministic, distinct dimensions, null when key missing", () => {
    expect(submitIdempotencyScopeKey("s1", undefined)).toBeNull()
    expect(submitIdempotencyScopeKey("s1", null)).toBeNull()
    const k1 = submitIdempotencyScopeKey("s1", "k1")
    expect(k1).toBe(submitIdempotencyScopeKey("s1", "k1"))
    expect(k1).not.toBe(submitIdempotencyScopeKey("s2", "k1"))
    expect(k1).not.toBe(submitIdempotencyScopeKey("s1", "k2"))
    expect(k1).not.toBe(controlIdempotencyScopeKey("s1", V1_HANDLE, "cancel", "k1"))
    expect(k1).toContain('["submit"')
    expect(() => submitIdempotencyScopeKey("", "k1")).toThrow()
    expect(() => submitIdempotencyScopeKey("s1", "k 1")).toThrow()
  })

  test("controlIdempotencyScopeKey: action dimension + null when key missing + invalid inputs throw", () => {
    expect(controlIdempotencyScopeKey("s1", V1_HANDLE, "cancel", undefined)).toBeNull()
    const a = controlIdempotencyScopeKey("s1", V1_HANDLE, "suspend", "k1")
    const b = controlIdempotencyScopeKey("s1", V1_HANDLE, "cancel", "k1")
    expect(a).not.toBe(b)
    expect(a).toBe(controlIdempotencyScopeKey("s1", V1_HANDLE, "suspend", "k1"))
    expect(a).not.toBe(controlIdempotencyScopeKey("s2", V1_HANDLE, "suspend", "k1"))
    expect(() => controlIdempotencyScopeKey("s1", "bad-handle", "cancel", "k1")).toThrow()
    expect(() => controlIdempotencyScopeKey("s1", V1_HANDLE, "restart", "k1")).toThrow()
  })

  test("correlationLookupKey / correlationScopeKey: full tuple keys", () => {
    const lk = correlationLookupKey("s1", V1_HANDLE, "q1")
    expect(lk).toBe(correlationLookupKey("s1", V1_HANDLE, "q1"))
    expect(lk).not.toBe(correlationLookupKey("s2", V1_HANDLE, "q1"))
    expect(lk).not.toBe(correlationLookupKey("s1", V1_HANDLE, "q2"))
    expect(lk).not.toBe(correlationLookupKey("s1", `v1_${"y".repeat(22)}`, "q1"))
    const sk = correlationScopeKey("s1", V1_HANDLE)
    expect(sk).toBe(correlationScopeKey("s1", V1_HANDLE))
    expect(sk).not.toBe(correlationScopeKey("s2", V1_HANDLE))
    expect(lk).toContain(JSON.stringify(["s1", V1_HANDLE, "q1"]))
    expect(() => correlationLookupKey("s1", V1_HANDLE, "q 1")).toThrow()
    expect(() => correlationLookupKey("s1", "bad-handle", "q1")).toThrow()
    expect(() => correlationScopeKey("", V1_HANDLE)).toThrow()
  })
})
