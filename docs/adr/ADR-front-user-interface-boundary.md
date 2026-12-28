# ADR-front-user-interface-boundary：front 的用户界面边界（只持用户级契约；工程编排与业务知识归后端）

## 元数据

| 字段 | 值 |
|---|---|
| Status | **Accepted**（2026-12-22 起草；oracle→metis→critic 审稿通过、无未闭 BLOCKER；2026-12-23 用户签批） |
| Date | 2026-12-22 |
| Author | architect |
| Parent | `.rddf/state/adr-front-agent-redesign.md`（front 交互内核定位）、`docs/adr/ADR-front-knowledge-capability.md`（只读知识能力）、`docs/adr/ADR-front-multi-backend.md`（通用任务面）；**上位原则**——受影响 ADR 见 D6 |
| 关联 change | `openspec/changes/archive/2026-12-23-front-user-interface-boundary/`（已实现并归档 2026-12-23） |
| AC 映射 | V01→AC-1、V02→AC-2、V03→AC-3、V04→AC-4、V07→AC-5、V08→AC-6、V10→AC-7、V11→AC-8、V12→AC-9、V13→AC-10、V14→AC-11；V05→AC-22/AC-23（白名单部分取代与启用见 Out of Scope）；V06/V09→另案/Out of Scope |
| 审稿报告 | `.rddf/reviews/adr-front-user-interface-boundary-review.md` |
| 范围 | 只定「分层边界 + 用户级契约」原则；不实现 build 侧编排机制、**不直接改写**既有 ADR 正文（修订另案） |
| 依据 | 用户 2026-12-22 口径；oracle 第1轮（REJECT→已处置→闭合）、metis gap（已处置）、critic 第1轮（REJECT 1 BLOCKER→已闭合→复审 APPROVE） |
| 修订（2026-12-28，分面两阶段注记） | 按用户确认 oracle 5 条裁定，为过渡期声明与 D5 迁移顺序补 **Phase A（异步 D3 分面现行）/ Phase B（同步 `delegate` 切 D2 + 最终 readiness）** 注记，并将 `pipeline_check` 判定呈现改读作内部判定结果的用户级协议投影（不含 `pipeline_check` 标识）。**原约束字面不变**（原全 front 目标字面保留为 Phase B 判据；D2/D3/D4 目标态与 strangler 顺序不变）。 |

## 背景与问题

`front` 是面向用户的助手接口。但 `ADR-front-multi-backend` → `ADR-front-engineering-pipeline-handoff`（含 D6–D9）→ `ADR-front-pipeline-orchestration` 的累积，让 front 越来越深地绑定 build 的内部行为与业务知识：build 产物协议（`RESULT`/`manifest`/`input_refs`/决策 ID/`result_sha256`/可消费排除项）、build 编排（`run_id`/节点/`supersedes`/`pipeline_check`）、工程角色与并发（`role_class`/单槽/worktree）、决策汇报回指 `node_id/decision_id/version`。

后果：**用户接口不稳定**、**无法接入非 build agent**、**业务知识错位**。要解决的问题：定义 front 与**任意后端**的稳定用户级边界，把 build 内部协议与编排**下沉**回 build 侧。

## 决策

**主决策**：front 是**用户界面层**，只持**用户级契约**；工程编排、内部协议与业务知识归**后端（build 侧）自持**。front↔任意 backend 的契约由**两个分开的协议面**组成：**(A) 用户级结果信封**（终态/阶段汇报）与 **(B) 通用任务控制协议**（后端无关状态/挂起/取消）。front 保留**只读知识能力**（explore/oracle/metis/critic/librarian）与**可 delegate plan session**（用途受限）；build 专属概念不得进入 front 契约；下沉走 **strangler 迁移**。

**过渡期声明（必须）**：在「build 侧编排 ADR（新）」签批 **且** build adapter 功能对等 + 双协议 contract test 通过之前，front 行为**仍完全按既有 Accepted ADR**（含旧 `pipeline_check`、停机证据门、槽位/owner-kind、切换四步与旧 reason 码）；D2/D3/D4 是**目标态**，不授权移除/绕过旧路径；切换点 = 两者同时满足。

