# front → build 两节点工程交接：试验协议（第 0 步）

> **本文件是试验协议，不是实施计划。** 目的是在**不写任何新机制**的前提下，验证一件事：
> 「front 只派发、后端只写具名交付物、下游只拿指针」这条交接链**到底有没有价值**，
> 以及它的失败形态长什么样。
>
> **来源**：oracle 对「front 作编排层」方案的评审（建议第 0 步）＋ 业界证据
> （Anthropic「3–10× token / lost context at each handoff」、Cognition「context loss」、
> Claude Code「one message is never the sender's conversation history」）。
> 相关既有决策：`docs/adr/ADR-front-multi-backend.md`（多后端编排，已 Accepted）、
> `docs/adr/ADR-plan-synthesis-offload.md`（合成必须外置，父吸收 244,703 B ⇒ +114,842 tokens，
> 合成读入占 69%）、`docs/adr/ADR-backend-handoff-role-class.md`（role_class = 能力类，非人设）。

---

## 1. Goal

**一句话**：用两个真实工程任务，验证「具名交付物 + 指针」的后端间交接，是否能在**不牺牲主线上下文**的前提下把多节点工程跑通。

**成功判据（试验结束时必须逐条给出结论）**：

| # | 判据 | 怎么看 |
|---|---|---|
| G1 | front 侧的上下文增量**显著小于**「front 通读上游全文」的情形 | 试验前后对比 front 会话上下文增量（用 `input + cache.read` 同口径起止点，**不**用累计 `tokens_input`） |
| G2 | 下游**没有丢失**上游的决策与边界（隐性知识不丢） | checker 的 `decision_not_carried` / `carry_unknown_decision` 全绿 ＋ 人工读 B 的 RESULT 对照 A 的决策 |
| G3 | 交接链**可机判**（不是 prompt 约定） | `scripts/pipeline-handoff-check.ts` 退出码 0 ＋ 阻断项 0 |
| G4 | 顺序与槽位不被打乱（不并发写同树） | `sessions` 读：同一 `work_root` 同时只有一个活跃后端；B 的派发晚于 A 的终结 |

**失败判据（任一命中 ⇒ 试验结论为「交接链不成立」，回第 2 节换形态）**：

- G2 不成立（决策/边界丢失）⇒ **具名交付物不足** ⇒ 需要「决策留痕 + 负证据」进 RESULT
- G1 不成立（front 上下文没降）⇒ **front 读了全文** ⇒ 交接形态退化为转写 ⇒ 需改为 manifest-only 投递
- G3 不成立（检查器抓不到问题）⇒ 判据不可机判 ⇒ 不得据此固化任何 ADR
- 出现**同树双写 / 槽位冲突 / 证据失真** ⇒ 试验作废（不是交接的问题，是并发模型的问题）

---

## 2. 试验边界（明确不做的事）

| 不做 | 原因 |
|---|---|
| **不改 `plugins/delegate.ts` / `lib/delegate-core.ts` / 权限配置** | 本步只验证交接形态；机制改动属第 2 步（子 ADR `ADR-front-engineering-pipeline-handoff`） |
| **不做后端互派（A→B 直连）** | oracle 明确否决（递归权限 / owner 归属 / 槽位 / 审计四重缺口）；交接只经**交付物**，不经后端互派 |
| **不做并行** | 同 worktree 单槽；并行需独立 worktree ＋ 合并协议（现状「仍后置」，见 `ADR-front-multi-backend` D6.4） |
| **不做 persona / 人设** | 业界实证：固定角色表是 anti-pattern（Agent Patterns Catalog）；人设只影响提示、不影响写域；本期不需要 |
| **不引入持久 DAG / run 元数据** | 前置未验证；先手写一次，看真实需要什么 |
| **不在本治理仓做试验** | 避免治理面污染；用一次性 scratch 工程 |

---

## 3. 角色与职责（试验期）

| 角色 | 谁 | 职责 | 硬约束 |
|---|---|---|---|
| 编排层 | `front` 会话 | 派发 A → 读 A 的 **manifest**（不读 RESULT 全文）→ 派发 B → 向用户汇报 | `edit: deny` ⇒ **不能写任何产物**；shell 白名单里**没有 `git worktree add`** ⇒ 并行不可用 |
| 执行层 A | `build` 后端（`goal_key` = A 的意图） | 实现任务 A，落 `RESULT.md` ＋ `manifest.md` | 只写自己的节点目录 |
| 执行层 B | `build` 后端（`goal_key` = B 的意图，**不同于 A**） | 消费 A 的 manifest 指针，落 `brief-received.md` ＋ `RESULT.md` | 只写自己的节点目录；**A 的交付物是只读输入，不进 B 的可写 scope** |
| 试验执行者 | 人 / 会话（**不是 front**） | 建 scratch 工程、跑 checker、填试验记录 | front 不落盘 ⇒ 试验元数据由执行者写 |

