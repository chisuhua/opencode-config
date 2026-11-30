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

**前置一步（必做）**：派发前先核 `graph.json` 的 `nodes[].id` **恰为** `n1`…`n7`（+ 合成 `m1`）：

```bash
python3 -c "import json;print([n['id'] for n in json.load(open('<topic>/graph.json'))['nodes']])"
```

⚠ 若实跑成 8 内容节点（或节点 id 不匹配 `n1`–`n7`）⇒ **不得判 PASS**，先由 architect 改判据。
⚠ **不得**用 `accept-with-gap` 绕过。
⚠ 载体按 `nodes/n<k>/RESULT.md`（`k ≥ 1`）匹配 ⇒ 比字面 `n[1-7]` **宽**（`n8`+ 也会命中）；且按**路径模式**匹配、**不按 topic 作用域**。

## 0.5 字段核形（2026-11-29 实测；**2026-11-30 第二次勘误 ⛔**）

> ⛔ **2026-11-30 勘误（本次 V7 实测以 DB 实测证伪）**：`session_v2.tokens_input` **不是**「当前上下文大小」—— 它实测 ≈ **Σ 每轮 assistant 未命中缓存的 `input`**（**累计值**）；真实上下文大小 = 末轮 `input + cache.read`（本次实测：末轮 ctx 186,193（⚠ 该值为写本节时的**会话最新末轮**；判据止点 `seq=912` 的 ctx 为 **185,817**），而同刻 `tokens_input` = 320,634）。**权威源** = 用户 2026-11-30 的裁决 + ADR `docs/adr/ADR-plan-synthesis-offload.md` 的 V7 行（含口径勘误与证据指针）；**原文位置** = 本节下一行那句「`session_v2.tokens_input` = **当前上下文大小**」（已就地标 ❌）。⇒ **判据口径已于 2026-11-30 由用户裁决改为「根上下文增长（`input + cache.read`）增量」**（证据报告 `.rddf/reviews/plan-synthesis-offload-v7-root-context.md`）；载体 `scripts/plan-root-context-check.ts` 已随之改口径（`--start-ctx` / `--end-seq`）。**下面 2026-11-29 的原始表述保留作沿革，但不要再据它取起点。**

- `session_v2.tokens_input` = **当前上下文大小**（❌ 已被 2026-11-30 实测证伪：实为 Σ 未命中 `input` 的累计值）；`session_message.data.tokens` = `{input, output, reasoning, cache:{read,write}}`。
- **`tokens.input` 单独 ≠ 上下文大小**（实测：`input` = 1,603 而 `cache.read` = 97,152，二者之和 ≈ 完整的上下文 ~98,755）。
  ⇒ 若要用消息级近似，口径必须是 **`tokens.input + tokens.cache.read`**（并与 `session_v2.tokens_input` 标注为「近似、差 ~5k」）。
- ⚠ **它与载体口径的起点不同 ⇒ 不可直接相减**：消息级首末差的起点是「**首条** assistant 上下文」，载体的起点是「**派发前**人工快照」⇒ 二者之差混着「首条 assistant 的基线上下文」与「末条 assistant 之后的新增」⇒ **不能用两数之差论证谁更严**（那个差值隐含「起点 = 0」）。⇒ **判定一律以载体为准**；消息级数只作旁证，且若要引用对照值 114,842（会话级口径）**必须用会话级口径算**。

## 1. 量测（根侧；判据已载具化）

**载体**：`scripts/plan-root-context-check.ts`（2026-11-29 落地；**2026-11-30 改口径**；自包含、只读 DB）。
它把 V7 的两项都变成一次查询：**根上下文增长** = (终点轮 assistant 的 `input + cache.read`) − (起点处的上下文大小)（`--start-ctx` / `--end-seq`）；
`session_part` 里 `type='tool'` 且 `name='read'` 的路径 → 匹配 `nodes/n<k>/RESULT.md`（`k ≥ 1`）。

