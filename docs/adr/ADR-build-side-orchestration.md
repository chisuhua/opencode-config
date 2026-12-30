# ADR-build-side-orchestration：build 侧编排承接（front 用户级界面边界下沉后的 build 侧真源）

## 元数据

| 字段 | 值 |
|---|---|
| Status | **Accepted**（2026-12-23 起草；oracle 审稿 + 闭合复审 APPROVE；critic arch 档 APPROVE_WITH_CONDITIONS 0 BLOCKER；2026-12-24 用户签批） |
| Date | 2026-12-23 |
| Author | architect |
| Parent | `docs/adr/ADR-front-user-interface-boundary.md`（D5 阻断依赖 / 过渡期声明）、`docs/adr/ADR-front-engineering-pipeline-handoff.md`、`docs/adr/ADR-front-pipeline-orchestration.md`、`docs/adr/ADR-front-multi-backend.md`、`docs/adr/ADR-front-stop-confirmation.md`、`docs/adr/ADR-front-cancel-release.md`、`docs/adr/ADR-front-stop-ownership.md`、`docs/adr/ADR-backend-handoff-role-class.md`、`docs/adr/ADR-delegate-delivery-evidence.md`、`docs/adr/ADR-delegate-committed-change-evidence.md`、`docs/adr/ADR-host-control-state-evidence-isolation.md` |
| 关联 change | `openspec/changes/build-side-orchestration-adr/`（已立项 2026-12-24；improvement `build-side-orchestration-adr`） |
| AC 映射 | AC-1..AC-10（`openspec/changes/build-side-orchestration-adr/proposal.md`）；V01–V27 为前瞻判据 |
| 审稿报告 | `.rddf/reviews/adr-build-side-orchestration-review.md`；D12 增量审查 `.rddf/reviews/adr-build-side-orchestration-d12-review.md`；D13 增量审查 `.rddf/reviews/adr-build-side-orchestration-d13-review.md` |
| 修订（2026-12-27，Task 7 消费面） | 按 **D10** 逐份修订 4 篇旧 ADR 消费面：`ADR-front-stop-ownership`（D1/S5 `suspended` 一支 + 「空闲后端 cancel 纯 no-op」表述）、`ADR-front-cancel-release`（D1⓪/D4/现行 D7 表行/F12·F13/实现约束 5 的 `suspended` 一支）、`ADR-front-multi-backend`（D6.3 `suspended` 行补 `→ tombstone` + D12 注记 `suspended` 一支）、`ADR-front-contract-details`（V05 改写：`schema_version=3` + `delivery_evidence`）；并明确 `lib/front-contract.ts` 归 **build/delegate 侧共享核心**（前端机制回滚面不得删它）。⚠ 仅目标态 D3 控制路径被 D13.1/D13.2 取代；`idle` 一支与 legacy 路径不变。 |
| 修订（2026-12-28，用户确认 oracle 5 条裁定 · D12 §8.4） | **分面两阶段**（Phase A = 异步 4 工具 D3 分面现行；Phase B = 同步 `delegate` 切 D2 信封，**原全 front 目标字面保留**）；**顺序追认** `f1efb58`（Phase A 既成事实、不回滚 runtime，但**不追认** AC-6 已达标）；**`pipeline_check` 裁定 N/A**（机制 `not-implemented`、front 从无旧可见行为 ⇒ D2/D9 改读作「内部管线/join 判定结果的用户级协议投影（不含 `pipeline_check` 标识）」，机制归另案 `front-pipeline-orchestration`）；**切换回滚与存量退役分离**（V25 绑定 AC-7 修复后的 Task 5 切换回滚清单；G1/G2 7 条 `proving` 为另案退役债，按 `ADR-rollback-manifest-enforcement` M10 处理）；**本轮收口 = 确认未达标台账，D12 readiness 继续保持未收口**（其余原判据/未勾项一律不变；详见 `.rddf/reviews/front-switch-readiness.md` §8）。 |
| 范围 | 承接 `ADR-front-user-interface-boundary` D5 最小承接项；定义 build 侧编排**语义与策略归属**与 build adapter 边界。**不裁定 build 内部编排形态**；本 ADR 完成定义 = 闭合 V06 的 ADR 承接条件（本 ADR 签批 + 后续 adapter 功能对等 + 双协议 contract test 通过），**不授权直接实施**；不在本 ADR 实现 adapter / 切 front / 改旧 ADR 正文 |
| 依据 | `ADR-front-user-interface-boundary` D2/D3/D5/D6/D8/D9 与过渡期声明；`docs/front-user-interface-contract.md`（D2/D3 唯一权威命名处）；受影响的既有 Accepted ADR 在切换前仍是行为真源 |

## 背景与问题

`ADR-front-user-interface-boundary` 已把 front 定位为用户界面层（只持用户级结果信封 D2 + 通用任务控制协议 D3），要求把 build 内部协议、编排与业务知识下沉回 build 侧，并列出「阻断迁移的最小承接项」（D5）。但该边界 ADR 明确不裁定 build 内部编排形态，也没有任何 build 侧真源承接旧 front 守门职责 ⇒ 过渡期切换点（build 侧编排 ADR 签批 且 adapter 功能对等 且 双协议 contract test 通过）无法满足。

现有 Accepted ADR 仍从 front 消费面描述内部行为（`front-engineering-pipeline-handoff` 的 `RESULT`/`manifest`/`input_refs`/`decision_id`/`result_sha256`/`supersedes`、`front-pipeline-orchestration` 的 `run_id`/`pipeline_check`、`front-multi-backend` 的单槽/worktree、`front-stop-*` 的停机证据/槽位释放、`backend-handoff-role-class` 的 `role_class`）。把它们留在 front 消费面就无法退旧路径；而 build adapter 与 contract test 又缺一个明确的目标真源。

## 决策

**主决策**：build 侧自持领域与工程编排、内部协议/产物/证据的**语义与策略**，并以**位于 build 侧的 build adapter** 作为 front↔build 的唯一接入边界；build adapter 将内部编排与结果映射为 `ADR-front-user-interface-boundary` 的 D2（用户级结果信封）与 D3（通用任务控制协议）两协议面。front 只按协议字段分支，不持 build 内部概念。本 ADR 承接 D5 全部最小承接项；**不裁定 build 内部编排形态**（build↔build 编排或角色 subagent 均可，须对 front 双协议面产生同构结果）。

**语义归属 vs 机制归属（边界裁决）**：build 侧拥有 run/DAG、调度/槽位/worktree、停机/取消、交付证据与适配的**语义与策略**；过渡期内 `pair.json` / `ledger.jsonl` / `.role.lock` / 实例戳等登记、审计与宿主证据机制**仍归 front 侧插件**（承接 `ADR-front-user-interface-boundary` D3.6 与 `ADR-host-control-state-evidence-isolation`）。**过渡期唯一原子准入仲裁点 = 既有 `pair.json` + `.role.lock` 单写者面**（键 = canonical `workRoot`；build adapter 经 front 插件单写者 API 参与，不并列第二套锁，见 D4）。执行机制在切换前可复用这些既有落点，但不得因此把语义写回 front 契约；worktree 互斥的**语义**属调度面（build 侧），**机制**按 D4 过渡期复用单写者面。若另案引入新租约/状态文件，须纳入 `ADR-host-control-state-evidence-isolation` 的证据隔离评估（不得等落地后补分类）。

### D1 用户任务编译 / 执行通道

- **归属方**：build 侧（编译/计划/简报/scope/DAG 节点等内部概念）。
- **front 可见契约**：仅 D3 `submit` 返回的 `accepted`（带 opaque `task_handle`）/`rejected`（无 handle、不排队）与 D2 信封；`task_handle` 满足上位 D3.2 约束（opaque、不含 build 概念/路径/内部 ID、`≤256B`、跨 front 换代归属/失效由 adapter 定义并测试；伪造/未知 handle ⇒ `unknown`/`rejected`，不崩溃）；`task_handle` 绑定 task generation（见 D3）。
- **失败语义**：编译/不可受理（含提交前 `role_class` 校验失败）⇒ submit `rejected`（带用户级 reason 摘要、无 handle）；执行期失败/未知 ⇒ D3 状态或 D2 `failed`/`verification=unknown`（不得追溯改判为 submit rejected）。
- **回滚点**：adapter 编译面整体回退到旧 front 协议呈现（过渡期旧路径未移除）。

### D2 run / DAG 所有权

- **归属方**：build 内部（`run_id`、节点/`node_id`、`input_refs` 依赖图、`supersedes` 代际、`pipeline_check` 与可消费排除项）；front 不再消费这些内部标识与判据。
- **front 可见契约**：仅 D3 `status` 状态枚举与 D2 信封；不暴露 `run_id`/`node_id`/`decision_id`/`supersedes`/`result_sha256`/`pipeline_check`。
- **失败语义**：内部 DAG/代际判定失败或无法判定 ⇒ D3 `unknown` 或 D2 `verification=unknown`/`failed`（不得伪装完成）；不新造通用工作流引擎 / DAG 调度器 / 持久 run 状态机（承接 front D8）。
- **回滚点**：回退 build 内部 run/DAG 承接件；过渡期旧 ADR 行为（含 legacy `delegate`/`dispatch` 呈现与既有 `pipeline-handoff-check` 外部交接检查）继续有效。（2026-12-28 裁定：`pipeline_check` 机制 `not-implemented`、front 从无旧可见行为 ⇒ 本句不再引作「旧 `pipeline_check` 行为」对等义务，见 D9 功能对等清单。）

### D3 单槽 / worktree / `role_class` / task generation

- **归属方**：build 侧拥有调度策略（每 canonical `workRoot` 一槽、常驻/活跃分离、worktree 生命周期、`role_class` 选择与校验；准入仲裁机制过渡期见 D4）；front 不选择 `role_class`、不消费槽位/owner-kind/worktree 语义。
- **task generation 绑定**：`task_handle` 绑定到 `(session_id, dispatch_id, task generation)`（映射只在 adapter）；每次 `submit accepted` 生成新 generation；**任务状态由该 generation 决定，不得由当前 session 状态推导**；任务进入终态后 **terminal latch 不可逆**（同 session 后续 resume 或执行新任务不使旧 handle 复活）。
- **front 可见契约**（内部态 → D3 状态映射）：`dispatching`（投递未确认消费）→`accepted`；`active` 且该 generation 执行中→`running`；`active` 且该 generation 已收尾待观测（未终态）→`accepted`；`idle`（已登记、未占槽、可 resume）→该 generation 未终态为 `accepted`（**不得**呈现 `running`）、已终态为 `terminal`；`suspended`→`suspended`；`tombstone`→`terminal`；陈旧/无法判定→`unknown`；终态后同 handle 查询恒 `terminal`。`busy`（尚无任务占槽拒绝）⇒ submit `rejected`（无 handle、不排队）。
- **失败语义**：槽位被占 ⇒ submit `rejected`；`role_class` 不合法在**提交前**校验失败 ⇒ submit `rejected`（无 handle、不排队）；**提交后**执行期失败/未知 ⇒ D2 `failed`/`verification=unknown`（不得追溯改判为 submit rejected）；内部状态陈旧/无法判定 ⇒ `unknown`。
- **回滚点**：回退 build adapter 调度承接件与 generation 映射；旧 front 单槽/切换四步在过渡期仍有效。

### D4 跨 adapter 工作树级互斥

- **归属方**：build 侧拥有**语义与策略**（同一 canonical `workRoot` 一次一个活跃写入者不变式、槽位/租约策略、准入失败判定）；**唯一原子准入仲裁机制在过渡期复用既有 front 插件单写者面** `pair.json` + `.role.lock`（build adapter 经 front 插件提供的单写者准入 API 参与同一原子临界区；**不直接写** `pair.json`/`ledger.jsonl`/`.role.lock`）。旧 `delegate`/`dispatch` 与所有 adapter **共用这一张槽位表 / 这同一原子准入点**。
- **禁止并列两套锁**：过渡期不得另建第二套 lease 与 `pair` 并列。目标态若另案引入新共享 lease，必须把它作为**唯一**原子准入点（旧 `delegate`/`dispatch` 与所有 adapter 均在同一点检查），属另案 change 裁定并测试；未落地前以本过渡仲裁为准。
- 跨进程/跨实例：沿用 `.role.lock` 锁协议、canonical `workRoot` 口径（`ADR-canonical-root-normalization`）与既有 tripwire/严格模式前提（`ADR-front-stop-ownership` D2）；陈旧持有者/崩溃回收判不出来 ⇒ **fail-closed 拒绝**（不得误放行第二写入者）。
- **front 可见契约**：准入竞争/失败 ⇒ D3 submit `rejected`（容量/不可受理，无 handle、不排队）或控制结果 `rejected`/`unsupported`/`unknown`；不暴露槽位/lease/owner-kind 内部字段。
- **失败语义**：获取失败/被占 ⇒ fail-closed 拒绝；陈旧/崩溃/句柄归属无法判定 ⇒ 保守拒绝接管（`unknown`/`rejected`），不得误放行双写者；session 已删（`NotFound` 正面证据）⇒ 按 `ADR-front-multi-backend` D12 矩阵处置（避免死槽）。
- **回滚点**：先**停止新提交并排空/确认活跃写入者**（确认停机/释放槽位）→ 回退 build adapter 修改面 → 恢复旧 front 路径；**不得**在活跃写入者未排空时直接撤 lease/回退（否则同树双写者）；过渡期旧 front 插件槽位机制仍有效。

