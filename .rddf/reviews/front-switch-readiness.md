# front 切换 readiness 证据（ADR-build-side-orchestration D12）

> **日期**：2026-12-25｜**起草**：builder（handoff Task 6 机制面切片）｜**状态**：**机制面最小切片已落地；D12 切换整体未达标；切面（注册面）仍钉旧形状**
> **真源**：`docs/adr/ADR-build-side-orchestration.md` D12（前置1 / 前置2 / 工具面 / 切换门槛与证据）；命名权威：`docs/front-user-interface-contract.md`（D2/D3）
> **计划**：`.rddf/plans/build-side-orchestration-task5-p1.md` Phase B（任务 5 = 工具层接线/切换）

## 0. 一句话结论（先说不夸大）

**四个异步工具的 D3 协议形状实现已落地并有正/负向用例钉住；但 D12「切面」**尚未生效** —— 注册面**逐字未改**
（`plugins/delegate.ts` 与切面前完全一致 ⇒ front 行为零变化；`prompts/front.md` §八：切换门槛未满足 ⇒ front 行为仍按既有 Accepted ADR）；① `delegate`（submit+wait）的工具面尚未切
（D2 信封的**交付证据通道缺口已裁定** = D13.2，2026-12-26 用户取选项 ① ⇒ 契约升 `schema_version=3` + 新增 `delivery_evidence`；**实现待 builder 切换批**）；
④ `cancel` 对 `suspended` 条目的授权缺口**已裁定** = D13.1（同日同选项 ① ⇒ 授权状态集扩到含 `suspended`；**实现待 builder**，且须与目标态 D3 控制路径**行为隔离** ⇒ legacy `cancel` 保持 S5；另须先落地「墓碑无出边」写面守卫）；
② 治理面（`prompts/front.md` 时态翻转 / `opencode.jsonc` 能力投影 /
`tests/config-guards.test.ts` 守卫对照表）未动（architect 批）；③ 双协议 contract test 与 **D12 收口**的 oracle→critic 审 + 用户签批未做
（D13 增量审稿见 `.rddf/reviews/adr-build-side-orchestration-d13-review.md`）。**
⇒ **AC-1 / AC-2 / AC-3、V02 / V04、V20–V27 保持未勾**；本文件**不**宣称 D12 readiness。

---

## 1. 本批范围（机制面 · builder）

| 项 | 内容 |
|---|---|
| 切到 D3 形状的**工具定义** | `dispatchD3ToolDefinition`（= D3 submit）、`sessionsD3ToolDefinition`（= D3 status 只读面）、`suspendD3ToolDefinition` / `cancelD3ToolDefinition`（= D3 控制动作）——在 `lib/delegate-async.ts` 内**已就位并被测试**（命名带 `D3` 以示「目标态、非注册面」） |
| **注册面（切面）** | **逐字未改**：`plugins/delegate.ts` 仍导入/注册 `dispatchToolDefinition` 等（= 旧形状实现，行为逐字不变）⇒ front 现在看到的仍是旧协议形状（见 §5 切面配方） |
| 新增机制能力 | `submitAndWaitBuildTask`（`delegate` = submit+wait 的 D2 信封映射；**未接工具面**，见 §4 G-1） |
| 保留的旧路径 | `dispatchToolDefinition` / `sessionsToolDefinition` / `suspendToolDefinition` / `cancelToolDefinition`（**原名不变**）—— **行为逐字不变**；仍是当前注册面；仍被 adapter 内部调用；作回滚锚点 |
| 纯核扩展 | `lib/build-adapter.ts`：`buildEnvelopeFromLegacyOutcome` 增 `terminal` 权威终态覆盖（**只允许「确认是终态」方向**；反向下调仅限 fail-closed 用法） |
| 映射诚实性修订 | `mapCancelPayload` / `mapSuspendPayload`：**不得把「动作没做」映射成 `succeeded`**（critic BLOCKER，见 §2 F-4/F-5） |

**不在本批**（⇒ 交 architect / 另案，见 §4）：`delegate` 工具面的 D2 信封切换、治理面时态翻转与守卫改写、旧 ADR 消费面修订（Task 7 / D10）。

---

## 2. 功能对等项逐条举证

