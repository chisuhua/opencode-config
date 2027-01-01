# front-pipeline-checker-coverage — 回滚面评审记录（FPO / FEH / BSO）

- 日期：2026-12-30（2026-12-31 补 oracle 治理面 BLOCK 修复批；2026-12-31 补 BSO recut 出路裁决批）
- 变更：`openspec/changes/front-pipeline-checker-coverage`（C 修订实现批）
- 机制：`front-pipeline-orchestration`（FPO）、`front-engineering-pipeline-handoff`（FEH）、
  `build-side-orchestration`（BSO，前置依赖）

## 依赖事实与有序回滚

FPO 的 checker core（`lib/pipeline-orchestration-check.ts`）依赖 FEH 脚本
`scripts/pipeline-handoff-check.ts` 的导出谓词（`evaluateTrialPredicates`、`ledgerConsumabilityProblems`、
`hasHandoffFirstLine` 等）。反向依赖同样存在：**FPO 的管线代码引用 BSO 侧符号**
（`buildTaskTracker` / `submitIdempotencyStore`，见 `lib/delegate-async.ts::submitPipelineBuildTaskCore`），
而 BSO 的清单要删的正是这些符号的声明块 ⇒ BSO 单独退役会让 FPO 侧残留未定义符号。

⇒ **退役顺序 = FPO → FEH，且 BSO 只能排在 FPO 之后**：

| 机制 | 依赖方向 | 机械约束现状 |
|---|---|---|
| FEH | 依赖 FPO（复用 FPO 的 checker core 所依赖的脚本导出） | registry 挂 `proving_debt{kind:"upstream_consumer", retirement_requires:["front-pipeline-orchestration"]}` ⇒ FPO 未 retired 时 FEH retire 报 `retire_order_blocked`（V16⑦）—— **已机械生效** |
| BSO | 依赖 FPO 存活（其管线代码引用 BSO 侧符号） | **未机械登记**：BSO 的 `proving_debt.kind=bootstrap` 按 M10 形状约束不得带 `retirement_requires`（顺序门 V16⑦ 只对长期债生效）⇒ 目前只有**人工顺序约束** + drill CLI 的隔离副本兜底（`applyDrill` 本身不跑 verify、不查 `last_drill`，故**不能**指望 drill 门挡住直接 apply）。待 architect 在评审真源 `.rddf/reviews/rollback-proving-review.md` 补 `- build-side-orchestration upstream_consumer` 一行后，builder 才能把 BSO 的债改写为 `upstream_consumer`（`retirement_requires:["front-pipeline-orchestration"]`）⇒ 顺序门机械生效。**另案**（评审真源是 architect 写面，builder 流程上不得动） |

> ⚠ 口径纠正（oracle 治理面复审指出）：本文件早前版本写「退役门（drill 必绿）天然把 BSO 挡在 FPO 之后」——**不成立**
> （`applyDrill` 不执行验证命令、不查 `last_drill`；drill CLI 只在隔离副本里验证）。早前版本写「「FPO 在位」态残留仍是合法语法」
> ——**同样不成立**（BSO 清单的前缀/后缀切分只保证 `planDrill` 的 `find` 命中，不保证 apply 后的产物自洽；
> 「FPO 在位」态 apply BSO 会留下顶层残留语句与悬空引用 ⇒ 该态**不可**退役）。

## 锚点重切与清单不自洽修复

- **FPO 清单**：按当前内容重切 `lib/build-adapter.ts` / `lib/delegate-async.ts` 锚点（超 2894B 的段落拆分，replace 不变）。
- **FEH 清单**：按当前内容重切 `scripts/pipeline-handoff-check.ts` / `tests/pipeline-handoff-check.test.ts` 锚点。
  C 批重切时**移除 5 条已陈旧 edit**（原引用 `../A/manifest.md` 与已删除的 `downstream_started_at_missing` 码），
  但这 5 条的**回退语义仍然必需**（脚本要恢复旧码、测试要恢复旧路径写法）⇒ 移除后清单**自相矛盾**：
  回滚态里脚本不再发 `downstream_started_at_missing`，而测试仍断言该码；`shaOf` 辅助函数被删但仍被另一用例调用
  ⇒ 联合演练红 2 例（`下游缺 started_at ⇒ downstream_started_at_missing` / `shaOf is not defined`）。
  **修法**：回滚目标取「96f7339 版清单在 96f7339 树上的回退态」（该组合已 drill PASS），
  按「当前内容 → 该目标」的差异**重生成 18 条 edit**（find 锚当前内容、replace 目标不变），
  并补 2 条漏项：撤掉 C 批追加在测试尾部的共享谓词单测块（脚本回滚后不再导出这些谓词）、
  撤掉 `.rddf/reviews/rollback-proving-review.md` 里 FEH 的长期债名单行（FEH 退役 ⇒ registry 无债 ⇒ 名单须同步，V16/M10）。
  ⚠ 该目标态经核对 = FEH **自身落地前**的 checker 基线（`0cfbdda^`），即「退役整个 FEH 机制 ⇒ 连 D6–D8 增量一起撤回」，
  **不是**把 FEH 内部的旧码引回仍在运行的 FEH。
