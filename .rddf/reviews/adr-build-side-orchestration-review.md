# 审稿记录：ADR-build-side-orchestration

> 对象：`docs/adr/ADR-build-side-orchestration.md`（Draft → Proposed）
> 日期：2026-12-23 起草 / 2026-12-24 审稿收口
> 角色：architect（主会话）；接手自 handoff（旧会话 ses_d5d693cfdffexBhWYhn0py9BJo）
> 审查者：metis（gap 分析 1 轮，已由 planner/handoff 先行）→ oracle（第 1 轮 REJECT → 修订 → 复审 REJECT 新 BLOCKER → 修订 → 窄范围闭合复审 APPROVE）→ critic（arch 档，APPROVE_WITH_CONDITIONS，0 BLOCKER）
> 依据：`docs/adr/ADR-front-user-interface-boundary.md` D2/D3/D5/D6/D8/D9 与过渡期声明；`docs/front-user-interface-contract.md`（D2/D3 唯一权威命名处）；backlog `.rddf/improvements/build-side-orchestration-adr.md`

## 1. metis gap 分析（1 轮，结论已并入）

- 隐藏意图 / 歧义 / slop / 缺失验收 / 边界：P0–P2 建议全部落入草稿：D1–D7 四锚点（归属方 / front 可见契约 / 失败语义 / 回滚点）；语义归属 vs 机制归属分界；D10 五列影响矩阵；D6 A/U 归因与最小映射；D9 功能对等与双协议 contract test 最小清单；`task_handle` 约束。

## 2. oracle 第 1 轮：REJECT

根因 5 类（含 4 BLOCKER）：
1. **BLOCKER** 迁移期存在两个互斥仲裁域（build lease vs 旧 `pair.json` 槽位权威）⇒ 旧 `dispatch` 可绕过新 lease 产生双写者；回滚直接撤 lease 同类。
2. **BLOCKER** 停机/取消只写归属、未承接可判定「功能对等」的语义（停机证据非 `interrupt` 返回值、`claim_gen` 授权重验、证据不足整单拒绝、`cancel_pending` 后门、force 取舍、多实例严格模式、NotFound 特例）。
3. **BLOCKER** session/槽位状态直接映射任务状态 ⇒ 完成任务复活（`idle` 不可映射 running；缺 task generation 绑定与 terminal latch）。
4. **BLOCKER** D2/D3 摘要与 `docs/front-user-interface-contract.md` 漂移（`schema_version` 遗漏、`as_of` 应为可选、未补齐 `interrupted`/`vanished`/cancel 映射、另写第二份 contract-test 清单）。
5. **影响矩阵无可引用落点**（「build 内部」非条款落点；`ADR-front-knowledge-capability` 漏 D5 ledger schema/两行制）。
中等：`host_observed` 缺正向信任链；新 lease 须纳入 host-control-state 证据隔离评估；提交前 `role_class` 校验失败与提交后失败需区分。

## 3. oracle 复审（闭合核验）

- BLOCKER 1–3、5：**已闭合**。
- BLOCKER 4：部分闭合，**新增 1 BLOCKER** —— `interrupted` 一律映射终态失败与 suspend 可续语义冲突（正常 suspend 会产生 `interrupted`）。

## 4. 处置（oracle 第 1 轮 + 复审）

