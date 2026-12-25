# front 切换 readiness 证据（ADR-build-side-orchestration D12）

> **日期**：2026-12-25｜**起草**：builder（handoff Task 6 机制面切片）｜**状态**：**机制面最小切片已落地；D12 切换整体未达标**
> **真源**：`docs/adr/ADR-build-side-orchestration.md` D12（前置1 / 前置2 / 工具面 / 切换门槛与证据）；命名权威：`docs/front-user-interface-contract.md`（D2/D3）
> **计划**：`.rddf/plans/build-side-orchestration-task5-p1.md` Phase B（任务 5 = 工具层接线/切换）

## 0. 一句话结论（先说不夸大）

**四个异步工具（`dispatch` / `sessions` / `suspend` / `cancel`）已切到 D3 协议形状并有正/负向用例钉住；
但 D12 的「切换达标」整体**未达成** —— ① `delegate`（submit+wait）的工具面尚未切（D2 信封的**交付证据通道缺口**未裁决）；
② 治理面（`prompts/front.md` 时态翻转 / `opencode.jsonc` 能力投影 / `tests/config-guards.test.ts` 守卫对照表）未动（architect 批）；
③ 双协议 contract test 与 oracle→critic 审 + 用户签批未做。**
⇒ **AC-1 / AC-2 / AC-3、V02 / V04、V20–V25 保持未勾**；本文件**不**宣称 D12 readiness。

---

## 1. 本批范围（机制面 · builder）

| 项 | 内容 |
|---|---|
| 切到 D3 的工具 | `dispatch`（= D3 submit）、`sessions`（= D3 status 只读面）、`suspend` / `cancel`（= D3 控制动作） |
| 新增机制能力 | `submitAndWaitBuildTask`（`delegate` = submit+wait 的 D2 信封映射；**未接工具面**，见 §4 缺口 G-1） |
| 保留的旧路径 | `dispatchLegacyToolDefinition` / `sessionsLegacyToolDefinition` / `suspendLegacyToolDefinition` / `cancelLegacyToolDefinition` —— **行为逐字不变**；不再注册为 front 工具；仍被 adapter 内部调用；作回滚锚点 |
| 纯核扩展 | `lib/build-adapter.ts`：`buildEnvelopeFromLegacyOutcome` 增 `terminal` 权威终态覆盖（**只允许「确认是终态」方向**，不得把非终态说成终态） |
| 注册面 | `plugins/delegate.ts` **无改动**（5 个工具名不变；schema/描述由 `lib/delegate-async.ts` 的定义派生 ⇒ 自动切到 D3） |

**不在本批**（⇒ 交 architect / 另案，见 §4）：`delegate` 工具面的 D2 信封切换、治理面时态翻转与守卫改写、旧 ADR 消费面修订（Task 7 / D10）。

---

## 2. 功能对等项逐条举证

> 形态：**功能对等项 → 实现文件/函数 → commit → 执行命令 + 退出码 → 正向/负向用例**。
> 本批只覆盖**已落地**的项；未落地项在 §4 登记，**不在此表冒充已对等**。

