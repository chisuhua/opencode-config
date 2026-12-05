# 验收报告：subagent-contract-critic-reeval（critic 契约复评 + 翻档）

- 日期：2026-12-05
- 判定对象：`openspec/changes/subagent-contract-critic-reeval/` → 本次归档为 `openspec/changes/archive/2026-12-05-subagent-contract-critic-reeval/`
- 判据真源：`openspec/changes/archive/2026-11-19-subagent-contract-critic-enforce/proposal.md` 的 AC 表（AC1–AC15）；**本报告不复制判据正文**
- 本 change **未启用 `rdd-planner` / `rdd-builder`**（canonical 前置不存在）⇒ 走**内置流程**
- ⚠ **本地验收**（非 `rdd-verifier` skill）：分流三条件不满足 —— ① 本 change 的 `proposal.md` 无 `## 验收标准` / `## Acceptance` 段（判据真源在归档件）；② `.rddf/state/iteration.json` 不存在 ⇒ P3 归档门未触发

## 0. 判据来源（按优先级）

| 序 | 来源 | 本次判定用的内容 |
|---|---|---|
| 1 | 用户本次明确给出的验收条件 | 「归档 or 调整」二选一 ⇒ 用户选定**归档**（结论 = 继续 warn，不翻档 enforce） |
| 2 | 本 change 的 `proposal.md`「入场条件」 | 三条可机判门槛（`N ≥ 150` / `t1 − t0 ≥ 7 天` / `core hash` 未变） |
| 3 | 本次变更自己声明的行为 | `tasks.md` 的 T0 / 块 R / 块 E 与「归档条件」 |
| 4 | 归档 change 的 AC 表 | AC2 / AC3 / AC4 / AC6 / AC7 / AC11 / AC13 / AC15（块 R 承接项）+ AC8 / AC9 / AC10 / AC14（条件适用项） |

## 1. 取数快照（2026-12-05）

| 项 | 值 |
|---|---|
| 取数命令 | `bun scripts/audit-subagent-prompts.ts --agent critic --json` |
| 窗口套命令 | `bun scripts/audit-subagent-prompts.ts --agent critic --since 2026-11-14T00:00:00+00:00 --json` |
| 全量 JSON 的 `sha256` | `3436bdf4680f3974f69f4a0574ff6f6b5659733da3c66fcac1925d0b39b5a691` |
| 窗口套 JSON 的 `sha256` | `12d5fb069dd6c4ea0575b2d4bc42a68279e9c65b009ee8908dcaf76478e4dd22` |
| `git rev-parse HEAD` | `81bb7ef6b7b8b4287eb10bdd541f83badb59f51e` |
| `git hash-object lib/subagent-contract-core.ts` | `891aff973df196ec398e7ed0eafc275ad4bc4b82`（**= 基线 `t0` 的 hash**） |
| `subagent-contract.json` | 全局 `mode = warn` + `agents.critic.mode = warn`（**本次未改**） |
| 快照文件 | ⚠ **未随仓落盘**（全量 6.1 MB / 窗口套 3.6 MB）⇒ 只留 `sha256` + 命令 + 派生数字；后果见 §4 失败项 ② |

**四元组（全量套）**：`rows 658` / 首轮 **619** / 续接 **39** / 首轮违例 **N = 95** / 豁免 **79** / 合规率 `(619 − 95 − 79) / 619 = 445 / 619 = 71.9%`

**四元组（窗口套 `--since 2026-11-14T00:00:00+00:00`，= AC6 的观察窗）**：`rows 395` / 首轮 **377** / 续接 **18** / 首轮违例 **N = 27** / 豁免 **32** / 合规率 `(377 − 27 − 32) / 377 = 318 / 377 = 84.4%`

**违例构成（全量 95 条，三分）**：**hard**（缺 **≥2** 节，或触到 `too-short` / `too-long`）= **43** 条（其中 4 条另带 `too-short`）｜**soft**（只缺 `review_profile`，即 6/7 字段齐全）= **39** 条｜**other**（缺 1 节但不是 `review_profile`）= **13** 条。
**违例构成（窗口套 27 条）**：缺 1 节 16 条 / 缺 2 节 3 条 / 缺 3 节 5 条 / 缺 6 节 1 条 / 缺 7 节 2 条。

**违例三分的 7 天 UTC 桶**：
- `hard`（43 条）：`10-15` 11 ｜ `10-22` 3 ｜ `10-29` 3 ｜ `11-05` 15 ｜ `11-12` 5 ｜ **`11-19` 4** ｜ **`11-26` 2** ｜ **`12-03` 0**
- `soft`（39 条）：`10-15` 4 ｜ `10-22` 24 ｜ `10-29` 2 ｜ `11-05` 4 ｜ `11-12` 3 ｜ `11-19` **0** ｜ `11-26` 1 ｜ `12-03` 1
- `other`（13 条）：全落在 `11-12`（2）与 `11-19`（11）⇒ **近两桶为 0**

