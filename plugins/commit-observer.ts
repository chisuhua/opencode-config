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
 * ## 观测口径（**结构化判据**，不是「命令文本像不像提交」）
 *
 * - `execute.before`：**每个** shell 调用都记下该调用所在**会话目录**的 `HEAD` 前值
 *   （**unborn 时记 null** —— 空仓的第一个提交必须可见）与调用起始时刻。
 *   ⚠ **不再按命令文本过滤**（旧口径 `/\bcommit\b/`）：`merge` / `cherry-pick` / `am` / `rebase`
 *   都会产生提交而文本未必含 "commit" ⇒ 旧口径**漏记**。
 * - `execute.after`：调用**成功**（`status === "completed"`）且 `HEAD` 变了 ⇒
 *   再判「这次 HEAD 移动**是不是本次调用新建了一个提交**」—— **三条同时成立**才记：
 *   ① **动作**（主判据）= HEAD 的**最后一条 reflog 动作**是提交类动作
 *      （`commit` / `merge` / `cherry-pick` / `pull` / `rebase` / `am` / `revert`）；
 *      `checkout` / `reset` 等 ⇒ **不记**（它们改 HEAD 但不产生提交 ⇒ 旧口径会**误记**）。
 *   ② **首父**= 新 HEAD 的**第一父提交**必须**就是调用前的 HEAD**（unborn 时：新 HEAD 必须是**根提交**）
 *      ⇒ 只有「在我们看到的状态**之上新建**」的提交才算数 ⇒ **排除分支切换**（切走的提交首父不是调用前 HEAD）。
 *      ⚠ **它不普遍排除 fast-forward**：目标提交的首父**恰好**就是调用前 HEAD 时仍会通过
 *      ⇒ fast-forward 的排除**依赖 ① 的 reflog 动作**（`…: Fast-forward`）。
 *   ③ **时间窗**= 新 HEAD 的 **committer 时间**落在本次调用窗口内 ⇒ 排除「切到早就存在的提交」。
 *   ⚠ **仍不可判的残余**（如实登记）：外部进程**恰在本次调用窗口内**、**以调用前 HEAD 为父**创建的提交，
 *   与「本次调用创建的提交」在 git 留下的痕迹上**完全同形**（git 不记录写入者/进程）
 *   ⇒ 可能被冒名归到本 session。缓解：delegate 的**单槽租约**（同工作树同时只有一个后端在写）
 *   + 该形态罕见；⇒ 登记为 ADR 的已知边界（**不假装闭合**）。
 * - 观测落**仓外** `~/.local/share/opencode/commit-observations/<canonical workRoot 哈希>.jsonl`。
 *   ⚠ 分桶键 = **canonical workRoot**（与消费侧一致）⇒ `project_dir` 是仓内子目录时
 *   写入与读取落在**同一个桶**（旧口径按会话目录分桶 ⇒ 读写不同桶 ⇒ 提交不可见）。
 *
 * ## 已知边界（如实登记，不假装闭合）
 *
 * - ⚠ **一次调用里提交多次** ⇒ 只记**末次** `HEAD`（更早的提交路径会漏）⇒ 宁可漏报。
 * - ⚠ **一次调用里先提交再切分支** ⇒ 最后一条 reflog 动作是 `checkout` ⇒ **不记**（漏报）。
 * - ⚠ **shell 命令里 `cd` 到别处再提交** ⇒ 前值/后值都在**会话目录**取 ⇒ HEAD 不变 ⇒ **观测不到**。
 * - ⚠ **提交后被 amend / rebase / reset 改写** ⇒ 旧 sha 不再是 HEAD 的祖先 ⇒
 *   归因时自动排除（`gitCommitReachable`）。
 * - ⚠ **观测是旁路证据**：插件缺席 / 宿主未加载 ⇒ 没有观测 ⇒ 归因退化为「只有工作树差集」
 *   （= 今天的口径，不会更差）。
 */
import { execFileSync } from "node:child_process"

import { Plugin } from "@opencode/plugin"

import { canonicalRoot } from "../lib/delegate-core.ts"
import {
  appendObservation,
  gitCommitPaths,
  gitCommitterTimeMs,
  gitFirstParent,
  gitIsRepo,
  gitIsRootCommit,
} from "../lib/delegate-commit-attribution.ts"

/** committer 时间（秒级）与调用起始时刻的**容差**（ms）—— 覆盖秒级取整误差。 */
const COMMIT_TIME_SLACK_MS = 1000

/** 提交必须落在「调用结束前 N ms」之内（压窄「外部提交冒名」的残余面）。 */
const COMMIT_TAIL_WINDOW_MS = 2000