> **2026-12-28 分面注记（用户确认 oracle 5 条裁定）**：过渡期门槛按 `ADR-build-side-orchestration` D9 **分面两阶段**适用 —— **Phase A**（异步 `dispatch`/`sessions`/`suspend`/`cancel` 的 D3 分面）已先行生效（B2 授权 + 顺序追认）；**Phase B**（同步 `delegate` 切 D2 信封 + 最终 readiness）仍须上述三门槛同时满足 **且** build 侧编排 ADR D12 前置 **且** D13.2 宿主证据提供方前提。**原全 front 目标字面保留为 Phase B 判据**（不因 Phase A 收窄）。另：上文「旧 `pipeline_check`」按裁定读作「内部管线/join/门禁判定结果的用户级协议投影（不含 `pipeline_check` 标识）」——该机制 `not-implemented`、front 从无旧 `pipeline_check` 可见行为，归 `ADR-front-pipeline-orchestration` 另案。详见 `.rddf/reviews/front-switch-readiness.md` §8。

### D1 分层职责

| 层 | 持有 | 不持有 |
|---|---|---|
| **front（用户界面层）** | 用户对话/澄清/选项；用户级授权代理；通用任务控制（经 D3 目标态）；只读知识能力（用途受限，D4）；可 delegate plan session；用户级信封呈现 | build 内部产物协议、节点/代际编排、`role_class`、单槽/worktree、build 业务知识 |
| **backend（build / plan / 未来非 build agent）** | 领域与工程编排（build↔build / 角色 subagent）；内部协议与产物；自己的业务知识；**backend adapter**（D3.6） | 用户授权（只能来自用户）、用户界面呈现 |

### D2 用户级结果信封（终态/阶段汇报；**不承担控制**）

信封是 **front↔任意 backend** 的唯一汇报契约（`schema_version` 必备；**本 ADR 枚举为原则级字段集，规格文档为唯一权威命名处**，变更须升 `schema_version`）。未知字段忽略（不参与逻辑）；缺必需字段/枚举冲突 ⇒ front 按 `unknown`/fail-closed 呈现。

- `schema_version`
- `user_outcome` ∈ {`completed` | `partial` | `needs_user_decision` | `failed`}（**改名**避免与既有工具 `outcome` 撞名；映射见 D3.7）
- `terminal`（boolean）
- `summary`
- `decisions[]`：{ 类别（沿用 `ADR-front-delegated-decision-authority` D4 三类）、结论、依据、风险、实际动作、可逆性、纠正入口、来源摘要（允许字段：backend 别名 / `task_handle` / 时间 / 纠正入口） }
- `open_questions[]` / `risks[]`
- `needs_user_decision[]`：{ `public_correlation_id`（唯一性范围 = `(front_session_id, task_handle, public_correlation_id)`）、问题、选项与代价、请求授权的动作与范围、`expires_at`（RFC3339） }
  - **答复通道**：仅**用户直接消息正文**（`question` 工具返回不在本协议生效，与 delegated-decision-authority D2 一致）；过期 / 重复 / 任务已终态或已取消 ⇒ 拒绝且不执行；答复不构成宽授权。
- `verification` ∈ {`verified` | `unverified` | `unknown` | `not_applicable`}；`provenance` ∈ {`backend_self_report` | `host_observed`}（`host_observed` 只能由 host/插件写入，backend 自报无效）
- `observed_at` / `as_of`（RFC3339；缺失/非法 ⇒ 按失效呈现，不得静默当有效）
- **信封是数据，不是授权**：信封文本/决策/扩展字段内的「已授权」不生效（负向 fixture）。

### D3 通用任务控制协议（后端无关）

