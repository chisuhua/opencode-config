# model-fallback-handoff-tier 实施计划（TDD 5 步）

> **纪律：先红后绿** —— 每个 Task 的 Step 1 先写出**会失败**的断言并实跑确认红，再写实现。
> 验收判据唯一真源：`openspec/changes/model-fallback-handoff-tier/proposal.md` 的「验收标准」表（AC1–AC18 + 探针门）。
> 设计裁决：`openspec/changes/model-fallback-handoff-tier/design.md`（本 change 自带，见下）；细判据：`.rddf/reviews/model-fallback-handoff-spec.md` §2.2–§2.6。
> **探针门已过**（`.rddf/reviews/handoff-probe.md`：P1 idle 触发 / P2 首条 assistant 可观测 / P4 tool.transform + ctx.vcs 可用；P3 的「拦截」未验 ⇒ 宣称面收窄为「尽力拒答」）。

**Goal:** free 收尾后把剩余工作交给**新会话**（同位置、`agent=build`、付费段下一候选模型、完整继承旧角色与权限），旧会话停工；同一 worktree 至多一个可写会话。

**Architecture:** 三块——① **写门**（`WriteCheckInput` 扩会话身份 + `stateRoot`，墓碑/收尾态读点放 `decideWrite` 最前）② **交接事务**（新 `lib/handoff.ts`：材料 JSON、墓碑 / 收尾态 / marker 三个落点、两阶段提交与补偿、谱系与幂等）③ **宿主接线**（`plugins/model-fallback.ts` 在 free 档切换后走交接流程 + 注册 `handoff_dispatch` 工具）。

**Tech Stack:** TypeScript（`bun` 测试）+ JSON/JSONL 状态文件 + `ctx.session.*`（create/switchModel/prompt/context/get/interrupt）+ `ctx.vcs.status`。

---

## File Structure

### Production Code

| File | Responsibility |
|---|---|
| `lib/role-policy.ts` | `WriteCheckInput` += `sessionID` / `stateRoot`；**墓碑读点**（最前，命中即拒）；**收尾态**（治理面路径在 `edit`/`write` 面拒） |
| `plugins/role-gate.ts` | 写门调用点补传 `sessionID` + `stateRoot`（C19：生产调用点恰两处之一） |
| `plugins/commit-gate.ts` | **commit 路径**调用点补传 `sessionID` + `stateRoot`（C19 的另一处；`git commit` 的实际拦截点） |
| `lib/handoff.ts` | **新增**：handoff 材料（JSON schema + 骨架 + 模型语义段合并）、墓碑 / 收尾态 / marker 三个落点的读写、**两阶段提交 + 补偿**、谱系深度 / 频率 / 尝试次数、交接可行性预检（6 项） |
| `lib/delegate-core.ts` | 新增**分区写入函数**（只写 `current_role` + 交接元数据；读-改-写 + `tmp+rename` + 锁内），或复用 `writeRoleSession` 之外的独立实现（**不得**复用 `writeRoleSession`） |
| `plugins/model-fallback.ts` | free 档切换后：预检 → 注入收尾指令 → `handoff_dispatch` 工具 → idle 兜底（**必须**先判收尾态，探针 §关键观察 1） |
| `model-fallback.json` | 增 `handoff` 段（`enabled` 缺省 **false** / `confirmTimeoutMs` 120000 / `freezeTimeoutMs`） |
| `.gitignore` | 登记四个状态目录 |
| `docs/architecture/host-write-inventory.md` | 登记四行 + 判 W 级 |
| `docs/model-fallback-usage.md` | 交接的用户可见语义（含「确认超时 ⇒ 补偿」） |

### Tests

