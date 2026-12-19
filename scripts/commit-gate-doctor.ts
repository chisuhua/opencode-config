/**
 * commit-gate-doctor —— **门禁在场性体检**（ADR D9② 的机械化入口）
 *
 * ## 用途
 *
 * `lib/commit-gate.ts` 的单测只覆盖**判定逻辑**，覆盖不到「插件有没有真的加载上」。
 * 2026-11-20 实测的故障形态是：宿主进程模块缓存固化 ⇒ 插件 `SyntaxError` 加载失败
 * ⇒ **门禁静默消失**（commit 照常通过、验证命令也没人跑），而 206 个单测全绿。
 *
 * 本脚本回答唯一的问题：**此刻门禁在不在场？**
 *
 * ## 用法
 *
 *   bun scripts/commit-gate-doctor.ts            # 人读
 *   bun scripts/commit-gate-doctor.ts --json     # 机读
 *
 * ## 退出码
 *
 *   0 = pass（门禁在场且 active）
 *   1 = fail（插件缺失 / 状态非 active ⇒ 门禁不存在）
 *   2 = skip（连不上运行中的宿主 ⇒ 判定不可得；**不等于健康**）
 *
 * ## 修法提示（fail 时打印）
 *
 *   宿主进程里的模块缓存在 `lib/*.ts` / `plugins/*.ts` 改动后不会失效 ⇒ 必须重启宿主：
 *   `opencode service restart`（然后重跑本脚本确认）。
 *   ⚠ 含**内容不变**的 `cp` / `touch` 还原（也会改 mtime ⇒ 触发宿主重载）；
 *   ⚠ **变异测试**（故意写坏代码）不要放在宿主正在加载的插件依赖路径上 —— 会被缓存成坏实例。
 */
import { execFileSync, spawnSync } from "node:child_process"
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readSync,
  rmSync,
  statSync,
  unlinkSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import { fetchPluginList, evaluateLiveness, type LivenessResult } from "../lib/commit-gate-doctor.ts"
import { noticeLedgerPath } from "../lib/commit-gate.ts"
import {
  advisoryInfoDir,
  appendAdvisoryRecord,
  mapAnchorsExitCode,
  mapModelCatalogExitCode,
  readAdvisoryRecords,
  resolveWorkRoot,
} from "../lib/commit-gate-advisory.ts"

const args = process.argv.slice(2)
const asJson = args.includes("--json")
const timeoutArg = args.find((a) => a.startsWith("--timeout="))
const timeoutMs = timeoutArg ? Number(timeoutArg.split("=")[1]) : undefined
const headSubsetMode = args.includes("--head-subset")
const readNoticesMode = args.includes("--read-notices")
const summaryMode = args.includes("--print-notices-summary")
let workRootArg: string | undefined
let shaArg: string | undefined
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--work-root") workRootArg = args[i + 1]
  else if (args[i]?.startsWith("--work-root=")) workRootArg = args[i]!.slice("--work-root=".length)
  else if (args[i] === "--sha") shaArg = args[i + 1]
  else if (args[i]?.startsWith("--sha=")) shaArg = args[i]!.slice("--sha=".length)
}

function render(r: LivenessResult): string {
  const head = r.status === "pass" ? "PASS" : r.status === "fail" ? "FAIL" : "SKIP"
  const lines = [`${head}: ${r.reason}`]
  if (r.detail) lines.push(`  细节: ${r.detail}`)
  if (r.status === "fail") {
    lines.push("  修法: opencode service restart（宿主进程里的模块缓存不会随 lib/*.ts 改动失效）")
    lines.push("        然后重跑本脚本确认 PASS")
  }
  return lines.join("\n")
}

/** 读账本尾部（不整份 JSON.parse）：最新一条 + 总行数。账本不存在 ⇒ 不创建、返回 null。 */
function tailSummary(ledger: string): { count: number; latest: string | null } | null {
  if (!existsSync(ledger)) return null
  let size = 0
  try {
    size = statSync(ledger).size
  } catch {
    return null
  }
  const TAIL = 4096
  const start = Math.max(0, size - TAIL)
  let latest: string | null = null
  try {
    const fd = openSync(ledger, "r")
    try {
      const buf = Buffer.alloc(size - start)
      readSync(fd, buf, 0, buf.length, start)
      const lines = buf.toString("utf8").split("\n").map((l) => l.trim()).filter(Boolean)
      latest = lines.length > 0 ? lines[lines.length - 1]! : null
    } finally {
      closeSync(fd)
    }
  } catch {
    return null
  }
  let count = 0
  try {
    const fd = openSync(ledger, "r")
    try {
      const chunk = Buffer.alloc(65536)
      let pos = 0
      for (;;) {
        const n = readSync(fd, chunk, 0, chunk.length, pos)
        if (n <= 0) break
        for (let i = 0; i < n; i++) if (chunk[i] === 10) count++
        pos += n
      }
      // 末行无换行符时补计一条
      if (size > 0) {
        const last = Buffer.alloc(1)
        readSync(fd, last, 0, 1, size - 1)
        if (last[0] !== 10) count++
      }
    } finally {
      closeSync(fd)
    }
  } catch {
    /* ignore */
  }
  return { count, latest }
}