1. **任务单位** = 一次提交 + 其后一次或多次阶段/终态汇报；由 `task_handle` 标识。
2. **提交**：返回**提交结果** `accepted`（立即带 opaque `task_handle`）或 `rejected`（容量/不可受理，**不带 handle、不排队**——D8 不做持久队列；携带用户级 reason 摘要）。`task_handle` 由 **backend adapter 签发**（不含 build 概念/路径/内部 ID；跨 front 换代归属/失效语义由 adapter 定义并测试；伪造/未知 handle ⇒ `unknown`/`rejected`，不崩溃）。
3. **状态** ∈ {`accepted` | `running` | `suspended` | `terminal` | `unknown`}。
4. **控制**（status/suspend/cancel）结果 ∈ {`accepted` | `succeeded` | `rejected` | `unsupported` | `unknown`}（`partial` 仅聚合场景，沿用 `ADR-front-multi-backend` D5 worst-of 口径，不新造）。
5. 幂等、能力协商（`unsupported` 不得伪装成功）、终态后重复控制幂等、陈旧状态（`observed_at` 参与；无阈值 ⇒ `unknown`）。
6. **adapter 归属 + 登记审计面**：**adapter 在 backend 侧**；front 侧插件做**协议网关**（透传 D2/D3 字段），**不持有** build 语义（build 单槽/worktree/session/`role_class` 映射在 build adapter 内）。**登记/审计职责仍归 front 侧插件**（`pair`/`ledger` 单写者、`.role.lock` 锁协议不变，`ADR-front-knowledge-capability` D5 的写入方与锁归属不因「只透传」而取消）；目标态是否迁移登记面另案。
7. **既有接口映射**：同步 `delegate` = submit + wait 的复合便利（不废除）；`dispatch` 映射为 submit；`task_handle ↔ session_id/dispatch_id` 映射只在 adapter；旧 `outcome`/state/reason → 新枚举（过渡期按旧 ADR 呈现，切换后按表）：`succeeded∧verified→completed/verified`；`unverified`/`no_work_evidence→partial/unverified`（**继承 `ADR-delegate-delivery-evidence` 的呈现措辞义务**：不得当完成、也不得断言「没有产出」，须带证据字段并问用户重试/换做法）；`unknown/读失败→verification=unknown`；`failed→failed`；`busy→提交被拒（submit rejected，无 handle）`（`busy` 是建 session 后占槽拒绝、发生在尚无任务时）。

### D4 front 保留的能力与目的边界

1. **通用任务控制** = **用户可见能力**（status/suspend/cancel 三动作）；**不保留**其 build 实现语义与 reason 细节；过渡期仍按旧 ADR 呈现。
2. **只读知识能力**：`explore`/`oracle`/`metis`/`critic` + **`librarian` 保留**（原白名单既有；旧 ADR 绝对路径残留按原样披露、不新增）。**用途不变式**：只服务用户理解/分析/审查，**不得**承担 join gate/重试/调度/角色选择/授权。用户显式请求检查内部产物时可将产物当**数据**读用于**展示**，不进决策/授权逻辑、不形成稳定接口。front 现有 §4.1 直读 `.rddf`/`openspec` 状态**过渡期**保留，目标态由 D3 status 取代。
3. **delegate plan session**：仅用户级规划服务；**不得**成为 `front→plan→build` 隐蔽工程代理 ⇒ front 委托 plan 的 brief **不得**含 `plan_ref`/派发 build 授权；受限 planning profile（哪个 agent、权限面、禁止 delegate build）由实现批定义并测试。
4. **对 `ADR-front-knowledge-capability` D4 白名单作部分取代**：+plan（受限）；librarian 保留；原断言「`delegate(agent="plan")` 应被拒」随修订。

### D5 下沉 + 阻断依赖（strangler）

- **不裁定 build 内部编排形态**（build 之间编排 vs architect/planner/builder/verifier 作 subagent）：只要求两种形态对 front 的 D2/D3 面产生**同构**结果。
- **阻断迁移的最小承接项**（build 侧编排 ADR 必含）：用户任务编译/执行通道、run/DAG 所有权、单槽/worktree/`role_class`、**跨 adapter 的工作树级互斥**（同一工作树一次一个活跃写入者的不变式不得因槽位下沉到各 adapter 而放开，须由共享 worktree lease / 跨 adapter 互斥承接）、停机/取消、交付证据→信封映射（含 `unverified` 呈现措辞义务）、**登记/审计面归属**（D3.6）。可后续另案：编排内部细节等。
- **迁移顺序**：build adapter 功能对等 → 双协议 contract test → front 切换 → 逐份取代旧 ADR。过渡期旧 ADR 仍行为真源；本 ADR 不构成绕过许可。（⚠ 2026-12-28 分面注记：**Phase A 异步 D3 分面已先行**，属 B2 授权 + `ADR-build-side-orchestration` D9 顺序追认；**Phase B（同步 `delegate` 切 D2 + 最终 readiness）仍严格按本顺序**。见上方过渡期声明下注记。）

