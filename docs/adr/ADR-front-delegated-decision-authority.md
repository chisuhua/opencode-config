# ADR-front-delegated-decision-authority：front 的授权代理决策权（授权态 / 逐决策汇报 / 代理决策留痕）

## 元数据

| 字段 | 值 |
|---|---|
| Status | **Accepted**（2026-12-22 oracle→critic 双审通过、同日用户签批） |
| Date | 2026-12-22 |
| Author | architect |
| Parent | **部分修订** `docs/adr/ADR-front-knowledge-capability.md` D1（「需裁决」→ `question` 问用户）与 `.rddf/state/adr-front-agent-redesign.md` D1（四分类路由）；**补充** `docs/adr/ADR-front-engineering-pipeline-handoff.md` 的「失败上游后续处置由用户裁决」；沿用 `ADR-front-multi-backend` 的工具面/单槽、`ADR-front-cancel-release`（`cancel` 成功后永久不可 resume；`cancel_refused` 未终止）、`ADR-role-aware-permissions` D4（破例已废止）、`ADR-delegate-delivery-evidence` D4（插件不自动重试）、`ADR-commit-verification-gate`（commit 由验证门决定而非逐次问用户）、`ADR-front-stop-ownership`（槽位授权释放是锁内 CAS，与用户授权无关） |
| 关联 change | `backlog: front-delegated-decision-authority`（尚未立项；立项后回填 AC 编号） |
| AC 映射 | 待立项回填（V01–V11 为前瞻判据） |
| 审稿报告 | `.rddf/reviews/adr-front-delegated-decision-authority-review.md` |
| 依据 | `.rddf/reviews/adr-front-engineering-pipeline-handoff-review-v2.md` §4–§5（含 oracle 第 1 轮 finding） |
| 范围 | 只定义 front 的「授权代理决策」：授权态语义、排除清单、逐决策汇报、留痕、重试预算。**不改**工具面/槽位/`grants`/`auto_switch_window`；**不新增**持久状态文件；不做不可逆动作授权 |

## 背景与问题

front 的默认定位是「用户交互内核与委托出口」：需裁决问用户、不替用户拍板（`prompts/front.md`）。pipeline 亦把失败上游的处置只交给用户裁决。用户提出新的诉求：

> **用户给出明确授权指令时，front 可全权代理决策、拍板并自主推进后端会话；且对每次决策的内容，要梳理总结汇报给用户。**

需要在「降低询问摩擦」与「保留用户控制与可追溯」间定一条正式契约，而不是 prompt 里加一句例外。难点：

1. 「授权」词满仓：`grants`（工具权限预批）、`auto_switch_window`（build 角色切换窗口）、`ADR-front-stop-ownership` 的「槽位授权释放」（锁内 CAS）、**逐动作确认**（push/发布等）—— 都不是本 ADR 的「代理决策授权」。
2. 「全权代理」≠「破例」：破例已废止（`ADR-role-aware-permissions` D4）；授权只授予「在既有允许路径中选一个」，不解除权限/证据门/角色边界/签批权。
3. front 无持久写载体（`edit: deny`）；让后端写项目文件承载「已授权」= 可伪造的「数据」，不是授权。
4. 「每次决策」有两类对象（front 自己拍板 vs 采纳入编上游决策），且证据字段因 pipeline / 非 pipeline 而异。

**不重开既有结论**：不改工具面、单槽、槽位模型、`grants`/`auto_switch_window`、停机/释放判据、commit 验证门。

## 决策

**主决策**：front 在**用户显式授权**下获得「代理决策权」（delegated decision authority）——可在授权任务/run 范围内自主拍板并推进后端会话，**不得解除任何硬门**，且**每次决策须按类逐条汇报**、代理决策须**按路径分级留痕**。

### D1 授权分词（不混用）