> 形态：**功能对等项 → 实现文件/函数 → commit → 执行命令 + 退出码 → 正向/负向用例**。
> 本批只覆盖**已落地**的项；未落地项在 §4 登记，**不在此表冒充已对等**。

| # | 功能对等项 | 实现文件 / 函数 | commit | 命令 + 退出码 | 正向用例 | 负向用例 |
|---|---|---|---|---|---|---|
| F-1 | `dispatch` = D3 submit：用户级载荷 → `{result:"accepted", task_handle}` | `lib/delegate-async.ts::dispatchD3ToolDefinition` → `submitBuildTask` | `78cd03b` | `bun test tests/front-d3-tool-surface.test.ts`（exit 0） | 受理 ⇒ 合法 opaque token（`isOpaqueTaskHandle` 真）、出参键集恰为 `{result, task_handle}` | 缺 `acceptance` ⇒ `{result:"rejected", reason}` 且**无** `task_handle`；post-submit 未知（投递抛错）⇒ **仍 accepted + handle**（不得 rejected） |
| F-2 | `dispatch` 入参面去内部化（V21） | 同上（schema 由 `compileUserSubmit` 消费） | `78cd03b` | 同上（exit 0） | schema 恰为 7 个用户级字段；`pair.json` 的 `role_class=builder`、`goal_key.intent=a-txt`（由 goal 派生） | **注入** `role_class/scope/goal_key/agent/base` ⇒ 全部**不被采信**（role_class 仍 builder、intent 非注入值） |
| F-3 | `sessions` = D3 status 只读面 | `lib/delegate-async.ts::sessionsD3ToolDefinition` → `queryBuildTasks` | `78cd03b` | 同上（exit 0） | 名册 / 单任务；出参键集恰为 `{observed_at, state, summary, task_handle}`；`validateStatus` 通过 | 伪造 / 截断 / 未知版本 / 跨会话 handle ⇒ `state="unknown"`（不崩） |
| F-4 | `suspend` = D3 控制动作：**动作没做 ≠ succeeded**（critic BLOCKER 修订） | `mapSuspendPayload` | 本批修订（见 §6） | 同上（exit 0） | 真正暂停 ⇒ `{action:"suspend", result:"succeeded"}`；状态面转 `suspended` | 幂等 no-op（后端已被外部删除、本就不占槽）⇒ **`unknown`**（不可判，**不**报 succeeded）；授权释放被拒 ⇒ `rejected` |
| F-5 | `cancel` = D3 控制动作：**动作没做 ≠ succeeded**（critic BLOCKER 修订） | `mapCancelPayload` | 本批修订（见 §6） | 同上（exit 0） | 真正终止（active 态）⇒ `succeeded` 且状态面转 `terminal` | **暂停态上的终止 ⇒ `rejected`（`cancel_not_terminated`），且状态面仍 `suspended`**（控制结果与状态面**一致**，不假装成功）；证据不足且 force 不可用 ⇒ `rejected` + `forcedAvailable`；force ⇒ `succeeded` + `envelopeVerification="unknown"` + 风险文案 |
| F-6 | 终态后重复控制幂等（D3） | `controlBuildTask`（terminal latch 优先于映射） | `78cd03b` | 同上（exit 0） | 真终止后重复终止 ⇒ 仍 `succeeded`（terminal latch 短路） | —— |
| F-7 | 旧内部 reason 码 / build 内部标识不出现在 front 出参面（V20） | 工具层形状校验（`validateSubmitResult` / `validateStatus` / `validateControlResult`）+ fail-closed 降级 | `78cd03b` | 同上（exit 0） | 四工具出参均不匹配 `ses_/run_id/node_id/role_class/pipeline_check/supersedes/slot_already_released/wait_no_op/cancel_pending/stop_judge/claim_gen/session_id/goal_key/dispatch_id` | —— |
| F-8 | 内部单写者 / ledger / 槽位 / 停机证据语义**不回退** | `dispatchToolDefinition` 等四个旧形状实现（逐字不变）+ adapter 内部调用指向它们 | `78cd03b` | `bun test tests/delegate-async.test.ts`（162 例，exit 0）；`bun test tests/` 全量绿 | 旧路径全部回归用例保持绿 | —— |
| F-9 | `delegate` = submit+wait 的 D2 信封映射（**机制面能力**，未接工具面） | `submitAndWaitBuildTask` → `buildEnvelopeFromLegacyOutcome` | `78cd03b` | 同上（exit 0） | 受理后达终态 ⇒ 信封 `terminal=true`、`validateEnvelope` 通过 | submit 被拒 ⇒ `{result:"rejected", reason}` 且**不伪造**信封；等待超时 ⇒ `terminal=false` + `verification="unknown"` |
| F-10 | 回滚可达（ADR D12「分块反向内容锚点」） | `.rddf/rollback/build-side-orchestration.json`（+分块锚点 + delete） | `78cd03b` | `bun scripts/rollback-drill.ts .rddf/rollback/build-side-orchestration.json` ⇒ **ok: true**（隔离副本回滚后 `bun test tests/` exit 0） | 清单在当前工作树可执行（`find` 恰好 1 次） | —— |

