---
状态: "未立项"
优先级: P2
---
# critic-contract-reeval-trigger — critic 输入契约的**复评触发条件**重写（原触发条件已判不可达）

> 5 段草稿（Why / What Changes / Acceptance / Capabilities / Impact）。planner 产出。
> **性质：判据链修订**（不是功能实现）—— 交付物是「能通过归档 AC13② 形式要求的新触发条件」+ **继任声明**，不是一个阈值。
> 判据真源（**不可回改**）：`openspec/changes/archive/2026-11-19-subagent-contract-critic-enforce/proposal.md` 的 AC 表（AC1–AC15）
> 来源：① 归档 change `openspec/changes/archive/2026-12-05-subagent-contract-critic-reeval/` 的收口结论（承接原路径 `openspec/changes/subagent-contract-critic-reeval/`）；② `.rddf/reviews/improvement-pool-review-2026-12-01.md` §4.0 裁决 2（「改判据为『真违规』，须开新 change 承接，不与归档批次混做」—— 本文件即该裁决的落地）
> 数据单点 / 判定证据：`.rddf/reviews/subagent-contract-critic-enforce-observation.md` §「复评取数记录（2026-12-05）」+ `.rddf/reviews/subagent-contract-critic-reeval-verify.md`
> ⚠ **溯源更正**：裁决 2 曾把「真违规」的机判表达式写成 `profileMissing === false`，并给出真违规周桶 `W44:3 / W45:3 / W46:19 / W47:0 / W48:0` —— **该公式错**（`profileMissing` 是布尔标志，任何缺该节的违例都为 true）且周桶不可复现。以 2026-12-05 的 `violations[].detail` 解析为准（三分口径见 §What Changes 2）。
> 勘误（权威源：`.rddf/reviews/improvement-pool-review-2026-12-01.md` §4.0 裁决 2 原文；位置：该文件第 208–227 行）：上句的「`profileMissing === false` = 真违规」与 W44–W48 周桶**已被本文件的 2026-12-05 三分口径取代**；该复核件属历史记述，**不回改**。

> **metis 结论（planner 侧审查，1 轮，2026-12-05）**：审出 **25 条**（原文编号 1–25：P0 ×10 / P1 ×10 / P2 ×5），**全部采纳**并已改入正文。其中 4 条是硬伤：
> ① **新上行阈值回溯即成立**（按 12-05 数据 `11-19` 4 + `11-26` 2 = 6 ≥ 5）⇒ 改为 **forward-only 起算** + 把「已成立」写进 Acceptance（否则「当天判继续 warn」与「当天触发复评」自相矛盾）；
> ② **`N` 的 scope 冲突**（观察窗口径 vs 全历史桶）⇒ 改为**带 scope 的三个名字** `N_window` / `N_all` / `N_bucket_*`，并定义 `t1`；
> ③ **改审计脚本会撞归档 AC7**（三文件零改动的不变量）⇒ 派生逻辑移到**新文件** `scripts/audit-contract-buckets.ts`；
> ④ **`N_hard` / `N_soft` 不互斥**（「只缺 `review_profile` 且 `too-short`」两落）⇒ 补互斥优先级 + 恒等式 `N = N_hard + N_soft + N_other` + fail-closed；
> P1/P2 另含：下行触发的**错误推论**（`N_hard = 0` 有三种成因 ⇒ 补每桶最小样本量 + 中性措辞 + 无数据判「不可判」）、桶锚点/部分桶/空桶语义、快照落盘规格（路径模板/字段/保留期/gitignore/不落 prompt 全文）、复位语义、口径指纹四元、阈值 k 的依据与敏感性（2/3/4 ⇒ 11/8/3）、`N_soft` 无触发的认账、活指针清扫表、以及**撤销裁决 2 的错误公式与周桶数字**（见上方勘误）。
> **未采纳 0 条**；遗留：`prompts/**` 内的活指针若存在须真改（本文件 §9 已列，落地时逐条处置）。

## Why

`subagent-contract-critic-enforce`（已归档）给 critic 契约的翻档决策留了一个**可机算**的触发条件：「**累计首轮违规 `N ≥ 150`** 时复评」。2026-12-05 实测判定：**该条件已不可达**，且**取消后必须给出继任条件**（归档 AC13② 的形式要求：可被 `audit` 直接重算，禁日期 / 禁「形态稳定」）。

四条证据：