### D5 停机 / 取消

- **归属方**：build 侧自持停机/取消**语义与策略**（覆盖 `front-stop-confirmation` / `front-cancel-release` / `front-stop-ownership` 的 build 专有判据与槽位释放授权模型）；释放仲裁/登记机制过渡期仍走既有 front 插件单写者（见 D4/D7）。
- **最小安全不变量（承接，不得弱化）**：
  1. **停机判据 = 终态落定**（`wait` + 判活 + `time.idle` 水位线合取），**不是 `interrupt` 返回值**、也不是「看起来不忙」；`running0=true` 须水位线相对本次尝试快照前移；单实例下 `running0=false` 无附加要求；多实例严格模式（tripwire 检测 ≥2 存活实例戳）仍要求水位线前移；窗口有界（下限 >0），超时 ⇒ 未停机。
  2. **不可判 ⇒ 保守当未停机**：读失败/原因不明/超时 ⇒ 不释放槽位、保持 `active` 并报错；`cancel` 证据不足 ⇒ **整单拒绝**（不墓碑、不放槽）+ 留痕（`cancel_refused` 事件，含 `forced_available`）。
  3. **授权重验**（`claim_gen` 锁内重验，同一 `.role.lock` 临界区）：条目存在、`claim_gen == G`、状态为预期值（suspend: `active`；cancel: `active`/`dispatching`/`suspended`（`suspended` 见 D13.1））；任一不符 ⇒ 不作终态翻转/不释放、返回授权类拒绝（授权类优先于证据类）；`idle` ⇒ 幂等 no-op（`slot_already_released`）。
  4. **`cancel_pending` 钉住**：证据类拒绝且 `claim_gen` 未变时钉住；被钉住条目**不得被 reconcile 自动放行**（挡后门）；授权类拒绝不钉住。⚠ **D13.1 窄化**：钉住仅适用于**占槽**条目；`suspended` 条目的证据类拒绝**不钉** `cancel_pending`（本就不占槽 ⇒ 无槽可钉），`cancel_refused` 审计行须如实记录「未钉住」的原因（**不得**写成「归属在停机窗口内已变更」——该情形 `claim_gen` 未变）。
  5. **`NotFound`（session 已删）特例**：正面证据，不做代号校验、不做停机等待，按 `ADR-front-multi-backend` D12 矩阵处置（避免死槽）；不得因无法定位工作目录抛错。
  6. **per-call `force` 保留为唯一强制放槽出口**：`cancel({force:true})` 只跳过**证据门控**、不跳过授权门控；每次显式（非环境变量）、须先向用户说明「该后端可能仍在写这个工作树」、落 `cancel_forced` 审计；**墓碑 ≠ 已停机**（force 路径只保证槽位已释放）；取消 force 会砖死工作树、不能宣称功能对等（沿用 stop 三篇 K0 取舍）。
  7. **suspend 判定分支**：`dispatching`（未确认消费）⇒ 拒绝（只可 cancel）；`tombstone` ⇒ 拒绝（终态）；当前无活跃 execution ⇒ 幂等 no-op（仍走停机确认）。
  8. **进程内准入守卫**（`front-stop-confirmation` D2/B1 决策本体）：停机确认窗口内（`interrupt` 前置上、`finally` 清理；按 owner token + 引用计数、不落盘）同进程对同一 `workRoot` 的新准入（`dispatch` / `dispatch(resume)` / 同步 `delegate`）一律拒绝；释放槽位后复检判活，命中即落 `stop_raced` 留痕（不得假装已关）；守卫随停机语义一并下沉 build 侧。
- **front 可见契约（D3 控制面映射，结果枚举 `{accepted,succeeded,rejected,unsupported,unknown}`）**：
  - 成功停机并释放（`suspend`/`cancel`）⇒ `succeeded`（⚠ `cancel` 的 `succeeded` 以**终态 tombstone 达成**为准，**不以本次是否放槽为条件**——D13.1）；
  - `cancel({force:true})` 成功 ⇒ `succeeded`（仅释放），对应 D2 汇报 `verification=unknown` 且必带风险文案（不得呈现为「已停机」）；
  - 证据不足/授权类拒绝 ⇒ `rejected`（带用户级摘要；有 force 出口时提示，不暴露内部 reason 码）；不可判/陈旧/部分 cancel ⇒ `unknown`；不支持的动作 ⇒ `unsupported`；
  - 终态后重复控制幂等（返回同结果）；旧内部 reason 码、`cancel_pending`/`claim_gen`/`stop_judge` 等不进入 front 契约（过渡期按旧 ADR 呈现）。
- **失败语义**：见上（不伪装成功；不因「看起来不忙」放槽）；`interrupted`/`vanished`/cancel/forced cancel 的信封映射见 D6。
- **回滚点**：回退 build 侧停机/取消承接件；过渡期旧停机 ADR 仍为行为真源。

### D6 交付证据 → 用户级信封映射

- **归属方**：build adapter。
- **front 可见契约**：字段与枚举以 `docs/front-user-interface-contract.md` 为**唯一权威命名处**（本 ADR 不复写完整字段表，只列最小映射）：必需字段含 `schema_version`（=**3**（D13.2；原 =2 随 `ADR-front-contract-details` 生效）；`1`/`2` ⇒ fail-closed，未知/更高 ⇒ fail-closed；以契约文档为唯一权威命名处）、`user_outcome`/`terminal`/`summary`/`decisions[]`/`open_questions[]`/`risks[]`/`needs_user_decision[]`/`verification`/`provenance`/`observed_at`（必需；缺失/非法 ⇒ 失效呈现）；`as_of` **可选**（缺省 = `observed_at`；存在则须合法）。未知字段忽略、不参与逻辑；信封是数据不是授权。
- **最小映射**：`succeeded∧verified→completed/verified`；`unverified`/`no_work_evidence→partial/unverified`；`failed→failed`；`unknown/读失败→verification=unknown`（不得标 `completed/verified`）；`not_applicable` 仅用于无交付场景。
- **`delivery_evidence`（D13.2）**：`delegate`（submit+wait）的 D2 信封可带 `delivery_evidence`（object | null，可缺省 = 不可用；**只出现在 `delegate` 的 `envelope` 内**）；字段类型表与命名以 `docs/front-user-interface-contract.md` 为准（类型/口径见 D13.2）；**校验器职责** = `validateEnvelope` 新增该字段分支（存在且非 `null` ⇒ 须为 plain object 且子字段合规 ⇒ 非法 fail-closed；**既有 v2 字段的校验口径不变**）；不含 `session_id`/`run_id`/`node_id`/`role_class`/`pipeline_check`/`supersedes`/旧 reason 码。
- **中断/终止映射（不得凭 outcome 字符串独立判定；须结合控制意图、task generation 与登记态）**：
  - `interrupted` 来自 **suspend**（可续）⇒ D3 `suspended`；若发 D2 阶段信封则 `terminal=false`（不得映射为终态失败）；
  - `interrupted` 来自 **cancel / force / tombstone**、`vanished`（后端已删）、用户 `cancel`（含 force）⇒ 不得映射为 `completed`；最小映射 `terminal=true`、`user_outcome=failed`、`verification=unknown`（存在可验证交付证据时按 `partial`/`unverified` 映射），必带证据字段与用户级摘要；force 路径须带「槽位已释放但未确认停机」风险文案；
  - 中断原因/归属无法判定 ⇒ D3 `unknown`（不得猜测并生成终态信封）。
- 继承 `ADR-delegate-delivery-evidence` 措辞义务（不得当完成、不得断言「没有产出」，须带证据字段并问用户重试/换做法）；继承 `ADR-delegate-committed-change-evidence` 的 A/U 归因口径（A=可归因已交付证据，U 仅报告、不得计入可归因交付证据）。
- **`provenance` 正向信任链**：adapter 默认只能写 `backend_self_report`；`host_observed` 仅由 host/插件依据宿主侧观测证据（git 归因/宿主落盘证据/执行记录）写入，由宿主证据提供方决定是否升级；证据不可判 ⇒ 保持 `backend_self_report` 或 `verification=unknown`（不得升级为 verified）；backend/adapter 自报 `host_observed` 无效。
- **失败语义**：字段缺失/枚举冲突/非法时间戳 ⇒ fail-closed（`unknown`/不呈现为有效；枚举冲突：`terminal=true` 且 `needs_user_decision` 非空、`user_outcome=needs_user_decision` 且 `needs_user_decision` 为空、`verification=not_applicable` 且 `user_outcome∈{completed,partial}`）；`observed_at` 缺失/非法 ⇒ 失效呈现；`as_of` 缺失合法（缺省同 `observed_at`）。
- **回滚点**：回退 adapter 映射件，恢复旧 front 结果呈现。

### D7 登记 / 审计面归属

- **归属方**：承接 `ADR-front-user-interface-boundary` D3.6 —— `pair.json` / `ledger.jsonl` 单写者与 `.role.lock` 锁协议**仍归 front 侧插件**；build adapter 只做协议边界（过渡期经单写者 API 参与准入仲裁，见 D4），不接管登记/审计写面；目标态是否迁移登记面另案决定。
- **front 可见契约**：登记/审计不改 D2/D3 字段；不因 build adapter 引入新增 front 可见状态。
- **失败语义**：登记面写入冲突/锁失败沿用既有 front 插件 fail-closed 行为；adapter 不得绕过单写者直接写 `pair`/`ledger`。
- **回滚点**：不涉及迁移 ⇒ 回退 adapter 即恢复原状。

### D8 内部形态不预裁定与同构要求

- 不裁定 build 内部编排形态（build↔build 编排 vs architect/planner/builder/verifier 作 subagent）；两种形态都必须对 front 的 D2/D3 面产生**同构**结果（由双协议 contract test 与双后端 behavior test 验证）。
- 非 build backend 走同一 D2/D3 协议面；front 不按 backend 名/kind/旧 reason 字符串特判。
- **V14 触发时点（2026-12-28 裁定）**：V14 是**条件不变式**（引入哪种 build 内部形态，哪种形态对 front 的 D2/D3 面就必须同构），不是「必须先造出第二种内部形态才能用第一种」的线性前置。本 change 范围只含一种 build 内部形态 ⇒ V14 在本 change 保持 `[ ]`，移出本 change 切换阻塞，由「任一第二内部形态接入 front」的具名另案以 V14 为前置门槛闭合（另案承接见 proposal AC-9b；backlog slug `build-internal-form-isomorphism-v14`）。

### D9 过渡期、切换门槛与回滚

