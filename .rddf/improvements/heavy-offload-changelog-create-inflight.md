---
状态: 待审查
优先级: P2
---
# improvement: heavy-offload-changelog-create-inflight —— CHANGELOG v2.132 补记「创建在途按创建名回捞」+ 清单锚点重切 + 隔离副本 drill

> 5 段草稿（Why / What Changes / Acceptance / Capabilities / Impact）。planner 产出（2026-01-02）。
> 来源：change `heavy-offload-gate`（已归档 `openspec/changes/archive/2027-01-02-heavy-offload-gate/`）的 proposal `## Out of Scope`「P1 遗留 backlog」第 4 条（CHANGELOG v2.132 条目未提「超时落在创建在途 ⇒ 按创建名回捞并 stop」）。
> 关联 change：**未立项**（本稿是 improvement 草稿；`openspec/changes/<name>/` 由 rdd-builder P0 创建）。
> 归属：**builder**（文档 + L2 状态机操作）。
> L2 关系：**本稿是 L2 批次** —— `docs/CHANGELOG.md` 被 `.rddf/rollback/heavy-offload-gate.json` 的 `edits[11]` **逐字锚定** ⇒ 改它 = 清单内容实质改动 ⇒ 必须同批重切 `find` + 跑隔离副本 drill + 回填 `last_drill` + registry 状态机。独立成稿的理由：带 L2 义务的批次必须等 drill 的全量验证（分钟级 + 隔离副本 + 两提交），**不与任何无锚点的代码修复混批**（否则后者被迫承担 drill 的失败面）。
> planner 审查：metis 1 轮（2026-01-02，与 `build-budget-parse-boundary` 批量合并为 1 轮）。采纳/不采纳见 §metis 结论。
> 产品侧 `add-improve` 门禁：**本仓无 `.rddf/roadmap.md` ⇒ `**主题**:` 的 Theme 列不可满足** ⇒ 该门禁对本仓**结构上不可过**（既有 61 份稿同样如此，含 `heavy-offload-gate.md`）⇒ 按工件归属规则第 3 条走**内置流程**（5 段草稿形态与本仓既有稿一致）；门禁其余各项（`## 架构依据` / `## 范围` / `## 关键场景` / `## Acceptance`≥3 / YAML frontmatter）**已满足**。

## 架构依据

`docs/CHANGELOG.md` 是本仓的**变更事实索引**：读者据此判断「某行为是不是已落地」。P1 已在 `scripts/eci-run.sh` 落地「**超时落在创建在途**（`latest.id` 未写）⇒ 按 `run.out` 的创建名（`▶ 创建 ECI：name=<name>`）在 `list` 回捞并 `stop`」这一关键路径（AC7 的契约用例覆盖，`list` 始终失败 ⇒ 126 `cleanup-error` 带创建名、不洗成干净超时），但 v2.132 条目**未记这一句** ⇒ **变更日志与实现不一致**：按 CHANGELOG 读者会以为「超时即清理干净」，而真实行为是「超时且创建在途时需按创建名回捞」—— 这正是复盘与回滚判断时最需要知道的一类差异（孤儿实例残留的根因）。

同时，本仓的 CHANGELOG 条目**被回滚清单逐字锚定**（`edits[11]` 覆盖 v2.132 的标题 + 起因 + 本批 ①–⑤；`edits[12]` 覆盖 实测/验证/留档/未做）⇒ 改 CHANGELOG 不是「纯文档编辑」，而是**受 L2 纪律约束的清单内容实质改动**（必须重切锚点 + 重 drill + 回填证据）。把它独立成稿，正是为了让这个带 L2 义务的批次与无锚点的修复分离。

## 范围

- **In Scope**
  - `docs/CHANGELOG.md`：v2.132 条目的 **② 分项**（`scripts/eci-run.sh` 生命周期监督器描述）内补记「创建在途 ⇒ 按创建名回捞」一句（逐字句见 §What Changes）。
  - `.rddf/rollback/heavy-offload-gate.json`：**只重切 `edits[11]`** 的 `find`（吸收新句的那一条）；`edits[12]` 与 `edits[0..10]` **一律不动**。
  - L2 状态机（两提交，见 §What Changes）：提交①（含 CHANGELOG 句 + 重切的 `find` + **删 `last_drill`** + registry 退 `proving` + `proving_debt`）→ 隔离副本 drill → 提交②（回填 `last_drill` + registry 转回 `active` + `registry.notes` 记结论）。
  - 取证留痕文件（文件名在实现批确定，建议 `.rddf/reviews/heavy-offload-gate-changelog-drill.md`）记录 drill 输出与失败分诊；**若把它挂为 `proving_debt.evidence`，必须在提交①之前落盘**（`evidenceProblem` 要求该文件在提交①当刻存在，且不得是 adr/registry）。
