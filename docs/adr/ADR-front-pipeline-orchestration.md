# ADR-front-pipeline-orchestration：管线运行时编排契约（build 内部；front 仅消费用户级投影）

## 元数据

| 字段 | 值 |
|---|---|
| Status | **Accepted**（2026-12-22 用户签批） |
| Date | 2026-12-22 |
| Author | architect |
| Parent | `docs/adr/ADR-front-engineering-pipeline-handoff.md`（D1–D9 产物交接契约；**D2.4 已裁「本篇管线契约按同步 `delegate` 路径定义；异步 `dispatch` 节点在 `--ledger` 严格模式下恒阻断，支持异步管线节点不在该篇范围、需另立裁决」**；本篇补其未定义的「运行时编排」面，不改其判据）；`docs/adr/ADR-front-user-interface-boundary.md`（**上位**：D1 分层 / D6 下沉矩阵 / V09 去 build 耦合 / 过渡期 Phase A-B）；`docs/adr/ADR-build-side-orchestration.md`（D2 build 内部归属 / D3 task generation 绑定 / D6 失败语义映射 / D9 功能对等 / D12 五工具闭集）；`docs/adr/ADR-front-multi-backend.md`（四工具面 / 单槽 / 唯一门控边界）；`docs/adr/ADR-front-stop-confirmation.md` 与 `docs/adr/ADR-front-cancel-release.md`（停机/释放边界）；`docs/adr/ADR-front-delegated-decision-authority.md`（授权态边界 D3/D6） |
| 关联 change | `openspec/changes/front-pipeline-orchestration/`（已归档 2026-12-30；`openspec/changes/archive/2026-12-30-front-pipeline-orchestration/`）（已立项；**旧 proposal/tasks/plan 已作废、待按 B′ 重写并重走 P0**——见修订行与 D7 冻结硬门） |
| AC 映射 | `openspec/changes/front-pipeline-orchestration/proposal.md`（已归档 2026-12-30；`openspec/changes/archive/2026-12-30-front-pipeline-orchestration/`）：V01↔AC-01 · V02↔AC-02 · V03↔AC-03/04/05/06 · V04↔AC-09（B-2） · V05↔AC-07 · V06↔AC-08 · V07↔AC-10 · V08↔AC-11 · V09↔AC-12 · V10↔AC-13/AC-14 · `修订（2026-12-29，用户裁决 B′）` 行 ①②↔AC-15 |
| 修订（2026-12-30，B-2 计划真源补 · 用户裁决读法 A） | **管线计划（`PipelinePlan`）真源与表示**（补 D1.5 未定义的「会话内计划」）：① 计划 = adapter 内部纯数据 `nodes:[{task,goal,acceptance,scope?,slug?}]`（不进 front 工具 schema / `UserSubmitInput` / `sessions` / 不落盘）；② `node_id = "n"+(index+1)`（1-based 固定）；③ 启动入口 = adapter 统一内部 submit 入口的 `pipelinePlan` 选项（**读法 A**：外部 front 角色显式调用、测试扮演调用方；非 front 工具、5 工具/零 diff 不变）；④ 复用统一 handle 账本（1 个 `task_handle`、绑定 S0 idle/不占槽；query/control 挂接当前活动子执行体 + terminal latch；完成通道走内部 Promise；结果经 D3.3 白名单）；⑤ Brief 编译（goal 上游指针+摘要 token、产物协议模板）+ 完成后 `input_refs` 消费核对；⑥ 预检全在副作用前（类型/scope 越界/run 根/.gitignore）；⑦ 停机谓词 `report.gate === "blocking"`（含 unobserved）；⑧ 内存 plan 按 `(frontSessionId, task_handle)` 隔离、计划丢失报未知不枚举；⑨ 幂等指纹含有序 nodes；重派 = 外部再显式调用同一入口；front 侧计划输入留 Phase B 后；不引入 `converged`。**2026-12-30 用户签批**（审稿：`.rddf/reviews/adr-front-pipeline-orchestration-b2-plan-review.md`） |
| 修订（2026-12-30，B-1 checker 覆盖补齐 + critic SHOULD_FIX 消歧） | ① **B-1 checker 判据全集枚举、单一真源、分档、code 归并、防漂移共享谓词、Brief 兼容前提与生效时点** → 见 **D3 第 6 条**（规范真源 = `ADR-front-engineering-pipeline-handoff` D6–D9 + 本篇 D3.1；父 D9（front 汇报面/信任级）显式排除；实现归后续 change）。② **重派消歧**（D1.6 重派 + 选项表「每次重试直接新建整个 run」）→ 见 D1.6 重派行（同 run `supersedes` 运行时生产者不在 B-2 实现范围，过渡期由新建 run 承载；旧 run 收口前置；授权态改 plan 仍交用户 D7）。③ **`<run-root>` 内非节点目录 scope 禁止**（D1.6 scope 语义；防 `listNodeDirs` 污染 + 共享暂存侧信道；实现归同一后续 change）。④ **`MAX_PIPELINE_NODES = 8`** 定值（D1.6 计划形状）。⑤ 点明 `PipelinePlan` 本体不落盘、幂等指纹走内存幂等存储（D1.6 计划形状/重派）。⑥ **AC/V 追溯**：V 编号与文本不变；D3 第 6 条的 build checker 枚举即 V03/D3.1「pipeline D6–D9 判据全集」机判落点（父 D9 除外）；补齐实现 + scope 禁令的新 AC 与实施归**同一后续 change**（planner 立项时写 AC 并回填 `AC 映射` 行）。inline 修订以本行签批为生效时点；审稿：`.rddf/reviews/adr-front-pipeline-orchestration-shouldfix-review.md`（oracle→critic）；**2026-12-30 用户签批** |
| 审稿报告 | `.rddf/reviews/adr-front-pipeline-orchestration-review.md`（原签批）；修订审稿：`.rddf/reviews/front-pipeline-orchestration-arch-review.md`；B-2 计划真源补审稿：`.rddf/reviews/adr-front-pipeline-orchestration-b2-plan-review.md`；C 修订（B-1 覆盖补齐 + SHOULD_FIX 消歧）审稿：`.rddf/reviews/adr-front-pipeline-orchestration-shouldfix-review.md` |
| 依据 | `.rddf/reviews/adr-front-engineering-pipeline-handoff-review-v2.md` §4–§5；`.rddf/reviews/front-switch-readiness.md` §8（2026-12-28 用户裁定：`pipeline_check` N/A / **不含 `pipeline_check` 标识** / 不实现 `pipeline_check` 工具 /「第 6 工具冲突**另裁**」）；2026-12-29 oracle 架构咨询（`ses_d3deb8d56ffe9FmXhEeL2Di0kL`）与修订审稿（见审稿报告） |
| 范围 | **build 内部**的管线运行时编排契约：`run_id`/run 根/节点目录/checker 执行面（join 预检 + run 审计）/`supersedes` 代际/红灯机械阻断/只读 run 投影。**front 不持编排**——不设 `pipeline_check` 工具、不新增 permission action、`prompts/front.md` 零 diff；front 消费的用户级面在 Phase A 现状 = 异步 `sessions` 的 `{task_handle, state, observed_at, 用户级摘要}` 与同步 `delegate` 旧 outcome（**D2 字段消费在 Phase B（同步 `delegate` 切 D2 信封）之后才成立**）。不重开交接契约、单槽、工具面语义；不新增持久 run 状态机 |
| 修订（2026-12-29，用户裁决 B′） | **编排下沉 build 内部、不设 front `pipeline_check` 工具**（闭合 `ADR-build-side-orchestration` D10 / `front-switch-readiness.md` §8.5 的「第 6 工具冲突另裁」）。① 撤原 D3.2 front 第 6 工具 / 权限 / 能力投影（`plugins/delegate.ts` 仍 5 工具、`opencode.jsonc` 零改、`prompts/front.md` 零 diff、front 依赖面棘轮：`pipeline_check`/`run_id`/`supersedes` 基线为 0 且总棘轮只减不增）；② 规则内核保留、主语改 **build 内部 runner**；**执行通道 = 同步 `delegate` 内核**（对齐 pipeline D2.4），runner 以内部 `Brief` 调用，`scope` 写入 `Brief.scope`；③ D3 载体 = build 内部共享 checker core（TS 模块 + build 侧 CLI），ledger 缺失/不可读双轴定型 `unobserved` + gate 恒 `blocking`；定「内部 finding → 用户级映射白名单」（禁止内部 `code`/`detail` 原文进对外文本）；④ D4 术语收敛（禁止同父分叉 / 每条链末端唯一 / run 可多链头）；`stale` 经 `supersedes` 关系表判定；⑤ D5 重写：**未授权态只机械阻断并如实汇报**、授权态重试仍 **front 显式发起**（不改授权 ADR）、`needs_user_decision` 定 **选项甲**（结束本轮窗口 + `open_questions[]`，用户下一条消息触发新 `submit`/新 generation、新 `task_handle`）；⑥ D6 只经 adapter 映射既有 D3/D2 字段（不改 `sessions` 形状）；⑦ V01–V10 重写（V09 整条反转为零权限/工具面回归 + 映射入口字符串值注入负向）；⑧ **不触发 strangler 切换** + **实施冻结硬门**（见 D7）；⑨ 原「front 生成 `run_id` / 第 6 工具 `pipeline_check`」字面作废。**边界 ADR、2026-12-28 其余裁定、D12 五工具闭集、Phase B 门槛、棘轮基线均不变** |
| 签批依赖 | V04/V05/V10 的新增前提 = `ADR-front-engineering-pipeline-handoff` 修订案（D6–D9）与 `ADR-front-delegated-decision-authority` 先经签批并落实 —— 两者已于 2026-12-29 验收归档（`2bd44d8`..`52f140c`）⇒ 前提已满足。**front 旧消费面退役与 D10 切换宣称仍留到 Phase B 后**（`ADR-build-side-orchestration` D9/D10/D12 门槛不变） |

