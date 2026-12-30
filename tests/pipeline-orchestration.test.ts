/**
 * pipeline-orchestration.test.ts —— ADR-front-pipeline-orchestration v3（B′）B-1 的机判测试。
 *
 * 覆盖：AC-01（run_id / run 根 / .gitignore）、AC-02（scope 构造）、AC-03/AC-04（checker core /
 * ledger / 路径安全 / 只读）、AC-05（CLI 契约与等价性）、AC-06（映射表逐格）、AC-07（join 预检）、
 * AC-08（supersedes 代际）、AC-10（只读 run 投影）、AC-12（零权限/工具面回归）、AC-13（授权态红仍阻断）。
 *
 * ⚠ **B-1 不依赖 B-2 adapter/runner 代码**（不得 import lib/build-adapter.ts / plugins/delegate.ts）。
 */
import { afterAll, describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import {
  INTERNAL_CODES,
  analyzeRun,
  auditRun,
  buildNodeScope,
  checkGitignoreCoverage,
  checkJoin,
  checkRunRoot,
  checkRunRootFresh,
  checkRunRootIdentity,
  composeHandoffPointerBlock,
  DEFAULT_PIPELINE_MAX_BRIEF_BYTES,
  defaultRunRoot,
  extractHandoffPointerBlock,
  generateRunId,
  isValidNodeId,
  isValidRunId,
  ledgerPathFor,
  mapVerdictToUser,
  parseLedgerStrict,
  projectRun,
  readLedgerForStateRoot,
  resolvePipelineStateRoot,
  userTextForFinding,
  type LedgerRead,
} from "../lib/pipeline-orchestration-check.ts"
import {
  PIPELINE_NODE_PROTOCOL,
  buildNodeGoal,
  composeNodeBrief,
} from "../lib/build-adapter.ts"
import {
  DEFAULT_MAX_BRIEF_BYTES,
  checkTrial,
  evaluateTrialPredicates,
  ledgerConsumabilityProblems,
} from "../scripts/pipeline-handoff-check.ts"

const ROOT = path.join(import.meta.dir, "..")
const TMP = mkdtempSync(path.join(tmpdir(), "po-check-"))
afterAll(() => rmSync(TMP, { recursive: true, force: true }))

const sha = (s: string) => createHash("sha256").update(s).digest("hex")
let seq = 0

// ── fixtures ────────────────────────────────────────────────────────────────

interface NodeSpec {
  nodeId: string
  runId: string
  dispatchId?: string
  supersedes?: string
  /** manifest 的 supersedes 行；`null` = 不写该行（制造镜像不一致） */
  manifestSupersedes?: string | null
  inputs?: Array<{ nodeId: string; sha: string; version?: string }>
  accept?: "PASS" | "FAIL"
  omitManifest?: boolean
  omitSection?: number
  runIdInResult?: string
  runIdInManifest?: string
  manifestResultPath?: string
  manifestSha?: string
  settled?: boolean
  outcome?: string
  ledgerExtra?: Record<string, unknown>
  skipLedgerRow?: boolean
  nodeIdInResult?: string
  manifestNodeId?: string
  manifestDecisionIds?: string
  omitBrief?: boolean
  omitCarried?: boolean
  extraCarried?: string[]
  ledgerGoalOverride?: string
  resultStartedAt?: string
  resultCompletedAt?: string
  decisionText?: string
}

const LEDGERS = new Map<string, Array<Record<string, unknown>>>()

/** 每个 root 的写入序号 → 递增时间戳（保证 upstream.completed_at <= downstream.dispatched_at） */
const NODE_TIMES = new Map<string, number>()

function nodeTime(root: string): { dispatched: string; completed: string } {
  const idx = (NODE_TIMES.get(root) ?? 0) + 1
  NODE_TIMES.set(root, idx)
  const t = (min: number) => new Date(Date.UTC(2026, 11, 30, 0, min, 0)).toISOString().replace(/\.\d+Z$/, "Z")
  return { dispatched: t(idx * 10), completed: t(idx * 10 + 5) }
}

function resultText(s: NodeSpec): string {
  const runId = s.runIdInResult ?? s.runId
  const accept = s.accept ?? "PASS"
  const lines: string[] = []
  const push = (no: number, title: string, body: string[]) => {
    if (s.omitSection === no) return
    lines.push(`## ${no}. ${title}`, "", ...body, "")
  }
  const ident = [`- node_id: ${s.nodeIdInResult ?? s.nodeId}`, `- run_id: ${runId}`, `- dispatch_id: ${s.dispatchId ?? `d-${s.nodeId}`}`, `- goal_key: gk-${s.nodeId}`]
  if (s.resultStartedAt) ident.push(`- started_at: ${s.resultStartedAt}`)
  if (s.resultCompletedAt) ident.push(`- completed_at: ${s.resultCompletedAt}`)
  if (s.supersedes) ident.push(`- supersedes: ${s.supersedes}`)
  push(1, "标识", ident)
  push(
    2,
    "输入",
    s.inputs && s.inputs.length > 0
      ? s.inputs.map((i) => `- ${i.nodeId} :: ${i.nodeId}/manifest.md :: ${i.version ?? "v1"} :: ${i.sha}`)
      : ["- (none)"],
  )
  push(3, "输出", ["- out.md"])
  push(4, "验收", [`- criterion-${s.nodeId} :: ${accept} :: evidence`])
  push(5, "决策", [`- D1 :: ${s.decisionText ?? "decision"}`])
  push(6, "假设", ["- (none)"])
  push(7, "开放问题", ["- (none)"])
  push(8, "失败与未覆盖", ["- (none)"])
  const carriedLines = [
    ...(s.omitCarried ? [] : (s.inputs ?? []).map((i) => `- ${i.nodeId}/D1 :: inherited`)),
    ...(s.extraCarried ?? []),
  ]
  push(9, "下游契约", carriedLines.length > 0 ? carriedLines : ["- (none)"])
  return lines.join("\n") + "\n"
}

function mkRun(name?: string): { runId: string; root: string } {
  const runId = name ?? `run-${++seq}`
  const root = path.join(TMP, runId)
  mkdirSync(root, { recursive: true })
  LEDGERS.set(root, [])
  return { runId, root }
}

function writeNode(root: string, spec: NodeSpec): string {
  const dir = path.join(root, spec.nodeId)
  mkdirSync(dir, { recursive: true })
  const txt = resultText(spec)
  writeFileSync(path.join(dir, "RESULT.md"), txt)
  const actualSha = sha(txt)
  if (!spec.omitManifest) {
    const mlines = [
      `- node_id: ${spec.manifestNodeId ?? spec.nodeId}`,
      `- run_id: ${spec.runIdInManifest ?? spec.runId}`,
      `- result_path: ${spec.manifestResultPath ?? "RESULT.md"}`,
      `- version: v1`,
      `- dispatch_id: ${spec.dispatchId ?? `d-${spec.nodeId}`}`,
      `- result_sha256: ${spec.manifestSha ?? actualSha}`,
      `- decision_ids: ${spec.manifestDecisionIds ?? "D1"}`,
    ]
    if (spec.supersedes && spec.manifestSupersedes !== null) {
      mlines.push(`- supersedes: ${spec.manifestSupersedes ?? spec.supersedes}`)
    }
    writeFileSync(path.join(dir, "manifest.md"), mlines.join("\n") + "\n")
  }
  // 有上游的节点必须有 brief-received.md（D3.6 brief_missing / 指针集合一致）；
  // 完整简报副本含固定交接指针块（AC-7）。
  if (!spec.omitBrief && spec.inputs && spec.inputs.length > 0) {
    const block = composeHandoffPointerBlock(spec.inputs.map((i) => ({ nodeId: i.nodeId, resultSha256: i.sha })))
    const brief = "任务：实现\n" + block + "\n"
    writeFileSync(path.join(dir, "brief-received.md"), brief)
  }
  if (!spec.skipLedgerRow) {
    const rows = LEDGERS.get(root) ?? []
    const t = nodeTime(root)
    const goalBlock =
      (spec.inputs ?? []).length > 0
        ? composeHandoffPointerBlock((spec.inputs ?? []).map((i) => ({ nodeId: i.nodeId, resultSha256: i.sha })))
        : ""
    rows.push({
      event: "dispatched",
      backend_session_id: `s-${spec.nodeId}`,
      dispatch_id: spec.dispatchId ?? `d-${spec.nodeId}`,
      recorded_at: t.dispatched,
      dispatched_at: t.dispatched,
      completed_at: t.completed,
      settled: spec.settled ?? true,
      outcome: spec.outcome ?? "succeeded",
      goal: spec.ledgerGoalOverride ?? (goalBlock ? `goal\n${goalBlock}` : "goal"),
      ...(spec.ledgerExtra ?? {}),
    })
    LEDGERS.set(root, rows)
  }
  return actualSha
}

function ledgerFor(root: string): LedgerRead {
  const rows = LEDGERS.get(root) ?? []
  if (rows.length === 0) return { status: "unobserved", reason: "ledger 空", path: "" }
  return parseLedgerStrict(rows.map((r) => JSON.stringify(r)).join("\n") + "\n", "<fixture>")
}

const codesOf = (report: { findings: Array<{ code: string; node?: string }> }) =>
  report.findings.map((f) => (f.node ? `${f.code}@${f.node}` : f.code))

// ── AC-01: run_id / run 根 / .gitignore ────────────────────────────────────

describe("AC-01 run_id 生成 / run 根 / .gitignore 核验", () => {
  test("isValidRunId / isValidNodeId 边界", () => {
    expect(isValidRunId("a")).toBe(true)
    expect(isValidRunId("a".repeat(64))).toBe(true)
    expect(isValidRunId("a".repeat(65))).toBe(false)
    expect(isValidRunId("Upper")).toBe(false)
    expect(isValidRunId("-lead")).toBe(false)
    expect(isValidRunId("a..b")).toBe(false)
    expect(isValidRunId("trail.")).toBe(false)
    expect(isValidNodeId("node-1")).toBe(true)
    expect(isValidNodeId("../x")).toBe(false)
    expect(isValidNodeId("")).toBe(false)
  })

  test("generateRunId：确定性 suffix / 默认随机后缀 / slug 规范化", () => {
    expect(generateRunId("Run One", "abc")).toBe("run-one-abc")
    expect(generateRunId("run", "abcd")).toBe(generateRunId("run", "abcd"))
    expect(generateRunId("run")).not.toBe(generateRunId("run"))
    expect(isValidRunId(generateRunId())).toBe(true)
    expect(isValidRunId(generateRunId("!!!"))).toBe(true)
  })

  test("根已存在 ⇒ 拒绝复用", () => {
    const { root } = mkRun()
    expect(checkRunRootFresh(root).ok).toBe(false)
    expect(checkRunRootFresh(path.join(TMP, "not-exists-" + ++seq)).ok).toBe(true)
  })

  test("checkRunRoot：默认根 / `..` / 外部路径 / symlink / 文件冒充目录", () => {
    const work = path.join(TMP, "work-" + ++seq)
    mkdirSync(work, { recursive: true })
    const runId = "run-ok"
    const root = defaultRunRoot(work, runId)
    expect(root).toBe(path.join(work, ".rddf", "pipeline-runs", runId))
    expect(checkRunRoot(root, work, runId).ok).toBe(true)
    expect(checkRunRoot(path.join(work, "..", "escape"), work).ok).toBe(false)
    expect(checkRunRoot(path.join(TMP, "outside-" + seq), work).ok).toBe(false)
    // 文件冒充目录
    const fakeDir = path.join(work, "file-as-dir")
    writeFileSync(fakeDir, "x")
    expect(checkRunRoot(fakeDir, work).ok).toBe(false)
    // symlink 逃逸
    const outside = path.join(TMP, "outside-dir-" + seq)
    mkdirSync(outside, { recursive: true })
    const link = path.join(work, "link-escape")
    symlinkSync(outside, link)
    expect(checkRunRoot(link, work).ok).toBe(false)
    // 身份：basename vs run_id
    expect(checkRunRootIdentity(root, runId).ok).toBe(true)
    expect(checkRunRootIdentity(root, "other").ok).toBe(false)
  })

  test("契约 checkGitignoreCoverage：worktree 下核验目标 workRoot 仓的 ignore 规则", () => {
    const repo = path.join(TMP, "gitignore-repo-" + ++seq)
    mkdirSync(repo, { recursive: true })
    spawnSync("git", ["init", "-q"], { cwd: repo })
    const runRoot = defaultRunRoot(repo, "run-x")
    // 未命中 ignore 规则 ⇒ 拒绝
    expect(checkGitignoreCoverage(repo, runRoot).ok).toBe(false)
    writeFileSync(path.join(repo, ".gitignore"), ".rddf/pipeline-runs/\n")
    expect(checkGitignoreCoverage(repo, runRoot).ok).toBe(true)
    // 越出 workRoot
    expect(checkGitignoreCoverage(repo, path.join(TMP, "elsewhere", "run-x")).ok).toBe(false)
  })
})

// ── AC-02: scope 构造 ─────────────────────────────────────────────────────

describe("AC-02 Brief.scope 构造（runner 写入节点内部 Brief.scope）", () => {
  test("含 <run-root>/<node_id>/ 与额外产物路径", () => {
    const scope = buildNodeScope("/w/.rddf/pipeline-runs/r1", "a", ["src/**"])
    expect(scope[0]).toBe("/w/.rddf/pipeline-runs/r1/a/")
    expect(scope).toContain("src/**")
  })
  test("非法 node_id ⇒ 抛错（禁路径注入）", () => {
    expect(() => buildNodeScope("/w/run", "../evil")).toThrow()
    expect(() => buildNodeScope("/w/run", "A/B")).toThrow()
  })
})

// ── AC-03/AC-04: stateRoot / ledger ───────────────────────────────────────

describe("AC-03 canonical stateRoot 推导 + ledger 读取定型", () => {
  test("非 git 目录 / git 失败 ⇒ fail-closed（error）", () => {
    const d = path.join(TMP, "notrepo-" + ++seq)
    mkdirSync(d, { recursive: true })
    const r = resolvePipelineStateRoot(d)
    expect("error" in r).toBe(true)
  })

  test("普通 git 仓：stateRoot == workRoot；linked worktree：stateRoot = 主仓、workRoot = worktree", () => {
    const main = path.join(TMP, "main-" + ++seq)
    mkdirSync(main, { recursive: true })
    spawnSync("git", ["init", "-q"], { cwd: main })
    spawnSync("git", ["-c", "user.email=a@b", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "init"], {
      cwd: main,
    })
    const r1 = resolvePipelineStateRoot(main)
    expect("error" in r1).toBe(false)
    if (!("error" in r1)) {
      expect(r1.stateRoot).toBe(main)
      expect(r1.workRoot).toBe(main)
    }
    const wt = path.join(TMP, "wt-" + seq)
    const add = spawnSync("git", ["worktree", "add", "-q", "-b", "b1", wt], { cwd: main })
    expect(add.status).toBe(0)
    const r2 = resolvePipelineStateRoot(wt)
    expect("error" in r2).toBe(false)
    if (!("error" in r2)) {
      expect(r2.stateRoot).toBe(main) // ledger 在主仓
      expect(r2.workRoot).toBe(wt)
    }
  })

  test("ledgerPathFor 是 <stateRoot>/.rddf/state/ledger.jsonl", () => {
    expect(ledgerPathFor("/x")).toBe("/x/.rddf/state/ledger.jsonl")
  })

  test("parseLedgerStrict：空文件 / 损坏 / 半行 / 合法", () => {
    expect(parseLedgerStrict("").status).toBe("unobserved")
    expect(parseLedgerStrict("{not json").status).toBe("unobserved")
    expect(parseLedgerStrict('{"a":1}\n{"b":').status).toBe("unobserved") // 半行
    const ok = parseLedgerStrict('{"event":"dispatched","dispatch_id":"d1"}\n')
    expect(ok.status).toBe("ok")
    expect(ok.index?.rows.length).toBe(1)
  })

  test("readLedgerForStateRoot：缺失 / EACCES ⇒ unobserved；存在可读 ⇒ ok", () => {
    const sr = path.join(TMP, "stateroot-" + ++seq)
    expect(readLedgerForStateRoot(sr).status).toBe("unobserved")
    const p = ledgerPathFor(sr)
    mkdirSync(path.dirname(p), { recursive: true })
    writeFileSync(p, '{"event":"dispatched","dispatch_id":"d1"}\n')
    expect(readLedgerForStateRoot(sr).status).toBe("ok")
    chmodSync(p, 0o000)
    try {
      expect(readLedgerForStateRoot(sr).status).toBe("unobserved")
    } finally {
      chmodSync(p, 0o644)
    }
  })
})

// ── AC-07 / AC-03 / AC-04: 两判定面 ───────────────────────────────────────

describe("AC-07 join 预检 + run 审计（checker core）", () => {
  test("合法 A（succeeded + settled）⇒ join clear；B 在上游 A 之后 ⇒ clear", () => {
    const { runId, root } = mkRun()
    const sA = writeNode(root, { nodeId: "a", runId })
    writeNode(root, { nodeId: "b", runId, inputs: [{ nodeId: "a", sha: sA }] })
    const ledger = ledgerFor(root)
    expect(checkJoin(root, ["a"], { ledger }).gate).toBe("clear")
    expect(auditRun(root, { ledger }).gate).toBe("clear")
  })

  test("只有失败 A、无 B ⇒ join([a]) 必红（acceptance_failed）；「成功 A 缺 manifest」必红", () => {
    const { runId, root } = mkRun()
    writeNode(root, { nodeId: "a", runId, accept: "FAIL" })
    const ledger = ledgerFor(root)
    const r = checkJoin(root, ["a"], { ledger })
    expect(r.gate).toBe("blocking")
    expect(codesOf(r)).toContain("result_acceptance_invalid@a")

    const { runId: r2, root: root2 } = mkRun()
    writeNode(root2, { nodeId: "a", runId: r2, omitManifest: true })
    const r2r = checkJoin(root2, ["a"], { ledger: ledgerFor(root2) })
    expect(r2r.gate).toBe("blocking")
    expect(codesOf(r2r)).toContain("manifest_missing@a")
  })

  test("无关旧红节点不阻断合法上游（join 不得用全 run 历史 blocking）；run 审计仍全量报", () => {
    const { runId, root } = mkRun()
    writeNode(root, { nodeId: "good", runId })
    writeNode(root, { nodeId: "bad", runId, accept: "FAIL", omitManifest: true })
    const ledger = ledgerFor(root)
    const j = checkJoin(root, ["good"], { ledger })
    expect(j.gate).toBe("clear")
    expect(codesOf(j).some((c) => c.includes("@bad"))).toBe(false)
    const a = auditRun(root, { ledger })
    expect(a.gate).toBe("blocking")
    expect(codesOf(a)).toContain("result_acceptance_invalid@bad")
  })

  test("不存在 run 根 ⇒ 未观测 + gate blocking，且不自动创建；不存在上游节点 ⇒ result_missing", () => {
    const { runId, root } = mkRun()
    writeNode(root, { nodeId: "a", runId })
    const ledger = ledgerFor(root)
    const j = checkJoin(root, ["zzz"], { ledger })
    expect(j.gate).toBe("blocking")
    expect(codesOf(j)).toContain("result_missing@zzz")

    const ghost = path.join(TMP, "ghost-" + ++seq)
    const g = checkJoin(ghost, ["a"], { ledger })
    expect(g.gate).toBe("blocking")
    expect(g.unobserved).toBeGreaterThan(0)
    expect(existsSync(ghost)).toBe(false)
  })

  test("零节点 run + 空上游集（首节点）⇒ join clear", () => {
    const { root } = mkRun()
    const ledger = ledgerFor(root)
    // 空 ledger fixture：放一条无关行保证 ledger 可读
    LEDGERS.get(root)!.push({ event: "dispatched", dispatch_id: "d-x" })
    const r = checkJoin(root, [], { ledger: ledgerFor(root) })
    expect(r.gate).toBe("clear")
  })

  test("结构/身份/路径/摘要负向：缺小节、run_id 不一致、result_path 逃逸、manifest sha 不一致、input sha 不一致", () => {
    {
      const { runId, root } = mkRun()
      writeNode(root, { nodeId: "a", runId, omitSection: 4 })
      const r = checkJoin(root, ["a"], { ledger: ledgerFor(root) })
      expect(codesOf(r)).toContain("result_sections_missing@a")
    }
    {
      const { runId, root } = mkRun()
      writeNode(root, { nodeId: "a", runId, runIdInResult: "other-run" })
      expect(codesOf(checkJoin(root, ["a"], { ledger: ledgerFor(root) }))).toContain("run_id_missing_or_mismatch@a")
    }
    {
      const { runId, root } = mkRun()
      writeNode(root, { nodeId: "a", runId, manifestResultPath: "../../etc/passwd" })
      expect(codesOf(checkJoin(root, ["a"], { ledger: ledgerFor(root) }))).toContain("manifest_result_path_escape@a")
    }
    {
      const { runId, root } = mkRun()
      writeNode(root, { nodeId: "a", runId, manifestSha: "0".repeat(64) })
      expect(codesOf(checkJoin(root, ["a"], { ledger: ledgerFor(root) }))).toContain("manifest_result_sha_mismatch@a")
    }
    {
      const { runId, root } = mkRun()
      const sA = writeNode(root, { nodeId: "a", runId })
      writeNode(root, { nodeId: "b", runId, inputs: [{ nodeId: "a", sha: "1".repeat(64) }] })
      expect(codesOf(checkJoin(root, ["b"], { ledger: ledgerFor(root) }))).toContain("input_content_stale@b")
      void sA
    }
  })

  test("ledger 关联与可消费排除项：dispatch_id 未匹配 / 未 settled / HANDOFF / blocked_reason / out_of_scope_files", () => {
    const mk = (ledgerExtra: Record<string, unknown>, extra: Partial<NodeSpec> = {}) => {
      const { runId, root } = mkRun()
      writeNode(root, { nodeId: "a", runId, ledgerExtra, ...extra })
      return checkJoin(root, ["a"], { ledger: ledgerFor(root) })
    }
    expect(codesOf(mk({ dispatch_id: "other" }, { dispatchId: "d-a" }))).toContain("ledger_association_missing@a")
    expect(codesOf(mk({}, { settled: false }))).toContain("upstream_not_consumable@a")
    expect(codesOf(mk({ last_assistant_text: "HANDOFF: blocked\n..." }))).toContain("upstream_not_consumable@a")
    expect(codesOf(mk({ blocked_reason: "缺凭据" }))).toContain("upstream_not_consumable@a")
    expect(codesOf(mk({ out_of_scope_files: ["x.ts"] }))).toContain("upstream_not_consumable@a")
  })

  test("ledger 不可读 / 缺失 ⇒ unobserved + gate 恒 blocking（fail-closed）", () => {
    const { runId, root } = mkRun()
    writeNode(root, { nodeId: "a", runId })
    const unobserved: LedgerRead = { status: "unobserved", reason: "ledger 缺失", path: "" }
    const r = checkJoin(root, ["a"], { ledger: unobserved })
    expect(r.gate).toBe("blocking")
    expect(r.findings.some((f) => f.code === "ledger_unobserved" && f.severity === "unobserved")).toBe(true)
    // 即使节点自身全绿，ledger 不可读也阻断
    expect(r.blocking).toBe(0)
    expect(r.unobserved).toBeGreaterThan(0)
  })

  test("只读 / 零写：analyzeRun / auditRun / checkJoin 运行前后目录树完全一致", () => {
    const { runId, root } = mkRun()
    writeNode(root, { nodeId: "a", runId })
    const snap = () => {
      const out: string[] = []
      const walk = (d: string) => {
        for (const n of readdirSync(d).sort()) {
          const p = path.join(d, n)
          out.push(path.relative(root, p))
          try {
            if (readdirSync(p)) walk(p)
          } catch {
            /* file */
          }
        }
      }
      walk(root)
      return out
    }
    const before = snap()
    const ledger = ledgerFor(root)
    checkJoin(root, ["a"], { ledger })
    auditRun(root, { ledger })
    projectRun(root, { ledger })
    expect(snap()).toEqual(before)
  })
})

// ── AC-08: supersedes 代际代数 ─────────────────────────────────────────────

describe("AC-08 supersedes 代际（仅 checker 侧）", () => {
  test("单父链：旧代际 finding 为 audit（不进 gate blocking）；A2 取代 A1 且 inputs 为空 ⇒ 不 stale", () => {
    const { runId, root } = mkRun()
    writeNode(root, { nodeId: "a1", runId, accept: "FAIL" })
    writeNode(root, { nodeId: "a2", runId, supersedes: "a1" })
    const ledger = ledgerFor(root)
    const a = auditRun(root, { ledger })
    expect(a.gate).toBe("clear")
    expect(a.findings.some((f) => f.code === "result_acceptance_invalid" && f.node === "a1" && f.severity === "audit")).toBe(true)
    expect(checkJoin(root, ["a2"], { ledger }).gate).toBe("clear")
    // supersedes 不进依赖图：a2 的 input_refs 为空 ⇒ 不产生边
    const p = projectRun(root, { ledger })
    expect(p.edges).toEqual([])
  })

  test("链末端 tip 唯一、run 可多链头", () => {
    const { runId, root } = mkRun()
    writeNode(root, { nodeId: "a1", runId })
    writeNode(root, { nodeId: "a2", runId, supersedes: "a1" })
    writeNode(root, { nodeId: "b1", runId })
    writeNode(root, { nodeId: "b2", runId, supersedes: "b1" })
    const analysis = analyzeRun(root, { ledger: ledgerFor(root) })
    expect([...analysis.generations.tips].sort()).toEqual(["a2", "b2"])
    expect(analysis.generations.superseded.has("a1")).toBe(true)
    expect(analysis.generations.superseded.has("b1")).toBe(true)
  })

  test("stale：当前节点直接或传递闭包引用已 supersede 节点 ⇒ current blocking；不影响无关分支", () => {
    const { runId, root } = mkRun()
    const sA1 = writeNode(root, { nodeId: "a1", runId, accept: "FAIL" })
    writeNode(root, { nodeId: "a2", runId, supersedes: "a1" })
    writeNode(root, { nodeId: "b", runId, inputs: [{ nodeId: "a1", sha: sA1 }] }) // 直接引用旧代际
    expect(codesOf(checkJoin(root, ["b"], { ledger: ledgerFor(root) }))).toContain("stale@b")
    // 无关分支（只消费 a2）不被影响
    const sA2 = sha(resultText({ nodeId: "a2", runId, supersedes: "a1" }))
    writeNode(root, { nodeId: "c", runId, inputs: [{ nodeId: "a2", sha: sA2 }] })
    expect(checkJoin(root, ["c"], { ledger: ledgerFor(root) }).gate).toBe("clear")

    // 传递闭包：d inputs b（inputs a1）
    const sB = sha(resultText({ nodeId: "b", runId, inputs: [{ nodeId: "a1", sha: sA1 }] }))
    writeNode(root, { nodeId: "d", runId, inputs: [{ nodeId: "b", sha: sB }] })
    expect(codesOf(checkJoin(root, ["d"], { ledger: ledgerFor(root) }))).toContain("stale@d")
  })

  test("禁自指 / 悬空引用 / 代际环 / 同父分叉", () => {
    {
      const { runId, root } = mkRun()
      writeNode(root, { nodeId: "a", runId, supersedes: "a" })
      expect(codesOf(checkJoin(root, ["a"], { ledger: ledgerFor(root) }))).toContain("supersedes_self@a")
    }
    {
      const { runId, root } = mkRun()
      writeNode(root, { nodeId: "a", runId, supersedes: "ghost" })
      expect(codesOf(checkJoin(root, ["a"], { ledger: ledgerFor(root) }))).toContain("supersedes_dangling@a")
    }
    {
      const { runId, root } = mkRun()
      writeNode(root, { nodeId: "x", runId, supersedes: "y" })
      writeNode(root, { nodeId: "y", runId, supersedes: "x" })
      const r = checkJoin(root, ["x"], { ledger: ledgerFor(root) })
      expect(r.gate).toBe("blocking")
      expect(r.findings.some((f) => f.code === "supersedes_cycle")).toBe(true)
    }
    {
      const { runId, root } = mkRun()
      writeNode(root, { nodeId: "a1", runId })
      writeNode(root, { nodeId: "a2", runId, supersedes: "a1" })
      writeNode(root, { nodeId: "a3", runId, supersedes: "a1" })
      expect(codesOf(checkJoin(root, ["a2"], { ledger: ledgerFor(root) }))).toContain("supersedes_fork@a2")
    }
  })

  test("supersedes 镜像一致（RESULT §1 ↔ manifest）：缺一 / 不一致 ⇒ blocking", () => {
    const { runId, root } = mkRun()
    writeNode(root, { nodeId: "a1", runId })
    writeNode(root, { nodeId: "a2", runId, supersedes: "a1", manifestSupersedes: null })
    expect(codesOf(checkJoin(root, ["a2"], { ledger: ledgerFor(root) }))).toContain("supersedes_mirror_mismatch@a2")
    const { runId: r2, root: root2 } = mkRun()
    writeNode(root2, { nodeId: "b1", runId: r2 })
    writeNode(root2, { nodeId: "b2", runId: r2, supersedes: "b1", manifestSupersedes: "b1" })
    expect(checkJoin(root2, ["b2"], { ledger: ledgerFor(root2) }).gate).toBe("clear")
  })

  test("旧代际目标存在但 RESULT 缺失 ⇒ 该节点 findings 为 audit（不阻断当前代际）", () => {
    const { runId, root } = mkRun()
    writeNode(root, { nodeId: "a1", runId })
    writeNode(root, { nodeId: "a2", runId, supersedes: "a1" })
    rmSync(path.join(root, "a1", "RESULT.md"))
    const a = auditRun(root, { ledger: ledgerFor(root) })
    expect(a.gate).toBe("clear")
    expect(a.findings.some((f) => f.code === "result_missing" && f.node === "a1" && f.severity === "audit")).toBe(true)
  })
})

// ── AC-10: 只读 run 投影 ──────────────────────────────────────────────────

describe("AC-10 只读 run 投影", () => {
  test("只读派生：nodes / edges / planKnown=false / converged≠true / autonomous=stopped；未创建节点 observed=false", () => {
    const { runId, root } = mkRun()
    const sA = writeNode(root, { nodeId: "a", runId })
    writeNode(root, { nodeId: "b", runId, inputs: [{ nodeId: "a", sha: sA }] })
    const p = projectRun(root, { ledger: ledgerFor(root) })
    expect(p.planKnown).toBe(false)
    expect(p.converged).toBe(false)
    expect(p.autonomous).toBe("stopped")
    expect(p.edges).toEqual([{ from: "a", to: "b" }])
    const b = p.nodes.find((n) => n.id === "b")!
    expect(b.current).toBe(true)
    expect(b.consumable).toBe(true)
    // 未创建节点（不存在于 run 根）→ 投影不凭空生成条目；不存在目录不自动创建
    expect(existsSync(path.join(root, "ghost"))).toBe(false)
  })

  test("不新增持久文件（投影只读）", () => {
    const { runId, root } = mkRun()
    writeNode(root, { nodeId: "a", runId })
    const before = readdirSync(root).sort()
    projectRun(root, { ledger: ledgerFor(root) })
    expect(readdirSync(root).sort()).toEqual(before)
  })
})

// ── AC-06 / AC-13 / AC-15: 用户级映射白名单 ────────────────────────────────

const INTERNAL_LEAK = /ses_|run_id|node_id|role_class|pipeline_check|supersedes|slot_already_released|wait_no_op|cancel_pending|stop_judge|claim_gen|session_id|goal_key|dispatch_id/

describe("AC-06 D3.3 映射表逐格 + 白名单（含注入负向）", () => {
  test("三载体 × 四判定类所有合法枚举", () => {
    expect(mapVerdictToUser("current_blocking", "D3_state").value).toBe("terminal")
    expect(mapVerdictToUser("current_blocking", "sync_outcome").value).toBe("failed")
    expect(mapVerdictToUser("current_blocking", "D2_user_outcome").value).toBe("partial")
    expect(mapVerdictToUser("current_blocking_no_artifact", "D3_state").value).toBe("terminal")
    expect(mapVerdictToUser("current_blocking_no_artifact", "sync_outcome").value).toBe("failed")
    expect(mapVerdictToUser("current_blocking_no_artifact", "D2_user_outcome").value).toBe("failed")
    expect(mapVerdictToUser("unobserved", "D3_state").value).toBe("unknown")
    expect(mapVerdictToUser("unobserved", "sync_outcome").value).toBe("unknown")
    const d2u = mapVerdictToUser("unobserved", "D2_user_outcome")
    expect(d2u.value).toBeNull()
    expect(d2u.verification).toBe("unknown")
    expect(d2u.terminal).toBe(false)
    for (const c of ["D3_state", "sync_outcome", "D2_user_outcome"] as const) {
      expect(mapVerdictToUser("audit", c).value).toBeNull()
      expect(mapVerdictToUser("info", c).value).toBeNull()
      expect(JSON.stringify(mapVerdictToUser("unobserved", c))).not.toContain("verified")
    }
  })

  test("内部 code 闭集全覆盖 + 未知 code 兜底且不回显原文", () => {
    for (const code of INTERNAL_CODES) {
      const text = userTextForFinding(code)
      expect(text.length).toBeGreaterThan(0)
      // 对外文案不得含内部标识（INTERNAL_LEAK）
      expect(text).not.toMatch(INTERNAL_LEAK)
    }
    const fallback = userTextForFinding("some_future_code_xyz")
    expect(fallback.length).toBeGreaterThan(0)
    expect(fallback).not.toContain("some_future_code_xyz")
    expect(fallback).not.toMatch(INTERNAL_LEAK)
  })

  test("真实映射入口字符串值注入负向：code/detail 含禁用子串不进对外文本（AC-12 注入用例）", () => {
    const injectedCodes = [
      "supersedes_cycle",
      "run_id_missing_or_mismatch",
      "pipeline_check",
      "manifest_result_path_escape",
      "ledger_association_missing",
    ]
    for (const code of injectedCodes) {
      expect(userTextForFinding(code)).not.toMatch(INTERNAL_LEAK)
    }
    // 映射结果是白名单固定文案 —— 无论内部 detail 写了什么，detail 不参与对外文本
    const mapping = mapVerdictToUser("current_blocking", "sync_outcome")
    expect(JSON.stringify(mapping)).not.toMatch(INTERNAL_LEAK)
  })
})

// ── AC-05: CLI 契约 + TS/CLI 等价性 ────────────────────────────────────────

describe("AC-05 CLI 契约（子命令/入参/exit code）与 TS 调用等价性", () => {
  const CLI = path.join(ROOT, "scripts", "pipeline-orchestration-check.ts")
  const runCli = (args: string[]) =>
    spawnSync("bun", [CLI, ...args], { cwd: ROOT, encoding: "utf8" })

  function gitRepoWithRun(): { repo: string; runRoot: string; runId: string } {
    const repo = path.join(TMP, "cli-repo-" + ++seq)
    mkdirSync(repo, { recursive: true })
    spawnSync("git", ["init", "-q"], { cwd: repo })
    const runId = "cli-run"
    const runRoot = defaultRunRoot(repo, runId)
    mkdirSync(runRoot, { recursive: true })
    writeNode(runRoot, { nodeId: "a", runId })
    const ledgerFile = ledgerPathFor(repo)
    mkdirSync(path.dirname(ledgerFile), { recursive: true })
    writeFileSync(ledgerFile, (LEDGERS.get(runRoot) ?? []).map((r) => JSON.stringify(r)).join("\n") + "\n")
    return { repo, runRoot, runId }
  }

  test("audit 模式：CLI JSON 输出 == core（auditRun）结果；clear ⇒ exit 0", () => {
    const { repo, runRoot } = gitRepoWithRun()
    const res = runCli(["audit", "--run-root", runRoot, "--work-root", repo, "--json"])
    expect(res.status).toBe(0)
    const parsed = JSON.parse(res.stdout)
    const core = auditRun(runRoot, { ledger: readLedgerForStateRoot(repo) })
    expect(parsed.gate).toBe(core.gate)
    expect(parsed.findings).toEqual(core.findings)
    expect(parsed.blocking).toBe(core.blocking)
  })

  test("join 模式 blocking ⇒ exit 1；--upstream 必需；未知参数 ⇒ exit 2", () => {
    const { repo, runRoot, runId } = gitRepoWithRun()
    writeNode(runRoot, { nodeId: "b", runId, accept: "FAIL" })
    const ledgerFile = ledgerPathFor(repo)
    writeFileSync(ledgerFile, (LEDGERS.get(runRoot) ?? []).map((r) => JSON.stringify(r)).join("\n") + "\n")
    const res = runCli(["join", "--run-root", runRoot, "--work-root", repo, "--upstream", "b", "--json"])
    expect(res.status).toBe(1)
    expect(JSON.parse(res.stdout).gate).toBe("blocking")

    const bad = runCli(["audit", "--run-root", runRoot, "--work-root", repo, "--ledger", "/tmp/x.jsonl"])
    expect(bad.status).toBe(2)
    expect(bad.stderr).toContain("--ledger")

    const noUp = runCli(["join", "--run-root", runRoot, "--work-root", repo])
    expect(noUp.status).toBe(2)
  })

  test("ledger 不可读 ⇒ exit 3（unobserved）；非 git work-root ⇒ exit 3", () => {
    const { repo, runRoot } = gitRepoWithRun()
    rmSync(ledgerPathFor(repo))
    const r = runCli(["audit", "--run-root", runRoot, "--work-root", repo, "--json"])
    expect(r.status).toBe(3)
    expect(JSON.parse(r.stdout).unobserved).toBeGreaterThan(0)

    const nongit = path.join(TMP, "cli-nongit-" + ++seq)
    mkdirSync(nongit, { recursive: true })
    const r2 = runCli(["audit", "--run-root", runRoot, "--work-root", nongit, "--json"])
    expect(r2.status).toBe(3)
  })

  test("project 模式输出只读投影 JSON", () => {
    const { repo, runRoot } = gitRepoWithRun()
    const r = runCli(["project", "--run-root", runRoot, "--work-root", repo])
    expect(r.status).toBe(0)
    const p = JSON.parse(r.stdout)
    expect(p.planKnown).toBe(false)
    expect(p.converged).toBe(false)
  })
})

// ── AC-12 / AC-13: 零权限/工具面回归 + 授权态红仍阻断 ─────────────────────

describe("AC-12 零权限 / 工具面回归（零 diff 面）", () => {
  const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8")

  test("plugins/delegate.ts 仍注册原 5 个工具；无 pipeline_check 工具 / 权限 action", () => {
    const delegate = read("plugins/delegate.ts")
    expect(delegate).not.toContain("pipeline_check")
    const cfg = read("opencode.jsonc")
    expect(cfg).not.toContain("pipeline_check")
  })

  test("front 依赖面棘轮：pipeline_check/run_id/supersedes 在 prompts/front.md 基线为 0；allowlist 基线不增", () => {
    const front = read("prompts/front.md")
    for (const tok of ["pipeline_check", "run_id", "node_id", "supersedes"]) {
      expect(front).not.toContain(tok)
    }
    const contract = read("docs/front-user-interface-contract.md")
    for (const tok of ["pipeline_check", "run_id", "node_id", "supersedes"]) {
      expect(contract).not.toContain(tok)
    }
  })
})

describe("AC-13 授权态红灯仍判 blocking；不设第二套重试预算", () => {
  test("checker 不因授权改为放行（gate 只看判定类）", () => {
    const { runId, root } = mkRun()
    writeNode(root, { nodeId: "a", runId, accept: "FAIL" })
    const ledger = ledgerFor(root)
    // 没有任何「授权」入参能改变 checker 判定
    expect(checkJoin(root, ["a"], { ledger }).gate).toBe("blocking")
  })

  test("lib 内不设第二套重试预算 / 隐式自动重试", () => {
    const lib = readFileSync(path.join(ROOT, "lib", "pipeline-orchestration-check.ts"), "utf8")
    expect(lib).not.toContain("retry_budget")
    expect(lib).not.toContain("AUTORETRY")
  })
})

// ── C 修订 D3.6：判据全集枚举 / 分档 / 新 code / join 求值方向（表驱动一份）────────

describe("C 修订 D3.6 checker 判据全集（表驱动 + 枚举覆盖）", () => {
  const CHECKTRIAL_CODES = [
    "brief_missing",
    "carry_unknown_decision",
    "decision_not_carried",
    "dep_cycle",
    "evidence_self_reported",
    "goal_digest_malformed",
    "goal_digest_mismatch",
    "handoff_brief_too_large",
    "handoff_content_copied",
    "handoff_pointer_missing",
    "handoff_shape_self_reported",
    "input_content_stale",
    "input_ref_malformed",
    "input_ref_path_mismatch",
    "input_ref_pointer_mismatch",
    "input_ref_version_mismatch",
    "ledger_association_ambiguous",
    "ledger_association_missing",
    "ledger_order_violation",
    "manifest_decision_ids_mismatch",
    "manifest_missing",
    "manifest_node_id_mismatch",
    "manifest_result_path_escape",
    "manifest_result_path_missing",
    "manifest_result_sha_mismatch",
    "order_violation",
    "result_acceptance_invalid",
    "result_missing",
    "result_node_id_mismatch",
    "result_sections_missing",
    "run_id_missing_or_mismatch",
    "timestamp_invalid",
    "trial_empty",
    "upstream_missing",
    "upstream_not_consumable",
  ]
  const CORE_ONLY = [
    "run_root_invalid",
    "node_id_invalid",
    "run_root_non_node_dir",
    "artifact_unreadable",
    "ledger_unobserved",
    "supersedes_mirror_mismatch",
    "supersedes_dangling",
    "supersedes_self",
    "supersedes_cycle",
    "supersedes_fork",
    "stale",
  ]
  const OLD_CODES = [
    "node_id_mismatch",
    "result_path_escape",
    "acceptance_failed",
    "dispatch_id_unresolved",
    "input_ref_sha_mismatch",
    "handoff",
    "blocked_reason",
    "out_of_scope_files",
  ]

  test("INTERNAL_CODES 覆盖 checkTrial 35 code + core-only；旧码已从枚举删除", () => {
    const all = new Set<string>(INTERNAL_CODES as readonly string[])
    for (const c of [...CHECKTRIAL_CODES, ...CORE_ONLY]) expect(all.has(c), `缺 ${c}`).toBe(true)
    for (const c of OLD_CODES) expect(all.has(c), `旧码残留 ${c}`).toBe(false)
  })

  test("表驱动：各判据 code 的触发与分档", () => {
    // [名称, 构造 fixture 的闭包 → 返回 {root, ledger}，断言期望 code（含 node）]
    type Case = { name: string; run: () => { root: string; ledger: LedgerRead; use?: "analyze" }; expect: string; severity?: string }
    const cases: Case[] = [
      {
        name: "brief_missing",
        run: () => {
          const { runId, root } = mkRun()
          const sA = writeNode(root, { nodeId: "a", runId })
          writeNode(root, { nodeId: "b", runId, inputs: [{ nodeId: "a", sha: sA }], omitBrief: true })
          return { root, ledger: ledgerFor(root) }
        },
        expect: "brief_missing@b",
      },
      {
        name: "decision_not_carried",
        run: () => {
          const { runId, root } = mkRun()
          const sA = writeNode(root, { nodeId: "a", runId })
          writeNode(root, { nodeId: "b", runId, inputs: [{ nodeId: "a", sha: sA }], omitCarried: true })
          return { root, ledger: ledgerFor(root) }
        },
        expect: "decision_not_carried@b",
      },
      {
        name: "carry_unknown_decision",
        run: () => {
          const { runId, root } = mkRun()
          const sA = writeNode(root, { nodeId: "a", runId })
          writeNode(root, { nodeId: "b", runId, inputs: [{ nodeId: "a", sha: sA }], extraCarried: ["- a/D9 :: ghost"] })
          return { root, ledger: ledgerFor(root) }
        },
        expect: "carry_unknown_decision@b",
      },
      {
        name: "manifest_decision_ids_mismatch",
        run: () => {
          const { runId, root } = mkRun()
          writeNode(root, { nodeId: "a", runId, manifestDecisionIds: "D2" })
          return { root, ledger: ledgerFor(root) }
        },
        expect: "manifest_decision_ids_mismatch@a",
      },
      {
        name: "result_node_id_mismatch",
        run: () => {
          const { runId, root } = mkRun()
          writeNode(root, { nodeId: "a", runId, nodeIdInResult: "zz" })
          return { root, ledger: ledgerFor(root) }
        },
        expect: "result_node_id_mismatch@a",
      },
      {
        name: "manifest_node_id_mismatch",
        run: () => {
          const { runId, root } = mkRun()
          writeNode(root, { nodeId: "a", runId, manifestNodeId: "zz" })
          return { root, ledger: ledgerFor(root) }
        },
        expect: "manifest_node_id_mismatch@a",
      },
      {
        name: "manifest_result_path_missing",
        run: () => {
          const { runId, root } = mkRun()
          writeNode(root, { nodeId: "a", runId, manifestResultPath: "" })
          return { root, ledger: ledgerFor(root) }
        },
        expect: "manifest_result_path_missing@a",
      },
      {
        name: "input_ref_pointer_mismatch",
        run: () => {
          const { runId, root } = mkRun()
          const sA = writeNode(root, { nodeId: "a", runId })
          writeNode(root, {
            nodeId: "b",
            runId,
            inputs: [{ nodeId: "a", sha: sA }],
            ledgerGoalOverride: `goal result_sha256=${sA}`,
          })
          return { root, ledger: ledgerFor(root) }
        },
        expect: "input_ref_pointer_mismatch@b",
      },
      {
        name: "goal_digest_malformed",
        run: () => {
          const { runId, root } = mkRun()
          const sA = writeNode(root, { nodeId: "a", runId })
          writeNode(root, {
            nodeId: "b",
            runId,
            inputs: [{ nodeId: "a", sha: sA }],
            ledgerGoalOverride: "goal a/manifest.md",
          })
          return { root, ledger: ledgerFor(root) }
        },
        expect: "goal_digest_malformed@b",
      },
      {
        name: "goal_digest_mismatch",
        run: () => {
          const { runId, root } = mkRun()
          const sA = writeNode(root, { nodeId: "a", runId })
          writeNode(root, {
            nodeId: "b",
            runId,
            inputs: [{ nodeId: "a", sha: sA }],
            ledgerGoalOverride: `goal a/manifest.md result_sha256=${"f".repeat(64)}`,
          })
          return { root, ledger: ledgerFor(root) }
        },
        expect: "goal_digest_mismatch@b",
      },
      {
        name: "timestamp_invalid",
        run: () => {
          const { runId, root } = mkRun()
          const sA = writeNode(root, { nodeId: "a", runId, ledgerExtra: { completed_at: "bad" } })
          writeNode(root, { nodeId: "b", runId, inputs: [{ nodeId: "a", sha: sA }] })
          return { root, ledger: ledgerFor(root) }
        },
        expect: "timestamp_invalid@a",
      },
      {
        name: "ledger_order_violation",
        run: () => {
          const { runId, root } = mkRun()
          const sA = writeNode(root, { nodeId: "a", runId })
          writeNode(root, {
            nodeId: "b",
            runId,
            inputs: [{ nodeId: "a", sha: sA }],
            ledgerExtra: { dispatched_at: "2020-01-01T00:00:00Z" },
          })
          return { root, ledger: ledgerFor(root) }
        },
        expect: "ledger_order_violation@b",
      },
      {
        name: "order_violation（无 ledger，自述时间戳）",
        run: () => {
          const { runId, root } = mkRun()
          const sA = writeNode(root, { nodeId: "a", runId, resultCompletedAt: "2026-12-30T01:00:00Z" })
          writeNode(root, {
            nodeId: "b",
            runId,
            inputs: [{ nodeId: "a", sha: sA }],
            resultStartedAt: "2026-12-30T00:30:00Z",
          })
          return { root, ledger: { status: "unobserved", reason: "无 ledger", path: "" }, use: "analyze" }
        },
        expect: "order_violation@b",
      },
      {
        name: "ledger_association_ambiguous",
        run: () => {
          const { runId, root } = mkRun()
          writeNode(root, { nodeId: "a", runId })
          LEDGERS.get(root)!.push({ ...LEDGERS.get(root)![0] })
          return { root, ledger: ledgerFor(root) }
        },
        expect: "ledger_association_ambiguous@a",
      },
    ]
    for (const c of cases) {
      const { root, ledger, use } = c.run()
      const report = use === "analyze" ? { findings: analyzeRun(root, { ledger }).findings } : checkJoin(root, ["a", "b"], { ledger })
      expect(codesOf(report), c.name).toContain(c.expect)
    }
  })

  test("空 run / 非节点目录 / 读取异常 / info 分档", () => {
    // trial_empty：零节点 run 根 ⇒ auditRun unobserved（gate blocking）；join 首节点（upstream=[]）不阻断
    {
      const { root } = mkRun()
      LEDGERS.get(root)!.push({ event: "dispatched", dispatch_id: "d-x" })
      const ledger = ledgerFor(root)
      const a = auditRun(root, { ledger })
      expect(a.gate).toBe("blocking")
      expect(a.findings.some((f) => f.code === "trial_empty" && f.severity === "unobserved")).toBe(true)
      expect(checkJoin(root, [], { ledger }).gate).toBe("clear")
    }
    // run_root_non_node_dir：非目录条目 / 计划未声明的目录
    {
      const { runId, root } = mkRun()
      writeNode(root, { nodeId: "n1", runId })
      writeFileSync(path.join(root, "notes.txt"), "x\n")
      const r = auditRun(root, { ledger: ledgerFor(root), planNodeIds: ["n1"] })
      expect(codesOf(r)).toContain("run_root_non_node_dir")
      expect(r.gate).toBe("blocking")
    }
    {
      const { runId, root } = mkRun()
      writeNode(root, { nodeId: "n1", runId })
      mkdirSync(path.join(root, "shared"), { recursive: true })
      const r = auditRun(root, { ledger: ledgerFor(root), planNodeIds: ["n1"] })
      expect(codesOf(r)).toContain("run_root_non_node_dir")
      // 不给 planNodeIds ⇒ shared 被当节点（既有行为：result_missing/manifest_missing）
      const r2 = auditRun(root, { ledger: ledgerFor(root) })
      expect(codesOf(r2)).not.toContain("run_root_non_node_dir")
    }
    // 读取异常 ⇒ unobserved（不落 blocking / 不静默）
    {
      const { runId, root } = mkRun()
      writeNode(root, { nodeId: "a", runId })
      chmodSync(path.join(root, "a", "RESULT.md"), 0o000)
      try {
        const r = auditRun(root, { ledger: ledgerFor(root) })
        expect(r.findings.some((f) => f.code === "artifact_unreadable" && f.severity === "unobserved")).toBe(true)
        expect(r.gate).toBe("blocking")
        expect(codesOf({ findings: r.findings })).not.toContain("result_missing@a")
      } finally {
        chmodSync(path.join(root, "a", "RESULT.md"), 0o644)
      }
    }
    // info 档：evidence_self_reported 不进 blocking（单节点全绿 ⇒ gate clear）
    {
      const { runId, root } = mkRun()
      writeNode(root, { nodeId: "a", runId, resultStartedAt: "2026-12-30T00:00:00Z", resultCompletedAt: "2026-12-30T00:01:00Z" })
      const a = auditRun(root, { ledger: ledgerFor(root) })
      expect(a.findings.some((f) => f.code === "evidence_self_reported" && f.severity === "info")).toBe(true)
      expect(a.gate).toBe("clear")
    }
    // info 档（无 ledger）：handoff_shape_self_reported 为 info，不落 blocking
    {
      const { runId, root } = mkRun()
      const sA = writeNode(root, { nodeId: "a", runId })
      writeNode(root, { nodeId: "b", runId, inputs: [{ nodeId: "a", sha: sA }] })
      const r = auditRun(root, { ledger: { status: "unobserved", reason: "no ledger", path: "" } })
      expect(r.findings.some((f) => f.code === "handoff_shape_self_reported" && f.severity === "info")).toBe(true)
    }
  })

  test("join 求值方向：上游 U 自身可消费终结 + U 作为消费方对其前序一致性；候选下游未生成不判其判据", () => {
    // 下游 n2 目录不存在时，checkJoin(["n1"]) 不因 n2 判据产 finding
    {
      const { runId, root } = mkRun()
      writeNode(root, { nodeId: "n1", runId })
      const r = checkJoin(root, ["n1"], { ledger: ledgerFor(root) })
      expect(r.gate).toBe("clear")
      expect(codesOf(r).every((c) => !c.includes("@n2"))).toBe(true)
    }
    // U 作为消费方对其声明前序的交接不一致（b 的 decision_not_carried）在 join(["b"]) 仍被评估（不被 node 过滤丢掉）
    {
      const { runId, root } = mkRun()
      const sA = writeNode(root, { nodeId: "a", runId })
      writeNode(root, { nodeId: "b", runId, inputs: [{ nodeId: "a", sha: sA }], omitCarried: true })
      expect(codesOf(checkJoin(root, ["b"], { ledger: ledgerFor(root) }))).toContain("decision_not_carried@b")
    }
  })
})


// ── C 修订 oracle 复审补齐：AC-4 / AC-3 / AC-7 / AC-1 缺口 ───────────────────

describe("C 修订复审补齐（AC-4 丢边反例 / AC-7 Brief / AC-3 等价域 / AC-1 缺口）", () => {
  test("AC-4 按 selected.has(f.node) 会丢的边判据：a 缺 ledger 行 / a.completed_at 非法 ⇒ join([b]) 仍 blocking", () => {
    // a 无 ledger 行（ledger_association_missing@a 挂在 a 上）—— b 自身全合规
    {
      const { runId, root } = mkRun()
      const sA = writeNode(root, { nodeId: "a", runId })
      writeNode(root, { nodeId: "b", runId, inputs: [{ nodeId: "a", sha: sA }] })
      // 只删 a 的 ledger 行（保留 b 行）
      const rows = (LEDGERS.get(root) ?? []).filter((r) => r.dispatch_id !== "d-a")
      LEDGERS.set(root, rows)
      const r = checkJoin(root, ["b"], { ledger: ledgerFor(root) })
      expect(codesOf(r)).toContain("ledger_association_missing@a")
      expect(r.gate).toBe("blocking")
    }
    // a 的 ledger completed_at 非法（timestamp_invalid@a）
    {
      const { runId, root } = mkRun()
      const sA = writeNode(root, { nodeId: "a", runId, ledgerExtra: { completed_at: "bad" } })
      writeNode(root, { nodeId: "b", runId, inputs: [{ nodeId: "a", sha: sA }] })
      const r = checkJoin(root, ["b"], { ledger: ledgerFor(root) })
      expect(codesOf(r)).toContain("timestamp_invalid@a")
      expect(r.gate).toBe("blocking")
    }
  })

  test("AC-4 无关分支的 run 级 finding（dep_cycle / 旧代际）不阻断合法上游 join", () => {
    const { runId, root } = mkRun("run-cycle")
    // 合法上游 n1 + 无关分支 x<->y 成环
    writeNode(root, { nodeId: "n1", runId })
    const sx = writeNode(root, { nodeId: "x", runId })
    // y 引用 x，再改 x 引用 y 制造环
    writeNode(root, { nodeId: "y", runId, inputs: [{ nodeId: "x", sha: sx }] })
    const sy = sha(resultText({ nodeId: "y", runId, inputs: [{ nodeId: "x", sha: sx }] }))
    writeNode(root, { nodeId: "x", runId, inputs: [{ nodeId: "y", sha: sy }] })
    const ledger = ledgerFor(root)
    const audit = auditRun(root, { ledger })
    expect(codesOf(audit)).toContain("dep_cycle")
    expect(audit.gate).toBe("blocking")
    expect(checkJoin(root, ["n1"], { ledger }).gate).toBe("clear")
  })

  test("AC-7 Brief 兼容：合法 B-2 产物（双份协议 + 块内指针）0 假红；块外裸 manifest.md 真红；预算相容", () => {
    // 基础 goal 自然提及 manifest.md（不得误入指针扫描域）
    const brief = composeNodeBrief(
      {
        task: "实现节点 B 的功能说明，含足够长度以模拟真实任务文本",
        goal: "维护 manifest.md 生成逻辑并完成目标 B",
        acceptance: "所有验收判据通过",
      },
      "n2",
      "/tmp/run-x",
      [{ nodeId: "n1", resultSha256: "a".repeat(64) }],
    )
    // 完整简报副本 = task + goal + acceptance（含两份协议）
    const fullCopy = `${brief.task}\n\n${brief.goal}\n\n${brief.acceptance}\n`
    expect(fullCopy).toContain("[handoff-pointers:begin]")

    // 正例：把 fullCopy 作为 brief-received.md，n1 合法产物 + n2 合法产物
    {
      const { runId, root } = mkRun("run-brief-ok")
      const n1Spec: NodeSpec = { nodeId: "n1", runId, decisionText: "决策甲" }
      const sA = writeNode(root, n1Spec)
      const n2: NodeSpec = { nodeId: "n2", runId, inputs: [{ nodeId: "n1", sha: sA }] }
      writeNode(root, n2)
      // 用真实协议产物覆盖 n2 的简报副本
      writeFileSync(path.join(root, "n2", "brief-received.md"), fullCopy)
      // n1 的 sha 需与 brief 中 token 一致：用同 sha 重写
      const b2 = composeNodeBrief(
        { task: "实现节点 B", goal: "维护 manifest.md 并完成 B", acceptance: "通过" },
        "n2",
        root,
        [{ nodeId: "n1", resultSha256: sA }],
      )
      writeFileSync(
        path.join(root, "n2", "brief-received.md"),
        `${b2.task}\n\n${b2.goal}\n\n${b2.acceptance}\n`,
      )
      const r = auditRun(root, { ledger: ledgerFor(root) })
      expect(codesOf(r)).not.toContain("input_ref_pointer_mismatch@n2")
      expect(codesOf(r)).not.toContain("handoff_brief_too_large@n2")
      expect(r.gate).toBe("clear")
    }
    // 负例：指针块内注入多余裸 manifest.md 指针 ⇒ 真红；缺块标记（无固定块）⇒ 真红
    {
      const { runId, root } = mkRun("run-brief-bad")
      const sA = writeNode(root, { nodeId: "n1", runId, decisionText: "决策甲" })
      writeNode(root, { nodeId: "n2", runId, inputs: [{ nodeId: "n1", sha: sA }] })
      const brief2 = composeNodeBrief(
        { task: "实现节点 B", goal: "完成 B", acceptance: "通过" },
        "n2",
        root,
        [{ nodeId: "n1", resultSha256: sA }],
      )
      const injected = `${brief2.task}\n\n${brief2.goal.replace(
        "[handoff-pointers:end]",
        "- extra/manifest.md :: result_sha256=" + "b".repeat(64) + "\n[handoff-pointers:end]",
      )}\n\n${brief2.acceptance}\n`
      writeFileSync(path.join(root, "n2", "brief-received.md"), injected)
      const r = auditRun(root, { ledger: ledgerFor(root) })
      expect(codesOf(r)).toContain("input_ref_pointer_mismatch@n2")
      expect(r.gate).toBe("blocking")
      // 缺块标记（裸 manifest.md 文本但无固定块）⇒ 指针集合为空 ⇒ 真红
      writeFileSync(
        path.join(root, "n2", "brief-received.md"),
        `${brief2.task}\n\n裸指针：- n1/manifest.md\n\n${brief2.acceptance}\n`,
      )
      const r2 = auditRun(root, { ledger: ledgerFor(root) })
      expect(codesOf(r2)).toContain("input_ref_pointer_mismatch@n2")
      expect(r2.gate).toBe("blocking")
    }
    // 预算相容：8 上游指针块 + 双份协议 + 合理字段 ≤ DEFAULT_PIPELINE_MAX_BRIEF_BYTES
    {
      const ups = Array.from({ length: 8 }, (_, i) => ({ nodeId: `n${i + 1}`, resultSha256: (i % 9).toString().repeat(64) }))
      const b8 = composeNodeBrief(
        { task: "T".repeat(2000), goal: "G".repeat(2000), acceptance: "A".repeat(2000) },
        "n9",
        "/tmp/run-x",
        ups,
      )
      const bytes = Buffer.byteLength(`${b8.task}\n\n${b8.goal}\n\n${b8.acceptance}\n`, "utf8")
      expect(bytes).toBeLessThanOrEqual(DEFAULT_PIPELINE_MAX_BRIEF_BYTES)
      // 上界公式：2*protocol + 8*ptrLine + task+goal+acceptance
      const proto2 = 2 * Buffer.byteLength(PIPELINE_NODE_PROTOCOL, "utf8")
      expect(DEFAULT_PIPELINE_MAX_BRIEF_BYTES).toBeGreaterThanOrEqual(
        proto2 + 8 * 90 + 2000 + 2000 + 2000,
      )
      // checkTrial 默认门未被放宽
      expect(DEFAULT_MAX_BRIEF_BYTES).toBe(4000)
    }
  })

  test("AC-3 等价域：auditRun vs checkTrial 阻断码集合一致（info 单列 + 豁免表）", () => {
    const spec: NodeSpec = { nodeId: "n1", runId: "run-eq" }
    const mkEq = (decisionsCarried: boolean) => {
      const { runId, root } = mkRun("run-eq")
      const sA = writeNode(root, { nodeId: "n1", runId })
      const sB = writeNode(root, {
        nodeId: "n2",
        runId,
        inputs: [{ nodeId: "n1", sha: sA }],
        ...(decisionsCarried ? {} : { omitCarried: true }),
      })
      const ledger = ledgerFor(root)
      const ledgerText = (LEDGERS.get(root) ?? []).map((r) => JSON.stringify(r)).join("\n") + "\n"
      const core = auditRun(root, { ledger, maxBriefBytes: DEFAULT_PIPELINE_MAX_BRIEF_BYTES })
      const ct = checkTrial(root, { ledgerText, maxBriefBytes: DEFAULT_PIPELINE_MAX_BRIEF_BYTES })
      const coreBlocking = new Set(
        core.findings.filter((f) => f.severity === "current blocking" && f.code !== "run_root_non_node_dir").map((f) => f.code),
      )
      const ctBlocking = new Set(ct.violations.filter((v) => v.severity === "blocking").map((v) => v.code))
      const coreInfo = new Set(core.findings.filter((f) => f.severity === "info").map((f) => f.code))
      const ctInfo = new Set(ct.violations.filter((v) => v.severity === "info").map((v) => v.code))
      return { coreBlocking, ctBlocking, coreInfo, ctInfo, sB }
    }
    {
      const e = mkEq(true)
      expect([...e.coreBlocking].sort()).toEqual([...e.ctBlocking].sort())
      expect(e.coreBlocking.size).toBe(0)
      expect([...e.coreInfo].sort()).toEqual([...e.ctInfo].sort())
    }
    {
      const e = mkEq(false)
      expect(e.coreBlocking.has("decision_not_carried")).toBe(true)
      expect([...e.coreBlocking].sort()).toEqual([...e.ctBlocking].sort())
    }
  })

  test("AC-1 缺口：node_id 缺失判不一致 / n1x 不误判 n1 / 链尾 manifest_missing（core 严于 checkTrial）", () => {
    // node_id 缺失（RESULT §1 不写 node_id 行）
    {
      const { runId, root } = mkRun("run-noid")
      const dir = path.join(root, "n1")
      mkdirSync(dir, { recursive: true })
      const noId = resultText({ nodeId: "n1", runId }).replace("- node_id: n1\n", "- node_id: \n")
      writeFileSync(path.join(dir, "RESULT.md"), noId)
      writeFileSync(path.join(dir, "manifest.md"), `- node_id: n1\n- run_id: ${runId}\n- result_path: RESULT.md\n- version: v1\n- dispatch_id: d-n1\n- result_sha256: ${sha(noId)}\n- decision_ids: D1\n`)
      const r = auditRun(root, { ledger: { status: "unobserved", reason: "x", path: "" } })
      expect(codesOf(r)).toContain("result_node_id_mismatch@n1")
    }
    // n1x 不误判 n1（plan 声明 n1，n1x 为未声明目录 ⇒ run_root_non_node_dir，不是 n1 的产物）
    {
      const { runId, root } = mkRun("run-n1x")
      writeNode(root, { nodeId: "n1", runId })
      writeNode(root, { nodeId: "n1x", runId })
      const r = auditRun(root, { ledger: ledgerFor(root), planNodeIds: ["n1"] })
      expect(codesOf(r)).toContain("run_root_non_node_dir")
      // n1x 内容不得被当作 n1 的判据
      expect(codesOf(r).some((c) => c.endsWith("@n1x"))).toBe(false)
    }
    // 链尾节点缺 manifest：core 报 manifest_missing（checkTrial 不报）
    {
      const { runId, root } = mkRun("run-tail")
      writeNode(root, { nodeId: "n1", runId, omitManifest: true })
      const r = auditRun(root, { ledger: ledgerFor(root) })
      expect(codesOf(r)).toContain("manifest_missing@n1")
      const ct = checkTrial(root, { ledgerText: (LEDGERS.get(root) ?? []).map((x) => JSON.stringify(x)).join("\n") + "\n" })
      expect(ct.violations.some((v) => v.code === "manifest_missing")).toBe(false)
    }
  })

  test("projectRun：RESULT 不可读（artifact_unreadable）⇒ consumable=null（不得报 true）", () => {
    const { runId, root } = mkRun("run-unreadable")
    writeNode(root, { nodeId: "n1", runId })
    chmodSync(path.join(root, "n1", "RESULT.md"), 0o000)
    try {
      const p = projectRun(root, { ledger: ledgerFor(root) })
      expect(p.nodes.find((n) => n.id === "n1")!.consumable).toBeNull()
    } finally {
      chmodSync(path.join(root, "n1", "RESULT.md"), 0o644)
    }
  })

  test("共享谓词：ledgerConsumabilityProblems / evaluateTrialPredicates 直接可测（防漂移）", () => {
    expect(ledgerConsumabilityProblems({ settled: true, outcome: "succeeded" })).toEqual([])
    expect(ledgerConsumabilityProblems({ settled: false, outcome: "succeeded" }).length).toBe(1)
    expect(ledgerConsumabilityProblems({ settled: true, outcome: "succeeded", out_of_scope_files: ["x"] })).toEqual(["out_of_scope_files 非空"])
    expect(ledgerConsumabilityProblems({ settled: true, outcome: "succeeded", out_of_scope_files: "x" })).toEqual(["out_of_scope_files 非空"])
    const r = evaluateTrialPredicates([], { trialDir: TMP })
    expect(r.violations).toEqual([])
  })
})
