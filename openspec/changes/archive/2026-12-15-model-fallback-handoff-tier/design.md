# Design — model-fallback-handoff-tier（第二刀）

> 决策真源：`docs/adr/ADR-model-fallback-handoff-tier.md`（D1–D14）；判据全表：`.rddf/reviews/model-fallback-handoff-spec.md`；
> 探针门：`.rddf/reviews/handoff-probe.md`。本文只记**实现形态**与**审稿 findings 的处置**。

## 1. 实现结构

| 层 | 落点 | 职责 |
|---|---|---|
| 写门 | `lib/role-policy.ts` | `WriteCheckInput` 增 `sessionID` / `stateRoot` / `freePhase`；`decideWrite` **最前**墓碑读点（文件存在即墓碑，fail-closed）；free 收尾期治理面冻结走**落地缝 (a)**（`denyAll` 与治理面分支之间，复用既有 `gov.hit`） |
| 写门调用点 | `plugins/role-gate.ts` / `plugins/commit-gate.ts` | 两个生产调用点同批补传 `sessionID` + `stateRoot`（role-gate 另传 `freePhase`，并在读前做 `expireFreePhaseIfStale`） |
| 角色写入口 | `lib/role-lease.ts` | `switchRole` / `mutatePartition`（覆盖 `grantWindow`、`clearWindow`）直读墓碑 ⇒ 已交接会话拒绝角色/窗口写 |
| 交接核心 | `lib/handoff.ts`（新增） | 四个落点（handoff / tombstone / free-phase / handoff-marker）、材料 JSON 两次写、两阶段提交 + 补偿、崩溃窗口 fail-closed、幂等 marker（attempts 上限 2、不删文件）、预检 6 项、冻结四终态 |
| 分区写入 | `lib/delegate-core.ts` | `writeSessionRolePartitionLocked` / `writeSessionRolePartition`：读-改-写 + `tmp+rename` + `.role.lock`；只写 `current_role`（+ `handoff_from`/`handoff_depth`），不写 `role_class` / 窗口三键 / 顶层镜像；**不复用** `writeRoleSession` |
| 模型选择 | `lib/model-fallback-core.ts` | `handoff` 配置段（`enabled` 缺省 false）；`pickPaidCandidate`（付费段下一候选，跳过冷却，不取 free 候选，去重以付费归属优先） |
| 宿主接线 | `plugins/model-fallback.ts` | free 档切换 → 预检 → `enterFreePhase` + 收尾指令（`synthetic`）；`experimental.idle` **先判收尾态**再兜底；`handoff_dispatch` 工具（`ctx.tool.transform`）；离开 free 段 / 冻结超时删标记 |
| 登记 | `model-fallback.json` / `.gitignore` / `docs/architecture/host-write-inventory.md`（W7–W10）/ `docs/model-fallback-usage.md` / `scripts/e2e-runtime.sh` / `tests/config-guards.test.ts`（`EXPECTED.lib`）/ 回滚清单 + registry | 见规格 §1 |

## 2. 写序与补偿（不可变式）

1. **锁外** `create`（不带 prompt / 租约 / 角色分区）与两次写材料（骨架含 `handoff_depth` → `create` 后只回填 `to_session`）。
2. **单锁区内纯同步提交**：① `role.json` 新 sid 分区 → ② `role-claims.json` 改指（`claim_gen + 1`、`heartbeat_at` 重置、`holders[新 sid]`）。提交前断言 `claims[workRoot|role]` 为 `active` 且持有者 = 旧 sid。反序写序入参直接判红（`writeOrder !== "partition-then-claims"` ⇒ 不写任何东西）。
3. **锁外** `switchModel` → `prompt` → 确认（首条 assistant 消息）。任一步失败 / 未确认 ⇒ 补偿：锁内 claim 回指旧 sid（gen 再 +1、`holders[旧 sid]` 同步）→ 删除收尾态标记 → marker 只重置持有者字段且 `attempts + 1`（不删文件）。
4. 成功终态：写墓碑 → 删除收尾态标记（先墓碑后删标记）→ `interrupt` 旧会话。

## 3. critic 审稿 findings 处置（2026-12-15，review_profile: build）

审稿结论：**APPROVE_WITH_CONDITIONS**（0 BLOCKER / 4 SHOULD_FIX / 5 NITS；`mergeable: yes`, `scope_exceeded: false`）。
按治理面「只有 BLOCKER 触发返工与复审」规则，不重审；逐条处置如下。

