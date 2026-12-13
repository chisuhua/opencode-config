/**
 * 未声明仓的 **commit 留痕**（change `unmanifested-commit-gate-trace`）。
 *
 * 判据真源：`openspec/changes/unmanifested-commit-gate-trace/proposal.md` 的 AC1–AC4。
 * ADR 真源：`ADR-commit-verification-gate` 的 **D3**（未声明 ⇒ 不设门禁，**不改**）+ **D6**（坏声明 ⇒ fail-closed）
 *          + **D9②** 的「事实性补登」先例（检测 ≠ 拦截）。
 *          + **SU 2026-12-11**（留痕落点迁 `<git-common-dir>/info/` —— 写工作树会进入 `delegate` 的交付证据面）。
 *
 * 三条不变式（本文件即它们的回归）：
 * 1. **未声明**（`decl === null` 且无 `error`）⇒ 账本一行 `未声明 …` + **放行**（D3）；
 * 2. **声明不可用**（`error` 非空）⇒ 账本一行 `声明不可用 …` + **照旧拒**（D6 —— 坏的声明 ≠ 未声明）；
 * 3. **尽力而为**：写不进账本 ⇒ 静默，**绝不影响判定**。
 *
 * ⚠ **SU 2026-12-11 的落点纪律**（本文件的 V26① 前置态矩阵）：
 * 留痕**只**写 `<git-common-dir>/info/commit-gate-notices.jsonl`；
 * **工作树内的旧路径 `.rddf/state/commit-gate-notices.jsonl` 一律不得被创建或追加**。
 * ⇒ 四种前置态（无遗留 / 未跟踪且已存在 / 已跟踪且干净 / 已跟踪且委托前已 dirty）都要测：
 * **dirty 态最易漏** —— 它被 `beforeSet` 过滤 ⇒ 只看交付字段会「全绿而留痕仍写旧位置」。
 *
 * ⚠ 这些用例**直接驱动插件源码的三条分支**（导出注入点）：宿主里跑真实 `git commit` 需要真宿主，
 * 而判据是「留痕写没写 / 判没判」，故以**纯函数 + 真实临时仓**覆盖（不伪造宿主）。
 * ⚠ 夹具必须是**真 git 仓**：新落点靠 `git rev-parse --git-common-dir` 定位 ⇒ 非 git 目录**没有**账本。
 */
import { describe, expect, mock, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"

// ⚠ 宿主的 `@opencode/plugin` 是**宿主内建模块**（本地装不上）⇒ 与既有插件测试同样的恒等替身，
//   且必须**先 mock、再动态 import**（静态 import 会被提升到 mock 之前）。
mock.module("@opencode/plugin", () => ({ Plugin: { define: (x: any) => x } }))

const PLUGIN_PATH = path.resolve(import.meta.dir, "..", "plugins", "commit-gate.ts")
const mod: any = await import(PLUGIN_PATH)
const { appendNotice, noticeLineForUndeclared, LEGACY_NOTICE_LEDGER, noticeLedgerPath, readDeclarationOrError } = mod

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim()
}

/** **真 git 仓**（新落点靠 `--git-common-dir` 定位 ⇒ 非 git 目录没有账本）。 */
function repo(): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "cg-undeclared-"))
  git(root, "init", "-q")
  git(root, "config", "user.email", "cg@test.local")
  git(root, "config", "user.name", "cg tester")
  writeFileSync(path.join(root, "seed.txt"), "seed\n", "utf8")
  git(root, "add", "-A")
  git(root, "commit", "-qm", "seed")
  return root
}

/** 账本内容（不存在 ⇒ 空串）。 */
function ledgerOf(root: string): string {
  const file = noticeLedgerPath(root)
  if (!file || !existsSync(file)) return ""
  return readFileSync(file, "utf8")
}

describe("D3 · 未声明 ⇒ 留痕且放行", () => {
  test("未声明仓：判定为「未声明」且账本可写一行", () => {
    const root = repo()
    const decl = readDeclarationOrError(root)
    expect(decl.decl).toBeNull()
    expect(decl.error).toBeUndefined()

    const line = noticeLineForUndeclared(decl)
    expect(line).toContain("未声明")
    expect(line).toContain("D3")

    appendNotice(root, line)
    expect(ledgerOf(root)).toContain("未声明")
  })
})

describe("D6 · 声明不可用 ⇒ 留痕但照旧拒", () => {
  test("解析失败的声明：error 非空 ⇒ 文案是「声明不可用」（不是「未声明」）", () => {
    const root = repo()
    mkdirSync(path.join(root, ".rddf"), { recursive: true })
    writeFileSync(path.join(root, ".rddf", "commit-gate.json"), "{not json", "utf8")

    const decl = readDeclarationOrError(root)
    expect(decl.decl).toBeNull()
    expect(decl.error).toBeTruthy()

    const line = noticeLineForUndeclared(decl)
    expect(line).toContain("声明不可用")
    expect(line).toContain("D6")
    expect(line).not.toContain("未声明 ⇒")
  })
})

