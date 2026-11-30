# plan-synthesis-offload-followups — 主 change 归档时转交的两项（V11b 判据实现 + V7 实测）

> **登记来源**：`openspec/changes/archive/2026-11-29-plan-synthesis-offload/`（主 change 归档时**显式转交**的两项 —— 主 change 的 `tasks.md` 里已标「转交本 change」）。
> **判据真源**：`docs/adr/ADR-plan-synthesis-offload.md` 的 `## Verification` 章（**V11b / V7 两行**为唯一真源）。本文件 `## 验收标准` 只做 **AC ↔ V 映射**，**不复制判据正文**（避免第二份可漂移副本）。
> ⚠ **本路径未启用 `rdd-planner` / `rdd-builder`**：canonical 前置不存在 ⇒ 走**内置流程**。

## Why

主 change（`plan-synthesis-offload`）的 B1 批把「合成步骤外置」的判据载体落地并验收，但有两项**在批内不可完成**，归档时必须显式转交（不转交 ⇒ 归档记录会声称「全绿」而事实不是）：

1. **AC14 / V11b（判据未实现）**：V11b 要求「合成会话**全部** `type='assistant'` 消息的 `$.model.id` + `$.model.providerID` == 覆盖模型」。**语义已在 2026-11-26 实测确认**（同一会话的 assistant 消息在 model-fallback 的 429 切换前后分别记录 `minimax-cn/MiniMax-M3.1-Flash` 与 `commandcode/deepseek/deepseek-v4.1-flash` ⇒ 该字段反映**实际服务模型**，不是请求回显），但**判据载体没有实现**（**已于 2026-11-29 落地**，见下方 AC1） —— 需要新增一条对 `session_message` 的查询（`SELECT data FROM session_message WHERE session_id=<子会话> AND type='assistant'`）并把它接进可复跑的检查，属**新批**范围。
2. **AC9 / V7（需新根会话实测）**：V7 要求根**上下文增长**增量 ≤ 60,000、且根**没有** read 过 `nodes/n[1-7]/RESULT.md`。主 change 的实施会话根**已吸收全部材料**（它就是做这件事的会话）⇒ **不可归因**；必须在**新根会话**按同口径重跑「**7 内容节点 + 1 合成节点**」（`nodes/n[1-7]` + `m1`，与 ADR 的 V7 判据**同构**）并排除探针量测段。⚠ 若实跑用 8 个内容节点 ⇒ **不得判 PASS**（判据枚举是 `n[1-7]`）⇒ 须先由 architect 改判据。
   > ⚠ **口径裁决（2026-11-30 用户裁决；由 architect 落 ADR，本 change 只跟随）**：V7 的判据量测原为「根 `session_v2.tokens_input` 增量」⇒ **该字段实为 Σ 每轮 assistant 未命中缓存的 `input`（累计值），不是上下文大小** ⇒ 已改判「**根上下文增长**」（末轮 assistant 的 `input + cache.read` 增量）；原口径**降级为观测项**（实测值保留在案，不隐藏）。

## What Changes

1. **实现 V11b 的判据载体**：对指定（子）会话查 `session_message` 的 assistant 消息，逐条取 `$.model.id` / `$.model.providerID`，与派发时声明的覆盖模型比对 ⇒ 输出 PASS / FAIL（任一不同 ⇒ FAIL，说明 provider 静默换模型）+ 可机读 JSON。
2. **新根会话实测 V7**：按 **ADR 的 V7 判据口径**（`nodes/n[1-7]` + `m1`）重跑，落盘「根**上下文增长**（`input + cache.read` 的增量；⚠ 原口径 `tokens_input` 增量已由 2026-11-30 裁决降级为**观测项**）+ 根是否 read 过 `nodes/n*/RESULT.md`」两项观测值。

## 验收标准

判据真源见 ADR `## Verification`；下表为 **AC ↔ V 映射 + 状态**。

