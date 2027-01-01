## Tasks

- [x] ### Task 1: build adapter 核心（内部态→D3 状态映射 / task generation + terminal latch / D2 交付证据→信封映射）
  - [x] 纯核首片：`lib/build-adapter.ts` + `tests/build-adapter.test.ts`（token v1 签发 / 状态映射 / generation + terminal latch / interrupted 分支 / 交付证据映射 / stop control 映射 / role_class 失败分流；无 I/O 无锁无持久）
- [x] ### Task 2: D5 八项安全不变量 + 唯一原子准入点（过渡期 `pair`/`.role.lock` 单写者 API，不并列第二套锁）
  - [x] 首片：复用既有单写者 API（`claimSlot`/`releaseSlotAuthorized`/`markCancelPending`/`enterStopGuard`/`leaveStopGuard`/`waitStopped`/`snapshotStopBaseline`，不并列第二套锁）；`mapReleaseAuthToControl()`；`tests/build-adapter-admission.test.ts`（唯一准入点 / 停机守卫 / cancel_pending 钉住 / claim_gen 重验 / NotFound / 水位线判据 / 严格模式 / 基线不可读保守）
  - [x] 补片：`lib/delegate-async.ts::admitBuildTask`（单写者准入 API 门面，锁外 `planSlot` → 单次 `claimSlot`）；补 suspend 分支（dispatching 不可 suspend ⇒ slot_state_changed）与 `markCancelPending` 良性写不 bump claim_gen 用例；既有 `tests/delegate-async.test.ts` AC1–AC12 覆盖证据不足整单拒绝/force 保留/NotFound 特例/守卫三入口/stop_raced
- [x] ### Task 3: 双协议 contract test 基线（`docs/front-user-interface-contract.md` schema_version=3（D13.2 升版）+ 既有 `tests/front-contract.test.ts` / `tests/front-boundary-guard.test.ts`）+ build 特定用例
  - [x] 新增 `tests/build-side-orchestration-contract.test.ts`：AC-4 基线（D2 schema_version/as_of/未知字段/枚举冲突/host_observed 写权 + D3 submit/status/control）；AC-5 build 特定（interrupted 三夹具、task generation+terminal latch、新 adapter×旧 dispatch 同树、两 adapter 同树、陈旧回收、活跃写入者未排空回滚、证据不足且 force 不可用）；V07 双后端同构基线由既有 `tests/front-boundary-guard.test.ts` B 组覆盖
- [ ] ### Task 4: strangler 顺序 + 回滚演练 + rollback registry/manifest（新机制落地同批）
  - [x] 顺序 / registry / manifest 已落地（`.rddf/rollback/build-side-orchestration.json`、registry 条目 `proving`）
  - [x] BSO 清单 recut + 隔离演练 PASS（2027-01-01，commit `017617f`）：按 post-FPO/post-FEH 文本补 `edits[135]` 收尾 `}`（消除 `lib/delegate-async.ts:2658` 孤儿 `}`）+ `tests/config-guards.test.ts` 3 条 edits；`bun scripts/rollback-drill.ts .rddf/rollback/build-side-orchestration.json` → **PASS**（回滚后全量绿）⇒ 清单本身可回滚性已闭合。
  - [ ] BSO 真退役仍未执行（AC-7 整体保持未勾）：post-BSO 树需同批 rebase **6 份下游清单 / 17 条 `find`** + **6 份 active 清单 V8 重演练回填 `last_drill`** ⇒ 留作 §3-A1 与 G1 退役同批（自动重锚经验证会产生语义错锚/形态基线违规，已弃用未落真仓）；证据见 `.rddf/reviews/front-pipeline-checker-coverage-rollback.md` §8；`ADR-build-side-orchestration` V12/AC-7
- [ ] ### Task 5: front 切换批（分面两阶段：Phase A 异步 4 工具 D3 分面已切并追认（`f1efb58`）；Phase B 同步 `delegate` 切 D2 信封 + 治理面 `prompts/front.md` §八 / `opencode.jsonc` / `tests/config-guards.test.ts` → architect + oracle→critic；须 ADR 签批 + 功能对等 + contract test + D12 前置 + D13.2 宿主证据提供方同时满足；D12 readiness 未达标）
