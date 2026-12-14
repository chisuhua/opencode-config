---
状态: "✅ **已完成并归档**（2026-12-15 归档）"
优先级: P1
revision_count: 0
---

# improvement: model-fallback-free-tier — 降级链分档：free 收尾档（额度墙后不再继续烧付费）

> 5 段草稿（Why / What Changes / Acceptance / Capabilities / Impact）。planner 产出。
> **实施状态**：✅ **已归档**（2026-12-15）⇒ `openspec/changes/archive/2026-12-15-model-fallback-free-tier/`；验收报告 `.rddf/reviews/model-fallback-free-tier-verify.md`（verdict **pass**，第 2 轮；第 1 轮曾判 needs-revision —— 见报告 §4/§8）。
> 逐条验收：**以归档 change 的 `proposal.md` AC 表为准**（AC1–AC16；本文件不复述判据）。
> 决策：`docs/adr/ADR-model-fallback-handoff-tier.md`（**Proposed**，2026-12-14；metis 1 轮 + oracle 2 轮 + critic 4 轮，BLOCKER 全闭并经复审验闭合）
> 规格：`.rddf/reviews/model-fallback-handoff-spec.md`（落地登记清单 + 判据全表 A/B/C/D/E/F 六组）
> 审稿报告：`.rddf/reviews/model-fallback-handoff-arch-review.md`
> 逐条验收：**以 `openspec/changes/archive/2026-12-15-model-fallback-free-tier/proposal.md` 的 AC 表为准**（本文件不复述判据）
> planner 审查：metis 1 轮（**19 条 finding 已逐条处置**，记录见文末「§7 metis 处置记录」）
> ⚠ **本 change 是「两刀」的第一刀**：`model-fallback-free-tier`（本条，A）｜`model-fallback-handoff-tier`（B+C，见 `.rddf/improvements/model-fallback-handoff-tier.md`）。切点依据见「§ 范围 · 切点依据」。

## 架构依据

`model-fallback` 是本仓唯一的模型降级机制（`plugins/model-fallback.ts` 挂 `session.hook("retry")` → `lib/model-fallback-core.ts:310` `planRetry` → `plugins/model-fallback.ts:182` `switchModel`）。链是**一条线性候选序列**（`buildChain`，`lib/model-fallback-core.ts:102`）：链头 = 失败时正在用的模型，其余来自 `model-fallback.json` 的 `chains`。

问题：当前模型因**付费额度耗尽**硬不可用时，换到链上下一个付费候选只是把同一堵额度墙往后推；上下文继续增长，长任务继续消耗付费额度。

ADR 的解法是把链分两段 —— **free 段**（免费模型）与既有**付费段**（D1）；但**两刀必须切在 free 段与付费段之间**，因为：

1. **分类器修正与 free 段不可拆**：D2 要求把 `quota exceeded` 从限流类移入额度类（否则额度耗尽落 `rate-limited` ⇒ 永远进不了 free 段，事实 3）；而该修正**独立于 free 段生效** ⇒ 回滚等价性只在**两者同批撤销**时成立（规格 A13）⇒ 一个 change 内必须同批。
2. **B+C 依赖 A 的段边界**：交接的「按位置」规则（D2：已在 free 段内则不回落付费段）需要组链结果携带段边界（`freeEnd`）⇒ B 依赖 A；**A 不依赖 B** ⇒ A 可独立交付、独立回滚（删掉 `free` 段 ⇒ 有效链与今天逐字相同，D1）。
3. **额度保护优先于会话接力**（用户诉求的优先级）：free 档这一半是「额度墙后不再继续烧付费」，**独立可判**；交接那一半是「干净上下文接力」，风险面大得多（建会话 / 动租约 / 改身份分区 / 写门手术）。

## 范围

**In Scope**

1. **free 段**：配置新增独立顶层 `free` 段（按 agent）＋ 组链产出**段边界** ＋ 按错误类选段（硬不可用先 free；瞬时 / 普通 429 跳过 free；已在 free 段内不回落付费段）＋ 两态返回（段耗尽 ≠ 全链耗尽）。
2. **分类器修正**：`quota exceeded` 移入额度类、`insufficient[ _-]?quota` / `credits` 一并收编（三种额度写法落**同一**档位）；注释同批改写。
3. **配置迁移**（**生死项**，见下）：把 `model-fallback.json` 的 `chains` 里 **19 处** free 模型（10 个 agent）**移入** `free` 段。
4. **free 段独立计数**：不吃付费链的换链预算。
5. **仓内登记**：catalog 存活守卫覆盖 free 段（collector + `refs_digest` + 判别力负例）＋ 回滚登记表条目（解除当前基线红）＋ `.gitignore` 登记 ＋ 巡检映射 ＋ 文件集合守卫 ＋ 手册同步。

