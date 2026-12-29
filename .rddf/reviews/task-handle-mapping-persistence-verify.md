# task-handle-mapping-persistence —— 验收报告（D12 前置 2）

> **性质**：builder 自带的**逐 change 验收**（角色内建的 verifier 面）。
> **未启用 `rdd-verifier` skill** —— 该 skill 的 canonical 前置「P3 archive gate 触发（`iteration.json` 里该 change 的 `status ∈ {in_worktree, completed}`、`tasks_done == tasks_total > 0`、未归档）」**不成立**：本仓无 `.rddf/state/iteration.json`（`.rddf/state/` 下无该文件）⇒ 该 change 未登记 ⇒ 按角色矩阵走**本地验收**。
> **实施位置**：主仓 `/home/ubuntu/.config/opencode`（实现提交 `26df158` + 后续批 `ce11e6e` 等，**已合入 master**；本 change 的实现随 BSO 主线一并落地，无独立 worktree 残留）。
> **验收日期**：2026-12-29｜**验收人**：builder（角色内建 verifier 面）。

## 1. 判据来源

| 优先级 | 来源 | 内容 |
|---|---|---|
| 1（用户） | 本次指令 | 「切 builder 收口 task-handle-mapping-persistence」（= 验收 + 归档） |
| 2 | `openspec/changes/task-handle-mapping-persistence/proposal.md` 的 `## Acceptance` | **AC-1..AC-6**（6 条，全部已勾选 `[x]`） |
| 3 | 本次变更自身声明 | `## What Changes`（In Scope / Out of Scope）+ `design.md` 的「模块边界 / 关键点 / 不做·边界」 |
| 4 | ADR 的 Verification 章 | `docs/adr/ADR-build-side-orchestration.md` 的 **V23**（D12 前置 2 的映射见下） |

**AC 计数**：6（AC-1..AC-6）。**已用轮次**：1（第 1 轮全绿，无返工）。

**V23 → AC 映射**（据 `ADR-build-side-orchestration` Verification 章 + `proposal.md` 的 AC 段）：
V23「D12 前置 2：映射持久化」⇒ **AC-1**（落点 + schema v1 + fail-closed）、**AC-2**（durability point + 失败分流）、**AC-3**（盘为共享真源 + 单调合并）、**AC-4**（候选根遍历）、**AC-5**（容量 / TTL）、**AC-6**（同批义务：`.gitignore` + 证据隔离登记 + 回滚面）。

## 2. 逐条判定

### AC-1（落点 / 记录 schema v1 / 未知版本·跨 front fail-closed）—— ✅ PASS

- **实现**：`lib/delegate-async.ts:2821` `TASK_HANDLES_REL_DIR = <stateRoot>/.rddf/state/task-handles`（每 handle 一文件）；`lib/delegate-async.ts:2862` `isValidPersistedRecord`（schema v1 校验器）；`lib/delegate-async.ts:2883` `readTaskHandleRecord`（读盘 + 校验 + `raw.handle !== handle` 拒绝）；`lib/delegate-async.ts:3184-3203` 写入端（`version: 1` / `terminalAt: null` / `createdAt` / `updatedAt` 全字段）。
- **schema v1 必需字段**（`isValidPersistedRecord` 逐项）：`version === 1` / `handle`（opaque 形态）/ `frontSessionId`（非空）/ `generation`（非负整数）/ `phase ∈ {pending,running,finished}` / `terminal`（boolean）/ `sessionId` / `dispatchId` / `workRoot` / `stateRoot`（均非空）/ `createdAt` + `updatedAt`（合法时间戳）。
- **`terminalAt` 条件校验**：`terminal === true ⇒ terminalAt` 必须是合法时间戳；`terminal !== true ⇒ terminalAt` **必须**为 `null`（两个分支都判 ⇒ 不是「terminal=false 时忽略 terminalAt」）。
- **fail-closed 三条**（`readTaskHandleRecord` 返回 `undefined` ⇒ 上层一律判 `unknown`，从不 fail-open）：
  ① **未知版本**：`raw.version !== 1` ⇒ 非法；
  ② **跨 front**：`rec.frontSessionId !== frontSessionId` ⇒ `controlBuildTask` 返 `unknown`（`lib/delegate-async.ts:3502-3504`）、`queryBuildTasks` 单任务查询返 `unknown`（`:3394-3395`）、名册聚合跳过该记录（`:3419`）；
  ③ **异常字段**：任一必需字段类型不符 ⇒ 非法。
