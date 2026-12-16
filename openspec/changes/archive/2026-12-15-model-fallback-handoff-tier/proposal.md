# 会话交接档（第二刀）：free 收尾后派发新会话接手，旧会话停工

> **实施前置**：① `docs/adr/ADR-model-fallback-handoff-tier.md` 转 `Accepted`（当前 **Proposed**）；② **第一刀 `model-fallback-free-tier` 已落地**（交接依赖 free 段的**段边界**）。
> 决策真源：ADR（机制与推导）＋ `.rddf/reviews/model-fallback-handoff-spec.md`（判据全表与落地登记清单）＋ `.rddf/reviews/model-fallback-handoff-arch-review.md`（审稿链）。
> **本 change 是两刀的第二刀**：`model-fallback-free-tier`（A）｜`model-fallback-handoff-tier`（本条，B+C）。
> 逐条验收以本文「验收标准」表为**唯一真源**；规格里的细判据**不在此复述**。

## Why

第一刀交付后：付费额度耗尽时，当前会话切到免费模型完成收尾。但**收尾之后仍留在同一个会话、同一个上下文里** ⇒ 后续任务继续由最弱模型执行、上下文继续增长。

本刀把剩余工作**移交**给新会话：收尾完成后生成 handoff 上下文文件（插件骨架 + free 模型的语义摘要 + 剩余任务 + 治理面移交清单），**派发新会话**读它继续推进，**新会话接手后旧会话停工**。

用户已拍板的边界：接手模型 = **付费链的下一个候选**；新会话**完全继承**旧会话的治理面写权，但 **free 收尾期不得做治理面动作**（治理任务一律进移交清单）；交接**只给主会话 `build`**。

三条机制约束（全部来自 ADR D8–D12，不在此重述推导）：

- **结构性单写入者**：交接在同一 worktree 产生第二个会话 ⇒ 墓碑（写面关闭）+ 租约转移（claim 改指 + 围栏）⇒ 同一时刻至多一个可写会话。
- **失败不制造两侧皆死**：两阶段提交 + 补偿（claim 回指旧 sid + `holders` 同步 + 释放收尾态标记）⇒ 交接失败时旧会话恢复可写。
- **墓碑要覆盖 commit 路径**：`decideWrite` 有**两个**消费者（写门 `plugins/role-gate.ts:126` + **commit 路径 `plugins/commit-gate.ts:208`**）⇒ 只关写门 ⇒ 旧会话交接后仍可 `git commit`。

## What Changes