function runHeadSubset(root: string, shaFromArg?: string): void {
  // detached HEAD ⇒ 静默跳过（零留痕）
  try {
    execFileSync("git", ["symbolic-ref", "-q", "HEAD"], { cwd: root, stdio: ["ignore", "ignore", "ignore"] })
  } catch {
    return
  }
  // 后台判**提交时捕获的 sha**（`--sha`）；未提供时退回当前 HEAD（手动用法）
  let sha = shaFromArg?.trim() ?? ""
  if (!/^[0-9a-f]{40}$/.test(sha)) {
    try {
      sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()
    } catch {
      return // unborn / 非 git ⇒ 静默跳过
    }
  }
  if (!sha) return
  // 单飞：重叠触发不堆后台检查（拿不到锁 ⇒ 静默退出）
  const info = advisoryInfoDir(root)
  if (!info) return
  const lockFile = path.join(info, "commit-gate-head-subset.lock")
  let fd: number
  try {
    mkdirSync(info, { recursive: true })
    fd = openSync(lockFile, "wx")
  } catch {
    return
  }
  const tmp = mkdtempSync(path.join(tmpdir(), "cg-head-subset-"))
  try {
    const tar = execFileSync("git", ["archive", "--format=tar", sha], { cwd: root, maxBuffer: 256 * 1024 * 1024 })
    execFileSync("tar", ["-x", "-C", tmp], { input: tar })
    const env: Record<string, string | undefined> = { ...process.env }
    for (const k of [
      "GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR",
      "MODEL_FALLBACK_CONF", "OPENCODE_CONF", "MODEL_CATALOG_VERIFIED",
    ]) {
      delete env[k]
    }
    const checks: Array<[string, string, string[], (c: number) => "green" | "red" | "undetermined"]> = [
      ["model-catalog", "bun", ["scripts/model-catalog-check.ts", "--mode", "verified"], mapModelCatalogExitCode],
      ["anchors", "bash", ["scripts/check-upstream-anchors.sh", "--require-src"], mapAnchorsExitCode],
    ]
    for (const [name, cmd, cmdArgs, mapper] of checks) {
      const scriptRel = cmdArgs[0]!
      if (!existsSync(path.join(tmp, scriptRel))) {
        appendHeadSubset(root, sha, name, "undetermined", -1)
        continue
      }
      const r = spawnSync(cmd, cmdArgs, { cwd: tmp, env, encoding: "utf8", timeout: 180000 })
      const code = typeof r.status === "number" ? r.status : -1
      const status = mapper(code)
      if (status === "green") continue
      appendHeadSubset(root, sha, name, status, code)
    }
  } catch {
    // advisory：任何失败静默
  } finally {
    try {
      rmSync(tmp, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
    try {
      closeSync(fd)
    } catch {
      /* ignore */
    }
    try {
      unlinkSync(lockFile)
    } catch {
      /* ignore */
    }
  }
}

function appendHeadSubset(
  root: string,
  sha: string,
  check: string,
  status: "red" | "undetermined",
  code: number,
): void {
  const kind = status === "red" ? "head-subset-red" : "head-subset-undetermined"
  const existing = readAdvisoryRecords(root)
  if (existing.some((r) => r.kind === kind && r.sha === sha && r.check === check)) return
  appendAdvisoryRecord(root, {
    kind,
    sha,
    at: Date.now(),
    worktree: root,
    check,
    exit: code,
    reason: `HEAD 离线子集${status === "red" ? "红" : "不可判定"}: ${check}`,
  })
}

const root = resolveWorkRoot(workRootArg ?? process.cwd())

if (headSubsetMode || readNoticesMode || summaryMode) {
  if (root) {
    if (summaryMode) {
      const ledger = noticeLedgerPath(root)
      const sum = ledger ? tailSummary(ledger) : null
      if (sum) {
        if (asJson) process.stdout.write(JSON.stringify(sum) + "\n")
        else process.stdout.write(`commit-gate-notices: ${sum.count} 条（最新: ${sum.latest ?? "—"}）\n`)
      }
    } else if (readNoticesMode) {
      const records = readAdvisoryRecords(root)
      const out = { count: records.length, latest: records.length > 0 ? records[records.length - 1] : null }
      if (asJson) process.stdout.write(JSON.stringify(out, null, 2) + "\n")
      else process.stdout.write(`commit-gate-notices: ${out.count} 条\n${out.latest ? JSON.stringify(out.latest) + "\n" : ""}`)
    } else {
      runHeadSubset(root, shaArg)
    }
  }
  process.exit(0)
}

const { reachable, entries, error } = await fetchPluginList(timeoutMs ? { timeoutMs } : {})
const result = evaluateLiveness(entries, { reachable, error })

if (asJson) {
  process.stdout.write(JSON.stringify(result, null, 2) + "\n")
} else {
  process.stdout.write(render(result) + "\n")
}

process.exit(result.status === "pass" ? 0 : result.status === "fail" ? 1 : 2)
