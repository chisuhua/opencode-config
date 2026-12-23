# front-user-interface-boundary Implementation Plan

> **For agentic workers:** Implement task-by-task, TDD 5-step, checkboxes track progress.

**Goal:** 按 `ADR-front-user-interface-boundary`（Accepted）落原则级目标态契约 + 可判守卫：两个协议面（用户级结果信封 + 通用任务控制）、front 依赖面棘轮、受限 plan profile、迁移/回滚/治理面登记。**过渡期不切 front、不删旧路径、不改旧 ADR 正文**。

**Architecture:** 先落规格 + 校验器/守卫（本批可机判部分）；协议网关无状态 validate+透传；双后端用 build-side test double + 非 build mock 跑 behavior test。治理面文件（prompts/opencode.jsonc/tests/config-guards）由 architect 写或授权。

**Tech Stack:** TypeScript (bun test) + markdown 规格/文档；不改 ledger/pair schema。

---

## File Structure

| File | Responsibility |
|---|---|
| `.rddf/plans/../docs/front-user-interface-contract.md`（规格文档，唯一权威命名处） | 信封 schema（`schema_version`）+ 通用任务控制协议字段命名 |
| `lib/front-contract.ts`（新） | 信封/控制结果校验器（fail-closed 表、未知字段忽略、枚举冲突） |
| `scripts/front-contract-check.ts`（新） | front 依赖面棘轮检查（允许清单快照 + 闭集词表 + import 边界） |
| `tests/front-contract.test.ts`（新） | 校验器/协议/双后端 behavior test（mock + test double） |
| `tests/front-boundary-guard.test.ts`（新） | 依赖面棘轮/守卫断言 |
| 治理面（architect）：`prompts/front.md`、`opencode.jsonc`、`tests/config-guards.test.ts` | 能力投影、工具表、守卫断言（同批） |

**不做**：build adapter 实现、切 front、改旧 ADR 正文、改 ledger/pair schema、裁定 build 编排、其它 adapter。

---

### Task 1: 规格文档 + 用户级结果信封 schema/validator

**Files:**
- Create: `docs/front-user-interface-contract.md`（唯一权威命名处）
- Create: `lib/front-contract.ts`
- Test: `tests/front-contract.test.ts`

- [x] **Step 1: Write the failing test**：`schema_version` 必备；必填字段（user_outcome/terminal/summary/verification/provenance/observed_at/decisions/open_questions/risks/needs_user_decision）；缺字段/枚举冲突（terminal×user_outcome、verification×user_outcome）⇒ fail-closed；未知字段忽略（含携带 `"authorized": true` 不参与逻辑）；observed_at/as_of 缺失/非法 ⇒ 失效呈现；`host_observed` 仅 host/插件可写。
- [x] **Step 2: Run test to verify it fails**：`bun test tests/front-contract.test.ts -t "envelope"`
- [x] **Step 3: Write minimal implementation**：`lib/front-contract.ts` 校验器 + `docs/front-user-interface-contract.md` 命名权威。
- [x] **Step 4: Run test to verify it passes**。

### Task 2: 通用任务控制协议 + 既有映射

**Files:**
- Modify: `lib/front-contract.ts`
- Test: `tests/front-contract.test.ts`

- [x] **Step 1: Write the failing test**：submit 返回 accepted（带 opaque handle）/ rejected（容量不可受理、无 handle、不排队）；状态枚举；控制结果枚举；终态后重复控制幂等；伪造/未知 handle ⇒ unknown/rejected 不崩溃；既有映射表（succeeded∧verified→completed/verified；unverified/no_work_evidence→partial/unverified+措辞义务；unknown→verification=unknown；failed→failed；busy→submit rejected）。
- [x] **Step 2: Run test to verify it fails**。
- [x] **Step 3: Write minimal implementation**：控制协议校验（无状态；不建队列/调度器/版本协商框架；`schema_version` 仅常量+未知版本 fail-closed）。
- [x] **Step 4: Run test to verify it passes**。

### Task 3: front 依赖面棘轮 + 双后端 behavior test

**Files:**
- Create: `scripts/front-contract-check.ts`
- Create: `tests/front-boundary-guard.test.ts`
- Test: `tests/front-contract.test.ts`

- [x] **Step 1: Write the failing test**：允许清单快照 + 只减不增（不得新增 build 内部协议依赖）；闭集词表 + import 边界；双后端 behavior test（build-side test double + 非 build mock）覆盖 unsupported suspend / partial cancel / 状态陈旧 / unverified 完成 / 授权答复过期 / 恶意扩展字段（含指令注入）；front 仅按协议字段分支、不按 backend 名/kind/旧 reason 字符串特判。
- [x] **Step 2: Run test to verify it fails**。
- [x] **Step 3: Write minimal implementation**：棘轮检查脚本 + mock/double 测试 harness。
- [x] **Step 4: Run test to verify it passes**。

### Task 4: 受限 plan profile 边界 + 治理面同步（architect）

**Files:**
- Modify: `prompts/front.md`（治理面）、`opencode.jsonc`（治理面）、`tests/config-guards.test.ts`（治理面）
- Test: `tests/front-boundary-guard.test.ts`

- [x] **Step 1**：与 architect 对齐 `front→plan` 委托边界（brief 不得含 `plan_ref`/派发 build 授权；受限 planning profile 的 agent/kind/权限面；`kindOfAgent` 隐患处理；建议 plan 白名单独立小批并登记牵连）。
- [x] **Step 2**：`prompts/front.md` 写入用户级契约条款/能力投影（architect 批 + oracle→critic 留档）。
- [ ] **Step 3**：负向测试（自然语言 brief「顺便派 build」被结构性拒绝）。（**另案**：受限 planning profile 结构强制 → metis 建议独立小批；见 design.md）
- [x] **Step 4**: 回归 `bun test tests/`。

### Task 5: 影响矩阵落点 / 回滚 registry / 清单锚点 / 回归

**Files:**
- Modify: `.rddf/rollback/registry.json`、相关 rollback manifest 锚点、`docs/front-user-interface-contract.md`（D6 落点）

- [x] **Step 1**：registry 补录 `ADR-front-user-interface-boundary`（`declared`/合法豁免，消除 M1 红）；本批落机制代码则建 manifest + drill PASS 回填。
- [x] **Step 2**：D6 影响矩阵落点唯一载体（本 change design.md 引用 ADR D6 逐条落点）+ D8 未决/另案/不做登记。
- [x] **Step 3**：回归 `bun test tests/` + `bash scripts/check-upstream-anchors.sh`。