- 复述 `ADR-front-user-interface-boundary` 过渡期声明：本 ADR Accepted **且** build adapter 功能对等 **且** 双协议 contract test 通过之前，front 行为仍完全按既有 Accepted ADR（含停机证据门、槽位/owner-kind、切换四步与旧 reason 码）；本 ADR 不授权移除/绕过旧路径。⚠ 2026-12-28 裁定：原「旧 `pipeline_check` 判定呈现」改读作「内部管线/join/门禁判定结果的用户级协议投影（不含 `pipeline_check` 标识）」（见下方功能对等清单与分面两阶段）。
- **功能对等最小清单**（adapter 必须覆盖的旧 front 可见行为）：内部管线/join/门禁判定结果映射到 D3 `state`/控制结果或 D2 `user_outcome`/`verification`/`summary`（用户级摘要），**不向 front 暴露** `pipeline_check` 工具、`pipeline_check` 字段或 `run_id`（2026-12-28 裁定 N/A 修订：机制 `not-implemented`、front 从无旧 `pipeline_check` 工具/字段行为可对等，机制归既有另案 `front-pipeline-orchestration`）；停机证据门/停机与槽位释放/切换四步行为 + **D5 八项最小安全不变量（含停机确认窗口内进程内准入守卫）**；槽位/owner-kind；**唯一原子准入点（过渡期 pair/`.role.lock`，adapter 经单写者 API 参与）**；同步 `delegate`=submit+wait 与 `dispatch`=submit 映射；`outcome`/state/reason 旧→新枚举映射（含 `interrupted`/`vanished`/cancel/forced cancel）；task generation/terminal latch；交付证据呈现（`unverified` 措辞义务）。
- **双协议 contract test 最小清单**：以 `docs/front-user-interface-contract.md`（唯一权威命名处）与既有 `tests/front-contract.test.ts`、`tests/front-boundary-guard.test.ts`（V01/V07）为基线，再增加 build adapter 特定用例（不得另写与规格漂移的第二份清单）：
  - 权威契约既有覆盖：D2 `schema_version` 必备/未知版本 fail-closed、缺字段/枚举冲突 fail-closed、未知字段忽略、`observed_at` 必需、`as_of` 可选（缺省=observed_at）；D3 submit `accepted`（带 handle）/`rejected`（无 handle、不排队）、状态/控制结果枚举、幂等、句柄归属失效、能力协商（`unsupported` 不伪装成功）、陈旧⇒`unknown`、终态后重复控制；
  - build adapter 特定：front V07 双后端场景（build adapter + 非 build mock：不支持 suspend / 部分 cancel / 状态陈旧 / unverified 完成 / 授权答复过期 / 恶意扩展字段含授权文本不生效）；task generation/terminal latch（任务 A 终态→同 session 执行 B→查 A 仍 `terminal`）；同一 `interrupted` 证据的三夹具判别（suspend-interrupted ⇒ `suspended`/`terminal=false`；cancel-interrupted ⇒ 终态 failed；来源不明 interrupted ⇒ `unknown`）；新 adapter×旧 `dispatch` 争同树；两 adapter 争同树；活跃写入者未排空时回滚；证据不足且 force 不可用；省略 `as_of` 应通过而缺 `schema_version` 应 fail-closed；`host_observed` 写权负向；跨 adapter worktree 互斥与陈旧回收。
  - **场景验收层级规则（2026-12-28 裁定，防假同构）**：上述六类场景的断言须分层并如实标注，**禁止**用未接线纯函数 / 手写 `adapterSide` 字面量 / mock 自比（两侧取同一 mock 输入）充作两侧同构 `toEqual` 证据：① **adapter 能力差异**（如 build adapter 支持 suspend 而不产 `unsupported`）：验「backend 返回该结果时 front 不伪装成功」，对协议消费口测，须标为能力差异场景、**不得冒充 build 公开入口也产出该结果**；② **front 对协议刺激的无差别呈现**（如陈旧 `observed_at` ⇒ `unknown`）：用同一协议刺激直接测 `present`/`isStaleObservation`，不要求 adapter 伪造；③ **Phase B 未实现协议能力的闭环**（部分 cancel 的映射口径收敛、授权答复过期所需的 `needs_user_decision` 交付/决策链）：归 Phase B / 后续实现批，不得仅凭纯核断言宣告闭环。
  - **通过信号** = 上述测试全绿 + 非 build mock 与 build adapter 同构（同构证据须按上方「场景验收层级规则」分层，不得以纯核/自比充数）；执行者/产物位置由后续 change 定义并留档。
- strangler 顺序（**分面两阶段，2026-12-28 用户确认**）：**Phase A（异步 D3 分面：`dispatch`/`sessions`/`suspend`/`cancel`）** 与 **Phase B（同步 `delegate` 切 D2 信封 + 最终 readiness）** 分开适用；Phase B 按原顺序「本 ADR 签批 → build adapter 功能对等 → 双协议 contract test → front 切换 → 按 D6 影响矩阵逐份修订/取代旧 ADR」（**原全 front 目标字面保留为 Phase B 判据**）。
  - **Phase A 顺序追认（2026-12-28 用户追认）**：`f1efb58` 在用户 B2 授权（本切面批不含同步 `delegate`）下先行落地异步 D3 分面，早于 D9 单线顺序 ⇒ **事后追认该既成事实、不回滚 runtime**（现有清单执行会致 prompt/runtime 错位或删光异步工具面，见 V25 与 readiness §8.2 AC-7）；**追认 ≠ AC-6 已达标** —— Phase A 证据补齐清单（AC-2 入口用例、AC-3 真实工具入口 + 真 git worktree、V20 `controlShapeOrUnknown` 键集与注入判别、V26 并发/force 负向）未闭前 AC-6a 保持 `[ ]`，追认不豁免任何 Phase A 补证（改 `controlShapeOrUnknown` 须同批重切 `build-side-orchestration.json` 受影响 `find` 锚点并按 V8 drill 回填，见 readiness §8.5 3a）。
  - **Phase A 分面判据 vs Phase B 全 front 判据**：V02/V04/V20/V21 的**原全 front 字面不变**（含同步 `delegate` / `prompts/front.md` 同步面）⇒ Phase A 只验异步 D3 面，未满足点在 Phase B 验收前保持 `[ ]`；Phase B 门槛另须 D12 前置（输入编译 + 持久化另案结论落地）与 D13.2 宿主证据提供方前提（`host_observed` ⇒ `verified` 升级落点）。
- 回滚：先停止新提交并排空/确认活跃写入者 → 按 build adapter 修改面回退 → 恢复旧 front 协议呈现（front ADR D9）；过渡期路径未被移除 ⇒ 回滚无损；不得在活跃写入者未排空时直接回滚（否则双写者）。⚠ **语义前提（2026-12-28 裁定，AC-7）**：切换回滚的判据是「回滚后 prompt / runtime / 守卫一致」；现行 `.rddf/rollback/build-side-orchestration.json` 未回退 `prompts/front.md`·`plan.md` 且会还原发现错位的守卫 ⇒ **AC-7 修复前禁止拿现有清单执行纠偏回滚**（见 V25 与 readiness §8.2 AC-7）。 **（2026-12-28 六轮注记：上述 prompt/守卫缺口已由 `7f957fe` 闭合、A0 已由 `4564aaf`/`166c1bd` 闭合；针对旧清单的回滚禁令对现行清单解除；真执行仍须先过 `drainGateProblems` 排空门；V25 已恢复 `[x]`）**

### D10 D6 影响矩阵承接（逐条落点）

> 落点口径：**本 ADR Dn = 语义真源**；**后续具名 change/文档 = 机制真源**。机制落点未落盘（change 未立项/文档未写）前，不得宣称对应旧 ADR 已被完整承接；过渡期旧 ADR 仍为行为真源。

| 受影响项 | 落点类型 | 切换前行为真源 | 切换后真源（语义 / 机制） | 回滚点 |
|---|---|---|---|---|
| `ADR-front-engineering-pipeline-handoff` | 本 ADR 承接后修订/取代 front 消费面 | 该 ADR | D1/D2 语义；机制：后续具名 change（待立项） | 回退 build adapter，恢复旧 ADR |
| `ADR-front-pipeline-orchestration` | 本 ADR 承接后下沉/取代 | 该 ADR | D2 语义（内部管线/join/门禁判定结果的用户级协议投影，**不含 `pipeline_check` 标识**，见 D9 功能对等清单）；机制：已具名 proposal `openspec/changes/front-pipeline-orchestration/`（已归档 2026-12-30；`openspec/changes/archive/2026-12-30-front-pipeline-orchestration/`）（机制未实施、registry `exempt/not-implemented`）。⚠ 2026-12-28 裁定：该另案若实施其拟新增的「第 6 工具」`pipeline_check`，须先另案裁定与 D12/V20 五工具闭集、D2 禁暴露 `pipeline_check` 的冲突。**✅ 2026-12-29 另裁已闭合（用户裁决 B′）**：**不设 front `pipeline_check` 工具** —— C 修订为 build 内部 checker core（+ build 侧 CLI），D1/D2/D4/D5/D6 内核归属 build 内部，front 仅消费既有 D3/D2 用户级投影；`opencode.jsonc` 五权限 / `plugins/delegate.ts` 五注册面 / `prompts/front.md` / 棘轮基线**零改动**（见 `docs/adr/ADR-front-pipeline-orchestration.md` 修订行） | 同上 |
| `ADR-front-multi-backend` | 需新 change 修订消费面 | 该 ADR | D3/D4 + 上位 D3 语义；**D13.1 取代其 D6.3 状态枚举表 `suspended` 行的出边（补 `→ tombstone`）与 D12 注记中「session 仍存在侧的 `idle`/`suspended` 仍是幂等 no-op」**（⚠ D12 矩阵「**已删** + `idle`/`suspended` ⇒ 置墓碑落 `vanished` 行」**不变**）；机制：后续消费面修订 change | 回退 adapter 与消费面修订 |
| `ADR-backend-handoff-role-class` | 需新 change（`role_class` 入 build 内部） | 该 ADR | D3 语义；机制：后续 change | 回退该修订 |
| `ADR-front-stop-confirmation` | 本 ADR 承接后下沉 | 该 ADR | D5 语义；机制：后续具名 change（待立项） | 回退 adapter，旧停机路径仍在 |
| `ADR-front-cancel-release` | 本 ADR 承接后下沉 | 该 ADR | D5 语义；**D13.1 取代其 D1⓪（授权前置）/ D4（`force` 的墓碑条件）/ 现行 D7「已知行为与 backlog」表行与其 F12·F13 判据 / 实现约束 5（`idle`/`suspended` 早退仍在 ⇒ `cancel` 得 `slot_already_released`）中的 `suspended` 一支**（⚠ 该篇**现行 D7 标题是「已知行为与 backlog」**——原提案「对不占槽条目也墓碑」的 D7 早已放弃并改写为该表 ⇒ 取代的是**现行表行**）；`idle` 一支不变 ⇒ backlog `cancel-idle-tombstone` **未闭合**；机制：后续具名 change（待立项） | 同上 |
| `ADR-front-stop-ownership` | 本 ADR 承接后下沉 | 该 ADR | D5 语义；**D13.1 取代其 D1/S5 的 `suspended` 一支**（旧 S5「`idle`/`suspended` ⇒ 幂等 no-op」中 `idle` 一支不变；**同篇「空闲后端的 `cancel` 是纯 no-op」的机制解释在目标态 D3 路径对 `suspended` 失效**——严格模式「不得建议非 force cancel」结论不变；过渡期 legacy 路径仍如此）；机制：后续具名 change（待立项） | 同上 |
| `.rddf/state/adr-front-agent-redesign.md` | 需新 change 重述受影响条款 | 该文档 | 保留交互内核定位语义；机制：后续 change | 不改旧文档 |
| `ADR-front-knowledge-capability` | 部分取代 D4 白名单（+plan / librarian 保留）+ 用途不变式；D5 ledger schema/两行制另案 | 该 ADR | 上位 D4.2/D4.4 + 本 ADR D7 语义；机制：后续 change | 另案未做 ⇒ 不动 |
| `ADR-front-delegated-decision-authority` | 另案（去 build 耦合） | 该 ADR | `task_handle` + 用户级摘要语义；机制：另案 change | 另案未做 ⇒ 不动 |
| `ADR-front-contract-details` | 需新 change（**D13.2 取代其版本取值**：信封 `schema_version` 由 2 升 3；其 V05「`SCHEMA_VERSION === 2`」**与第三分句「本次不引入 D2 原则项之外的新字段」**均与 D13.2 冲突 ⇒ 须随消费面修订改写） | 该 ADR（v2 语义） | D13.2 语义（v3 + 可选 `delivery_evidence`）；其 D2 原则（必需字段集合 / 不可用语义 / fail-closed / token `v1` 形态）**继续有效**；机制：后续具名 change（契约文档 + `lib/front-contract.ts` 校验器） | 回退契约/校验器/adapter/消费方到 =2（D13.2 回滚点，**须三处同退**） |
| `ADR-delegate-delivery-evidence` | 本 ADR 承接消费面映射 | 该 ADR | D6 语义；机制：后续具名 change | 回退 adapter 映射 |
| `ADR-delegate-committed-change-evidence` | 本 ADR 承接消费面映射（A/U 口径） | 该 ADR | D6 语义；机制：后续具名 change | 同上 |
| `ADR-host-control-state-evidence-isolation` | 另案修订（判定对象随职责迁移）；新 lease/状态文件须纳入其证据隔离评估 | 该 ADR | 另案未做 ⇒ 原判据照旧 | 另案未做 ⇒ 原判据照旧 |
| `ADR-plan-delegate-engineering-session` / `plan-multi-session-collaboration` / `plan-synthesis-offload` | 不动（plan 内部机制不变） | 各 ADR | 各 ADR | 不触发 |
| `ADR-canonical-root-normalization` / `ADR-build-concurrency-budget` / `ADR-commit-verification-gate` | front 消费面撤出 = 需新 change | 各 ADR | build 内部继续适用；机制：后续消费面修订 change | 回退消费面修订 |
| front 侧资产（`prompts/front.md`、`opencode.jsonc` 能力投影与守卫、`docs/front-delegate-architecture.md`、`lib/delegate-core.ts` ALLOWED_AGENTS、`tests/front-boundary-guard.test.ts`） | 需新 change（切换批同步） | 现有文件 | D2/D3 协议语义；机制：后续切换批 change | 回退该批修订；⚠ **回滚清单锚点须同批重切**：`prompts/front.md` §八 被 `.rddf/rollback/front-user-interface-boundary.json` 逐字 `find` 锚定（「`find` 恰好命中 1 次」是机械判据）⇒ 该批改动不同步重切锚点 ⇒ `tests/rollback-manifests.test.ts` 必红 |
| **D2 契约面资产**（`docs/front-user-interface-contract.md` 唯一权威命名处 + `lib/front-contract.ts` 校验器 `SCHEMA_VERSION`） | 需新 change（**G-1 内部原子提交**：契约文档升 `schema_version=3` + 增可选 `delivery_evidence`；校验器 `SCHEMA_VERSION` 2→3 **并新增 `delivery_evidence` 校验分支**；**全部 D2 生产者**（含 adapter 的信封构造与 wait 超时兜底）+ 消费方 + 测试夹具**同一提交**落地） | 现有文件（=2） | D13.2 语义（=3）；机制：后续具名 change（⚠ 旧注册路径**不调用** `validateEnvelope` ⇒ 该升版**不改变过渡期 front 行为** ⇒ **可先于切面落地**，不必与切面同批） | 回退该批修订（`SCHEMA_VERSION=2` + 去 `delivery_evidence` + 生产者**三处同退**）；⚠ `.rddf/rollback/build-side-orchestration.json` 逐字锚定 `submitAndWaitBuildTask` 段（含 `schema_version: 2` 兜底）与 `mapCancelPayload` 段 ⇒ 实现批须**同批重切锚点** + 同批重跑 drill 并回填 `registry.json` 的 `last_drill`。⚠ **2026-12-27（D12 收口批 · Task 7）**：`lib/front-contract.ts` 的**机制归属**归 build/delegate 侧共享核心（D12 前置 1/2 起被 `lib/delegate-async.ts` / `lib/build-adapter.ts` 导入）⇒ 前端机制（`front-user-interface-boundary`）回滚面**不得删除该文件**（已撤其 `delete`）；当前作为共享核心保留、**不由** front 清单删除；后续退役须由显式承接它的清单在 `delete` 中列明（**当前 build 侧清单尚未列它**） |