- **证据**：`tests/build-orchestration-task-handle-persistence.test.ts:217`（落点 + v1 记录 + `terminalAt=null`）、`:289`（「异常版本/字段/跨 front ⇒ unknown（fail-closed）」）、`:264`（terminal latch 跨重启不复活 + `terminalAt` 不可变）。
- **命令**：`bun test tests/build-orchestration-task-handle-persistence.test.ts` ⇒ **16 pass / 0 fail**（16 例全文件）。

### AC-2（durability point：占槽/投递前持久化；首写失败 rejected；claim 结果未知 ⇒ 保留记录 + accepted+handle）—— ✅ PASS

- **实现顺序**（`lib/delegate-async.ts:1498-1513`）：`adapterHook.persist(sid, {stateRoot, workRoot})` **在** `planSlot`（`:1514`）**与** `claimSlot`（`:1516`）**之前**执行 ⇒ 完整绑定先落盘，后占槽、后投递。
- **分支一 · 首写失败 ⇒ rejected**：`persist` 返回 `ok !== true` ⇒ 移除已创建 session（`:1506-1510`）⇒ `throw fail("adapter_persist_failed")` ⇒ 上层 `classifySubmitOutcome` 判「可证明未占槽/未登记」⇒ `cleanupRejected()` + `{result:"rejected", reason:…}`（`:3303-3306`）。**不留残留 handle 记录**。
- **分支二 · claim 明确拒绝 ⇒ rejected + 清理记录**：`claim.ok === false` ⇒ `onClaimRejected()`（`:1529`）⇒ `cleanupRejected()` ⇒ rejected（`:3275-3277`）。测试 `:359` 断言「不残留 handle 记录」。
- **分支三 · claim 结果未知 ⇒ 保留记录 + accepted + handle**：`catch` 块（`:3292-3302`）中 `cls === "accepted_unknown"` ⇒ **保留记录** + `{result:"accepted", task_handle: handle}`，注释明写「不得 rejected，D12」。触发面：`claimSlot` 抛错 / 锁超时 / `writePairs` 后 `writeRoleSession` 失败。
- **边界 · 幂等键**：`idempotency_key` 非法 ⇒ `rejected`（`controlBuildTask` `:3487-3489` / submit 侧同口径）。
- **证据**：`tests/...task-handle-persistence.test.ts:359`（明确拒绝 ⇒ rejected 且不残留）、`:371`（claim 结果未知 ⇒ 记录保留 + accepted + handle，**不得 rejected**）、`:549`（**首写失败 fail-closed**：持久化不可写 ⇒ rejected、无 handle、已建 session 被清理、诊断 `degraded`）。
- **命令**：同上 ⇒ 16 pass / 0 fail。

### AC-3（盘为共享真源 + 单调合并：terminal/terminalAt 不可逆、phase 单调；新任务不复活旧 handle）—— ✅ PASS

- **实现**：`lib/delegate-async.ts:2902-2916` `mergeRecords`（**单调合一的唯一真源**）：
  - `terminal = cur.terminal || next.terminal` ⇒ **只增不减**；
  - `terminalAt = cur.terminalAt ?? (terminal ? next.terminalAt ?? next.updatedAt : null)` ⇒ **首设不可变**（已有值永不被覆盖）；
  - `phase = PHASE_ORDER[cur.phase] >= PHASE_ORDER[next.phase] ? cur.phase : next.phase` ⇒ **单调不回退**（`PHASE_ORDER = {pending:0, running:1, finished:2}`，`:2824`）；
  - `createdAt` / `generation` / `sessionId` / `dispatchId` **恒取旧值** ⇒ 身份不被后写改写。
