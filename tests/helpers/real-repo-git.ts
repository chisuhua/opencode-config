/**
 * 触**真实仓历史**的 git 访问：**唯一入口**（两层预算 + 按函数分层的错误语义）。
 *
 * 为什么必须有这个模块：真实仓历史查询的成本**只增不减**（提交数增长），且 pathspec 查询走全部提交的树。
 * bun 默认每用例超时 5000ms ⇒ 一旦负载尾部越过它就**假红**，而 `.rddf/commit-gate.json` 的
 * `verify_commands` 含 `bun test tests/` ⇒ 假红 = 随机拒提交（与改动内容无关）。
 *
 * 规则文本：`docs/test-authoring.md` 的「触真实仓历史的守卫：预算与唯一入口」；
 * 元守卫（谁可以直连真实仓）：`tests/real-repo-git-budget.test.ts`。
 */
import { execFileSync } from "node:child_process"
import path from "node:path"

/**
 * 用例级预算：守卫的 `{ timeout }` 取它（45s）。
 * 依据：per-call 12s × 3 次 = 36s < 45s；2026-12-09 负载尖峰实测单次 6039ms、全量 569s
 * ⇒ **旧 6s per-call 已被 6039ms 越过**（旧失败面含 per-call 超时，不只是用例超时）。
 * 45s 是给负载尖峰的余量 —— **不是「挂死判据」**（per-call 12s 超时同样会红）。
 */
export const REAL_REPO_GIT_TEST_TIMEOUT_MS = 45_000

/**
 * 每次 git 调用预算（12s）。
 * 算式：**3 次 × 12s = 36s < 45s**（留 9s 余量）。这是**单次上限、不是总预算** ⇒ **禁重试**
 * （重试会放大占用，且把「一次慢」放大成「必然超用例」）。
 */
export const REAL_REPO_GIT_CALL_TIMEOUT_MS = 12_000

/**
 * 仓根。按**测试文件位置**取 ⇒ **worktree 感知**（在 worktree 里跑测试就取 worktree 根）。
 * **不判断 `.git` 是否存在**：无 git 时的语义由 `lastCommitSha`（空串 ⇒ 调用方跳过）承担。
 */
const ROOT = path.join(import.meta.dir, "..", "..")

/**
 * `execFileSync` 的 per-call 超时形态（实测：`code: "ETIMEDOUT"`、`errno: -110`、`status: 0`，
 * 与 git 非零退出 `status: 128` 可区分）。
 *
 * **导出是为了可行为化验证**（`tests/real-repo-git-budget.test.ts` 的 AC3b 直接喂两种错误对象）；
 * 它**不是**给调用方的快捷入口 —— 访问真实仓仍然只能走 `lastCommitSha` / `isAncestor` 一族。
 */
export function isGitCallTimeout(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: unknown }).code === "ETIMEDOUT"
}

/**
 * per-call 超时 ⇒ 抛**可归因**的错；其它错误原样抛给调用方按各自语义处理。
 *
 * ⚠ **不得**把超时吞成空串 / false：那会让判据**静默消失**（比假红更坏）。
 * 超时是「机器慢或历史变长」的信号，不是「查不到」⇒ 必须响，且带下一步指引。
 */
function rethrowIfCallTimeout(err: unknown, what: string): void {
  if (!isGitCallTimeout(err)) return
  throw new Error(
    `真实仓 git 调用超时（> ${REAL_REPO_GIT_CALL_TIMEOUT_MS}ms，\`${what}\`）：历史查询变慢（提交数增长或机器负载）。\n` +
      `不要改成「吞掉超时返回空值 / false」—— 判据会静默消失；先排除负载，再按 docs/test-authoring.md` +
      `「触真实仓历史的守卫」调整预算常量。`,
  )
}

/**
 * 某文件在给定仓库里的最后提交 sha。
 *
 * ⚠ **可选第三参 `literal`**：给出时，语义收窄为「**该字面量在文件里的出现次数发生过变化**的最后提交」
 *   （`git log -1 -S<literal>`）—— 用来区分「**决策内容**被改过」与「**文件**被碰过」：
 *   文件级语义分不清这两者 ⇒ 任何后续的**纯元数据**编辑（改指针 / 改归档标记）都会让
 *   「父篇 ADR 的最后提交」变新 ⇒ 顺序类判据误报 ⇒ 提交门被卡死。
 *   不给出 ⇒ 文件级语义（与本函数引入时逐字一致）。
 * ⚠ 精度前提：该字面量在目标文件里应**只出现一次**（否则「次数变化」可能来自别处 ⇒ 调用方负责断言）。
 */