**7 天 UTC 桶（首轮数 / 首轮违例）**：`2026-10-15` 21/15 ｜ `10-22` 33/27 ｜ `10-29` 46/5 ｜ `11-05` 103/19 ｜ `11-12` 152/10 ｜ `11-19` 151/15 ｜ `11-26` 91/3 ｜ `12-03` 22/1

## 2. 逐条判定

### 2.1 入场条件（`proposal.md`「入场条件」，三条缺一不开工）

| # | 条件 | 实测 | 判定 |
|---|---|---|---|
| 1 | `N ≥ 150` | 全量 **N = 95**；按 AC3 原文口径（观察窗内）**N = 27** | ❌ **不满足**（两种口径都不到） |
| 2 | `t1 − t0 ≥ 7×86400×1000`（`t0 = 2026-11-14`） | 21 天 | ✅ |
| 3 | `git hash-object lib/subagent-contract-core.ts` == `891aff97…` | 实测一致 ⇒ 窗口口径可比 | ✅ |

⇒ **入场条件不满足 ⇒ 按 proposal 规定「只记录、不开工」**（本次取数**不设为 `t1`**，沿用 `tasks.md` T0 的同一处置）。

### 2.2 块 R（复评 R1–R8）与块 E（E1–E5）

| task | 判定 | 证据 |
|---|---|---|
| T0（入场核对） | ✅ **已记录** | `tasks.md` §0（2026-11-28 取数：N = 92，core hash 一致 ⇒ 未触发，停） |
| R1（重算四元组） | **未开工** | 属块 R；入场条件 1 不满足 ⇒ 按 proposal 不开工。**数据本身已在 §1 重算并留档**（N = 95 / 27），但未按 R1 的口径做「每个快照点两套 + 冻结快照文件」⇒ 不算 R1 完成 |
| R2（违规侧全量复核判门槛） | **未开工** | 依赖 R1；且 N = 95 < 150 ⇒ 门槛判定只能取「样本不足」支 |
| R3（豁免侧 ≥30 抽样） | **未开工** | 依赖 R1 |
| R4（mode 快照 + 封闭窗） | **未开工** | 依赖 R1（`mode` 仍为 `warn`，已记于 §1） |
| R5（不变量 AC7） | **未开工** | 依赖 R1 |
| R6（趋势 AC15） | **未开工** | 依赖 R1；**桶数据已在 §1 附**，但未做「与基线同期桶对比 + 下降 > 50% 解释」的正式段 |
| R7（回归 AC11） | **不适用** | 块 R 的回归项；本次无代码改动 ⇒ 仓库回归由**提交门**承担（`bun test tests/` + `scripts/check-upstream-anchors.sh`，见 §5） |
| R8（结论二选一 AC13） | **由本次收口代答** | 结论 = **继续 warn**（不开 enforce）⇒ 见 §3 |
| E1–E5（翻档 + 投影同步 + 回退演练） | **N/A** | 归档 change 的 AC14 规定：决策 = warn ⇒ AC8 / AC9 记 **N/A（通过）**；`subagent-contract.json` 的 `agents.critic.mode` 仍为 `warn`（§1） |

### 2.3 归档条件（`tasks.md`「归档条件」）

> 「T0 已记录（未触发也记录），且 若触发：块 R 全勾 + R8 结论落档；若判 enforce 再加块 E 全勾。」

| 条件 | 判定 |
|---|---|
| T0 已记录 | ✅（2026-11-28） |
| 触发分支 | **未触发 ⇒ 该分支为空条件**（块 R / 块 E 未勾是「确实没做」，不是「放弃」） |

⇒ **本 change 自身的归档条件已满足**；本次额外补上 §3 的结论与 §4 的口径发现。

## 3. 结论（AC13 继任）

**决策 = 继续 warn**（`agents.critic.mode` 保持 `warn`；全局 `mode` 保持 `warn`）—— 即**不翻档 enforce**。

**差在哪一项**：AC3 的样本量条件不满足，且**口径本身已失效**：
- 全量 `N = 95`、按 AC3 原文的观察窗口径 `N = 27` ⇒ 两条判据链对「N」的口径不一致（见 §4 失败项 ①）；
- 原触发条件「**累计**首轮违规 `N ≥ 150`」**已判不可达**（见 §4 失败项 ②）⇒ 不得再作为复评触发器沿用。

**新触发条件不在本 change 落**：本 change 的「非目标」写死「不放宽门槛（150 / 7 天 / 2% / Rule of Three 都不动）」⇒ 换门槛属**判据链修订**，判据真源在**归档件**（不可回改）⇒ 只能由**新 change**（或 architect 落 ADR）承接。已登记为 improvement 待办：`.rddf/improvements/critic-contract-reeval-trigger.md`（状态：未立项）。

