# front-pipeline-orchestration Implementation Plan

> **For agentic workers:** Implement task-by-task, TDD 5-step, checkboxes track progress.

**Goal:** 按 `ADR-front-pipeline-orchestration` 落 front 管线运行时编排：只读 `pipeline_check` 工具（join 预检 + run 审计两判定面）、`supersedes` 代际、run 根/路径安全、只读 run 投影；不改 multi-backend/stop-confirmation/cancel-release。

**Architecture:** 与 delegate 同插件、同门控边界、仅 front 可见的只读工具；CLI 与工具共用 checker core；不新增持久 run 状态机、不扩 `sessions`。

**Tech Stack:** TypeScript (bun test) + `opencode.jsonc` 权限 + markdown prompts。

---

## File Structure

### Production Code
| File | Responsibility |
|---|---|
| `plugins/delegate.ts` | 注册只读 `pipeline_check` 工具（独立 action，顶层 deny + 仅 front allow） |
| `scripts/pipeline-handoff-check.ts`（或共用 core） | join 预检 / run 审计 / `supersedes` 代际 / run 投影 |
| `tests/pipeline-orchestration.test.ts` | 零写/零 prompt/路径逃逸/代际代数/投影契约 |

### Governance / 配置（治理面）
| File | Responsibility |
|---|---|
| `opencode.jsonc` | 权限：`pipeline_check` action 顶层 deny + 仅 front allow（不加共用 action 清单） |
| `prompts/front.md` | 工具表 / capability 机读块投影 |
| `docs/front-delegate-architecture.md` | 架构文档同步 |
| `.gitignore` | 登记 `.rddf/pipeline-runs/` |
| `.rddf/rollback/registry.json` | 新机制 rollback 清单 + 两篇新 ADR 登记 |

---

### Task 1: `supersedes` 代际 + 两判定面（checker core）

**Files:**
- Modify: `scripts/pipeline-handoff-check.ts`
- Test: `tests/pipeline-orchestration.test.ts`

- [ ] **Step 1: Write the failing test**：只有失败 A、无 B ⇒ join 预检必红；成功 A 缺 manifest ⇒ 红；`supersedes` 单父/同 run/禁自指/禁环/禁多链头；旧代际 audit 级不进 gate blocking；升代后旧 B stale 级联。
- [ ] **Step 2: Run test to verify it fails**。
- [ ] **Step 3: Write minimal implementation**：join 预检（拟消费上游集）+ run 审计；当前代际子图 = `supersedes` 链末端及下游；旧代际 audit 投影。
- [ ] **Step 4: Run test to verify it passes**。

### Task 2: 只读 `pipeline_check` 工具 + 权限 + 路径安全

**Files:**
- Modify: `plugins/delegate.ts`、`opencode.jsonc`（治理面）
- Test: `tests/pipeline-orchestration.test.ts`

- [ ] **Step 1: Write the failing test**：工具只读（零写、零 prompt）；ledger 由 `stateRoot` 推导（不接受任意路径）；allowed roots 双路径；`..`/绝对路径/symlink/文件冒充目录被拒；ledger 缺失 fail-closed；不存在 run 根返回未观测且不创建。
- [ ] **Step 2: Run test to verify it fails**。
- [ ] **Step 3: Write minimal implementation**：注册工具（独立 action；顶层 deny + 仅 front allow）；CLI 与工具共用 core；路径 realpath 校验。
- [ ] **Step 4: Run test to verify it passes**。

### Task 3: run 根 + run_id + 只读 run 投影

**Files:**
- Modify: `scripts/pipeline-handoff-check.ts` / 工具输出
- Test: `tests/pipeline-orchestration.test.ts`

- [ ] **Step 1: Write the failing test**：run_id 字符集/根已存在拒绝复用/随机后缀；根 basename 与 RESULT/manifest run_id 一致；run 投影只读派生、无 plan 真源不报 converged=true、换 front 计划未知且停自治。
- [ ] **Step 2: Run test to verify it fails**。
- [ ] **Step 3: Write minimal implementation**；`.gitignore` 登记 `.rddf/pipeline-runs/`。
- [ ] **Step 4: Run test to verify it passes**。

### Task 4: 文档/治理面同步 + 回滚/registry + 回归

**Files:**
- Modify: `prompts/front.md`（capability 投影）、`docs/front-delegate-architecture.md`、`.rddf/rollback/registry.json`、rollback manifests

- [ ] **Step 1**：治理面改动交 architect（oracle→critic 审稿留档）；`opencode.jsonc` 守卫派生比对。
- [ ] **Step 2**：V08 明确「本 change 不实施可选 run_id/node_id 字段」+ 负向 AC（ledger schema 不变、不复用 goal_key）。
- [ ] **Step 3**：回归 `bun test tests/` + `bash scripts/check-upstream-anchors.sh`；未满足依赖前不宣称无人值守。