| # | SHOULD_FIX | 处置 |
|---|---|---|
| 1 | `resolved.source === "default"` 的 general 被当作「读不到」（与 ADR D7/规格 B6「general 照常交接」存在**规格二义**：显式登记的 general 已覆盖，缺省兜底出的 general 被拒） | **登记待 architect 澄清**（ADR/规格口径，builder 不改决策正文）：当前实现口径 = 「无分区 / 无镜像 / 无全局记录的 default 即读不到」；显式登记（partition / mirror / global）的 general 照常交接（测试覆盖）。<br>**2026-12-16 实现口径翻转（同条二义的收口）**：真实主会话（本机无 `.rddf/state/role.json` ⇒ 恒落 default→general）在 free 段被预检第 ③ 项卡死 ⇒ oracle 判为 BLOCKER ⇒ `plugins/model-fallback.ts` 改为与 `plugins/role-gate.ts` 同口径：仅 `resolved.warning` 判「读不到」，default 兜底出的 general 视为 general 可继承；租约硬门（D10 / D12 ④：必须持本会话 `active` 的 `general` 租约）保留把关 ⇒ 「无租约 / 纯读会话」仍不交接。测试：`tests/model-fallback-plugin.test.ts`（`default→general` 持租约 ⇒ 落 free 并冻结；`no-role` / 无租约 ⇒ 不冻结的负面对照）。**已由 architect 收口（2026-12-16）**：ADR D7 已落书面裁定（按**解析出的角色**分支，不按**来源**分支；`default` 兜底出的 general 视为可继承，仍需持本会话 active 的 general 租约），`proposal.md` AC3 措辞已同步；本题关闭 |
| 2 | 「交接确定不会发生」的冻结释放点不全（precheck 复检不过 / 无付费候选 / 尝试次数用尽等未删标记） | **已修**：`runHandoff` 的 marker 终态分支（墓碑 / 尝试次数用尽 / 频率超限 / marker 损坏）与插件 `performHandoff` 的 `precheck` / `target` abort 分支统一 `removeFreePhase`；「在途持有（handler held）」**有意不删**（在途尝试仍需冻结）；`rootsFor` 取不到会话时无 stateRoot 可删，由 `freezeTimeoutMs` 兜底。测试：`tests/handoff-core.test.ts`（D12② 组）+ `tests/model-fallback-plugin.test.ts`（终态 ② 组） |
| 3 | D10 停工第 ① 条（prompt 拒答）未实现，ADR 正文仍为硬要求（与探针 P3「抛错是否拦截未验」收窄口径不一致） | **登记待 architect 改 ADR 宣称面**（builder 不改决策正文）：实现现状 = 停工 = 写面被拒（墓碑）+ 租约围栏 + `interrupt`（尽力）；`prompt` 钩子未加抛错拒答（P3 未验，不引入未经证实的宿主行为） |
| 4 | `create()` 返回对象的 `parentID` / `location` / `permissions` 形状未经探针验证（探针只记了 `created.agent`）；D7 三硬门与 location / permissions 相等判据依赖它 | **登记为探针残留 V13**（不修代码）：当前实现 fail-closed（形状不一致 ⇒ abort 且孤儿会话不启动）；建议 verifier / 后续探针补记 `ctx.session.create` 返回形状 |

**NITS（记录，不处置）**：`isTombstoned` 对非法 sid 返回 false（与冻结侧 fail-closed 姿态不一致，宿主 sid 恒 `ses_*` 不可达）；role-gate 复制了一份模型配置路径解析；`readHandoffDepthFor` 每次扫目录 O(n)；`writeOrder` 反序判红为测试注入缝（生产不变量由代码结构保证）；三组内存态为进程级（盘级 marker 兜底）。

## 4. 已知残留（如实登记）

- 探针 P2 跨 server 实例的 `session.context` 可观测性未验；P3「抛错拦截入站 prompt」未验；`create()` 返回形状未记（见 §3 #4）。
- `shell` 重定向 / `patch` 工具 / Code Mode 的 `Bun.file` 仍可绕开墓碑与冻结（继承写门八项免宣称）。
- 冻结只在 `edit` / `write` 面生效（`commit-gate` 只接墓碑读点，不接 `freePhase` 冻结）。