- **BSO 清单**：D12 前置1/前置2 的删除锚点原本跨 FPO 侧新增行（`pipelineRuntimes.clear()` /
  `pipelineBeforeNodeHook`）⇒ 拆为前缀 / 后缀两条 edit；同批把另外两处跨 FPO 侧行的锚点
  （`pipelinePlan` 字段行 + B-2 分支；`summarizePipelineGeneration` 两行）也切在 FPO 侧行之外
  ⇒ **BSO 清单的锚点在「FPO 在位」与「FPO 已退役」两态都可命中（`planDrill` 层面）；apply 后的产物在两态均不自洽**（见下面的口径纠正与 ④ 段的 FPO→BSO 实测红）。

## 实现面修复（oracle 治理面 BLOCK · 上一轮第 6 项未闭合）

`hasInFlightPipeline`（`lib/delegate-async.ts`）的「持久读异常 fail-closed」此前**只对目录列举异常成立**：
`readTaskHandleRecord` 把 `readFileSync` / `JSON.parse` / schema 校验失败全部吞成 `undefined`
⇒ `hasInFlightPipeline` 的 `if (!rec) continue` 会把**损坏的持久 handle 当作「不是 handle」跳过** ⇒ fail-open
（单条损坏记录即可放行同 `frontSessionId` 的重派）。

**修法**（严格读内联在 `hasInFlightPipeline` 内，不改 `readTaskHandleRecord` —— 后者落在 BSO 清单的 `find` 内，
改动会连带打漂 BSO）：损坏 / 校验不过的持久 handle ⇒ **按在飞处理**（`return true` ⇒ 拒新 submit）。

- 判别力用例（`tests/pipeline-orchestration-b2.test.ts`，AC-06）：起挂起 pipeline → `__pipelineRuntimeForTest.drop`
  模拟重启丢内存 → 把 `<stateRoot>/.rddf/state/task-handles/<handle>.json` 覆写为坏 JSON ⇒ 新 submit 必须
  `rejected` 且 `reason === "pipeline_in_flight"`。
- 证据：**修复前红**（`Expected: "rejected" / Received: "accepted"`）⇒ **修复后绿**（27 pass / 0 fail）。
- 运维出路：损坏文件会**全局**挡住新 submit（无法确认归属 ⇒ 保守按在飞）⇒ 需人工核查并清理该 handle 文件。

## Drill 证据

### ① FPO 单份 drill（隔离副本）

- 命令：`bun scripts/rollback-drill.ts .rddf/rollback/front-pipeline-orchestration.json --json`
- 基线：`390c4f0`（worktree `openspec/front-pipeline-checker-coverage` 的 HEAD）
- 结果：**PASS** —— 回滚后 `bun test tests/` exit 0（`ok: true`）
- 回填：FPO 清单 `last_drill{sha:"390c4f0cb0e64d0d2c0c8d9c596421bdfc52638a", at:"2026-12-30", result:"pass",
  content_hash:"68e211de73252352f4e8945f61ca726977ad688011de8cabcbaed4bec23aa560"}`；registry 条目转 `active`（删 `proving_debt`）。

> 首次执行该 drill 时报 1 fail（`bun test tests/` 2276 pass / 62 skip / 1 fail），失败用例名未落在 drill 的输出窗口内
> （脚本只保留尾部 3000 字符）。同一内容重跑：**PASS**；另用两次手工复演（隔离副本 + 同一份清单手工 apply）
> 均 **0 fail**。⇒ 判为**非确定性失败**，最可能来源是 `tests/model-fallback-plugin.test.ts`
> 对**全局**日志文件 `~/.local/share/opencode/model-fallback.log` 的断言（该文件同时被活会话追加写）。