**注册面未变**（AC11 口径）：`plugins/delegate.ts` 仍注册 5 个工具（`delegate` / `dispatch` / `sessions` / `suspend` / `cancel`），**未新增** `task` / `status` 工具；`resume` **未**进入 D3 控制动作闭集（`CONTROL_ACTIONS = [status, suspend, cancel]`）。

---

## 3. 验证命令与退出码（本批实际执行）

| 命令 | 退出码 | 结果 |
|---|---|---|
| `bun test tests/` | 0 | 全量绿（1 skip） |
| `bun test tests/front-d3-tool-surface.test.ts` | 0 | 19 pass / 0 fail |
| `bun test tests/delegate-async.test.ts` | 0 | 162 例旧路径回归全绿 |
| `bash scripts/check-upstream-anchors.sh` | 0 | OK（31/31 语义锚点命中） |
| `bun scripts/model-catalog-check.ts --mode verified` | 0 | PASS（47 引用 / 0 未核验） |
| `bun scripts/rollback-drill.ts .rddf/rollback/build-side-orchestration.json` | 0 | `ok: true`（隔离副本：回滚后 `bun test tests/` exit 0） |
| `bun scripts/rollback-drill.ts .rddf/rollback/delegate-slot-kernel.json` | **1** | ⚠ **失败 = 已知债务**（组清单的独立 drill 结构性不可满足：它删 `lib/delegate-async.ts`，而 adapter/D3 面测试依赖该文件 ⇒ 副本必红；详见 §7 与 registry notes）⇒ 该组清单**本批未改** ⇒ 其 2026-12-05 的 `last_drill` 仍新鲜（4 个共享机制保持 `active`） |

---

## 4. 缺口与未完成项（**明确登记，不得当已达标**）

### 4.1 G-1 交付证据通道缺口 —— **✅ 已裁定（architect D13.2，2026-12-26 用户取选项 ①）** ⇒ 阻塞面已定，**实现待 builder**

- **事实（仍成立）**：D3 状态面只带 `{task_handle, state, observed_at, summary}`（ADR D12 工具面口径）。
  `submitAndWaitBuildTask` 因此**只能**产出 `user_outcome="partial"` + `verification="unknown"`；
  **无法**产出 `completed`/`verified`，也**无处承载** `ADR-delegate-committed-change-evidence` 的 A/U 归因证据
  （`changed_files` / `evidence_base` / `evidence_head` / `scope_check` …）与
  `ADR-delegate-delivery-evidence` 的「证据字段 + 问用户重试」措辞义务。
- **为何不能就地补（已由 architect 裁定）**：`docs/front-user-interface-contract.md` D2 的 `schema_version=2` 信封**没有**证据字段；
  D12 原明文**不升 `schema_version`** ⇒ 三条出路：扩契约（升版本）／D3 状态面另加证据通道／`delegate` 并列保留旧证据富契约。