1. **交接事务**：`create`（锁外，不带 prompt / 租约 / 角色）→ **锁内**「写 `role.json` 分区 → 改指 `role-claims.json`（`claim_gen + 1` + **重置 `heartbeat_at`**）+ `holders` 同步」→ `switchModel` → `prompt` → **确认**（新会话首条 assistant 消息）→ 墓碑 + 停旧会话。任一步失败或确认超时 ⇒ **补偿**（claim 回指 + `holders` 同步 + 释放收尾态标记 + marker 持有者释放）。
2. **写序与跨文件非原子性**：写序**固定** ① `role.json` 分区 → ② 改指 claims；`.role.lock` 只序列化并发、**不提供跨文件原子性** ⇒ 顺序的意义是让崩溃窗口 **fail-closed**（只写成 ① ⇒ 新 sid 有角色无租约 ⇒ 写不了；**绝不允许只写成 ②**）。
3. **写门手术**：`lib/role-policy.ts` 扩 `WriteCheckInput`（**会话身份** + **`stateRoot`**）＋ `decideWrite` / `evaluateWrite` **最前**的墓碑读点；**`plugins/role-gate.ts:126` 与 `plugins/commit-gate.ts:208` 两个生产调用点同批补传**（root 口径：role-gate 用 `canonicalRoot(cwd)` 的 stateRoot，commit-gate 用它自己按 `sessionCwd` 算出的那个，**不是** workRoot ⇒ 否则跨仓 / worktree 读错根 ⇒ **fail-open**）。
4. **分区写入函数**（新增）：只写 `current_role`（+ 交接元数据），**不写** `role_class`、**不写**顶层镜像；**读-改-写**（保留其它会话分区）+ `tmp+rename` 原子写 + 在 `.role.lock` 内 ⇒ **不得复用** `writeRoleSession`（它恒写 `builder` + `role_class` ⇒ 命中门控禁则 ⇒ 放权）。
5. **租约面**：锁内 claim 改指（`releaseLeaseLocked` + `acquireLeaseLocked` 等价形态）；**提交前断言** `claims[workRoot|role].session_id === 旧 sid` 且 `state === "active"` ⇒ 持有者不符 ⇒ **不交接**。
6. **handoff 材料**：`<stateRoot>/.rddf/state/handoff/<sid>.json`（**JSON**；插件骨架恒可得 + `summary` / `tasks` / `governance_tasks` 由 free 模型补；两次写：骨架含 `handoff_depth`，`create` 后回填 `to_session`）。
7. **新会话构造**：同 `location`（**完整相等**，不止 `directory`）＋ `agent=build` ＋ **付费段下一候选**（**跳过冷却中的候选**，沿用既有链推进语义）＋ **完整继承**旧角色（含 governance 维度）＋ `permissions` 相等（含双 `undefined` 两态）＋ 新分区**不含** `auto_switch_window` / `auto_answer` / `role_class`。
8. **三条门控禁则**：新会话**不设** `parentID`、**不进** `pair.json`、分区**不带** `role_class` ⇒ 否则 `shouldGateSession` 整条跳过 ⇒ 写面门控失效（**角色对了、写面没生效**）。
9. **收尾期治理面冻结**：**交接可行性预检**（6 项：① `handoff.enabled` ② `pair.json` 可读 ③ 角色可继承且非 `no-role` ④ 该角色键租约持有者是本会话且 active ⑤ 深度/频率/尝试次数未超限 ⑥ build 主会话）**全过才冻结**；预检任一不过 ⇒ **不冻结**（治理面照常可做，治理任务留在本会话 ⇒ 无「既不能做、也没人接」的空窗）。
10. **冻结四终态**（动作统一为「删除标记文件」，写门读逻辑保持「文件存在即冻结」）：① 交接成立（墓碑写入）② **交接确定不会发生**（补偿失败 / **D8 崩溃窗口** / 租约归属断言不通过 / 三禁则不满足 / 尝试次数用尽 / 模型与 idle 兜底都不触发）③ **冻结超时**（自标记写入起超 `handoff.freezeTimeoutMs`，**不论是否有在途尝试**）④ 会话离开 free 段。
11. **幂等**：专用 marker 文件（**不删文件、只释放持有者**，`attempts` **不归零、+1**）+ 尝试次数上限 2 + 谱系深度 ≤ 2 + 频率上限；`handoff_depth` 写进 handoff 文件 ⇒ **跨会话可判**。
12. **配置**：`model-fallback.json` 增 `handoff` 段（`enabled` **缺省 false**、`confirmTimeoutMs` 缺省 120 s、`freezeTimeoutMs`）⇒ **交付即「未启用」**。
13. **仓内登记**：回滚清单 `delete[]` + 演练闭环 ｜ 四个状态目录进 `.gitignore` ｜ 巡检映射 ｜ 控制面写入面登记 ｜ 手册同步。

## 验收标准

**结构性（feature 级）**

