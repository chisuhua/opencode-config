# 复审记录（v2）：ADR-front-engineering-pipeline-handoff

> 对象：`docs/adr/ADR-front-engineering-pipeline-handoff.md`（Status: Accepted，2026-12-22 签批）
> 日期：2026-12-22
> 角色：build 主会话（解析落点 general）；初审 → metis（gap 分析）→ oracle（复审 / 修订建议）
> 边界：本次是**已签批 ADR 的复审 + 修订建议**。不改 ADR 决策正文；任何改 Accepted 决策的建议须由 architect 起草修订案/新 ADR + 用户签批 + oracle→critic 双审。
> 前置报告：`.rddf/reviews/adr-front-engineering-pipeline-handoff-review.md`（初稿双审记录，仍有效）

---

## 1. 触发与意图陈述

用户要求：

1. 审查 ADR，并调研是否有更好方案，覆盖四维度：
   - (a) rdd-workflow 不同角色阶段技能之间的交接与反馈机制；
   - (b) plan / plan-worker 的 `graph.json` 思路；
   - (c) 其他 front 相关 ADR；
   - (d) front 面向用户助手的定位。
2. **front 定位澄清（审查输入的前提）**：
   > 用户给出明确授权指令时，front 可全权代理决策、拍板并自主推进后端会话；且对每次决策的内容，要梳理总结汇报给用户。
3. 落成正式审查记录，oracle + metis 复审，给出架构文档修订建议。

**意图陈述**：不推翻 ADR 现有结论（四概念收口 / F1/F2 裁决 / 不重开 multi-backend 仍然成立）；识别「已签批 ADR 与四维度 + front 授权代理定位」的接缝与缺口，形成可立项的修订建议。
**审查域**：其他审查（对象是项目 `docs/adr/**`，非治理面）。

---

## 2. 文档本体审查

- 四要素齐备（元数据 / 决策 + 选项对比表 / 独立「后果 / 代价」/ Verification V01–V15）；oracle→critic 双审已过；D1–D5 边界清楚；F1/F2 裁决有对照表与被否决理由；D4 已澄清 `graph.json` 非「第二真相」。
- 复核结论：D1 四概念、F1（写入侧补字段 + `dispatch_id` 精确关联）、F2（`goal` 只需 manifest 指针）的结论仍成立。
- 本次产出：接缝/缺口清单 + 修订建议，**不改变既有签批结论**。

---

## 3. 四维度审查发现（初审 + metis/oracle 纠偏后定稿）

> 说明：以下为「纠偏后」口径。初审里有三处事实偏差已被 metis/oracle 纠正（见 §3.5），不再沿用原表述。

### 3.1 维度 (a)：rdd-workflow 角色阶段交接与反馈机制 —— 未结合；应收窄为「交回与路由」而非 backward DAG 边

ADR 全文检索 `rdd-workflow`/`feedback`/`planner-handoff`/`arch-handoff`/`HANDOFF`/`converged`/`attempt`/`fence`/`stale_inputs`：**未引用 rdd-workflow 的交接/反馈机制**。

既有机制（仓库事实）：

| 机制 | 落点 |
|---|---|
| 阶段交接凭据文件 | `.rddf/state/.arch-handoff.json`、`.rddf/state/.planner-handoff.json`（skill canonical precondition；`prompts/build.md` 增强层映射） |
| 后端交回（HANDOFF） | 首行 `HANDOFF: <kind>` + 5 项正文 + 结束回合（槽位自动释放）；kind 闭集 **三个**：`needs-revision` / `ac-fail` / `blocked`（真源 `prompts/build.md` HANDOFF 段、`prompts/front.md:144-145`、`ADR-backend-handoff-role-class` V9）；`noted` 属实施发现表的非阻断观察，**不是** HANDOFF 第四类 |
| backward 反馈通道 | `rddf feedback add/list`（single writer，写 `.rddf/improvements/<proposal>.md` 的 `## Feedback` 段；`revision_count` 默认 3 作熔断）；**change/proposal 级**，且本仓未启用完整 rdd 状态机 |
| 跨会话接续 | `handoff_save`/`handoff_resume`，`.rddf/state/handoff/`（schema `handoff-v1`） |

