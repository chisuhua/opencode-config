# 债指针 — `build-side-orchestration`（unmanifested）

**机制**：build 侧编排承接（`docs/adr/ADR-build-side-orchestration.md`，Accepted 2026-12-24 用户签批）。
**定性依据**：机制**已在跑**（`lib/build-adapter.ts` + `tests/build-adapter.test.ts` + `tests/build-adapter-admission.test.ts` + `lib/delegate-async.ts::admitBuildTask`）⇒ 不属 `declared`；但完整机制（Task 3 双协议 contract test 全套 / Task 4 strangler 回滚演练 / Task 5 front 切换批）**未落地**、回滚清单未写未演练 ⇒ 不转 `proving` / `active`。

**本债要还什么（清单的覆盖面，按 ADR-build-side-orchestration D10 影响矩阵逐条）**
- `delete`：`lib/build-adapter.ts`、`tests/build-adapter.test.ts`、`tests/build-adapter-admission.test.ts`、`tests/build-side-orchestration-contract.test.ts`（Task 1/2/3 新文件）；Task 4/5 落地后追加其新文件。
- `edits`：
  - `tests/config-guards.test.ts` 的 `EXPECTED.lib` 条目 `"build-adapter.ts"`（+ 两行注释）—— 治理面审稿 `.rddf/reviews/build-side-orchestration-adapter-governance-review.md`（oracle PASS-WITH-NOTES → critic APPROVE）。
  - `lib/delegate-async.ts` 的 `admitBuildTask` 导出块（Task 2 首片 API 门面）。
  - `docs/front-user-interface-contract.md`（schema_version=2 / token v1 / scope key）已由 `front-contract-details` 的组清单（`front-user-interface-boundary`）覆盖；本清单不重复 claim。
  - Task 3–5 落地后：`prompts/front.md` §八、`opencode.jsonc` 能力投影与守卫、`tests/config-guards.test.ts` 相关块、旧 ADR 消费面修订（按 D10 矩阵）。
- **可保留项**：`lib/build-adapter.ts` 的 `issueTaskHandle`/`TaskGenerationTracker`/`mapInternalStateToD3`/`mapInterrupted`/`mapLegacyOutcome`/`mapStopControlResult`/`mapRoleClassFailure`/`mapReleaseAuthToControl` 与既有单写者 API 的复用无副作用；回滚时整文件删除即可。
- **无需清理运行时状态**：纯核无写盘（Task 2 复用既有 pair/.role.lock 单写者面，不新建持久文件）。

**清单写好后的流转**：写清单（含上述 delete/edit 锚点）→ `state: proving` + `manifest_ref` → 隔离副本 drill → PASS 后回填 `last_drill` → `active`（判据 = `ADR-rollback-manifest-enforcement` D5；M1 第二子句要求 `active`/`proving` 的 `manifest_ref` 集合 == `ROLLBACK_DIR` 下的清单集合，**同批**满足）。

**遗留债务（本批不做，交后续）**：
- `docs/CHANGELOG.md` 无本批记录（治理面文件，编辑需 oracle→critic；非本批范围）。
- `tests/README.md` 未列 `build-adapter.test.ts` / `build-adapter-admission.test.ts`（文档性，可选）。
- `ADR-front-contract-details` 已实现（提交 `010deef`）但未走 openspec change 立项（关联 change 仍写 `backlog: front-user-interface-boundary`）；实施已落地 → 后续若需 AC 追溯可补立项回填。
