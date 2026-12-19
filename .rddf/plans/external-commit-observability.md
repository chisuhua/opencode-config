# external-commit-observability Implementation Plan

> **For agentic workers:** Implement this plan task-by-task, following the TDD 5-step structure below. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 按已签批的 `ADR-commit-verification-gate` SU 2026-12-19 给「外部提交（非 opencode 触发）」补 advisory 可观测性：未观测提交检测（reflog × commit-observations 差分）+ HEAD 离线子集红，零阻断、不改门禁判定。

**Architecture:** 新纯逻辑模块 `lib/commit-gate-advisory.ts`（常量 / 账本记录解析格式化 / reflog 差量 / 水位 / 退出码映射 / 队列循环 `runAdvisoryCycle`）→ CLI `scripts/commit-gate-advisory.ts` 由 `.githooks/post-commit` 后台调用（单飞 + pending + grace 排空）；`scripts/commit-gate-doctor.ts` 增 `--head-subset` 与 `--read-notices`（默认在场性模式不变）；共享动作谓词从 `plugins/commit-observer.ts` 导出，轻量观测读取加在 `lib/delegate-commit-attribution.ts`；D9⑲ 四面登记 + 回滚清单锚点同批。

**Tech Stack:** TypeScript + Bun（`bun:test`）、Bash hook、git。不引入新依赖。

---

## File Structure

### Production Code

| File | Responsibility |
|---|---|
| `lib/commit-gate-advisory.ts` | NEW：advisory 纯逻辑（常量、账本记录解析/格式化、退出码映射、reflog 差量、水位/pending 决策、`runAdvisoryCycle`） |
| `scripts/commit-gate-advisory.ts` | NEW：hook 后台 CLI（单飞锁、pending、grace 排空、写账本；注入时钟只用函数参数/测试 DI） |
| `lib/delegate-commit-attribution.ts` | MODIFY：新增 `readObservedShas(workRoot)`（轻量读取，不做 `gitCommitReachable` spawn）；`readObservations` 默认行为不变 |
| `plugins/commit-observer.ts` | MODIFY：从 `COMMIT_REFLOG_ACTION` 抽导出 `isCommitCreatingReflogEntry(action)`（排除纯移动条目；观测口径/落点不变） |
| `scripts/commit-gate-doctor.ts` | MODIFY：加 `--head-subset`（HEAD 离线子集红）与 `--read-notices`（读账本）；默认模式 0/1/2 不变 |
| `.githooks/post-commit` | MODIFY：后台接线（nohup；git 解析 worktree root；pending 先于锁；同步段摘要 < 500ms；恒 exit 0） |
| `docs/adr/ADR-commit-verification-gate.md` | MODIFY：D9 表 ⑲ 行、D9⑱ 改写、D9 计数表述、`Status` 行 SU 标记回填 |
| `docs/MULTI-AGENT-DESIGN.md` | MODIFY：§2.8.8 索引 ⑲ 行 + 陈旧计数串同步 |
| `tests/config-guards.test.ts` | MODIFY：EXPECTED.lib 加 `commit-gate-advisory.ts`（+ 必要时新测试文件登记） |
| `.rddf/rollback/commit-gate.json` / `registry.json` / `.rddf/rollback/delegate-knowledge-delivery.json` | MODIFY：`delete[]` / `edits[]` 同批 + proving → drill → active |

### Tests

| File | Responsibility |
|---|---|
| `tests/commit-gate-advisory.test.ts` | NEW：谓词 / 轻量读 / 账本记录 / 退出码映射 / reflog 差量 / 水位/grace/pending 决策 / 夹具仓 `runAdvisoryCycle` |
| `tests/commit-gate-advisory-cli.test.ts` | NEW：CLI 单飞/pending/摘要、doctor `--head-subset` / `--read-notices`、hook 接线顺序（e2e-runtime 缺失仍跑） |
| `tests/commit-gate-doctor.test.ts` | 回归：doctor 默认模式 0/1/2 不变（可在既有文件加断言） |
| `tests/commit-gate-d9-registration.test.ts` | MODIFY：计数 18→19、探针 id ⑲→⑳、JSDoc ⑲ 行 |
| 既有 `tests/rollback-manifests.test.ts` / `rollback-registry.test.ts` / `config-guards.test.ts` | 回归（锚点 / 新增文件闸门 / 状态词表） |

