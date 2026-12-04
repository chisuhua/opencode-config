/**
 * `plugins/`（及 `plugin/`）目录的**入库完整性**守卫。
 *
 * ⚠ **为什么需要它（2026-12-04 现场事故）**：
 *   `plugins/zz-tmp-probe.ts` 是一个**未入库**（git untracked）的一次性探针插件，
 *   但 opencode 会**自动加载插件目录下的每个条目** ⇒ 它在 server 运行期持续生效
 *   （日志实测 37 次加载，最近一次 2026-12-03T23:27），
 *   并在**任何项目的 fork 会话**上写 instruction entry ⇒ 跨项目污染真实会话上下文。
 *   ⚠ 该文件当时**能**在 `git status` 里看见（`??`）—— 但「看得见」不等于「会被拦」：
 *   只要没人注意到，它就一直活在机制面。
 *   ⇒ 守卫口径 = **插件目录下的每个条目都必须在 git 索引里**（未入库 ⇒ 判红）。
 *
 * ⚠ **判据口径 = opencode 的真实加载面**（opencode v2.4.1 源码
 *   `packages/core/src/plugin/source-directory.ts::discover`）：
 *   - 扫描目录 = **`plugin` 与 `plugins` 两个**（本仓用 `plugins/`）；
 *   - **一层**（不递归）；
 *   - 加载对象 = **`.ts` / `.js` 文件** + **目录**（目录本身就是一个 plugin target）
 *     + **符号链接**（指向文件或目录都算）。
 *   ⇒ 本守卫按同一口径枚举（漏检面 = 目录**更深一层**的内容）。
 *
 * ⚠ **已知前提（如实登记，不假装覆盖）**：
 *   ① **非 git 仓 / 无 git ⇒ `trackedFilesInRepo` 返回 `[]` ⇒ 本守卫恒红**（fail-closed：
 *   「判不出」不许当「没问题」）；本仓恒为 git 仓 ⇒ 不会触发。
 *   ② 只覆盖 `plugin/` 与 `plugins/` 两个目录的**一层**；子目录里的文件由「该目录必须含已入库文件」间接覆盖。
 *   ③ `.gitignore` 命中 `plugins/**` 的规则会让守卫**恒红**（本仓实测无此规则 ⇒ `git check-ignore` 为空）。
 *
 * ⚠ **为什么不改用 `.gitignore`**（原计划里的一项，已否）：
 *   `plugins/zz-*.ts` 这类忽略规则会让临时探针**从 `git status` 里消失**
 *   ⇒ 比现在更难发现 ⇒ 与本守卫的目标**相反**。
 *   ⇒ 改为「入库完整性」守卫（能看见 + 会拦）。
 *
 * ⚠ **真实仓 git 访问的唯一入口** = `tests/helpers/real-repo-git.ts`（本仓的既有纪律：
 *   真实仓访问成本随提交数增长，须带预算）⇒ 这里用 `trackedFilesInRepo`（一次 `ls-files` 取全量）。
 */
import { describe, expect, test } from "bun:test"
import { existsSync, readdirSync } from "node:fs"
import path from "node:path"

import { REAL_REPO_GIT_TEST_TIMEOUT_MS, trackedFilesInRepo } from "./helpers/real-repo-git.ts"

const ROOT = path.resolve(import.meta.dir, "..")
/** opencode 扫描的两个插件目录名（源码 `PluginSourceDirectory.names`）。 */
const PLUGIN_DIRS = ["plugin", "plugins"]
/** opencode 会加载的文件后缀（源码同文件）。 */
const SOURCE_SUFFIX = /\.(ts|js)$/

describe("插件目录的入库完整性", () => {
  test(
    "插件目录下的每个条目都已入库（未入库的插件会被 server 直接加载 ⇒ 机制面漂移不可见）",
    { timeout: REAL_REPO_GIT_TEST_TIMEOUT_MS },
    () => {
      const tracked = new Set(
        PLUGIN_DIRS.flatMap((dir) => trackedFilesInRepo(dir)).map((p) => p.split(path.sep).join("/")),
      )
      const offenders: string[] = []
      let seen = 0

      for (const dir of PLUGIN_DIRS) {
        const abs = path.join(ROOT, dir)
        if (!existsSync(abs)) continue
        for (const entry of readdirSync(abs, { withFileTypes: true })) {
          const rel = `${dir}/${entry.name}`
          if (entry.isDirectory()) {
            // 目录本身就是一个 plugin target ⇒ 其内容必须已入库
            const prefix = `${rel}/`
            if (![...tracked].some((p) => p.startsWith(prefix))) {
              offenders.push(`${rel}/（目录型 plugin target，其内容未入库）`)
            }
            continue
          }
          if (entry.isSymbolicLink()) {
            // 符号链接：指向文件（.ts/.js）或指向目录都算加载目标 ⇒ 必须已入库
            if (!tracked.has(rel)) offenders.push(`${rel}（符号链接型 plugin target，未入库）`)
            continue
          }
          if (!entry.isFile() || !SOURCE_SUFFIX.test(entry.name)) continue
          seen++
          if (!tracked.has(rel)) offenders.push(rel)
        }
      }

      expect(seen, "插件目录下应至少有 .ts/.js 插件文件（否则守卫恒真空转）").toBeGreaterThan(0)
      expect(
        offenders,
        offenders.length
          ? `插件目录里有未入库的条目：${offenders.join(", ")} —— server 会直接加载它们（未入库 ⇒ 机制面漂移不可见）；` +
            `修复：git add <路径> && git commit（不要用 .gitignore 藏起来 ⇒ 那会让它从 git status 消失）`
          : "",
      ).toEqual([])
    },
  )
})
