# delegation-matrix-fill-semantics — 治理面审查记录（oracle → critic）

> **对象**：`openspec/changes/archive/2026-12-21-delegation-matrix-fill-semantics/`（`docs/MULTI-AGENT-DESIGN.md` §3.1 双轴矩阵 + 自声明 + ASCII 图；`tests/config-guards.test.ts` 新守卫；proposal / improvement）
> **档位**：oracle `审查域: 治理面`（词表 = `治理面判定:`）→ critic `review_profile: plan, build`
> **预算**：oracle 1 轮（BLOCK）+ 1 次复审（只验闭合）；critic 1 轮（APPROVE_WITH_CONDITIONS，0 BLOCKER ⇒ 无需复审）
> **结论**：oracle 首轮 `BLOCK`（F1–F4）→ 修订 → 复审 `PASS-WITH-NOTES`（F1–F4 全闭）→ critic `APPROVE_WITH_CONDITIONS`（`mergeable: yes` · `scope_exceeded: true` · 0 BLOCKER）

---

## 1. oracle 首轮（治理面判定: BLOCK）

| # | finding | 处置 |
|---|---|---|
| F1 | 权限轴只归因 `permission.subagent`，把 `mode: "primary"` 目标（`front`/`build`/`plan`）标为 `✅/—`；与 ADR-plan-multi-session-collaboration 前置事实①（宿主对 primary 直拒）及 D4 冲突 | 权限轴口径改为 `permission.subagent ∧ 目标 mode !== "primary"`；`build`/`plan` 行的 `front`/`build`/`plan` 三列改回 `❌/—`；补 `plan → build` 走 `delegate` 的对称旁注；AC1 与守卫推导同口径 |
| F2 | `general` 的流程轴与同文件 §3.2 `:647` / `prompts/general.md` 矛盾（写「流程上不用」） | 采「§3.2 场景表是消费者」读法：`build → general = ✅/✅`、`plan → general = ✅/—`；删掉「流程上不用 / 无消费者」绝对表述（ASCII / 同名消歧 / 旁注同步） |
| F3 | 机检只守权限轴；AC2 残留已过时的 `✅✅` 白名单；流程轴 `❌` 未定义 | AC2 去掉 `✅✅` 白名单、流程轴收窄 `✅\|—`（格值正则 `/^(✅|❌)\/(✅|—)$/`）；Capabilities 的流程轴 MUST 降级为「人工核对 + 闭集形状机检」 |
| F4 | `:551` 失效行号引用；`title` 未说明为何不列入矩阵 | `:551` 改指「上方 v1.2 变更注」；补 `title`（`primary(hidden)` 且无 `subagent` 键）不列入说明 |

## 2. oracle 复审（治理面判定: PASS-WITH-NOTES）

F1–F4 全部闭合；本轮增量无新 BLOCKER；3 条非阻断 NOTE，均已顺手吸收：

| NOTE | 处置 |
|---|---|
| NOTE-1 `:636` 旁注残留「不能被任何 agent 调」字面（未来全文负向守卫误伤源） | 已改为「与上文修订后的 ASCII 图同口径」 |
| NOTE-2 `parseMatrix()` 未校验分隔行、重复行标签静默覆盖 | 已补分隔行断言 + 重复行断言 |
| NOTE-3 improvement Acceptance 未同步 proposal 口径 | 已同步 |

## 3. critic（review_profile: plan, build）— APPROVE_WITH_CONDITIONS

`mergeable: yes` · `scope_exceeded: true` · **0 BLOCKER** · 6 SHOULD_FIX + 4 NITS（均非 BLOCKER，逐条处置如下）

| # | finding | 处置 |
|---|---|---|
| SF1 | 流程轴定义未限定通道：`front → build` / `plan → build` 的消费者在 `delegate` 通道，字面「无消费者」为假 | 流程轴定义改为「在 **subagent 通道内**是否有消费者」；补 `delegate` 通道旁注（流程轴 `—` 只表示 subagent 通道内无消费者） |
| SF2 | AC1 / What Changes 4 / improvement AC1 仍留单轴时代容差句「允许的差异只有『权限 ✅ / 流程 —』」 | 三处改为「权限轴**逐格严格相等**；允许的只是**流程轴**取 `—`」 |
| SF3 | improvement `Capabilities` 未随 oracle F3 降级同步 | 已同步为「权限轴可机检；流程轴人工核对 + 闭集形状机检」 |
| SF4 | AC3/AC4 无机检承载 | 在 `tests/config-guards.test.ts` 的同一 describe 补 AC3（自声明含 `权限`/`流程`、不含旧单轴句）与 AC4（ASCII 图块不含旧句）断言 |
| SF5 | `derivePermission` 漏 `!hidden` 合取项；`ask` 靠兜底压成 ❌；字典分支是简化重实现 | 补 `hidden === true ⇒ ❌`；字符串分支显式 `allow ? ✅ : ❌`（注释登记 `ask` 等 ⇒ ❌，当前配置无此类值）；字典分支注释登记简化边界（偏保守 fail-closed）；AC1 同步 `!hidden` 与 `ask` 注记 |
| SF6 | `build → general = ✅/✅` 与 prompt 硬规则消费者强度不可分辨 | 旁注补「仅 docs 层场景表消费者，强度弱于 prompt 硬规则消费者（如 `build → critic`）」 |
| NIT1 | ASCII 图 general 行的几何仍挂在 explore 纵线（既有几何，未重画） | **本次不做**（记录；非本轮改动面，重画需整体图），留作 backlog |
| NIT2 | 流程轴 11×11 基线无独立快照产物 | 登记：流程轴为人工核对项（oracle F3 已降级），权限轴由逐格机检覆盖；不另造快照 |
| NIT3 | improvement AC3/AC4 仍写 `:660` / `:630` 行号锚 | 已改为字面锚（注明按字面检索、不以行号为锚） |
| NIT4 | 引用「守卫 AC4（可派者集合）」与本 change AC4 撞号 | 已改注「AC4c」（proposal 与 improvement 两处） |

## 4. 判别力与回归证据

- 复现命令（在 `/home/ubuntu/.config/opencode`）：
  - `bun test tests/config-guards.test.ts tests/rollback-manifests.test.ts`
  - `bun test tests/`
  - `openspec validate delegation-matrix-fill-semantics --strict`
  - `bash tests/verify_record_discipline.sh`
  - `bash scripts/check-upstream-anchors.sh`
- 判别力（critic 建议的变异检查，待 verifier / 验收轮实跑）：① 任一格权限轴反转 ⇒ 红；② 表头删 `plan-worker` 列 ⇒ 红；③ 格值写 `✅✅` ⇒ 红；④ 行标签重复 ⇒ 红。
- ⚠ 一次 `bun test` 运行中 `AC10④` 真实仓 git 用例曾超时（12s 单次 git 调用被负载打满）失败，单跑重跑通过（4 pass）—— 属既有超时/负载面，非本 change 逻辑；全量将在提交门复跑。