---

### Task 1: 共享 reflog 谓词 + 轻量观测读取

**Files:**
- Modify: `plugins/commit-observer.ts`
- Modify: `lib/delegate-commit-attribution.ts`
- Test: `tests/commit-gate-advisory.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// tests/commit-gate-advisory.test.ts
import { describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import { isCommitCreatingReflogEntry } from "../plugins/commit-observer.ts"
import { appendObservation, readObservedShas } from "../lib/delegate-commit-attribution.ts"

describe("Task 1: 共享谓词 + 轻量观测读取", () => {
  test("isCommitCreatingReflogEntry 区分产生提交 vs 纯移动条目", () => {
    expect(isCommitCreatingReflogEntry("commit: x")).toBe(true)
    expect(isCommitCreatingReflogEntry("commit (initial): x")).toBe(true)
    expect(isCommitCreatingReflogEntry("rebase (pick): x")).toBe(true)
    expect(isCommitCreatingReflogEntry("rebase (start): checkout abc")).toBe(false)
    expect(isCommitCreatingReflogEntry("rebase (finish): returning to refs/heads/main")).toBe(false)
    expect(isCommitCreatingReflogEntry("checkout: moving from a to b")).toBe(false)
    expect(isCommitCreatingReflogEntry("merge x: Fast-forward")).toBe(false)
  })

  test("readObservedShas 返回全部 sha 且不触发 reachable 检查", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "advisory-obs-"))
    const prev = process.env.RDDF_COMMIT_OBSERVATIONS_DIR
    process.env.RDDF_COMMIT_OBSERVATIONS_DIR = dir
    try {
      const workRoot = path.join(dir, "repo-not-git")
      appendObservation({ workRoot, sessionID: "s1", sha: "a".repeat(40), paths: ["x"], at: 1 })
      appendObservation({ workRoot, sessionID: "s2", sha: "b".repeat(40), paths: ["y"], at: 2 })
      const shas = readObservedShas(workRoot)
      expect(shas.has("a".repeat(40))).toBe(true)
      expect(shas.has("b".repeat(40))).toBe(true)
    } finally {
      if (prev === undefined) delete process.env.RDDF_COMMIT_OBSERVATIONS_DIR
      else process.env.RDDF_COMMIT_OBSERVATIONS_DIR = prev
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/commit-gate-advisory.test.ts`
Expected: FAIL — `isCommitCreatingReflogEntry` / `readObservedShas` 未导出（import 报错）。

- [ ] **Step 3: Write minimal implementation**

`plugins/commit-observer.ts` 导出（`COMMIT_REFLOG_ACTION` 与 `FAST_FORWARD_REFLOG` 保持不变）：

```ts
/** 产生提交的 reflog 动作（共享谓词；纯移动条目不算）。 */
export function isCommitCreatingReflogEntry(action: string): boolean {
  if (!COMMIT_REFLOG_ACTION.test(action)) return false
  if (FAST_FORWARD_REFLOG.test(action)) return false
  if (/^rebase \((?:start|finish|abort)\)/i.test(action)) return false
  return true
}
```

`lib/delegate-commit-attribution.ts` 新增（复用 `observationStorePath`，**不调 `gitCommitReachable`**）：

```ts
/** 只读观测桶里的全部 sha（轻量读取：不做 reachable 的 git spawn）。 */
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
      // 坏行跳过
    }
  }
  return out
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/commit-gate-advisory.test.ts`
Expected: PASS（2 pass）。

- [ ] **Step 5: Defer commit**

按仓库约定，execute 阶段不逐任务 commit；所有变更将在 archive 阶段统一提交。

---

### Task 2: advisory 账本记录 + 退出码映射（纯逻辑）

