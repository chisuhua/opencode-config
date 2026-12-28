# front 切换 readiness 证据（ADR-build-side-orchestration D12）

> **日期**：2026-12-25（2026-12-27 接手会话更新切面状态；同日二轮：切面落地 + drill 收口后更新；同日三轮：Task 7 消费面修订 + 回滚 ADR 第 9 轮 + §8 D12 收口证据三态重写；2026-12-28 四轮：用户确认 §8.4 五条裁定 + 分面两阶段真源修订（architect + planner），change `dual-protocol-contract-test-mock-fixtures` 已合并/归档）｜**起草**：builder（handoff Task 6 机制面切片）｜**状态**：**切面已落地（`f1efb58`：注册面切 D3 形状 + 治理面 + 消费面 + 锚点重切）；回滚 drill 收口完成（`e17cb69` / `33f3b7c` / `0c1cf96`）；旧 ADR 消费面修订（Task 7）已完成（`5f04c6b`）；§8 D12 收口证据已按**诚实三态**重写（oracle 首审 REJECT）：**现行状态不满足 D12 切换门槛** —— 未达标/证据不足清单 + 2026-12-28 已裁定（§8.4）**
> **真源**：`docs/adr/ADR-build-side-orchestration.md` D12（前置1 / 前置2 / 工具面 / 切换门槛与证据）；命名权威：`docs/front-user-interface-contract.md`（D2/D3）
> **计划**：`.rddf/plans/build-side-orchestration-task5-p1.md` Phase B（任务 5 = 工具层接线/切换）

> ⚠ **2026-12-27 更新注记（切面批 + drill 收口落地后；取代下文凡与现态冲突的表述）**：
> - **切面已生效（`f1efb58`）**：`plugins/delegate.ts` 注册面切到 4 个 `*D3ToolDefinition`（同步 `delegate` 面逐字不动）；`prompts/front.md` / `prompts/plan.md` / `tests/config-guards.test.ts`（治理面）、`docs/front-delegate-*.md` / `openspec/changes/build-side-orchestration-adr/design.md`（消费面）同批落 ⇒ **「治理面已改 / runtime 未切」中间态已关闭，可正常开放 front 会话**。
> - **回滚 drill 收口（`e17cb69` / `33f3b7c` / `0c1cf96`）**：`build-side-orchestration`、`front-user-interface-boundary`、`plan-delegate`、`governance-paths-config` 回填 `last_drill` 转 `active`；`role-class-write-set` 经 **②-soft 收窄**（显式 `builder` ≡ 缺省；非 `builder` 才硬拒）后 drill PASS → 回填转 `active`；`delegate-knowledge-delivery`（G2）保持 `proving`（有向分层债务 `retirement_requires: ["build-side-orchestration"]`，债文件 `.rddf/rollback/debt/delegate-knowledge-delivery.json`）；`delegate-slot-kernel`（G1，4 条）仍 `proving`（结构性互锁）。census：`active=15 / proving=7`。
> - **2026-12-27 二轮更新**：Task 7（D13.1 / D13.2 的 4 篇消费面）**已完成**（4 篇 front ADR 就地标注取代；审稿 `.rddf/reviews/adr-task7-and-rollback-r9-review.md`）—— ⚠ 不等于 D10 全矩阵（其余机制落点多「待立项」，见 §8.4）；回滚清单 ADR 第 9 轮（M10/V18/U14 + M5/V12 收窄）已完成并过 oracle→critic（同上记录）。
> - **2026-12-27 三轮更新（§8 D12 收口证据）**：§8 已按三态（有证据 / 证据不足 / 未达标）重写 —— **AC-9 未达标（2026-12-28：同构子项分层有部分证据、change 已合并/归档，整体仍不勾，见 §8.2 AC-9）；AC-6 顺序偏离；AC-7 回滚 prompt 一致性缺口；AC-1 含 `host_observed` 未落地 · 同步 `delegate` 未切 · 取消 D2 映射偏差 · `unverified` 询问未闭环；AC-2/3/5/10 与 V02/V04/V20/V21/V22/V23/V25/V26/V27 证据不足或与全 front 字面冲突**（详见 §8.2–§8.4）。**仍未完成**：D12 收口（用户对 §8.4 裁决 → oracle 窄复审 → critic 第 4 轮（已获用户批准）→ 用户签批）；`delegate` 工具面 D2 信封切换（**阻塞于「宿主证据提供方」**）；双协议 contract test 的非 build mock 夹具（AC-9：2026-12-28 同构子项部分证据已合并主仓 `11bbefe` 并归档 `5cfcf83`，整体仍未达标、仍不勾，见 §8.2 AC-9 / §8.4 C）；§7 两笔 `proving` 债务。
> - ⇒ **AC-1 / AC-2 / AC-3、V02 / V04、V20–V27 仍保持未勾**；本文件仍**不**宣称 D12 readiness（**本轮不请求 readiness 达标签批** —— §8.4 五条已由用户 2026-12-28 确认，见下方 2026-12-28 四轮更新）。
> - **2026-12-28 四轮更新（用户确认 oracle 5 条裁定；真源修订）**：① B2 **不构成**对全 front 字面的正式收窄 ⇒ 改「**分面两阶段**」真源修订（Phase A 异步 4 工具 D3 分面 / Phase B 同步 `delegate` D2 + 最终 readiness；**原全 front 字面保留为 Phase B 判据**）；② 追认 `f1efb58` 的 Phase A 既成事实、**不回滚 runtime**，但**不追认** AC-6 已达标（AC-6 拆 AC-6a/6b）；③ 本轮收口 = **确认未达标台账、D12 readiness 继续保持未收口**（本轮不签 readiness 达标签批）；AC-9 拆 AC-9a（留切换门槛内，仍 `[ ]`）/ AC-9b（V14 条件不变式另案承接，V14 保持 `[ ]`）；④ `pipeline_check` 在 AC-1 裁定 **N/A**（机制 `not-implemented`、无旧 front 可见行为），真源改为「内部管线/join 判定结果的用户级协议投影（不含 `pipeline_check` 标识）」，实现归既有另案 `front-pipeline-orchestration`；⑤ 不接受 V25/AC-10 具名例外 ⇒ 真源**分离切换回滚与存量退役**：G1/G2 7 条 `proving` 为另案退役债（按 `ADR-rollback-manifest-enforcement` M10 处理，非 V25 drill 对象）；V25 改绑 AC-7 修复后的 Task 5 切换回滚清单；AC-10 按原文解耦。**changelog**：change `dual-protocol-contract-test-mock-fixtures` **已合并主仓**（merge `11bbefe`，分支 tip `10e5180`）并**归档**（archive 提交 `5cfcf83`；归档路径 `openspec/changes/archive/2026-12-28-dual-protocol-contract-test-mock-fixtures/`；verifier 第 2 轮 11/11 pass 见 `.rddf/reviews/dual-protocol-contract-test-mock-fixtures-verify.md`）；V13/V17 维持 `[x]`（限定不变）；V02/V04/V20/V21/V11/V14/V24/V25 及各未达标 AC 一律保持 `[ ]`。**审稿与签批状态**：oracle 窄复审 APPROVE（首轮 REJECT → 逐项修复 → 复核 APPROVE）；critic 第 4 轮（用户已批准）APPROVE_WITH_CONDITIONS（0 BLOCKER；2 SHOULD_FIX 已闭合；2 NITS 已登记；`mergeable: yes`；记录 `.rddf/reviews/front-switch-d12-ruling-review.md`）；**用户已于 2026-12-28 签批**：签批对象 = 「分面两阶段口径 + `f1efb58` 顺序追认 + 未达标台账确认」——**不是** D12 readiness 达标签批（D12 readiness 仍不满足切换门槛、继续保持未收口）。

## 0. 一句话结论（先说不夸大）

⚠ **以下为切面落地前（2026-12-26）的结论，已被上方 2026-12-27 更新注记取代（过期）**。

