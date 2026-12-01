# 治理面审稿报告：改进池终态标记补齐（26 份）+ A6 祖父名单清空

> **审查域**：治理面（`tests/config-guards.test.ts` + `docs/guard-authoring.md` + `docs/CHANGELOG.md`）
> **产出者**：builder
> **日期**：2026-12-01
> **审查链**：oracle 1 轮（治理面）→ critic 1 轮（plan + build 档）｜**BLOCKER：0**
> **落点**：`.rddf/improvements/*.md`（26 份）· `tests/config-guards.test.ts` · `docs/guard-authoring.md` · `docs/CHANGELOG.md`（v2.95）· `.rddf/roadmap/test-debt-e2e-followup.md`（A6 行事实补记）

---

## 1. 意图（为什么改）

`rddf status` 的 improvement 区报出 **26 条**状态诊断，与本仓事实**不一致**：

| 类 | 数量 | 形态 |
|---|---|---|
| missing status | **22** | front-matter 缺 `状态:` 字段或为空（其中 **17 份连 front-matter 都没有**） |
| stale status | **4** | 状态行有值但**非终态**（`已批准·待实施` ×2 / `已立项` ×2） |

这 26 份的 change **确已归档**（`openspec/changes/archive/<date>-<name>/` 全部存在）⇒ 产品侧判定为「已交付」却无终态标记 ⇒ 待办池与事实不一致 ⇒ 「下一步做什么」被误导。

**范围边界**（明确排除）：只落**已交付**项的终态标记，未交付的 8 条真待办**一律不动**；终态标记的**日期取自各自归档目录名**（不臆造）；治理面改动**仅一处**（A6 名单数据 + 注释，**断言表达式一字未动**）；不改产品侧代码 / `prompts/**` / `lib/**` / `plugins/**` / `openspec/**`。

## 2. oracle 第 1 轮（治理面）· `治理面判定: PASS-WITH-NOTES`

| finding | 内容 | 处置 | 落点 |
|---|---|---|---|
| **F1（高影响）** | 新注释把「名单只减不增」写成**机械不变量** —— **它是散文约束**：`stale`（名单内 **且**已补 `状态:` ⇒ 红）/ `absent`（名单内 **且**文件不存在 ⇒ 红）只在**名单非空**时有判别力 ⇒ **加名 + 该文件不补字段 ⇒ 两条断言都不红**，`newOffenders` 又因 `frozen.has(f)` 跳过它 ⇒ **字段豁免面被静默重开，无机械断言挡着** | ✅ **采纳并改**：守卫注释 + `docs/guard-authoring.md` §9.3 改为**如实描述**（「加名 + 不补字段 ⇒ 豁免面静默重开，靠治理面审查 + diff 可见性兜住」）⇒ **不得把「只减不增」当作已机判的事实引用** | `tests/config-guards.test.ts`（`GRANDFATHERED` JSDoc + 文件头注释）· `docs/guard-authoring.md` §9.3 |
| **F2（中）** | 若要把「只减不增」变成机械判据，需新增 `expect(GRANDFATHERED).toEqual([])` —— **属新增断言**，与本批范围冲突 | ✅ **采纳其范围判断**：本批**不加**；已登记为另立治理面变更 | 守卫 JSDoc · §9.3 · CHANGELOG v2.95 |
| **F3（中）** | `优先级` 守卫**只查键存在、不查值** ⇒ `P2` 是**不可机械核的残留**（守卫不覆盖取值正确性） | ✅ **采纳**：登记于 `docs/guard-authoring.md` §9.1（「`P2` 对已交付项只是**占位**、不代表真实排期」），**不假装守卫覆盖了取值正确性** | `docs/guard-authoring.md` §9.1 · CHANGELOG v2.95 已知缺口 ② |
| **F4（低）** | CHANGELOG 缺条目（本仓惯例：每个治理批一条） | ✅ **采纳**：新增 v2.95 条目 | `docs/CHANGELOG.md` |
| **F5（低）** | `docs/guard-authoring.md` §9.2 终态词表**缺**产品侧实际存在的 `已落地` / `已拆分` / `已取代` / `已合并` / `作废` / `archived` ⇒ 「逐字照表写」的指引本身不全 | ✅ **采纳**：§9.2 词表补齐（另见 critic SF2 的来源锚） | `docs/guard-authoring.md` §9.2 |
| **F6（可选但建议）** | §9.4 风险面抽样复核（同名归档短路本质仍属「按指针推断」） | ✅ **采纳并逐份做完**（见 §4） | 本报告 §4 |