- **Out of Scope**
  - 不改 CHANGELOG 的其它版本条目（历史快照不得改写）。
  - 不改 ADR、主题文档、`lib/**`、`scripts/**`、`tests/**`、其余清单。
  - 不改 `.rddf/reviews/rollback-proving-review.md`（architect 写面 / 当期评审名单真源；本次 `bootstrap` 债**不入名单** ⇒ 无需改）。
  - 不做 P2。
- **清单影响面（已核）**：`docs/CHANGELOG.md` 只被 `heavy-offload-gate.json` 的 `edits[].path` 锚定（另两份清单仅在 `notes` 散文里提及它）⇒ 本批只影响**一份**清单。

## 关键场景

- GIVEN 读者查 CHANGELOG v2.132 WHEN 找「超时与清理」行为 THEN 能读到「超时落在创建在途 ⇒ 按创建名回捞并 stop」这句（可 grep 命中）。
- GIVEN 清单 `edits[11]` 的 `find` WHEN 在当前工作树计数 THEN **恰好命中 1 次**且与 CHANGELOG 实际文本**逐字相等**（含尾换行）；`edits[12]` 仍恰好命中 1 次且**逐字未变**。
- GIVEN 提交①（已删 `last_drill` + registry 已退 `proving`） WHEN 跑 `bun test tests/rollback-manifests.test.ts tests/rollback-registry.test.ts` THEN 全绿（V8 证据检查在 `proving` + 无证据态不适用）。
- GIVEN 隔离副本 drill WHEN 在**提交①之后**执行 THEN PASS（退出 0；回滚后 `bun test tests/` 全绿）。
- GIVEN 提交② WHEN 回填证据 THEN `last_drill.content_hash` == 当前清单（**去掉 `last_drill`** 后）的哈希、`sha` == 提交① 的 40 位 sha、`at` 为合法日期、`result == "pass"`；registry 条目 `state == "active"` 且**无 `proving_debt` 残留** ⇒ V8 绿。
- GIVEN drill 副本已应用回滚 WHEN 与 `git show <提交①的父提交>:docs/CHANGELOG.md` 比对 THEN **逐字相等**（回滚是**整块删除** v2.132 条目 —— `replace` 为 `""` ⇒ 删整块，不是「只删一句」）。

## Why

- 变更日志的价值在于「可核对」：本仓把「记录与实现一致」当作 L2 纪律的一部分（清单 `notes` 写明「回滚完整性：逐文件与 HEAD 逐字相等」）；CHANGELOG 漏记一个已落地的行为分支，会让复盘得出错误结论（以为无回捞 ⇒ 以为可能留孤儿实例）。
- 该差异恰是最易出事故的一类（创建在途 ⇒ 实例 id 未知 ⇒ 须按名字回捞），漏记它的代价高于多记一句。
- 独立成稿的第二个理由是**成本形态不同**：带 L2 义务的批次要等 drill 的全量验证（隔离副本 + 分钟级 + 两提交），把它与「改两个纯函数」的批次混在一起，会让后者无端承担 drill 的失败面（本仓已实测：宿主超载时 drill 首跑会因全量测试的超时抖动失败 —— 见 §Acceptance 的失败分诊）。

## What Changes

1. **`docs/CHANGELOG.md` · v2.132 条目 ② 分项**：在「**→ `stop` + 轮询确认删除（4×1s；`list` 自身失败按「未确认」⇒ 126）**」与「**→ 删隔离目录**」之间插入下句（**逐字**，长度 100 字符）：

   ```
   **超时落在创建在途**（`latest.id` 未写）⇒ 按 `run.out` 的创建名在 `list` 回捞并 `stop`（`list` 失败 ⇒ 126 `cleanup-error` 带创建名，不洗成干净超时）
   ```

   ⚠ 该条目的 ② 分项与新句必须**同一行**（v2.132 的每个分项是单行长文本）⇒ 不得插入换行；不得把新句插在 `edits[11]` 与 `edits[12]` 之间的空白行（那会留下回滚后的残留句）。