> ⚠ **两个后端必须不同 `goal_key`**：`goal_key` 是后端判等键（`{repo, intent}`），同 key 会**复用同一会话** ⇒ 上下文串味。

---

## 4. 产物格式（固定小节）

### 4.1 `A/RESULT.md` —— 具名交付物（**后端写**）

九个固定小节，**缺一即阻断**（checker `result_sections_missing`）：

```markdown
# RESULT — <node_id>

## 1. 标识
- node_id: A
- run_id: <slug>
- goal_key: <slug>          # = delegate 的 goal_key.intent（用于与 ledger 关联）
- started_at: <ISO8601>
- completed_at: <ISO8601>

## 2. 输入
- <上游 node_id> :: <manifest 路径> :: <版本>

## 3. 输出
- <产物路径>

## 4. 验收
- <判据> :: PASS|FAIL :: <命令 + 退出码 + 证据>

## 5. 决策
- D1 :: <结论> :: <理由>

## 6. 假设
- <本结论成立所依赖的前提>

## 7. 开放问题
- <未决问题 / 明确写「无」>

## 8. 失败与未覆盖
- <失败尝试形成的负证据 / 未跑的测试 / flaky>

## 9. 下游契约
- <上游 node_id>/<决策 ID> :: 已回指 :: <说明>
```

> **第 5 节（决策 + 稳定 ID）与第 8 节（负证据）是不可省的** —— 它们是「换上下文后最容易丢、但事后才显重要」的部分
> （Anthropic：*"overly aggressive compaction can result in the loss of subtle but critical context"*）。
> 决策 ID 稳定 ⇒ 下游回指可被机判（编号覆盖）。

### 4.2 `A/manifest.md` —— front 只读的小索引（**后端写**）

```markdown
# MANIFEST — <node_id>
- node_id: A
- run_id: <slug>
- result_path: RESULT.md
- version: v1
- decision_ids: D1, D2
- acceptance: PASS 1/1
- open_questions: 1
```

> **front 只读这个文件**。manifest 是「front 的上下文不被污染」的**物理载体**：
> 没有它，front 只能读 `RESULT.md` 全文（`ADR-plan-synthesis-offload` 的失败模式）。

### 4.3 `B/brief-received.md` —— B 实际收到的简报副本（**后端写**）

> ⚠ **简报没有完整落盘渠道**：delegate 插件的 ledger 落盘了简报的 **`goal` / `scope` / `goal_key`**
> （`lib/delegate-core.ts:2625-2634`、`lib/delegate-async.ts:1455-1465`），但**不落** `task` / `acceptance` / `constraints`。
> ⇒ 两种证据源：
> - **ledger（独立取证，优先）**：`dispatch` 派发行的 `recorded_at`（**派发时刻**）＋ `goal`（**实际派发的目标文本**）
> - **后端自存副本（自述，兜底）**：B 把收到的简报原文抄一份 ⇒ `task` / `acceptance` 部分只有它能核验
>
> checker 会自动按「ledger 优先、缺则自述」取舍，并在输出里标注证据来源。

```markdown
任务：<B 的一句话任务>

上游交付物指针：../A/manifest.md（version v1）
必须回指上游决策：A/D1、A/D2
```

**形态判据**：简报里**只允许**指针 + 决策 ID + 用户裁决（R1…Rn）+ B 自己的验收判据；
**禁止**出现上游 RESULT 的**内容正文**（checker `handoff_content_copied` / `handoff_brief_too_large`）。

> ⚠ **不要用「小节标题」当判据**：两个节点**共用同一套 RESULT 骨架** ⇒ 下游简报里带自己的骨架标题是**合法形态**，
> 用标题判定会**必然误报**。checker 因此改为**内容级**检测（上游的决策 / 假设 / 开放问题 / 失败与未覆盖的正文逐字出现在下游简报里）。

---

## 5. 简报模板（front 派发时用）

### 5.1 front → A

```jsonc
{
  "project_dir": "/abs/path/to/scratch-proj",
  "agent": "build",
  "task": "实现 <A 的任务>；产出落在 A/RESULT.md 与 A/manifest.md（按协议固定小节）",
  "goal": "A 的产物可被 B 以指针方式消费",
  "scope": ["A/"],
  "acceptance": "A/RESULT.md 含九个固定小节；A/manifest.md 存在且列出 decision_ids；每条决策有稳定 ID",
  "role_class": "builder"
}
```

### 5.2 front → B（**交接的关键**）

