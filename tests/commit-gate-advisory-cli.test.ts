/**
 * commit-gate 外部提交可观测性 —— CLI / doctor 子模式 / post-commit 接线（ADR SU 2026-12-19 / V28–V30）。
 */
import { describe, expect, test } from "bun:test"
import { execFileSync, spawnSync } from "node:child_process"
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import { noticeLedgerPath } from "../lib/commit-gate.ts"
import { formatAdvisoryRecord, parseAdvisoryLedgerLine } from "../lib/commit-gate-advisory.ts"

const ROOT = path.resolve(import.meta.dir, "..")
const DOCTOR = path.join(ROOT, "scripts", "commit-gate-doctor.ts")
const HOOK = path.join(ROOT, ".githooks", "post-commit")

function git(repo: string, args: string[]): string {
  return execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim()
}

function initRepo(opts?: { declared?: boolean; tracked?: boolean }): { repo: string; cleanup: () => void } {
  const repo = mkdtempSync(path.join(tmpdir(), "advisory-cli-"))
  git(repo, ["init", "-q"])
  git(repo, ["config", "user.email", "t@t"])
  git(repo, ["config", "user.name", "t"])
  if (opts?.declared ?? true) {
    mkdirSync(path.join(repo, ".rddf"), { recursive: true })
    writeFileSync(path.join(repo, ".rddf", "commit-gate.json"), JSON.stringify({ verify_commands: [["true"]] }))
  }
  writeFileSync(path.join(repo, "a.txt"), "1\n")
  if (opts?.tracked ?? true) git(repo, ["add", "."])
  else git(repo, ["add", "a.txt"])
  git(repo, ["commit", "-q", "-m", "c1"])
  return { repo, cleanup: () => rmSync(repo, { recursive: true, force: true }) }
}

function ledgerRecordsOf(repo: string) {
  const ledger = noticeLedgerPath(repo)!
  if (!existsSync(ledger)) return []
  return readFileSync(ledger, "utf8")
    .split("\n")
    .map((l) => parseAdvisoryLedgerLine(l))
    .filter((r): r is NonNullable<typeof r> => r !== null)
}

function runDoctor(args: string[], cwd = ROOT) {
  return spawnSync(process.execPath, [DOCTOR, ...args], { cwd, encoding: "utf8" })
}

function stubRepo(modelExit: number, anchorsExit: number) {
  const { repo, cleanup } = initRepo()
  mkdirSync(path.join(repo, "scripts"), { recursive: true })
  writeFileSync(path.join(repo, "scripts", "model-catalog-check.ts"), `process.exit(${modelExit})\n`)
  const sh = path.join(repo, "scripts", "check-upstream-anchors.sh")
  writeFileSync(sh, `#!/usr/bin/env bash\nexit ${anchorsExit}\n`)
  chmodSync(sh, 0o755)
  git(repo, ["add", "."])
  git(repo, ["commit", "-q", "-m", "stubs"])
  const head = git(repo, ["rev-parse", "HEAD"])
  return { repo, head, cleanup }
}

