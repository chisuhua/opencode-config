# v7-root-ctx — V7 实测 topic（7 内容节点 + 1 合成节点）

## 目标

在**新根会话**里按 ADR `ADR-plan-synthesis-offload` 的 **V7 判据口径**实测「合成步骤外置」的根上下文降幅：
7 个内容节点（`nodes/n1`–`nodes/n7`）+ 1 个合成节点（`nodes/m1`），**根只读 `nodes/m1/RESULT.md`**，
再用判据载体 `scripts/plan-root-context-check.ts` 一次出结论（增量 ≤ 60,000 且根无 `nodes/n[1-7]/RESULT.md` 的 read）。

本 topic 自身的产物（合成稿）**不是**交付物 —— 交付物是根的**观测值**（落在 `.rddf/reviews/plan-synthesis-offload-v7-root-context.md`）。

## 边界

- 内容节点与合成节点的产出**只用于喂饱体量**（可比的量级 ≈ 200 KB）；本 topic 不产出新的架构决策。
- 根**不得**读 `nodes/n1..n7/RESULT.md`（V7 判据项）；根只读 `nodes/m1/RESULT.md`。
- 父（根）是 `graph.json` / `TOPIC.md` / `BRIEF.md` 的唯一写者；子会话只写自己的 `TODO.md` / `RESULT.md`。

## 全局约束

- 内容节点：**默认档**模型（`plan-models.json` 的 `content.model = null`）；合成节点 `m1`：**覆盖模型** `opencode-go/kimi-k3.1-pro#high`（`plan-models.json` 的 `synthesis.model`）。
- 载荷 token 固定（裁决 R1）⇒ 合成判据（`plan-synthesis-check.ts --strict-token`）可复算。
- 先 `claim` 后 spawn、完成即 `close`（先登记后 spawn；同一节点不得派两次）。
- 合成 BRIEF 的五节结构 + `## 根裁决集`（R1–R3）不得删改。

## 前提与证伪条件

- **P1（未裁决 ⇒ 仅作前提候选 + 证伪条件，不得当依据）**：复用 `v7-probe`（2026-11-27）的 7 份 BRIEF 作为本次内容节点契约 ⇒ 内容节点产出与上次**同题不同解**（仓内文件已变：`ADR-plan-collaboration-hardening` 2026-11-29、`ADR-rollback-manifest-enforcement` 2026-11-30 更新）。**证伪条件**：某节点若因仓内已变而给不出 `path:line` 依据 ⇒ 该节点须显式标注「上游语义（未在本仓核实）」，**不得编造** `path:line`；若节点因此无法交付 ⇒ 该节点不判 PASS。
- **P2（未裁决 ⇒ 仅作前提候选 + 证伪条件，不得当依据）**：本次根增量与主 change 的「根自己做 = 114,842」**口径不同**（起点不同、topic 不同、题面不同）⇒ 只作**量级对照**，不作严格等价比较。**证伪条件**：报告里若出现「降幅 ≥ X%」这类换算 ⇒ 该换算作废，只报绝对增量。
- **P3（未裁决 ⇒ 仅作前提候选 + 证伪条件，不得当依据）**：载体的 read 判据**按路径模式**匹配（`nodes/n<k>/RESULT.md`，`k ≥ 1`）、**不按 topic 作用域** ⇒ 跨 topic 的同名路径也会命中。**证伪条件**：根的会话历史里若出现过任何 `nodes/n<k>/RESULT.md` 的 read（哪怕在别的 topic）⇒ 本次**不得**判 PASS。
- **P4（未裁决 ⇒ 仅作前提候选 + 证伪条件，不得当依据）**：`session_v2.tokens_input` 是**上下文大小**、不是累计成本 ⇒ 两次快照之间的任何无关读都会抬高终点。**证伪条件**：起点与终点之间若发生「与本 topic 无关的读」⇒ 必须在报告的「排除段」逐项列出；无法扣除 ⇒ 本次不算。
- **P5（未裁决 ⇒ 仅作前提候选 + 证伪条件，不得当依据）**：合成节点用覆盖模型（强档）派发，弱档实测会丢掉上游标为「最重」的项。**证伪条件**：若 `plan-models-check.sh` 的 `models_checked ≠ "ok"` ⇒ **不得派发**合成节点（不得猜模型 ID）；若 provider 拒识 ⇒ 按 `synthesis.fallback[]` 顺序换模型**重新 claim** 后派发。