| File | Responsibility |
|---|---|
| `tests/role-policy-handoff.test.ts` | **新增**：墓碑读点（命中 ⇒ `edit`/`write` 拒、读放行）、收尾态（治理面拒 / 非治理面放行 / `patch` 面成功负例）、`stateRoot` 根口径 |
| `tests/handoff-core.test.ts` | **新增**：材料 JSON（两次写 / `governance_tasks` 必存在）、三个落点的 I/O、两阶段 + 补偿（含崩溃窗口、反序负例）、幂等（盘级 / 跨进程语义）、谱系 / 频率 / 尝试次数、预检 6 项 |
| `tests/role-gate-plugin.test.ts` | 扩展：调用点传 `sessionID` + `stateRoot`（C19） |
| `tests/commit-gate*.test.ts` | 扩展：commit 路径的墓碑读点（C18） |
| `tests/model-fallback-plugin.test.ts` | 扩展：free 档切换后触发的交接流程（预检不过 ⇒ 不冻结/不交接；预检全过 ⇒ 冻结 + 交接） |

---

## Task 1: 墓碑读点（`WriteCheckInput` + `decideWrite` 最前）

**Files:**
- Modify: `lib/role-policy.ts`（`WriteCheckInput` 增 `sessionID?` / `stateRoot?`；`decideWrite` 最前插墓碑判定）
- Create: `tests/role-policy-handoff.test.ts`

- [ ] **Step 1（红）**：写断言——造一个含 `<stateRoot>/.rddf/state/handoff-tombstone/<sid>.json` 的 fixture ⇒ `decideWrite({role:"builder", sessionID:sid, stateRoot, action:"edit", filePath:"src/a.ts"})` ⇒ `allowed === false` 且 `message` 含「已交接」；**换一个未交接的 sid** ⇒ `allowed === true`。当前 `WriteCheckInput` 无 `sessionID`/`stateRoot` ⇒ 红（字段不存在 / 墓碑不被读）。
- [ ] **Step 2（红）**：跑 `bun test tests/role-policy-handoff.test.ts` ⇒ 红。
- [ ] **Step 3（绿）**：`WriteCheckInput` 增两个可选字段；`decideWrite` 最前：

  ```ts
  if (input.sessionID && input.stateRoot && isTombstoned(input.stateRoot, input.sessionID)) {
    return deny(`role-policy: 该会话已交接（墓碑 ${rel}）⇒ 写面关闭；后续工作请在新会话继续`)
  }
  ```
  墓碑判定复用 `lib/handoff.ts` 的读取函数（Task 3 先建骨架，或本 Task 内联 `existsSync`）。
- [ ] **Step 4（验）**：`bun test tests/role-policy-handoff.test.ts` ⇒ 全绿；既有 `tests/role-policy.test.ts` 不回归。
- [ ] **Step 5（留待 commit）**。

## Task 2: 收尾态（治理面冻结）

**Files:**
- Modify: `lib/role-policy.ts`（`WriteCheckInput` 增 `freePhase?: boolean`；判定点插在 `denyAll` 与治理面分支之间 —— **落地缝 (a)**）
- Test: `tests/role-policy-handoff.test.ts`

- [ ] **Step 1（红）**：断言——`freePhase: true` + 治理面路径（如 `prompts/build.md`）⇒ 拒（理由含「移交」）；`freePhase: true` + 非治理面（`src/a.ts`）⇒ 放行；`freePhase: false` + 治理面 ⇒ 按角色写集判（不额外拒）。
- [ ] **Step 2（红）**：跑 ⇒ 红。
- [ ] **Step 3（绿）**：在 `decideWrite` 的 `denyAll` 之后、治理面分支之前插入；**复用**既有治理面路径判定（不另立第二套 —— `isMechanismPath` 是闭包 ⇒ 只能在该函数内部插）。
- [ ] **Step 4（验）**：绿 + `tests/role-policy.test.ts` 不回归。
- [ ] **Step 5（留待 commit）**。

## Task 3: `lib/handoff.ts` 骨架 + 三个落点

**Files:**
- Create: `lib/handoff.ts`
- Create: `tests/handoff-core.test.ts`

