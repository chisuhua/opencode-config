/**
 * commit-gate 外部提交可观测性（ADR SU 2026-12-19 / V27–V30）—— 单元 + 夹具仓测试。
 */
import { describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import { appendObservation, readObservedShas } from "../lib/delegate-commit-attribution.ts"
import { noticeLedgerPath } from "../lib/commit-gate.ts"
import {
  ADVISORY_GRACE_MS,
  formatAdvisoryRecord,
  parseAdvisoryLedgerLine,
  mapModelCatalogExitCode,
  mapAnchorsExitCode,
  isCommitCreatingReflogEntry,
  ledgerRecords,
  runAdvisoryCycle,
  markPending,
  readPending,
  clearPendingIfUnchanged,
  drainPendingWorktrees,
  pendingFilePath,
  isDeclaredRepo,
} from "../lib/commit-gate-advisory.ts"

describe("Task 1: 共享谓词 + 轻量观测读取", () => {
  test("isCommitCreatingReflogEntry 区分产生提交 vs 纯移动条目", () => {
    expect(isCommitCreatingReflogEntry("commit: x")).toBe(true)
    expect(isCommitCreatingReflogEntry("commit (initial): x")).toBe(true)
    expect(isCommitCreatingReflogEntry("rebase (pick): x")).toBe(true)
    expect(isCommitCreatingReflogEntry("rebase (start): checkout abc")).toBe(false)
    expect(isCommitCreatingReflogEntry("rebase (finish): returning to refs/heads/main")).toBe(false)
    expect(isCommitCreatingReflogEntry("checkout: moving from a to b")).toBe(false)
    expect(isCommitCreatingReflogEntry("merge x: Fast-forward")).toBe(false)
  }, 30_000)

  test("readObservedShas 返回全部 sha 且不要求 git 目录", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "advisory-obs-"))
    const prev = process.env.RDDF_COMMIT_OBSERVATIONS_DIR
    process.env.RDDF_COMMIT_OBSERVATIONS_DIR = dir
    try {
      const workRoot = path.join(dir, "repo-not-git")
      appendObservation({ workRoot, sessionID: "s1", sha: "a".repeat(40), paths: ["x"], at: 1 })
      appendObservation({ workRoot, sessionID: "s2", sha: "b".repeat(40), paths: ["y"], at: 2 })
      const shas = readObservedShas(workRoot)
      expect(shas.has("a".repeat(40))).toBe(true)
      expect(shas.has("b".repeat(40))).toBe(true)
    } finally {
      if (prev === undefined) delete process.env.RDDF_COMMIT_OBSERVATIONS_DIR
      else process.env.RDDF_COMMIT_OBSERVATIONS_DIR = prev
      rmSync(dir, { recursive: true, force: true })
    }
  }, 30_000)
})

describe("Task 2: 账本记录 + 退出码映射（纯逻辑）", () => {
  test("账本记录 round-trip；旧自由文本行 / 坏行被忽略", () => {
    const rec = {
      kind: "unobserved-commit",
      sha: "a".repeat(40),
      at: 1700000000000,
      worktree: "/repo",
      reason: "未观测提交（疑似绕过）",
    } as const
    const line = formatAdvisoryRecord(rec as any)
    expect(line.includes("\n")).toBe(false)
    expect(parseAdvisoryLedgerLine(line)).toEqual(rec as any)
    expect(parseAdvisoryLedgerLine("未声明 ⇒ 三判据不设门禁")).toBeNull()
    expect(parseAdvisoryLedgerLine("{bad json")).toBeNull()
  }, 30_000)

  test("常量与退出码映射（不可判定 ≠ 绿）", () => {
    expect(ADVISORY_GRACE_MS).toBeGreaterThan(2000)
    expect(mapModelCatalogExitCode(0)).toBe("green")
    expect(mapModelCatalogExitCode(1)).toBe("red")
    expect(mapModelCatalogExitCode(2)).toBe("red")
    expect(mapModelCatalogExitCode(3)).toBe("undetermined")
    expect(mapModelCatalogExitCode(127)).toBe("undetermined")
    expect(mapAnchorsExitCode(0)).toBe("green")
    expect(mapAnchorsExitCode(2)).toBe("red")
    expect(mapAnchorsExitCode(3)).toBe("undetermined")
    expect(mapAnchorsExitCode(1)).toBe("undetermined")
  }, 30_000)
})

