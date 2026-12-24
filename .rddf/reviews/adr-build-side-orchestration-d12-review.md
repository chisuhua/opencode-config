# 审稿记录：ADR-build-side-orchestration D12 增量（front 切换批接口口径）

- 对象：`docs/adr/ADR-build-side-orchestration.md` 的 `### D12 front 切换批（Task 5）接口口径` + V20–V25 + 元数据（AC 映射 V01–V25 / D12 审稿指针）+ 后果/风险段追加 + 选项表 J 行
- 日期：2026-12-24
- 审查者：oracle（arch）→ critic（arch）
- 用户裁决：路径改选「前置用户级输入编译（全量对齐 D3）」；`task_handle` 映射持久化改判「另案评估」

## 1. oracle — 第 1 轮：`判定: REJECT`（4 条阻断）
1. 保留 front 选 `role_class` 等内部入参的「最小切换」与 D3「front 不选择 `role_class`」/上位边界 ADR/AC-8/V02/V04 冲突（残留登记不足以合法宣告切换）；残留清单亦不全（goal_key/resume_session 等）。
2. 工具面未闭合身份映射（sessions 零参数名册 / suspend·cancel 需 session_id）与返回并集（dispatch post-submit 未知、delegate rejected vs D2 信封）。
3. 非持久 handle 的失效域 / generation / terminal latch 作用域 / 活跃孤儿恢复未闭合。
4. 整文件恢复式回滚不可落地（manifest 只支持 literal find/replace + maxLen 2894）。

## 2. oracle — 第 2 轮（窄复审，只验阻断闭合）：`判定: APPROVE`
四项阻断全部闭合（用户改判后 D12 重写：用户级输入编译前置 + 5 工具身份/返回并集 + 持久化另案 + 分块内容锚点回滚；V20–V25 同步）。声明：不构成 readiness / 实际切换批准。

## 3. critic（arch）— 第 1 轮：`REJECT`（1 BLOCKER）
- BLOCKER：D12 把 `grants`/`remove` 列为 adapter「编译/派生」字段 —— 二者是**用户授权/确认面**（`ADR-front-delegated-decision-authority`：grants 须 question 预批；`remove` 须用户确认），且与 D11/V16「不改 `grants`」自相矛盾；不得由 adapter 从用户原话派生。
- SHOULD_FIX：选项对比表缺「最小切换」被拒方案行。

处置：前置 1 拆三层（用户级载荷 / 用户授权确认面 `grants`·`remove` 沿用 delegated-decision-authority、不得派生、本批不改 grants、迁移语义另案 / build 内部编译字段剔除 grants·remove）；V21 同步；选项表补 J 行；风险段补「切换被持久化另案阻塞（跨 change 顺序依赖）」。

## 4. critic（arch）— 第 2 轮（窄复审，只验闭合）：**APPROVE** / `mergeable: yes` / `scope_exceeded: false`
- 0 BLOCKER / 0 SHOULD_FIX；BLOCKER 与 SHOULD_FIX 均确认闭合；NIT（Status 版本史）不返工。
- 声明：不构成对切换达标（AC-1/2/3、V02/V04、V20–V25）或 readiness 的批准。

## 5. 状态
- D12 已落入 `docs/adr/ADR-build-side-orchestration.md`（Status 仍 Accepted）。
- 未勾项保持：AC-1/AC-2/AC-3、V02/V04、V20–V25、`openspec/changes/build-side-orchestration-adr/tasks.md` Task 5。
- 后续：输入编译实现（builder）、`task_handle` 持久化另案（先过证据隔离评估）、readiness 证据 `.rddf/reviews/front-switch-readiness.md`、Task 5 回滚锚点（分块）与 drill。