| # | 功能对等项 | 实现文件 / 函数 | commit | 命令 + 退出码 | 正向用例 | 负向用例 |
|---|---|---|---|---|---|---|
| F-1 | `dispatch` = D3 submit：用户级载荷 → `{result:"accepted", task_handle}` | `lib/delegate-async.ts::dispatchToolDefinition` → `submitBuildTask` | `78cd03b` | `bun test tests/front-d3-tool-surface.test.ts`（exit 0） | 受理 ⇒ 合法 opaque token（`isOpaqueTaskHandle` 真）、出参键集恰为 `{result, task_handle}` | 缺 `acceptance` ⇒ `{result:"rejected", reason}` 且**无** `task_handle`；post-submit 未知（投递抛错）⇒ **仍 accepted + handle**（不得 rejected） |
| F-2 | `dispatch` 入参面去内部化（V21） | 同上（schema 由 `compileUserSubmit` 消费） | `78cd03b` | 同上（exit 0） | schema 恰为 7 个用户级字段；`pair.json` 的 `role_class=builder`、`goal_key.intent=a-txt`（由 goal 派生） | **注入** `role_class/scope/goal_key/agent/base` ⇒ 全部**不被采信**（role_class 仍 builder、intent 非注入值） |
| F-3 | `sessions` = D3 status 只读面 | `lib/delegate-async.ts::sessionsToolDefinition` → `queryBuildTasks` | `78cd03b` | 同上（exit 0） | 名册 / 单任务；出参键集恰为 `{observed_at, state, summary, task_handle}`；`validateStatus` 通过 | 伪造 / 截断 / 未知版本 / 跨会话 handle ⇒ `state="unknown"`（不崩） |
| F-4 | `suspend` / `cancel` = D3 控制动作 | `lib/delegate-async.ts::suspendToolDefinition` / `cancelToolDefinition` → `controlBuildTask` | `78cd03b` | 同上（exit 0） | 暂停 ⇒ `{action:"suspend", result:"succeeded"}`；终止 ⇒ `succeeded` 且状态面转 `terminal`；`validateControlResult` 通过 | 证据不足且 force 不可用 ⇒ `rejected` + `forcedAvailable`；force ⇒ `succeeded` + `envelopeVerification="unknown"` + 风险文案；伪造 / 跨会话 handle ⇒ `rejected`/`unknown` |
| F-5 | 终态后重复控制幂等（D3） | `controlBuildTask`（terminal latch 优先） | `78cd03b` | 同上（exit 0） | 终止后重复终止 ⇒ 仍 `succeeded` | —— |
| F-6 | 旧内部 reason 码 / build 内部标识不出现在 front 出参面（V20） | 工具层形状校验（`validateSubmitResult` / `validateStatus` / `validateControlResult`）+ fail-closed 降级 | `78cd03b` | 同上（exit 0） | 四工具出参均不匹配 `ses_/run_id/node_id/role_class/pipeline_check/supersedes/slot_already_released/wait_no_op/cancel_pending/stop_judge/claim_gen/session_id/goal_key/dispatch_id` | —— |
| F-7 | 内部单写者 / ledger / 槽位 / 停机证据语义**不回退** | `*LegacyToolDefinition`（逐字不变）+ adapter 内部调用改指向它们 | `78cd03b` | `bun test tests/delegate-async.test.ts`（162 例，exit 0）；`bun test tests/` 2194 pass / 1 skip / 0 fail | 旧路径全部回归用例保持绿 | —— |
| F-8 | `delegate` = submit+wait 的 D2 信封映射（**机制面能力**，未接工具面） | `lib/delegate-async.ts::submitAndWaitBuildTask` → `buildEnvelopeFromLegacyOutcome` | `78cd03b` | 同上（exit 0） | 受理后达终态 ⇒ 信封 `terminal=true`、`validateEnvelope` 通过 | submit 被拒 ⇒ `{result:"rejected", reason}` 且**不伪造**信封；等待超时 ⇒ `terminal=false` + `verification="unknown"` |
| F-9 | 回滚可达（ADR D12「分块反向内容锚点」） | `.rddf/rollback/build-side-orchestration.json`（+13 条锚点 + 1 条 delete） | `78cd03b` | `bun scripts/rollback-drill.ts .rddf/rollback/build-side-orchestration.json` ⇒ **ok: true**（隔离副本回滚后 `bun test tests/` exit 0） | 清单在当前工作树可执行（`find` 恰好 1 次） | —— |

**注册面未变**（AC11 口径）：`plugins/delegate.ts` 仍注册 5 个工具（`delegate` / `dispatch` / `sessions` / `suspend` / `cancel`），**未新增** `task` / `status` 工具；`resume` **未**进入 D3 控制动作闭集（`CONTROL_ACTIONS = [status, suspend, cancel]`）。

---

## 3. 验证命令与退出码（本批实际执行）

| 命令 | 退出码 | 结果 |
|---|---|---|
| `bun test tests/` | 0 | 2194 pass / 1 skip / 0 fail（71 文件） |
| `bun test tests/front-d3-tool-surface.test.ts` | 0 | 16 pass / 0 fail |
| `bun test tests/delegate-async.test.ts` | 0 | 162 例旧路径回归全绿 |
| `bash scripts/check-upstream-anchors.sh` | 0 | OK（31/31 语义锚点命中） |
| `bun scripts/model-catalog-check.ts --mode verified` | 0 | PASS（47 引用 / 0 未核验） |
| `bun scripts/rollback-drill.ts .rddf/rollback/build-side-orchestration.json` | 0 | `ok: true`（隔离副本：回滚后 `bun test tests/` exit 0） |