## 背景与问题

`ADR-front-engineering-pipeline-handoff` 只定义「产物交接 + 事后检查」的静态契约。试验里 run 根准备与 checker 执行交给了「人 / 会话，**不是 front**」，且 front 被明确禁止跑扫描脚本（`prompts/front.md` §4.1：`bash`/`skill` 被 deny）。要支持「无人值守推进管线」，必须裁决 6 个运行时缺口：

1. `run_id` 谁生成、run 根怎么定、**跨 runner 唯一性**与身份一致性；
2. 节点目录谁创建（front `edit: deny`；`scope` 只生成 edit 规则，**不负责 mkdir**）；
3. **join 前的预检**与**全 run 审计**由谁执行、输入/阻断域各是什么（现有 checker 只在遍历下游 `input_refs` 时查上游可消费性 ⇒ 下游未创建时上游失败不会阻断）；
4. 红灯如何阻止下一次派发；
5. 重试的**代际代数**（旧产物保留却不能被全量 checker 永久判红）与「当前代际」识别；
6. run 维度只读观测面（不新增持久状态机）。

**不重开既有结论**：不改交接判据（pipeline D1–D9 为准）、不改 multi-backend 工具面/单槽、不改停机/释放判据。不引入 plan 侧 `graph.json` / `attempt[]` / `converged`。

**归属与执行基座前提（2026-12-29 修订）**：`ADR-front-user-interface-boundary`（Accepted 2026-12-23）D1/D6/V09 已把「build 内部编排（`pipeline_check` / `run_id` / `supersedes` / run 投影）」定为**下沉 build 内部**；`ADR-build-side-orchestration`（Accepted 2026-12-24，12-28 修订）D2 同向、D12 钉死五工具闭集；2026-12-28 用户裁定把 `pipeline_check` 在 AC-1 判 N/A、真源改为「内部判定结果的用户级协议投影（**不含 `pipeline_check` 标识**）」并「**不实现 `pipeline_check` 工具**」。因此本篇运行时的**执行主体是 build 内部（adapter 内 runner / checker core）**，front 只消费既有 D3/D2 的用户级投影。
**执行通道 = 同步 `delegate` 内核**：pipeline D2.4 已裁「本篇管线契约按同步 `delegate` 路径定义；经异步 `dispatch` 派发的节点其 ledger 为 `event:"dispatched"` 动作行（无 `dispatch_id`/`settled`）⇒ 在 `--ledger` 严格模式下按关联判据恒阻断；**支持异步管线节点明确不在该篇范围，需另立裁决**」。本篇**遵从该裁定**——节点派发走同步 `delegate` 内核（其 ledger 行含 `dispatch_id`/`settled`/`outcome`/`dispatched_at`/`completed_at`）；本篇**不**顺带支持异步 `dispatch` 管线节点，也不改 pipeline D2.4。

## 决策

**主决策**：为 **build 内部**管线定义运行时编排契约——由 **build 内部 runner**（宿主见 D1.5）生成 `run_id`，逐节点**经同步 `delegate` 内核**派发（内部 `Brief`，`scope` 写入 `Brief.scope`）；产物落约定 run 根（每节点后端经 `scope` 写产物时隐式建目录）；由 **build 内部共享 checker core**（TS 模块 + build 侧 CLI；含 **join 预检**与 **run 审计**两个判定面）在 join 前判定；重试用新 `node_id` + `supersedes` 表达生产代际（旧代际仅审计投影）；run 视图「现存产物 + ledger」只读派生，不新增持久 run 状态机。**front 不持编排**：不设 `pipeline_check` 工具、不新增 permission action、不在 `prompts/front.md` 写 build 内部标识；front 只经既有 5 个 delegate 工具消费其**现状**可见的用户级面（**Phase A 门禁结论的合法载体 = 同步 `delegate` 旧 `outcome`** + 其既有可见文本字段；异步 `sessions` 的 `state`/`summary` 按现行 `prompts/front.md` §3.3 不是交付结论、不作为门禁结论载体；**D2 信封字段在 Phase B 后才可消费**）。

### D1 run 身份、目录与 runner 宿主

1. **`run_id`**：由 **build 内部 runner** 生成的 slug，字符集限 `^[a-z0-9][a-z0-9._-]{0,63}$`（与 node_id 同族）；启动时 run 根已存在 ⇒ **拒绝复用**；采用足够随机后缀。**如实声明**：无持久预留时不提供跨 runner / 跨会话的原子唯一保证。
2. **run 根**：`<workRoot>/.rddf/pipeline-runs/<run_id>/`（运行态）。目标 `workRoot` 仓的 `.gitignore` 规则须在启动前**核验**；**核验未命中 ignore 规则 ⇒ 拒绝在该根启动**（或显式降级并告知，不得默认声称已 ignored）；**不由 front 写**。需版本化交付的：由 runner 在**内部 `Brief`** 层指定 `workRoot` 内显式根（如 `pipeline/<run_id>/`，写进节点 `Brief.scope`/`base` 层）并同步给 checker core；版本化根只表示「可被追踪」，**不表示自动 commit**。本篇 **run 根 = pipeline 契约的 trial 根的实例化**。
3. **一致性**：run 根 basename、各节点 `RESULT`/`manifest` 的 `run_id` 三者必须一致（checker 校验）。节点目录 = `<run-root>/<node_id>/`，目录名 = `node_id`。
4. 改 plan 若意味**放弃已有节点** ⇒ 终止旧 run、**新建 run**（不继续同 run 假装旧红节点消失；本 ADR 不引入 `cancelled` 状态）。
5. **runner 宿主、`task_handle` 基数与绑定模型**（B-2 须按此实现与验收）：
   - **宿主机位**：runner 属于 **build adapter 内部组件**（非 front 工具面、非用户可见 session）；不阻塞 D3 `submit` 的立即返回（`submit` 接受后立即返 `accepted + task_handle`，runner 在 adapter 的后台执行中推进节点）。
   - **`task_handle` 基数 = 1 / 绑定**：一次用户级 `submit` ⇒ 一个 `task_handle`，绑定**外层协调实体** `(session_id=S0, dispatch_id=D0, task generation=G0)`（合 `ADR-build-side-orchestration` D3）；**一次 `submit` 只产生一代 `G0`，内部节点重试/升代不改变 front 的 generation 与 `task_handle`**；内部子节点各自的 `session_id`/`dispatch_id` 只由 adapter 持有，不暴露给 front。
   - **`S0` 不占 workRoot 写槽**：`S0` 是只登记的协调实体（idle 态、不写 `workRoot`）；**内部子节点**逐节点串行派发、每次**各取并释放一次单槽**（并发度 = 1，串行）—— 从而不与外层协调实体自撞槽位。⚠ B-2 接线前须以实测确认 `slotBusyHolders` 对协调实体的判定成立；不成立 ⇒ 回 oracle 另裁，不得静默按此实施。
   - **状态聚合**：`sessions(handle)` 的状态取自外层协调状态（`accepted`/`running`/`terminal`/`unknown`）+ adapter 内部「当前执行阶段」聚合（`running` 期间为 `running`；不暴露节点标识/节点数/节点名）；内部子节点的 `RESULT`/`manifest` 不进 `sessions` 返回。
   - **控制路由**：`suspend(handle)` / `cancel(handle)` 由 adapter 解析到**当前活动子执行体**（无活动子执行体 = 节点间隙 ⇒ 置外层任务 `terminal`、停止后续节点派发）并按其结果投影 D3 控制结果枚举；**不得**只停一个不干活的 `S0` 而放任子节点继续写。
   - **红灯时**：runner 检出 current blocking / `stale` ⇒ **停止派发下游节点**、结束本轮执行窗口（D5.2 选项甲）；**任何重派 = front 显式发起**（新一次用户级 `submit` ⇒ 新 `task_handle` / 新 generation）。runner **不做**内部自动重试/级联重派（与 D5.2、`ADR-front-delegated-decision-authority` D6 一致）。