2. **清单锚点重切**：只把 `edits[11]` 的 `find` 改为「改动后 CHANGELOG 的真实文本（含尾换行）」；`replace` 保持 `""`；`edits[12]` 与 `edits[0..10]` 不动。
   ⚠ **长度上限**：`heavy-offload-gate.json` **不在** `FIND_SHAPE_BASELINE`（`tests/rollback-manifests.test.ts` 的基线表）⇒ 适用全局上限 **2894** 字符（`DEFAULT_BASELINE.maxLen`）。当前 `edits[11].find` = **2517** 字符 ⇒ **余量 377**；新句 100 字符 ⇒ 改后 ≈ 2617 ⇒ 在上限内（余量 ≈ 277）。**若措辞变长超出余量 ⇒ 缩短措辞，不得改基线**（改基线 = 新增 `tests/**` 范围 + 治理面审查）。
3. **L2 状态机（两提交，ADR D5）**：
   - **提交①**（必须**同批**含五件事，漏一件即门禁红）：① CHANGELOG 新句；② 重切后的 `edits[11].find`；③ **从清单删掉 `last_drill`**（内容变了却保留旧证据 ⇒ V8 立刻红：记录 `content_hash` 与当前清单不符 ⇒ 「须同批重跑 drill 并回填 last_drill」）；④ registry 该条目 `state: active → proving` + `proving_debt = {kind:"bootstrap", review_epoch:1, close_conditions:["drill_pass"], since:"2027-01-02"}`（`since` 写死值；当期评审真源 `.rddf/reviews/rollback-proving-review.md` = epoch 1 / 日期 2026-12-28 ⇒ `since ≥ 2026-12-28`；`bootstrap` **不得**带 `retirement_requires`、**不得**进评审名单；三处 epoch（`registry.proving_review_epoch` / 评审真源 / `proving_debt.review_epoch`）必须精确相等）；⑤ 取证留痕文件（若挂 `evidence` 则此刻已存在）。
   - **隔离副本 drill**：`bun scripts/rollback-drill.ts .rddf/rollback/heavy-offload-gate.json` ⇒ **必须跑在提交①之后**（drill 内部是 `git clone <仓库>` 取 **HEAD**，而清单取**工作树**文件 ⇒ 未提交先 drill ⇒ 清单与副本不一致 ⇒ `find_count` 红）。
   - **提交②**（只准动两处）：① 清单回填 `last_drill{sha=提交①的 40 位 sha, at:"2027-01-02", result:"pass", content_hash:<按下方算法算出>}`；② registry 该条目 `state: proving → active` + **撤掉 `proving_debt`** + `registry.notes` 记 drill 结论。
   - ⚠ **提交②不得改 `manifest.notes`** —— `contentHash`（`lib/rollback-registry.ts:310`）覆盖清单**除 `last_drill` 外的全部字段**（含 `notes`）⇒ 提交②改 `manifest.notes` ⇒ 哈希变化 ⇒ 刚回填的 `content_hash` 立刻失效 ⇒ V8 红。要改 `manifest.notes` 只能在提交①里定稿（或根本不动）。
   - `content_hash` 的计算方式（写死，避免手算错）：`bun -e 'import {contentHash} from "./lib/rollback-registry.ts"; console.log(contentHash(JSON.parse(await Bun.file(".rddf/rollback/heavy-offload-gate.json").text())))'`（该函数排除 `last_drill` 并递归排序 key）。

## Acceptance

- **AC1 · CHANGELOG 补记**：v2.132 条目 ② 分项内含「超时落在创建在途 ⇒ 按创建名回捞并 `stop`」这句（**逐字**等于 §What Changes 的那句）。
  **红证据**：把该句删掉 ⇒ AC1 红。
- **AC2 · 锚点逐字重切（只一条）**：清单 `edits[11].find` 与改动后的 CHANGELOG 文本**逐字相等**（含尾换行）且**恰好命中 1 次**；`edits[12].find` **逐字未变**且仍命中 1 次；改后 `edits[11].find` 长度 ≤ **2894**（上限）。
  **红证据**：把 `find` 改回改前文本（或多/少一个字符）⇒ AC2 红（`find_count` 守卫指名）。
- **AC3 · 中间态绿**：提交①当刻 `bun test tests/rollback-manifests.test.ts tests/rollback-registry.test.ts` 全绿（`proving` + 无 `last_drill` ⇒ V8 不适用）；清单已删 `last_drill`、registry 已退 `proving` 且 `proving_debt` 四字段齐全（`kind=bootstrap` / `review_epoch=1` / `close_conditions=["drill_pass"]` / `since=2027-01-02`）。
  **红证据**：漏删 `last_drill`（或漏退 `proving`）⇒ AC3 红（V8 / `active` 缺新鲜证据）。
