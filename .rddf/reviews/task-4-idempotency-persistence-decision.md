# 裁决备忘录：幂等记录持久化是否为 front 切换门槛项（handoff Task 4）

> **日期**：2026-12-24（起草）/ 2026-12-31（补登记）｜**起草**：builder（受 handoff `material.tasks[3]` 移交）｜**决策人**：architect / 用户（改 ADR 门槛 ⇒ 需切 architect）
> **对象**：`ADR-build-side-orchestration` D12 前置 2（「持久化另案结论落地」）与 `.rddf/reviews/task-handle-persistence-evidence-isolation.md` §9 的「幂等记录不持久化」条目。
> **状态**：**已裁决（architect + 用户确认“Task 4 选 B”，2026-12-24；handoff 链 ses_d402923f3ffem8MHXyJrJ6CLlv→ses_d35af64daffemfffM425YlClJL 记录）—— 选 B（登记项，不作切换门槛项）**；本文只给事实 / 选项 / 建议与裁决，不改 ADR 门槛、不改契约字段。证据佐证：`.rddf/reviews/front-switch-readiness.md` §4.3 已按“选 B”登记失效域/runbook。

## 0. 裁决（architect + 用户确认，2026-12-24；2026-12-31 补登记锚点）

**结论：选 B（延后 + 登记），不另案实施持久幂等记录；A 记入 backlog（切换后的首个候选）。**

裁决依据（与已签批 ADR / 已过审评估的关系）：

1. **不改 ADR 门槛**：D12 前置 2 的门槛是「持久化另案**结论**落地」——该结论（`task_handle` 映射持久化 = 必须）**已落地**（`26df158` + 评估 APPROVE）；幂等记录在评估 §9 中被明确归入「已知局限 / 另案或后续补」，**不是前置 2 的未闭项** ⇒ 本裁决**不改 ADR 任何决策文本**（⇒ 不触发 ADR 双审）。
2. **不违反契约**：`docs/front-user-interface-contract.md` 把「同 scope key 同请求指纹 ⇒ 返回首次结果」的实现责任明示为「adapter 负责，**另案**」；缺 `idempotency_key` ⇒ 不承诺去重；且 D12 前置 1 规定 `goal_key` **不得**复用为 `idempotency_key` ⇒ 默认路径本就不产生去重承诺。
3. **危险面已被结构性地挡住**：同 `workRoot` 的第二个准入在唯一原子准入点被拒（合同测试实证）⇒ 残余**不是**同树双写者，而是重复劳动 / 幂等语义未兑现。
4. **义务落到 readiness 证据**（`.rddf/reviews/front-switch-readiness.md`，builder 产出）：须登记 ① 失效域（重启后同 key 重试不去重）② 并发安全说明（同树并发仍被准入点挡住）③ 活跃孤儿的安全恢复 runbook（经 front 无参名册发现孤儿后按既有控制面收口）④ 明示**不宣称完整恢复 / 幂等**。
5. **A 的去向**：另案实现持久幂等记录（新状态文件 ⇒ 须先过 `ADR-host-control-state-evidence-isolation` 证据隔离评估 + oracle→critic）登记为 backlog，**不阻塞**本次切换。

## 1. 事实（现状与判据出处）

| 事实 | 出处 |
|---|---|
| submit/control 幂等结果**仅在内存**；宿主重启后同 `idempotency_key` 重试**不去重** | `.rddf/reviews/task-handle-persistence-evidence-isolation.md` §9（arch oracle 3 轮 APPROVE） |
| 契约 D3 把「同 scope key 同请求指纹 ⇒ 重复请求返回首次结果；同 key 不同指纹 ⇒ 冲突拒绝」的**实现责任归 adapter，并明示「另案」**；缺 `idempotency_key` ⇒ `null`（不构造存储键、不承诺去重） | `docs/front-user-interface-contract.md`（`submitIdempotencyScopeKey` / `controlIdempotencyScopeKey` 条目） |
| D12 前置 1 明确：`goal_key` **不得**静默复用为 D3 `idempotency_key`（缺 key 按契约不承诺去重） | `docs/adr/ADR-build-side-orchestration.md` D12 前置 1 |
| 映射持久化**已落地**（`task_handle` → 记录，重启水化 / 候选根遍历 / terminal latch 跨重启）⇒ 「持久化另案结论」本身已闭 | commit `26df158`；`openspec/changes/task-handle-mapping-persistence/tasks.md`（Task 1–3 已勾） |
| 该另案的结论把幂等记录列为「**已知局限 / readiness 依赖**（另案或后续补持久幂等记录）」，并要求「**readiness 不得宣称完整恢复/幂等**」 | 评估 §9 第 1 条 |
| D12 前置 2 的门槛表述 = 「实际切换（readiness 达标）依赖该另案**结论并按结论落地**」（结论为必须持久化 ⇒ 落地为门槛项；结论为可不持久化 ⇒ readiness 须登记失效域与活跃孤儿的安全恢复 runbook，不新建写入口） | ADR D12 前置 2 |
| **同树并发双写者已被唯一原子准入点挡住**：同 `workRoot` 的第二个准入被拒（`claimSlot` 槽位表按 workRoot 唯一） | `tests/build-side-orchestration-contract.test.ts`「新 adapter × 旧 dispatch 争同树」「两 adapter 争同树：仅一个准入；不同 workRoot 可各自准入」 |