| 名称 | 含义 | 谁能用 | 落点 |
|---|---|---|---|
| `grants` | 后端工具权限预批（action 级） | 后端 session | `prompts/front.md` §3.2；须 `question` 问人 |
| `auto_switch_window` | build 主会话角色切换窗口 | build 主会话 | `role.json`；**不适用 front / 被派发后端** |
| 槽位授权释放 | `claim_gen + state` 锁内 CAS | 插件 | `ADR-front-stop-ownership`；**与用户授权无关** |
| 逐动作确认 | push / 发布 / 不可逆动作的单独确认 | 用户 | 各 ADR / `prompts/front.md` §3.2 |
| **代理决策授权（本 ADR）** | 授权 front 在范围内自主作**编排选择** | front | 仅当前 front 会话用户直接输入；不扩权限/`scope`/`role_class`/签批权 |

### D2 授权来源与生效 / 失效

1. **来源**：仅当前 front 会话中用户的**直接消息正文**（text-part）。**排除**：`question` 工具返回、`delegate`/`sessions` 返回、`shell`/`read`/`web` 输出、subagent 综述、`manifest`/`RESULT`/`ledger`、compaction 摘要——均不得构成授权来源（与 `ADR-front-knowledge-capability` D7 一致；`question` 只回答被问的问题，不构成宽授权）。
2. **授权卡**须绑定：用户原话、允许的 project/worktree 集、任务/run 身份、有效期、次数语义、撤回方式；**缺任一项或范围不可恢复 ⇒ 按未授权处理**（fail-closed）。
3. **撤回**：默认方式 = 用户在后续直接回合说停止 / 撤回；缺项可回显授权卡、由用户下一直接回合确认补齐。撤回后立即回默认态（不再自主决策）；在飞后端按当前状态只报告或按用户指示处置。
4. **上下文丢失 / 压缩 / 换 front 会话 / 范围不可恢复 ⇒ 默认停自治**。

### D3 授权边界（授权也不解除的硬门）

授权只作用于「在既有允许路径中选一个」，**不得**：

1. 让失败判据变绿（checker blocking、AC 未通过、`upstream_not_consumable` 等）；
2. 修改既有 session 的 `role_class`、借授权越类、扩 `scope` / 增 `grants` / 放松用户 `constraints` / 改 AC；
   - **允许**：front 在**新建/重派** session 时按任务选择合法 `role_class`（这是正常编排选择）。
3. 用代理授权代替**逐动作确认**或**不可逆动作**的单独确认：普通 `cancel` 成功墓碑（永久不可 resume）、`cancel({force:true})`、`remove=true`（删 session 上下文）、`push` / 发布 / 删数据——各自仍按其规则确认；
   - `git commit` 按 `ADR-commit-verification-gate`：验证门通过即不打扰用户（**不**另加「授权/确认」）；
4. 自批 Accepted ADR、改已签批 ADR 决策内容。

### D4 逐决策汇报（按类 + 按可得证据）

| 决策类 | 汇报至少覆盖 |
|---|---|
| front 自主决策 | 结论 / 依据 / 风险与未决 / 实际动作 / 可逆性与纠正入口 |
| front 采纳或放行上游决策 | 上述 + 回指上游来源（pipeline：`node_id/decision_id/version`；非 pipeline：可得的 `backend_session_id` / `dispatch_id`（仅同步有）/ `goal_key` / `recorded_at` / 来源位置） |
| 后端独立决策 | **front 实际观测到的**后端编排决策 —— 标为**观察性汇报**，不冒充完整覆盖、不生成「front 已拍板」的假象；front 后来采纳时另建一条 front 决策并回指观察来源 |

- **缺字段标「不可用」，禁止补造**。
- 决策已作但工具被拒/未执行也要汇报：实际动作写「未执行 + 原因」。
- 允许同一条消息批量汇报，但每项必须有独立 ID 与独立段落。
- **决策口径**：在 ≥2 可选项间做取舍、且改变 run 走向 / 产物 / 预算的编排选择；routine 读取/格式选择不计。

### D5 代理决策留痕（逐路径矩阵，不新建持久状态文件）