**Out Scope**

1. **交接、墓碑、租约改指、治理面冻结** —— 属第二刀 `model-fallback-handoff-tier`（B+C）。
2. **不判定「free 段是否真的免费」**（无价格元数据；由配置语义保证，写在手册里）。
3. **免费档模型选型 / 质量提升**（上游下架与额度窗口是既有运维面，不在本 change）。
4. **plan 侧会话交接**（用户已定：交接只给主会话 build）。
5. **跨 server 实例的一致性**（`ADR-front-multi-backend` D11.3 已记录「进程内 execution 表 ⇒ 跨实例不可靠」的同类前车之鉴）。
6. **长期审计留存**：handoff 材料按 TTL 清理且不入库 ⇒ **不承担事故长期取证职责**。
7. **不改 `prompts/build.md`**（⇒ 规格 §1 第 10 条「5 份回滚清单锚点刷新」的成本**不发生**）。
8. **不改 `opencode.jsonc`**（那是 `model-fallback-single-source` 的领土）。

### 切点依据（为什么切两刀，而不是三刀或一刀）

| 候选切法 | 结论 | 理由 |
|---|---|---|
| 自由切三刀（档位 / 交接 / 冻结） | ❌ 不可行 | ① 分类器与 free 段不可拆（同上 1）② 写门手术（`WriteCheckInput` 扩展 + 两个调用点）**同处一个判定点**，拆开要把同一处改造做两次 ③ 三刀不是真粒度（交接与冻结共用墓碑/冻结标记的生命周期） |
| **A \| B+C（本决策）** | ✅ **采纳** | 分类器与 free 段同批（A 内部）；写门手术整体留在 B；B 依赖 A 的段边界、A 不依赖 B；A 独立可交付可回滚 |
| 全量一个 change | ❌ | 判据量翻倍、共享文件（`lib/role-policy.ts` / `lib/role-lease.ts` / `lib/role-identity.ts` / `plugins/role-gate.ts` / `plugins/commit-gate.ts`）跨刀改动 ⇒ 两次回滚清单实质改动 ⇒ 既有 `model-fallback` active 条目被两次拉回 `proving` |

## Why

**用户真实意图的两半，风险不对称**（参考 `.rddf/improvements/model-fallback-runtime-e2e.md` 的两半风险表形式）：

| 面 | 问的是 | 今天的状态 | 本 change 交付哪一半 |
|---|---|---|---|
| **正向** | 额度墙之后还烧不烧付费额度 | 烧（链只是往后推一格） | ✅ **本 change**（free 段） |
| **负向** | 不该切的时候会不会乱切 | 零运行时证据（误切比不切更伤用户） | 本 change 把误切面**收窄**到「硬不可用类」（D2 的按类选段 + 载荷表） |

其余动因（**不作为本 change 的判据**，否则会被写成不可测的填充条款）：

- **省 token**：该机制**只在额度墙触发**，平时零收益 ⇒ 不写进 Why 的收益口径。
- **夜间无人值守连续性**：由第二刀（交接）承接；本 change 不产生新的 permission ask 面（只换模型，不换会话 ⇒ 权限面不变）。
- **事故可复盘**：本 change **不承诺**长期审计留存（见 Out Scope 6）。

## What Changes

1. **`model-fallback.json` 配置形状**（D1）：新增独立顶层 `free` 段（按 agent）。**段归属由组链来源决定，不新增配置字段**（配置里写 `tier` 会让「free 与 paid 混排时谁先」变成隐式规则）。
2. **配置迁移（生死项）**：现配置的 `chains` 里有 **19 处** free 模型分布在 **10 个 agent**：

   | agent | 现 `chains` 中的 free 模型 |
   |---|---|
   | `build` | `opencode/deepseek-v4.1-flash-free`、`opencode/mimo-v2.6-flash-free` |
   | `plan` / `front` / `critic` | `opencode/deepseek-v4.1-flash-free` |
   | `explore` / `librarian` / `title` / `context-builder` | `commandcode/stealth/glyph-cluster:free`、`opencode/deepseek-v4.1-flash-free`、`opencode/hy4-flash-free` |
   | `general` / `plan-worker` | `opencode/mimo-v2.6-flash-free` |
   | `oracle` / `metis` | （无 ⇒ 这两个 agent **无 free 档**，行为与今天一致） |

   ⇒ **必须从 `chains` 移除、迁入 `free`**：D1 的去重规则是「**以付费段归属为准**（free 段的副本被丢弃）」⇒ 若不迁移，同一模型会先被 `chains` 占用 ⇒ **free 段被整段吃空 ⇒ 功能静默为零，而 fixture 单测全绿**。迁移映射「哪些模型算免费」**不可机判**（无价格元数据）⇒ 一次性人工登记于本表，**不写成自动判据**。
