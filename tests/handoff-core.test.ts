/**
 * handoff-core —— 第二刀 `lib/handoff.ts` 与分区写入函数的单测（T4–T8）。
 *
 * fixture 硬规则：每例独立临时目录；不读真实 HOME；注入时钟。
 */
import { describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import { writeSessionRolePartition } from "../lib/delegate-core.ts"
import { acquireLease, checkLeaseForWrite } from "../lib/role-lease.ts"
import { decideWrite } from "../lib/role-policy.ts"
import {
  runHandoff,
  acquireHandoffMarker,
  backfillToSession,
  buildHandoffMaterial,
  checkHandoffFeasibility,
  commitHandoffOwnership,
  compensateHandoffMarker,
  discardManualHandoff,
  enterFreePhase,
  expireFreePhaseIfStale,
  findManualHandoffResumedTo,
  findPendingManualHandoffs,
  hasPendingManualHandoff,
  isFreePhaseFrozen,
  isHandoffInFlight,
  isManualPendingMaterial,
  isRoleFileCorrupt,
  readHandoffMaterial,
  readHandoffMarker,
  removeFreePhase,
  renderHandoffMarkdown,
  resumeHandoff,
  saveManualHandoff,
  writeFreePhaseMarker,
  writeHandoffMaterial,
  writeTombstone,
} from "../lib/handoff.ts"

function makeStateRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), "ho-"))
  mkdirSync(path.join(root, ".rddf", "state"), { recursive: true })
  writeFileSync(
    path.join(root, ".rddf", "state", "role.json"),
    JSON.stringify(
      {
        current_role: "buildermirror",
        updated_at: "2026-12-14T00:00:00.000Z",
        updated_by: "user",
        session_id: "ses_other_keep",
        auto_switch_window: null,
        history: [],
        schema_version: "role-v2",
        sessions: {
          other: { current_role: "planner", auto_switch_window: null, auto_answer: null, updated_at: "2026-12-01T00:00:00Z" },
        },
      },
      null,
      2,
    ) + "\n",
  )
  return root
}

describe("T6 分区写入函数（不得复用 writeRoleSession）", () => {
  const NEW_SID = "ses_new_partition_aaaa"

  test("读-改-写：保留其它会话分区；新分区只有 current_role（无三禁则键）；顶层镜像不变", () => {
    const root = makeStateRoot()
    writeSessionRolePartition(root, NEW_SID, "architect")
    const role = JSON.parse(readFileSync(path.join(root, ".rddf", "state", "role.json"), "utf8"))
    expect(role.sessions.other.current_role).toBe("planner")
    expect(role.sessions[NEW_SID].current_role).toBe("architect")
    expect(role.sessions[NEW_SID]).not.toHaveProperty("role_class")
    expect(role.sessions[NEW_SID]).not.toHaveProperty("auto_switch_window")
    expect(role.sessions[NEW_SID]).not.toHaveProperty("auto_answer")
    expect(role.current_role).toBe("buildermirror")
    expect(role.session_id).toBe("ses_other_keep")
  })

  test("原子写：无 .tmp-* 残留", () => {
    const root = makeStateRoot()
    writeSessionRolePartition(root, NEW_SID, "builder")
    const files = readdirSync(path.join(root, ".rddf", "state"))
    expect(files.filter((f) => f.includes(".tmp-"))).toEqual([])
  })

  test("写入后 resolveRole(newSid) = 继承角色", async () => {
    const root = makeStateRoot()
    const { resolveRole } = await import("../lib/role-identity.ts")
    writeSessionRolePartition(root, NEW_SID, "architect")
    const r = resolveRole({ stateRoot: root, globalRoot: root, sessionID: NEW_SID, agent: "build" })
    expect(r.role).toBe("architect")
    expect(r.source).toBe("partition")
  })
})

const OLD_SID = "ses_old_handoff_cccccccccccc"
const TO_SID = "ses_new_handoff_dddddddddd"
const NOW = () => new Date("2026-12-15T01:00:00.000Z")

describe("T4 材料 JSON + 三个落点的 I/O", () => {
  test("buildHandoffMaterial：全部键存在（governance_tasks 必为数组）", () => {
    const m = buildHandoffMaterial({
      fromSession: OLD_SID,
      agent: "build",
      role: "builder",
      handoffModel: "minimax-cn/MiniMax-M3.1-Flash",
      handoffDepth: 1,
      generatedAt: NOW().toISOString(),
    })
    for (const key of [
      "schema",
      "from_session",
      "to_session",
      "agent",
      "role",
      "handoff_model",
      "handoff_depth",
      "generated_at",
      "git",
      "context",
      "summary",
      "tasks",
      "governance_tasks",
    ]) {
      expect(m, `缺键 ${key}`).toHaveProperty(key)
    }
    expect(Array.isArray(m.governance_tasks)).toBe(true)
    expect(Array.isArray(m.tasks)).toBe(true)
    expect(m.schema).toBe("handoff-v1")
    expect(m.to_session).toBeNull()
  })

  test("两次写：骨架含 handoff_depth ⇒ create 后只回填 to_session", () => {
    const root = makeStateRoot()
    const m = buildHandoffMaterial({
      fromSession: OLD_SID,
      agent: "build",
      role: "architect",
      handoffModel: "minimax-cn/MiniMax-M3.1-Flash",
      handoffDepth: 2,
      generatedAt: NOW().toISOString(),
      governanceTasks: ["改 ADR"],
    })
    writeHandoffMaterial(root, m)
    const before = readHandoffMaterial(root, OLD_SID)
    expect(before?.handoff_depth).toBe(2)
    expect(before?.to_session).toBeNull()

    backfillToSession(root, OLD_SID, TO_SID)
    const after = readHandoffMaterial(root, OLD_SID)
    expect(after?.to_session).toBe(TO_SID)
    expect(after?.handoff_depth).toBe(2)
    expect(after?.governance_tasks).toEqual(["改 ADR"])
  })

  test("readHandoffMaterial 缺失 ⇒ null", () => {
    const root = makeStateRoot()
    expect(readHandoffMaterial(root, OLD_SID)).toBeNull()
  })
})

describe("T4/T8 收尾态标记 + 预检 6 项 + 冻结超时", () => {
  const full = {
    enabled: true,
    pairReadable: true,
    role: "builder",
    leaseHolderOk: true,
    limitsOk: true,
    isBuildMainSession: true,
  }

  test("预检全过 ⇒ ok；任一项不过 ⇒ 不冻结且不写标记", () => {
    const root = makeStateRoot()
    expect(checkHandoffFeasibility(full).ok).toBe(true)
    for (const key of ["enabled", "pairReadable", "role", "leaseHolderOk", "limitsOk", "isBuildMainSession"] as const) {
      const bad = { ...full, [key]: key === "role" ? "no-role" : false } as any
      expect(checkHandoffFeasibility(bad).ok, `${key} 不过时预检应失败`).toBe(false)
      expect(enterFreePhase(root, OLD_SID, "opencode/free", bad, { now: NOW }).frozen).toBe(false)
      expect(isFreePhaseFrozen(root, OLD_SID), `${key} 不过时不得冻结`).toBe(false)
    }
    expect(enterFreePhase(root, OLD_SID, "opencode/free", full, { now: NOW }).frozen).toBe(true)
    expect(isFreePhaseFrozen(root, OLD_SID)).toBe(true)
  })

  test("标记损坏 / 不可读 ⇒ fail-closed（仍判冻结）", () => {
    const root = makeStateRoot()
    const dir = path.join(root, ".rddf", "state", "free-phase")
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(dir, `${OLD_SID}.json`), "{ not json")
    expect(isFreePhaseFrozen(root, OLD_SID)).toBe(true)
  })

  test("冻结超时（超过 freezeTimeoutMs）⇒ 删除标记，不论是否有在途尝试", () => {
    const root = makeStateRoot()
    writeFreePhaseMarker(root, OLD_SID, "opencode/free", NOW)
    const later = () => new Date(NOW().getTime() + 20_000)
    expect(expireFreePhaseIfStale(root, OLD_SID, 10_000, later)).toBe(true)
    expect(isFreePhaseFrozen(root, OLD_SID)).toBe(false)
    expect(expireFreePhaseIfStale(root, OLD_SID, 10_000, NOW)).toBe(false)
  })

  test("离开 free 段 / 释放 ⇒ removeFreePhase 删标记", () => {
    const root = makeStateRoot()
    writeFreePhaseMarker(root, OLD_SID, "opencode/free", NOW)
    removeFreePhase(root, OLD_SID)
    expect(existsSync(path.join(root, ".rddf", "state", "free-phase", `${OLD_SID}.json`))).toBe(false)
  })
})