> ⚠ 2026-12-31：实现面修复（`hasInFlightPipeline` 严格读）⇒ FPO 清单锚点重切 ⇒ 清单内容实质改动 ⇒ 按 D5
> **撤 `last_drill` 退 `proving`**（bootstrap 债）⇒ 上述 ① 的证据对应**修复前**的清单版本；新版本的 drill 见 ④。

### ② FPO → FEH 有序联合演练（隔离副本，先 FPO 后 FEH）

- 步骤：clone HEAD=`390c4f0` → 拷入本批清单 → `applyDrill(FPO)` → `applyDrill(FEH)`（FEH 的
  `retire[]` 因 FPO 已 retired 而放行）→ seed drill env → `ROLLBACK_DRILL_CHILD=1 bun test tests/`
- 结果：**PASS** —— `2215 pass / 59 skip / 0 fail`（exit 0）

### ③ FPO 回滚态下的清单一致性（非 drill 语义的额外校验）

- FPO 回滚后整树 `bun test tests/`：**2338 pass / 1 skip / 0 fail**（含 `tests/rollback-manifests.test.ts`
  的「清单在当前工作树上可执行」守卫 —— 即 FPO 退役后 BSO / FEH 等清单的锚点仍然可执行）。

### ④ 修复后的复跑证据（2026-12-31）

按 ADR L157 的「清单先提交再 drill、回填后 amend」纪律执行：修复批先提交（`694654d`）⇒ 对该提交跑 drill ⇒ 回填 `last_drill` ⇒ 再提交（只补证据）。

- **FPO 单份 drill（基线 `694654d`）**：**PASS**（`ok: true`；回滚后 `bun test tests/` exit 0）。
  回填：`last_drill{sha:"694654d7b87930948f86fa8bd6db9ecc6bc302cc", at:"2026-12-31", result:"pass",
  content_hash:"305852573f3be721c42cd1d6dc4ac9208b4f2e3d839054996ae3fd06ae5e7606"}`；registry 条目转 `active`（删 `proving_debt`）。
  > 该次 drill 的**首次**执行报 2 fail（2275 pass / 62 skip / 2 fail）⇒ 同一 commit 的**手工复演**（隔离副本 + 同一清单 apply）**0 fail**
  > ⇒ 判为非确定性抖动（与 ① 同族：drill 脚本只保留输出尾部 3000 字符，失败用例名不落盘）⇒ 重跑 PASS。
- **FPO → FEH 有序联合演练（修复批）**：`2214 pass / 59 skip / 1 fail` —— 唯一失败为
  `tests/commit-gate-doctor.test.ts` 的「活体：运行中宿主的 commit-gate 插件」组（**查询运行中宿主的插件列表** ⇒ 环境相关；
  该文件单跑 `13 pass / 1 skip / 0 fail`；其源码注释已登记该抖动「doctor 与套件并行跑时曾假红，串行即 PASS」）⇒ **非回滚缺陷**。
  ⚠ **本演练不作为任何 registry 转态的证据门**（FPO 的 `last_drill` 用的是 exit 0 的**单份** drill）；
  未来 FEH 转 `active` 的 drill **必须**以 `verify.commands` exit 0 为准，不得沿用「含环境红仍记 PASS」的措辞口径（critic NIT）。
- **FPO → BSO 有序联合演练（修复批）**：**红** —— `lib/delegate-async.ts` 报 `SyntaxError: Unexpected }`（2658 行）+ 6 fail + 4 errors。
  ⇒ **BSO 清单在「FPO 已退役」态 apply 后仍不自洽**（BSO 的删除块在 `lib/delegate-async.ts` 上不完整覆盖，apply 后留下多余收尾花括号与悬空引用；
  「FPO 在位」态同理留下顶层残留语句）⇒ **BSO 的「apply 后自洽」需另案 recut**（按 FEH 同法：以 BSO 清单在最后一次 drill PASS 的基线树上的回退态为目标，重生成 edit）。
  ⚠ **不在本 change 的 AC-9 范围**（AC-9 只列 FPO + FEH 两份清单）⇒ BSO 保持 `proving` + 债，**退役暂不可行**（另案立项）。
