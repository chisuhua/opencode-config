# Tasks — model-fallback-handoff-tier

> 实施计划：`.rddf/plans/model-fallback-handoff-tier.md`（TDD 5 步）；判据真源：`proposal.md` 的 AC 表 + 探针门。
> 探针门：**已过**（`.rddf/reviews/handoff-probe.md`）。

## 阶段 0：写门（最安全关键面，先做）

- [x] T1 `WriteCheckInput` 增 `sessionID` / `stateRoot` + `decideWrite` **最前**的墓碑读点（命中 ⇒ `edit`/`write` 拒、读放行）
- [x] T2 收尾态：治理面路径在 `edit`/`write` 面拒、非治理面放行（`freePhase` 标志，落地缝 (a)：`denyAll` 与治理面分支之间）；**`patch` 面成功**为已知洞负例
- [x] T3 两个生产调用点补传（`plugins/role-gate.ts` + `plugins/commit-gate.ts`）⇒ C18 / C19

## 阶段 1：交接核心（`lib/handoff.ts`）

- [x] T4 三个落点 + 材料 JSON（两次写：骨架含 `handoff_depth`，`create` 后回填 `to_session`；`governance_tasks` 必存在）
- [x] T5 两阶段提交 + 补偿（写序固定 ① `role.json` 分区 → ② 改指 claims；崩溃窗口 fail-closed；反序判红）
- [x] T6 分区写入函数（读-改-写 + `tmp+rename` + 锁内；**不得**复用 `writeRoleSession`）
- [x] T7 幂等 / 谱系深度 ≤ 2 / 频率上限 / 尝试次数上限 2（marker **不删文件**，只释放持有者 + `attempts` 不归零 +1）
- [x] T8 交接可行性预检（6 项）+ 冻结四终态（成立 / 确定不会发生 / 超时 / 离开 free 段 ⇒ 一律**删除**标记文件）

## 阶段 2：宿主接线

- [x] T9 插件：free 档切换 → 预检 → 冻结 → 注入收尾指令 / idle 兜底（**必须先判收尾态** —— 探针：idle 对每个会话都触发）
- [x] T10 `handoff_dispatch` 工具注册（`ctx.tool.transform`，先例 `plugins/delegate.ts`）

## 阶段 3：登记、文档、演练

- [x] T11 `lib/handoff.ts` 进 `EXPECTED.lib` + `map_cases`
- [x] T12 配置 `handoff` 段（`enabled` 缺省 false / `confirmTimeoutMs` / `freezeTimeoutMs`）
- [x] T13 `.gitignore` 四目录 + `git check-ignore` + `git status` 干净
- [x] T14 `host-write-inventory` 四行（登记 ≠ 闭合）+ 手册同步
- [x] T15 回滚清单（`delete[]` / `edits[]`）+ 撤 `last_drill` + 退 `proving` ⇒ 演练 PASS ⇒ 回填转 `active`
- [x] T16 全量回归 + 提交

## 遗留（不在本 change）

- [ ] `backlog: free-tier-stickiness-bound`（free 档粘滞上界 = 另一条决策 ⇒ architect 另立 ADR；已在 ADR 已知边界登记）
- [ ] critic SHOULD_FIX #1 / #3（ADR/规格口径澄清：default-general 继承语义；D10 停工第 ① 条宣称面收窄）⇒ 见 `design.md` §3，归 architect（builder 不改决策正文）
- [ ] critic SHOULD_FIX #4（补探针记录 `ctx.session.create` 返回的 parentID / location / permissions 形状，V13）⇒ 见 `design.md` §3