describe("T7 marker 幂等锁 + 尝试次数上限 2（文件不删、attempts 不归零）", () => {
  test("首次 acquire 成功；持有期间再次 acquire 被拒", () => {
    const root = makeStateRoot()
    const a = acquireHandoffMarker(root, OLD_SID, { now: NOW, ttlMs: 60_000 })
    expect(a.ok).toBe(true)
    const b = acquireHandoffMarker(root, OLD_SID, { now: NOW, ttlMs: 60_000 })
    expect(b.ok).toBe(false)
  })

  test("补偿：holder 释放、文件仍在、attempts +1；第二次补偿 attempts=2；第三次 acquire 被拒", () => {
    const root = makeStateRoot()
    const markerFile = path.join(root, ".rddf", "state", "handoff-marker", `${OLD_SID}.json`)
    expect(acquireHandoffMarker(root, OLD_SID, { now: NOW, ttlMs: 60_000 }).ok).toBe(true)
    compensateHandoffMarker(root, OLD_SID, NOW)
    expect(existsSync(markerFile)).toBe(true)
    let m = readHandoffMarker(root, OLD_SID)
    expect(m.marker?.holder).toBeNull()
    expect(m.marker?.attempts).toBe(1)

    // 第二次仍可发起
    expect(acquireHandoffMarker(root, OLD_SID, { now: NOW, ttlMs: 60_000 }).ok).toBe(true)
    compensateHandoffMarker(root, OLD_SID, NOW)
    m = readHandoffMarker(root, OLD_SID)
    expect(m.marker?.attempts).toBe(2)

    // 第三次被拒
    expect(acquireHandoffMarker(root, OLD_SID, { now: NOW, ttlMs: 60_000 }).ok).toBe(false)
  })

  test("频率窗口超限 ⇒ 拒绝", () => {
    const root = makeStateRoot()
    const dir = path.join(root, ".rddf", "state", "handoff-marker")
    mkdirSync(dir, { recursive: true })
    const base = NOW().getTime()
    writeFileSync(
      path.join(dir, `${OLD_SID}.json`),
      JSON.stringify({
        holder: null,
        since: null,
        ttl: 0,
        attempts: 0,
        window: [new Date(base - 1000).toISOString(), new Date(base - 2000).toISOString()],
      }),
    )
    const r = acquireHandoffMarker(root, OLD_SID, { now: NOW, ttlMs: 60_000, frequencyMax: 2 })
    expect(r.ok).toBe(false)
    expect(r.reason).toContain("频率")
  })
})

// ════════════════════════════════════════════════════════════════════════
// T5 / T7 / T8 交接事务
// ════════════════════════════════════════════════════════════════════════

const TARGET = { providerID: "minimax-cn", id: "MiniMax-M3.1-Flash" }
const LOC = { directory: "/work", workspace: "ws-1" }

function makeTxFixture(role: "builder" | "architect" = "builder") {
  const root = makeStateRoot()
  const roleJsonPath = path.join(root, ".rddf", "state", "role.json")
  const doc = JSON.parse(readFileSync(roleJsonPath, "utf8"))
  doc.sessions[OLD_SID] = { current_role: role, auto_switch_window: null, auto_answer: null, updated_at: "2026-12-14T00:00:00Z" }
  writeFileSync(roleJsonPath, JSON.stringify(doc, null, 2) + "\n")
  const lease = acquireLease({ stateRoot: root, workRoot: root, role, sessionID: OLD_SID, kind: "main", now: NOW })
  expect(lease.ok).toBe(true)
  writeFreePhaseMarker(root, OLD_SID, "opencode/free", NOW)
  return { root, role }
}

function makeCtx(overrides: {
  failCreate?: boolean
  failSwitch?: boolean
  failPrompt?: boolean
  parentID?: string | null
  location?: unknown
  permissions?: unknown
} = {}) {
  const calls: string[] = []
  const ctx = {
    session: {
      create: async (input: any) => {
        calls.push("create")
        if (overrides.failCreate) throw new Error("create boom")
        return {
          id: TO_SID,
          agent: "build",
          parentID: overrides.parentID ?? null,
          location: "location" in overrides ? overrides.location : input.location,
          permissions: "permissions" in overrides ? overrides.permissions : input.permissions,
        }
      },
      switchModel: async (input: any) => {
        calls.push(`switchModel:${input.sessionID}`)
        if (overrides.failSwitch) throw new Error("switch boom")
      },
      prompt: async (input: any) => {
        calls.push(`prompt:${input.sessionID}`)
        if (overrides.failPrompt) throw new Error("prompt boom")
      },
      context: async () => [],
      interrupt: async (input: any) => {
        calls.push(`interrupt:${input.sessionID}`)
      },
    },
  }
  return { ctx, calls }
}

function baseOpts(root: string, ctx: any, role: "builder" | "architect", extra: Record<string, unknown> = {}) {
  return {
    ctx,
    stateRoot: root,
    workRoot: root,
    fromSession: OLD_SID,
    agent: "build",
    role,
    location: LOC,
    permissions: undefined,
    targetModel: TARGET,
    now: NOW,
    confirmFn: async () => true,
    log: () => {},
    ...extra,
  } as any
}

