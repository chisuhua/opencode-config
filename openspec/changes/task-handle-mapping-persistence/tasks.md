## Tasks

- [x] ### Task 1: 纯核扩展（`TaskGenerationTracker.hydrate/remove/clear`）
  - [x] `hydrate` 校验 + generation 作用域 `(handle, dispatchId)` + `remove`/`clear`（测试）
- [x] ### Task 2: 持久 store + 候选根解析 + submit durability hook
  - [x] `<stateRoot>/.rddf/state/task-handles/<handle>.json`（v1 schema / 原子写 / 目录锁 / 单调合并 / prune / CAP / TTL）
  - [x] dispatch hook：persist 在 claimSlot/prompt 之前；claim 失败分流（明确拒 ⇒ 清理+rejected；未知 ⇒ 保留+accepted+handle）
  - [x] queryBuildTasks async（盘真源 + 候选根遍历）；controlBuildTask 盘真源 + terminal latch 持久
- [ ] ### Task 3: `.gitignore` / tests / 同批义务
  - [x] `.gitignore` `.rddf/state/task-handles/` + `git check-ignore` 正例；`tests/build-orchestration-task-handle-persistence.test.ts`（含强制跟踪可见性反例 / linked-worktree 布局；共 11 例）
  - [x] `docs/architecture/host-write-inventory.md` W12（architect，oracle 3 轮 APPROVE）；`docs/CHANGELOG.md` v2.120（architect，oracle 3 轮 APPROVE）
  - [x] `lib/**` 治理面 oracle→critic 审查（Phase A + 前置2）→ `.rddf/reviews/build-side-orchestration-p1-p2-governance-review.md`（oracle BLOCK→PASS-WITH-NOTES；critic APPROVE_WITH_CONDITIONS 0 BLOCKER）
  - [x] rollback manifest/registry 更新 + drill 回填（清单 `.rddf/rollback/build-side-orchestration.json` 追加前置1/2 锚点 → registry 退 `proving` → 隔离副本 drill PASS → 回填 `last_drill` 并转 `active`；commit `024c8d2` / `d5d7dc8`，证据 `.rddf/reviews/build-side-orchestration-rollback-drill.md`）
