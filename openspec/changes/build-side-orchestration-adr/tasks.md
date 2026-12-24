## Tasks

- [ ] ### Task 1: build adapter 核心（内部态→D3 状态映射 / task generation + terminal latch / D2 交付证据→信封映射）
  - [x] 纯核首片：`lib/build-adapter.ts` + `tests/build-adapter.test.ts`（token v1 签发 / 状态映射 / generation + terminal latch / interrupted 分支 / 交付证据映射 / stop control 映射 / role_class 失败分流；无 I/O 无锁无持久）
- [ ] ### Task 2: D5 八项安全不变量 + 唯一原子准入点（过渡期 `pair`/`.role.lock` 单写者 API，不并列第二套锁）
  - [x] 首片：复用既有单写者 API（`claimSlot`/`releaseSlotAuthorized`/`markCancelPending`/`enterStopGuard`/`leaveStopGuard`/`waitStopped`/`snapshotStopBaseline`，不并列第二套锁）；`mapReleaseAuthToControl()`；`tests/build-adapter-admission.test.ts`（唯一准入点 / 停机守卫 / cancel_pending 钉住 / claim_gen 重验 / NotFound / 水位线判据 / 严格模式 / 基线不可读保守）
- [ ] ### Task 3: 双协议 contract test 基线（`docs/front-user-interface-contract.md` schema_version=2 + 既有 `tests/front-contract.test.ts` / `tests/front-boundary-guard.test.ts`）+ build 特定用例
- [ ] ### Task 4: strangler 顺序 + 回滚演练 + rollback registry/manifest（新机制落地同批）
- [ ] ### Task 5: front 切换批（治理面 `prompts/front.md` §八 / `opencode.jsonc` / `tests/config-guards.test.ts` → architect + oracle→critic；须 ADR 签批 + 功能对等 + contract test 三者同时满足）
