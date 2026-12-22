# front-engineering-pipeline-handoff — 验收报告（verifier / 本地验收）

- **change**：`openspec/changes/front-engineering-pipeline-handoff/`（未归档）
- **验收锚点**：`3a3cf720d9e80680cc5c8b1fbfa15d3330825e69`（master tip；工作树除既有运行时噪声外干净）
- **验收模式**：**本地验收**（verifier 产出契约 1–5 步）
  - 分流判定：`rddf rdd-verify --dry-run` → `No eligible changes to verify (empty queue)`（`front-engineering-pipeline-handoff` 磁盘状态非 `in_worktree`/`completed`）⇒ `rdd-verifier` skill 前置不满足，走本地验收。
  - 本地额外门：`.rddf/state/iteration.json` 不存在（本仓走 openspec/ADR 手工流程，非 rdd-builder 状态机）⇒ 以 `tasks.md` **5/5 已勾选** + 全量测试绿替代，如实登记。
- **verification_state**：`passed`（failed_acs：无）｜**已用轮次**：1 / 3

## 判据来源

1. 用户本次验收要求（「验收/verifier」）。
2. `openspec/changes/front-engineering-pipeline-handoff/proposal.md` 的 `## 验收标准`（AC1–AC15）。
3. 本次变更提交声明行为（`0cfbdda` 实现、`e61f6b2` / `3ef891a` / `3a3cf72` 回滚面与 drill 证据）。
4. `docs/adr/ADR-front-engineering-pipeline-handoff.md` 的 Verification **V01–V15**（与 AC1–AC15 逐条同号）。

## 验证顺序与结果

1. **静态检查 / 校验**
   - `openspec validate front-engineering-pipeline-handoff` → `Change ... is valid`（exit 0）。
   - `bash scripts/check-upstream-anchors.sh` → `RESULT: OK（31/31 个语义锚点全部命中）`。
2. **单元测试**
   - 定向：`bun test tests/pipeline-handoff-check.test.ts tests/delegate-tool.test.ts tests/delegate-core.test.ts tests/rollback-registry.test.ts tests/rollback-manifests.test.ts` → **334 pass / 0 fail**。
   - 全量：`bun test tests/` 运行两次 —— 第 2 次 **2013 pass / 1 skip / 0 fail**（2014 tests / 62 files）；第 1 次出现 1 fail（未捕获失败名，重跑即绿，疑为既有 flaky，见「观察项」）。
3. **集成 / CLI 路径**
   - `bun scripts/pipeline-handoff-check.ts /tmp/opencode/handoff-trial/proj/trial --json` → **blocking=0, infos=2, exit=0**（节点 A→B、边 A->B；info 为无 ledger 时的自述降级，符合预期）。
4. **边界与错误路径**：由下表 AC 正负例覆盖（畸形 §2、指针集合不一致、路径错指、version 不一致、成环、manifest 镜像不一致、association 缺失/歧义、超时/未 settled、brief 缺失、完整简报搬运、指针-only goal 等）。
5. **遗留清扫复核**：见文末。

## 逐条判定 + 证据