1. **起点快照（唯一人工输入）**：根会话**尚未派发任何节点**时，记「**起点处的上下文大小**」= 该时刻末轮 assistant 的 `input + cache.read`（⚠ **不是** `session_v2.tokens_input` —— 见 §0.5 的 ⛔ 勘误：那个字段是 Σ 未命中 `input` 的累计值）。⚠ 取值口径要写进报告（本次实测：起点 ctx **129,269**，对应 `seq=484`）。
2. 照常 `ready` → `claim` → 平台派发 → `close`，7 个内容节点逐个完成。
3. 派发合成节点 `m1` → `close`。
4. 根**只读** `nodes/m1/RESULT.md`（**不得**读 `nodes/n1..n7/RESULT.md`）。
5. **出结论**：

```bash
# 2026-11-30 口径勘误后的现行形态（判据口径 = 根上下文增长）
bun scripts/plan-root-context-check.ts --session <根会话id> --start-ctx <起点处的上下文大小> --end-seq <终点消息seq> [--replay] --json
```

> ⚠ **2026-11-30 实跑用的是改口径前的形态**：`--start-tokens <起点>`（判据量测 = `session_v2.tokens_input` 增量）⇒ 其字面判定为 **FAIL（196,248）**，其中 **143,205 = 单次 provider prompt-cache 失效重发**（根空闲 13.5 分钟等 n7 ⇒ 缓存过期 ⇒ 整上下文重发，而该轮前后真实 ctx 几乎不变 142,533 → 143,392）。改口径后用 `--start-ctx 129269 --end-seq 912` **复算得 56,548（exit 0）**，与在案值一致。⚠ **`--start-tokens` 现降级为「仅观测」**：单独给 ⇒ **exit 2**（用法错：缺 `--start-ctx`）。

| 退出码 | 含义 |
|---|---|
| `0` | 两项都 PASS（⚠ 若 `deviations` 非空 ⇒ 证据**无效**，见下） |
| `1` | FAIL（增量超限 或 读过内容节点 RESULT）—— 报告里会指出哪项、差多少 |
| `2` | 用法错：**起点 ctx ≥ 终点 ctx** —— ⚠ **等号** = 忘了在派发前记快照、事后拿**终点值**当起点（增长会是 0 ⇒ 假绿）；**大于** = 记错 / 记大 / 会话压缩 ⇒ 增长不可归因。⚠ **派发后取起点不会被 exit 2 逮到**（起点偏小 ⇒ 增长被低估 ⇒ **偏绿**）⇒ 起点必须取自派发前 |
| `3` | **不可观测**（DB 不可读 / **查询期失败（表缺失 / 列改名）** / 会话不存在 / `input+cache.read = 0` / **零 tool part**）—— ⚠ 无观测 ≠ 全绿 |

⚠ **起点没记怎么办**：用「派发前最后一条 assistant 消息的 **`data.tokens.input + data.tokens.cache.read`**」作起点 ——
**这已经是现行判据口径**（不再是「近似」）；⚠ 但必须自行确认那条消息确实是**派发前**的（**「哪一轮是派发前」不可机判**，这是人工口径唯一的残余风险 ⇒ 取偏小会偏绿，须在报告里写明取法）。
⚠ 旧文里的「该和 ≈ 98,755 而 `session_v2.tokens_input` = 104,385，差 ~5k」**对照作废** —— 两者量的不是同一个东西（见 §0.5 ⛔ 勘误）。
⚠ **载体只对根会话有意义**：合成/worker 子会话**本来就要**读 `nodes/n*/RESULT.md` ⇒ 对它们跑必 FAIL。

**判据**：增量 **≤ 60,000**（对照：根自己做 = 114,842）；且根无内容节点 RESULT 的 `read`。

⚠ **证据有效性 ≠ 判据结果**：若传了非默认的 `--max-increment` / `--content-prefix`，报告里 `deviations` 非空、`evidenceValid = false` ⇒ **不得**作为 V7 证据（stderr 会打醒目标记）。
⚠ **止点纪律（v2.91）**：`--end-seq` 不是末轮带 token 观测的 assistant ⇒ 默认记 `deviation`、`evidenceValid = false`（防把终点钉早、把增长做小）；**回放历史证据**须显式 `--replay`（报告 `replay: true` + `latestObservedSeq`）。

