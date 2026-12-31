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
  appendObservation,
  gitCommitPaths,
  gitCommitReachable,
  gitStatusPathsZ,
  gitTreeDiffPaths,
  observationStorePath,
  observationWatermark,
  readObservations,
  type CommitObservation,
} from "../lib/delegate-commit-attribution.ts"

const TMP = mkdtempSync(path.join(tmpdir(), "delegate-attribution-"))
// ⚠ 观测文件默认落**真实 HOME** ⇒ 本文件把它指到临时目录（测试禁写真实 HOME）。
process.env.RDDF_COMMIT_OBSERVATIONS_DIR = path.join(TMP, "observations")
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

// ── G2 / G3 / G7：oracle 审出的实现缺口（机制面）→ 各自的**可执行判据** ──────────

describe("G2 观测窗口切片：上一轮（resume 前）的观测不得进入本轮", () => {
  test("readObservations(workRoot, fromOffset) 只返回游标之后的行", () => {
    const repo = mkRepo()
    // 上一轮：后端提交过一次
    write(repo, "r1.txt", "R1\n")
    const sha1 = commit(repo, "round 1")
    appendObservation({ workRoot: repo, sessionID: OWN, sha: sha1, paths: ["r1.txt"], at: Date.now() })
    // ⇒ 派发第二轮前取游标
    const watermark = observationWatermark(repo)
    expect(watermark, "游标 = 观测文件当前字节偏移").toBeGreaterThan(0)
    // 本轮：后端又提交一次
    write(repo, "r2.txt", "R2\n")
    const sha2 = commit(repo, "round 2")
    appendObservation({ workRoot: repo, sessionID: OWN, sha: sha2, paths: ["r2.txt"], at: Date.now() })
    // ⇒ 本轮窗口只看到 round 2（round 1 不得回流 ⇒ 否则 `artifacts>0` ⇒ 洗绿 no_work_evidence）
    const inWindow = readObservations(repo, watermark)
    expect(inWindow.map((o) => o.sha)).toEqual([sha2])
    expect(readObservations(repo).length, "不带游标 = 全量历史（用于排障）").toBe(2)
  })

  test("窗口切片的**语义**：上一轮产物不进本轮 A ⇒ 本轮 artifacts 为 0", () => {
    const repo = mkRepo()
    write(repo, "r1.txt", "R1\n")
    const sha1 = commit(repo, "round 1")
    appendObservation({ workRoot: repo, sessionID: OWN, sha: sha1, paths: ["r1.txt"], at: Date.now() })
    const watermark = observationWatermark(repo)
    const r = attributeChanges({
      sessionID: OWN,
      beforePaths: gitStatusPathsZ(repo),
      afterPaths: gitStatusPathsZ(repo),
      observed: readObservations(repo, watermark),
      treeDiffPaths: [],
    })
    expect(r.attributable, "本轮零工作 ⇒ A 为空 ⇒ 不得被上一轮的产物顶成非空").toEqual([])
    expect(r.unattributable).toEqual([])
  })
})

describe("G3 未跟踪路径必须展开（--untracked-files=all）", () => {
  test("未跟踪目录里的文件**逐个**出现（而不是折叠成 `dir/`）", () => {
    const repo = mkRepo()
    write(repo, "dir/old.txt", "OLD\n")
    const paths = gitStatusPathsZ(repo)
    expect(paths, "未跟踪目录必须展开 ⇒ 否则路径级过滤挡不住 `dir/old.txt`").toContain("dir/old.txt")
    expect(paths, "不得出现折叠形态 `dir/`").not.toContain("dir/")
  })

  test("委托前就脏的**未跟踪目录**文件被一并提交 ⇒ 不得回流进 A / U", () => {
    const repo = mkRepo()
    const base = head(repo)
    write(repo, "dir/old.txt", "OLD\n")
    const beforePaths = gitStatusPathsZ(repo)
    write(repo, "new.txt", "NEW\n")
    const sha = commit(repo, "work: 提交产物")
    const r = attributeChanges({
      sessionID: OWN,
      beforePaths,
      afterPaths: gitStatusPathsZ(repo),
      observed: [observe(repo, OWN, sha)],
      treeDiffPaths: gitTreeDiffPaths(repo, base),
    })
    expect(r.attributable).toContain("new.txt")
    expect(r.attributable, "委托前就脏的未跟踪目录文件不得回流").not.toContain("dir/old.txt")
    expect(r.unattributable).not.toContain("dir/old.txt")
  })
})