- [ ] **Step 1（红）**：断言——`buildHandoffMaterial({...})` 产出的 JSON 必含 `schema` / `from_session` / `agent` / `role` / `handoff_model` / `handoff_depth` / `generated_at` / `git` / `context` / `governance_tasks`（**键存在性**，值可空）；写入后用 `readHandoffMaterial` 读回一致。
- [ ] **Step 2（红）**：跑 ⇒ 红（模块不存在）。
- [ ] **Step 3（绿）**：实现 `lib/handoff.ts` 的纯部分：`handoffDir(stateRoot)` / `tombstonePath` / `freePhasePath` / `markerPath` / `buildHandoffMaterial` / `readHandoffMaterial` / `isTombstoned` / `writeTombstone` / `readFreePhase` / `writeFreePhase` / `removeFreePhase` / `readMarker` / `writeMarker`（**不删文件**，只重置持有者）。
- [ ] **Step 4（验）**：绿。
- [ ] **Step 5（登记）**：把 `lib/handoff.ts` 加进 `tests/config-guards.test.ts:1672` 的 `EXPECTED.lib` + `scripts/e2e-runtime.sh:161` 的 `map_cases`（否则新文件闸门红 / 巡检静默零覆盖）。

## Task 4: 两阶段提交 + 补偿（纯逻辑，注入 ctx）

**Files:**
- Modify: `lib/handoff.ts`
- Test: `tests/handoff-core.test.ts`

- [ ] **Step 1（红）**：用假 ctx（记录 `create` / `switchModel` / `prompt` / `interrupt` / `context` 调用）断言——① 成功路径的调用**顺序**：`create` → 写分区 → 改指 claim → `switchModel` → `prompt` → （确认）→ 墓碑 → `interrupt`；② `create` 失败 ⇒ 无副作用（无墓碑、旧会话未被 interrupt）；③ 确认超时 ⇒ 补偿（claim 回指 + `holders` 同步 + 释放收尾态 + marker 释放持有者）；④ 反序写序变体 ⇒ 断言红（用一个注入的「写序」参数模拟）。
- [ ] **Step 2（红）**：跑 ⇒ 红。
- [ ] **Step 3（绿）**：实现 `runHandoff({ctx, stateRoot, workRoot, fromSession, ...})`：两阶段 + 补偿 + 确认窗口 + 谱系/频率/尝试次数。
- [ ] **Step 4（验）**：绿。
- [ ] **Step 5（留待 commit）**。

## Task 5: 分区写入函数（不得复用 `writeRoleSession`）

**Files:**
- Modify: `lib/delegate-core.ts`（新增 `writeSessionRolePartition(stateRoot, sessionID, role, meta)`）
- Test: `tests/handoff-core.test.ts`

- [ ] **Step 1（红）**：断言——写入后**其它会话分区仍存在**（读-改-写，不整对象覆盖）；新分区**不含** `role_class` / `auto_switch_window`；顶层镜像**未被改写**。
- [ ] **Step 2（红）**：跑 ⇒ 红。
- [ ] **Step 3（绿）**：实现（`withLock` 内读-改-写 + `writeJsonAtomic`）。
- [ ] **Step 4（验）**：绿。
- [ ] **Step 5（留待 commit）**。

## Task 6: 两个调用点补传（C18 / C19）

**Files:**
- Modify: `plugins/role-gate.ts`（`evaluateWrite` 传 `sessionID` + `stateRoot`）
- Modify: `plugins/commit-gate.ts`（`decideWrite` 传 `sessionID` + `stateRoot`；stateRoot 用它自己按 `sessionCwd` 算出的那个）
- Test: `tests/role-gate-plugin.test.ts` + `tests/commit-gate-*.test.ts`

- [ ] **Step 1（红）**：断言——墓碑会话 `git commit`（走 commit-gate 的实际路径）⇒ 被拒；`decideWrite` 的**生产调用点恰两处**且都传 `sessionID`/`stateRoot`（静态断言：扫 `lib/` + `plugins/`）。
- [ ] **Step 2（红）**：跑 ⇒ 红。
- [ ] **Step 3（绿）**：补传；role-gate 用 `canonicalRoot(cwd)` 的 stateRoot，commit-gate 用它自己的 `sessionCwd` stateRoot。
- [ ] **Step 4（验）**：绿 + 既有 role-gate / commit-gate 用例不回归。
- [ ] **Step 5（留待 commit）**。

## Task 7: 插件接线（free 档 → 预检 → 收尾指令 / idle 兜底 + `handoff_dispatch`）

