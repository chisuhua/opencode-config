---
状态: "已实施（2026-12-05） · 主体达成；残留 ①②③ 已于 2026-12-05 同批闭合（见 §10）"
优先级: P2
---
# improvement: rddf-status-improvement-status-mismatch — `rddf status` 的 improvement 状态列失真

> 5 段草稿（Why / What Changes / Acceptance / Capabilities / Impact）。
> 来源：`rollback-manifest-find-narrowing` 收尾时的 `rddf status` 核查（2026-11-24）。
> 关联 change：**尚未立项**（`backlog: rddf-status-improvement-status-mismatch`）。
> ⚠ **跨仓**：判定逻辑在产品侧 `rdd-workflow` 仓（`_lib/dashboard/improvement_status.py`）⇒ 修它**不属于本仓**；
>   本仓侧只能做「止血」（加 frontmatter）或登记（本条）。
> 执行路径：**跨仓 change**（rdd-workflow 仓）⇒ 需 oracle → critic。

## Why

`rddf status` 的 **improvement 区**与本仓的事实**不一致**：

| 输出 | 实测（2026-11-24） | 判定 |
|---|---|---|
| `Total pending: 9` | 其中 **2 项已终结**仍在池中 | ❌ 失真 |
| `STATUS` 列全「待讨论」 | 连**今天刚标「已实施」**的 `rollback-drill-replace-pattern`、以及**已归档**的 8 项也显示「待讨论」 | ❌ 失真 |
| `PRI` 列全 `-` | 本仓的优先级散在正文（`⚠ 优先级：**P1**`），无统一字段 | ❌ 失真 |
| `front-agent-redesign` 标「待讨论」 | 它有 **3 条未实测判据**（AC14/AC15/AC17）+ 1 条判据需改（AC9）⇒ 应是「部分闭合」而非「待讨论」 | ❌ 标签不准 |
| **Active changes** 区 | 1 个活跃（`subagent-contract-critic-reeval` 0/14），归档后已正确排除 | ✅ **正确** |

**根因 = 两套口径**：

| 侧 | 读什么 | 判定位置 |
|---|---|---|
| **本仓** | **正文**的 `> **(实施状态\|状态)**` 行（头部 15 行窗口） | `tests/config-guards.test.ts::isClosedImprovement`（`:69-78`；消费点 `:3142` / `:3302`） |
| **rddf CLI** | **frontmatter** 的 `状态:` 字段（缺失 ⇒ 「待讨论」） | `rdd-workflow` 仓 `_lib/dashboard/improvement_status.py`（`_TERMINAL_MARKERS` / `_OPEN_MARKERS`） |

⇒ 本仓的 improvement **没有** `状态:` frontmatter（本仓惯例 = 5 段无 frontmatter）⇒ CLI 一律判「待讨论」
⇒ **已归档 / 已实施的事项继续留在待办池里** ⇒ 待办池失真 ⇒ 「下一步做什么」被误导。

⚠ 与 `add-improve` skill 的 **HARD-GATE** 有关：它要求 **YAML frontmatter + 7 段**（本仓既有 improvement 全是 5 段无 frontmatter ⇒ 本仓走**内置流程**）⇒ 「加 frontmatter」这条修法与既有 skill 约定**存在形态冲突**，需要先裁决。

## What Changes

**优先（口径统一在工具侧 ⇒ 本仓零改动）**：

1. **rddf CLI 支持两处来源**（推荐）：`状态` 取 **frontmatter `状态:` 优先**，**回落到正文**的 `> **(实施状态|状态)**` 行（取头部 15 行窗口，与本仓 `isClosedImprovement` 同口径）⇒ 两个仓都认。
2. **`rddf status` 的 PRI 列**：若 CLI 要显示优先级 ⇒ 需要**统一字段**（frontmatter `优先级:`）⇒ 本仓须补该字段（31 个文件）⇒ **与 1 一起裁决**，否则维持 `-` 但**在表头标注「未登记」**（不假装有值）。

**次选（本仓侧止血，不改 CLI）**：

3. 给**已终结**的 improvement 补 frontmatter `状态: 已归档` / `已实施` ⇒ CLI 能把它们移出待办池。
   ⚠ **可行性已核**：本仓 `isClosedImprovement` 的两个消费点都用 `slice(0, 15)` ⇒ 加 3 行 frontmatter 后状态行仍在窗口内（今天是第 5 行 ⇒ 挪到第 8 行）⇒ **不破坏本仓既有守卫**。
   ⚠ **代价**：形态不一致（部分有 frontmatter、部分无）⇒ 需同时裁决 `add-improve` HARD-GATE 与本仓惯例的关系。