**Files:**
- Create: `lib/commit-gate-advisory.ts`
- Test: `tests/commit-gate-advisory.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import {
  ADVISORY_GRACE_MS,
  formatAdvisoryRecord,
  parseAdvisoryLedgerLine,
  mapModelCatalogExitCode,
  mapAnchorsExitCode,
} from "../lib/commit-gate-advisory.ts"

test("账本记录 round-trip；旧自由文本行 / 坏行被忽略", () => {
  const rec = {
    kind: "unobserved-commit", sha: "a".repeat(40), at: 1700000000000,
    worktree: "/repo", reason: "未观测提交（疑似绕过）",
  } as const
  const line = formatAdvisoryRecord(rec)
  expect(line.includes("\n")).toBe(false)
  expect(parseAdvisoryLedgerLine(line)).toEqual(rec)
  expect(parseAdvisoryLedgerLine("未声明 ⇒ 三判据不设门禁")).toBeNull()
  expect(parseAdvisoryLedgerLine("{bad json")).toBeNull()
})

test("常量与退出码映射（不可判定 ≠ 绿）", () => {
  expect(ADVISORY_GRACE_MS).toBeGreaterThan(2000)
  expect(mapModelCatalogExitCode(0)).toBe("green")
  expect(mapModelCatalogExitCode(1)).toBe("red")
  expect(mapModelCatalogExitCode(2)).toBe("red")
  expect(mapModelCatalogExitCode(3)).toBe("undetermined")
  expect(mapModelCatalogExitCode(127)).toBe("undetermined")
  expect(mapAnchorsExitCode(0)).toBe("green")
  expect(mapAnchorsExitCode(2)).toBe("red")
  expect(mapAnchorsExitCode(3)).toBe("undetermined")
  expect(mapAnchorsExitCode(1)).toBe("undetermined")
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/commit-gate-advisory.test.ts -t "账本记录"` / `-t "退出码映射"`
Expected: FAIL — 模块不存在。

- [ ] **Step 3: Write minimal implementation**

`lib/commit-gate-advisory.ts`：

```ts
export const ADVISORY_GRACE_MS = 4000 // > COMMIT_TAIL_WINDOW_MS(2000)
export const ADVISORY_MAX_BATCH = 100
export const ADVISORY_DRAIN_BUDGET_MS = 15_000
export const ADVISORY_RETRIGGER_MAX = 3
export const ADVISORY_KINDS = [
  "unobserved-commit", "head-subset-red", "head-subset-undetermined", "baseline", "watermark",
] as const

export interface AdvisoryRecord {
  kind: string
  sha: string
  at: number
  worktree: string
  reason: string
  check?: string
  exit?: number
}

export function formatAdvisoryRecord(rec: AdvisoryRecord): string {
  return JSON.stringify(rec)
}

export function parseAdvisoryLedgerLine(line: string): AdvisoryRecord | null {
  const t = line.trim()
  if (!t.startsWith("{")) return null
  try {
    const o = JSON.parse(t) as Partial<AdvisoryRecord>
    if (typeof o.kind !== "string" || typeof o.sha !== "string") return null
    return {
      kind: o.kind,
      sha: o.sha,
      at: typeof o.at === "number" ? o.at : 0,
      worktree: typeof o.worktree === "string" ? o.worktree : "",
      reason: typeof o.reason === "string" ? o.reason : "",
      ...(typeof o.check === "string" ? { check: o.check } : {}),
      ...(typeof o.exit === "number" ? { exit: o.exit } : {}),
    }
  } catch {
    return null
  }
}

export function mapModelCatalogExitCode(code: number): "green" | "red" | "undetermined" {
  if (code === 0) return "green"
  if (code === 1 || code === 2) return "red"
  return "undetermined"
}

export function mapAnchorsExitCode(code: number): "green" | "red" | "undetermined" {
  if (code === 0) return "green"
  if (code === 2) return "red"
  return "undetermined"
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/commit-gate-advisory.test.ts`
Expected: PASS。

- [ ] **Step 5: Defer commit**

按仓库约定，execute 阶段不逐任务 commit。

---

### Task 3: 检测周期（reflog 差量 / 基线 / 水位下界 / grace / 退出前置条件）+ CLI

**Files:**
- Create: `lib/commit-gate-advisory.ts`（追加载入/规划函数）
- Create: `scripts/commit-gate-advisory.ts`
- Test: `tests/commit-gate-advisory.test.ts`

- [ ] **Step 1: Write the failing test**（夹具仓：声明仓 + 外部提交 + 观测桶）

