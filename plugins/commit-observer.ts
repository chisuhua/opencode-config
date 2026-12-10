/**
 * commit-observer —— **提交成功的运行时观测**（交付证据归因的证据来源）
 *
 * ## 为什么存在
 *
 * `delegate` 的交付证据（`changed_files` / `artifacts` / `out_of_scope_files`）原先只看
 * `git status --porcelain`（工作树 + 暂存区）⇒ **后端按角色矩阵提交自己的产出后工作树干净**
 * ⇒ 「真的改了」被报成「没改」。
 *
 * ⇒ 要看见「已提交的交付」，必须知道**哪些提交是本后端 session 在本轮做的**。
 * 而 git **不记录写入者**：作者 / 提交者 / 提交消息都不可作归因凭据
 * （可伪造、可共享；rebase / merge 还会改写提交形态）⇒
 * **归因键只能是「观测」**：本插件在提交**成功**时记一笔（sessionID + commit sha + 路径）。
 *
 * ## 观测口径
 *
 * - `execute.before`：命令里出现 `commit` 时，记下该调用所在**会话目录**的 `HEAD`（前值）。
 * - `execute.after`：调用**成功**（`status === "completed"`）且 `HEAD` 变了 ⇒ **发生了提交**
 *   ⇒ 记一条观测（`HEAD` 新值 = 提交 sha，路径 = 该提交改动的文件）。
 * - 归因由 `lib/delegate-commit-attribution.ts` 的 `attributeChanges()` 做（纯函数，可单测）。
 *
 * ## 已知边界（如实登记，不假装闭合）
 *
 * - ⚠ **shell 命令里 `cd` 到别处再提交** ⇒ 前值/后值都在**会话目录**取 ⇒ HEAD 不变 ⇒ **观测不到**
 *   （宁可漏报，不可误归因）。
 * - ⚠ **一次调用里提交多次** ⇒ 只记**末次** `HEAD`（更早的提交路径会漏）⇒ 宁可漏报。
 * - ⚠ **提交后被 amend / rebase / reset 改写** ⇒ 旧 sha 不再是 HEAD 的祖先 ⇒
 *   归因时自动排除（`gitCommitReachable`）。
 * - ⚠ 观测是**旁路证据**：插件缺席 / 宿主未加载 ⇒ 没有观测 ⇒ 归因退化为「只有工作树差集」
 *   （= 今天的口径，不会更差）。
 */
import { execFileSync } from "node:child_process"

import { Plugin } from "@opencode/plugin"

import {
  appendObservation,
  gitCommitPaths,
} from "../lib/delegate-commit-attribution.ts"

/** 取某次调用的 `HEAD`（非仓库 / 无提交 ⇒ null）。 */
function gitHead(dir: string): string | null {
  try {
    const out = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim()
    return out.length > 0 ? out : null
  } catch {
    return null
  }
}

/** 取会话的工作目录（委托后端 session 的目录 = 其工程根）。 */
async function sessionDirectory(ctx: any, sessionID: string): Promise<string | null> {
  try {
    const s = await ctx.session.get({ sessionID })
    const dir = (s as any)?.location?.directory ?? (s as any)?.directory ?? null
    return typeof dir === "string" && dir.length > 0 ? dir : null
  } catch {
    return null
  }
}

export default Plugin.define({
  id: "commit-observer",
  async setup(ctx) {
    /** callID → { dir, head }（该调用的 HEAD 前值） */
    const heads = new Map<string, { dir: string; head: string }>()

    await ctx.tool.hook("execute.before", async (event: any) => {
      if (event?.tool !== "shell") return
      const command = typeof event?.input?.command === "string" ? event.input.command : ""
      if (!command || !/\bcommit\b/.test(command)) return
      const sessionID = typeof event?.sessionID === "string" ? event.sessionID : ""
      const callID = typeof event?.id === "string" ? event.id : ""
      if (!sessionID || !callID) return
      const dir = await sessionDirectory(ctx, sessionID)
      if (!dir) return
      const head = gitHead(dir)
      if (!head) return
      heads.set(callID, { dir, head })
    })

    await ctx.tool.hook("execute.after", async (event: any) => {
      if (event?.tool !== "shell") return
      const callID = typeof event?.id === "string" ? event.id : ""
      const prev = callID ? heads.get(callID) : undefined
      if (!prev) return
      heads.delete(callID)
      // ⚠ 失败调用**不产生**提交观测（提交没成功）
      if (event?.status !== "completed") return
      const head = gitHead(prev.dir)
      if (!head || head === prev.head) return
      const paths = gitCommitPaths(prev.dir, head)
      if (paths.length === 0) return
      appendObservation({
        workRoot: prev.dir,
        sessionID: typeof event?.sessionID === "string" ? event.sessionID : "",
        sha: head,
        paths,
        at: Date.now(),
      })
    })
  },
})
