# 验收报告：commit-gate 未声明仓留痕的落点迁移（SU 2026-12-11）

- 日期：2026-12-11
- 验收对象：`docs/adr/ADR-commit-verification-gate.md` **SU 2026-12-11** 的 **V26**（六项）
- 机制实现：`778d076`（落点迁 `<git-common-dir>/info/`）＋ `d65092f`（回滚面回填）
- 判据真源：ADR 的 V26；起因与 D1 取证见 `.rddf/reviews/delegate-committed-change-evidence-ac1-verify.md`
- 结论：**V26 的真实链路形态 = PASS（9/9）**；**V26 相关用例 = 19 例全绿**（**夹具级 14 例** = `tests/commit-gate-undeclared-trace.test.ts`，含 2026-12-13 补的 **⑥ 三个落点布局** ＋ **delegate 级 5 例** = `tests/delegate-commit-gate-ledger.test.ts`，含 2026-12-13 补的 **⑤「已跟踪干净账本」零交付**）；⚠ 另有 `tests/commit-gate-plugin-baseline.test.ts` **6 例**（**V20–V25 的回归面**）仍绿但**不计入** V26 证据；**V26 已于 2026-12-13 六项齐备后勾选**（见 §5）
- 已用轮次：**1**

## 1. 缺陷是什么（修复前的实测）

未声明 `commit-gate.json` 的仓里，门禁在**提交时**把自己的留痕写进**工作树**
（`.rddf/state/commit-gate-notices.jsonl`）⇒ `delegate` 的交付证据（工作树差集 ∪ 提交观测）把它算成
**后端产出**：

| 修复前实测（2026-12-11，`rg7c`） | 值 |
|---|---|
| `changed_files` | `[".rddf/state/commit-gate-notices.jsonl", "src/commit-probe.txt"]` ← **多了门禁自己的记账** |
| `out_of_scope_files` | `[".rddf/state/commit-gate-notices.jsonl"]` ← **假越界**（scope 只有 `src`） |
| `artifacts` | `2` ← 被抬高 |
| `evidence_base` / `evidence_head` | 相同 ⇒ 窗口内零提交（那次是工作树形态） |

更严重的一层（代码推演）：`appendNotice` 在**未声明分支就先落盘**（早于暂存区判据）⇒ 后端任何一次
`git commit` 尝试（哪怕空的失败提交）都会写一行 ⇒ `artifacts ≥ 1` ⇒ 把「零交付 + 早停」的
`no_work_evidence` **洗成 false** ⇒ `unverified` 判定被绕过。

## 2. 决策与实现（要点）

落点迁到 **`<git-common-dir>/info/commit-gate-notices.jsonl`**（`git rev-parse --git-common-dir` + resolve）。
**修写入方，不修消费者**（消费侧过滤会把「后端自己写同一路径」的真实越界一并隐藏）。
落点解析的**单一真源**在 `lib/commit-gate.ts::noticeLedgerPath`；插件复用它。

## 3. 真实链路复验（9/9 PASS）

脚本：`/tmp/opencode/rg7-d1-recheck.sh`（一次性驱动，不入仓）
场景：全新 fixture（**未声明** `commit-gate.json`）→ 真实 front 会话 → `delegate(agent=build, role_class=builder,
scope=["src"])` → 后端写 `src/commit-probe.txt` 并 `git add` + `git commit` → 解析 delegate 摘要。

运行现场：后端 `session_id` 见摘要；`base = 7642b84e…` → `head = b53f681f…`；
`common-dir = /workspace/main/rdd-workflow-e2e-rg/rg7d/.git`。

| # | 判据 | 实测 | 判定 |
|---|---|---|---|
| ① | `changed_files` **只有**真实产物 | `["src/commit-probe.txt"]` | **PASS** |
| ② | `out_of_scope_files` 为空 | `[]` | **PASS** |
| ③ | `artifacts == 1`（不是 2） | `1` | **PASS** |
| ④ | `changed_files_unattributed` 为空 | `[]` | **PASS** |
| ⑤ | `evidence_head ≠ evidence_base` | `7642b84e…` → `b53f681f…` | **PASS** |
| ⑤b | 该路径返回时工作树干净 | `git status --porcelain -- src/commit-probe.txt` → 空 | **PASS** |
| ⑥a | 工作树内**不存在**旧留痕文件 | `.rddf/state/commit-gate-notices.jsonl` 不存在 | **PASS** |
| ⑥b | 新留痕落在 `<common-dir>/info/` | `.git/info/commit-gate-notices.jsonl` 存在 | **PASS** |
| ⑥c | 新留痕内容正确 | `未声明 ⇒ 三判据不设门禁（ADR D3）` | **PASS** |

