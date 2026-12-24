/**
 * build-adapter 纯核单测（ADR-build-side-orchestration Task 1）。
 * 覆盖：token v1 签发 / 内部态→D3 状态映射 / task generation + terminal latch /
 *       interrupted 分支 / 交付证据→D2 信封映射 / 停机取消控制结果 / role_class 失败分流 / 纯核边界。
 */
import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import path from "node:path"

import {
  TaskGenerationTracker,
  issueTaskHandle,
  mapInternalStateToD3,
  mapInterrupted,
  mapLegacyOutcome,
  mapRoleClassFailure,
  mapStopControlResult,
} from "../lib/build-adapter.ts"
import { isOpaqueTaskHandle } from "../lib/front-contract.ts"

const ROOT = path.join(import.meta.dir, "..")

describe("build-adapter: issueTaskHandle (v1 token)", () => {
  test("issues valid v1 opaque handles, unique, unguessable body length", () => {
    const seen = new Set<string>()
    for (let i = 0; i < 50; i++) {
      const h = issueTaskHandle()
      expect(h.startsWith("v1_")).toBe(true)
      expect(isOpaqueTaskHandle(h)).toBe(true)
      expect(seen.has(h)).toBe(false)
      seen.add(h)
    }
  })
})

describe("build-adapter: internal state -> D3 status mapping", () => {
  test("all internal states map per ADR D3 table", () => {
    expect(mapInternalStateToD3({ internalState: "dispatching", generationPhase: "pending", terminal: false })).toBe(
      "accepted",
    )
    expect(mapInternalStateToD3({ internalState: "active", generationPhase: "running", terminal: false })).toBe(
      "running",
    )
    expect(mapInternalStateToD3({ internalState: "active", generationPhase: "pending", terminal: false })).toBe(
      "accepted",
    )
    expect(mapInternalStateToD3({ internalState: "active", generationPhase: "finished", terminal: false })).toBe(
      "accepted",
    )
    expect(mapInternalStateToD3({ internalState: "idle", generationPhase: "pending", terminal: false })).toBe(
      "accepted",
    )
    expect(mapInternalStateToD3({ internalState: "idle", generationPhase: "running", terminal: false })).toBe(
      "accepted",
    ) // idle never running
    expect(mapInternalStateToD3({ internalState: "suspended", generationPhase: "running", terminal: false })).toBe(
      "suspended",
    )
    expect(mapInternalStateToD3({ internalState: "tombstone", generationPhase: "running", terminal: false })).toBe(
      "terminal",
    )
    expect(mapInternalStateToD3({ internalState: "weird", generationPhase: "pending", terminal: false })).toBe(
      "unknown",
    )
  })

  test("terminal latch wins over internalState; stale maps unknown unless terminal", () => {
    expect(mapInternalStateToD3({ internalState: "idle", generationPhase: "finished", terminal: true })).toBe(
      "terminal",
    )
    expect(mapInternalStateToD3({ internalState: "active", generationPhase: "running", terminal: false, stale: true })).toBe(
      "unknown",
    )
    expect(mapInternalStateToD3({ internalState: "active", generationPhase: "running", terminal: true, stale: true })).toBe(
      "terminal",
    )
  })
})

describe("build-adapter: task generation + terminal latch", () => {
  test("generation lifecycle: pending -> running -> finished -> terminal", () => {
    const t = new TaskGenerationTracker()
    const g = t.create("sess-front-1")
    expect(isOpaqueTaskHandle(g.handle)).toBe(true)
    expect(t.get(g.handle)?.generation).toBe(g.generation)
    expect(t.status(g.handle, "dispatching")).toBe("accepted")
    expect(t.markRunning(g.handle)).toBe(true)
    expect(t.status(g.handle, "active")).toBe("running")
    expect(t.markFinished(g.handle)).toBe(true)
    expect(t.status(g.handle, "active")).toBe("accepted")
    expect(t.markTerminal(g.handle)).toBe(true)
    expect(t.status(g.handle, "active")).toBe("terminal")
    expect(t.status(g.handle, "idle")).toBe("terminal")
  })

  test("terminal latch is irreversible: markRunning/markFinished cannot revive", () => {
    const t = new TaskGenerationTracker()
    const g = t.create("sess-front-1")
    t.markTerminal(g.handle)
    expect(t.markRunning(g.handle)).toBe(false)
    expect(t.markFinished(g.handle)).toBe(false)
    expect(t.status(g.handle, "active")).toBe("terminal")
    expect(t.get(g.handle)?.phase).toBe("finished")
  })

  test("task A terminal -> same session task B running -> query A still terminal", () => {
    const t = new TaskGenerationTracker()
    const a = t.create("sess-front-1")
    t.markRunning(a.handle)
    t.markTerminal(a.handle)
    const b = t.create("sess-front-1")
    expect(b.handle).not.toBe(a.handle)
    expect(t.markRunning(b.handle)).toBe(true)
    expect(t.status(b.handle, "active")).toBe("running")
    expect(t.status(a.handle, "idle")).toBe("terminal")
    expect(t.status(a.handle, "active")).toBe("terminal")
    expect(t.status("v1_unknownhandlexxxxxxxxxxxx", "active")).toBe("unknown")
  })
})