3. **档位语义**（D2）：按错误类选段 —— 硬不可用（额度耗尽 / 401·403·404 / model-not-found / variant-unavailable）⇒ 先 free 段；瞬时（5xx / 网络）与普通限流（429）⇒ **跳过** free 段；**已在 free 段内** ⇒ 瞬时错误优先在 free 段内换候选 / 延长退避，**不回落付费段**。落地面 = `nextAvailableIndex` 增「候选段是否可选」入参 + **两态返回**（段耗尽 ≠ 全链耗尽）。
4. **分类器修正**（D2 + 载荷表）：`quota exceeded` 从 `RATE_LIMIT_PATTERN` 移入 `SUBSCRIPTION_PATTERN`；`insufficient[ _-]?quota` / `insufficient[ _-]?credits` 一并收编。⚠ `lib/model-fallback-core.ts:196-197` 的现注释印「`RATE_LIMIT_PATTERN` **只认** `quota exceeded` / 两边不要互相添加对方的词根」⇒ 与改后行为相反 ⇒ **注释同批改写**（否则代码注释在教错误规则）。
5. **free 段独立计数**（D3）：free 段的尝试不占付费链的换链预算（`chain.length * 2`）。⚠ 冷却键仍是**模型级** ⇒ 同一模型在 free 段失败会让它在付费段也被跳过（已知副作用，如实登记）。
6. **`parseConfig` 显式解析 `free` 段**（否则**未知键静默忽略** ⇒ free 段静默不生效）；「某 agent 是否配置了候选」的判定改为 **`chains ∪ free` 任一非空**（修 `plugins/model-fallback.ts:129` 的 early return 语义）。
7. **仓内登记**（规格 §1）：catalog 守卫的 `collectChainRefs` 增读 `free` + `refs_digest` 重算 + 判别力负例 ｜ 回滚登记表条目（解除当前基线红）｜ `.gitignore` ｜ 巡检映射 ｜ 文件集合守卫 ｜ 手册同步 ｜ 分类器注释。

## Acceptance

**逐条验收以 `openspec/changes/archive/2026-12-15-model-fallback-free-tier/proposal.md` 的 AC 表为唯一真源**（AC1–AC16）—— 本文件不复述判据（复述 ⇒ 两份必然漂移）。

本 change 的 AC 覆盖三组（规格 §2.1 / §2.5）：**链与档位**（A1–A13）｜**配置迁移**（真实配置下的判别力负例）｜**登记与回归**。

## Capabilities

1. **额度墙后的免费收尾档**：付费额度耗尽 ⇒ 先落该 agent 的 free 候选（免费档）完成在飞轮次的收尾，而不是继续烧付费额度。
2. **按错误类的档位选择**：只有「硬不可用」进 free 段；瞬时抖动与普通限流维持原地退避（不误切弱模型）。
3. **可回滚的档位开关**：删掉 `free` 段 ⇒ 有效链与今天**逐字相同**（无需数据迁移）。
4. **档位边界的机读可判性**：组链结果携带段边界 ⇒ 「当前模型是否在 free 段内」可判 ⇒ 位置规则可机判。

## Impact

- **正面**：付费额度耗尽时不再「换一个付费模型接着烧」；免费档模型被上游下架的影响面从「链尾可选」变成「链首可选」（更早暴露）；catalog 守卫覆盖 free 段 ⇒ 死 id 在**解析期**被拦住（此前 free 模型不在守卫面）。
- **连带成本**：
  ① **回滚清单实质改动** ⇒ 既有 `model-fallback` active 条目被同批拉回 `proving` ⇒ 须撤 `last_drill` + 重跑隔离副本演练 + 回填（成本真实，不隐藏）。
  ② **配置迁移是人工的**（哪些模型算免费不可机判）⇒ 迁移表登记在本文件；迁移漏做 ⇒ 功能静默为零（AC10/AC11 的两条负例专治此项）。
  ③ **分类器修正独立生效**：即使 free 段未交付，`quota exceeded` 的分类也会变（限流 ⇒ 立即换链）⇒ **两者必须同批上线**（AC8 的三写法同档 + 规格 A13 的回滚等价性）。
- **风险**：误触发面 —— `quota exceeded` 常见于**按分钟速率配额**（本可退避重试）⇒ 移入硬失败类会跳过退避重试。取舍：**宁可误触发进 free 段，不可漏触发**（漏触发的代价 = 继续撞额度墙）。
- **不做**：长期审计留存、free 档模型选型、plan 侧交接、跨 server 实例一致性。

## §7 metis 处置记录（metis 1 轮，19 条 finding 逐条）

