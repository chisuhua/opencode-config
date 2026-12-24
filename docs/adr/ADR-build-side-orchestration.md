# ADR-build-side-orchestration：build 侧编排承接（front 用户级界面边界下沉后的 build 侧真源）

## 元数据

| 字段 | 值 |
|---|---|
| Status | **Accepted**（2026-12-23 起草；oracle 审稿 + 闭合复审 APPROVE；critic arch 档 APPROVE_WITH_CONDITIONS 0 BLOCKER；2026-12-24 用户签批） |
| Date | 2026-12-23 |
| Author | architect |
| Parent | `docs/adr/ADR-front-user-interface-boundary.md`（D5 阻断依赖 / 过渡期声明）、`docs/adr/ADR-front-engineering-pipeline-handoff.md`、`docs/adr/ADR-front-pipeline-orchestration.md`、`docs/adr/ADR-front-multi-backend.md`、`docs/adr/ADR-front-stop-confirmation.md`、`docs/adr/ADR-front-cancel-release.md`、`docs/adr/ADR-front-stop-ownership.md`、`docs/adr/ADR-backend-handoff-role-class.md`、`docs/adr/ADR-delegate-delivery-evidence.md`、`docs/adr/ADR-delegate-committed-change-evidence.md`、`docs/adr/ADR-host-control-state-evidence-isolation.md` |
| 关联 change | `openspec/changes/build-side-orchestration-adr/`（已立项 2026-12-24；improvement `build-side-orchestration-adr`） |
| AC 映射 | AC-1..AC-10（`openspec/changes/build-side-orchestration-adr/proposal.md`）；V01–V19 为前瞻判据 |
| 审稿报告 | `.rddf/reviews/adr-build-side-orchestration-review.md` |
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
- **回滚点**：回退 build 内部 run/DAG 承接件，旧 `pipeline_check`/旧 ADR 行为在过渡期继续有效。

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
  3. **授权重验**（`claim_gen` 锁内重验，同一 `.role.lock` 临界区）：条目存在、`claim_gen == G`、状态为预期值（suspend: `active`；cancel: `active`/`dispatching`）；任一不符 ⇒ 不释放、返回授权类拒绝（授权类优先于证据类）；`idle`/`suspended` ⇒ 幂等 no-op（`slot_already_released`）。
  4. **`cancel_pending` 钉住**：证据类拒绝且 `claim_gen` 未变时钉住；被钉住条目**不得被 reconcile 自动放行**（挡后门）；授权类拒绝不钉住。
  5. **`NotFound`（session 已删）特例**：正面证据，不做代号校验、不做停机等待，按 `ADR-front-multi-backend` D12 矩阵处置（避免死槽）；不得因无法定位工作目录抛错。
  6. **per-call `force` 保留为唯一强制放槽出口**：`cancel({force:true})` 只跳过**证据门控**、不跳过授权门控；每次显式（非环境变量）、须先向用户说明「该后端可能仍在写这个工作树」、落 `cancel_forced` 审计；**墓碑 ≠ 已停机**（force 路径只保证槽位已释放）；取消 force 会砖死工作树、不能宣称功能对等（沿用 stop 三篇 K0 取舍）。
  7. **suspend 判定分支**：`dispatching`（未确认消费）⇒ 拒绝（只可 cancel）；`tombstone` ⇒ 拒绝（终态）；当前无活跃 execution ⇒ 幂等 no-op（仍走停机确认）。
  8. **进程内准入守卫**（`front-stop-confirmation` D2/B1 决策本体）：停机确认窗口内（`interrupt` 前置上、`finally` 清理；按 owner token + 引用计数、不落盘）同进程对同一 `workRoot` 的新准入（`dispatch` / `dispatch(resume)` / 同步 `delegate`）一律拒绝；释放槽位后复检判活，命中即落 `stop_raced` 留痕（不得假装已关）；守卫随停机语义一并下沉 build 侧。
