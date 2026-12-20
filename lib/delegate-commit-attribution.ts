/**
 * 交付证据的**变更归因**核心（ADR 草案 `adr-delegate-committed-change-evidence-draft.md` 的 B′ 路径）。
 *
 * ## 为什么需要它
 *
 * `delegate` 的交付证据原先只看 `git status --porcelain`（工作树 + 暂存区）⇒
 * **build 后端按角色矩阵提交自己的产出后工作树干净** ⇒ 「真的改了」被报成「没改」
 * （实测：e2e `RG-7` 后端提交了 `src/backend-write-gate-probe.txt`，delegate 返回
 * `changed_files: []` / `artifacts: 0`）。
 *
 * ## 为什么不能用 git 历史做归因（**核心教训，勿重复踩**）
 *
 * `git rev-list <base>..HEAD` 是**可达性差集**，**不是**「窗口内新建的提交集合」——
 * 它不含创建时间、也不含写入者。实测（`tests/delegate-commit-attribution.test.ts` §场景 ①）：
 * 窗口内 checkout 到**既有**后代分支、**零新提交**时，它仍把两个**既有提交**列进来；
 * 同分支的**他人提交**也会被列入 ⇒ 若据此当作「本后端的交付」⇒ 既会**假越界**，
 * 又会**洗绿** `no_work_evidence`（`artifacts>0` 会清除该标志）。
 *
 * ⇒ **归因键只能是「观测」**：由插件在提交**成功**时记录（sessionID + commit sha + 路径），
 *   归因键 = **sessionID**（不是 git 身份 —— 作者/提交者/消息都不可作凭据）。
 *
 * ## 本模块的职责边界
 *
 * - **纯函数** `attributeChanges`：输入已采集好的路径/观测，输出「可归因集 A」与「不可归因集 U」。
 *   ⇒ 可单测、可穷举，不碰任何运行时。
 * - **采集辅助**：`gitTreeDiffPaths` / `gitCommitPaths` / `gitCommitReachable` / `gitStatusPathsZ`。
 *   ⚠ 路径一律用 **`-z`**（NUL 分隔）采集 ⇒ 统一归一（引号 / rename / 空格），
 *   避免「不同 git 命令给出不同路径形态」造成的口径漂移。
 */

import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"

import { isPathInside } from "./path-scope.ts"

/** 一次**提交成功**的观测（由插件在 `execute.after` 记录）。 */
export interface CommitObservation {
  /** 执行该提交的**后端 session**（归因键）。 */
  sessionID: string
  /** 提交 sha。 */
  sha: string
  /** 该提交改动的路径（仓库根相对）。 */
  paths: string[]
  /** 观测时间（毫秒）。 */
  at: number
  /** 该 sha 是否仍可达（被 rebase / amend 改写后为 false）。 */
  reachable: boolean
}

export interface AttributionInput {
  /** 本次委托的**后端 sessionID**（= 归因键）。 */
  sessionID: string
  /** 委托**前**的工作树状态路径集（`git status`）。 */
  beforePaths: string[]
  /** 委托**后**的工作树状态路径集。 */
  afterPaths: string[]
  /** 窗口内**全部**提交观测（可能含其它 session 的）。 */
  observed: CommitObservation[]
  /** 窗口内的**树差分**路径集（T = `git diff <base>..HEAD`）。 */
  treeDiffPaths: string[]
}

export interface AttributionResult {
  /** 可归因集 A：能指认到「本后端 session 本轮」的变更。 */
  attributable: string[]
  /** 不可归因集 U：窗口内另有变化，但**指认不到**本后端（他人提交 / 既有分支切换 / rebase 带入）。 */
  unattributable: string[]
}

const uniq = (xs: string[]): string[] => [...new Set(xs)].sort()

