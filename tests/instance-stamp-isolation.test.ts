/**
 * `ADR-host-control-state-evidence-isolation` 的 V1 / V2 / V3 hermetic 夹具。
 *
 * 覆盖：
 * - V1「阶段 × 布局」期望矩阵（切换期标准布局 / 扩展期 / fallback 可见布局 / 混合版本 / 非 git / symlink）
 * - V2 防 beforeSet 空判（旧戳四前置态 + 零交付委托仍 artifacts=0 / no_work_evidence=true）
 * - V3 判别力与功能不退化（① 未提交/已提交两例仍进 out_of_scope_files、⑥ 跨 host 残戳清理、退出接线）
 *
 * ⚠ 文件名**故意不叫** `tests/instance-stamps.test.ts` —— 那条路径是 rollback registry 里
 * `exempt(not-implemented)` 条目的 watch 路径（M3 要求「watch 每条当前都不存在」）⇒
 * 在 registry 条目迁出 exempt 之前**不得**创建它。
 *
 * 运行：bun test tests/instance-stamp-isolation.test.ts
 */
import { afterAll, describe, expect, test } from "bun:test"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { execFileSync } from "node:child_process"
import { tmpdir } from "node:os"
import path from "node:path"

import {
  canonicalRoot,
  changedSince,
  detectForeignInstances,
  ensureInstanceStamp,
  outOfScopeFiles,
  removeInstanceStamp,
  resolveInstanceStampTarget,
  summarizeDelivery,
} from "../lib/delegate-core.ts"
import {
  attributeChanges,
  gitCommitPaths,
  gitStatusPathsZ,
  gitTreeDiffPaths,
  type CommitObservation,
} from "../lib/delegate-commit-attribution.ts"

const TMP = mkdtempSync(path.join(tmpdir(), "instance-stamp-iso-"))

afterAll(() => {
  try {
    rmSync(TMP, { recursive: true, force: true })
  } catch {
    /* 清理失败不影响结论 */
  }
})

const GIT_ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" }

function git(args: string[], cwd: string): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", env: GIT_ENV, stdio: ["ignore", "pipe", "ignore"] }).trim()
}

function mkRepo(name: string): string {
  const dir = path.join(TMP, name)
  mkdirSync(dir, { recursive: true })
  git(["init", "-q"], dir)
  git(["config", "user.email", "t@t.com"], dir)
  git(["config", "user.name", "t"], dir)
  writeFileSync(path.join(dir, "README.md"), "hello\n")
  git(["add", "-A"], dir)
  git(["commit", "-qm", "init", "--no-gpg-sign"], dir)
  return dir
}

/** 阶段配置（D2）：`<stateRoot>/.rddf/state/instance-stamp-phase` 一行。 */
function setPhase(stateRoot: string, phase: "extension" | "cutover"): void {
  const dir = path.join(stateRoot, ".rddf", "state")
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, "instance-stamp-phase"), phase + "\n")
}

function legacyDir(stateRoot: string): string {
  return path.join(stateRoot, ".rddf", "state")
}

function stampFiles(dir: string): string[] {
  try {
    return readdirSync(dir).filter((f) => f.startsWith(".instance-") && f.endsWith(".json")).sort()
  } catch {
    return []
  }
}

function writeStamp(dir: string, name: string, body: Record<string, unknown>): string {
  mkdirSync(dir, { recursive: true })
  const file = path.join(dir, name)
  writeFileSync(file, JSON.stringify(body) + "\n")
  return file
}

function statusOf(repo: string): string[] {
  return gitStatusPathsZ(repo)
}

// ───────────────────────────── V1 期望矩阵 ─────────────────────────────

