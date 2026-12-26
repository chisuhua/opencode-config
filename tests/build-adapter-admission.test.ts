/**
 * build adapter 的 D5 不变量 + 唯一原子准入点（ADR-build-side-orchestration Task 2 / AC-2 / AC-3）。
 *
 * 过渡期机制**复用既有单写者面**（`pair.json` + `.role.lock`）：build adapter 经既有
 * `claimSlot` / `releaseSlotAuthorized` / `markCancelPending` / `enterStopGuard` / `waitStopped`
 * 参与，不并列第二套锁、不直接写登记/审计面。本测试证明这些既有 API 满足 ADR D5 八项不变量。
 */
import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import {
  admitBuildTask,
  claimSlot,
  markCancelPending,
  releaseSlotAuthorized,
  setSlotState,
  snapshotStopBaseline,
  waitStopped,
} from "../lib/delegate-async.ts"
import { enterStopGuard, leaveStopGuard, readPairs, stopGuardAt } from "../lib/delegate-core.ts"
import { mapReleaseAuthToControl } from "../lib/build-adapter.ts"

const TMP = mkdtempSync(path.join(tmpdir(), "build-adapter-admission-"))
afterAll(() => rmSync(TMP, { recursive: true, force: true }))

let seq = 0
function freshRoots() {
  const n = ++seq
  return { stateRoot: path.join(TMP, `state-${n}`), workRoot: path.join(TMP, `work-${n}`) }
}

function claim(args: {
  stateRoot: string
  workRoot: string
  sessionID: string
  busyOf?: Record<string, boolean>
  frontSessionID?: string
}) {
  return claimSlot({
    stateRoot: args.stateRoot,
    workRoot: args.workRoot,
    busyOf: args.busyOf ?? {},
    sessionID: args.sessionID,
    frontSessionID: args.frontSessionID ?? "front-1",
    agent: "build",
    kind: "engineering",
    register: true,
  })
}

function genOf(stateRoot: string, sessionID: string): number {
  return Number(readPairs(stateRoot)[sessionID]?.claim_gen ?? 0)
}

describe("Task 2 · 唯一原子准入点（pair/.role.lock 单写者，不并列第二套锁）", () => {
  test("two admissions on same canonical workRoot: only one admitted; second rejected with holder", () => {
    const { stateRoot, workRoot } = freshRoots()
    const c1 = claim({ stateRoot, workRoot, sessionID: "ses-a" })
    expect(c1.ok).toBe(true)
    const c2 = claim({ stateRoot, workRoot, sessionID: "ses-b" })
    expect(c2.ok).toBe(false)
    expect(c2.holder?.session_id).toBe("ses-a")
    // 不同 workRoot 不互斥（键 = canonical workRoot）
    const c3 = claim({ stateRoot, workRoot: `${workRoot}-other`, sessionID: "ses-c" })
    expect(c3.ok).toBe(true)
  })

  test("admitBuildTask (single-writer API): same workRoot second admission rejected; different workRoot ok", async () => {
    const { stateRoot, workRoot } = freshRoots()
    const ctx = {
      session: {
        get: async () => ({ time: { busy: 0, idle: 0 } }),
        context: async () => [],
      },
    }
    const r1 = await admitBuildTask({ ctx, stateRoot, workRoot, sessionID: "ses-a", frontSessionID: "front-1" })
    expect(r1.ok).toBe(true)
    const r2 = await admitBuildTask({ ctx, stateRoot, workRoot, sessionID: "ses-b", frontSessionID: "front-1" })
    expect(r2.ok).toBe(false)
    expect(r2.holder?.session_id).toBe("ses-a")
    const r3 = await admitBuildTask({
      ctx,
      stateRoot,
      workRoot: `${workRoot}-other`,
      sessionID: "ses-c",
      frontSessionID: "front-1",
    })
    expect(r3.ok).toBe(true)
  })

  test("stop guard (invariant 8): claim rejected while guard active; released after leaveStopGuard", () => {
    const { stateRoot, workRoot } = freshRoots()
    const token = enterStopGuard(stateRoot, workRoot, "ses-a", "front-1")
    expect(stopGuardAt(stateRoot, workRoot)?.backend_session_id).toBe("ses-a")
    const blocked = claim({ stateRoot, workRoot, sessionID: "ses-b" })
    expect(blocked.ok).toBe(false)
    expect(blocked.stopping?.backend_session_id).toBe("ses-a")
    leaveStopGuard(stateRoot, workRoot, token)
    expect(stopGuardAt(stateRoot, workRoot)).toBeUndefined()
    const allowed = claim({ stateRoot, workRoot, sessionID: "ses-b" })
    expect(allowed.ok).toBe(true)
  })

  test("cancel_pending pinned entry is not reconciled away by later claim (invariant 4)", () => {
    const { stateRoot, workRoot } = freshRoots()
    expect(claim({ stateRoot, workRoot, sessionID: "ses-a" }).ok).toBe(true)
    setSlotState(stateRoot, "ses-a", "active")
    const g = genOf(stateRoot, "ses-a")
    expect(
      markCancelPending({
        pairRoot: stateRoot,
        sessionID: "ses-a",
        expectedGen: g,
        pending: { baseline_idle: 1, baseline_running: false, at: new Date().toISOString() },
      }).ok,
    ).toBe(true)
    // busyOf 说 ses-a 看起来空闲，但被 cancel_pending 钉住 ⇒ reconcile 不得放行
    const c2 = claim({ stateRoot, workRoot, sessionID: "ses-b", busyOf: { "ses-a": false } })
    expect(c2.ok).toBe(false)
    expect(c2.holder?.session_id).toBe("ses-a")
    expect(readPairs(stateRoot)["ses-a"].cancel_pending).toBeTruthy()
  })
})