缺口（纠偏后）：

- **A1 交回/路由未纳入可消费性**（真缺口，**最优先**，见 §3.5 oracle 根因 1）：`HANDOFF: <kind>` 节点按既有契约仍可能是 `outcome=succeeded`（`ADR-backend-handoff-role-class` D5：HANDOFF 不触发 `no_work_evidence`，`outcome` 保持 succeeded），但语义是「交回，不是完成」。pipeline 的可消费门（`settled=true ∧ outcome=succeeded`，checker `:727-740`）**不读 `last_assistant_text`** ⇒ 上游要求改计划/改 ADR/等用户决策时下游仍可合法 join（假绿）。
- **A2 反馈不能建反向 DAG 边**：把反馈做成 B→A 的 `input_refs` 依赖会把 A→B 变成环，撞 `dep_cycle`（ADR:38,139；checker `:792-819`）。反馈只能是**带外信号**（HANDOFF / RESULT 开放问题），由 front 路由。
- **A3 不应强依赖 rdd-workflow**：`rddf feedback` 是 change 级、本仓未启用；不能作通用 pipeline 的运行时依赖。可借「交回语义 + kind 三词表」的思路，**复用不新造词表**。
- **A4 重试预算**：无自动重试循环前「缺 revision_count」不是独立缺陷；一旦引入自主重试，须加 run 级次数上限 + 超限 halted。

### 3.2 维度 (b)：plan / plan-worker 的 `graph.json` 思路 —— 载体否决正确；真缺口是「同 version 内容漂移」与「执行代际」

D4（ADR:66-82）载体否决成立（front `edit: deny`、`input_refs` 已是边唯一声明点、无并行/claim/fence 需求）；附注澄清 `graph.json` 非第二真相。**不应整包搬 plan 机制**（`attempt[]`/`duplicate_open_attempt`/`fence`/`cancelled`/`converged`）——与 pipeline D4/D5（不做持久 DAG/run 状态机，ADR:88）冲突；front 无写面、无父写计划图。

纠偏后的真缺口：

| plan 思想 | pipeline 现状（准确口径） | 真实缺口 |
|---|---|---|
| `stale_inputs` / 输入漂移 | **V03 已阻断「版本已升」的漂移**（`input_ref_version_mismatch`，checker `:652-660`）；D3「发布后不可变」只是纪律声明（ADR:60,141） | 真缺口 = **同 version 下修改决策正文/验收/其它已发布内容**（无内容摘要可查） |
| 在飞 / 重复派发 | `dispatch_id` 执行身份；ledger 行无 `node_id`（`lib/delegate-core.ts` 该行只有 `dispatch_id`/`goal`/`scope`…） | 真缺口 = **同一逻辑节点重试后，哪个 `dispatch_id` / 哪份产物是「当前生产代际」**（重复派发会覆盖同目录 RESULT，旧 `dispatch_id` 丢失，无判据） |
| `cancelled` | 无节点取消/作废表达 | 不引入节点持久状态（front 无写权、与 D5 冲突）；中止用「停后续派发 + 按 cancel-release 处理活跃后端」；不伪造 done |
| `converged` | 无聚合收敛信号；`run_id` 纯声明、不承诺 run 级恢复（ADR:127） | 不搬（pipeline 无声明完整计划节点集，扫现存目录答不出「尚未创建的节点」）；只报告「已观测节点检查状态 + 相对当前计划的剩余项」；无计划真源时不得提供 `converged=true` |

### 3.3 维度 (c)：其他 front 相关 ADR —— 只引 3 篇，漏了直接相关的几篇（并纠正引用目标）

已引用：`ADR-front-multi-backend`、`ADR-front-knowledge-capability`、`ADR-backend-handoff-role-class`（D5，ADR:86）。

未提及但直接相关：

