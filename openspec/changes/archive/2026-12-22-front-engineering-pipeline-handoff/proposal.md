# front 工程管线交接契约（run_id / 节点依赖 / input_refs / 产物 join）

> 决策真源：`docs/adr/ADR-front-engineering-pipeline-handoff.md`（**Accepted**，2026-12-22；oracle→critic 双审 + 复审；审稿记录 `.rddf/reviews/adr-front-engineering-pipeline-handoff-review.md`）。
> 试验依据：`.rddf/plans/front-pipeline-handoff-trial.md`、`.rddf/reviews/front-pipeline-handoff-trial.md`（第 1 步 PASS，附 F1–F4）。
> 逐条验收以本文「验收标准」表为**唯一真源**；ADR §Verification 与本表 AC1–AC15 一一对应。

## Why

第 1 步试验证明「front 只派发、后端只写具名交付物、下游只拿指针」的交接链可跑通，但留下两处未裁决与一批 fail-open 面：

- **F1**：同步 `delegate` 的 ledger 单行缺 `goal_key` / 执行级关联键 / 明确时间戳（`recorded_at` 取自 prompt 前，不是完成时刻；wait 超时仍可能带陈旧 `outcome`）⇒ checker 的独立取证恒降级为 `handoff_shape_self_reported` / `ledger_order_unavailable`（info）。
- **F2**：协议要求 `goal` 字面枚举决策 ID，试验中未枚举但结果未受损 ⇒ 需明确契约。
- **fail-open**：`RESULT.md` §2 空/畸形会令边消失并跳过后继判据；`input_refs` 与简报指针不一致无检查；`manifest` 指针只做字面包含匹配；`run_id` 只查 RESULT；`ledgerGoal` 存在时不检查完整 `brief-received.md` 的正文搬运与体积。

ADR 已裁决：F1 走**写入侧单行加字段**（不改行数/行时机、不重开 `ADR-front-multi-backend` / `ADR-front-knowledge-capability`）；F2 走**`goal` 只需 manifest 指针、决策 ID 从不可变 manifest 解引用**；并收口四个概念（`run_id` / 节点依赖 / `input_refs` / 产物 join）与闭环判据。

## What Changes

1. **同步 `delegate` ledger 单行追加字段**（`lib/delegate-core.ts`）：`goal_key`（brief 提供时）、`dispatch_id`（本次派发执行唯一标识，插件生成）、`dispatched_at`（prompt 前）、`completed_at`（wait 后落行、仅 `settled=true` 时写）、`settled`（wait 已落定，与 outcome 正交；超时/异常/结果未知 `false`；`unverified` 为 `true` 但仍不可消费）。**保持一行与行产生时机不变**。
2. **`dispatch_id` 随简报与产物传递**：`buildBrief` 渲染 `dispatch_id`；节点写入 `RESULT.md` §1（`manifest.md` 同步携带）；checker 只按 `dispatch_id` 精确唯一关联节点 ↔ ledger 行（`goal_key` 仅作目标判等）。
3. **checker 严格化 + 闭环判据**（`scripts/pipeline-handoff-check.ts`）：
   - `--ledger` 模式下管线节点必须唯一关联（缺失/重复/多匹配 ⇒ 阻断），不再降级 info；不带 `--ledger` 保持自述兜底 + info。
   - `input_refs` 闭环：§2 无上游须 `- (none)`、畸形行阻断；简报指针集合 == `input_refs.manifestPath` 集合；`manifestPath` 以 trial 根规范化后必须恰好解析到 `<trial-root>/<上游 node_id>/manifest.md`；`version` == 上游 manifest.version。
   - `run_id` 在 RESULT §1 与 manifest 双向一致；依赖图无环；`manifest.decision_ids` == 上游 RESULT §5 决策 ID 集合。
   - 有上游节点必需 `brief-received.md`；完整简报的正文搬运/体积判据始终生效，ledger `goal` 另单独核验。
   - 顺序与可消费性：上游 `completed_at` ≤ 下游 `dispatched_at`；上游必须 `settled=true ∧ outcome="succeeded"` 才可被 join。
4. **测试**：`tests/pipeline-handoff-check.test.ts` 扩展正负例（V07/V09/V10/V11/V12 各场景）+ 既有 fixture / `delegate` golden 同步。
5. **回滚面**：实现落地后写 `.rddf/rollback/front-engineering-pipeline-handoff.json`，registry 条目 `unmanifested → proving → active`（债指针 `.rddf/rollback/pending/front-engineering-pipeline-handoff.md`）；与 `delegate-knowledge-delivery` / `delegate-slot-kernel` 的共享 claim 按 `README.md` 顺序纪律处理。

