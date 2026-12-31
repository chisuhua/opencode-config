# Backlog：持久幂等记录（Task 4 选项 A）

> 日期：2026-12-31｜状态：**backlog（未立项）**｜来源：handoff task 2 (F4) + Task 4 裁决
> 决策锚点：`.rddf/reviews/task-4-idempotency-persistence-decision.md` §3-A（及 §0/§5：A 记入 backlog，切换后首个候选；不阻塞本次 front 切换）

## 事项

- 为 front/build adapter 的 **submit/control 幂等记录** 增加持久化（重启后同 `(front_session_id, idempotency_key)` 重试可去重 / 同 key 不同指纹冲突拒绝；含 TTL/CAP/跨根名册口径）。
- 现状（已裁决选 B）：幂等记录仅内存；重启后不去重；同树并发仍被唯一原子准入点挡住（不构成同树双写者）。残余风险 = 重复劳动 / 幂等语义未兑现。

## 前置约束（落地时必须满足）

- 新状态落点 ⇒ 须先过 `ADR-host-control-state-evidence-isolation` 证据隔离评估（W 级 / ③ 类残余 + `.gitignore` + `git check-ignore` 正例 + 强制跟踪可见性反例）并登记 `docs/architecture/host-write-inventory.md`。
- 机制面（`lib/**` / `plugins/**`）变更 ⇒ oracle→critic 治理面审查。
- 不得把 `goal_key` 复用为 `idempotency_key`（ADR-build-side-orchestration D12 前置 1）。

## 验收提示（供立项时细化）

- 重启后同 key 同指纹返回首次结果；同 key 不同指纹冲突拒绝；缺 key 不承诺去重（契约不变）。
- readiness 证据可据此更新“完整恢复/幂等”声明（当前不得宣称）。