1. **N 不是计数，是对历史的现场重判** —— `scripts/audit-subagent-prompts.ts` 的 `audit()` 对每条历史 prompt 现场重跑 `evaluateChain`。判定口径自 2026-11-12 起**逐字未变**（`git hash-object lib/subagent-contract-core.ts` = `891aff97…`，与基线 `t0` 相同；`lib/subagent-contract-core.ts` / `scripts/audit-subagent-prompts.ts` 的最近 commit 均停在 2026-11-12），但 N 走 **112 → 92 → 93 → 95**，同期首轮调用量 **349 → 536 → 585 → 619**（只增不减）⇒ 「累计」二字描述的东西不存在。
   ⚠ **归因尚未闭合**：这只能证明「判定口径未变」，**不能**证明「输入未变」—— 审计的输入是 live DB（`session_v2` + `session_message`），且 `evaluateChain` 的复审模式继承**无 TTL**（运行时 `gate` 有 30 分钟 `REVIEW_ROUND_TTL_MS`）⇒ 同一父会话链的成员增删会改变更早条目的判定。**112 → 92 的漂移未定位到具体机制**（已排除「继承状态」这一项：独立判定得 N = 97，仍非 112）。
2. **门槛方向与机制方向相反** —— 契约越有效、违例越少 ⇒ 靠「攒够违例数」触发的门槛越到不了。hard 违例（缺 ≥2 节 / 触到长度限制）周桶 `2026-11-19` **4** → `11-26` **2** → `12-03` **0**。
3. **两条判据链对「N」口径不一致** —— 入场条件用**全量** N（95），它要守的 AC3 原文是「**观察窗内**」的首轮违规条数（27）⇒ 同一份判据表里 `N` 有两个值。
4. **证据链不可复现** —— 基线只留了 audit JSON 的 `sha256`（`7f2e43ec…`）与命令，**JSON 全文未随仓落盘** ⇒ 漂移无法诊断（本次同样只留 `sha256` + 派生数字）。

⇒ 现状：**没有任何一个可机算的条件能在「契约健康」时提醒人复评、在「契约出问题时」及时复评** ⇒ 翻档决策被冻结在「继续 warn」，而这既不是「达标」也不是「不达标」的结论。

## What Changes

### 1. 口径命名（解决 scope 冲突）

不允许出现裸 `N`。只用三个**带 scope 的名字**：

| 名字 | 定义 | 用途 |
|---|---|---|
| `N_window` | **观察窗** `[t0, t1)` 内的首轮违例条数（= 归档 AC3 原文口径） | 门槛判定 |
| `N_all` | 全历史首轮违例条数（现 95） | **仅信息项**，不作门槛 |
| `N_bucket_*` | 桶内计数（见下） | 趋势与触发 |

- `t0` = **2026-11-14**（基线冻结日；`t1` 至今**未定义** —— 2026-12-05 的取数明确「不设为 `t1`」）。
- `t1` 的定义规则：**首次三条入场条件全满足的那次取数时刻**（沿用 reproduce 口径），且必须与**落盘快照**一一对应。
- ⚠ 归档 AC2 字面要求的 `--since 2026-11-11T00:00:00+00:00` 套**从未取过数**（每次都被「提前取会把封闭窗终点钉死」拦住）⇒ 新判据链须决定：补取一次，或显式废止该套。

### 2. 违例三分（解决 `profileMissing` 误用与互斥性）

判定来源**写死**为 `Evaluation.violations[].detail` 解析（`code === "missing-sections"` 的 `缺少小节：` 之后按 `", "` 切分 + 其余 `code`），**禁止**用 `profileMissing`（`lib/subagent-contract-core.ts` 的该字段是布尔标志，任何缺该节的违例都为 `true`）。

| 桶 | 定义 | 互斥优先级 |
|---|---|---|
| `N_hard` | 缺 **≥2** 个必需小节 **或** 触到 `too-short` / `too-long` | 第 1（与长度叠加时归 hard） |
| `N_soft` | **只**缺 `review_profile` **且**无其它违例 | 第 2 |
| `N_other` | 缺 **1** 节但**不是** `review_profile` **且**无其它违例 | 第 3 |

**恒等式（必须可断言）**：`N = N_hard + N_soft + N_other`。
**fail-closed**：`missing-sections` 的 `detail` 不以 `缺少小节：` 开头 ⇒ 脚本 exit ≠ 0，**不得**静默归零或猜测分类。
2026-12-05 实测（全量 95）：`N_hard` **43** / `N_soft` **39** / `N_other` **13**（= 52 − 39）。