| AC | 判据 | 证据载体 | 规格映射 |
|---|---|---|---|
| AC1 | **三条门控禁则**：新会话分区**不带** `role_class`、**不在** `pair.json`、`parentID` 为空 | `tests/role-policy.test.ts` | §2.2 B1–B3 |
| AC2 | **门控真生效**：`evaluateWrite(新会话上下文)` ⇒ `gated === true` 且 `skipped === false`；**负对照**（`partitionRoleClass` 置 `"builder"`）⇒ `gated === false` | 同上 | §2.2 B4 |
| AC3 | **角色继承**：新 sid 分区 `current_role` == 旧会话角色（含 governance 维度）；角色**解析带 `warning`（读不到）** / `no-role` ⇒ **不交接**；`general`（含 `default` 兜底出的 `general`，按解析出的角色而非来源分支，2026-12-16 裁定）⇒ 照常交接但**仍受租约归属断言约束**（须持本会话 `active` 的 `general` 租约，非无条件） | `tests/handoff-core.test.ts`（新分区角色继承）+ `tests/model-fallback-plugin.test.ts`（角色预检 / `default→general` / `no-role` 负例） | §2.2 B5–B6 |
| AC4 | 新分区**不含** `auto_switch_window` / `auto_answer` / `role_class`（整份复制即红 ⇒ 会无人值守自切角色） | 同上 | §2.2 B7 |
| AC5 | 新会话 `location` 与旧会话**完整相等**（不止 `directory`）；不等 ⇒ **不交接** | 同上 | §2.2 B8 |
| AC6 | 新会话 `permissions` == 旧会话（含**双 `undefined`** 两态） | 同上 | §2.2 B9 |
| AC7 | 新会话被 `switchModel` 到**付费段**候选（断言**不属于** free 段候选集；**并沿用既有链推进语义：跳过冷却中的候选**） | 同上 | §2.2 B10 + ADR D3/D6 |
| AC8 | **事务两阶段 + 补偿**：新会话**第一次写必成功**（claim 直接改指 + `heartbeat_at` 重置）；**投递未确认** ⇒ 锁内 claim 回指旧 sid + `holders` 同步 ⇒ 旧会话 `checkLeaseForWrite` = `ok === true`、新会话被围栏且从未 prompt ⇒ 写面不会对两侧都关 | 同上 | §2.3 C1–C2 / C17 |
| AC9 | **写序 + 崩溃窗口**：写序固定 ① `role.json` 分区 → ② 改指 claims；模拟两次写之间崩溃 ⇒ 新 sid `checkLeaseForWrite` = `ok === false` **且其角色分区没有 `current_role`**；**反序写序必须判红** | 同上 | §2.3 C12–C13 + ADR D8 |
| AC10 | **租约归属断言**：提交前 `claims[workRoot|role].session_id === 旧 sid` 且 `state === "active"` ⇒ 持有者不符 ⇒ **不交接**（不得改指他人租约） | 同上 | §2.3 C17 + ADR D10 |
| AC11 | **墓碑双消费者**：墓碑会话 `edit` / `write` 被拒（读类不拒）；**墓碑会话 `git commit` 被拒**（走 commit-gate 实际拦截点）；`decideWrite` 的**生产调用点恰两处**且都传会话身份与 `stateRoot`（**测试调用点不纳入该断言**）；旧 sid 若出现在 `pair.json` ⇒ 判红 | 同上 + commit-gate 测试 | §2.3 C3–C4 / C18–C19 |
| AC12 | **墓碑覆盖角色写入口**：旧会话 `switchRole` / `grantWindow` / `clearWindow` ⇒ **被拒**（不经过 `decideWrite` ⇒ 须直接读墓碑） | 同上 | §2.3 C5 + ADR D11 |
| AC13 | **幂等与上限**：同一旧会话第二次交接请求被拒且**不**产生第二个新会话；**跨进程**同样只产生一个（marker 盘级）；marker 长持期间并发写调用 **1 s 内返回且不抛**（不得持 `.role.lock`）；谱系深度 / 频率超限 ⇒ 不交接、只落付费段、记告警；`handoff_depth` 跨会话可读 | 同上 | §2.3 C6–C8 / C10–C11 |
| AC14 | **失败路径无残留**：handoff 文件写失败 / `create` 失败 ⇒ 旧会话 `interrupt` **未被调用**、无残留新会话、日志有一行可追溯；投递未确认 ⇒ 走补偿（不产生「两侧皆死」） | 同上 | §2.3 C9 / C14 / C20 |
| AC15 | **收尾期冻结**：预检 6 项**任一不过** ⇒ 治理面写入**不被拒**（含 `handoff.enabled=false`）；预检全过 ⇒ 治理面路径在 `edit` / `write` 面被拒、非治理面放行；**`patch` 面成功**（已知洞的负例，断言「成功且记入已知洞」）；标记**不可读 ⇒ fail-closed**；`governance_tasks` 段必须存在 | 同上 | §2.4 D1–D9 |
| AC16 | **冻结四终态**：交接成立 ⇒ 标记**删除**；**交接确定不会发生**（补偿失败 / **D8 崩溃窗口** / 租约归属不符 / 三禁则不满足 / 尝试次数用尽 / 不触发）⇒ 删除（治理面恢复可写）；冻结超时（**不论是否有在途尝试**）⇒ 删除；离开 free 段 ⇒ 删除 | 同上 | §2.4 D10–D11 + §2.3 C21 |
| AC17 | **状态目录登记**：四个新目录（`handoff` / `handoff-tombstone` / `free-phase` / `handoff-marker`）⇒ `git check-ignore -q` **实际结果**为真；**更强的一条**：新建这四个目录后 `git status --porcelain` **无输出**（防止「工作树脏 ⇒ 巡检停摆」） | `git check-ignore` + `git status` | §1 #6 |
| AC18 | **回滚登记闭环 + 巡检映射**：本刀新增文件进 `.rddf/rollback/model-fallback.json` 的 `delete[]`；清单内容实质改动 ⇒ 撤 `last_drill` + 条目退 `proving` + **重跑隔离副本演练** ⇒ **既有 `model-fallback` active 条目被同批拉回 `proving`**；演练 PASS 后回填转回 `active`；新增 lib/插件文件集合 ⊆ `scripts/e2e-runtime.sh` 的 `map_cases` 键集（默认分支 `*) : ;;` ⇒ 未映射即静默零巡检） | `.rddf/rollback/model-fallback.json` + drill 记录 + 静态断言 | §1 #3 / #5 |

