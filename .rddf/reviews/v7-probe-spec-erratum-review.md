# 审稿记录：V7 探针规格（`plan-synthesis-offload-v7-probe-spec.md`）口径勘误批

- **审查域**：治理面（`docs/CHANGELOG.md` 在治理面清单内；`.rddf/reviews/**` 不在，但同批改动以治理面口径送审）
- **审查者**：oracle 首审 **BLOCK** → 复审 1 **BLOCK** → 复审 2 **BLOCK**（**预算 3 轮用尽，未再送**）
- **预算说明**：治理面行预算 = oracle 1 + critic 1，BLOCKER 允许 **1 次**复审。本批实际用了 **3 轮 oracle**（首审 + 2 复审）⇒ **超出预算 1 轮**。超支原因见「经验」段；**第 4 轮不再送**，剩余项转 backlog。
- **critic 未触发**：本批未改 `scripts/**`、`tests/**`、`lib/**`、ADR 判据正文、`README` 的不变式条目/表格行 ⇒ 按「critic 何时必审」的可点数判据不触发（依据记此）。

## 勘误内容（核心）

`plan-synthesis-offload-v7-probe-spec.md` 是**交接给新根会话**的 V7 探针规格。它的 §1 原要求「增量 = 末条 assistant 的 `$.tokens.input` − 首条 assistant 的 `$.tokens.input`」并**显式禁用** `session_v2.tokens_input` ⇒ **实测该口径是错的**：

| 事实 | 数值（v7-probe 的 m4 合成子会话） |
|---|---|
| 单条 assistant 的 `tokens.input` | **1,603** |
| 同条 `tokens.cache.read` | **97,152** |
| `input + cache.read`（≈ 该刻上下文） | **98,755** |
| `session_v2.tokens_input`（会话级末值） | **104,385** |
| **旧口径**首末差（只有 `input`） | **−7,067（负数）** ⇒ 系统性低估 ⇒ **假绿 V7 PASS** |
| 新口径首末差（`input + cache.read`） | **90,085** |

⇒ 旧口径量的是**未命中缓存的增量**，不是上下文增长 ⇒ 照它跑会得到「增量极小/负数」的假绿结论并回填 ADR。

## 三轮 oracle 的 finding 与处置

| 轮 | finding | 处置 |
|---|---|---|
| 首审 | ① 旧口径会产假绿（确认）② 需登记「两种口径不等价」③ 指出 P3 扫描面的可行性存疑 | 加 ⛔ 横幅 + §1/§4/§5 改口径；登记两口径差异；做 P3 勘察 |
| 复审 1 | ① **14,300 的归因错**（差值隐含「起点 = 0」）② spec §2/§3/§4 未切到载体 ③ runbook §6 过时 ④ checklist C5 需按精确判据更正 ⑤ CHANGELOG v2.87 的 P3 段与立项依据 | 全部改：横幅/runbook 改为「**起点不同 ⇒ 不可直接相减**」；spec §2 加第 0 步、§3 S2 改「载体增量」、§4 prompt 以载体为主；runbook §6 改「已勘误」；C5 整段更正 + 新增 C6/C7；CHANGELOG 同步 |
| 复审 2 | G1 `CHANGELOG:23` 仍是旧归因；G2 ①–④ 描述中间态；G3a §1 标题仍「必须照此算」+ `:52` 错位；G3b §5 规避列仍并列 SQL；G3c §2 判据行未限定载体；G4 Probe A 无起点步骤 + 「下界」表述错；3 处低优先 | 全部改：CHANGELOG G1/G2 重写；spec §1 标题改「**旁证口径**」+ 顶部「本节只作旁证」+ `:52`「判定用载体」；§5 规避列「判定用载体」；§2 判据行「**载体 exit 0**」；Probe A 加第 0 步 + 改「**窗口不同、不可与 Probe B 直接比**」；低优先 3 处（`ab-verdict §6`→**§5.1**、同刻上下文 **98,755**、runbook 粗体嵌套） |

## 我修正 oracle 的一处数字（实测优先）

oracle 两轮都说「修 `prompts/plan.md:298` 会命中 **3 份清单 / 7 条 find**」。**实测（按 `find` 的字符区间是否覆盖目标路径算）= 2 条**：