describe("ADR D13.1 · 墓碑无出边（写面守卫：墓碑不可被复活）", () => {
  test("认领：墓碑条目被拒（不 bump、不写 dispatching）", () => {
    const { stateRoot, workRoot } = freshRoots()
    expect(claim({ stateRoot, workRoot, sessionID: "ses-a" }).ok).toBe(true)
    setSlotState(stateRoot, "ses-a", "tombstone")
    const genBefore = genOf(stateRoot, "ses-a")
    const c = claim({ stateRoot, workRoot, sessionID: "ses-a" })
    expect(c.ok).toBe(false)
    expect(c.tombstoned?.session_id).toBe("ses-a")
    // 不得改写登记态、不得 bump 归属版本
    expect(readPairs(stateRoot)["ses-a"].state).toBe("tombstone")
    expect(genOf(stateRoot, "ses-a")).toBe(genBefore)
  })

  test("状态回填：墓碑不得被回翻成非墓碑态（拒绝 ⇒ 不写盘）", () => {
    const { stateRoot, workRoot } = freshRoots()
    expect(claim({ stateRoot, workRoot, sessionID: "ses-a" }).ok).toBe(true)
    setSlotState(stateRoot, "ses-a", "tombstone")
    expect(setSlotState(stateRoot, "ses-a", "active")).toBe(false)
    expect(readPairs(stateRoot)["ses-a"].state).toBe("tombstone")
  })

  test("授权释放：`suspended` 默认仍幂等 no-op；显式放行 ⇒ 期望状态集含 suspended ⇒ 墓碑", () => {
    const { stateRoot, workRoot } = freshRoots()
    expect(claim({ stateRoot, workRoot, sessionID: "ses-a" }).ok).toBe(true)
    setSlotState(stateRoot, "ses-a", "suspended")
    const g = genOf(stateRoot, "ses-a")
    // 默认（legacy 语义）⇒ 幂等 no-op
    const legacy = releaseSlotAuthorized({
      pairRoot: stateRoot,
      sessionID: "ses-a",
      expectedGen: g,
      expectedStates: ["active", "dispatching"],
      newState: "tombstone",
    })
    expect(legacy.ok).toBe(false)
    expect(legacy.reason).toBe("slot_already_released")
    expect(readPairs(stateRoot)["ses-a"].state).toBe("suspended")
    // 显式放行（目标态 D13.1）⇒ 期望状态集含 suspended ⇒ 墓碑
    const d3 = releaseSlotAuthorized({
      pairRoot: stateRoot,
      sessionID: "ses-a",
      expectedGen: g,
      expectedStates: ["active", "dispatching", "suspended"],
      allowSuspendedTombstone: true,
      newState: "tombstone",
    })
    expect(d3.ok).toBe(true)
    expect(readPairs(stateRoot)["ses-a"].state).toBe("tombstone")
  })
})