describe("尽力而为 · 写不进账本也不影响判定", () => {
  test("账本路径被占成目录 ⇒ appendNotice 静默（不抛错）", () => {
    const root = repo()
    const file = noticeLedgerPath(root)!
    mkdirSync(path.dirname(file), { recursive: true })
    mkdirSync(file, { recursive: true }) // 目录占位 ⇒ appendFile 必失败
    expect(() => appendNotice(root, "未声明 ⇒ 三测")).not.toThrow()
  })

  test("账本目录不存在 ⇒ 自动创建后写入", () => {
    const root = repo()
    const file = noticeLedgerPath(root)!
    expect(existsSync(path.dirname(file))).toBe(true) // `.git/info` 默认存在
    appendNotice(root, "未声明 ⇒ x")
    expect(ledgerOf(root)).toContain("未声明")
  })
})

describe("D3/D6 · 已声明且合法 ⇒ 不留痕（不误报）", () => {
  test("合法声明：decl 非空、error 为空 ⇒ 不走留痕分支", () => {
    const root = repo()
    mkdirSync(path.join(root, ".rddf"), { recursive: true })
    writeFileSync(
      path.join(root, ".rddf", "commit-gate.json"),
      JSON.stringify({ verify_commands: [["./test.sh"]] }),
      "utf8",
    )
    const decl = readDeclarationOrError(root)
    expect(decl.decl).not.toBeNull()
    expect(decl.error).toBeUndefined()
    expect(existsSync(noticeLedgerPath(root)!)).toBe(false)
  })
})

// ════════════════════════════════════════════════════════════════
// SU 2026-12-11 · V26①：工作树内的**旧路径**一律不得被创建 / 追加
// （四种前置态都测；dirty 态最易漏 —— 只看交付字段会全绿）
// ════════════════════════════════════════════════════════════════
describe("V26① · 旧工作树路径不得被创建 / 追加（四种前置态）", () => {
  test("前置态 ①「无遗留文件」：旧路径不被创建，新账本收到 notice", () => {
    const root = repo()
    const legacy = path.join(root, LEGACY_NOTICE_LEDGER)
    expect(existsSync(legacy)).toBe(false)

    appendNotice(root, "未声明 ⇒ notice-1")
    expect(existsSync(legacy)).toBe(false) // ⚠ 旧路径不得出现
    expect(ledgerOf(root)).toContain("notice-1")
  })

  test("前置态 ②「未跟踪且已存在」：旧文件**字节不变**，notice 进新账本", () => {
    const root = repo()
    const legacy = path.join(root, LEGACY_NOTICE_LEDGER)
    mkdirSync(path.dirname(legacy), { recursive: true })
    writeFileSync(legacy, "旧内容\n", "utf8")
    const before = statSync(legacy).size

    appendNotice(root, "未声明 ⇒ notice-2")
    expect(statSync(legacy).size).toBe(before) // ⚠ 不得被追加
    expect(readFileSync(legacy, "utf8")).toBe("旧内容\n")
    expect(ledgerOf(root)).toContain("notice-2")
  })

  test("前置态 ③「已跟踪且干净」：旧文件**字节不变**，notice 进新账本", () => {
    const root = repo()
    const legacy = path.join(root, LEGACY_NOTICE_LEDGER)
    mkdirSync(path.dirname(legacy), { recursive: true })
    writeFileSync(legacy, "旧内容\n", "utf8")
    git(root, "add", "-A")
    git(root, "commit", "-qm", "track legacy ledger")
    const before = statSync(legacy).size

    appendNotice(root, "未声明 ⇒ notice-3")
    expect(statSync(legacy).size).toBe(before) // ⚠ 不得被追加
    expect(ledgerOf(root)).toContain("notice-3")
  })

  test("前置态 ④「已跟踪且已 dirty」：旧文件**字节不变**，notice 进新账本", () => {
    const root = repo()
    const legacy = path.join(root, LEGACY_NOTICE_LEDGER)
    mkdirSync(path.dirname(legacy), { recursive: true })
    writeFileSync(legacy, "旧内容\n", "utf8")
    git(root, "add", "-A")
    git(root, "commit", "-qm", "track legacy ledger")
    writeFileSync(legacy, "旧内容 + 手工改动\n", "utf8") // 委托前已 dirty
    const before = statSync(legacy).size

    appendNotice(root, "未声明 ⇒ notice-4")
    expect(statSync(legacy).size).toBe(before) // ⚠ 最易漏的一态
    expect(ledgerOf(root)).toContain("notice-4")
  })
})

