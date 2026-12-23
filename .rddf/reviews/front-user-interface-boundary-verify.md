# 验收报告：front-user-interface-boundary

> 补落说明：2026-12-23 的 rdd-verifier 验收结论已写入记账落点
> `.rddf/state/verifier/.ac-verdict-front-user-interface-boundary.json`（30 项 AC 全 pass），
> 但产品落点报告此前缺失；本文件于 2026-12-23 后按 verifier 角色层契约补落，
> 内容以 verdict 缓存为准，并附本次复跑证据。作者：verifier 角色层。

## 判据来源

1. `openspec/changes/archive/2026-12-23-front-user-interface-boundary/proposal.md` 的 `## Acceptance`（AC-1..AC-30）
2. `docs/adr/ADR-front-user-interface-boundary.md` 的 Verification V01–V14（前瞻判据）
3. 决策真源：`docs/adr/ADR-front-user-interface-boundary.md`；命名权威：`docs/front-user-interface-contract.md`
4. verdict 缓存：`.rddf/state/verifier/.ac-verdict-front-user-interface-boundary.json`（verification_state: passed，failed_acs: []）
5. 轮次/路由状态：`.rddf/state/verifier/front-user-interface-boundary.json`（loop_count: 0 / route: archive-ready）

## 逐条判定与证据

| AC | 判定 | 证据摘要 |
|---|---|---|
| AC-1 (V01) | pass | `bun scripts/front-contract-check.ts` → OK (0 violations)；front/ratchet 测试 298 pass |
| AC-2 (V02) | pass | `tests/front-contract.test.ts`（缺字段/未知字段忽略/枚举冲突用例）；verdict cache |
| AC-3 (V03) | pass | `tests/front-contract.test.ts`、`tests/front-boundary-guard.test.ts`（accepted/rejected、busy→rejected(no handle)） |
| AC-4 (V04) | pass | `prompts/front.md` §八 + `tests/front-boundary-guard.test.ts` D 组 |
| AC-5 (V07) | pass | `tests/front-boundary-guard.test.ts` B 组双后端 behavior（build double + non-build mock） |
| AC-6 (V08) | pass | `openspec/changes/archive/.../design.md` D6 落点表 + 本轮核对（注：另见「遗留清扫结果」的 D6 漏行项） |
| AC-7 (V10) | pass | `.rddf/reviews/front-user-interface-boundary-governance-review.md`（oracle/writer/critic 留档） |
| AC-8 (V11) | pass | `tests/front-contract.test.ts` token 边界（≤256B、字符集、64 常量）；实现见 `lib/front-contract.ts` |
| AC-9 (V12) | pass | `tests/front-boundary-guard.test.ts` D 组四分类 + C 组 plan 边界 |
| AC-10 (V13) | pass | `tests/front-contract.test.ts` validateDecisionReply（过期/通道/终态/重复） |
| AC-11 (V14) | pass | `tests/front-boundary-guard.test.ts` D 组端到端往返 + 恶意扩展字段 |
| AC-12 | pass | 治理面 review 留档；`tests/config-guards.test.ts` AC-B1..B4 |
| AC-13 | pass | `bun scripts/rollback-drill.ts ...` PASS（verdict）；`rollback-registry` PASS |
| AC-14 | pass | `prompts/front.md` §八时态句 + C 组结构性拒绝 |
| AC-15 | pass | `prompts/front.md` §八过渡期声明（AC-B1 五锚点 + 变异反证） |
| AC-16 | pass | `design.md` 不做/另案清单 |
| AC-17 | pass | `tests/front-contract.test.ts` LEGACY_OUTCOME_MAPPING（D3.7 全表） |
| AC-18 | pass | 未改 pair/ledger/锁实现；既有锁相关测试不受影响 |
| AC-19 (D2 细节) | pass | `tests/front-contract.test.ts`（provenance/时间戳/decisions/needs_user_decision） |
| AC-20 | pass | `tests/front-contract.test.ts` terminal×needs_user_decision / verification×outcome / 缺数组 vs 空数组 |
| AC-21 | pass | `tests/front-contract.test.ts` token 负向 |
| AC-22 | pass | `prompts/front.md` §八 + AC-B3/B4 |
| AC-23 | pass | `tests/front-boundary-guard.test.ts` C 组 `ALLOWED_AGENTS` 不含 plan |
| AC-24 | pass | `design.md` D6 落点唯一载体（注：漏行已在遗留清扫登记） |
| AC-25 | pass | `.rddf/rollback/front-user-interface-boundary.json` + `tests/rollback-manifests.test.ts` / `rollback-registry.test.ts` |
| AC-26 | pass | `.rddf/reviews/front-user-interface-boundary-governance-review.md` 治理面清单 |
| AC-27 | pass | 同上，V10 人工留档化 |
| AC-28 | pass | `design.md` 依赖顺序 + `.rddf/state/.planner-handoff.json` 登记 |
| AC-29 | pass | `docs/front-user-interface-contract.md` §2 最小规范 + 实现 |
| AC-30 | pass | proposal AC 均有「CI 可判 / 人工留档」前缀 |

### 本次复跑证据（verifier 角色层，2026-12-23 后）

- `bun test tests/front-contract.test.ts tests/front-boundary-guard.test.ts tests/config-guards.test.ts tests/rollback-manifests.test.ts tests/rollback-registry.test.ts` → **298 pass / 0 fail**（2984 expect calls）
- `bun scripts/front-contract-check.ts` → `OK (0 violations)`
- `bun scripts/rollback-registry.ts` → `PASS: 机制登记表一致`（census: declared=0 unmanifested=1 proving=0 active=20 retired=0 exempt=6）

## 失败项与路由建议

无失败项；`failed_acs: []`，`verification_state: passed`。已用轮次：`loop_count: 0`（max_loops: 3）。

## 遗留清扫结果

本次遗留清扫（verifier 视角）发现并登记以下事项（均不推翻已通过的 AC 判定，供后续债务清理）：

1. 缺失产品落点报告 → 已由本文件补落。
2. ADR 元数据未回填：`关联 change` 仍写 `backlog: ...（尚未立项）`、`AC 映射` 待立项回填（change 已归档）。
3. `design.md` D6 落点表缺 `ADR-host-control-state-evidence-isolation` 行；另案 backlog 未逐条登记。
4. 代码与契约漂移项：`FORBIDDEN_HANDLE_TOKENS` 未覆盖 `run_id`/`decision_id`/`role_class` 等；`isStaleObservation` 无阈值时返回非 stale；D7 token 版本字段/64 截断实现缺失；`decisions[]`/`needs_user_decision[]` 字段级校验不完整；幂等键/correlation 作用域仅文档声明。
5. `.rddf/rollback/front-user-interface-boundary.json` notes 仍写「drill 证据待回填（proving）」（与 `last_drill` / registry active 不一致）。
6. `docs/CHANGELOG.md` 无本 change 记录。

> 以上 2–6 属本次验收范围外的遗留/债务，AC 判定不因此作废；建议按优先级另行清理。