```ts
import { execFileSync } from "node:child_process"
import { runAdvisoryCycle } from "../lib/commit-gate-advisory.ts"

test("未观测提交：声明仓内外部提交 ⇒ unobserved-commit 恰一行；已观测不报；基线不回溯", () => {
  const repo = mkdtempSync(path.join(tmpdir(), "advisory-repo-"))
  execFileSync("git", ["init", "-q", repo])
  execFileSync("git", ["-C", repo, "config", "user.email", "t@t"])
  execFileSync("git", ["-C", repo, "config", "user.name", "t"])
  // 声明仓（.rddf/commit-gate.json tracked 与否本测试只求声明文件存在）
  writeFileSync(path.join(repo, "a.txt"), "1\n")
  execFileSync("git", ["-C", repo, "add", "a.txt"])
  execFileSync("git", ["-C", repo, "commit", "-q", "-m", "c1"])
  const sha = execFileSync("git", ["-C", repo, "rev-parse", "HEAD"], { encoding: "utf8" }).trim()

  // 首跑：只写基线（不逐条报）
  runAdvisoryCycle({ workRoot: repo, now: Date.now() + 60_000, observations: new Set() })
  // 第二次：过了 grace ⇒ 报 kind=unobserved-commit 行
  runAdvisoryCycle({ workRoot: repo, now: Date.now() + 60_000, observations: new Set() })
  const ledger = parseLedgerLines(ledgerFile(repo))
  expect(ledger.filter((r) => r.kind === "unobserved-commit" && r.sha === sha).length).toBe(1)
  expect(ledger.filter((r) => r.kind === "unobserved-commit").length).toBe(1)
  expect(execFileSync("git", ["-C", repo, "status", "--porcelain"]).toString()).toBe("")
  rmSync(repo, { recursive: true, force: true })
})
```

> 说明：`runAdvisoryCycle` 接受注入的 `now` / `observations`（时钟与观测只走函数参数，**不走 env**）；生产 CLI 用 `Date.now()` 与 `readObservedShas(workRoot)`。测试辅助 `parseLedgerLines` / `ledgerFile` 用 `noticeLedgerPath` 取路径 + `parseAdvisoryLedgerLine` 解析（写在测试文件内）。

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/commit-gate-advisory.test.ts -t "未观测提交"`
Expected: FAIL — `runAdvisoryCycle` 未定义。

- [ ] **Step 3: Write minimal implementation**

在 `lib/commit-gate-advisory.ts` 追加：

```ts
export interface CycleDeps {
  workRoot: string
  now: number
  observations: Set<string>
  logger?: (msg: string) => void
}
// 读取 ledger → 基线行（无则写一行 baseline「跳过 N 条历史」并返回）；
// 读 watermark 行（per-worktree，损坏/缺失/不在 reflog ⇒ 不当作已扫 ⇒ 从基线重扫）；
// 解析 `git reflog --format=%H%x09%gs`；只取 isCommitCreatingReflogEntry 且 sha 不在 observations 者；
// grace：reflog 条目本地时间戳（`--date=unix` 解析 `%gd` 的 `HEAD@{<unix>}`）早于 now-GRACE 才判；
// 每个 (kind,sha) 去重写账本（append）；水位只推进到「已过 grace 且已完成判定」的条目；
// 退出前置条件：若水位后仍有 grace 内未判条目 ⇒ 不推进水位、返回 { more: true }（由 CLI 补等/延迟自触发）。
export function runAdvisoryCycle(deps: CycleDeps): { wrote: number; more: boolean } { /* …见实现… */ }
```

`scripts/commit-gate-advisory.ts`（薄 CLI）：解析 `--work-root`（缺省 `git rev-parse --show-toplevel`），获取单飞锁（`<common-dir>/info/commit-gate-advisory.lock`），读/写按 worktree 键控的 pending 标记，调用 `runAdvisoryCycle` 循环排空（在 `ADVISORY_DRAIN_BUDGET_MS` 内、批 `ADVISORY_MAX_BATCH`），异常静默返回 0（hook 侧只做 advisory）。

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/commit-gate-advisory.test.ts`
Expected: PASS（含首跑不洪水、幂等、水位不越过 grace 内条目）。

