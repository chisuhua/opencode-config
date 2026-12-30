---
状态: "✅ **已完成并归档**（2026-12-30 归档） · 原记录：已立项（旧 P0 approved 已作废；待按 ADR v3 重走 P0）"
优先级: P1
revision_count: 0
---

# front-pipeline-orchestration — 管线运行时编排契约（build 内部；front 仅消费用户级投影）

> 5 段草稿（Why / What Changes / Acceptance / Capabilities / Impact）。planner 产出（**内置流程**：`rdd-planner` 前置 #1 `.arch-handoff.json` 缺失；`add-improve` HARD-GATE 的 roadmap `主题:` 行缺失 ⇒ 按工件归属规则第 3 条走内置流程）。
> 决策依据：`docs/adr/ADR-front-pipeline-orchestration.md` **v3**（**Accepted**，2026-12-22 原签批；**2026-12-29 用户裁决 B′ 修订并签批**，commit `0ea9dd3` / 签批留档 `897b6ea`；审稿 `.rddf/reviews/front-pipeline-orchestration-arch-review.md`）。
> **旧版作废（ADR D7 实施冻结硬门）**：旧 proposal / 旧 improvement / 旧 plan 中的 front 第 6 工具 `pipeline_check` 面已作废；本文件已按 ADR v3 重写（下沉 build 内部；不设 front 第 6 工具）。

## metis 结论（2026-12-30，planner 侧固定审稿人；重写版 proposal 1 轮）

审稿对象：按 ADR v3 重写的 `openspec/changes/front-pipeline-orchestration/proposal.md`（已归档 2026-12-30；`openspec/changes/archive/2026-12-30-front-pipeline-orchestration/`）（会话 `ses_d3d75508dffefqqwtoA09MHQTJ`）。

- **采纳（已并入 proposal）**：AC-13/AC-14 拆 B-1（checker/映射侧）与 B-2（adapter 接线）；AC-13 去掉 `open_questions[]`（Phase A 合法载体 = 同步 `delegate` 旧 `outcome` + 可见文本；D2 结构化载体属 Phase B、本 change 不实施负向）；AC-01/02/07 注明 B-1 验证方式（纯函数单测，端到端归 B-2 的 AC-09）；新增 AC-06（D3.3 映射表逐格单测 + code 闭集/兜底 + D13.2 前 `verification≠verified`）；新增 AC-05（CLI 契约：子命令/入参/输出/exit code）；AC-03 补 ledger 不可读语义（EACCES/空文件/损坏/半行）与非 git `stateRoot` fail-closed；AC-03 补「只读/零 prompt/零写」可机判手段；AC-12/AC-15 去重（AC-15 只留棘轮与无第 6 工具）；AC-08 补 `supersedes` 不进 `input_refs` 依赖图 + 悬空引用判定；AC-01 `.gitignore` 核验 worktree 语义与「声明在案」落点（ADR D1 一致性）；AC-04 allowed roots 由 checker 与 runner 各执一次（B-1 验 checker 侧）；In Scope D1 的 B-2 细节标注归 AC-09；元事项补「复用 `scripts/pipeline-handoff-check.ts` 解析函数零改/末尾纯追加」与「回滚清单/registry 为 B-1 必交项」；AC-12 补 front 既有测试套件全绿（不触发 strangler）；AC-11 落守卫测试（schema 快照 + 无 `goal_key` 复用）。
- **未采纳 / 后置**：B-2 的 `suspend`/节点间隙/首节点红灯断言已写入 AC-09 括注，但仍归 B-2 另批复验；性能/体积（节点数 × ledger 行数增长）仅作低优先记录，不设 AC。
- **基线**：回滚清单 / registry 办理由 builder 同批（planner 无写权）；`tests/config-guards.test.ts` `EXPECTED.lib` 登记行属治理面（architect 写 + oracle→critic）。

## Why

`ADR-front-engineering-pipeline-handoff` 只定义「产物交接 + 事后检查」的静态契约，未定义运行时编排：试验里 run 根准备与 checker 执行交给了「人 / 会话，不是 front」（试验 §3/§7），且 front 被禁止跑扫描脚本（`prompts/front.md` §4.1）。要支持「无人值守推进管线」，必须裁决 6 个运行时缺口：