describe("T5 两阶段提交 + 补偿", () => {
  test("成功路径：调用/写序固定；新会话第一次写成功；旧会话被围栏；墓碑 + 收尾态清理", async () => {
    const { root, role } = makeTxFixture()
    const { ctx, calls } = makeCtx()
    const steps: string[] = []
    const outcome = await runHandoff(
      baseOpts(root, ctx, role, { hooks: { onStep: (s: string) => steps.push(s) }, governanceTasks: ["改 ADR"] }),
    )
    expect(outcome).toEqual({ status: "handed-off", toSession: TO_SID, handoffDepth: 1 })
    expect(steps).toEqual([
      "material",
      "create",
      "backfill",
      "partition",
      "claims",
      "switchModel",
      "prompt",
      "confirm",
      "tombstone",
      "remove-free-phase",
      "interrupt",
    ])
    expect(calls).toEqual(["create", `switchModel:${TO_SID}`, `prompt:${TO_SID}`, `interrupt:${OLD_SID}`])

    const material = readHandoffMaterial(root, OLD_SID)!
    expect(material.to_session).toBe(TO_SID)
    expect(material.handoff_depth).toBe(1)
    expect(material.governance_tasks).toEqual(["改 ADR"])

    const roleDoc = JSON.parse(readFileSync(path.join(root, ".rddf", "state", "role.json"), "utf8"))
    expect(roleDoc.sessions[TO_SID].current_role).toBe(role)
    expect(roleDoc.sessions[TO_SID]).not.toHaveProperty("role_class")
    expect(roleDoc.sessions[TO_SID]).not.toHaveProperty("auto_switch_window")
    expect(roleDoc.sessions[TO_SID]).not.toHaveProperty("auto_answer")
    expect(roleDoc.sessions.other.current_role).toBe("planner")

    const claims = JSON.parse(readFileSync(path.join(root, ".rddf", "state", "role-claims.json"), "utf8"))
    const claim = claims.claims[`${path.resolve(root)}|${role}`]
    expect(claim.session_id).toBe(TO_SID)
    expect(claim.claim_gen).toBe(2)
    expect(claim.heartbeat_at).toBe(NOW().toISOString())

    expect(existsSync(path.join(root, ".rddf", "state", "handoff-tombstone", `${OLD_SID}.json`))).toBe(true)
    expect(isFreePhaseFrozen(root, OLD_SID)).toBe(false)

    // 新会话第一次写必成功；旧会话被围栏
    expect(checkLeaseForWrite({ stateRoot: root, workRoot: root, role, sessionID: TO_SID, now: NOW }).ok).toBe(true)
    expect(checkLeaseForWrite({ stateRoot: root, workRoot: root, role, sessionID: OLD_SID, now: NOW }).ok).toBe(false)
  })

  test("prompt 失败 ⇒ 补偿：claim 回指旧 sid + holders 同步；两侧写面判定正确；旧会话恢复可写", async () => {
    const { root, role } = makeTxFixture()
    const { ctx, calls } = makeCtx({ failPrompt: true })
    const outcome = await runHandoff(baseOpts(root, ctx, role))
    expect(outcome.status).toBe("failed")
    expect((outcome as any).stage).toBe("prompt")
    expect(calls).not.toContain(`interrupt:${OLD_SID}`)

    const claims = JSON.parse(readFileSync(path.join(root, ".rddf", "state", "role-claims.json"), "utf8"))
    const claim = claims.claims[`${path.resolve(root)}|${role}`]
    expect(claim.session_id).toBe(OLD_SID)
    expect(claim.claim_gen).toBe(3) // 提交 +1，补偿再 +1
    expect(claims.holders[OLD_SID].claim_gen).toBe(claim.claim_gen)
    expect(checkLeaseForWrite({ stateRoot: root, workRoot: root, role, sessionID: OLD_SID, now: NOW }).ok).toBe(true)
    expect(checkLeaseForWrite({ stateRoot: root, workRoot: root, role, sessionID: TO_SID, now: NOW }).ok).toBe(false)

    const marker = readHandoffMarker(root, OLD_SID)
    expect(marker.marker?.holder).toBeNull()
    expect(marker.marker?.attempts).toBe(1)
    expect(isFreePhaseFrozen(root, OLD_SID)).toBe(false)
    expect(existsSync(path.join(root, ".rddf", "state", "handoff-tombstone", `${OLD_SID}.json`))).toBe(false)

    // 补偿后旧会话 edit/write 恢复可写（无墓碑）
    const w = decideWrite({
      role,
      action: "edit",
      filePath: "src/a.ts",
      cwd: root,
      repoRoot: root,
      governanceRoot: path.join(root, "gov"),
      sessionID: OLD_SID,
      stateRoot: root,
    })
    expect(w.allowed).toBe(true)

    // 可再次发起交接（marker 持有者已释放）；第二次成功
    const retry = makeCtx()
    const outcome2 = await runHandoff(baseOpts(root, retry.ctx, role))
    expect(outcome2.status).toBe("handed-off")
  })

  test("确认超时 ⇒ 补偿（不制造两侧皆死）", async () => {
    const { root, role } = makeTxFixture()
    const { ctx } = makeCtx()
    const outcome = await runHandoff(baseOpts(root, ctx, role, { confirmFn: async () => false, confirmTimeoutMs: 5 }))
    expect(outcome.status).toBe("failed")
    expect((outcome as any).stage).toBe("confirm")
    expect(checkLeaseForWrite({ stateRoot: root, workRoot: root, role, sessionID: OLD_SID, now: NOW }).ok).toBe(true)
    expect(checkLeaseForWrite({ stateRoot: root, workRoot: root, role, sessionID: TO_SID, now: NOW }).ok).toBe(false)
    expect(readHandoffMarker(root, OLD_SID).marker?.attempts).toBe(1)
    expect(isFreePhaseFrozen(root, OLD_SID)).toBe(false)
  })

  test("第二次补偿后 attempts=2，第三次被拒（不产生第三个新会话）", async () => {
    const { root, role } = makeTxFixture()
    const first = makeCtx({ failPrompt: true })
    expect((await runHandoff(baseOpts(root, first.ctx, role))).status).toBe("failed")
    const second = makeCtx({ failPrompt: true })
    expect((await runHandoff(baseOpts(root, second.ctx, role))).status).toBe("failed")
    expect(readHandoffMarker(root, OLD_SID).marker?.attempts).toBe(2)
    const third = makeCtx()
    const outcome3 = await runHandoff(baseOpts(root, third.ctx, role))
    expect(outcome3.status).toBe("aborted")
    expect((outcome3 as any).stage).toBe("marker")
    expect(third.calls).toEqual([])
  })

  test("写序固定：反序写序判红且不写任何东西", async () => {
    const { root, role } = makeTxFixture()
    const { ctx, calls } = makeCtx()
    const outcome = await runHandoff(baseOpts(root, ctx, role, { writeOrder: "claims-then-partition" }))
    expect(outcome.status).toBe("failed")
    expect((outcome as any).stage).toBe("commit")
    expect(calls).toEqual([])
    const roleDoc = JSON.parse(readFileSync(path.join(root, ".rddf", "state", "role.json"), "utf8"))
    expect(roleDoc.sessions[TO_SID]).toBeUndefined()
    const claims = JSON.parse(readFileSync(path.join(root, ".rddf", "state", "role-claims.json"), "utf8"))
    expect(claims.claims[`${path.resolve(root)}|${role}`].session_id).toBe(OLD_SID)
  })

  test("崩溃窗口（① 写前）：新 sid 无角色分区字段、无租约；旧会话仍持租约", async () => {
    const { root, role } = makeTxFixture()
    const { ctx, calls } = makeCtx()
    const outcome = await runHandoff(
      baseOpts(root, ctx, role, {
        hooks: {
          beforePartitionWrite: () => {
            throw new Error("crash-before-partition")
          },
        },
      }),
    )
    expect(outcome.status).toBe("failed")
    const roleDoc = JSON.parse(readFileSync(path.join(root, ".rddf", "state", "role.json"), "utf8"))
    expect(roleDoc.sessions[TO_SID]?.current_role).toBeUndefined()
    expect(checkLeaseForWrite({ stateRoot: root, workRoot: root, role, sessionID: TO_SID, now: NOW }).ok).toBe(false)
    expect(checkLeaseForWrite({ stateRoot: root, workRoot: root, role, sessionID: OLD_SID, now: NOW }).ok).toBe(true)
    expect(calls).not.toContain(`interrupt:${OLD_SID}`)
    expect(isFreePhaseFrozen(root, OLD_SID)).toBe(false)
  })

  test("崩溃窗口（① 写后 ② 前）：新 sid 有角色无租约（写不了）；旧会话仍持租约", async () => {
    const { root, role } = makeTxFixture()
    const { ctx } = makeCtx()
    const outcome = await runHandoff(
      baseOpts(root, ctx, role, {
        hooks: {
          beforeClaimsRedirect: () => {
            throw new Error("crash-before-claims")
          },
        },
      }),
    )
    expect(outcome.status).toBe("failed")
    const roleDoc = JSON.parse(readFileSync(path.join(root, ".rddf", "state", "role.json"), "utf8"))
    expect(roleDoc.sessions[TO_SID]?.current_role).toBe(role)
    expect(checkLeaseForWrite({ stateRoot: root, workRoot: root, role, sessionID: TO_SID, now: NOW }).ok).toBe(false)
    expect(checkLeaseForWrite({ stateRoot: root, workRoot: root, role, sessionID: OLD_SID, now: NOW }).ok).toBe(true)
  })

  test("租约归属断言：持有者不符 ⇒ 不交接、不改指他人租约", async () => {
    const root = makeStateRoot()
    const role = "builder"
    const roleJsonPath = path.join(root, ".rddf", "state", "role.json")
    const doc = JSON.parse(readFileSync(roleJsonPath, "utf8"))
    doc.sessions[OLD_SID] = { current_role: role }
    writeFileSync(roleJsonPath, JSON.stringify(doc, null, 2) + "\n")
    const other = "ses_other_owner_9999"
    expect(acquireLease({ stateRoot: root, workRoot: root, role, sessionID: other, kind: "main", now: NOW }).ok).toBe(true)
    writeFreePhaseMarker(root, OLD_SID, "opencode/free", NOW)
    const { ctx, calls } = makeCtx()
    const outcome = await runHandoff(baseOpts(root, ctx, role))
    expect(outcome.status).toBe("aborted")
    expect((outcome as any).stage).toBe("lease-check")
    const claims = JSON.parse(readFileSync(path.join(root, ".rddf", "state", "role-claims.json"), "utf8"))
    expect(claims.claims[`${path.resolve(root)}|${role}`].session_id).toBe(other)
    const after = JSON.parse(readFileSync(roleJsonPath, "utf8"))
    expect(after.sessions[TO_SID]).toBeUndefined()
    expect(calls).not.toContain(`interrupt:${OLD_SID}`)
    expect(calls).not.toContain(`switchModel:${TO_SID}`)
    expect(isFreePhaseFrozen(root, OLD_SID)).toBe(false)
  })

  test("失败路径无残留：create 失败 / D7 违例 都不 interrupt 旧会话、不写墓碑、不 prompt", async () => {
    for (const variant of ["create", "parent", "location", "permissions"] as const) {
      const { root, role } = makeTxFixture()
      const overrides: any =
        variant === "create"
          ? { failCreate: true }
          : variant === "parent"
            ? { parentID: "ses_parent_1" }
            : variant === "location"
              ? { location: { directory: "/other" } }
              : { permissions: [{ action: "edit", resource: "**" }] }
      const { ctx, calls } = makeCtx(overrides)
      const outcome = await runHandoff(baseOpts(root, ctx, role))
      expect(outcome.status, variant).not.toBe("handed-off")
      expect(calls, variant).not.toContain(`interrupt:${OLD_SID}`)
      expect(calls, variant).not.toContain(`prompt:${TO_SID}`)
      expect(existsSync(path.join(root, ".rddf", "state", "handoff-tombstone", `${OLD_SID}.json`)), variant).toBe(false)
      expect(checkLeaseForWrite({ stateRoot: root, workRoot: root, role, sessionID: OLD_SID, now: NOW }).ok, variant).toBe(true)
    }
  })

  test("hooks.onStep 在 material 抛错 ⇒ 走补偿面释放 marker（不泄漏持有者）", async () => {
    const { root, role } = makeTxFixture()
    const { ctx, calls } = makeCtx()
    const outcome = await runHandoff(
      baseOpts(root, ctx, role, {
        hooks: {
          onStep: (s: string) => {
            if (s === "material") throw new Error("step boom")
          },
        },
      }),
    )
    expect(outcome.status).toBe("failed")
    expect((outcome as any).stage).toBe("material")
    expect(calls).toEqual([])
    expect(readHandoffMarker(root, OLD_SID).marker?.holder).toBeNull()
    expect(readHandoffMarker(root, OLD_SID).marker?.attempts).toBe(1)
  })

  test("幂等：同一旧会话第二次请求被拒，不产生第二个新会话", async () => {
    const { root, role } = makeTxFixture()
    const first = makeCtx()
    expect((await runHandoff(baseOpts(root, first.ctx, role))).status).toBe("handed-off")
    const second = makeCtx()
    const outcome = await runHandoff(baseOpts(root, second.ctx, role))
    expect(outcome.status).toBe("aborted")
    expect(second.calls).toEqual([])
  })

  test("谱系深度超限 ⇒ 不交接（create 未调用）", async () => {
    const { root, role } = makeTxFixture()
    const pred = "ses_pred_000000000000"
    mkdirSync(path.join(root, ".rddf", "state", "handoff"), { recursive: true })
    writeFileSync(
      path.join(root, ".rddf", "state", "handoff", `${pred}.json`),
      JSON.stringify({
        ...buildHandoffMaterial({
          fromSession: pred,
          agent: "build",
          role,
          handoffModel: "x/y",
          handoffDepth: 2,
          generatedAt: NOW().toISOString(),
        }),
        to_session: OLD_SID,
      }),
    )
    const { ctx, calls } = makeCtx()
    const outcome = await runHandoff(baseOpts(root, ctx, role))
    expect(outcome.status).toBe("aborted")
    expect((outcome as any).stage).toBe("depth")
    expect(calls).toEqual([])
    expect(isFreePhaseFrozen(root, OLD_SID)).toBe(false)
  })

  test("D7 禁则：新会话已在 pair.json ⇒ 不 prompt、记孤儿", async () => {
    const { root, role } = makeTxFixture()
    writeFileSync(
      path.join(root, ".rddf", "state", "pair.json"),
      JSON.stringify({ pairs: { [TO_SID]: { state: "active" } } }),
    )
    const { ctx, calls } = makeCtx()
    const outcome = await runHandoff(baseOpts(root, ctx, role))
    expect(outcome.status).toBe("aborted")
    expect((outcome as any).stage).toBe("precondition")
    expect(calls).toEqual(["create"])
  })
})