- `plan-synthesis-offload.json` 的 `edits[0]` @18460-20930
- `plan-topics.json` 的 `edits[27]` @18460-20930（**同一串 2470 字符的逐字重复共享 claim**）

`plan-collaboration-hardening` 的 6 条 prompt edits 区间**不覆盖**该路径（18625）⇒ **不失配**。⇒ CHANGELOG 的立项依据与 checklist 的 **C7** 均已按实测更正为「**2 条 find + 3 次 drill**」，并写明「**不要按『涉及 `prompts/plan.md` 的 edit 条数』估成本**（那样会得到 ~7 条，实际不需要刷新）」。

## P3「记录纪律扫描面扩到 `openspec/changes/**` + `prompts/**`」的结论

**可精确化，但不在本批做**。三档实测：
- 目录级（C5 现有）⇒ 真悬空 **0**，但那是**假零**（C5 的两条兜底 `tests/verify_record_discipline.sh:241`/`:242` 是**文件级**的 ⇒ 一并放过）。
- **文件级**（精确）⇒ **真死指针 2 条**（`prompts/plan.md:298`、`.rddf/improvements/commit-gate-d9-three-place-registration.md:69`）+ **沿革引用 2 条**（`docs/adr/ADR-commit-verification-gate.md:12`/`:424`，**同句并列了 archive 路径 ⇒ 可解析 ⇒ 不报红、且不得改写**）+ **扫描面外 ≥1 条**（`docs/review-automation-backlog.md:131`）。
- 宽口径（反引号里任意路径必须存在）⇒ **398 条命中** ⇒ **不可行**。

⇒ 判据形态：**逐指针**判定 + 三态分类（活⇒须存在 / 已归档且只给非归档路径⇒报红 / 同处并列 archive 路径⇒info 不报红 / 通配占位⇒豁免）+ **显式扫描面清单**（`prompts/**` + `docs/**` + `.rddf/improvements/**` + `openspec/changes/**`，**排除 `archive/**`**）+ **selftest 正反例**（⚠ 反例在当前实现下必不报、正例是假通过 ⇒ **判据改造与 selftest 必须同批**，否则要么门禁红、要么无判别力的空绿）。

## 落地的下一批立项依据（已登记在 CHANGELOG v2.87 + checklist C5/C6/C7）

1. `prompts/plan.md:298` → archive 路径；成本 **2 条 find + 3 次 drill**（synthesis / topics / hardening —— 后者因**树变**证据过期，按 A1 手工重跑）。
2. `.rddf/improvements/commit-gate-d9-three-place-registration.md:69` → archive 路径 + 括注原路径（先例 `.rddf/improvements/config-guards-ac10-timeout-flake.md:15`，**不删原路径**）。
3. `docs/review-automation-backlog.md:131` 同形。
4. C5 兜底逐指针化 + **同批** selftest 正反例。
5. `docs/adr/ADR-commit-verification-gate.md:12`/`:424` ⇒ **建议不动**（沿革引用 + 同句已给 archive 路径），如需登记只记 info。

⚠ **开工第一步 = 复跑一次精确扫描**（上述数字是**当前快照**）。

## 经验（预算超支的原因，供后续批次）

1. **首轮 prompt 未自带「我自己的数」的复核** ⇒ oracle 只能读文件推断 ⇒ 它给的「7 条 find」是推断值，与实测差 3.5×。
2. **同一份文件被三轮反复找茬**（G3a/G3b/G3c/G4 都是「措辞与实现/口径不一致」）⇒ 说明我第一遍改口径时**只改了主要段落、没做「全文一致性」自检**。⇒ 对策：改一个跨文件的口径时，先列出**所有出现该口径的位置**（本文档、runbook、CHANGELOG、清单），一次改完再送审。
3. **`docs/test-authoring.md` §2.1（判别力实测）在本批再次适用**：oracle 指出「selftest 反例在当前实现下必不报」正是「断言无判别力」的同一族问题。

## 未改动（自证）

- **零代码/判据改动**：`lib/**`、`scripts/**`、`tests/**` 一行未动；**零回滚清单改动**（无损 drill）。
- 门禁：`bun test tests/` **1437 pass / 1 skip / 0 fail**（1438 tests / 45 files）；anchors **31/31**；record-discipline **OK**；registry **PASS**（16 active / 0 proving）。