---

## 4. 缺口与未完成项（**明确登记，不得当已达标**）

### 4.1 交付证据通道缺口（G-1）—— 阻塞 `delegate` 工具面切换 ⇒ 须 architect 裁定

- **事实**：D3 状态面只带 `{task_handle, state, observed_at, summary}`（ADR D12 工具面口径）。
  `submitAndWaitBuildTask` 因此**只能**产出 `user_outcome="partial"` + `verification="unknown"`；
  **无法**产出 `completed`/`verified`，也**无处承载** `ADR-delegate-committed-change-evidence` 的 A/U 归因证据
  （`changed_files` / `evidence_base` / `evidence_head` / `scope_check` …）与
  `ADR-delegate-delivery-evidence` 的「证据字段 + 问用户重试」措辞义务。
- **为何不能就地补**：`docs/front-user-interface-contract.md` D2 的 `schema_version=2` 信封**没有**证据字段；
  D12 明文**不升 `schema_version`** ⇒ 要么扩契约（升版本，须 architect + 契约评审），
  要么在 D3 状态面另加证据通道（契约面变更），要么 `delegate` 保留旧证据富契约并**并列**给 D2 信封。
- **本批处置**：只交付**机制面能力**（`submitAndWaitBuildTask`）+ 保守映射（fail-closed：`verification=unknown`）；
  **不切 `delegate` 工具面**，**不**宣称 `delegate` 功能对等。

### 4.2 治理面未动（G-2）—— architect 批

- `prompts/front.md` §八 时态翻转与 §1–§7 条款迁移（当前 §八 仍是 D12 目标态 + 「门槛未满足前不生效」）。
- `opencode.jsonc`（真源 `opencode.jsonc.opencode-go`）能力投影。
- `tests/config-guards.test.ts` 守卫对照表：旧守卫（`AC10-⑤`：dispatch 的 description 必须写明
  「verifier 必填」与「resume 重填」）在本批**仍绿**（新 dispatch 的 description 保留了「旧路径的基线（base）、
  verifier 取证基线与续接（resume）等内部参数已由构建侧适配器编译」的过渡说明），
  但其**语义已陈旧**（front 已不再传这些参数）⇒ 须 architect 改写为 D3 口径。

### 4.3 幂等 / 恢复的已知局限（依 Task 4 裁决「选 B」登记）

- **失效域**：宿主重启后，同 `(front_session_id, idempotency_key)` 的重复 submit **不去重**
  （幂等记录仅在内存：`submitIdempotencyStore` / `controlIdempotencyStore`）。
  首任务仍活跃 ⇒ 第二次 submit 在**唯一原子准入点被拒**（非首次结果）；首任务已终态 ⇒ **新建第二个任务**（重复劳动）。
- **并发安全**：同树并发写入仍被唯一原子准入点挡住（`claimSlot` 槽位表按 `workRoot` 唯一；
  合同测试 `tests/build-side-orchestration-contract.test.ts` 已有实证）⇒ **不构成同树双写者**。
- **活跃孤儿恢复 runbook**：客户端丢失任务标识时 ⇒ 用 `sessions`（无参名册）发现孤儿 ⇒
  人工确认后用 `suspend` / `cancel`（既有控制面）收口；**不要**用旧内部入口。
- **不宣称**：本 readiness **不得**被解读为「完整恢复」或「幂等已兑现」。
  （依据：`.rddf/reviews/task-4-idempotency-persistence-decision.md` §3-B；`.rddf/reviews/task-handle-persistence-evidence-isolation.md` §9）

### 4.4 其它未完成项