describe("V26④ · linked worktree 共享同一账本，prune 后仍可读", () => {
  test("主仓与 worktree 写同一个账本文件；worktree prune 后账本仍可读", () => {
    const root = repo()
    const wt = path.join(path.dirname(root), path.basename(root) + "-wt")
    git(root, "worktree", "add", "-q", wt, "-b", "wt-branch")

    appendNotice(root, "未声明 ⇒ from-main")
    const mainFile = noticeLedgerPath(root)!
    const wtFile = noticeLedgerPath(wt)!
    expect(wtFile).toBe(mainFile) // ⚠ 共享同一账本（--git-common-dir 口径）
    expect(readFileSync(mainFile, "utf8")).toContain("from-main")

    appendNotice(wt, "未声明 ⇒ from-worktree")
    expect(readFileSync(mainFile, "utf8")).toContain("from-worktree")

    // prune 后账本仍在（per-clone，不是 per-worktree ⇒ 不会随 worktree 消失）
    git(root, "worktree", "remove", "--force", wt)
    git(root, "worktree", "prune")
    expect(existsSync(mainFile)).toBe(true)
    expect(readFileSync(mainFile, "utf8")).toContain("from-worktree")
  })
})

describe("不变式 · 账本落点不得落在工作树可见面内", () => {
  test("非 git 目录 ⇒ 拿不到落点 ⇒ 静默不写（不抛错）", () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "cg-nongit-"))
    expect(noticeLedgerPath(root)).toBeUndefined()
    expect(() => appendNotice(root, "未声明 ⇒ x")).not.toThrow()
    expect(existsSync(path.join(root, LEGACY_NOTICE_LEDGER))).toBe(false)
  })
})


// ════════════════════════════════════════════════════════════════
// V26⑥ · 不变式的机判：**以真实 `git status` 判定落点可见性**（不是布局启发式）
// ════════════════════════════════════════════════════════════════

describe("V26⑥ · 落点可见性以真实 git status 为准", () => {
  /**
   * 真实 `git status --porcelain -uall` 是否会列出该路径（= git 可见集合）。
   * ⚠ `git status --porcelain` 输出的是**仓相对路径** ⇒ 比较前须把绝对路径转成相对路径。
   */
  function visibleToGitStatus(root: string, abs: string): boolean {
    const out = execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], {
      cwd: root,
      encoding: "utf8",
    })
    const rel = path.relative(root, abs)
    return out
      .split("\n")
      .filter(Boolean)
      .some((line) => {
        const p = line.slice(3).trim()
        return p === rel || p.startsWith(`${rel}/`)
      })
  }

  test("标准布局：落点被采用，且真实 git status **看不见**它", () => {
    const root = repo()
    const file = noticeLedgerPath(root)!
    expect(file).toBe(path.join(root, ".git", "info", "commit-gate-notices.jsonl"))
    expect(visibleToGitStatus(root, file)).toBe(false) // git 对自己的元数据目录特殊排除
    appendNotice(root, "未声明 ⇒ 标准布局")
    expect(readFileSync(file, "utf8")).toContain("未声明")
    rmSync(root, { recursive: true, force: true })
  })

  test("--separate-git-dir 指**仓内** ⇒ 真实 git status **看得见**元数据目录 ⇒ 静默不写", () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "cg-sepgit-"))
    try {
      git(root, "init", "-q", "--separate-git-dir=./gd")
      git(root, "config", "user.email", "cg@test.local")
      git(root, "config", "user.name", "cg tester")
      writeFileSync(path.join(root, "seed.txt"), "seed\n", "utf8")
      git(root, "add", "-A")
      git(root, "commit", "-qm", "seed")

      // 该布局下 git 会把元数据目录当未跟踪文件列出 ⇒ 落点可见 ⇒ 不变式不满足 ⇒ **静默不写**
      expect(visibleToGitStatus(root, path.join(root, "gd"))).toBe(true) // 真 git 事实：可见
      expect(noticeLedgerPath(root)).toBeUndefined() // ⇒ 不给落点（不降级写工作树）
      appendNotice(root, "未声明 ⇒ 不该被写")
      expect(existsSync(path.join(root, "gd", "info", "commit-gate-notices.jsonl"))).toBe(false)
      expect(existsSync(path.join(root, ".rddf", "state", "commit-gate-notices.jsonl"))).toBe(false)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("`.git` 指向**仓外**（symlink）⇒ 落点仓外 ⇒ 被采用且 git status 看不见", () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "cg-symlink-"))
    const outside = mkdtempSync(path.join(os.tmpdir(), "cg-outside-git-"))
    try {
      git(outside, "init", "-q")
      git(outside, "config", "user.email", "cg@test.local")
      git(outside, "config", "user.name", "cg tester")
      writeFileSync(path.join(outside, "seed.txt"), "seed\n", "utf8")
      git(outside, "add", "-A")
      git(outside, "commit", "-qm", "seed")
      // 工作树：`.git` 指向仓外的真实 git dir（symlink 形态）
      symlinkSync(path.join(outside, ".git"), path.join(root, ".git"))
      writeFileSync(path.join(root, "seed.txt"), "seed\n", "utf8")

      const file = noticeLedgerPath(root)!
      expect(file.startsWith(outside)).toBe(true) // 落点在仓外
      expect(visibleToGitStatus(root, file)).toBe(false)
      appendNotice(root, "未声明 ⇒ symlink 布局")
      expect(readFileSync(file, "utf8")).toContain("未声明")
    } finally {
      rmSync(root, { recursive: true, force: true })
      rmSync(outside, { recursive: true, force: true })
    }
  })
})
