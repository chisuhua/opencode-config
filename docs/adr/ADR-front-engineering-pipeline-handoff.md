# ADR-front-engineering-pipeline-handoff：front 工程管线的交接契约（run_id / 节点依赖 / input_refs / 产物 join）

## 元数据

| 字段 | 值 |
|---|---|
| Status | **Accepted**（2026-12-22 起草并完成双审，同日用户签批；审稿记录见审稿报告） |
| Date | 2026-12-22 |
| Author | architect |
| Parent | `ADR-front-multi-backend`（沿用其 D2.2 dispatched 行 / D3 goal_key / D4 工具面 / D6 单槽；**不重开**本篇结论）；**概念对齐** `ADR-plan-multi-session-collaboration`（node / deps / RESULT.md / fork-join 判据思想，见 D4）与 `ADR-plan-synthesis-offload`（指针交接、父不吸收子全文）；试验依据 `.rddf/plans/front-pipeline-handoff-trial.md`、`.rddf/reviews/front-pipeline-handoff-trial.md`（第 1 步 PASS，附 F1–F4） |
| 关联 change | `openspec/changes/archive/2026-12-22-front-engineering-pipeline-handoff/`（2026-12-22 立项、实施、本地验收并归档）；**本次修订（D6–D9 / V16–V22）**：`openspec/changes/archive/2026-12-29-front-engineering-pipeline-handoff-revision-2/`（2026-12-23 立项 → 2026-12-29 验收归档；验收报告 `.rddf/reviews/front-engineering-pipeline-handoff-revision-2-verify.md`） |
| AC 映射 | 本文 Verification **V01–V15 ↔ 首个 change 的 `proposal.md` 的 AC1–AC15**（逐条同号；V15 为人工抽检、不进 CI）；**修订 V16–V22 ↔ 修订 change 的 AC-16..AC-22**（逐条同号；**V21↔AC-21 deferred → B**：`front-delegated-decision-authority`，`feedback-20261229-001`）；该 change 另有 AC-23..AC-31（补充/回滚面/治理面/负向回归/遗留，逐条以该 proposal 为准） |
| 审稿报告 | `.rddf/reviews/adr-front-engineering-pipeline-handoff-review.md` |
| 范围 | 只收口四个概念（`run_id` / 节点依赖 / `input_refs` / 产物 join）与 F1、F2 两处裁决；不改 delegate 四工具面、槽位、权限、并发模型 |
| 修订（2026-12-22，复审） | **Accepted**（2026-12-22 oracle→critic 双审通过、同日用户签批）。增补 D6–D9 与 V16–V22；**保留 D1–D5 主决策结论与编号不变**（**D9.1 对 D1「front 只读 manifest」作口径收窄**：限定为构造下游简报时；D1 闭环约束 3 的可消费定义由 D6 取代）。**对 `ADR-backend-handoff-role-class` D5 作管线局部修订**（HANDOFF 首行仅作单向排除证据，不作 kind 判定/凭据；须同批修订 `prompts/build.md` 的绝对禁令，并在**目标 ADR 自身**记录该局部修订注记）。D6/D8/D9 引用同批 ADR（`ADR-front-delegated-decision-authority` / `ADR-front-pipeline-orchestration`，均 Accepted，2026-12-22 同日签批）为原则性对齐，**其生效以各自签批为前提**（已同批签批生效）。V16–V22 属本修订案新判据，**不复用**已归档 change 的 AC1–AC15，已随修订案回填 AC-16..AC-31。复审依据 `.rddf/reviews/adr-front-engineering-pipeline-handoff-review-v2.md` |

## 背景与问题

`front-pipeline-handoff-trial` 第 1 步在真实 `opencode run --agent front` + `delegate` 下跑通（K1–K7 / G1–G4 满足，阻断 0）：front 派发 A → A 落 `RESULT.md` + `manifest.md` → front 只读 manifest → front 派发 B（只带指针）→ B 回指 A 的决策。**交接形态成立**，但当时它只存在于试验协议里，不是一个可引用、可实施、可验收的决策记录：

1. **四个概念无 ADR 口径**：`run_id`、节点依赖（边从哪来）、`input_refs`（格式与语义）、产物 join（按什么字段把上游产物接到下游）只在 `.rddf/plans/front-pipeline-handoff-trial.md` 的描述里；实施更正/检查器演进时没有权威定义可对照。
2. **F1（证据形态缺口）**：试验用同步 `delegate`。其 ledger 单行**不含 `goal_key`，也没有执行级唯一标识**；`recorded_at` 取自 prompt 前构造的 `ledgerBase`（`lib/delegate-core.ts`）⇒ 它也不是完成时刻（试验 F4 的倒挂即该实现的表象）；wait 超时仍可能带陈旧 `outcome`。checker 的独立取证按 `goal_key.intent` 关联 ⇒ 关联恒失败，降级为 `handoff_shape_self_reported` / `ledger_order_unavailable`（info）。**需要裁决：写入侧补字段，还是放宽 checker 关联。**
3. **F2（契约偏差）**：协议模板要求 downstream `goal` 字面列决策 ID；试验里 B 的 `goal` 含 manifest 指针 + 「回指 A 的全部决策 ID」，**未字面枚举 `D1, D2`**；结果未受损（B 仍读 manifest 并逐条回指）。**需要裁决：`goal` 是否必须字面枚举决策 ID。**
4. **既有判据的 fail-open 面**：checker 的决策回指/指针/顺序检查都在成功解析出的 `input_refs` 循环内执行（§2 留空或写坏行 ⇒ 边消失、判据全跳过）；`ledgerGoal` 存在时不再检查完整 `brief-received.md`（`task`/`acceptance` 里的正文搬运会漏检）；manifest 指针只做字面包含匹配。本篇的裁决必须顺手闭合这些面，否则「可机判」是虚的。

