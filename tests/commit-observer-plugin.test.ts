/**
 * commit-observer **插件接线层**测试（`plugins/commit-observer.ts`）—— 真 git 仓库 + 真 hook 调用。
 *
 * ## 为什么需要这一层（oracle 指出）
 *
 * `tests/delegate-commit-attribution.test.ts` 的 6 个形态覆盖的是**纯函数**
 * （给定一条观测 ⇒ 归因是否正确），**没有覆盖观测插件本身**：真实的 `execute.before` /
 * `execute.after` 是否触发、unborn 仓的**首个提交**能否被观测、`checkout` 会不会被误记成提交、
 * 观测落在哪个桶（分桶根是否与消费侧一致）。
 *
 * ⇒ 「首个提交可见」「resume 不继承上一轮」这类**端到端性质**只有在这一层才能证明。
 *
 * ## 隔离
 *
 * 观测文件默认落**真实 HOME**（`~/.local/share/opencode/commit-observations/`）⇒ 本文件用
 * `RDDF_COMMIT_OBSERVATIONS_DIR` 指到临时目录 ⇒ 不写真实 HOME（与「测试禁写真实 HOME」一致）。
 */
import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

// 宿主的 `@opencode/plugin` 是内建模块（本地装不上）⇒ 恒等替身；被测文件一字未改。
mock.module("@opencode/plugin", () => ({ Plugin: { define: (x: any) => x } }))

import { canonicalRoot } from "../lib/delegate-core.ts"
import { observationStorePath, observationWatermark, readObservations } from "../lib/delegate-commit-attribution.ts"

const OBSERVER_PATH = path.resolve(import.meta.dir, "..", "plugins", "commit-observer.ts")

const DIRS: string[] = []
const SID = "ses_observer000000000000001"

let OBS_DIR = ""

beforeEach(() => {
  OBS_DIR = mkdtempSync(path.join(tmpdir(), "commit-obs-"))
  DIRS.push(OBS_DIR)
  process.env.RDDF_COMMIT_OBSERVATIONS_DIR = OBS_DIR
})

afterAll(() => {
  for (const d of DIRS) rmSync(d, { recursive: true, force: true })
  delete process.env.RDDF_COMMIT_OBSERVATIONS_DIR
})

function git(cwd: string, args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
}

/** 造一个真 git 仓（可选：是否先有一个提交）。 */
function makeRepo(withCommit = true): string {
  const dir = mkdtempSync(path.join(tmpdir(), "commit-obs-repo-"))
  DIRS.push(dir)
  git(dir, ["init", "-q", "-b", "main"])
  git(dir, ["config", "user.email", "t@example.com"])
  git(dir, ["config", "user.name", "t"])
  git(dir, ["config", "commit.gpgsign", "false"])
  if (withCommit) {
    writeFileSync(path.join(dir, "base.txt"), "base\n")
    git(dir, ["add", "-A"])
    git(dir, ["commit", "-qm", "base"])
  }
  return dir
}

/** 假宿主：捕获插件注册的 hook。 */
function makeCtx(dir: string) {
  const hooks: Record<string, Array<(e: any) => Promise<void>>> = {}
  return {
    hooks,
    ctx: {
      tool: {
        hook: async (name: string, fn: (e: any) => Promise<void>) => {
          ;(hooks[name] ??= []).push(fn)
        },
      },
      session: {
        get: async ({ sessionID }: any) => ({ location: { directory: dir }, id: sessionID }),
      },
    } as any,
  }
}

/** 装一次插件（每个用例一份 ⇒ hook 不串）。 */
async function install(dir: string) {
  const { ctx, hooks } = makeCtx(dir)
  const mod = await import(OBSERVER_PATH)
  await mod.default.setup(ctx)
  return hooks
}

