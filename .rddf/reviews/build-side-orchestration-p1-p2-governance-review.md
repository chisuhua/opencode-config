# 审稿记录：`lib/**` 机制面实现（D12 前置1 Phase A + 前置2）治理面审查

- 对象：`lib/build-adapter.ts`、`lib/delegate-async.ts`（commit `20a11d3` + `26df158`）、`.gitignore`、测试（`tests/build-orchestration-{input-compile,adapter-api,task-handle-persistence}.test.ts`、`tests/README.md`）、`openspec/changes/task-handle-mapping-persistence/{proposal,design,tasks}.md`
- 日期：2026-12-24｜审查者：oracle（治理面）→ critic（build 档）
- 真源：`ADR-build-side-orchestration` D12 / V20–V25；`ADR-host-control-state-evidence-isolation`；`docs/front-user-interface-contract.md`

## 1. oracle（治理面）— 第 1 轮：**BLOCK**
- 阻断：① `buildEnvelopeFromLegacyOutcome` 对 `unknown`/来源不明 `interrupted` 误映射 `terminal=true`（违反 D12 wait 未知 terminal=false / 不得生成终态信封）；② submit 在 claim 后 payload 缺 `session_id` 仍走 `cleanupRejected()+rejected`；③ 持久化/清理失败静默（update/rmRecordFile 返回值被忽略，无诊断）；④ 中风险：缺失 frontSessionId 时映射匿名共享域；⑤ 中风险：`__adapterSubmit` 普通可伪造属性。
- 处置：D2 terminal 三态兜底（unknown/interrupted-unknown ⇒ false）+ 测试；`classifySubmitOutcome` 统一分流（已 claim 未明确拒 ⇒ accepted/accepted_unknown）+ 测试；`getTaskHandlePersistenceDiagnostics` + `persistenceDegraded` + `rmRecordFile` 重试+诊断 + over_capacity 诊断；frontSessionId 缺失 fail-closed（submit/control rejected、query unknown/空名册）+ 测试；hook 改模块私有 Symbol + 严格 `ok===true`。

## 2. oracle（治理面）— 第 2 轮（窄复审）：**PASS-WITH-NOTES**
- 5 项主安全语义闭合；残留 `!cur` 更新失败无诊断（tombstone 查询忽略返回值）。
- 处置：`updatePersistedTask` `!cur` 分支记 `update_record_failed`；新增 `__taskHandleStoreForTest` seam + 测试。

## 3. critic（build 档）— 第 1 轮：**APPROVE_WITH_CONDITIONS** / `mergeable: yes` / `scope_exceeded: false`
- 0 BLOCKER。SHOULD_FIX（已顺带处置）：`userFacingReason` 收敛用户级固定码（不泄漏路径/旧代码）；query 单 handle 内存兜底死分支合并；suspend 观测 tombstone 补持久 terminal latch；诊断 `degraded` 区分 `over_capacity_active`（仅写/锁/清理失败触发）；NIT：删除 dispatch 侧 `onClaimed` 死 seam；`.gitignore` 锁目录断言补测试。
- 已知局限（已登记未宣称闭合）：幂等记录仅内存；跨 host unknown；正常完成/`vanished` 终态写入依赖 Phase B；`.rddf/state/` W 级 ③ 残余。

## 4. 验证（执行方报告）
- `bun test tests/build-orchestration-adapter-api.test.ts tests/build-orchestration-task-handle-persistence.test.ts tests/build-orchestration-input-compile.test.ts` → 36 pass（修复前）；修复后含 `tests/build-adapter.test.ts` → 51 pass / 0 fail（原始输出未留档）。
- 全量 `bun test tests/`：执行方报告通过；`26df158` 在 commit-gate 账本为 `unobserved-commit`（未据此判必然绕过，按 ADR-commit-verification-gate 假阳性面）。
