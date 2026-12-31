# 审稿记录：退役顺序主题文档（`docs/architecture/rollback-retirement-order.md`）

> 日期：2026-12-31 ｜ 角色：architect（主会话）｜ 归档面：`docs/architecture/rollback-retirement-order.md`
> 关联决策：`docs/adr/ADR-rollback-manifest-enforcement.md`（M1–M10 / D5b / V16 / V18 / U1–U14）
> 关联证据：`.rddf/reviews/rollback-g1-retirement-decision.md`（§1 裁定 / §3 承接方式 / §4 增补 / **§5 勘误**）、
> `.rddf/reviews/front-pipeline-checker-coverage-rollback.md`（§⑦ 根因与出路③）

## 1 产物与性质

| 项 | 内容 |
|---|---|
| 产物 | 架构**主题文档**（当前态快照 + 顺序关系）⇒ **不承担决策**（决策在 ADR） |
| 新增 | `docs/architecture/rollback-retirement-order.md`（环序 / 每环前置 / 当前阻塞 / 解锁动作 / 机判门 / 真执行 runbook / 禁走捷径） |
| 改动 | `docs/architecture/README.md`（Doc Map 增一行；目录自检 4 md = 3 表行 + README ✓） |
| 改动 | `.rddf/reviews/rollback-g1-retirement-decision.md`（新增 §5 勘误：修订 §4 三处失实 + 登记本次并入引入的 builder 面缺口） |
| ⚠ 本轮**不改** | registry / 任何清单 / 任何实现（`.rddf/rollback/**` 属 builder 写面）⇒ 文档中的缺口是**如实登记的待办** |
| 快照基线 | commit `a1c8123`（2026-12-31） |

## 2 审查链

| 轮 | 审查者 | 档位 | 判定 | 处置 |
|---|---|---|---|---|
| 1 | oracle | 其他审查 | **REJECT** | 3 组阻断（F1 G1 终态承诺不可能成立 / F2 两态混写 + 会 `find_count=0` 的修复指令 / F3 偏离出路③时机 + 替决策者拍板拓扑）+ 机判判据表、执行通道、计数单位、箭头标签、三层分离等高影响项 ⇒ **整篇重写 + review §5 勘误** |
| 2 | oracle（复审） | 其他审查 | **APPROVE** | 逐条核验 F1/F2/F3 与全部高影响项已闭合（并做**纯内存顺序模拟**，零落盘）；给 4+2 处一行级措辞修订 ⇒ **已全部采纳** |
| 3 | critic | **arch** | **APPROVE**（`mergeable: yes`，`scope_exceeded: false`；**0 BLOCKER / 0 SHOULD_FIX / 2 NIT**） | 2 条 NIT 已采纳（见 §4） |

⚠ 预算口径：本产物的 oracle 2 轮（1 审 + 1 复审）+ critic 1 轮 ⇒ 未超「1 轮 + 复审 1 次 / critic 2 轮」上限。

## 3 第 1 轮 REJECT 的逐条闭合（oracle 第 2 轮复核）

| # | 第 1 轮指出 | 修订落点 | 复核结论 |
|---|---|---|---|
| F1 | G1 `retire[]` 只有 4 条、不含 host；而 `delete[]` 自删清单 + 删 host 的 `watch[]` 文件 ⇒ 原样执行会留下「`proving` 指向已删清单」⇒ M1/M2/M7/M10 必红；另缺评审名单 5 行清理 | 文档 §4.2 改为**如实写缺口**（不再作终态承诺）+ review §5.4 登记为**本次并入引入**的 builder 面缺口 | 闭合（并实测推演门命中） |
| F2 | 两态混写 + 边界方向写反 + 「recut 覆盖 `:106-116`」在合法路径会 `find_count=0` | 文档 §4.1 改为**两态症状对照表** + recut 口径「只锚 post-FPO 文本中仍存在的字符串」；review §5.1 勘误 | 闭合（复审内存模拟：合法路径文本问题 0，真实残留 = post-apply `:2658` 孤儿 `}`） |
| F3 | 偏离出路③（推迟到 FPO 真退役那批）+「同批」三义 + recut 目标无 SHA 且早于 A0 | 文档 §3/§4 恢复出路③时机 + 拓扑显式 A/B（**不单边拍板**）+ 「不得照搬早于 A0 的 `fdbaef7`」 | 闭合（「同批」措辞经 critic 后再收窄一次） |
| 机判判据表 | V12 / `watch` / M2 / V16⑦ / V8 / U 条目多处口径不准 | 文档 §5 逐条按代码实锚重写 | 闭合（复审逐条比对 `lib/rollback-registry.ts` / `lib/rollback-drill.ts`） |
| 执行通道 | 未区分「CLI 只做副本」与「真仓退役」；漏排空门 / `seedDrillEnv` / 非 drill 全量门 / 禁拷 `registry.json` | 文档 §4.3 runbook 6 步 + §4.3 拓扑 A/B | 闭合（critic 亦核过） |
| 计数 / 标签 / 基线 / 行序 / 外围影响面 | 13 文件 14 处单位混用；箭头方向；无基线 SHA；行序；G2 / `plan-delegate` / `role-class-write-set` 波及面 | 文档 §3 注记 + §4.2 交叉边 + 头部基线 SHA + 行序 1/2a/2b/3 | 闭合（复审对 16 份清单求 `edits.path ∩ G1.delete[]` ⇒ 命中恰好 3 份） |
| 三层分离 | 主题文档混入决策变更 | 拓扑 / `evidence` 指向两处明确留待用户/architect/builder | 闭合 |