describe("T5/T7 补充：并发幂等 + permissions 相等 + 落点登记", () => {
  const REPO = path.resolve(import.meta.dir, "..")

  test("并发 / 跨进程幂等：同一旧会话第二个交接请求被拒，不产生第二个新会话", async () => {
    const { root, role } = makeTxFixture()
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    let started!: () => void
    const startedP = new Promise<void>((r) => (started = r))
    const calls1: string[] = []
    const ctx1: any = {
      session: {
        create: async (input: any) => {
          calls1.push("create")
          started()
          await gate
          return { id: TO_SID, agent: "build", parentID: null, location: input.location, permissions: input.permissions }
        },
        switchModel: async () => {},
        prompt: async () => {},
        context: async () => [],
        interrupt: async () => {},
      },
    }
    const p1 = runHandoff(baseOpts(root, ctx1, role))
    await startedP
    const second = makeCtx()
    const outcome2 = await runHandoff(baseOpts(root, second.ctx, role))
    expect(outcome2.status).toBe("aborted")
    expect((outcome2 as any).stage).toBe("marker")
    expect(second.calls).toEqual([])
    release()
    expect((await p1).status).toBe("handed-off")
    expect(calls1).toEqual(["create"])
  })

  test("permissions 相等（双 undefined / 相等数组 两态）⇒ 交接成功", async () => {
    const perms = [{ action: "edit", resource: "**" }]
    const { root, role } = makeTxFixture()
    const { ctx } = makeCtx()
    const outcome = await runHandoff(baseOpts(root, ctx, role, { permissions: perms }))
    expect(outcome.status).toBe("handed-off")
  })

  test("AC17：四个状态目录 git check-ignore 实际结果为真", () => {
    for (const d of ["handoff", "handoff-tombstone", "free-phase", "handoff-marker"]) {
      const probe = path.join(REPO, ".rddf", "state", d, "probe.json")
      const res = spawnSync("git", ["check-ignore", "-q", probe], { cwd: REPO })
      expect(res.status, `${d} 未进 .gitignore`).toBe(0)
    }
  })

  test("AC18 巡检映射：lib/handoff.ts 在 e2e-runtime.sh map_cases 键集内", () => {
    const src = readFileSync(path.join(REPO, "scripts", "e2e-runtime.sh"), "utf8")
    const start = src.indexOf("map_cases()")
    const end = src.indexOf("esac", start)
    expect(start, "找不到 map_cases").toBeGreaterThan(-1)
    expect(src.slice(start, end)).toContain("lib/handoff.ts")
  })
})

describe("D12② 交接确定不会发生 ⇒ 收尾态标记释放（critic SHOULD_FIX 2）", () => {
  test("尝试次数用尽 ⇒ 标记删除（收尾态释放）；在途持有 ⇒ 不删", async () => {
    const { root, role } = makeTxFixture()
    const dir = path.join(root, ".rddf", "state", "handoff-marker")
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      path.join(dir, `${OLD_SID}.json`),
      JSON.stringify({ holder: null, since: null, ttl: 0, attempts: 2, window: [] }),
    )
    const { ctx } = makeCtx()
    const outcome = await runHandoff(baseOpts(root, ctx, role))
    expect(outcome.status).toBe("aborted")
    expect((outcome as any).stage).toBe("marker")
    expect(isFreePhaseFrozen(root, OLD_SID)).toBe(false)

    // 在途持有（另一尝试正在跑）⇒ 不释放收尾态
    const { root: root2, role: role2 } = makeTxFixture()
    expect(acquireHandoffMarker(root2, OLD_SID, { now: NOW, ttlMs: 60_000 }).ok).toBe(true)
    const { ctx: ctx2 } = makeCtx()
    const outcome2 = await runHandoff(baseOpts(root2, ctx2, role2))
    expect(outcome2.status).toBe("aborted")
    expect(isFreePhaseFrozen(root2, OLD_SID)).toBe(true)
  })
})

describe("D12 预检 + 收尾态终态（AC15/AC16）", () => {
  test("预检不过 ⇒ 治理面写入不被拒（不冻结）", () => {
    const root = makeStateRoot()
    const feasi = {
      enabled: false,
      pairReadable: true,
      role: "builder",
      leaseHolderOk: true,
      limitsOk: true,
      isBuildMainSession: true,
    }
    const res = enterFreePhase(root, OLD_SID, "opencode/free", feasi, { now: NOW })
    expect(res.frozen).toBe(false)
    expect(isFreePhaseFrozen(root, OLD_SID)).toBe(false)
  })

  test("D1 落地缝 (a)：freePhase=true 时治理面路径被拒", () => {
    const root = makeStateRoot()
    const w = decideWrite({
      role: "builder",
      action: "edit",
      filePath: path.join(root, "prompts", "build.md"),
      cwd: root,
      repoRoot: root,
      governanceRoot: root,
      freePhase: true,
    })
    expect(w.allowed).toBe(false)
    expect(w.message).toContain("移交")
  })
})