- **盘为真源**：`updatePersistedTask`（`:2996-3025`）每次 **重新读盘** + `mergeRecords` + 原子写；`queryBuildTasks` / `controlBuildTask` 每次重读盘（`:3392` / `:3500-3502`）；内存 `buildTaskTracker` 仅缓存（水化路径 `hydrateAndMerge`，`:3069-3083`）。
- **水化校验**：`lib/build-adapter.ts:164-190` `TaskGenerationTracker.hydrate`（handle 形态 / `frontSessionId` 非空 / `generation` 非负整数 / `phase` 枚举 四项校验；**已存在则返回既有条目** ⇒ 不覆写）；`remove`（`:193`）/ `clear`（`:198`）。
- **新任务不复活旧 handle**：generation 作用域 = `(handle, dispatchId)`；`hydrate` 对已存在 handle 直接返回既有条目 ⇒ 新提交不改写旧记录的 phase/terminal。
- **证据**：`tests/...:264`（terminal latch 跨重启 / 新任务不复活；`terminalAt` 保持不可变）、`:443`（**并发** terminal/non-terminal 更新单调合并：两进程并发写同一 handle ⇒ terminal 不回退、`terminalAt` 不可变）。
- **命令**：同上 ⇒ 16 pass / 0 fail。

### AC-4（候选根遍历：跨工程 A front→B 任务重启恢复 / 无参名册聚合；全未命中 ⇒ unknown）—— ✅ PASS

- **实现**：`lib/delegate-async.ts:3035-3067` `resolveHandleStateRoots(ctx, frontSessionId, projectDirHint?)` —— **三候选依次**（每候选经 `canonicalRoot(dir).stateRoot` 归一，命中即停）：
  ① **`project_dir` hint**（`:3047`）；
  ② **front 名下后端 metadata 的 `canonical_root` / `work_root`**（`:3049-3059`，`listDelegatedSessions` + `md.front_session_id === frontSessionId` 过滤）；
  ③ **front session 的 `location.directory`**（`:3060-3065`）。
- **全未命中 ⇒ unknown**：`controlBuildTask` 遍历候选根全不命中且无内存兜底 ⇒ `{result:"unknown", message:"task_handle_unknown"}`（`lib/delegate-async.ts:3531-3532`）；`queryBuildTasks` 同理返回 `unknown` 状态条目。
- **证据**：`tests/...:238`（**重启恢复**：内存清空后单任务查询 + 名册 + 控制 都从盘上水化，**A front → B 工程跨根**）、`:425`（**linked worktree**：落点在共享主仓 stateRoot，不在该后端 workRoot 内）。
- **命令**：同上 ⇒ 16 pass / 0 fail。

### AC-5（容量 / TTL：TTL 按 terminalAt；CAP 逐出最旧 terminal；同临界区 prune）—— ✅ PASS

- **实现**：`lib/delegate-async.ts:2822-2823` `TASK_HANDLES_CAP_DEFAULT = 1024` / `TASK_HANDLES_TTL_DEFAULT = 7d`（可经 `RDDF_TASK_HANDLE_CAP` / `RDDF_TASK_HANDLE_TTL_MS` 覆盖，`:2852-2860`）；`:2897` `recordExpired`（**基于不可变 `terminalAt`**，非 terminal 不判过期）；`:2932` `pruneTaskHandleRecordsLocked`（**锁内**：prune 过期 terminal → CAP 逐出最旧 terminal → 保留非 terminal）。
- **逐出不逐出 active**：CAP 逐出只作用于 terminal 条目；active 条目保留。
- **同临界区**：prune / 逐出 / 新建在**同一把锁**内（`withLock(taskHandleLockDir(...))`）⇒ 并发下 CAP 上限不被突破。
- **证据**：`tests/...:315`（TTL 基于不可变 terminalAt：过期 terminal ⇒ unknown）、`:334`（CAP 逐出最旧 terminal，**不逐出 active**）、`:566`（**CAP 并发同临界区**：并发 submit 争同一 cap ⇒ 只逐出最旧 terminal、活跃记录不丢、最终 ≤ cap）、`:609`（**TTL 不被 `updatedAt` 刷新**：terminalAt 过期后即使 updatedAt 刷新仍 unknown）。
- **命令**：同上 ⇒ 16 pass / 0 fail。

### AC-6（同批义务：`.gitignore` 登记 + `git check-ignore` 正例；host-write-inventory W12；rollback 清单 / registry + drill）—— ✅ PASS

