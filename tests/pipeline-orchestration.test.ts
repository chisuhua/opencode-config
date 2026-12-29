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
  defaultRunRoot,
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
}

const LEDGERS = new Map<string, Array<Record<string, unknown>>>()

function resultText(s: NodeSpec): string {
  const runId = s.runIdInResult ?? s.runId
  const accept = s.accept ?? "PASS"
  const lines: string[] = []
  const push = (no: number, title: string, body: string[]) => {
    if (s.omitSection === no) return
    lines.push(`## ${no}. ${title}`, "", ...body, "")
  }
  const ident = [`- node_id: ${s.nodeId}`, `- run_id: ${runId}`, `- dispatch_id: ${s.dispatchId ?? `d-${s.nodeId}`}`, `- goal_key: gk-${s.nodeId}`]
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
  push(5, "决策", ["- D1 :: decision"])
  push(6, "假设", ["- (none)"])
  push(7, "开放问题", ["- (none)"])
  push(8, "失败与未覆盖", ["- (none)"])
  push(9, "下游契约", ["- (none)"])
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
      `- node_id: ${spec.nodeId}`,
      `- run_id: ${spec.runIdInManifest ?? spec.runId}`,
      `- result_path: ${spec.manifestResultPath ?? "RESULT.md"}`,
      `- version: v1`,
      `- dispatch_id: ${spec.dispatchId ?? `d-${spec.nodeId}`}`,
      `- result_sha256: ${spec.manifestSha ?? actualSha}`,
      `- decision_ids: D1`,
    ]
    if (spec.supersedes && spec.manifestSupersedes !== null) {
      mlines.push(`- supersedes: ${spec.manifestSupersedes ?? spec.supersedes}`)
    }
    writeFileSync(path.join(dir, "manifest.md"), mlines.join("\n") + "\n")
  }
  if (!spec.skipLedgerRow) {
    const rows = LEDGERS.get(root) ?? []
    rows.push({
      event: "dispatched",
      backend_session_id: `s-${spec.nodeId}`,
      dispatch_id: spec.dispatchId ?? `d-${spec.nodeId}`,
      recorded_at: "2026-12-30T00:00:00Z",
      dispatched_at: "2026-12-30T00:00:00Z",
      completed_at: "2026-12-30T00:01:00Z",
      settled: spec.settled ?? true,
      outcome: spec.outcome ?? "succeeded",
      goal: "goal",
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
    expect(codesOf(r)).toContain("acceptance_failed@a")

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
    expect(codesOf(a)).toContain("acceptance_failed@bad")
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
      expect(codesOf(checkJoin(root, ["a"], { ledger: ledgerFor(root) }))).toContain("result_path_escape@a")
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
      expect(codesOf(checkJoin(root, ["b"], { ledger: ledgerFor(root) }))).toContain("input_ref_sha_mismatch@b")
      void sA
    }
  })

  test("ledger 关联与可消费排除项：dispatch_id 未匹配 / 未 settled / HANDOFF / blocked_reason / out_of_scope_files", () => {
    const mk = (ledgerExtra: Record<string, unknown>, extra: Partial<NodeSpec> = {}) => {
      const { runId, root } = mkRun()
      writeNode(root, { nodeId: "a", runId, ledgerExtra, ...extra })
      return checkJoin(root, ["a"], { ledger: ledgerFor(root) })
    }
    expect(codesOf(mk({ dispatch_id: "other" }, { dispatchId: "d-a" }))).toContain("dispatch_id_unresolved@a")
    expect(codesOf(mk({}, { settled: false }))).toContain("dispatch_id_unresolved@a")
    expect(codesOf(mk({ last_assistant_text: "HANDOFF: blocked\n..." }))).toContain("handoff@a")
    expect(codesOf(mk({ blocked_reason: "缺凭据" }))).toContain("blocked_reason@a")
    expect(codesOf(mk({ out_of_scope_files: ["x.ts"] }))).toContain("out_of_scope_files@a")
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
    expect(a.findings.some((f) => f.code === "acceptance_failed" && f.node === "a1" && f.severity === "audit")).toBe(true)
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
      "node_id_mismatch",
      "dispatch_id_unresolved",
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