⚠ **操作纪律**：载体必须在步骤 4（根只读 `m1/RESULT.md`）之后**立刻**跑，**跑前不得再读任何文件**（含本 runbook / 报告模板 / 统计脚本）—— 否则终点 ctx 已被抬高 ⇒ 增长虚高（偏严）。
⚠ **两个口径的时间窗不同步**：`read` 项覆盖**整个会话**，增量只覆盖「起点 → 跑载体时刻」。

## 2. 断言（可机判）

- **无 n[1-7] 的 RESULT read（判据项，机判）**：载体只认 `name='read'` 的路径；允许且只允许 `nodes/m1/RESULT.md`。
- **无「旁路读」（人工裁决项）**：载体的 `probeHits` 会列出**任何非 `read` 的 tool** 在 `state.input` 里出现内容节点 RESULT 路径的调用（`bash cat …/RESULT.md`、`grep … nodes/n1/RESULT.md`、`execute` 的 code 等）。⚠ **机器不判它们**（V7 字面只禁 read），但报告里**每一条都要人工裁决并写明理由** —— 因为正文一旦进了根上下文，增量那一项才是唯一能发现它的信号。
- **排除探针量测段**：两次 **ctx 快照**（起点 / 终点）之间不得包含「为量测而打开的辅助读取」（例如读 `ab-verdict.md`、跑统计脚本）——若做过，在报告里**逐项列出并说明如何扣除**（无法扣除 ⇒ 本次不算）。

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

⚠ **判据口径的第二次勘误（2026-11-30，用户裁决）**：V7 判据的量测口径由「根 `session_v2.tokens_input` 增量」改为「**根上下文增长**（末轮 assistant 的 `input + cache.read`）增量 ≤ 60,000」。**根因**：`session_v2.tokens_input` 实为 **Σ 未命中缓存的 `input`**（累计值），而「派发外置」工作流**必然让根空闲**（根要等 worker）⇒ 空闲跨过供应商 prompt-cache TTL ⇒ 下一轮整上下文被重发被计成「新增输入」（本次 143,205，占原口径增量 77%）⇒ **旧口径对任何有空闲窗口的会话都会系统性误判 FAIL**。载体已改口径（`--start-ctx` / `--end-seq`；`--start-tokens` 降级为仅观测），36 例单测含「cache-miss 轮不计入增长」。证据：`.rddf/reviews/plan-synthesis-offload-v7-root-context.md`；ADR `docs/adr/ADR-plan-synthesis-offload.md` 的 V7 行（含口径勘误与权威源）。

⚠ **旧交接件已勘误（2026-11-30）**：`.rddf/reviews/plan-synthesis-offload-v7-probe-spec.md` 的 §1 原用「首末 `$.tokens.input` 相减」（那是**未命中缓存**的部分 ⇒ 小两个数量级 ⇒ **假绿**）⇒ 已按实测改为 `input + cache.read` 并加 ⛔ 横幅；**但它的起点（首条 assistant）仍与载体（派发前快照）不同源** ⇒ 该文件只作**旁证**，判定仍以本 runbook + 载体为准。
> **权威源** = `docs/adr/ADR-plan-synthesis-offload.md` 的 **V7** 行（判据真源）；**原文位置** = `.rddf/reviews/plan-synthesis-offload-v7-probe-spec.md` 的 **§1**（量测口径与两条 SQL）与 **§4**（交接用 prompt）。

- `tokens_input` 是**上下文大小**，不是累计成本 ⇒ 两次快照之间不要做无关读（会让增量失真）。
- 合成节点的 BRIEF 必须点名「上游最重/必须上报的项必须进结论层」（V6 教训），否则合成产物会被判 `synth_conclusion_layer_missing`。
- 节点 → session id 只能从 `session_v2.title` 推（仓内不含 `ses_*`）。