- [ ] **Step 5: Defer commit**

按仓库约定，execute 阶段不逐任务 commit。

---

### Task 4: HEAD 离线子集红（doctor `--head-subset`）

**Files:**
- Modify: `scripts/commit-gate-doctor.ts`（+ `lib/commit-gate-advisory.ts` 的常量/映射）
- Test: `tests/commit-gate-advisory-cli.test.ts`

- [ ] **Step 1: Write the failing test**（用 fixture 仓 + 假上游/假 model-catalog 目录）

```ts
test("--head-subset：读 HEAD tree 而非工作树；红 ⇒ notice；绿不写行", () => {
  // 夹具：git 仓，HEAD 提交里放一个「未核验引用」的 model-fallback.json 形态 / 或 stub 命令
  // 断言：把工作树改绿而 HEAD 仍红 ⇒ 仍判红；HEAD 绿而工作树脏 ⇒ 不写行
  const out = spawnSync(process.execPath, ["scripts/commit-gate-doctor.ts", "--head-subset", "--work-root", repo], { encoding: "utf8" })
  expect(out.status).toBe(0) // advisory：doctor 子模式不因红而抛错；账本可查
  expect(ledgerLines(repo).some((r) => r.kind === "head-subset-red" && r.sha === head)).toBe(true)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/commit-gate-advisory-cli.test.ts -t "head-subset"`
Expected: FAIL — 未识别 `--head-subset`。

- [ ] **Step 3: Write minimal implementation**

`scripts/commit-gate-doctor.ts`：在入口解析 `--head-subset`、`--read-notices`、`--work-root`；**默认路径（无 flags）保持原在场性 liveness 判定 0/1/2 不变**。`--head-subset` 分支：
1. `sha` = `git rev-parse HEAD`（unborn/非 git ⇒ 静默 exit 0）
2. 物化：`git archive <sha> | tar -x -C <mkdtemp>`（`trap`/finally 清理；不写 `.git/worktrees/`）
3. 清环境：`GIT_DIR`/`GIT_WORK_TREE`/`GIT_INDEX_FILE`/`GIT_COMMON_DIR`/`MODEL_FALLBACK_CONF`/`OPENCODE_CONF`/`MODEL_CATALOG_VERIFIED` 删除
4. 在**物化树内**跑两条命令（单一常量）：
   - `bun scripts/model-catalog-check.ts --mode verified`（cwd=物化树）
   - `bash scripts/check-upstream-anchors.sh --require-src`（cwd=物化树）
