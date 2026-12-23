# front-user-interface-boundary — Design（落点 / 范围 / 另案）

> 依据：`docs/adr/ADR-front-user-interface-boundary.md`（Accepted 2026-12-23）。
> 本 change 只落**目标态契约 + 可判守卫**；**过渡期不切 front、不删旧路径、不改旧 ADR 正文**（见 ADR 过渡期声明）。

## D6 影响矩阵落点（逐条）

| ADR / 资产 | 本批落点 |
|---|---|
| `ADR-front-engineering-pipeline-handoff`（含 D6–D9） | 另案：build 侧编排 ADR 承接后 front 退守门；本批不改 |
| `ADR-front-pipeline-orchestration` | 另案：下沉/取代（build 侧编排 ADR） |
| `ADR-front-multi-backend` | 另案：修订 front 消费面（单槽/worktree → build adapter） |
| `ADR-backend-handoff-role-class` | 另案：role_class 入 build 内部 |
| `ADR-front-stop-confirmation` / `-cancel-release` / `-stop-ownership` | 另案：build 专有语义下沉；front 消费面经 D3 通用协议 |
| `.rddf/state/adr-front-agent-redesign.md` | 另案：实现批按 ADR 重述替代受影响条款 |
| `ADR-front-knowledge-capability` | 另案：D4 白名单部分取代（+plan / librarian 保留） |
| `ADR-front-delegated-decision-authority` | 另案：去 build 耦合（task_handle/用户级决策摘要） |
| `ADR-delegate-delivery-evidence` / `ADR-delegate-committed-change-evidence` | 另案：front 消费面映射 provenance/verification |
| `ADR-host-control-state-evidence-isolation` | 另案：判定对象随插件职责迁移 → 修订（登记/审计面仍在 front 侧插件时按其原判据照旧） |
| `ADR-plan-delegate-engineering-session` / `plan-multi-session-collaboration` / `plan-synthesis-offload` | 本批：`prompts/front.md` §八 写 front→plan 边界（brief 禁 `plan_ref` / 不得授权派发 build）；**结构性强制另案** |
| `ADR-canonical-root-normalization` / `ADR-build-concurrency-budget` / `ADR-commit-verification-gate` | 另案：front 不再消费其内部判据 |
| front 侧资产 | 本批：`prompts/front.md` §八 + `tests/config-guards.test.ts`（治理面）；`docs/front-user-interface-contract.md` / `lib/front-contract.ts` / `scripts/front-contract-check.ts` / `tests/front-*` / `tests/fixtures/front-boundary-allowlist.json` |

## 本批实现（Task 1–5）

- **Task 1**：`docs/front-user-interface-contract.md`（唯一权威命名处）+ `lib/front-contract.ts`（`validateEnvelope`、枚举冲突、RFC3339+日历、`host_observed` 写权、`needs_user_decision` 字段）。
- **Task 2**：通用任务控制协议（submit accepted/rejected、状态/控制枚举、`task_handle` 不透明、`LEGACY_OUTCOME_MAPPING`）+ `isStaleObservation` / `validateDecisionReply`。
- **Task 3**：`scripts/front-contract-check.ts` 依赖面棘轮（快照只减不增 + import 边界）+ `tests/front-boundary-guard.test.ts` 双后端 behavior（build double + 非 build mock）。
- **Task 4**：`prompts/front.md` §八（目标态+过渡期；避开依赖棘轮的 build 内部 token 字面量）+ `tests/config-guards.test.ts` AC-B1..B4 + EXPECTED 新增文件清单（`docs/front-user-interface-contract.md`、`lib/front-contract.ts`）。
  - **延后**：受限 planning profile 的**启用**（允许 front delegate plan / `DelegateKind` 扩展 / plan 写权限 / 禁止 delegate build 的结构强制）→ 另案小批（metis 建议）。
  - **过渡期结构性拒绝（已测）**：白名单不含 `plan` ⇒ 任何 `agent=plan` brief（含自然语言「顺便派 build」）被结构性拒绝（`tests/front-boundary-guard.test.ts` C 组）。
- **Task 5**：本 design.md 落点；rollback `registry` 条目 `exempt(not-implemented)` → `proving` + `manifest_ref` + watch 换成存在的路径；新建 `.rddf/rollback/front-user-interface-boundary.json` 清单。

## 不做 / 另案（D8）

- 另案：plan 白名单结构强制（`kindOfAgent` / `ALLOWED_AGENTS` 等牵连）；build 侧编排 ADR / build adapter / 切 front / 旧 ADR 正文修订 / ledger·pair schema 变更 / 其它 adapter / 工作流引擎·DAG·持久 run 状态机。
- 不裁定 build 内部编排形态（build↔build vs 角色 subagent）。

## 过渡期

build 侧编排 ADR 签批 **且** adapter 功能对等 + 双协议 contract test 通过前，front 仍按旧 Accepted ADR 行为；本批不授权移除/绕过旧路径。