## Acceptance

- [ ] `rddf status` 的 `Total pending` **不含**已归档 / 已实施的 improvement（本仓当前有 **2 项**已终结项在池中 ⇒ 修后应消失）；
- [ ] `STATUS` 列对已终结项显示 **「已归档」/「已实施」**（不是「待讨论」）；
- [ ] `front-agent-redesign` 显示**「部分闭合」**（它有 3 条未实测判据 + 1 条判据需改 ⇒ 不是「待讨论」，也不是「已闭合」）；
- [ ] 若 PRI 列仍为 `-` ⇒ 表头**显式标注「未登记」**（不许让空值看起来像「无优先级」）；
- [ ] **本仓既有守卫不退化**：`bun test tests/` 全绿（`isClosedImprovement` 的两个消费点行为不变）⇒ **负向验证**：把某 improvement 的状态行挪到第 16 行以外 ⇒ 本仓守卫**不应**因此翻转（头部窗口口径）⇒ 两个口径的窗口一致；
- [ ] 修法若选「加 frontmatter」⇒ 同步裁决 `add-improve` HARD-GATE 与本仓 5 段惯例的关系（**形态冲突不能留成隐雷**）。

## Capabilities

- **MUST**：待办池**不混入**已终结事项（否则「下一步做什么」被误导）。
- **MUST**：两个口径（本仓守卫 / CLI）对同一文件的**关闭判定一致**。
- **MUST NOT**：为了让 CLI 认而**改动本仓的守卫判据**（`isClosedImprovement` 是「什么算漂移」的判据本身）。
- **MUST NOT**：把 `front-agent-redesign` 标成「已闭合」（它有未实测判据）。

## Impact

| 面 | 影响 |
|---|---|
| **rdd-workflow 仓**（`_lib/dashboard/improvement_status.py` + `renderer.py`） | 判定来源改为「frontmatter 优先 + 正文回落」⇒ 需该仓的 oracle → critic（跨仓治理面） |
| 本仓 `.rddf/improvements/**` | 仅在选「加 frontmatter」时受影响（已终结项 ~10 个 + PRI 字段）⇒ 形态变更需裁决 |
| 本仓 `tests/config-guards.test.ts` | **零改动**（`isClosedImprovement` 不动）⇒ 负向验证只需证明窗口口径一致 |
| `rddf status` 的用户 | 待办池变准 ⇒ 「下一步做什么」的依据变准 |

---

## §9 裁决记录（2026-11-26）：**不按现规格立项**，re-scope 为「模板侧默认字段」，**登记但承诺时点**

> 来源：路线图 `.rddf/roadmap/test-debt-e2e-followup.md` 任务 **C4**；用户决定 = **B（登记不承诺时点）**。

**为什么不按现规格立项**：原规格「improvement 正文里的 change 指针已归档 ⇒ 视为 terminal」会把审计**亲手抓到的 3 个反例自动化**（`adr-front-knowledge-librarian-whitelist-annotation` / `cross-repo-check-trigger-in-agent-checklist` / `delegate-base-resolved-return` —— 表面已完成、实际未完成）⇒ 真待办在**无人核 Acceptance** 的情况下被移出视野 ⇒ **比不做更差**。front-matter 约定恰恰把「人核一遍」留在环路里 ⇒ 这是**特性不是成本**。

**re-scope 后的目标（产品侧 `rdd-workflow` 仓）**：只做「**模板侧默认字段**」—— `add-improve` / proposal 模板产出即带 `状态` + `优先级`（增量侧的持久解）。**不做**「按正文指针自动判 terminal」。

**本仓侧已自闭环（不等产品侧）**：
- 存量止血 = `improvement-pool-status-frontmatter`（2026-11-25 已完成，pending 10 → 7）；
- 增量守卫 = `tests/config-guards.test.ts` 的 A6（22 份祖父名单冻结 + 名单外缺字段即红）。

**登记状态**：**已决、未承诺时点**（用户 2026-11-26 决定）。触发重估 = **产品侧下一次模板修订批**。本条因此保持 `状态: 未立项`，但**不再是「待讨论」**——它是一个已定方向的跨仓 backlog，不是等裁的提案。
> **2026-12-05 更新**：触发条件已到（产品侧模板已带默认字段）⇒ 本条转 **`已实施`**，判定与残留见 §10。上方「保持 `状态: 未立项`」是**当时的登记态**，不再反映现状。

