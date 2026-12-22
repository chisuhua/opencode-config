# ADR-front-engineering-pipeline-handoff：front 工程管线的交接契约（run_id / 节点依赖 / input_refs / 产物 join）

## 元数据

| 字段 | 值 |
|---|---|
| Status | **Accepted**（2026-12-22 起草并完成双审，同日用户签批；审稿记录见审稿报告） |
| Date | 2026-12-22 |
| Author | architect |
| Parent | `ADR-front-multi-backend`（沿用其 D2.2 dispatched 行 / D3 goal_key / D4 工具面 / D6 单槽；**不重开**本篇结论）；**概念对齐** `ADR-plan-multi-session-collaboration`（node / deps / RESULT.md / fork-join 判据思想，见 D4）与 `ADR-plan-synthesis-offload`（指针交接、父不吸收子全文）；试验依据 `.rddf/plans/front-pipeline-handoff-trial.md`、`.rddf/reviews/front-pipeline-handoff-trial.md`（第 1 步 PASS，附 F1–F4） |
| 关联 change | `openspec/changes/archive/2026-12-22-front-engineering-pipeline-handoff/`（2026-12-22 立项、实施、本地验收并归档） |
| AC 映射 | 本文 Verification **V01–V15 ↔ change `proposal.md` 的 AC1–AC15**（逐条同号；V15 为人工抽检、不进 CI） |
| 审稿报告 | `.rddf/reviews/adr-front-engineering-pipeline-handoff-review.md` |
| 范围 | 只收口四个概念（`run_id` / 节点依赖 / `input_refs` / 产物 join）与 F1、F2 两处裁决；不改 delegate 四工具面、槽位、权限、并发模型 |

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
3. **顺序与可消费性**：等齐屏障 = 上游**可消费终结**后才派发下游。「可消费终结」= ledger `settled=true` 且 `outcome="succeeded"`（`unverified`/`failed`/`unknown`/`busy`/超时均不可作为上游 join 前置）；顺序判据用独立时间戳：上游 `completed_at` ≤ 下游 `dispatched_at`。失败上游的后续处置由用户裁决（本篇不提供自动放行开关）。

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
- [ ] V13 `goal` 含 manifest 指针即满足交接形态判据；只写「回指全部决策 ID」而不字面枚举 `D1`/`D2` 的 `goal` 不产生阻断（复现 trial B 形态）
- [ ] V14 回归：`bun test tests/pipeline-handoff-check.test.ts` 全绿；同步 `delegate` ledger 行数/时机既有测试全绿；`ADR-front-multi-backend` D2.2/D3/D4/D6 与 `ADR-front-knowledge-capability` D5 判据不变
- [ ] V15（人工抽检，不进 CI）随机抽查下游 §9 回指条目确为语义沿用上游决策，而非仅 ID 覆盖
