# build-side-orchestration-adr — Design（落点 / 边界 / 进度）

> 依据：`docs/adr/ADR-build-side-orchestration.md`（Accepted 2026-12-24，含 D13.1 / D13.2）；`docs/front-user-interface-contract.md`（**schema_version=3** / token v1，唯一权威命名处）。

## 模块边界

| 模块 | 职责 | 状态 |
|---|---|---|
| `lib/build-adapter.ts` | build 侧 adapter **纯核**（无 I/O / 无锁 / 无持久）：token v1 签发；内部态→D3 状态映射；task generation + terminal latch；`interrupted` 按控制意图分支；交付证据→D2 信封最小映射；停机/取消→控制结果映射；`role_class` 失败分流 | 已落（Task 1 首片，2026-12-24） |
| `lib/front-contract.ts` | front 契约校验器（**schema_version=3** / token `v1_` 形态 / D2 子项字段 / `delivery_evidence`（D13.2）/ scope key 纯函数） | 已落（`ADR-front-contract-details`，提交 `010deef`；D13.2 升版 + `delivery_evidence` 校验已落 `71bc615`） |
| Task 2（已落） | D5 八项安全不变量 + **唯一原子准入点**（过渡期复用 `pair`/`.role.lock` 单写者，adapter 经既有单写者 API 参与，不直接写登记面、不并列第二套锁）：复用既有导出 `claimSlot` / `releaseSlotAuthorized` / `markCancelPending` / `enterStopGuard` / `leaveStopGuard` / `waitStopped` / `snapshotStopBaseline`（`lib/delegate-async.ts`、`lib/delegate-core.ts`，无新锁/无新登记面）+ 单写者准入 API 门面 `admitBuildTask`（锁外 `planSlot` → 单次 `claimSlot`）；`lib/build-adapter.ts` 新增 `mapReleaseAuthToControl`；`tests/build-adapter-admission.test.ts` 验证 8 项不变量与唯一准入点（其余全流证据见既有 `tests/delegate-async.test.ts` AC1–AC12） | 已落（2026-12-24） |
| Task 3（已落） | 双协议 contract test 基线（`docs/front-user-interface-contract.md` + `tests/front-contract.test.ts` + `tests/front-boundary-guard.test.ts` V01/V07）+ build 特定用例：新增 `tests/build-side-orchestration-contract.test.ts`（AC-4 基线字段/枚举/写权；AC-5 interrupted 三夹具 / task generation+terminal latch / 新 adapter×旧 dispatch 同树 / 两 adapter 同树 / 陈旧回收 / 活跃写入者未排空回滚 / 证据不足且 force 不可用） | 已落（2026-12-24） |
| Task 4（已落，后续扩面） | strangler 顺序 + 回滚演练 + rollback registry/manifest（新机制落地同批）：回滚清单 `.rddf/rollback/build-side-orchestration.json`（初版 delete ×5 + edits ×2；经 Task 5 切面/A0 批扩至 **189 edits / 10 delete**，含 prompt/消费面回退锚点、排空门与 `plugins/delegate.ts` import 块回退锚点；`retire: ["build-side-orchestration"]`）；最新隔离副本 drill PASS（基线 `4564aaf`，回滚后 `bun test tests/` 全绿且新增 `tests/delegate-plugin-load.test.ts` 加载级用例通过；`last_drill.content_hash=73fd5bdba57bfa3f9d355b54e3783f94e3359fd852dbba71756b02016ef9f624`）；registry `active`；回滚顺序 = 停止新提交 / 排空确认无活跃写入者 → 按 manifest 回滚 → 恢复旧 front 协议呈现 | 已落（2026-12-24；2026-12-28 扩面并重演） |
| Task 5（分面：Phase A 已落 / Phase B 待落） | front 切换批（分面两阶段）：**Phase A** = 异步 4 工具 D3 分面（`f1efb58`，2026-12-28 追认）；**Phase B** = 同步 `delegate` 切 D2 信封 + 治理面 `prompts/front.md` §八 / `opencode.jsonc` / `tests/config-guards.test.ts`（architect + oracle→critic） | Phase A 已落；Phase B 未开始（前置：ADR Accepted ✅ + 功能对等 + contract test + D12 前置 + D13.2 宿主证据提供方同时满足，后二者未达；readiness 未达标） |

## Task 1 首片映射（落点）

