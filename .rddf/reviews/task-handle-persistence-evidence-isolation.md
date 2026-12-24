# 证据隔离评估：`task_handle` 映射持久化（D12 前置 2）

- **对象**：`build-side-orchestration` D12 前置 2 —— `task_handle ↔ (session_id, dispatch_id, generation…)` 映射持久化（另案 change）
- **依据**：`docs/adr/ADR-build-side-orchestration.md` D12 前置2 / V23；`docs/adr/ADR-host-control-state-evidence-isolation.md` D1–D7 / D5；`docs/architecture/host-write-inventory.md` W1–W11；`docs/front-user-interface-contract.md`；rdd-workflow 持久 session 设施（`.rddf/state/` 落点/写入约定）
- **日期**：2026-12-24｜状态：**修订 3 — arch oracle 审稿结论 APPROVE**（第 1 轮 REJECT 4 阻断 → 修订 2；第 2 轮 REJECT 3 窄修 → 修订 3（claim 失败分流 / `terminalAt` 必需+条件校验 / generation 作用域）；第 3 轮窄复审 **APPROVE**，仅覆盖三处窄修，不构成实现/Phase B readiness 批准）
- **前置 2 另案 change**：待建 `openspec/changes/task-handle-mapping-persistence/`（D12 明示另案 change）

## 1. 为什么需要持久化

D12 前置 2：handle 映射仅内存时，进程重启/跨实例后仍活跃的写入者无法被定位（只能 `unknown`）。持久化仅存 **handle ↔ 内部标识 + task generation 元数据**（不做任务队列/run 状态机；槽位/执行态真源仍 `pair.json`；D11）。

## 2. 落点与形态（项目 `.rddf`，对齐 rdd-workflow 持久 session 设施）

- **落点**：`<stateRoot>/.rddf/state/task-handles/<handle>.json`（每 handle 一文件；`<handle>` = `v1_[A-Za-z0-9_-]{22,}` ⇒ 安全文件名）。
- **为什么对齐 rdd-workflow**：rdd-workflow 持久 session 状态都落项目 `.rddf/state/`（逐项 `.gitignore` 登记 + 原子写 + 文件/目录互斥 + 每会话一文件先例 `plan-sessions/<session_id>.json`）。本设计沿用同款：**每 handle 一文件**（跨 handle 免并发覆盖）、`.gitignore` 显式新增 `.rddf/state/task-handles/`（该 `.gitignore` 注释明写新增状态子目录必须同批登记，否则工作树脏 ⇒ e2e 巡检停摆）、`writeJsonAtomic(..., {cleanupOnError:true})` + `withLock(<stateRoot>/.rddf/state/task-handles.lock)`。
- **不写 `.rddf/state/sessions.json`**：那是 rdd-workflow workflow stage session store（`kind` 闭集、`additionalProperties:false` schema、heartbeat→orphaned、per-kind singleton 冲突、`rddf sessions` CLI 消费）。D3 `task_handle` 是**任务（提交）级**句柄（同 front session 可有多个，无 heartbeat/orphan 语义）⇒ 语义不匹配，硬塞需改上游 schema/kind 且污染其 CLI/GC。**不写 `sessions.json`、不改 rdd-workflow**；只复用其落点与写入约定。
- **为什么 `stateRoot`**：与 `pair.json`/角色状态同一控制面根（ADR-canonical-root-normalization D2）；linked worktree / submodule 下 `stateRoot` = 主仓 / superproject ⇒ 同 clone 共用索引，且**不在**该后端 `workRoot` 内；与 rdd-workflow hook `_rddf_resolve_state_root` 同算法。
- **锁语义更正**：本仓 `withLock` 是 **`mkdir` 目录互斥锁**（非 POSIX `fcntl.flock`）——与 rdd-workflow `sessions.json` 的 file lock「同目的、不同实现」，随之沿用本仓既有 `withLock`（同 pair/role 等控制面）。该锁只保护 handle 文件集合的临界区，**不参与槽位/工作树准入仲裁**（唯一准入点仍 `pair.json` + `.role.lock`）⇒ 不违反 D4「不并列第二套锁」。