**oracle 的独立核查结论**（供追溯）：前导标记稳定命中 `TERMINAL_MARKERS` 首项；`· 原记录：…` 不翻转判定（分类只看前导，`_PARTIAL_MARKERS` 只查 `已闭合`）；YAML 双引号 + 值内 `✅`/`**`/`·`/`：`/全角括号**不炸**（产品侧走 `yaml.safe_load`；回退扫描路径也剥配对引号）；26 个日期与归档目录名**逐条一致**。

## 3. critic 第 1 轮（plan + build 档）· `APPROVE_WITH_CONDITIONS`（`mergeable: yes` / `scope_exceeded: false`）

**BLOCKER：0**（critic 明确**驳回**「本批必须加 `expect(GRANDFATHERED).toEqual([])`」这条要求 —— 目标场景不依赖该断言，且与本批范围相抵）。

| finding | 内容 | 处置 | 落点 |
|---|---|---|---|
| **SF1** | §9.2 表头「前导匹配 `startswith`」与 §9.1 推荐形态 `✅ **` **未对齐** ⇒ 照两份文档会得出相反结论（§9.2 是「现行写法约定」，二义即摩擦） | ✅ **采纳**：§9.2 首行补**归一规则**（「值先经 YAML 解析 → 剥 `*` 强调符 / 空白 / 前导非文字符号（如 `✅`）→ 再对剥后串做 `startswith`」⇒ 推荐形态的命中串是 `已完成并归档`，**不是** `✅ **`） | `docs/guard-authoring.md` §9.2 |
| **SF2** | §9.2 新增的 6 个词条**无来源锚** ⇒ 若产品侧实际不含某词，照表书写**仍会留在 pending**（正是本批要消除的现象） | ✅ **采纳**：§9.2 加**来源锚 + 快照定位**（`rdd-workflow` 仓 `_lib/dashboard/improvement_status.py`，快照 commit `fdb5a207`）+ 漂移兜底动作（跑产品侧写者复检；发现不命中则同批修本表**与本仓已写文件**） | `docs/guard-authoring.md` §9.2 |
| **SF3** | `subagent-contract-critic-enforce.md` 的 front-matter 单写「已完成并归档」，而同文件正文自述**复评段已移交**仍在进行的 `subagent-contract-critic-reeval` ⇒ **front-matter 单独看无法得知复评段在途** | ✅ **采纳**（critic 给的两个选项中取**更贴事实**的那个）：保留终态前导标记 + 加**移交后缀**（不改成 `已拆分` —— 那样会暗示「整体移走、无交付」，与「块 D 已交付归档」不符）⇒ `状态: "✅ **已完成并归档**（2026-11-19 归档） · 复评段移交 subagent-contract-critic-reeval"`；**已复检**：产品侧分类器仍返回 `(terminal=True, '已归档')` | `.rddf/improvements/subagent-contract-critic-enforce.md` |
| **NIT1** | 更彻底的后续方案 = **直接删掉整块 grandfather 机制**（`newOffenders` 对 `allFiles()` 全量校验 ⇒ 两条死断言与「加名重开豁免」一并消失，**不需新增断言**） | ✅ **采纳其建议方向**：守卫 JSDoc + §9.3 + CHANGELOG 的「后续建议」改为「**更彻底 = 删机制**；次选 = 加 `toEqual([])`」，两者都**另立治理面变更** | 守卫 JSDoc · §9.3 · CHANGELOG v2.95 |
| **NIT2** | 记录面漂移：roadmap A6 行 + 两份 improvement 正文仍写「22 份祖父名单冻结」 | ✅ **采纳其「下一步」第 3 条**：roadmap A6 行补「名单已于 2026-12-01 清空」+ 指向 §9.3 / CHANGELOG v2.95（**两份 improvement 正文不回改** —— critic 判为「历史记录不回改是可接受口径」） | `.rddf/roadmap/test-debt-e2e-followup.md` A6 行 |
| **NIT3** | CHANGELOG「41 份文件现最靠前者均 ≤ 13」措辞歧义 | ✅ **采纳**：改为「41 份文件里**行号最小**的那条散文状态行也在第 13 行」 | `docs/CHANGELOG.md` v2.95 |

## 4. §9.4 风险面抽样复核（oracle F6 —— **逐份核完 26 条**，非抽样）

`docs/guard-authoring.md` §9.4 记载了 3 个「表面已完成、实际未完成」的反例，并明令「**不要按 change 指针推断「已完成」**」⇒ 本批用「同名归档目录」判定 ⇒ 须逐份核「产物是否真在盘上」。

**结论：无一条是反例。** 两处 tasks 未全勾已定位为**非实现缺口**：