// ════════════════════════════════════════════════════════════════════════
// 手动接力（/handoff-save → /handoff-resume）
// ════════════════════════════════════════════════════════════════════════

const SAVE_BASE = {
  stateRoot: "",
  workRoot: "",
  fromSession: OLD_SID,
  agent: "build",
  role: "builder" as const,
  handoffModel: "minimax-cn/MiniMax-M3.1-Flash",
  now: NOW,
}

function saveManual(root: string, extra: Record<string, unknown> = {}) {
  return saveManualHandoff({ ...SAVE_BASE, stateRoot: root, workRoot: root, ...extra } as any)
}

/** 给某会话占一条 builder 租约（`saveManualHandoff` 的预检前提：旧会话须是 active 持有者）。 */
function seedLease(root: string, sid: string, role: "builder" | "architect" = "builder") {
  const r = acquireLease({ stateRoot: root, workRoot: root, role, sessionID: sid, kind: "main", now: NOW })
  if (!r.ok) throw new Error(`seed lease 失败: ${r.reason}`)
}

/** 直接写一份 pending manual 材料（不走 `saveManualHandoff` 的预检；测「材料存在但预检不过」场景用）。 */
function writePendingManual(root: string, sid: string, extra: Record<string, unknown> = {}) {
  const m = {
    ...buildHandoffMaterial({
      fromSession: sid,
      agent: "build",
      role: "builder",
      handoffModel: "x/y",
      handoffDepth: 1,
      generatedAt: NOW().toISOString(),
      origin: "manual",
      workRoot: root,
    }),
    ...extra,
  }
  writeHandoffMaterial(root, m as any)
  return m
}

function resume(
  root: string,
  extra: { fromSession?: string; toSession?: string; dryRun?: boolean } = {},
) {
  return resumeHandoff({
    stateRoot: root,
    workRoot: root,
    fromSession: extra.fromSession ?? OLD_SID,
    toSession: extra.toSession ?? TO_SID,
    ...(extra.dryRun !== undefined ? { dryRun: extra.dryRun } : {}),
    now: NOW,
  })
}

function readRoleDoc(root: string): any {
  return JSON.parse(readFileSync(path.join(root, ".rddf", "state", "role.json"), "utf8"))
}

function readClaimsDoc(root: string): any {
  return JSON.parse(readFileSync(path.join(root, ".rddf", "state", "role-claims.json"), "utf8"))
}

describe("手动保存（/handoff-save）：只写材料，零副作用", () => {
  test("写 JSON 真源（origin=manual, to_session=null, depth=1）+ .md 简报；不动租约 / 收尾态 / 角色分区", () => {
    const { root, role } = makeTxFixture()
    const before = {
      claims: readClaimsDoc(root),
      role: readRoleDoc(root),
      frozen: isFreePhaseFrozen(root, OLD_SID),
    }
    const outcome = saveManual(root, { summary: "进展 A", tasks: ["T1"], governanceTasks: ["改 ADR"] })
    expect(outcome.status).toBe("saved")
    const m = readHandoffMaterial(root, OLD_SID)!
    expect(m.schema).toBe("handoff-v1")
    expect(m.origin).toBe("manual")
    expect(m.to_session).toBeNull()
    expect(m.handoff_depth).toBe(1)
    expect(m.role).toBe(role)
    expect(m.summary).toBe("进展 A")
    expect(m.tasks).toEqual(["T1"])
    expect(m.governance_tasks).toEqual(["改 ADR"])
    expect(isManualPendingMaterial(m)).toBe(true)
    expect(hasPendingManualHandoff(root, OLD_SID)).toBe(true)

    // 人读简报（不参与判定）
    const md = readFileSync(path.join(root, ".rddf", "state", "handoff", `${OLD_SID}.md`), "utf8")
    expect(md).toContain("进展 A")
    expect(md).toContain("改 ADR")
    expect(md).toContain(OLD_SID)
    expect(renderHandoffMarkdown(m)).toContain("Handoff 简报")

    // 零副作用：租约 / 角色分区 / 收尾态 / 墓碑
    expect(readClaimsDoc(root)).toEqual(before.claims)
    expect(readRoleDoc(root)).toEqual(before.role)
    expect(isFreePhaseFrozen(root, OLD_SID)).toBe(before.frozen)
    expect(isFreePhaseFrozen(root, OLD_SID)).toBe(true)
    expect(existsSync(path.join(root, ".rddf", "state", "handoff-tombstone", `${OLD_SID}.json`))).toBe(false)
    // 旧会话照常可写（租约仍归它）
    expect(checkLeaseForWrite({ stateRoot: root, workRoot: root, role, sessionID: OLD_SID, now: NOW }).ok).toBe(true)
  })

  test("无 .tmp-* 残留（JSON 与 .md 均原子写）", () => {
    const { root } = makeTxFixture()
    saveManual(root)
    const files = readdirSync(path.join(root, ".rddf", "state", "handoff"))
    expect(files.filter((f) => f.includes(".tmp-"))).toEqual([])
  })

  test("已交接（墓碑存在）⇒ 拒；no-role / 非法角色 ⇒ 拒", () => {
    const { root } = makeTxFixture()
    writeTombstone(root, { schema: "handoff-tombstone-v1", sid: OLD_SID, handed_to: TO_SID, at: NOW().toISOString() })
    expect(saveManual(root).status).toBe("aborted")
    expect(readHandoffMaterial(root, OLD_SID)).toBeNull()

    const root2 = makeStateRoot()
    expect(saveManual(root2, { role: "no-role" }).status).toBe("aborted")
    expect(saveManual(root2, { role: "not-a-role" }).status).toBe("aborted")
  })

  test("重复保存 = 覆盖（深度不累加；最后一次为准）", () => {
    const { root } = makeTxFixture()
    saveManual(root, { summary: "第一版" })
    saveManual(root, { summary: "第二版" })
    const m = readHandoffMaterial(root, OLD_SID)!
    expect(m.summary).toBe("第二版")
    expect(m.handoff_depth).toBe(1)
  })

  test("覆盖已补偿的自动材料（origin=auto）⇒ 成功且带 notice（不静默丢 to_session 回链）", () => {
    const { root } = makeTxFixture()
    writeHandoffMaterial(
      root,
      buildHandoffMaterial({
        fromSession: OLD_SID,
        agent: "build",
        role: "builder",
        handoffModel: "x/y",
        handoffDepth: 1,
        generatedAt: NOW().toISOString(),
      }),
    )
    backfillToSession(root, OLD_SID, "ses_orphan_0001")
    const saved = saveManual(root)
    expect(saved.status).toBe("saved")
    expect((saved as any).notice).toContain("origin=auto")
    expect(readHandoffMaterial(root, OLD_SID)!.origin).toBe("manual")
    expect(readHandoffMaterial(root, OLD_SID)!.to_session).toBeNull()
  })

  test("手动路径不受 MAX_HANDOFF_DEPTH 约束；深度照实记录（deep 链仍可保存）", () => {
    const { root } = makeTxFixture()
    const pred = "ses_pred_manual_0001"
    mkdirSync(path.join(root, ".rddf", "state", "handoff"), { recursive: true })
    writeFileSync(
      path.join(root, ".rddf", "state", "handoff", `${pred}.json`),
      JSON.stringify({
        ...buildHandoffMaterial({
          fromSession: pred,
          agent: "build",
          role: "builder",
          handoffModel: "x/y",
          handoffDepth: 2,
          generatedAt: NOW().toISOString(),
          origin: "manual",
        }),
        to_session: OLD_SID,
      }),
    )
    const saved = saveManual(root)
    expect(saved.status).toBe("saved")
    expect((saved as any).handoffDepth).toBe(3)
    expect(resume(root).status).toBe("resumed")
    expect(readRoleDoc(root).sessions[TO_SID].handoff_depth).toBe(3)
  })
})

