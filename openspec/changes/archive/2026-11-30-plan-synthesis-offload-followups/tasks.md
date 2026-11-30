# plan-synthesis-offload-followups — 任务

> **判据真源**：`docs/adr/ADR-plan-synthesis-offload.md` 的 `## Verification`（**V11b** / **V7** 两行）。
> **来源**：`openspec/changes/archive/2026-11-29-plan-synthesis-offload/` 归档时显式转交（见该 change 的 `tasks.md` 与 `proposal.md` 的 AC 表）。
> **执行路径**：内置流程（本仓 `rdd-*` skill 的 canonical 前置不存在）。

## 1. V11b —— 实际服务模型的判据载体（AC1）

- [x] 先核语义前提仍成立：`session_message` 的 assistant 消息 `data` 里 `$.model.id` / `$.model.providerID` 存在，且反映**实际服务模型**（不是请求回显）。核法：取任一会话（如主 change 实测过的 `ses_de7dcca7…` 类）跑一次查询，对照 ADR 的 V11b 行里 2026-11-26 的实测记录。
- [x] 落载体（`scripts/plan-model-served-check.ts`，**自包含**、不 import `lib/plan-topics.ts`）：入参 = 会话 id（可多个）+ 期望的覆盖模型（`providerID/modelID`）⇒ 查全部 `type='assistant'` 消息，逐条比对；**任一不同 ⇒ FAIL**（打印不同那条的时间戳 + 实际模型）；输出可机读 JSON —— **实际形状**：`{ok, exit, expect, sessions:[{id, messages, models:[{providerID,id,variant,count}], mismatchCount, anomalyCount, mismatches, anomalies, switches}], problems[]}`（`mismatchCount`/`anomalyCount` 为**全量**计数；`mismatches`/`anomalies` 逐条列出上限 20；`switches` 为 `model-switched` 佐证，**不参与判定**）。
- [x] 退出码口径与既有脚本一致：`0` 全绿 / `1` 有 mismatch / `2` 用法错 / `3` 查询不可用（DB 缺表 / **形状变化** —— **不得静默空结果**）。⚠ **两个决定点先定死**：① **空会话**（会话存在但 0 条 assistant 消息）⇒ **exit 3**（「无观测」不等于「全绿」，不得判 PASS）；② **期望模型的来源** = **命令行入参**（`--expect providerID/modelID`），**不**读 `plan-models.json`（那是派发侧配置，不是判据输入）。
- [x] 测试：`tests/plan-model-served-check.test.ts`（全绿 / 中途切换 ⇒ FAIL / 形状异常 ⇒ exit 3 / 空会话 ⇒ 显式失败而非 PASS）。
- [x] 新文件闸门：新脚本与新测试**不在任何既有回滚清单内**（本仓现状）⇒ ⚠ **口径更正**（2026-11-29 复审）：先前写的「按既有口径『新增两个，不扩任何清单』」**与仓内先例相反** —— B1 先例（提交 `0c36ee0`）的同一句之后**紧接着**就写了 `.rddf/rollback/plan-synthesis-offload.json` 的 `delete`（两载体 + 自身）⇒ **既有口径 = 本机制自己的清单覆盖本机制自己的新载体**。⇒ **本批已按先例**把这两个载体纳入该清单的 `delete[]`（+ registry 的 `watch[]`）⇒ 回滚不留「仍在宣称该能力」的残留载体。

## 2. V7 —— 根上下文的降幅实测（AC2）

- [x] **落载体**（2026-11-29）：`scripts/plan-root-context-check.ts`（自包含；四值退出码 `0/1/2/3`；`--start-tokens` = 派发前快照）+ `tests/plan-root-context-check.test.ts`（22 例）⇒ 量测与复核**可复算**；按 B1 先例纳入 `plan-synthesis-offload.json` 的 `delete[]`、registry 的 `watch[]`。⚠ **载体落地 ≠ 实测通过**（见下条）。
  - [x] **载体改口径（2026-11-30 用户裁决后）**：判据量测从「`session_v2.tokens_input` 增量」改为「**根上下文增长**」= (终点轮 assistant 的 `input + cache.read`) − (起点处上下文大小)；入参 `--start-ctx`（**唯一**人工输入）+ `--end-seq`（钉住终点，便于复算）；`--start-tokens` 降为 **legacy 仅观测**（单独给 ⇒ `exit 2`；与 `--start-ctx` 同给 ⇒ 只填 `tokensInputIncrement`、不参与判定、并记入 `deviations`）；⚠ **docstring 勘误**：`session_v2.tokens_input` = **Σ 每轮 assistant 未命中缓存的 `input`（累计值）**，**不是**上下文大小 ⇒ 原措辞已更正；⚠ **cache-miss 教训已留痕**：cache-miss 轮（整上下文重发）**不计入**上下文增长。测试 `tests/plan-root-context-check.test.ts` 同步改写（**36 例**，含 cache-miss / 只给 `--start-tokens` ⇒ exit 2 / `--end-seq` 复算三例）。