describe("G7 路径不得被 trim（合法首尾空格）", () => {
  test("含首尾空格的文件名在状态集与提交路径里原样保留", () => {
    const repo = mkRepo()
    const name = " a.txt "
    write(repo, name, "SPACED\n")
    const paths = gitStatusPathsZ(repo)
    expect(paths, "状态集不得 trim 路径").toContain(name)
    const sha = commit(repo, "spaced")
    expect(gitCommitPaths(repo, sha), "提交路径不得 trim 路径").toContain(name)
  })
})


// ════════════════════════════════════════════════════════════════
// W6 守卫（`docs/architecture/host-write-inventory.md`）：观测目录 env 不得落在该仓 workRoot 内
// ════════════════════════════════════════════════════════════════

describe("W6 · 观测目录 env 不得落在该仓 workRoot 内", () => {
  function withObsDir(value: string | undefined, fn: () => void): void {
    const prev = process.env.RDDF_COMMIT_OBSERVATIONS_DIR
    if (value === undefined) delete process.env.RDDF_COMMIT_OBSERVATIONS_DIR
    else process.env.RDDF_COMMIT_OBSERVATIONS_DIR = value
    try {
      fn()
    } finally {
      if (prev === undefined) delete process.env.RDDF_COMMIT_OBSERVATIONS_DIR
      else process.env.RDDF_COMMIT_OBSERVATIONS_DIR = prev
    }
  }

  test("env 指向 workRoot 内 ⇒ 观测文件**不落在仓内**（改用默认仓外目录）", () => {
    const repo = mkdtempSync(path.join(tmpdir(), "obs-guard-repo-"))
    try {
      withObsDir(path.join(repo, ".obs"), () => {
        const p = observationStorePath(repo)
        expect(p.startsWith(path.join(repo, ".obs"))).toBe(false)
        expect(p.includes(`${repo}${path.sep}`)).toBe(false)
      })
    } finally {
      rmSync(repo, { recursive: true, force: true })
    }
  })

  test("env 指向 workRoot 外 ⇒ 照用（测试隔离缝仍有效）", () => {
    const repo = mkdtempSync(path.join(tmpdir(), "obs-guard-repo-"))
    const outside = mkdtempSync(path.join(tmpdir(), "obs-guard-out-"))
    try {
      withObsDir(outside, () => {
        const p = observationStorePath(repo)
        expect(p.startsWith(outside)).toBe(true)
      })
    } finally {
      rmSync(repo, { recursive: true, force: true })
      rmSync(outside, { recursive: true, force: true })
    }
  })
})