describe("Task 2 · D5 安全不变量（授权重验 / 证据门 / NotFound / force）", () => {
  test("claim_gen authorization (invariant 3): stale gen => slot_reclaimed; wrong state => slot_state_changed; released => idempotent no-op", () => {
    const { stateRoot, workRoot } = freshRoots()
    expect(claim({ stateRoot, workRoot, sessionID: "ses-a" }).ok).toBe(true)
    setSlotState(stateRoot, "ses-a", "active")
    const g = genOf(stateRoot, "ses-a")
    // stale gen (g - 1)
    const stale = releaseSlotAuthorized({
      pairRoot: stateRoot,
      sessionID: "ses-a",
      expectedGen: g - 1,
      expectedStates: ["active"],
      newState: "suspended",
    })
    expect(stale).toEqual({ ok: false, reason: "slot_reclaimed" })
    // wrong expected state
    const wrongState = releaseSlotAuthorized({
      pairRoot: stateRoot,
      sessionID: "ses-a",
      expectedGen: g,
      expectedStates: ["dispatching"],
      newState: "suspended",
    })
    expect(wrongState).toEqual({ ok: false, reason: "slot_state_changed" })
    // authorized release
    const ok = releaseSlotAuthorized({
      pairRoot: stateRoot,
      sessionID: "ses-a",
      expectedGen: g,
      expectedStates: ["active"],
      newState: "suspended",
    })
    expect(ok.ok).toBe(true)
    // second release => idempotent no-op
    const again = releaseSlotAuthorized({
      pairRoot: stateRoot,
      sessionID: "ses-a",
      expectedGen: g,
      expectedStates: ["active"],
      newState: "suspended",
    })
    expect(again).toEqual({ ok: false, reason: "slot_already_released" })
    // missing entry
    const gone = releaseSlotAuthorized({
      pairRoot: stateRoot,
      sessionID: "ses-none",
      expectedGen: 1,
      expectedStates: ["active"],
      newState: "suspended",
    })
    expect(gone).toEqual({ ok: false, reason: "slot_entry_gone" })
  })

  test("suspend branch (invariant 7): dispatching is not suspendable (expected active => slot_state_changed); markCancelPending is benign (no gen bump)", () => {
    const { stateRoot, workRoot } = freshRoots()
    expect(claim({ stateRoot, workRoot, sessionID: "ses-a" }).ok).toBe(true) // dispatching
    const g1 = genOf(stateRoot, "ses-a")
    const wrong = releaseSlotAuthorized({
      pairRoot: stateRoot,
      sessionID: "ses-a",
      expectedGen: g1,
      expectedStates: ["active"],
      newState: "suspended",
    })
    expect(wrong).toEqual({ ok: false, reason: "slot_state_changed" })
    setSlotState(stateRoot, "ses-a", "active")
    const g2 = genOf(stateRoot, "ses-a")
    expect(
      markCancelPending({
        pairRoot: stateRoot,
        sessionID: "ses-a",
        expectedGen: g2,
        pending: { baseline_idle: 1, baseline_running: false, at: new Date().toISOString() },
      }).ok,
    ).toBe(true)
    // benign write => claim_gen unchanged
    expect(genOf(stateRoot, "ses-a")).toBe(g2)
  })

  test("markCancelPending authorization: wrong gen not pinned; idle => slot_already_released", () => {
    const { stateRoot, workRoot } = freshRoots()
    expect(claim({ stateRoot, workRoot, sessionID: "ses-a" }).ok).toBe(true)
    setSlotState(stateRoot, "ses-a", "active")
    const g = genOf(stateRoot, "ses-a")
    const bad = markCancelPending({
      pairRoot: stateRoot,
      sessionID: "ses-a",
      expectedGen: g - 1,
      pending: { baseline_idle: 1, baseline_running: false, at: new Date().toISOString() },
    })
    expect(bad).toEqual({ ok: false, reason: "slot_reclaimed" })
    expect(readPairs(stateRoot)["ses-a"].cancel_pending).toBeUndefined()
    // idle/suspended => already released (no pin needed)
    releaseSlotAuthorized({
      pairRoot: stateRoot,
      sessionID: "ses-a",
      expectedGen: g,
      expectedStates: ["active"],
      newState: "suspended",
    })
    const noNeed = markCancelPending({
      pairRoot: stateRoot,
      sessionID: "ses-a",
      expectedGen: g + 1,
      pending: { baseline_idle: 1, baseline_running: false, at: new Date().toISOString() },
    })
    expect(noNeed).toEqual({ ok: false, reason: "slot_already_released" })
  })

  test("mapReleaseAuthToControl: ok / idempotent no-op => succeeded; authorization reject => rejected; unknown => unknown", () => {
    expect(mapReleaseAuthToControl({ ok: true })).toBe("succeeded")
    expect(mapReleaseAuthToControl({ ok: false, reason: "slot_already_released" })).toBe("succeeded")
    expect(mapReleaseAuthToControl({ ok: false, reason: "slot_reclaimed" })).toBe("rejected")
    expect(mapReleaseAuthToControl({ ok: false, reason: "slot_state_changed" })).toBe("rejected")
    expect(mapReleaseAuthToControl({ ok: false, reason: "slot_entry_gone" })).toBe("rejected")
    expect(mapReleaseAuthToControl({ ok: false, reason: "something_else" })).toBe("unknown")
  })
})