**Files:**
- Modify: `plugins/model-fallback.ts`
- Test: `tests/model-fallback-plugin.test.ts`

- [ ] **Step 1（红）**：断言（假 ctx）——① 只配 free 段且**预检不过**（如 `handoff.enabled=false`）⇒ **不**写收尾态、**不**建新会话；② 预检全过 ⇒ 写收尾态 + 注入一次收尾指令；③ idle 钩子**只在收尾态会话**上触发交接（探针 §关键观察 1：idle 对每个会话都触发）。
- [ ] **Step 2（红）**：跑 ⇒ 红。
- [ ] **Step 3（绿）**：按 design.md 实现（预检 6 项 → 冻结 → 指令 / idle 兜底 → `handoff_dispatch` 工具（参数 = `governance_tasks` + 摘要））。
- [ ] **Step 4（验）**：绿 + `tests/model-fallback-core.test.ts` 不回归。
- [ ] **Step 5（留待 commit）**。

## Task 8: 配置 + 落点登记 + 文档

**Files:**
- Modify: `model-fallback.json`（`handoff: { enabled: false, confirmTimeoutMs: 120000, freezeTimeoutMs: 600000 }`）
- Modify: `.gitignore`（四个状态目录）
- Modify: `docs/architecture/host-write-inventory.md`（四行 + W 级）
- Modify: `docs/model-fallback-usage.md`（交接语义 + 确认超时补偿）

- [ ] **Step 1**：加 config 段 + `.gitignore` 四条；`git check-ignore -q` 四条全真 + 建目录后 `git status --porcelain` 无输出。
- [ ] **Step 2**：`host-write-inventory` 四行（登记风险 ≠ 闭合）+ 手册段。
- [ ] **Step 3（验）**：`bun test tests/` 全绿（含 config-guards 的 `EXPECTED` 闸门）。

## Task 9: 回滚清单 + 演练 + 回归

**Files:**
- Modify: `.rddf/rollback/model-fallback.json`（`delete[]` += `lib/handoff.ts` / `tests/handoff-core.test.ts` / `tests/role-policy-handoff.test.ts`；`edits[]` += 新增的写门/插件/配置行）
- Modify: `.rddf/rollback/registry.json`（两条目 → `proving`；撤 `last_drill`）

- [ ] **Step 1**：清单收尾 + 撤 `last_drill` + 条目退 `proving`。
- [ ] **Step 2（验）**：`bun scripts/rollback-drill.ts .rddf/rollback/model-fallback.json` ⇒ PASS。
- [ ] **Step 3**：回填 `last_drill`（sha = 演练时 HEAD、content_hash = 清单哈希）+ 转 `active`。
- [ ] **Step 4（验）**：`bun test tests/` 全绿 + `check-upstream-anchors.sh` 全绿。
- [ ] **Step 5（提交）**：实现批次 → 演练 → 收尾批次。

---

## 自检（对照 proposal 的 AC 复核）

- **AC 覆盖**：AC1–AC4（三条禁则 / `gated` / 角色继承 / 分区三键）→ Task 1 + 5 + 7；AC5–AC7（location / permissions / 接手模型）→ Task 7；AC8–AC10（事务 / 写序 / 租约归属）→ Task 4 + 5；AC11–AC13（墓碑双消费者 / 角色写入口 / 幂等上限）→ Task 1 + 6 + 4；AC14–AC16（失败路径 / 冻结 / 四终态）→ Task 2 + 4 + 7；AC17–AC18（状态目录 / 回滚登记）→ Task 8 + 9。
- **占位符扫描**：无 TBD / 「同上」/「类似 Task N」。
- **顺序依赖**：Task 1/2（写门）→ Task 3/4/5（handoff 核心）→ Task 6（调用点）→ Task 7（接线）→ Task 8/9（登记与演练）。
- ⚠ **探针驱动的两条约束已写进 Task 7**：idle 钩子对**每个会话**都触发（必须先判收尾态）；P3 的「拦截」未验 ⇒ 停工语义只宣称「写面被拒 + 尽力拒答」。
