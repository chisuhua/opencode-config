# front-pipeline-orchestration Implementation Plan（按 ADR v3 / 用户裁决 B′ 重写）

> **For agentic workers:** Implement task-by-task, TDD 5-step, checkboxes track progress.

**Goal:** 按 `ADR-front-pipeline-orchestration` **v3**（2026-12-29 用户裁决 B′）落**build 内部**管线运行时编排：共享 checker core（join 预检 + run 审计两判定面：TS 模块 + build 侧 CLI）、内部→用户级映射函数、`supersedes` 代际代数、run 根/run_id、只读 run 投影。**不设 front 第 6 工具 `pipeline_check`**；`prompts/front.md` / `opencode.jsonc` / `plugins/delegate.ts`（5 工具）/ `tests/fixtures/front-boundary-allowlist.json` 零 diff。

**Architecture:** 执行通道 = 同步 `delegate` 内核（pipeline D2.4）。**B-1** = checker core + 映射函数 + build 侧 CLI + 单测 + 回滚清单/registry（本批）；**B-2**（另批）= adapter 内 runner 接线与端到端自动派发（先做 D1.5 `slotBusyHolders` 实测硬门）。B-1 测试不得 import / 依赖 B-2 adapter 代码。

**Tech Stack:** TypeScript (bun test) + python 侧既有 `scripts/pipeline-handoff-check.ts`（复用其已导出解析函数时零改或末尾纯追加）。

---

## File Structure

### Production Code（B-1）
| File | Responsibility |
|---|---|
| `lib/pipeline-orchestration-check.ts`（新建） | checker core：join 预检 + run 审计 + `supersedes` 代际 + run 投影；`run_id` 生成器 / 根校验 / `.gitignore` 核验 / `Brief.scope` 构造纯函数；**内部→用户级映射函数**（D3.3 白名单，落 `lib/` 可单测） |
| `scripts/pipeline-orchestration-check.ts` 或 build 侧 CLI 入口 | CLI 契约（子命令 / 入参 / 输出 / exit code 语义），与 TS 调用共用同一 core |
| `scripts/pipeline-handoff-check.ts`（已存在） | 复用导出解析函数（`splitSections`/`parseResult`/`parseManifest`/`parseLedger`/`checkTrial`）零改或末尾纯追加；若须改须进回滚清单 `edits` |
| `tests/pipeline-orchestration.test.ts`（新建） | 零写/零 prompt/路径逃逸/代际代数/映射表逐格/CLI 等价性/注入负向 |

### Governance / 配置（零 diff 面 + 治理面）
| File | Responsibility |
|---|---|
| `prompts/front.md` | **零 diff**（不得改） |
| `opencode.jsonc` | **零 diff**（不新增 permission action） |
| `plugins/delegate.ts` | **零 diff**（仍 5 工具工厂） |
| `tests/fixtures/front-boundary-allowlist.json` | **零 diff**（基线不增） |
| `tests/config-guards.test.ts` | `EXPECTED.lib` 新增文件登记一行（**治理面**：architect 写或授权 + oracle→critic） |
| `.rddf/rollback/registry.json` + `.rddf/rollback/front-pipeline-orchestration.json`（新建） | registry 离开 `exempt`（`proving` → 隔离副本 drill → `active`）+ C 回滚清单 |
| `openspec/changes/front-pipeline-orchestration/.openspec.yaml` | `skip_specs: true`（本仓不用 openspec spec registry） |

---

### Task 1: checker core 骨架 + CLI 契约 + 路径/ledger 安全（AC-03 / AC-04 / AC-05）

**Files:**
- Create: `lib/pipeline-orchestration-check.ts`
- Create: CLI 入口（build 侧）
- Test: `tests/pipeline-orchestration.test.ts`