### 3. 两个触发器（**双向可达**，均按桶算）

| 方向 | 条件（候选，最终措辞由新 change / ADR 定稿） | 触发后做什么 |
|---|---|---|
| **上行** | 任意**连续 2 个已封闭 7 天桶**内 `N_hard` 合计 **≥ 5** | **复评**（由人按归档 AC3 判误判数 `k` / AC4 判豁免侧）—— 触发器**不是决策器** |
| **下行** | 任意**连续 4 个已封闭 7 天桶**内 `N_hard` = **0** **且** 每桶首轮样本 **≥ 20** | **复评**（判「契约是否已无实际约束力」，允许结论 = 「保留」） |

- **「连续」= 桶序号差 1**（epoch 对齐桶，见下）；**空桶（该周 0 次 critic 调用）打断连续**，且空桶**不等于**「0 违例」。
- **无数据 / 样本不足 ⇒ 判「不可判」**，**不得**判 0（否则空库会立刻触发下行 —— 空库时「连续 4 桶 = 0」恒真）。
- **部分桶**（桶终点 > 取数时刻）**不参与判定**（上行会低估、下行会高估）。
- **`N_soft` 本期不给任何触发，仅信息项** —— ⚠ 代价必须认账：`review_profile` 在 `lib/subagent-contract-core.ts` 的注释里是「**判据前提**」（缺了会让同一 change 的两轮用不同判据集）⇒ 把它划出触发面等于**档位声明率无人守**。若下期要守，另立一条（只登记、不在本项内做）。

**阈值敏感性**（窗口套 27 条实测，「缺 ≥k 节」取不同 k）：`k = 2` ⇒ `N_hard` = **11**；`k = 3` ⇒ **8**；`k = 4` ⇒ **3**。
⚠ **k 的取值必须在新 change 里写明依据**，两个候选：① **2**（= 7 节里 5 节仍缺 ⇒ 明显不合规）；② **4**（= 引擎既有结构锚点 `exemptMinMissing` 缺省 `ceil(7/2) = 4`，`lib/subagent-contract-core.ts:299`）。**不得**无理由新增自由参数。

### 4. 起算与复位（否则触发器会变成「永久真」）

- **forward-only 起算**：新章程**生效日**为起算点，**历史桶仅信息项**。
- ⚠ 必须写明（否则落地即翻车）：按 2026-12-05 数据，上行条件**回溯即成立**（`11-19` 4 + `11-26` 2 = **6 ≥ 5**）⇒ 若允许回溯，则「归档当天结论 = 继续 warn」与「新阈值当天触发复评」自相矛盾 ⇒ **必须 forward-only**（或显式选择「立即触发一次复评」并写明）。
- **复位语义**：一次触发被判定后，登记「已复评的桶区间」；同一区间**不得**重复触发。没有这一条，上行与下行都会变成**永久真** —— 那正是原条件「永久不可达」的镜像失败模式。

### 5. 判定口径指纹（窗口可比性的前提）

取数时记录并在任一变化时**作废已有桶序列、从变化点重新起算**：

- `git hash-object lib/subagent-contract-core.ts`（判定真源）
- `git hash-object scripts/audit-subagent-prompts.ts`（重判实现）
- **DB 标识**：db 路径 + `session_v2` / `session_message` 行数（输入集合的身份）
- 宿主版本：`bun --version` + opencode 版本

⚠ 两条**必须写明**的负向事实：① `subagent-contract.json` 与 `prompts/critic.md` **不参与审计判定**（`audit()` 调 `resolveRule(agent)` **不传 config** ⇒ 配置覆盖对审计数字零影响）；② 但 `prompts/**` 的改动改变**父模型行为** ⇒ 属「数据分布变更」，须登记（桶仍可算，跨变化点的趋势对比须注明）。

### 6. 取数快照（与触发条件互为前提）