**不重开 `ADR-front-multi-backend`**：本篇不改变其四工具面、单槽模型、`dispatch`/`delegate` 语义、权限/`role_class`、ledger 作事实源与 metadata 作可丢弃索引的结论；也不做后端互派（A→B 直连）、持久 DAG/run 状态机、并行/worktree 合并。本篇只把「经产物 + 指针的节点间交接」钉成契约，并按 F1/F2 各做一处增量裁决。

## 决策

**主决策**：front 工程管线的节点间交接以**具名产物**为唯一 join 面，节点依赖由下游 `RESULT.md` 的 `input_refs` 派生；ledger 的独立取证关联在**写入侧**补齐字段（**保持同步 `delegate` 单行与行时机不变**）；`goal` 只要求携带 manifest 指针，决策 ID 从 `manifest.decision_ids`（RESULT §5 的传输索引，版本不可变）解引用。

### D1 四个概念的固定口径

| 概念 | 口径 | 落点（单一来源） |
|---|---|---|
| `run_id` | 一次管线运行的标识（同一 run 的所有节点共享同一值）。**纯声明字段**，不是持久 run 实体，也无 run 状态机；不承担 ledger 关联键（那是 `dispatch_id`） | 各节点 `RESULT.md` §1 与 `manifest.md` 的 `run_id`；同一 trial 内必须一致，`manifest` 不得缺失或漂移 |
| 节点 | 一个执行单元，标识 `node_id`；物化为 `<trial-root>/<node_id>/` 目录，目录名 = `node_id`；一次派发执行另由 `dispatch_id` 标识（见 D2） | 目录名 + `RESULT.md` §1 `node_id`（不一致即阻断） |
| `input_refs` | 下游对上游的指针引用，格式固定 `- <上游 node_id> :: <manifest 路径> :: <版本>`，位于下游 `RESULT.md` §2。无上游必须写 `- (none)`；有上游则每行一条、至少一条，不得出现无法解析的行。`manifest 路径` 以 **trial 根**为基准，规范化后必须**恰好**解析到 `<trial-root>/<上游 node_id>/manifest.md`（禁止逃逸到该路径之外）；`版本` 必须等于上游 `manifest.md` 的 `version` | 下游 `RESULT.md` §2 |
| 节点依赖 | 有向边 上游→下游，**当且仅当**下游 `input_refs` 指向该上游；图必须无环；边只有 `input_refs` 这一个来源（不从旁路元数据文件派生） | 由下游 `RESULT.md` §2 派生 |
| 产物 join | 节点间只经固定产物名 join：`RESULT.md`（九节具名交付物）、`manifest.md`（front 只读小索引，被下游引用时必需）、`brief-received.md`（下游自存**完整**简报副本；有上游的节点必需）。front 只读上游 `manifest.md`，下游简报只带指针；判据约束见 `scripts/pipeline-handoff-check.ts` | 节点目录内的固定文件名 |

**闭环约束（闭合 fail-open 面）**：

1. **指针集合一致**：下游 `goal` / `brief-received.md` 中出现的上游 manifest 指针，其集合必须与下游 `RESULT.md` §2 的 `input_refs.manifestPath` 集合**完全一致**（不多不少）；缺 `input_refs` 但简报带指针 ⇒ 阻断（边不得悄悄消失）。
2. **完整简报受检**：交接形态的搬运/体积判据**始终**作用于完整 `brief-received.md`（自述证据，含 `task`/`acceptance`/`constraints`）；ledger `goal`（独立证据）另按同一内容级判据核验。二者是**两个证据面**，ledger 存在不得跳过 `brief-received.md`。有上游的节点缺失 `brief-received.md` ⇒ 阻断。
3. **顺序与可消费性**：等齐屏障 = 上游**可消费终结**后才派发下游。「可消费终结」= ledger `settled=true` 且 `outcome="succeeded"`（`unverified`/`failed`/`unknown`/`busy`/超时均不可作为上游 join 前置；**⚠ 该定义已被 D6 取代/扩充**）；顺序判据用独立时间戳：上游 `completed_at` ≤ 下游 `dispatched_at`。失败上游的后续处置由用户裁决（本篇不提供自动放行开关）。

### D2 F1 裁决：写入侧补字段（保持单行），不放宽 checker

**同步 `delegate` 仍只落一行 ledger、行时序不变**（不改 `ADR-front-knowledge-capability` D5 的「单次 delegate 不产生两行」与 `ADR-front-multi-backend` D1/V45 的「ledger 行时机不变」）；**只在该行追加字段**：

