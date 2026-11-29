# V7 实测 Runbook（新根会话执行）

> 目标：闭合 `openspec/changes/plan-synthesis-offload-followups/` 的 **AC2 = ADR V7**
> （根 `tokens_input` 增量 ≤ 60,000 且根无 `nodes/n[1-7]/RESULT.md` 的 read）。
> **必须在新的根会话里跑**：本仓当前会话的根已吸收全部材料 ⇒ 增量不可归因。

## 0. 前置

| 项 | 值 |
|---|---|
| 会话 | **新起一个 `plan` 根会话**（不得复用任何已有会话；不得先读任何 `nodes/*/RESULT.md`） |
| topic | 新建（或用 `v7-probe` 的图作模板），**7 个内容节点 `n1`–`n7` + 1 个合成 `m1`** |
| 合成模型 | `plan-models.json` 的 `synthesis.model`（当前 = `opencode-go/kimi-k3.1-pro`，变体照配置） |
| 上游材料 | 可复用已提交的 BRIEF（`docs/CHANGELOG` v2.66–v2.7x 的 7 节点 BRIEF），**不要**把材料正文贴进根上下文 |

⚠ **不得**用 `accept-with-gap` 绕过；⚠ 若实跑成 8 内容节点（或节点 id 不匹配 `n1`–`n7`）⇒ **不得判 PASS**，先由 architect 改判据。

## 1. 量测（根侧；判据已载具化）

**载体**：`scripts/plan-root-context-check.ts`（2026-11-29 落地；自包含、只读 DB）。
它把 V7 的两项都变成一次查询：`session_v2.tokens_input`（当前上下文大小，非累计）与 `--start-tokens` 的差；
`session_part` 里 `type='tool'` 且 `name='read'` 的路径 → 匹配 `nodes/n<k>/RESULT.md`（`k ≥ 1`）。

1. **起点快照（唯一人工输入）**：根会话尚未派发任何节点时，记 `tokens_input`。
2. 照常 `ready` → `claim` → 平台派发 → `close`，7 个内容节点逐个完成。
3. 派发合成节点 `m1` → `close`。
4. 根**只读** `nodes/m1/RESULT.md`（**不得**读 `nodes/n1..n7/RESULT.md`）。
5. **出结论**：

```bash
bun scripts/plan-root-context-check.ts --session <根会话id> --start-tokens <起点> --json
```

| 退出码 | 含义 |
|---|---|
| `0` | 两项都 PASS |
| `1` | FAIL（增量超限 或 读过内容节点 RESULT）—— 报告里会指出哪项、差多少 |
| `2` | 用法错（典型：`--start-tokens` 填成了派发后的值） |
| `3` | 不可观测（会话不存在 / `tokens_input = 0`） |

⚠ **起点没记怎么办**：可用「派发前最后一条 assistant 消息的 `data.tokens.input`」近似
（`session_message` 里逐条有 `tokens.input`），**必须在报告里标明是近似口径**、并说明偏差来源
（该值与 `session_v2.tokens_input` 不是同一字段）。
⚠ **载体只对根会话有意义**：合成/worker 子会话**本来就要**读 `nodes/n*/RESULT.md` ⇒ 对它们跑必 FAIL。

**判据**：增量 **≤ 60,000**（对照：根自己做 = 114,842）；且根无内容节点 RESULT 的 `read`。

## 2. 断言（可机判）

- **无 n[1-7] 的 RESULT read**：查根的 `session_part.data`，不得出现 `nodes/n[1-7]/RESULT.md` 的 read 调用；允许且只允许 `nodes/m1/RESULT.md`。
- **排除探针量测段**：两次 `tokens_input` 快照之间不得包含「为量测而打开的辅助读取」（例如读 `ab-verdict.md`、跑统计脚本）——若做过，在报告里**逐项列出并说明如何扣除**（无法扣除 ⇒ 本次不算）。

## 3. 落盘

写 `.rddf/reviews/plan-synthesis-offload-v7-root-context.md`，必含：

| 节 | 内容 |
|---|---|
| 会话与图 | 新根会话 id / topic slug / `graph.json` 的节点清单（证明 7+1） |
| 覆盖模型 | `plan-models.json` 的 `synthesis.model` 实际值 + 合成节点结算记录里的 `model_id` |
| 两项观测 | 起点 / 终点 `tokens_input` + 增量；n[1-7] 的 read 命中数（应为 0） |
| 排除段 | 明确列出被排除的量测辅助动作 |
| 结论 | 两项各自 PASS/FAIL（分开记，不要合并成一个「总体 PASS」） |

## 4. 回填（同一批）

1. `docs/adr/ADR-plan-synthesis-offload.md` 的 **V7 行**：状态 ⬜ → ✅ + 证据指针（新报告）+ 实测增量与对照并列。
2. `openspec/changes/plan-synthesis-offload-followups/proposal.md` 的 **AC2** ⇒ ✅；`tasks.md` 对应项勾选。
3. `docs/CHANGELOG.md` 记一条（含增量、read 命中数、排除段）。
4. change 收口：AC1 + AC2 全绿 ⇒ 可归档（`openspec archive`）。

## 5. 顺手可采的观察值（不额外开成本）

- ADR `ADR-plan-collaboration-hardening` 的 **V11**（观察指标，不作 gate）：同口径的根增量，与 `62,720` 并列报告；⚠ 合成节点**不钉 `m1` 字面**（按 `max(非 cancelled m*)` 取）。
- 若同一会话里能顺带记录「provider 实际服务模型」（`scripts/plan-model-served-check.ts --session <id> --expect <model>`）⇒ 给 V11b 的宿主侧再添一个数据点。

## 6. 已知坑

- `tokens_input` 是**上下文大小**，不是累计成本 ⇒ 两次快照之间不要做无关读（会让增量失真）。
- 合成节点的 BRIEF 必须点名「上游最重/必须上报的项必须进结论层」（V6 教训），否则合成产物会被判 `synth_conclusion_layer_missing`。
- 节点 → session id 只能从 `session_v2.title` 推（仓内不含 `ses_*`）。