- 路径模板：`.rddf/reviews/subagent-contract-critic-audit-<YYYYMMDDTHHMMSSZ>.json`（**时间戳到秒** ⇒ 同日两次不互相覆盖）
- 字段（精简投影，**不落 prompt 全文**）：`sessionID` / `parentID` / `agent` / `timeCreated` / `messageIndex` / `violations[].code` + `violations[].detail` / `promptLength` / `promptSha256`（前 16 位）
- **入库 vs gitignore**：**gitignore**（仓文化：`.rddf/reviews/` 现 0 个 JSON、`.git` 已 64 MB、已有 `*.backup-*` 屏蔽先例）⇒ 落盘 + `sha256` + 命令 + 行数指纹即可复现，不把 6 MB 塞进 git 历史
- 保留期：最近 **8** 份（覆盖上下行条件所需的连续桶数）+ 一个周年归档点；体积上限 `≤ 20 MB/份`（超限 ⇒ 只落精简投影 + 明确记录被截断的字段）
- ⚠ **作用范围限定**：快照只对**未来**取数有效 —— 既有的 `112 → 92` 漂移**仍然不可诊断**（已排除「继承状态」一项：独立判定得 N = 97，非 112；DB 侧未定位）。**不得**把本项当成「已修复历史漂移」。

### 7. 派生逻辑的落点（**不得改审计 CLI**）

归档 AC7 的不变量是 `lib/subagent-contract-core.ts` / `plugins/subagent-contract.ts` / **`scripts/audit-subagent-prompts.ts`** 三文件零改动；改审计脚本会让**所有后续复评的 AC7 失败**并作废窗口可比性。
⇒ 桶切分 + 三分 + 恒等式断言放**新文件** `scripts/audit-contract-buckets.ts`（只读，输入 = 审计 JSON，输出 = 桶表 + 三分表 + 恒等式检查）；`scripts/audit-subagent-prompts.ts` **逐字不动**。

### 8. 继任声明（AC13② 的形式要求）

新判据文档（新 change 的 proposal 或 ADR）必须写明：

> 原触发条件「累计首轮违规 `N ≥ 150`」**已判不可达（2026-12-05）**；自 `<生效日>` 起由「上行：连续 2 桶 `N_hard` 合计 ≥ 5 / 下行：连续 4 桶 `N_hard` = 0 且每桶首轮 ≥ 20」取代。旧口径与新口径**不可常数换算**（`N_all = N_window + N_before_t0`，后者随 DB 变化）⇒ 历史数字（112 / 92 / 93 / 95）**仅作沿革引用**。

⚠ **空窗期必须登记**：新判据生效前，归档 AC13② 处于「原条件已判不可达 + 新条件未生效」的**空窗** ⇒ 新文档须显式登记该空窗（不得假装条件存在）。空窗期的临时处置建议：**不做翻档**（`mode` 保持 `warn`），只在新条件生效或出现人工判断时复评。

### 9. 活指针清扫（**登记，不静默**）

以下位置含「`N ≥ 150`」这一类**可执行指令**，须评估处置（`.rddf/reviews/**` 按「历史记述不回改」惯例 ⇒ 只追加勘误、不回改原句；`prompts/**` / `docs/**` 的活指针必须真改）：

| 位置 | 性质 | 处置 |
|---|---|---|
| `.rddf/reviews/session-handoff-20261114.md` §43–45 | 历史交接件，含「任何时候触发条件是 `N ≥ 150`」 | 追加勘误注记，不回改原句 |
| `.rddf/reviews/required-question-fallback-review.md` §124–131 | 历史复核件 | 追加勘误注记，不回改原句 |
| `.rddf/reviews/remaining-changes-review-trace.md` §43 | 历史轨迹 | 追加勘误注记，不回改原句 |
| `docs/CHANGELOG.md` v2.81 条目（「在册 change … `N=92 < 150`」） | 历史条目 | **不回改**；由 v2.100 条目取代 |

✅ 已无活指针（本次已同步）：`.rddf/improvements/subagent-contract-critic-enforce.md`（状态行 + 复评段指针）。

## Acceptance

