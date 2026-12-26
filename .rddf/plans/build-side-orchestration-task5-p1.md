# build-side-orchestration Task 5 前置1（输入编译 + 工具层接线）Implementation Plan

> **For agentic workers:** Implement task-by-task, TDD 5-step, checkboxes track progress.

**Goal:** 按 `ADR-build-side-orchestration` **D12**（2026-12-24 用户确认，全量对齐 D3 路径）实施 Task 5 的前置 1：① **用户级输入编译**（build adapter 侧：front submit 输入只留用户级载荷 + `grants`/`remove` 用户授权/确认面；build 内部字段由 adapter 编译/派生）；② **工具层接线**（5 工具名不变；公开身份 `task_handle`；`dispatch`=submit / `delegate`=submit+wait / `sessions`=D3 status 只读面 / `suspend`·`cancel`=控制动作；D2/D3 返回枚举与失败分支）。

**Architecture:** 复用现有 delegate 机制（`claimSlot` / `releaseSlotAuthorized` / `waitStopped` / `stopGuardAt` / `ledger` / `pair` 单写者面），不新建锁/登记面/持久状态机；adapter 层只做**编译 + task_handle 映射 + D2/D3 映射**。`lib/build-adapter.ts` 保持纯核（无 I/O）；新代码落已登记的 `lib/build-adapter.ts` / `lib/delegate-async.ts`（避免新 lib 文件触发 `tests/config-guards.test.ts` `EXPECTED.lib` 治理面闸门）。现有工具/旧路径的内部实现**抽成可复用 core**（行为不变），旧工具输出格式暂保留直至切换（见 Phase B）。

**Tech Stack:** TypeScript（bun test）+ 现有 `lib/front-contract.ts` 校验器 + `lib/build-adapter.ts` 纯核。

---

## 关键口径与实施取舍（D12 授权范围；实现批须给出可测试编译入口）

| # | 取舍 | 取值（本计划） | 依据 / 备注 |
|---|---|---|---|
| K1 | front submit 入参 | 用户级载荷：`project_dir` / `task` / `goal` / `acceptance` / `idempotency_key?`；用户授权/确认面：`grants`（question 预批后传入）/ `remove`（用户确认）；**内部字段退出 schema**：`agent` / `scope` / `constraints` / `role_class` / `base` / `goal_key` / `plan_ref` / `resume_session` | D12 前置1 |
| K2 | `role_class` 编译 | 默认 `builder`（front 不再选类）；内部调用方可经**非 front 内部参数**（`internal_overrides`）提供，不进入 front 可见 schema | D12「`role_class` 选择归 adapter」；verifier/architect 经 front 暂不可选（后续批/内部） |
| K3 | `scope` 编译 | 默认 `["."]`（整个工程根；仍受 builder arch-deny + CONSTANT_DENY 约束）；内部 override 可收窄 | D1/D3（front 不再传 scope）；⚠ 默认放宽到全树是已知代价，计划内标出 |
| K4 | `goal_key` 编译 | `intent` = `goal`（回退 `task`）的 kebab slug（`slugifyKebab`，截断 64 字符）；`repo` 由调用方按 `stateRoot` 补（同旧逻辑）；**不得**复用为 `idempotency_key` | D12 |
| K5 | 其他内部字段 | `agent="build"`、`kind="engineering"`、`constraints=""`、`plan_ref` / `base` / `resume_session` = 未设（旧 resume 入口属旧路径保留期，见 Phase B） | D12 / 另有旧 resume 入口 |
| K6 | `task_handle` 映射 | **进程内内存**（`TaskGenerationTracker` 扩展：绑定 `{sessionId, workRoot, stateRoot, dispatchId?}`）；重启/跨实例/跨会话 ⇒ `unknown`；**持久化另案**（D12 前置2） | D12 前置2（未定稿前不做新状态文件） |
| K7 | 提交幂等 | `submitIdempotencyScopeKey(frontSessionId, idempotency_key)`；同 key 同请求指纹 → 返回首次结果；同 key 异指纹 → 冲突拒绝；缺 key 不去重 | `docs/front-user-interface-contract.md` D3 |
| K8 | post-submit 未知（dispatch 投递失败/结果未知） | **不得** `rejected`：返回 `{result:"accepted", task_handle}`（后续 status=`unknown`） | D12 工具面（旧 dispatch 该分支已保留槽位 + 返回 `delivery_known:false`） |
| K9 | `delegate` 映射 | submit rejected ⇒ `{result:"rejected", reason}`（不伪造 D2 信封）；accepted ⇒ wait 后 D2 信封（必需字段齐）；wait 未知/超时 ⇒ `terminal=false` + `verification="unknown"` | D12 |
| K10 | `sessions` 状态面 | 无参 = 名册（本 front session）；带 `task_handle` = 单任务；输出 `{task_handle, state, observed_at, 用户级摘要}`；不暴露 `session_id`/`run_id`/`node_id`/`role_class`/`pipeline_check`/`supersedes`/旧 reason 码 | D12 |
| K11 | `suspend`/`cancel` 控制 | 入参 `task_handle`（+ `idempotency_key?`、`force?`（cancel））；结果 `{action, result}` ∈ D3 控制结果枚举；`force` 成功 ⇒ `succeeded` + 风险文案 + `envelopeVerification=unknown`；证据不足且 force 不可用 ⇒ `rejected`；伪造/截断/未知版本/跨会话 handle ⇒ `unknown`/`rejected` 不崩 | D12 / D3 |