| 子项 | 证据 | 命令 / 结果 |
|---|---|---|
| `.gitignore` 登记 | `.gitignore:70` = `.rddf/state/task-handles/`（**逐项登记**，非整目录忽略）；锁目录由既有 `.rddf/**/*.lock` 覆盖 | `git check-ignore -v .rddf/state/task-handles/foo.json` ⇒ `.gitignore:70` 命中，**exit 0** |
| `.gitignore` 正例 + **③ 类残余判别力** | `tests/...:387`（`.gitignore` 覆盖 + 既有 `*.lock`）、`:406`（**强制跟踪后 `.gitignore` 不覆盖已跟踪文件** ⇒ 更新/删除仍 Git 可见 ⇒ ③ 类残余判别力，非恒真） | 同上 16 pass |
| `host-write-inventory` W12 | `docs/architecture/host-write-inventory.md:65` = **W12** 行（落点 / 锁目录 / `.tmp-*` / 删除面 / 可见性 / W 级 ③ 类残余 / 登记指向本 change + 实现 `26df158`）；`:82` 纳入「最需要被实现另案消费」一行 | `grep` 命中 |
| rollback 清单 | `.rddf/rollback/build-side-orchestration.json`：含 **D12 前置 1/2 新增段**锚点（`lib/delegate-async.ts` 三段：`find` 于 `:694` / `:699` / `:739`）、`.gitignore` task-handles 段锚点（`:769`）、`tests/README.md` 新行锚点（`:784`）、`tests/build-orchestration-task-handle-persistence.test.ts` 的 `delete[]` 条目 | `bun scripts/rollback-registry.ts` ⇒ **PASS**（exit 0） |
| registry + drill | `registry.json` 条目 `mechanism: "build-side-orchestration"` ⇒ `state: "active"`、`manifest_ref: "build-side-orchestration"`、`last_drill` 已回填（`last_drill{sha 498c179 / fdbaef7 …, result: pass}`）；清单 notes 逐批留痕（A0 修复批 → 隔离副本 drill PASS ⇒ 回填转 `active`） | `bun scripts/rollback-registry.ts` ⇒ `census: declared=0 unmanifested=1 proving=7 active=15 retired=0 exempt=6` + **PASS**（exit 0） |
| 证据隔离评估 | `.rddf/reviews/task-handle-persistence-evidence-isolation.md`（oracle 两轮 REJECT→APPROVE；用户 2026-12-24 指示「③ 类残余落 `.rddf` ⇒ 视为接受」） | 文件存在 |
| 治理面审稿留档 | `.rddf/reviews/build-side-orchestration-p1-p2-governance-review.md`（oracle BLOCK→PASS-WITH-NOTES；critic APPROVE_WITH_CONDITIONS 0 BLOCKER） | 文件存在 |
| `tests/README.md` 登记 | `:784` 锚点行 = 本测试文件的用例摘要 | `grep` 命中 |

## 3. 边界与错误路径

| 边界 / 错误路径 | 处置 | 证据 |
|---|---|---|
| 持久化不可写（首写失败） | **fail-closed**：removed session + `rejected`（无 handle）+ 诊断 `degraded=true` | `tests/...:549` |
| 锁获取超时 | `withLock` 10s 硬超时 ⇒ `获取锁超时` ⇒ submit 侧收敛为用户级 reason `lock_timeout`（不暴露内部码） | `lib/delegate-core.ts:1748`；`lib/delegate-async.ts:2809-2813`（`userFacingReason`） |
| 锁陈旧回收 | 30s 陈旧阈值 ⇒ `rmSync` 回收后重试 | `lib/delegate-core.ts:1739-1745` |
| 崩溃残留 `.tmp-*` | `writeJsonAtomic(..., {cleanupOnError: true})` ⇒ 写失败即删临时文件 | `lib/delegate-core.ts:1783-1790`；调用点 `lib/delegate-async.ts:2978` / `:3014` |
| 记录损坏 / 版本未知 / 跨 front | 一律 `undefined` ⇒ **`unknown`**（fail-closed，无 fail-open） | `lib/delegate-async.ts:2862-2895`；`tests/...:289` |
| claim 结果未知 | **保留记录** + `accepted` + handle（**不得 rejected**） | `lib/delegate-async.ts:3292-3305`；`tests/...:371` |
| claim 明确拒绝 | 清理记录 + `rejected`（不残留） | `lib/delegate-async.ts:3274-3277`；`tests/...:359` |
| 三处崩溃注入（真子进程中断） | 占槽前 / 投递前 / 返回前 ⇒ 磁盘状态可恢复且语义正确 | `tests/...:479` |
| 并发写同一 handle | 单调合并（terminal 不回退 / `terminalAt` 不可变） | `tests/...:443` |
| TTL 被 `updatedAt` 刷新 | **不刷新**（TTL 只看不可变 `terminalAt`） | `tests/...:609` |