## 3. `stateRoot` 解析：**候选集合遍历**（修 oracle 阻断 1）

`task_handle` opaque（无 repo 上下文），且 submit 允许任意绝对 `project_dir`（front 位于 A、任务派到 B 是合法场景）⇒ 必须**逐候选尝试，不得命中错误候选就停**：

1. **显式 `project_dir` hint**（adapter 入参 / 旧 `suspend`·`cancel` 已有该 hint）；
2. **本 front 名下后端的登记根**：`listDelegatedSessions(ctx)` 过滤 `metadata.front_session_id === frontSessionId`，取 `metadata.canonical_root ?? metadata.work_root`（去重）；
3. **调用方 front session 的 `location.directory`**：`ctx.session.get({sessionID: frontSessionId})` → `location.directory` → `canonicalRoot(dir).stateRoot`；
4. 以上各候选均 `canonicalRoot(...)` 规范化 + 去重后**逐个**查 `<stateRoot>/.rddf/state/task-handles/<handle>.json`：命中即用；未命中继续下一候选；**全部未命中 ⇒ `unknown`**（不扫任意文件系统、不猜）。
- **无参名册**：跨上述全部候选根聚合（按 handle 去重）后过滤 `frontSessionId`。
- `queryBuildTasks` **转为 async**（需要 `ctx.session.get` / `listDelegatedSessions`）；Phase B 工具接线须相应 `await`。

## 4. Durability point 与提交顺序（修 oracle 阻断 2）

**危险窗口**：现行 `submitBuildTask` 先跑完整 dispatch（已占槽 + 投递）再建 handle ⇒ 在占槽/投递后、返回前崩溃 ⇒ 磁盘与内存都无 handle（活跃孤儿，正是前置 2 要消除的）。**必须调整顺序**：

1. `submitBuildTask` 先 `compileUserSubmit` → 生成 `handle` + `dispatchId`（内部 opaque id）；
2. 调 dispatch 时经**非 front 内部通道**（`toolContext.__adapterPersist` hook / 等价内部参数）告知 adapter 上下文；
3. dispatch 执行：`create session`（得到 `sessionId`）→ **调用 hook 持久化完整绑定** `(handle, sessionId, dispatchId, generation, workRoot, stateRoot, frontSessionId…)` → **然后才** `claimSlot`（占槽）→ `prompt`（投递）；
   - **首写失败（尚未占槽/投递）** ⇒ 清理已创建的 session + submit `rejected`（无 handle、不排队）；**不静默降级**；
   - **post-submit 未知**（占槽后 prompt 失败）⇒ 持久记录已存在 ⇒ 按 D12 返回 `accepted` + `handle`（状态 `unknown`），附持久化/投递诊断；不得 rejected；
   - **claim 失败分流**：仅**可证明本 session 未占槽/未登记**的明确拒绝（`claim.ok === false` 的 holder / stopping / lease 等分支）⇒ 删除已写 handle 记录（清理）+ `rejected`；**其余**（`claimSlot` 抛错、目录锁超时、`writePairs` 成功但 `writeRoleSession` 失败等**结果未知**）⇒ **保留记录**，按 post-submit unknown 返回 **`accepted` + `handle`**（**不得 rejected**；D12）。判别力测试：pair 已写 `dispatching` 随后 role 写失败 ⇒ 记录保留、accepted + handle。
4. 持久化失败**不得当旁路吞掉**（handle 映射是重启后定位活跃写入者的必要设施，区别于 W6 可选观测）：首写失败 fail-closed（rejected）；若将来出现在其它路径失败 ⇒ 暴露 degraded 诊断且 readiness 不得判绿。

## 5. 共享真源 = 磁盘；单调合并（修 oracle 阻断 3）