- **✅ 裁定（D13.2；2026-12-26 用户确认：取选项 ①）**：`docs/front-user-interface-contract.md`（唯一权威命名处）的 D2 信封
  **新增可选字段 `delivery_evidence`（object | null；缺省 = 不可用）** 并 **升 `schema_version` 至 `3`**
  （`1`/`2` ⇒ fail-closed；未知/更高 ⇒ fail-closed 不变）。
  最小字段集 = 归因（`changed_files`/`out_of_scope_files`/`changed_files_unattributed`/`evidence_base`/`evidence_head`/`scope_check`）
  ＋ 交付判定（`host_outcome`/`no_work_evidence`/`artifacts`/`write_tool_calls`/`model_switched`/`final_is_role_opening`）；
  **只**经 `delegate`（submit+wait）的 D2 信封携带（`dispatch`/`sessions`/`suspend`/`cancel` **不带**）；不可用 = `null`（不得空串/占位文本冒充）；
  U（`changed_files_unattributed`）只报告、不归责、不判越界、不据此回滚；不含 build 内部标识（V20 不变）。
  ⇒ **真源**：`docs/adr/ADR-build-side-orchestration.md` D13.2（判据 V27）；审稿留档 `.rddf/reviews/adr-build-side-orchestration-d13-review.md`。
- **本批（builder 机制面）处置不变**：只交付**机制面能力**（`submitAndWaitBuildTask`）+ 保守映射（fail-closed：`verification=unknown`）；
  **不切 `delegate` 工具面**，**不**宣称 `delegate` 功能对等。
- **实现待做（builder 切换批）**：契约文档升 `schema_version=3` + 增 `delivery_evidence`；校验器 `lib/front-contract.ts` 的 `SCHEMA_VERSION` 2→3；
  adapter 产出 `delivery_evidence`；既有 `schema_version:2` 测试夹具迁移；`delegate` 工具面切 D2 信封。
  ⚠ **原子性边界（ADR D13 后果段「真实原子性边界」）**：G-1 的**内部**必须同一提交（契约文档 + 校验器 + 全部 D2 生产者 + 消费方 + 夹具）⇒ 旧注册路径不调 `validateEnvelope` ⇒ **可先于切面落地**；⚠ 但「只升版本 + 加字段」**不能**闭合 G-1 —— 证据生产链与完成判据**另属新增工作量**（正常完成到不了 D3 终态 ⇒ 完成判据须另立；归因窗口游标须在异步链路上建立）⇒ 判据必须含**行为判据**（ADR V27 ③「假绿防线」），否则「恒 `delivery_evidence: null` + `partial/unknown`」的实现也能满足旧判据。

### 4.2 G-2 治理面未动 —— architect 批

- `prompts/front.md` §八 时态翻转与 §1–§7 条款迁移（当前 §八仍是 D12 目标态 + 「门槛未满足前不生效」）。
- `opencode.jsonc`（真源 `opencode.jsonc.opencode-go`）能力投影。
- `tests/config-guards.test.ts` 守卫对照表：旧守卫 `AC10-⑤`（dispatch 的 description 必须写明
  「verifier 必填」与「resume 重填」）在本批**仍绿**（新 dispatch 的 description 保留了过渡说明），
  但其**语义已陈旧**（front 已不再传这些参数）⇒ 须 architect 改写为 D3 口径，
  并**同时清掉** D3 description 里那段「旧路径的基线（base）、verifier 取证基线与续接（resume）等内部参数已由构建侧适配器编译」
  的过渡话术（它**只**为保住陈旧守卫而存在；切面时它会误导读者以为 `resume` 仍可用 —— 而异步面已撤回该入口）。

### 4.3 G-3 幂等 / 恢复的已知局限（依 Task 4 裁决「选 B」登记）

- **失效域**：宿主重启后，同 `(front_session_id, idempotency_key)` 的重复 submit **不去重**
  （幂等记录仅在内存：`submitIdempotencyStore` / `controlIdempotencyStore`）。
  首任务仍活跃 ⇒ 第二次 submit 在**唯一原子准入点被拒**（非首次结果）；首任务已终态 ⇒ **新建第二个任务**（重复劳动）。
- **并发安全**：同树并发写入仍被唯一原子准入点挡住（`claimSlot` 槽位表按 `workRoot` 唯一；
  合同测试 `tests/build-side-orchestration-contract.test.ts` 已有实证）⇒ **不构成同树双写者**。
