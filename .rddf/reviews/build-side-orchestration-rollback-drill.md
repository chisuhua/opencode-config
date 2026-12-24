# build-side-orchestration 回滚演练（Task 4）

- **mechanism**：`build-side-orchestration`
- **ADR**：`docs/adr/ADR-build-side-orchestration.md`（Accepted 2026-12-24）
- **change**：`openspec/changes/build-side-orchestration-adr/`
- **manifest**：`.rddf/rollback/build-side-orchestration.json`
- **日期**：2026-12-24

## 回滚顺序（strangler，ADR D4 / D10 / V12）

1. **停止新提交**（front 不再派发新任务）。
2. **排空 / 确认无活跃写入者且无未闭合控制面证据**：对每个 canonical `workRoot` 确认槽位无活跃写入者（`pair.json` 单写者面确认）；活跃写入者未排空时**不得**继续回滚（否则同树双写者）。
3. **按 manifest 回滚**（**2026-12-24 D12 前置1/2 锚点追加后的当前清单**）：`delete` ×8（`lib/build-adapter.ts` / `tests/build-adapter.test.ts` / `tests/build-adapter-admission.test.ts` / `tests/build-side-orchestration-contract.test.ts` / `tests/build-orchestration-input-compile.test.ts` / `tests/build-orchestration-adapter-api.test.ts` / `tests/build-orchestration-task-handle-persistence.test.ts` / 本清单自身）+ `edits` ×26（撤 `tests/config-guards.test.ts` 的 `EXPECTED.lib` 登记；撤 `lib/delegate-async.ts` 的 `admitBuildTask` 门面与 D12 前置1/2 新增段（导入 / hook / Symbol / adapter API）；撤 `.gitignore` 的 task-handles 段；撤 `tests/README.md` 新行）+ `retire: ["build-side-orchestration"]`（registry 结构化退役）。
4. **恢复旧 front 协议呈现**：过渡期旧 front 路径未被移除 ⇒ 回滚无损。

顺序的可机判证据（Task 3 已落）：`tests/build-side-orchestration-contract.test.ts` 的「活跃写入者未排空 => 回滚/新准入仍被拒；释放（排空）后放行」用例 —— 未排空时新准入被拒（`claimSlot` 同一原子准入点），授权释放（排空）后才放行。

## 演练（隔离 clone，基于 commit `024c8d262b6591a6f48bba8236864bc3764dbb0d`）

```bash
bun scripts/rollback-drill.ts .rddf/rollback/build-side-orchestration.json
```

- 退出码 `0`
- 输出：`PASS: build-side-orchestration 回滚后验证全绿（bun test tests/）`
- 验证命令：`bun test tests/`（隔离副本；回滚后全绿）
- `last_drill.content_hash` = `317141abd10ec93697dd487859ebb188c68a08852d22f572fc1d587cc83f5990`

### 首次尝试的失败归因（据实记录）

旧会话遗留卡点是 `clone 失败`（exit 2，隔离副本创建失败，**与清单内容无关** —— 环境面）；本会话首跑即越过该步，但**全量验证红**。据实记录与归因：

- drill 脚本首跑：clone 成功 → `bun test tests/` **红 5 例**（exit 1）。
- 为归因，另做两次**手工隔离副本**全量（复刻 drill 的 clone + seed + apply 步骤）：回滚后副本 **红 2 例**；同 HEAD **纯净副本（基线对照，不施加任何回滚编辑）绿 0 例**。
- 红的两例：`tests/arch-docs-scope.test.ts`（shell 守卫，单跑 10.7s）与 `tests/commit-gate-doctor.test.ts`（「活体：运行中宿主的 commit-gate 插件处于 active」）；**二者在同一副本内单跑均绿**（1 pass / 0 fail）⇒ 负载/时序敏感（与既有观察一致：`commit-gate` 全量测试偶发假红，重试通过）。
- 回滚后副本全量复跑 → **绿**（2040 pass / 55 skip / 0 fail，exit 0）。
- 正式 drill 脚本复跑 → `PASS`（exit 0）。

⇒ 判定：**非回滚编辑引入的确定性失败**；基线对照（纯净 clone 全量 2118 pass / 58 skip / 0 fail）与回滚后全量两次均无失败。

## 当前态

- registry：`build-side-orchestration` = **`active`**（`manifest_ref: build-side-orchestration`；2026-12-24 清单实质改动后按 ADR D5 退 `proving`，隔离副本 drill PASS 后回填 `last_drill` 并转 `active`）。
- 留待 Task 5（front 切换批，治理面需 architect + oracle→critic）：落地后须把新 edit 锚点追加进本清单并同批重跑 drill（清单内容实质改动 ⇒ 须再撤 `last_drill` 退 `proving`）。