1. 字段：`goal_key`（brief 提供时原样写入；非管线调用可缺省）、`dispatch_id`（本次派发执行的唯一标识，由插件生成）、`dispatched_at`（投递 prompt 前时刻）、`completed_at`（wait 结束后落行时刻，仅 `settled=true` 时写）、`settled`（boolean，**表示该次 wait 已落定，与 `outcome` 正交**：wait 超时/异常/结果未知 ⇒ `false`；wait 正常返回（无论 `outcome` 为 `succeeded`/`unverified`/`failed`/…）⇒ `true`。`unverified` 行 `settled=true`，但可消费性门 `settled=true ∧ outcome="succeeded"` 仍拒它）。既有字段（含 `recorded_at`）语义不变。
2. **执行级关联键 = `dispatch_id`**（不是 `goal_key.intent`）：插件把 `dispatch_id` 渲染进简报，节点把它写进 `RESULT.md` §1（`manifest.md` 同步携带）；checker 只按 `dispatch_id` 精确匹配节点与 ledger 行，`goal_key` 继续只承担 `ADR-front-multi-backend` D3 的**目标判等**职责。`dispatch_id` 缺失/重复/匹配到多行 ⇒ 阻断（`ledger_association_missing` / `ledger_association_ambiguous`），**不得取最后一行蒙混**。
3. **不放宽 checker**：不新增按 `goal` 自然语言文本 / 时间窗 / `goal_key.intent` 的替代关联。`--ledger` 模式下管线节点必须成功关联（缺失即阻断）；不带 `--ledger` 时维持既有自述降级路径并标 info。
4. **兼容性**：非管线场景的同步 `delegate` 行为不变（`goal_key` 仍可选、行数/时机不变）；新增字段对旧读者是未知键；存量 ledger 行不回填，历史试验记录不按新判据重判。**路径边界**：本篇管线契约按**同步 `delegate`** 路径定义；经异步 `dispatch` 派发的节点其 ledger 为 `event:"dispatched"` 动作行（无 `dispatch_id`/`settled`，终态行可能不到达）⇒ 在 `--ledger` 严格模式下按关联判据**恒阻断**（可见的拒绝，非静默）。支持异步管线节点**明确不在本篇范围**，如需支持另立裁决。
5. **与既有决策的关系**：这是对 `ADR-front-knowledge-capability` D5 字段表的**增量扩展**（不新增行、不改行产生时机），不改变其结论；也是 `ADR-front-multi-backend` D2.2「`dispatched` 行 + `goal_key`」语义在同步路径上的**同构字段补充**，不改变其结论。

### D3 F2 裁决：`goal` 只要求 manifest 指针，决策 ID 从 manifest 解引用

1. 下游简报的 `goal` **必须**含上游 manifest 指针（字面串与下游 `RESULT.md` §2 `input_refs.manifestPath` 相同并由 D1 解析到上游 manifest）—— 这是唯一在 ledger 派发记录里独立可见的交接形态字段（`handoff_pointer_missing` 判据）。
2. **不要求** `goal` 字面枚举决策 ID。**真源 = 上游 `RESULT.md` §5 的决策（带稳定 ID）**；`manifest.md` 的 `decision_ids` 是**传输索引**，必须与 §5 的 ID 集合一致（V06 镜像一致性），且 manifest 发布后**不可变**（任何变更必须升 `version`，下游 `input_refs` 随之匹配）。下游读 manifest 得 ID，回指覆盖在**下游 `RESULT.md` §9** 上核验（`decision_not_carried` / `carry_unknown_decision`）。
3. 不新增「`goal` 字面含决策 ID」的机械检查；若调用方主动写了字面 ID，以 manifest/RESULT §5 为准（不构成契约义务）。
4. **诚实边界**：V05 只证明 ID 覆盖，不证明语义真的沿用 ⇒ 保留人工语义抽检（不进 CI）。

**为什么不选另外两条**：要求字面枚举会在 manifest 之外制造第二份决策 ID 来源（漂移风险、与 D2 的「manifest 作单一索引」相冲），且试验证明指针-only 形态不损结果；完全取消指针要求则失去独立可判据。

### D4 与 plan / plan-worker 协作的关系（概念对齐，不复用其载体）

`ADR-plan-multi-session-collaboration` 已定义 plan 侧多会话协作的 topic / node / graph 三对象与 fork-join 判据；本篇**沿用其概念与判据思想**，但因派发通道与写域不同，**不复用 `graph.json` / `attempt[]` / `TODO.md` 载体**：