- **FPO 回滚态整树（含 `tests/rollback-manifests.test.ts` 的「清单在当前工作树上可执行」守卫）**：见 ⑥。

> ⚠ **真退役时的同批 rebase 备查（oracle 复审补记）**：FPO→FEH 联合演练里两份清单本身自洽，但 G2 组清单
> `delegate-knowledge-delivery.json` 的 `lib/delegate-core.ts` edit#17 的 `find` 在 FEH apply 后由命中 1 次变为 0 次
> （与 FEH 的 `lib/delegate-core.ts` edits #13–#16 区间重叠）⇒ 按 `.rddf/rollback/README.md` 第 5 / 第 8 条，
> 后退役清单的锚点漂移属正常 rebase 维护 ⇒ **若真执行 FPO→FEH 退役，必须同批 rebase G2 清单该锚点**，
> 否则真仓跑**不带** `ROLLBACK_DRILL_CHILD` 的 `bun test tests/` 会红在 `tests/rollback-manifests.test.ts`。

### ⑥ FPO 回滚态整树（修复批版本，2026-12-31）

- 步骤：clone `694654d` → 拷入本批清单 → `applyDrill(FPO)` → **不带** `ROLLBACK_DRILL_CHILD` 跑全套件（⇒ 清单可执行性守卫**不被跳过**）。
- 结果：**2338 pass / 1 skip / 0 fail**（exit 0）⇒ FPO 退役后，其余清单（BSO / FEH 等）的锚点**仍可执行**（两态锚点改造的目的达成）。

## ⑦ BSO 清单 recut 出路裁决（2026-12-31）：两态 apply 均不自洽 ⇒ 如实登记 + 推迟退役

### 结论（出路③）

本清单（`.rddf/rollback/build-side-orchestration.json`，BSO）在「FPO 在位」与「FPO 已退役」两态
apply 后**产物均不自洽**（`lib/delegate-async.ts` 语法坏）⇒ **本批不做 recut**；
BSO 保持 `proving` + 长期债，**退役推迟到 FPO 真退役那批**（按 `.rddf/rollback/README.md` 第 5 条 rebase）。

取舍依据：出路①（允许顺序退役者「不在当前树执行」）/ 出路②（解耦 FPO/BSO 在 `lib/delegate-async.ts` 的交错）
都要改机制面（`lib/rollback-drill.ts` / `lib/rollback-registry.ts` / `tests/rollback-manifests.test.ts`）
⇒ 须另立机制面 change 并走治理面 oracle→critic；出路③不动机制面、不改既有 ADR 的决策，
且与既有 runbook 口径（README 第 5 条「顺序退役的正常维护」）一致 ⇒ 本批选③。
**若日后选①或②，须另立机制面 change**（不由本批顺带做）。

### 实测证据（2026-12-31，本批实测）

隔离副本（`git archive HEAD` 展开，不写盘到真仓）+ `applyDrill`：

| 态 | 步骤 | `planDrill` | apply 后 `lib/delegate-async.ts` 语法 |
|---|---|---|---|
| FPO 在位 | `applyDrill(BSO)` 单份 | 0 problems（锚点全命中） | **红**：`bun build --no-bundle` ⇒ `error: Unexpected }`（2686:1） |
| FPO 已退役 | `applyDrill(FPO)` → `applyDrill(BSO)` | 0 problems（锚点全命中） | **红**：`error: Unexpected }`（2658:1） |

⇒ **锚点层（`planDrill`）两态都通过** ⇒ 清单守卫（`tests/rollback-manifests.test.ts` 的「在当前工作树上可执行」）
**拦不住它** ⇒ 不自洽只在 **apply 产物层**暴露（这正是「drill 必绿」不能替清单守卫背书的原因）。

### 根因（三条，逐条带证据）

**① 删除块的收尾 `}` 从未被任何一条 BSO edit 覆盖 ⇒ 两态都留孤儿 `}`。**
`edits[135]` 的 `find` 长 898 字符，末尾停在 `__resetBuildAdapterMemoryForTest` **函数体内**
（`…controlIdempotencyStore.clear()\n` 之后）—— 该函数的两行 FPO 侧新增行
（`pipelineRuntimes.clear()` / `pipelineBeforeNodeHook = undefined`）**被刻意排除**在 `find` 之外
（清单 notes 2026-12-30 已记「拆为前缀 / 后缀两条 edit（后缀不含收尾 `}`）」）。

