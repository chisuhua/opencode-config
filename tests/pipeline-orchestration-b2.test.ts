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


// ── D1.6 管线计划与 runner 纯核 ──────────────────────────────────────────────

import {
  MAX_PIPELINE_NODES,
  buildNodeGoal,
  composeNodeBrief,
  runPipelineCore,
  validatePipelinePlan,
} from "../lib/build-adapter.ts"

describe("D1.6 PipelinePlan 校验（fail-closed）", () => {
  const workRoot = "/w"
  const runRoot = "/w/.rddf/pipeline-runs/r1"
  const ctx = { workRoot, runRoot }
  const node = (extra: any = {}) => ({ task: "t", goal: "g", acceptance: "a", ...extra })

  test("合法计划：node_id = n1..n（派生），extraScope 保留", () => {
    const r = validatePipelinePlan({ nodes: [node(), node({ scope: ["src/**"] })] }, ctx)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.nodes.map((n) => n.nodeId)).toEqual(["n1", "n2"])
      expect(r.nodes[1].extraScope).toEqual(["src/**"])
    }
  })

  test("空计划 / 超上限 / 缺字段 / 夹带 node_id / 非法 slug", () => {
    expect(validatePipelinePlan({ nodes: [] }, ctx).ok).toBe(false)
    const many = Array.from({ length: MAX_PIPELINE_NODES + 1 }, () => node())
    expect(validatePipelinePlan({ nodes: many }, ctx).ok).toBe(false)
    expect(validatePipelinePlan({ nodes: [{ task: "t", goal: " ", acceptance: "a" }] }, ctx).ok).toBe(false)
    expect(validatePipelinePlan({ nodes: [node({ node_id: "x" })] }, ctx).ok).toBe(false)
    expect(validatePipelinePlan({ nodes: [node({ slug: "Bad Slug" })] }, ctx).ok).toBe(false)
    expect(validatePipelinePlan({ nodes: [node({ scope: [] })] }, ctx).ok).toBe(false)
  })

  test("scope 越界：工程外 / 全工程根 / run 根或其祖先 / 与其它节点目录重叠（含内部文件）/ symlink 逃逸 / 超外层 scope", () => {
    expect(validatePipelinePlan({ nodes: [node({ scope: ["../outside"] })] }, ctx).ok).toBe(false)
    expect(validatePipelinePlan({ nodes: [node({ scope: ["."] })] }, ctx).ok).toBe(false)
    expect(validatePipelinePlan({ nodes: [node({ scope: [".rddf/pipeline-runs/r1"] })] }, ctx).ok).toBe(false)
    // 第一个节点声明 n2 目录（其它节点目录）—— 2 节点计划
    expect(validatePipelinePlan({ nodes: [node({ scope: [".rddf/pipeline-runs/r1/n2"] }), node()] }, ctx).ok).toBe(false)
    // 其它节点目录内部的具体文件（后代重叠）
    expect(validatePipelinePlan({ nodes: [node({ scope: [".rddf/pipeline-runs/r1/n2/RESULT.md"] }), node()] }, ctx).ok).toBe(false)
    // run 根祖先
    expect(validatePipelinePlan({ nodes: [node({ scope: [".rddf/pipeline-runs"] })] }, ctx).ok).toBe(false)
    // 本节点目录允许
    expect(validatePipelinePlan({ nodes: [node({ scope: [".rddf/pipeline-runs/r1/n1/out.md"] })] }, ctx).ok).toBe(true)
    // symlink 逃逸（注入 resolveReal）
    const esc = { ...ctx, resolveReal: (p: string) => (p.endsWith("/escape") ? "/etc/passwd" : p) }
    expect(validatePipelinePlan({ nodes: [node({ scope: ["escape"] })] }, esc).ok).toBe(false)
    // 超出外层授权 scope
    const outer = { ...ctx, outerScope: ["src"] }
    expect(validatePipelinePlan({ nodes: [node({ scope: ["docs/**"] })] }, outer).ok).toBe(false)
    expect(validatePipelinePlan({ nodes: [node({ scope: ["src/**"] })] }, outer).ok).toBe(true)
  })

  test("buildNodeGoal：上游 manifest 指针 + 唯一 result_sha256 token；无上游则原样", () => {
    expect(buildNodeGoal("base", [])).toBe("base")
    const sha = "a".repeat(64)
    const g = buildNodeGoal("base", [{ nodeId: "n1", resultSha256: sha }])
    expect(g).toContain("n1/manifest.md")
    expect(g).toContain(`result_sha256=${sha}`)
    expect(g.match(/result_sha256=[0-9a-f]{64}/g)?.length).toBe(1)
  })

  test("composeNodeBrief：共享管线产物协议 + scope 含本节点目录", () => {
    const b = composeNodeBrief({ task: "t", goal: "g", acceptance: "a" }, "n1", runRoot, [])
    expect(b.scope[0]).toBe(runRoot + "/n1/")
    expect(b.task).toContain("[管线产物协议]")
    expect(b.acceptance).toContain("PASS|FAIL")
    expect(b.goal).toBe("g")
  })
})

