# Task 5 front 治理审查（oracle→critic，D12 Phase B）

Date: 2026-12-25
Scope: `prompts/front.md`（§八 D12 目标态隔离；§1–§7 保持旧 runtime 现行规则）+ `tests/config-guards.test.ts`（新增 Task 5 目标态守卫）+ `.rddf/reviews/task-5-d12-front-guard-mapping.md` + 本审查记录。
Reviewer: oracle（治理面）→ critic（profile: arch, governance）
User decision: 路径 1（治理-only 最小修复，不动 runtime）

## 第 1 轮
- oracle: `治理面判定: BLOCK`
- critic: `REJECT` / `mergeable: no` / `scope_exceeded: false`
- BLOCKER:
  1. live front.md 被改成 D12 目标态调用方式，但旧 runtime 仍要求 `scope/goal_key/session_id`，过渡期空窗/自相矛盾。
  2. `tests/delegate-async.test.ts` front 相关守卫（AC14/15/18）未迁移/未登记退役，必红。
  3. 缺失 D12/D2 安全义务：force 每次风险说明 + succeeded≠停机 + verification=unknown；D2 fail-closed；`needs_user_decision` 仅用户直接消息；`unverified` 不得断言没有产出。

## 修复（路径 1）
- 恢复 `prompts/front.md` §1–§7 为 HEAD 的旧现行操作规则；仅改写 §八 为 D12 目标态（门槛前非执行、不得省略旧必填字段/不得向旧工具传 `task_handle`），并补齐上述安全义务。
- 增加 `tests/config-guards.test.ts` 的 `D12 front 目标态治理（Task 5；门槛前非执行）` 守卫组（含内存突变判别力）。
- 新增 `.rddf/reviews/task-5-d12-front-guard-mapping.md`（旧守卫保留 / 新守卫 / 退役=无）。
- 旧 plan/build 守卫与 `tests/delegate-async.test.ts` 保持原样。

## 第 2 轮（只验 BLOCKER 闭合）
- oracle: `治理面判定: PASS`；3 个 BLOCKER 全部闭合；本轮新增 diff 无新 BLOCKER。
- critic: `APPROVE_WITH_CONDITIONS` / `mergeable: yes` / `scope_exceeded: false`；0 BLOCKER。
- SHOULD_FIX（非阻断，留 backlog/后续）：`tests/config-guards.test.ts` 既有 plan 旧 outcome 白名单脆弱耦合（本轮未触碰，非本轮引入）。

## 验证
- `bun test tests/config-guards.test.ts`：182 pass / 1 fail（唯一 fail 为用户保留模型 WIP：explore/librarian 模型 vs docs 清单不一致；Task 5 范围外）
- `bun test tests/front-boundary-guard.test.ts`：20 pass / 0 fail
- `bun test tests/delegate-async.test.ts`：162 pass / 0 fail

## 结论与边界
- Task 5 的治理审查已通过（oracle PASS + critic APPROVE_WITH_CONDITIONS、0 BLOCKER）。
- **不勾 Task 5 / 不宣称 D12 readiness**：Task 5 还要求「ADR 签批 + 功能对等 + contract test 三者同时满足」；runtime 切换/功能对等/readiness 证据/双协议 contract tests/用户签批尚未完成（Task 6/7 等后续）。
- 未改用户 WIP（`model-fallback.json` / `opencode.jsonc.opencode-go`）；未提交。