### D6 受影响 ADR 影响矩阵（逐项含落点）

| 项 | 处置 / 落点 |
|---|---|
| `ADR-front-engineering-pipeline-handoff`（含 D6–D9） | 下沉 build 内部 / 取代 front 消费面；仅当 build 编排 ADR 承接后 front 退出守门 |
| `ADR-front-pipeline-orchestration` | 下沉/取代（`pipeline_check`/`run_id`/`supersedes`/run 投影 → build 内部） |
| `ADR-front-multi-backend` | 修订 front 消费面：通用任务面经 D3；单槽/worktree → build adapter |
| `ADR-backend-handoff-role-class` | `role_class` 入 build 内部；front 不再选类 |
| `ADR-front-stop-confirmation` / `front-cancel-release` / `front-stop-ownership` | build 专有停机证据/槽位/释放语义下沉 build 内部；front 消费面经 D3 |
| `.rddf/state/adr-front-agent-redesign.md` | 逐项修订：仅交互内核定位保留；D2/D3 返回字段+工程 brief、D6 pair 登记、D7 直接状态扫描受边界影响（修订方式：实现批按本 ADR 重述替代其受影响条款） |
| `ADR-front-knowledge-capability` | 部分取代 D4 白名单（+plan / librarian 保留）+ 用途不变式；D5 ledger schema/两行制另评 |
| `ADR-front-delegated-decision-authority` | 保留用户级抽象；去 pipeline 与 build 耦合（node_id/decision_id/version、project/worktree/run、role_class、dispatch_id、goal_key）→ `task_handle`/用户级决策摘要 |
| `ADR-delegate-delivery-evidence` / `ADR-delegate-committed-change-evidence` | front 消费面映射到信封 `provenance`/`verification`；保留 delivery-evidence 的「不得当完成/不得断言没有产出」呈现措辞义务；build 内部细节留 build |
| `ADR-host-control-state-evidence-isolation` | 判定对象随插件职责迁移 → 修订（登记/审计面仍在 front 侧插件时按其原判据照旧） |
| `ADR-plan-delegate-engineering-session` / `plan-multi-session-collaboration` / `plan-synthesis-offload` | front 委托 plan 的边界（D4.3）；plan 内部机制不动 |
| `ADR-canonical-root-normalization` / `ADR-build-concurrency-budget` / `ADR-commit-verification-gate` | front 不再消费其内部判据/概念；`role_class`/槽位相关措辞随各修订 |
| front 侧资产 | `prompts/front.md`（§2.2 切换四步/reason 码、§3.1 role_class、§3.3、§4.1 状态扫描、§6 排障、§七）、`opencode.jsonc` 能力投影与守卫、`docs/front-delegate-architecture.md` §6.1 措辞、`lib/delegate-core.ts` ALLOWED_AGENTS |

### D7 opaque 限制

本 ADR **不引入**通用 `opaque payload`；仅允许**纯传输 token**（无语义 round-trip）：不含用户可见正文 / 内部 artifact / 授权 / 安全判定；须有版本字段、最大 256 字节、日志/展示截断 64 字符，由 backend adapter 签发与校验；backend 私有产物留 backend，经句柄/私有引用关联。

### D8 明确不做

不做通用工作流引擎 / DAG 调度器 / 持久 run 状态机；不做任意 backend 并行聚合（聚合沿用 multi-backend D5）；除 build adapter + mock 外不先实现其它 adapter；不改 `grants`/`auto_switch_window`/commit 验证门；不做不可逆动作授权。

### D9 回滚口径

本 ADR 是原则态；回滚 = 撤本原则 ADR（不触碰既有 Accepted ADR 正文/实现），过渡期路径本就沿用旧 ADR ⇒ 回滚无损。目标态采用后回滚 = 按 build adapter 修改面回退 + 恢复旧 front 协议呈现（由 build 侧编排 ADR 记录）。

## 选项对比表

