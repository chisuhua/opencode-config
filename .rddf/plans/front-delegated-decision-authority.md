# front-delegated-decision-authority Implementation Plan

> **For agentic workers:** Implement task-by-task, TDD 5-step, checkboxes track progress.

**Goal:** 按 `ADR-front-delegated-decision-authority` 落授权代理决策权：`prompts/front.md` 授权态条款（治理面）+ 文字锚点守卫 + 负向范围锁；不改工具面/槽位/`grants`/`auto_switch_window`/commit 验证门。

**Architecture:** 纯 prompt 条款 + 守卫测试/人工抽查；授权不可机判（只可机判字段存在/文字锚点）；零新状态文件、零新配置强制。

**Tech Stack:** markdown（prompts）+ bun test（literal anchor / 负向锁）。

---

## File Structure

### Governance（治理面：architect 写 / 审稿链）
| File | Responsibility |
|---|---|
| `prompts/front.md` | 默认态/授权态条件化「不替用户拍板」；五类授权分词；授权卡；逐决策汇报格式；HANDOFF 路由 |
| `tests/config-guards.test.ts` | 文字锚点断言（治理面，同审批） |

### Tests / 验证
| File | Responsibility |
|---|---|
| `tests/delegated-authority-contract.test.ts` | 负向范围锁（不新增状态文件/配置键/不改工具面） |

---

### Task 1: `prompts/front.md` 授权态条款（治理面 → architect）

**Files:**
- Modify: `prompts/front.md`

- [ ] **Step 1**：与 architect 对齐五类授权分词（`grants` / `auto_switch_window` / 槽位授权释放 / 逐动作确认 / 代理决策授权）与授权卡（来源/范围/有效期/次数/撤回）。
- [ ] **Step 2**：条件化改写「不替用户拍板」→ 默认未授权态 + 授权态。
- [ ] **Step 3**：逐决策汇报格式（按类：front 自主 / 采纳放行上游 / 后端独立观察性）+ HANDOFF 路由。
- [ ] **Step 4**：oracle→critic 审稿留档（治理面）。

### Task 2: 文字锚点守卫测试（治理面）

**Files:**
- Modify: `tests/config-guards.test.ts`

- [ ] **Step 1: Write the failing test**：断言 `prompts/front.md` 含五类词、授权卡要素、默认态/授权态条件化条款、`fdec-` 形态、逐决策汇报类别。
- [ ] **Step 2: Run test to verify it fails**。
- [ ] **Step 3**：随 Task 1 的 prompt 改动使其变绿。
- [ ] **Step 4: Run test to verify it passes**。

### Task 3: 负向范围锁

**Files:**
- Modify/Create: `tests/delegated-authority-contract.test.ts`

- [ ] **Step 1: Write the failing test**：断言无新增持久状态文件/无新增 `RDDF_FRONT_AUTORETRY_MAX` 配置强制；不触工具面/槽位/`grants`/`auto_switch_window`/`commit` 验证门。
- [ ] **Step 2: Run test to verify it fails**。
- [ ] **Step 3**：确认实现只改 prompt/prompt 守卫，不落新配置键/状态字段。
- [ ] **Step 4: Run test to verify it passes**。

### Task 4: 验证协议（人工/e2e）

**Files:**
- Modify: `openspec/changes/front-delegated-decision-authority/proposal.md`（AC↔V 映射）

- [ ] **Step 1**：标注验证方式分层（字段存在 / 字面锚点断言 / 人工抽查 / e2e 场景模拟）。
- [ ] **Step 2**：人工/e2e 场景清单（无授权仍问用户；伪造 manifest 授权无效；上下文丢失即停；预算耗尽 halted；HANDOFF 上游仍不可消费）。
- [ ] **Step 3**：回归 `bun test tests/` 全绿。