| ADR | 关联点 | 准确口径 |
|---|---|---|
| `ADR-front-stop-confirmation` | 停机判据 = `wait` 返回 ∧ 判活为假 ∧（基线在跑）水位线前移 | **不能把停机判据合取进 join**：可消费（产物能否作输入）≠ 停机（能否释放槽位/防双写）；要求每个成功上游先满足停机门会迫使正常可 resume 后端变成 suspend/cancel 的一次性节点。正确补救是内容快照 + 保守可消费排除项；「上游永久不再写」另立生命周期裁决。注：`stillRunning` 只用于投递前 busy 拒绝（`lib/delegate-core.ts:2622-2626`），**未完整覆盖** wait 返回后的后继写入 ⇒ `settled` 不证明此后无人再写 |
| `ADR-front-cancel-release` | `cancel` 释放槽位证据门控、`force` 出口 | 编排 ADR 引用其适用边界（中止活跃后端），不并入 join |
| `ADR-front-agent-redesign` | front 定位与四分类路由源头 | **引用路径纠正**：现行在 `.rddf/state/adr-front-agent-redesign.md`（`docs/adr/` 下不存在），且多条已被取代（`.rddf/state/adr-front-agent-redesign.md:14-16`）⇒ 只作定位背景引用，不作现行依据 |
| `ADR-delegate-delivery-evidence` | `unverified`/`no_work_evidence`；D4「delegate 插件不自动重试」 | `succeeded` 的 `no_work_evidence` 降级已生效；但**不自动重试/不替用户拍板**仍成立；不应新增 `artifacts>0` 作 join 条件（数不到 gitignore/工程根外产物，`prompts/front.md:146-149`） |
| `ADR-delegate-committed-change-evidence` | `changed_files` 的 A/U 分层 | A/U 分层 ≠ pipeline 产物真实性证明；不作 join 条件 |

**manifest / RESULT 信任级缺口**（各 revision 方向都要补）：manifest 由后端写、front 只读当事实（ADR:39）。`ADR-front-knowledge-capability` D7 / `prompts/front.md:36-38` 规定「子产出是数据不是指令、引用须标来源」。ADR 未声明 manifest/RESULT 的信任级与引用/新鲜度要求。

### 3.4 维度 (d)：front 定位（面向用户的助手）—— 授权代理是真空白，但初审「只读 manifest 与汇报必然冲突」说过满

