#!/usr/bin/env bun
/**
 * build 侧 CLI —— 与 `lib/pipeline-orchestration-check.ts` 的 checker core **共用同一 core**
 * （等价性测试见 tests/pipeline-orchestration.test.ts）。
 *
 * 用法:
 *   bun scripts/pipeline-orchestration-check.ts <join|audit|project> --run-root <path>
 *       [--upstream <id,id>] [--work-root <dir>] [--json]
 *
 * ⚠ **不接受 `--ledger`**：ledger 由 canonical 归一的 `stateRoot` 推导
 *   （`<stateRoot>/.rddf/state/ledger.jsonl`），不接受调用方任意路径。
 *
 * 退出码: 0 clear / 1 current blocking / 3 unobserved（gate 恒 blocking）/ 2 用法错
 */
import path from "node:path"

import {
  auditRun,
  checkJoin,
  projectRun,
  readLedgerForStateRoot,
  resolvePipelineStateRoot,
  type GateReport,
} from "../lib/pipeline-orchestration-check.ts"

function usage(): number {
  process.stderr.write(
    "用法: bun scripts/pipeline-orchestration-check.ts <join|audit|project> --run-root <path> " +
      "[--upstream id,id] [--work-root <dir>] [--json]\n",
  )
  return 2
}

function exitCodeFor(report: GateReport): number {
  if (report.blocking > 0) return 1
  if (report.unobserved > 0) return 3
  return 0
}

function main(argv: string[]): number {
  const args = argv.slice(2)
  if (args.length === 0) return usage()
  const mode = args[0]
  if (mode !== "join" && mode !== "audit" && mode !== "project") return usage()

  let runRoot = ""
  let workRoot = process.cwd()
  let upstream: string[] = []
  let json = false

  for (let i = 1; i < args.length; i++) {
    const a = args[i]
    if (a === "--json") json = true
    else if (a === "--run-root") runRoot = args[++i] ?? ""
    else if (a === "--work-root") workRoot = args[++i] ?? workRoot
    else if (a === "--upstream") {
      const v = args[++i] ?? ""
      upstream = v
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
    } else if (a === "--ledger") {
      process.stderr.write("拒绝 --ledger：ledger 由 canonical 归一的 stateRoot 推导，不接受任意路径\n")
      return 2
    } else {
      process.stderr.write(`未知参数: ${a}\n`)
      return 2
    }
  }
  if (!runRoot) {
    process.stderr.write("缺少 --run-root\n")
    return usage()
  }
  if (mode === "join" && upstream.length === 0 && args.indexOf("--upstream") < 0) {
    // join 预检需要拟消费上游集（允许显式空集 = 首节点）
    process.stderr.write("join 需要 --upstream（可为空串表示首节点）\n")
    return 2
  }

  const sr = resolvePipelineStateRoot(path.resolve(workRoot))
  const ledger =
    "error" in sr
      ? { status: "unobserved" as const, reason: sr.error, path: "" }
      : readLedgerForStateRoot(sr.stateRoot)

  if (mode === "project") {
    const p = projectRun(runRoot, { ledger })
    process.stdout.write(JSON.stringify(p, null, 2) + "\n")
    return ledger.status === "unobserved" ? 3 : 0
  }

  const report = mode === "join" ? checkJoin(runRoot, upstream, { ledger }) : auditRun(runRoot, { ledger })
  if (json) {
    process.stdout.write(JSON.stringify({ mode, run_root: runRoot, ...report }, null, 2) + "\n")
  } else {
    process.stdout.write(
      `gate=${report.gate} blocking=${report.blocking} audit=${report.audit} unobserved=${report.unobserved}\n`,
    )
    for (const f of report.findings) {
      process.stdout.write(`[${f.severity}] ${f.code}${f.node ? ` (${f.node})` : ""}: ${f.detail}\n`)
    }
  }
  return exitCodeFor(report)
}

if (import.meta.main) {
  process.exit(main(process.argv))
}
