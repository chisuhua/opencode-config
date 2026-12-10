/**
 * 交付证据的**变更归因**：6 个形态的**判别夹具**（真 git 仓库，不是 mock）。
 *
 * ## 为什么要有这些夹具
 *
 * 上一版方案用 `git rev-list <base>..HEAD` 当「窗口内新建的提交集合」⇒ 治理面审查判 **BLOCK**
 * （`.rddf/reviews/adr-delegate-committed-change-evidence-draft.md` §7）：
 * 该范围是**可达性差集**，不含创建时间与写入者 ⇒ 会把**既有**提交、**他人**提交、
 * merge/rebase 带入的提交都算成「本后端的交付」⇒ 既会**假越界**，又会**洗绿**
 * `no_work_evidence`。
 *
 * ⇒ 本文件把「哪些形态**不许**进可归因集」**钉成可执行判据**：
 * 每个形态都造**真仓库**，用**真 git**采集输入，断言归因结果；
 * 并同时断言「朴素 rev-list 法在该形态下**会**误收」⇒ 证明夹具本身有判别力。
 *
 * 运行：`bun test tests/delegate-commit-attribution.test.ts`
 */
import { afterAll, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import {
  attributeChanges,
  gitCommitPaths,
  gitCommitReachable,
  gitStatusPathsZ,
  gitTreeDiffPaths,
  type CommitObservation,
} from "../lib/delegate-commit-attribution.ts"

const TMP = mkdtempSync(path.join(tmpdir(), "delegate-attribution-"))
let counter = 0

afterAll(() => {
  rmSync(TMP, { recursive: true, force: true })
})

/** 造一个真 git 仓库（无初始提交 ⇒ 可测 unborn 场景）。 */
function mkRepo(withInitialCommit = true): string {
  const dir = path.join(TMP, `repo-${++counter}`)
  mkdirSync(dir, { recursive: true })
  execFileSync("git", ["init", "-q"], { cwd: dir })
  execFileSync("git", ["config", "user.email", "t@t"], { cwd: dir })
  execFileSync("git", ["config", "user.name", "t"], { cwd: dir })
  if (withInitialCommit) {
    writeFileSync(path.join(dir, "a.txt"), "A\n")
    execFileSync("git", ["add", "-A"], { cwd: dir })
    execFileSync("git", ["commit", "-qm", "A"], { cwd: dir })
  }
  return dir
}

function write(repo: string, rel: string, body: string): void {
  const abs = path.join(repo, rel)
  mkdirSync(path.dirname(abs), { recursive: true })
  writeFileSync(abs, body)
}

function commit(repo: string, message: string): string {
  execFileSync("git", ["add", "-A"], { cwd: repo })
  execFileSync("git", ["commit", "-qm", message], { cwd: repo })
  return execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim()
}

function head(repo: string): string {
  return execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim()
}

/** 朴素法：`git rev-list <base>..HEAD` 列出的提交（= 上一版方案认定的「窗口内新建」）。 */
function naiveRevList(repo: string, base: string): string[] {
  return execFileSync("git", ["rev-list", `${base}..HEAD`], { cwd: repo, encoding: "utf8" })
    .split("\n")
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
}

function observe(repo: string, sessionID: string, sha: string): CommitObservation {
  return {
    sessionID,
    sha,
    paths: gitCommitPaths(repo, sha),
    at: Date.now(),
    reachable: gitCommitReachable(repo, sha),
  }
}

const OWN = "ses_backend_own"
const OTHER = "ses_other_session"

describe("归因核心：可归因集 A / 不可归因集 U 的边界", () => {
  test("纯函数：工作树差集进 A；before 过滤两侧都生效", () => {
    const r = attributeChanges({
      sessionID: OWN,
      beforePaths: ["old-dirty.txt"],
      afterPaths: ["old-dirty.txt", "new.txt"],
      observed: [],
      treeDiffPaths: [],
    })
    expect(r.attributable).toEqual(["new.txt"])
    expect(r.unattributable).toEqual([])
  })

  test("纯函数：本 session 的提交观测进 A；别的 session 的进 U", () => {
    const r = attributeChanges({
      sessionID: OWN,
      beforePaths: [],
      afterPaths: [],
      observed: [
        { sessionID: OWN, sha: "s1", paths: ["mine.txt"], at: 1, reachable: true },
        { sessionID: OTHER, sha: "s2", paths: ["theirs.txt"], at: 1, reachable: true },
      ],
      treeDiffPaths: ["mine.txt", "theirs.txt"],
    })
    expect(r.attributable).toEqual(["mine.txt"])
    expect(r.unattributable).toEqual(["theirs.txt"])
  })

  test("纯函数：sha 已不可达（被 rebase/amend 改写）的本 session 提交**不进 A**，进 U", () => {
    const r = attributeChanges({
      sessionID: OWN,
      beforePaths: [],
      afterPaths: [],
      observed: [{ sessionID: OWN, sha: "s1", paths: ["rewritten.txt"], at: 1, reachable: false }],
      treeDiffPaths: [],
    })
    expect(r.attributable).toEqual([])
    expect(r.unattributable).toEqual(["rewritten.txt"])
  })
})

describe("形态 ① 既有后代分支 checkout（零新提交）⇒ 既有提交不得进 A", () => {
  test("真仓库：窗口内切到既有分支 ⇒ A 为空，既有路径只进 U；朴素 rev-list 会误收", () => {
    const repo = mkRepo()
    const base = head(repo) // A
    execFileSync("git", ["checkout", "-qb", "feature"], { cwd: repo })
    write(repo, "c.txt", "C\n")
    commit(repo, "C: 既有提交")
    write(repo, "d.txt", "D\n")
    commit(repo, "D: 既有提交")

    // 窗口内：checkout 到**既有**分支（零新提交）
    execFileSync("git", ["checkout", "-q", base], { cwd: repo })
    execFileSync("git", ["checkout", "-q", "feature"], { cwd: repo })

    const observed: CommitObservation[] = [] // 本窗口没有提交成功
    const r = attributeChanges({
      sessionID: OWN,
      beforePaths: gitStatusPathsZ(repo),
      afterPaths: gitStatusPathsZ(repo),
      observed,
      treeDiffPaths: gitTreeDiffPaths(repo, base),
    })
    // 判别力：朴素法会把两个**既有提交**当成「窗口内新建」
    expect(naiveRevList(repo, base).length).toBe(2)
    expect(r.attributable, "既有提交不是本后端的交付 ⇒ 不得进 A").toEqual([])
    expect(r.unattributable.sort()).toEqual(["c.txt", "d.txt"])
  })
})

describe("形态 ② 同分支外部提交（别的 session）⇒ 不得进 A、不得洗绿", () => {
  test("真仓库：他人提交 ⇒ A 为空；观测归他人 ⇒ 进 U", () => {
    const repo = mkRepo()
    const base = head(repo)
    write(repo, "x.txt", "X\n")
    const sha = commit(repo, "X: 他人提交")
    const observed: CommitObservation[] = [observe(repo, OTHER, sha)]
    const r = attributeChanges({
      sessionID: OWN,
      beforePaths: gitStatusPathsZ(repo),
      afterPaths: gitStatusPathsZ(repo),
      observed,
      treeDiffPaths: gitTreeDiffPaths(repo, base),
    })
    expect(naiveRevList(repo, base)).toContain(sha) // 朴素法会误收
    expect(r.attributable, "他人提交不得算作本后端交付").toEqual([])
    expect(r.unattributable).toEqual(["x.txt"])
  })
})

describe("形态 ③ merge 既有侧线 ⇒ 既有侧线的提交不得进 A", () => {
  test("真仓库：merge 既有分支 ⇒ A 为空，既有侧线路径进 U", () => {
    const repo = mkRepo()
    const base = head(repo)
    execFileSync("git", ["checkout", "-qb", "side"], { cwd: repo })
    write(repo, "s.txt", "S\n")
    const sideSha = commit(repo, "S: 既有侧线提交")
    execFileSync("git", ["checkout", "-q", "-"], { cwd: repo })
    write(repo, "m.txt", "M\n")
    commit(repo, "M: 主线提交")
    const mergeBase = head(repo)
    // 窗口内：merge 既有侧线（该侧线提交是**窗口前**就存在的）
    execFileSync("git", ["merge", "-q", "--no-ff", "-m", "merge side", "side"], { cwd: repo })

    const observed: CommitObservation[] = []
    const r = attributeChanges({
      sessionID: OWN,
      beforePaths: gitStatusPathsZ(repo),
      afterPaths: gitStatusPathsZ(repo),
      observed,
      treeDiffPaths: gitTreeDiffPaths(repo, mergeBase),
    })
    expect(naiveRevList(repo, mergeBase)).toContain(sideSha) // 朴素法会误收既有侧线提交
    expect(r.attributable).toEqual([])
    expect(r.unattributable).toEqual(["s.txt"])
  })
})

describe("形态 ④ rebase / amend 改写历史 ⇒ 观测到的 sha 不可达 ⇒ 不得进 A", () => {
  test("真仓库：提交被改写后 ⇒ 该提交路径不进 A，只进 U", () => {
    const repo = mkRepo()
    const base = head(repo)
    write(repo, "y.txt", "Y\n")
    const sha = commit(repo, "Y: 本后端提交")
    const observed: CommitObservation[] = [observe(repo, OWN, sha)]
    expect(observed[0]!.reachable).toBe(true)
    // 历史被改写：该 sha 不再可达
    execFileSync("git", ["reset", "-q", "--hard", base], { cwd: repo })
    write(repo, "z.txt", "Z\n")
    commit(repo, "Z: 重写后的提交")
    const after = observe(repo, OWN, sha)
    expect(after.reachable).toBe(false)

    const r = attributeChanges({
      sessionID: OWN,
      beforePaths: gitStatusPathsZ(repo),
      afterPaths: gitStatusPathsZ(repo),
      observed: [after],
      treeDiffPaths: gitTreeDiffPaths(repo, base),
    })
    expect(r.attributable, "sha 已不是 HEAD 的祖先 ⇒ 不得算作本后端交付").toEqual([])
    expect(r.unattributable).toContain("y.txt")
  })
})

describe("形态 ⑤ unborn HEAD 的首个提交 ⇒ 必须可见（不依赖任何基线）", () => {
  test("真仓库：空仓 + 后端首个提交 ⇒ A 含该文件；基线为 null 时不报错", () => {
    const repo = mkRepo(false)
    expect(gitTreeDiffPaths(repo, null), "无基线 ⇒ 树差分不可用但**不得抛**").toEqual([])
    write(repo, "first.txt", "F\n")
    const sha = commit(repo, "F: 首个提交")
    const observed: CommitObservation[] = [observe(repo, OWN, sha)]
    const r = attributeChanges({
      sessionID: OWN,
      beforePaths: gitStatusPathsZ(repo),
      afterPaths: gitStatusPathsZ(repo),
      observed,
      treeDiffPaths: gitTreeDiffPaths(repo, null),
    })
    expect(r.attributable).toEqual(["first.txt"])
    // ⚠ **空仓的真正难点不是「empty-tree 不是 commit」**（实测：git 容忍 tree-ish，
    //   `git rev-list <empty-tree>..HEAD` 在有 HEAD 时 rc=0），而是**空仓根本没有 HEAD**
    //   ⇒ 任何以 HEAD 为端点的差分命令都不可用（rc=128 unknown revision）
    //   ⇒ 归因**不得依赖任何基线**（首个提交只能靠观测看见）。
    const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"
    const emptyRepo = mkRepo(false)
    let unbornFails = false
    try {
      execFileSync("git", ["rev-list", `${EMPTY_TREE}..HEAD`], {
        cwd: emptyRepo,
        stdio: ["ignore", "pipe", "ignore"],
      })
    } catch {
      unbornFails = true
    }
    expect(unbornFails, "空仓（无 HEAD）⇒ 以 HEAD 为端点的差分不可用（实测）").toBe(true)
  })
})

describe("形态 ⑥ 委托前就脏的路径被窗口内提交一并带入 ⇒ 不得回流（A、U 都不含）", () => {
  test("真仓库：beforeSet 过滤对已提交通同样生效", () => {
    const repo = mkRepo()
    const base = head(repo)
    // 委托**前**的工作树是脏的：untracked p.txt
    write(repo, "p.txt", "P\n")
    const beforePaths = gitStatusPathsZ(repo)
    expect(beforePaths).toContain("p.txt")
    // 窗口内：后端 `git add -A && git commit`（把 p.txt 一并带入）
    write(repo, "new.txt", "N\n")
    const sha = commit(repo, "work: 提交产物")
    const observed: CommitObservation[] = [observe(repo, OWN, sha)]
    const r = attributeChanges({
      sessionID: OWN,
      beforePaths,
      afterPaths: gitStatusPathsZ(repo),
      observed,
      treeDiffPaths: gitTreeDiffPaths(repo, base),
    })
    expect(r.attributable).toContain("new.txt")
    expect(r.attributable, "委托前就脏的路径不得回流").not.toContain("p.txt")
    expect(r.unattributable, "委托前就脏的路径也不进 U（否则会误导「窗口内另有变更」）").not.toContain("p.txt")
  })
})