- **BLOCKER 1**：D4 重写 —— 过渡期唯一原子准入仲裁点 = 既有 `pair.json` + `.role.lock` 单写者（键 = canonical `workRoot`；adapter 经 front 插件单写者 API 参与，不直接写登记面）；禁止并列两套 lock；目标态新 lease 须替换为唯一原子准入点（另案）；回滚前先停止新提交并排空活跃写入者；选项表新增 G（采用）/H（否决）/I（否决 force）；V06/V19 补新 adapter×旧 dispatch 同树、活跃 lease 回滚用例。
- **BLOCKER 2**：D5 重写 —— 原 7 项 + critic 补入第 8 项（进程内准入守卫）最小安全不变量；D3 控制结果映射表；V07 逐项。
- **BLOCKER 3**：D3 增 task generation 绑定 + terminal latch + 内部态映射（`idle` 未终态→`accepted` 不得 `running`）；V05 增对抗判据。
- **BLOCKER 4**：D6 改以 `docs/front-user-interface-contract.md` 为唯一权威命名处：补 `schema_version`=1、`observed_at` 必需、`as_of` 可选（缺省=observed_at）；补 `interrupted`/`vanished`/cancel/forced cancel 映射；D9 contract test 清单改为权威契约 + 既有 `tests/front-contract.test.ts`、`tests/front-boundary-guard.test.ts` 基线；V09/V17/V18。复审新增 BLOCKER：D6 `interrupted` 按控制意图分支（suspend⇒`suspended`/`terminal=false`；cancel/force/vanished⇒终态 failed；来源不明⇒`unknown`），D9 增三夹具、V08 同步。
- **根因 5**：D10 重写为 5 列（落点类型 / 切换前真源 / 切换后真源（语义/机制）/ 回滚点），加口径「本 ADR Dn = 语义真源；具名 change/文档 = 机制真源；机制落点未落盘不得宣称旧 ADR 已完整承接」；`ADR-front-knowledge-capability` 行补 D5 ledger schema/两行制另案；V15 同步。
- **中等**：D6 补 `host_observed` 正向信任链；决策段 + D10 行补「新 lease 纳入 host-control-state 证据隔离评估」；D1/D3 + V04 区分提交前 `role_class` 校验失败 vs 提交后失败。
- **低**：元数据「范围」统一为「闭合 V06 的 ADR 承接条件」；后果章消歧为「上位 V06」。

## 5. oracle 窄范围闭合复审：APPROVE

- `interrupted` 按控制意图分支已闭合（D6/D9/V08 三处一致）；无新 BLOCKER。可转 critic。

## 6. critic（arch 档）：APPROVE_WITH_CONDITIONS / mergeable: yes / scope_exceeded: false / 0 BLOCKER

- 逐项核对 D4（唯一原子准入点/回滚排空）、D5 七项对 stop 三篇的忠实度、D6 与契约逐字一致、D10 覆盖上位 D6 全部行、形态契约（181 行 ≤250、选项表 9 行、后果章、V01–V19、一文档一决策）—— 无冲突、无弱化、无遗漏。
- **SHOULD_FIX 1**：D5 未显式列入 `front-stop-confirmation` D2/B1 的「进程内准入守卫」（停机判据合取 + 进程内准入守卫 = 决策本体）。→ 已处置：D5 补第 8 项（`interrupt` 前置上、`finally` 清理、owner token + 引用计数、不落盘；窗口内 dispatch / dispatch(resume) / 同步 delegate 均拒绝；释放后复检落 `stop_raced`）；D9 功能对等清单点名；V07 补判据；后果章「八项」同步。
- **SHOULD_FIX 2**：后果章「（V06）」与本文档 V06（跨 adapter worktree 互斥）同号两义。→ 已处置：改写为「（上位 V06）」。
- **NITS 1**：元数据 Parent 未列 delegate-delivery-evidence / delegate-committed-change-evidence / host-control-state-evidence-isolation。→ 已处置：Parent 行补列。
- **NITS 2**：审稿报告文件尚不存在。→ 已处置：本文件落盘。
- 无 BLOCKER ⇒ 不触发复审（按规则 SHOULD_FIX / NITS 处置后直接放行）。

## 7. 收口状态

- Status：Draft → Proposed（2026-12-24）→ **Accepted**（2026-12-24 用户签批）。
- 关联 change：`backlog: build-side-orchestration-adr`（improvement 已存在；立项后回填 AC 编号）。
- 未改任何既有 Accepted ADR 正文 / 实现 / prompt / 配置；未入 `.rddf/rollback/registry.json`（M1 预期，待 builder 补登）。
- 未启用 rdd-workflow（本路径走内置流程）。