describe("Task 3: 检测周期（夹具仓）", () => {
  function initRepo(): { repo: string; cleanup: () => void } {
    const repo = mkdtempSync(path.join(tmpdir(), "advisory-repo-"))
    const run = (args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "ignore" })
    run(["init", "-q"])
    run(["config", "user.email", "t@t"])
    run(["config", "user.name", "t"])
    mkdirSync(path.join(repo, ".rddf"), { recursive: true })
    writeFileSync(path.join(repo, ".rddf", "commit-gate.json"), JSON.stringify({ verify_commands: [["true"]] }))
    writeFileSync(path.join(repo, "a.txt"), "1\n")
    run(["add", "."])
    run(["commit", "-q", "-m", "c1"])
    return { repo, cleanup: () => rmSync(repo, { recursive: true, force: true }) }
  }

  test("首跑写基线不回溯；新外部提交过 grace 后恰一行；幂等；已观测不报", () => {
    const { repo, cleanup } = initRepo()
    try {
      runAdvisoryCycle({ workRoot: repo, now: Date.now(), observations: new Set() })
      const ledger = noticeLedgerPath(repo)!
      const rec1 = ledgerRecords(readFileSync(ledger, "utf8"))
      expect(rec1.filter((r) => r.kind === "baseline").length).toBe(1)
      expect(rec1.filter((r) => r.kind === "unobserved-commit").length).toBe(0)

      writeFileSync(path.join(repo, "b.txt"), "2\n")
      execFileSync("git", ["add", "b.txt"], { cwd: repo })
      execFileSync("git", ["commit", "-q", "-m", "c2"], { cwd: repo })
      const sha2 = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim()

      runAdvisoryCycle({ workRoot: repo, now: Date.now() + 60_000, observations: new Set() })
      const notices = ledgerRecords(readFileSync(ledger, "utf8")).filter((r) => r.kind === "unobserved-commit")
      expect(notices.length).toBe(1)
      expect(notices[0]!.sha).toBe(sha2)
      expect(notices[0]!.worktree).toBe(repo)

      // 幂等：再跑不重报
      runAdvisoryCycle({ workRoot: repo, now: Date.now() + 60_000, observations: new Set() })
      expect(
        ledgerRecords(readFileSync(ledger, "utf8")).filter((r) => r.kind === "unobserved-commit").length,
      ).toBe(1)

      // 已观测（sha 在 observations）不报
      writeFileSync(path.join(repo, "c.txt"), "3\n")
      execFileSync("git", ["add", "c.txt"], { cwd: repo })
      execFileSync("git", ["commit", "-q", "-m", "c3"], { cwd: repo })
      const sha3 = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim()
      runAdvisoryCycle({ workRoot: repo, now: Date.now() + 60_000, observations: new Set([sha3]) })
      const after = ledgerRecords(readFileSync(ledger, "utf8")).filter((r) => r.kind === "unobserved-commit")
      expect(after.some((r) => r.sha === sha3)).toBe(false)
      expect(after.length).toBe(1)

      // 工作树 / index 未被改动（账本在 .git/info 下，不在工作树）
      expect(execFileSync("git", ["status", "--porcelain"], { cwd: repo, encoding: "utf8" })).toBe("")
    } finally {
      cleanup()
    }
  }, 30_000)

  test("未声明仓 / 未 tracked 声明 ⇒ 零留痕（不写基线、不写 pending）", () => {
    const repo = mkdtempSync(path.join(tmpdir(), "advisory-undecl-"))
    try {
      execFileSync("git", ["init", "-q"], { cwd: repo })
      execFileSync("git", ["config", "user.email", "t@t"], { cwd: repo })
      execFileSync("git", ["config", "user.name", "t"], { cwd: repo })
      writeFileSync(path.join(repo, "a.txt"), "1\n")
      execFileSync("git", ["add", "a.txt"], { cwd: repo })
      execFileSync("git", ["commit", "-q", "-m", "c1"], { cwd: repo })
      expect(runAdvisoryCycle({ workRoot: repo, now: Date.now() + 60_000, observations: new Set() })).toEqual({
        wrote: 0,
        more: false,
      })
      expect(noticeLedgerPath(repo)).toBeDefined()
      expect(existsSync(noticeLedgerPath(repo)!)).toBe(false)
    } finally {
      rmSync(repo, { recursive: true, force: true })
    }
  }, 30_000)

  test("未 tracked 的声明文件 ⇒ 不运行（零留痕）", () => {
    const { repo, cleanup } = initRepo()
    try {
      // 删除 tracked 的声明文件，再在工作树放一个未跟踪的同名文件
      execFileSync("git", ["rm", "--cached", "-q", ".rddf/commit-gate.json"], { cwd: repo })
      execFileSync("git", ["commit", "-q", "-m", "untrack"], { cwd: repo })
      expect(
        runAdvisoryCycle({ workRoot: repo, now: Date.now() + 60_000, observations: new Set() }),
      ).toEqual({ wrote: 0, more: false })
      expect(existsSync(noticeLedgerPath(repo)!)).toBe(false)
    } finally {
      cleanup()
    }
  }, 30_000)

  test("grace：未过 grace 不判不推进（more=true）；过 grace 后判定", () => {
    const { repo, cleanup } = initRepo()
    try {
      runAdvisoryCycle({ workRoot: repo, now: Date.now(), observations: new Set() })
      writeFileSync(path.join(repo, "b.txt"), "2\n")
      execFileSync("git", ["add", "b.txt"], { cwd: repo })
      execFileSync("git", ["commit", "-q", "-m", "c2"], { cwd: repo })
      const ledger = noticeLedgerPath(repo)!

      // grace 内（< 4000ms）⇒ 不判、more=true、水位不越过该条目
      const r1 = runAdvisoryCycle({ workRoot: repo, now: Date.now() + 500, observations: new Set() })
      expect(r1.more).toBe(true)
      expect(r1.wrote).toBe(0)
      expect(ledgerRecords(readFileSync(ledger, "utf8")).filter((r) => r.kind === "unobserved-commit").length).toBe(0)

      // 恰过 grace ⇒ 判定并落账
      const r2 = runAdvisoryCycle({
        workRoot: repo,
        now: Date.now() + ADVISORY_GRACE_MS + 5000,
        observations: new Set(),
      })
      expect(r2.more).toBe(false)
      expect(ledgerRecords(readFileSync(ledger, "utf8")).filter((r) => r.kind === "unobserved-commit").length).toBe(1)
    } finally {
      cleanup()
    }
  }, 30_000)

  test("detached HEAD ⇒ 零留痕（不写基线 / 不写通知 / 不视为声明仓）", () => {
    const { repo, cleanup } = initRepo()
    try {
      const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim()
      execFileSync("git", ["checkout", "-q", "--detach", head], { cwd: repo, stdio: "ignore" })
      expect(isDeclaredRepo(repo)).toBe(false)
      expect(
        runAdvisoryCycle({ workRoot: repo, now: Date.now() + 60_000, observations: new Set() }),
      ).toEqual({ wrote: 0, more: false })
      expect(existsSync(noticeLedgerPath(repo)!)).toBe(false)
    } finally {
      cleanup()
    }
  }, 30_000)

  test("GIT_COMMITTER_DATE 伪造不翻转 grace 判定（reflog 条目时间戳被改旧也无用）", () => {
    const { repo, cleanup } = initRepo()
    try {
      runAdvisoryCycle({ workRoot: repo, now: Date.now(), observations: new Set() })
      writeFileSync(path.join(repo, "b.txt"), "2\n")
      execFileSync("git", ["add", "b.txt"], { cwd: repo })
      const old = new Date(Date.now() - 86400_000).toUTCString()
      execFileSync("git", ["commit", "-q", "-m", "spoof"], {
        cwd: repo,
        env: { ...process.env, GIT_COMMITTER_DATE: old, GIT_AUTHOR_DATE: old },
      })
      const ledger = noticeLedgerPath(repo)!
      // 伪造后 reflog 条目时间戳是旧的，但本地写入时刻是新的 ⇒ grace 内仍不判
      const r1 = runAdvisoryCycle({ workRoot: repo, now: Date.now() + 500, observations: new Set() })
      expect(r1.more).toBe(true)
      expect(r1.wrote).toBe(0)
      expect(ledgerRecords(readFileSync(ledger, "utf8")).filter((r) => r.kind === "unobserved-commit").length).toBe(0)
      // 过了 grace ⇒ 正常判定
      const r2 = runAdvisoryCycle({
        workRoot: repo,
        now: Date.now() + ADVISORY_GRACE_MS + 5000,
        observations: new Set(),
      })
      expect(r2.more).toBe(false)
      expect(ledgerRecords(readFileSync(ledger, "utf8")).filter((r) => r.kind === "unobserved-commit").length).toBe(1)
    } finally {
      cleanup()
    }
  }, 30_000)

  test("水位行损坏 / 指向不在 reflog 的 sha ⇒ 不得当已扫（退化重扫但去重）", () => {
    const { repo, cleanup } = initRepo()
    try {
      runAdvisoryCycle({ workRoot: repo, now: Date.now(), observations: new Set() })
      writeFileSync(path.join(repo, "b.txt"), "2\n")
      execFileSync("git", ["add", "b.txt"], { cwd: repo })
      execFileSync("git", ["commit", "-q", "-m", "c2"], { cwd: repo })
      const future = Date.now() + 60_000
      runAdvisoryCycle({ workRoot: repo, now: future, observations: new Set() })
      const ledger = noticeLedgerPath(repo)!
      expect(ledgerRecords(readFileSync(ledger, "utf8")).filter((r) => r.kind === "unobserved-commit").length).toBe(1)

      // 追加一条指向不在 reflog 的假水位 ⇒ 下次从基线重扫；去重挡住重报
      const bogus = formatAdvisoryRecord({
        kind: "watermark",
        sha: "f".repeat(40),
        at: future,
        worktree: repo,
        reason: "已扫至",
      })
      // 覆盖旧水位：只留假水位（删掉含旧水位的行）
      const kept = readFileSync(ledger, "utf8")
        .split("\n")
        .filter((l) => parseAdvisoryLedgerLine(l)?.kind !== "watermark")
        .filter(Boolean)
      writeFileSync(ledger, [...kept, bogus].join("\n") + "\n")

      runAdvisoryCycle({ workRoot: repo, now: future, observations: new Set() })
      expect(ledgerRecords(readFileSync(ledger, "utf8")).filter((r) => r.kind === "unobserved-commit").length).toBe(1)
    } finally {
      cleanup()
    }
  }, 30_000)
})

