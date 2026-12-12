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
import { existsSync, realpathSync } from "node:fs"
import path from "node:path"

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