### D11 明确不做

不做通用工作流引擎 / DAG 调度器 / 持久 run 状态机；不做任意 backend 并行聚合（沿用 `ADR-front-multi-backend` D5）；除 build adapter + mock 外不先实现其它 adapter；不改 `grants`/`auto_switch_window`/commit 验证门；不做不可逆动作授权；不迁移 `pair`/`ledger`/`.role.lock` 写面。

### D12 front 切换批（Task 5）接口口径（2026-12-24 用户确认：全量对齐 D3 路径）

> 本 D 定 Task 5 的**前置与机制落点口径**，在 D1–D11 + 上位边界 ADR 内；**D3 字段与枚举不变**；**D2 只新增 `delivery_evidence` 并升 `schema_version=3`**（D13.2；原口径「不升 `schema_version`」已被取代）；不改登记/审计写面（`pair`/`ledger`/`.role.lock`）。

- **前置 1 — 用户级输入编译（build adapter 侧，D1）**：front submit 输入面（`dispatch`/`delegate`）= **用户级载荷** + **用户授权/确认面**：
  - 用户级载荷：`project_dir`、`task`（用户原话）、`goal`、`acceptance`、`idempotency_key`（可选，契约字段）。
  - 用户授权/确认面：`grants`（后端工具权限预批，须经 `question` 取得用户同意后由 front 传入）、`remove`（完成后删除工程 session，须用户确认）——**沿用 `ADR-front-delegated-decision-authority`**：授权只能来自用户、信封/后端文本不构成授权；**不得**由 adapter 从用户原话编译/派生；本批**不改 `grants`**（D11/V16 不变）；其切换后传递路径（front 取得确认后经 adapter 授权传递入口，或 D2 `needs_user_decision` 通道落点）由实现批定义并测试；若判定 `grants`/`remove` 语义须随切换迁移 ⇒ 另案修订 `ADR-front-delegated-decision-authority`，不在本 D 裁定。
  - build 内部字段**不再进入 front 可见入参 schema**，由 adapter 按用户级载荷编译/派生（产物 = build 内部 brief/plan/scope/`role_class`/`base`/`goal_key`/`plan_ref`/`agent`/`constraints` 等）：`agent`、`scope`、`constraints`、`role_class`、`base`、`goal_key`、`plan_ref`、`resume_session`。`role_class` 选择归 adapter（满足 D3「front 不选择 `role_class`」）；`goal_key` 由 adapter 派生，**不得**静默复用为 D3 `idempotency_key`（缺 key 按契约不承诺去重）；编译算法属 build 内部（D1/D8），实现批须给出可测试编译入口（输入→brief/plan 映射）与不可受理拒绝分支（⇒ submit rejected，无 handle、不排队）。
- **工具面（保留 5 工具名；身份与返回并集）**：`delegate` / `dispatch` / `sessions` / `suspend` / `cancel` 保持原名，**不新增** `task`/`status` 工具。公开任务身份 = opaque `task_handle`（D3.2）；`suspend`/`cancel`/`sessions` 单任务查询以 `task_handle` 为入参，由 adapter 经映射（`handle ↔ session_id/dispatch_id/generation`，仅 adapter 持有）解析内部标识；front 输入/输出**不出现** `session_id`/`run_id`/`node_id`/`role_class`/`pipeline_check`/`supersedes`/旧 reason 码。
  - `dispatch` = D3 submit：accepted ⇒ `{result:"accepted", task_handle}`；rejected ⇒ `{result:"rejected", reason}`（无 handle、不排队）。**post-submit 未知分支**：一旦已占槽或投递结果未知（无法证明未排队/未占槽）⇒ **不得**返回 `rejected`；已建立任务的返回 accepted + `task_handle`（后续 status 呈现 `unknown`）；只有已完成可证明补偿（释放/未排队）时才可 rejected。
  - `delegate` = submit+wait 复合便利（不废除）：submit rejected ⇒ `{result:"rejected", reason}`（**不**伪造 D2 信封）；submit accepted ⇒ wait：返回**含 D2 信封的复合结果** `{result:"accepted", task_handle, envelope}`（`envelope` = D2 信封，必需字段齐；`delivery_evidence` 位于 `envelope.delivery_evidence`——D13.2）；wait 未知/超时 ⇒ `envelope` 的 `terminal=false`、`verification=unknown`，且 `envelope.delivery_evidence` **非 `null`**（子字段按 D13.2 表齐全）并满足 `envelope.delivery_evidence.still_running === true`、`envelope.delivery_evidence.no_work_evidence === false`（fail-closed，不伪装完成），**顶层 `task_handle` 保留**（不得丢失追踪入口）。
  - `sessions` = 只读状态面（D3 status 载体）：无参 = 本 front session 任务名册；带 `task_handle` = 单任务状态；输出 `{task_handle, state(accepted|running|suspended|terminal|unknown), observed_at, 用户级摘要}`。
  - `suspend`/`cancel` = D3 控制动作：结果 ∈ `{accepted,succeeded,rejected,unsupported,unknown}`；`cancel({force:true})` 保留（每 call 显式；须先向用户说明该后端可能仍在写该工作树；成功 ⇒ `succeeded` + 风险文案，对应 D2 `verification=unknown`）；证据不足且 force 不可用 ⇒ `rejected`；未知/伪造/截断/未知版本/跨会话 handle ⇒ `unknown`/`rejected` 不崩；终态后重复控制幂等。
  - `resume`：本批**不新增**用户可见 resume 入口（D3 控制动作闭集仍 `status`/`suspend`/`cancel`，不把 resume 加进 `CONTROL_ACTIONS`）；suspended 任务的恢复语义与入口**另案**（本批切换后 suspended 可 status 观察 / cancel 终止——`cancel` 对 `suspended` 的授权重验与停机证据门见 D13.1；旧 resume 能力在旧路径保留期内按旧入口）。
- **前置 2 — `task_handle` 映射持久化（用户 2026-12-24 改判：另案）**：切换批**不**新建状态文件；映射持久化（含容量/失效策略、重启恢复、跨实例一致性）属**另案 change**，须先通过 `ADR-host-control-state-evidence-isolation` 证据隔离评估并过审稿。**实际切换（readiness 达标）依赖该另案结论并按结论落地**（结论为必须持久化 ⇒ 持久化落地为门槛项；结论为可不持久化 ⇒ readiness 须登记失效域与活跃孤儿的安全恢复 runbook，不新建写入口）。
- **切换门槛与证据**：门槛 = D9 三项（本 ADR Accepted ✅ + adapter 功能对等 + 双协议 contract test 全绿）+ 本 D 前置（输入编译 + 持久化另案结论落地）。readiness 证据落 `.rddf/reviews/front-switch-readiness.md`：逐项列「功能对等项 → 实现文件/函数 → commit → 执行命令 + 退出码 → 正向/负向用例」；须含工具层运行时接线验收（现 Task 1–3 仅纯核/准入/契约层，AC-1/AC-2/AC-3 未勾 ⇒ 尚不达标）。证据齐 + oracle→critic 审 + 用户签批前不得声明切换达标（AC-1/2/3、V02/V04、V20–V27 保持未勾）。上述门槛 = **Phase B / D12 最终 readiness** 的判据；Phase A 异步分面只验其分面证据（见下条），不构成 readiness 达标。
- **分面两阶段与 2026-12-28 裁定（用户确认 oracle 5 条裁定）**：① **Phase A** = 异步 `dispatch`/`sessions`/`suspend`/`cancel` D3 分面（现行；B2 授权 + D9 顺序追认）；**Phase B** = 同步 `delegate` 切 D2 信封（**原全 front 目标字面保留**；AC-1b/AC-6b 保持 `[ ]`）。② **`pipeline_check` N/A**：机制 `not-implemented`、front 无旧可见行为 ⇒ AC-1 该子项裁定 N/A，真源改读作内部管线/join 判定结果的用户级协议投影（不含 `pipeline_check` 标识），机制归既有另案 `front-pipeline-orchestration`；**不实现 `pipeline_check` 工具**。③ **本轮收口定义**：只确认未达标台账 + 完成真源口径修订；**D12 readiness 继续保持未收口**（本轮不签 readiness 达标签批）。④ **切换回滚与存量退役分离**：V25 改绑定 AC-7 修复后的 Task 5 切换回滚清单；G1 `delegate-slot-kernel` / G2 `delegate-knowledge-delivery` 的 7 条 `proving` 为另案存量退役债（按 `ADR-rollback-manifest-enforcement` M10 处理，**不作 V25 drill 对象**）；AC-10 按原文解耦（前半句主语 = 本 change 新落地机制；后半句 = D10 留机制落点）。⑤ **AC-9 拆分**：AC-9a（非 build mock 同构 + D9 场景行为，**留切换门槛内**，仍 `[ ]`）/ AC-9b（V14 条件不变式另案承接，移出本 change 切换阻塞；V14 保持 `[ ]`）。
- **治理面与实施归属**：`prompts/front.md` §八 时态翻转与 §1–§7 条款迁移（受影响守卫对照表：旧守卫改写/退役 → 新守卫）、`opencode.jsonc`（实际落点 = 符号链接真源 `opencode.jsonc.opencode-go`）能力投影与 `tests/config-guards.test.ts` 守卫由 **architect** 写并 oracle→critic 留档；`lib/**` / `plugins/**`（含 `lib/delegate-core.ts` 的 `ALLOWED_AGENTS` 与内部字段投影）由 **builder** 实施。旧 ADR 消费面按 D10 在**切换之后**逐份修订（不本批顺手改）。
- **回滚**：回滚清单只支持 literal `find/replace` 与单条 find 长度约束（默认 `maxLen=2894`）⇒ Task 5 改动以**分块反向内容锚点**（每块 ≤ 上限、恰好命中 1 次）+ 删除新增文件表达；**不**采用「整文件快照恢复」（manifest 无此能力，须另案扩展；不得抬高本清单 maxLen 绕过守卫）；同批隔离副本 drill PASS 并回填 registry；回滚顺序沿用 D4（停止新提交/排空确认无活跃写入者 → 按 manifest 回滚 → 恢复旧 front 协议呈现）。⚠ 切换回滚的语义前提 = AC-7「回滚后 prompt/runtime/守卫一致」；V25 判据绑定修好 AC-7 后的 Task 5 切换回滚清单（见 V25）。

### D13 D12 缺口裁定（G-4 / G-1；2026-12-26 用户确认：均取选项 ①）

> 依据：`.rddf/reviews/front-switch-readiness.md` §4.1（G-1）/ §4.4（G-4）登记的「须 architect 裁定」。**改动面**：D5（⑤③ 授权状态集、⑤④ 钉住窄化、控制映射 `succeeded` 口径）、D6（`schema_version` 取值 + `delivery_evidence` 条目与校验职责）、D10（影响矩阵登记 **4 篇**已签批 ADR 的取代条款 + 契约面资产行）、D12（开头句 + `delegate` 出参句）、D13 本段、后果/代价、Verification（V26/V27）、选项对比表（K/L/M/N/O）；D3 字段与枚举不变；不改登记/审计写面（`pair`/`ledger`/`.role.lock` 单写者不变）；**旧 ADR 正文本批不改**（按 D10 于切换后逐份修订消费面）。

