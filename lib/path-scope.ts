/**
 * 路径包含判定（**单一真源**）：某路径是否落在另一个目录之内。
 *
 * ## 为什么需要它
 *
 * 宿主写入面盘点（`docs/architecture/host-write-inventory.md` 的 W4 / W6）要求：
 * 凡是**宿主自己**在委托窗口内写进**该后端 `workRoot` 的 Git 可见集合**的文件，
 * 都会被 `delegate` 的交付证据算成「后端的产出」⇒ 假越界 + `artifacts` 抬高。
 * ⇒ 两处守卫（`subagent-contract` 的 `config.log`、`commit-observer` 的观测目录 env）
 * 必须用**同一套**判定 ⇒ 不各写一份。
 *
 * ## 为什么不能用「路径字符串包含」
 *
 * ① **symlink**：`<repo>/link → /elsewhere` 时，字符串判定会判「在仓内」而实际不在（反向也成立）；
 * ② **未存在的路径**：日志文件通常还不存在 ⇒ 不能直接 `realpathSync` 整条路径；
 * ③ **相对路径**：`config.log` 允许相对路径 ⇒ 必须先确定它的**解析基准**
 *    （本仓口径：相对**当前会话的 canonical `workRoot`**，不是进程 cwd）。
 *
 * ⇒ 做法：解析**最近的已存在祖先**的 realpath，再把剩余段接回去 ⇒ 对未存在路径与 symlink 都成立。
 */
import { execFileSync } from "node:child_process"
import { existsSync, realpathSync } from "node:fs"
import path from "node:path"

import { gitTopLevel } from "./delegate-core.ts"

/**
 * 解析「尽可能真实」的绝对路径：对**最近的已存在祖先**取 `realpath`，剩余段原样接回。
 * （文件尚不存在时也能给出 symlink 感知的结果。）
 */
export function resolveRealish(target: string): string {
  const abs = path.resolve(target)
  const tail: string[] = []
  let cur = abs
  for (;;) {
    if (existsSync(cur)) {
      try {
        const real = realpathSync(cur)
        return tail.length > 0 ? path.join(real, ...tail.reverse()) : real
      } catch {
        /* 读不到 realpath ⇒ 落回字符串解析 */
      }
    }
    const parent = path.dirname(cur)
    if (parent === cur) return abs
    tail.push(path.basename(cur))
    cur = parent
  }
}

/**
 * `child` 是否落在 `parent` 之内（含**等于** `parent` 本身）。
 *
 * ⚠ 两边都按 {@link resolveRealish} 解析 ⇒ symlink 感知；
 * ⚠ `parent` 为空 ⇒ 一律 false（**没有基准就不判定**，不猜）。
 */
export function isPathInside(child: string, parent: string): boolean {
  if (!parent || !child) return false
  const c = resolveRealish(child)
  const p = resolveRealish(parent)
  if (c === p) return true
  const rel = path.relative(p, c)
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel)
}

/**
 * 该路径是否落在这个仓的 **Git 可见集合**内（= 会被 `git status` 看见 ⇒ 会污染交付证据面）。
 *
 * ⚠ **与 {@link isPathInside} 的区别（关键）**：**路径在仓内 ≠ 可见** ——
 * 被 `.gitignore` / `.git/info/exclude` **忽略**的路径**不会**出现在 `git status` 里
 * ⇒ **不构成污染** ⇒ 不该被守卫改写。
 * ⚠ **实测依据**：e2e 仓把隔离日志放在 `<repo>/.tmp-sc/contract.log`（该目录**被 ignore**）
 * ⇒ 路径在仓内但**不可见** ⇒ 守卫若按「路径包含」判定就会**误改写** ⇒ 打断 e2e（实测 6/11 用例红）。
 *
 * 判定（与 git 的实际行为对齐）：
 * 1. 拿不到仓库顶层 ⇒ **保守**：视为可见；
 * 2. 不在仓库顶层之内 ⇒ **不可见**（`git status` 只报工作树内的路径）；
 * 3. 是**标准 `.git`** 之下 ⇒ **不可见**（git 对自己的元数据目录**特殊排除**）；
 * 4. 其余 ⇒ 交给 git 判：`git check-ignore -q --no-index` 说**被忽略** ⇒ **不可见**；否则 **可见**。
 */
export function isGitVisiblePath(workRoot: string, abs: string): boolean {
  if (!workRoot || !abs) return false
  const top = gitTopLevel(workRoot)
  if (!top) return true // 拿不到仓库顶层 ⇒ 保守：视为可见
  const rel = path.relative(top, path.resolve(abs))
  if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) return false // 工作树之外 ⇒ 不可见
  if (rel === ".git" || rel.startsWith(`.git${path.sep}`)) return false // 标准 .git ⇒ git 特殊排除
  try {
    const res = execFileSync("git", ["check-ignore", "-q", "--no-index", "--", rel], {
      cwd: workRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
    return false // check-ignore 退出码 0 ⇒ 被忽略 ⇒ 不可见
  } catch (e: any) {
    // 退出码 1 = 未被忽略；其他 = 判定不可用 ⇒ 保守：视为可见
    return e?.status === 1
  }
}
