# 审稿记录：v2.80 手抄副本收口批（治理面）

- **审查域**：治理面（`prompts/plan.md` 与 `docs/CHANGELOG.md` 在治理面作用域内；同批触及 `docs/architecture/plan-topics-topic-model.md` = **主题文档行**：只同步 ⇒ **只 oracle、不需 critic**）
- **审查者**：oracle（只读；未改文件、未跑测试）
- **轮次**：1 轮 ⇒ **PASS-WITH-NOTES**（无 BLOCKER；notes 里 4 类「记录准确性」问题已在本批修）
- **critic 是否需要**：**不需要** —— 本 patch 未增删/修改表格行、不变式条目、自查清单项、触发条件 ⇒ 不触发 critic 必审条件。

## 本批做了什么（被审对象）

**原则**：区分**描述面**（主题文档，无人执行 ⇒ 漂移**静默**）与**操作面**（prompt，漂移会被检查器**响亮拒绝**或 fail-closed 兜住）⇒ 前者改**指针**，后者保留操作枚举、只修不精确处。

| 文件 | 改动 |
|---|---|
| 主题文档 §4 | 「7 必填键」枚举 → `SETTLEMENT_REQUIRED_KEYS` 指针（不记计数）；「可修复码」枚举 + 被 `synth_dep_*` 压缩的不可修复码 → `REPAIRABLE_SYNTH_CODES` / `UNREPAIRABLE_SYNTH_CODES` 指针；`info` 码字面 → `INFO_CODES` 指针；闭集分组行里的 info 码去掉 |
| `prompts/plan.md` | ① `--detach` 适用条件改**可执行形式**；② 补**重建顺序**；③ 两处标签字面对齐 |
| 清单 | 5 处 `find` 刷新（hardening `edits[17]/[19]/[23]`、base `edits[5]/[8]`）；hardening `notes` 登记覆盖面精确化 |
| CHANGELOG | v2.80 条目（原则 / 各处改动 / 回滚面 / 「有意保留」及理由 / 已接受残余 / 复审修） |

## oracle 的核验结论（要点）

- **指针化确实消除了原来的静默陈旧面**：`23 个` 的计数有回滚兼容守卫（`tests/plan-topics.test.ts`）；四个指针名（`SETTLEMENT_REQUIRED_KEYS` / `REPAIRABLE_SYNTH_CODES` / `UNREPAIRABLE_SYNTH_CODES` / `INFO_CODES`）与代码逐一对应。
- **§4:77 的「该行随结算门段在回滚时整段删除」准确**：`edits[23]` 的 find 仍是宽覆盖、`replace` 仍是 20 码单行 ⇒ 上一轮「缩窄 find 改回滚语义」的坑未复发。
- **prompt 三处与实现一致**：`--detach` 的目标校验 = `transitiveActiveDownstream`、摘边 = `deps.filter` ⇒ 新措辞正是「删一条已存在的错边」；`add` 拒 deps 不存在 / 指向 cancelled ⇒ 「先 add 新节点」成立；两处标签**逐字相同**。
- **清单/回滚/CHANGELOG 数字自洽**：5 处 find 的索引归属、`last_drill` 基线（`735fce1` / `dcd1dbb`）、census 16+3、43 个测试文件全对得上。

## 逐条处置（notes）