- **front 可见契约（D3 控制面映射，结果枚举 `{accepted,succeeded,rejected,unsupported,unknown}`）**：
  - 成功停机并释放（`suspend`/`cancel`）⇒ `succeeded`；
  - `cancel({force:true})` 成功 ⇒ `succeeded`（仅释放），对应 D2 汇报 `verification=unknown` 且必带风险文案（不得呈现为「已停机」）；
  - 证据不足/授权类拒绝 ⇒ `rejected`（带用户级摘要；有 force 出口时提示，不暴露内部 reason 码）；不可判/陈旧/部分 cancel ⇒ `unknown`；不支持的动作 ⇒ `unsupported`；
  - 终态后重复控制幂等（返回同结果）；旧内部 reason 码、`cancel_pending`/`claim_gen`/`stop_judge` 等不进入 front 契约（过渡期按旧 ADR 呈现）。
- **失败语义**：见上（不伪装成功；不因「看起来不忙」放槽）；`interrupted`/`vanished`/cancel/forced cancel 的信封映射见 D6。
- **回滚点**：回退 build 侧停机/取消承接件；过渡期旧停机 ADR 仍为行为真源。

### D6 交付证据 → 用户级信封映射

- **归属方**：build adapter。
- **front 可见契约**：字段与枚举以 `docs/front-user-interface-contract.md` 为**唯一权威命名处**（本 ADR 不复写完整字段表，只列最小映射）：必需字段含 `schema_version`（=2，随 `ADR-front-contract-details` 生效；未知/更高 ⇒ fail-closed；以契约文档为唯一权威命名处）、`user_outcome`/`terminal`/`summary`/`decisions[]`/`open_questions[]`/`risks[]`/`needs_user_decision[]`/`verification`/`provenance`/`observed_at`（必需；缺失/非法 ⇒ 失效呈现）；`as_of` **可选**（缺省 = `observed_at`；存在则须合法）。未知字段忽略、不参与逻辑；信封是数据不是授权。
- **最小映射**：`succeeded∧verified→completed/verified`；`unverified`/`no_work_evidence→partial/unverified`；`failed→failed`；`unknown/读失败→verification=unknown`（不得标 `completed/verified`）；`not_applicable` 仅用于无交付场景。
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

### D9 过渡期、切换门槛与回滚

- 复述 `ADR-front-user-interface-boundary` 过渡期声明：本 ADR Accepted **且** build adapter 功能对等 **且** 双协议 contract test 通过之前，front 行为仍完全按既有 Accepted ADR（含旧 `pipeline_check`、停机证据门、槽位/owner-kind、切换四步与旧 reason 码）；本 ADR 不授权移除/绕过旧路径。
- **功能对等最小清单**（adapter 必须覆盖的旧 front 可见行为）：`pipeline_check` 判定呈现；停机证据门/停机与槽位释放/切换四步行为 + **D5 八项最小安全不变量（含停机确认窗口内进程内准入守卫）**；槽位/owner-kind；**唯一原子准入点（过渡期 pair/`.role.lock`，adapter 经单写者 API 参与）**；同步 `delegate`=submit+wait 与 `dispatch`=submit 映射；`outcome`/state/reason 旧→新枚举映射（含 `interrupted`/`vanished`/cancel/forced cancel）；task generation/terminal latch；交付证据呈现（`unverified` 措辞义务）。
- **双协议 contract test 最小清单**：以 `docs/front-user-interface-contract.md`（唯一权威命名处）与既有 `tests/front-contract.test.ts`、`tests/front-boundary-guard.test.ts`（V01/V07）为基线，再增加 build adapter 特定用例（不得另写与规格漂移的第二份清单）：
  - 权威契约既有覆盖：D2 `schema_version` 必备/未知版本 fail-closed、缺字段/枚举冲突 fail-closed、未知字段忽略、`observed_at` 必需、`as_of` 可选（缺省=observed_at）；D3 submit `accepted`（带 handle）/`rejected`（无 handle、不排队）、状态/控制结果枚举、幂等、句柄归属失效、能力协商（`unsupported` 不伪装成功）、陈旧⇒`unknown`、终态后重复控制；
  - build adapter 特定：front V07 双后端场景（build adapter + 非 build mock：不支持 suspend / 部分 cancel / 状态陈旧 / unverified 完成 / 授权答复过期 / 恶意扩展字段含授权文本不生效）；task generation/terminal latch（任务 A 终态→同 session 执行 B→查 A 仍 `terminal`）；同一 `interrupted` 证据的三夹具判别（suspend-interrupted ⇒ `suspended`/`terminal=false`；cancel-interrupted ⇒ 终态 failed；来源不明 interrupted ⇒ `unknown`）；新 adapter×旧 `dispatch` 争同树；两 adapter 争同树；活跃写入者未排空时回滚；证据不足且 force 不可用；省略 `as_of` 应通过而缺 `schema_version` 应 fail-closed；`host_observed` 写权负向；跨 adapter worktree 互斥与陈旧回收。
  - **通过信号** = 上述测试全绿 + 非 build mock 与 build adapter 同构；执行者/产物位置由后续 change 定义并留档。