**四个异步工具的 D3 协议形状实现已落地并有正/负向用例钉住；D13.1（G-4）与 D13.2（G-1）的**机制面**也已落地（`d620369` / `71bc615`）；但 D12「切面」**尚未生效** —— 注册面**逐字未改**
（`plugins/delegate.ts` 与切面前完全一致 ⇒ front 行为零变化）；① `delegate`（submit+wait）的工具面**尚未切**
（D2 信封的交付证据通道 = D13.2，2026-12-26 用户取选项 ① ⇒ 契约升 `schema_version=3` + 新增 `delivery_evidence`；**机制已落地** `71bc615` ⇒ 只剩「工具面切换」一步）；
④ `cancel` 对 `suspended` 条目的授权缺口 = D13.1（同日同选项 ① ⇒ 授权状态集扩到含 `suspended` + legacy 行为隔离 + 墓碑无出边写面守卫；**机制已落地** `d620369`）；
② 治理面（`prompts/front.md` 分面现行态重写 / `prompts/plan.md` 分面读法 / `tests/config-guards.test.ts` 守卫对照表）**已改（2026-12-27，architect；未提交）**
—— 口径 = 「异步面 D3 现行 / 同步 `delegate` 面未切」；critic 第 3 轮（用户批准）的 3 SHOULD_FIX + 3 NITS **已全部闭合**（证据见 `.rddf/reviews/front-switch-governance-review.md` §3.3）；`opencode.jsonc` 能力投影**逐字不变**（工具名与权限动作名未变 ⇒ AC23 守卫仍绿 ⇒ 本批无需 diff）；
③ 双协议 contract test 与 **D12 收口**的 oracle→critic 审 + 用户签批**未做**
（D13 增量审稿见 `.rddf/reviews/adr-build-side-orchestration-d13-review.md`）。**
⇒ **剩余缺口 = 切面注册面（`plugins/delegate.ts`）+ 消费面（`docs/front-delegate-*.md`）+ 回滚清单锚点重切（6 份）+ D12 收口**（builder 机制批 → architect Task 7 → 审 + 签批）。
⚠ **中间态窗口（治理面已改 / 注册面未切）**：`opencode.jsonc` 的 front agent 以 `{file:./prompts/front.md}` **实时读工作树** ⇒ **切面同批提交前不得新开 front 会话**（新治理面 + 旧 runtime ⇒ 照新载荷调旧工具 ⇒ 被 schema 拒）。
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
| F-5 | `cancel` = D3 控制动作：**动作没做 ≠ succeeded**（critic BLOCKER 修订；**2026-12-27 D13.1 目标态更新：对 `suspended` 真终止**） | `mapCancelPayload` | `d620369`（D13.1 机制）/ `f1efb58`（注册面生效）；原映射修订见 §6 | 同上（exit 0） | 真正终止（active 态）⇒ `succeeded` 且状态面转 `terminal`；**目标态 D3 路径对 `suspended` ⇒ 真终止（墓碑）⇒ `succeeded` + 状态面转 `terminal`**（`tests/front-d3-tool-surface.test.ts`「控制结果与 D3 状态面**必须一致**」） | legacy 路径对 `suspended` 仍 S5 幂等 no-op（`tests/delegate-async.test.ts` AC13b 隔离开关）；证据不足且 force 不可用 ⇒ `rejected` + `forcedAvailable`；force ⇒ `succeeded` + `envelopeVerification="unknown"` + 风险文案 |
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
| `bun scripts/rollback-drill.ts .rddf/rollback/delegate-slot-kernel.json` | **1** | ⚠ **失败 = 已知债务**（组清单的独立 drill 结构性不可满足：它删 `lib/delegate-async.ts`，而 adapter/D3 面测试依赖该文件 ⇒ 副本必红；详见 §7 与 registry notes）⇒ 该组清单**本批未改** ⇒ 其 2026-12-05 的 `last_drill` 仍新鲜（4 个共享机制保持 `active`）（⚠ **已过期**：2026-12-27 切面批重切锚点后 4 条 entry 已退 `proving` + `last_drill` 缺失，见 §7 更新块） |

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
- **实现状态（2026-12-27 更新）**：契约文档升 `schema_version=3` + 增 `delivery_evidence`；校验器 `lib/front-contract.ts` 的 `SCHEMA_VERSION` 2→3（**现值 3**）+ `validateDeliveryEvidence`；adapter 产出 `delivery_evidence`；既有 `schema_version:2` 测试夹具迁移；`submitAndWaitBuildTask` 的窗口归因 / 落定判据 ⇒ **已落地**（`71bc615`，2026-12-26）。**剩余** = `delegate` 工具面切 D2 信封（**切面批 `f1efb58` 只切异步面 4 工具；同步面仍按旧口径** —— 阻塞于「宿主证据提供方」未落地）。
  ⚠ **原子性边界（ADR D13 后果段「真实原子性边界」）**：G-1 的**内部**必须同一提交（契约文档 + 校验器 + 全部 D2 生产者 + 消费方 + 夹具）⇒ 旧注册路径不调 `validateEnvelope` ⇒ **可先于切面落地**；⚠ 但「只升版本 + 加字段」**不能**闭合 G-1 —— 证据生产链与完成判据**另属新增工作量**（正常完成到不了 D3 终态 ⇒ 完成判据须另立；归因窗口游标须在异步链路上建立）⇒ 判据必须含**行为判据**（ADR V27 ③「假绿防线」），否则「恒 `delivery_evidence: null` + `partial/unknown`」的实现也能满足旧判据。

### 4.2 G-2 治理面 —— ✅ **已改并已提交（`f1efb58`，2026-12-27；含机制面清话术）** ⇒ 切面已同批落

- `prompts/front.md`：§八 时态已改为**分面现行态**（异步面 = D3 现行 / 同步 `delegate` 面 = 未切目标态），§1–§7 已迁到分面口径（§2.2 四步控制 / §3.1 表 A（异步 D3 载荷）+ 表 B（同步旧口径）/ §3.3 A + B / §六 分面排障表）⇒ **已改**。
- `prompts/plan.md`：分面读法（工具表带「面」列 + 硬规则 1–4 分面）⇒ **已改**。
- `tests/config-guards.test.ts`：守卫对照表已改（旧守卫退役 + 新增「D12 front 分面现行态治理」组：分面时态 / 旧 reason 码不得作为现行 / §3.1 表 A ≡ `dispatchD3ToolDefinition` schema 派生守卫）⇒ **已改**。
- `opencode.jsonc`（真源 `opencode.jsonc.opencode-go`）能力投影：**逐字不变**（工具名与权限动作名未变 ⇒ AC23 守卫仍绿 ⇒ 本批无需 diff）。
- ✅ **已闭合（`f1efb58` 切面批：清话术同批落）** —— 原欠账：旧守卫 `AC10-⑤` 要求的「清掉 D3 description 里那段『旧路径的基线（base）、verifier 取证基线与续接（resume）…已由构建侧适配器编译』的过渡话术」**尚未清**（⇒ 该守卫**当前红**，机制面 M-1b 的交接地）—— 该话术会误导读者以为 `resume` 仍可用（异步面已撤回该入口）。
- ✅ **已同批提交（`f1efb58`）**：治理面 + 注册面 + 消费面同批 ⇒ 中间态窗口关闭（原「窗口期不得新开 front 会话」已解除；见 §0）。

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

### 4.4 G-4「被暂停的任务无法被真正终止」—— **✅ 已裁定（architect D13.1，2026-12-26 用户取选项 ①）** ⇒ 目标态能力缺口已闭合，**机制已落地（`d620369`）**

- **事实（仍成立）**：旧 `cancel` 的授权释放只接受 `expectedStates: ["active","dispatching"]`
  （`lib/delegate-async.ts` 的 `releaseSlotAuthorized` 调用点）⇒ 墓碑只对**正在跑 / 投递中**的任务产生。
  状态已是 `idle` / `suspended` 的任务 ⇒ 旧面走 ⓪ 幂等 no-op（**未终止、未墓碑、不 bump**，`ADR-front-stop-ownership` S5）。
- **冲突**：ADR D12 的工具面口径写着「本批切换后 suspended 可 status 观察 / **cancel 终止**」
  ⇒ 在现行单写者语义下**结构性不可实现**。
- **本批（builder 机制面）处置不变（诚实优先）**：映射层**如实**报 `rejected`（`cancel_not_terminated`），**不再**报 `succeeded`
  （旧行为是假成功：控制结果与状态面自相矛盾）。⇒ 代价是「暂停态的任务无法终止」这一能力缺口**对用户可见**
  （**当前仍可见** —— 注册面未切 ⇒ 该分支对 front 仍不可见）。⚠ **已过期（2026-12-27，`f1efb58` 切面已落）**：目标态 D3 路径对 `suspended` 真终止；`cancel_not_terminated` 只对 `idle`（及 legacy 路径）。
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
- **实现状态（2026-12-27 更新）**：**已落地**（`d620369`，2026-12-26）—— `lib/delegate-async.ts`：**三处门同时**处理（`lib/delegate-async.ts`）：① `cancel` 入口预检（`idle`/`suspended` 早退，在证据门之前）② `releaseSlotAuthorized` 的非占槽早退（在 `claim_gen`/`expectedStates` 判定之前 ⇒ **只扩 `expectedStates` 不生效**）③ 映射层判定（`slot_already_released` → 目标态「真终止 ⇒ `succeeded`」）+ 与 legacy 路径的**隔离开关**；
  墓碑行 + `claim_gen` bump；`cancel` 映射层把「对 `suspended` 真终止」如实映射（不再是 `cancel_not_terminated`）；
  迁移说明（用户暂停后原打算 resume ⇒ 将得到「已终止」）。
  **剩余** = 切面注册面（`plugins/delegate.ts`）+ 消费面 + 锚点重切（builder 切换批）。⚠ **已过期（2026-12-27）**：切面 `f1efb58` 已落（注册面已切 D3；锚点重切 + drill 回填 `e17cb69`/`33f3b7c`/`0c1cf96`）；D12 收口证据与未达标清单见 §8。
  ⚠ **原子性边界**：G-4 的**机制**必须同一提交（隔离开关 + 三处门 + 映射层 + 写面守卫）⇒ **可先于切面落地**；⚠ 真正拦路的门是**写面守卫**（墓碑无出边）—— 守卫未落地 ⇒ 旧 resume 仍可复活墓碑 ⇒ 幽灵写入者。

### 4.5 其它未完成项

| 项 | 归属 | 说明 |
|---|---|---|
| **切面（注册面）** ⚠ **已过期（2026-12-27 更新）→ 切面已落地（`f1efb58`：注册面已切 D3、治理面/消费面/锚点同批落、窗口关闭）** | architect（治理批同批落） | 以下为切面落地前（2026-12-26）的登记：本批把 D3 工具**定义**做好并测住，但**注册面逐字未改** ⇒ front 行为**零变化**（无窗口）。
  **理由（critic SHOULD_FIX）**：`prompts/front.md` §八 明文「切换门槛未满足 ⇒ front 行为仍按既有 Accepted ADR」，
  且现行 §1–§7 仍要求按**旧必填字段**（`scope`/`goal_key`/`session_id`）调用 ⇒ **先切 runtime 会让 front 的现行调用被 schema 拒绝**
  （`additionalProperties:false` + 缺 `task_handle`）⇒ **新旧口径矛盾 = 已开窗**。⇒ 本批**主动不切**（窗口关闭，且 `plugins/delegate.ts` 无 diff）。
  **切面配方见 §5**。 |