## 4. 资源释放

| 资源 | 释放保证 | 证据 |
|---|---|---|
| 目录互斥锁 | `withLock` = `try { fn() } finally { rmSync(lockDir, {recursive:true, force:true}) }` ⇒ **异常路径也释放** | `lib/delegate-core.ts:1753-1761` |
| 原子写临时文件 | `cleanupOnError: true` ⇒ 写/rename 失败即删 `.tmp-*` | `lib/delegate-core.ts:1783-1790` |
| 已创建 session（首写失败） | 显式 `ctx.session.remove({sessionID})`（清理失败不掩盖主错误） | `lib/delegate-async.ts:1506-1510` |
| 内存缓存 | `__resetBuildAdapterMemoryForTest` / `remove` / `clear` 均有测试消费 | `lib/build-adapter.ts:193-200`；`tests/...:250/276/295/597` |
| 文件句柄 | 全程同步 fs API（`readFileSync` / `writeFileSync` / `renameSync` / `unlinkSync` / `mkdirSync` / `rmSync`）⇒ 无悬空句柄 | `lib/delegate-async.ts:2862-3067` |

## 5. 遗留清扫（本次范围内）

| 项 | 结论 | 依据 |
|---|---|---|
| TODO / FIXME / XXX / HACK | **无** | `grep -n "TODO\|FIXME\|XXX\|HACK" lib/build-adapter.ts tests/build-orchestration-task-handle-persistence.test.ts` ⇒ 空；`lib/delegate-async.ts:2760-3120`（task-handle 段）⇒ 空 |
| 临时调试日志（`console.log` / `console.error` / `debugger`） | **无** | 同上三处 grep ⇒ 空 |
| 被注释掉的代码块 | **无** | `grep -n "^\s*//\s*\(const\|let\|if\|for\|return\|await\)"` ⇒ 空 |
| 被 skip / only 的测试 | **无** | `grep "\.skip\|\.only"` 于本测试文件 ⇒ 空（全文件 16 例全跑） |
| 未替换的 mock / 临时 fallback | **无**（`__reset*ForTest` 为**被测试消费**的显式测试钩子，非未消费死代码） | `__resetBuildAdapterMemoryForTest`（4 处消费）/ `__resetTaskHandlePersistenceDiagnosticsForTest`（4 处消费）/ `getTaskHandlePersistenceDiagnostics`（5 处消费） |
| 范围外历史遗留 | **记录、不在本批清理** | `scripts/e2e-runtime.sh:195` 注释称「插件每次运行都追加实际 provider 链」与实现不符（队列写独立文件 `LOG_DIR/model-fallback-free-queue.json`）⇒ 属**既有注释陈旧**，登记待另批，不混入本 change |

## 6. 失败项与路由建议

**无失败项**（6/6 AC PASS，第 1 轮全绿，无返工）。

**残留项（如实登记，均**不阻塞本 change 收口**，且已各有归属）：

| # | 残留 | 归属 / 状态 |
|---|---|---|
| R1 | **幂等记录不持久化**（重启后同 key 重试不去重） | **已裁决**：architect 2026-12-24「Task 4 选 B」= 登记项、不作切换门槛项；持久幂等记录归 backlog（须先过 `ADR-host-control-state-evidence-isolation` 证据隔离评估 + oracle→critic）。裁决原文：`.rddf/reviews/task-4-idempotency-persistence-decision.md` §0。⇒ **不改本 change 决策** |
| R2 | **③ 类开放残余**（`.gitignore` 不覆盖**已跟踪**文件 ⇒ 强制跟踪后更新/删除仍 Git 可见；linked worktree 下相对该后端 workRoot 不可见但可能进主仓后端证据窗） | **用户 2026-12-24 指示落 `.rddf` ⇒ 视为接受**；已登记于 `docs/architecture/host-write-inventory.md` W12（含反向证据面），**不宣称闭合** |
| R3 | **持久化诊断 API（`getTaskHandlePersistenceDiagnostics`）当前只有测试消费者，无生产消费者** | 生产消费面（readiness / 运维）属 **Phase B**（BSO Task 5）范围 ⇒ 本 change 范围内**不算缺口**；登记待 Phase B 接线 |
| R4 | **正常完成 / `vanished` 终态写入依赖 Phase B** | `design.md`「已知局限」明写；随 BSO Task 5 落地 |
| R5 | **跨 host 不共享**（另一主机上的活跃写入者仍定位不到） | `proposal.md` `## Capabilities` 的 MUST NOT 边界（明示不承诺）⇒ 设计内，非缺陷 |