| 项 | 现象 | 定位 | 判定 |
|---|---|---|---|
| `front-multi-backend` | 验收报告**表头** `FAIL` | 表头是**第 1 轮**结论；报告内记录第 1 轮 6 项缺口全部闭合，第 3 轮终判 **PASS**（表头未同步） | ✅ 已交付 |
| `delegated-verifier-evidence-gap` | tasks.md 1 条未勾（E2 / CS-5） | 验收报告结论 **PASS**、「待办：无」；CS-5 已于 **2026-11-14 实跑通过**（含加固）⇒ **勾选框未勾** | ✅ 记账漂移，非实现缺口 |
| `subagent-contract-critic-enforce` | tasks.md 13 条未勾 | **切分移交**：块 R / 块 E 由**仍在进行**的 `subagent-contract-critic-reeval` 承接（判据与门槛一字未改）；验收报告结论「切分成立、归档成立」⇒ 债在 `rddf status` 的 **Active changes** 里**可见**，未从视野消失 | ✅ 债可见 |

其余 23 份：归档 change 的 tasks.md 全勾 / 验收报告终判 PASS / 证据包与实现落点均在盘上。

## 5. 证据

| 项 | 结果 |
|---|---|
| `rddf status` | 26 条诊断 → **0**（issue 块消失）；`Total pending` 仍为 **8** ⇒ 待办池构成不变 |
| `rddf migrate-improvement-status`（产品侧 canonical 写者） | `✅ nothing to do — every delivered improvement records a terminal 状态` |
| **落盘形态等价性** | 在 scratch 副本上跑产品侧写者 `--apply`，其 `状态:` 行与本批写盘结果**逐字节一致** |
| `rddf doctor` A/B（`git stash` 前后对照） | WARNING **145 → 103**（= 16 `improvement-frontmatter-consistency` + 26 `improvement-status`）；**0 CRITICAL 不变**；**无新增告警**（其余差异只是行号位移） |
| 产品侧分类器硬断言 | 41 份全部 `yaml.safe_load` 通过、全部带 `状态:` + `优先级:`；terminal **33** / non-terminal **8**（= 待办池 8 条，逐条对应） |
| 日期一致性 | 26 份 front-matter 日期与 `openspec/changes/archive/<date>-<name>/` **逐条一致**（脚本比对，零 MISMATCH） |
| AC20 关闭判定窗口 | 41 份散文状态行**行号最小者 = 13** ⇒ 未放宽 15 行窗口（唯一越界者 `backend-handoff-role-class` 15 → 17 已**上移**至 13） |
| A6 变红演练（**带名字断言**） | ① 新建**无 `状态:`** 的 .md ⇒ 红并**指名该文件**；② 新建**只缺 `优先级:`** 的 .md ⇒ 红并**指名该文件**；③ 散文状态行落第 18 行 ⇒ 红并**指名 `文件:行号`**；三条删除后均复绿 |
| `bun test tests/` | **1487 pass / 1 skip / 0 fail** |
| `bash scripts/check-upstream-anchors.sh` | `RESULT: OK（31/31 个语义锚点全部命中）` |
| `bash tests/verify_record_discipline.sh` | `RESULT: OK（记录纪律 7 条判据全部通过）` |
| feedback 写者往返 | 模拟 `rddf feedback add` 的 `yaml.safe_dump(fm, sort_keys=False)` 重写 ⇒ `状态:` / `优先级:` 均**不丢**、分类仍 terminal |

## 6. 遗留（登记，**不在本批做**）

| # | 遗留 | 性质 | 归属 |
|---|---|---|---|
| 1 | 名单清空后 `stale` / `absent` 两条断言在当前状态下**恒真**（死断言） | 保留作名单重开时的护栏；**不得**被引用为「当前有判别力」的证据 | 已登记（守卫 JSDoc · §9.3 · CHANGELOG 已知缺口 ①） |
| 2 | 「加名 + 不补字段 ⇒ 豁免面静默重开」**无机械断言挡着** | 软约束（治理面审查 + diff 可见性）；后续更彻底 = **删掉整块 grandfather 机制** | 另立治理面变更（NIT1 已写入建议） |
| 3 | `优先级` 的 `P2` 默认档**不可机械核**（守卫只查键存在） | 对已交付项只是占位 | 已登记（§9.1 · CHANGELOG 已知缺口 ②） |
| 4 | A6 判别力演练（3 条负向）是**手工一次性**，**未**固化成自动化负向用例 | 自动化负向用例属新增测试 ⇒ 需另立 | 待办 |
| 5 | 两份 improvement 正文仍写「22 份祖父名单冻结」（`rddf-status-improvement-status-mismatch.md:88` / `improvement-pool-status-frontmatter.md:127`） | 历史记录不回改（critic 判为可接受口径） | 仅记录 |
| 6 | `docs/guard-authoring.md` §9.2 词表是**产品仓快照**（`fdb5a207`）⇒ 产品侧改词表时会漂移 | 兜底动作已写进 §9.2（跑产品侧写者复检；不命中则同批修表**与已写文件**） | 已登记 |