| ADR 条款 | 实现 |
|---|---|
| D1/D3 `task_handle` 形态（opaque、`v1_`+≥22 字符 body、≤256B、无禁用子串） | `issueTaskHandle()` → `isOpaqueTaskHandle` 验证；`TaskGenerationTracker.create()` |
| D3 内部态 → D3 状态（`dispatching`→`accepted`；`active`+running→`running`；`active` 非 running→`accepted`；`idle`→`accepted`（不得 `running`）；`suspended`→`suspended`；`tombstone`→`terminal`；陈旧/无法判定→`unknown`） | `mapInternalStateToD3()` |
| D3 task generation 绑定 + terminal latch 不可逆；A 终态后同 session 跑 B 查 A 仍 `terminal` | `TaskGenerationTracker` |
| D6 `interrupted` 按控制意图分支：suspend⇒`suspended`/`terminal=false`；cancel/force/tombstone/vanished⇒终态 `failed`/`unknown`（force 风险文案）；来源不明⇒`unknown` 且不生成终态信封 | `mapInterrupted()` / `mapLegacyOutcome({outcome:"interrupted",...})` |
| D6 交付证据→D2 最小映射（succeeded∧verified→completed/verified；unverified/no_work_evidence→partial/unverified；failed；unknown→verification=unknown；busy→submit rejected；有可验证证据的中断⇒partial/unverified） | `mapLegacyOutcome()` |
| D5 控制结果映射：成功⇒`succeeded`；force 成功⇒`succeeded` + `envelopeVerification=unknown` + 风险文案；证据不足/授权拒绝⇒`rejected`（证据不足可带 `forcedAvailable`）；不可判/部分 cancel⇒`unknown`；不支持⇒`unsupported` | 真实控制入口（`lib/delegate-async.ts`：`controlBuildTask` → `mapSuspendPayload()`/`mapCancelPayload()` + `controlShapeOrUnknown()` 键集闭集投影）；`tests/build-side-orchestration-contract.test.ts` / `tests/front-d3-tool-surface.test.ts`（真实入口用例） |
| D3 提交前 `role_class` 校验失败⇒submit `rejected`；提交后失败⇒D2 `failed`/`verification=unknown`（不追溯） | `lib/build-adapter.ts::compileUserSubmit()` 预检（`role_class_invalid` ⇒ submit `rejected`，`tests/build-orchestration-input-compile.test.ts`）；提交后失败经 `lib/build-adapter.ts::mapLegacyOutcome({outcome:"failed"})` → D2 `failed`/`verification=unknown`（`tests/build-adapter.test.ts` / `tests/build-orchestration-input-compile.test.ts`） |
| D5 八项最小安全不变量（停机判据 / 证据不足整单拒绝 / claim_gen 重验 / cancel_pending 钉住 / NotFound 特例 / per-call force / suspend 分支 / 进程内准入守卫） | 复用既有单写者 API：`claimSlot`（唯一准入 + 守卫 + reconcile 跳过 cancel_pending）、`releaseSlotAuthorized`、`markCancelPending`、`enterStopGuard`/`leaveStopGuard`/`stopGuardAt`、`waitStopped`/`snapshotStopBaseline`；`mapReleaseAuthToControl()`；`tests/build-adapter-admission.test.ts` |

## 不做 / 边界

- 本模块**无 I/O、无锁、无持久状态**（测试 `tests/build-adapter.test.ts` 断言无 `node:fs`/锁/`pair.json`/`ledger` 导入）。
- 不裁定 build 内部编排形态；不实现 front 切换；不改登记/审计面（`pair`/`ledger`/`.role.lock`）。
- `lib/build-adapter.ts` 已登记进 `tests/config-guards.test.ts` 的新增文件闸门 `EXPECTED.lib`（治理面审稿：`.rddf/reviews/build-side-orchestration-adapter-governance-review.md`；oracle PASS-WITH-NOTES → critic APPROVE）。
- ⚠ 2026-12-28（D9 场景验收层级规则）：未接线纯函数 `mapStopControlResult()` / `mapRoleClassFailure()` **已删除**（`lib`/`plugins` 零调用）；控制结果映射与 `role_class` 失败分流的证据改由**真实工具入口**给出（见上表落点）。
- 回滚：Task 1–5（Phase A）新增/修改面由 `.rddf/rollback/build-side-orchestration.json` 覆盖（现 **189 edits / 10 delete** + retire，含 `plugins/delegate.ts` import 块回退锚点与排空门）；registry `build-side-orchestration` 已 `active`（最新隔离副本 drill PASS，基线 `4564aaf`，`last_drill.content_hash=73fd5bdba57bfa3f9d355b54e3783f94e3359fd852dbba71756b02016ef9f624`）。⚠ Phase B（同步 `delegate` 切 D2 信封）落地后须再追加其锚点并同批重跑 drill。