- **P6（未裁决 ⇒ 仅作前提候选 + 证伪条件，不得当依据；来自 metis 差距分析）**：**起点协议 = A/B 双快照** —— A＝写完 `TOPIC.md`/`graph.json`/7 份 `BRIEF.md` 之后、**首次 claim 之前**（判定用 `--start-tokens` = A，与主 change 的 T0「派发前、同为写完 BRIEF 之后」**窗口定义同源**）；B＝topic 准备之前（补充值，只作分解用）。**证伪条件**：若报告只给单一增量而不区分 A/B ⇒ 口径不可复核。
- **P7（未裁决 ⇒ 仅作前提候选 + 证伪条件，不得当依据）**：**材料体量与判别力** —— 60,000 的上限**未做跨规模标定**；本次的 7 份 `RESULT.md` 合计若显著小于主 change 的 244,703 B ⇒ 判别力不足，结论只作**上限判据**、**不作等价对照**。**证伪条件**：报告若出现「降幅 ≥ X%」的换算 ⇒ 该换算作废（起点与题面不同源）。
- **P8（未裁决 ⇒ 仅作前提候选 + 证伪条件，不得当依据）**：**通道纪律（最高优先）** —— 载体的 read 判据只看 `session_part.type='tool'` 的 `state.input`，**工具输出完全不被检查** ⇒ 任何 shell/bun **不得**触碰 `nodes/n*/RESULT*`（无论输入路径还是输出回显，含目录级 / glob / `wc` / `grep`）；体积统计一律用**不含字面路径**的 glob 形式。**证伪条件**：若报告的「非 read 调用人工清单」里出现任何内容节点 RESULT 的路径或片段 ⇒ 本次**不得**判 PASS。
- **P9（未裁决 ⇒ 仅作前提候选 + 证伪条件，不得当依据）**：**采样纪律** —— 载体**只跑一次**、用 `> file` 重定向并**单独保存退出码**（禁 `tee` / 禁管道，它会把 1/2/3 洗成 0）；默认口径（不传 `--max-increment` / `--content-prefix`）⇒ `deviations` 必为空、`evidenceValid` 必为 true。**证伪条件**：`deviations` 非空 ⇒ 报告不得作为 V7 证据（`ok=true` 也不例外）。
- **P10（未裁决 ⇒ 仅作前提候选 + 证伪条件，不得当依据）**：**形状防伪** —— 内容节点必须真有 `claim` 登记的 attempt（≥1 条已闭合、`finished_at` 晚于起点）⇒ **禁止**把旧 topic 的 `RESULT.md` 复制进本 topic（`deriveStatus` 只看文件在场 ⇒ 会伪造出「done」）。**证伪条件**：任一内容节点缺闭合 attempt ⇒ 本次判无效。
- **P11（未裁决 ⇒ 仅作前提候选 + 证伪条件，不得当依据）**：**结算与回填的一致性** —— `TOPIC.md` 里**只允许一处** `## 结算记录`（禁在代码围栏里贴模板 ⇒ `parseSettlementRecord` 取第一个）；结算**最后写**（写完不再动图，否则 `answer_node` 过期 ⇒ `settlement_failed_not_superseded`）；回填须**四处同步**（ADR 的 V7 行 + ADR 的概括/未闭合项段 + proposal 的 AC2 + `tasks.md`）+ `docs/CHANGELOG.md` 一条。**证伪条件**：若 ADR 仍留「V7 实测仍未做」的表述 ⇒ 文档自相矛盾，不得归档。

## 非目标

- 不改 ADR 的 **V7 判据正文**（只回填状态与证据指针）。
- 不改机制面（`lib/plan-topics.ts` / `scripts/plan-topic-check.ts` / `scripts/plan-synthesis-check.ts` 判据不改）。
- 不在本 topic 内重做 A/B（V8 的 A/B 已由主 change 完成）。
- 不把本 topic 的合成稿当成交付物；不在本 topic 内做新的架构决策。
- 不为「让判据变绿」而放宽任何判据口径（尤其不用 `accept-with-gap` 绕过可修复码）。

## 目标审查结论

- 目标**可判定**：两项观测（根增量、内容节点 RESULT 的 read 命中数）由载体一条命令产出；节点数口径（7 内容 + 1 合成）与 V7 判据**同构** ⇒ 可判 PASS / FAIL。
- 目标**范围已定**：只测「根把 7+1 的 topic 派出去」这条路径，不测 A/B、不重跑 V8、不改判据。
- **不可观测已识别**（不冒充全绿）：载体 exit 3（DB 不可读 / 查询期失败 / 会话不存在 / `tokens_input = 0` / 零 tool part）⇒ 报告必须记「不可观测」；`deviations` 非空 ⇒ 报告不得作为 V7 证据。
- **人工裁决项已识别**：载体的 `probeHits`（非 `read` 通道命中内容节点 RESULT）**不参与判定**，但报告须逐条裁决并写明理由。
- **风险已登记**：合成判据若出**可修复码**（如 `synth_heavy_item_not_in_conclusion`）⇒ 按 D4 追加更大的合成节点并跑通后再写结算记录，**不得** `accept-with-gap` 绕过。

## 结算记录

```yaml
checked_at: 2026-11-30T08:22:00Z
synthesis_check_exit: 1
blocking: [synth_token_missing]
answer_node: m1
action: accept-with-gap
gap_reason: 6 处 synth_token_missing 全部是结构性假阳性——严重度标记位出现在上游的小节标题（如 n5 的「### K1（最重）槽位竞争：…」）或描述性散文行（n4 的「载荷 token：`merge-ungated-no-gate` 与「（最重）」标注同行…」）里，判据的 TOKEN_AFTER 要求标记后紧邻 slug 或 path:line，故抽不出稳定 token。上游 n3/n4/n6/n7 的 9 个强制载荷 token 均已按父的强制条款逐字落地且与标注同行；m1 的 §反哺清单已穷尽上游全部 32 个带 token 的标记项（无 synth_heavy_item_not_in_conclusion），可修复码 synth_conclusion_layer_missing / synth_ruling_not_propagated 均已清零。该码属上游属性且在本 topic 内不可修复（父不得改写子会话产物；重跑节点会破坏 V7 判据要求的 7 内容节点 + 1 合成节点形状），故按 D4 走 accept-with-gap 而非 supersede。注意：本 topic 的结算只覆盖合成产物质量，不覆盖 V7 判据结论——V7 的实测结果与口径裁决见 .rddf/reviews/plan-synthesis-offload-v7-root-context.md。
model_resolution: config
model_id: opencode-go/kimi-k3.1-pro#high
```