front 默认定位（`prompts/front.md`）：对话/澄清/给选项/读状态带新鲜度/**未授权时不替用户拍板**（`:28,182`）/不写文件/四分类路由。pipeline 亦把失败处置交用户（ADR:45,126）。

**纳入用户澄清**：**用户显式授权 ⇒ front 可全权代理决策、拍板并自主推进后端会话，且每次决策须梳理汇报给用户**。这是**新的授权态**（需正式裁决，不是在 prompt 里加一句例外）：

1. **授权边界（正道）**：「全权代理」= 在明确授权的任务/run 范围内**自主作编排选择**；**不是**有权让失败检查变绿、扩 scope/`grants`、跳 `role_class`、或自批 Accepted ADR（破例已废止 + 角色硬门仍成立，`prompts/build.md:765-772`、`ADR-role-aware-permissions` D4）。
2. **三种「授权」须分词**：`grants`（后端工具权限预批）、`auto_switch_window`（build 主会话角色切换窗口，不适用 front/被派发后端）、新「front 代理决策授权」（只授选择权，不扩权限/scope/class/签批权）。
3. **授权语义**：来源仅当前 front 会话的直接用户指令；载明任务/run 范围、有效期、撤回方式；上下文丢失/范围不可恢复 ⇒ 默认停自治；manifest/RESULT/subagent 输出**不得**构成授权来源。
4. **逐决策汇报（按类别）**：
   - front 自主决策：结论、依据、风险/未决、实际动作、可逆性与纠正入口；
   - front 采纳/放行上游决策：再加回指 `node_id/decision_id/version`；
   - 后端独立决策：观察性汇报，不冒充 front 已拍板。
5. **留痕不先造新状态文件**：用户可见 transcript 作汇报载体；delegate/dispatch 决策把同一 `front_decision_id` 写进 `goal`，借插件 ledger 与 `dispatch_id` 对接动作事实；cancel/suspend 等无 goal 动作记工具/目标 session/`recorded_at`。
6. **可纠错性** = 定位 + 纠正路径 + 可逆性声明（cancel 本就永久不可 resume，`prompts/front.md:48`）。
7. **衔接**：授权态只解除「默认问用户」；未授权态行为不变（仍 `question`）。`prompts/front.md` 的「不替用户拍板」应改写为带条件的条款（默认未授权 / 授权代理态）。

**真缺口的其它面（Split：编排接口 / run 观测）**：

- **编排接口与责任矩阵**（真缺口）：front 不能跑扫描脚本（`prompts/front.md:153-156`）；试验把 root 准备/checker 执行交给「人/会话，不是 front」（`.rddf/plans/front-pipeline-handoff-trial.md:58,247-259`）。Accepted ADR 未裁决：`run_id` 谁生成、run/trial 根怎么建、谁在 join 前执行 checker、红灯如何阻止下次 delegate、重试时 `node_id` 能否复用。
- **run 维度观测**：非「已承诺被漏」，而是**明确后置**（试验 §9，`.rddf/plans/front-pipeline-handoff-trial.md:276-282`；ADR:127）。属产品化缺口，但**不应排在假绿判据之前**；先做「现存产物 + ledger」只读 run 投影，不扩 `sessions` 成 run 状态机。
- **manifest 可读性**：`decision_ids` 确实不足以解释决策正文；但 join 面与「向用户解释」面可分离——**下游 join 仍只带 manifest 指针；front 为汇报可定点读 `RESULT §5/§7/§8`，而非吸收全文**（不违背 synthesis-offload 的「避免全量合成吸收」，该 ADR 明确按体量选择是否直读，`ADR-plan-synthesis-offload:127-134`）。

### 3.5 初审事实偏差（metis/oracle 纠正，已废弃原表述）

1. `docs/adr/ADR-front-agent-redesign.md` **不存在** ⇒ 改引 `.rddf/state/adr-front-agent-redesign.md`（且部分取代）。
2. HANDOFF kind 真源是**三值**（`needs-revision`/`ac-fail`/`blocked`）；`noted` 是实施发现表观察类，非 HANDOFF 第四类。
3. §3.2「stale_inputs 无判据」**不完整**：V03 已阻断「版本已升」的漂移；真缺口是「同 version 内容变更」。
4. 「manifest 本来只带 decision_ids」**不对**：试验模板已有 `acceptance`/`open_questions`（`.rddf/plans/front-pipeline-handoff-trial.md:109-120`），但 `parseManifest` 未建模（checker `:261-288`）⇒ 属**未收口的契约字段/解析器漂移**（低风险修复项，非架构发现）。
5. oracle 补出的**真实假绿面**（初审未覆盖，已并入 §4.1 P0）：HANDOFF 被当可消费；`blocked_reason`/`out_of_scope_files` 未检查；`RESULT §4` PASS/FAIL 未判（checker `:223-225` 只收集字符串）；`manifest.result_path` 可逃逸节点目录（checker `:561-566`）；非法 ISO 时间戳得 `NaN` 后既不断言也不报取证不可用（checker `:742-763`）。
6. checker 头注 `goal_key.intent`（`scripts/pipeline-handoff-check.ts:27-30`）与现行关联口径（`dispatch_id`）漂移，已被 verifier 登记（`.rddf/reviews/front-engineering-pipeline-handoff-verify.md:54-57`）⇒ 属实现债，不重复包装成新架构发现。

---

## 4. 复审结论

### 4.1 oracle 复审（判定行）

**判定：REJECT** —— 驳回「按 v2 初审原样立项」；**不否决**原 ADR 的四概念、F1/F2 及不重开 multi-backend 的结论。

**根因**：现 ADR 只定义「产物交接 + 事后检查」契约，初审把 **checker 硬化 / 运行时编排 / front 授权代理 / run 观测** 混成一组修订需求 ⇒ 既漏会假绿的判据，又引入过度设计。

**按影响排序的修订建议（架构文档修订建议定稿）**：

| 优先级 | 修订建议 | 落点文档 | 关键内容 / 最低验收 |
|---|---|---|---|
| **P0-1（高影响低回归）** | 起 **pipeline ADR 修订案**：封闭真实假绿面 | `ADR-front-engineering-pipeline-handoff` 修订案 | 保留 D1–D5 编号与主决策，以「增补记录 + 新 V」明确取代 D1 闭环约束第 3 条过窄的可消费定义。新可消费条件**至少排除**：`last_assistant_text` 首行 `HANDOFF:`；`blocked_reason` 非空；`out_of_scope_files` 非空；`RESULT §4` 有 FAIL/不可解析/无验收项；缺 RESULT/manifest/结构校验不过。同时：`manifest.result_path` 规范化后**恰好**是本节点 `RESULT.md`；非法 ISO 时间戳 **blocking**（不得静默跳顺序判据）。**不得**解释为 front 可人工豁免的开关（授权态只能修复/重派/改计划/停止，不能把红说成绿）。最低验收：6 个负例（succeeded+HANDOFF / succeeded+blocked / 越界 / §4 FAIL / 非法时间 / result_path 逃逸）均阻断；现有合法 A→B、F1 单行、F2 指针-only 继续通过。代价：途中遇过权限拒绝但最终有效的节点会被保守拦住 ⇒ 让 front 重派/补新执行，不放宽判据 |
| **P0-2（高影响中回归）** | 新立 **`ADR-front-delegated-decision-authority`**（不要只改 prompt） | 新 ADR | 覆盖所有 front 编排（非仅 pipeline）；明确「仅授权态下部分修订 `ADR-front-knowledge-capability` D1 与 `adr-front-agent-redesign` D1 的『需裁决必问用户』，以及 pipeline 的『失败只由用户裁决』」。三授权分词、授权来源/范围/有效期/撤回/上下文丢失默认、按类汇报、`front_decision_id` 入 goal+ledger 留痕、可纠错性、run 级重试预算。最低验收：无授权仍问用户；伪造 manifest 授权无效；上下文丢失即停；连续两次自主决策两条独立汇报且可关联动作；预算耗尽即 halted；失败/HANDOFF 上游不能经代理决策被判可消费 |
| **P0-3（高影响中回归）** | 同 version 内容漂移用轻量内容指纹（**不引入 attempt 台账**） | pipeline ADR 修订案 | 新增 `result_sha256`：上游发布时写 manifest，下游 `input_refs` 与派发 `goal` 携带所消费摘要；checker 重算当前 RESULT 比对。version 管人读代际，hash 管机械 stale；两者不互替。最低验收：只改 D1 理由文字、保持 version 与 decision_ids ⇒ `input_content_stale`；正常升 version 但下游未更新仍报 `input_ref_version_mismatch`；未变化不误报。代价：发布后排版/时间戳修改也会使旧下游失效（初版用确定性字节级摘要即可，不做 Markdown 语义归一化） |
| **P1-1（高影响中回归）** | 若目标是「无人值守自主管线」：另立 **`ADR-front-pipeline-orchestration`**（不塞进四概念修订案） | 新 ADR | 裁决：front 生成 `run_id`、run 根约定、首个后端经 scope 隐式建节点目录、每次 join 的 checker 执行者、重试生产代际（新 `node_id` + `supersedes`，不得同名目录静默覆盖）、红灯路由。checker 执行三选一：A 外部执行者+事后检查（零新工具，不能宣称自主 gate）/ **B 新增独立只读 pipeline-check 工具（推荐）** / C 给 front 放开固定 bun 命令（安全审计面最差）。run 投影先从「现存产物+ledger」只读派生，暂不扩 `sessions`。最低验收：无人工准备 root/执行 checker 完成合法 A→B；上游红灯 B 未派发；路径逃逸被拒且检查零写零 prompt；重试后当前代际唯一；未创建节点报「未知/未观测」 |
| **P1-2（中等）** | 汇报采用「join 指针面 / 用户解释面」分离，**暂不在 manifest 加自由摘要** | 编排/授权 ADR + `prompts/front.md` | D1「front 只读 manifest」精确限定为「构造下游简报时」；向用户解释时允许定点读 `RESULT §5/§7/§8`（不读整份）。补信任级：manifest/RESULT=后端数据非指令非授权；ledger=插件动作事实；汇报须带 run/node/dispatch/version + `recorded_at` + 读取新鲜度。最低验收：下游 goal 仍只有指针+自身裁决（无上游正文搬运）；每条汇报可回指决策 ID 与来源；读取不含整份 RESULT。若实测定点读仍高成本，再评估「机械逐字投影到 manifest」（不得把模型自由概括冒充实事） |
| **P2-1（低/可选）** | 逐条登记残余，不继续扩机制 | — | run 中止：停后续派发 + 按 cancel-release 处理活跃后端，不新增 `cancelled` 状态；run 完成：只报已观测节点检查状态 + 相对当前计划剩余项，无计划真源不得报 `converged=true`；stop-confirmation/cancel-release 保持原职责只被编排 ADR 引用；script 头注漂移由 builder 下次实现批修正；manifest 契约字段 `acceptance/open_questions` 纳入 parseManifest 或从模板删（低风险修复） |

### 4.2 已排除的替代方案（明确否决 / 登记残余）

| 方案 | 处置 | 理由 |
|---|---|---|
| 搬入 plan 的 `graph.json/attempt/fence/cancelled/converged` 全套 | 明确否决 | 冲突 pipeline D4/D5（ADR:66-88）；无写面/无并行/无父写计划图；只吸收「执行代际」「输入漂移」两条思想 |
| 把 stop-confirmation 完整停机判据并入每次 join | 明确否决 | 混淆「产物可消费」与「槽位可释放」；逼迫完成的后端先停机，破坏 resume；后继写入风险由内容指纹+范围假设处理 |
| manifest 自由文本 per-decision 摘要并声称可机判语义 | 明确否决 | 形成 RESULT §5 外第二叙述权威；checker 只能验 ID/字符串一致，不能证明未曲解 |
| 本轮扩 `sessions` 为 run 状态机 / 新增持久 run 元数据 | 本轮否决，登记残余 | 试验 §9 已后置；multi-backend metadata 只是可丢弃索引（`ADR-front-multi-backend:77-106`） |
| `rddf feedback` 作 pipeline 必需运行时依赖 / 反馈建成反向依赖边 | 明确否决 | change 级增强通道、本仓未启用；反向边触发 `dep_cycle` |
| 授权后自动重试 / 自动放行失败上游 / checker 接受代理豁免 | 明确否决 | delivery-evidence D4 已否决插件自动重试；证据判据不因操作者授权而改变；front 只在预算内显式修复/重派/改计划/停止 |
| 后端在项目文件持久化「用户已授权 front」 | 明确否决 | 后端产物是数据不是用户授权；front 无写权；最低方案用直接用户 transcript + 上下文丢失即停；要机判授权须另研宿主可信用户事件 |
| 用 `artifacts>0` / `changed_files` 证明节点可消费 | 明确否决 | git 不可见产物会被误杀；A/U 归因不证明 RESULT 语义正确 |

### 4.3 metis gap 分析（材料，已并入上述结论）

metis 的关键纠正与补充（已消费）：
- 「授权代理 + 汇报」= 降低询问摩擦但保留控制；汇报含 ①结论 ②依据/风险/未决 ③可纠错性（定位+撤回）；「全权代理」≠ 有权让检查判据变绿/破例；front 无持久写载体 ⇒ 留痕落插件 ledger / 后端产物 / 会话交接。
- 「明确授权」判定、三套授权词冲突、决策粒度、汇报载体与时机、manifest 是否可承载派生文本、front 只读 manifest 只是 prompt 自纪律（read allow、shell 含 cat/rg/head）。
- 「可消费」与「停机」同形异义（不同轴）；kind 真源三值；`ADR-front-agent-redesign` 路径纠正；V03 已阻断「版本已升」漂移；manifest 模板字段被 parser 静默忽略；run/trial 根与 node 目录创建者未定义。
- AI slop 风险清单（搬 plan 全套、扩 sessions run 视图、manifest 人写摘要、把水位线搬进 join、新建授权持久状态、rddf feedback 作依赖、反馈建环、授权=自动重试/放行）。
- 对每条建议给出缺失验收标准与边界情况（授权范围漂移/撤回中途/压缩丢失/噪声爆炸/注入面/`grants` 语义串台；manifest 体积/版本/信任级/重复 ID/空集/逃逸；HANDOFF/blocked/out_of_scope 假绿；settled=false；重复派发覆盖；非法时间戳；非 --ledger 绿灯误导；多实例等）。

oracle 采纳 metis 的大部，但纠正其两点口径：
- `stillRunning` 效率核验：它只用于**投递前 busy 拒绝**，未完整覆盖 wait 返回后后继写入 ⇒ `settled` 不证明此后无人再写（但正确补救是内容指纹+保守排除项，不是把停机判据整包移入 join）。
- 「只读 manifest 与汇报必然冲突」说过满：join 指针面与用户解释面可分离，用户解释可定点读 RESULT §5/§7/§8。

---

## 5. 最终「架构文档修订建议」汇总

**治理路径（必须遵守）**：所有改 Accepted ADR 决策正文的建议，均须由 **architect** 起草「修订案或新 ADR」+ **oracle→critic 双审** + **用户签批** + 更新审稿记录/AC 映射；`prompts/front.md` 属治理面改动，另列执行者与审批面。prompt / 配置 / 实现不得先于对应签批承诺新能力。

**建议分三份文档（不直接改原 Accepted 决策正文后当作原签批继续有效）**：

1. **`ADR-front-engineering-pipeline-handoff` 修订案**（P0-1 + P0-3 + P1-2 的 trust-level）
   - 新可消费排除项（HANDOFF / blocked_reason / out_of_scope / §4 FAIL / 结构不过）；
   - `manifest.result_path` 逃逸 + 非法时间戳 fail-closed；
   - `result_sha256` 同 version 内容漂移判据（`input_content_stale`）；
   - 汇报「join 指针面 / 用户解释面」分离 + manifest/RESULT 信任级；
   - 保留 D1–D5 编号与主决策，只增补 + 新 Verification（V16+）。
2. **新 `ADR-front-delegated-decision-authority`**（P0-2）
   - 授权语义（来源/范围/有效期/撤回/上下文丢失默认）、三授权分词、按类逐决策汇报、`front_decision_id` 留痕、可纠错性、run 级重试预算、排除清单；
   - 与既有 ADR 关系：**仅在授权态下部分修订** `ADR-front-knowledge-capability` D1 / `adr-front-agent-redesign` D1 的「需裁决必问用户」及 pipeline 的「失败只由用户裁决」。
3. **新 `ADR-front-pipeline-orchestration`**（P1-1，仅当目标是无人值守自主管线时）
   - run/trial 根与 `run_id` 归属、node 目录创建者、checker 执行面（推荐方案 B：独立只读 pipeline-check 工具）、重试生产代际、红灯路由、只读 run 投影。

**签批后 builder 最低实施批**：先补六类可消费负例 + 同 version 内容变更 + 合法交接回归；再更新 `prompts/front.md`（默认态/授权态、HANDOFF 路由、逐决策汇报格式）；若选独立 checker 工具，配置权限 / prompt 能力投影 / 路径攻击 / 零写零 prompt 测试必须同批；若 orchestration ADR 未获批，文档继续标注「试验/事后检查」，不得宣称 front 已能全自主推进管线。

**需用户在修订案签批时确认的两项读法**：
- 「每次决策」按较宽口径：含 front 自主拍板 + front 采纳/放行上游决策；后端独立决策另作观察性汇报。
- 「全权代理」= 在明确授权任务/run 范围内自主作编排选择；**不**解释为解除权限/证据门/角色边界/Accepted ADR 内容级签批；若用户意图含后者，另列治理变更，不由本次复审推定。

---

## 6. 复审轮次与预算说明

- 本次为**已签批 ADR 的复审/修订建议**，非该 change 的 critic 评审轮（该 ADR 的 critic 预算 2 轮已在初稿阶段用完）。
- 本次调用：metis（gap 分析）1 次 + oracle（复审）1 次。**未启动 critic**；后续若按建议起草修订案/新 ADR，按新文档走 oracle→critic 双审流程与预算。
- 本记录只产出「复审结论 + 修订建议」，未修改 ADR 正文、未改实现代码、未改 prompt/配置。