describe("V1 实例戳污染「阶段 × 布局」矩阵", () => {
  test("切换期 · 标准布局：写新位置（确有写）且写入集合 ∩ git status = ∅", () => {
    const repo = mkRepo("v1-cutover")
    setPhase(repo, "cutover")
    const before = statusOf(repo)

    const health = ensureInstanceStamp(repo)
    expect(health.instance_stamp_degraded).toBe(false)
    expect(health.phase).toBe("cutover")
    const newDir = path.join(repo, ".git", "info", "rddf-instance-stamps")
    expect(realpathSync(health.writeDir)).toBe(realpathSync(newDir))

    // 落点断言（不得只判「不可见」）：新位置**确有**戳
    expect(stampFiles(newDir).length).toBe(1)
    // 旧位置**没有**新增写
    expect(stampFiles(legacyDir(repo)).filter((f) => f.includes("-cutover-"))).toEqual([])
    // 实际写入集合 ∩ git status = ∅
    const after = statusOf(repo)
    expect(after.filter((p) => p.includes(".instance-"))).toEqual([])
    expect(after).toEqual(before)
  })

  test("扩展期：旧位置**确有**新增写（残余如实）且新位置**无**写", () => {
    const repo = mkRepo("v1-extension")
    setPhase(repo, "extension")
    const health = ensureInstanceStamp(repo)
    expect(health.phase).toBe("extension")
    expect(health.instance_stamp_degraded).toBe(false)
    expect(realpathSync(health.writeDir)).toBe(realpathSync(legacyDir(repo)))
    // 残余如实存在（旧位置确有写）
    expect(stampFiles(legacyDir(repo)).length).toBe(1)
    // 新位置无写
    const newDir = path.join(repo, ".git", "info", "rddf-instance-stamps")
    expect(stampFiles(newDir)).toEqual([])
    // 且残余是 Git 可见的（版本化 .gitignore 未覆盖该路径）⇒ 污染面真实存在
    expect(statusOf(repo).some((p) => p.includes(".instance-"))).toBe(true)
  })

  test("fallback（非标准可见布局）：继续写旧路径 + 健康状态 instance_stamp_degraded 可见", () => {
    const repo = path.join(TMP, "v1-visible")
    mkdirSync(repo, { recursive: true })
    // separate-git-dir 指到**仓内**路径 ⇒ common dir 落在 worktree 可见区域
    git(["init", "-q", "--separate-git-dir", path.join(repo, ".gitdata")], repo)
    git(["config", "user.email", "t@t.com"], repo)
    git(["config", "user.name", "t"], repo)
    writeFileSync(path.join(repo, "README.md"), "hello\n")
    git(["add", "-A"], repo)
    git(["commit", "-qm", "init", "--no-gpg-sign"], repo)

    const health = ensureInstanceStamp(repo)
    expect(health.instance_stamp_degraded).toBe(true)
    expect(health.reason).toBe("visible-layout")
    expect(realpathSync(health.writeDir)).toBe(realpathSync(legacyDir(repo)))
    // 继续写旧路径（戳照写，判活语义不变）
    expect(stampFiles(legacyDir(repo)).length).toBe(1)
    // 该布局下污染**未消除**（如实登记）
    expect(statusOf(repo).some((p) => p.includes(".instance-"))).toBe(true)
  })

  test("混合版本：升级前旧版看不到新位置戳（characterization）；扩展期实例看得到切换期实例的新戳", () => {
    const repo = mkRepo("v1-mixed")
    setPhase(repo, "extension") // 本实例 = 扩展期（仍写旧、已具备双读）
    const target = resolveInstanceStampTarget(repo)
    const newDir = path.join(repo, ".git", "info", "rddf-instance-stamps")

    // 模拟「切换期实例」写在**新位置**的一枚戳（跨 host ⇒ 判活保守视为存活）
    writeStamp(newDir, ".instance-other-host-987654.json", { pid: 987654, host: "other-host", started_at: "x" })
    // 本实例（扩展期）自己的戳 ⇒ 写旧位置
    ensureInstanceStamp(repo)

    // ① 扩展期实例**看得到**新位置的戳 ⇒ 合并读 ⇒ 触发多实例
    expect(target.readDirs).toContain(newDir)
    expect(detectForeignInstances(repo)).toBe(true)

    // ② 升级前旧版**只扫旧目录** ⇒ 看不到新位置的戳（过渡残余，characterization）
    const legacyOnly = stampFiles(legacyDir(repo))
    expect(legacyOnly.some((f) => f.includes("other-host"))).toBe(false)
  })

  test("非 git 目录：无 Git 证据面 ⇒ 落点可解析 + 戳确实存在 + 读取判活可用", () => {
    const dir = path.join(TMP, "v1-nongit")
    mkdirSync(legacyDir(dir), { recursive: true })
    const target = resolveInstanceStampTarget(dir)
    expect(target.degraded).toBe(false)
    expect(target.reason).toBe("non-git")
    expect(realpathSync(target.writeDir)).toBe(realpathSync(legacyDir(dir)))

    const health = ensureInstanceStamp(dir)
    expect(health.instance_stamp_degraded).toBe(false)
    const files = stampFiles(legacyDir(dir))
    expect(files.length).toBe(1)
    // 戳内容可读（pid / host / started_at）
    const body = JSON.parse(readFileSync(path.join(legacyDir(dir), files[0]), "utf8"))
    expect(body.pid).toBe(process.pid)
    expect(typeof body.host).toBe("string")
    // 判活可用：单实例 ⇒ 非多实例；追加一枚跨 host 戳 ⇒ 多实例
    expect(detectForeignInstances(dir)).toBe(false)
    writeStamp(legacyDir(dir), ".instance-remote-424242.json", { pid: 424242, host: "remote-host", started_at: "x" })
    expect(detectForeignInstances(dir)).toBe(true)
  })

  test("symlink 布局：realpath 归一后落点仍不可见（不得只靠 path.resolve）", () => {
    const repo = mkRepo("v1-symlink-target")
    const link = path.join(TMP, "v1-symlink")
    symlinkSync(repo, link)
    setPhase(repo, "cutover")

    const target = resolveInstanceStampTarget(link)
    const expectedNew = path.join(repo, ".git", "info", "rddf-instance-stamps")
    // 落点与目标仓的 .git/info 是**同一物理目录**（git 解析别名 ⇒ 不因别名造出第二份落点）
    expect(path.resolve(target.writeDir)).toBe(path.resolve(expectedNew))

    const health = ensureInstanceStamp(link)
    expect(health.instance_stamp_degraded).toBe(false)
    // 写入后再按 realpath 归一比较（目录此时已存在）
    expect(realpathSync(target.writeDir)).toBe(realpathSync(expectedNew))
    expect(stampFiles(expectedNew).length).toBe(1)
    // Git 不可见：经链接路径与真实路径看 status 都看不到戳
    expect(statusOf(repo).some((p) => p.includes(".instance-"))).toBe(false)
    expect(statusOf(link).some((p) => p.includes(".instance-"))).toBe(false)
    // 扩展期（旧位置）经别名解析后仍指向**同一物理目录**（不因别名造出第二份落点）
    setPhase(repo, "extension")
    const legacyTarget = resolveInstanceStampTarget(link)
    expect(realpathSync(legacyTarget.writeDir)).toBe(realpathSync(legacyDir(repo)))
  })

  test("反向证据面（linked worktree）：共享 stateRoot 的主仓与该后端 workRoot 都看不到戳", () => {
    const main = mkRepo("v1-reverse-main")
    const wt = path.join(TMP, "v1-reverse-wt")
    git(["worktree", "add", "-q", "-b", "wt1", wt], main)
    setPhase(main, "cutover")

    // canonicalRoot：linked worktree ⇒ stateRoot = 主仓、workRoot = 该 worktree
    const roots = canonicalRoot(wt)
    expect(roots.stateRoot).toBe(path.resolve(main))
    expect(roots.workRoot).toBe(path.resolve(wt))

    const target = resolveInstanceStampTarget(roots.stateRoot)
    expect(path.resolve(target.writeDir)).toBe(path.resolve(path.join(main, ".git", "info", "rddf-instance-stamps")))

    const health = ensureInstanceStamp(roots.stateRoot)
    expect(health.instance_stamp_degraded).toBe(false)
    expect(stampFiles(path.join(main, ".git", "info", "rddf-instance-stamps")).length).toBe(1)

    // 反向证据面：主仓的 git status 与该后端 worktree 的 git status 都**看不到**戳
    expect(statusOf(main).some((p) => p.includes(".instance-"))).toBe(false)
    expect(statusOf(wt).some((p) => p.includes(".instance-"))).toBe(false)
  })
})