describe("待接管材料发现（findPendingManualHandoffs）", () => {
  test("只列 origin=manual ∧ to_session=null ∧ 未墓碑；按 generated_at 降序", () => {
    const root = makeStateRoot()
    const a = "ses_manual_a_0001"
    const b = "ses_manual_b_0002"
    const auto = "ses_auto_c_0003"
    const pending = "ses_done_d_0004"
    const t1 = () => new Date("2026-12-15T01:00:00.000Z")
    const t2 = () => new Date("2026-12-15T02:00:00.000Z")
    // 三个会话各占不同角色的租约（同一 workRoot 下同角色只能一个持有者 ⇒ 用不同角色并存）
    seedLease(root, a, "builder")
    seedLease(root, b, "architect")
    seedLease(root, pending, "planner")
    saveManual(root, { fromSession: a, role: "builder", now: t1 })
    saveManual(root, { fromSession: b, role: "architect", now: t2 })
    writeHandoffMaterial(
      root,
      buildHandoffMaterial({
        fromSession: auto,
        agent: "build",
        role: "builder",
        handoffModel: "x/y",
        handoffDepth: 1,
        generatedAt: t2().toISOString(),
      }),
    )
    saveManual(root, { fromSession: pending, role: "planner", now: t2 })
    backfillToSession(root, pending, "ses_target_x_0005")

    const list = findPendingManualHandoffs(root)
    expect(list.map((p) => p.from_session)).toEqual([b, a])
    expect(list[0]!.handoff_depth).toBe(1)
  })
})

describe("手动接管（/handoff-resume）：两阶段提交 + 终态", () => {
  function saveAndFixture() {
    const { root, role } = makeTxFixture()
    expect(saveManual(root, { summary: "进展", tasks: ["T1"], governanceTasks: ["改 ADR"] }).status).toBe("saved")
    return { root, role }
  }

  test("成功路径：分区继承（current_role + handoff_from + handoff_depth）+ 租约改指 + 墓碑 + 释放收尾态 + 回填 to_session", () => {
    const { root, role } = saveAndFixture()
    const outcome = resume(root)
    expect(outcome.status).toBe("resumed")
    expect((outcome as any).role).toBe(role)
    expect((outcome as any).handoffDepth).toBe(1)

    const doc = readRoleDoc(root)
    expect(doc.sessions[TO_SID].current_role).toBe(role)
    expect(doc.sessions[TO_SID].handoff_from).toBe(OLD_SID)
    expect(doc.sessions[TO_SID].handoff_depth).toBe(1)
    expect(doc.sessions[TO_SID]).not.toHaveProperty("role_class")
    expect(doc.sessions[TO_SID]).not.toHaveProperty("auto_switch_window")
    expect(doc.sessions[TO_SID]).not.toHaveProperty("auto_answer")
    expect(doc.sessions.other.current_role).toBe("planner")

    const claims = readClaimsDoc(root)
    const claim = claims.claims[`${path.resolve(root)}|${role}`]
    expect(claim.session_id).toBe(TO_SID)
    expect(claim.claim_gen).toBe(2)
    expect(claim.state).toBe("active")
    expect(claim.heartbeat_at).toBe(NOW().toISOString())
    expect(claims.holders[TO_SID].claim_gen).toBe(2)

    expect(existsSync(path.join(root, ".rddf", "state", "handoff-tombstone", `${OLD_SID}.json`))).toBe(true)
    expect(isFreePhaseFrozen(root, OLD_SID)).toBe(false)
    expect(readHandoffMaterial(root, OLD_SID)!.to_session).toBe(TO_SID)
    expect(findPendingManualHandoffs(root)).toEqual([])
    expect(findManualHandoffResumedTo(root, TO_SID)).toBe(OLD_SID)
    expect(findManualHandoffResumedTo(root, "ses_nobody_0000")).toBeNull()

    // 新会话第一次写必成功；旧会话被围栏
    expect(checkLeaseForWrite({ stateRoot: root, workRoot: root, role, sessionID: TO_SID, now: NOW }).ok).toBe(true)
    expect(checkLeaseForWrite({ stateRoot: root, workRoot: root, role, sessionID: OLD_SID, now: NOW }).ok).toBe(false)
    // 旧会话 edit/write 被墓碑拒（decideWrite 读点）；新会话照常
    const gov = path.join(root, "gov")
    const wOld = decideWrite({ role, action: "edit", filePath: "src/a.ts", cwd: root, repoRoot: root, governanceRoot: gov, sessionID: OLD_SID, stateRoot: root })
    expect(wOld.allowed).toBe(false)
    expect(wOld.message).toContain("墓碑")
    const wNew = decideWrite({ role, action: "edit", filePath: "src/a.ts", cwd: root, repoRoot: root, governanceRoot: gov, sessionID: TO_SID, stateRoot: root })
    expect(wNew.allowed).toBe(true)
  })

  test("幂等：同一新会话重复 resume ⇒ already-resumed（claim_gen 不再递增、不重复写）", () => {
    const { root, role } = saveAndFixture()
    expect(resume(root).status).toBe("resumed")
    const genAfterFirst = readClaimsDoc(root).claims[`${path.resolve(root)}|${role}`].claim_gen
    const again = resume(root)
    expect(again.status).toBe("already-resumed")
    expect(readClaimsDoc(root).claims[`${path.resolve(root)}|${role}`].claim_gen).toBe(genAfterFirst)
  })

  test("终态未写完的恢复：材料已回填但墓碑丢失 ⇒ 重跑补墓碑（already-resumed）", () => {
    const { root } = saveAndFixture()
    expect(resume(root).status).toBe("resumed")
    const tomb = path.join(root, ".rddf", "state", "handoff-tombstone", `${OLD_SID}.json`)
    rmSync(tomb, { force: true })
    expect(existsSync(tomb)).toBe(false)
    const again = resume(root)
    expect(again.status).toBe("already-resumed")
    expect(existsSync(tomb)).toBe(true)
  })

  test("提交成功但材料未回填（to_session 仍 null）⇒ 重跑补回填与墓碑", () => {
    const { root } = saveAndFixture()
    expect(resume(root).status).toBe("resumed")
    // 模拟「commit 完成、finalize 全失败」：to_session 回 null + 墓碑已删（分区/租约是提交态）
    backfillToSession(root, OLD_SID, "ses_placeholder_0000")
    const m = readHandoffMaterial(root, OLD_SID)!
    writeHandoffMaterial(root, { ...m, to_session: null })
    rmSync(path.join(root, ".rddf", "state", "handoff-tombstone", `${OLD_SID}.json`), { force: true })
    const again = resume(root)
    expect(again.status).toBe("already-resumed")
    expect(readHandoffMaterial(root, OLD_SID)!.to_session).toBe(TO_SID)
    expect(existsSync(path.join(root, ".rddf", "state", "handoff-tombstone", `${OLD_SID}.json`))).toBe(true)
  })

  test("不同旧会话的 pending 材料不得借「本会话已持该角色租约」误接管（不给无关旧会话写墓碑）", () => {
    const { root, role } = saveAndFixture()
    expect(resume(root).status).toBe("resumed")
    // 另造一个旧会话 B 的 manual 材料（role 同 role，但 B 不持租约 ⇒ 直接写材料绕过保存预检）
    const b = "ses_manual_b_other_0009"
    writePendingManual(root, b, { work_root: path.resolve(root) })
    const outcome = resume(root, { fromSession: b, toSession: TO_SID })
    expect(outcome.status).toBe("aborted")
    expect((outcome as any).stage).toBe("lease-check")
    expect(existsSync(path.join(root, ".rddf", "state", "handoff-tombstone", `${b}.json`))).toBe(false)
    expect(checkLeaseForWrite({ stateRoot: root, workRoot: root, role, sessionID: TO_SID, now: NOW }).ok).toBe(true)
  })

  test("dryRun：返回 plan、零写（租约 / 分区 / 墓碑 / 材料 / 收尾态均不变）", () => {
    const { root, role } = saveAndFixture()
    const before = {
      claims: readClaimsDoc(root),
      role: readRoleDoc(root),
      material: readHandoffMaterial(root, OLD_SID),
      frozen: isFreePhaseFrozen(root, OLD_SID),
    }
    const outcome = resume(root, { dryRun: true })
    expect(outcome.status).toBe("dry-run")
    expect((outcome as any).role).toBe(role)
    expect((outcome as any).handoffDepth).toBe(1)
    expect(readClaimsDoc(root)).toEqual(before.claims)
    expect(readRoleDoc(root)).toEqual(before.role)
    expect(readHandoffMaterial(root, OLD_SID)).toEqual(before.material)
    expect(isFreePhaseFrozen(root, OLD_SID)).toBe(before.frozen)
    expect(existsSync(path.join(root, ".rddf", "state", "handoff-tombstone", `${OLD_SID}.json`))).toBe(false)
  })

  test("预检不过 ⇒ aborted 且零写（缺材料 / origin≠manual / 已交给他会话 / 墓碑 / 目标已有角色 / 目标持租约 / 租约非旧会话）", () => {
    {
      const { root } = makeTxFixture()
      const o = resume(root)
      expect(o.status).toBe("aborted")
      expect((o as any).stage).toBe("material")
    }
    {
      const { root } = makeTxFixture()
      writeHandoffMaterial(
        root,
        buildHandoffMaterial({
          fromSession: OLD_SID,
          agent: "build",
          role: "builder",
          handoffModel: "x/y",
          handoffDepth: 1,
          generatedAt: NOW().toISOString(),
        }),
      )
      const o = resume(root)
      expect(o.status).toBe("aborted")
      expect((o as any).stage).toBe("material")
    }
    {
      const { root } = saveAndFixture()
      backfillToSession(root, OLD_SID, "ses_someone_else_0001")
      const o = resume(root)
      expect(o.status).toBe("aborted")
      expect((o as any).stage).toBe("material")
    }
    {
      const { root } = saveAndFixture()
      writeTombstone(root, { schema: "handoff-tombstone-v1", sid: OLD_SID, handed_to: "ses_x", at: NOW().toISOString() })
      const o = resume(root)
      expect(o.status).toBe("aborted")
      expect((o as any).stage).toBe("tombstone")
    }
    {
      const { root } = saveAndFixture()
      writeSessionRolePartition(root, TO_SID, "architect")
      const o = resume(root)
      expect(o.status).toBe("aborted")
      expect((o as any).stage).toBe("target")
      // 分区没被改写
      expect(readRoleDoc(root).sessions[TO_SID].current_role).toBe("architect")
    }
    {
      const { root } = saveAndFixture()
      expect(acquireLease({ stateRoot: root, workRoot: root, role: "architect", sessionID: TO_SID, kind: "main", now: NOW }).ok).toBe(true)
      const o = resume(root)
      expect(o.status).toBe("aborted")
      expect((o as any).stage).toBe("target")
    }
    {
      const { root } = saveAndFixture()
      const other = "ses_other_owner_7777"
      // 旧会话的租约已被接管（时间推后 40 min ⇒ 判活为假 ⇒ 允许接管）
      const later = () => new Date(NOW().getTime() + 40 * 60_000)
      expect(acquireLease({ stateRoot: root, workRoot: root, role: "builder", sessionID: other, kind: "main", now: later }).ok).toBe(true)
      const o = resume(root)
      expect(o.status).toBe("aborted")
      expect((o as any).stage).toBe("lease-check")
      expect(readClaimsDoc(root).claims[`${path.resolve(root)}|builder`].session_id).toBe(other)
      expect(existsSync(path.join(root, ".rddf", "state", "handoff-tombstone", `${OLD_SID}.json`))).toBe(false)
    }
    {
      // 角色为 no-role 的材料 ⇒ 拒（直接写材料：保存路径本就不允许 no-role）
      const root = makeStateRoot()
      writePendingManual(root, OLD_SID, { role: "no-role" })
      const o = resume(root)
      expect(o.status).toBe("aborted")
      expect((o as any).stage).toBe("role")
    }
  })

  test("目标会话是派发后端（分区带 role_class）⇒ 不接管", () => {
    const { root } = saveAndFixture()
    const doc = readRoleDoc(root)
    doc.sessions[TO_SID] = { current_role: "builder", role_class: "builder" }
    writeFileSync(path.join(root, ".rddf", "state", "role.json"), JSON.stringify(doc, null, 2))
    const o = resume(root)
    expect(o.status).toBe("aborted")
    expect((o as any).stage).toBe("target")
  })

  test("自动路径让位：pending manual 材料存在 ⇒ runHandoff 直接 aborted，不建会话、不写墓碑、不改租约", async () => {
    const { root, role } = saveAndFixture()
    expect(isFreePhaseFrozen(root, OLD_SID)).toBe(true)
    const { ctx, calls } = makeCtx()
    const outcome = await runHandoff(baseOpts(root, ctx, role))
    expect(outcome.status).toBe("aborted")
    expect((outcome as any).stage).toBe("manual-pending")
    expect(calls).toEqual([])
    expect(existsSync(path.join(root, ".rddf", "state", "handoff-tombstone", `${OLD_SID}.json`))).toBe(false)
    expect(checkLeaseForWrite({ stateRoot: root, workRoot: root, role, sessionID: OLD_SID, now: NOW }).ok).toBe(true)
    // 材料未被自动路径覆盖（仍是 manual）
    expect(readHandoffMaterial(root, OLD_SID)!.origin).toBe("manual")
    // D12② 终态：自动路径让位 ⇒ 收尾态标记已删（治理面恢复可写）
    expect(isFreePhaseFrozen(root, OLD_SID)).toBe(false)
  })

  test("commitHandoffOwnership 写序：租约归属不符 ⇒ lease-check 且零写", () => {
    const root = makeStateRoot()
    const res = commitHandoffOwnership({
      stateRoot: root,
      workRoot: root,
      fromSession: OLD_SID,
      toSession: TO_SID,
      role: "builder",
      handoffDepth: 1,
      now: NOW,
    })
    expect(res.ok).toBe(false)
    expect((res as any).stage).toBe("lease-check")
    expect(readRoleDoc(root).sessions[TO_SID]).toBeUndefined()
    expect(existsSync(path.join(root, ".rddf", "state", "role-claims.json"))).toBe(false)
  })
})

