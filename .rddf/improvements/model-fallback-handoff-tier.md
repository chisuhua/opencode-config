---
状态: "✅ **已完成并归档**（2026-12-15 归档）"
优先级: P1
revision_count: 0
---

# improvement: model-fallback-handoff-tier — 会话交接档：free 收尾后派发新会话接手，旧会话停工

> 5 段草稿（Why / What Changes / Acceptance / Capabilities / Impact）。planner 产出。
> **实施状态**：✅ **已归档**（2026-12-15）⇒ `openspec/changes/archive/2026-12-15-model-fallback-handoff-tier/`；验收报告 `.rddf/reviews/model-fallback-handoff-tier-verify.md`（verdict **pass**，第 1 轮）；critic 审稿 **APPROVE_WITH_CONDITIONS**（0 BLOCKER / 4 SHOULD_FIX，处置见 change 的 `design.md` §3；残余 #1/#3 归 architect、#4 归探针 V13）。
> ⚠ ADR 状态仍为 **Proposed**（待用户签批 `Accepted`；第一刀与第二刀均在 Proposed 时实施归档，流程偏差已记录在 `.rddf/reviews/model-fallback-handoff-arch-review.md` §9）。
> 决策：`docs/adr/ADR-model-fallback-handoff-tier.md`（**Proposed**，2026-12-14；metis 1 轮 + oracle 2 轮 + critic 4 轮，BLOCKER 全闭并经复审验闭合）
> 规格：`.rddf/reviews/model-fallback-handoff-spec.md`（落地登记清单 + 判据全表 + 载荷表 + 四个落点字段定义）
> 审稿报告：`.rddf/reviews/model-fallback-handoff-arch-review.md`
> 逐条验收：**以 `openspec/changes/archive/2026-12-15-model-fallback-handoff-tier/proposal.md` 的 AC 表为唯一真源**（AC1–AC18）
> planner 审查：metis 1 轮（pair 级 27 条 finding 的**全量处置记录见** `.rddf/improvements/model-fallback-free-tier.md` §7；本条只列与 B+C 直接相关的处置）
> ⚠ **本 change 是「两刀」的第二刀**：`model-fallback-free-tier`（A）｜`model-fallback-handoff-tier`（本条，B+C）。

## 架构依据

第一刀（`model-fallback-free-tier`）交付后：付费额度耗尽时，当前会话会切到免费模型完成收尾。但**收尾之后仍留在同一个会话、同一个上下文里** ⇒ 后续任务继续由最弱模型执行，且上下文继续增长。

ADR 的解法（B+C）：收尾完成后生成 **handoff 上下文文件**，**派发一个新会话**读它继续推进，**新会话接手后旧会话停工**。用户已拍板的三条边界：

| 决策 | 内容 | 落点 |
|---|---|---|
| 接手模型 | **付费链的下一个候选** | D6 |
| 治理面写权 | 新会话**完全继承**旧角色（含 governance 维度）；但 **free 收尾期不得做治理面动作** —— 治理任务一律进 `governance_tasks` 移交清单 | D6 / D12 |
| 适用范围 | 交接**只给主会话 `build`**；free 档对所有 agent 生效 | D13 |

本刀的机制面（全部来自 ADR D8–D12，**不在此重述推导**）：

- **两阶段提交 + 补偿**：写 `role.json` 分区 → 锁内改指 `role-claims.json`（`claim_gen + 1` + 重置 `heartbeat_at`）→ `switchModel` → `prompt` → **确认**（新会话首条 assistant 消息）→ 墓碑 + 停旧会话。任一步失败 ⇒ 锁内 claim **回指旧 sid** + `holders` 同步 + 释放收尾态标记 ⇒ 写面不会对两侧都关。
- **墓碑**：`<stateRoot>/.rddf/state/handoff-tombstone/<sid>.json`；读点 = `decideWrite` / `evaluateWrite` **最前**（须扩 `WriteCheckInput` 增**会话身份**与 **`stateRoot`**）⇒ 同时覆盖**两个消费者**：写门 `plugins/role-gate.ts:126` 与 **commit 路径 `plugins/commit-gate.ts:208`**（`git commit` 的实际拦截点）；另覆盖角色写入口（`switchRole` / `grantWindow` / `clearWindow`）。
- **收尾态冻结**：`<stateRoot>/.rddf/state/free-phase/<sid>.json` ⇒ 治理面路径在 `edit`/`write` 面被拒；**四种终态**统一为「删除标记文件」。
- **幂等**：专用 marker 文件（**不删文件、只释放持有者**，`attempts` 不归零 +1）+ 尝试次数上限 2 + 谱系深度 ≤ 2 + 频率上限。

