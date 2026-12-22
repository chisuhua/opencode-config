# 审稿记录：ADR-front-user-interface-boundary

> 对象：`docs/adr/ADR-front-user-interface-boundary.md`（Draft → Proposed，原则 ADR）
> 日期：2026-12-22 起草 / 2026-12-23 审稿收口
> 角色：architect（主会话）
> 审查者：oracle（第 1 轮）→ metis（gap 分析）→ critic（第 1 轮 + BLOCKER 闭合复审），按用户指定顺序 oracle→metis→critic
> 依据：用户 2026-12-22 反思与口径（① front 保留通用任务控制 status/suspend/cancel；② front 保留 explore/oracle/metis/critic + 可 delegate plan session；③ 同意用户级结果信封；④ 原则 ADR 草稿）

## 1. oracle 第 1 轮：REJECT

根因（6 类）：
1. 「唯一结果信封」不足以支撑通用任务控制，且与 Verification 自相矛盾（异步任务提交即需句柄/状态，`task_handle` 只在终态结果里）。
2. 只读知识能力保留 vs D1 不冲突，但 `delegate plan session` 与 `ADR-front-knowledge-capability` D4 白名单冲突未声明（白名单只 build+五只读、原断言 `delegate(agent="plan")` 应被拒）；`librarian` 遗漏未表态。
3. 信封丢失信任/证据/授权语义（`outcome` 无法区分 verified/unverified/running/unknown；缺 observed_at/provenance/verification；`decisions` 缺类别/实际动作/可逆性/纠正入口；`needs_user_decision` 缺关联 ID/授权范围/有效期/答复回传）。
4. 通用 `opaque payload` 是规范化边界旁路（不解析≠不泄漏/不耦合）。
5. 下沉缺真实承接者与迁移顺序（`role_class`/primary agent/subagent 约束；D4「front 不再守门」与现行 front-only `pipeline_check` 冲突；V06 不足）。
6. D6 清单不完整（漏 stop-confirmation/cancel-release/stop-ownership、agent-redesign D2/D3/D6/D7、delegated-decision-authority 非 pipeline 耦合、delivery-evidence/committed-change-evidence）；V01 八词黑名单不能证明分层成立。

## 2. metis gap 分析（P0/P1 采纳）

- 过渡期时序张力（D3/D4 目标态 vs D5.3 旧 ADR 行为真源）→ 加**过渡期声明**（双条件切换点）。
- adapter 归属/提交句柄模型未定义 → adapter 在 backend 侧、front 侧插件只做协议网关；任务单位=一次提交+阶段汇报；同步 delegate = submit+wait；`task_handle↔session_id/dispatch_id` 只在 adapter。
- `front→plan→build` 隐蔽工程代理口子 → D4.3 禁止 brief 含 `plan_ref`/派发 build 授权；受限 planning profile 另定并测试。
- `needs_user_decision` 答复闭环未定义 → 答复仅用户直接消息正文；`public_correlation_id` 唯一性范围；过期/重复/终态/已取消拒绝；答复不构成宽授权。
- 信封缺 `schema_version`/缺字段·未知字段·冲突枚举规则；`outcome` 与既有工具撞名 → 改名 `user_outcome` + 映射表。
- D6 矩阵补项 + 落点（front 侧资产/prompts/opencode.jsonc/guards/architecture doc/ALLOWED_AGENTS/ledger schema）。
- D7 措辞（不引入而非删除）+ 数值化；显式不裁定 build 编排形态；D4.2 收紧；V 重切（V06/V10 降级人工；补 schema/授权答复/句柄/陈旧边界判据）；D3 枚举收敛 + 映射表；补「回滚口径」「明确不做」。

## 3. critic 第 1 轮（arch 档）：REJECT / mergeable: no / scope_exceeded: false

BLOCKER（1）：D3.2 提交立即返回 handle vs D3.7 `busy→status=running`/控制 rejected 自相矛盾（`busy` 发生在尚无任务时、submit 无拒绝/排队落点；D8 不做持久队列）。

SHOULD_FIX（4）：
1. D3.6「只透传」与既有 `ADR-front-knowledge-capability` D5（ledger 单写者/pair/锁）并存关系未裁定。
2. D6「单槽/worktree → adapter」缺**跨 adapter 工作树互斥**承接。
3. D3.7 `unverified→partial/unverified` 丢失 `ADR-delegate-delivery-evidence` 的呈现措辞义务（不得当完成、也不得断言「没有产出」）。
4. D6 漏 `ADR-host-control-state-evidence-isolation`，而 V08 声称「无静默遗留」。

NITS（2）：D2 字段名双源；V03 缺 submit 负向用例。

## 4. 处置

- **BLOCKER**：D3.2 改「提交结果 `accepted`（立即带 handle）/`rejected`（容量不可受理、无 handle、不排队、带用户级 reason 摘要）」；D3.7 `busy → 提交被拒（submit rejected，无 handle）`；V03 加「槽占满二次 submit ⇒ rejected」负向用例。
- **SHOULD_FIX**：D3.6 补「登记/审计职责仍归 front 侧插件（pair/ledger 单写者、锁不变）」；D5 最小承接项补「跨 adapter 工作树级互斥（共享 worktree lease）」+「登记/审计面归属」；D3.7 继承 delivery-evidence 呈现措辞义务；D6 增 `ADR-host-control-state-evidence-isolation` 行 + delivery-evidence 行补措辞义务。
- **NITS**：D2 注「原则级字段集/规格文档唯一权威命名处」；V03 补负向用例。

## 5. critic 第 2 轮（BLOCKER 闭合复审，继承第 1 轮 arch）：APPROVE / mergeable: yes / scope_exceeded: false

- 上一轮 BLOCKER 闭合（D3.2/D3.7/V03 三处一致）；
- 本轮新增 diff 无新 BLOCKER，SHOULD_FIX 五点均闭合；
- 建议归档前（archive 档）核对 D6 影响矩阵逐条落点（重点 D3.6 登记/审计面、host-control 判据照旧条件不被静默改写）。

## 6. 收口状态

- Status：Draft → **Proposed**（2026-12-23）→ **Accepted**（2026-12-23 用户签批）。
- 关联 change：`backlog: front-user-interface-boundary`（未立项，立项后回填 AC 编号）。
- 未改任何既有 ADR 正文 / 实现 / prompt / 配置；受影响 ADR 的逐份修订/取代另案。