| **旧形状断言的「迁移」方式（本批偏离字面口径）** | builder（本批已做，登记口径） | handoff 原文要求「迁移 `tests/delegate-async.test.ts` 中钉旧形状/reason 码的断言」。本批**未逐条改写**那 162 条用例，而是：① 该文件**逐字未改**（继续钉旧形状实现）⇒ 单写者 / ledger / 槽位 / 停机证据的**安全语义覆盖不减**；② 新增 `tests/front-d3-tool-surface.test.ts`（19 例）**正面**钉 D3 面。**理由**：逐条改写 162 条用例会**丢掉**旧形状的机制覆盖（那些用例断言的是 ledger 行 / pair 态 / 停机证据，而 D3 面**看不到**这些）。⇒ **口径差异已显式登记**，不冒充「已按原文迁移」。 |
| **异步面 `resume` 入口撤回（功能差异）** | architect（恢复语义另案） | 新 `dispatch` 的 schema **不含** `resume_session`（D12：build 内部字段不进 front 可见 schema；`resume` 不进 D3 控制动作闭集）⇒ **异步面无 resume 入口**：被暂停的任务现在只能 `sessions` 观察或 `cancel` 终止。**同步面 `delegate` 仍保留 `resume_session`**（本批未切其工具面）⇒ 恢复能力**当前仍可达**，但只在同步面。⇒ 登记为**功能差异**（非缺陷）。 |
| **异步面 `remove` 字段当前是空操作（功能差异）** | architect（另案补宿主侧删除） | D12 要求 `remove` 进 front submit 面 ⇒ 本批**保留**该字段；但**异步派发即返回，没有「完成」钩子** ⇒ 宿主侧**不**执行删除 ⇒ 工具 description 已**如实**写明「异步派发面不代为删除」并指向终止动作。**同步面 `delegate` 已实现**（`brief.remove` ⇒ wait 结束后 `ctx.session.remove`）。⇒ 登记为**功能差异**（非缺陷）。 |
| **cancel 语义变化（对非占槽任务）** | 已在本批修正并登记 | 旧面**如实披露**「幂等 no-op（未终止、未墓碑）」；本批初版映射把它压成 `succeeded`（**假成功**）⇒ 已改为 `rejected`（`cancel_not_terminated`）。⇒ **变化方向 = 更保守**（不再过度声称）；能力缺口见 G-4（**已裁定 = D13.1**：目标态 `cancel` 对 `suspended` 真终止；实现 `d620369` + 注册面 `f1efb58`，见 F-5）。⚠ **已过期**：`cancel_not_terminated` 现只对 `idle`（目标态外部映射）与 legacy 路径。 |
| 旧 ADR 消费面修订（Task 7 / D13.1·D13.2 4 篇） | architect（Task 7） | **（2026-12-27：已完成；architect）** 4 篇 front ADR 就地标注 `ADR-build-side-orchestration` D13.1 / D13.2 取代口径（`ADR-front-stop-ownership` / `ADR-front-cancel-release` / `ADR-front-multi-backend` / `ADR-front-contract-details`）⚠ 不等于 D10 全矩阵（其余机制落点仍「待立项」）；`ADR-build-side-orchestration` D10 行 + D13.1 取代精确口径；审稿记录 `.rddf/reviews/adr-task7-and-rollback-r9-review.md`（critic `APPROVE_WITH_CONDITIONS`，0 BLOCKER）。 |
| 双协议 contract test（build adapter × 非 build mock 同构） | architect + builder | 本批**未**新增非 build mock 夹具。**（2026-12-27：仍未做；2026-12-28：change `dual-protocol-contract-test-mock-fixtures` 已合并主仓 `11bbefe` 并归档 `5cfcf83`，同构子项部分证据已入库，但整体仍未达标（AC-9 不勾），见 §8.2 AC-9；主仓 HEAD 重跑数字待 builder 补）** |
| `delegate` 工具面 D2 信封切换 | builder（切换批；**受 D13.2 契约 v3 实现阻塞**） | 缺口已裁定（D13.2，见 §4.1）⇒ 实现待做。**（2026-12-27：契约 v3 已实现（`71bc615`）；切换仍阻塞于「宿主证据提供方」未落地 ⇒ 未做）** |
| oracle → critic 审稿 + 用户签批 | architect | 本批机制面改动**已过 critic 1 轮**（REJECT ⇒ 修订，§6）→ 复审 APPROVE；治理面审稿归 architect 批（critic 第 3 轮 APPROVE_WITH_CONDITIONS）。**（2026-12-27：D12 收口证据已补 §8 并按 oracle 首审 REJECT 改三态（oracle 窄复审 APPROVE）；2026-12-28：用户已确认 §8.4 五条裁定 → 真源修订（architect ADR/readiness + planner proposal）进行中 → 待 oracle 窄复审 → critic 第 4 轮（用户已批准）→ 用户签批（性质 = 分面口径/顺序追认/未达标台账确认）；本轮不请求 readiness 达标签批）** |
| `.rddf/reviews/task-4-idempotency-persistence-decision.md` 的未提交改动 | 上游会话遗留 | 该文件的工作区改动**不在本批范围**（handoff 标注「用户/在途决策记录」）⇒ 本批**未**提交、未改动。 |

---

## 5. 切面配方（治理批同批落；**本批不执行**）

切面 = **三个改动同批**（缺一即 front 口径与 runtime 不一致）：

1. **注册面**：`plugins/delegate.ts` —— 导入改为 D3 形状的工厂（`cancelD3ToolDefinition` / `dispatchD3ToolDefinition` /
   `sessionsD3ToolDefinition` / `suspendD3ToolDefinition`）⇒ 注册 D3 形状（工具名仍是 5 个不变）。
2. **治理面**：`prompts/front.md` §八 时态翻转（目标态 → 现行）+ §1–§7 条款迁移（旧必填字段 → 用户级载荷 + `task_handle`）；
   `opencode.jsonc` 能力投影；`tests/config-guards.test.ts` 守卫对照表（旧守卫改写/退役 → 新守卫，含清掉 D3 description 里的过渡话术）。
3. **证据**：`front-switch-readiness.md` 更新切面状态 + 用户签批。

**当前进度（2026-12-27，D12 收口会话更新）**：① **治理面 = 已改并已提交（`f1efb58`）** —— `prompts/front.md` / `prompts/plan.md` / `tests/config-guards.test.ts` 三件套按「异步面 D3 现行 / 同步 `delegate` 面未切」重写（critic 第 3 轮的 3 SHOULD_FIX + 3 NITS 已闭合，见 `.rddf/reviews/front-switch-governance-review.md` §3.3）；`opencode.jsonc` 能力投影**逐字不变**（无需 diff）；
② **注册面 = 已切（`f1efb58`）**（`plugins/delegate.ts` 导入 4 个 `*D3ToolDefinition`；同步 `delegate` 面逐字不动）；
③ **消费面 + 回滚清单锚点重切 = 已完成（`f1efb58`；drill 回填 `e17cb69` / `33f3b7c` / `0c1cf96`）**；
④ **证据与签批 = D12 收口（本文件 §8 AC 逐条证据；2026-12-28 用户已确认 §8.4 五条裁定 → 真源修订进行中；待 oracle 窄复审 → critic 第 4 轮 + 用户签批，签批性质 = 分面口径/顺序追认/未达标台账确认）**。
⇒ 切面同批落（治理面 + 机制面 + 消费面 + 锚点）**已发生**；**本文件仍不宣称 D12 readiness**（2026-12-28：用户已裁 §8.4 → 真源修订 → oracle 窄复审 → critic 第 4 轮 → 用户签批；本轮不签 readiness 达标）。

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

> ⚠ **2026-12-27 更新（drill 收口已完成）—— 以下为切面前登记，冲突处以本块为准**：
> - 锚点重切（6 份 + `build-side-orchestration`）与本批 drill 回填 **已完成**：`build-side-orchestration` / `front-user-interface-boundary` / `plan-delegate` / `governance-paths-config` 回填 `last_drill` 转 `active`（`e17cb69`）；`role-class-write-set` 经 ②-soft 收窄后 drill PASS 回填转 `active`（`33f3b7c` / `0c1cf96`）。
> - **G1 `delegate-slot-kernel`**：锚点已随切面批重切（`f1efb58`），其 4 条 registry entry 退 `proving` + `last_drill` 缺失（**不是**「逐字未改 / 保持 active」）；该组清单独立 drill 仍结构性不可达（互锁待裁，governance-review §6-1）。
> - **G2 `delegate-knowledge-delivery`**：drill FAIL（9 fail / 9 errors；`lib/delegate-async.ts` 仍 import `./delegate-commit-attribution.ts`）⇒ 保持 `proving`；有向分层债务登记 `.rddf/rollback/debt/delegate-knowledge-delivery.json`（`retirement_requires: ["build-side-orchestration"]`；README 第 9 条「第 4 型」）。
> - census（`bun scripts/rollback-registry.ts`）：`active=15 / proving=7 / exempt=6 / unmanifested=1`。
> - **2026-12-28 裁定定性**：上述 7 条 `proving` = **合法退役过渡态 + 另案存量退役债**（按 `ADR-rollback-manifest-enforcement` M10 处理；**非达标、非 V25 drill 对象**）；G1 互锁①另案裁决；V25 改绑 AC-7 修复后的 Task 5 切换回滚清单（仍 `[ ]`）；M10/V18 实现批须与 `.rddf/reviews/rollback-proving-review.md` + `registry.proving_debt`（7 条）+ `proving_review_epoch` **原子同批**，并迁移清理旧 `debt/delegate-knowledge-delivery.json`（不得把旧 `close_conditions` 对象数组 / 跨清单同批 `retire[]` 原样搬进 registry；G2 走 `retire[]` 须先退 `build-side-orchestration` 并 rebase 后再退，`ADR-rollback:134`）。

- 清单：`.rddf/rollback/build-side-orchestration.json`（Task 6 追加：分块反向内容锚点 + `tests/front-d3-tool-surface.test.ts` 的 delete；`lib/build-adapter.ts` 随整文件删除回滚）。
- 组清单 `.rddf/rollback/delegate-slot-kernel.json`：**本批逐字未改**（`plugins/delegate.ts` 无 diff ⇒ 锚点仍有效 ⇒ 其 4 个共享机制保持 `active` + 证据新鲜）。
  ⚠ **已知债务（如实登记）**：该组清单的**独立** drill 自 `build-side-orchestration`（2026-12-24）落地起**结构性不可满足** ——
  它删掉 `lib/delegate-async.ts`，而 `tests/front-d3-tool-surface.test.ts` 与 `tests/build-{adapter,orchestration-*}.test.ts` 依赖该文件
  ⇒ 副本里这些用例必然红；修它需把上述文件并入组清单 `delete[]` ⇒ 与 `build-side-orchestration` 的 `delete[]` 构成**共享删除**
  ⇒ 按 README「共享删除型 = 后退役者删条目」只能后者并入，**且** `build-side-orchestration` 的独立 drill 会因 `lib/build-adapter.ts` 被删而红
  ⇒ 两侧互锁 ⇒ **须另案裁定**（组清单合并 / 把 D3 载体移出被删文件 / 接受「两者同批回滚」）。⇒ 本批**不改组清单**（改则证据失效且无法重跑）。
