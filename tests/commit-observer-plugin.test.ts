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
import { observationStorePath } from "../lib/delegate-commit-attribution.ts"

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
function readObservations(workRoot: string): any[] {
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
    const obs = readObservations(canonicalRoot(dir).workRoot)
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
    expect(readObservations(canonicalRoot(dir).workRoot).length).toBe(0)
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
    const obs = readObservations(canonicalRoot(dir).workRoot)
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
    expect(readObservations(canonicalRoot(dir).workRoot).length).toBe(0)
  })

  test("G4：`merge` 产生的提交**命令文本不含 commit** ⇒ 仍要被观测（旧口径漏记）", async () => {
    const dir = makeRepo(true)
    git(dir, ["checkout", "-qb", "feature"])
    writeFileSync(path.join(dir, "f.txt"), "f\n")
    git(dir, ["add", "-A"])
    git(dir, ["commit", "-qm", "feature work"])
    git(dir, ["checkout", "-q", "main"])
    const hooks = await install(dir)
    await runCall(hooks, dir, "git merge feature", () => {
      git(dir, ["merge", "-q", "--no-edit", "feature"])
    })
    const obs = readObservations(canonicalRoot(dir).workRoot)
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
    expect(readObservations(canonicalRoot(sub).workRoot).length).toBe(1)
    // ⇒ 而**不是**子目录自己的桶（否则消费侧按 workRoot 读 ⇒ 读不到 ⇒ 提交不可见）
    expect(readObservations(path.resolve(sub)).length).toBe(0)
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
    const obs = readObservations(canonicalRoot(dir).workRoot)
    expect(obs.length).toBe(1)
    expect(obs[0].paths).toContain(name)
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
    expect(readObservations(canonicalRoot(dir).workRoot).length).toBe(0)
  })
})