// ════════════════════════════════════════════════════════════════════════
// 手动接力的边界（oracle BLOCK 收口）：预检对齐 / 竞态互斥 / 损坏 fail-closed
// ════════════════════════════════════════════════════════════════════════

describe("手动接力边界：保存预检与接管预检对齐（存得上就接得了）", () => {
  test("无 active 租约 ⇒ 保存拒（不产生「存得上、接不了」）", () => {
    const root = makeStateRoot()
    const out = saveManual(root)
    expect(out.status).toBe("aborted")
    expect((out as any).reason).toContain("租约")
    expect(readHandoffMaterial(root, OLD_SID)).toBeNull()
    expect(hasPendingManualHandoff(root, OLD_SID)).toBe(false)
  })

  test("租约归属他人 ⇒ 保存拒；已交接（墓碑）⇒ 保存拒", () => {
    const { root } = makeTxFixture()
    const other = "ses_other_holder_1111"
    const later = () => new Date(NOW().getTime() + 40 * 60_000)
    expect(acquireLease({ stateRoot: root, workRoot: root, role: "builder", sessionID: other, kind: "main", now: later }).ok).toBe(true)
    expect(saveManual(root).status).toBe("aborted")
    expect(readHandoffMaterial(root, OLD_SID)).toBeNull()
  })

  test("自动交接在途（幂等 marker 持有中）⇒ 保存拒（不覆盖在途材料）", () => {
    const { root } = makeTxFixture()
    expect(acquireHandoffMarker(root, OLD_SID, { now: NOW, ttlMs: 60_000 }).ok).toBe(true)
    expect(isHandoffInFlight(root, OLD_SID, NOW().getTime())).toBe(true)
    const out = saveManual(root)
    expect(out.status).toBe("aborted")
    expect((out as any).reason).toContain("自动交接")
    expect(readHandoffMaterial(root, OLD_SID)).toBeNull()
  })

  test("role.json 损坏 ⇒ 保存拒（fail-closed）+ 接管拒（不整文件覆盖损坏分区）", () => {
    const { root } = makeTxFixture()
    expect(saveManual(root).status).toBe("saved")
    writeFileSync(path.join(root, ".rddf", "state", "role.json"), "{ broken")
    expect(isRoleFileCorrupt(root)).toBe(true)
    expect(saveManual(root).status).toBe("aborted")
    const o = resume(root)
    expect(o.status).toBe("aborted")
    expect((o as any).stage).toBe("role-file")
    expect(readFileSync(path.join(root, ".rddf", "state", "role.json"), "utf8")).toBe("{ broken")
  })

  test("材料 work_root 与接管会话 workRoot 不同 ⇒ 明确拒（work-root），不报误导性的「无 claim」", () => {
    const { root } = makeTxFixture()
    expect(saveManual(root).status).toBe("saved")
    const m = readHandoffMaterial(root, OLD_SID)!
    writeHandoffMaterial(root, { ...m, work_root: "/some/other/worktree" })
    const o = resume(root)
    expect(o.status).toBe("aborted")
    expect((o as any).stage).toBe("work-root")
    expect((o as any).reason).toContain("workRoot")
  })

  test("保存记下 work_root（= 解析后的 workRoot）", () => {
    const { root } = makeTxFixture()
    expect(saveManual(root).status).toBe("saved")
    expect(readHandoffMaterial(root, OLD_SID)!.work_root).toBe(path.resolve(root))
  })
})