| 判据 | 类型 |
|---|---|
| 交付物落点是**一个**写死路径（新 change 的 `proposal.md`，或 `docs/adr/ADR-*.md`），且含 §8 的继任声明原文 | 结构 |
| 判据文档**不出现裸 `N`**：只用 `N_window` / `N_all` / `N_bucket_*`；归档 AC3 的 `N` 标「已被 `<新文档>` 取代（不回改）」+ 给出 `N_all = N_window + N_before_t0` 的**公式**（不是常数系数） | 结构 |
| `t0` / `t1` 的定义写死；`t1` 与落盘快照一一对应；AC2 的 `--since 2026-11-11` 套**要么补取一次、要么显式废止** | 结构 |
| 三分互斥优先级 + 恒等式 `N = N_hard + N_soft + N_other` + 判定来源写死为 `violations[].detail` 解析（禁 `profileMissing`） | 结构 |
| fail-closed 断言：`missing-sections` 的 `detail` 不含 `缺少小节：` ⇒ 脚本 exit ≠ 0 | 结构 |
| 「缺 ≥k 节」的 **k 有依据**（2 或 4 二选一 + 理由 + 敏感性数字 `11 / 8 / 3`） | 结构 |
| 两条触发条件的**桶宽 / 桶锚点 / 已封闭桶 vs 部分桶 / 空桶语义 / 连续语义 / 每桶最小样本量**全部写死且可机判 | 结构 |
| **起算点 = 生效日（forward-only）**，并写明「按 2026-12-05 数据上行条件回溯即成立（4 + 2 = 6 ≥ 5）」 | 结构 |
| **复位语义**：已复评桶区间登记在某个写死路径；同一区间不重复触发 | 结构 |
| 口径指纹四元（core hash / audit 脚本 hash / DB 行数 / 宿主版本）写死；任一变化 ⇒ 桶序列作废并从变化点重新起算 | 结构 |
| 快照：路径模板（含秒级时间戳）/ 字段清单 / 体积上限 / 保留期 / **gitignore**（不入库）/ 不落 prompt 全文 —— 全部写死 | 结构 |
| 派生逻辑在**新文件** `scripts/audit-contract-buckets.ts`；`git diff --stat <baseline>..HEAD -- scripts/audit-subagent-prompts.ts lib/subagent-contract-core.ts plugins/subagent-contract.ts` **为空** | 结构 |
| `N_soft` 的处理写明（本期仅信息项 + 理由 + 「档位声明率无人守」认账） | 结构 |
| 活指针清扫表逐条给处置；`.rddf/reviews/**` 只追加勘误不回改 | 结构 |
| 回归：`bun test tests/` 全绿；`bash scripts/check-upstream-anchors.sh` 无 `FAIL` 且无 `SKIP`；`bash tests/verify_record_discipline.sh` 通过 | 结构 |
| 配置不变可断言：`subagent-contract.json` 全文 hash 不变且 `agents.critic.mode == "warn"` | 结构 |

## Capabilities

- **新增**：① 一份判据修订（新 change 的 `proposal.md`，或 `docs/adr/ADR-*.md`）；② `scripts/audit-contract-buckets.ts`（只读派生：桶表 + 三分 + 恒等式断言）；③ `tests/audit-contract-buckets.test.ts`（最小断言集：恒等式 / 三分互斥 / 空数据 ⇒ 不可判 / 部分桶排除 / 连续语义 / fail-closed）
- **不改**：`lib/subagent-contract-core.ts`、`plugins/subagent-contract.ts`、`scripts/audit-subagent-prompts.ts`（AC7 不变量）、豁免语义、注入文案、`subagent-contract.json`（`agents.critic.mode` 与全局 `mode` 均保持 `warn`）
- **不新增**：守卫断言（`tests/config-guards.test.ts` 属治理面，增删须同规格审查）；新 agent 类型；新 outcome 值

## Impact

| 面 | 影响 |
|---|---|
| 归档 change 的 AC 表 | **不回改**（历史）；新口径只在新判据链生效 |
| 归档 change `openspec/changes/archive/2026-12-05-subagent-contract-critic-reeval/` | 不动（收口结论已落档） |
| `scripts/audit-contract-buckets.ts`（新） | 只读派生，不改判定逻辑 ⇒ **口径真源不变** |
| `.rddf/reviews/` | 新增快照落点（gitignore；不入库） |
| 运行时行为 | **无变化**（`mode` 仍 `warn`）⇒ 不打断任何调用 |
| 提交门 | 新增测试进入 `bun test tests/` ⇒ 提交门时间略增（非「零风险」，如实登记） |
| 风险 | ① 新口径与历史数字**不可常数换算** ⇒ 引用旧数字必须带「仅沿革」标注；② 阈值（5 / 4 桶 / 20 样本）是**先验取值**，无外部真源 ⇒ 须登记为在册常量 + 理由 + 变更须走新 change；③ `N_soft` 无触发 ⇒ 档位声明率失去观察（已认账）；④ 若将来改了 `scripts/audit-subagent-prompts.ts` ⇒ AC7 失效 + 窗口不可比（须显式登记并重新起算） |