1. `run_id` 谁生成 / run 根约定 / 跨 runner 唯一性；
2. 节点目录谁创建（`scope` 只生成 edit 规则，不负责 mkdir）；
3. **join 预检 vs 全 run 审计**由谁执行（现有 checker 只在遍历下游 `input_refs` 时查上游可消费性 ⇒ 下游未创建时上游失败不阻断；终端节点缺 manifest 被放行）；
4. 红灯如何阻断下一次派发；
5. 重试代际（旧产物保留 + 全量 checker 会持续 blocking ⇒ 旧红节点让 run 永远红）；
6. run 维度只读观测（不新增持久状态机）。

**2026-12-29 用户裁决 B′（ADR v3）**：编排下沉 build 内部 —— 不设 front 第 6 工具 `pipeline_check`、不新增 permission action、`prompts/front.md` 零 diff；执行主体 = build adapter 内部 runner + build 内部共享 checker core；front 仅经既有 5 工具消费用户级投影。

## What Changes

- **D1 run 身份 / 目录**：`run_id` 字符集 `^[a-z0-9][a-z0-9._-]{0,63}$`；根已存在拒绝复用 + 随机后缀；run 根 `<workRoot>/.rddf/pipeline-runs/<run_id>/`（启动前核验目标工程 `.gitignore`，未命中 ⇒ 拒绝启动或显式降级并告知）；版本化根经内部 `Brief` 指定（不自动 commit）；run 根 basename / RESULT / manifest 的 `run_id` 三者一致；**runner 宿主（B-2）** = build adapter 内部组件（`task_handle` 基数 = 1、`S0` 不占槽、子节点串行取放单槽、控制路由到活动子执行体）。
- **D2 节点目录**：每节点内部 `Brief.scope` 含 `<run-root>/<node_id>/`，由该节点后端写产物时隐式创建；checker core 对不存在的 run 根返回「未观测」且不自动创建。
- **D3 build 内部共享 checker core（TS 模块 + build 侧 CLI）**：两判定面（**join 预检** + **run 审计**）；TS 调用与 CLI 共用同一 core（等价性测试）；只读、零 prompt、零写；ledger 由 **canonical 归一的 `stateRoot`** 推导；ledger 缺失/不可读（含 EACCES / 空文件 / JSON 损坏 / 并发半行）⇒ `unobserved` + gate 恒 `blocking`；allowed roots + realpath 不逃逸；**内部 finding → 用户级映射白名单**（D3.3 按载体分列；映射函数落 `lib/`）。
- **D4 `supersedes` 代际（checker 侧）**：字段落 RESULT §1 + manifest 镜像一致；单父 / 同 run / 禁自指 / 禁环（链自身，独立于 `input_refs` 依赖环）/ 禁同父分叉；每条链末端（tip）唯一、run 可多链头；当前节点 `input_refs` 直接或传递闭包引用已 supersede 节点 ⇒ `stale` ⇒ **current blocking**；旧代际仅 `audit` 级不进 gate blocking；重试新 `node_id`、旧产物保留；改 plan / 放弃 ⇒ 新建 run。
- **D5 红灯路由**：current blocking ⇒ 在 build adapter / 内部 runner 内机械阻断（B-2）；**未授权态只机械阻断并如实汇报**；授权态重试仍由 front 显式发起（build 内不设第二套重试预算、不做隐式自动重试/级联重派）；`needs_user_decision` 选项甲（Phase A 合法载体 = 同步 `delegate` 旧 `outcome` + 可见文本；结束本轮窗口，新 `submit` / 新 generation；`open_questions[]` 属 Phase B、不实施）。
- **D6 只读 run 投影**：现存产物 + ledger 只读派生；不新增持久文件；不改 `sessions` 协议形状与字段；不报 `converged=true`；对 front 仅经 adapter 映射既有可见面（Phase A：D3 `state`（非结论）+ 同步 `delegate` 旧 `outcome` 及可见文本；Phase B 后才 D2 字段）；换 front 后计划未知 ⇒ 停自治。
- **D7 范围与批次**：不重开 pipeline D1–D9 / multi-backend / stop-confirmation / cancel-release / 授权 ADR / 五工具闭集；**不触发 strangler 切换**；**B-1** = checker core + 映射函数 + build 侧 CLI + 单测 + 回滚清单/registry；**B-2**（另批）= adapter 内 runner 接线与端到端自动派发（先做 D1.5 `slotBusyHolders` 实测硬门）。