- **AC4 · 隔离副本 drill PASS**：`bun scripts/rollback-drill.ts .rddf/rollback/heavy-offload-gate.json` 退出 0（回滚后 `bun test tests/` 全绿），且**跑在提交①之后**（HEAD == 提交①）。
  **红证据**：把 `find` 改错一字符 ⇒ drill 非 0（清单不可执行）⇒ AC4 红；先 drill 后提交 ⇒ AC4 红（副本 HEAD ≠ 清单所在树）。
- **AC5 · 证据回填一致**：提交②后 `last_drill.content_hash` == 按上述算法算出的当前清单哈希、`last_drill.sha` == 提交① 的 40 位 sha、`at` 为合法日期、`result == "pass"`；registry 条目 `state == "active"` 且**无 `proving_debt` 残留**；`manifest.notes` **逐字未变**（提交②只动 `last_drill` + registry）⇒ V8 绿。
  **红证据**：回填一个错的 `content_hash` ⇒ V8 红并指名「须同批重跑 drill 并回填 last_drill」；在提交②里改了 `manifest.notes` ⇒ 同红。
- **AC6 · 回滚完整性（可执行比对）**：在 drill 副本应用回滚后，`docs/CHANGELOG.md` 与 `git show <提交①的父提交>:docs/CHANGELOG.md` **逐字相等**（回滚是整块删除 v2.132 条目，不是「只删一句」）。
  **红证据**：把 `find` 截短成只覆盖新句 ⇒ 回滚后残留半句 ⇒ 与父提交不等 ⇒ AC6 红。
- **AC7 · 治理面审稿**：`docs/CHANGELOG.md` ∈ `GOVERNANCE_CORE_PATHS`（`lib/role-policy.ts`）⇒ 改它属治理面 ⇒ **oracle → critic 必审**；审稿记录落 `.rddf/reviews/`；**不得改** `.rddf/reviews/rollback-proving-review.md`（architect 写面 / 名单真源）。
- **AC8 · drill 失败分诊（不是「重跑就完了」）**：drill 失败必须按形态分诊 —— ① `drain_blocked`（有在飞 writer）/ ② `find_count`（锚点漂移）/ ③ 语法或引用断裂 = **真失败**（修因，不得回填 `pass`）；④ 全量测试的**已知 flaky**（宿主超载时 ~5s 超时用例 —— 本仓已实测：3 个 D11 收敛判据用例在 load 16+/4 核下超时失败、隔离复跑 7 pass / 0 fail）⇒ 处置 = **同 HEAD 隔离复跑取证** ⇒ 判 flaky 后重跑。**连续失败 ⇒ 停在 `proving`、不得回填 `pass`、不得改判据、不得改清单**（改判据/改清单来「让 drill 过」= 伪造证据）。
  **红证据**：在 `proving` 态回填 `result:"pass"` 而 drill 实际未 PASS ⇒ V8 红（哈希/证据不自洽）。

## Capabilities

- 变更日志与实现对齐到「可核对」级别（创建在途回捞这一分支被记入）。
- 本仓 L2 状态机（「撤证据 → 退 `proving` → 隔离副本 drill → 回填 → 转回 `active`」）在**第二个**机制上完成一次完整演练 ⇒ 该流程的复用性得到第二次验证（首次：同日 `heavy-offload-gate` 清单锚点重切）。
- 清单锚点重切的机械步骤（逐字相等 + 恰好 1 次 + 长度上限 + 内容哈希重算 + 两提交 + 失败分诊）在本仓留下可复用的操作序列（含**长度上限**这条此前未被记录的约束）。

## Impact

- **行为变更**：无运行时变更（纯文档 + 清单元数据）。
- **成本**：一次隔离副本 drill（分钟级，全量测试）+ 两个提交 + 一次 push（提交门禁每次都会跑全量 `bun test tests/`）。
- **风险**：① 清单内容哈希变化 ⇒ **必须**同批重 drill，否则 V8 必红、提交门禁直接拒 ⇒ L2 步骤是**强制**的，不是可选的；② drill 的验证命令是全量测试 ⇒ **宿主超载时可能因超时抖动失败** ⇒ 必须按 AC8 分诊（先隔离复跑取证），不得直接改判据或改清单；③ `edits[11].find` 的长度上限 2894 与当前余量 377 ⇒ 措辞须短，超余量时**缩短措辞**而非改基线。
- **可回滚**：回滚 = 撤这两个提交（CHANGELOG 与 `find` 随提交一并回退 ⇒ 锚点再次自洽）—— 但清单内容哈希会再变 ⇒ V8 又红 ⇒ **回滚路径是否也需要一次 drill 属 ADR D5「退役顺序」域，另案裁定**（见 §未决）。