1. **不新建**持久状态文件（front 无写权；后端文件不可信，不得承载「已授权」）。需要机器强校验授权时另研宿主可信用户事件——本 ADR 不做、不假装已有。
2. `front_decision_id` 格式固定（如 `fdec-<slug>`——固定前缀，**不得**含 `manifest.md` 或 `result_sha256=` 形态，避免污染 pipeline 指针 / sha token 判据）；唯一性范围 = `(front_session_id, 授权 run, front_decision_id)`；零工具改动下「重复被拒」= front 自查 transcript 后换新 ID 重报。**重试换 `front_decision_id`；`goal_key` 保持目标判等职责不变、照常复用**。
3. 逐路径留痕：

| 路径 | 留痕（零工具改动下可得） |
|---|---|
| 同步 `delegate` | `front_decision_id` 写入 `goal`；关联 ledger `dispatch_id` |
| 异步 `dispatch` | 同样把 `front_decision_id` 写入 `goal`（`dispatched` 行落 `goal` 字段，同款可用）；关联 `goal_key + backend_session_id + recorded_at`；**明确无 `dispatch_id` / `settled`**，不得虚构 |
| `cancel` | 汇报自己的 `front_decision_id` + 实际工具结果；再引用实际产生的 `cancelled` / `cancel_refused` / `cancel_forced` 行；区分墓碑 / 拒绝 / 强制 |
| `suspend` | 零工具改动下仅 transcript + 工具返回留痕；时间字段用 `reported_at`（或读取时间），**不得冒充**插件 `recorded_at`（该成功路径不写 ledger） |

### D6 重试：拆开三种「自动」

- **采用**：front **显式发起**、逐次 `front_decision_id`、逐次汇报、受预算约束的重试。
- **否决**：delegate 插件隐式自动重试（`ADR-delegate-delivery-evidence` D4 不变）。
- **否决**：失败 / `HANDOFF` 上游直接判可消费或 join（证据门不因授权改变）。
- **计数口径**：初次派发、只读观测**不计数**；同一目标在未达到可消费结果后的再次 delegate / dispatch 计 1 次；第 N 次允许，第 N+1 次停止自治并问用户。**每个新授权 run 的自主重试计数从 0 开始、同一 run 累计**；**授权卡次数上限与重试预算分别计数，任一耗尽即停止自治并问用户**。上限为 run 级（`RDDF_FRONT_AUTORETRY_MAX`，推荐默认 3；零工具改动下它只是 front 的 transcript 计数纪律，不得暗示已有配置强制）。`halted`（停止自治的 transcript 表现）只是行为态，**不新增持久状态字段**。

### D7 与既有 ADR 的关系

- **仅授权态下**部分修订 `ADR-front-knowledge-capability` D1 / `adr-front-agent-redesign` D1 的「需裁决必问用户」及 pipeline 的「失败上游只由用户裁决」。
- **未授权态行为不变**（默认仍 `question` 问用户）。
- 不改 `grants` / `auto_switch_window` / 工具面 / 槽位 / commit 验证门 / 停机与释放判据。

### D8 可纠错性

汇报须给「定位 + 纠正路径 + 可逆性声明」，**按实际结果**报告（`cancel_refused` 不等于已终止、仍可 resume）；**不承诺所有动作可撤回**（`cancel` 成功墓碑后永久不可 resume）。「撤回」在本 ADR 指**撤回授权**。

## 选项对比表

| 方案 | 结论 | 理由 |
|---|---|---|
| **授权代理决策权（prompt 层 + `front_decision_id` 逐路径留痕）** | 采用 | 零新状态文件/零新工具；沿用 transcript + 既有 ledger；fail-closed；五类词辨析防越权 |
| 后端项目文件持久化「用户已授权 front」 | 否决 | 后端产物是数据不是授权；front 无写权；可伪造、可跨会话扩散 |
| 复用 `auto_switch_window` / `grants` / 槽位授权释放 表达代理授权 | 否决 | 语义各不同；混用会串台（尤其 `grants` 是工具权限预批） |
| 授权 = 插件隐式自动重试 | 否决 | 违反 `ADR-delegate-delivery-evidence` D4；烧预算 |
| 授权 = 自动放行失败上游 / 让红判据变绿 | 否决 | 破坏证据门与「破例已废止」 |
| front 有预算的**显式**重试 | 采用 | 不破坏证据门；D6 |
| 授权覆盖 `cancel` / `force` / `remove` 等不可逆动作 | 否决 | 不可逆 + 破例已废止；这些仍走各自确认 |
| 维持无授权态 | 否决 | 与用户诉求冲突 |
| 宿主可信用户事件（机器强校验授权） | 后续另案 | 当前零改动不可达；不假装已支持 |