- strangler 顺序：本 ADR 签批 → build adapter 功能对等 → 双协议 contract test → front 切换 → 按 D6 影响矩阵逐份修订/取代旧 ADR。
- 回滚：先停止新提交并排空/确认活跃写入者 → 按 build adapter 修改面回退 → 恢复旧 front 协议呈现（front ADR D9）；过渡期路径未被移除 ⇒ 回滚无损；不得在活跃写入者未排空时直接回滚（否则双写者）。

### D10 D6 影响矩阵承接（逐条落点）

> 落点口径：**本 ADR Dn = 语义真源**；**后续具名 change/文档 = 机制真源**。机制落点未落盘（change 未立项/文档未写）前，不得宣称对应旧 ADR 已被完整承接；过渡期旧 ADR 仍为行为真源。

| 受影响项 | 落点类型 | 切换前行为真源 | 切换后真源（语义 / 机制） | 回滚点 |
|---|---|---|---|---|
| `ADR-front-engineering-pipeline-handoff` | 本 ADR 承接后修订/取代 front 消费面 | 该 ADR | D1/D2 语义；机制：后续具名 change（待立项） | 回退 build adapter，恢复旧 ADR |
| `ADR-front-pipeline-orchestration` | 本 ADR 承接后下沉/取代 | 该 ADR | D2 语义；机制：后续具名 change（待立项） | 同上 |
| `ADR-front-multi-backend` | 需新 change 修订消费面 | 该 ADR | D3/D4 + 上位 D3 语义；机制：后续消费面修订 change | 回退 adapter 与消费面修订 |
| `ADR-backend-handoff-role-class` | 需新 change（`role_class` 入 build 内部） | 该 ADR | D3 语义；机制：后续 change | 回退该修订 |
| `ADR-front-stop-confirmation` | 本 ADR 承接后下沉 | 该 ADR | D5 语义；机制：后续具名 change（待立项） | 回退 adapter，旧停机路径仍在 |
| `ADR-front-cancel-release` | 本 ADR 承接后下沉 | 该 ADR | D5 语义；机制：后续具名 change（待立项） | 同上 |
| `ADR-front-stop-ownership` | 本 ADR 承接后下沉 | 该 ADR | D5 语义；机制：后续具名 change（待立项） | 同上 |
| `.rddf/state/adr-front-agent-redesign.md` | 需新 change 重述受影响条款 | 该文档 | 保留交互内核定位语义；机制：后续 change | 不改旧文档 |
| `ADR-front-knowledge-capability` | 部分取代 D4 白名单（+plan / librarian 保留）+ 用途不变式；D5 ledger schema/两行制另案 | 该 ADR | 上位 D4.2/D4.4 + 本 ADR D7 语义；机制：后续 change | 另案未做 ⇒ 不动 |
| `ADR-front-delegated-decision-authority` | 另案（去 build 耦合） | 该 ADR | `task_handle` + 用户级摘要语义；机制：另案 change | 另案未做 ⇒ 不动 |
| `ADR-delegate-delivery-evidence` | 本 ADR 承接消费面映射 | 该 ADR | D6 语义；机制：后续具名 change | 回退 adapter 映射 |
| `ADR-delegate-committed-change-evidence` | 本 ADR 承接消费面映射（A/U 口径） | 该 ADR | D6 语义；机制：后续具名 change | 同上 |
| `ADR-host-control-state-evidence-isolation` | 另案修订（判定对象随职责迁移）；新 lease/状态文件须纳入其证据隔离评估 | 该 ADR | 另案未做 ⇒ 原判据照旧 | 另案未做 ⇒ 原判据照旧 |
| `ADR-plan-delegate-engineering-session` / `plan-multi-session-collaboration` / `plan-synthesis-offload` | 不动（plan 内部机制不变） | 各 ADR | 各 ADR | 不触发 |
| `ADR-canonical-root-normalization` / `ADR-build-concurrency-budget` / `ADR-commit-verification-gate` | front 消费面撤出 = 需新 change | 各 ADR | build 内部继续适用；机制：后续消费面修订 change | 回退消费面修订 |
| front 侧资产（`prompts/front.md`、`opencode.jsonc` 能力投影与守卫、`docs/front-delegate-architecture.md`、`lib/delegate-core.ts` ALLOWED_AGENTS、`tests/front-boundary-guard.test.ts`） | 需新 change（切换批同步） | 现有文件 | D2/D3 协议语义；机制：后续切换批 change | 回退该批修订 |

