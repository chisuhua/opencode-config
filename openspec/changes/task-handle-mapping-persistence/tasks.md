## Tasks

- [ ] ### Task 1: 纯核扩展（`TaskGenerationTracker.hydrate/remove/clear`）
  - [x] `hydrate` 校验 + generation 作用域 `(handle, dispatchId)` + `remove`/`clear`（测试）
- [ ] ### Task 2: 持久 store + 候选根解析 + submit durability hook
  - [x] `<stateRoot>/.rddf/state/task-handles/<handle>.json`（v1 schema / 原子写 / 目录锁 / 单调合并 / prune / CAP / TTL）
  - [x] dispatch hook：persist 在 claimSlot/prompt 之前；claim 失败分流（明确拒 ⇒ 清理+rejected；未知 ⇒ 保留+accepted+handle）
  - [x] queryBuildTasks async（盘真源 + 候选根遍历）；controlBuildTask 盘真源 + terminal latch 持久
- [ ] ### Task 3: `.gitignore` / tests / 同批义务
  - [x] `.gitignore` `.rddf/state/task-handles/` + `git check-ignore` 正例；`tests/build-orchestration-task-handle-persistence.test.ts`（8 例）
  - [ ] `docs/architecture/host-write-inventory.md` W12（architect）；`docs/CHANGELOG.md`（治理面，architect/审稿）；rollback manifest/registry 更新 + drill（待提交后）
  - [ ] `lib/**` 治理面 oracle→critic 审查（Phase A + 前置2）