| # | finding | 处置 |
|---|---|---|
| 1 | 隐藏意图：额度保护优先于会话接力 | ✅ 写入「Why 的两半风险表」+ 切点依据第 3 条 |
| 2 | 隐藏意图：省 token 只是顺带 | ✅ 写入 Why「不作为判据」 |
| 3 | 隐藏意图：夜间无人值守（交接路径不得产生新 ask） | ✅ 归第二刀；本 change 只换模型不换会话（权限面不变） |
| 4 | 隐藏意图：事故可复盘 | ✅ 写入 Out Scope 6（**不承诺**长期留存） |
| 5 | 隐藏意图：不要让免费档长期干正事 | ✅ 归第二刀（free 档停留上界是**架构决策** ⇒ 登记为 architect backlog，见第二刀 improvement） |
| 6 | 歧义：切两刀 vs 一刀 | ✅ 采纳 A\|B+C（切点依据表 + 不可拆三条硬约束） |
| 7 | 歧义：free 档与交接是否同一 change | ✅ 拆开（A 的验收 = 「额度墙后不再烧付费」，可机判） |
| 8 | 歧义：AC 里该不该含探针项 | ✅ 本 change 无探针项；探针门归第二刀（不勾选 + 终止 token） |
| 9 | 歧义：与 `model-fallback-single-source` 的关系 | ✅ 顺序约束写入第二刀 proposal（它必须先归档；其 AC3「`model-fallback.json` 逐字未变」与本 change 互斥） |
| 10 | 歧义：冷却候选是否参与「付费段下一候选」 | ✅ 第二刀 AC7 钉死：沿用既有链推进语义（**跳过冷却中的候选**） |
| 11 | 歧义：「停工」的手段未定义 | ✅ 第二刀 AC 只断 D10 的两条可判项（不接新 prompt + 写被拒） |
| 12 | 歧义：`handoff.enabled` 缺省 false 的「完成」语义 | ✅ 第二刀 AC 区分「机制存在且单测覆盖」与「仓内启用（缺省 false）」 |
| 13 | 歧义：free 档无交接会话的退出条件 | ✅ 登记为 architect backlog（架构决策，planner 不拍板） |
| 14 | 歧义：条件式登记项（改不改 `prompts/build.md`） | ✅ **决定不改** ⇒ 规格 §1 第 10 条成本不发生（写入 Out Scope 7） |
| 15 | slop：把规格 63 条判据搬进 proposal | ✅ 只搬 feature 级 AC（16 条），细节引用规格分组 |
| 16 | slop：AC 表 + 勾选镜像双份 | ✅ 单表（proposal 的 AC 表为唯一真源） |
| 17 | slop：条件句 / 「确保兼容」/ 「同步更新文档」/ 「避免竞态」/ 决策驱动 AC / 产物当 AC / 探针打勾 | ✅ AC 写法规范写入第二刀 proposal；本 change 的 AC 全部是可观察后果 |
| 18 | 缺失 AC：**配置迁移不变量**（19 处 / 10 agent；负例两条） | ✅ 升为 **feature 级 In Scope**（What Changes 2 + AC10/AC11）—— 本 change 的生死项 |
| 19 | 缺失 AC：真实配置下的档位落点（fixture 不能替代） | ✅ AC14 |
| 20 | 边界：基线已红（M1） | ✅ **实测确认**：`bun test tests/` = 1708 pass / 1 skip / **1 fail**（`[M1] ADR 未被 registry 覆盖`）⇒ AC1 写成「基线红 → 绿」 |
| 21 | 边界：共享 manifest 的连带成本 | ✅ 写入 Impact 连带成本 ① |
| 22 | 边界：`quota exceeded` 移类的独立行为面 | ✅ 写入 Impact 连带成本 ③ + AC8 |
| 23 | 边界：planner 写集限制（不能写 ADR / reviews / tasks / 配置） | ✅ 配置迁移与登记全部写成**实施任务**（AC），不是 planner 产出 |
| 24 | 边界：`add-improve` 的 theme 匹配必然失败 | ✅ **不伪造 `**主题**`**；本仓 house 格式无该字段；A6 守卫（`状态` + `优先级` frontmatter、散文状态行在前 15 行）已满足 |
| 25 | 边界：ADR Status=Proposed | ✅ 头部写明「实施前置 = ADR 转 Accepted」 |
| 26 | 边界：探针不可测项的写法 | ✅ 第二刀探针门章节（token + 不可用时的宣称面收缩动作） |
| 27 | 边界：新增 `handoff_dispatch` 是否撞工具名守卫（**该点 metis 因权限拒绝未核实**） | ✅ 登记为第二刀的**实施期检查项**（AC19 巡检映射 + 人工复核），不假装已核实 |