| AC | V | 判据摘要（不复制正文） | 状态 |
|---|---|---|---|
| AC1 | **V11b** | 合成会话**全部** assistant 消息的实际服务模型 == 覆盖模型；判据**可机判**且有载体 | ✅ **已落地**（2026-11-29）：载体 `scripts/plan-model-served-check.ts` + 测试 17 例；并在 **v7-probe 的三个真实合成会话**（m1/m2/m4）上实测 **PASS**（覆盖模型 `opencode-go/kimi-k3.1-pro#high` 全部命中）；FAIL 路径亦用真实会话验证（1,500 条 mismatch ⇒ exit 1） |
| AC2 | **V7** | 根**上下文增长**（终点轮 assistant 的 `input + cache.read` 减起点处的上下文大小）增量 ≤ 60,000 且根无 `nodes/n[1-7]/RESULT.md` 的 read | ✅ **已实测（2026-11-30 新根会话 ⇒ PASS）** —— 判据口径 = **根上下文增长**（2026-11-30 用户裁决改口径，architect 已落 ADR 的 V7 行）：**协议窗口 +56,548**（不扣任何排除段）/ 扣探针量测段 **+41,081**（均 ≤ 60,000 ⇒ PASS）；**纯派发段 +26,868**；**read 项 PASS**（`contentReads = 0`；根唯一一次 RESULT 读 = 合成节点 `m1/RESULT.md`）｜**证据 = `.rddf/reviews/plan-synthesis-offload-v7-root-context.md`**（runbook = `.rddf/reviews/plan-synthesis-offload-v7-runbook.md`）｜**载体已改口径**（`scripts/plan-root-context-check.ts`：`--start-ctx` = 起点上下文大小（唯一人工输入）、`--end-seq` = 钉住终点；`--start-tokens` 降为 legacy 仅观测 ⇒ 单独给 ⇒ exit 2）⇒ **复算命令** = `bun scripts/plan-root-context-check.ts --session ses_dd4b56be4ffenL01sU3U6ixM41 --start-ctx 129269 --end-seq 912 --json` ⇒ **exit 0**、**`ctxIncrement = 56,548`**（起点 ctx 129,269 / 终点 ctx 185,817，seq=912）｜⚠ **原口径降级为观测项**：原口径 `session_v2.tokens_input` 增量实测 **+196,248**（**保留在案、不隐藏**），其失真根因 = **供应商 prompt-cache 失效重发**（单次 **143,205**，占该口径增量 **77%**；而那一轮前后的**真实上下文大小几乎不变** ⇒ 旧口径对任何有空闲窗口的会话系统性误判 FAIL）⇒ 已由裁决改判「上下文增长」 |

## 非目标

- **不改 ADR 决策**：V11b / V7 的判据真源位置不变（本 change 只补载体与实测）。⚠ **例外（不在本 change 的改动面）**：2026-11-30 的 **V7 口径勘误**（判据量测从 `tokens_input` 增量改为「根上下文增长」）由 **architect** 落 ADR（`docs/adr/ADR-plan-synthesis-offload.md` 的 V7 行）；本 change 的载体与实测**跟随**该裁决，不自行改判据正文。
- **不改机制面**：`lib/plan-topics.ts` / `scripts/plan-topic-check.ts` / `scripts/plan-synthesis-check.ts` 判据不改（V11b 的载体是**新增**的查询/脚本，不是改既有判据）。
- **不重跑 A/B**：V8 的 A/B 已由主 change 完成（A 档 PASS），本 change 不重做。

## 交付物

- V11b 的判据载体（查询 + 可机读输出）及其测试；
- V7 的实测记录（含口径、排除段、观测值）；
- 两项的结论回填到 ADR 的 V11b / V7 行（**只回填状态与证据指针，不改判据**）。

## 风险

| 风险 | 缓解 |
|---|---|
| V11b 的 `session_message` 形状随上游版本变化 | 载体落 `scripts/` 且带测试；形状变化时应**响亮失败**而不是静默空结果 |
| V7 的新根会话仍受「根已吸收材料」污染 | 起新根会话、按 **ADR 的 V7 判据口径**重跑，并在记录里写明「与主 change 的口径对照 + 排除了哪些段」 |