6. **管线计划（`PipelinePlan`）真源与表示（2026-12-30 补，B-2；按 oracle 首轮处置）**：
   - **计划形状**：`nodes: Array<{ task: string; goal: string; acceptance: string; scope?: string[]; slug?: string }>`（有序）。`task`/`goal`/`acceptance` trim 后非空；`scope` 若给须为非空 `string[]`；`slug` 若给只作展示标签（须过 `isValidNodeId` 字符集，**不作 `node_id`**）。`nodes.length` 有明确上限常量 **`MAX_PIPELINE_NODES = 8`**（超限 ⇒ 启动前 fail-closed；调整须同批改本 ADR）。输入若夹带 `node_id` 键 ⇒ 拒绝（`node_id` 是 runner 派生输出，不是输入）。`PipelinePlan` **本体不落盘**（内存）；幂等指纹含有序 `nodes` 走既有**内存**幂等存储。（C 修订，2026-12-30 已签批）
   - **`node_id` 算法（唯一）**：`node_id = "n" + (index + 1)`（1-based，固定）；由它在构造上保证合法与唯一（不再有 slug 优先/回退分支）。
   - **来源与入口（读法 A）**：计划 = **adapter 内部纯数据**（**不进 front 工具 schema / `UserSubmitInput` / `dispatchD3ToolDefinition` JSON schema / `sessions` / 不落盘**）。**来源 = 外部 front 角色显式调用 adapter 统一内部 submit 入口时传入**（如 `submitPipeline(ctx, userInput, opts)` 薄封装，其 `opts` 带 `pipelinePlan`，内部转发**同一个统一 submit core**；或等价内部 options 字段）。runner **不从 `task` 文本猜节点、不自行生成 plan**；**不带 `pipelinePlan` 的既有 submit 行为完全不变**（不触发 strangler 切换）。front 对已注册 5 工具 schema 零改；**front 侧计划输入留 Phase B 后**。
   - **重派**：由外部 front 角色**再次显式调用同一内部 submit 入口**并给出本次 `PipelinePlan`（同内容可重试；改 plan 传新内容），runner 自身从不调用 submit ⇒ 每次新 `task_handle` / 新 generation / 新 run。带 `pipelinePlan` 的提交，其幂等指纹须包含**规范化后的有序 `nodes`**（走既有内存幂等存储）：同 key 同指纹按既有幂等语义重放原结果；异 plan 同 `idempotency_key` 按既有 submit core 返回 `idempotency_key_conflict` 拒绝（不误命旧 handle）。**要求每次产生新 handle 的显式重派，必须使用新的 `idempotency_key` 或不传该键。** ⚠ 消歧（C 修订，2026-12-30 已签批）：同 run 的 `supersedes` 契约由 D4 不变定义；其**运行时生产者**（runner 分配新 `node_id` 并写 `supersedes`）**不在 B-2 实现范围**，留后续 change。B-2 过渡期内，D1.5「内部节点重试/升代」与 D5.3「重派」在显式 submit 入口侧暂由**新建 run** 承载（含同内容重试）；待生产者落地后恢复目标态分工（同 run 重派走 `supersedes`、改 plan/放弃走新 run）。**旧 run 收口前置**：外部再调 submit 建新 run 须在同 `frontSessionId` 旧 pipeline 已终态/已取消收口后进行；旧 pipeline 仍在飞时新提交须 `rejected`（或先取消旧 handle 收口后再提交），不得并行跑两个 pipeline runtime 争单槽（实现归后续 change）。**授权态下「改 plan」决策本身仍按 `ADR-front-delegated-decision-authority` D7 交用户裁决**，不属 front 可自主重派权限。
   - **统一 handle 账本挂接**：内部入口复用 `buildTaskTracker` 与 task-handle 持久化（handle 的 `frontSessionId` 归属保持真实 front 会话；持久化 binding 指向协调实体 `S0`）；`S0` 为 `idle` 登记、不占槽（D1.5 硬门已实测）。内部子节点 pair 的 `front_session_id` 指向 `S0`（调用同步 `delegate` 内核时 `toolContext.sessionID = S0`）。
     - **查询**：`queryBuildTasks`/`summarizeGeneration` 对 pipeline handle 在 terminal latch 之外聚合 runner 当前阶段（有活动节点 ⇒ `running`；节点间隙按 D1.5）；正常完成 / 红灯停止 / 取消必须置内存与持久化 terminal latch（避免 `S0 idle` 恒映射成 `accepted`）。
     - **控制**：对 pipeline handle，`controlBuildTask` 须解析 runner 登记的**当前活动子 session**（而非无条件用持久化 `b.sessionId`=`S0`）；节点间隙的 `cancel`/`suspend` 先置「停止后续派发」标志，再按 D1.5 收尾。**不得**只停 idle `S0` 而放任子节点继续写。
     - **返回与完成通道**：内部入口立即返回可序列化的 D3 submit 结果 `{result:"accepted", task_handle}`（预检拒绝 ⇒ `rejected`、无 handle）；另提供**不进 JSON / 不进 `sessions`** 的内部完成 Promise（或 `waitPipelineCompletion(handle)`）供 adapter 桥接层与 B-2 E2E 取载体 B 结果。
     - **结果映射白名单**：非完成结果经既有 `mapVerdictToUser` + `userTextForFinding` 白名单产出；**全计划成功**口径 = 末次 run 审计 `gate === "clear"` 后透传已由 ledger 核验为 `succeeded` 的最终节点 legacy `outcome`（文案走白名单）；不改 D3.3 表格、不把 `verification` 升为 `verified`。⚠ 生效前提（C 修订，2026-12-30 已签批）：`audit.gate === "clear"` 作为全计划成功口径的前提是 checker core 已覆盖 D3 第 6 条全集；后续补齐 change 须同批落地 checker 全集与 runner 成功门禁切换。在此之前，本子条新增阻断口径为**待实施契约**，现行 B-2 内部入口仅限内部/测试验证，**禁止据其 `succeeded` / `gate === "clear"` 宣称 V03/V04 或 D6–D9 达标**。
   - **Brief 编译与消费核对**：`node.goal` 是**基础目标**，不等于最终 `Brief.goal`。runner 派发每个节点前构造最终内部 `Brief`：`goal` = 基础 goal + 确定性拼接的交接块（每个上游的 **run-root 相对** manifest 指针 `<up_node_id>/manifest.md` + 各自唯一 `result_sha256=<64hex>` token；不得混入其它 `*manifest.md` 串）；`front_decision_id` 仅在 front 显式传入时写入（runner 不自造、不计数预算）。`task`/`acceptance`/`constraints` 追加固定管线产物协议模板（九节 `RESULT.md`、`manifest.md` 镜像字段含 `dispatch_id`/`version`/`result_path`/`result_sha256`/`decision_ids`、`input_refs` 四段行（首节点 `- (none)`）、§4 精确 `- <判据> :: PASS|FAIL :: <证据>`、§9 上游决策回指、非首节点 `brief-received.md`、禁搬上游正文；模板须与 `brief-received.md` 精确对齐可机判格式，避免把本节点 `manifest.md` 原文写进简报触发指针失配）。每节点同步 `delegate` 返回后、派下一节点前：除 `checkJoin` 外须核对「刚完成节点 `RESULT.md` 实际 `input_refs` 上游集合 == 本节点声明前序上游集合」（首节点为空集），不符 ⇒ current blocking 停下游。**Brief 兼容前提（C 修订，2026-12-30 已签批，实施前置）**：在后续 change 补齐 D3 第 6 条判据前须同批闭合——(a) 规定 `brief-received.md` 可机判格式（固定「交接指针块」供指针集合判据扫描，或调整协议模板措辞使其不产生裸 `manifest.md` / `/manifest.md` 匹配 ⇒ `input_ref_pointer_mismatch` 输入域不含协议说明段）；(b) 明确 `maxBriefBytes` 取值及与双份 `PIPELINE_NODE_PROTOCOL`（约 1360B）+ `task`/`goal`/`acceptance` 的预算相容关系。
   - **编译上下文继承**：`project_dir`/`workRoot`/`stateRoot` 来自外层校验后的 submit 上下文；子节点 `grants` 只能来自外层 `userInput.grants`（plan 不得造 grants）；`role_class` 默认/仅 `builder`（其它类须另行明文白名单）；子节点每次新建干净 session（不传 `resume_session`）；`remove` 不继承外层（默认 false）。
   - **`scope` 语义与越界**：`scope` = 该节点**额外实现产物可写路径**；最终 `Brief.scope = buildNodeScope(runRoot, nodeId, extraScope)`。任一成立即拒（启动前）：`normalizeScopePath(workRoot, s) === null`（工程外）；归一化为 `"."`/`""`（全工程根）；归一化并经 realish/symlink 解析后 `scope` 项**不得等于 `<run-root>` 或为其祖先**，且**不得与任何其它节点目录 `<run-root>/<m>`（`m` ≠ 当前 `nodeId`）存在相等、祖先或后代重叠**（含指向其目录内部的 `RESULT.md`、`manifest.md` 等具体文件或子路径）；**`scope` 项若等于 `<run-root>` 或位于 `<run-root>/` 下，必须等于 `<run-root>/<nodeId>` 或位于 `<run-root>/<nodeId>/` 内**（`<run-root>` 内任何非本节点目录路径，如 `<run-root>/shared/` 一类共享目录，**一律拒绝**——C 修订，2026-12-30 已签批：保持 run 根仅含 `<node_id>` 节点目录的命名空间（防 checker `listNodeDirs` 将非节点目录当节点污染审计与代际 `tips`），并杜绝绕开 `input_refs`/`result_sha256` 的 run 内共享暂存侧信道；项目实现产物共享走 `workRoot` 内非 run 根路径，不受本禁令影响）；**非 edit 通道若在运行期于 run 根产生未声明子目录，checker 在 run 审计判非节点目录 blocking（code 由后续 core 定义），不静默当普通节点漏检**；symlink 解析后逃逸 `workRoot`；不满足目标 `role_class` 相容性；超出外层用户已授权 scope。（注：`Brief.scope` 必含本节点目录；本节点目录内部路径不属越界。）**该 scope 禁令实现归后续 change（与 D3 第 6 条同一 change）**。
   - **预检时序**：计划非空 / 字段类型与长度 / `node_id` / `scope` / run 根 fresh + allowed roots + realpath + `.gitignore` 核验**全部通过后**才允许持久化 handle、`registerSession`、占槽或创建 run 根；预检拒绝 ⇒ `rejected` 且无 handle、无 pair 残留、无 run 根。
   - **串行与停机谓词**：串行顺序 = 数组顺序；每节点 join 预检的拟消费上游集 = 计划中**先于它的节点**（前序）。runner 调用形如 `checkJoin(runRoot, upstreamIds, { ledger: readLedgerForStateRoot(stateRoot) })`。**停止条件统一为 `report.gate === "blocking"`**（等价 `blocking > 0 || unobserved > 0`；不得只写「current blocking」而漏 `unobserved`）。区分：启动静态预检拒绝（无 handle / 无 run 根）vs 运行中 join 红灯/未观测（停派下游、保留已产生产物、结束外层窗口并按 D3.3 白名单产出非完成结果）。
   - **计划生命周期与投影**：内存计划按 `(frontSessionId, task_handle)` 索引隔离；跨 `frontSessionId` 查询/控制/新发起不续跑。**计划在世**（同属主会话且内存仍有 plan）⇒ 内部 run 视图 = `plan.nodes` 派生 `node_id` 减去 `projectRun` 已观测集合 ⇒ 已知未创建节点标 `unobserved`（**仅内部视图**；对外 `sessions`/可见文本绝不含节点标识）。**计划丢失 / 换会话** ⇒ 按 D6.3 报「计划剩余项未知」（不枚举伪造未创建节点 ID）；回退只读 `projectRun`（`planKnown:false / converged:false / autonomous:"stopped"`，永不据此续跑）。进程重启 / 内存丢失后的保守收口：不再派发新节点；能从 pair/ledger 核实活动子节点时控制路由仍指向活动子节点；活性不可判时对外报 `unknown`（非假 `terminal`/假成功），不得只 cancel idle `S0` 即宣称已停。终态/取消后清理内存条目（或有限保留期）。可机判触发边界 = 跨 `frontSessionId` 的查询/控制/新发起不续跑 + `cancel`/`suspend` / 进程生命周期；不承诺「用户打开另一 front 会话即立刻停后台」这类不可观测事件。
   - **不引入 `converged`**（D6.2 不变）；**AC 追溯**：本 ADR D1.6 既有计划负向与 `MAX_PIPELINE_NODES = 8`（第 8 过 / 第 9 拒）断言过渡期仍按 D1.6 由 B-2 Task 7 测试承载、追溯挂 **AC-09 / AC-14**；**C 修订新增的 checker 全集补齐与 D1.6 scope 禁令**的实施批次与新增 AC 行统一归入**同一个后续 change**（planner 在该 change 的 proposal 写自己的 AC 编号并挂 V03/V04/V05，不回改已归档 proposal；立项时回填本 ADR `AC 映射` 行）；**AC-10 仍仅指 B-1 纯投影**，不把 adapter 内存计划测试塞进 AC-10。
   - **已知差距登记（另案，不改 V 文本）**：B-1 checker 当前未覆盖完整 pipeline D6–D9 判定集 ⇒ B-2 不得以现有 `checkJoin().gate === "clear"` 声称「上游满足 D6–D9 全集」；**补齐另案**——判据全集枚举、单一真源、分档、code 归并、防漂移与生效时点见 **D3 第 6 条**（C 修订，2026-12-30 已签批）；实现归后续 change（planner 立项、builder 实施）。