## 2. 残余风险的真实边界（不夸大）

去掉幂等持久化后，「重启后同 key 重试」的实际后果分两种：

1. **首个任务仍活跃**（未释放槽位）⇒ 第二次 submit 在**唯一原子准入点被拒**（`b.ok === false`，holder = 首任务）⇒ **不产生第二个活跃写入者**，用户看到的是「准入被拒」而非「首次结果」。
2. **首个任务已终态并释放** ⇒ 第二次 submit **新建第二个任务**（新 handle）⇒ 风险 = **重复劳动**（同一逻辑请求跑两遍，串行不并发）+ **幂等承诺不兑现**（D3 明写「重复请求返回首次结果」未被满足）。

⇒ 「同树双写者」**不是**残余风险（准入点已覆盖）；残余风险是「重复劳动 / 幂等语义未兑现 / 客户端丢 handle 时的活跃孤儿需人工发现（可经 front 无参名册 `queryBuildTasks` 发现）」。

## 3. 选项

### A. 另案实现持久幂等记录（作为切换门槛项）
- 新增：独立 OpenSpec change（幂等记录持久化）+ 证据隔离评估（`ADR-host-control-state-evidence-isolation` D5 口径：新落点 `.rddf/state/...` ⇒ W 级 / ③ 类残余 + `.gitignore` + `git check-ignore` 正例 + 强制跟踪可见性反例）+ `lib/**` 治理面 **oracle → critic** + 实现 + 单测（重启后同 key 返回首次结果 / 同 key 不同指纹冲突拒绝 / TTL / CAP / 跨根名册）。
- 收益：关闭「重启后同 key 重试 ⇒ 重复劳动 / 幂等不兑现」窗口；readiness 可宣称幂等语义。
- 代价：新增写入口（新状态文件）⇒ 治理面审稿 + 证据隔离评估 + rollback 清单 + drill（新增一轮 review/drill 成本）；与「front 切换批」并行推进会拉长切换周期。

### B. 延后（作为登记项，readiness 明示局限 + 安全恢复 runbook）
- 做法（ADR D12 前置 2 的「结论为可不持久化」分支）：**不新建写入口**；readiness 证据 `.rddf/reviews/front-switch-readiness.md` 登记
  - **失效域**：宿主重启后，同 `(front_session_id, idempotency_key)` 的重复 submit 不去重 —— 首任务仍活跃 ⇒ 准入被拒（非首次结果）；首任务已终态 ⇒ 新建第二任务（重复劳动）；
  - **并发安全说明**：同树并发写入仍被唯一原子准入点挡住（合同测试实证）⇒ 不构成同树双写者；
  - **活跃孤儿恢复 runbook**：客户端丢失 handle 时经 front 无参名册 `queryBuildTasks` 发现孤儿 → 人工确认后经既有控制面（suspend/cancel）收口；
  - **不宣称**：readiness 不得宣称完整恢复 / 幂等（沿用评估 §9 口径）。
- 收益：不新增写入口、不新增治理面审稿面；切换周期不受阻。
- 代价：重复劳动窗口保留；幂等语义对「带 key 的重复 submit」不兑现（需在 readiness 与 front 契约表述层面对齐说明，避免用户误期）。

## 4. 建议

**建议选 B（延后 + 登记），但把 A 记为切换后的首个 backlog 项**，理由：

1. 契约本身把幂等实现责任明示为「另案」，且「缺 key ⇒ 不承诺去重」⇒ 不实现**不违反契约**，但**带 key 时**的语义缺口需按 B 的登记项如实披露；
2. ADR D12 前置 2 的门槛是「另案**结论**落地」——该结论（映射持久化 = 必须，已实现 + 评估 APPROVE）**已落地**；幂等记录在结论中被明确归入「已知局限 / 另案或后续补」，未被写成前置 2 的未闭项；
3. 危险面（同树双写者）已被唯一原子准入点**结构性地挡住**（有合同测试实证），残余只是重复劳动 ⇒ 用登记 + runbook 覆盖比新增写入口的治理成本更划算；
4. 若 architect 判「readiness 依赖 = 门槛项」（即评估 §9 的「readiness 依赖」须按强义解读），则改选 A —— 届时须按 ADR-host D5 走证据隔离评估，并**同批**把该落点登记进 `docs/architecture/host-write-inventory.md`（W 级 / ③ 类残余）。

## 5. 决策落点（architect / 用户）

- 选 B ⇒ **不改 ADR 门槛**；仅在 readiness 证据登记 §3-B 的三段（失效域 / 并发安全说明 / 活跃孤儿 runbook）+ 不宣称完整恢复/幂等；并把 A 记入 backlog（`openspec/changes/` 立项另案）。
- 选 A ⇒ 需**改 ADR D12 前置 2 的门槛表述**（属已签批 ADR 的决策内容 ⇒ architect + oracle → critic），并另立 change + 证据隔离评估。

## 6. 与后续任务的依赖

- Task 6（builder 切 5 工具 schema/输出至 D2/D3、迁移 delegate 测试、生成 readiness 证据）**不阻塞于**本裁决：readiness 证据的「功能对等项」逐条列举与本裁决无关；仅「幂等/恢复」段的表述依赖 §3 的选项。
- Task 7（按 D10 逐份修订旧 ADR 消费面）**不阻塞于**本裁决。