## 未决 / 另案 / 不做

- **未决（ADR D5 域）**：本批若被**回滚**（含 CHANGELOG 与 `find`），清单哈希再变 ⇒ V8 再红 ⇒ 回滚是否也要一次 drill + 一次 `last_drill` 回填，属「退役顺序」裁定 ⇒ 另案，不在本稿解决。
- **不做**：不改 CHANGELOG 的其它条目；不改 `edits[12]` 与 `edits[0..10]`；不改 `.rddf/reviews/rollback-proving-review.md`；不借本稿夹带任何代码修复（无锚点修复另立 `build-budget-parse-boundary`）。
- **不做**：不改 `FIND_SHAPE_BASELINE`（若新句超余量 ⇒ 缩短措辞）。

## metis 结论（2026-01-02，planner 侧固定审稿人，1 轮；材料非判据）

**已采纳（据其意见修订本稿）**：
① **插入点与逐字句**：补 §What Changes 的**逐字句**与**插入点**（② 分项内「轮询确认删除」与「删隔离目录」之间、**同行**插入）⇒ AC1 由「含该句」变为「逐字等于该句」⇒ 可判。
② **只重切一条 `find`**：metis 指出 `edits[11]/[12]` 中只有**吸收新句的那一条**需要重切 ⇒ 本稿只重切 `edits[11]`，`edits[12]` 与 `edits[0..10]` 不动（并加 AC2 的「`edits[12]` 逐字未变」钉点）。
③ **长度上限**：metis 查得 `heavy-offload-gate.json` ∉ `FIND_SHAPE_BASELINE` ⇒ 适用全局上限 **2894**（当前 `edits[11].find` = 2517 ⇒ 余量 377）⇒ 写进 §范围/AC2/Impact，并规定**超余量时缩短措辞而非改基线**。
④ **`notes` 归属钉死**：metis 指出 `manifest.notes` **进 `contentHash`** ⇒ 提交②若改它则刚回填的哈希立刻失效 ⇒ 本稿规定**提交②只动 `last_drill` + registry**，`manifest.notes` 要改只能在提交①定稿（或不动）⇒ AC5 增「`manifest.notes` 逐字未变」钉点 + 红证据。
⑤ **drill 时序与失败分诊**：补「drill 内部 `git clone` 取 HEAD ⇒ 必须跑在提交①之后」；补 AC8 的四形态分诊（`drain_blocked` / `find_count` / 语法引用断 = 真失败；已知 flaky ⇒ 同 HEAD 隔离复跑取证后重跑；连续失败 ⇒ 停在 `proving`、不得回填 `pass`、不得改判据/清单）。
⑥ **AC6 改为可执行比对**：把「逐字回到改动前」落成「drill 副本 apply 后与 `git show <父提交>:docs/CHANGELOG.md` 逐字相等」，并写明回滚是**整块删除**。
⑦ **治理面 AC 补齐**：`docs/CHANGELOG.md` ∈ `GOVERNANCE_CORE_PATHS` ⇒ 补 AC7（oracle → critic 必审）；并写死**不得改** `rollback-proving-review.md`（architect 写面 / 名单真源；bootstrap 不入名单）。
⑧ **写死值**：评审 epoch/日期 ⇒ `since:"2027-01-02"`、`review_epoch:1`；`content_hash` 的计算命令写进 §What Changes（避免手算错）。
⑨ **AC 精简**：把 L2 两段式流程的字段清单从 AC 移到 §What Changes（AC 只保留本批特有约束 + 可判结果）⇒ 避免与既有 runbook 重复叙述。

**未采纳（附理由）**：
⑩ metis 建议「AC 里复述整套 L2 两提交流程」可再精简到只写「按既有 L2 两段式」⇒ **部分采纳**：AC 里保留的是**本批特有且可机判**的项（`find` 只重切一条 / `manifest.notes` 归属 / drill 时序 / 失败分诊 / 长度上限），**字段清单**移入 §What Changes ⇒ 两者兼顾。