## 范围

**In Scope**

1. **交接事务**：两阶段 + 补偿 + 确认窗口（`handoff.confirmTimeoutMs`，缺省 120 s）+ 确认超时的回退。
2. **handoff 材料**：`<stateRoot>/.rddf/state/handoff/<sid>.json`（JSON，**插件骨架恒可得** + free 模型的语义段 / 剩余任务 / `governance_tasks` 移交清单）。
3. **新会话构造**：同位置（同 `location` 完整相等）＋ `agent=build` ＋ 付费段下一候选模型（**跳过冷却中的候选**，沿用既有链推进语义）＋ **完整继承**旧角色与权限（`permissions` 相等，含双 `undefined` 两态）。
4. **写门手术**：扩 `WriteCheckInput`（会话身份 + `stateRoot`）＋ 墓碑读点（最前）＋ **两个生产调用点同批补传**（role-gate + commit-gate）＋ 新增**分区写入函数**（读-改-写保留其它分区 + `tmp+rename` 原子写 + 锁内；**不得复用** `writeRoleSession`）。
5. **租约转移**：锁内 claim 改指 + `claim_gen + 1` + `heartbeat_at` 重置 + `holders` 同步；提交前断言持有者是本会话。
6. **停旧会话**：墓碑关闭写面 + 不再接受新 prompt（**「停工」的可判定义只这两条**；后台 shell 不随会话停止 —— 如实登记为残留风险）。
7. **收尾期治理面冻结**：交接可行性预检（6 项）全过才冻结；冻结四终态（成立 / 确定不会发生 / 超时 / 离开 free 段）。
8. **交接可行性预检**：① `handoff.enabled` ② `pair.json` 可读 ③ 角色可继承且非 `no-role` ④ 该角色键租约持有者是本会话且 active ⑤ 深度/频率/尝试次数未超限 ⑥ build 主会话。
9. **探针门**：4 条探针 + 4 个终止 token（**不勾选**）。
10. **仓内登记**：回滚清单 `delete[]` + 演练闭环 ｜ 四个状态目录进 `.gitignore` ｜ 巡检映射 ｜ 控制面写入面登记 ｜ 手册同步。

**Out Scope**

1. **free 段与档位语义** —— 属第一刀 `model-fallback-free-tier`。
2. **plan 侧会话交接**（用户已定：只给主会话 build）。
3. **跨 server 实例的一致性**（冷却表 / 新会话首条消息的可观测性都是**进程内**状态 ⇒ 跨实例不可靠；已知限制，不假装覆盖）。
4. **长期审计留存**（handoff 材料按 TTL 清理且不入库）。
5. **不改 `prompts/build.md`**（⇒ 规格 §1 第 10 条的 5 份清单成本不发生）。
6. **不改 `opencode.jsonc`**。
7. **free 档在非交接会话上的停留上界**（`plan` / `front` / 后端 / 子代理享受 free 段但不交接 ⇒ 可能长期停在最弱模型）—— **这是架构决策**，planner 不拍板 ⇒ **登记为 architect backlog**：`backlog: free-tier-stickiness-bound`。
8. **「旧会话停工」的新机制**（如 `interrupt` 的新用法）—— 只用既有原语 + 墓碑。

### 与既有未归档 change 的顺序约束

`openspec/changes/archive/2026-12-15-model-fallback-single-source/`（**已于 2026-12-15 归档**，tasks 6/6）的 AC3 是「`model-fallback.json` 内容**逐字未变**」⇒ **与本刀互斥**（本刀的前置第一刀已改 `model-fallback.json` 加 `free` 段）⇒ ✅ **顺序约束已满足**（它先归档，本刀随后）。⚠ 其 AC3 是**当时**的证据（归档记录），**不是**跨 change 的持续不变量。

## Why