### D2 节点目录创建（front 不写文件；`scope` 写入节点内部 `Brief.scope`）

1. front **不写任何文件、不创建 run 根、不创建节点目录**（`prompts/front.md` 零 diff）。
2. **每个节点**的内部 `Brief.scope` 必须包含 `<run-root>/<node_id>/`（及该节点实现产物路径）——由 **runner 直接写进该节点 `Brief.scope`**（不用 `CompileOverrides`：它属异步编译通道、无 run 根字段）；目录由该节点后端在写产物时隐式创建（`scope` 只是 edit allow 规则，**不负责 mkdir**；须从**多级父目录均不存在**起实测）。
3. checker core 对不存在的 run 根返回「未观测」，**不自动创建**。

### D3 checker 执行面：build 内部共享 checker core（TS 模块 + build 侧 CLI）

1. **两个判定面**（同一 checker core，**内部 TS 调用与 CLI 共用**，防判据漂移；等价性测试；**归属 B-1**）：
   - **join 预检**（输入：拟消费的上游节点集合）：在下游尚不存在时也逐节点检查 `RESULT`、**必需 `manifest`**、结构 / §4、ledger 关联（`dispatch_id` 精确匹配；同步 `delegate` 路径的 `settled/outcome`）、`HANDOFF`、`blocked_reason`、`out_of_scope_files` 及 pipeline D6–D9 判据全集；任一项 blocking ⇒ 不得派发下游。**不得**用「全 run 任一历史 blocking」直接当 join 结果。
   - **run 审计**：继续全量检查下游指针、简报、顺序、图判据。
   - 输入/输出分级（`current blocking` / `audit` / `unobserved` / `info`）是**内部接口**，不是 front 可见 schema。