### D11 明确不做

不做通用工作流引擎 / DAG 调度器 / 持久 run 状态机；不做任意 backend 并行聚合（沿用 `ADR-front-multi-backend` D5）；除 build adapter + mock 外不先实现其它 adapter；不改 `grants`/`auto_switch_window`/commit 验证门；不做不可逆动作授权；不迁移 `pair`/`ledger`/`.role.lock` 写面。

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

## 后果 / 代价

**正面**：解除 `ADR-front-user-interface-boundary` 的切换阻断（上位 V06）；为 build adapter、双协议 contract test 与旧 ADR 取代提供单一真源；用户接口与 build 内部解耦；task generation/terminal latch 与唯一原子准入点避免迁移期双写者与「完成任务复活」。

**负面 / 代价**：新增 build adapter 与 build 侧内部编排承接件；旧 ADR 需按 D6 逐份修订/取代（机制落点待立项）；双协议 contract test、跨 adapter worktree 互斥与功能对等需实现与验证；D5 八项安全不变量须在 adapter 中完整承接。

**风险**：迁移期双轨不一致窗口；build adapter 功能对等判据不足；唯一原子准入点若被另建 lease 绕开（或回滚未排空写入者）会导致同工作树双写者；过渡期若被误当切 front 许可会造成控制/证据空窗；语义归属与机制归属（front 插件既有锁/槽/实例戳）若边界不清会在迁移期产生两套真源；机制落点未落盘前若宣称旧 ADR 已完整承接会造成假绿。

## Verification（可勾选验收判据，前瞻）