- 演练：本清单的隔离副本 drill **ok: true**（回滚后副本内 `bun test tests/` exit 0）；基线 sha / content_hash 见清单的 `last_drill` 字段（避免正文与回填互指）。
- ⚠ **锚点重切与 drill 回填 = 待 builder（切面批 M-4）**：治理面已改（2026-12-27）⇒ **实测 6 份清单 `find` 命中 0 次**（`delegate-knowledge-delivery` / `delegate-slot-kernel` / `front-user-interface-boundary` / `governance-paths-config` / `plan-delegate` / `role-class-write-set`；证据 = `bun test tests/rollback-manifests.test.ts` 的 `find_count` 报错）；`build-side-orchestration.json` 的 `find` **逐字包含** `lib/delegate-async.ts` 的 D3 dispatch 过渡话术与「当前未注册」注释块 ⇒ **机制面 M-1b/M-1d 落地后**它同样会漂 ⇒ **同批重切 + 新增 `plugins/delegate.ts` 回滚 edit**（否则回滚会留下悬空 import）。
  ⇒ **V8 流程**（清单内容实质改动 ⇒ 必须）：撤 `last_drill` 退 `proving` → 隔离副本 drill PASS → 回填 `last_drill{sha, at, result, content_hash}` 转回 `active`（两提交模式）；⚠ `delegate-slot-kernel.json` 的**独立 drill 结构性互锁**（它删 `lib/delegate-async.ts`，而幸存的 D3 面测试仍 import 它 ⇒ 副本必红）⇒ 按 `.rddf/reviews/front-switch-governance-review.md` §6-1 的裁定处理：**不得改锚点却保留旧 `last_drill`**。
  ⇒ **锚点重切必须对「治理面已改 + 机制面已改」的最终内容做**（治理面本轮已改 ⇒ M-4 不能沿用旧 `find` 文本）。
- ⚠ **回滚顺序**（ADR D4/D10 / V12）：先停止新提交并**排空/确认无活跃写入者** → 再按清单回退 → 恢复旧 front 协议呈现。

---

## 8. D12 收口：AC 逐条证据与未达标清单（2026-12-27；architect 补；**oracle 审 REJECT ⇒ 按诚实的三种判定改写**）

> **判据来源**：`openspec/changes/build-side-orchestration-adr/proposal.md` 的 `## Acceptance`（AC-1..AC-10）；权威契约 = `docs/front-user-interface-contract.md`（`schema_version=3`）；ADR 判据 = `docs/adr/ADR-build-side-orchestration.md` 的 D12 / D13 / V02–V27。
> ⚠ **AC 勾选归 builder/planner**（architect 写集不含 `openspec/**`）⇒ 本节只给**判定建议**，不动 checkbox。
> ⚠ **本轮不请求「D12 readiness 达标签批」**：按下面未达标 / 证据不足项，现行状态**不满足 D12 切换门槛**。**2026-12-28 用户已确认 oracle 对 §8.4 五条待裁决的裁定**（逐条见 §8.4「已裁定」块）；本轮签批对象 = 「分面两阶段口径 + 顺序追认 + 未达标台账确认」，**不是** readiness 达标。三种判定：**有证据** / **证据不足（暂不勾）** / **未达标（需实现、修订或改口径）**。

> - **2026-12-28 增量（AC-9 同构子项分层有部分证据；整体仍未达标；已合并并归档）**：change `dual-protocol-contract-test-mock-fixtures` **已合并主仓**（merge `11bbefe`，分支 `openspec/dual-protocol-contract-test-mock-fixtures` tip `10e51804f6b763cd07478c9bce06d0c7a27410ec`，前序 `da8aafe`）并**归档**（archive 提交 `5cfcf83`；归档路径 `openspec/changes/archive/2026-12-28-dual-protocol-contract-test-mock-fixtures/`；active `openspec/changes/` 下已无该 change）。落地非 build mock 夹具与同构 harness——`bun test tests/dual-protocol-contract.test.ts` → 12 pass / 0 fail / 0 skip（**exit 0**，**历史 worktree 结果**；主仓测试在 `tests/dual-protocol-contract.test.ts`，主仓 HEAD 重跑数字待 builder 补，见 §8.1 G–I 注）。`V13` / `V17` 维持已勾（**限定见 §8.3**：V13 的 `front` = protocol-only harness `present`，**不是** `prompts/front.md`/同步 legacy `delegate` 现行面；V17 勾 ≠ AC-5 达标、≠ D9:114 六类场景公开入口闭环、≠ D12 切换门槛通过；主仓合并 sha = `11bbefe` / 归档 `5cfcf83`）。**AC-9 整体仍不勾**（2026-12-28 裁定拆 AC-9a（留切换门槛内，仍 `[ ]`）/ AC-9b（V14 条件不变式另案承接）；缺口：V14 两形态未测 **+** D9:114 六类场景未在各自适用面（真实公开入口 / 协议消费口）闭环；①②③⑤ 为纯核/校验器/手写/mock 自比层，详见 §8.2 AC-9 与 §8.4 C）。上述测试/helper 文件与归档 `design.md` **已在主仓**（归档路径下）。

### 8.1 取证命令（2026-12-27 实跑；基线 = HEAD `5f04c6b` + 另有**未提交的已跟踪改动** `model-fallback.json`、`.rddf/reviews/task-4-idempotency-persistence-decision.md`；⚠ 2026-12-28 注：HEAD 已推进（merge `11bbefe` + archive `5cfcf83` + 本轮真源修订 `bb4cebc` / `38bbb71` / `29c139a`；签批提交将使 HEAD 再前移），**主仓 HEAD 重跑数字尚未由 builder 回填** —— 下表 G–I 为 worktree 历史结果）

| 代号 | 命令 | 结果 |
|---|---|---|
| A | `bun test tests/build-side-orchestration-contract.test.ts tests/build-adapter.test.ts tests/build-adapter-admission.test.ts tests/build-orchestration-adapter-api.test.ts tests/build-orchestration-input-compile.test.ts tests/build-orchestration-task-handle-persistence.test.ts tests/front-d3-tool-surface.test.ts tests/front-contract.test.ts tests/front-boundary-guard.test.ts` | **155 pass / 0 fail**（9 files，exit 0） |
| B | `bun test tests/delegate-async.test.ts` | **164 pass / 0 fail**（exit 0） |
| C | `bun test tests/rollback-registry.test.ts tests/rollback-manifests.test.ts` | **82 pass / 0 fail**（exit 0） |
| D | `bun test tests/`（全量） | **2215 pass / 1 skip / 0 fail**（exit 0） |
| E | `bash scripts/check-upstream-anchors.sh` | **OK（31/31 语义锚点）**（exit 0） |
| F | `bun scripts/rollback-registry.ts` | **PASS**（census `active=15 / proving=7 / exempt=6 / unmanifested=1`，exit 0） |
| G | `bun test tests/dual-protocol-contract.test.ts`（**worktree** `.rddf/wt/dual-protocol-contract-test-mock-fixtures`，tip `10e5180`，2026-12-28） | **12 pass / 0 fail / 0 skip**（exit 0） |
| H | `bun test tests/`（同上 worktree；⚠ 需从主仓拷入 gitignored `.rddf/state/role.json`，否则 `config-guards` 路径存在断言假红） | **2227 pass / 1 skip / 0 fail**（exit 0） |
| I | `bash scripts/check-upstream-anchors.sh`（同上 worktree） | **OK（31/31 语义锚点）**（exit 0） |

> 行号说明：D 行（2215/1，基线 `5f04c6b` 主仓）与 H 行（2227/1，worktree 分支 tip `10e5180`）差 12 = 本 change 新增用例；两次运行环境与基线不同，**不可**把 H 行数字当 D 行的复跑结果（G–I 均为**历史 worktree 结果**，不代表主仓 `5cfcf83` 重跑）。G–I 验收时的 `role.json` 环境前提见归档 `openspec/changes/archive/2026-12-28-dual-protocol-contract-test-mock-fixtures/design.md:20`；主仓 HEAD 重跑数字待 builder 补。

> 测试绿只证明**已写的用例**通过，不等于 AC 达标（下面多处列出「用例是代理 / 恒真 / 引用失准」）。

### 8.2 AC 逐条判定建议