#### D13.1（G-4）`cancel` 对 `suspended` 条目的授权（保留 D12「suspended 可 cancel 终止」；**墓碑语义只作用于目标态 D3 控制路径**）

- **冲突（结构性）**：D12 承诺「切换后 suspended 可 status 观察 / cancel 终止」，而 D5⑤③（承接 `ADR-front-stop-ownership` D1/S5）把 `cancel` 的授权重验限定为 `active`/`dispatching`、`suspended` ⇒ 幂等 no-op ⇒ **不可实现**；且 D12 已撤回 resume 入口 ⇒ 暂停态成为「既不能恢复也不能终止」的死胡同。⚠ 死胡同比喻**限定于 `suspended`**（被显式 `suspend` 挂起、上下文可续却被撤掉 resume 的态）；`idle`（未占槽、本轮已结束未墓碑）在目标态仍是非终态 `accepted` + `cancel` 幂等拒绝 ⇒ 归 backlog `cancel-idle-tombstone`（**不在本裁定范围**）。
- **裁定**：把 `cancel` 授权重验的预期状态集**扩到 `suspended`**（D5⑤③ 的 `cancel: active / dispatching` 改读作 `cancel: active / dispatching / suspended`）；`idle` 不变（仍 `slot_already_released` 幂等 no-op——D5⑤③ 只保留 `idle` 分支）。
- **隔离要求（过渡期不变式；实现批必须满足）**：墓碑语义**只**作用于**目标态 D3 控制路径**（adapter 的 `controlBuildTask` → D3 `cancel`）；**当前注册给 front 的 legacy `cancel` 实现**（`plugins/delegate.ts` 注册的那一个）在切换前**逐字保持 S5**（`suspended` ⇒ `slot_already_released` 幂等 no-op、不墓碑、不放槽）⇒ ① D9 过渡期声明（旧 Accepted ADR 仍是行为真源）不被提前推翻；② **回滚无损**（回滚后旧 `cancel` 行为与回滚前一致）；③ 既有 legacy 用例（`tests/delegate-async.test.ts` AC12/AC13）**不动**。⇒ **两条路径必须行为隔离**（机制形态由实现批在本约束下选定：开关参数 / 拆内部共享函数 + 两个薄包装）。
- **机制落点（更正：不止一处；只扩 `expectedStates` 不生效）**：⚠ 以下为**起草时点的机制现状快照**（代码漂移后即 stale）⇒ **机制真源归后续具名 change**（本 ADR 只定语义与「必须同时处理哪些门」）。真正的门有三处（起草时点均在 `lib/delegate-async.ts`）—— ① `cancel` **入口预检**（条目状态已是 `idle`/`suspended` ⇒ 早退 `slot_already_released`，**在**证据门与授权重验之前）；② `releaseSlotAuthorized` 的**非占槽早退**（`idle`/`suspended` ⇒ `slot_already_released`，**在** `claim_gen` 比对与 `expectedStates` 集合判定**之前** ⇒ **只扩 `expectedStates` 不生效**）；③ 映射层对「未终止」的判定（legacy 映射把 `slot_already_released` 压成 `rejected` ⇒ 目标态须改判「真终止 ⇒ `succeeded`」）。⇒ 实现批须**同时**处理这三处 + 上条的隔离开关；**不得**全局改共享的早退集合（会连带改变 `suspend` 的判定顺序与 reason ⇒ 违反 `ADR-front-cancel-release` 实现约束 5「`suspend` 行为零变化」）。
- **「墓碑无出边」写面守卫（切换前置项；守卫落地前该承诺不成立）**：`claim_gen` 只挡「`cancel` 覆盖**已落盘的新认领**」，**不挡**「后续认领覆盖 `tombstone`」⇒ 若无写面守卫，旧 `resume` 路径（同步 `delegate(resume_session=…)` 与异步 `dispatch(resume)`）可把 `pair.json` 从 `tombstone` 覆写回 `active`/`dispatching` ⇒ 后端实际持槽在写，而 handle 的 terminal latch 已闭合、`sessions` 恒报 `terminal`、`cancel` 被 latch 短路 ⇒ **不可终止的幽灵写入者**（比原死胡同更严重）。⇒ 本裁定要求**墓碑为无出边**，守卫落点 = ① 槽位认领路径**在锁内**对 `tombstone` 条目直接拒绝（不 bump、不写 `dispatching`）；② 认领/状态回填路径**禁止**把 `tombstone` 覆写为非墓碑态；③ 同步 `delegate` 的 `resume_session` 校验**硬拒**墓碑条目并在认领锁内重验。⚠ **该守卫是切换批的前置项** ⇒ **在守卫落地前，「旧 resume 入口不可复活」不成立**（不得以现状代码宣称该保证）。
- **语义（写死）**：
  - `cancel` 打到 `suspended` 条目 ⇒ 与 `active` **同一条停机证据门**（`interrupt` + `waitStopped` 合取，基线在 `interrupt` 前取；证据不足 ⇒ `rejected`、**不墓碑**；`force` 仍只跳证据门、不跳授权门）⇒ 同一次 `.role.lock` 临界区内授权重验（条目存在 ∧ `claim_gen == G` ∧ 状态 ∈ `{active, dispatching, suspended}`）⇒ 置 `tombstone`（bump `claim_gen`，落 `cancelled` / `cancel_forced` ledger 行）。
  - **不是「释放槽位」**：`suspended` 条目本不占槽（`suspend` 已释放槽位）⇒ 本路径是 task generation 的**终态翻转（tombstone）**；`claim_gen` 快照与状态集仍挡并发认领/竞态（授权类拒绝 ⇒ 不墓碑）；「旧 resume 入口不可复活」**以上一条写面守卫为前提**。
  - **证据门分支口径（沿用 D5①，不得弱化）**：停机判据 = `wait` ＋ 判活为假 ＋ 水位线合取；`running0=false` 时**单实例下无附加要求** ⇒ `suspended` 条目（本就不在跑）**满足**停机判据 ⇒ 证据门可通过 ⇒ 裁定可实现；⚠ **多实例严格模式**（tripwire 命中 ⇒ `running0=false` 也要求水位线前移）下 `suspended` 条目**拿不到水位线前移**（已暂停 ⇒ 无新执行可停）⇒ 证据不足 ⇒ `rejected`（**不墓碑**）⇒ **该模式下「暂停后可终止」的**非 force** 路径仍不可达**（⚠ `force` 只跳证据门、**不跳授权门** ⇒ 目标态授权集含 `suspended` ⇒ `cancel({force:true})` **仍可达墓碑**；保守侧：不得为闭合缺口而放松严格模式；闭合需另案裁定）。该分支的用户级摘要**不得**表述为「后端仍在运行」——应表述为「**无法确认已停机**」。
  - 终态后重复控制幂等（`tombstone` ⇒ `succeeded`）；D3 控制结果枚举与映射不变（真实终止 ⇒ `succeeded`；`force` 成功仍带风险文案 + D2 `verification=unknown`）。
- **取代关系（取代流程已走；逐条列全）**：本裁定**取代**下列已签批 ADR 的**具体条款**（仅 `suspended` 一支；`idle` 一支与「已删 session」一侧均**不变**）。**取代的精确口径**：目标态 D3 控制路径的 `cancel` 授权重验预期状态集含 `suspended` ⇒ 对 `suspended` 条目**不再走「不占槽早退 no-op」**，而是与 `active` 同一条停机证据门（**单实例** `running0=false` ⇒ 证据门通过 ⇒ 置 `tombstone`；**多实例严格模式** ⇒ 水位线拿不到前移 ⇒ 证据不足 ⇒ `rejected`、**不墓碑**（非 force 路径仍不可达）；`force` 仍跳证据门不跳授权门 ⇒ 可达 `tombstone`）。`idle` 一支**不变**（内部仍 `slot_already_released` 幂等 no-op）；⚠ **目标态 D3 外部映射**对内部 `slot_already_released` 呈 `rejected` / `cancel_not_terminated`（不暴露内部 reason，见 D5 映射）；**过渡期 legacy 路径逐字不变**（`suspended` ⇒ `slot_already_released` no-op）：
  - `ADR-front-stop-ownership` D1/S5（「`cancel` 同样条件化 … `idle`/`suspended` ⇒ 幂等 no-op（`slot_already_released`）」）的 `suspended` 一支（含 D1 授权释放第 3 点「`cancel` 要求 `active` 或 `dispatching`」及其 reason 归属）；**同篇**「**空闲后端的 `cancel` 是纯 no-op**」表述的**机制解释**在目标态 D3 路径对 `suspended` 失效（该表述在 legacy 路径仍成立）；⚠ **结论面不变**：严格模式下**仍不得**建议用 `cancel`（非 force）释放空闲后端（对 `suspended` 也得 `rejected`），S14 的禁令继续有效；`idle` 一支与「判活为真」段的措辞前提均不受本裁定影响；
  - `ADR-front-cancel-release` D1⓪（授权前置：`idle`/`suspended` ⇒ `slot_already_released`）、D4（`force` 的墓碑条件：`active`/`dispatching` 才墓碑）、**现行 D7「已知行为与 backlog（本篇不改）」表行**（`idle`/`suspended` 保持幂等 no-op）与其 F12/F13 判据、**实现约束 5**（`releaseSlotAuthorized` 的 `idle`/`suspended` 早退仍在 ⇒ `cancel` 对不占槽条目得 `slot_already_released`）—— ⚠ 该篇**现行 D7 的标题是「已知行为与 backlog」**（原提案「对不占槽条目也墓碑」的 D7 早已放弃并改写为该表）⇒ 本裁定取代的是**现行表行**，不是「早已放弃的 D7」；
  - `ADR-front-multi-backend` D6.3 状态枚举表 `suspended` 行的出边（补 `→ tombstone`，按本裁定；原表只列 `→ active`）与 D12 注记（「`idle`/`suspended`（不占槽）条目仍是幂等 no-op」的 **session 仍存在**一侧）；⚠ D12 矩阵「**已删** + `idle`/`suspended` ⇒ `cancel` 置墓碑落 `vanished` 行」**不变**（已删是正面证据，不需停机确认）。
  - **过渡期旧 ADR 仍是行为真源**（D9）⇒ 旧 ADR 正文**本批不改**（按 D10 于切换后逐份修订消费面）；机制落点归后续具名 change。
- **回滚点**：还原 `cancel` 对 `suspended` 的幂等 no-op（旧实现即回滚点；因目标态与 legacy 路径隔离 ⇒ 回滚不波及 legacy 行为）。

#### D13.2（G-1）`delegate` 交付证据通道：D2 信封升 `schema_version=3` + `delivery_evidence`（含证据生产链与完成判据）