⇒ **假越界消失**、`artifacts` 回到真实值、留痕**仍可查**（只是换了落点）。

## 4. 夹具级形态（14 例 PASS，含 ⑥ 的三个落点布局）+ delegate 级形态（5 例 PASS，含 ⑤ 的第二前置态）⇒ V26 相关 19 例

`tests/commit-gate-undeclared-trace.test.ts`（重写，**真 git 仓**作 `workRoot`）+ `tests/commit-gate-plugin-baseline.test.ts`：

- **V26① 的四种前置态**（旧工作树路径**不得**被创建 / 追加）：无遗留 / 未跟踪且已存在 / 已跟踪且干净 /
  **已跟踪且委托前已 dirty** ⇒ 逐例断言**旧文件追加前后字节不变** + notice 落在 `noticeLedgerPath(workRoot)`
  （dirty 态最易漏：它被 `beforeSet` 过滤 ⇒ 只看交付字段会「全绿而留痕仍写旧位置」）。
- **V26④**：linked worktree 与主仓**共享同一账本文件**（`--git-common-dir` 口径），且 `git worktree prune` 后仍可读。
- **不变式**：非 git 目录 ⇒ 拿不到落点 ⇒ **静默不写**（不抛错、不写工作树）。
- 既有判据（D3 未声明留痕 / D6 声明不可用 / 尽力而为 / 已声明且合法不留痕）**全部仍绿**。

## 5. 未闭合 / 待他人补（如实登记）

1. ~~**V26②③④⑤ 的 delegate 级夹具未做**~~ → **✅ 已补（2026-12-12，`tests/delegate-commit-gate-ledger.test.ts`，4 例；2026-12-13 再补 **⑤ 的「已跟踪干净账本」零交付** ⇒ 共 5 例）**：
   用**假宿主**驱动真实 delegate 工具，并在窗口内**真的**触发门禁写留痕 ——
   ② 后端提交 scope 内文件 ⇒ `changed_files` 只有真实产物、`artifacts==1`、三类字段均不含留痕；
   ③ 后端**自己**写旧工作树路径（未提交 / 已提交两例）⇒ **仍进** `out_of_scope_files`（防「用路径黑名单替代落点」）；
   ⑤ 只尝试提交（触发留痕）但零交付 ⇒ `no_work_evidence=true` / `outcome=unverified`。
   **判别力已反证**：把落点临时改回旧路径 ⇒ ② 与 ⑤ 两例**变红**（旧路径出现、`changed_files` 非空），
   ③ 两例保持绿（符合预期：它们防的是消费侧黑名单式实现）。
2. **ADR SU 段的 inventory 义务未做** —— SU 要求「本 ADR 批交一份 inventory 记录（`plugins/` 的直接 / 间接写入：
   默认落点 + 可覆盖落点 + 是否可能在 delegate 窗口内执行）」。已知待盘：`role-gate` 的 `ledger.jsonl`、
   `subagent-contract` 的 `config.log`（可指到仓内任意路径）、`commit-observer` 的 `RDDF_COMMIT_OBSERVATIONS_DIR`
   （测试可覆盖到仓内）。⇒ 归属 **architect**，本批未做。
3. **`.rddf/improvements/unmanifested-commit-gate-trace.md` 的 A1 / A2 未同步** —— A1 仍写旧落点、
   A2 仍写「无 `.rddf/state/` 目录 ⇒ 静默跳过」（该失败面**已不存在**）⇒ 归属 **planner**（写集不含本仓）。

## 6. 其它说明

- **回滚面**：`.rddf/rollback/commit-gate.json` 的两条锚点（**D9⑱ 整行** + **Status 行**）随本批改写同步
  （**回滚语义不变**：⑱ 行仍被删除、Status 行仍回滚到「去掉 D10/SU 指针」的目标态）；notes 追加本批义务与
  保留项（`lib/delegate-core.ts` 新增的三个导出在机制回滚后成为死代码 ⇒ 登记为保留项）。
  演练（隔离副本，基线 `778d076`）**PASS**（0 problems / 0 fail）⇒ `last_drill` 已回填、registry 转回 `active`。
- **决策面不入回滚面**：SU 段 / V26 / 元数据行 / CHANGELOG v2.110 / 新审稿记录，按既有约定（与 D10 段同）走
  ADR 的 SU 逆转流程，不在本清单内。
- **审稿链**：oracle 3 轮（REJECT / REJECT / **APPROVE**）+ critic 1 轮（**APPROVE_WITH_CONDITIONS** / 0 BLOCKER /
  12 条 SHOULD_FIX 逐条处置）⇒ 记录在 `.rddf/reviews/adr-commit-gate-ledger-location-review.md`。