| AC | 判定建议 | 证据 / 缺口 |
|---|---|---|
| AC-1（B1 功能对等；2026-12-28 裁定拆 AC-1a 异步 D3 面 / AC-1b 同步 D2 面） | **未达标（不勾）；缺口按裁定分层** | **已证**：状态映射 / `interrupted` 分支 / 枚举映射 / `terminal latch` / D2 映射（`tests/build-adapter.test.ts`）；停机证据门 / 槽位 / 准入（`tests/build-adapter-admission.test.ts`）；`dispatch`/`sessions`/`suspend`/`cancel` D3 面（`tests/front-d3-tool-surface.test.ts`）；输入编译（`tests/build-orchestration-input-compile.test.ts`）；`provenance` 硬编码 `backend_self_report`（`lib/build-adapter.ts:618`、`lib/delegate-async.ts:4091`）。**缺口（分层）**：**Phase A（AC-1a）**：入口证据补齐（AC-2/AC-3/V20/V26，见对应行）；**Phase B（AC-1b）**：① `host_observed` 升级通道未落地（宿主证据提供方）⇒ `verified` 分支不可达；`validateProvenanceWrite` 在 `lib/` 零调用点（`lib/front-contract.ts:311`）；③ **同步 `delegate` 未接 D2 信封**（B2 保留 legacy `delegateToolDefinition`；`submitAndWaitBuildTask` 在 `lib/` 与 `plugins/` 零生产调用点，仅测试直接调；legacy 入参仍含 `scope`/`base`/`role_class`/`resume_session`，出参含 `session_id` 27 字段 — `lib/delegate-core.ts:2354-2408,747-778`）；④ **取消分支 D2 映射与 D6 冲突**：`terminalByState` ⇒ `outcome="unknown"`（`delegate-async.ts:4049-4051`）⇒ 缺省 `user_outcome=partial`（`build-adapter.ts:602`）得到 `partial/unknown`，而 D6 规定 cancel/tombstone ⇒ `failed/unknown`（`ADR:89`）；`stillRunning=false` 令取消得 `no_work_evidence=true`（`delegate-async.ts:4028,4180`）；`tests/front-d3-tool-surface.test.ts:432-451` 钉住了 `partial/unknown`；⑤ **`unverified` 措辞/询问义务未在信封闭环**：`open_questions`/`needs_user_decision` 恒 `[]`（`build-adapter.ts:613-616`），摘要无重试/换做法询问（`delegate-async.ts:4063-4066`）→ 只落在 front prompt 上。**已裁定（2026-12-28）**：② `pipeline_check` **N/A**（机制 `not-implemented`、无旧 front 可见行为；真源改为「内部管线/join 判定结果的用户级协议投影（不含 `pipeline_check` 标识）」；**不实现 `pipeline_check` 工具**）；AC-1 整体仍不勾（阻塞理由 = 上述真实未满足子项） |
| AC-2（B1 D5 八项最小安全不变量） | **核心覆盖较足、证据链待补正（暂不勾）** | **已证**：`tests/build-adapter-admission.test.ts`「D5 停机判据（waitStopped）」6 例 + 「D5 安全不变量（授权重验 / 证据门 / NotFound / force）」组 + `stop guard (invariant 8)`；`stop_raced` = `tests/delegate-async.test.ts:2560-2583`（用例 `D5⑥`）；同步 `delegate` 守卫 `tests/delegate-tool.test.ts:1015-1037`。**缺口**：所引「`delegate-async.test.ts` AC1–AC12」**指代失准**（该文件至少四套重号 AC1–AC12）；停机确认归档只落地 AC1/3/4/7/8/10/11/14/15/16/17/18，**无 AC5 三入口用例**；`"正在停机"` 断言只出现在 `dispatch(resume)`（`:2516-2522,2635-2642`）；fresh `dispatch`（非 resume）与 `dispatchD3ToolDefinition` 的入口级拒绝**无直接用例** |
| AC-3（B1 唯一原子准入点） | **结构证据基本具备、暂不勾** | **已证**：`lib/delegate-async.ts::admitBuildTask`（`:793-805` 锁外 `planSlot` → 单次 `claimSlot`）+ `tests/build-adapter-admission.test.ts`「唯一原子准入点」组。**缺口**：所引「新 adapter × 旧 `dispatch`」用例实际直接调 `claimSlot` helper（`tests/build-side-orchestration-contract.test.ts:101-117,217-236`），**未调** `dispatchToolDefinition`/`dispatchD3ToolDefinition`；跨 adapter worktree 用 `${workRoot}-other` 非 git worktree 路径（`:249`）；补真实旧工具入口互斥证据后再勾（或如实降级用例名） |
| AC-4（B2 contract test 基线） | **维持已勾（`[x]`）** | proposal 已回填（2026-12-26）：基线 = `docs/front-user-interface-contract.md`（v3）+ `tests/front-contract.test.ts` + `tests/front-boundary-guard.test.ts`（52 pass / 0 fail）；A 仍绿。**边界**：`front-boundary-guard.test.ts` 的 B 组是本地硬编码 `makeBackend("build")` 测试替身（`:104-156,191-196`），**不能外推**为「真实 build adapter × 非 build mock」（D9:114 的六类 V07 场景 —— 见 AC-9） |
| AC-5（B2 build 特定 contract test） | **证据不足，暂不勾** | **已证**：`tests/build-side-orchestration-contract.test.ts`（task generation + terminal latch `:201-215`；两 adapter 同树 `:238`；陈旧回收 `:256`；AC-4 基线 `:123-178`）等。**缺口**：① 「新 adapter × 旧 `dispatch`」是 `claimSlot` 代理（同上）；② 「活跃写入者未排空回滚」**没执行任何 rollback**（`:266-287` 只验新准入被拒，随后直接 `releaseSlotAuthorized` 放行）；③ 「证据不足且 force 不可用」用例**没调用 cancel**（`:289-298` 只对 `mapStopControlResult` 传常量再断言已占槽仍拒新准入 —— 近乎恒真）→ 真实取消证据应引 `tests/front-d3-tool-surface.test.ts:325-335` / `tests/delegate-async.test.ts:1072-1091`；④ `interrupted` 三夹具直接传答案 `interruptedSource`（`:181-197`），未验来源推导 |
| AC-6（C1 strangler 顺序；2026-12-28 裁定拆 AC-6a Phase A / AC-6b Phase B） | **未达标（不勾）；Phase A 既成事实已追认但不等于达标** | **事实**：切面 `f1efb58` 已把 4 个异步工具切 D3（`plugins/delegate.ts:4-20`），早于 AC-1 完整与 AC-9 未闭合（当时尚未做）；D9 明定切换前须 ADR Accepted + 功能对等 + contract test 通过（`ADR` D9 strangler 顺序段），`proposal` AC-6（拆分前）与 `tasks.md:11` 同。**纠正**：`5841496` 不是 2026-12-24 签批提交（其主题 = `docs(plan): improvement 头部同步 ADR 签批状态（Proposed → Accepted）`，在 D13 实现 `d620369`/`71bc615` 之后）。**范围**：`5f04c6b` 只修 4 篇 front ADR 的 D13.1/D13.2 取代面，**≠ D10 全矩阵**（D10 多行仍「后续具名 change（待立项）/另案未做」，`ADR` D10 影响矩阵；D10 落点口径禁止在机制落点未落盘前宣称完整承接）。**定性边界**：用户 B2 裁定允许本切面批不含同步 `delegate`（`.rddf/reviews/front-switch-governance-review.md:22,30-35`）⇒ 不能定性为未经授权。**2026-12-28 裁定**：事后追认 Phase A 既成事实、**不回滚 runtime**（但**不追认** AC-6 已达标）；AC-6 拆 **AC-6a**（Phase A：需补齐入口级证据后核验 —— AC-2 真实三入口停机守卫用例、AC-3 真实工具入口 + 真 git worktree、V20 `controlShapeOrUnknown` 键集与注入判别、V26 并发/force 负向；改 `controlShapeOrUnknown` 须同批重切 `build-side-orchestration.json` 受影响 `find` 锚点并按 V8 drill 回填，见 §8.5 3a；现保持 `[ ]`）/ **AC-6b**（Phase B：D9 严格顺序不可逆，保持 `[ ]`） |
| AC-7（C1 回滚可演练） | **未证实达标，暂不勾** | **已证**：`.rddf/rollback/build-side-orchestration.json` 分块锚点 + `last_drill` 回填（`last_drill.sha = f1efb58…`，回填 commit `e17cb69`）；清单可执行（C/F 绿）。**缺口**：① 该清单回滚 `plugins/delegate.ts` 到 legacy（`:207-209`），但 `edits` 清单（`:20-240`）**无 `prompts/front.md` / `prompts/plan.md`** ⇒ 回滚后 prompt 仍写「异步面 D3 现行」而 runtime legacy（`prompts/front.md:254,259,263-266`）—— rollback README `:182` 明文「套件绿 ≠ 成功：看 prompt/文档/守卫是否仍宣称该能力」；② 清单还删/还原会发现该错位的守卫（`:227-234`），verify 只有 `bun test tests/`（`:242-249`）；③ 「活跃写入者未排空时不得回滚」无测试证明（仅新准入被拒）；`rollback-drill.ts` 无排空检查。⇒ 需补「单清单回滚后 prompt/runtime 一致」证据与联合回滚 runbook/drill。⚠ **2026-12-28 裁定（红字约束）：AC-7 修复前禁止拿现有回滚清单执行纠偏回滚**（现行 `build-side-orchestration.json` 会造成 prompt/runtime/守卫错位；G1 `delegate-slot-kernel.json` 会删光异步派发工具面） |
| AC-8（front 切换批治理面） | **有证据（按 B2 分面口径）** | `prompts/front.md` §八/§1–§7 分面现行态 + `prompts/plan.md` 分面读法 + `tests/config-guards.test.ts`「D12 front 分面现行态治理」（6 test）—— 切面批 `f1efb58`；`opencode.jsonc` 能力投影逐字不变；审稿 `.rddf/reviews/front-switch-governance-review.md`（oracle→critic；critic 第 3 轮 APPROVE_WITH_CONDITIONS，3 SHOULD_FIX + 3 NITS 已闭合 §3.3）。**边界**：这是「分面现行态」（同步面仍按 legacy 字段/outcome 分支），**不外推**「全 5 工具仅按 D2/D3 分支」 |
| AC-9（同构，含两半；2026-12-28 裁定拆 AC-9a / AC-9b；proposal AC-9a / AC-9b） | **未达标（AC-9a 留门槛内、AC-9b 另案承接；整体仍不勾）** | **AC-9a（保留切换门槛内，仍 `[ ]`）**：非 build mock 与 build adapter 跑同一 front 同构 **+** D9:114 六类 V07 场景（不支持 suspend / 部分 cancel / 状态陈旧 / unverified 完成 / 授权答复过期 / 恶意扩展字段），按修订后的 D9「场景验收层级规则」分层（禁止未接线纯函数/手写 `adapterSide`/mock 自比计入两侧 `toEqual`）。**已做（2026-12-28；change `dual-protocol-contract-test-mock-fixtures` 已合并主仓 `11bbefe` 并归档 `5cfcf83`；主仓测试 `tests/dual-protocol-contract.test.ts`）**：mock（`tests/helpers/non-build-backend-mock.ts`，import 仅 `../../lib/front-contract.ts`）、harness（`tests/helpers/dual-protocol-harness.ts::present`，只读协议键、不读 `kind`/`name`/`reason`）落地；`bun test tests/dual-protocol-contract.test.ts` → 12 pass / 0 fail / 0 skip（exit 0；**历史 worktree 结果**，主仓 HEAD 重跑待 builder 补）。**证据分层（如实）**：① 公开入口跨后端 `present` `toEqual` 仅 2 条 —— 默认路径与 ④ unverified 完成（`submitAndWaitBuildTask`）；② ①② 用 `mapStopControlResult`（`lib/build-adapter.ts:332`，`lib`/`plugins` 零调用的未接线纯函数）喂合成 `outcome` ⇒ **不构成公开入口同构**；③ `adapterSide` 是手写状态字面量；⑤ mock probe 自比（adapter 侧输入为零）；⑥ mock 内对照 + 已接线 `buildEnvelopeFromLegacyOutcome` 变体；W3a 仅 adapter 单侧断言。**AC-9a 仍 gap**：D9:114 六类场景未在各自适用面（真实公开入口 / 协议消费口）闭环；①②③⑤ 按新层级规则须重写（builder 后续批）。**AC-9b（V14 条件不变式，移出本 change 切换阻塞）**：本 change 范围只含一种 build 内部形态、仓内无第二形态入口 ⇒ V14 保持 `[ ]`，由「第二内部形态接入 front」的具名另案以 V14 为前置门槛承接（planner 登记 backlog slug `build-internal-form-isomorphism-v14`）。**AC-9a / AC-9b checkbox** 仍 `[ ]`（勾选归 builder/planner）。**AC5 历史链**：第 1 轮 verifier 10 pass / 1 fail（fail = 归档 proposal AC5「通过信号留档」）→ 用户 2026-12-28 裁决（AC-9 未勾与 V14 gap 如实留档，未勾不判 AC5 红）→ 第 2 轮 11/11 pass（`.rddf/reviews/dual-protocol-contract-test-mock-fixtures-verify.md`）→ 归档（归档 `proposal.md:54` AC5 原文与 `[ ]` 保留作历史留痕，不改以免 `ac_fingerprint` 变化） |
| AC-10（registry 同批；2026-12-28 裁定按原文解耦） | **部分有证据，暂不勾（按新口径待核）** | **前半句（主语 = 本 change 新落地机制）已证**：`.rddf/rollback/registry.json`（29 entries）+ 15 份清单；F PASS（census 一致）；C 82 pass；`build-side-orchestration` 已 `active` 且 `last_drill.sha = f1efb58…`（回填 `e17cb69`）；`front-user-interface-boundary` 组亦已 `active` 回填；4 篇 front ADR 修订 + 审稿（Task 7）。**后半句（D10 留机制落点）**：D10 表四列齐全、机制列有具名去向（「后续具名 change（待立项）」/另案）；「待立项」本身即满足「留机制落点」（`ADR` D10 落点口径、V15 禁的是未落盘前宣称已完整承接）。**G1/G2 7 条 `proving` 重新定性（2026-12-28 裁定）**：属**存量机制退役债**（合法 `proving` 过渡态、非达标），另案按 `ADR-rollback-manifest-enforcement` M10 处理，**非 AC-10 前半句主语**；G1 互锁①另案裁决。**仍 gap**：D10 多数机制落点未落盘（不得宣称完整承接）；AC-10 主语解耦已落 `proposal.md`（AC-10），checkbox 保持 `[ ]`，按新文本由 builder/planner 核 |