describe("D1.6 runner 主循环（纯核，依赖注入）", () => {
  const runRoot = "/w/.rddf/pipeline-runs/r1"
  const node = (task: string) => ({ task, goal: `goal-${task}`, acceptance: `acc-${task}` })
  const plan = () => {
    const r = validatePipelinePlan({ nodes: [node("a"), node("b")] }, { workRoot: "/w", runRoot })
    if (!r.ok) throw new Error(r.reason)
    return r.nodes
  }

  function mkDeps(over: Partial<any> = {}) {
    const dispatched: Array<{ nodeId: string; goal: string }> = []
    const joinCalls: string[][] = []
    const state = new Map<string, { consumed: string[]; sha: string }>()
    const deps: any = {
      runRoot,
      dispatchNode: async ({ nodeId, brief }: any) => {
        dispatched.push({ nodeId, goal: brief.goal })
        return { outcome: "succeeded" }
      },
      checkJoin: (upstreamIds: string[]) => {
        joinCalls.push([...upstreamIds])
        return { gate: "clear" as const, blocking: 0, unobserved: 0 }
      },
      readConsumedUpstreams: (nodeId: string) => state.get(nodeId)?.consumed ?? null,
      resultSha256Of: (nodeId: string) => state.get(nodeId)?.sha,
      isStopped: () => false,
      ...over,
    }
    return { deps, dispatched, joinCalls, state }
  }

  test("合法 A→B：依次派发、join 上游=前序、第二节点 goal 带上游指针+token", async () => {
    const { deps, dispatched, joinCalls, state } = mkDeps()
    const shaA = "b".repeat(64)
    deps.dispatchNode = async ({ nodeId, brief }: any) => {
      dispatched.push({ nodeId, goal: brief.goal })
      if (nodeId === "n1") state.set("n1", { consumed: [], sha: shaA })
      else state.set(nodeId, { consumed: ["n1"], sha: "c".repeat(64) })
      return { outcome: "succeeded" }
    }
    const r = await runPipelineCore(deps, plan())
    expect(r.status).toBe("completed")
    expect(r.executed).toEqual(["n1", "n2"])
    expect(joinCalls).toEqual([[], ["n1"]])
    expect(dispatched[1].goal).toContain("n1/manifest.md")
    expect(dispatched[1].goal).toContain(`result_sha256=${shaA}`)
  })

  test("红灯（gate blocking）：停止派发下游（不派 n2）；后续节点不被调用", async () => {
    let calls = 0
    const { deps, dispatched } = mkDeps({
      checkJoin: () => {
        calls++
        return { gate: "blocking", blocking: 0, unobserved: 1 }
      },
    })
    deps.readConsumedUpstreams = () => []
    const r = await runPipelineCore(deps, plan())
    expect(r.status).toBe("blocked")
    expect(dispatched.length).toBe(0)
    expect(calls).toBe(1)
  })

  test("节点 1 成功后 join 红灯 ⇒ 不派 n2", async () => {
    const { deps, dispatched, state } = mkDeps()
    deps.checkJoin = (u: string[]) => (u.length === 0 ? { gate: "clear", blocking: 0, unobserved: 0 } : { gate: "blocking", blocking: 1, unobserved: 0 })
    deps.dispatchNode = async ({ nodeId }: any) => {
      dispatched.push({ nodeId, goal: "" })
      state.set(nodeId, { consumed: [], sha: "d".repeat(64) })
      return { outcome: "succeeded" }
    }
    const r = await runPipelineCore(deps, plan())
    expect(r.status).toBe("blocked")
    expect(dispatched.map((d) => d.nodeId)).toEqual(["n1"])
    expect(r.executed).toEqual(["n1"])
  })

  test("消费核对：实际 input_refs ≠ 声明前序 ⇒ input_refs_mismatch（不产假绿）", async () => {
    const { deps, state } = mkDeps()
    deps.dispatchNode = async ({ nodeId }: any) => {
      state.set(nodeId, { consumed: [], sha: "e".repeat(64) }) // 两者都写 (none) ⇒ 第二节点不符
      return { outcome: "succeeded" }
    }
    const r = await runPipelineCore(deps, plan())
    expect(r.status).toBe("input_refs_mismatch")
    expect(r.lastNode).toBe("n2")
  })

  test("isStopped ⇒ stopped；outcome 非 succeeded ⇒ blocked", async () => {
    const { deps } = mkDeps({ isStopped: () => true })
    expect((await runPipelineCore(deps, plan())).status).toBe("stopped")
    const { deps: d2 } = mkDeps({ dispatchNode: async () => ({ outcome: "failed" }) })
    expect((await runPipelineCore(d2, plan())).status).toBe("blocked")
  })
})