- [ ] **Step 1: Write the failing test**：ledger 由 canonical 归一的 `stateRoot` 推导（worktree 用例 ledger 在主仓；不接受任意 `--ledger`）；非 git / `git rev-parse` 失败 ⇒ fail-closed；ledger 缺失 / EACCES / 空文件 / JSON 损坏 / 并发半行 ⇒ 投影 `unobserved` + gate 恒 `blocking`；run 根 realpath 不逃逸（`..`/绝对外部路径/symlink/文件冒充目录）；不存在 run 根返回「未观测」且不自动创建；空/退化输入（零节点 run、拟消费上游集为空＝首节点）；allowed roots 双路径（显式根越出 `workRoot` 拒绝）；CLI 契约（子命令 / 入参 / 输出格式 / exit code 语义）。
- [ ] **Step 2: Run test to verify it fails**。
- [ ] **Step 3: Write minimal implementation**：core 两判定面骨架 + canonical `stateRoot` 推导 + 路径安全 + CLI 入口与 TS 共用同一 core（等价性测试）。
- [ ] **Step 4: Run test to verify it passes**。
- [ ] **Step 5: 只读/零 prompt/零写可机判**（目录树前后一致 + 静态守卫禁调用 delegate/dispatch/写 fs）。

### Task 2: run 身份 / 根校验 / scope 构造 / 只读 run 投影（AC-01 / AC-02 / AC-10）

**Files:**
- Modify: `lib/pipeline-orchestration-check.ts`
- Test: `tests/pipeline-orchestration.test.ts`

- [ ] **Step 1: Write the failing test**：`run_id` 字符集 `^[a-z0-9][a-z0-9._-]{0,63}$` / 64 字符边界 / 非法字符 / 根已存在拒绝复用 / 随机后缀 / TOCTOU 冲突判定；`.gitignore` 目标工程核验（worktree 下核验目标 `workRoot` 仓；未命中 ⇒ 拒绝启动或显式降级告知）；版本化根不自动 commit（负向）；run 根 basename / RESULT / manifest `run_id` 三者一致；`Brief.scope` 构造含 `<run-root>/<node_id>/`；run 投影只读派生、不新增持久文件、`sessions` 形状不变、无计划真源不报 `converged=true`、未创建节点报未观测/未知、换 front 后停自治。
- [ ] **Step 2: Run test to verify it fails**。
- [ ] **Step 3: Write minimal implementation**（纯函数：run_id 生成器、root 校验、`.gitignore` 核验、scope 构造、投影）。
- [ ] **Step 4: Run test to verify it passes**。

### Task 3: join 预检 + run 审计（AC-07）

**Files:**
- Modify: `lib/pipeline-orchestration-check.ts`
- Test: `tests/pipeline-orchestration.test.ts`

- [ ] **Step 1: Write the failing test**：上游红灯 ⇒ 下游未派发（「只有失败 A、无 B」必红；「成功 A 缺 manifest」必红；下游未创建也阻断）；join 预检**不得**用「全 run 任一历史 blocking」直接当 join 结果（无关旧红节点不阻断合法上游）；run 审计全量检查下游指针/简报/顺序/图判据。
- [ ] **Step 2: Run test to verify it fails**。
- [ ] **Step 3: Write minimal implementation**（内部接口分级 `current blocking` / `audit` / `unobserved` / `info`）。
- [ ] **Step 4: Run test to verify it passes**。

### Task 4: `supersedes` 代际代数（AC-08，仅 checker 侧）

**Files:**
- Modify: `lib/pipeline-orchestration-check.ts`
- Test: `tests/pipeline-orchestration.test.ts`

- [ ] **Step 1: Write the failing test**：单父 / 同 run / 禁自指 / 禁环（`supersedes` 链自身，独立于 `input_refs` 依赖环）/ 禁同父分叉；每条链末端 tip 唯一、run 可多链头；旧代际仅 `audit` 不进 gate blocking；当前节点 `input_refs` 直接或传递闭包引用已 supersede 节点 ⇒ `stale` ⇒ current blocking（查 `supersedes` 关系表判定；不影响无关分支）；A1→A2→B、分支重试、悬空引用（目标不存在 / 不可读判定定型）、代际环；`supersedes` 不进 `input_refs` 依赖图（负向）；RESULT §1 与 manifest 镜像一致（缺一 / 不一致 ⇒ blocking）。
- [ ] **Step 2: Run test to verify it fails**。
- [ ] **Step 3: Write minimal implementation**。
- [ ] **Step 4: Run test to verify it passes**。

