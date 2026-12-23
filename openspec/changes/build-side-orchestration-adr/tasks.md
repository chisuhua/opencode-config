## Tasks

- [ ] ### Task 1: build adapter 核心（内部态→D3 状态映射 / task generation + terminal latch / D2 交付证据→信封映射）
- [ ] ### Task 2: D5 八项安全不变量 + 唯一原子准入点（过渡期 `pair`/`.role.lock` 单写者 API，不并列第二套锁）
- [ ] ### Task 3: 双协议 contract test 基线（`docs/front-user-interface-contract.md` schema_version=2 + 既有 `tests/front-contract.test.ts` / `tests/front-boundary-guard.test.ts`）+ build 特定用例
- [ ] ### Task 4: strangler 顺序 + 回滚演练 + rollback registry/manifest（新机制落地同批）
- [ ] ### Task 5: front 切换批（治理面 `prompts/front.md` §八 / `opencode.jsonc` / `tests/config-guards.test.ts` → architect + oracle→critic；须 ADR 签批 + 功能对等 + contract test 三者同时满足）