| 面 | plan + plan-worker（`ADR-plan-multi-session-collaboration`） | front 管线（本篇） | 关系 |
|---|---|---|---|
| 节点与依赖 | 父写 `graph.json` 的 `deps`（声明意图）→ 派生状态；判据：无环 / deps 未全 done 不得派发 | 边**从下游 `RESULT.md` §2 `input_refs` 派生**；判据：无环 / 上游可消费终结才派发（D1） | 沿用「DAG + 依赖未满足不得派发」判据思想；载体不同是因为 **front `edit: deny` 不能写 `graph.json`**，也不设第二份真相 |
| 并行 / 派发 | 宿主 `subagent` 并行 fork/join；父是唯一调度者 | `delegate` 同步单发 + `ADR-front-multi-backend` D6 **单槽串行** | 不做并行；单槽提序由 D2 的 ledger 时间戳独立取证承担 |
| 执行身份 / 在飞 | `attempt[]`（claim → spawn → close）+ `duplicate_open_attempt` + fence | `dispatch_id`（D2）随简报进 `RESULT.md` §1 + ledger 行；`settled`/`completed_at` 判终态 | 借「一次执行有唯一身份、终态可判」的思想；不复用 attempt 台账（不新增持久 run 状态） |
| 产物 | `nodes/<id>/BRIEF.md`（父写）+ `TODO.md` / `RESULT.md`（子写） | `RESULT.md`（九节）+ `manifest.md`（front 只读小索引）+ `brief-received.md`（下游完整简报副本） | 同为「具名 `RESULT.md` 交付物」；pipeline 额外区分「front 读的小索引」与「下游收的指针」（对齐 `ADR-plan-synthesis-offload`：父不吸收子产出全文） |
| 输入契约 | 父写 `BRIEF.md`（含根裁决集 `R1..Rn`） | `delegate` 简报（`task`/`goal`/`scope`/`acceptance`）+ 下游 `brief-received.md` 副本 + `goal` 里的 manifest 指针 | 同主题：父裁决/约束显式进 brief；pipeline 的独立证据字段是 ledger `goal` + `dispatch_id` |
| 状态判据 | `status` 从磁盘产物派生（派生而非自述） | 节点可消费性由 ledger `settled=true ∧ outcome=succeeded` + 产物校验派生（不接受自述时间戳） | 同一「派生而非自述」原则 |
| 术语 | topic / node / deps / RESULT.md / attempt / converged | run_id / node / 节点依赖 / RESULT.md / input_refs / dispatch_id | 复用 node / deps / RESULT.md 术语；**不引入** topic / graph.json / attempt / TODO |

**明确不借的**：plan 侧的 `graph.json`、`claim`/`close`/`reap`/fence/`converged`、`TODO.md` 进度、`plan-worker` 子会话模型 —— 它们以「父可写 + 宿主 subagent 并行」为前提，front 管线两者都不具备（`edit: deny`、单槽、同步 delegate）。

**注：plan 的 `graph.json` 本身不是「第二真相」**——在其设计里 `deps` / `owner` / `cancelled` 是**父单写的声明意图输入**（只存在这一处），`status` 才是从磁盘产物**派生**的结果；「声明输入」与「派生结果」是正交的两轴且单一写者，因此不构成两份真相。本篇不采用它，不是泛泛否决声明式载体，而是：① front `edit: deny` 结构上不能写（改权限即改角色边界，超出本篇范围）；② `input_refs` 已由**消费者节点**单写为「边」的唯一声明点（还带 `manifestPath`/`version`），再加 `graph.json` 会让**同一个「边」事实出现两个写者/两处来源**——那才是第二真相；③ 管线无并行 / claim / fence 调度需求。若未来要改为 plan 式「父声明依赖」，必须**同时**放弃 `input_refs` 派生边（两者只留一个来源）并解决 front 写权限——属另一架构选择，不在本篇。

### D5 与既有 ADR 的关系（不重开）

- **沿用不改**：`ADR-front-multi-backend` 的 D4 工具面、D6 单槽、D3 `goal_key`、D2.2 ledger 事实源与 `dispatched` 行语义、metadata 可丢弃索引；`ADR-backend-handoff-role-class` 的 `role_class` 契约；`ADR-front-knowledge-capability` D5 的单行/行时机。
- **增量仅两处**：① `ADR-front-knowledge-capability` D5 的 ledger 行字段表追加 D2 的 5 个字段（行数/时机不变）；② checker 增加 D1 的闭环判据与 D2 的 `dispatch_id` 唯一关联（收紧 fail-open）。
- **明确不做**：后端互派 A→B 直连；持久 DAG/run 状态机；并行/worktree 合并；persona；失败上游自动放行。

### D6 可消费终结的封闭面（取代 D1 闭环约束第 3 条的可消费定义）

D1 闭环约束 3 的「可消费终结 = ledger `settled=true` 且 `outcome="succeeded"`」**不足以排除真实失败形态**（交回、权限拦截、越界、验收失败等仍可能是 `outcome=succeeded`）。D6 定：

**可消费终结** ⟺ ledger 行 `settled=true ∧ outcome="succeeded"` **且**无下列任一排除项（任一命中 ⇒ `upstream_not_consumable` blocking）：