- **活跃孤儿恢复 runbook**：客户端丢失任务标识时 ⇒ 用 `sessions`（无参名册）发现孤儿 ⇒
  人工确认后用 `suspend` / `cancel`（既有控制面）收口；**不要**用旧内部入口。
- **不宣称**：本 readiness **不得**被解读为「完整恢复」或「幂等已兑现」。
  （依据：`.rddf/reviews/task-4-idempotency-persistence-decision.md` §3-B；`.rddf/reviews/task-handle-persistence-evidence-isolation.md` §9）

### 4.4 G-4「被暂停的任务无法被真正终止」—— **✅ 已裁定（architect D13.1，2026-12-26 用户取选项 ①）** ⇒ 目标态能力缺口已闭合，**实现待 builder**

- **事实（仍成立）**：旧 `cancel` 的授权释放只接受 `expectedStates: ["active","dispatching"]`
  （`lib/delegate-async.ts` 的 `releaseSlotAuthorized` 调用点）⇒ 墓碑只对**正在跑 / 投递中**的任务产生。
  状态已是 `idle` / `suspended` 的任务 ⇒ 旧面走 ⓪ 幂等 no-op（**未终止、未墓碑、不 bump**，`ADR-front-stop-ownership` S5）。
- **冲突**：ADR D12 的工具面口径写着「本批切换后 suspended 可 status 观察 / **cancel 终止**」
  ⇒ 在现行单写者语义下**结构性不可实现**。
- **本批（builder 机制面）处置不变（诚实优先）**：映射层**如实**报 `rejected`（`cancel_not_terminated`），**不再**报 `succeeded`
  （旧行为是假成功：控制结果与状态面自相矛盾）。⇒ 代价是「暂停态的任务无法终止」这一能力缺口**对用户可见**
  （**当前仍可见** —— 注册面未切 ⇒ 该分支对 front 仍不可见）。
- **✅ 裁定（D13.1；2026-12-26 用户确认：取选项 ①）**：`cancel` 授权重验的预期状态集**扩到 `suspended`**
  （D5⑤③ 改读作 `cancel: active / dispatching / suspended`；**`idle` 不变**，仍 `slot_already_released` 幂等 no-op）。
  语义：`cancel` 打到 `suspended` 条目 ⇒ 与 `active` **同一条停机证据门**（`interrupt` + `waitStopped` 合取，基线在 `interrupt` 前取；
  证据不足 ⇒ `rejected`、**不墓碑**；`force` 只跳证据门、**不跳授权门**）⇒ 同一次 `.role.lock` 临界区内授权重验
  （条目存在 ∧ `claim_gen == G` ∧ 状态 ∈ `{active, dispatching, suspended}`）⇒ **置 `tombstone`**（bump `claim_gen`，落 `cancelled`/`cancel_forced` ledger 行）。
  ⚠ 该路径是**终态翻转**（`suspended` 条目本不占槽 ⇒ 不是「释放槽位」）⇒ 旧 resume 入口（旧路径保留期）**不可复活**该 generation —— ⚠ **该保证以「墓碑无出边」写面守卫为前提**（认领路径锁内拒绝墓碑 + 状态回填禁回翻 + 同步 `delegate(resume_session)` 硬拒并锁内重验）⇒ **守卫是切换批前置项**；守卫落地前旧 resume 路径**仍可复活**墓碑条目 ⇒ 后端持槽在写而 handle 已 latch `terminal`、`cancel` 被短路 ⇒ **不可终止的幽灵写入者**（比原死胡同更严重）⇒ 不得以现状代码宣称该保证。
  ⚠ **隔离要求**：墓碑语义**只**作用于目标态 D3 控制路径；**当前注册给 front 的 legacy `cancel`** 在切换前**逐字保持 S5**（`suspended` ⇒ `slot_already_released`、不墓碑、不放槽）⇒ D9 过渡期真源不推翻 + 回滚无损 + legacy 用例（AC12/AC13）不动。
  ⚠ **残留缺口（多实例严格模式）**：停机判据（D5①）在 tripwire 命中时要求 `running0=false` 也**水位线前移** ⇒ 已暂停条目拿不到前移 ⇒ 证据不足 ⇒ `cancel` 被拒（不墓碑）
  ⇒ **该模式下「暂停后可终止」的**非 force** 路径仍不可达**（⚠ `force` 只跳证据门、不跳授权门 ⇒ `cancel({force:true})` **仍可达墓碑**；保守侧；闭合需另案裁定，**不得**放松严格模式；单实例下 `running0=false` 无附加要求 ⇒ 证据门可通过）。
  ⇒ **取代** `ADR-front-stop-ownership` D1/S5 的 `suspended` 分支（`idle` 一支不变 ⇒ backlog `cancel-idle-tombstone` **未闭合**）；过渡期旧 S5 仍是行为真源。
  ⇒ **真源**：`docs/adr/ADR-build-side-orchestration.md` D13.1（判据 V26）；审稿留档 `.rddf/reviews/adr-build-side-orchestration-d13-review.md`。