## Acceptance

- [ ] AC-01 V01（B-1）`run_id` 生成器（字符集/64 字符边界/非法字符/根存在拒绝复用/随机后缀/TOCTOU 冲突判定）；固定 run 根；`.gitignore` 目标工程核验（worktree 下核验目标 `workRoot` 仓）；版本化根不自动 commit（负向）；run 根 basename / RESULT / manifest `run_id` 三者一致；「无跨 runner 原子唯一保证」与 ADR D1 陈述一致
- [ ] AC-02 V02（B-1）节点目录经 `scope`（runner 写入节点内部 `Brief.scope`，含 `<run-root>/<node_id>/`）隐式创建（多级父目录不存在起实测）；B-1 验 `Brief.scope` 构造纯函数；front 不写任何文件 / 不建 run 根
- [ ] AC-03 V03（B-1）checker core 两判定面 + 只读/零 prompt/零写可机判（目录树前后一致 + 静态守卫）；ledger 由 canonical 归一的 `stateRoot` 推导（worktree 用例 ledger 在主仓；非 git / `git rev-parse` 失败 ⇒ fail-closed）；ledger 缺失/不可读（EACCES / 空文件 / 损坏 / 半行）⇒ `unobserved` + gate 恒 `blocking`；realpath 不逃逸；TS 调用与 CLI 等价性测试；输入/输出分级为内部接口；内部→用户级映射白名单（禁 `code`/`detail` 原文）
- [ ] AC-04 V03 补（B-1）不存在 run 根返回「未观测」且不自动创建（含普通文件 / symlink / 指向外部）；allowed roots 双路径（B-1 验 checker 侧，runner 侧归 AC-09）；空/退化输入（零节点 run、拟消费上游集为空）
- [ ] AC-05 V03 补（B-1）CLI 契约定型（子命令 / 入参 / 输出格式 / exit code 语义）
- [ ] AC-06 V03 补（B-1）D3.3 映射表逐格单测（三载体 × 四判定类、audit/info 不变、unobserved 恒 blocking、D13.2 前 `verification≠verified`、code 闭集覆盖 + 未知 code 兜底不回显原文）
- [ ] AC-07 V05（B-1 判定；端到端归 AC-09）上游红灯 ⇒ 下游未派发（含「只有失败 A、无 B」必红、「成功 A 缺 manifest」必红）；join 预检不得用「全 run 任一历史 blocking」直接当 join 结果
- [ ] AC-08 V06（仅 checker 侧，B-1）`supersedes` 代数（单父/同 run/禁自指/禁环/禁同父分叉；链末端 tip 唯一、run 可多链头；旧代际仅 audit；传递闭包 `stale` ⇒ current blocking 查 `supersedes` 关系表；不影响无关分支；悬空引用判定定型；`supersedes` 不进 `input_refs` 依赖图负向；RESULT §1 与 manifest 镜像一致）
- [ ] AC-09 V04（B-2，另批）无人工准备 root / 无人工跑 checker 下由内部 join gate 自动放行合法 A→B（D1.5：逐节点串行调同步 `delegate`、`task_handle` 基数 = 1、`S0` 不占槽、控制路由到活动子执行体）；≥2 节点串行 + 中途红灯/控制查询端到端断言；`cancel` / `suspend` 作用到活动子执行体（节点执行中/间隙/首节点红灯）；红灯后停止派发并按载体 B 产出非完成结果，重派由 front 显式发起；runner 选根侧 allowed roots；不得宣称 front 已完成无人值守切换
- [ ] AC-10 V07（B-1）run 投影只读派生；不新增持久文件；不改 `sessions` 协议形状与字段；对 front 仅经 adapter 映射既有可见面（Phase A：D3 `state` + 同步 `delegate` 旧 `outcome`；Phase B 后才 D2 字段）；无计划真源不报 `converged=true`；未创建节点报未观测/未知；换 front 后停自治
- [ ] AC-11 V08（B-1）本 change 不实施可选 brief/ledger `run_id`/`node_id` 字段（守卫测试：ledger schema 快照 + 无 `goal_key` 复用 grep）
- [ ] AC-12 V09（B-1）零权限/工具面回归：`opencode.jsonc` 五 delegate 权限不变；`plugins/delegate.ts` 仍 5 工具；`prompts/front.md` 与 `docs/front-user-interface-contract.md` 零 diff 且 `front-contract-check` 0 violations、`front-boundary-allowlist.json` 基线不增；真实映射入口（`lib/` 映射函数导出入口）字符串值注入负向用例；pipeline D1–D9 不变；multi-backend / stop-confirmation / cancel-release 职责不变；front 既有测试套件全绿（不触发 strangler）
- [ ] AC-13 V10（B-1）授权态红灯仍判 blocking；build 内不设第二套重试预算 / 不做隐式自动重试（断言不设）；Phase A 合法载体 = 同步 `delegate` 旧 `outcome`；`open_questions[]` / D2 结构化载体属 Phase B ⇒ 本 change 不实施（负向）
- [ ] AC-14 V10（B-2）未授权态只机械阻断并如实汇报；选项甲（结束本轮窗口，新 `submit` / 新 generation / 新 `task_handle`）；重派由 front 显式发起且预算只计 front 任务级；runner 不隐式自动重试/级联重派
- [ ] AC-15 负向：不设 front 第 6 工具 `pipeline_check`（无新工具 / 无新 permission action；棘轮 `pipeline_check`/`run_id`/`supersedes` 基线 0 且总棘轮只减不增；源自 ADR 修订行 ①②）