1. `last_assistant_text` 首行为 `HANDOFF:`。**对 `ADR-backend-handoff-role-class` D5 作管线局部修订**：该 ADR 把首行定为 triage 提示、不作门禁；本修订在**管线可消费门**范围内把首行改为**单向排除证据**（规范力增强、使用面限定）——仅用于判不可消费，**不得**据它判定 kind、确认交回凭据或路由；feedback 记录仍是交回/kind 的权威。同批须修订 `prompts/build.md` 的绝对禁令写明例外，并在**目标 ADR 自身**（`ADR-backend-handoff-role-class` 修订记录，仿其 D3 修订先例）记录该管线局部修订注记。
2. `blocked_reason` 非空
3. `out_of_scope_files` 非空（保守门：交付越出声明 scope，应修 scope/plan 后重取干净执行证据）
4. `RESULT.md` §4 验收项不合格：验收项格式 = 每行完整匹配 `- <非空判据> :: PASS|FAIL :: <非空证据>`（状态只认第二段精确值）；**任一畸形行 / 任一 `FAIL` / 空 §4（无可判验收项）⇒ blocking**。不得用子串搜索（证据文本含 `FAIL` 但状态为 `PASS` 是合法正例）。
5. 缺 `RESULT.md` / 必需 `manifest.md` / **上游本地可算的**结构校验不过（封闭集：RESULT 结构、run_id、node_id、manifest `decision_ids` 镜像、`result_path`、`result_sha256`、§4；**不写「等」**）

排除项**不得由 front 或任何操作者人工豁免**（授权态只能修复/重派/改 plan/停止，不得把红判据说成绿；与 `ADR-front-delegated-decision-authority` D3 联动）。

**恢复口径**：`blocked_reason` 取自完整消息上下文而非本轮切片；同 session resume 不保证清除历史阻断 ⇒ 补救是**新建干净后端 session 重派**，不是靠一次 resume 洗清。

字段来源：`last_assistant_text` / `blocked_reason` / `out_of_scope_files` 已在 delegate ledger 行中（无需改写入协议）；`RESULT §4` 由 checker 解析。

### D7 fail-closed：路径逃逸与非法 / 缺失时间戳

1. `manifest.result_path` **必须存在、为字符串**；经词法归一与 realpath 后**必须恰好**解析到本节点固定 `RESULT.md`。缺失 / 空值 / 非字符串 / 逃逸节点目录 / 符号链接逃逸分别 ⇒ blocking（`manifest_result_path_missing` / `manifest_result_path_escape`）。
2. 顺序判据用到的字段（`completed_at`、`dispatched_at`、实际回退的 `recorded_at`，以及**无 ledger 自述路径的下游 `started_at`**）**缺失、空值、错误类型、非法日期**统一 ⇒ `timestamp_invalid` blocking，**不得**再落 `ledger_order_unavailable` info 后放行。时间格式收窄为带 `Z` 或显式 offset 的 RFC 3339 / ISO 8601 子集，并校验真实日历日期（不只 `Date.parse` + `isFinite`）；保留 V11 的自述证据 info，**不因该 info 跳过格式判据**。

### D8 同 version 内容漂移：`result_sha256`（manifest / `input_refs` / `goal` 三方比对）

V03 只阻断「版本已升」的漂移（`input_ref_version_mismatch`）；D3 的「发布后不可变」是纪律声明、无机械判据。补：

1. 上游发布 `manifest.md` 时**必须**带 `result_sha256`（`RESULT.md` 字节级 sha256，确定性算法，不做 Markdown 语义归一化）。
2. 下游 `RESULT.md` §2 `input_refs` 行追加第 4 段：`- <上游 node_id> :: <manifest 路径> :: <版本> :: <result_sha256>`，携带下游**实际消费**的摘要。
3. 下游简报的 `goal` 必须携带每条上游的同一摘要 token（固定机读格式 `result_sha256=<64hex>`）；checker 从 ledger `goal`（独立派发证据面）抽取摘要集合，与该 `input_refs` 摘要集合比对。
4. checker **三方比对**：
   - 当前 `RESULT.md` 字节摘要 vs manifest `result_sha256` ⇒ 不等 `manifest_result_sha_mismatch`
   - 当前 `RESULT.md` 字节摘要 vs 下游 `input_refs` 摘要 ⇒ 不等 `input_content_stale`
   - 下游 `input_refs` 摘要 vs ledger `goal` 摘要 ⇒ 不等 `goal_digest_mismatch`；缺失 / 多匹配 ⇒ `goal_digest_malformed` blocking（无 `--ledger` 时第三项不可算，按既有自述/降级路径标注）
   三方一致只证明「派发指定、下游自述、当前字节」一致，**不宣称**证明模型语义理解。
5. `version` 继续管人读发布代际，`result_sha256` 管机械 stale；**两者不互相替代**。`result_sha256` 只解决内容漂移，**不解决**重试生产代际（见 `ADR-front-pipeline-orchestration`）。
6. **兼容边界**：新契约产物必须由新 checker 检查（`input_refs` 第 4 段会使旧 checker 的 `INPUT_LINE` 判 `input_ref_malformed`）；**历史产物不重判，但不承诺新/旧 checker 兼容**；旧 checker 不保证读取四段格式。回滚须**同时**撤回生成端第 4 段与 `goal` token，或整体回退 checker/模板。

### D9 汇报面与信任级（join 指针面 / 用户解释面分离）