5. 按 `mapModelCatalogExitCode` / `mapAnchorsExitCode` 判 `green | red | undetermined`；绿不写行；else `appendAdvisoryRecord(workRoot, {kind:"head-subset-red"|"head-subset-undetermined", ...})`；同 `(kind,sha,check)` 去重。

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/commit-gate-advisory-cli.test.ts`
Expected: PASS；且 `bun test tests/commit-gate-doctor.test.ts` 回归全绿。

- [ ] **Step 5: Defer commit**

按仓库约定，execute 阶段不逐任务 commit。

---

### Task 5: doctor `--read-notices` + `.githooks/post-commit` 接线

**Files:**
- Modify: `scripts/commit-gate-doctor.ts`
- Modify: `.githooks/post-commit`
- Test: `tests/commit-gate-advisory-cli.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
test("post-commit：e2e-runtime 缺失仍跑检测且 exit 0；--read-notices 可读账本；账本不存在不创建", () => {
  // 1) 临时 clone 夹具：删掉 scripts/e2e-runtime.sh ⇒ 跑 .githooks/post-commit ⇒ exit 0 且待处理标记/后台被触发
  // 2) 账本不存在时跑 hook ⇒ 目录/账本不被创建
  // 3) `bun scripts/commit-gate-doctor.ts --read-notices --work-root <repo> --json` ⇒ 可解析输出 + exit 0
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/commit-gate-advisory-cli.test.ts -t "post-commit"`
Expected: FAIL。

- [ ] **Step 3: Write minimal implementation**

`.githooks/post-commit`（保持既有 e2e-runtime 段不变，**新段放在 `[[ -x "$SCRIPT" ]] || exit 0` 之前并始终可达**）：

```bash
# commit-gate advisory（SU 2026-12-19）：advisory，永不阻塞
WT="$(git -C "$PWD" rev-parse --show-toplevel 2>/dev/null || true)"
if [ -n "$WT" ] && [ -f "$WT/.rddf/commit-gate.json" ]; then
  # pending 标记（按 canonical workRoot 键控）——由 CLI 负责；这里先同步摘要（尾部读取，<500ms）
  bun "$ROOT/scripts/commit-gate-doctor.ts" --print-notices-summary --work-root "$WT" 2>/dev/null || true
  nohup bun "$ROOT/scripts/commit-gate-advisory.ts" --work-root "$WT" >> /dev/null 2>&1 &
fi
exit 0
```

> ⚠ worktree root 用 `git rev-parse --show-toplevel`（**不得**用脚本位置 `$ROOT`：linked worktree 会是主仓根）。同步摘要必须尾部读取（`tail -n` + 行计数），不整份 `JSON.parse`；账本不存在时静默跳过且不创建。`--read-notices` 输出 `{count, latest}`（`--json` 可机读），exit 0。

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/commit-gate-advisory-cli.test.ts`
Expected: PASS；`bun test tests/commit-gate-doctor.test.ts` 仍绿。

- [ ] **Step 5: Defer commit**

按仓库约定，execute 阶段不逐任务 commit。

---

### Task 6: D9⑲ 四面登记 + 计数同步 + 新增文件闸门

**Files:**
- Modify: `docs/adr/ADR-commit-verification-gate.md`
- Modify: `docs/MULTI-AGENT-DESIGN.md`
- Modify: `tests/commit-gate-d9-registration.test.ts`
- Modify: `tests/config-guards.test.ts`
- Test: `tests/commit-gate-d9-registration.test.ts` + `tests/config-guards.test.ts`

- [ ] **Step 1: Write the failing test**（改守卫期望的探针与计数）

`tests/commit-gate-d9-registration.test.ts`：
- 文件头加 `- **D9⑲** 外部提交（非 opencode 触发）不在门禁内 ⇒ 见 ADR D9 表（判据真源）`
- 计数断言 `expect(expected.length).toBe(18)` → `19`、`toBe(18)` → `19`、探针 id `⑲` → `⑳`（AC3/AC4/AC5 内的探针同步）
- `tests/config-guards.test.ts` 的 `EXPECTED.lib` 加 `"commit-gate-advisory.ts"`（含注释）

Run: `bun test tests/commit-gate-d9-registration.test.ts`
Expected: FAIL（ADR D9 表缺 ⑲ 行 / MAD 缺索引行）。

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/commit-gate-d9-registration.test.ts`
Expected: 报 `ADR D9 表应恰 19 项，实际 18` / `测试注释缺 D9⑲` 等。

- [ ] **Step 3: Write minimal implementation**

- `docs/adr/ADR-commit-verification-gate.md`：
  - D9 标题 `十八项` → `十九项`；标识行 `D9① … D9⑱` → `D9① … D9⑲`；V10 行同步 `十八项` → `十九项`
  - D9 表新增行：`| ⑲ | **外部提交（非 opencode 触发）不在门禁内** | 防「…」；不防「…」；缓解 = 未观测提交检测 + HEAD 离线子集红（SU 2026-12-19） |`
  - D9⑱ 行改写：补「第 4/5 类留痕 + doctor 读账本」（SU 2026-12-19 为准）
  - `Status` 行回填 `**SU 2026-12-19（外部提交的可观测性）：Accepted**`
- `docs/MULTI-AGENT-DESIGN.md`：§2.8.8 加 `- **D9⑲** 外部提交（非 opencode 触发）不在门禁内 ⇒ 见 ADR D9 表（判据真源）`；`:493` 十八项 → 十九项；`:497` 十六项 → 十九项；`:499` `①…⑯` → `①…⑲`
- `tests/config-guards.test.ts` EXPECTED.lib 加 `commit-gate-advisory.ts`

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/commit-gate-d9-registration.test.ts tests/config-guards.test.ts`
Expected: PASS（19 项四面齐备；新增文件闸门绿）。

- [ ] **Step 5: Defer commit**

按仓库约定，execute 阶段不逐任务 commit。

---

### Task 7: 回滚面同批（清单锚点 + registry proving → drill → active）

**Files:**
- Modify: `.rddf/rollback/commit-gate.json`
- Modify: `.rddf/rollback/registry.json`
- Modify: `.rddf/rollback/delegate-knowledge-delivery.json`
- Test: `tests/rollback-manifests.test.ts` / `tests/rollback-registry.test.ts`

- [ ] **Step 1: Write the failing test / 漂移暴露**

Run: `bun test tests/rollback-manifests.test.ts`
Expected: FAIL —— ADR 锚点行（Status / D9 标题 / 标识行 / V10 / D9⑱ / D9⑲ 新行）与 `.githooks/post-commit` / `scripts/commit-gate-doctor.ts` / `plugins/commit-observer.ts` / `lib/delegate-commit-attribution.ts` / `tests/config-guards.test.ts` 的 `find` 漂移。

- [ ] **Step 2: Run tests to verify red**

Run: `bun test tests/rollback-manifests.test.ts tests/rollback-registry.test.ts`
Expected: 报出 `find_count` 漂移 / 新文件未入 `delete[]` 等。

- [ ] **Step 3: Write minimal implementation**

- `.rddf/rollback/commit-gate.json`：按新文本重算 `edits[]` 的 `find`/`replace`（Status 行、D9 标题、标识行、V10 行、D9⑱ 行、新增 D9⑲ 行）；`delete[]` 加新文件（`lib/commit-gate-advisory.ts`、`scripts/commit-gate-advisory.ts`、新测试文件）；`edits[]` 加既有被改文件的回退条目（`.githooks/post-commit`、`scripts/commit-gate-doctor.ts`、`plugins/commit-observer.ts`、`lib/delegate-commit-attribution.ts`、`tests/config-guards.test.ts` 的 EXPECTED.lib 行、`tests/commit-gate-d9-registration.test.ts`）
- `registry.json`：`commit-gate` 条目 + G2 组 `delegate-commit-attribution`（其成员 `front-knowledge-capability` / `delegate-delivery-evidence` 同 manifest）→ `proving`；同步 `delegate-knowledge-delivery.json` 的新文件 edit/delete
- 隔离副本 drill：`bun scripts/rollback-drill.ts .rddf/rollback/commit-gate.json`（及 G2 清单）⇒ PASS 后回填 `last_drill` 并把状态转回 `active`（下一提交）

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/rollback-manifests.test.ts tests/rollback-registry.test.ts`
Expected: PASS；再跑 drill，PASS 后回填。

- [ ] **Step 5: Defer commit**

按仓库约定，execute 阶段不逐任务 commit。

---

### Task 8: 全量回归 + AC 取证

**Files:**
- Test: `tests/**`

- [ ] **Step 1: 写取证清单（对照 AC1–AC6 / V27–V30）**

把 AC1–AC6 逐条映射到新增测试用例标题（含正例 / 负例 / 变红），写入 `.rddf/reviews/external-commit-observability-verify.md`（verifier 产物；builder 只在此前保证用例命中）。

- [ ] **Step 2: Run tests to verify 红→绿**

Run: `bun test tests/`（全量，预期在 ~103s 级）；`bash scripts/check-upstream-anchors.sh`
Expected: 全绿（含新增用例）。

- [ ] **Step 3: 全量复核 AC 覆盖**

对照 `openspec/changes/external-commit-observability/proposal.md` 的 AC1–AC7 逐条检查：AC1–AC6 由本 change 覆盖；AC7（architect 回填 AC 映射）留待 arch 侧。

Run: `bun test tests/commit-gate-advisory.test.ts tests/commit-gate-advisory-cli.test.ts tests/commit-gate-d9-registration.test.ts tests/config-guards.test.ts tests/rollback-manifests.test.ts tests/rollback-registry.test.ts`
Expected: 全绿。

- [ ] **Step 4: Run full suite one more time（回归）**

Run: `bun test tests/ && bash scripts/check-upstream-anchors.sh`
Expected: exit 0（全绿）。

- [ ] **Step 5: Defer commit**

按仓库约定，execute 阶段不逐任务 commit；变更在 archive 阶段统一提交。