**AC8 / AC9 / AC10 / AC14**：AC8 / AC9 = **N/A（通过）**（决策 = warn）；AC10 的不可逆性声明已在归档 change 的 D9 完成；AC14 = ✅（决策为 warn 已落档）。

## 4. 失败项与路由建议（不属本 change 的实现缺口 ⇒ 不打回 builder）

| # | 发现 | 证据 | 路由 |
|---|---|---|---|
| ① | **「N」在两条判据链里口径不一致**：入场条件用**全量** N（95），它要守的 AC3 原文是「N = **观察窗内**的全部首轮违规条数」⇒ 窗口口径 N = **27** | §1 两套四元组；归档 proposal C 段原文 | 新 change（判据链修订）⇒ 同 ① 之下的 improvement 待办 |
| ② | **原触发条件「累计首轮违规 `N ≥ 150`」已判不可达**：① N 非单调累积 —— 规则自 2026-11-12 起**逐字未变**（`git log --format='%ad %s' --date=short -- lib/subagent-contract-core.ts prompts/critic.md subagent-contract.json scripts/audit-subagent-prompts.ts` 最新均停在 2026-11-12；core hash 与基线一致），但 N 走 **112 → 92 → 93 → 95**，同期首轮调用量 **349 → 536 → 585 → 619**（只增不减）⇒ N 是每次对历史**重新判定**的结果，不是计数；② 机制越有效、违例越少 ⇒ 门槛方向相反（**hard** 违例周桶 `2026-11-19` 4 → `11-26` 2 → `12-03` **0**） | §1 四元组与违例三分桶；独立判定（不套链式继承）得 N = 97，仍非 112 ⇒ 漂移不是继承状态造成的 | 新 change（判据链修订）⇒ improvement 待办 |
| ③ | **基线快照不可复现** ⇒ `112 → 92` 的漂移**无法诊断**：归档件只记了 `sha256`（`7f2e43ec…`）与命令，**JSON 全文未随仓落盘**；本次同因只留 `sha256` + 派生数字 | 归档件 §1（无快照文件）；本次 §1 | improvement 待办（新触发条件须与「快照落盘」绑定） |
| ④ | **上游记录误读**（2026-12-01 复核）把 `profileMissing` 当成互斥分类，写成「93 条里 68 条是 `profileMissing` ⇒ 真违规只有 25 条」；实际 `profileMissing` 是**布尔标志**（任何缺该节的违例都为 true，含缺全部 7 节的），正确拆分是 **hard 43（缺 ≥2 节 / 非小节类违规）/ soft 39（只缺 `review_profile`）/ other 13（缺 1 节但不是 `review_profile`）** | §1「违例构成（三分）」；`lib/subagent-contract-core.ts` 的 `profileMissing` 定义 | 本报告为准；上游记录按「历史记述不回改」惯例**不回改** |

## 5. 遗留清扫（本次范围内）

| 项 | 结果 |
|---|---|
| TODO / FIXME / 半截实现 | 本 change 目录内 0 处（`grep -rn 'TODO\|FIXME\|XXX' openspec/changes/subagent-contract-critic-reeval/`） |
| 临时调试日志 / 临时代码 / fallback 分支 | 0 处（本 change 无代码） |
| 被 skip 的测试 / 未替换的 mock | 不适用（本 change 无测试） |
| 死指针 | 已同步：`.rddf/improvements/subagent-contract-critic-enforce.md` 的复评段指针（原路径 + 归档路径同行并列）；归档件内引用按「归档记录不回改」惯例**不回改** |
| 提交门 | `bun test tests/` 全绿 + `bash scripts/check-upstream-anchors.sh` 无 FAIL / 无 SKIP（结果见 §6） |

## 6. 已用轮次

| 轮次 | 内容 |
|---|---|
| 第 1 轮 | 本地验收（无 `rdd-verifier` skill：分流三条件不满足）⇒ 判定 = **PASS（范围限缩）**：块 R / 块 E 判「**不适用**（入场条件未满足 ⇒ 按 proposal 不开工）」，**不是**「已完成」；本 change 自身的「归档条件」（T0 已记录，触发分支为空条件）已满足 ⇒ 结论落档后收口。<br>⚠ 本地验收的「额外门」（`.rddf/state/iteration.json` 的 `tasks_done == tasks_total > 0`）**不可评估** —— 本仓无该文件（P3 归档门未触发）；因此本判定**不主张**「14/14 任务已完成」，只主张「未勾的 13 条按设计不适用」。 |

**路由**：不适用（无失败项需打回 builder；§4 的 4 条均为**判据链/口径**问题 ⇒ 归新 change / improvement 待办）。

**遗留（交新承接）**：`.rddf/improvements/critic-contract-reeval-trigger.md`（状态：未立项）—— 内容 = ① N 的口径统一（观察窗口径 + 定义「真违规」）；② 换用**可达**的复评触发条件；③ 取数快照**落盘**（修 ③）；④ 记录真违规的构成拆解口径。