- **冲突**：D12 要求 `delegate`（submit+wait）返回 D2 信封，而 `schema_version=2` 信封**没有**交付证据通道（`ADR-delegate-delivery-evidence` D2 判定字段与措辞义务、`ADR-delegate-committed-change-evidence` D1 的 A/U 归因证据均无处承载）⇒ 保守给 `partial` + `verification=unknown`、`delegate` 工具面无法切。⚠ **且不止于「缺字段」**：现行 submit+poll 链路上 ① **正常完成到不了 D3 终态**（内部态 `active`/`idle` 一律映射为 `running`/`accepted`，只有 terminal latch 或 `tombstone` 才映射 `terminal` ⇒ 正常跑完的任务**不会**变成 `terminal` ⇒ wait 只能等满超时窗）；② **证据字段无人生产**（归因窗口游标与提交观测只存在于同步路径，异步条目完成后不落证据）⇒ **只升版本 + 加字段仍不能闭合 G-1**。
- **裁定**：`docs/front-user-interface-contract.md`（唯一权威命名处）的 D2 用户级结果信封**新增可选字段 `delivery_evidence`（object | null；缺省 = 不可用）** 并**升 `schema_version` 至 `3`**（`1`/`2` ⇒ fail-closed；未知/更高 ⇒ fail-closed 不变）。
- **证据生产与完成语义（写死；否则字段无处可填、信封恒 `partial/unknown`）**：
  - **完成判据**：wait 段的完成信号**不得**以 D3 `state === "terminal"` 为唯一依据（该态对正常完成不可达）⇒ 改为等待**本轮执行落定**（宿主侧 wait + 判活/本轮终态），并据此写死 D2 取值（三分支下 `delivery_evidence` **均须非 `null`** 且子字段按类型表齐全——`still_running` / `no_work_evidence` 是**子字段**，**不是** `envelope` 顶层键）：① **本轮落定且有窗口内交付证据** ⇒ `terminal=true`、`user_outcome=completed`、`verification=verified`（须 `provenance` 合规：D6 信任链 —— **`verified` 的升级落点 = front 插件侧的宿主证据提供方**（依据宿主侧 git 归因/落盘证据写 `host_observed`）；⚠ **该提供方未落地前，adapter 信封保持 `backend_self_report` 且 `verification` 按 D6 降级**（不得升级为 verified）⇒ **① 分支在该提供方落地前不可达**（⇒ G-1 的「解除 `delegate` 工具面切换阻塞」以该提供方落地为前提）；backend/adapter **不得**自报 `host_observed`（D6）），且 `envelope.delivery_evidence` 为非 `null` plain object（子字段按表齐全）；② **本轮落定但无可归因交付**（含 resume 后本轮零工作）⇒ `terminal=true`、`user_outcome=partial`、`verification=unverified`，且 `envelope.delivery_evidence.no_work_evidence === true`（措辞义务：`ADR-delegate-delivery-evidence` D2「不得当完成、不得断言没有产出」）；③ **仍在跑 / wait 超时 / 状态不可判** ⇒ `terminal=false`、`verification=unknown`，且 `envelope.delivery_evidence` 为非 `null` plain object（子字段按表齐全；未落定窗口的计数/集合字段**如实填当前窗口观测值**，不得伪造交付）并满足 `envelope.delivery_evidence.still_running === true`、`envelope.delivery_evidence.no_work_evidence === false`（**不得**写成顶层 `envelope.still_running` / `envelope.no_work_evidence`；D2.2「仍在跑不判定」）⇒ 超时后 **handle 必须保留**（front 仍可用 `sessions`/`cancel` 收口）。
  - **证据生产链（归因窗口）**：adapter 在 submit 占槽/投递**前后**捕获**本轮基线**（消息基线游标 + 提交观测水位；`ADR-delegate-committed-change-evidence` D1.5「窗口游标 / round 标识」为唯一凭据）⇒ wait 段落定后按**窗口**切片计算 A/U 与交付判定字段（**只看本轮**；上一轮产物不得进入本轮 A ⇒ 不得「洗绿」`no_work_evidence`）；**基线端点编码**：有 HEAD 可指 ⇒ `evidence_base`/`evidence_head` = sha + `evidence_basis="head"`；**unborn HEAD** ⇒ 两者 = `null` + `evidence_basis="no_head"`；**非 git 目录** ⇒ 两者 = `null` + `evidence_basis="no_repo"`（**不得**用哨兵串冒充「无 HEAD」——与「不可用 = `null`」一致；两种 `null` 情形**由 `evidence_basis` 区分**，不得靠 `scope_check`（unborn 与非 git 在该字段**同为** `unavailable`））。
  - **字段类型表（写死；命名权威仍在契约文档）**：

    | 字段 | 类型 | 口径 |
    |---|---|---|
    | `changed_files` / `out_of_scope_files` | `string[]` / `string[]` | 可归因集 A 的路径 / A 的子集（**越界结论只认本字段**） |
    | `changed_files_unattributed` | `string[]` | 不可归因集 U；**只报告**（不归责 / 不判越界 / 不据此回滚） |
    | `evidence_base` / `evidence_head` | `string \| null` | 窗口首/尾 HEAD 的 sha；**无 HEAD 可指时 = `null`**（**不得**用哨兵串——与「不可用 = `null`」一致） |
    | `evidence_basis` | `"head" \| "no_head" \| "no_repo"` | **区分载体**：`head` = git 仓库且 HEAD 可解析（base/head 均为 sha）/ `no_head` = git 仓库但 **unborn HEAD**（base/head 均 `null`）/ `no_repo` = **非 git 目录**（base/head 均 `null`）⇒ 承接 `ADR-delegate-committed-change-evidence` D1.3「unborn 与『非 git 目录』要能区分」 |
    | `scope_check` | `"ok" \| "unavailable"` | 范围核对**可用性**（**≠** 越界结论；**不**承担 repo-kind 区分——unborn 与非 git 在此**同为** `unavailable`） |
    | `host_outcome` | `string \| null` | 宿主侧结论；无 ⇒ `null` |
    | `no_work_evidence` / `still_running` | `boolean` / `boolean` | 无可归因交付 / 仍在跑（仍在跑 ⇒ **不判定**交付） |
    | `artifacts` / `write_tool_calls` | `number` / `number` | A 的**文件数**（**非数组**）/ 写盘类工具调用数（`shell` 不算） |
    | `model_switched` / `final_is_role_opening` | `boolean` / `boolean` | 根因信号 / 辅助信号 |

  - **形状规则**：`delivery_evidence` 非 `null` 时须为 plain object 且满足上表（**字段缺失/类型错/枚举非法 ⇒ fail-closed**）；未知子键**忽略**（与 D6「未知字段忽略」一致）；不可用 = `null`（**不得**空串/占位文本冒充）；⚠ **标志位必须存在**（`no_work_evidence` / `still_running` 等布尔子字段**不得靠省略键表达**——省略即触发上面的「缺失 ⇒ fail-closed」）⇒ 「不得给出 `no_work_evidence=true`」的唯一合法写法 = 取值 **`false`**（**不得**省略该键）。
  - **校验器职责**：`lib/front-contract.ts` 的 `validateEnvelope` **新增 `delivery_evidence` 分支**（存在且非 `null` ⇒ 须为 plain object 且子字段合规；非法 ⇒ fail-closed）；**既有 v2 字段的校验口径一律不变**（本裁定只**增**一个可选字段 + **升**版本）。⚠ 旧注册路径**不调用** `validateEnvelope` ⇒ 该升版**不改变过渡期 front 行为**（D9）。
  - **`delegate` 出参形状（写死）**：沿用复合结果 `{ result: "accepted", task_handle, envelope }` ⇒ `envelope` 为 D2 信封（含 `delivery_evidence`），**顶层 `task_handle` 必须保留**（超时/非终态时 D2 无顶层 handle ⇒ 否则 front 失去追踪入口）。⚠ 「`dispatch`/`sessions`/`suspend`/`cancel` 不带 `delivery_evidence`」对这四个**不产出 D2 信封**的工具是**无意义**表述 ⇒ **可机判**的表述 = 「`delivery_evidence` 只出现在 `delegate` 的 `envelope` 内」。
  - **非 build adapter**：同协议面 ⇒ 其 D2 信封同样用 `schema_version: 3`；`delivery_evidence` **省略或为 `null`**（**不得伪造归因字段**）⇒ 满足 V13 同构。
- **边界**：`session_id`/`run_id`/`node_id`/`role_class`/`pipeline_check`/`supersedes`/旧 reason 码仍不进 front 契约（V20 不变）；D2 信封仍是数据、不构成授权；`user_outcome`/`verification` 映射、`unverified` 措辞义务、`provenance` 信任链、`observed_at`/`as_of` 口径均不变。
- **对 D12 的修订（两处）**：① D12 开头的「不改 D2/D3 字段与枚举（不升 `schema_version`）」⇒ 改读作「**D3 字段与枚举不变**；D2 只新增 `delivery_evidence` 并升 `schema_version=3`（D13.2）」；② D12 的 `delegate` 出参句 ⇒ 改读作「submit accepted ⇒ wait：返回**含 D2 信封的复合结果** `{result:"accepted", task_handle, envelope}`；`envelope` 为 D2 信封（必需字段齐）⇒ `delivery_evidence` 位于 `envelope.delivery_evidence`；wait 未知/超时 ⇒ `envelope` 的 `terminal=false`、`verification=unknown`，且 `envelope.delivery_evidence` **非 `null`**（子字段按 D13.2 表齐全）并满足 `envelope.delivery_evidence.still_running === true`、`envelope.delivery_evidence.no_work_evidence === false`，**顶层 `task_handle` 保留**（不得丢失追踪入口）」。D12 其余不动。
- **取代关系（取代流程已走）**：`ADR-front-contract-details` 的**版本取值**（信封 `schema_version` 由 1 升 2、V05「`SCHEMA_VERSION === 2`」）被本裁定取代（2 → 3）；其 **V05 第三分句「本次不引入 D2 原则项之外的新字段」**与本裁定**冲突**（`delivery_evidence` 正是 D2 原则项外的新字段）⇒ 该分句须随消费面修订改写；其 D2 原则（必需字段集合 / 不可用语义（`null`，禁空串占位）/ fail-closed / token `v1` 形态 / 幂等与作用域键）**继续有效**——本裁定只**增**一个可选字段 + **升**版本，不动其余校验口径。`ADR-front-user-interface-boundary` D2（原则级字段集 + 「变更须升 `schema_version`」）⇒ 本裁定是**遵从**该原则，不与之冲突。**过渡期旧 ADR 仍是行为真源**（D9）⇒ 旧 ADR 正文**本批不改**（按 D10 于切换后逐份修订消费面）。
- **回滚点**：回退契约/校验器/adapter/消费方到 `schema_version=2` 并恢复旧 `delegate` 呈现（D4 顺序：先排空活跃写入者）；⚠ 回退**须经专门的反向锚点**（校验器 `SCHEMA_VERSION` + 生产者 + 契约文档三处同退），不得只退其一（否则契约文档与校验器版本撕裂）。

## 选项对比表

| 方案 | 结论 | 理由 |
|---|---|---|
| **A. build 侧自持编排 + build adapter 收敛到 D2/D3 两协议面** | 采用 | 用户接口稳定、build 内部可演进、非 build backend 可同协议接入；过渡期可 strangler 不空窗 |
| B. front 继续作为编排真源（维持旧 ADR 链） | 否决 | front 契约随 build 内部变动，业务知识错位，无法接入非 build backend |
| C. 引入通用工作流引擎 / DAG 调度器 / 持久 run 状态机 | 否决 | 超出需要且违背 `ADR-front-user-interface-boundary` D8；增加常驻状态与崩溃恢复面 |
| D. 把 build 内部协议直接暴露给 front | 否决 | 违反分层边界（D1/D6），用户接口随内部协议撕扯 |
| E. 各 adapter 各自持有单槽、无共享 worktree 互斥 | 否决 | 同一工作树可出现多个活跃写入者（破坏不变式） |
| F. 一次性 cutover（不等 adapter 对等/contract test） | 否决 | 无已证明承接者 ⇒ 控制/证据空窗；违反过渡期声明 |
| **G. build 持策略；过渡期准入仲裁复用既有 `pair`/`.role.lock` 单写者；新 lease 须替换为唯一原子准入点（另案）** | **采用（D4 择定）** | 单一仲裁域，旧 `delegate`/`dispatch` 与所有 adapter 共用同一点；不迁移登记面也不并列两套锁 |
| H. build 侧另建第二套 lease（与 `pair` 并列） | 否决 | 两套仲裁域 ⇒ 旧 `dispatch` 可绕过 ⇒ 同工作树双写者 |
| I. 取消 per-call `force`，判不出来一律永久拒绝 | 否决 | 无出口会导致工作树永久砖死；沿用 stop 三篇 K0/K2 取舍（保留可审计的 per-call force，逐次告知） |
| J. 最小切换（保留 front 选 `role_class` 等内部载荷入参） | 否决（用户 2026-12-24 改选全量对齐 D3 路径） | 与 D3「front 不选择 `role_class`」/上位边界 ADR D1、AC-8、V02/V04 冲突；仅登记残留不足以合法宣告切换（见 D12） |
| K. G-4：修订 D12 承诺（suspended 只能观察、不可终止） | 否决（D13.1） | D12 已撤回 resume 入口 ⇒ 被显式 `suspend` 挂起的任务变死胡同（既不能恢复也不能终止），能力缺口对用户可见。⚠ 死胡同比喻**限定于 `suspended`**（`idle` 同样无 resume + 非终态，但归 backlog `cancel-idle-tombstone`，不在本裁定范围）；且在**多实例严格模式**下非 force 路径仍终止不了 `suspended`（严格模式要求水位线前移）⇒ 否决方向成立，但「① 即可消除死胡同」言过其实 |
| L. G-4：另案新增「收尾暂停任务」入口 | 否决（D13.1） | 契约面新增（改 `CONTROL_ACTIONS` 闭集 / 新工具）范围过大（连带动权限粒度映射与 V20 五工具闭集；`ADR-front-cancel-release` 当年否掉「拆 `cancel`+`release`」即同先例）；复用 `cancel` 的**终态翻转**语义即可，**无需新增工具、无需改 action 闭集**（但须与 legacy 路径行为隔离） |
| M. G-1：D3 只读状态面另加证据通道 | 否决（D13.2） | 公开 D3 `sessions` 面**不增** `delivery_evidence` 字段：状态面是轮询面，每次轮询携带大对象 + 状态面契约膨胀 ⇒ 证据改走 **adapter 内部观测/等待通道**（供 `delegate` 信封映射使用）⇒ **不改动任何公开 D3 status 字段**。（⚠ 原理由「只读 ⇒ 混装」不成立——现有 `sessions` 已携带 `summary`；「同样要改契约」只对公开 status 出参 schema 成立） |
| N. G-1：`delegate` 并列保留旧证据富字段 + D2 信封 | 否决（D13.2） | 旧字段含 `session_id` 等内部标识须逐项清洗（否则违反 V20）⇒ 须白名单化；「双真源」**仅当**并列 legacy `outcome` 枚举与 D2 `user_outcome`/`verification` 两套结果词表时成立（只并列纯证据字段则无第二个结果枚举）；「未经版本记录的契约增补」与 D13.2 自身双标——`delegate` 的 D3 工具面**尚未上线**（注册面未切）⇒ 定义初版出参不是对**已上线**契约的未版本化修改（真正已上线并钉住 `SCHEMA_VERSION = 2` 的是 D2 契约文档） |
| O. G-1：D2 保持 `schema_version=2` 不动，`delivery_evidence` 放在 `delegate` 工具包装层（与 `envelope` 并列） | 否决（**用户 2026-12-26 已裁 ①**；记录为重要备选） | 零版本破坏（契约文档 / 校验器 / 非 build adapter / 全部 v2 夹具**零改动**）⇒ 成本最低；但 `delivery_evidence` 落在 D2 信封**外侧**，与「D2 信封是 front↔backend 唯一汇报契约且自包含」的字面纯度有张力 ⇒ 须上位边界确认。⇒ 若用户维持 ①，按 D13.2 写全字段表 + 校验器规则 + 证据生产链即可，**不必改选 O**；用户若改判，本行即为改判落点 |

