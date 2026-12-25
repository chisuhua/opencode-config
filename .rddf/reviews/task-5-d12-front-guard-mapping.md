# Task 5（D12 Phase B 治理）守卫迁移/退役对照表

Date: 2026-12-25
Scope: `prompts/front.md`（§1–§7 保持旧 runtime 现行操作规则；§八 为 D12 目标态，门槛前非执行）+ `tests/config-guards.test.ts`（补充 Task 5 目标态守卫）。

> 依据 oracle/critic 第 1 轮 BLOCK/REJECT：不把 D12 目标态直接替换现行 `§1–§7`（避免旧 schema 空窗），改为**现行规则保留 + 目标态隔离在 §八**。

## 旧守卫（保持不变）
- 既有 `front 用户级界面契约`（AC-B1..B4）、`能力面写集对齐` AC7/AC19、`对齐完备性` AC27/AC28、`delegate-base-channel` AC10 等全部保留；旧 runtime 仍在用，不退役。
- `tests/delegate-async.test.ts` front 相关断言 AC14/AC15/AC18 保留（旧现行文案已恢复，测试通过）。

## 新守卫（新增）
- `D12 front 目标态治理（Task 5；门槛前非执行）`：
  - §1–§7 为当前现行规则 + §八 明确门槛前不得作为调用依据；
  - D12 安全义务：force 风险文案、succeeded!=停机、verification=unknown、D2 fail-closed（schema_version/必需字段/枚举冲突/as_of/未知字段）、unverified 不得断言没有产出、needs_user_decision 仅用户直接消息、question 返回不生效；
  - 提交/控制闭集：post-submit unknown 不得 rejected、resume 不暴露、task_handle、控制结果闭集；
  - 内存突变判别力：删除 force 风险句 / 门槛「且」改「或」/ 删除 contract test 条件 ⇒ 必红。

## 退役
- 无（旧 runtime 尚未切换；任务 7 旧 ADR 消费面在切换后另行修订）。