- **实现待做（builder 切换批）**：**三处门同时**处理（`lib/delegate-async.ts`）：① `cancel` 入口预检（`idle`/`suspended` 早退，在证据门之前）② `releaseSlotAuthorized` 的非占槽早退（在 `claim_gen`/`expectedStates` 判定之前 ⇒ **只扩 `expectedStates` 不生效**）③ 映射层判定（`slot_already_released` → 目标态「真终止 ⇒ `succeeded`」）+ 与 legacy 路径的**隔离开关**；
  墓碑行 + `claim_gen` bump；`cancel` 映射层把「对 `suspended` 真终止」如实映射（不再是 `cancel_not_terminated`）；
  迁移说明（用户暂停后原打算 resume ⇒ 将得到「已终止」）。
  ⚠ **原子性边界**：G-4 的**机制**必须同一提交（隔离开关 + 三处门 + 映射层 + 写面守卫）⇒ **可先于切面落地**；⚠ 真正拦路的门是**写面守卫**（墓碑无出边）—— 守卫未落地 ⇒ 旧 resume 仍可复活墓碑 ⇒ 幽灵写入者。

### 4.5 其它未完成项

| 项 | 归属 | 说明 |
|---|---|---|
| **切面（注册面）未生效** | architect（治理批同批落） | 本批把 D3 工具**定义**做好并测住，但**注册面逐字未改** ⇒ front 行为**零变化**（无窗口）。
  **理由（critic SHOULD_FIX）**：`prompts/front.md` §八 明文「切换门槛未满足 ⇒ front 行为仍按既有 Accepted ADR」，
  且现行 §1–§7 仍要求按**旧必填字段**（`scope`/`goal_key`/`session_id`）调用 ⇒ **先切 runtime 会让 front 的现行调用被 schema 拒绝**
  （`additionalProperties:false` + 缺 `task_handle`）⇒ **新旧口径矛盾 = 已开窗**。⇒ 本批**主动不切**（窗口关闭，且 `plugins/delegate.ts` 无 diff）。
  **切面配方见 §5**。 |