## 后果 / 代价

**正面**：解除 `ADR-front-user-interface-boundary` 的切换阻断（上位 V06）；为 build adapter、双协议 contract test 与旧 ADR 取代提供单一真源；用户接口与 build 内部解耦；task generation/terminal latch 与唯一原子准入点避免迁移期双写者与「完成任务复活」。

**负面 / 代价**：新增 build adapter 与 build 侧内部编排承接件；旧 ADR 需按 D6 逐份修订/取代（机制落点待立项）；双协议 contract test、跨 adapter worktree 互斥与功能对等需实现与验证；D5 八项安全不变量须在 adapter 中完整承接。

**风险**：迁移期双轨不一致窗口；build adapter 功能对等判据不足；实际切换（readiness 达标）被尚未立项的 `task_handle` 持久化另案结论阻塞（跨 change 顺序依赖，见 D12 前置 2）；唯一原子准入点若被另建 lease 绕开（或回滚未排空写入者）会导致同工作树双写者；过渡期若被误当切 front 许可会造成控制/证据空窗；语义归属与机制归属（front 插件既有锁/槽/实例戳）若边界不清会在迁移期产生两套真源；机制落点未落盘前若宣称旧 ADR 已完整承接会造成假绿。**D13 追加风险**：① **假绿风险（最需防）**：D13.2 只定义字段与版本 ⇒ 若证据生产链与完成判据未落地，builder 仍可交付「恒 `delivery_evidence: null` + `partial`/`unknown`」的实现而满足旧判据 ⇒ **判据必须含行为判据**（V27）；② **幽灵写入者**：D13.1 的墓碑若无「无出边」写面守卫，旧 `resume` 路径可复活墓碑条目 ⇒ 后端持槽在写而 handle 已 latch `terminal`、`cancel` 被短路 ⇒ 不可终止的写入者（**比原死胡同更严重**）⇒ 守卫是切换前置项；③ **两处真源并存**：D13.1/D13.2 各取代多条已签批 ADR 条款 ⇒ 过渡期「旧 ADR 仍是行为真源」与「新裁定是目标态」并存的窗口延长到切换批；④ **破坏性升级**：`schema_version` 升 3 ⇒ 校验层**显式** fail-closed（`unknown_schema_version`），呈现层按不可信结果降级而非崩溃 ⇒ 用户侧表现为「结果不可用」而非显式版本告警；⑤ **旧路径行为差异**：D13.1 使目标态 `cancel` 对 `suspended` 从「幂等 no-op」变成「真终止（墓碑）」⇒ 旧路径保留期内用户「暂停后打算 resume」的预期被打破（须迁移说明）。

**D12 追加代价（2026-12-24 用户确认全量对齐路径）**：切换前置扩大到「用户级输入编译（front 入参去内部化）」+「`task_handle` 映射持久化另案（须过证据隔离评估）」，切换批范围与周期变大；`resume` 在目标态暂无新入口（suspended 恢复语义另案）；回滚面需分块内容锚点（整文件恢复无能力支持）。

**D13 追加代价（2026-12-26 用户确认：均取选项 ①）**：

- **D2 升 `schema_version=3` 的消费方同步面**：契约文档（`docs/front-user-interface-contract.md`，唯一权威命名处）+ 校验器（`lib/front-contract.ts` 的 `SCHEMA_VERSION` **并新增 `delivery_evidence` 分支**）+ **全部 D2 生产者**（adapter 信封构造 + wait 超时兜底）+ 所有消费方 + 双协议 contract test 基线 + 既有测试夹具（`schema_version:2` 的信封夹具全部要改）⇒ **破坏性升级**（`1`/`2` ⇒ fail-closed ⇒ 校验层**显式**报 `unknown_schema_version:2`，呈现层按不可信结果降级而非崩溃 ⇒ 用户侧表现为「结果不可用」而非显式版本告警）；`ADR-front-contract-details` 的 V05（含第三分句）与 `openspec/changes/build-side-orchestration-adr/proposal.md` 的 **B2 正文行**与 **AC-4** 里的「（`schema_version=2`）」标注同时**过期**（⇒ 须 planner 回填这两处并建立 V26/V27 → AC 的映射；**architect 不改 proposal.md**）。
- **G-1 的证据生产链是新增工作量（不只「加一个可选字段」）**：正常完成到不了 D3 终态（内部态 `active`/`idle` 一律映射为 `running`/`accepted`）⇒ 完成判据须另立（本轮执行落定）；归因窗口游标与提交观测须在**异步 submit+poll 链路**上建立（现只存在于同步路径）⇒ 「只升版本 + 加字段」**不能**闭合 G-1（信封仍恒 `partial`/`unknown`）⇒ 实现批工作量显著大于「加一个可选字段」。另两项随之新增：① **端点编码**：基线端点须区分「unborn HEAD」与「非 git 目录」⇒ 新增三值 `evidence_basis`（`head`/`no_head`/`no_repo`）子字段（`scope_check` 不足以承担该区分——两者同为 `unavailable`）；② **`verified` 的升级依赖**：D6 写死 `host_observed` 仅由 host/插件写 ⇒ `verification=verified` 的升级落点 = **front 插件侧宿主证据提供方** ⇒ **该提供方未落地前**，adapter 信封保持 `backend_self_report` + `verification` 按 D6 降级 ⇒ **G-1「解除 `delegate` 工具面切换阻塞」以该提供方落地为前提**（不得宣称已闭合）。
- **`cancel` 对 `suspended` 的语义迁移成本 + 隔离成本**：目标态 D3 控制路径与 legacy `cancel` **必须行为隔离**（否则推翻 D9 过渡期真源 + 破坏回滚无损 + 撞 legacy AC12/AC13 断言）⇒ 须引入隔离开关/双包装；机制落点**三处**（入口预检早退 + 授权释放函数的非占槽早退 + 映射层判定）**同时**改（只扩期望状态集合**不生效**）；新增墓碑行（`cancelled`/`cancel_forced`）+ `claim_gen` bump ⇒ **旧路径保留期内的行为差异**：目标态同一 `cancel` 调用对 `suspended` 条目**从「幂等 no-op（未终止）」变成「真终止（墓碑）」** ⇒ 旧 resume 入口（旧路径保留期）**不可复活**该 generation（**以上述写面守卫为前提**）⇒ 须迁移说明/runbook（用户暂停后原打算 resume，会得到「已终止」）。⚠ **残留缺口（多实例严格模式）**：D5① 的严格模式分支要求 `running0=false` 也水位线前移 ⇒ 已暂停条目拿不到前移 ⇒ 证据不足 ⇒ 被拒 ⇒ 该模式下「暂停后可终止」的**非 force 路径**仍不可达（⚠ `force` 只跳证据门、不跳授权门 ⇒ `cancel({force:true})` 仍可达墓碑；保守侧；闭合需另案裁定，**不得**放松严格模式）。
- **真实原子性边界（取代「G-4/G-1 必须同批」的伪因果）**：G-4 与 G-1 是**正交**的两条缺口 ⇒ **不构成必须同批**的正确性约束（只落一面不产生契约/ADR 矛盾，只是另一面维持原未实现状态；原论证把「D12 曾限制不升版本」误读成「G-4 要求升版本」）。真正的原子性边界是：① **G-1 v3 内部原子**（契约文档 + 校验器 + 全部生产者 + 消费方 + 夹具**同一提交**）；② **G-4 机制原子**（隔离开关 + 三处门 + 映射层 + 写面守卫**同一提交**）；③ **切面**（注册面 + 治理面 + 守卫对照表）按 readiness §5 同批翻转。⇒ ①② **可先于切面落地**（旧注册路径不调 `validateEnvelope` ⇒ 升版不改变 front 行为）⇒ 若出于排期需要同批，那是**排期偏好**而非正确性硬约束。
- **回滚清单与测试迁移清单**：`.rddf/rollback/build-side-orchestration.json` 逐字锚定 `mapCancelPayload` 段与 `submitAndWaitBuildTask` 段（含 `schema_version: 2` 兜底）⇒ 实现批**同批重切锚点**（分块 ≤ `maxLen` 2894、恰好命中 1 次）+ 同批重跑隔离副本 drill 并回填 `registry.json` 的 `last_drill`；**须迁移的测试** = `tests/front-contract.test.ts`（`SCHEMA_VERSION` 断言 =2）+ `tests/front-d3-tool-surface.test.ts`（D3 面「暂停后 cancel 不 `succeeded`」与 V26 冲突）+ `tests/front-boundary-guard.test.ts` 与 `tests/build-side-orchestration-contract.test.ts` 的 `schema_version: 2` 夹具；**须保持不变**（隔离方案的回归绿证据）= `tests/delegate-async.test.ts` AC12/AC13 与 162 条 legacy 用例。
- **旧 ADR 消费面欠账扩大**：D13.1/D13.2 共取代 **4 篇**已签批 ADR 的多条具体条款（`ADR-front-stop-ownership` D1/S5；`ADR-front-cancel-release` D1⓪/D4/现行 D7 表行/F12·F13/实现约束 5；`ADR-front-multi-backend` D6.3 `suspended` 行 + D12 注记；`ADR-front-contract-details` V05 + 第三分句）⇒ D10 消费面修订清单 **+4 篇**；`cancel-idle-tombstone` backlog **未闭合**（D13.1 只解决 `suspended`，`idle` 仍 no-op）。
- **文档同步**：机制批落地后须补 `docs/CHANGELOG.md` 一条 v3 + `delivery_evidence` 增补记录（**历史行不改**；沿用 `ADR-delegate-delivery-evidence` D3.1 #6 先例）。

**2026-12-28 分面两阶段裁定追加代价**：Phase A 先行 + Phase B 未切 ⇒ 两套 front 路径并存的窗口延长；Phase A 证据补齐清单（AC-2 / AC-3 / V20 键集与注入判别 / V26 并发与 force 负向）为欠账；AC-7 修复前切换回滚不可用（禁止拿现行清单纠偏回滚）；G1/G2 退役债另案按 M10 处理（实现 M10 前须同批落定 `registry.proving_debt` + 评审文件，避免代码落地日全红）；`pipeline_check` 工具不在本 ADR 范围内实现（五工具闭集不变）。

## Verification（可勾选验收判据，前瞻）

- [ ] V01 D5 最小承接项逐项写出「归属方 / front 可见契约（仅 D2+D3）/ 失败语义 / 回滚点」四锚点；缺任一即不通过
- [ ] V02 front 仅按 D2/D3 协议字段分支；front 契约/prompt/能力面不出现 build 内部协议与编排概念（含 `run_id`/`node_id`/`role_class`/`supersedes`/`pipeline_check` 等）
  - **Phase A 适用范围注记（2026-12-28，非新 V 编号）**：Phase A（异步 4 工具 D3 分面）只验异步面；**原全 front 字面不变** —— 同步 `delegate` 与 `prompts/front.md` 同步面的未满足点在 Phase B 验收前保持本判据 `[ ]`（不得以 Phase A 收窄口径）。
- [ ] V03 run/DAG 所有权在 build 内部；`pipeline_check`/代际/可消费排除项不进入 front 消费面
- [ ] V04 单槽/worktree/`role_class` 语义归 build 内部；front 不选择 `role_class`；`task_handle↔session_id/dispatch_id/generation` 映射仅在 adapter；`role_class` 提交前校验失败⇒submit rejected、提交后失败⇒D2 failed/unknown（不追溯）
  - **Phase A 适用范围注记（2026-12-28，非新 V 编号）**：Phase A 只验异步 D3 面（`compileUserSubmit` 预检 + 注入内部字段不采信）；同步 `delegate` 暴露 `role_class`/`resume_session` 等未满足点在 Phase B 验收前保持 `[ ]`。