describe("AC20 · 去重口径：同一路径在多路来源同时出现只计一次", () => {
  // 同一条路径可以同时来自「工作树差集」与「本 session 的提交观测」（典型：后端改完文件
  // 既提交、又留下未提交的二次修改）；也可以同时来自「树差分」与「他人观测」。
  // 若不去重，`artifacts` 会被同一文件重复抬高，U 侧也会出现重复噪声。
  test("A 侧：路径同时在 afterPaths 与自己的提交观测里 ⇒ 只出现一次", () => {
    const r = attributeChanges({
      sessionID: "ses_me",
      beforePaths: [],
      afterPaths: ["src/a.ts"],
      observed: [{ sessionID: "ses_me", sha: "sha1", paths: ["src/a.ts"], at: 1, reachable: true }],
      treeDiffPaths: ["src/a.ts"],
    })
    expect(r.attributable).toEqual(["src/a.ts"])
    expect(r.unattributable).toEqual([])
  })

  test("A 侧：同一条观测内路径重复 / 多条观测重叠 ⇒ 只出现一次", () => {
    const r = attributeChanges({
      sessionID: "ses_me",
      beforePaths: [],
      afterPaths: [],
      observed: [
        { sessionID: "ses_me", sha: "sha1", paths: ["src/a.ts", "src/a.ts"], at: 1, reachable: true },
        { sessionID: "ses_me", sha: "sha2", paths: ["src/a.ts"], at: 2, reachable: true },
      ],
      treeDiffPaths: ["src/a.ts"],
    })
    expect(r.attributable).toEqual(["src/a.ts"])
  })

  test("U 侧：路径同时在树差分与「他人观测」里 ⇒ 只出现一次", () => {
    const r = attributeChanges({
      sessionID: "ses_me",
      beforePaths: [],
      afterPaths: [],
      observed: [{ sessionID: "ses_other", sha: "sha9", paths: ["src/b.ts"], at: 1, reachable: true }],
      treeDiffPaths: ["src/b.ts"],
    })
    expect(r.attributable).toEqual([])
    expect(r.unattributable).toEqual(["src/b.ts"])
  })
})

describe("V6/AC6 beforeSet 路径级漏报（characterization，不计入污染已闭合证据）", () => {
  test("前置脏（已跟踪脏）路径在窗口内被真实修改但未提交 ⇒ 仍被 A/U 吞掉（漏报）", () => {
    const repo = mkRepo()
    // baseline: tracked clean file
    write(repo, "tracked.txt", "base\n")
    commit(repo, "base")
    const base = head(repo)
    // 委托前：该文件已变脏（前置脏）
    write(repo, "tracked.txt", "dirty-before-window\n")
    const beforePaths = gitStatusPathsZ(repo)
    expect(beforePaths).toContain("tracked.txt")
    // 窗口内：后端真实修改了同一路径（内容不同于 before）
    write(repo, "tracked.txt", "changed-by-backend-in-window\n")
    const observed: CommitObservation[] = []
    const r = attributeChanges({
      sessionID: "ses_own_v6",
      beforePaths,
      afterPaths: gitStatusPathsZ(repo),
      observed,
      treeDiffPaths: gitTreeDiffPaths(repo, base),
    })
    // characterization：路径级过滤导致真实交付漏报（不是“内容未变”）
    expect(r.attributable).not.toContain("tracked.txt")
    expect(r.unattributable).not.toContain("tracked.txt")
  })

  test("前置脏（未跟踪）路径在窗口内被后端修改并提交 ⇒ 仍被 A/U 吞掉（漏报）", () => {
    const repo = mkRepo()
    const base = head(repo)
    // 委托前：未跟踪脏文件
    write(repo, "pre.txt", "pre\n")
    const beforePaths = gitStatusPathsZ(repo)
    expect(beforePaths).toContain("pre.txt")
    // 窗口内：后端修改并提交（真实交付）
    write(repo, "pre.txt", "pre+backend\n")
    write(repo, "other.txt", "other\n")
    const sha = commit(repo, "work")
    const observed: CommitObservation[] = [observe(repo, "ses_own_v6", sha)]
    const r = attributeChanges({
      sessionID: "ses_own_v6",
      beforePaths,
      afterPaths: gitStatusPathsZ(repo),
      observed,
      treeDiffPaths: gitTreeDiffPaths(repo, base),
    })
    expect(r.attributable).toContain("other.txt")
    // characterization：前置脏路径即使被后端真实修改+提交，也因 beforeSet 路径级过滤漏报
    expect(r.attributable).not.toContain("pre.txt")
    expect(r.unattributable).not.toContain("pre.txt")
  })
})