2. **不注册任何 front 工具**：**不增设** `pipeline_check` 工具 / 不新增 permission action / 不改 `plugins/delegate.ts` 注册面（仍 5 工具）/ 不改 `opencode.jsonc` / 不在 `prompts/front.md` 与 `docs/front-user-interface-contract.md` 写 build 内部标识（`ADR-front-user-interface-boundary` D1/D6/V09、`ADR-build-side-orchestration` D2/D12/V20、2026-12-28 裁定）。内部模块 / 子命令可用 `pipeline-check` 命名（建议 CLI kebab 形式），**front 侧零 diff**。
3. **内部 finding → 用户级映射白名单（防泄漏硬要求；映射函数落 `lib/`（随 checker core 的投影件，**B-1 可单测**），adapter 只调用它、不另写一份）**：对 checker finding **只做白名单枚举 → 固定用户级文案映射**；**禁止**把内部 `code` / `detail` 原文拼进任何对外文本（现有 checker 报错码本身含禁用子串，如 `run_id_missing_or_mismatch`、`supersedes_cycle`；现有 `tests/front-d3-tool-surface.test.ts` 的 `INTERNAL_LEAK` 与 `tests/build-orchestration-adapter-api.test.ts` 的 `NOT_INTERNAL` 是**测试局部正则**，且既有注入用例只注入**多余键** ⇒ `summary`/`message` 字符串值仍可原样透传 ⇒ 光靠既有哨兵不足以证明不泄漏）。**内部 → 用户级状态映射（按载体分列，每格单一合法枚举值）**：

   | 内部判定 | 载体 A：D3 `state`（异步 `sessions`，取值 `accepted`/`running`/`suspended`/`terminal`/`unknown`） | 载体 B：Phase A 同步 `delegate` 旧 `outcome`（取值 `succeeded`/`unverified`/`failed`/`unknown`/`busy`/`interrupted`） | 载体 C：D2 `user_outcome`（**Phase B 起**；取值 `completed`/`partial`/`needs_user_decision`/`failed`） |
   |---|---|---|---|
   | `current blocking`（有已完成节点被后续阻断） | `terminal` | `failed` | `partial` |
   | `current blocking`（无任何可消费产物） | `terminal` | `failed` | `failed` |
   | `unobserved`（无法判定 / 读失败 / 缺失） | `unknown` | `unknown` | `verification=unknown` + `terminal=false`（不得报成功） |
   | `audit`（旧代际 finding） | 不变（不改变任何载体结论；仅内部审计可见） | 不变 | 不变 |
   | `info` | 不变 | 不变 | 不变 |

   - **`verification` 不得无条件写 `verified`**：按 `ADR-build-side-orchestration` D6/D13.2 的 `provenance` 规则，**宿主证据提供方（D13.2）落地前 adapter 侧不得把结果升为 `verified`**，只可按既有规则给 `unverified` / `unknown`（`backend_self_report` 降级）；D2 的 `verification=verified` 只在宿主证据提供方落地后适用。（本表格 C/D2 列亦只列 `user_outcome` 与 `terminal`/`verification` 的约束，不预设 `verified`。）
   - **Phase A 门禁结论的合法载体 = 载体 B（同步 `delegate` 旧 `outcome`）+ 其既有可见文本字段**。**异步 `sessions.summary` 不是交付结论**——`prompts/front.md` §3.3（零 diff）已明写「`summary` 是目标摘要，不是后端汇报文本」、并规定异步 `state`/`summary` 不能当交付结论、要交付结论须走同步面 ⇒ **不得**假定 front 会把 `sessions.summary` 当门禁结论解读；异步 `sessions` 面承载门禁投影留到与契约相容的阶段（Phase B 或另案，且须同批改 prompt 才可改解读）。故本 ADR 的**用户级闭环（D5.2 选项甲）在 Phase A 只经同步 `delegate` 路径成立**。
   - 对外可见字符串/键名（D2 字段、D3 入出参、`summary`/`message`/`reason` 文本、旧 `outcome` 旁的可见文本）**不得**出现 `pipeline_check`、`run_id`、`node_id`、`supersedes` 子串（V09 用**真实映射入口上的字符串值注入负向用例**证，不靠键集断言）。

4. **路径安全与 fail-closed**：**ledger 由 `stateRoot` 推导为唯一 `.rddf/state/ledger.jsonl`，不接受调用方任意 `--ledger` 路径**；**`stateRoot` 按 canonical 归一（与 `lib/delegate-core.ts` 的 `canonicalRoot` 同构：`superproject 非空 ? superproject : dirname(git rev-parse --git-common-dir)`；`workRoot` = `git rev-parse --show-toplevel`）** —— worktree 场景 ledger 在**主仓** `stateRoot`，**不得**把 `workRoot` 当 `stateRoot`（否则恒 `unobserved`）。run 根只允许默认根或 `workRoot` 内显式根，canonical/realpath 后不得逃逸（覆盖绝对路径、`..`、symlink、文件冒充目录）。**ledger 缺失 / 不可读 ⇒ 双轴定型**：投影报 **`unobserved`**、**gate 恒 `blocking`**（fail-closed，不得以 info 放行）。只读、不投递 prompt、不写文件。
5. 备选（否决）：**方案 A**（外部执行者 + 事后检查）= 过渡/降级执行形态，不得宣称自主 gate；**方案 C**（给 front 放开固定 bun 命令）= 安全审计面最差，否决；**原「front 第 6 工具 `pipeline_check`」= 否决**（见 D7 与修订行）。