## 7. 全量回归（commit 门禁）

`.rddf/commit-gate.json` 声明：`bun test tests/` + `bash scripts/check-upstream-anchors.sh`（timeout 900000ms）。

| 命令 | 结果 |
|---|---|
| `bun test tests/`（**归档前**基线） | **2280 pass / 1 skip / 0 fail**（2281 tests across 73 files，173.32s，exit 0） |
| `bun test tests/`（**归档后 + 指针同步后**，本批提交口径） | **2280 pass / 1 skip / 0 fail**（2281 tests across 73 files，107.39s，exit 0） |
| `bash scripts/check-upstream-anchors.sh` | **OK（31/31 个语义锚点全部命中）**，exit 0 |
| `bun test tests/build-orchestration-task-handle-persistence.test.ts` | **16 pass / 0 fail**，exit 0 |
| `bun scripts/rollback-registry.ts` | **PASS**（census 一致），exit 0 |

## 7.5 归档批的同批义务（指针同步）

**归档本身会动路径 ⇒ 必须同步活文档指针，否则守卫红。**

| 项 | 内容 |
|---|---|
| **触发** | 归档把 `openspec/changes/task-handle-mapping-persistence/` 移到 `openspec/changes/archive/2026-12-29-task-handle-mapping-persistence/` ⇒ `docs/architecture/host-write-inventory.md:65`（**W12 登记单元**）的 change 指针随之悬空 |
| **被抓到** | **记录纪律守卫 C5**（「活文档指针不悬空」）⇒ `bash tests/verify_record_discipline.sh` 报「1 处违规：`docs/architecture/host-write-inventory.md:65: 悬空指针 → openspec/changes/task-handle-mapping-persistence/（归档后未同步指针）」⇒ 连带 `bun test tests/` **1 fail**（`tests/record-discipline.test.ts` 调该脚本） |
| **修法** | W12 登记单元**同处并列**归档路径 + 验收报告路径（沿革写法；守卫规则：同 change 的归档路径须出现在该指针**同处 ±1 行**）⇒ `openspec/changes/task-handle-mapping-persistence/`（实现 `26df158`；**已归档**：`openspec/changes/archive/2026-12-29-task-handle-mapping-persistence/`，验收报告 `.rddf/reviews/task-handle-mapping-persistence-verify.md`） |
| **性质** | **指针同步，非决策内容变更** —— W12 的写面描述 / 可见性判定 / **W 级 · ③ 类残余**结论 / 证据引用 / 用户接受记录**逐字未动**；该文件属 `arch_paths`（`docs/architecture`），但本处改的是路径指针的沿革写法 |
| **复跑** | `bash tests/verify_record_discipline.sh` ⇒ **OK（记录纪律 7 条判据全部通过；保鲜期 2026-11-19）**，exit 0 |
| **范围说明** | C5 扫描面 = `prompts/**` + `docs/**`（**排除 `docs/CHANGELOG.md`**）+ `.rddf/improvements/**` + `openspec/changes/**`（**排除 `archive/`**）⇒ `.rddf/reviews/**` **不在面内** ⇒ 评审报告里的历史路径按设计不被抓（与 CHANGELOG 同理：记录「当时做了什么」） |

## 8. 结论

**PASS（6/6 AC）** ⇒ 允许 **P3 归档**（`openspec archive task-handle-mapping-persistence`）。

- 本 change 是 `ADR-build-side-orchestration` **D12 前置 2** 的落地物；收口后 D12 前置 2 由「实现已落」升级为「**实现已落 + 已验收 + 已归档**」。
- ⚠ **不影响 D12 readiness 整体收口**：`ADR-build-side-orchestration` 的 D12 readiness 仍**未达标**（Phase B 缺 `host_observed` 宿主证据提供方 / 同步 `delegate` 未接 D2 信封 / 取消分支 D2 映射 / `unverified` 询问闭环）⇒ 见 `.rddf/reviews/front-switch-readiness.md` §8。
- ⚠ 本 change 归档**不等于** BSO 主 change `build-side-orchestration-adr` 归档（其 Task 5 未完成）。