- **磁盘记录是共享真源，内存 tracker 仅缓存**。每次 `query` / `control`：先按 §3 解析候选根并**重新读盘**，合并进内存（合并后为准），不得以进程内旧内存为终判。
- **锁内复读 + 单调合并**：修改（control 状态变更 / 观测到终态）在 `withLock` 临界区内重新读盘，合并规则：
  - `terminal = old.terminal || new.terminal`（**不可逆**）；
  - `terminalAt`：首设后**不可被刷新/覆盖**；
  - `phase`：单调取大（`pending < running < finished`）；
  - 非 terminal 更新**不得**覆盖已 terminal 记录。
- 跨实例：B 置 terminal 后 A 的查询以**盘上 terminal**为准 ⇒ 同 session 新任务不会让旧 handle 复活（D3 terminal latch）。
- 状态（accepted/running/suspended/terminal/unknown）仍以 `pair.json` 当前槽位态 + 本 generation 的 phase/terminal 由 `mapInternalStateToD3` 组合；**terminal 一经持久即优先**（即使 pair 已 idle/新任务 active）。

## 6. 记录 schema v1 与校验（修 oracle 风险 4）

```jsonc
{
  "version": 1,
  "handle": "v1_…",
  "frontSessionId": "ses_…",
  "generation": 3,                 // 非负整数；水化时 tracker.seq = max(seq, generation)
  "phase": "pending|running|finished",
  "terminal": false,
  "terminalAt": null,              // 不可变（首设后不改）
  "sessionId": "ses_…",
  "dispatchId": "dsp_…",
  "workRoot": "/abs/path",
  "stateRoot": "/abs/path",
  "createdAt": "…RFC3339",
  "updatedAt": "…RFC3339"
}
```
- **必需字段**：`version/handle/frontSessionId/generation/phase/terminal/terminalAt/sessionId/dispatchId/workRoot/stateRoot/createdAt/updatedAt`（**含 `terminalAt`**：`terminal=true` ⇒ 合法且不可变的时间戳；`terminal=false` ⇒ `null`，违反即 fail-closed）；**`version` 未知/非法、文件名 ≠ 内容 `handle`、handle 非 opaque 形态、时间戳非法、`frontSessionId` 与调用方不符 ⇒ 一律 `unknown`/拒用（fail-closed）**（V23「未知版本 fail-closed」）。
- `dispatchId`：adapter 生成（`dsp_<uuid hex 16>` 形态，仅内部标识，不进 front 输出）；`workRoot`/`stateRoot` 必需。
- **generation 作用域**：generation 仅在 **`(handle, dispatchId)` 内**标识一次提交；**允许跨 handle 的数字重号**，**不承诺**全局/per-session 跨重启单调（不据此宣称「重启后不重号」）。水化时 `hydrate(record)` 做 `seq = max(seq, generation)` 仅为**本进程内**避免与已水化记录撞号的便捷，**不作**跨重启单调承诺。（若将来要求 per-session 单调 ⇒ submit 前须扫描该 session 持久记录取 max，属另案。）
- **terminal 来源**：`controlBuildTask` cancel 成功（tombstone）⇒ 立即持久 terminal + `terminalAt`；查询观测到 pair `state === "tombstone"` ⇒ 立即可单调置 terminal 并持久。**正常完成 / `vanished` 等由其它路径给出的终态** ⇒ 本另案明确依赖（`delegate`=submit+wait / Phase B 接线写入终态）；本另案保证「cancel + 观测 tombstone」两类 latch。

## 7. 容量 / 失效 / 清理（修 oracle 风险 5）