- FPO 在位态：残留 `  pipelineRuntimes.clear()\n  pipelineBeforeNodeHook = undefined\n}` ⇒ 两条顶层语句 + 孤儿 `}`。
- FPO 已退役态：FPO 的 `edits[10]`（find = `controlIdempotencyStore.clear()\npipelineRuntimes.clear()\npipelineBeforeNodeHook = undefined\n}`）
  只删两行、**保留 `}`** ⇒ BSO 的 `find` 仍命中（命中到 `clear()\n` 为止）⇒ 删完后 `}` 仍孤儿。

⇒ 两态残留物不同，但**都留一个孤儿 `}`** ⇒ 语法坏。

**② 导入块过度删除 ⇒ 悬空引用。**
`edits[129]` 的 `find` 覆盖 `build-adapter.ts` / `front-contract.ts` / `delegate-commit-attribution.ts`
三个 import 块 + 三个 `delegate-core.ts` import，`replace` 只留
`import type { GoalKey, SlotState } from "./delegate-core.ts"` 一行。
但 `lib/front-contract.ts` 与 `lib/delegate-commit-attribution.ts` **不在本清单的 `delete[]` 里**
（它们归 `front-user-interface-boundary` 组清单与 G2 组清单），其**使用点**也不在本清单的删除范围
⇒ FPO 在位态 apply 后：`isOpaqueTaskHandle`（3076 行）、`submitIdempotencyScopeKey`（3158 行）
两处**使用点残留、import 已删** ⇒ 悬空引用（`lib/build-adapter.ts` 本清单确实删 ⇒ 那部分 import 删除是对的）。

**③ 与 FPO 的 edit 在同一文件上交错（区间重叠），但**不是**「同一 find 两态不命中」。**
`lib/delegate-async.ts` 上 FPO 有 17 处 edit、BSO 有 41 处；FPO `edits[10]` 与
BSO `edits[149,150,153,160,162,165,166,168]` 的**区间重叠**（同一片文本被两份清单分别改写）。
⚠ **实测校正**：BSO 这 41 条 edit 的 `find` 在 HEAD（FPO 在位）与 fileB（FPO 已退役）里
**都恰好命中 1 次** ⇒ 「两态无法用同一 find 表达」**不成立**；真正的死结在 ①②
（被删区域的**边界**与**覆盖范围**跨机制），不在锚点的可命中性。

### 推迟退役的口径（出路③ 的落地约束）

- **退役顺序不变**：FPO → BSO（BSO 先退会打断仍存的 FPO 代码：FPO 的管线代码引用本机制侧符号
  `buildTaskTracker` / `submitIdempotencyStore`，见 `lib/delegate-async.ts`；该依赖已由本批挂上的
  `retirement_requires=["front-pipeline-orchestration"]` 机械登记 ⇒ V16⑦ 在 FPO 未 retired 时拦 BSO 退役）。
- **退役必须走强制 runbook**（顺序退役 ⇒ 后退役者按 README 第 5 条 rebase 是**正常维护**、不是清单错误）：
  隔离副本顺序执行（FPO → BSO）⇒ rebase 后退役者的 `find` ⇒ 跑**不带** `ROLLBACK_DRILL_CHILD` 的
  全量 `bun test tests/` + `bun scripts/rollback-registry.ts` 全绿 ⇒ 真仓同批落。
- ⚠ **假绿残余面**：V16⑦ 只管**顺序**、不管**可执行性**（`close_conditions` / `last_drill` 不参与退役放行判定）
  ⇒ 若有人绕过隔离演练直接在真仓 `applyDrill(BSO)` 而清单未 recut ⇒ 会把**不自洽的树**连同 `state="retired"` 落盘。
  ⇒ 本节 + 清单 notes + registry notes 三处如实登记，是这一残余面的**唯一**兜底 ⇒ 不得据此宣称「BSO 可退役」。


---

## 8 状态更新（2027-01-01 · 拓扑 B 环 2b：recut 已落 + 隔离演练 PASS；真退役与 A1 同批）