/**
 * 变更归因（纯函数）。
 *
 * 规则（与 ADR 草案 §7.3 的 B′ 路径一致）：
 *
 * - **A（可归因）** = ① 工作树差集（`after \ before`）② **本 session 观测到、且 sha 仍可达**的提交路径
 *   （并同样套 `before` 过滤 ⇒ 委托前就脏的路径不回流）。
 * - **U（不可归因）** = (T \ A) ∪ {其它 session 观测到的路径} ∪ {本 session 观测到但 sha 已不可达的路径}
 *   ⇒ U **只报告**：不得据此判越界、不得据此归责后端、不得据此回滚。
 *
 * @returns `{ attributable, unattributable }`（各自已去重且有序）
 */
export function attributeChanges(input: AttributionInput): AttributionResult {
  const beforeSet = new Set(input.beforePaths)
  // ① 工作树差集
  const worktreeDelta = input.afterPaths.filter((p) => !beforeSet.has(p))
  // ② 本 session 的提交观测（可达 + 未被 before 过滤）
  const ownAttributed = input.observed
    .filter((o) => o.sessionID === input.sessionID && o.reachable)
    .flatMap((o) => o.paths)
    .filter((p) => !beforeSet.has(p))
  const attributable = uniq([...worktreeDelta, ...ownAttributed])
  // U：树差分里归因不到的 + 明确**不可归因**的观测
  const aSet = new Set(attributable)
  const treeDiffUnattributed = input.treeDiffPaths.filter((p) => !aSet.has(p))
  const otherObserved = input.observed
    .filter((o) => !(o.sessionID === input.sessionID && o.reachable))
    .flatMap((o) => o.paths)
  // ⚠ U 也套 `before` 过滤：委托前就脏的路径即便被窗口内的提交一并带入，也**不进** U
  //   （否则用户会看到「窗口内另有变更」，而它其实是委托前就存在的脏文件）。
  const unattributable = uniq([...treeDiffUnattributed, ...otherObserved]).filter((p) => !beforeSet.has(p))
  return { attributable, unattributable }
}

// ── 采集辅助（真 git；路径一律 -z 归一）────────────────────────────────────

/**
 * 读 `git <args>` 的 NUL 分隔输出（`-z`）⇒ 路径数组。
 *
 * ⚠ **不得 `trim()` 路径**（G7）：`-z` 下路径是**原样**字节，合法文件名可以含首尾空格
 * （`git status --porcelain -z` 的前两列是状态码，路径从第 3 字节起）⇒ trim 会把
 * `" a.txt"` 改成 `"a.txt"` ⇒ 与提交路径对不上 ⇒ 归因漏判。
 */
function readNullSeparated(root: string, args: string[]): string[] {
  try {
    const out = execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
    return out.split("\0").filter((p) => p.length > 0)
  } catch {
    return []
  }
}

/**
 * 该目录**是不是一个 git 工作树**（用于区分「unborn HEAD」与「根本不是仓库」）。
 *
 * ⚠ `git rev-parse HEAD` 在这两种情况下**都**失败（rc=128）⇒ 不可用它区分。
 */