describe("Task 3: pending / drain", () => {
  function initRepo(): { repo: string; cleanup: () => void } {
    const repo = mkdtempSync(path.join(tmpdir(), "advisory-pending-"))
    const run = (args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "ignore" })
    run(["init", "-q"])
    run(["config", "user.email", "t@t"])
    run(["config", "user.name", "t"])
    mkdirSync(path.join(repo, ".rddf"), { recursive: true })
    writeFileSync(path.join(repo, ".rddf", "commit-gate.json"), JSON.stringify({ verify_commands: [["true"]] }))
    writeFileSync(path.join(repo, "a.txt"), "1\n")
    run(["add", "."])
    run(["commit", "-q", "-m", "c1"])
    return { repo, cleanup: () => rmSync(repo, { recursive: true, force: true }) }
  }

  test("markPending 按 worktree 键控；清除前再现（seq 变）⇒ 不清", () => {
    const { repo, cleanup } = initRepo()
    try {
      const s1 = markPending(repo)!
      expect(s1.seq).toBe(1)
      expect(readPending(repo)?.seq).toBe(1)
      const f = pendingFilePath(repo)!
      expect(existsSync(f)).toBe(true)

      // 再次标记（清除前再现）⇒ seq 变 ⇒ 用旧 seq 清不掉
      const s2 = markPending(repo)!
      expect(s2.seq).toBe(2)
      expect(clearPendingIfUnchanged(repo, s1.seq)).toBe(false)
      expect(readPending(repo)?.seq).toBe(2)
      // 用当前 seq 才能清掉
      expect(clearPendingIfUnchanged(repo, s2.seq)).toBe(true)
      expect(existsSync(f)).toBe(false)
    } finally {
      cleanup()
    }
  }, 30_000)

  test("drainPendingWorktrees：等 grace + 排空 + 清 pending（幂等）", () => {
    const { repo, cleanup } = initRepo()
    try {
      const future = () => Date.now() + 60_000
      let sleeps = 0
      markPending(repo)
      const r1 = drainPendingWorktrees({
        workRoot: repo,
        now: future,
        sleep: () => {
          sleeps++
        },
        observations: () => new Set(),
      })
      expect(sleeps).toBeGreaterThanOrEqual(1)
      expect(r1.remaining).toEqual([])
      expect(readPending(repo)).toBeNull()
      // 首跑只写基线
      let recs = ledgerRecords(readFileSync(noticeLedgerPath(repo)!, "utf8"))
      expect(recs.filter((r) => r.kind === "baseline").length).toBe(1)
      expect(recs.filter((r) => r.kind === "unobserved-commit").length).toBe(0)

      // 新外部提交 + pending ⇒ 排空落账、pending 清除
      writeFileSync(path.join(repo, "b.txt"), "2\n")
      execFileSync("git", ["add", "b.txt"], { cwd: repo })
      execFileSync("git", ["commit", "-q", "-m", "c2"], { cwd: repo })
      markPending(repo)
      const r2 = drainPendingWorktrees({
        workRoot: repo,
        now: future,
        sleep: () => {},
        observations: () => new Set(),
      })
      expect(r2.remaining).toEqual([])
      expect(readPending(repo)).toBeNull()
      recs = ledgerRecords(readFileSync(noticeLedgerPath(repo)!, "utf8"))
      expect(recs.filter((r) => r.kind === "unobserved-commit").length).toBe(1)

      // 无 pending ⇒ 立即返回（不 sleep、无动作）
      let sleptWhenIdle = 0
      const r3 = drainPendingWorktrees({
        workRoot: repo,
        now: future,
        sleep: () => {
          sleptWhenIdle++
        },
        observations: () => new Set(),
      })
      expect(r3.rounds).toBe(0)
      expect(sleptWhenIdle).toBe(0)
    } finally {
      cleanup()
    }
  }, 30_000)

  test("退出前置条件：仍有 grace 内未判条目（more）⇒ 保留 pending、不清", () => {
    const { repo, cleanup } = initRepo()
    try {
      // 先建立基线（首跑只落基线、不判）
      runAdvisoryCycle({ workRoot: repo, now: Date.now() + 60_000, observations: new Set() })
      // 新提交「刚刚」落地 ⇒ 仍在 grace 内
      writeFileSync(path.join(repo, "b.txt"), "2\n")
      execFileSync("git", ["add", "b.txt"], { cwd: repo })
      execFileSync("git", ["commit", "-q", "-m", "c2"], { cwd: repo })
      markPending(repo)
      const r = drainPendingWorktrees({
        workRoot: repo,
        now: () => Date.now(),
        sleep: () => {},
        observations: () => new Set(),
        maxRounds: 1,
      })
      expect(r.remaining.length).toBeGreaterThan(0)
      expect(readPending(repo)).not.toBeNull()
    } finally {
      cleanup()
    }
  }, 30_000)
})