- **额度墙之后的连续性**：第一刀把「不继续烧付费」做掉，但会话仍留在降级后的上下文里 ⇒ 后续工作由最弱模型承担。交接刀把剩余工作移到**干净上下文 + 健康付费模型**的新会话。
- **单写入者**：交接会在同一 worktree 产生第二个会话 ⇒ 必须有机制保证「同一时刻至多一个可写会话」（墓碑 + 租约转移 + 围栏），否则就是 ADR-front-multi-backend D12 明令禁止的形态。
- **治理面不能被免费模型执行**：用户裁决 —— 治理任务（改 ADR / prompts / opencode.jsonc）必须由**付费模型的接班会话**执行，免费模型只负责收尾与移交清单。
- **无人值守**：交接必须能自动完成（模型主动触发 + idle 兜底）⇒ 两条触发路径**今天都没有已验证据** ⇒ 探针门（见下），不可观测时**改判据或改宣称面**，不静默补偿。

## What Changes

1. **插件面**：`plugins/model-fallback.ts` 增 free 档切换后的交接流程（注入收尾指令 → `handoff_dispatch` 工具 → idle 兜底）；新增 `handoff_dispatch` 工具（**仓内无工具注册先例** ⇒ 见探针门）。
2. **写门面**：`lib/role-policy.ts` 扩 `WriteCheckInput`（会话身份 + `stateRoot`）＋ `decideWrite` / `evaluateWrite` 最前的墓碑读点 ＋ `freePhase` 标志的冻结判定点；`plugins/role-gate.ts` 与 `plugins/commit-gate.ts` **两个生产调用点同批补传**。
3. **租约面**：`lib/role-lease.ts` 增「锁内 claim 改指」能力（`releaseLeaseLocked` + `acquireLeaseLocked` 等价形态）；`lib/delegate-core.ts` 增**分区写入函数**（不写 `role_class`、不写顶层镜像、读-改-写 + 原子写 + 锁内）。
4. **身份面**：`lib/role-identity.ts` **不改**（新会话只写自己的分区 ⇒ `resolveRole` 第①步命中；不写顶层镜像 ⇒ sid 守卫语义保持）。
5. **配置面**：`model-fallback.json` 增 `handoff` 段（`enabled` 缺省 **false**、`confirmTimeoutMs`、`freezeTimeoutMs`）⇒ **交付即「未启用」** ⇒ AC 区分「机制存在且单测覆盖」与「仓内启用」。
6. **状态面**：四个新目录（`handoff` / `handoff-tombstone` / `free-phase` / `handoff-marker`）⇒ `.gitignore` 登记 ＋ 控制面写入面登记（**登记风险 ≠ 闭合**：落在证据窗内，与 W3 同类）。
7. **文档面**：`docs/model-fallback-usage.md` 同步（使用者手册）；ADR 元数据的「关联 change / AC 映射」回填（**architect 动作，planner 不能写 `docs/adr/**`**）。

## Acceptance

**逐条验收以 `openspec/changes/archive/2026-12-15-model-fallback-handoff-tier/proposal.md` 的 AC 表为唯一真源**（AC1–AC18）—— 本文件不复述判据。

AC 分三层（规格 §2）：① **feature 级 AC**（18 条）② **探针门**（token，**不勾选**）③ **回归口径**（单列，标「非本功能判据」）。

## Capabilities

1. **会话接力**：免费模型收尾后，把剩余工作以 handoff 文件交给**付费模型的接班会话**（同目录、干净上下文）。
2. **结构性单写入者**：墓碑（写面关闭）+ 租约转移（claim 改指 + 围栏）⇒ 同一 worktree 至多一个可写会话。
3. **治理面隔离（部分）**：free 收尾期治理面写入在 `edit`/`write` 面被拒；治理任务只经 `governance_tasks` 移交清单进入接班会话。
4. **失败不制造两侧皆死**：补偿路径（claim 回指 + 释放收尾态标记）⇒ 交接失败时旧会话恢复可写。
5. **可审计的失败面**：交接材料 + 墓碑 + marker 三层落盘（**但不承担长期留存**）。

## Impact

- **正面**：长任务在额度墙后能继续推进（换干净上下文 + 健康模型）；旧会话不再与新会话抢同一工作树；治理面动作不会被免费模型执行。
- **连带成本**：
  ① **写门手术是不可逆面**：`WriteCheckInput` 扩展 + 两个调用点同批改 ⇒ 改错会同时影响写门与 commit 门 ⇒ 必须同批回归。
  ② **共享 manifest 实质改动** ⇒ 既有 `model-fallback` active 条目被同批拉回 `proving` ⇒ 须撤 `last_drill` + 重跑隔离副本演练 + 回填。
  ③ **四个新状态目录**在证据窗内 ⇒ 证据窗污染风险（与 W3 同类）⇒ 登记 ≠ 闭合。
  ④ **插件工具注册面仓内零先例**（`plugins/*.ts` 无 `tool:` 命中）⇒ 探针门必须先过。