- [ ] V05 task generation 绑定 + terminal latch：内部中间态映射到 D3 状态枚举（`tombstone→terminal`、`idle` 未终态→`accepted` 不得 `running`、陈旧→`unknown`）；`busy`⇒submit `rejected`（无 handle）；任务 A 终态→同 session 执行 B→查 A 仍 `terminal`
- [ ] V06 跨 adapter worktree 互斥：过渡期唯一原子准入点 = `pair`/`.role.lock` 单写者（adapter 经单写者 API 参与，不并列第二套锁）；两 adapter 争同树、新 adapter×旧 `dispatch` 争同树均仅一个活跃写入者；获取失败 fail-closed；陈旧/崩溃回收不误放行双写者；回滚前先排空活跃写入者
- [ ] V07 停机/取消：停机判据 = 终态落定（非 `interrupt` 返回值）；证据不足整单拒绝（不墓碑、不放槽）；`claim_gen` 锁内重验；`cancel_pending` 防 reconcile 后门；多实例严格模式；`NotFound` 特例；per-call `force` 保留且「墓碑≠已停机」；**停机确认窗口内进程内准入守卫（dispatch / dispatch(resume) / 同步 delegate 均拒绝，`finally` 清理，复检落 `stop_raced`）**；经 D3 控制结果枚举映射；终态后重复控制幂等；部分 cancel⇒`unknown`；旧内部 reason 码不出现在 front 契约
- [ ] V08 交付证据→信封最小映射（含 `succeeded+verified`/`unverified`/`failed`/`unknown`/`vanished`/cancel/forced cancel；`interrupted` 按控制意图分支：suspend⇒`suspended`+`terminal=false`、cancel/force/vanished⇒终态 failed、来源不明⇒`unknown`）与 A/U 归因口径；`unverified` 措辞义务；`host_observed` 写权负向 + 正向信任链（adapter 默认 `backend_self_report`，仅 host/插件可升级为 `host_observed`，证据不可判⇒`unknown`/保持 self_report）
- [ ] V09 以 `docs/front-user-interface-contract.md` 为唯一权威命名处：`schema_version` 必备（未知 fail-closed）；`observed_at` 必需（缺失/非法 fail-closed）；`as_of` 可选（缺省=observed_at，存在则合法）；枚举冲突 fail-closed；未知字段忽略、信封不构成授权
- [ ] V10 登记/审计面归属：`pair.json`/`ledger.jsonl` 单写者与 `.role.lock` 不变，build adapter 不直接写该面（经单写者 API 参与准入仲裁）；新 lease/状态文件若另案引入须纳入证据隔离评估
- [ ] V11 过渡期声明与切换门槛三项同时满足；功能对等最小清单与双协议 contract test 最小清单留档通过信号（以权威契约与既有 `tests/front-contract.test.ts`、`tests/front-boundary-guard.test.ts` 为基线，不另写漂移清单）；切换前旧 ADR 仍行为真源
- [ ] V12 回滚可演练：先停止新提交并排空/确认活跃写入者 → 回退 build adapter 修改面 → 恢复旧 front 协议呈现；活跃写入者未排空时不得回滚
- [x] V13 非 build mock 与 build adapter 跑同一 front 得同构结果；front 不按 backend 名/kind/旧 reason 特判
- [ ] V14 build 内部形态无关（build↔build 与角色 subagent 均产生同构 D2/D3 结果）
  - **触发时点注记（2026-12-28，条件不变式）**：V14 为条件不变式（任一内部形态接入 front 即须同构），非本 change 线性前置；本 change 范围只含一种形态 ⇒ V14 保持 `[ ]` 并移出本 change 切换阻塞，由第二内部形态接入 front 的具名另案承接（D8 / proposal AC-9b；backlog slug `build-internal-form-isomorphism-v14`）。
- [ ] V15 D10 影响矩阵逐条具备「落点类型 / 切换前真源 / 切换后真源（语义+机制）/ 回滚点」四列，无静默遗漏；机制落点未落盘前不得宣称旧 ADR 已完整承接
- [ ] V16 负向：不做通用工作流引擎/DAG 调度器/持久 run 状态机；不改 grants/`auto_switch_window`/commit 门；不做不可逆授权
- [x] V17 双协议 contract test 以权威契约与既有测试为基线并全绿 + 非 build mock 与 build adapter 同构；执行者/产物位置由后续 change 留档
- [ ] V18 权威契约边界用例：省略 `as_of` 应通过；缺 `schema_version` 应 fail-closed；未知版本 fail-closed
- [ ] V19 过渡期回滚/迁移安全性：活跃 lease 下不得回滚；新 adapter×旧路径争同树、两 adapter 争同树均只产生一个活跃写入者
- [ ] V20（D12）工具面保持 5 工具名（无新增/更名）；公开身份仅 `task_handle`；front 输入/输出不含 build 内部标识（`session_id`/`run_id`/`node_id`/`role_class`/`pipeline_check`/`supersedes`/旧 reason 码）（行为型断言 + 注入泄漏判别力）
  - **Phase A 适用范围注记（2026-12-28，非新 V 编号）**：Phase A 只验异步 4 工具面（含待补的 `controlShapeOrUnknown` 键集闭包与注入判别）；同步 `delegate` 仍注册 legacy（`role_class`/`resume_session`/`session_id`）等未满足点在 Phase B 验收前保持本判据 `[ ]`。
- [ ] V21（D12）front submit 输入面 = 用户级载荷（`project_dir`/`task`/`goal`/`acceptance`/`idempotency_key`）+ 用户授权/确认面（`grants`/`remove`，须用户确认取得、不得由 adapter 从原话派生）；build 内部编译字段（`role_class`/`scope`/`base`/`goal_key`/`plan_ref`/`agent`/`constraints`/`resume_session`）不在 front 可见 schema；`role_class` 由 adapter 选择、`goal_key` 不被复用为 `idempotency_key`
  - **Phase A 适用范围注记（2026-12-28，非新 V 编号）**：Phase A 只验 `dispatch`（异步）用户级载荷；同步 `delegate` 仍声明内部字段且无 `idempotency_key` 等未满足点在 Phase B 验收前保持本判据 `[ ]`。
- [ ] V22（D12）`resume` 不进入 D3 控制动作闭集；suspended 的 resume 另案；运行中/dispatching/tombstone/vanished/停机守卫分支回归；post-submit 未知不得返回 rejected（已占槽必须带 handle）
- [ ] V23（D12）`task_handle` 映射持久化按另案结论落地（先过证据隔离评估）；无「未经评估的新状态文件」；伪造/截断/未知版本/跨 front handle ⇒ `unknown`/`rejected`；有效 handle 的 terminal latch 在有效期内不可逆
- [ ] V24（D12）切换 readiness 证据 `.rddf/reviews/front-switch-readiness.md` 逐项可核（功能对等项 → 文件/函数 → commit → 命令 + 退出码 → 正/负向用例）+ oracle→critic + 用户签批；举证前不得宣称达标
- [x] V25（D12）Task 5 切换回滚所执行的清单（AC-7 修复后的 `.rddf/rollback/build-side-orchestration.json`，含 `prompts/front.md`/`plan.md` 回退锚点）为分块反向内容锚点（≤ 清单 maxLen、恰好命中 1 次），同批隔离副本 drill PASS 并回填 registry；不采用整文件快照恢复。⚠ **2026-12-28 修订（切换回滚 vs 存量退役分离）**：G1 `delegate-slot-kernel` 与 G2 `delegate-knowledge-delivery` 的组清单属**存量机制退役**演练债（其 7 条 `proving` 合法保持、不视为达标），`proving` 管理与 `proving_debt` 按 `ADR-rollback-manifest-enforcement` M10 处理，**不作为本判据的 drill 回填对象**；**2026-12-28 判定（architect 复核恢复勾选）**：AC-7 修复后清单（**189 edits / 10 delete**，含 `prompts/front.md`/`prompts/plan.md` 回退锚点 + 排空门 + **A0 修复**：`plugins/delegate.ts` import 块回退锚点 + 新增 `tests/delegate-plugin-load.test.ts` 加载级用例；`last_drill{sha=4564aaf…, at=2026-12-28, result=pass, content_hash=73fd5bd…}`，registry `active`；隔离副本 drill PASS（architect 独立复跑 `--keep` EXIT=0）；回滚副本 import 块为 legacy 名且加载级用例 1 pass）⇒ 正式勾选；（历史：初判 `[x]` 后因 oracle 复核发现 import 块未回退（A0）撤回 `[ ]`，A0 闭合后恢复 `[x]`）
- [ ] V26（D13.1）`cancel` 对 `suspended` 条目：① **隔离**：legacy 旧路径 `cancel` 对 `suspended` **仍保持 S5**（`slot_already_released`、不墓碑、不放槽；legacy 用例全绿 ⇒ 回滚无损）；目标态 D3 控制路径的授权重验预期状态集 = `{active, dispatching, suspended}`（`idle` 仍幂等 no-op `slot_already_released`）；② **证据门**：同一条停机证据门（`interrupt` + `waitStopped` 合取，基线在 `interrupt` 前取；**单实例** `running0=false` 无附加要求 ⇒ `suspended` 条目满足停机判据；**多实例严格模式** ⇒ 水位线拿不到前移 ⇒ 证据不足 ⇒ `rejected` 且不墓碑；⚠ 该模式下**非 force** 路径仍不可达，`cancel({force:true})` 仍可达墓碑）；③ **命中**：置 `tombstone` + bump `claim_gen` + 落 `cancelled`/`cancel_forced` ledger 行；`force` 只跳证据门、不跳授权门；④ **终态幂等**：终态后重复控制返回同结果（`succeeded`）；⑤ **写面守卫（墓碑无出边）**：`cancel` 先墓碑 ⇒ 随后及并发的旧 `dispatch(resume)` / 旧 `delegate(resume_session)` **均不得复活**该条目（认领路径锁内拒绝墓碑 + 状态回填禁回翻 + 同步 resume 硬拒并锁内重验）⇒ **`pair.json` 写面无复活路径**、`sessions` 恒 `terminal`；⚠ **收窄登记**：本守卫只覆盖 `pair.json` 写面，**上游复活残留**（`ADR-front-stop-ownership` D3⑤ 已签批登记：上游 `interrupt({resume:false})` 不删 pending 行 ⇒ settle 起后继 execution）为**继承的既有残留**，本裁定**不**声称关闭它 ⇒ 缓解仍是「释放后复检判活，命中即落 `stop_raced` 留痕」（不得假装已关）；⑥ `suspended` 条目**不占槽** ⇒ 该路径是**终态翻转**而非释放槽位（`idle` 分支不变 ⇒ backlog `cancel-idle-tombstone` 未闭合）
- [ ] V27（D13.2）D2 信封 `schema_version=3`：① **版本**：`1`/`2` ⇒ fail-closed（`unknown_schema_version`）；未知/更高 ⇒ fail-closed；**既有 v2 字段的校验口径不变**；② **字段**：`delivery_evidence` 可选（object | null；缺省 = 不可用）；非 `null` 时须为 plain object 且子字段合规（缺失/类型错/枚举非法 ⇒ fail-closed；**标志位不得省略**）；未知子键忽略；`artifacts` 为**文件数**（number，**非数组**）；`evidence_base`/`evidence_head` 为 `string | null`（**无 HEAD 可指时 = `null`，不得用哨兵串**）且由 `evidence_basis` 三值区分（`head` / `no_head`（unborn）/ `no_repo`（非 git））；`scope_check` **不承担** repo-kind 区分；**越界结论只认 `out_of_scope_files`**；U 只报告、不归责、不据此回滚；③ **行为（假绿防线）**：窗口内**有**交付证据的正常完成 ⇒ 返回时 `envelope.terminal === true` + `envelope.delivery_evidence.still_running === false` + `delivery_evidence` **非空**（路径固定 = `envelope.delivery_evidence`）+ `user_outcome`/`verification` 合 D6 映射，**且**返回耗时 **<** 测试自设的 wait 窗 `W`（超时分支耗时 ≈ `W` 且 `still_running === true` ⇒ 两条路径据此可机判区分，**不得**以「远小于」等无界表述作判据）；本轮落定但零交付（含 resume 后本轮零工作）⇒ `partial`/`unverified` + `envelope.delivery_evidence.no_work_evidence === true`；仍在跑/超时 ⇒ `verification=unknown` + `envelope.delivery_evidence.still_running === true` + `envelope.delivery_evidence.no_work_evidence === false`（**不得**出现顶层 `envelope.still_running` / `envelope.no_work_evidence`）；④ **载体**：`delivery_evidence` 只出现在 `delegate` 的 `envelope.delivery_evidence`；复合结果顶层 `task_handle` 在超时/非终态时**保留**（front 仍可 `sessions`/`cancel` 收口）；⑤ **同构**：非 build mock 的 v3 信封（无 `delivery_evidence`）通过 `validateEnvelope`；⑥ **边界**：不含 build 内部标识（V20 不变）；`user_outcome`/`verification` 映射、`unverified` 措辞义务、`provenance` 信任链、`observed_at`/`as_of` 口径均不变
