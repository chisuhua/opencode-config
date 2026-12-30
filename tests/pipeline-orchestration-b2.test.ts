/**
 * pipeline-orchestration-b2.test.ts —— ADR-front-pipeline-orchestration v3（B′）B-2 的机判测试。
 *
 * 覆盖：AC-09（V04：adapter 内 runner / 逐节点串行调同步 delegate 内核 / S0 不占槽 / 控制路由 /
 * 红灯停止派发 + 载体 B 非完成结果 / 重派由 front 显式发起）、AC-14（V10 B-2）。
 */
import { describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import { canonicalRoot, registerSession, slotBusyHolders } from "../lib/delegate-core.ts"

const TMP = mkdtempSync(path.join(tmpdir(), "po-b2-"))
let seq = 0

describe("AC-09 D1.5 硬门实测：slotBusyHolders 对协调实体 S0 的判定", () => {
  const fakeCtx = (sessions: Map<string, any>) => ({
    session: {
      get: async ({ sessionID }: any) => {
        const s = sessions.get(sessionID)
        if (!s) throw new Error("session not found")
        return s
      },
      context: async () => [],
    },
  })

  test("S0 以 idle 登记（协调实体不写 workRoot）⇒ slotBusyHolders 不把 S0 当占槽者；配 active + busy 时才阻塞", async () => {
    const repo = path.join(TMP, "d15-repo-" + ++seq)
    mkdirSync(repo, { recursive: true })
    spawnSync("git", ["init", "-q"], { cwd: repo })
    const { stateRoot, workRoot } = canonicalRoot(repo)

    // 协调实体 S0：登记为 idle（不占 workRoot 写槽）
    registerSession(stateRoot, "ses_s0_coord", "ses_front_1", "build", "engineering", undefined, {
      work_root: workRoot,
      state: "idle",
    })
    const sessions = new Map<string, any>([["ses_s0_coord", { id: "ses_s0_coord", time: { idle: 100 } }]])
    const ctx = fakeCtx(sessions)
    expect(await slotBusyHolders(ctx as any, stateRoot, workRoot)).toEqual([])

    // 负向（判别力）：若 S0 被错误标成 active 且在跑 ⇒ 占槽者会被检出
    registerSession(stateRoot, "ses_s0_coord", "ses_front_1", "build", "engineering", undefined, {
      work_root: workRoot,
      state: "active",
    })
    sessions.set("ses_s0_coord", { id: "ses_s0_coord", time: { busy: 200, idle: 100 } })
    const busy = await slotBusyHolders(ctx as any, stateRoot, workRoot)
    expect(busy.map((h) => h.session_id)).toContain("ses_s0_coord")
  })

  test("内部子节点占槽期间，协调实体（idle）不与其自撞：S0 idle + 子节点 active+busy ⇒ 只有子节点占槽", async () => {
    const repo = path.join(TMP, "d15-repo-" + ++seq)
    mkdirSync(repo, { recursive: true })
    spawnSync("git", ["init", "-q"], { cwd: repo })
    const { stateRoot, workRoot } = canonicalRoot(repo)
    registerSession(stateRoot, "ses_s0_coord", "ses_front_1", "build", "engineering", undefined, {
      work_root: workRoot,
      state: "idle",
    })
    registerSession(stateRoot, "ses_child_a", "ses_s0_coord", "build", "engineering", undefined, {
      work_root: workRoot,
      state: "active",
    })
    const sessions = new Map<string, any>([
      ["ses_s0_coord", { id: "ses_s0_coord", time: { idle: 100 } }],
      ["ses_child_a", { id: "ses_child_a", time: { busy: 200, idle: 100 } }],
    ])
    const busy = await slotBusyHolders(fakeCtx(sessions) as any, stateRoot, workRoot)
    expect(busy.map((h) => h.session_id)).toEqual(["ses_child_a"])
  })
})