---

## §10 关闭记录（2026-12-05）：判定 **已实施**

> 触发：改进池逐项复核（复核时 `rddf status` 待办池 9 份，本条移出后 **8 份**）。本节只记**终态判定 + 证据 + 残留去向**；上方 §Why / §Acceptance 的原始记述**不回改**（本仓惯例：历史判据不回改），过期处按本节订正读。

**§Why 的三大症状实测消失**（以本机 `rddf status` 输出为准）：

| 症状 | 实测（2026-12-05） | 达成机制 |
|---|---|---|
| `STATUS` 列全「待讨论」 | 显示 `未立项` / `待审查` / `部分闭合` / `待实施` / `规划输入` | 产品侧 `_lib/dashboard/improvement_status.py::classify_improvement_status()` 按 **frontmatter 前导标记**分类（`TERMINAL_MARKERS` / `_OPEN_MARKERS` / `_PARTIAL_MARKERS`） |
| `PRI` 列全 `-` | 显示 P1 / P2 / P3 | `_lib/dashboard/__init__.py:862` `priority=entry.get("priority") or entry.get("优先级")`（中英双键） |
| 已终结项仍留在待办池 | 池 = **8 份**（本条移出后），逐份复算全部非终态；**34 份**终态项已移出 | 本仓 `improvement-pool-status-frontmatter`（2026-11-25 已实施）+ 26 份终态标记补齐（本仓 commit `a7acaed`，`rddf status` 诊断 26→0）+ 增量守卫 A6（`tests/config-guards.test.ts:5042`） |

**§9 的 re-scope 目标已兑现**：产品侧 `add-improve` 模板产出即带默认字段 —— `skills/add-improve/SKILL.md:122` `priority: P1` + `:126` `状态: pending` ⇒ 「模板侧默认字段」这条增量侧持久解到位，本条无须再等产品侧。

**原判据与实际落地形态的差异（如实记，不追认成「按推荐路径完成」）**：§What Changes 的首选（CLI 支持「frontmatter 优先 + 正文回落」**两处来源**）**未实施** —— 产品侧选了 **frontmatter 单一真源**，另把「同名归档」只用于**只读诊断**（`__init__.py:802-845` 的 `status_diagnostics`，kind = `missing` / `stale`），**不**用它翻转 terminal 判定 ⇒ §9 的边界「不做按正文指针自动判 terminal」**未被越过**。⇒ 本条是按 **次选（本仓侧止血）+ §9 re-scope 后的模板侧** 达成的。

**订正（正文过期处）**：`:33`「本仓的 improvement **没有** `状态:` frontmatter」= **已过期**，实测 **42/42** 份均带 `状态:` 与 `优先级:`。

**§Acceptance 逐条判定**（6 条，实测口径）：

| AC | 判定 | 依据 |
|---|---|---|
| 1 `Total pending` 不含已终结项 | ✅ | 池 8 份复算全非终态；终态 34 份不在表内 |
| 2 `STATUS` 列对已终结项显示终态字样 | ✅ **达成形态与原判据不同** | 已终结项是**整体移出** pending 段（不再出现该行），而非「出现但显示终态」⇒ 比原判据更强 |
| 3 `front-agent-redesign` 显示「部分闭合」 | ✅ | 实测该行 STATUS = `部分闭合`（命中 `_PARTIAL_MARKERS` 的子串规则） |
| 4 PRI 为 `-` 须标注「未登记」 | ✅ **条件不触发** | PRI 显示 P1/P2/P3 |
| 5 本仓守卫不退化（`bun test tests/` 全绿） | ✅ | 实测 **1497 pass / 1 skip / 0 fail**，`bash scripts/check-upstream-anchors.sh` 31/31，`bash tests/verify_record_discipline.sh` OK |
| 5 的「负向验证」（窗口口径一致） | ✅ **已补（2026-12-05 同批）** | 该子句要求改探针验证散文窗口，本质是**两口径同源**问题 ⇒ 与残留 ① 同批做才有意义。实测：8 支逐支变红演练（每支「红且失败信息指向预期断言」）+ 还原后全绿（见下「残留 ① 的闭合记录」） |
| 6 形态冲突须裁决、不留隐雷 | ✅ **以「不校验段数」消解** | A6 只判 `状态` / `优先级` **两键存在** ⇒ 本仓 5 段与产品侧模板 7 段**两轨并存且都过守卫**；冲突不再靠约定兜，改由守卫口径消解 |