> 用户 2027-01-01 批准「退役 FPO + 拓扑 B」并按路径 **B** 收口：本批停在 **BSO recut + 隔离演练 PASS**，
> **不真执行 BSO `retire[]`**；BSO 保持 `proving` + 长期债 ⇒ 与 §3-A1 既定的「BSO→G1 同批 rebase」口径一致。

### 8.1 已落（commit `017617f`）

- FPO 已退役（`3912cee`）、FEH 已退役（`f7bef8c`）⇒ 本清单按 **post-FPO / post-FEH 文本** recut：
  ① `edits[135]` 补收尾 `}`（消除 post-apply `lib/delegate-async.ts:2658` 孤儿 `}`，原
  `SyntaxError: Unexpected }` + 5 fail + 4 errors）；
  ② `tests/config-guards.test.ts` 追加 3 条 edits（两处 `S8.replace(/且/g,"或")` 判别力修正；删除依赖已被本清单
  移除之 `dispatchD3ToolDefinition` import 的「负向范围锁（Task 3）」守卫块）。
- 保留：A0 的 `plugins/delegate.ts` legacy import 回退、`tests/delegate-plugin-load.test.ts`、评审名单 BSO 行删除 edit；
  **不照搬**早于 A0 的 `fdbaef7` 回退产物。
- **官方单清单隔离演练：`bun scripts/rollback-drill.ts .rddf/rollback/build-side-orchestration.json` → PASS**
  （回滚后 `bun test tests/` 全绿）⇒ **BSO 清单本身可回滚性已闭合**（AC-7 的清单侧判据）。

### 8.2 仍开放：BSO 真退役的同批 rebase 预算（17 条 + 6 份 V8）

在 post-BSO 临时副本上对**全部剩余清单**跑 `planDrill` ⇒ **6 份清单 / 17 条 `find_count=0`**（静态预算，执行前现算）：

| 清单 | 漂移条数 | 位置（全局 edit 索引 / 文件） |
|---|---:|---|
| `delegate-slot-kernel.json`（G1） | 8 | `[3] plugins/delegate.ts`、`[5] prompts/front.md`、`[8] docs/front-delegate-testing.md`、`[9] tests/config-guards.test.ts`、`[12] prompts/plan.md`、`[15] docs/front-delegate-architecture.md`、`[20] docs/front-delegate-usage.md`、`[36] tests/delegate-tool.test.ts` |
| `role-class-write-set.json` | 3 | `[28] prompts/plan.md`、`[38] prompts/front.md`、`[118] tests/config-guards.test.ts` |
| `plan-delegate.json` | 2 | `[3] prompts/plan.md`、`[9] prompts/front.md` |
| `front-user-interface-boundary.json` | 2 | `[0] prompts/front.md`、`[2] tests/config-guards.test.ts` |
| `delegate-knowledge-delivery.json`（G2） | 1 | `[59] prompts/front.md` |
| `front-delegated-decision-authority.json` | 1 | `[18] tests/config-guards.test.ts` |

另有 **6 份 `active` 清单**（`plan-delegate` / `backend-handoff-role-class` / `class-write-scope-alignment` /
`front-delegated-decision-authority` / `front-user-interface-boundary` / `front-contract-details`）在 rebase 改内容后
**V8 内容哈希失效** ⇒ 须同批重跑隔离演练回填 `last_drill` 保 `active`（或按 M10 落 `proving` + 当期 `bootstrap` 债并清偿）。

### 8.3 为何本批未强做该 rebase（如实登记）

试过两种自动重锚（SequenceMatcher 行映射 / heading+tail 定位），在临时副本验证后**均弃用、未落真仓**：
- 部分锚点被映射到文件中**无关的同名样板**（如把 D12 分面守卫锚到「守卫漂移检测」注释块）⇒ 破坏下游清单回滚语义；
- 部分重锚引入表格分隔行，超出 `front-user-interface-boundary.json`（基线 `sep=0`）与 `plan-delegate.json`（基线 `sep=1`）的**零增长形态基线**；
- 按基线收缩 find 又会把数百字符语义块缩成 24–45 字符标题行（保留长 `replace` ⇒ 应用后残留错乱文本）。

⇒ 该 17 条 rebase 属**逐条人工语义工作**，与 G1 退役同批做最干净（避免重复演练两次）⇒ 留作 §3-A1 的具名前置。