| **旧形状断言的「迁移」方式（本批偏离字面口径）** | builder（本批已做，登记口径） | handoff 原文要求「迁移 `tests/delegate-async.test.ts` 中钉旧形状/reason 码的断言」。本批**未逐条改写**那 162 条用例，而是：① 该文件**逐字未改**（继续钉旧形状实现）⇒ 单写者 / ledger / 槽位 / 停机证据的**安全语义覆盖不减**；② 新增 `tests/front-d3-tool-surface.test.ts`（19 例）**正面**钉 D3 面。**理由**：逐条改写 162 条用例会**丢掉**旧形状的机制覆盖（那些用例断言的是 ledger 行 / pair 态 / 停机证据，而 D3 面**看不到**这些）。⇒ **口径差异已显式登记**，不冒充「已按原文迁移」。 |
| **异步面 `resume` 入口撤回（功能差异）** | architect（恢复语义另案） | 新 `dispatch` 的 schema **不含** `resume_session`（D12：build 内部字段不进 front 可见 schema；`resume` 不进 D3 控制动作闭集）⇒ **异步面无 resume 入口**：被暂停的任务现在只能 `sessions` 观察或 `cancel` 终止。**同步面 `delegate` 仍保留 `resume_session`**（本批未切其工具面）⇒ 恢复能力**当前仍可达**，但只在同步面。⇒ 登记为**功能差异**（非缺陷）。 |
| **异步面 `remove` 字段当前是空操作（功能差异）** | architect（另案补宿主侧删除） | D12 要求 `remove` 进 front submit 面 ⇒ 本批**保留**该字段；但**异步派发即返回，没有「完成」钩子** ⇒ 宿主侧**不**执行删除 ⇒ 工具 description 已**如实**写明「异步派发面不代为删除」并指向终止动作。**同步面 `delegate` 已实现**（`brief.remove` ⇒ wait 结束后 `ctx.session.remove`）。⇒ 登记为**功能差异**（非缺陷）。 |
| **cancel 语义变化（对非占槽任务）** | 已在本批修正并登记 | 旧面**如实披露**「幂等 no-op（未终止、未墓碑）」；本批初版映射把它压成 `succeeded`（**假成功**）⇒ 已改为 `rejected`（`cancel_not_terminated`）。⇒ **变化方向 = 更保守**（不再过度声称）；能力缺口见 G-4（**已裁定 = D13.1**：目标态 `cancel` 对 `suspended` 真终止；实现待 builder 切换批）。 |
| 旧 ADR 消费面修订（D10 逐份） | architect（Task 7） | 本批**未**改旧 ADR 正文（ADR 明确「不本批顺手改」）。 |
| 双协议 contract test（build adapter × 非 build mock 同构） | architect + builder | 本批**未**新增非 build mock 夹具。 |
| `delegate` 工具面 D2 信封切换 | builder（切换批；**受 D13.2 契约 v3 实现阻塞**） | 缺口已裁定（D13.2，见 §4.1）⇒ 实现待做。 |
| oracle → critic 审稿 + 用户签批 | architect | 本批机制面改动**已过 critic 1 轮**（REJECT ⇒ 修订，§6）；**复审轮待跑**；治理面审稿归 architect 批。 |
| `.rddf/reviews/task-4-idempotency-persistence-decision.md` 的未提交改动 | 上游会话遗留 | 该文件的工作区改动**不在本批范围**（handoff 标注「用户/在途决策记录」）⇒ 本批**未**提交、未改动。 |

---

## 5. 切面配方（治理批同批落；**本批不执行**）

切面 = **三个改动同批**（缺一即 front 口径与 runtime 不一致）：

1. **注册面**：`plugins/delegate.ts` —— 导入改为 D3 形状的工厂（`cancelD3ToolDefinition` / `dispatchD3ToolDefinition` /
   `sessionsD3ToolDefinition` / `suspendD3ToolDefinition`）⇒ 注册 D3 形状（工具名仍是 5 个不变）。
2. **治理面**：`prompts/front.md` §八 时态翻转（目标态 → 现行）+ §1–§7 条款迁移（旧必填字段 → 用户级载荷 + `task_handle`）；
   `opencode.jsonc` 能力投影；`tests/config-guards.test.ts` 守卫对照表（旧守卫改写/退役 → 新守卫，含清掉 D3 description 里的过渡话术）。
3. **证据**：`front-switch-readiness.md` 更新切面状态 + 用户签批。

⚠ **切面（Task 5 注册面 + 治理面）同批落**：G-4 / G-1 两项裁定均已给出（2026-12-26 用户取选项 ①）⇒ 切面时两项**机制**须已就位。⚠ **但「G-4 与 G-1 必须同批」不是正确性硬约束**（两者正交，只落一面不产生契约/ADR 矛盾，只是另一面维持原未实现状态）⇒ 真实原子性边界 = ① G-1 v3 内部原子（契约文档 + 校验器 + 生产者 + 消费方 + 夹具同一提交）② G-4 机制原子（隔离开关 + 三处门 + 映射层 + 写面守卫同一提交）③ **切面**（注册面 + `prompts/front.md` §八 + `opencode.jsonc` + 守卫对照表同批翻转）。⇒ ①② **可先于切面落地**（旧注册路径不调 `validateEnvelope` ⇒ 升版不改变 front 行为 ⇒ 切换前的 readiness 举证不被阻塞）。

---

## 6. 审稿

