/**
 * handoff-core —— 第二刀 `lib/handoff.ts` 与分区写入函数的单测（T4–T8）。
 *
 * fixture 硬规则：每例独立临时目录；不读真实 HOME；注入时钟。
 */
import { describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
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
  compensateHandoffMarker,
  enterFreePhase,
  expireFreePhaseIfStale,
  isFreePhaseFrozen,
  readHandoffMaterial,
  readHandoffMarker,
  removeFreePhase,
  writeFreePhaseMarker,
  writeHandoffMaterial,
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
