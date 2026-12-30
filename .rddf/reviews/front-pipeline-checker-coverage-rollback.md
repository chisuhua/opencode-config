# front-pipeline-checker-coverage — 回滚面评审记录（FPO / FEH）

- 日期：2026-12-30
- 变更：`openspec/changes/front-pipeline-checker-coverage`（C 修订实现批）
- 机制：`front-pipeline-orchestration`（FPO）与 `front-engineering-pipeline-handoff`（FEH）

## 依赖事实与有序回滚

FPO 的 checker core（`lib/pipeline-orchestration-check.ts`）依赖 FEH 脚本
`scripts/pipeline-handoff-check.ts` 的导出谓词（`evaluateTrialPredicates`、`ledgerConsumabilityProblems`、
`hasHandoffFirstLine` 等）。因此：

- **FEH 单独回滚**会移除/回退 FPO 仍在使用的导出与谓词语义 ⇒ 模块加载失败 / 判据丢失 ⇒
  FEH **不可单独 drill / 单独退役**（与 `delegate-knowledge-delivery` 的 `upstream_consumer` 先例同构）。
- **有序回滚 = 先 FPO、后 FEH**：registry 中 FEH 挂
  `proving_debt{kind:"upstream_consumer", retirement_requires:["front-pipeline-orchestration"]}`，
  退役顺序由 V16⑦ 机械约束（FPO 未 retired ⇒ FEH retire 报 `retire_order_blocked`）。
- FPO 单份回滚自洽（delete `lib/pipeline-orchestration-check.ts` + 测试；edits 撤销
  `lib/build-adapter.ts` / `lib/delegate-async.ts` 的管线接线），隔离副本 drill 结果见下。

## 锚点重切

- FPO 清单：按当前内容重切 `lib/build-adapter.ts` / `lib/delegate-async.ts` 锚点（超 2894B 的段落拆分，replace 不变）。
- FEH 清单：按当前内容重切 `scripts/pipeline-handoff-check.ts` / `tests/pipeline-handoff-check.test.ts` 锚点；
  移除 5 条已陈旧 edit（原引用 `../A/manifest.md` 与已删除的 `downstream_started_at_missing` 码，
  在当前 HEAD 已不存在；重切会重新引入已废止旧码/坏路径）—— 记录于清单 `notes`。

## Drill 证据

（drill 执行后回填：FPO 单份 drill 的 `last_drill{sha,at,result,content_hash}`；FPO→FEH 有序联合演练结果。）