```jsonc
{
  "project_dir": "/abs/path/to/scratch-proj",
  "agent": "build",
  "task": "消费上游交付物指针 ../A/manifest.md（version v1），实现 <B 的任务>；必须回指上游决策 A/D1、A/D2；产出落在 B/RESULT.md 与 B/brief-received.md",
  "goal": "消费 ../A/manifest.md（v1）；回指 A/D1、A/D2；产出 B/RESULT.md 与 B/brief-received.md",
  "scope": ["B/"],
  "acceptance": "B/RESULT.md 含九个固定小节；第 9 节回指 A 的全部决策 ID；B/brief-received.md 落简报副本",
  "role_class": "builder",
  "constraints": "A 的交付物是只读输入，不得写入 A/ 目录"
}
```

> ⚠ **`scope` 只含 B 自己的目录** —— A 的交付物是只读输入，不进 B 的可写 scope（否则 scope 隔离失效）。

> ⚠⚠ **指针必须写进 `goal`，不能只写在 `task`** —— delegate 插件的 ledger **只落 `goal` / `scope`**
> （`lib/delegate-core.ts:2625-2634`）⇒ `goal` 是**唯一能被独立取证**的简报字段。
> 指针与决策 ID 只写在 `task` 里 ⇒ ledger 证据里看不到交接形态 ⇒ 只能退回后端自述副本。
> ⇒ **`goal` 字段就是「交接契约」**：它必须自带「指针 + 必回指的决策 ID」。

---

## 6. 机械检查（判据载体）

### 6.1 文件层（`scripts/pipeline-handoff-check.ts`，可机判）

```bash
bun scripts/pipeline-handoff-check.ts <trial-dir> [--json] [--max-brief-bytes N] [--ledger <ledger.jsonl>]
# 退出码：0 无阻断 / 1 有阻断 / 2 用法错 / 3 trial 目录缺失或不可解析
# `--ledger` = delegate 插件的 <stateRoot>/.rddf/state/ledger.jsonl ⇒ 独立取证
```

> ⚠ **节点 ↔ ledger 的关联靠 `goal_key.intent`**：RESULT.md 标识小节里的 `goal_key` 写 **intent 那一段**
> （slug），checker 用它匹配 ledger 行的 `goal_key.intent`。

| code | 判据 | 对应 oracle 的哪条 |
|---|---|---|
| `result_sections_missing` | RESULT 缺九个固定小节之一 | 交付物形状 |
| `result_missing` / `manifest_missing` | 节点缺具名交付物 / 缺小索引 | front 只能读全文 ⇒ 污染 |
| `upstream_missing` | 下游引用的上游不在试验目录 | 血缘完整性 |
| `decision_not_carried` | 下游未回指上游的某个决策 ID | **编号覆盖**（转写遗漏） |
| `carry_unknown_decision` | 下游回指了上游没有的决策 ID | ID 编造 / 上游已改 |
| `handoff_pointer_missing` | 下游简报里没有上游 manifest 指针 | 交接形态 |
| `handoff_content_copied` | 下游简报里出现上游 RESULT 的**内容正文**（决策 / 假设 / 开放问题 / 失败与未覆盖） | **正文搬运**（内容级确证） |
| `handoff_brief_too_large` | 简报字节 > 4000（可调） | 编排层成本 |
| `ledger_order_violation` | **ledger 独立取证**：下游派发时刻早于上游完成时刻 | **等齐屏障**（首选证据） |
| `order_violation` | （无 ledger 时）下游 `started_at` 早于上游 `completed_at`（**自述**） | 等齐屏障（自述版） |
| `downstream_started_at_missing` | 下游缺 `started_at` | 顺序不可核验 |
| `handoff_shape_self_reported`（info） | 交接形态由后端自存副本判定（无 ledger 可比对） | 证据强度标注 |
| `ledger_order_unavailable`（info） | 该边无法用 ledger 独立取证 ⇒ 退回自述时间戳 | 证据强度标注 |
| `evidence_self_reported`（info） | RESULT.md 里的时间戳来自后端自述 ⇒ 可机判但**非独立取证** | 诚实标注证据强度 |

### 6.2 操作层（front 用现有 `sessions` 读，不落文件）

| 判据 | 怎么查 | 说明 |
|---|---|---|
| 同一 `work_root` 同时只有一个活跃后端 | `sessions` 返回的 `slot.holder` | 单槽；超限 ⇒ 试验作废 |
| B 的派发晚于 A 的终结 | **checker `--ledger`**（独立取证）；辅以 `sessions` 的 `state` 转换 | 有 ledger 时机判；无 ledger 时人工 |
| front 没有读 A 的 RESULT 全文 | 试验记录里 front 的动作清单（读了哪个文件） | 结构上由「manifest 存在 ＋ 简报只含指针」保证；本条是**人工确认** |