1. D1「front 只读上游 `manifest.md`」**精确限定为「构造下游简报时」**；front 向用户解释/汇报时允许**定点读取**上游 `RESULT.md` §5/§7/§8（不读整份 RESULT、不吸收全文），并遵守 `ADR-front-knowledge-capability` D7 的信任定级。
2. **信任级**：`manifest.md` / `RESULT.md` 是**后端自述数据**（不是指令、不是授权）；`ledger.jsonl` 是插件动作事实。front 汇报须带来源（run / node / dispatch / version）+ `recorded_at` + 读取新鲜度（`prompts/front.md` 既有口径）。
3. 下游 `goal` 仍只带指针 + 对应 `result_sha256` 摘要 token + 自身裁决（不搬运上游正文，`handoff_content_copied` 不变）；汇报读 §5/§7/§8 不得把上游正文复制进下游简报。
4. 汇报须按 `ADR-front-delegated-decision-authority` D4 显式标注类别（front 自主决策 / front 采纳放行上游决策 / 后端独立决策观察性汇报）。

## 选项对比表

| 方案 | 结论 | 理由 |
|---|---|---|
| **具名产物 + `input_refs` 派生边 + D2/D3 裁决（本篇采用）** | 采用 | 边从产物派生 ⇒ 无第三真相源、front（`edit: deny`）无需写元数据；概念各有单一落点，可机判 |
| 旁路 run 元数据文件（`run.json` / `edges.json`） | 否决 | 与 `input_refs` 重复同一「边」事实（两处来源）；front 不能写文件（`edit: deny`），只能由执行者代写 ⇒ joins 与产物可能漂移 |
| 持久 DAG / run 状态机 | 否决 | 试验未显示需要；`ADR-front-multi-backend` D1/D2 已定义登记与事实面，再加 DAG 即第二套生命周期 |
| 直接复用 plan-topics 的 `graph.json` / `attempt[]` 载体 | 否决 | 同事实两处（`graph.json` + `input_refs`）或需 front 可写（`edit: deny` 改动）并放弃消费者侧 `input_refs`/版本指针；且引入不存在的并行/claim/fence 语义；只借其 node / deps / `RESULT.md` 概念与判据思想（D4） |
| 后端互派（A→B 直连） | 否决 | oracle 已列四重缺口（递归权限 / owner 归属 / 槽位 / 审计）；本篇只经产物交接 |
| **F1：写入侧补字段（单行，`dispatch_id` + 双时间戳 + `settled`，D2）** | 采用 | 执行级唯一关联、时间口径明确；保持单行/行时机不变（不重开既有 ADR）；checker 判据强度不减反增 |
| F1：同步 `delegate` 新增 `event:"dispatched"` 行 | 否决 | 与 `ADR-front-knowledge-capability` D5「单次 delegate 不产生两行」及 `ADR-front-multi-backend` V45「ledger 行时机不变」正面冲突 ⇒ 需重开既有 ADR；单行加字段即可满足需求 |
| F1：checker 放宽为 `goal` 自然语言 / 时间窗匹配 | 否决 | 魔法数字重灾区且可伪造（同 `ADR-front-multi-backend` D3 的取舍）；多节点/重试/历史行下不可消歧 |
| F1：checker 改用 `goal_key.intent` 单独关联 | 否决 | `goal_key` 是目标/session 身份而非一次执行身份；重复 run / 重试 / resume 会错配旧行（假通过或假阻断） |
| F1：继续手工核对 ledger | 否决 | 不可机判；仅作不带 `--ledger` 时的自述降级兜底 |
| **F2：`goal` 只需 manifest 指针，ID 从不可变 manifest 解引用（D3）** | 采用 | 单一真源（RESULT §5）+ 传输索引版本化，无双重权威；trial B 指针-only 已证不丢回指 |
| F2：`goal` 必须字面枚举决策 ID | 否决 | 与 manifest 形成双来源、易漂移；若要可靠还需快照/版本约束 —— D3 的 manifest 版本不可变已覆盖该需求 |
| F2：取消指针要求、只写「回指全部决策 ID」 | 否决 | 失去 `handoff_pointer_missing` 这一独立可判据，交接形态退化为不可核验 |
| **D6：可消费排除项（HANDOFF / blocked / 越界 / §4 FAIL / 结构不过）** | 采用 | `outcome=succeeded` 下这些都是真实失败形态；只读既有 ledger 字段，不引入新写入协议 |
| **D8：`result_sha256` 内容指纹 + `input_refs` 第 4 段 + `goal` 摘要 token 三方比对** | 采用 | 唯一能机械判「同 version 内容漂移」的轻量办法；确定性字节级，不碰语义；保留 ledger `goal` 独立派发证据面 |
| **D6：对 `ADR-backend-handoff-role-class` D5 的管线局部修订（HANDOFF 首行仅单向排除证据）** | 采用 | 否则 V16 与 D5「不作门禁」+ `prompts/build.md` 绝对禁令正面冲突；限定只作排除证据、不判 kind/凭据/路由，把冲突面压到最小 |
| 把 HANDOFF 首行当通用门禁（不修订 D5） | 否决 | 与 D5 及 `prompts/build.md` 绝对禁令正面冲突，违反既有签批契约 |
| 把 stop-confirmation 停机判据并入可消费门 | 否决 | 两轴不同（产物可消费 vs 槽位可释放）；会逼迫正常可 resume 的后端先停机 |
| manifest 增自由文本 per-decision 摘要 | 否决 | 形成 RESULT §5 外第二叙述权威；checker 只能验 ID/字符串一致，不能证未曲解 |
| 用 `artifacts>0` / `changed_files` 证明节点可消费 | 否决 | git 不可见产物被误杀；A/U 归因不证明 RESULT 语义正确 |
| 内容漂移改用 plan 的 attempt / fence 台账 | 否决 | 载体已否决（D4/D5）；`result_sha256` 即可覆盖同一需求 |