// ───────────────────────────── V2 防 beforeSet 空判 ─────────────────────────────

describe("V2 防 beforeSet 空判：旧戳四前置态（切换期 · 标准布局）", () => {
  const preStates = ["不存在", "未跟踪已存在", "已跟踪干净", "已跟踪脏"] as const

  for (const pre of preStates) {
    test(`旧戳「${pre}」⇒ 旧目录无新增 + 既有内容与 mtime 不变 + 新戳确实生成`, () => {
      const repo = mkRepo(`v2-${pre}`)
      setPhase(repo, "cutover")
      const legacy = legacyDir(repo)
      mkdirSync(legacy, { recursive: true })

      const preFiles: string[] = []
      if (pre !== "不存在") {
        const name = ".instance-oldhost-111111.json"
        writeStamp(legacy, name, { pid: 111111, host: "oldhost", started_at: "2020-01-01T00:00:00.000Z" })
        preFiles.push(name)
        if (pre === "已跟踪干净" || pre === "已跟踪脏") {
          git(["add", "-f", `.rddf/state/${name}`], repo)
          git(["commit", "-qm", "track old stamp", "--no-gpg-sign"], repo)
        }
        if (pre === "已跟踪脏") {
          writeFileSync(path.join(legacy, name), JSON.stringify({ pid: 111111, host: "oldhost", started_at: "dirty" }) + "\n")
        }
      }

      // 前置快照：文件名 + 内容 + mtime
      const beforeList = stampFiles(legacy)
      const beforeMeta = new Map<string, { content: string; mtimeMs: number }>()
      for (const f of beforeList) {
        const p = path.join(legacy, f)
        beforeMeta.set(f, { content: readFileSync(p, "utf8"), mtimeMs: statSync(p).mtimeMs })
      }
      const statusBefore = statusOf(repo)

      const health = ensureInstanceStamp(repo)
      expect(health.phase).toBe("cutover")

      // 旧目录**没有新增文件**
      expect(stampFiles(legacy)).toEqual(beforeList)
      // 既有文件内容与 mtime 不变
      for (const [f, meta] of beforeMeta) {
        const p = path.join(legacy, f)
        expect(readFileSync(p, "utf8")).toBe(meta.content)
        expect(statSync(p).mtimeMs).toBe(meta.mtimeMs)
      }
      // 新戳确实生成（新位置）
      const newDir = path.join(repo, ".git", "info", "rddf-instance-stamps")
      expect(stampFiles(newDir).length).toBe(1)
      // 未引入新的 git 可见实例戳路径
      const statusAfter = statusOf(repo)
      expect(statusAfter.filter((p) => p.includes(".instance-") && !statusBefore.includes(p))).toEqual([])
    })
  }

  test("零交付委托：切���期仍 artifacts=0 / no_work_evidence=true（扩展期同链会抬高 artifacts ⇒ 判别力）", () => {
    const roleOpening = [{ type: "assistant", content: [{ type: "text", text: "【角色: builder | source: user】我开始实施。" }] }]

    // ── 扩展期（仍写旧位置）：同样的链路会看到戳 ⇒ artifacts 抬高（可判别力证明） ──
    const ext = mkRepo("v2-zero-extension")
    setPhase(ext, "extension")
    const extBefore = statusOf(ext)
    ensureInstanceStamp(ext) // 窗口内的宿主写入（戳落在旧位置 ⇒ Git 可见）
    const extAfter = statusOf(ext)
    const extChanged = changedSince(extBefore, extAfter)
    expect(extChanged.some((p) => p.includes(".instance-"))).toBe(true)
    const extDelivery = summarizeDelivery(roleOpening, extChanged)
    expect(extDelivery.artifacts).toBeGreaterThan(0)
    expect(extDelivery.no_work_evidence).toBe(false)

    // ── 切换期（写新位置）：同一链路零交付 ⇒ artifacts=0 / no_work_evidence=true ──
    const cut = mkRepo("v2-zero-cutover")
    setPhase(cut, "cutover")
    const before = statusOf(cut)
    ensureInstanceStamp(cut) // 窗口内的宿主写入（戳落在 .git/info ⇒ Git 不可见）
    const after = statusOf(cut)
    const changed = changedSince(before, after)
    expect(changed).toEqual([])
    const attribution = attributeChanges({
      sessionID: "ses_v2_zero",
      beforePaths: before,
      afterPaths: after,
      observed: [],
      treeDiffPaths: gitTreeDiffPaths(cut, git(["rev-parse", "HEAD"], cut)),
    })
    expect(attribution.attributable).toEqual([])
    expect(attribution.unattributable).toEqual([])
    const delivery = summarizeDelivery(roleOpening, attribution.attributable)
    expect(delivery.artifacts).toBe(0)
    expect(delivery.no_work_evidence).toBe(true)
    expect(outOfScopeFiles(cut, ["README.md"], attribution.attributable)).toEqual([])
  })
})