| # | finding | 处置 |
|---|---|---|
| **N1**（必改·记录准确性） | `registry` 两条目 notes 第五批那句**复制粘贴错位**：base 清单**不含**主题文档 edit（全文无 `topic-model`），hardening 的 prompt edit 是 `[17]/[19]` 而非 `[5]/[8]` | **已修**：base =「prompt `edits[5]/[8]`」，hardening =「主题文档 `edits[23]` + prompt `edits[17]/[19]`」 |
| **N2**（必改·同批原则的自伤点） | 主题文档 §10:152 仍是旧 detach 措辞（「确认『本就与本节点无依赖关系』」），与本批 prompt 新措辞**分叉**，且字面上与「detach 必须命中活跃下游」互斥 | **已修**：§10 改为与 prompt 同构（「只摘『确有此边、下游其实不需要其交付物』的误记边；前提 = 目标必须是活跃下游」） |
| **N3**（必改·漏项） | §4:79 改指针后读起来像穷尽枚举，漏了第三类 `UNREACHABLE_SYNTH_CODES`（由门前提排除） | **已修**：补「；`UNREACHABLE_SYNTH_CODES` 由门前提排除」 |
| **N4**（必改·过度声称） | §4:77 的「计数没有稳定的守卫锚点」不成立（23-count 就有回滚兼容守卫）⇒ 那是「本批选择不加」而非「不可能」 | **已修**：改为「本批选择不加：如需钉住可仿 `VIOLATION_CODES` 的计数断言加一条回滚兼容正则」 |
| **N5**（中·过度声称） | CHANGELOG「有意保留」段的「不会静默漂移」对 **behaviour 类**（§5 命令面表、`--detach` 判断）不成立 —— 它们无机判，漂移靠运行期被拒或审阅发现 | **已修**：「有意保留」段收窄为「前几类是稳定语法/字面量（不会静默漂移）」+「§5 与 `--detach` 属行为描述（**无机判**，如实登记）」 |
| **N6**（中·残余面） | 「指针标识符名」本身仍是手抄：常量若改名 ⇒ 文档**静默指空**（`check-upstream-anchors.sh` 不锚该文档） | **登记为已接受的残余**（概率低于集合陈旧，暂不加断言）；同类可选收口 = 一条「文档含这四个导出名」的断言 |
| **N7**（低·pre-existing） | **base 清单不处置主题文档**（既不删也不改）⇒ 单独回滚 base 后该「当前态」文档仍在、指针指向已删的 `lib/plan-topics.ts` | **登记为下一批候选**（可与 N6 的断言一并做） |
| N8（低·可选） | §3:65 / §9.8 在散文里复述 behind/ahead 的严重度 | **保留**：判为**语义解释**而非集合副本（可读性价值 > 风险）；如要彻底一致可在 §3:65 末尾加一句指针 |
| N9（低·可选） | 为「7 必填键」加计数 + 回滚兼容断言（技术上可行） | **本批不加**：回滚面会再多一条 regex 耦合；已在 §4:77 的行内说明「本批选择不加，可仿照加回」 |

## 修后的回滚面（同批重跑）

- `edits[23]` 的 find 再刷新（**1154 字符**，仍覆盖「闭集行 + 结算门段」两段），`replace` 未动 ⇒ 回滚仍按 ADR 回滚步骤 ② 删掉整段结算门 prose。
- `§10` 的 detach 改动**不在任何 find 内**（不入清单）⇒ 已在 hardening `notes` 如实登记（与 `tests/plan-topics.test.ts` 的两处断言同属「单清单回滚不覆盖」的连带产物）。
- drill（overlay，基线 `718b565`）**PASS** + `--keep` 副本核实：回滚后 `settlement_` 命中 **0** / 闭集行回「（20 个）」/ §10 新措辞保留 ✓。
- base 清单未改 ⇒ 其证据仍新鲜，不重跑（其 `last_drill` 基线 `dcd1dbb` 未变）。

## 判据未被改动（自证）

- **未新增机判码**、未改 `VIOLATION_CODES`、未动检查器逻辑 ⇒ 判据面不变。
- 闸门：`bun test tests/` **1395 pass / 1 skip / 0 fail**（1396 tests / 43 files）；`scripts/check-upstream-anchors.sh` **31/31**；`bun scripts/rollback-registry.ts` **PASS**（16 active / 0 proving / 0 unmanifested / 3 exempt）；两份 drill **PASS**（overlay `735fce1` → 复审修后 `718b565`；base `dcd1dbb`）。