6. **B-1 checker 判据全集枚举、单一真源与 C 修订（2026-12-30；C 修订，2026-12-30 已签批）**：
   - **规范真源**：`ADR-front-engineering-pipeline-handoff` D6–D9 及本篇 D3.1 明列条款为规范真源；`scripts/pipeline-handoff-check.ts` 是共享解析与判据函数载体（**不得**以 `checkTrial` 单次调用的输出清单替代规范条款）。**父 D9（front 汇报面与信任级，父 V21 deferred→B）不属 Phase A build checker 判据集**，此处显式排除（不改写父 D9）。V03/D3.1 的「pipeline D6–D9 判据全集」在 build checker 侧的可机判枚举即本子条（父 D9 除外）。
   - **分档（四档）**：非旧代际的阻断判据 ⇒ `current blocking`；`checkTrial` 中 `severity:"info"` 的 `handoff_shape_self_reported`、`evidence_self_reported` ⇒ **`info`（不进 blocking）**（`evidence_self_reported` 属时间戳/证据强度注记，非 §9 回指）；旧代际 ⇒ `audit`；ledger **或 RESULT/manifest/brief 读取异常** ⇒ `unobserved`（fail-closed；覆盖 readNode 读取异常路径；`parseLedger` 须在 `parseLedgerStrict` 预检通过后使用）。
   - **判据枚举（按父 ADR 分桶；逐条对应 code）**：
     - 父 D6 可消费终结：`upstream_not_consumable`（涵盖 D6.1 HANDOFF 首行、D6.2 `blocked_reason`、D6.3 `out_of_scope_files`、`settled !== true || outcome !== "succeeded"`）；`result_sections_missing`；`result_acceptance_invalid`（§4 为空/畸形/任一 FAIL 统一归此）；`result_node_id_mismatch`；`manifest_node_id_mismatch`；`manifest_decision_ids_mismatch`（`decision_ids` 镜像）；`input_ref_malformed`；`result_missing`；`manifest_missing`（本篇 D3.1/V05 刻意要求每节点必有 manifest、含链尾，严格于 `checkTrial` 的「被下游引用才需」口径）；`run_id_missing_or_mismatch`（RESULT §1 / manifest / run 根 basename 三者一致，含 D1.3 basename 校验）
     - 父 D7.1：`manifest_result_path_missing`、`manifest_result_path_escape`、`timestamp_invalid`
     - 父 D8：`manifest_result_sha_mismatch`、`goal_digest_malformed`、`goal_digest_mismatch`、`input_content_stale`
     - 交接指针/版本（D1/V03 交接指针项，非 D8）：`input_ref_version_mismatch`、`input_ref_pointer_mismatch`、`input_ref_path_mismatch`
     - 结构/简报/回指：`brief_missing`（非首节点 `brief-received.md` 存在）、`handoff_pointer_missing`、`handoff_content_copied`、`handoff_brief_too_large`；`decision_not_carried`、`carry_unknown_decision`
     - 父 D2.2（ledger 关联）：`ledger_association_missing`、`ledger_association_ambiguous`、`ledger_order_violation`
     - 图/顺序（D3.1/V 既有图与顺序项，不贴 D9 标签）：`upstream_missing`、`dep_cycle`、`order_violation`
     - 空 run：`trial_empty`（零节点已存在 run 根 ⇒ `auditRun`/终态审计判 `unobserved`（对齐 D2.3）；**join 首节点 `upstream=[]` 不因此阻断**（AC-04 空上游集语义））
     - `node_id` 缺失也判不一致（保留 B-1 严格口径，优于 `checkTrial` 的真值判断）
   - **新旧 code 归并/去重表**（唯一内部接口 code；后续实现 change 同步 `INTERNAL_CODES`/`USER_TEXT` 及引用旧码的既有测试）：`node_id_mismatch` → `result_node_id_mismatch` / `manifest_node_id_mismatch`；`result_path_escape` → `manifest_result_path_escape` / `manifest_result_path_missing`；`dispatch_id_unresolved` → `ledger_association_missing` / `ledger_association_ambiguous` / `upstream_not_consumable`；`input_ref_sha_mismatch` → `input_content_stale`；`acceptance_failed` → `result_acceptance_invalid`（§4 FAIL 并入）；`handoff` / `blocked_reason` / `out_of_scope_files` → `upstream_not_consumable`（保留细分 detail）。旧码废止（不再新发）。
   - **防漂移**：把 `checkTrial` 的节点结构/§4/manifest 谓词、ledger 可消费谓词、边交接/回指/三方摘要谓词抽成 `scripts/pipeline-handoff-check.ts` 的**导出纯函数**，`checkTrial` 与 core 两判定面共同调用同一谓词；禁止 core 手抄比较逻辑。复用清单含 `parseResult`/`parseManifest`/`parseLedger`/`splitSections`/`hasHandoffFirstLine` + `isValidTimestamp`/`extractResultShaTokens`/`REQUIRED_SECTIONS`/`DEFAULT_MAX_BRIEF_BYTES`/`SHA256_HEX_RE`。
   - **join 预检求值方向**：对每个拟消费上游 U，检查 U 自身可消费终结，**以及 U 作为消费方对其声明前序上游的交接/回指/版本/三方摘要一致性**；候选下游尚未生成的 `RESULT`/`brief-received.md` 上的判据不在该次 join 预检求值（归该下游完成后下一轮 join 或 `auditRun`）。
   - **等价域**：core `auditRun` vs `checkTrial` 仅在「无 `supersedes`（单代际）、strict ledger 校验通过、同 `maxBriefBytes`、同范围目录树」下对**阻断级 code 集合**做等价测试（`info` 项单列断言）；**等价断言按以下刻意加严/分档差异豁免**：`manifest_missing` 链尾加严项、`node_id` 缺失触发的 `result_node_id_mismatch`/`manifest_node_id_mismatch` 不计入与 `checkTrial` 的差集（或将等价夹具限定为链尾有 manifest 且 `node_id` 非空的树，并对这两类另写 core 单独负向用例）；空 run 时 `trial_empty` 只比对 code 存在性与最终 `gate === "blocking"`，core 内部严重度按本子条记 `unobserved`。join 预检与 `supersedes` 代际部分另写行为负向 AC（选项表已否决与 `checkTrial` 直接等价）。
   - **Brief 兼容前提（实施前置）**：见 D1.6「Brief 编译与消费核对」行的 Brief 兼容前提（`brief-received.md` 可机判格式 + `maxBriefBytes` 预算相容）。
   - **生效时点（闭窗口期假绿）**：`audit.gate === "clear"` 作为全计划成功口径的前提是 checker core 已覆盖本子条全集；**后续补齐 change 须同批落地 checker 全集与 runner 成功门禁切换**。在此之前，本子条新增阻断口径为**待实施契约**，现行 B-2 内部入口仅限内部/测试验证，**禁止据其 `succeeded` / `gate === "clear"` 宣称 V03/V04 或 D6–D9 达标**。
   - **实现归属**：本子条全集补齐、D1.6 `scope` 禁令、D1.6「在飞旧 run 拒新 submit」均归**同一个后续 change**（planner 立项、builder 实施，proposal 写该 change 自己的 AC 编号并挂 V03/V04/V05；不回改已归档 proposal；立项回填本 ADR `AC 映射` 行）。

### D4 重试与生产代际（`supersedes` 代数；主语：build 内部 runner）

1. **字段位置与形状**：新节点 `RESULT §1` 与 `manifest` 记 `supersedes: <old_node_id>`；**单父引用**；`old_node_id` 必须存在于同 run；**禁自指、禁环（链自身）、禁同父分叉**（同一 `old_node_id` 至多被一个节点作为 `supersedes` 引用；两节点引用同一旧节点 ⇒ blocking）。（环检查作用于 **`supersedes` 链自身**，与 D4.2 排除的 `input_refs` 依赖图成环判据是两个独立检查）
2. `supersedes` 表达**代际关系**，**不是** `input_refs` 之外的第二类依赖边（不得参与图依赖派生/成环判据）。
3. **当前代际识别与 stale（定义唯一）**：**当前节点 = 未被任何同 run 节点 `supersedes` 的节点**（各重试链的末端 tip）；**每条重试链的链末端（tip）唯一，一个 run 可有多条链 / 多个当前链末端**（≠ 全 run 单当前节点）。**当前节点的 `input_refs` 直接或间接（传递闭包）引用了已被 `supersede` 的节点 ⇒ 该当前节点 `stale` ⇒ join 判 `current blocking`**（**级联重试由 front 显式发起的新执行窗口承载，非 runner 自动级联**（见 D1.5/D5.2）；命中范围只限该链下游，不影响无关分支）。`stale` 必须查 **`supersedes` 关系表**判定（旧代际文件保留不改 ⇒ pipeline D6–D9 的 `result_sha256` 三方比对拿新下游对比未变旧文件永远一致、**查不出已升代**）。**旧代际仅作审计投影**：旧代际 finding 以 **`audit` 级**输出、**不进 gate blocking 集**（否则旧红节点会让 run 永远红）。
4. 重试**不得**复用同一 `node_id`（新 `node_id` 合法且未用）；旧产物**保留**作审计痕迹，不删除；不得同名目录静默覆盖（覆盖 ⇒ 旧 `dispatch_id`/产物丢失）。`node_id` 分配由 build 内部 runner 负责；对 front 的可见面不变（不暴露节点标识：`task_handle` 基数 = 1，见 D1.5）。
5. 简化降级路径：若要放弃/改 plan，可**新建整个 run**（自然隔离旧代际），不必以 `supersedes` 承载放弃语义。

### D5 红灯路由与补救出口（两层；不改授权 ADR）

1. **机械阻断（B-1 能力，checker 侧判定）**：join 预检或 run 审计有 **current blocking**（旧代际 `audit` 级不计）⇒ **不得派发下游**（沿用 pipeline D1 闭环约束 3 / V10）——**在 build adapter / 内部 runner 内强制执行**，不靠 front 自觉。授权态也不得把红判变绿（`ADR-front-delegated-decision-authority` D3 现行）；不得绕过或人工豁免。
2. **补救出口（不改 `ADR-front-delegated-decision-authority`；无 build 内部自主重派）**：
   - **未授权态**：红灯只**机械阻断并如实汇报**（D3.3 映射表），**不**做内部自动重试/跨节点重派。
   - **授权态**：**重试仍由 front 显式发起**（`ADR-front-delegated-decision-authority` D6：front 显式发起、逐次 `front_decision_id`、逐次汇报、受预算约束；插件/内部**不做隐式自动重试**）。build 内部只负责**单次执行内的确定性门禁**；跨节点/跨任务的重派仍是 front 动作（front 按其 D6 计数；**预算归属单一：只计 front 任务级授权重试预算**，build 内部不设第二套重试预算）。若将来要在 build 内部做自主重派 ⇒ 须先**另案修订** `ADR-front-delegated-decision-authority` D1/D2/D6（主体、授权来源、预算），本篇不做。
   - **补救出口 = 选项甲（选定）**：遇不可内部自决的红灯 ⇒ **结束本轮执行窗口（不挂起等答复，不承诺跨轮 `public_correlation_id` 恢复）**；按 D3.3 映射表产出合法**非完成**结果——**Phase A 的合法载体 = 同步 `delegate` 旧 `outcome`**（`failed`，或 `unknown` 视证据；其既有可见文本字段写**用户级问题与选项代价**、不得含内部标识）；**D2 `open_questions[]` / `summary` 等结构化载体属 Phase B 起**（届时 `needs_user_decision` 保持**空数组**；结构化 `needs_user_decision` 交付/决策链 + `docs/front-user-interface-contract.md` 的 task 级 `public_correlation_id` 注册表属 **Phase B 之后另案**，本 ADR 不作当前可验收闭环）。front 问用户后，由用户的**下一条直接消息**触发**新一次 `submit`（新 `task_handle`、新 generation）**继续。