- [ ] V01 D5 最小承接项逐项写出「归属方 / front 可见契约（仅 D2+D3）/ 失败语义 / 回滚点」四锚点；缺任一即不通过
- [ ] V02 front 仅按 D2/D3 协议字段分支；front 契约/prompt/能力面不出现 build 内部协议与编排概念（含 `run_id`/`node_id`/`role_class`/`supersedes`/`pipeline_check` 等）
- [ ] V03 run/DAG 所有权在 build 内部；`pipeline_check`/代际/可消费排除项不进入 front 消费面
- [ ] V04 单槽/worktree/`role_class` 语义归 build 内部；front 不选择 `role_class`；`task_handle↔session_id/dispatch_id/generation` 映射仅在 adapter；`role_class` 提交前校验失败⇒submit rejected、提交后失败⇒D2 failed/unknown（不追溯）
- [ ] V05 task generation 绑定 + terminal latch：内部中间态映射到 D3 状态枚举（`tombstone→terminal`、`idle` 未终态→`accepted` 不得 `running`、陈旧→`unknown`）；`busy`⇒submit `rejected`（无 handle）；任务 A 终态→同 session 执行 B→查 A 仍 `terminal`
- [ ] V06 跨 adapter worktree 互斥：过渡期唯一原子准入点 = `pair`/`.role.lock` 单写者（adapter 经单写者 API 参与，不并列第二套锁）；两 adapter 争同树、新 adapter×旧 `dispatch` 争同树均仅一个活跃写入者；获取失败 fail-closed；陈旧/崩溃回收不误放行双写者；回滚前先排空活跃写入者
- [ ] V07 停机/取消：停机判据 = 终态落定（非 `interrupt` 返回值）；证据不足整单拒绝（不墓碑、不放槽）；`claim_gen` 锁内重验；`cancel_pending` 防 reconcile 后门；多实例严格模式；`NotFound` 特例；per-call `force` 保留且「墓碑≠已停机」；**停机确认窗口内进程内准入守卫（dispatch / dispatch(resume) / 同步 delegate 均拒绝，`finally` 清理，复检落 `stop_raced`）**；经 D3 控制结果枚举映射；终态后重复控制幂等；部分 cancel⇒`unknown`；旧内部 reason 码不出现在 front 契约
- [ ] V08 交付证据→信封最小映射（含 `succeeded+verified`/`unverified`/`failed`/`unknown`/`vanished`/cancel/forced cancel；`interrupted` 按控制意图分支：suspend⇒`suspended`+`terminal=false`、cancel/force/vanished⇒终态 failed、来源不明⇒`unknown`）与 A/U 归因口径；`unverified` 措辞义务；`host_observed` 写权负向 + 正向信任链（adapter 默认 `backend_self_report`，仅 host/插件可升级为 `host_observed`，证据不可判⇒`unknown`/保持 self_report）
- [ ] V09 以 `docs/front-user-interface-contract.md` 为唯一权威命名处：`schema_version` 必备（未知 fail-closed）；`observed_at` 必需（缺失/非法 fail-closed）；`as_of` 可选（缺省=observed_at，存在则合法）；枚举冲突 fail-closed；未知字段忽略、信封不构成授权
- [ ] V10 登记/审计面归属：`pair.json`/`ledger.jsonl` 单写者与 `.role.lock` 不变，build adapter 不直接写该面（经单写者 API 参与准入仲裁）；新 lease/状态文件若另案引入须纳入证据隔离评估
- [ ] V11 过渡期声明与切换门槛三项同时满足；功能对等最小清单与双协议 contract test 最小清单留档通过信号（以权威契约与既有 `tests/front-contract.test.ts`、`tests/front-boundary-guard.test.ts` 为基线，不另写漂移清单）；切换前旧 ADR 仍行为真源
- [ ] V12 回滚可演练：先停止新提交并排空/确认活跃写入者 → 回退 build adapter 修改面 → 恢复旧 front 协议呈现；活跃写入者未排空时不得回滚
- [ ] V13 非 build mock 与 build adapter 跑同一 front 得同构结果；front 不按 backend 名/kind/旧 reason 特判
- [ ] V14 build 内部形态无关（build↔build 与角色 subagent 均产生同构 D2/D3 结果）
- [ ] V15 D10 影响矩阵逐条具备「落点类型 / 切换前真源 / 切换后真源（语义+机制）/ 回滚点」四列，无静默遗漏；机制落点未落盘前不得宣称旧 ADR 已完整承接
- [ ] V16 负向：不做通用工作流引擎/DAG 调度器/持久 run 状态机；不改 grants/`auto_switch_window`/commit 门；不做不可逆授权
- [ ] V17 双协议 contract test 以权威契约与既有测试为基线并全绿 + 非 build mock 与 build adapter 同构；执行者/产物位置由后续 change 留档
- [ ] V18 权威契约边界用例：省略 `as_of` 应通过；缺 `schema_version` 应 fail-closed；未知版本 fail-closed
- [ ] V19 过渡期回滚/迁移安全性：活跃 lease 下不得回滚；新 adapter×旧路径争同树、两 adapter 争同树均只产生一个活跃写入者