## Capabilities

- build 内部管线运行时编排：内部 runner（B-2）+ 共享 checker core（B-1，join 预检 + run 审计，TS 模块 + CLI）+ `supersedes` 代际代数 + 只读 run 投影 + 内部 finding → 用户级白名单映射函数。
- **MUST**：ledger 由 canonical 归一的 `stateRoot` 推导且不接受任意路径；ledger 缺失/不可读 ⇒ `unobserved` + gate 恒 `blocking`；join 预检不得用全 run 历史 blocking；TS 调用与 CLI 共用同一 core；对外文本经映射白名单枚举；红灯在 build adapter / runner 内机械阻断；授权态重试由 front 显式发起、预算只计 front 任务级；旧代际仅 `audit` 级。
- **MUST NOT**：不设 front 第 6 工具 / 不新增 permission action / 不改 `plugins/delegate.ts` 注册面 / 不改 `opencode.jsonc` / 不改 `prompts/front.md` 与 `docs/front-user-interface-contract.md`；不新增持久 run 状态机 / 不改 ledger schema / 不改 `sessions` 协议形状；不做隐式自动重试或内部第二套重试预算；不重开既有 ADR 与 pipeline D1–D9。

## Impact

- **行为**：build 内部可无人值守跑合法 A→B；红灯阻断下游并产出用户级非完成结果；`supersedes` 代际隔离旧红；run 视图只读派生。**front 运行时行为零变化**（不触发 strangler 切换）。
- **用户可感知**：无新 front 工具/权限/提示词变化；run 根默认 gitignored 且须目标工程核验；无 `converged`；Phase A 门禁结论仍走同步 `delegate` 旧 `outcome`。
- **代价/风险**：新增 build 内部 checker core（TS 模块 + CLI + 接线 + 测试）；`supersedes` 代数判据复杂度；路径逃逸 / worktree `stateRoot` 推导 / 内部报错码透传泄漏；旧 node 产物累积（清理策略待定）；选项甲不是跨轮挂起恢复。
- **不做**：不重开交接契约/单槽/工具面/停机释放/授权 ADR；不引 `graph.json`/`attempt`/`converged`；不新增持久 run 状态机；不实施 Phase B 后 front 旧消费面退役。

## Feedback