**探针门（前置；**不勾选**；任一 token 触发 ⇒ 同批改判据或改宣称面（ADR + 手册），不得静默补偿）**

| 探针 | 问什么 | 终止 token |
|---|---|---|
| P1 | `experimental.idle` 钩子在本机 v2.4.1 运行时**是否触发** | `HANDOFF-IDLE-UNREACHABLE` |
| P2 | 插件侧能否观测到新会话的**第一条 assistant 消息**（含跨 server 实例） | `HANDOFF-CONFIRM-UNOBSERVABLE` |
| P3 | `session.prompt` 钩子抛错是否真能挡住**入站 prompt**（停工第①条） | `HANDOFF-PROMPT-GATE-UNREACHABLE` |
| P4 | 插件能否注册 `handoff_dispatch` 工具（**仓内零先例**）＋ `ctx.vcs` 是否真可用（事实 15 的来源是上游源码） | `HANDOFF-TOOL-REGISTER-UNREACHABLE` / `HANDOFF-VCS-UNAVAILABLE` |

⇒ 探针记录落 `.rddf/reviews/`（**verifier 写集，非 planner 产出**）；**P4 附带一条实施期检查**：新增 `handoff_dispatch` 是否撞工具名 / 描述派生守卫（`tests/config-guards.test.ts` 有描述派生断言；**该点 metis 因权限拒绝未核实** ⇒ 不假装已核实）。

**回归口径（非本功能判据，单列）**

- [ ] `bun test tests/` 全绿。
- [ ] `bash scripts/check-upstream-anchors.sh` 全绿。

**实施期登记清单（人工项，不计入 AC）**

- `docs/model-fallback-usage.md` 同步（free 收尾 + 交接的用户可见语义 + 「free 段不判定是否真的免费」）。
- `docs/architecture/host-write-inventory.md` 增**四行** + 按 `ADR-host-control-state-evidence-isolation` 判 W 级（**登记风险 ≠ 闭合**：落在证据窗内，与 W3 同类）。
- **`.gitignore` 补登记 `.rddf/state/.planner-handoff.json`**（本仓 `.gitignore` 是**逐项列** `.rddf/state/*`；该文件未登记 ⇒ 它一落盘工作树即变脏 ⇒ `scripts/e2e-runtime.sh` 的 dirty 检查判「工作树脏」停摆 —— 与本次新增四个状态目录**同类**，规格 §1 第 6 条应一并覆盖）。
- ADR 元数据的「关联 change / AC 映射」回填为**两个** change 名（**architect 动作**：planner 不能写 `docs/adr/**`）。
- 登记 `backlog: free-tier-stickiness-bound`（free 档在非交接会话上的停留上界 = **架构决策**，planner 不拍板）。

## Out of Scope

1. **free 段与档位语义** —— 属第一刀 `model-fallback-free-tier`。
2. **plan 侧会话交接**（用户已定：只给主会话 build）。
3. **跨 server 实例一致性**（冷却表 / 新会话首条消息的可观测性都是进程内状态）。
4. **长期审计留存**（handoff 材料按 TTL 清理且不入库）。
5. **不改 `prompts/build.md`**（⇒ 规格 §1 第 10 条的 5 份清单成本**不发生**）。
6. **不改 `opencode.jsonc`**。
7. **free 档在非交接会话上的停留上界**（`plan` / `front` / 后端 / 子代理享受 free 段但不交接）—— 登记为 architect backlog。
8. **「旧会话停工」的新机制**（如 `interrupt` 的新用法）—— 只用既有原语 + 墓碑；**后台 shell 不随会话停止**（残留风险，如实登记）。