## 验收标准

| AC | 判据（对应 ADR V0x） |
|---|---|
| AC1 | 同一 trial 内所有节点的 `RESULT.md` §1 与 `manifest.md` `run_id` 一致；任一缺失或漂移 ⇒ blocking（V01） |
| AC2 | 节点依赖仅由下游 `RESULT.md` §2 `input_refs` 派生；§2 空且非 `- (none)` 或含无法解析行 ⇒ blocking（`input_ref_malformed`）；上游缺失/无 `RESULT.md` ⇒ `upstream_missing`（V02） |
| AC3 | `goal` / `brief-received.md` 的指针集合与 `input_refs.manifestPath` 集合完全一致；`manifestPath` 以 trial 根规范化后解析到 `<trial-root>/<上游 node_id>/manifest.md`（逃逸/错指向 blocking）；`input_refs.version` == 上游 `manifest.version`（V03） |
| AC4 | 依赖图无环；成环 ⇒ blocking（V04） |
| AC5 | 下游 `RESULT.md` §9 覆盖上游 §5 全部决策 ID；不得回指上游不存在的决策 ID（`decision_not_carried` / `carry_unknown_decision`）（V05） |
| AC6 | 上游 `manifest.decision_ids` 与上游 `RESULT.md` §5 决策 ID 集合一致；manifest 发布后变更必须升 `version`（镜像一致性）（V06） |
| AC7 | 同步 `delegate` 仍只落**一行**且行产生时机不变；该行含 `goal_key`（有则）/ `dispatch_id` / `dispatched_at` / `completed_at` / `settled`；超时/未定行 `settled=false` 且不被当终态；`unverified` 行 `settled=true` 但仍被可消费性门拒（V07） |
| AC8 | `dispatch_id` 由插件生成并出现在简报中，节点写入 `RESULT.md` §1 与 `manifest.md`；缺失/抄错 ⇒ 关联阻断（V08） |
| AC9 | 带 `--ledger` 的 checker 在规范 trial 上无 `handoff_shape_self_reported` / `ledger_order_unavailable` / `ledger_association_*`；节点↔ledger 只按 `dispatch_id` 精确唯一关联（重复 intent、重复 dispatch、同 session 两轮、历史 run 混入均正确匹配或报 `ambiguous`）（V09） |
| AC10 | 顺序判据：上游 `completed_at` ≤ 下游 `dispatched_at`（违背 ⇒ `ledger_order_violation`）；上游未 `settled=true` 或 `outcome≠succeeded` ⇒ `upstream_not_consumable`（blocking）（V10） |
| AC11 | checker 不新增按 `goal` 文本/时间窗/`goal_key.intent` 的替代关联；不带 `--ledger` 仍退回自述并标 info（不得静默判 pass）（V11） |
| AC12 | 有上游的节点缺 `brief-received.md` ⇒ blocking；完整简报（`task`/`acceptance`/`constraints`）的正文搬运与大小判据始终生效，ledger `goal` 另单独核验（`goal` 干净但 `task` 搬运 ⇒ blocking）（V12） |
| AC13 | `goal` 含 manifest 指针即满足交接形态判据；只写「回指全部决策 ID」而不字面枚举 `D1`/`D2` 的 `goal` 不产生阻断（复现 trial B 形态）（V13） |
| AC14 | 回归：`bun test tests/pipeline-handoff-check.test.ts` 全绿；同步 `delegate` ledger 行数/时机既有测试全绿；`ADR-front-multi-backend` D2.2/D3/D4/D6 与 `ADR-front-knowledge-capability` D5 判据不变（V14） |
| AC15 | （人工抽检，不进 CI）随机抽查下游 §9 回指条目确为语义沿用上游决策，而非仅 ID 覆盖（V15） |

## Out of Scope

1. **异步 `dispatch` 路径的管线节点**（ADR D2.4 已声明：async ledger 行无 `dispatch_id`/`settled`，`--ledger` 严格模式恒阻断；需支持另立裁决）。
2. 失败/未知上游的自动放行开关（现按不可消费处理，需用户裁决）。
3. `run_id` 跨 front 换代恢复 / 持久 run 状态机 / DAG 状态机。
4. 后端互派 A→B 直连、并行/worktree 合并、persona。
5. 修改既有 ADR 的决策（只做 `ADR-front-knowledge-capability` D5 字段表的增量扩展声明）。
6. `docs/CHANGELOG.md` / 治理面文件改动（如需要另走 oracle→critic）。