- [x] **起新根会话**（不得复用主 change 的实施会话），按 **ADR 的 V7 判据口径**重跑：**7 个内容节点（`nodes/n[1-7]`）+ 1 个合成节点（`m1`）** —— 与判据**同构**。⚠ 口径归属说明：主 change 的转移项字面写的是「8 内容 + 1 合成」（**与判据不同构**）⇒ **以 ADR 判据为准**；归档记录不回改，故在此显式登记。⚠ 若实跑用 8 个内容节点 ⇒ **不得判 PASS**（判据枚举是 `n[1-7]`）⇒ 须先由 architect 改判据。**2026-11-30 已完成**：全新根会话 `ses_dd4b56be4ffenL01sU3U6ixM41`、topic `.rddf/plan-topics/v7-root-ctx/`、节点 `n1 n2 n3 n4 n5 n6 n7 m1`（7 内容 + 1 合成 ⇒ **不触发**「不得判 PASS」条款）。
- [x] 观测两项：① 根**上下文增长**（≤ 60,000 为 PASS；⚠ 2026-11-30 口径裁决：判据量测 = 末轮 assistant 的 `input + cache.read` 减起点 ctx；原口径 `tokens_input` 增量降级为**观测项**）；② 根是否 read 过 `nodes/n[1-7]/RESULT.md`（应为**无**）—— **用载体一条命令出结论**：`bun scripts/plan-root-context-check.ts --session ses_dd4b56be4ffenL01sU3U6ixM41 --start-ctx 129269 --end-seq 912 --json` ⇒ **exit 0**、`ctxIncrement = 56,548`（起点 ctx 129,269 / 终点 ctx 185,817 @ seq=912）；`contentReads = 0` ⇒ read 项 PASS。⚠ 排除探针自身量测段的开销，并在记录里写明排除了哪些段（**证据报告 §5**）。
- [x] 落实测记录到 `.rddf/reviews/plan-synthesis-offload-v7-root-context.md`（口径 / 排除段 / 两项观测值 / 与主 change 的口径对照）。**2026-11-30 已完成**（该文件为**只读证据**，本批不改）。
- [x] 结论回填 ADR 的 V7 行（只回填状态与证据指针，**不改判据**）。**2026-11-30 已由 architect 批完成**（V7 行 ⇒ ✅ + 口径勘误 + 证据指针）。

## 3. 收口

- [x] ADR 的 **V11b 行**状态回填（证据指针指向本 change 的产物）—— **2026-11-29 已完成**：V11b 行 ⇒「✅ 判据载体已落地」；`:178` 的状态概括段同步（**V11b 单独给证据指针**，避免与 V1–V3/V6/V8/V10 的 `build-worker-design` 证据混为一谈）；`:213` 的「已知不可机判清单」provider 行同步（「已可机判」）⇒ 三处一致。
- [x] ADR 的 **V7 行**状态回填 —— **2026-11-30 已由 architect 批完成**（V7 行 ⇒ ✅「已实测（判据口径 = 根上下文增长 ⇒ PASS）」+ 口径勘误 + 证据指针 `.rddf/reviews/plan-synthesis-offload-v7-root-context.md`；`:180` 概括段与 `:252` 未闭合项同步）。
- [x] 闸门（2026-11-29 复跑）：`bun test tests/` **1413 pass / 1 skip / 0 fail**（1414 tests / **44** files）；`bash scripts/check-upstream-anchors.sh` **31/31**（无 FAIL / 无 SKIP）；`bun scripts/rollback-registry.ts` **PASS**（census **15 active / 1 proving** / 0 unmanifested / 3 exempt —— `proving` = 本批清单改动的**刻意过渡态**，drill PASS 后回填转回 `active`）。
- [x] 闸门（2026-11-30 本批：载体改口径 + AC2 回填 + 归档）：`bun test tests/plan-root-context-check.test.ts` **36 pass / 0 fail**；`bun test tests/` **1451 pass / 1 skip / 1 fail**（1453 tests / 45 files）—— ⚠ 唯一 fail = `tests/record-discipline.test.ts`（记录纪律）：**本批之前已红 4 处**（C3，全在本批**改动面之外**：`docs/adr/ADR-plan-synthesis-offload.md:196` 与 `.rddf/reviews/plan-synthesis-offload-v7-root-context.md:149` 的「勘误缺少权威源 / 原文位置」）；**本批按验收判据归档后共 9 处** —— 新增 **5 处 C5「归档后未同步指针」**（`docs/adr/ADR-plan-synthesis-offload.md:11`/`:201`/`:252` 与 `.rddf/improvements/plan-synthesis-offload.md:9`/`:55` 仍只给非归档路径）⇒ 按仓内既有形状应由**文档属主**补「原路径 + archive 路径括注」；⚠ 本批**不得**改 `docs/adr/**`（验收判据 7）与 `.rddf/improvements/**`（不在 scope）⇒ 留待 architect / planner 同步。`bash scripts/check-upstream-anchors.sh` **31/31 OK**；`bun scripts/rollback-registry.ts` **PASS**（census **16 active / 0 proving** / 0 unmanifested / 3 exempt ⇒ 本批**未改**任何回滚清单；载体与测试仍在 `plan-synthesis-offload.json` 的 `delete[]` 里、**非字节 pin** ⇒ 改动不触发清单变更、无需重跑 drill）。