> ⚠ **诚实标注**：最后一条**不是文件可判**。试验结论里必须写明「哪几条是机判、哪几条是人工确认」；
> checker 的 info 行会直接标出哪些判据退回了自述证据。

### 6.3 判据表（试验记录用）

| 判据 | 归属 | 通过条件 | 结论 |
|---|---|---|---|
| K1 固定小节齐 | 机判 | `result_sections_missing` 不出现 | |
| K2 决策回指全覆盖 | 机判 | `decision_not_carried` / `carry_unknown_decision` 不出现 | |
| K3 交接是指针不是转写 | 机判 | `handoff_pointer_missing` / `handoff_content_copied` / `handoff_brief_too_large` 不出现 | |
| K4 顺序正确 | 机判（ledger 优先）+ 自述兜底 | `ledger_order_violation` / `order_violation` 不出现 | |
| K5 单槽不冲突 | 人工（`sessions`） | 同一 `work_root` 无两个活跃后端 | |
| K6 front 未读全文 | 人工（动作清单） | front 只读 manifest | |
| K7 front 上下文增量 | 人工（会话 token 计量） | 见 G1 口径 | |

---

## 7. 试验步骤

1. **准备 scratch 工程**（一次性，试验执行者做，**不是 front**）：
   `git init` 一个空仓 + 若干源文件 + 一个可跑的单测；确保 `bun test` 可用。
2. **派发 A**（front，`delegate` 同步面即可）：用 §5.1 模板；`goal_key.intent` 记为 `task-a`。
3. **等 A 终结**：确认 A 的 `RESULT.md` 九小节齐、`manifest.md` 在、验收有证据。
   ⚠ **A 未终结 ⇒ 不得派 B**（等齐屏障）。
4. **读 A 的 manifest**（front 只读 manifest，不读 RESULT 全文）⇒ 得到 `decision_ids`。
5. **派发 B**（front）：用 §5.2 模板 —— **指针与决策 ID 写进 `goal`**（ledger 只落 `goal`/`scope`）。
6. **等 B 终结**。
7. **跑 checker**（**带 ledger ⇒ 独立取证**）：
   `bun scripts/pipeline-handoff-check.ts <trial-dir> --ledger <stateRoot>/.rddf/state/ledger.jsonl`
   ⇒ 期望退出码 0，且输出里**不出现** `ledger_order_unavailable` / `handoff_shape_self_reported`（⇒ 全程有独立证据）。
8. **跑 K5/K6/K7 的操作层核对**。
9. **填试验记录** ⇒ 落 `.rddf/reviews/front-pipeline-handoff-trial.md`。
10. **判读**（见 §8）。

---

## 8. 判读与下一步

| 试验结论 | 判据组合 | 下一步 |
|---|---|---|
| **成立** | K1–K4 机判全绿 + K5–K7 通过 | 进第 2 步：立子 ADR `ADR-front-engineering-pipeline-handoff`（只定义 `run_id` / 节点依赖 / `input_refs` / 具名交付物 join 四个概念；**不重开** `ADR-front-multi-backend`） |
| **交接形态不成立**（front 仍读全文 / 上下文没降） | K3 或 K6、G1 失败 | 交接退化为「manifest-only 投递」：front 只看 manifest，**下游连 A 的 RESULT 都不给**，改为后端间只共享决策 ID 与验收结论 |
| **知识丢失** | K2 或 G2 失败 | RESULT 增补「负证据 / 边界条件 / 已排除方案」小节，并要求决策 ID **必须带一句理由** |
| **并发/槽位问题** | K5 失败 | 试验作废 ⇒ 先解 worktree 隔离 ＋ 合并协议，再谈并行 |
| **判据不可机判** | K1–K4 抓不到已知缺陷 | 本步结论无效 ⇒ 先修判据载体（`scripts/pipeline-handoff-check.ts`），不得固化 ADR |

---

## 9. 遗留与后续（本步明确不做）

- **持久 DAG / run 元数据**：`run_id` 目前只是 RESULT 里的字符串；跨 front 换代恢复**未验证**（oracle 风险 #1）。
- **owner 枚举二值**（`ownerAgentOf`）与 **`classPermissions` 缺 delegate deny**：后端互派的前置缺口，**本步不碰**。
- **并行合并协议**：`ADR-front-multi-backend` D6.4「worktree 隔离仍后置」。
- **persona**：若 G2 因「推理风格/专业措辞」丢失，再评估（届时只加提示字段，权限净效果不变）。
- **`sessions` 的 run 维度视图**：产品化时扩 `dispatch`/`sessions`，不改同步 `delegate` 主路径。