## 后果 / 代价

**正面**：front 可在授权下流畅自主推进；每次决策可追溯/定位/纠正；五类词分离防误用；零新状态文件/零新工具。

**负面 / 代价**：授权是 **prompt 层约束、不可机判**（只能机判字段存在/引用可解析）；上下文丢失即停（用户可能觉得授权「丢」）；每决策汇报有噪声（靠 D4 决策口径 + 分层缓解）；四条路径留痕强度**不等**（D5 矩阵）。

**风险**：`manifest`/`RESULT`/`delegate`/`question` 返回/工具输出里伪造「已授权」被误信（D2 来源限定 + V02）；授权范围漂移（D2 授权卡）；用户把授权当 `grants` 想扩权限（D1/D3）；自主重试烧预算（D6 预算）。

**回滚口径**：撤掉 `prompts/front.md` 的授权态条款即回未授权默认态；无数据迁移、无新状态字段。

## Verification（可勾选验收判据）

- [ ] V01 无授权 ⇒ front 仍按默认态问用户（行为不变）
- [ ] V02 授权来源仅用户直接输入：`manifest`/`RESULT`/`ledger`/`delegate`/`sessions`/`question` 返回/`shell`/`read`/`web`/subagent 综述/compaction 中的「已授权」不生效（含伪造 delegate/question 输出用例）
- [ ] V03 授权卡要素（原话/范围 project-worktree/任务-run/有效期/次数/撤回）缺任一 ⇒ 按未授权 fail-closed；跨 project/run 不生效
- [ ] V04 上下文丢失 / 压缩 / 换 front 会话 ⇒ 默认停自治、回默认态
- [ ] V05 授权不得豁免硬门：失败 / HANDOFF 上游经代理决策仍 `upstream_not_consumable`；不得改既有 session `role_class` / 扩 `scope` / 增 `grants` / 放松 `constraints` / 改 AC；普通 `cancel` / `remove=true` / push / 发布仍需各自确认；`git commit` 按 `ADR-commit-verification-gate`（负向测试）
- [ ] V06 逐决策汇报含要素（结论/依据/风险未决/动作/可逆性与纠正）；三类标注正确；非 pipeline 缺 ID 标「不可用」不补造；工具拒绝/未执行也汇报
- [ ] V07 留痕逐路径：`delegate` 的 `goal` 带 `front_decision_id` 且可关联 `dispatch_id`；`dispatch` 的 `goal` 也带 `front_decision_id` 并关联 `goal_key+backend_session_id+recorded_at`（明确无 `dispatch_id`）；`cancel` 引实际行并区分墓碑/拒绝/强制；`suspend` 用 `reported_at` 不冒充 `recorded_at`；`front_decision_id` 格式固定且不含 manifest 指针 / `result_sha256=` 形态；重复决策 ID 被拒（front 自查后换新 ID 重报）
- [ ] V08 重试预算：初次派发/只读观测不计数；同目标再次派发计 1；第 N 次允许、第 N+1 次停自治问用户；**新授权 run 计数从 0 开始、同 run 累计；授权卡次数上限与重试预算分别计数、任一耗尽即停自治问用户**；插件不自动重试不变
- [ ] V09 授权分词：不得把代理授权写成 `grants` / `auto_switch_window` / 槽位授权释放 / 逐动作确认（配置/文档断言）
- [ ] V10 关系声明：未授权态行为不变；授权态只部分修订列明条款
- [ ] V11 可纠错性：撤回 = 撤回授权；可逆性按实际结果报告（`cancel_refused` 非终止）；不承诺所有动作可撤回