## 后果 / 代价

**正面**

- 四个概念有单一权威口径，checker 的判据与后续实施有可引用真源；D1 的闭环约束关闭了「§2 为空即跳过」「完整简报漏检」「指针错串漏判」三类 fail-open 面。
- 同步 `delegate` 获得执行级唯一关联与明确双时间戳（`dispatch_id` / `dispatched_at` / `completed_at`），K3/K4 可自动独立判定；且**不新增行、不改行时机**，不触碰既有 ADR 结论。
- 决策真源（RESULT §5）与传输索引（manifest，版本不可变）分离，无双重权威。

**负面**

- 同步 `delegate` 的 ledger 行多 5 个字段；简报文本多一行 `dispatch_id`，涉及既有 golden 测试更新。
- `--ledger` 模式对管线节点从「降级 info」升级为「缺失即阻断」：旧契约产物/旧 ledger 行不再能独立取证（历史记录不重判，但重跑旧形态会红）。
- 上游 manifest 必须与 RESULT §5 保持一致并版本化，实施期须补镜像一致性测试。

**风险**

- `dispatch_id` 唯一性依赖插件生成与简报传递；后端漏抄或抄错 ⇒ 阻断（可见），但会产生一次失败往返。
- 顺序独立取证依赖 `completed_at`/`settled` 正确落盘；若实现仍复用预派发时间戳，则退化为误判 —— V07 以「A 开始 < B 派发 < A 实际完成」fixture 钉住。
- 失败/未知上游一律不可 join，可能误伤「部分成功也要续跑」的场景；如需放行须用户另行裁决（本篇不提供开关）。
- `run_id` 只是声明字段，跨 front 换代恢复 run 视图未验证（与试验协议 §9 同）；本篇不承诺 run 级状态恢复。

**回滚口径**

- 回滚 D2：去掉新增字段与 `dispatch_id` 关联断言即可回到「自述 + info」旧形态，无数据迁移（旧行对读者是未知字段，安全忽略）。
- 回滚 D3：改回「`goal` 须字面枚举 ID」只涉及简报模板/检查项，不动产物结构。

**修订（D6–D9）增补**

- 负面：可消费排除项会保守拦住「途中遇过权限拒绝但最终有效」或「合法完成但交回（`HANDOFF: blocked` 询开放问题）」的节点 ⇒ 应由 front **新建干净后端 session 重派**（同 session resume 不保证清历史阻断），而不是放宽判据；`result_sha256` 使发布后的排版/时间戳修改也会让旧下游失配（初版接受，属设计取舍）；`input_refs` 增第 4 段需同步更新 checker/模板/既有测试；V16 须同批修订 `prompts/build.md` 的绝对禁令。
- 风险：`result_sha256` 依赖上游发布时正确写入；存量产物 / 历史记录不重判（适用新契约），且**不承诺新/旧 checker 兼容**（旧 checker 的 `INPUT_LINE` 会把第 4 段判 `input_ref_malformed`）；D9 的「定点读 §5/§7/§8」是 prompt 层纪律（读权限未收紧），须靠引用标注与人工抽查兜底。
- 回滚：D6/D7 撤回对应阻断断言即可回到旧可消费门；D8 须**同时**撤回生成端 `input_refs` 第 4 段与 `goal` 摘要 token 并回退 checker/模板（不存在「旧读者安全忽略多段」）；D9 仅文本条款，回滚不动产物结构。

## Verification（可勾选验收判据）