## 1b. V11b 的**实测**（2026-11-29，AC1 的落地证据）

| 项 | 实测 |
|---|---|
| **语义前提复核** | `session_message` 里 `type='assistant'` 共 **167,341** 条，`data` **无一条**缺 `model` 字段（形状稳定 ⇒ 「形状变化 ⇒ exit 3」是安全网而非常态）；`type` 取值分布另见 `model-switched`（1,380 条，见下） |
| **载体** | `scripts/plan-model-served-check.ts`（**自包含**，只 import `bun:sqlite` + node 内置）；四值退出码 `0/1/2/3`；stdout = 机读 JSON，stderr = 人读摘要 |
| **期望模型来源** | **命令行入参** `--expect providerID/modelID`（配置串的 `model#variant` 形态会剥出变体；⚠ **变体不参与判定** —— V11b 只比 `id` + `providerID`） |
| **空会话** | 会话存在但 0 条 assistant 消息 ⇒ **exit 3**（「无观测」≠「全绿」） |
| **节点 → session id 的推导口径**（第三方可自行复跑）| 仓内**不含** `ses_*` ⇒ 只能从 `opencode.db` 的 `session_v2.title` 推：**标题即节点标识**（`v7-probe 合成节点 m1` / `v7-probe m2 合成（A 档）` / `v7-probe m4 合成（A 档）`）⇒ `SELECT id, title, parent_id FROM session_v2 WHERE title LIKE '%v7-probe%'` 即得三个合成会话的 id（`ses_de4c5bba…` = m1 / `ses_de403b79…` = m2 / `ses_de3ffc36…` = m4）；覆盖模型取 `plan-models.json` 的 `synthesis.model`（= `opencode-go/kimi-k3.1-pro#high`，与 `TOPIC.md` 结算记录的 `model_id` 同串）⇒ 跑 `bun scripts/plan-model-served-check.ts --session <id> --expect 'opencode-go/kimi-k3.1-pro#high'` |
| **真实判定（v7-probe 的三个合成会话）** | 覆盖模型 = `opencode-go/kimi-k3.1-pro#high`（`plan-models.json` 的 `synthesis.model` + `TOPIC.md` 结算记录的 `model_id`）⇒ `m1`（`ses_de4c5bba…` 9 条）/ `m2`（`ses_de403b79…` 11 条）/ `m4`（`ses_de3ffc36…` 9 条）**全部 assistant 消息**的实际服务模型 = `opencode-go/kimi-k3.1-pro#high` ⇒ **PASS（exit 0）** |
| **FAIL 路径的真实验证** | 另取一个真实会话（3,801 条 assistant 消息 / 3 个不同模型）⇒ **1,500 条 mismatch** ⇒ **exit 1** ✓（模型分布与前 20 条 mismatch 已列出；总数完整统计，**逐条列出上限 20** ⇒ 避免多 MB JSON） |
| **佐证（不参与判定）** | 载体另报该会话的 `type='model-switched'` 记录（`previous` → `model`）⇒ 让 FAIL **可解释**（「provider 明确记录了一次切换」与「响应级出现了别的模型」不是一回事）；该查询**尽力而为**（上游改了 type 集合 ⇒ 留空，不影响判定） |
| **测试** | `tests/plan-model-served-check.test.ts`（**18 例**：解析 / 取模型 / 逐条比对 / 变体语义 / 分布与列出上限 / 四值退出码 / 临时 SQLite 全路径 / CLI 端到端）；**不依赖真实 `opencode.db`** |
| **新文件闸门** | 两个新文件**原本不在任何既有回滚清单内** ⇒ ⚠ **口径更正**（2026-11-29 复审）：「不扩任何清单」**与 B1 先例相反**（先例 = 本机制自己的清单覆盖自己的新载体）⇒ **已按先例**纳入 `.rddf/rollback/plan-synthesis-offload.json` 的 `delete[]`（+ registry `watch[]`）⇒ 回滚不留残留载体 |
