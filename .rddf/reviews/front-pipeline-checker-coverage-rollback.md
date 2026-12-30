# front-pipeline-checker-coverage — 回滚面评审记录（FPO / FEH / BSO）

- 日期：2026-12-30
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

| 机制 | 依赖方向 | 机械约束 |
|---|---|---|
| FEH | 依赖 FPO（复用 FPO 的 checker core 所依赖的脚本导出） | registry 挂 `proving_debt{kind:"upstream_consumer", retirement_requires:["front-pipeline-orchestration"]}` ⇒ FPO 未 retired 时 FEH retire 报 `retire_order_blocked`（V16⑦） |
| BSO | 依赖 FPO 存活（其管线代码引用 BSO 侧符号） | BSO 单独 drill **不可能全绿**（回滚后 FPO 侧引用已删符号）⇒ 退役门（drill 必绿）天然把 BSO 挡在 FPO 之后；本轮未把它改写成 `upstream_consumer` 债（会牵动 M10 评审名单 / `proving_review_epoch` 投影，属另案） |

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
- **BSO 清单**：D12 前置1/前置2 的删除锚点原本跨 FPO 侧新增行（`pipelineRuntimes.clear()` /
  `pipelineBeforeNodeHook`）⇒ FPO 退役后锚点失配 ⇒ 拆为前缀 / 后缀两条 edit（后缀**不含**收尾 `}`，
  使「FPO 在位」态下残留仍是合法语法）。同批把跨 FPO 侧行的另外两处锚点（`pipelinePlan` 字段行 + B-2 分支；
  `summarizePipelineGeneration` 两行）也切在 FPO 侧行之外 ⇒ **BSO 清单在「FPO 在位」与「FPO 已退役」两态都可执行**。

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

### ② FPO → FEH 有序联合演练（隔离副本，先 FPO 后 FEH）

- 步骤：clone HEAD=`390c4f0` → 拷入本批清单 → `applyDrill(FPO)` → `applyDrill(FEH)`（FEH 的
  `retire[]` 因 FPO 已 retired 而放行）→ seed drill env → `ROLLBACK_DRILL_CHILD=1 bun test tests/`
- 结果：**PASS** —— `2215 pass / 59 skip / 0 fail`（exit 0）

### ③ FPO 回滚态下的清单一致性（非 drill 语义的额外校验）

- FPO 回滚后整树 `bun test tests/`：**2338 pass / 1 skip / 0 fail**（含 `tests/rollback-manifests.test.ts`
  的「清单在当前工作树上可执行」守卫 —— 即 FPO 退役后 BSO / FEH 等清单的锚点仍然可执行）。
