# front-engineering-pipeline-handoff-revision-2 Implementation Plan

> **For agentic workers:** Implement task-by-task, TDD 5-step, checkboxes track progress.

**Goal:** 在 `scripts/pipeline-handoff-check.ts` 上落 D6–D9 判据（可消费排除项 / fail-closed / result_sha256 三方比对 / 汇报面），并同步治理面文档（architect 批）。

**Architecture:** 自包含 checker 脚本扩展 + 单测；不改 delegate 工具面/槽位；治理面（`prompts/build.md`、目标 ADR 镜像注）由 architect 写。

**Tech Stack:** TypeScript (bun test) / markdown。

---

## File Structure

### Production Code
| File | Responsibility |
|---|---|
| `scripts/pipeline-handoff-check.ts` | D6–D8 判据（可消费排除项 / §4 精确解析 / fail-closed / result_sha256 三方比对） |
| `tests/pipeline-handoff-check.test.ts` | 对应正负 fixture |

### Governance（治理面：architect 写 / 审稿链）
| File | Responsibility |
|---|---|
| `prompts/build.md` | HANDOFF 绝对禁令的管线例外 |
| `docs/adr/ADR-backend-handoff-role-class.md` | 管线局部修订镜像注 |
| `.rddf/rollback/registry.json` | 两篇新 ADR 登记（基线前置） |

---

### Task 1: D6 可消费排除项（HANDOFF / blocked_reason / out_of_scope_files）

**Files:**
- Modify: `scripts/pipeline-handoff-check.ts`
- Test: `tests/pipeline-handoff-check.test.ts`

- [ ] **Step 1: Write the failing test**：fixtures `succeeded + last_assistant_text 首行 HANDOFF:`、`blocked_reason 非空`、`out_of_scope_files 非空` ⇒ 期望 `upstream_not_consumable` blocking。
- [ ] **Step 2: Run test to verify it fails**：`bun test tests/pipeline-handoff-check.test.ts -t "HANDOFF"`
- [ ] **Step 3: Write minimal implementation**：`parseLedger` 保留/读取 `last_assistant_text`/`blocked_reason`/`out_of_scope_files`；可消费门加排除项（单向排除，不判 kind/凭据/路由）。
- [ ] **Step 4: Run test to verify it passes**。
- [ ] **Step 5: Commit**（验证门绿后）。

### Task 2: D6 §4 验收精确解析 + 结构封闭集

**Files:**
- Modify: `scripts/pipeline-handoff-check.ts`
- Test: `tests/pipeline-handoff-check.test.ts`

- [ ] **Step 1: Write the failing test**：空 §4 / 畸形行 / 任一 `FAIL` ⇒ blocking；证据含 `FAIL` 且状态 `PASS` 为正例（不子串误杀）。
- [ ] **Step 2: Run test to verify it fails**。
- [ ] **Step 3: Write minimal implementation**：`- <非空判据> :: PASS|FAIL :: <非空证据>` 精确解析（状态只认第二段）；结构封闭集逐项（RESULT/run_id/node_id/manifest decision_ids/result_path/result_sha256/§4）。
- [ ] **Step 4: Run test to verify it passes**。

### Task 3: D7 fail-closed（result_path + 时间戳）

**Files:**
- Modify: `scripts/pipeline-handoff-check.ts`
- Test: `tests/pipeline-handoff-check.test.ts`

- [ ] **Step 1: Write the failing test**：`manifest.result_path` 缺失/空/非字符串/逃逸/同 trial 他节点/symlink 逃逸；`completed_at`/`dispatched_at`/`recorded_at`/无 ledger `started_at` 缺失/空/错类型/非法日历 ⇒ `timestamp_invalid` blocking。
- [ ] **Step 2: Run test to verify it fails**。
- [ ] **Step 3: Write minimal implementation**：realpath 归一 + RFC3339 子集日历校验（不只 `Date.parse`）；不得落 `ledger_order_unavailable` info 放行。
- [ ] **Step 4: Run test to verify it passes**。

### Task 4: D8 result_sha256 三方比对

**Files:**
- Modify: `scripts/pipeline-handoff-check.ts`
- Test: `tests/pipeline-handoff-check.test.ts`

- [ ] **Step 1: Write the failing test**：manifest 缺/畸形 `result_sha256`；`input_refs` 第 4 段（空/5 段/非法 hex/旧 3 段）；h1→h2 消费；仅排版变化；多上游 token 重复/多余/词边界；无 `--ledger` 第三项不误报。
- [ ] **Step 2: Run test to verify it fails**。
- [ ] **Step 3: Write minimal implementation**：字节级 sha256（不归一化）；`input_refs` 第 4 段；`goal` `result_sha256=<64hex>` token；`manifest_result_sha_mismatch` / `input_content_stale` / `goal_digest_mismatch` / `goal_digest_malformed`。
- [ ] **Step 4: Run test to verify it passes**。

### Task 5: 回归 + 文档/治理面同步（治理面由 architect 批）

**Files:**
- Modify: `prompts/build.md`（治理面）、`docs/adr/ADR-backend-handoff-role-class.md`（镜像注）、`.rddf/rollback/registry.json`、相关 rollback manifests、`tests/pipeline-handoff-check.test.ts`

- [ ] **Step 1**：治理面改动交 architect（oracle→critic 审稿留档）+ 目标 ADR 镜像注；`.rddf/rollback/registry.json` 补两篇新 ADR。
- [ ] **Step 2**：回归 `bun test tests/` + `bash scripts/check-upstream-anchors.sh`。
- [ ] **Step 3**：负向回归（不重开 multi-backend；历史产物不重判）。