### 8.3 ADR 判据（V02 / V04 / V13 / V14 / V17 / V20–V27）已证范围 / 未证或未满足子项

| 判据 | 已证范围 | 未证 / 未满足子项 |
|---|---|---|
| V02 | 异步 D3 工具面 + 契约/测试无内部标识（`INTERNAL_LEAK` / `NOT_INTERNAL` 断言） | **Phase A 适用范围（2026-12-28 裁定）**：Phase A 只验异步面；**原全 front 字面不变**（已裁定 B2 不构成正式收窄）。全 front 字面未满足：`prompts/front.md` 仍教同步面选 `role_class`（`:26,110`），含 `resume_session`/`scope`/`base`/`goal_key`（`:71,99-110`）；棘轮允许 `prompts/front.md` 保留 5 次 `role_class`（`tests/fixtures/front-boundary-allowlist.json:18-22`；`front-boundary-guard.test.ts:58-74`）；同步面在 Phase B 验收前保持本判据 `[ ]` |
| V04 | `compileUserSubmit` 的 `role_class_invalid` 预检（`build-adapter.ts:498-500` → `delegate-async.ts:3131-3132`）；注入内部字段不采信（input-compile test） | **Phase A 适用范围（2026-12-28 裁定）**：Phase A 只验异步 D3 面；**原全 front 字面不变**。未满足：所引 `mapRoleClassFailure`（`build-adapter.ts:379`，`build-adapter.test.ts:207-210`）在 `lib/` **零调用点**（未接线纯函数，不能当运行时证据）；提交后失败（D2 failed/unknown）无 role_class 专项集成用例；现行 `delegate` schema 直接暴露 `role_class` 枚举（`delegate-core.ts:2396-2405`）且 prompt 让 front 选类（Phase B 保留）⇒ 同步面在 Phase B 验收前保持 `[ ]` |
| V13 | `front` 按 contract-test 口径 = protocol-only harness `present`（`tests/helpers/dual-protocol-harness.ts:46-81`，只读协议键、不读 `kind`/`name`/`reason`）；同构对照覆盖公开入口默认路径 + ④ unverified（AC2a）与协议层 ① ② ③ ⑤ ⑥（AC2b）；`front-boundary-guard.test.ts` B 组保持原样（front 不按 backend kind/name，test double） | `front` **不**读作 `prompts/front.md` / 同步 legacy `delegate` 现行面（V02 / AC-8 / 上位 V07 仍 `- [ ]`；同步 `delegate` 仍 B2 legacy 分支 `outcome`/`role_class`/`blocked_reason`）；不特判靠 `present` 实现面保证（`FrontInputs` 载荷类型为 `unknown`，**无** `kind`/`name` 嵌套注入负向用例；旧 `reason` 未特判**无**专项注入用例）；AC2b 的 ① ② 为未接线纯函数层、③ 手写字面量、⑤ mock 自比 ⇒ **不外推**为公开入口同构 |
| V14 | **条件不变式（2026-12-28 裁定）**：本 change 范围只含一种 build 内部形态 ⇒ 无「两形态」实现可测；V14 保持 `[ ]` 并移出本 change 切换阻塞（ADR D8 / V14 注记） | 第二内部形态（`build↔build` vs 角色 subagent）接入 front 前须闭合本判据；另案承接（proposal AC-9b；backlog slug `build-internal-form-isomorphism-v14`，`.rddf/improvements/build-internal-form-isomorphism-v14.md`） |
| V17 | 权威契约 `docs/front-user-interface-contract.md` + `tests/front-contract.test.ts` / `tests/front-boundary-guard.test.ts` 基线（AC-4 已勾）+ worktree 历史全量 `bun test tests/` exit 0（2227 pass / 1 skip / 0 fail）+ AC2a 两条公开入口同构 + AC2b 协议层对照 + 归档 `design.md` / `proposal.md:59` 产物与命令留档（**已合并主仓 merge `11bbefe`，归档 `5cfcf83`**；归档路径 `openspec/changes/archive/2026-12-28-dual-protocol-contract-test-mock-fixtures/`；主仓 HEAD 重跑数字待 builder 补） | **不外推**：不代表 AC-5 达标（证据不足，见 §8.2 AC-5 行）；不代表 D9:114 六类 V07 场景公开入口闭环；不单独等同 D9:115 / D12 切换门槛「双协议 contract test 通过」已签批（受 AC-1/AC-5/AC-6/§8.4 已裁定约束；V11 保持 `[ ]`）；主仓合并 sha = `11bbefe` / 归档 `5cfcf83`。非规范性映射：V13 ↔ AC-9a mock 同构子项；V17 ↔ AC-4 基线 + AC-5/AC-9 证据留档面 |
| V20 | 5 工具名不变（`front-d3-tool-surface.test.ts`「注册面 = 5 个工具」）；异步面入/出参无内部标识（`INTERNAL_LEAK`） | **Phase A 适用范围（2026-12-28 裁定）**：Phase A 只验异步 4 工具面（`pipeline_check` 作为禁止暴露的内部标识保留，其机制 N/A ≠ 可暴露）；**原全 front 字面不变**。未满足：不适用于仍注册的 `delegate`（入参 `resume_session`/`role_class`，出参 `session_id` — `delegate-core.ts:748,2381,2396`）；「注入泄漏判别力」未证（注入测试只断言 `pair.json` 未污染 `front-d3-tool-surface.test.ts:174-189`，`INTERNAL_LEAK` 只匹配字段名/固定码 ⇒ 回显 `injected`/`architect` 不会红）；`controlShapeOrUnknown` 原样返回 raw（`delegate-async.ts:3720-3723`）而 `validateControlResult` 只查 `action`/`result`（`front-contract.ts:426-433`）⇒ 控制分支键集封闭未钉住 |
| V21 | `dispatch` = 用户级载荷 + `grants`/`remove`（`front-d3-tool-surface.test.ts:168`）；注入不采信；`goal_key` 派生 / `idempotency_key` 透传（input-compile test） | **Phase A 适用范围（2026-12-28 裁定）**：Phase A 只验 `dispatch`（异步）用户级载荷；**原全 front 字面不变**。未满足：D12 前置 1 明写 submit 输入面是 **`dispatch`/`delegate`**（`ADR` D12 前置 1）；现行 `delegate` 仍声明 `agent`/`scope`/`constraints`/`resume_session`/`base`/`plan_ref`/`role_class`（`additionalProperties:false`）且**无 `idempotency_key`**（`delegate-core.ts:2357-2408`）⇒ 同步面在 Phase B 验收前保持 `[ ]` |
| V22 | `resume` 不进控制动作闭集；post-submit unknown 仍 accepted + handle（`front-d3-tool-surface.test.ts` / `build-orchestration-adapter-api.test.ts`） | 所引 D3 用例未覆盖 `dispatching` 暂停拒绝、`vanished`、停机守卫窗口分支的 D3 映射（覆盖多在 legacy 用例 / 纯函数） |
| V23 | 11 例持久化测试（落盘 / 重启恢复 / 取消 latch / 基本 TTL·CAP / 版本·跨 front fail-closed，`tests/build-orchestration-task-handle-persistence.test.ts:123-346`）；评估 `.rddf/reviews/task-handle-persistence-evidence-isolation.md`（oracle 3 轮 APPROVE）+ ③类残余用户接受（`:89`）；实现 `26df158` | 评估自身 §10 最小判别集缺项（同文件 `:106`）：并发 terminal/non-terminal 单调合并 / 占槽前·投递前·返回前崩溃注入 / handle 首写失败 fail-closed（`delegate-async.ts:3200` 未测）/ CAP 并发同临界区 / TTL 不被 `updatedAt` 刷新；另 `openspec/changes/task-handle-mapping-persistence/proposal.md:41-46` 的 AC-1..6 仍全未勾（`tasks.md` 已全勾）→ builder/planner 待同步 |
| V24 | 本节 §8 + 2026-12-28 用户已确认 §8.4 5 条裁定；待 oracle 窄复审 → critic 第 4 轮（用户已批准）→ 用户签批（性质 = 分面口径/顺序追认/未达标台账确认，非 readiness 达标） | 逐项「实现文件:函数 → commit → 命令+退出码 → 正/负向用例」链条不全（多数行只有测试文件 / describe 名 + 命令代号）；基线已如实写「HEAD `5f04c6b` + 未提交已跟踪文件」；D12 readiness 仍未达标 |
| V25 | **2026-12-28 裁定修订后判据**：AC-7 修复后的 Task 5 切换回滚清单（`build-side-orchestration.json`，含 `prompts/front.md`/`plan.md` 回退锚点）分块反向内容锚点（`≤ maxLen`、恰好命中 1 次）+ 隔离副本 drill PASS 并回填 `last_drill`；不采用整文件快照恢复。现行 `build-side-orchestration.json` 现有 drill 回填（`last_drill.sha = f1efb58…`）不足以满足新文本 | **仍 `[ ]`** 直到 AC-7 修复 + 新 drill 回填（现存清单未回退 prompt 且会还原错位守卫，见 AC-7）。G1 `delegate-slot-kernel` / G2 `delegate-knowledge-delivery` 的 7 条 `proving` 已裁定为**存量退役债**（合法 `proving` 过渡态、非达标；按 `ADR-rollback-manifest-enforcement` M10 处理），**不作 V25 drill 对象**；G1 互锁①另案裁决 |
| V26 | 单实例暂停真终止（`front-d3-tool-surface.test.ts:359-383`）+ legacy AC13b 隔离（`delegate-async.test.ts:1328-1345`）+ 墓碑无出边（`build-adapter-admission.test.ts:127-177`）+ 同树/force/证据不足（contract test） | 并发旧 `dispatch(resume)`/`delegate(resume_session)` 不得复活——用例均为串行（`delegate-async.test.ts:1876-1891`、`delegate-tool.test.ts:320-335`）；`force` 不跳授权门负向未在 force 前改 `claim_gen` 证伪（`delegate-async.test.ts:1347-1366`）；**⑤ 上游复活残留未关闭**（仅 `stop_raced` 缓解，`delegate-async.test.ts:2560-2583`）须登记 |
| V27 | `front-d3-tool-surface.test.ts` V27 ③ 三条（含零交付 / 超时）；`front-contract.test.ts:122-186`（V27② 字段校验）；`build-side-orchestration-contract.test.ts` AC-4 组 | 除 AC-1 的 ①③④⑤（host 升级缺失 / delegate 未接 / 取消映射偏差 / 询问义务）外：V27③ 含「resume 后本轮零工作」，现有零交付用例是新 submit 后零交付（`:533-557`）——无 resume 切片；「超时耗时 ≈ W」测试只断言 `elapsed >= W`（`:572`）无上界；V27④ `delegate` 信封载体未在工具面落地 |