// ─────────────────── waitStopped 判据（invariant 1/2/5）───────────────────

function makeCtx(getImpl: (id: string) => any, waitImpl?: (input: any) => Promise<any>) {
  return {
    session: {
      get: async (input: any) => getImpl(input?.sessionID),
      context: async () => [],
      ...(waitImpl ? { wait: waitImpl } : {}),
    },
  }
}

describe("Task 2 · D5 停机判据（waitStopped：终态落定非 interrupt 返回值）", () => {
  test("running0=true requires watermark advance (time.idle > baseline) => stopped", async () => {
    let idle = 100
    let busy = 110
    const ctx = makeCtx(
      () => ({ time: { busy, idle } }),
      async () => {
        idle = 200 // terminal settles, watermark advances
        busy = 0
      },
    )
    const out = await waitStopped(ctx, "ses-a", { idle: 100, running: true }, 50)
    expect(out.stopped).toBe(true)
    expect(out.judge).toBe("wait")
  })

  test("running0=true but watermark NOT advanced => not stopped (even if wait resolves)", async () => {
    // wait returns (interrupt accepted) but busy still ahead of idle => contradiction => wait_no_op
    const ctx = makeCtx(() => ({ time: { busy: 150, idle: 100 } }), async () => {})
    const out = await waitStopped(ctx, "ses-a", { idle: 100, running: true }, 1)
    expect(out.stopped).toBe(false)
    expect(out.reason).toBe("wait_no_op")
  })

  test("running0=false (single instance): no watermark requirement => stopped", async () => {
    const ctx = makeCtx(() => ({ time: { busy: 0, idle: 100 } }), async () => {})
    const out = await waitStopped(ctx, "ses-a", { idle: 100, running: false }, 50)
    expect(out.stopped).toBe(true)
  })

  test("strict mode (multi-instance) requires watermark even when running0=false => not stopped on timeout", async () => {
    const ctx = makeCtx(() => ({ time: { busy: 0, idle: 100 } }), async () => {})
    const out = await waitStopped(ctx, "ses-a", { idle: 100, running: false }, 1, { strict: true })
    expect(out.stopped).toBe(false)
    expect(out.judge).toBe("degraded")
  })

  test("NotFound (session deleted) => stopped with reason missing (invariant 5 special case)", async () => {
    const err: any = new Error("Session not found")
    err._tag = "SessionNotFoundError"
    const ctx = makeCtx(() => undefined, async () => {
      throw err
    })
    const out = await waitStopped(ctx, "ses-a", { idle: 100, running: true }, 50)
    expect(out.stopped).toBe(true)
    expect(out.reason).toBe("missing")
  })

  test("unreadable baseline (unknown error) => snapshotStopBaseline null => caller must not release (invariant 2)", async () => {
    const ctx = makeCtx(() => {
      throw new Error("db hiccup")
    })
    expect(await snapshotStopBaseline(ctx, "ses-a")).toBeNull()
  })
})