- [ ] V01 同一 trial 内所有节点的 `RESULT.md` §1 与 `manifest.md` `run_id` 一致；任一缺失或漂移 ⇒ blocking
- [ ] V02 节点依赖仅由下游 `RESULT.md` §2 `input_refs` 派生；不读旁路元数据；§2 空且非 `- (none)` 或含无法解析行 ⇒ blocking（`input_ref_malformed`）；上游缺失/无 `RESULT.md` ⇒ `upstream_missing`
- [ ] V03 `goal` / `brief-received.md` 中的上游指针集合与 `input_refs.manifestPath` 集合完全一致（多/少均 blocking）；指针规范化后解析到 `<trial-root>/<上游 node_id>/manifest.md`（逃逸或指向他处 blocking）；`input_refs.version` 等于上游 `manifest.version`
- [ ] V04 依赖图无环；成环 ⇒ blocking
- [ ] V05 下游 `RESULT.md` §9 覆盖上游 §5 全部决策 ID；不得回指上游不存在的决策 ID（`decision_not_carried` / `carry_unknown_decision`）
- [ ] V06 上游 `manifest.decision_ids` 与上游 `RESULT.md` §5 决策 ID 集合一致；manifest 发布后变更必须升 `version`（镜像一致性）
- [ ] V07 同步 `delegate` 仍只落**一行**且行产生时机不变；该行含 `goal_key`（有则）/ `dispatch_id` / `dispatched_at` / `completed_at` / `settled`；超时/未定行 `settled=false` 且不被当终态（含「A 开始 < B 派发 < A 实际完成」「wait 超时仍运行」fixture）；`unverified` 行 `settled=true` 但仍被可消费性门拒
- [ ] V08 `dispatch_id` 由插件生成并出现在简报中，节点写入 `RESULT.md` §1 与 `manifest.md`；缺失/抄错 ⇒ 关联阻断
- [ ] V09 带 `--ledger` 的 checker 在规范 trial 上：无 `handoff_shape_self_reported` / `ledger_order_unavailable` / `ledger_association_*`；节点 ↔ ledger 只按 `dispatch_id` 精确唯一关联（重复 intent、重复 dispatch、同 session 两轮、历史 run 混入均正确匹配或报 `ambiguous`）
- [ ] V10 顺序判据：上游 `completed_at` ≤ 下游 `dispatched_at`（违背 ⇒ `ledger_order_violation`）；上游未 `settled=true` 或 `outcome≠succeeded` ⇒ `upstream_not_consumable`（blocking）
- [ ] V11 checker 不新增按 `goal` 文本/时间窗/`goal_key.intent` 的替代关联；不带 `--ledger` 仍退回自述并标 info（不得静默判 pass）
- [ ] V12 有上游的节点缺 `brief-received.md` ⇒ blocking；完整简报（`task`/`acceptance`/`constraints`）的正文搬运与大小判据始终生效，ledger `goal` 另单独核验（`goal` 干净但 `task` 搬运 ⇒ blocking）
- [ ] V13 `goal` 含 manifest 指针即满足交接形态判据；**不要求**字面枚举决策 ID（只写「回指全部决策 ID」不产生阻断）。**D8 增补**：`goal` 仍须携带每条上游的摘要 token（D8.3 / V20），无 token ⇒ `goal_digest_malformed`（本条仅保留「不要求字面枚举 ID」的裁决）
- [ ] V14 回归：`bun test tests/pipeline-handoff-check.test.ts` 全绿；同步 `delegate` ledger 行数/时机既有测试全绿；`ADR-front-multi-backend` D2.2/D3/D4/D6 与 `ADR-front-knowledge-capability` D5 判据不变
- [ ] V15（人工抽检，不进 CI）随机抽查下游 §9 回指条目确为语义沿用上游决策，而非仅 ID 覆盖
- [ ] V16 管线局部修订：`last_assistant_text` 首行为 `HANDOFF:` 且 `settled=true ∧ outcome=succeeded` ⇒ `upstream_not_consumable` blocking（单向排除证据；不得据此判 kind/凭据/路由）；`ADR-backend-handoff-role-class` D5 的非管线路径不因此变成门禁；`prompts/build.md` 绝对禁令同步写明例外；目标 ADR 自身记录该管线局部修订（镜像注）
- [ ] V17 `blocked_reason` 非空 或 `out_of_scope_files` 非空 ⇒ `upstream_not_consumable` blocking（各自独立例）
- [ ] V18 `RESULT.md` §4：空 §4 / 任一畸形行 / 任一 `FAIL` ⇒ blocking；证据文本含 `FAIL` 但状态 `PASS` 是合法正例（不得子串误杀）；`结构不过` 仅限封闭集（不写「等」）
- [ ] V19 `manifest.result_path` 缺失 / 空值 / 非字符串 / 逃逸 / 符号链接逃逸 分别 blocking；顺序字段缺失 / 空值 / 错误类型 / 非法日期（含回退 `recorded_at` 与无 ledger 路径的 `started_at`）⇒ `timestamp_invalid` blocking（不得落 `ledger_order_unavailable` info 放行）；覆盖 `..`、绝对外部路径、symlink 用例
- [ ] V20 三方比对：当前 RESULT 字节摘要 vs manifest ⇒ `manifest_result_sha_mismatch`；vs 下游 `input_refs` ⇒ `input_content_stale`；`input_refs` vs ledger `goal` token ⇒ 不等 `goal_digest_mismatch`、缺失/多匹配 `goal_digest_malformed`；覆盖「h1 派发→h2 消费」「只改 D1 正文保持 version/decision_ids」「仅排版变化」「正常升 version 下游未更新仍报 `input_ref_version_mismatch`」「未变化不误报」
- [ ] V21 D9 汇报面：下游 `goal` 仍只含指针/摘要 token + 自身裁决（无上游正文搬运）；front 汇报逐项带 `run/node/dispatch/version + recorded_at + 读取新鲜度` 且按 `ADR-front-delegated-decision-authority` D4 标注类别（front 自主 / 采纳放行 / 后端独立观察性）；读取不含整份 RESULT（人工/抽查）
- [ ] V22 回归与关系：V01–V15 的旧三段正例**不在「不变」承诺内**（D8 显式增强输入语法）；D6 为 V10 的充分条件；`bun test tests/pipeline-handoff-check.test.ts` 全绿；授权态不得豁免 D6 排除项；V16–V22 不复用已归档 change 的 AC1–AC15，须随修订案另立/回填 change AC