describe("doctor --head-subset（HEAD 离线子集红）", () => {
  test("红 ⇒ 恰一行 notice；读 HEAD tree 而非工作树；绿不写行；重跑幂等", () => {
    const { repo, head, cleanup } = stubRepo(1, 0)
    try {
      let r = runDoctor(["--head-subset", "--work-root", repo])
      expect(r.status).toBe(0)
      let recs = ledgerRecordsOf(repo).filter((x) => x.sha === head)
      expect(recs.length).toBe(1)
      expect(recs[0]!.kind).toBe("head-subset-red")
      expect(recs[0]!.check).toBe("model-catalog")
      expect(recs[0]!.exit).toBe(1)

      // 幂等：同 (kind, sha, check) 至多一行
      r = runDoctor(["--head-subset", "--work-root", repo])
      expect(r.status).toBe(0)
      expect(ledgerRecordsOf(repo).filter((x) => x.kind === "head-subset-red" && x.sha === head).length).toBe(1)

      // 工作树改绿（不提交）⇒ 仍判红（证明读的是 HEAD tree）
      writeFileSync(path.join(repo, "scripts", "model-catalog-check.ts"), "process.exit(0)\n")
      runDoctor(["--head-subset", "--work-root", repo])
      expect(ledgerRecordsOf(repo).filter((x) => x.kind === "head-subset-red" && x.sha === head).length).toBe(1)

      // 提交绿版本 ⇒ 新 HEAD 绿 ⇒ 不写行（工作树干净时也不写；脏与否均不判红）
      git(repo, ["add", "."])
      git(repo, ["commit", "-q", "-m", "green"])
      const head2 = git(repo, ["rev-parse", "HEAD"])
      writeFileSync(path.join(repo, "dirty.txt"), "dirty\n")
      runDoctor(["--head-subset", "--work-root", repo])
      expect(ledgerRecordsOf(repo).filter((x) => x.sha === head2 && x.kind.startsWith("head-subset")).length).toBe(0)
    } finally {
      cleanup()
    }
  }, 30_000)

  test("不可判定 ≠ 绿：exit 3 / 缺失脚本 ⇒ head-subset-undetermined", () => {
    const { repo, head, cleanup } = stubRepo(3, 2)
    try {
      // 先跑旧 head：model-catalog exit 3 ⇒ undetermined；anchors exit 2 ⇒ red
      runDoctor(["--head-subset", "--work-root", repo])
      expect(
        ledgerRecordsOf(repo).some(
          (x) => x.sha === head && x.kind === "head-subset-undetermined" && x.check === "model-catalog" && x.exit === 3,
        ),
      ).toBe(true)
      expect(
        ledgerRecordsOf(repo).some((x) => x.sha === head && x.kind === "head-subset-red" && x.check === "anchors" && x.exit === 2),
      ).toBe(true)
      // 去掉 anchors 脚本（archive 里缺失）⇒ 应记 undetermined（exit -1）
      execFileSync("git", ["rm", "-q", "scripts/check-upstream-anchors.sh"], { cwd: repo })
      git(repo, ["commit", "-q", "-m", "rm anchors"])
      const head2 = git(repo, ["rev-parse", "HEAD"])
      const r = runDoctor(["--head-subset", "--work-root", repo])
      expect(r.status).toBe(0)
      const recs = ledgerRecordsOf(repo).filter((x) => x.sha === head2)
      expect(recs.some((x) => x.kind === "head-subset-undetermined" && x.check === "model-catalog" && x.exit === 3)).toBe(true)
      expect(recs.some((x) => x.kind === "head-subset-undetermined" && x.check === "anchors" && x.exit === -1)).toBe(true)
      // 旧 head 仍保留其记录（未重报）
      expect(ledgerRecordsOf(repo).some((x) => x.sha === head && x.kind === "head-subset-undetermined")).toBe(true)
    } finally {
      cleanup()
    }
  }, 30_000)

  test("非 git / unborn ⇒ 静默 exit 0、不建账本", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "advisory-nongit-"))
    try {
      const r = runDoctor(["--head-subset", "--work-root", dir])
      expect(r.status).toBe(0)
      expect(existsSync(path.join(dir, ".git"))).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 30_000)

  test("detached HEAD ⇒ 静默跳过（exit 0、零留痕、不建账本）", () => {
    const { repo, head, cleanup } = stubRepo(1, 0)
    try {
      git(repo, ["checkout", "-q", "--detach", head])
      const r = runDoctor(["--head-subset", "--work-root", repo])
      expect(r.status).toBe(0)
      expect(existsSync(noticeLedgerPath(repo)!)).toBe(false)
    } finally {
      cleanup()
    }
  }, 30_000)

  test("--sha：判提交时捕获的 sha（HEAD 已变仍判原 sha）", () => {
    const { repo, head, cleanup } = stubRepo(1, 0)
    try {
      // 提交一个绿版本 ⇒ HEAD 前移；判旧 head（红）仍报旧 sha，不报新 HEAD
      writeFileSync(path.join(repo, "scripts", "model-catalog-check.ts"), "process.exit(0)\n")
      git(repo, ["add", "."])
      git(repo, ["commit", "-q", "-m", "green"])
      const head2 = git(repo, ["rev-parse", "HEAD"])
      const r = runDoctor(["--head-subset", "--work-root", repo, "--sha", head])
      expect(r.status).toBe(0)
      const recs = ledgerRecordsOf(repo)
      expect(recs.some((x) => x.kind === "head-subset-red" && x.sha === head)).toBe(true)
      expect(recs.some((x) => x.sha === head2)).toBe(false)
    } finally {
      cleanup()
    }
  }, 30_000)

  test("单飞：锁被占用 ⇒ 重叠触发静默退出、不写行", () => {
    const { repo, head, cleanup } = stubRepo(1, 0)
    try {
      const ledger = noticeLedgerPath(repo)!
      const lock = path.join(path.dirname(ledger), "commit-gate-head-subset.lock")
      mkdirSync(path.dirname(lock), { recursive: true })
      writeFileSync(lock, "held\n")
      const r = runDoctor(["--head-subset", "--work-root", repo])
      expect(r.status).toBe(0)
      expect(existsSync(ledger)).toBe(false)
      // 释放锁后可正常判
      rmSync(lock, { force: true })
      const r2 = runDoctor(["--head-subset", "--work-root", repo])
      expect(r2.status).toBe(0)
      expect(ledgerRecordsOf(repo).some((x) => x.kind === "head-subset-red" && x.sha === head)).toBe(true)
    } finally {
      cleanup()
    }
  }, 30_000)
})