export function gitIsRepo(root: string): boolean {
  try {
    const out = execFileSync("git", ["rev-parse", "--git-dir"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim()
    return out.length > 0
  } catch {
    return false
  }
}

/**
 * 该提交的**第一父提交**（`git rev-parse <sha>^`）；**根提交**或取不到 ⇒ null。
 *
 * ⚠ 用途（判「本次调用**新建**了提交」）：新 HEAD 的第一父 == 调用前的 HEAD
 * ⇒ 该提交确实是在**我们看到的状态之上新建**的 ⇒ 排除**分支切换**。
 * ⚠ **不普遍排除 fast-forward**：目标提交的首父恰好就是调用前 HEAD 时仍会通过
 * ⇒ fast-forward 由插件侧的 reflog 动作判据（`…: Fast-forward`）排除。
 */
export function gitFirstParent(root: string, sha: string): string | null {
  try {
    const out = execFileSync("git", ["rev-parse", "--verify", `${sha}^`], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim()
    return out.length > 0 ? out : null
  } catch {
    return null
  }
}

/** 该提交是不是**根提交**（没有父提交）—— 空仓的首个提交。 */
export function gitIsRootCommit(root: string, sha: string): boolean {
  try {
    const out = execFileSync("git", ["rev-parse", "--verify", `${sha}^`], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
    return false
  } catch {
    // `git rev-parse <sha>^` 对根提交失败 ⇒ 根提交
    return true
  }
}

/**
 * 该提交的**committer 时间**（毫秒）。
 *
 * ⚠ 为什么用 committer 时间而不是「是不是 HEAD 的祖先」：判「本次调用**新产生**了一个提交」
 * 需要的是「这个提交是**刚刚**产生的」⇒ 用 committer 时间窗判定；
 * 「可达性」（是不是 HEAD 的祖先）是**归因阶段**的另一个判据（`gitCommitReachable`）。
 * ⚠ committer 时间由**系统时钟**决定（与本进程同源）⇒ 时钟回拨只会导致**漏报**，不会误报。
 */
export function gitCommitterTimeMs(root: string, sha: string): number | null {
  try {
    const out = execFileSync("git", ["show", "-s", "--format=%ct", sha], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim()
    if (!/^[0-9]+$/.test(out)) return null
    return Number(out) * 1000
  } catch {
    return null
  }
}

/** 当前 HEAD（无提交 / 非 git 仓 ⇒ `null`）。 */
export function gitHeadSha(root: string): string | null {
  try {
    const sha = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim()
    return sha.length > 0 ? sha : null
  } catch {
    return null
  }
}

/** 窗口内的**树差分**路径集（T）。`baseHead` 为 null（unborn HEAD / 无基线）⇒ 空数组。 */
export function gitTreeDiffPaths(root: string, baseHead: string | null): string[] {
  if (!baseHead) return []
  return readNullSeparated(root, ["diff", "--name-only", "-z", `${baseHead}..HEAD`])
}

/**
 * 某个提交改动的路径（仓库根相对）。
 *
 * ⚠ **merge commit 必须特判**：`git show --name-only` 对 merge 走**合并 diff** ⇒ 默认输出为**空**
 * ⇒ 合并提交永远「没有路径」⇒ 观测会被丢弃 ⇒ 合并带来的改动**永远不可归因**。
 * ⇒ merge（有 ≥2 个父）改用「与**第一父**的差分」= 这次合并**带进来**的路径。
 */
export function gitCommitPaths(root: string, sha: string): string[] {
  const parents = readNullSeparated(root, ["rev-list", "--parents", "-n", "1", sha])
  const parts = parents.length > 0 ? parents[0]!.split(" ") : []
  const parentCount = Math.max(0, parts.length - 1)
  if (parentCount >= 2) {
    // merge：与第一父的差分（= 合并带进来的路径）
    return readNullSeparated(root, ["diff", "--name-only", "-z", `${sha}^1`, sha])
  }
  return readNullSeparated(root, ["show", "--name-only", "--pretty=format:", "-z", sha])
}

/**
 * 该 sha 是否仍是**当前历史里的祖先**（被 rebase / amend / reset 改写后为 false）。
 *
 * ⚠ **不能用 `cat-file -e` 判「可达」**：改写历史后**旧对象仍在对象库里**
 *   （实测：`git reset --hard` 后 `cat-file -e` 仍为真）⇒ 那会把「已被改写的提交」
 *   继续算作本后端的交付 ⇒ 必须判**是不是 HEAD 的祖先**。
 */
export function gitCommitReachable(root: string, sha: string): boolean {
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", sha, "HEAD"], {
      cwd: root,
      stdio: ["ignore", "pipe", "ignore"],
    })
    return true
  } catch {
    return false
  }
}

/** 工作树状态路径集（`-z` 归一；与 `gitStatusPaths` 的 porcelain 解析**并列存在**，迁移时统一）。 */
export function gitStatusPathsZ(root: string): string[] {
  try {
    const out = execFileSync("git", ["status", "--porcelain", "-z", "--untracked-files=all"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
    const paths: string[] = []
    // `-z` 下 rename 形态是「旧路径\0新路径\0」⇒ 解析时成对处理
    const parts = out.split("\0").filter((p) => p.length > 0)
    for (let i = 0; i < parts.length; i++) {
      const entry = parts[i]!
      const code = entry.slice(0, 2)
      const path = entry.slice(3)
      if (code[0] === "R" || code[0] === "C") {
        // rename/copy：下一个 part 是新路径 ⇒ 两者都算变更
        paths.push(path)
        const next = parts[i + 1]
        if (next) {
          paths.push(next)
          i++
        }
        continue
      }
      paths.push(path)
    }
    // ⚠ **不 trim**（G7）：路径可含合法首尾空格
    return paths.filter((p) => p.length > 0)
  } catch {
    return []
  }
}

// ── 观测存储（**仓外**，避免污染目标仓库）────────────────────────────────────
//
// ⚠ **为什么放仓外**：`~/.local/share/opencode/commit-observations/<workRoot 哈希>.jsonl`
//   - 目标仓库的 `.gitignore` **不一定**忽略观测文件 ⇒ 写进仓内会**自己把自己变成变更**
//     ⇒ 观测文件本身会被算进 diff ⇒ 自污染。
//   - 仓外路径不依赖目标仓库的忽略规则 ⇒ 任何仓库都安全。
// ⚠ `RDDF_COMMIT_OBSERVATIONS_DIR` 是**测试隔离缝**（默认不用）⇒ 插件级夹具不必写真实 HOME。
/**
 * 观测目录。
 *
 * ⚠ **W6 守卫**（`docs/architecture/host-write-inventory.md`）：`RDDF_COMMIT_OBSERVATIONS_DIR` 覆盖目录
 * **不得落在该仓的 `workRoot` 内** —— 否则观测文件会进入 `delegate` 的交付证据面（工作树差集）
 * ⇒ 门禁/观测自己的记账被算成后端产出 ⇒ **假越界** + `artifacts` 抬高（可洗绿 `no_work_evidence`）。
 * ⇒ 落在仓内 ⇒ **忽略覆盖**，改用默认的仓外目录（**不降级写工作树**）。
 * ⚠ 该 env 是**测试隔离缝**（免得测试写真实 HOME）⇒ 合法用法是「指向仓外的临时目录」。
 */
function obsDir(workRoot?: string): string {
  const override = process.env.RDDF_COMMIT_OBSERVATIONS_DIR?.trim()
  if (override && override.length > 0) {
    if (!workRoot || !isPathInside(override, workRoot)) return override
    // 落在该仓 workRoot 内 ⇒ 忽略覆盖（写入方与读取方用**同一函数** ⇒ 口径一致）
  }
  return path.join(homedir(), ".local", "share", "opencode", "commit-observations")
}

/** 观测文件路径（按 workRoot 哈希分桶）。 */
export function observationStorePath(workRoot: string): string {
  const key = createHash("sha1").update(path.resolve(workRoot)).digest("hex").slice(0, 16)
  return path.join(obsDir(workRoot), `${key}.jsonl`)
}

/** 追加一条观测（append-only，一行一条 JSON）。 */
export function appendObservation(obs: { workRoot: string; sessionID: string; sha: string; paths: string[]; at: number }): void {
  try {
    mkdirSync(obsDir(obs.workRoot), { recursive: true })
    const file = observationStorePath(obs.workRoot)
    appendFileSync(file, JSON.stringify(obs) + "\n", "utf8")
  } catch {
    // 观测失败**不得**影响调用方（它只是证据，不是门禁）
  }
}

/**
 * 观测文件的**窗口游标**（字节偏移）—— 委托**开始前**取一次 ⇒ 归因时只读游标之后的行。
 *
 * ⚠ **为什么必须按窗口切片**（G2）：观测文件是 **append-only 的全量历史** ⇒ 若不切片，
 * **上一轮**（resume 前）的提交会再次进入本轮的 A ⇒ `artifacts > 0` ⇒
 * **洗绿 `no_work_evidence`**（`ADR-delegate-delivery-evidence` D2.1「只看本轮」被破坏）。
 * ⇒ 归因键只有 sessionID **不够**：还必须有**窗口**。
 * ⚠ 用**字节偏移**而不是行号：文件是 append-only ⇒ 偏移稳定；行号在文件被截断/重写时会错位。
 * ⚠ 文件不存在 ⇒ 游标 0（后续追加的行全部在窗口内）。
 */
export function observationWatermark(workRoot: string): number {
  try {
    const file = observationStorePath(workRoot)
    if (!existsSync(file)) return 0
    return statSync(file).size
  } catch {
    return 0
  }
}

/**
 * 只读观测桶里的全部 sha（**轻量读取**：不做 reachable 的 git spawn）。
 * 供 commit-gate 外部提交检测用 —— 不得用 `readObservations` 的默认实现（每行 spawn 一次 `git merge-base`）。
 */
export function readObservedShas(workRoot: string): Set<string> {
  const out = new Set<string>()
  const file = observationStorePath(workRoot)
  if (!existsSync(file)) return out
  let raw: string
  try {
    raw = readFileSync(file, "utf8")
  } catch {
    return out
  }
  for (const line of raw.split("\n")) {
    const t = line.trim()
    if (!t) continue
    try {
      const o = JSON.parse(t) as { sha?: unknown }
      if (typeof o.sha === "string" && o.sha.length > 0) out.add(o.sha)
    } catch {
      // 坏行跳过（append-only 文件可能因崩溃留半行）
    }
  }
  return out
}

/**
 * 读该 workRoot 的观测（`reachable` 在**读时**重算 ⇒ 提交被改写后自动不可达）。
 *
 * @param fromOffset **窗口游标**（字节偏移）⇒ 只读该偏移之后的行（`0` = 全部）。
 */
export function readObservations(workRoot: string, fromOffset = 0): CommitObservation[] {
  const file = observationStorePath(workRoot)
  if (!existsSync(file)) return []
  let raw: Buffer
  try {
    raw = readFileSync(file)
  } catch {
    return []
  }
  // ⚠ 按**字节**裁掉窗口之前的内容（不是按行数 ⇒ 与游标口径一致）
  // ⚠⚠ **必须用 Buffer 裁**（G2）：`observationWatermark` 给的是**字节数**，
  //   而 JS 字符串下标是 **UTF-16 code unit** ⇒ 直接 `raw.slice(byteOffset)` 在文件含
  //   非 ASCII（每条观测都存了 `workRoot`，路径也可能是中文）时会**错位**
  //   ⇒ 当前轮的观测可能被整段跳过 ⇒ 归因漏判。
  const scoped = fromOffset > 0 ? raw.subarray(Math.min(fromOffset, raw.length)).toString("utf8") : raw.toString("utf8")
  const out: CommitObservation[] = []
  for (const line of scoped.split("\n")) {
    const t = line.trim()
    if (!t) continue
    try {
      const o = JSON.parse(t) as { sessionID?: string; sha?: string; paths?: string[]; at?: number }
      if (!o.sessionID || !o.sha) continue
      out.push({
        sessionID: o.sessionID,
        sha: o.sha,
        paths: Array.isArray(o.paths) ? o.paths.map(String) : [],
        at: typeof o.at === "number" ? o.at : 0,
        reachable: gitCommitReachable(workRoot, o.sha),
      })
    } catch {
      // 坏行跳过（观测文件是 append-only ⇒ 半行可能来自崩溃）
    }
  }
  return out
}