// ───────────────────────────── V3 判别力与功能不退化 ─────────────────────────────

describe("V3 判别力与功能不退化", () => {
  test("① 后端自行写旧实例戳路径（未提交 / 已提交两例）仍进 out_of_scope_files（无消费侧过滤）", () => {
    const repo = mkRepo("v3-01")
    const base = git(["rev-parse", "HEAD"], repo)
    const scope = ["src/"]

    // 未提交：后端在窗口内写旧戳路径
    const before = statusOf(repo)
    const legacy = legacyDir(repo)
    mkdirSync(legacy, { recursive: true })
    writeStamp(legacy, ".instance-backend-1.json", { pid: 1, host: "backend", started_at: "x" })
    const after = statusOf(repo)
    const attrUncommitted = attributeChanges({
      sessionID: "ses_v3_01",
      beforePaths: before,
      afterPaths: after,
      observed: [],
      treeDiffPaths: gitTreeDiffPaths(repo, base),
    })
    expect(attrUncommitted.attributable.some((p) => p.includes(".instance-"))).toBe(true)
    const oosUncommitted = outOfScopeFiles(repo, scope, attrUncommitted.attributable)
    expect(oosUncommitted.some((p) => p.includes(".instance-"))).toBe(true)

    // 已提交：后端把旧戳路径提交进仓
    writeFileSync(path.join(repo, "work.txt"), "w\n")
    git(["add", "-A"], repo)
    git(["commit", "-qm", "work", "--no-gpg-sign"], repo)
    const sha = git(["rev-parse", "HEAD"], repo)
    // 本后端 session 的提交观测（commit-observer 记录 ⇒ 归因键）
    const observed: CommitObservation[] = [
      { sessionID: "ses_v3_01", sha, paths: gitCommitPaths(repo, sha), at: Date.now(), reachable: true },
    ]
    const attrCommitted = attributeChanges({
      sessionID: "ses_v3_01",
      beforePaths: before,
      afterPaths: statusOf(repo),
      observed,
      treeDiffPaths: gitTreeDiffPaths(repo, base),
    })
    expect(attrCommitted.attributable.some((p) => p.includes(".instance-"))).toBe(true)
    expect(outOfScopeFiles(repo, scope, attrCommitted.attributable).some((p) => p.includes(".instance-"))).toBe(true)
  })

  test("⑥ 跨 host 残戳：清理只删自身 (host,pid)；跨 host 戳保留且判活保守视为存活", () => {
    const repo = mkRepo("v3-06")
    setPhase(repo, "cutover")
    const newDir = path.join(repo, ".git", "info", "rddf-instance-stamps")
    // 他机残戳
    const foreign = writeStamp(newDir, ".instance-remote-999999.json", { pid: 999999, host: "remote-host", started_at: "x" })
    // 本进程戳
    ensureInstanceStamp(repo)
    expect(stampFiles(newDir).length).toBe(2)
    // 跨 host ⇒ 保守视为存活 ⇒ 多实例
    expect(detectForeignInstances(repo)).toBe(true)

    removeInstanceStamp(repo)
    // 只删自身 ⇒ 他机残戳仍在
    expect(existsSync(foreign)).toBe(true)
    expect(stampFiles(newDir)).toEqual([".instance-remote-999999.json"])
    // 旧位置存量戳不被自动删（本进程在 cutover 下不写旧位置）
    expect(stampFiles(legacyDir(repo))).toEqual([])
  })

  test("退出接线：进程退出后本进程戳被删除（子进程集成证据）", () => {
    const repo = mkRepo("v3-exit")
    setPhase(repo, "cutover")
    const child = path.join(TMP, "child-stamp.ts")
    const libPath = path.resolve(process.cwd(), "lib", "delegate-core.ts")
    writeFileSync(
      child,
      `import { ensureInstanceStamp } from ${JSON.stringify(libPath)}\n` +
        `const h = ensureInstanceStamp(process.argv[2])\n` +
        `console.log(JSON.stringify({ writeDir: h.writeDir }))\n`,
    )
    const out = execFileSync(process.execPath, [child, repo], { encoding: "utf8", env: GIT_ENV }).trim()
    const { writeDir } = JSON.parse(out) as { writeDir: string }
    // 子进程退出后 ⇒ 本进程戳已被 exit 钩子删除
    expect(stampFiles(writeDir)).toEqual([])
  })
})