### 8.4 未达标 / 证据不足 / 已裁定清单（2026-12-28 用户确认 oracle 5 条建议）

**A. 确认未满足原判据文本（2026-12-28 已按用户确认的 oracle 建议裁定；处理 = 真源修订，不豁免）**
1. **AC-6 顺序偏离**：`f1efb58` 切面早于完整 AC-1 与 AC-9 未闭合（当时尚未做，D9 三项门槛未同时满足）—— **已裁定**：B2 **不构成**对 AC-1/V02/V04/V20/V21 全 front 字面的正式收窄；改「**分面两阶段**」真源修订（Phase A 异步 D3 分面 / Phase B 同步 `delegate` D2 + 最终 readiness；**原全 front 字面保留为 Phase B 判据**）；**事后追认 Phase A 既成事实、不回滚 runtime，但不追认 AC-6 已达标**；AC-6 拆 AC-6a（Phase A，补证后核验）/ AC-6b（Phase B 严格顺序），均保持 `[ ]`。落点：`ADR-build-side-orchestration` D9/D12 + `ADR-front-user-interface-boundary` 过渡期/迁移顺序注记（architect）+ `proposal.md`（planner）；**不改 `prompts/front.md`**。
2. **AC-7**：单清单回滚不恢复 `prompts/front.md`/`prompts/plan.md`，回滚后 prompt/runtime 错位，且会还原发现该错位的守卫；「活跃写入者未排空不得回滚」无实现/测试证明 —— **已裁定**：AC-7 仍不勾；**AC-7 修复前禁止拿现有回滚清单执行纠偏回滚**（红字约束见 §8.2 AC-7）；后续 builder 修清单（补 `prompts/front.md`/`plan.md` 回退锚点 + 排空门 + 守卫）并按 V8 drill。
3. **AC-1**：除 `host_observed` 升级通道未落地、`pipeline_check` 未实施外，还包括同步 `delegate` 未接 D2 信封（B2 保留）、取消分支 D2 映射与 D6 冲突（`partial/unknown` vs `failed/unknown`）、`unverified` 询问义务未闭环 —— **已裁定**：`pipeline_check` 子项 **N/A**（机制 `not-implemented`、front 从无旧可见行为；真源改为「内部管线/join 判定结果的用户级协议投影（不含 `pipeline_check` 标识）」；**不实现 `pipeline_check` 工具**，机制归既有另案 `front-pipeline-orchestration`）；其余真实未满足子项分层（Phase A 补证 = AC-1a；同步面 / 取消映射 / 询问闭环 = Phase B / AC-1b）；AC-1 整体保持不勾。
4. **V02 / V04 / V20 / V21**：在 B2 保留同步 legacy `delegate` 的现状下与全 front 字面不一致 —— **已裁定**：**不正式收窄**；按分面两阶段加「Phase A 适用范围注记（非新 V 编号）」，**原全 front 字面保留为 Phase B 判据**；四项保持 `[ ]`（`prompts/front.md` 不改；棘轮 allowlist 不得放宽）。
5. **V25 / AC-10**：G1（`delegate-slot-kernel`）与 G2（`delegate-knowledge-delivery`）的 7 条 `proving` 无新 `last_drill` + G1 互锁①待裁 —— **已裁定**：**不接受具名例外**；真源**分离切换回滚与存量退役**：7 条 `proving` 为另案退役债（合法 `proving` 过渡态、**非达标**；按 `ADR-rollback-manifest-enforcement` M10 处理，**非 V25 drill 对象**）；V25 改绑 AC-7 修复后的 Task 5 切换回滚清单（保持 `[ ]`）；AC-10 按原文解耦（前半句主语 = 本 change 新落地机制；后半句 = D10 留机制落点；保持 `[ ]` 待新文本核）；G1 互锁①另案裁决（oracle 优先级：① 载体/组边界解耦 > ② `interlocked` + `adr_decision` > ③ 合组）。

**B. 证据不足、不可建议勾选（不等于已证明 runtime 坏）**
- AC-2（三入口引用失准/工具层缺项）、AC-3（旧工具入口被 `claimSlot` 代理）、AC-5（代理/恒真断言多处）、V04（未接线纯函数）、V20（注入标记判别力不足）、V22、V23（评估 §10 最小判别集缺项）、V26（并发/授权负向/上游残留登记缺项）、V27（resume 零工作 / 超时上界 / 字段校验引用缺项）、V24（逐项追溯字段）。

**C. AC-9：同构子项部分证据、整体仍未达标（2026-12-28 已裁定：拆 AC-9a / AC-9b；AC-9 仍不勾）**
- **已做（**已合并主仓** merge `11bbefe`、**归档** `5cfcf83`；归档路径 `openspec/changes/archive/2026-12-28-dual-protocol-contract-test-mock-fixtures/`；测试 `tests/dual-protocol-contract.test.ts`；`bun test tests/dual-protocol-contract.test.ts` → 12 pass / 0 fail / 0 skip，exit 0，**历史 worktree 结果**，主仓 HEAD 重跑待 builder 补）**：非 build mock 夹具 + 同构 harness 落地；公开入口跨后端 `present` `toEqual` 仅 2 条（默认路径、④ unverified）；①②③⑤⑥ 分层见 §8.2 AC-9（①② 未接线纯函数、③ 手写字面量、⑤ mock 自比、⑥ mock 内对照 + 已接线纯核变体）；`V13` / `V17` 保持已勾（限定见 §8.3）。
- **已裁定（2026-12-28）**：**AC-9 不整项移出切换门槛** ⇒ 拆 **AC-9a**（非 build mock 同构 + D9:114 场景行为，**保留切换门槛内**，按修订后的 D9「场景验收层级规则」分层；①②③⑤ 须重写；仍 `[ ]`）/ **AC-9b**（V14 条件不变式，**移出本 change 切换阻塞**，第二内部形态接入 front 前必过；V14 保持 `[ ]`；planner 登记 backlog slug `build-internal-form-isomorphism-v14` 另案承接）。`build-side-orchestration-adr/proposal.md` 的 AC-9a / AC-9b 勾选归 builder/planner，均保持 `[ ]`。
- **⚠ AC5 历史链（已归档）**：`dual-protocol-contract-test-mock-fixtures` 第 1 轮 verifier 10 pass / 1 fail（fail = proposal AC5「通过信号留档」）→ 用户 2026-12-28 裁决（AC-9 未勾状态与 V14 gap 如实登记留档，未勾不判 AC5 红）→ 第 2 轮 11/11 pass（`.rddf/reviews/dual-protocol-contract-test-mock-fixtures-verify.md`）→ 归档。归档 `proposal.md:54` AC5 原文与 `[ ]` **保留不改**（避免 `ac_fingerprint` 变化）；**不得为消 AC5 fail 去勾 AC-9**。
- **该 change 验收**：第 2 轮 11 pass / 0 fail（verdict cache 已转 `passed`、`failed_acs=[]`；loop state `archive-ready`；归档提交 `5cfcf83`）。

