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

// ── B-2 adapter 接线端到端所需（AC-09 / AC-14）────────────────────────────────
import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import {
  submitBuildTask,
  queryBuildTasks,
  controlBuildTask,
  waitPipelineCompletion,
  __pipelineRuntimeForTest,
  __setPipelineBeforeNodeHookForTest,
  __resetBuildAdapterMemoryForTest,
} from "../lib/delegate-async.ts"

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

  test("C 修订 D1.6 scope 禁令：<run-root> 内非本节点目录一律拒；等于/位于本节点目录允许", () => {
    expect(validatePipelinePlan({ nodes: [node({ scope: [".rddf/pipeline-runs/r1/shared"] })] }, ctx).ok).toBe(false)
    expect(validatePipelinePlan({ nodes: [node({ scope: [".rddf/pipeline-runs/r1/shared/x.md"] })] }, ctx).ok).toBe(false)
    expect(validatePipelinePlan({ nodes: [node({ scope: [".rddf/pipeline-runs/r1/n1/../shared"] })] }, ctx).ok).toBe(false)
    expect(validatePipelinePlan({ nodes: [node({ scope: [".rddf/pipeline-runs/r1/n1"] })] }, ctx).ok).toBe(true)
    expect(validatePipelinePlan({ nodes: [node({ scope: [".rddf/pipeline-runs/r1/n1/RESULT.md"] })] }, ctx).ok).toBe(true)
    const esc = { ...ctx, resolveReal: (p: string) => (p.endsWith("/escape") ? path.join(runRoot, "shared") : p) }
    expect(validatePipelinePlan({ nodes: [node({ scope: ["escape"] })] }, esc).ok).toBe(false)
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

// ── B-2 adapter 接线端到端（AC-09 / AC-14）────────────────────────────────────

const B2_TMP = mkdtempSync(path.join(tmpdir(), "po-b2-e2e-"))
let b2seq = 0

function pipelineRepo(): string {
  const dir = path.join(B2_TMP, "repo-" + ++b2seq)
  mkdirSync(path.join(dir, ".rddf"), { recursive: true })
  writeFileSync(path.join(dir, ".gitignore"), ".rddf/\n")
  writeFileSync(path.join(dir, "a.txt"), "a\n")
  spawnSync("git", ["init", "-q"], { cwd: dir })
  spawnSync("git", ["config", "user.email", "t@t"], { cwd: dir })
  spawnSync("git", ["config", "user.name", "t"], { cwd: dir })
  spawnSync("git", ["add", "-A"], { cwd: dir })
  spawnSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init"], { cwd: dir })
  return dir
}

const baseInput = (dir: string, extra: Record<string, unknown> = {}) => ({
  project_dir: dir,
  task: "整条管线",
  goal: "完成管线",
  acceptance: "两节点完成",
  ...extra,
})

const twoNodePlan = () => ({
  nodes: [
    { task: "做 A", goal: "目标 A", acceptance: "A 验收" },
    { task: "做 B", goal: "目标 B", acceptance: "B 验收" },
  ],
})

type NodeBehavior = {
  outcome?: string
  acceptanceFail?: boolean
  hang?: boolean
  omitCarried?: boolean
  omitBrief?: boolean
  manifestDecisionIds?: string
}

interface ParsedBrief {
  nodeId?: string
  runRoot?: string
  runId?: string
  dispatchId?: string
}

function parseBriefText(text: string): ParsedBrief {
  const dispatchId = /执行标识（dispatch_id）: (dsp_[0-9a-f]+)/.exec(text)?.[1]
  const scopeLine = /允许变更范围（scope）: (.+)/.exec(text)?.[1] ?? ""
  for (const item of scopeLine.split(/,\s*/)) {
    const m = /^(.*\/\.rddf\/pipeline-runs\/[^/]+)\/(n\d+)\/?$/.exec(item.trim())
    if (m) return { nodeId: m[2], runRoot: m[1], runId: path.basename(m[1]), dispatchId }
  }
  return { dispatchId }
}

function buildResultMarkdown(args: {
  nodeId: string
  runId: string
  dispatchId: string
  upstream: Array<{ nodeId: string; sha: string }>
  acceptanceFail?: boolean
  omitCarried?: boolean
}): string {
  const { nodeId, runId, dispatchId, upstream } = args
  const acc = args.acceptanceFail ? "FAIL" : "PASS"
  const inputLines =
    upstream.length === 0
      ? "- (none)"
      : upstream.map((u) => `- ${u.nodeId} :: ${u.nodeId}/manifest.md :: v1 :: ${u.sha}`).join("\n")
  const carried = args.omitCarried
    ? "- (none)"
    : upstream.length === 0
      ? "- (none)"
      : upstream.map((u) => `- ${u.nodeId}/D1 :: 继承`).join("\n")
  return [
    "## 1. 标识",
    `- node_id: ${nodeId}`,
    `- run_id: ${runId}`,
    `- dispatch_id: ${dispatchId}`,
    "",
    "## 2. 输入",
    inputLines,
    "",
    "## 3. 输出",
    "- RESULT.md",
    "",
    "## 4. 验收",
    `- 判据 :: ${acc} :: 证据`,
    "",
    "## 5. 决策",
    "- D1 :: 决策",
    "",
    "## 6. 假设",
    "- 无",
    "",
    "## 7. 开放问题",
    "- 无",
    "",
    "## 8. 失败与未覆盖",
    "- 无",
    "",
    "## 9. 下游契约",
    carried,
    "",
  ].join("\n")
}

function createPipelineFakeCtx(opts: { behavior?: Record<string, NodeBehavior> } = {}) {
  const sessions = new Map<string, any>()
  const childSessions: string[] = []
  const prompts: string[] = []
  const interrupted: string[] = []
  const processed: string[] = []
  const shas: Record<string, string> = {}
  let counter = 0
  const ctx: any = {
    session: {
      create: async (input: any) => {
        counter++
        const id = `ses_child_${counter}`
        childSessions.push(id)
        sessions.set(id, {
          id,
          agent: input.agent,
          location: input.location ?? { directory: "" },
          metadata: input.metadata ?? {},
          messages: [],
          busy: false,
          outcome: null,
          idle: 0,
          updated: Date.now(),
          _waitPromise: undefined as any,
          _resolveWait: undefined as any,
        })
        return { id }
      },
      prompt: async (input: any) => {
        const s = sessions.get(input.sessionID)
        if (!s) throw new Error("unknown session " + input.sessionID)
        prompts.push(input.text)
        s.messages.push({
          id: `u_${s.messages.length + 1}`,
          type: "user",
          text: input.text,
          time: { created: Date.now() },
        })
        const p = parseBriefText(input.text)
        const b = (p.nodeId && opts.behavior?.[p.nodeId]) || {}
        if (b.hang) {
          s.busy = true
          s.outcome = null
          s.updated = Date.now()
          s._waitPromise = new Promise<void>((res) => {
            s._resolveWait = res
          })
          return {}
        }
        if (b.outcome) {
          s.messages.push({
            id: `a_${s.messages.length + 1}`,
            type: "assistant",
            time: { created: Date.now() },
            content: [{ type: "text", text: "本轮结束" }],
          })
          s.outcome = b.outcome
          s.busy = false
          s.idle = Date.now()
          s.updated = s.idle
          return {}
        }
        // 成功路径：写本节点 RESULT.md + manifest.md（按 D8/D9 协议）
        if (p.nodeId && p.runRoot && p.runId) {
          const upstream = processed.map((id) => ({ nodeId: id, sha: shas[id] }))
          const dir = path.join(p.runRoot, p.nodeId)
          mkdirSync(dir, { recursive: true })
          const resultPath = path.join(dir, "RESULT.md")
          writeFileSync(
            resultPath,
            buildResultMarkdown({
              nodeId: p.nodeId,
              runId: p.runId,
              dispatchId: p.dispatchId ?? "",
              upstream,
              acceptanceFail: b.acceptanceFail,
              omitCarried: b.omitCarried,
            }),
          )
          const sha = createHash("sha256").update(readFileSync(resultPath)).digest("hex")
          shas[p.nodeId] = sha
          writeFileSync(
            path.join(dir, "manifest.md"),
            [
              `- node_id: ${p.nodeId}`,
              `- run_id: ${p.runId}`,
              `- result_path: RESULT.md`,
              `- version: v1`,
              `- dispatch_id: ${p.dispatchId ?? ""}`,
              `- result_sha256: ${sha}`,
              `- decision_ids: ${b.manifestDecisionIds ?? "D1"}`,
              "",
            ].join("\n"),
          )
          if (upstream.length > 0 && !b.omitBrief) {
            // 完整简报副本（含任务/协议/goal 指针块）：用实际 prompt 文本，验证真实 B-2 产物 0 假红
            writeFileSync(path.join(dir, "brief-received.md"), input.text)
          }
          processed.push(p.nodeId)
        }
        s.messages.push({
          id: `a_${s.messages.length + 1}`,
          type: "assistant",
          time: { created: Date.now() },
          content: [{ type: "text", text: "已完成" }],
        })
        s.outcome = "succeeded"
        s.busy = false
        s.idle = Date.now()
        s.updated = s.idle
        return {}
      },
      wait: async (input: any) => {
        const s = sessions.get(input.sessionID)
        if (s && s.busy && s._waitPromise) await s._waitPromise
        return {}
      },
      get: async (input: any) => {
        const s = sessions.get(input.sessionID)
        if (!s) {
          const e: any = new Error("Session.NotFoundError: session not found: " + input.sessionID)
          e._tag = "Session.NotFoundError"
          throw e
        }
        const time = s.busy
          ? { updated: s.updated, busy: Date.now(), idle: 0 }
          : { idle: s.idle || Date.now(), updated: s.updated }
        return {
          id: s.id,
          agent: s.agent,
          location: s.location,
          metadata: s.metadata,
          outcome: s.outcome,
          time,
        }
      },
      context: async (input: any) => {
        const s = sessions.get(input.sessionID)
        if (!s) throw new Error("unknown session " + input.sessionID)
        return s.messages
      },
      update: async (input: any) => {
        const s = sessions.get(input.sessionID)
        if (!s) throw new Error("unknown session " + input.sessionID)
        if (input.metadata !== undefined) s.metadata = input.metadata
        return {}
      },
      interrupt: async (input: any) => {
        const s = sessions.get(input.sessionID)
        if (!s) return { interrupted: false }
        interrupted.push(input.sessionID)
        if (!s.busy) return { interrupted: false }
        s.busy = false
        s.idle = Date.now()
        s.updated = s.idle
        if (s._resolveWait) {
          s._resolveWait()
          s._resolveWait = undefined
        }
        return { interrupted: true }
      },
      remove: async (input: any) => {
        sessions.delete(input.sessionID)
        return {}
      },
      list: async () => ({ data: [...sessions.values()], cursor: undefined }),
    },
  }
  return { ctx, sessions, childSessions, prompts, interrupted, processed }
}

describe("B-2 adapter 接线（AC-09 / AC-14 端到端）", () => {
  test("AC-09 合法 A→B：≥2 节点串行自动放行、单 handle、状态随阶段、terminal latch", async () => {
    __resetBuildAdapterMemoryForTest()
    const dir = pipelineRepo()
    const { ctx, childSessions, prompts } = createPipelineFakeCtx()
    const tc = { sessionID: "ses_front_b2_1" }
    const r = await submitBuildTask(ctx, baseInput(dir), { toolContext: tc, pipelinePlan: twoNodePlan() })
    expect(r.result).toBe("accepted")
    if (r.result !== "accepted") return
    // 单 handle；内部子节点标识不外泄
    expect(JSON.stringify(r)).not.toMatch(/run_id|node_id|supersedes|pipeline_check/i)
    const mid = await queryBuildTasks(ctx, { task_handle: r.task_handle }, { toolContext: tc })
    expect(["running", "accepted"]).toContain(mid.tasks[0].state)
    const done = await waitPipelineCompletion(r.task_handle, { timeoutMs: 10000 })
    expect(done?.status).toBe("completed")
    expect(done?.outcome).toBe("succeeded")
    expect(done?.executed).toEqual(["n1", "n2"])
    expect(prompts.length).toBe(2)
    expect(childSessions.length).toBe(2)
    expect(done?.summary ?? "").not.toMatch(/run_id|node_id|supersedes|pipeline_check/i)
    const q = await queryBuildTasks(ctx, { task_handle: r.task_handle }, { toolContext: tc })
    expect(q.tasks[0].state).toBe("terminal")
  }, { timeout: 30_000 })

  test("AC-09/AC-14 中途红灯：停派下游 + 载体 B 非完成结果 + 不自动重试", async () => {
    __resetBuildAdapterMemoryForTest()
    const dir = pipelineRepo()
    const { ctx, prompts } = createPipelineFakeCtx({ behavior: { n1: { acceptanceFail: true } } })
    const tc = { sessionID: "ses_front_b2_2" }
    const r = await submitBuildTask(ctx, baseInput(dir), { toolContext: tc, pipelinePlan: twoNodePlan() })
    if (r.result !== "accepted") throw new Error("submit failed")
    const done = await waitPipelineCompletion(r.task_handle, { timeoutMs: 10000 })
    expect(done?.status).toBe("blocked")
    expect(done?.outcome).toBe("failed")
    expect(prompts.length).toBe(1) // n2 未被派发
    expect(done?.summary ?? "").not.toMatch(/run_id|node_id|supersedes|pipeline_check/i)
    // 不自动重试（再等一小会，仍只有一次派发）
    await new Promise((res) => setTimeout(res, 30))
    expect(prompts.length).toBe(1)
    const q = await queryBuildTasks(ctx, { task_handle: r.task_handle }, { toolContext: tc })
    expect(q.tasks[0].state).toBe("terminal")
  }, { timeout: 30_000 })

  test("AC-09 首节点即红灯：outcome failed ⇒ 停派 + 载体 B failed", async () => {
    __resetBuildAdapterMemoryForTest()
    const dir = pipelineRepo()
    const { ctx, prompts } = createPipelineFakeCtx({ behavior: { n1: { outcome: "failed" } } })
    const tc = { sessionID: "ses_front_b2_3" }
    const r = await submitBuildTask(ctx, baseInput(dir), { toolContext: tc, pipelinePlan: twoNodePlan() })
    if (r.result !== "accepted") throw new Error("submit failed")
    const done = await waitPipelineCompletion(r.task_handle, { timeoutMs: 10000 })
    expect(done?.status).toBe("blocked")
    expect(done?.outcome).toBe("failed")
    expect(done?.executed).toEqual([])
    expect(prompts.length).toBe(1)
  }, { timeout: 30_000 })

  test("AC-09 重派：同 key 同 plan 重放；异 plan 同 key 冲突；新 key 新 handle", async () => {
    __resetBuildAdapterMemoryForTest()
    const dir = pipelineRepo()
    const { ctx } = createPipelineFakeCtx()
    const tc = { sessionID: "ses_front_b2_4" }
    const plan = twoNodePlan()
    const r1 = await submitBuildTask(ctx, baseInput(dir, { idempotency_key: "pk1" }), {
      toolContext: tc,
      pipelinePlan: plan,
    })
    if (r1.result !== "accepted") throw new Error("submit failed")
    const replay = await submitBuildTask(ctx, baseInput(dir, { idempotency_key: "pk1" }), {
      toolContext: tc,
      pipelinePlan: plan,
    })
    expect(replay).toEqual(r1)
    const conflict = await submitBuildTask(ctx, baseInput(dir, { idempotency_key: "pk1" }), {
      toolContext: tc,
      pipelinePlan: { nodes: [{ task: "x", goal: "y", acceptance: "z" }] },
    })
    expect(conflict.result).toBe("rejected")
    if (conflict.result === "rejected") expect(conflict.reason).toBe("idempotency_key_conflict")
    await waitPipelineCompletion(r1.task_handle, { timeoutMs: 10000 })
    const r2 = await submitBuildTask(ctx, baseInput(dir, { idempotency_key: "pk2" }), {
      toolContext: tc,
      pipelinePlan: plan,
    })
    expect(r2.result).toBe("accepted")
    if (r2.result === "accepted") expect(r2.task_handle).not.toBe(r1.task_handle)
    await waitPipelineCompletion(r2.result === "accepted" ? r2.task_handle : "", { timeoutMs: 10000 })
  }, { timeout: 30_000 })

  test("AC-09 预检 fail-closed：非法 plan / scope 越界 / 夹带 node_id ⇒ rejected 且无 handle / pair / run 根残留", async () => {
    __resetBuildAdapterMemoryForTest()
    const dir = pipelineRepo()
    const { ctx } = createPipelineFakeCtx()
    const tc = { sessionID: "ses_front_b2_5" }
    const bad = await submitBuildTask(ctx, baseInput(dir), {
      toolContext: tc,
      pipelinePlan: { nodes: [{ task: "t", goal: "g", acceptance: "a", scope: ["../escape"] }] },
    })
    expect(bad.result).toBe("rejected")
    expect("task_handle" in bad).toBe(false)
    const bad2 = await submitBuildTask(ctx, baseInput(dir), {
      toolContext: tc,
      pipelinePlan: { nodes: [{ task: "t", goal: "g", acceptance: "a", node_id: "x" }] },
    })
    expect(bad2.result).toBe("rejected")
    const runsDir = path.join(dir, ".rddf", "pipeline-runs")
    expect(existsSync(runsDir) ? readdirSync(runsDir).length : 0).toBe(0)
    const pairPath = path.join(dir, ".rddf", "state", "pair.json")
    if (existsSync(pairPath)) {
      const pairs = JSON.parse(readFileSync(pairPath, "utf8")).pairs ?? {}
      expect(Object.values(pairs).some((e: any) => e?.pipeline_coordinator === true)).toBe(false)
    }
  })

  test("AC-09 跨 frontSessionId 查询 / 控制不续跑（unknown）", async () => {
    __resetBuildAdapterMemoryForTest()
    const dir = pipelineRepo()
    const { ctx } = createPipelineFakeCtx()
    const tc = { sessionID: "ses_front_b2_6" }
    const r = await submitBuildTask(ctx, baseInput(dir), { toolContext: tc, pipelinePlan: twoNodePlan() })
    if (r.result !== "accepted") throw new Error("submit failed")
    const other = { sessionID: "ses_other_b2_6" }
    const q = await queryBuildTasks(ctx, { task_handle: r.task_handle }, { toolContext: other })
    expect(q.tasks[0].state).toBe("unknown")
    const c = await controlBuildTask(ctx, { action: "cancel", task_handle: r.task_handle }, { toolContext: other })
    expect(["unknown", "rejected"]).toContain(c.result)
    await waitPipelineCompletion(r.task_handle, { timeoutMs: 10000 })
  }, { timeout: 30_000 })

  test("AC-09 计划丢失（内存计划不在）⇒ 保守 unknown，不报假 terminal / 假成功", async () => {
    __resetBuildAdapterMemoryForTest()
    const dir = pipelineRepo()
    const { ctx, childSessions } = createPipelineFakeCtx({ behavior: { n1: { hang: true } } })
    const tc = { sessionID: "ses_front_b2_7" }
    const r = await submitBuildTask(ctx, baseInput(dir), { toolContext: tc, pipelinePlan: twoNodePlan() })
    if (r.result !== "accepted") throw new Error("submit failed")
    await new Promise((res) => setTimeout(res, 60))
    const before = await queryBuildTasks(ctx, { task_handle: r.task_handle }, { toolContext: tc })
    expect(before.tasks[0].state).toBe("running")
    __pipelineRuntimeForTest.drop(r.task_handle)
    const after = await queryBuildTasks(ctx, { task_handle: r.task_handle }, { toolContext: tc })
    expect(after.tasks[0].state).toBe("unknown")
    // 收尾：取消（活动子节点仍可定位）
    await controlBuildTask(ctx, { action: "cancel", task_handle: r.task_handle }, { toolContext: tc })
    expect(childSessions.length).toBeGreaterThanOrEqual(1)
  }, { timeout: 30_000 })

  test("AC-09 节点间隙 cancel：置停止后续派发标志 + 收尾（不派后续节点）", async () => {
    __resetBuildAdapterMemoryForTest()
    const dir = pipelineRepo()
    const { ctx, prompts } = createPipelineFakeCtx()
    const tc = { sessionID: "ses_front_b2_8" }
    let reachedGap!: () => void
    let releaseGap!: () => void
    const gapReached = new Promise<void>((res) => {
      reachedGap = res
    })
    const gapRelease = new Promise<void>((res) => {
      releaseGap = res
    })
    __setPipelineBeforeNodeHookForTest(async (nodeId) => {
      if (nodeId === "n2") {
        reachedGap()
        await gapRelease
      }
    })
    const r = await submitBuildTask(ctx, baseInput(dir), { toolContext: tc, pipelinePlan: twoNodePlan() })
    if (r.result !== "accepted") throw new Error("submit failed")
    await gapReached
    // 节点间隙：n1 已结束、n2 尚未派发（无活动子执行体）
    const c = await controlBuildTask(ctx, { action: "cancel", task_handle: r.task_handle }, { toolContext: tc })
    expect(c.result).toBe("succeeded")
    releaseGap()
    const done = await waitPipelineCompletion(r.task_handle, { timeoutMs: 10000 })
    expect(done?.status).toBe("stopped")
    expect(prompts.length).toBe(1)
    const q = await queryBuildTasks(ctx, { task_handle: r.task_handle }, { toolContext: tc })
    expect(q.tasks[0].state).toBe("terminal")
    __setPipelineBeforeNodeHookForTest(undefined)
  }, { timeout: 30_000 })

  test("AC-09 cancel(handle) 路由到活动子执行体（不是 idle 的协调实体 S0）", async () => {
    __resetBuildAdapterMemoryForTest()
    const dir = pipelineRepo()
    const { ctx, childSessions, interrupted } = createPipelineFakeCtx({ behavior: { n1: { hang: true } } })
    const tc = { sessionID: "ses_front_b2_9" }
    const r = await submitBuildTask(ctx, baseInput(dir), { toolContext: tc, pipelinePlan: twoNodePlan() })
    if (r.result !== "accepted") throw new Error("submit failed")
    await new Promise((res) => setTimeout(res, 60))
    const c = await controlBuildTask(ctx, { action: "cancel", task_handle: r.task_handle }, { toolContext: tc })
    expect(c.action).toBe("cancel")
    expect(interrupted).toContain(childSessions[0])
    const rt = __pipelineRuntimeForTest.get(r.task_handle)
    expect(rt?.coordinatorSessionId).not.toBe(childSessions[0])
    const done = await waitPipelineCompletion(r.task_handle, { timeoutMs: 10000 })
    expect(["stopped", "blocked"]).toContain(done?.status)
  }, { timeout: 30_000 })

  test("AC-06 在飞旧 pipeline 拒新 submit；取消收口后放行；跨 frontSessionId 不互拒；文案白名单", async () => {
    __resetBuildAdapterMemoryForTest()
    const dir = pipelineRepo()
    const behavior: Record<string, NodeBehavior> = { n1: { hang: true } }
    const { ctx } = createPipelineFakeCtx({ behavior })
    const tc = { sessionID: "ses_front_b2_10" }
    const r1 = await submitBuildTask(ctx, baseInput(dir, { idempotency_key: "k1" }), { toolContext: tc, pipelinePlan: twoNodePlan() })
    if (r1.result !== "accepted") throw new Error("submit1 failed")
    const r2 = await submitBuildTask(ctx, baseInput(dir, { idempotency_key: "k2" }), { toolContext: tc, pipelinePlan: twoNodePlan() })
    expect(r2.result).toBe("rejected")
    if (r2.result === "rejected") {
      expect(r2.reason).toBe("pipeline_in_flight")
      expect(r2.reason).not.toMatch(/run_id|node_id|supersedes|pipeline_check/i)
    }
    await new Promise((res) => setTimeout(res, 60))
    await controlBuildTask(ctx, { action: "cancel", task_handle: r1.task_handle }, { toolContext: tc })
    await waitPipelineCompletion(r1.task_handle, { timeoutMs: 10000 })
    delete behavior.n1
    const r3 = await submitBuildTask(ctx, baseInput(dir, { idempotency_key: "k3" }), { toolContext: tc, pipelinePlan: twoNodePlan() })
    expect(r3.result).toBe("accepted")
    if (r3.result === "accepted") await waitPipelineCompletion(r3.task_handle, { timeoutMs: 10000 })
    const other = { sessionID: "ses_other_b2_10" }
    const r4 = await submitBuildTask(ctx, baseInput(dir, { idempotency_key: "k4" }), { toolContext: other, pipelinePlan: twoNodePlan() })
    expect(r4.result).toBe("accepted")
    if (r4.result === "accepted") await waitPipelineCompletion(r4.task_handle, { timeoutMs: 10000 })
  }, { timeout: 30_000 })

  test("AC-06 并发两次 submit 原子性：恰好一个 accepted + 一个 pipeline_in_flight", async () => {
    __resetBuildAdapterMemoryForTest()
    const dir = pipelineRepo()
    const { ctx } = createPipelineFakeCtx()
    const tc = { sessionID: "ses_front_b2_11" }
    const [a, b] = await Promise.all([
      submitBuildTask(ctx, baseInput(dir, { idempotency_key: "ka" }), { toolContext: tc, pipelinePlan: twoNodePlan() }),
      submitBuildTask(ctx, baseInput(dir, { idempotency_key: "kb" }), { toolContext: tc, pipelinePlan: twoNodePlan() }),
    ])
    const accepted = [a, b].filter((r) => r.result === "accepted")
    const rejected = [a, b].filter((r) => r.result === "rejected")
    expect(accepted.length).toBe(1)
    expect(rejected.length).toBe(1)
    if (rejected[0].result === "rejected") expect(rejected[0].reason).toBe("pipeline_in_flight")
    const h = accepted[0].result === "accepted" ? accepted[0].task_handle : ""
    await waitPipelineCompletion(h, { timeoutMs: 10000 })
  }, { timeout: 30_000 })

  test("AC-08 ② runner 负向：缺 §9 回指 / 缺 brief-received.md / decision_ids 镜像不符 ⇒ blocking 且不产 succeeded", async () => {
    for (const bad of [
      { key: "omitCarried", behavior: { n2: { omitCarried: true } as NodeBehavior } },
      { key: "omitBrief", behavior: { n2: { omitBrief: true } as NodeBehavior } },
      { key: "decision_ids", behavior: { n1: { manifestDecisionIds: "D2" } as NodeBehavior } },
    ]) {
      __resetBuildAdapterMemoryForTest()
      const dir = pipelineRepo()
      const { ctx } = createPipelineFakeCtx({ behavior: bad.behavior })
      const tc = { sessionID: `ses_front_b2_neg_${bad.key}` }
      const r = await submitBuildTask(ctx, baseInput(dir), { toolContext: tc, pipelinePlan: twoNodePlan() })
      if (r.result !== "accepted") throw new Error("submit failed")
      const done = await waitPipelineCompletion(r.task_handle, { timeoutMs: 10000 })
      expect(done?.status, bad.key).toBe("blocked")
      expect(done?.outcome, bad.key).not.toBe("succeeded")
    }
  }, { timeout: 30_000 })

  test("AC-06 重启后孤儿 handle：cancel 收口写持久 terminal ⇒ 同 frontSessionId 新 submit accepted", async () => {
    __resetBuildAdapterMemoryForTest()
    const dir = pipelineRepo()
    const behavior: Record<string, NodeBehavior> = { n1: { hang: true } }
    const { ctx } = createPipelineFakeCtx({ behavior })
    const tc = { sessionID: "ses_front_b2_restart" }
    const r1 = await submitBuildTask(ctx, baseInput(dir, { idempotency_key: "r1" }), {
      toolContext: tc,
      pipelinePlan: twoNodePlan(),
    })
    if (r1.result !== "accepted") throw new Error("submit failed")
    await new Promise((res) => setTimeout(res, 80))
    // 模拟进程重启：内存 runtime 丢失，持久 handle 仍非 terminal
    __pipelineRuntimeForTest.drop(r1.task_handle)
    const c = await controlBuildTask(ctx, { action: "cancel", task_handle: r1.task_handle }, { toolContext: tc })
    expect(c.result).toBe("succeeded")
    const r2 = await submitBuildTask(ctx, baseInput(dir, { idempotency_key: "r2" }), {
      toolContext: tc,
      pipelinePlan: twoNodePlan(),
    })
    expect(r2.result).toBe("accepted")
    if (r2.result === "accepted") await waitPipelineCompletion(r2.task_handle, { timeoutMs: 10000 })
  }, { timeout: 30_000 })

  test("AC-06 判别力：持久 handle 文件损坏（坏 JSON）⇒ 在飞判定 fail-closed ⇒ 同 frontSessionId 新 submit 拒（pipeline_in_flight）", async () => {
    __resetBuildAdapterMemoryForTest()
    const dir = pipelineRepo()
    const behavior: Record<string, NodeBehavior> = { n1: { hang: true } }
    const { ctx } = createPipelineFakeCtx({ behavior })
    const tc = { sessionID: "ses_front_b2_corrupt" }
    const r1 = await submitBuildTask(ctx, baseInput(dir, { idempotency_key: "c1" }), {
      toolContext: tc,
      pipelinePlan: twoNodePlan(),
    })
    if (r1.result !== "accepted") throw new Error("submit failed")
    await new Promise((res) => setTimeout(res, 60))
    // 模拟进程重启：内存 runtime 丢失（持久 handle 仍非 terminal）
    __pipelineRuntimeForTest.drop(r1.task_handle)
    // 破坏持久 handle 文件（坏 JSON）⇒ 无法确认终态 / 归属 ⇒ 不得静默放行
    const file = path.join(dir, ".rddf", "state", "task-handles", `${r1.task_handle}.json`)
    expect(existsSync(file), "持久 handle 文件应已落盘").toBe(true)
    writeFileSync(file, "{not-json")
    const r2 = await submitBuildTask(ctx, baseInput(dir, { idempotency_key: "c2" }), {
      toolContext: tc,
      pipelinePlan: twoNodePlan(),
    })
    expect(r2.result).toBe("rejected")
    if (r2.result === "rejected") {
      expect(r2.reason).toBe("pipeline_in_flight")
      expect(r2.reason).not.toMatch(/run_id|node_id|supersedes|pipeline_check/i)
    }
    // 收尾：移除损坏文件并取消挂起节点（损坏文件的人工核查路径见评审留档）
    rmSync(file, { force: true })
    await controlBuildTask(ctx, { action: "cancel", task_handle: r1.task_handle }, { toolContext: tc })
  }, { timeout: 30_000 })
})

describe("回滚退役顺序（BSO ⇒ FPO 的机械门）", () => {
  /**
   * BSO（`build-side-orchestration`）单独退役会让 FPO 侧残留未定义符号（FPO 的管线代码引用
   * BSO 侧 `buildTaskTracker` / `submitIdempotencyStore`）⇒ **BSO retired ⇒ FPO 必须已 retired**。
   *
   * ⚠ 为什么放在这里（builder 可独立完成的最小机械门）：registry 的 V16⑦ 顺序门只对**长期债**
   *   （`proving_debt.kind != "bootstrap"`）生效，而 BSO 的债按 M10 形状约束不得带
   *   `retirement_requires` ⇒ 立 V16⑦ 需 architect 先在评审真源补一行名单（architect 写面）。
   *   本测试提供**不依赖 architect** 的兜底：单独 apply BSO（FPO 未退）⇒ 该文件仍在 ⇒
   *   `bun test tests/` 红 ⇒ 官方 drill CLI（verify = `bun test tests/`）机械失败。
   *   ⚠ 先退 FPO 时本文件随 FPO 清单的 `delete[]` 整体删除 ⇒ 不挡后续 FPO→BSO 有序退役。
   * ⚠ 本门只覆盖「drill verify / 测试层」；直接调 `applyDrill(BSO)` 而不跑测试仍不会被拦
   *   （V16⑦ 层拦截仍待 architect 补名单行后由 registry 债承担）。
   */
  test("build-side-orchestration 已 retired ⇒ front-pipeline-orchestration 必须已 retired", () => {
    const registry = JSON.parse(
      readFileSync(path.join(import.meta.dir, "..", ".rddf", "rollback", "registry.json"), "utf8"),
    ) as { entries: Array<{ mechanism: string; state: string }> }
    const byMechanism = new Map(registry.entries.map((e) => [e.mechanism, e.state]))
    if (byMechanism.get("build-side-orchestration") !== "retired") return
    expect(
      byMechanism.get("front-pipeline-orchestration"),
      "BSO 已 retired 而 FPO 仍非 retired ⇒ 退役顺序被违反（FPO 的管线代码引用 BSO 侧符号）",
    ).toBe("retired")
  })
})