## 分期与归属（重要边界）

- **Phase A（builder，本计划的任务 1–4）**：纯核输入编译 + handle 映射 + adapter 编排 API（submit / status / control / delegate 映射）+ 新测试。**不改**现有 5 工具 schema/输出，不删旧路径 ⇒ 现有测试应全绿。
- **Phase B（工具层接线 / 切换；任务 5）**：把 5 工具定义切到 adapter API（输入/输出 D2/D3 化）。
  - 需同批改**治理面**：`prompts/front.md` §八 时态翻转 + §1–§7 条款迁移、`opencode.jsonc` 能力投影、`tests/config-guards.test.ts` 守卫对照表（旧守卫改写/退役 → 新守卫）⇒ **architect** 写 + oracle→critic 留档（builder 不单方面改治理面）。
  - 需改既有测试（`tests/delegate-async.test.ts` / `delegate-tool.test.ts` 等）到新契约（builder）+ readiness 证据（`.rddf/reviews/front-switch-readiness.md`）。
  - 依赖：**前置 2**（`task_handle` 持久化另案，必过 `ADR-host-control-state-evidence-isolation` 证据隔离评估）结论落地。
- **不做**：不新建 lib 文件（避免 `EXPECTED.lib` 治理面闸门）；不改 `pair.json`/`ledger.jsonl`/`.role.lock` 写面；不引入持久 run 状态机；不把 `resume` 加进 `CONTROL_ACTIONS`；不升 `schema_version`；不改旧 ADR 消费面（D10 切换后）。
  ⚠ **历史口径标注（不改写历史决策）**：「不升 `schema_version`」已被 **D13.2** 取代 ⇒ 契约现已升 **`schema_version=3`**（+ 可选 `delivery_evidence`）；「不改旧 ADR 消费面」仍成立（按 D10 于**切换之后**逐份修订）。

---

## File Structure

| File | Responsibility |
|---|---|
| `lib/build-adapter.ts`（纯核，扩展） | 输入编译纯函数 `compileUserSubmit`（K1–K5，无 I/O）；`slugifyKebab`；`TaskGenerationTracker` 扩展 handle↔internal 映射（K6）与按 frontSession 列举；用户级 reason 映射辅助 |
| `lib/delegate-async.ts`（扩展 + 抽 core） | ① 把既有 `dispatch` / `sessions` / `suspend` / `cancel` tool body 抽成可复用 core（行为逐字不变，旧 tool 仍格式化旧输出）；② 新增 adapter 编排 API：`submitBuildTask` / `queryBuildTasks` / `controlBuildTask`（+ 幂等 KV、handle 解析、D2/D3 映射） |
| `lib/delegate-core.ts`（如需） | 若 `delegate`=submit+wait 的 D2 信封映射需要内核辅助（尽量放 build-adapter 纯核，避免改 core） |
| `tests/build-orchestration-input-compile.test.ts`（新） | 任务 1：编译入口（用户级载荷 / 授权面 / 拒绝分支 / 内部字段不进 schema / goal_key 派生 / 默认 scope、role_class） |
| `tests/build-orchestration-adapter-api.test.ts`（新） | 任务 2–4：adapter submit/status/control/delegate 映射、幂等、post-submit 未知、handle 伪造/截断/未知版本/跨会话、terminal latch、force 风险文案、旧路径回归 |
| （Phase B，另批） | `prompts/front.md` / `opencode.jsonc` / `tests/config-guards.test.ts`（architect）; 工具定义切换 + 既有测试迁移（builder） |

---

### Task 1: 输入编译纯核（`lib/build-adapter.ts`）

**Files:**
- Modify: `lib/build-adapter.ts`
- Test: `tests/build-orchestration-input-compile.test.ts`