| 项 | 归属 | 说明 |
|---|---|---|
| **旧形状断言的「迁移」方式（本批偏离字面口径）** | builder（本批已做，登记口径） | handoff 原文要求「迁移 `tests/delegate-async.test.ts` 中钉旧形状/reason 码的断言」。本批**未逐条改写**那 162 条用例，而是：① 该文件**继续**钉旧形状实现（**别名导入** `*LegacyToolDefinition`）⇒ 单写者 / ledger / 槽位 / 停机证据的**安全语义覆盖不减**；② 新增 `tests/front-d3-tool-surface.test.ts`（16 例）**正面**钉 D3 面（入参去内部化 + 注入不被采信 + 三种结果枚举 + 终态幂等 + force 风险文案 + 旧码不外泄）。**理由**：逐条改写 162 条用例会**丢掉**旧形状的机制覆盖（那些用例断言的是 ledger 行 / pair 态 / 停机证据，而 D3 面**看不到**这些），且回滚清单要求「find 恰好命中 1 次」⇒ 285 处改名无法用分块锚点表达（故改用别名导入）。⇒ **口径差异已显式登记**，不冒充「已按原文迁移」。 |
| **异步面 `resume` 入口撤回（本批的功能差异）** | architect（恢复语义另案） | 新 `dispatch` 的 schema **不含** `resume_session`（D12：build 内部字段不进 front 可见 schema；`resume` 不进 D3 控制动作闭集）⇒ **异步面无 resume 入口**：被暂停的任务现在只能 `sessions` 观察或 `cancel` 终止。**同步面 `delegate` 仍保留 `resume_session`**（本批未切其工具面）⇒ 恢复能力**当前仍可达**，但只在同步面。⇒ 登记为**功能差异**（非缺陷），恢复语义入口按 ADR D12 另案。 |
| **异步面 `remove` 字段当前是空操作（功能差异）** | architect（另案补宿主侧删除） | D12 要求 `remove`（"完成后删除工程 session，须用户确认"）进 front submit 面 ⇒ 本批**保留**该字段（与契约一致）；但**异步派发即返回，没有「完成」钩子** ⇒ 宿主侧**不**执行删除（旧 `dispatch` 同样只把 `brief.remove` 传下去、无人消费）⇒ 工具 description 已**如实**写明「异步派发面不代为删除」并指向终止动作。**同步面 `delegate` 已实现**（`brief.remove` ⇒ wait 结束后 `ctx.session.remove`）⇒ 异步面的清理能力**当前可达**（用 `cancel` + `remove`），但不是「提交时声明、完成后自动删」。⇒ 登记为**功能差异**（非缺陷）。 |
| 旧 ADR 消费面修订（D10 逐份） | architect（Task 7） | 本批**未**改旧 ADR 正文（ADR 明确「不本批顺手改」）。 |
| 双协议 contract test（build adapter × 非 build mock 同构） | architect + builder | 本批**未**新增非 build mock 夹具。 |
| `delegate` 工具面 D2 信封切换 | architect（受 G-1 阻塞） | 见 §4.1。 |
| oracle → critic 审稿 + 用户签批 | architect | 本批**未**审（机制面改动触及公开工具契约 ⇒ 按角色矩阵须 critic 审；见下「审稿」）。 |
| `.rddf/reviews/task-4-idempotency-persistence-decision.md` 的未提交改动 | 上游会话遗留 | 该文件的工作区改动**不在本批范围**（handoff 标注「用户/在途决策记录」）⇒ 本批**未**提交、未改动。 |

---

## 5. 回滚

- 清单：`.rddf/rollback/build-side-orchestration.json`（Task 6 追加：13 条分块反向内容锚点 + `tests/front-d3-tool-surface.test.ts` 的 delete；`lib/build-adapter.ts` 随整文件删除回滚）。
- 演练：`bun scripts/rollback-drill.ts .rddf/rollback/build-side-orchestration.json` ⇒ **ok: true**（隔离副本；回滚后 `bun test tests/` exit 0）。
- ⚠ **回滚顺序**（ADR D4/D10 / V12）：先停止新提交并**排空/确认无活跃写入者** → 再按清单回退 → 恢复旧 front 协议呈现。

## 6. 审稿

- 本批（机制面）**未**走 oracle → critic（builder 侧机制改动；按角色矩阵，触及公开工具契约 ⇒ 应走 critic `build` 档审稿；**待补**）。
- 治理面（`prompts/**` / `opencode.jsonc` / `tests/config-guards.test.ts`）由 architect 写并 oracle → critic 留档（**本批未动**）。