describe("doctor --read-notices / --print-notices-summary", () => {
  test("账本不存在：不创建、返回 count 0 / 无输出", () => {
    const { repo, cleanup } = initRepo()
    try {
      const ledger = noticeLedgerPath(repo)!
      const r1 = runDoctor(["--read-notices", "--work-root", repo, "--json"])
      expect(r1.status).toBe(0)
      expect(JSON.parse(r1.stdout)).toEqual({ count: 0, latest: null })
      expect(existsSync(ledger)).toBe(false)

      const r2 = runDoctor(["--print-notices-summary", "--work-root", repo, "--json"])
      expect(r2.status).toBe(0)
      expect(r2.stdout.trim()).toBe("")
      expect(existsSync(ledger)).toBe(false)
    } finally {
      cleanup()
    }
  }, 30_000)

  test("可机读输出；末行无换行也计入 count", () => {
    const { repo, cleanup } = initRepo()
    try {
      const ledger = noticeLedgerPath(repo)!
      mkdirSync(path.dirname(ledger), { recursive: true })
      const rec1 = formatAdvisoryRecord({ kind: "baseline", sha: "a".repeat(40), at: 1, worktree: repo, reason: "基线" })
      const rec2 = formatAdvisoryRecord({
        kind: "unobserved-commit",
        sha: "b".repeat(40),
        at: 2,
        worktree: repo,
        reason: "未观测提交（疑似绕过）",
      })
      writeFileSync(ledger, `${rec1}\n${rec2}`) // 末行无换行

      const r1 = runDoctor(["--read-notices", "--work-root", repo, "--json"])
      expect(r1.status).toBe(0)
      const out1 = JSON.parse(r1.stdout)
      expect(out1.count).toBe(2)
      expect(out1.latest.sha).toBe("b".repeat(40))

      const r2 = runDoctor(["--print-notices-summary", "--work-root", repo, "--json"])
      expect(r2.status).toBe(0)
      const out2 = JSON.parse(r2.stdout)
      expect(out2.count).toBe(2)
      expect(out2.latest).toBe(rec2)
    } finally {
      cleanup()
    }
  }, 30_000)
})