### Task 5: 映射函数 + D3.3 映射表逐格单测 + 注入负向（AC-06 / AC-13 / AC-15）

**Files:**
- Modify: `lib/pipeline-orchestration-check.ts`（映射函数落 `lib/`）
- Test: `tests/pipeline-orchestration.test.ts`

- [ ] **Step 1: Write the failing test**：三载体（D3 `state` / Phase A 同步 `delegate` 旧 `outcome` / D2 `user_outcome` 仅 Phase B）× 四判定类（current blocking 两子情形 / unobserved / audit / info）合法枚举；`audit`/`info` 不变；`unobserved` 恒 blocking；D13.2 前 `verification` 不得写 `verified`；内部 `code` 闭集全覆盖 + 未知 code 兜底（不回显原文）；**真实映射入口字符串值注入负向**（`run_id`/`node_id`/`supersedes`/`pipeline_check` 与 `supersedes_cycle`/`run_id_missing_or_mismatch`，断言不匹配 `INTERNAL_LEAK`）；授权态红仍判 blocking；Phase A 合法载体 = 同步 `delegate` 旧 `outcome`，`open_questions[]` 不实施（负向）；「build 内不设第二套重试预算 / 不做隐式自动重试」断言。
- [ ] **Step 2: Run test to verify it fails**。
- [ ] **Step 3: Write minimal implementation**（白名单枚举 → 固定用户级文案；映射函数导出可单测）。
- [ ] **Step 4: Run test to verify it passes**。

### Task 6: 守卫 / 回归 + 回滚清单 / registry（AC-11 / AC-12 / AC-15 + 元事项）

**Files:**
- Create: `.rddf/rollback/front-pipeline-orchestration.json`
- Modify: `.rddf/rollback/registry.json`
- Modify: `tests/config-guards.test.ts`（治理面：architect 写或授权 + oracle→critic）
- Create: `openspec/changes/front-pipeline-orchestration/.openspec.yaml`
- Test: `tests/pipeline-orchestration.test.ts`

- [ ] **Step 1: 守卫测试**：AC-11 ledger schema 快照 + 无 `goal_key` 复用 grep；AC-12 零权限/工具面回归（五 delegate 权限不变、`plugins/delegate.ts` 仍 5 工具、`prompts/front.md` 与 `docs/front-user-interface-contract.md` 零 diff、`scripts/front-contract-check.ts` 0 violations、`front-boundary-allowlist.json` 基线不增）；AC-15 棘轮 `pipeline_check`/`run_id`/`supersedes` 基线 0 且总棘轮只减不增；front 既有相关测试套件全绿。
- [ ] **Step 2: 回滚面 / registry 同批**：新建 C 回滚清单 + `registry.json` 离开 `exempt`（`proving` → 隔离副本 drill PASS → `active`）；`EXPECTED.lib` 登记行由 architect（治理面）。
- [ ] **Step 3: 全量回归**：`bun test tests/` + `bash scripts/check-upstream-anchors.sh` + `bun scripts/front-contract-check.ts` + `bash tests/verify_record_discipline.sh`。

### Task 7: （B-2，另批，本批不执行）adapter 内 runner 接线（AC-09 / AC-14）

**Files:**
- Modify: build adapter 内 runner（B-2 批设计；**先做 D1.5 `slotBusyHolders` 实测硬门**，不成立回 oracle 另裁）

- [ ] **Step 1: D1.5 硬门实测**：`slotBusyHolders` 对协调实体 `S0` 的判定成立。
- [ ] **Step 2: 接线**：adapter 内 runner 逐节点串行调同步 `delegate` 内核；`task_handle` 基数 = 1；`S0` 不占槽；控制路由到活动子执行体；红灯后停止派发 + 选项甲出口；重派由 front 显式发起（新 `submit` / 新 generation）。
- [ ] **Step 3: 端到端断言**：≥2 节点串行 + 中途红灯/控制查询；`cancel`/`suspend` 作用到活动子执行体（节点执行中/间隙/首节点红灯）。
- [ ] **Step 4: 回归**：不得改零 diff 面（`prompts/front.md` / `opencode.jsonc` / `plugins/delegate.ts` / `front-boundary-allowlist.json`）。