/**
 * 提交类 reflog 动作（**主判据**）：这些动作会**产生提交**。
 *
 * ⚠ **fast-forward 要排除**：`git merge --ff-only` 的 reflog 动作是
 * `merge <branch>: Fast-forward` ⇒ 它**只是把 HEAD 移到既有提交**（没有新建提交）
 * ⇒ 若按 `^merge` 收 ⇒ 会把**既有侧线提交**记成本 session 的交付 ⇒ 假越界。
 */
const COMMIT_REFLOG_ACTION = /^(commit|merge|cherry-pick|pull|rebase|am|revert)\b/

/** fast-forward 的 reflog 动作（**不产生提交** ⇒ 不记）。 */
const FAST_FORWARD_REFLOG = /fast-forward/i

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

/** HEAD 的**最后一条 reflog 动作**（如 `commit: msg` / `checkout: moving from …`）；拿不到 ⇒ null。 */
function lastReflogAction(dir: string): string | null {
  try {
    const out = execFileSync("git", ["reflog", "-1", "--format=%gs"], {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0)[0]
    return out ?? null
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
    /** callID → { dir, head, startedAt }（该调用的 HEAD 前值；head=null ⇒ unborn） */
    const heads = new Map<string, { dir: string; head: string | null; startedAt: number }>()
    await ctx.tool.hook("execute.before", async (event: any) => {
      if (event?.tool !== "shell") return
      const sessionID = typeof event?.sessionID === "string" ? event.sessionID : ""
      const callID = typeof event?.id === "string" ? event.id : ""
      if (!sessionID || !callID) return
      // ⚠ **不缓存目录**：session 可能被 move（目录会变）⇒ 缓存会写进**旧目录**的桶
      //   ⇒ 与消费侧（按当前 `brief.project_dir` 归一）口径错位 ⇒ 提交不可见。
      const dir = await sessionDirectory(ctx, sessionID)
      if (!dir) return
      const head = gitHead(dir)
      if (head === null) {
        // ⚠ **unborn 与「不是仓库」要能区分**（G1）：空仓的第一个提交必须可见 ⇒
        //   `HEAD` 拿不到时，若**确实是仓库** ⇒ 记 null 前值（= 还没有任何提交）。
        if (!gitIsRepo(dir)) return
      }
      heads.set(callID, { dir, head, startedAt: Date.now() })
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
      // ⚠ **HEAD 变了 ≠ 产生了提交**（G4）：`checkout` / `reset` 也会改 HEAD。
      //   ⇒ 判「这次 HEAD 移动是不是一次**提交动作**」。
      // ① 动作（reflog 主判据；reflog 不可用时跳过这一条 ⇒ 靠 ②③ 兜底）
      const action = lastReflogAction(prev.dir)
      if (action !== null) {
        if (!COMMIT_REFLOG_ACTION.test(action)) return
        if (FAST_FORWARD_REFLOG.test(action)) return
      }
      // ② 首父：必须是**调用前 HEAD**（unborn ⇒ 必须是根提交）
      //    ⇒ 只有「在我们看到的状态之上**新建**」的提交才算数 ⇒ 排除 fast-forward / 分支切换
      if (prev.head === null) {
        if (!gitIsRootCommit(prev.dir, head)) return
      } else if (gitFirstParent(prev.dir, head) !== prev.head) {
        return
      }
      // ③ 时间窗：新 HEAD 必须是**刚刚**产生的（排除「切到早就存在的提交」）
      //    ⚠ 窗口取「调用**末尾**」而不是「调用全程」：外部进程若在一次**长耗时**调用期间提交，
      //    那次提交离调用结束已远 ⇒ 被排除 ⇒ **外部提交冒名**这一残余面被压到最窄
      //    （代价：一次调用里「先提交、后又跑很久」的复合命令 ⇒ 提交不被观测 ⇒ 漏报，宁可漏报）。
      const committedAt = gitCommitterTimeMs(prev.dir, head)
      const callEnd = Date.now()
      if (committedAt === null) return
      if (committedAt < prev.startedAt - COMMIT_TIME_SLACK_MS) return
      if (committedAt < callEnd - COMMIT_TAIL_WINDOW_MS) return
      const paths = gitCommitPaths(prev.dir, head)
      if (paths.length === 0) return
      appendObservation({
        // ⚠ 分桶键 = **canonical workRoot**（与消费侧同口径 ⇒ 读写同一个桶，G5）
        workRoot: canonicalRoot(prev.dir).workRoot,
        sessionID: typeof event?.sessionID === "string" ? event.sessionID : "",
        sha: head,
        paths,
        at: Date.now(),
      })
    })
  },
})