| 方案 | 结论 | 理由 |
|---|---|---|
| **A. 薄 front + 双协议面（结果信封 + 通用任务控制）+ backend 自持协议/编排** | 采用 | 用户接口稳定、后端可替换、业务知识归 build 侧；front 保留用户可见任务控制与只读知识能力 |
| B. 维持现状（front 驱动 pipeline/handoff 协议） | 否决 | 绑定 build 内部，用户接口随内部变动，非 build agent 接入成本高 |
| C. 极薄 front（仅对话 + delegate） | 否决 | 削弱用户独立服务能力（用户明确要求保留） |
| D. front 直调 build 内部 CLI/脚本 | 否决 | 最深耦合、绕过统一门控与证据边界 |
| E. 单一「结果信封」兼做任务控制 | 否决 | 异步任务提交时就要句柄/状态，等终态不可行 |
| F. 一次性撤旧 front 协议 | 否决 | 无已证明 build 承接者，会造控制/证据空窗 → strangler |
| G. 保留通用 opaque payload | 否决 | 规范化边界旁路 → 只留纯传输 token（D7） |

## 后果 / 代价

**正面**：front 对用户契约稳定；后端内部演进不撕扯用户接口；非 build agent 用同两协议接入；编排/业务知识归 build 侧。

**负面 / 代价**：多份 Accepted ADR 需修订/取代（迁移面大）；两协议 schema 需规格化并版本化；build 需实现 adapter（功能对等 + 交付证据→信封映射）。

**风险**：迁移期双轨不一致窗口；信封字段太窄/太宽；「front 只读知识/plan 服务」与「backend 自持知识」边界需持续守；opaque token 放松会变旁路。

## Verification（前瞻判据；行为契约）

- [ ] V01 **front 依赖面**检查（不只字符串黑名单）：prompt/能力/工具面不依赖 build 内部协议（`RESULT`/`manifest`/`input_refs`/`decision_id`/`result_sha256`/`supersedes`/`run_id`/`role_class`、工程 brief、pair 登记、状态扫描等）
- [ ] V02 信封 `schema_version` + 必需字段（user_outcome/terminal/summary/verification/provenance/observed_at/decisions/open_questions/risks/needs_user_decision）；缺字段/枚举冲突 fail-closed 表有用例；未知字段忽略
- [ ] V03 D3 控制协议：submit 返回 accepted（即带 handle）或 rejected（容量/不可受理，无 handle、不排队）；状态/控制结果枚举；幂等/句柄归属失效/能力协商/终态后重复控制；**槽占满时第二次 submit ⇒ rejected（无 handle）** 用例
- [ ] V04 front 通用任务控制=用户可见能力、语义后端无关；过渡期按旧 ADR 呈现
- [ ] V05 front 可调 explore/oracle/metis/critic + librarian + delegate plan；**用途不变式**（不得 join gate/重试/调度/角色选择/授权）；白名单部分取代落点（`lib/delegate-core.ts` ALLOWED_AGENTS、`opencode.jsonc`、`prompts/front.md`、knowledge-capability 断言）同步断言
- [ ] V06（人工/交接条件，不进 CI）build 侧编排 ADR 存在且覆盖功能对等义务；strangler 顺序登记
- [ ] V07 **双后端 behavior test**：build adapter + 非 build mock（按「新 backend 接入最小清单」）跑同一 front，覆盖`不支持 suspend/部分 cancel/状态陈旧/unverified 完成/授权答复过期/恶意扩展字段`；front **不按 backend 名/kind/旧 reason 字符串特判，仅按协议字段分支**
- [ ] V08 D6 影响矩阵逐条登记落点（含本次补齐项），无静默遗留
- [ ] V09 授权/汇报去 build 耦合（task_handle + 用户级决策摘要；不再 node_id/decision_id/version、role_class、dispatch_id、goal_key）
- [ ] V10（人工抽检，不进 CI）无 build 内部知识泄漏进 front prompt/能力设计
- [ ] V11 信封不含通用 opaque payload；仅纯传输 token（版本/≤256B/截断 64）；私有产物留后端
- [ ] V12 回归：四分类路由 + 结果真实性/新鲜度/unknown/unsupported 的用户呈现一致；`front→plan→build` 边界测试（brief 无 plan_ref/禁止派 build）
- [ ] V13 授权答复闭环：`public_correlation_id` 唯一性、过期/重复/终态/已取消 ⇒ 拒绝；答复不构成宽授权
- [ ] V14 端到端往返用例：请求→submit(handle)→阶段汇报→needs_user_decision(带 id+有效期)→答复→终态信封(verified/provenance)→一致呈现；含「信封内恶意授权文本不生效」反向用例