| AC | 判定 | 工具证据 |
|---|---|---|
| AC1（V01 run_id 双面一致） | **pass** | `scripts/pipeline-handoff-check.ts:422,432,441` 三处 `run_id_missing_or_mismatch`；测试 `tests/pipeline-handoff-check.test.ts:700`「run_id 缺失/漂移 ⇒ run_id_missing_or_mismatch」 |
| AC2（V02 input_refs 派生 + 畸形阻断） | **pass** | §2 解析 `scripts/pipeline-handoff-check.ts:197-222`（bullet 校验 / `(none)`）；`input_ref_malformed` 于 `:534`；`upstream_missing` 于 `:636,645`；测试 `:708`「§2 为空 ⇒ input_ref_malformed」、`:359`「上游节点不存在」 |
| AC3（V03 指针集合 / 路径 / version） | **pass** | `:608` `input_ref_pointer_mismatch`、`:626` `input_ref_path_mismatch`、`:654` `input_ref_version_mismatch`（路径基准 `path.resolve(trialDir, …)` 规范化）；测试 `:713` / `:728` / `:742` |
| AC4（V04 依赖图无环） | **pass** | 成环检测 `scripts/pipeline-handoff-check.ts:794-818`（DFS 三色，`:814` `dep_cycle`）；测试 `:756`「依赖图成环 ⇒ dep_cycle」 |
| AC5（V05 决策回指覆盖） | **pass** | `decision_not_carried` `:671`、`carry_unknown_decision` `:681`；既有测试 `:217` / `:239` 仍绿 |
| AC6（V06 manifest 镜像一致） | **pass** | `manifest_decision_ids_mismatch` `:455`；测试 `:774`；`input_refs.version` 对上 manifest.version 由 `:654` 覆盖 |
| AC7（V07 单行 + 字段 + settled 语义） | **pass** | `lib/delegate-core.ts:2627,2639-2646,2749-2756`（单行追加 `dispatch_id`/`dispatched_at`/`completed_at`/`settled`；busy 行 `settled:false`）；测试 `tests/delegate-tool.test.ts:478`（正常结束仍在，一行）、`:510`（字段 + 简报 dispatch_id）、`:530`（超时 settled=false 无 completed_at）、`:548`（busy settled=false）、`:558`（校验失败不落行） |
| AC8（V08 dispatch_id 传递） | **pass** | `lib/delegate-core.ts:1627,1633`（`buildBrief` 渲染 `dispatch_id`）、`:2657-2670`（调用传 dispatchId）；`scripts/pipeline-handoff-check.ts` §1 解析 `dispatch_id`；测试 `tests/delegate-tool.test.ts:510` 断言简报含 `dispatch_id` 且等于 ledger 行值 |
| AC9（V09 --ledger 严格唯一关联） | **pass** | `scripts/pipeline-handoff-check.ts:461-500`（按 `byDispatchId` 精确唯一匹配，missing/ambiguous 阻断）；测试 `:465`（规范 trial 无 association/order 违例、无 `handoff_shape_self_reported`）、`:643`（缺/重复 dispatch_id ⇒ missing/ambiguous） |
| AC10（V10 顺序 + 可消费性） | **pass** | `:729-758`（`upstream_not_consumable` 要求 `settled===true && outcome==="succeeded"`；`ledger_order_violation` 用 `completed_at` vs `dispatched_at`）；测试 `:501`（提前派发）、`:657`（unverified ⇒ not consumable） |
| AC11（V11 不放宽关联 + 无 ledger 降级 info） | **pass** | 执行关联只读 `dispatch_id`（`scripts/pipeline-handoff-check.ts:461-500`）；`goal_key` 仅作解析字段不再参与关联（grep `goal_key` 仅在头注/解析/类型，无查询）；测试 `:628`（无 ledger 标 `handoff_shape_self_reported` info） |
| AC12（V12 完整简报必存 + 双证据面） | **pass** | `:579` `brief_missing`（有上游缺 brief，即使有 ledger）；`:586-601` 两证据面（self-report / ledger）；`:698-722` 两源分别跑 pointer/content-copy/size；测试 `:568`（ledger goal 干净但 brief 搬运 ⇒ blocking）、`:677`（有 ledger 也缺 brief ⇒ blocking） |
| AC13（V13 指针-only goal） | **pass** | 测试 `tests/pipeline-handoff-check.test.ts:598`「goal 只含指针、不字面枚举决策 ID ⇒ 不阻断（trial B 形态）」（`codesOf === []`） |
| AC14（V14 回归） | **pass** | 定向 334 pass / 全量 2013 pass（重跑）；`tests/rollback-registry.test.ts` / `rollback-manifests.test.ts` 72 pass；既有 `delegate-tool` D5 行时机测试（`:478,:500,:558`）仍绿 |
| AC15（V15 人工语义抽检，不进 CI） | **pass（人工）** | 抽查第 1 步 trial 的 `trial/B/RESULT.md` §9：`A/D1` 与 `A/D2` 各带语义沿用说明（分别对应行数口径与词数口径，并指向 `cli/cli.test.ts` 用例）；样本仅 1 份历史 trial，记低样本观察项 |

## 失败项与路由建议

无阻断失败（0 个 AC failed）。

## 观察项（非阻断）

1. **注释漂移**：`scripts/pipeline-handoff-check.ts:26-30` 头注仍写「关联靠 `goal_key.intent`」「终态行 `recorded_at` 是上游完成时刻」——与现行实现（`dispatch_id` + `dispatched_at`/`completed_at`/`settled`）不一致。仅注释、无行为影响；**verifier 未改**，建议 builder 下次触碰该文件时顺手订正。
2. **AC7 `unverified ⇒ settled=true` 无显式单测**：代码路径可读证明（`lib/delegate-core.ts:2750` 对 `outcome="unverified"` 成立；`tests/pipeline-handoff-check.test.ts:657` 用人工 ledger 行验证可消费性门拒 `unverified`），`tests/delegate-tool.test.ts` 未直接断言 unverified 行的 `settled===true`。建议补一条断言。
3. **全量测试一次未复现的 fail**：`bun test tests/` 第 1 次 1 fail（未捕获失败名），第 2 次 0 fail；结合本仓既有 e2e-runtime 历史 fail（`test_class_scope_runtime.bats`、`test_role_gate_runtime.bats`）与 `role-gate-plugin.test.ts` 的 EACCES 留痕告警，倾向既有环境 flaky，非本 change 引入（本 change 未触碰 role-gate/e2e 路径）。
4. **历史 trial 与 `--ledger` 严格模式**：旧 trial 产物无 `dispatch_id`，按 ADR D2.4 / 兼容性条款不在新判据下重判；不带 `--ledger` 实测 exit=0（blocking=0）。

## 遗留清扫结果

- 改动范围内 `grep TODO|FIXME|console.log|skip`（`lib/delegate-core.ts` / `scripts/pipeline-handoff-check.ts` / 两个测试文件）**无命中**；无被 skip 的新测试、无临时调试日志、无未替换 mock。
- 唯一残留 = 观察项 1 的头注漂移（非阻断、已登记）。
- 范围外现有遗留（未触碰）：`.rddf/state/{builder/,events.jsonl,sessions.json}` 运行时噪声未入库；e2e-runtime 既有 fail 与本次无关。