## 4 critic 的 2 条 NIT（已采纳）

| # | 位置 | 意见 | 处置 |
|---|---|---|---|
| NIT-1 | 文档 §4.2 缺口 1 + review §5.4 | 门归因偏宽：该失效态确定触发的是 **M1 / M9 / M7**（漏了最直接命中的 **M9**），**M10 不触发**（host 债形状仍合法），M2 仅间接 | 两处均改为「M1 / M9 / M7 必红；M2 间接；M10 不触发」 |
| NIT-2 | 文档 §3 | 「README 第 5/9 条已有做法」指向不准：人工同窗顺序 `applyDrill` 的先例在**第 9 条 runbook 子项**，第 5 条是同窗 rebase 纪律 | 改为锚「README **第 9 条 runbook 子项**（顺序 `applyDrill` 先例）+ **第 5 条**（rebase 纪律）」 |

⚠ **另补一条口径提示**（critic 验证建议的产物）：`bun scripts/rollback-drill.ts .rddf/rollback/delegate-slot-kernel.json --dry-run`
在当前 HEAD **看不到** F1 缺口（只报 4 条 `retire_order_blocked`；`find_count` / `missing_file` 全命中）⇒ 它是**应用后**的 registry 状态缺陷
⇒ **只能靠人工核对**发现 ⇒ 已写入文档 §4.2。

## 5 机验证（本批）

```bash
bun scripts/rollback-registry.ts          # PASS（census: declared=0 unmanifested=1 proving=10 active=15 retired=0 exempt=3）
bun test tests/rollback-manifests.test.ts tests/rollback-registry.test.ts \
          tests/rollback-drill.test.ts tests/config-guards.test.ts   # 363 pass / 0 fail
bun scripts/rollback-drill.ts .rddf/rollback/delegate-slot-kernel.json --dry-run
# → 仅 4 条 retire_order_blocked（V16⑦：BSO 未 retired）⇒ 无 find_count / missing_file 问题
```

⚠ 本批**零机制面改动**（registry / 清单 / 实现未动）⇒ 上述为**零漂移复跑**；归档前建议再复跑一次。

## 6 交给后续批次的事项（本记录不代做）

| # | 事项 | 归属 | 阻塞于 |
|---|---|---|---|
| 1 | G1 清单 `retire[]` 增 `host-control-state-evidence-isolation` | **builder**（`.rddf/rollback/**`） | ✅ **已做（2026-12-31 builder 批）**：`retire[]` 现 5 条 |
| 2 | G1 清单补**评审名单 5 行**清理 edits（或由 architect 同批改评审文件） | builder / architect 二选一 | ✅ **已做（同批）**：走**清单 `edits`** 路径（2 条 edit，删 4 条连续块 + host 行；与 BSO / FEH 同法） |
| 3 | G1 清单补 A1 两处存活引用改写：`tests/delegate-tool.test.ts:19,327`（改经 `lib/delegate-core.ts` 的 `readPairs`/`writePairs` 写 `tombstone`）+ `tests/config-guards.test.ts:6495-6499`（`readFileSync` 循环）/ `:6467`（`dispatchToolDefinition` 调用点） | builder | ✅ **已做（同批）**：4 条 edit（2 + 2）；机验：post-rollback 模拟后 `tests/` 内对 `delegate-async` 的**存活引用归零**（余下命中仅在注释） |
| 4 | G1↔G2 `edits ∩ delete` 交叉边（G1 删 `tests/delegate-async.test.ts` 而 G2 仍编辑它；并入新增的 `tests/delegate-commit-attribution.test.ts` edit 落在 G2 `delete[]`）⇒ G1 退役同批 rebase G2 / `plan-delegate` / `role-class-write-set`（**执行前 `planDrill` 现算**） | builder | 环 2b 退役后 |
| 5 | **拓扑 A / B 拍板**（A 同窗顺序退役 FPO+BSO / B FPO 先落一个提交、BSO 在 post-FPO HEAD 上 recut） | **用户 / architect** | FPO 退役前 |
| 6 | BSO 的 **recut**（按出路③：推迟到 FPO 真退役那批；`find` 只锚 post-FPO 文本中仍存在的字符串；保留 A0 的 legacy import 回退 + `tests/delegate-plugin-load.test.ts` + 名单行删除 edit） | builder | 环 1 退役后 |
| 7 | host 条目 `proving_debt.evidence` 指向（现指其自身证据文件；同组 4 条指 G1 决策文件）⇒ 二者取一 | builder | ✅ **本批裁定：保持现状**（指其自身证据文件）—— G1 决策文件 §4/§5 已含本机制的 delta 叙述 ⇒ 交叉引用已成立；`evidence` 字段只要求「存在的普通文件」⇒ 无需改 registry |
