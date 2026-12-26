---
状态: "已立项（openspec/changes/build-side-orchestration-adr/）"
优先级: P1
revision_count: 0
---

# build-side-orchestration-adr — build 侧编排 ADR（front 用户界面边界切换的前置阻断依赖）

> 5 段草稿（Why / What Changes / Acceptance / Capabilities / Impact）。planner 产出（内置流程）。
> 依据：`docs/adr/ADR-front-user-interface-boundary.md` D5 阻断依赖与过渡期声明（切换点 = build 侧编排 ADR 签批 **且** build adapter 功能对等 + 双协议 contract test 通过）。
> 登记来源：`ADR-front-user-interface-boundary` D5 / V06；`openspec/changes/archive/2026-12-23-front-user-interface-boundary/design.md` 另案。
> **本稿性质**：ADR 起草 backlog / 决策输入，**非批准实施计划**；不得据此提前移除过渡期旧路径。立项前置：metis 1 轮 gap 分析完成并回填（已完成，见下）；owner 确认 ADR slug/编号与范围。

> **实施状态**：立项（`openspec/changes/build-side-orchestration-adr/`；proposal 已立；tasks 已落；`ADR-build-side-orchestration` Status=**Accepted**（2026-12-24 用户签批）⇒ 「签批前不得进入 front 切换」这一道门槛**已解除**；⚠ 其余切换门槛（adapter 功能对等 + 双协议 contract test 全绿 + D12 前置）**仍未满足** ⇒ front 切换仍未达标）

## metis 结论（2026-12-23，planner 侧固定审稿人；批量 1 轮覆盖两份 backlog）

- **隐藏意图**：解除 `ADR-front-user-interface-boundary` 切换阻断（V06），为后续 build adapter / 双协议 contract test / 旧 ADR 取代提供承接真源；不裁定 build 内部形态。
- **采纳（已并入验收/改动）**：把草稿明确为「ADR 起草 backlog」并把 Acceptance 分三层（A ADR 签批 / B 迁移准备 / C front 切换，B/C 另案）；钉住 D5 各承接项最小内容模板（归属方 / front 可见契约 / 失败语义 / 回滚点）；切换点硬门槛三者同时满足（不得只用 V06）；定义功能对等与双协议 contract test 最小清单；逐条继承 D6 矩阵并标落点类型；D3.6 登记/审计面在迁移前不变（`pair`/`ledger` 单写者、`.role.lock` 不变）；不改 front 过渡期旧行为；ADR 临时 slug/owner 待立项确认。
- **未采纳/留待立项**：最终 ADR 编号与文件名、B/C 的独立 change 拆分待 owner/architect 决定。

## Why

`ADR-front-user-interface-boundary` 把 build 内部协议与编排下沉回 build 侧，但明确「不裁定 build 内部编排形态」；过渡期 front 仍按旧 Accepted ADR 行为，且当前没有承接旧 front 守门职责的 build 侧编排 ADR ⇒ 无法切换（V06 交接条件未满足）。需要先立此 ADR，承接 D5 最小承接项，才能推进 strangler 迁移。

## What Changes

- **产物 = ADR 文档 + 审稿 + 签批**（非直接代码 change）：新建 build 侧编排 ADR（slug/编号立项时定），Status 须经 oracle → critic 审稿后由用户签批。
- **D5 最小承接项固定小节**（每节须含：归属方 / front 可见契约仅 D2+D3 / 后端内部状态不外泄 / 失败语义 / 回滚点）：
  - 用户任务编译 / 执行通道；run / DAG 所有权；
  - 单槽 / worktree / `role_class`；
  - 跨 adapter 工作树级互斥（共享 worktree lease / 跨 adapter 互斥承接；不变式不得因槽位下沉而放开）；
  - 停机 / 取消；
  - 交付证据 → 用户级信封映射（含 `unverified` 呈现措辞义务：不得当完成、不得断言没有产出）；
  - 登记 / 审计面归属：**D3.6 明确 `pair` / `ledger` 单写者与 `.role.lock` 在迁移前不变**；目标态是否迁移登记面另案。
- **形态边界**：只要求两种 build 内部编排形态对 front D2/D3 面产生同构结果；不裁定 build↔build vs 角色 subagent；不引入通用工作流引擎/DAG 调度器/持久 run 状态机（front ADR D8）。
- **过渡期硬门槛**：切换点 = build 侧编排 ADR Accepted **且** adapter 功能对等 **且** 双协议 contract test 通过；此前 front 仍按旧 Accepted ADR 行为，本 ADR 不构成绕过许可。
- **D6 继承**：逐条继承 `ADR-front-user-interface-boundary` D6 影响矩阵，标注落点类型（本 ADR 承接 / 另案 / 不动 / 需新 change）、切换前行为真源、切换后真源、回滚点（至少含 host-control-state-evidence-isolation 与 front 侧资产）。

## Acceptance

- [ ] A1（V06）ADR 文件存在 + Status Accepted + 元数据完整（Status/Date/Author/Parent/关联 change/审稿报告）+ 明确声明「不裁定 build 内部编排形态」
- [ ] A2 覆盖 D5 全部最小承接项，且每项有固定小节内容锚点（归属方 / front 可见契约 / 失败语义 / 回滚点）；仅标题不算承接
- [ ] A3 过渡期声明与切换点硬门槛写入（ADR Accepted + adapter 功能对等 + 双协议 contract test 通过，三者同时满足）
- [ ] A4 D6 影响矩阵逐条继承并标注落点类型/真源/回滚点（无静默遗留）
- [ ] A5 D3.6 登记/审计面不变声明：`pair`/`ledger` 单写者、`.role.lock` 协议不变；迁移登记面另案
- [ ] A6 审稿留档：oracle → critic（arch 档），0 未闭 BLOCKER
- [ ] B1（另案）build adapter 功能对等清单：覆盖旧 `pipeline_check` / 停机证据门 / 槽位-owner-kind / 切换四步 / 旧 reason 码 / 交付证据呈现的过渡期兼容映射
- [ ] B2（另案）双协议 contract test 最小清单：D2 信封字段/未知字段/缺字段 fail-closed；D3 submit/status/suspend/cancel 枚举、幂等、陈旧状态、容量拒绝无 handle；front V07 场景（不支持 suspend / 部分 cancel / 状态陈旧 / unverified 完成 / 授权答复过期 / 恶意扩展字段）；front 仅按协议字段分支
- [ ] C1（另案）strangler 迁移顺序与回滚口径可演练（按 adapter 修改面回退 + 恢复旧 front 协议呈现）

## Capabilities

- **MUST**：承接 D5 全部最小承接项；保持对 front 的 D2/D3 同构结果；跨 adapter 工作树级互斥；过渡期硬门槛三者同时满足。
- **MUST NOT**：不在本 ADR 裁定 build 内部编排形态；不绕过 `ADR-front-user-interface-boundary` 过渡期声明提前移除旧路径；不迁移 `pair`/`ledger` 单写者或锁协议；不引入通用工作流引擎/DAG 调度器/持久 run 状态机。

## Impact

- 正面：解除 `ADR-front-user-interface-boundary` 切换阻断；为 build adapter 与旧 ADR 取代提供真源。
- 负面/代价：新增架构决策与后续实现批次（adapter / contract test / 多 ADR 修订）。
- 风险：迁移期双轨不一致窗口；adapter 功能对等判据不足；与 host-control-state-evidence-isolation 并行立项时须避免对插件职责/登记面归属做冲突假设。