export function lastCommitSha(cwd: string, file: string, literal?: string): string {
  // ⚠ **两条命令形态都逐字保留**（归档 spec `class-write-scope-alignment` 的 AC10④ 对形态的逐字要求
  //   ⇒ 由 `tests/config-guards.test.ts` 的「命令形态不得漂移」用例钉住）⇒ 用三元而非拼接参数。
  const args = literal
    ? ["log", "-1", "-S", literal, "--format=%H", "--", file]
    : ["log", "-1", "--format=%H", "--", file]
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      timeout: REAL_REPO_GIT_CALL_TIMEOUT_MS,
    }).trim()
  } catch (err) {
    rethrowIfCallTimeout(err, `git log -1 ${literal ? `-S${literal} ` : ""}--format=%H -- ${file}`)
    return ""
  }
}

/** `a` 是否为 `b` 的祖先或同一 commit。任何**非超时**失败 ⇒ false ⇒ 调用方判红（语义与抽函数前逐字一致）。 */
export function isAncestor(cwd: string, a: string, b: string): boolean {
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", a, b], {
      cwd,
      stdio: "ignore",
      timeout: REAL_REPO_GIT_CALL_TIMEOUT_MS,
    })
    return true
  } catch (err) {
    rethrowIfCallTimeout(err, `git merge-base --is-ancestor ${a} ${b}`)
    return false
  }
}

/** 真仓薄包装：某文件在本仓的最后提交 sha（`literal` 给出时 = 该字面量出现次数最后变化的提交）。 */
export function lastCommitShaInRepo(file: string, literal?: string): string {
  return lastCommitSha(ROOT, file, literal)
}

/**
 * 本仓某目录下**已入库**（在 git 索引里）的文件列表（仓相对路径）。
 *
 * ⚠ 语义 = **在索引里**（不是「有提交历史」）⇒ **已 `git add` 未提交**的文件**也会**被算进去
 *   （这是有意的：opencode 加载 `plugins/` 下的**磁盘文件**，不读 git ⇒
 *   「已暂存未提交」的插件同样会被 server 加载 ⇒ 不算「已入库」会给出假绿）。
 *   ⇒ 若要判「已**提交**」，请用 `lastCommitShaInRepo(file)`（非空 ⇔ 有提交历史）。
 *
 * ⚠ **为什么需要它**：`tests/plugins-tracked.test.ts` 要判「`plugins/` 下每个文件都已入库」
 *   —— 未入库的插件会被 server **直接加载**（机制面漂移不可见，2026-12-04 现场事故）。
 *   ⚠ 唯一入口原则：真实仓 git 访问只能走本模块（见 `tests/real-repo-git-budget.test.ts`）。
 */
export function trackedFilesInRepo(relDir: string): string[] {
  try {
    return execFileSync("git", ["ls-files", "--", relDir], {
      cwd: ROOT,
      encoding: "utf8",
      timeout: REAL_REPO_GIT_CALL_TIMEOUT_MS,
    })
      .split("\n")
      .filter(Boolean)
  } catch (err) {
    rethrowIfCallTimeout(err, `git ls-files -- ${relDir}`)
    return []
  }
}

/**
 * 真仓薄包装：某文件在 git **索引**里的 mode（`git ls-files -s` 第一列，如 `100755`）。
 * 未入库 / 非 git 目录 ⇒ 返回 `""`（调用方判红；判据不得静默通过）。
 */
export function indexModeInRepo(relFile: string): string {
  try {
    const out = execFileSync("git", ["ls-files", "-s", "--", relFile], {
      cwd: ROOT,
      encoding: "utf8",
      timeout: REAL_REPO_GIT_CALL_TIMEOUT_MS,
    }).trim()
    return out ? out.split(/\s+/)[0]! : ""
  } catch (err) {
    rethrowIfCallTimeout(err, `git ls-files -s -- ${relFile}`)
    return ""
  }
}

/** 真仓薄包装：`a` 是否为 `b` 的祖先或同一 commit（两者都在**本仓**）。 */
export function isAncestorInRepo(a: string, b: string): boolean {
  return isAncestor(ROOT, a, b)
}