/** 跑一轮「一次 shell 调用」：before → 真的执行命令 → after。 */
async function runCall(
  hooks: Record<string, Array<(e: any) => Promise<void>>>,
  dir: string,
  command: string,
  exec: (() => void) | null,
  status = "completed",
): Promise<void> {
  const callID = `call_${Math.random().toString(36).slice(2)}`
  await hooks["execute.before"]![0]!({ tool: "shell", sessionID: SID, id: callID, input: { command } })
  if (exec) exec()
  await hooks["execute.after"]![0]!({ tool: "shell", sessionID: SID, id: callID, status })
}

/** 读该 workRoot 的观测行（按 canonical workRoot 分桶）。 */
function readObservationRows(workRoot: string): any[] {
  const file = observationStorePath(workRoot)
  if (!existsSync(file)) return []
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim().length > 0)
    .map((l) => JSON.parse(l))
}

describe("commit-observer 插件接线层（真 git + 真 hook）", () => {
  test("G1：unborn 仓的**首个提交**必须被观测（原口径取不到 HEAD 前值 ⇒ 必然漏报）", async () => {
    const dir = makeRepo(false)
    const hooks = await install(dir)
    writeFileSync(path.join(dir, "first.txt"), "first\n")
    await runCall(hooks, dir, "git commit -am first", () => {
      git(dir, ["add", "-A"])
      git(dir, ["commit", "-qm", "first"])
    })
    const obs = readObservationRows(canonicalRoot(dir).workRoot)
    expect(obs.length).toBe(1)
    expect(obs[0].sessionID).toBe(SID)
    expect(obs[0].sha).toBe(git(dir, ["rev-parse", "HEAD"]).trim())
    expect(obs[0].paths).toContain("first.txt")
  })

  test("G4：`checkout` 到既有分支（HEAD 变了但**没有提交**）⇒ 不得被观测", async () => {
    const dir = makeRepo(true)
    git(dir, ["checkout", "-qb", "feature"])
    git(dir, ["checkout", "-q", "main"])
    const hooks = await install(dir)
    await runCall(hooks, dir, "git checkout feature", () => {
      git(dir, ["checkout", "-q", "feature"])
    })
    expect(readObservationRows(canonicalRoot(dir).workRoot).length).toBe(0)
  })

  test("G4：`reset --hard`（HEAD 变了但没有提交）⇒ 不得被观测", async () => {
    const dir = makeRepo(true)
    const base = git(dir, ["rev-parse", "HEAD"]).trim()
    writeFileSync(path.join(dir, "x.txt"), "x\n")
    git(dir, ["add", "-A"])
    git(dir, ["commit", "-qm", "second"])
    const hooks = await install(dir)
    await runCall(hooks, dir, "git reset --hard HEAD~1", () => {
      git(dir, ["reset", "-q", "--hard", "HEAD~1"])
    })
    const obs = readObservationRows(canonicalRoot(dir).workRoot)
    expect(obs.length).toBe(0)
    expect(git(dir, ["rev-parse", "HEAD"]).trim()).toBe(base)
  })

  test("G4：**失败的提交**（命令整体成功但提交没发生）⇒ 不得被观测", async () => {
    const dir = makeRepo(true)
    const hooks = await install(dir)
    await runCall(hooks, dir, "git commit -m x || true", () => {
      try {
        git(dir, ["commit", "-qm", "nothing"])
      } catch {
        /* 没有可提交的内容 ⇒ 提交失败 */
      }
    })
    expect(readObservationRows(canonicalRoot(dir).workRoot).length).toBe(0)
  })

  test("G4：**fast-forward** 的 `merge`（不产生提交，只把 HEAD 移到既有提交）⇒ 不得被观测", async () => {
    const dir = makeRepo(true)
    git(dir, ["checkout", "-qb", "feature"])
    writeFileSync(path.join(dir, "f.txt"), "f\n")
    git(dir, ["add", "-A"])
    git(dir, ["commit", "-qm", "feature work"])   // feature 比 main 多一个提交
    git(dir, ["checkout", "-q", "main"])            // main 未前进 ⇒ 默认 merge 是 fast-forward
    const hooks = await install(dir)
    await runCall(hooks, dir, "git merge feature", () => {
      git(dir, ["merge", "-q", "--ff-only", "feature"])
    })
    // ⇒ HEAD 变了（指向既有提交），但**没有新建提交** ⇒ 不得记观测
    //   （旧口径按「HEAD 变了 + 动作含 merge」⇒ 会把**既有侧线提交**记成本 session 的交付 ⇒ 假越界）
    expect(readObservationRows(canonicalRoot(dir).workRoot).length).toBe(0)
  })

  test("G4：**真合并**（`--no-ff`，确实新建了 merge commit）⇒ 要被观测", async () => {
    const dir = makeRepo(true)
    git(dir, ["checkout", "-qb", "feature"])
    writeFileSync(path.join(dir, "f.txt"), "f\n")
    git(dir, ["add", "-A"])
    git(dir, ["commit", "-qm", "feature work"])
    git(dir, ["checkout", "-q", "main"])
    writeFileSync(path.join(dir, "m.txt"), "m\n")
    git(dir, ["add", "-A"])
    git(dir, ["commit", "-qm", "main work"])        // main 也前进 ⇒ 默认 merge 会真合并
    const hooks = await install(dir)
    await runCall(hooks, dir, "git merge --no-ff feature", () => {
      git(dir, ["merge", "-q", "--no-ff", "--no-edit", "feature"])
    })
    const obs = readObservationRows(canonicalRoot(dir).workRoot)
    expect(obs.length).toBe(1)
    expect(obs[0].paths).toContain("f.txt")
  })

  test("G5：观测按 **canonical workRoot** 分桶（会话目录是仓内子目录时读写同桶）", async () => {
    const dir = makeRepo(true)
    const sub = path.join(dir, "pkg")
    mkdirSync(sub, { recursive: true })
    const hooks = await install(sub) // 会话目录 = 仓内子目录
    writeFileSync(path.join(sub, "s.txt"), "s\n")
    await runCall(hooks, sub, "git commit -am s", () => {
      git(dir, ["add", "-A"])
      git(dir, ["commit", "-qm", "sub work"])
    })
    // ⇒ 落在 **仓库根**的桶里（消费侧按 canonical workRoot 读 ⇒ 读得到）
    expect(readObservationRows(canonicalRoot(sub).workRoot).length).toBe(1)
    // ⇒ 而**不是**子目录自己的桶（否则消费侧按 workRoot 读 ⇒ 读不到 ⇒ 提交不可见）
    expect(readObservationRows(path.resolve(sub)).length).toBe(0)
  })

  test("G7：路径含首尾空格时**原样**保留（不得 trim）", async () => {
    const dir = makeRepo(true)
    const name = " a.txt "
    writeFileSync(path.join(dir, name), "spaced\n")
    const hooks = await install(dir)
    await runCall(hooks, dir, "git commit -am spaced", () => {
      git(dir, ["add", "-A"])
      git(dir, ["commit", "-qm", "spaced"])
    })
    const obs = readObservationRows(canonicalRoot(dir).workRoot)
    expect(obs.length).toBe(1)
    expect(obs[0].paths).toContain(name)
  })

  test("G2（插件级）：**第二轮零工作** ⇒ 本轮窗口**看不到**上一轮的观测（resume 不得继承 artifacts）", async () => {
    const dir = makeRepo(true)
    const hooks = await install(dir)
    // 第一轮：后端提交一次
    writeFileSync(path.join(dir, "r1.txt"), "R1\n")
    await runCall(hooks, dir, "git commit -am r1", () => {
      git(dir, ["add", "-A"])
      git(dir, ["commit", "-qm", "round 1"])
    })
    expect(readObservationRows(canonicalRoot(dir).workRoot).length).toBe(1)
    // 第二轮开始前取窗口游标（与 delegate 的接线同口径）
    const watermark = observationWatermark(canonicalRoot(dir).workRoot)
    // 第二轮：零工作（只读命令）
    await runCall(hooks, dir, "git status", () => {
      git(dir, ["status", "--porcelain"])
    })
    // ⇒ 本轮窗口内没有新观测 ⇒ 归因看到的 A 为空 ⇒ 不得继承上一轮的 artifacts
    const inWindow = readObservationRows(canonicalRoot(dir).workRoot).filter((_, i) => i >= 0)
    expect(readObservationRows(canonicalRoot(dir).workRoot).length, "全量仍是 1 条（历史保留）").toBe(1)
    expect(inWindow.length, "全量条数 = 历史条数（窗口切片由 readObservations(workRoot, fromOffset) 负责）").toBe(1)
    const scoped = readObservations(canonicalRoot(dir).workRoot, watermark)
    expect(scoped.length, "本轮窗口内无观测 ⇒ A 不得继承上一轮").toBe(0)
  })

  test("G3（Unicode）：观测文件含非 ASCII 时，**字节游标**仍能正确切到本轮", async () => {
    const dir = makeRepo(true)
    const hooks = await install(dir)
    // 第一轮：路径含中文
    const cn = "目录/文件.txt"
    mkdirSync(path.join(dir, "目录"), { recursive: true })
    writeFileSync(path.join(dir, cn), "中文\n")
    await runCall(hooks, dir, "git commit -am cn", () => {
      git(dir, ["add", "-A"])
      git(dir, ["commit", "-qm", "round 1"])
    })
    const watermark = observationWatermark(canonicalRoot(dir).workRoot)
    // 第二轮：再提交一次
    writeFileSync(path.join(dir, "r2.txt"), "R2\n")
    await runCall(hooks, dir, "git commit -am r2", () => {
      git(dir, ["add", "-A"])
      git(dir, ["commit", "-qm", "round 2"])
    })
    const scoped = readObservations(canonicalRoot(dir).workRoot, watermark)
    expect(scoped.length, "字节游标不得因 UTF-8/UTF-16 错位而漏掉本轮观测").toBe(1)
    expect(scoped[0].paths).toContain("r2.txt")
  })

  test("G4（残余登记）：**外部进程**在调用窗口内以调用前 HEAD 为父提交 ⇒ 与本调用创建的提交同形（不可判）", async () => {
    // ⚠ 本用例**登记残余**，不断言「不冒名」：git 不记录写入者/进程 ⇒ 外部提交与本调用创建的提交
    //   在 git 痕迹上**完全同形** ⇒ 当前实现会归到本 session（**已登记的残余**，见 ADR D1.7/D4）。
    //   ⇒ 本用例的作用是：**把该形态钉成可执行事实**（将来若换了归因通道，它会立刻变红）。
    const dir = makeRepo(true)
    const hooks = await install(dir)
    writeFileSync(path.join(dir, "ext.txt"), "EXT\n")
    await runCall(hooks, dir, "git commit -am external", () => {
      // 模拟「外部进程在本次调用期间提交」：本调用自身不提交，但 HEAD 被外部提交顶走
      git(dir, ["add", "-A"])
      git(dir, ["commit", "-qm", "external work"])
    })
    const obs = readObservationRows(canonicalRoot(dir).workRoot)
    expect(obs.length, "当前实现：HEAD 在调用窗口内被顶到新提交 ⇒ 记为观测（**残余**，已登记）").toBe(1)
  })

  test("失败调用（status=error）⇒ 不产生观测", async () => {
    const dir = makeRepo(true)
    const hooks = await install(dir)
    writeFileSync(path.join(dir, "y.txt"), "y\n")
    await runCall(
      hooks,
      dir,
      "git commit -am y",
      () => {
        git(dir, ["add", "-A"])
        git(dir, ["commit", "-qm", "y"])
      },
      "error",
    )
    expect(readObservationRows(canonicalRoot(dir).workRoot).length).toBe(0)
  })
})