3. **D3.2 授权选路由的边界**：授权态 front 可在既有允许路径内选择「重派 / 改 plan（→ 新 run）/ 停止」，但仍不得把红判变绿、不得改 AC/ADR（`ADR-front-delegated-decision-authority` D3/D7 现行）。

### D6 只读 run 投影（不新增持久状态 / 不扩 `sessions`）

1. run 视图由 checker core 从「现存产物 + ledger」只读派生：节点、边、各节点可消费性、**未观测**项；供 build 侧 checker/CLI 与 adapter 内部判定；**对 front 只经 adapter 映射到既有可见面**——映射表见 D3.3：**Phase A 的门禁结论合法载体 = 同步 `delegate` 旧 `outcome`**（+ 既有可见文本字段）；异步 `sessions` 的 `state` 可反映外层协调状态，但其 `summary` 按现行 `prompts/front.md` §3.3「目标摘要、不是后端汇报文本」**不作交付/门禁结论**；**D2 信封字段在 Phase B 之后才由 front 消费**。
2. **不**新增持久文件；**不**修改 `sessions` 协议形状与字段（节点/边不进 `sessions` 返回）；**不**引入 `converged`（pipeline 无声明完整计划节点集 ⇒ 扫目录答不出「尚未创建的计划节点」；无计划真源时不得报 `converged=true`）。
3. **跨 front / 换会话**：仅有 run 根时，计划剩余项必须报**未知**，并按 `ADR-front-delegated-decision-authority` **停自治**（不得自动续跑）。build/adapter 侧「只报已观测项 + 会话内计划」——front 会话内计划仅过渡期成立（Phase B 后 front 不持计划真源）。
4. 如需按 run 聚合的插件状态：另案（可选 brief/ledger `run_id`/`node_id` 字段 = 对 `ADR-front-knowledge-capability` D5 的增量扩展；**不复用 `goal_key`**）。本篇不做。

### D7 范围、既有 ADR 关系与实施冻结硬门

- **遵从** `ADR-front-user-interface-boundary` D1–D6/V09（front 只持用户级契约、build 编排下沉）与 `ADR-build-side-orchestration` D2/D3/D6/D9/D12（build 内部归属、task generation 绑定、失败语义映射、功能对等清单、五工具闭集）；**不重开** `ADR-front-multi-backend`、不改 `ADR-front-stop-confirmation` / `ADR-front-cancel-release` 职责；不改 pipeline D1–D9 交接判据（本篇以其为 checker 核心；执行通道遵从 pipeline D2.4 = 同步 `delegate`）。
- **不触发 strangler 切换**：C 机制尚未实现 ⇒ 本修订不改变任何现行 front 运行时行为；`ADR-front-engineering-pipeline-handoff` 与 `ADR-front-delegated-decision-authority` 的 front 消费面仍按既有真源运行到 **Phase B** 后由 D10 批逐份修订（`ADR-build-side-orchestration` D9/D10）。
- **原「front 生成 `run_id` / front 持 run 根 / 第 6 工具 `pipeline_check` 仅 front allow」字面作废**。
- **实施冻结硬门（一次性生效）**：现有 `openspec/changes/front-pipeline-orchestration/proposal.md`（已归档 2026-12-30；`openspec/changes/archive/2026-12-30-front-pipeline-orchestration/`） / `tasks.md` / `.rddf/plans/front-pipeline-orchestration.md` / `.rddf/improvements/front-pipeline-orchestration.md` 及 `.rddf/state/.planner-handoff.json` / builder state 中涉及 **front 第 6 工具**的内容自本修订生效起**作废**；**在完成按 B′ 重写（proposal/tasks/plan/improvement/handoff）并重新 P0 批准前，禁止对本 change 进入 builder P1/P2 或执行旧 plan**（旧 plan 会改 `prompts/front.md` / `tests/config-guards.test.ts` ⇒ 撞在册回滚清单 `front-user-interface-boundary.json` / `build-side-orchestration.json` / `front-delegated-decision-authority` 的 `find` 锚点，使 `tests/rollback-manifests.test.ts` 红）。
- **批次边界定义（B-1 / B-2）**：**B-1** = build 内部 checker core（TS 模块）+ 内部→用户级映射函数（落 `lib/`，可单测）+ build 侧 CLI + 单测（`tests/pipeline-orchestration.test.ts`）＋ 回滚清单/registry —— 覆盖 V01/V02/V03/V05/V06（checker 侧 `stale` 判定）/V07/V08/V09/V10 的可机判部分；**B-2** = adapter 内 runner 接线与端到端自动派发（D1.5 宿主与绑定模型、逐节点串行调用同步 `delegate` 内核、D5.2 选项甲出口、红灯后**停止派发**并产出用户级阻断结果）—— 覆盖 **V04**。**任何重派 = front 显式发起**（新一次用户级 `submit` ⇒ 新 `task_handle`/新 generation；授权态逐次 `front_decision_id`/汇报、只计 front 预算），runner **不做**内部自动重试/级联重派。front 旧消费面退役与 D10 批仍留 Phase B 后。

## 选项对比表

| 方案 | 结论 | 理由 |
|---|---|---|
| **build 内部共享 checker core（join 预检 + run 审计两判定面）+ run 根 + `supersedes` 代际 + 同步 `delegate` 执行通道；front 只消费 D3/D2 用户级投影** | 采用（2026-12-29 修订后结论） | 支持自主 gate 的最小安全面：零 front 工具/权限/prompt 增量，不撞边界 ADR 与五工具闭集；join 预检解决「下游未创建时上游失败不阻断」；证据通道用同步 `delegate` 的 `dispatch_id`/`settled` ledger 行 |
| 原方案 B：front 第 6 工具 `pipeline_check`（顶层 deny + 仅 front allow + `front.md` 能力投影） | 否决（2026-12-29 修订） | 与边界 ADR D1/D6/V09、BSO D2/D12/V20、2026-12-28 裁定「不含 `pipeline_check` 标识 / 不实现 `pipeline_check` 工具」正面冲突；Phase A 现行机判（五工具闭集 + `pipeline_check`/`run_id`/`supersedes` 棘轮基线 0 且总棘轮只减不增 + `INTERNAL_LEAK`）立即红；且 front「不得承担 join gate/重试/调度」（`prompts/front.md` §八） |
| 异步 `dispatch` 管线节点（`CompileOverrides` 编译通道） | 否决（遵从 pipeline D2.4） | 异步 `dispatch` ledger 为 `event:"dispatched"` 动作行、**无 `dispatch_id`/`settled`** ⇒ `--ledger` 严格模式按关联判据恒阻断；支持异步管线节点须另立裁决 |
| 方案 A：外部执行者 + 事后检查 | 仅降级/过渡形态 | 不能宣称自主机械 gate |
| 方案 C：给 front 放开固定 bun 命令 | 否决 | shell 路径/参数读取/安全审计面最差 |
| 原样复用现有 `checkTrial` 当 join 门 | 否决 | 它是现存图的事后检查器，缺上游预检与代际隔离语义 |
| 每次重试直接新建整个 run | **同 run `supersedes` 正路落地前的降级承载**（B-2 过渡期承载全部显式重派，含同内容重试；目标态仅用于改 plan / 放弃）（见修订行 ②） | 隔离旧红产物但重做未受影响节点、丢同 run 部分重试语义 |
| 扩 `sessions` 为 run 状态机 / 持久 run 元数据 | 否决（登记残余） | 试验 §9 已后置；multi-backend metadata 只是可丢弃索引 |
| 搬 plan 的 `graph.json` / `attempt[]` / `converged` | 否决 | 冲突 pipeline D4/D5；无父写计划图、front 无写权 |
| 重试复用同名目录 / 同 `node_id` | 否决 | 静默覆盖丢 `dispatch_id`/产物，无判据 |
| 把 stop-confirmation 停机判据并入 join | 否决 | 两轴不同（产物可消费 vs 槽位可释放） |
| build 内部自主重派（不修订授权 ADR 直接做） | 否决 | `ADR-front-delegated-decision-authority` D2/D6：授权来源限 front 当前会话用户直接消息、重试须 front 显式发起且预算是 front transcript 纪律（宿主不读取）⇒ build 内部拿不到可校验授权与预算；要做得先另案修订该 ADR |