**2026-12-28 用户已裁定（一次性确认 oracle 5 条建议；原文 5 问见本轮前稿/审稿记录）**
1. **B2 是否构成对 AC-1 / V02 / V04 / V20 / V21 全 front 字面的正式收窄？** ⇒ **不构成，不采用带期限例外**；改「分面两阶段」真源修订（Phase A 异步 4 工具 D3 分面 / Phase B 同步 `delegate` D2 + 最终 readiness；**原全 front 字面保留为 Phase B 判据**）。已落：`ADR-build-side-orchestration` D9/D12 + `ADR-front-user-interface-boundary` 过渡期声明/D5 注记；planner 拆 AC-1（AC-1a/AC-1b）。
2. **`f1efb58` 顺序偏离与 AC-6**：**事后追认 Phase A 既成事实、不回滚 runtime**；**不追认 AC-6 已达标**；AC-6 拆 AC-6a（Phase A，须补入口级证据：AC-2 入口用例、AC-3 真实工具入口 + 真 git worktree、V20 `controlShapeOrUnknown` 键集与注入判别、V26 并发/force 负向）/ AC-6b（Phase B 严格顺序）；均保持 `[ ]`。
3. **D12 本轮「收口」定义与 AC-9**：**只确认未达标台账、D12 readiness 继续保持未收口（本轮不签 readiness 达标签批）**；**AC-9 不整项移出** ⇒ 拆 AC-9a（mock 同构 + D9 场景，保留切换门槛内，按场景验收层级规则分层，仍 `[ ]`）/ AC-9b（V14 条件不变式另案承接，V14 保持 `[ ]`）；同步清 stale（merge `11bbefe`、archive `5cfcf83`、第 2 轮 11/11 pass）。
4. **`pipeline_check`**：**裁定 N/A**（机制 `not-implemented`、front 无旧可见行为）⇒ 真源改为「内部管线/join 判定结果的用户级协议投影（不含 `pipeline_check` 标识）」；实现归既有另案 `front-pipeline-orchestration`；**不实现 `pipeline_check` 工具**；AC-1 整体仍保持不勾（阻塞理由只剩其余真实未满足子项）。
5. **V25/AC-10**：**不接受具名例外**；真源**分离切换回滚与存量退役**：G1/G2 7 条 `proving` 为另案退役债（按 `ADR-rollback-manifest-enforcement` M10 处理，非 V25 drill 对象）；V25 改绑修好 AC-7 后的 Task 5 切换回滚清单（仍 `[ ]`）；AC-10 按原文解耦（前半句主语 = 本 change 新落地机制；后半句 = D10 留机制落点）；G1 互锁①另案裁决；M10/V18 实现批须与 architect 的 `.rddf/reviews/rollback-proving-review.md` + `registry.proving_debt`（7 条）+ `proving_review_epoch` **同批原子**落地，并迁移清理 `.rddf/rollback/debt/delegate-knowledge-delivery.json`（不得把旧 `close_conditions` 对象数组或跨清单同批 `retire[]` 原样搬进 registry）。

### 8.5 移交（非 architect 写权，另批 / 他角色）

- **builder（3a，高优：切换回滚安全 AC-7 + Phase A 入口证据）**：修 `.rddf/rollback/build-side-orchestration.json`（补 `prompts/front.md`/`plan.md` 从切面文本分块精确回退；修正会还原错位守卫的 edit；补排空门/runbook 检查与测试）并按 V8 走「撤 `last_drill` 退 `proving` → commit → 隔离副本 drill PASS → 回填 `last_drill` 转 `active`」；补真实入口 contract test（真实旧工具入口互斥 / 停机窗口 fresh·D3 `dispatch` 三入口守卫 / resume 零工作切片与有上下界超时 / 并发墓碑 vs resume / force 遇 `claim_gen` 变化仍拒）；修 `controlShapeOrUnknown` 键集/注入判别（同批重切 `build-side-orchestration.json` 内受影响 `find` 锚点 + drill）；修 `submitAndWaitBuildTask` 取消分支 D6 映射与 `no_work_evidence`、落实 `unverified` 询问义务；按修订后的 D9「场景验收层级规则」重写 `tests/dual-protocol-contract.test.ts` ①②③⑤（去未接线 `mapStopControlResult`、去手写 `adapterSide`、去 mock 自比），接线或删除 `mapRoleClassFailure`/`mapStopControlResult`；持久化评估 §10 最小判别集（并发合并 / 三处崩溃注入 / 首写失败 fail-closed / 并发 CAP / TTL 抗刷新）；**在主仓 HEAD 重跑** `bun test tests/dual-protocol-contract.test.ts` / `bun test tests/` / `bash scripts/check-upstream-anchors.sh` 并把 sha + 退出码交 architect 回填（**不得拿 worktree 历史结果冒充主仓重跑**）。
- **builder/planner（3b，G1 互锁① + M10 同批）**：architect 先出 G1 互锁①裁定（oracle 优先级：① 载体/组边界解耦 > ② `interlocked` + `adr_decision` > ③ 合组；②须具名承接回滚方式，多清单同批执行另案扩 `rollback-drill.ts`）；planner 为 M10 立项/挂 backlog（并修正 `ADR-rollback` 关联行「尚未立项」）；builder 实现 `lib/rollback-registry.ts` M10/V18/V16⑦；architect 落 `.rddf/reviews/rollback-proving-review.md`（恰 1 epoch 注释 + date 注释，按 `ADR-rollback:131`）；builder **同批**在 `registry.json` 写顶层 `proving_review_epoch` + 7 条 `proving_debt`（G2 3 条 `kind:"upstream_consumer"`、`retirement_requires:["build-side-orchestration"]`、`close_conditions:["upstream_retired","adr_decision"]`；G1 4 条按裁定 kind；`review_epoch` 相等；`evidence` 指向存在的归一化普通文件）并迁移清理 `.rddf/rollback/debt/delegate-knowledge-delivery.json`（不得把旧 `close_conditions` 对象数组或跨清单同批 `retire[]` 原样搬进 registry）；同批跑 `bun scripts/rollback-registry.ts` + `tests/rollback-registry.test.ts` 证绿（不留下「代码已查 `proving_debt` 但数据未迁」的中间红窗）。
- **planner（proposal 真源 & 登记）**：`openspec/changes/build-side-orchestration-adr/proposal.md` 按裁定拆分/改写 AC-1（AC-1a/AC-1b + `pipeline_check` 改为内部判定结果的用户级协议投影表述 + Out of Scope 补「不实现 `pipeline_check` 工具（归既有 change `front-pipeline-orchestration`）」）、AC-6（AC-6a/AC-6b）、AC-9（AC-9a/AC-9b）、AC-10（主语锁死「本 change 新落地机制」+ 后半句「D10 四列具名落点即满足『留机制落点』」）以及 Why/In Scope/Out of Scope/V 映射；V14/AC-9b 登记 `.rddf/improvements/` backlog（slug `build-internal-form-isomorphism-v14`）—— **以上已在本轮（2026-12-28）完成**；**仍待 planner**：`openspec/changes/build-side-orchestration-adr/tasks.md` Task 5 描述与 `schema_version=2` 残留字样（`tasks.md:8,11`）同步；`openspec/changes/task-handle-mapping-persistence/proposal.md:41-46` AC 勾选与 tasks 同步（附主仓实测）；**本轮所有 AC checkbox 保持 `[ ]`**（勾选归 builder/planner，待补证后按新文本核）。**归档 `dual-protocol-contract-test-mock-fixtures/proposal.md:54` AC5 原文与 `[ ]` 不改**（`ac_fingerprint`），默认不加注记。
- **builder/planner（3c，Phase B 链，另批勿混 commit）**：宿主证据提供方（`writer:"host"` 调 `validateProvenanceWrite`，打通 `host_observed` → `verified` 信任链）→ 修 `submitAndWaitBuildTask` 取消分支 D6 映射/`unverified` 询问闭环 → `delegate` 工具面切 D2 信封（入参去 `scope`/`role_class`/`resume_session`、补 `idempotency_key`、出参含 `envelope` 与顶层 `task_handle`）→ 补齐 AC-5/AC-9a 真实公开入口与协议场景测试 → D10 剩余旧 ADR 消费面逐份修订（含 `pipeline_check` 第 6 工具冲突另裁）→ D12 完整 readiness 证据链 → 重新走 oracle→critic（**另行申请轮次/预算**）→ 用户签「D12 readiness 达标」；才允许动同步 `delegate` 注册面。
- **D12 收口（2026-12-28 状态）**：用户已确认 §8.4 5 条裁定；**本轮签批对象 = 分面口径 + 顺序追认 + 未达标台账确认（非 readiness 达标签批）**；待 oracle 窄复审 → critic 第 4 轮（已获用户批准）→ 用户签批；**D12 readiness 仍不满足门槛**，不得据此宣称达标。