describe("build-adapter: interrupted by control intent", () => {
  test("suspend => suspended + terminal=false (stage envelope)", () => {
    const m = mapInterrupted("suspend")
    expect(m.d3State).toBe("suspended")
    expect(m.envelope).toEqual({ terminal: false })
    expect(m.riskText).toBeUndefined()
  })

  test("cancel / tombstone / vanished => terminal failed/unknown", () => {
    for (const src of ["cancel", "tombstone", "vanished"] as const) {
      const m = mapInterrupted(src)
      expect(m.d3State).toBe("terminal")
      expect(m.envelope).toEqual({ terminal: true, user_outcome: "failed", verification: "unknown" })
    }
  })

  test("force => terminal + risk text; unknown source => unknown, no terminal envelope", () => {
    const f = mapInterrupted("force")
    expect(f.d3State).toBe("terminal")
    expect(f.envelope).toEqual({ terminal: true, user_outcome: "failed", verification: "unknown" })
    expect(f.riskText).toContain("可能仍在写")
    const u = mapInterrupted("unknown")
    expect(u.d3State).toBe("unknown")
    expect(u.envelope).toBeNull()
  })
})

describe("build-adapter: legacy outcome -> D2 envelope mapping", () => {
  test("succeeded / verified / unverified / failed / unknown / busy", () => {
    expect(mapLegacyOutcome({ outcome: "succeeded", verified: true })).toEqual({
      user_outcome: "completed",
      verification: "verified",
    })
    expect(mapLegacyOutcome({ outcome: "succeeded" })).toEqual({ user_outcome: "partial", verification: "unverified" })
    expect(mapLegacyOutcome({ outcome: "unverified" })).toEqual({ user_outcome: "partial", verification: "unverified" })
    expect(mapLegacyOutcome({ outcome: "no_work_evidence" })).toEqual({
      user_outcome: "partial",
      verification: "unverified",
    })
    expect(mapLegacyOutcome({ outcome: "failed" })).toEqual({ user_outcome: "failed" })
    expect(mapLegacyOutcome({ outcome: "unknown" })).toEqual({ verification: "unknown" })
    expect(mapLegacyOutcome({ outcome: "busy" })).toEqual({ submit: "rejected" })
  })

  test("interrupted branches: suspend vs cancel vs unknown source; verifiable evidence -> partial", () => {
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
    expect(
      mapLegacyOutcome({ outcome: "interrupted", interruptedSource: "cancel", hasVerifiableEvidence: true }),
    ).toEqual({
      d3State: "terminal",
      terminal: true,
      user_outcome: "partial",
      verification: "unverified",
    })
    expect(mapLegacyOutcome({ outcome: "interrupted", interruptedSource: "force" }).riskText).toContain("可能仍在写")
    expect(mapLegacyOutcome({ outcome: "interrupted" })).toEqual({ d3State: "unknown" })
  })
})

describe("build-adapter: stop/cancel control result mapping (D5)", () => {
  test("success / forced / evidence insufficient / authorization denied / stale / partial / unsupported", () => {
    expect(mapStopControlResult({ action: "cancel", outcome: "success" })).toEqual({ result: "succeeded" })
    expect(mapStopControlResult({ action: "suspend", outcome: "success" })).toEqual({ result: "succeeded" })
    const forced = mapStopControlResult({ action: "cancel", outcome: "success", forced: true })
    expect(forced.result).toBe("succeeded")
    expect(forced.envelopeVerification).toBe("unknown")
    expect(forced.riskText).toContain("可能仍在写")
    expect(
      mapStopControlResult({ action: "cancel", outcome: "evidence_insufficient", forcedAvailable: true }),
    ).toEqual({ result: "rejected", forcedAvailable: true })
    expect(mapStopControlResult({ action: "cancel", outcome: "authorization_denied" })).toEqual({ result: "rejected" })
    expect(mapStopControlResult({ action: "cancel", outcome: "stale_or_unknown" })).toEqual({ result: "unknown" })
    expect(mapStopControlResult({ action: "cancel", outcome: "partial" })).toEqual({ result: "unknown" })
    expect(mapStopControlResult({ action: "suspend", outcome: "unsupported" })).toEqual({ result: "unsupported" })
    expect(() => mapStopControlResult({ action: "restart", outcome: "success" })).toThrow()
  })

  test("role_class validation failure: pre_submit vs post_submit", () => {
    expect(mapRoleClassFailure("pre_submit")).toEqual({ submit: "rejected" })
    expect(mapRoleClassFailure("post_submit")).toEqual({ user_outcome: "failed", verification: "unknown" })
  })
})

describe("build-adapter: pure core boundary", () => {
  test("no I/O / lock / persistence imports in lib/build-adapter.ts", () => {
    const src = readFileSync(path.join(ROOT, "lib", "build-adapter.ts"), "utf8")
    expect(src).not.toMatch(/from\s+["']node:(fs|net|http|https)["']/)
    expect(src).not.toMatch(/readFileSync|writeFileSync|openSync|withLock|pair\.json|ledger\.jsonl/)
  })
})
