# plan-synthesis-offload-followups — 任务

> **判据真源**：`docs/adr/ADR-plan-synthesis-offload.md` 的 `## Verification`（**V11b** / **V7** 两行）。
> **来源**：`openspec/changes/archive/2026-11-29-plan-synthesis-offload/` 归档时显式转交（见该 change 的 `tasks.md` 与 `proposal.md` 的 AC 表）。
> **执行路径**：内置流程（本仓 `rdd-*` skill 的 canonical 前置不存在）。

## 1. V11b —— 实际服务模型的判据载体（AC1）

- [ ] 先核语义前提仍成立：`session_message` 的 assistant 消息 `data` 里 `$.model.id` / `$.model.providerID` 存在，且反映**实际服务模型**（不是请求回显）。核法：取任一会话（如主 change 实测过的 `ses_de7dcca7…` 类）跑一次查询，对照 ADR 的 V11b 行里 2026-11-26 的实测记录。
- [ ] 落载体（建议 `scripts/plan-model-served-check.ts`，**自包含**、不 import `lib/plan-topics.ts`）：入参 = 会话 id（可多个）+ 期望的覆盖模型（`providerID/modelID`）⇒ 查全部 `type='assistant'` 消息，逐条比对；**任一不同 ⇒ FAIL**（打印不同那条的时间戳 + 实际模型）；输出可机读 JSON（`{ok, sessions: [{id, messages, mismatches}]}`）。
- [ ] 退出码口径与既有脚本一致：`0` 全绿 / `1` 有 mismatch / `2` 用法错 / `3` 查询不可用（DB 缺表 / **形状变化** —— **不得静默空结果**）。⚠ **两个决定点先定死**：① **空会话**（会话存在但 0 条 assistant 消息）⇒ **exit 3**（「无观测」不等于「全绿」，不得判 PASS）；② **期望模型的来源** = **命令行入参**（`--expect providerID/modelID`），**不**读 `plan-models.json`（那是派发侧配置，不是判据输入）。
- [ ] 测试：`tests/plan-model-served-check.test.ts`（全绿 / 中途切换 ⇒ FAIL / 形状异常 ⇒ exit 3 / 空会话 ⇒ 显式失败而非 PASS）。
- [ ] 新文件闸门：新脚本与新测试**不在任何既有回滚清单内**（本仓现状）⇒ 显式记录「新增两个，不扩任何清单」的决定（与主 change 对同类文件的处理一致）。

## 2. V7 —— 根上下文的降幅实测（AC2）

- [ ] **起新根会话**（不得复用主 change 的实施会话），按 **ADR 的 V7 判据口径**重跑：**7 个内容节点（`nodes/n[1-7]`）+ 1 个合成节点（`m1`）** —— 与判据**同构**。⚠ 口径归属说明：主 change 的转移项字面写的是「8 内容 + 1 合成」（**与判据不同构**）⇒ **以 ADR 判据为准**；归档记录不回改，故在此显式登记。⚠ 若实跑用 8 个内容节点 ⇒ **不得判 PASS**（判据枚举是 `n[1-7]`）⇒ 须先由 architect 改判据。
- [ ] 观测两项：① 根 `tokens_input` 增量（≤ 60,000 为 PASS）；② 根是否 read 过 `nodes/n[1-7]/RESULT.md`（应为**无**）。⚠ 排除探针自身量测段的开销，并在记录里写明排除了哪些段。
- [ ] 落实测记录到 `.rddf/reviews/plan-synthesis-offload-v7-root-context.md`（口径 / 排除段 / 两项观测值 / 与主 change 的口径对照）。
- [ ] 结论回填 ADR 的 V7 行（只回填状态与证据指针，**不改判据**）。

## 3. 收口

- [ ] ADR 的 V11b / V7 两行状态回填（证据指针指向本 change 的产物）。
- [ ] 闸门：`bun test tests/` 全绿；`bash scripts/check-upstream-anchors.sh` 无 FAIL / 无 SKIP；`bun scripts/rollback-registry.ts` PASS。