## 后果 / 代价

**正面**：build 侧可无人值守跑合法 A→B（内部 join gate 自动放行）；红灯能阻断下游；重试代际可隔离旧红；run 视图只读派生；无持久 run 状态机/无第二本账；**front 工具面 / 权限 / prompt / 棘轮零 diff**。

**负面 / 代价**：新增 build 内部 checker core（TS 模块 + CLI + 内部接线 + 测试）；run 根默认 gitignored 需在目标工程**核验**（未命中 ignore 规则 ⇒ 拒绝在该根启动或显式降级并告知）；无 `converged`；`supersedes` 代数引入代际判据复杂度；`needs_user_decision` 选项甲下「问用户 → 用户答复 → 新 `submit`/新 generation」不是跨轮挂起恢复。

**风险**：路径逃逸（allowed roots + realpath 必须钉）；**worktree 下 `stateRoot` 推导**（必须 canonical 归一，否则恒 `unobserved`）；**内部报错码经 `summary`/`message` 透传泄漏**（必须有映射白名单 + 字符串值注入负向测试）；多实例/跨 server 只读本机文件（沿用 stop-confirmation 跨实例假设）；旧 node 产物累积（清理策略待定）；授权态误绕红判据（`ADR-front-delegated-decision-authority` D3 兜底）；**`front` 仍不得宣称无人值守切换达标**（Phase B 门槛不变）。

**回滚口径**：本篇机制落地时按本仓 registry 规则办理 —— 当前条目是 `exempt`（`not-implemented`）；实现落地同批须**离开 `exempt` → `proving`**（补 `manifest_ref`、`watch` 换真实路径）→ 隔离副本 drill PASS 回填 `last_drill` → `active`。**退役**须走**新 rollback 清单的 `retire[]`**（`retire[]` 只接受来源态 `active`/`proving`，且与 `edits` 改 registry 互斥、清单自删）；共享文件接线点（如 adapter 接线）与 `tests/config-guards.test.ts` 的 `EXPECTED` 新增文件闸门登记行须进清单 `edits` 并重跑 drill；**`prompts/front.md` 与五工具面零 diff，无需回退**；run 根残留产物不再被消费、无需迁移清理。

## Verification（可勾选验收判据；2026-12-29 重写）

- [ ] V01 **build 内部 runner** 生成 `run_id`（字符集/碰撞/随机后缀；根已存在拒绝复用）；固定 run 根；run 根 basename、RESULT、manifest 的 `run_id` 三者一致；`.gitignore` 在目标工程**核验**（未命中 ignore 规则 ⇒ 拒绝在该根启动或显式降级并告知，不得默认声称已 ignored）；版本化根不自动 commit（负向）；「无跨 runner 原子唯一保证」声明在案
- [ ] V02 每节点目录由该节点后端经 `scope`（**runner 写入节点内部 `Brief.scope`**，含 `<run-root>/<node_id>/`）隐式创建（多级父目录不存在起实测）；front 不写任何文件 / 不建 run 根 / `prompts/front.md` 零 diff
- [ ] V03 checker core（**B-1**）两判定面：join 预检（下游未创建时上游失败/缺 manifest 也阻断）+ run 审计；只读、不投递 prompt、不写文件；ledger 由 **canonical 归一的 `stateRoot`** 推导（不接受任意路径；**worktree 用例：ledger 在主仓**）；**ledger 缺失/不可读 ⇒ 投影 `unobserved` + gate 恒 `blocking`**；run 根/realpath 不逃逸（`..`、绝对外部路径、symlink、文件冒充目录）；**内部 TS 调用与 CLI 共用同一 core 的等价性测试**；输入/输出分级是内部接口（不进 front schema）；**内部→用户级映射白名单**（禁内部 `code`/`detail` 原文进对外文本）
- [ ] V04（**B-2**）build 侧编排路径在**无人工准备 root / 无人工跑 checker** 下由内部 join gate 自动放行合法 A→B（D1.5：adapter 内 runner 逐节点串行调同步 `delegate` 内核、`task_handle` 基数 = 1、`S0` 不占槽、控制路由到活动子执行体）；**≥2 节点串行 + 中途红灯/控制查询的端到端断言**：同一 handle 查到的状态对应当前真实执行阶段；`cancel(handle)` 作用到活动子执行体（不止停 `S0`）；内部子节点不因外层协调实体自撞槽位被拒；红灯后 runner **停止派发**并按 D3.3 载体 B 产出非完成结果，**重派由 front 显式发起**（新 `submit`）；**不得**宣称 front 已完成无人值守切换（Phase B 门槛不变）
- [ ] V05 上游红灯 ⇒ 下游未派发（含「只有失败 A、无 B」必红、「成功 A 缺 manifest」必红）；join 预检**不得**用「全 run 任一历史 blocking」直接当 join 结果（无关旧红节点不阻断合法上游）
- [ ] V06 `supersedes` 代数（**checker 侧**）：单父/同 run/禁自指/禁环/禁同父分叉；**每条链末端（tip）唯一、run 可多链头**；旧代际仅 `audit` 不进 gate blocking；当前节点 `input_refs` 直接或传递闭包引用已 supersede 节点 ⇒ `stale` ⇒ **current blocking**（查 `supersedes` 关系表判定；不影响无关分支）；覆盖 A1→A2→B、分支重试、悬空引用、代际环；`supersedes` 在 RESULT §1 与 manifest 镜像一致性（缺一/不一致 ⇒ blocking）。
- [ ] V07 run 投影只读派生自现存产物 + ledger；不新增持久文件；**不改 `sessions` 协议形状与字段**（节点/边不进 `sessions` 返回）；对 front 仅经 adapter 映射既有可见面（**Phase A：D3 `state`（非结论）+ 同步 `delegate` 旧 `outcome` 及其可见文本（门禁结论载体）**；Phase B 后才 D2 字段）；无计划真源不得报 `converged=true`；未创建节点报「未观测/未知」；换 front 后计划未知且停自治
- [ ] V08 本 change **不实施**可选 brief/ledger `run_id`/`node_id` 字段（若后续加须显式声明对 `ADR-front-knowledge-capability` D5 的增量、不复用 `goal_key`）；负向：ledger schema 不变、不复用 `goal_key`
- [ ] V09 **零权限/工具面回归**：`opencode.jsonc` 五 delegate 权限（顶层 deny + front/plan 各 allow 五项）不变；`plugins/delegate.ts` 仍注册原 5 个工具工厂；`prompts/front.md` 与 `docs/front-user-interface-contract.md` **零 diff** 且 `scripts/front-contract-check.ts` **0 violations**、`tests/fixtures/front-boundary-allowlist.json` 基线**不增**；**真实映射入口上的字符串值注入负向用例**（向内部 finding 的 `code`/`detail` 注入 `run_id`/`node_id`/`supersedes`/`pipeline_check` 与 `supersedes_cycle`/`run_id_missing_or_mismatch`，断言 D2 全字段与 D3 `message`/`reason`/`summary` 均不匹配 `INTERNAL_LEAK`）；pipeline D1–D9 判据不变；multi-backend / stop-confirmation / cancel-release 职责不变
- [ ] V10 授权态红灯仍阻断（与 `ADR-front-delegated-decision-authority` D3 联动）；**未授权态只机械阻断并如实汇报**；授权态重试仍**由 front 显式发起**且**预算只计 front 任务级授权重试预算**（build 内部不设第二套重试预算、不做隐式自动重试）；`needs_user_decision` 走**选项甲**（本轮结束 + `open_questions[]`，新 `submit`/新 generation；不承诺跨轮挂起恢复）