- **critic（`build` 档，1 轮）**：结论 **REJECT / mergeable: no / scope_exceeded: true**
  —— 1 BLOCKER（暂停态 cancel 被映射成 `succeeded`，与终态 latch / 状态面自相矛盾）
  + 3 SHOULD_FIX（runtime 已切而治理面未切 ⇒ 双轨窗口已开；readiness 漏登 cancel 语义变化；D3 description 的 `resume` 过渡话术）
  + 2 NITS（`statusShapeOrUnknown` 非对象项；`terminal` 覆盖的下调方向注释）。
- **本批处置**：BLOCKER 已修（映射不再把「动作没做」报成 `succeeded` + 补 2 例负向用例）；
  SHOULD_FIX ①已修（**注册面逐字未改 ⇒ 零窗口**；D3 实现改名 `*D3ToolDefinition` 以示「目标态、非注册面」，
  并让 `plugins/delegate.ts` / `tests/delegate-async.test.ts` / 探针三个文件回到切面前的逐字状态 ⇒ 组清单与其它清单的锚点全部保持有效）；
  SHOULD_FIX ②已修（readiness 补登记 cancel 语义变化）；SHOULD_FIX ③已登记给 architect（§4.2）；
  NIT×2 已修。⇒ **复审轮待跑**（只验 BLOCKER 闭合 + 增量）。
- 治理面审稿（`prompts/**` / `opencode.jsonc` / `tests/config-guards.test.ts`）归 architect 批（**本批未动**）。
- **critic 复审轮（第 2 轮）**：**APPROVE / mergeable: yes / scope_exceeded: false** —— 第 1 轮 BLOCKER **已闭合**
  （逐条核验：映射分支、负向用例双向钉死、终态幂等未受影响、命名重整零 `LegacyToolDefinition` 残留、
  三个文件与切面前 diff 为空 ⇒ 零窗口属实、锚点重切与 drill PASS 声明一致）；3 条 SHOULD_FIX 处置核验通过；
  无新 BLOCKER / SHOULD_FIX。**2 条 NIT**：① `statusShapeOrUnknown` 的防御分支产出 `task_handle:""` 的幽灵条目
  ⇒ **已修**（改为**丢弃**非对象项，不产出占位行）；② 清单 `notes` 停在初版叙事 ⇒ **已修**（终稿描述，见 §7）。

## 7. 回滚

- 清单：`.rddf/rollback/build-side-orchestration.json`（Task 6 追加：分块反向内容锚点 + `tests/front-d3-tool-surface.test.ts` 的 delete；`lib/build-adapter.ts` 随整文件删除回滚）。
- 组清单 `.rddf/rollback/delegate-slot-kernel.json`：**本批逐字未改**（`plugins/delegate.ts` 无 diff ⇒ 锚点仍有效 ⇒ 其 4 个共享机制保持 `active` + 证据新鲜）。
  ⚠ **已知债务（如实登记）**：该组清单的**独立** drill 自 `build-side-orchestration`（2026-12-24）落地起**结构性不可满足** ——
  它删掉 `lib/delegate-async.ts`，而 `tests/front-d3-tool-surface.test.ts` 与 `tests/build-{adapter,orchestration-*}.test.ts` 依赖该文件
  ⇒ 副本里这些用例必然红；修它需把上述文件并入组清单 `delete[]` ⇒ 与 `build-side-orchestration` 的 `delete[]` 构成**共享删除**
  ⇒ 按 README「共享删除型 = 后退役者删条目」只能后者并入，**且** `build-side-orchestration` 的独立 drill 会因 `lib/build-adapter.ts` 被删而红
  ⇒ 两侧互锁 ⇒ **须另案裁定**（组清单合并 / 把 D3 载体移出被删文件 / 接受「两者同批回滚」）。⇒ 本批**不改组清单**（改则证据失效且无法重跑）。
- 演练：本清单的隔离副本 drill **ok: true**（回滚后副本内 `bun test tests/` exit 0）；基线 sha / content_hash 见清单的 `last_drill` 字段（避免正文与回填互指）。
- ⚠ **回滚顺序**（ADR D4/D10 / V12）：先停止新提交并**排空/确认无活跃写入者** → 再按清单回退 → 恢复旧 front 协议呈现。