describe("手动接力边界：坏 schema / 让位判据 / 竞态 / 撤销", () => {
  test("坏 schema 的 manual 材料不算 pending（不卡死自动路径），findPending 也排除", () => {
    const root = makeStateRoot()
    seedLease(root, OLD_SID)
    writePendingManual(root, OLD_SID, { schema: "handoff-v2" })
    expect(hasPendingManualHandoff(root, OLD_SID)).toBe(false)
    expect(isManualPendingMaterial(readHandoffMaterial(root, OLD_SID))).toBe(false)
    expect(findPendingManualHandoffs(root)).toEqual([])
    // 自动路径不被坏材料让位（这里走到 marker 阶段后才返回；用 marker 预占验证它已经越过「manual-pending」早退）
    expect(acquireHandoffMarker(root, OLD_SID, { now: NOW, ttlMs: 60_000 }).ok).toBe(true)
    return runHandoff(baseOpts(root, makeCtx().ctx, "builder")).then((outcome) => {
      expect((outcome as any).stage).toBe("marker")
    })
  })

  test("from_session 与文件名不符的材料不算 pending（hasPendingManualHandoff 校验 from_session === sid）", () => {
    const root = makeStateRoot()
    const other = "ses_other_name_2222"
    seedLease(root, OLD_SID)
    writePendingManual(root, other)
    expect(hasPendingManualHandoff(root, OLD_SID)).toBe(false)
    expect(hasPendingManualHandoff(root, other)).toBe(true)
  })

  test("create 期间 marker TTL 过期被 /handoff-save 覆盖 manual 材料 ⇒ 回填前锁内复检让位（不回填、不提交；补偿后旧会话仍持租约）", async () => {
    const { root, role } = makeTxFixture()
    const { ctx, calls } = makeCtx()
    const origCreate = ctx.session.create
    let saveRes: any
    ctx.session.create = async (input: any) => {
      saveRes = saveManual(root, { summary: "手动的", tasks: ["M1"] })
      return origCreate(input)
    }
    const outcome = await runHandoff(baseOpts(root, ctx, role, { ttlMs: 0 }))
    expect(saveRes.status).toBe("saved")
    expect(outcome.status).toBe("aborted")
    expect((outcome as any).stage).toBe("manual-pending")
    // 手动材料未被回填 / 未被自动骨架覆盖
    const m = readHandoffMaterial(root, OLD_SID)!
    expect(m.origin).toBe("manual")
    expect(m.to_session).toBeNull()
    expect(m.summary).toBe("手动的")
    // 补偿：旧会话仍持租约、无墓碑、无新分区；未 prompt / 未切模型
    expect(checkLeaseForWrite({ stateRoot: root, workRoot: root, role, sessionID: OLD_SID, now: NOW }).ok).toBe(true)
    expect(existsSync(path.join(root, ".rddf", "state", "handoff-tombstone", `${OLD_SID}.json`))).toBe(false)
    expect(readRoleDoc(root).sessions[TO_SID]).toBeUndefined()
    expect(calls).toEqual(["create"])
    expect(readHandoffMarker(root, OLD_SID).marker?.holder).toBeNull()
    expect(readHandoffMarker(root, OLD_SID).marker?.attempts).toBe(1)
    // D12② 终态：手动让位 ⇒ 收尾态标记已删（治理面恢复可写）
    expect(isFreePhaseFrozen(root, OLD_SID)).toBe(false)
  })

  test("commitHandoffOwnership：锁内发现 role.json 损坏 ⇒ role-file 拒且零写（不整文件覆盖）", () => {
    const { root, role } = makeTxFixture()
    const beforeClaims = readClaimsDoc(root)
    writeFileSync(path.join(root, ".rddf", "state", "role.json"), "{ broken")
    const res = commitHandoffOwnership({
      stateRoot: root,
      workRoot: root,
      fromSession: OLD_SID,
      toSession: TO_SID,
      role,
      handoffDepth: 1,
      now: NOW,
    })
    expect(res.ok).toBe(false)
    expect((res as any).stage).toBe("role-file")
    expect(readFileSync(path.join(root, ".rddf", "state", "role.json"), "utf8")).toBe("{ broken")
    expect(readClaimsDoc(root)).toEqual(beforeClaims)
  })

  test("commitHandoffOwnership rejectManualPending：锁内复检到 pending manual ⇒ manual-pending 且零写（分区/claims 均不动）", () => {
    const { root, role } = makeTxFixture()
    expect(saveManual(root).status).toBe("saved")
    const beforeClaims = readClaimsDoc(root)
    const res = commitHandoffOwnership({
      stateRoot: root,
      workRoot: root,
      fromSession: OLD_SID,
      toSession: TO_SID,
      role,
      handoffDepth: 1,
      now: NOW,
      rejectManualPending: true,
    })
    expect(res.ok).toBe(false)
    expect((res as any).stage).toBe("manual-pending")
    expect(readRoleDoc(root).sessions[TO_SID]).toBeUndefined()
    expect(readClaimsDoc(root)).toEqual(beforeClaims)
    // 不传 rejectManualPending（手动接管自己的材料）⇒ 正常提交
    const res2 = commitHandoffOwnership({
      stateRoot: root,
      workRoot: root,
      fromSession: OLD_SID,
      toSession: TO_SID,
      role,
      handoffDepth: 1,
      now: NOW,
    })
    expect(res2.ok).toBe(true)
  })

  test("discardManualHandoff：删 pending 材料（JSON + .md）；再撤 ⇒ 拒；不动租约 / 墓碑", () => {
    const { root, role } = makeTxFixture()
    expect(saveManual(root).status).toBe("saved")
    const claimsBefore = readClaimsDoc(root)
    const res = discardManualHandoff(root, OLD_SID)
    expect(res.ok).toBe(true)
    expect(readHandoffMaterial(root, OLD_SID)).toBeNull()
    expect(existsSync(path.join(root, ".rddf", "state", "handoff", `${OLD_SID}.md`))).toBe(false)
    expect(hasPendingManualHandoff(root, OLD_SID)).toBe(false)
    expect(readClaimsDoc(root)).toEqual(claimsBefore)
    expect(existsSync(path.join(root, ".rddf", "state", "handoff-tombstone", `${OLD_SID}.json`))).toBe(false)
    expect(discardManualHandoff(root, OLD_SID).ok).toBe(false)
    // 租约仍归旧会话 ⇒ 仍可正常保存
    expect(checkLeaseForWrite({ stateRoot: root, workRoot: root, role, sessionID: OLD_SID, now: NOW }).ok).toBe(true)
    expect(saveManual(root).status).toBe("saved")
  })

  test("requireManualPending：预检后材料被撤销 ⇒ 提交前锁内复检拒（stage=material）且零写（不留半成品）", () => {
    const { root, role } = makeTxFixture()
    expect(saveManual(root).status).toBe("saved")
    expect(discardManualHandoff(root, OLD_SID).ok).toBe(true)
    const beforeClaims = readClaimsDoc(root)
    const beforeRole = readRoleDoc(root)
    const res = commitHandoffOwnership({
      stateRoot: root,
      workRoot: root,
      fromSession: OLD_SID,
      toSession: TO_SID,
      role,
      handoffDepth: 1,
      now: NOW,
      requireManualPending: true,
    })
    expect(res.ok).toBe(false)
    expect((res as any).stage).toBe("material")
    expect(readClaimsDoc(root)).toEqual(beforeClaims)
    expect(readRoleDoc(root)).toEqual(beforeRole)
  })

  test("discard 不动非 manual 材料（自动材料 / 已交接材料不可撤）", () => {
    const root = makeStateRoot()
    writeHandoffMaterial(
      root,
      buildHandoffMaterial({
        fromSession: OLD_SID,
        agent: "build",
        role: "builder",
        handoffModel: "x/y",
        handoffDepth: 1,
        generatedAt: NOW().toISOString(),
      }),
    )
    expect(discardManualHandoff(root, OLD_SID).ok).toBe(false)
    expect(readHandoffMaterial(root, OLD_SID)).not.toBeNull()
  })
})
