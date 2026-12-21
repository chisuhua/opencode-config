# Tasks — delegation-matrix-fill-semantics（委派矩阵填充语义双轴化）

> 判据真源：`proposal.md` 的 `## 验收标准`（AC1–AC6，与 `.rddf/improvements/delegation-matrix-fill-semantics.md` 的 `## Acceptance` 一一对应）。
> 实施已落地（`4e2968f`，2026-12-16）；本文件补记已落地的任务，随 change 归档。

## 实现（2026-12-16）

- [x] T1 `docs/MULTI-AGENT-DESIGN.md` §3.1：矩阵改 `权限/流程` 双值格 + 图例 + 权限轴来源注（`permission.subagent` ∧ 目标 `mode !== "primary"` ∧ `!hidden`）；自声明改双轴
- [x] T2 `docs/MULTI-AGENT-DESIGN.md`：ASCII 图 general 句与 §2.8 同名消歧行同口径（不再含「不能被任何 agent 调」）；`build → general = ✅/✅`、`plan → general = ✅/—`；修正 `:551` 行号引用、补 `title` 说明
- [x] T3 `tests/config-guards.test.ts`：新增「委派矩阵双轴守卫」describe（位置闭集 / 格值闭集 / 逐格配置推导 / AC3、AC4 字面断言 / 判别力样例）
- [x] T4 `proposal.md` + `.rddf/improvements/delegation-matrix-fill-semantics.md`：AC1/AC2 权限轴口径、流程轴 `✅|—`、Capabilities 同步
- [x] T5 审查记录 `.rddf/reviews/delegation-matrix-fill-semantics-review.md`（oracle 两轮 + critic，逐条处置）

## 验收与归档

- [x] T6 验收报告 `.rddf/reviews/delegation-matrix-fill-semantics-verify.md`（AC1–AC6 全过，轮次 1/3）
- [x] T7 归档 `openspec/changes/delegation-matrix-fill-semantics` → `openspec/changes/archive/2026-12-21-delegation-matrix-fill-semantics`