- **风险**：
  ① **无人值守卡在 permission ask** ⇒ 交接路径不得产生新的 ask（权限面不变：同 `permissions`）。
  ② **交接自我繁殖** ⇒ 谱系深度 ≤ 2 + 频率上限 + 尝试次数上限 2（**跨会话可判**：深度写进 handoff 文件）。
  ③ **free 档粘滞**（非交接会话可能长期停在最弱模型）⇒ 登记为 architect backlog（Out Scope 7）。

## §7 metis 处置记录（本刀 B+C 相关；pair 级全表见 `model-fallback-free-tier.md` §7）

| # | finding | 处置 |
|---|---|---|
| 1 | 隐藏意图：夜间无人值守 ⇒ 交接路径不得产生新 ask | ✅ AC7（`permissions` 相等）＋ Impact 风险 ① |
| 2 | 隐藏意图：free 档长期干正事 | ✅ Out Scope 7 + architect backlog（`backlog: free-tier-stickiness-bound`） |
| 3 | 歧义：冷却候选是否参与「付费段下一候选」 | ✅ **钉死**：沿用既有链推进语义（**跳过冷却中的候选**）＋ 跨实例不可见登记为已知限制（AC7） |
| 4 | 歧义：「停工」的手段未定义 | ✅ AC11/AC12 只断 D10 的两条可判项（不接新 prompt + 写被拒）＋ 后台 shell 明确不覆盖 |
| 5 | 歧义：`handoff.enabled` 缺省 false 的「完成」语义 | ✅ AC 分两层（机制存在且单测覆盖 / 仓内启用）＋ What Changes 5 |
| 6 | 歧义：与 `model-fallback-single-source` 的关系 | ✅ Out Scope「顺序约束」段（它必须先归档） |
| 7 | 歧义：探针项的挂载法 | ✅ 独立「探针门」章节（token，**不勾选**）＋ 不可用时的宣称面收缩动作 |
| 8 | slop：探针打勾 | ✅ 探针门不勾选；AC 表只留可观察后果 |
| 9 | slop：条件句（「若改 X 则 Y」） | ✅ 本刀**不改** `prompts/build.md` ⇒ 无条件式登记项 |
| 10 | 缺失 AC：墓碑双消费者 + 判别力自证 | ✅ AC11（`git commit` 被拒 + 生产调用点恰两处 + 负对照） |
| 11 | 缺失 AC：门控真生效（负对照） | ✅ AC2（`gated === true` + `partitionRoleClass` 负对照） |
| 12 | 缺失 AC：冻结四终态 + D8 崩溃窗口有释放点 | ✅ AC16 |
| 13 | 缺失 AC：`.gitignore` + 巡检不停摆 | ✅ AC17（`git check-ignore` 四条 + `git status --porcelain` 干净） |
| 14 | 缺失 AC：changed-path → 巡检映射 | ✅ AC18（新增文件集合 ⊆ `map_cases` 键集） |
| 15 | 缺失 AC：探针门 + 终止 token（4 条） | ✅ 探针门章节（`HANDOFF-IDLE-UNREACHABLE` / `HANDOFF-CONFIRM-UNOBSERVABLE` / `HANDOFF-PROMPT-GATE-UNREACHABLE` / `HANDOFF-TOOL-REGISTER-UNREACHABLE` / `HANDOFF-VCS-UNAVAILABLE`） |
| 16 | 缺失 AC：登记闭环（基线红 → 绿） | ✅ 第一刀的 AC1 承担（同一份 ADR 的 M1 条目）；本刀 AC1 承担清单 `delete[]` + 演练闭环 |
| 17 | 边界：新增 `handoff_dispatch` 是否撞工具名/描述派生守卫（metis **未核实**） | ✅ 登记为**实施期检查项**（AC18 + 人工复核），不假装已核实 |
| 18 | 边界：planner 写集限制 | ✅ ADR 回填、`tasks.md`、`design.md`、探针记录均写成**实施任务**（非 planner 产出） |