**残留 —— 三条均已闭合**（即 `.rddf/reviews/improvement-pool-review-2026-12-01.md` §三·7 的 P0 第 2、3 条，对应其 §四 第一梯队第 2 项；**①② 于 2026-12-05 同批闭合**（落地形态 = 该审查报告建议的「单独立项」的等价物：本批直接把守卫改成同源 + 闭集），**③ 已随前一批闭合**）：

1. ~~**本仓守卫与 CLI 仍两套口径**~~ ⇒ **已闭合（2026-12-05 同批）**：守卫判「已关闭」改为**与 CLI 同源** —— 读 frontmatter `状态:` 的**前导标记**（词表 = 产品侧快照 `4a883757`，与 `docs/guard-authoring.md` §9.2 表用**集合相等 + 精确计数 + core anchors** 断言绑定；§9.2 表是**投影**，守卫真源在 `tests/config-guards.test.ts` 的常量里）。三条路径**并集**、顺序有意：**① 归档指针（机械核，前置 ⇒ 不被短路）→ ② frontmatter 终态 → ③ 散文兜底（不许有独占消费者，由等价棘轮钉住）**。
   - **实测（2026-12-05，42 份）**：守卫判已关闭 **34** 份 = CLI 判终态 **34** 份 ⇒ **单向分歧 23 → 0**；等价棘轮 **0** 反例；散文分支已从「11 份的唯一依据」降为「fallback」。
   - **变红演练**：8 支逐支注入（§9.2 缺词 / §9.2 解析失败 / 两边同删词 / partial 语义被改 / 取值落词表外 / 散文关+frontmatter 开 / 声称归档无可核路径 / 已归档却非终态）⇒ **每支红且失败信息指向预期断言**，还原后全绿。
   - ⚠ **已知面（登记在案，不闭合）**：`已实施`/`已落地` 等**不声称归档**的终态词仍是**语义式关闭**（无机械核）；反伪造只覆盖「标记域」（`已完成并归档`/`已归档`）；指针只验「可解析」不验「是本条自己的 change」；**产品侧改词表不会自动同步本仓**（跨仓 ⇒ 不可机械核 ⇒ 兜底动作 = §9.2 的 `rddf migrate-improvement-status`）。
2. ~~**`状态:` 取值无闭集守卫**~~ ⇒ **已闭合（2026-12-05 同批）**：新增「取值闭集」机判 —— 每份 improvement 的 `状态:` 必须命中三张表（terminal / open / partial），**unknown 判红**（**刻意严于 CLI** 的兜底：CLI 落 unknown 只是留在池里，本仓判红 ⇒ 漂移必须被看见）。池内唯一越界取值 `model-fallback-runtime-e2e` 的 `待实施` 已改为词表内字面 `未立项（已定方案，待实施探针）`（前导命中 open）；⚠ **该条本身仍未实施**（实测 17 条 `- [ ]` 全未勾、无 `.rddf/reviews/model-fallback-runtime-probe.md`、e2e 日志 `test_model_fallback_runtime.bats=not_run`、无 openspec change 目录）⇒ 该值只表示「在池内、未立项」。
   - ⚠ **跨仓遗留（本批不做，已登记）**：产品侧 `add-improve` 模板默认写 `状态: pending`（`skills/add-improve/SKILL.md:126`，同样不在词表内）⇒ 建议产品侧把 `待实施` / `pending` 加进 `_OPEN_MARKERS`；另可选：把「§9.2/守卫常量 ↔ 产品侧三张表」的 diff 做进 `scripts/cross-repo-check.sh`（退出码沿用 `0/1/2/3`：`2` = 漂移、`3` = 环境不满足）。
3. ~~**`docs/guard-authoring.md` §9.2 的词表已漂移**~~ ⇒ **已闭合（2026-12-05 前一批）**：快照锚 `fdb5a207`（2026-12-01）之后产品侧 `4a883757` 新增终态词 `已拒绝`，本仓 terminal 行曾缺它 ⇒ 现已补入该词（命中串 + label 两处），并把 §9.2 的快照锚改指 `4a883757`。

**终态字面为何选 `已实施`**：本条**从未立项**（无 change 目录可归档）⇒ 不能写 `已完成并归档`；`已实施` 在产品侧词表与本仓 §9.2 词表内**都是** terminal，且与 `improvement-pool-status-frontmatter` 的先例同形。