- [x] **Step 1（红）**：写 `compileUserSubmit` 用例：
  - 合法用户级载荷 ⇒ `ok:true`，compiled 含 `agent="build"` / `kind="engineering"` / `role_class="builder"` / `scope=["."]` / `goal_key.intent` 为合法 kebab slug（由 goal 派生，goal 空回退 task，超长截断）；
  - `grants`（经 question 预批）/ `remove`（用户确认）原样透传；非法 grants/remove 非 boolean ⇒ 拒绝（复用 `validateGrants` 语义时放 delegate-core 侧，编译层只做形态）；
  - 缺 `project_dir`（非绝对路径）/ `task` / `goal` / `acceptance` 空 ⇒ `ok:false, reason`；
  - `idempotency_key` 非法（空白/控制字符/超 128）⇒ 拒绝；缺 key 合法；
  - 内部字段（`agent`/`scope`/`role_class`/`base`/`goal_key`/`plan_ref`/`resume_session`/`constraints`）出现在用户输入对象 ⇒ **不读取**（未知字段忽略）或显式拒绝（二选一：建议「忽略未知字段（契约 D2 未知字段忽略）」+ 单测钉住不得被当 override 采信）；
  - 内部 `internal_overrides`（非 front 通道）可覆盖 `role_class`/`scope`（测试用）。
- [x] **Step 2**：跑 `bun test tests/build-orchestration-input-compile.test.ts` → 失败。
- [x] **Step 3（绿）**：实现 `compileUserSubmit` + `slugifyKebab`（纯函数，无 fs/锁 import；保持 `tests/build-adapter.test.ts` 的「纯核无 I/O」判据：不新增 fs/lock import）。
- [x] **Step 4**：重跑上述 + `tests/build-adapter.test.ts` 全绿。

### Task 2: handle 映射扩展（`TaskGenerationTracker`，内存）

**Files:**
- Modify: `lib/build-adapter.ts`
- Test: `tests/build-orchestration-input-compile.test.ts`（或独立 `tests/build-adapter.test.ts` 扩展段）

- [x] **Step 1（红）**：用例：`create(frontSessionId)` 后 `bind(handle, {sessionId, workRoot, stateRoot})` ⇒ `lookup(handle)` 可解析；`listByFrontSession(frontSessionId)` 返回该 front 会话的任务；`lookup` 未知/伪造 handle ⇒ `undefined`；terminal latch 与映射正交（terminal 后 lookup 仍返回且 status=terminal）；`status` 传入新内部态时 terminal 优先。
- [x] **Step 2**：跑 → 红。
- [x] **Step 3（绿）**：扩展 `TaskGeneration` 类型与 `bind` / `lookup` / `listByFrontSession`（纯内存；不做持久化；无 fs）。
- [x] **Step 4**：全绿。

### Task 3: adapter 编排 API（`lib/delegate-async.ts`）

**Files:**
- Modify: `lib/delegate-async.ts`
- Test: `tests/build-orchestration-adapter-api.test.ts`

- [x] **Step 1（红）**：写 adapter API 行为用例（用现有 fake ctx 模式，参考 `tests/delegate-async.test.ts`）：
  - `submitBuildTask`：用户级载荷 ⇒ accepted + `task_handle`（合法 v1 token）；同一 workRoot 第二 submit ⇒ rejected（无 handle、不排队）；提交前校验失败（缺 project_dir 等）⇒ rejected（无 handle）；**post-submit 未知**（prompt 抛错/delivery 未知）⇒ accepted + handle（不得 rejected）；
  - `queryBuildTasks`：无参 ⇒ 本 frontSession 名册（`{task_handle,state,observed_at,...}`，**不出现** `session_id`/`run_id`/`role_class`/旧 reason 码）；带 handle ⇒ 单任务；未知/伪造/截断 handle ⇒ `unknown`；终态（cancel 后）⇒ `terminal`；同 session 再 submit 新任务 ⇒ 旧 handle 仍按其 generation 状态（不复活）；
  - `controlBuildTask`：`suspend`/`cancel` 按 handle 成功 ⇒ `succeeded`（D3 控制结果枚举）；`cancel({force})`（证据不足）⇒ `succeeded` + `envelopeVerification=unknown` + 风险文案；证据不足且 force 不可用 ⇒ `rejected`；终态后重复控制幂等；未知 handle ⇒ `unknown`/`rejected` 不崩；跨 frontSession handle ⇒ `unknown`/`rejected`；
  - 幂等：同 `(frontSessionId, idempotency_key)` 同指纹 ⇒ 同结果；同 key 异指纹 ⇒ 拒绝；缺 key 不去重；
  - 不暴露旧 reason 码（`wait_no_op`/`slot_already_released`/`cancel_pending` 等）在 adapter 返回对象中。
