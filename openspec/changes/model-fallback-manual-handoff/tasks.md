# Tasks — model-fallback-manual-handoff

> 判据真源：`proposal.md` 的 AC 表（§2.7 M1–M6 映射）。实现时序先于立项；本文件记录已落地的任务与未闭项。

## 实现

- [x] T1 `lib/handoff.ts`：材料 `origin` / `work_root` + `saveManualHandoff` / `discardManualHandoff` / `renderHandoffMarkdown` / `findPendingManualHandoffs` / `findManualHandoffResumedTo` / `hasPendingManualHandoff` / `isHandoffInFlight` / `isRoleFileCorrupt`
- [x] T2 `lib/handoff.ts`：`commitHandoffOwnership` 提取（`runHandoff` 与 `resumeHandoff` 共用）+ `rejectManualPending` / `requireManualPending` 锁内复检
- [x] T3 `lib/handoff.ts`：`resumeHandoff` + `finalizeResume`（墓碑 → 回填 → 删收尾态）
- [x] T4 `lib/role-identity.ts`：`readSessionPartition` 增 `handoffFrom` / `handoffDepth`
- [x] T5 `plugins/model-fallback.ts`：`handoff_save` / `handoff_resume` 工具 + 路径白名单（拒 symlink）+ `isBuildMainSession` 的 `pair.json` fail-closed
- [x] T6 `plugins/model-fallback.ts`：`onEnteredFreeTier` / `performHandoff` 遇 pending manual 让位（不冻结 / 不注入 / 释放收尾态）
- [x] T7 `commands/handoff-save.md` + `commands/handoff-resume.md`
- [x] T8 `opencode.jsonc.opencode-go`：两工具 permission = `ask` + `tests/config-guards.test.ts` 守卫
- [x] T9 测试：`tests/handoff-core.test.ts` / `tests/model-fallback-plugin.test.ts`（保存零副作用 / 接管 / 幂等 / 预检零写 / 让位 / 白名单 / fail-closed / discard 竞态）

## 文档与登记

- [x] T10 `docs/model-fallback-usage.md` §4/§7 + `docs/CHANGELOG.md` v2.116 + `docs/architecture/host-write-inventory.md` W7–W10
- [x] T11 `.rddf/rollback/model-fallback.json` 重锚 + `.rddf/rollback/registry.json` 两条目退 `proving`
- [x] T12 ADR `D15` / `D12②` / V13–V17 + `ADR-role-session-identity` D2 写入口表 + 规格 §2.7 / §4.3 / §4.5
- [ ] T13 隔离副本演练：`bun scripts/rollback-drill.ts .rddf/rollback/model-fallback.json` PASS 后回填 `last_drill` 并把 `model-fallback` / `model-fallback-handoff-tier` 转回 `active`（依赖 commit 后 HEAD 含新 `find` 锚点）
- [ ] T14 全量回归 `bun test tests/` 绿 + `bash scripts/check-upstream-anchors.sh` 绿（例如 `external-commit-observability` 收口后）