describe(".githooks/post-commit 接线（advisory，永不阻塞）", () => {
  function hookRepo(declared: boolean, stubExit = 0) {
    const repo = mkdtempSync(path.join(tmpdir(), "advisory-hook-"))
    const run = (args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8" })
    run(["init", "-q"])
    run(["config", "user.email", "t@t"])
    run(["config", "user.name", "t"])
    mkdirSync(path.join(repo, ".rddf"), { recursive: true })
    if (declared) writeFileSync(path.join(repo, ".rddf", "commit-gate.json"), JSON.stringify({ verify_commands: [["true"]] }))
    mkdirSync(path.join(repo, ".githooks"), { recursive: true })
    writeFileSync(path.join(repo, ".githooks", "post-commit"), readFileSync(HOOK, "utf8"))
    chmodSync(path.join(repo, ".githooks", "post-commit"), 0o755)
    mkdirSync(path.join(repo, "scripts"), { recursive: true })
    writeFileSync(
      path.join(repo, "scripts", "commit-gate-doctor.ts"),
      `import { writeFileSync } from "node:fs"\nconst a = process.argv.slice(2)\nconst suffix = a.includes("--head-subset") ? ".headsubset" : ".summary"\nwriteFileSync(process.env.HOOK_MARKER + suffix, a.join(" "))\nprocess.exit(${stubExit})\n`,
    )
    writeFileSync(
      path.join(repo, "scripts", "commit-gate-advisory.ts"),
      `import { writeFileSync } from "node:fs"\nwriteFileSync(process.env.HOOK_MARKER + ".advisory", process.argv.slice(2).join(" "))\nprocess.exit(${stubExit})\n`,
    )
    writeFileSync(path.join(repo, "a.txt"), "1\n")
    run(["add", "."])
    run(["commit", "-q", "-m", "c1"])
    return { repo, cleanup: () => rmSync(repo, { recursive: true, force: true }) }
  }

  function waitFor(file: string, ms = 3000): boolean {
    const start = Date.now()
    while (Date.now() - start < ms) {
      if (existsSync(file)) return true
      // 忙等（advisory stub 极快，通常 <100ms）
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20)
    }
    return false
  }

  test("e2e-runtime 缺失仍跑检测且 exit 0；散发 --work-root；同步摘要先于后台", () => {
    const { repo, cleanup } = hookRepo(true)
    const marker = path.join(tmpdir(), `hook-marker-${Date.now()}-${Math.random().toString(36).slice(2)}`)
    try {
      expect(existsSync(path.join(repo, "scripts", "e2e-runtime.sh"))).toBe(false)
      const r = spawnSync("bash", [path.join(repo, ".githooks", "post-commit")], {
        cwd: repo,
        env: { ...process.env, HOOK_MARKER: marker },
        encoding: "utf8",
      })
      expect(r.status).toBe(0)
      expect(waitFor(`${marker}.advisory`)).toBe(true)
      expect(waitFor(`${marker}.summary`)).toBe(true)
      expect(waitFor(`${marker}.headsubset`)).toBe(true)
      expect(readFileSync(`${marker}.advisory`, "utf8")).toContain("--work-root")
      expect(readFileSync(`${marker}.summary`, "utf8")).toContain("--print-notices-summary")
      // 后台 HEAD 离线子集红：传 --head-subset + 捕获的 sha
      const hs = readFileSync(`${marker}.headsubset`, "utf8")
      expect(hs).toContain("--head-subset")
      expect(hs).toContain("--sha")
      expect(hs).toMatch(/[0-9a-f]{40}/)
    } finally {
      cleanup()
      for (const f of [`${marker}.advisory`, `${marker}.summary`, `${marker}.headsubset`]) {
        try {
          rmSync(f, { force: true })
        } catch {
          /* ignore */
        }
      }
    }
  }, 30_000)

  test("未声明仓：不写 pending、不跑检测，仍 exit 0", () => {
    const { repo, cleanup } = hookRepo(false)
    const marker = path.join(tmpdir(), `hook-marker-${Date.now()}-${Math.random().toString(36).slice(2)}`)
    try {
      const r = spawnSync("bash", [path.join(repo, ".githooks", "post-commit")], {
        cwd: repo,
        env: { ...process.env, HOOK_MARKER: marker },
        encoding: "utf8",
      })
      expect(r.status).toBe(0)
      expect(existsSync(`${marker}.advisory`)).toBe(false)
      expect(existsSync(`${marker}.summary`)).toBe(false)
    } finally {
      cleanup()
    }
  }, 30_000)

  test("检测脚本失败（非 0 退出）仍 exit 0（零阻断）", () => {
    const { repo, cleanup } = hookRepo(true, 1)
    const marker = path.join(tmpdir(), `hook-marker-${Date.now()}-${Math.random().toString(36).slice(2)}`)
    try {
      const r = spawnSync("bash", [path.join(repo, ".githooks", "post-commit")], {
        cwd: repo,
        env: { ...process.env, HOOK_MARKER: marker },
        encoding: "utf8",
      })
      expect(r.status).toBe(0)
    } finally {
      cleanup()
    }
  }, 30_000)

  test("linked worktree：用 git 解析当前 worktree root（不得用脚本位置 $ROOT）", () => {
    const { repo, cleanup } = hookRepo(true)
    const wt = mkdtempSync(path.join(tmpdir(), "advisory-wt-"))
    const marker = path.join(tmpdir(), `hook-marker-${Date.now()}-${Math.random().toString(36).slice(2)}`)
    try {
      execFileSync("git", ["worktree", "add", "-q", "-b", "wt-branch", wt], { cwd: repo, encoding: "utf8" })
      const wtReal = realpathSync(wt)
      // 用主仓的 hook 脚本、cwd 在 linked worktree ⇒ $ROOT 解析为主仓，--work-root 必须是 worktree
      const r = spawnSync("bash", [path.join(repo, ".githooks", "post-commit")], {
        cwd: wt,
        env: { ...process.env, HOOK_MARKER: marker },
        encoding: "utf8",
      })
      expect(r.status).toBe(0)
      expect(waitFor(`${marker}.advisory`)).toBe(true)
      const args = readFileSync(`${marker}.advisory`, "utf8")
      expect(args).toContain(wtReal)
    } finally {
      try {
        execFileSync("git", ["worktree", "remove", "--force", wt], { cwd: repo, encoding: "utf8" })
      } catch {
        /* ignore */
      }
      rmSync(wt, { recursive: true, force: true })
      cleanup()
    }
  }, 30_000)
})
