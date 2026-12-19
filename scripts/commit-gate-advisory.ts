#!/usr/bin/env bun
/**
 * commit-gate-advisory —— 外部提交可观测性的后台 worker（advisory，永不阻断；ADR SU 2026-12-19）。
 *
 * 由 `.githooks/post-commit` 以 nohup 后台调用（后台单飞：`<info>/commit-gate-advisory.lock`）。
 * 流程：声明仓检查 → 按 worktree 键控的 pending 标记 → 抢单飞锁（抢不到即退出、pending 留给持锁者）
 *       → `drainPendingWorktrees`（等 grace + 排空 + 清 pending）。
 * 恒 exit 0（advisory 不得影响 git commit 退出码）。
 */
import { closeSync, openSync, unlinkSync } from "node:fs"
import path from "node:path"

import {
  ADVISORY_RETRIGGER_MAX,
  advisoryInfoDir,
  drainPendingWorktrees,
  isDeclaredRepo,
  markPending,
  resolveWorkRoot,
} from "../lib/commit-gate-advisory.ts"

const argv = process.argv.slice(2)
let workRootArg: string | undefined
let retrigger = 0
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--work-root") workRootArg = argv[i + 1]
  else if (argv[i] === "--retrigger") retrigger = Number(argv[i + 1]) || 0
}

const wroot = resolveWorkRoot(workRootArg ?? process.cwd())
if (!wroot) process.exit(0)
if (!isDeclaredRepo(wroot)) process.exit(0)

markPending(wroot)
if (argv.includes("--mark-pending")) process.exit(0)

const info = advisoryInfoDir(wroot)
if (!info) process.exit(0)

const lockFile = path.join(info, "commit-gate-advisory.lock")
let fd: number
try {
  fd = openSync(lockFile, "wx")
} catch {
  // 单飞：另一个 worker 在跑 ⇒ 退出（pending 已被持锁者排空循环看到）
  process.exit(0)
}
try {
  const { remaining } = drainPendingWorktrees({ workRoot: wroot })
  // 撞单轮上限仍判不完 ⇒ 保留 pending + 有上限的延迟自触发（退避 = grace）
  if (remaining.includes(wroot) && retrigger < ADVISORY_RETRIGGER_MAX) {
    try {
      const child = Bun.spawn(
        [process.execPath, import.meta.path, "--work-root", wroot, "--retrigger", String(retrigger + 1)],
        { stdin: "ignore", stdout: "ignore", stderr: "ignore", env: process.env },
      )
      child.unref()
    } catch {
      /* advisory：自触发失败静默（pending 保留，下次提交补拉） */
    }
  }
} catch {
  // advisory：任何失败静默
} finally {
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
process.exit(0)
