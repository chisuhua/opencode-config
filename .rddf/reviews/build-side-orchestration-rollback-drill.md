# build-side-orchestration 回滚演练（Task 4）

- **mechanism**：`build-side-orchestration`
- **ADR**：`docs/adr/ADR-build-side-orchestration.md`（Accepted 2026-12-24）
- **change**：`openspec/changes/build-side-orchestration-adr/`
- **manifest**：`.rddf/rollback/build-side-orchestration.json`
- **日期**：2026-12-24

## 回滚顺序（strangler，ADR D4 / D10 / V12）

1. **停止新提交**（front 不再派发新任务）。
2. **排空 / 确认无活跃写入者且无未闭合控制面证据**：对每个 canonical `workRoot` 确认槽位无活跃写入者（`pair.json` 单写者面确认）；活跃写入者未排空时**不得**继续回滚（否则同树双写者）。
3. **按 manifest 回滚**：`delete` ×5（`lib/build-adapter.ts` / `tests/build-adapter.test.ts` / `tests/build-adapter-admission.test.ts` / `tests/build-side-orchestration-contract.test.ts` / 本清单自身）+ `edits` ×2（撤 `tests/config-guards.test.ts` 的 `EXPECTED.lib` `"build-adapter.ts"` 条目与两行注释；撤 `lib/delegate-async.ts` 的 `BuildAdapterAdmissionInput` + `admitBuildTask` 整块）+ `retire: ["build-side-orchestration"]`（registry 结构化退役）。
4. **恢复旧 front 协议呈现**：过渡期旧 front 路径未被移除 ⇒ 回滚无损。

顺序的可机判证据（Task 3 已落）：`tests/build-side-orchestration-contract.test.ts` 的「活跃写入者未排空 => 回滚/新准入仍被拒；释放（排空）后放行」用例 —— 未排空时新准入被拒（`claimSlot` 同一原子准入点），授权释放（排空）后才放行。

## 演练（隔离 clone，基于 commit `81472ff3e04ef66ff948a8606d2b708cc74a684d`）

```bash
bun scripts/rollback-drill.ts .rddf/rollback/build-side-orchestration.json
```

- 退出码 `0`
- 输出：`PASS: build-side-orchestration 回滚后验证全绿（bun test tests/）`
- 验证命令：`bun test tests/`（隔离副本；回滚后全绿）
- `last_drill.content_hash` = `b3bfed68cd8fdf416e8c89dee0a5d32440a253a480127c4dd747f1ddf2c46c3d`

## 当前态

- registry：`build-side-orchestration` 由 `unmanifested` → `active`（`manifest_ref: build-side-orchestration`，债指针 `.rddf/rollback/pending/build-side-orchestration.md` 已删除以满 M7 双向集合约束）。
- 留待 Task 5（front 切换批，治理面需 architect + oracle→critic）：落地后须把新 edit 锚点追加进本清单并同批重跑 drill。
