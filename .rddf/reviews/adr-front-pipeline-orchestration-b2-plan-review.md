# ADR-front-pipeline-orchestration B-2 计划真源补 — 审稿留档（2026-12-30）

- 审查对象：`docs/adr/ADR-front-pipeline-orchestration.md`（worktree `openspec/front-pipeline-orchestration`）—— 新增 D1 第 6 条「管线计划（`PipelinePlan`）真源与表示」+ 元数据 `修订（2026-12-30，B-2 计划真源补 · 用户裁决读法 A）` 行 + AC 映射行回填（V01–V10 ↔ AC-01..AC-15，`修订（2026-12-29，用户裁决 B′）` 行 ①②↔AC-15 消歧）。
- 触发：builder 实施 B-2（Task 7 / V04 / AC-09）发现 design gap —— ADR v3 D1.5/D6.3 提「会话内计划/计划未知」但未定义计划表示与来源；`submitBuildTask` 用户级输入无节点集。
- 用户裁决：2026-12-30「读法 A」—— B-2 验内部编排能力；「front 显式发起」= 外部 front 角色显式调用 adapter 统一内部 submit 入口并传入本次 `PipelinePlan`（测试扮演调用方）；不动 front 5 工具 schema / `plugins/delegate.ts` 零 diff；front 侧计划输入留 Phase B 后。
- 审查配对（ADR 修订 → oracle → critic；arch 档）。

## oracle（`ses_d3b742006ffeYuwoVEzCNxtd0x`）

- 首轮：**REJECT**（6 条 finding：入口/来源未闭合 + 幂等指纹冲突；handle 生命周期未挂接；Brief 编译与消费核对缺失；停机谓词漏 `unobserved`；计划生命周期/会话隔离未对齐 D6.3；`node_id`/`scope` 规则与 AC 引用歧义）。
- 第 2 轮（窄复审，只验闭合）：2/4/5/6 已闭合；1、3 剩单行措辞（幂等 key 口径；scope 与「其它节点目录内部文件」的重叠判定）。
- 第 3 轮（按原文改两处后窄复核）：第 1、3 项已闭合 → **APPROVE**。

## critic（`ses_d3b14e018ffeLV34GVoxZ1bH3B`，review_profile=arch）

结论：**APPROVE_WITH_CONDITIONS · mergeable: yes · scope_exceeded: false · 0 BLOCKER**

- 核过：与 v3 已签批决策无冲突（零 diff / 五工具闭集 / 不引入 converged / 计划未知停自治 / 重派 front 显式）；未暗改 AC/V 语义（diff 可证）；AC↔V 映射与 proposal 一致；引用的符号锚点均存在且签名吻合（`checkJoin`/`buildNodeScope`/`readLedgerForStateRoot`/`mapVerdictToUser`/`userTextForFinding`/`normalizeScopePath`/`isValidNodeId`/`idempotency_key_conflict`/terminal latch；`toGate` 的 gate 谓词一致）。
- SHOULD_FIX（按预算规则**记录不阻断**，入 change notes / backlog）：
  1. 重派=新 run 与选项表「新 run = 降级专用」措辞张力 + 同 run `supersedes` 代际运行时生产者不在本 change 范围 → 待补消歧句（后续维护批）。
  2. D1.6「计划负向」断言未逐字进 AC-09/AC-14 枚举 → verifier 可能漏验；已由 ADR D1.6 的 AC 追溯句与 Task 7 测试计划承载（后续 planner 可在 proposal 补行）。
  3. `<run-root>` 内非节点目录（如 `<run-root>/shared/`）的 scope 项：现行五判据放行且跨节点可撞车 → 待补「`<run-root>` 内非本节点目录路径禁止 / 跨节点互斥」。
  4. `nodes.length` 上限常量值未定、无 AC 挂靠 → 实现期定值并在 Task 7 挂边界断言。
- NITS：ADR「不落盘」与「幂等指纹含 nodes」并读歧义 → 措辞点明「plan 本体不落盘；幂等指纹按既有幂等存储」。

## 状态

- oracle APPROVE + critic APPROVE_WITH_CONDITIONS（0 BLOCKER）⇒ 审稿通过；等**用户签批**后回填 Status/签批说明，切回 builder 继续 B-2（Task 7）。
