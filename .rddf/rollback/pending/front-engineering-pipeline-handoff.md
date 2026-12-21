# 债指针 — `front-engineering-pipeline-handoff`（unmanifested）

**机制**：front 工程管线交接契约（`docs/adr/ADR-front-engineering-pipeline-handoff.md`，Proposed 2026-12-22）。
**定性依据**：检查器 `scripts/pipeline-handoff-check.ts` 与 `tests/pipeline-handoff-check.test.ts` 已在场（第 1 步试验落地，commit `ab19837` / `84caa4a`）⇒ 机制在跑，不属 `declared`；但回滚清单未写、未演练 ⇒ 不转 `proving` / `active`。

**本债要还什么（清单的覆盖面，按 ADR 的决策与落点逆推；待另案 change 立项后补齐）**

- 已落地：`scripts/pipeline-handoff-check.ts`（试验期检查器）+ `tests/pipeline-handoff-check.test.ts`（单测）。
- 待实现增量（ADR D1/D2/D3，另案 change）：
  - `lib/delegate-core.ts`：同步 `delegate` ledger 单行追加 `goal_key` / `dispatch_id` / `dispatched_at` / `completed_at` / `settled`；简报渲染 `dispatch_id`；不改行数/行时机。
  - `scripts/pipeline-handoff-check.ts`：节点 ↔ ledger 按 `dispatch_id` 唯一关联；D1 闭环判据（input_refs 畸形/指针集合一致/manifest 路径解析/run_id 双向一致/完整简报受检/顺序与可消费性）。
  - 既有 `lib/delegate-core.ts` 属于 `delegate-knowledge-delivery` 与 `delegate-slot-kernel` 组清单的共享 claim 面 ⇒ 写本机制清单时须按 `.rddf/rollback/README.md` 的共享 claim / 顺序纪律 rebase。
- 需同批登记：`tests/delegate-core.test.ts` / `tests/delegate-async.test.ts` 若随新字段更新，按共享 claim 口径处理。

**清单写好后的流转**：写 `.rddf/rollback/front-engineering-pipeline-handoff.json` → 条目 `state: proving` + `manifest_ref` → 隔离副本 drill → PASS 后回填 `last_drill` → `active`（判据 = `ADR-rollback-manifest-enforcement` D5；M1 第二子句要求 `active`/`proving` 的 `manifest_ref` 集合 == `ROLLBACK_DIR` 下的清单集合，**同批**满足）。