- **TTL**：`TASK_HANDLE_TTL_MS = 7d`（env `RDDF_TASK_HANDLE_TTL_MS` 测试隔离），**基于不可变 `terminalAt`**（不是可刷新的 `updatedAt`）；非 terminal 不因 TTL 失效。
- **CAP**：`TASK_HANDLE_CAP = 1024`（env `RDDF_TASK_HANDLE_CAP`）：超限时逐出**最旧 terminal**（按 `terminalAt`/`createdAt`）；**不逐出非 terminal**；活跃超过 CAP 时保留全部活跃并记诊断（不静默删活跃）。
- **有效期口径明示**：**handle 有效期 = `min(TTL, 容量保留期)`**（CAP 逐出可早于 TTL 使其变 `unknown` —— 明示，不宣称「固定 7 天可查」）。如将来要求固定 TTL 不被容量早退 ⇒ 改为「CAP 满时拒绝新 submit」另案讨论。
- **同临界区**：`submit` 的「扫描 — prune 过期 terminal — CAP 逐出 — 建新文件」与 control 的 RMW **全部在同一个 `withLock` 同步临界区内**（无 `await` 持锁），避免并发 submit 超限/重复逐出。
- **`.tmp-*` 残余**：`writeJsonAtomic(cleanupOnError:true)` 的清理是 best-effort；进程崩溃仍可能留下 `.tmp-*` ⇒ 按 ADR-host D4/D5 归 **③ 类开放残余**登记（不宣称无残留）。

## 8. 证据隔离归类（ADR-host D5 口径）

- 落点 `<stateRoot>/.rddf/state/` + 同批 `.gitignore` 新增 `.rddf/state/task-handles/` ⇒ 默认不进 `git status` 可见集合 ⇒ 默认不抬高 `artifacts`/不假越界。
- **按 D5 如实归 W 级 / ③ 类开放残余**（`.gitignore` 是**缓解**、非闭合证明：不覆盖已跟踪文件 / 本地 exclude 不传播；`.tmp-*` 崩溃残留同归 ③）；**用户 2026-12-24 指示落 `.rddf` ⇒ 视为接受该项残余**（在本评估与 W12 登记，**不得**被写成已闭合）。
- 缓解：新增路径从未被跟踪且 `.gitignore` 随仓传播；linked worktree/submodule 下 `stateRoot ≠ workRoot` ⇒ 不在该后端 `workRoot` 内。
- **host-write-inventory 同批义务（architect 写权）**：新增 **W12** 覆盖 正常文件 / 锁目录 / `.tmp-*` / prune 删除 / `stateRoot=workRoot` 与 linked-worktree 反向布局。

## 9. 已知局限 / 其它另案依赖（明示，不宣称完整恢复）

- **幂等记录不持久化**：submit/control 幂等结果仍仅内存（Phase A 现状）⇒ 重启后同 key 重试**不去重**；列为**前置 2 的已知局限 / readiness 依赖**（另案或后续补持久幂等记录），readiness 不得宣称完整恢复/幂等。
- **跨 host**：项目目录不共享 ⇒ `unknown`（与 rdd-workflow sessions 同一可见性假设）。
- 正常完成/`vanished` 终态写入依赖 Phase B / submit+wait adapter。

## 10. 同批义务

1. **独立 OpenSpec change**：`openspec/changes/task-handle-mapping-persistence/`（proposal/design/tasks；D12 明示另案）。
2. `.gitignore` 新增 `.rddf/state/task-handles/` + **`git check-ignore` 正例** + 强制跟踪后可见性反例 + e2e dirty 检查不因新目录停摆。
3. `docs/architecture/host-write-inventory.md` **W12**（architect）+ ③ 类残余接受记录。
4. rollback registry `proving` + 新清单 + 隔离副本 drill 回填（含 prune/锁目录/`.tmp-*` 说明）。
5. **`lib/**` 属机制面（治理面作用域表）⇒ 改动须 oracle→critic 治理面审查**（不新增 lib 文件只避开 `EXPECTED.lib` 清单变动，**不豁免**治理面审查；Phase A 的 `lib/build-adapter.ts` / `lib/delegate-async.ts` 改动须一并/同批补审）。
6. 判别力测试（最小集）：A front→B 工程重启恢复 + 跨根名册；两实例间 terminal 后新任务不复活；并发 terminal/non-terminal 更新单调合并；占槽前/投递前/返回前崩溃注入；首写失败 fail-closed；**pair 已写 dispatching 随后 role 写失败 ⇒ 记录保留 + accepted+handle（不得 rejected）**；CAP 并发/TTL 按 terminalAt；异常版本/字段/跨 front；linked worktree/submodule。