- [x] **Step 2**：跑 → 红（API 尚不存在）。
- [x] **Step 3（绿）**：
  1. **抽 core**：把 `dispatchToolDefinition.execute` / `suspendToolDefinition.execute` / `cancelToolDefinition.execute` / `sessionsToolDefinition.execute` 的主体抽成导出内部函数（返回结构化结果而非 JSON 字符串），旧 tool 定义保留格式化（**旧输出逐字不变** → 现有测试全绿）。
  2. 实现 `submitBuildTask(ctx, userInput, opts)`：`compileUserSubmit` → 幂等表 → dispatch core（`admitBuildTask`/`claimSlot` 单写者链路，复用现有）→ 建 `TaskGenerationTracker` generation + bind → D3 submit 结果；错误映射 `rejected`（用户级 reason 摘要，不含内部码）；投递未知 ⇒ accepted + handle。
  3. 实现 `queryBuildTasks`：按 handle 映射取 pair/session 状态 → `mapInternalStateToD3` → 输出 D3 状态面（`observed_at`=now ISO；未知映射 `unknown`）。
  4. 实现 `controlBuildTask`：解析 handle（未知/伪造 ⇒ rejected/unknown）；调 suspend/cancel core；用 `mapStopControlResult`/`mapReleaseAuthToControl` 映射结果枚举；force ⇒ `envelopeVerification=unknown` + 风险文案；终态幂等（`controlOutcomeForState` 复用）。
  5. （`delegate`=submit+wait 的 D2 信封映射：若在 Phase A 落地，复用 `mapLegacyOutcome` 生成 D2 信封必需字段并由 `validateEnvelope` 校验；否则登记为 Task 4。）
- [x] **Step 4**：跑新测试 + 既有 `tests/delegate-async.test.ts` / `delegate-tool.test.ts` 全绿（抽 core 零行为变化证据）。

### Task 4: `delegate` = submit+wait 的 D2 映射（adapter 层）

**Files:**
- Modify: `lib/build-adapter.ts` / `lib/delegate-async.ts`
- Test: `tests/build-orchestration-adapter-api.test.ts`

- [x] **Step 1（红）**：用例：`mapDelegateResultToEnvelope`（或 `submitAndWaitBuildTask`）：
  - submit rejected ⇒ `{result:"rejected", reason}`（**无** D2 信封）；
  - accepted + wait 终态（succeeded∧verified / unverified / failed / unknown）⇒ D2 信封，`validateEnvelope` ok；
  - wait 未知/超时 ⇒ 信封 `terminal=false`、`verification="unknown"`；
  - 信封必需字段齐（schema_version=2 / provenance=`backend_self_report` / observed_at RFC3339）；枚举冲突 fail-closed；`unverified` 措辞义务（不宣称完成）。
    ⚠ **历史口径标注（不改写历史决策）**：`schema_version=2` 已被 **D13.2** 取代 ⇒ 现为 **`schema_version=3`**（+ 可选 `delivery_evidence`；落地提交 `71bc615`）。
- [x] **Step 2** → 红；**Step 3（绿）**实现；**Step 4** 跑绿。

### Task 5（Phase B — 工具层接线 / 切换；需 architect + 前置 2，另批）

**Files（治理面 → architect）:** `prompts/front.md` §八 / `opencode.jsonc`（真源 `opencode.jsonc.opencode-go`）/ `tests/config-guards.test.ts`（守卫对照表）
**Files（机制 → builder）:** 5 工具定义切到 adapter API；既有测试迁移；`.rddf/rollback/build-side-orchestration.json` 分块锚点 + drill；`.rddf/reviews/front-switch-readiness.md`

- [ ] 前置：`task_handle` 持久化另案（D12 前置2）结论落地。
- [ ] 工具定义切换（`dispatch`/`delegate`/`sessions`/`suspend`/`cancel`，输入/输出 D2/D3 化；`task_handle` 入参；旧输出字段移除）。
- [ ] 治理面（architect + oracle→critic）与守卫对照表（旧守卫改写/退役 → 新守卫；行为型去内部化断言 + 注入泄漏判别力）。
- [ ] readiness 证据逐项（功能对等项 → 实现文件/函数 → commit → 命令/退出码 → 正/负向用例）+ 用户签批；AC-1/2/3、V02/V04、V20–V25 举证后才勾。
- [ ] 回滚锚点（内容锚点 ≤ maxLen、唯一命中）+ 隔离副本 drill PASS 回填 registry。

---

## 验证（本批 Phase A 完成判据）

- `bun test tests/build-orchestration-input-compile.test.ts tests/build-orchestration-adapter-api.test.ts` 全绿
- `bun test tests/build-adapter.test.ts tests/build-adapter-admission.test.ts tests/delegate-async.test.ts tests/delegate-tool.test.ts` 全绿（抽 core 零行为变化）
- `bun test tests/` 全量绿 + `bash scripts/check-upstream-anchors.sh` 31/31
- 遗留清扫：新代码无 TODO/临时日志/skip 测试；无新 lib 文件（`EXPECTED.lib` 不变）；无新状态文件（K6）
