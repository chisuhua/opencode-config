# V7 探针规格（交接给新根会话）

> ⛔ **口径勘误（2026-11-30）—— 本文的量测口径已按实测修正，照旧量会得到假绿**
> **权威源** = `docs/adr/ADR-plan-synthesis-offload.md` 的 **V7** 行（判据真源）；**原文位置** = 本文件 **§1**（量测口径与两条 SQL）、**§4**（交接用 prompt）、**§5**（陷阱表首行）。
> 实测（`v7-probe` 的 m4 合成会话）：同一刻 assistant 消息的 `tokens.input` = **1,603**、`tokens.cache.read` = **97,152**
> ⇒ `tokens.input` 单独**不是**上下文大小（差两个数量级）；**`input + cache.read`** ≈ 98,755 才≈ `session_v2.tokens_input` = 104,385。
> ⇒ 旧口径「首末 `$.tokens.input` 相减」量的是**未命中缓存的增量**（本会话实测首末差为 **负数**）⇒ **系统性低估 ⇒ 假绿 V7 PASS**。
> ⇒ **现行执行口径**：① 判据载体 `scripts/plan-root-context-check.ts`（派发前人工记 `--start-tokens` 起点，DB 取终点 + read 取证）；② 执行手册 `.rddf/reviews/plan-synthesis-offload-v7-runbook.md` §0.5（字段核形）。
> ⚠ 本文保留为**勘误后的交接件**；§1 / §2 / §3 / §4 / §5 已按实测改写（改的是**量测口径**，不是历史事实记录）。
> ⚠ **两种口径的起点不同 ⇒ 不可直接相减**（2026-11-30 复核定正）：本文 SQL 口径 = 「末条 assistant 上下文 − **首条** assistant 上下文」；载体口径 = 「会话级末值 − **派发前人工快照**」。二者**起点不同** ⇒ 差值里混着「首条 assistant 的基线上下文」与「末条之后的新增」⇒ **不能用「两者差 14,300」论证谁更严**（那个差值隐含「起点 = 0」，而载体起点是派发前快照，不是 0）。⇒ **判定一律以载体 `scripts/plan-root-context-check.ts` 为准**（它把起点显式化、且对「起点 ≥ 当前值」判 `exit 2`）；本文口径只作**旁证**，且必须与判据**同基线**比较（即：若要引用对照值 114,842，就必须用会话级口径算）。

> 判据真源：`ADR-plan-synthesis-offload` 的 **V7** ——
> 「根 per-topic 上下文降幅：根 `tokens_input` 增量 **≤ 60,000**（对照：自己做 = 114,842）；且根的 tool 调用中**无** `nodes/n[1-7]/RESULT.md` 的 read」。
> 本文把「怎么量」钉死，避免不同会话量出不同数字。

---

## 0. 为什么必须在新会话跑

本仓上一轮测量（`.rddf/reviews/plan-synthesis-offload-ab-verdict.md` §5）明确：

- `tokens_input` = **当前上下文大小（非累计）**；主会话从派发前的 `660,577` 单调增长到 `891,942` ⇒ 增量 `+114,842`。
- 主会话此前已吸收过全部 7 份 RESULT ⇒ **增量不可归因**（无法区分「做题成本」与「已有材料」）。

⇒ **V7 必须在一个「从未读过 `nodes/n*/RESULT.md`」的新根会话里跑。**

## 1. 旁证口径（消息级 SQL；**判定一律用 §2 的载体**）

> ⚠ **本节只作旁证**：起点 = **首条 assistant** 上下文，与载体（**派发前人工快照**）**不同源** ⇒ 不可与对照值 114,842 直接比。**判定口径见 §2 第 0/5 步与 §3。**

```
增量 = 末条 assistant 的 (tokens.input + tokens.cache.read)  −  首条 assistant 的 (tokens.input + tokens.cache.read)
```

两条 SQL（`<SID>` 替换为被测会话 id）：

```sql
-- 首条 assistant 的上下文大小（基线）
SELECT json_extract(data,'$.tokens.input') + json_extract(data,'$.tokens.cache.read')
FROM session_message
WHERE session_id='<SID>' AND type='assistant'
ORDER BY seq LIMIT 1;

-- 末条 assistant 的上下文大小
SELECT json_extract(data,'$.tokens.input') + json_extract(data,'$.tokens.cache.read')
FROM session_message
WHERE session_id='<SID>' AND type='assistant'
ORDER BY seq DESC LIMIT 1;
```

> ⚠ **不要只用 `$.tokens.input`**（2026-11-30 实测：它是**未命中缓存**的那部分，比上下文小两个数量级 ⇒ 首末差**系统性低估** ⇒ 假绿）。
> ⚠ `tokens.cache.read` **单独**不可作单次测量（ab-verdict **§5.1** 第 3 条）—— 但它**必须**与 `$.tokens.input` **相加**才等于上下文大小。
> ⚠ `session_v2.tokens_input`（会话级当前上下文大小）**可以用**，但起点不可回溯 ⇒ 须配合**派发前**的人工快照（载体 `--start-tokens`）；单用其末值等于「起点 = 终点」⇒ 载体判 `exit 2`。
> ⇒ **判定用载体**（口径、退出码、read 取证一次成型）；本节 SQL 仅作旁证。

**S3 的读调用取证**：

```sql
SELECT data FROM session_part
WHERE session_id='<SID>' AND type='tool'
ORDER BY ordinal;
```
在输出里 grep `nodes/n[1-7]/RESULT.md`（或 `nodes/n1`…`nodes/n7`）⇒ **必须 0 命中**。

## 2. 两个探针（按忠实度排序）

### Probe B —— **V7 的正式判据**（忠实：跑完整 offloaded 路径）

在新根会话里复刻「合成外置」的完整链路，全程**不读**任何内容节点 RESULT：

| 步 | 动作 |
|---|---|
| **0** | **先记起点快照**：派发任何东西之前，记下当前 `session_v2.tokens_input`（= 起点；**不可回溯** ⇒ 必须此刻记）。这是载体 `--start-tokens` 的值。 |
| 1 | 新建一个 topic（如 `v7-probe`），沿用 `build-worker-design` 的 7 个 BRIEF（内容可简化，但**节点数保持 7**、deps 结构保持） |
| 2 | 逐节点 `claim` → 派 `plan-worker` → `close`（**父不读产物**，只看 pointer + 摘要） |
| 3 | 加合成节点 `m1`（`deps` = 7 个内容节点），派发（**A 档：带 `model`**）→ `close` |
| 4 | 父**只读** `nodes/m1/RESULT.md`，据此作答 |
| 5 | 量 `增量` 与 S3 —— **首选载体**：`bun scripts/plan-root-context-check.ts --session <你的会话 id> --start-tokens <第 0 步记的起点> --json` |

- **成本**：8 次子会话（7 内容 + 1 合成）+ 1 次真会话额度。
- **判据**：**载体 exit 0**（增量 ≤ 60,000 且 S3 零命中）⇒ **V7 PASS**。

### Probe A —— **便宜的先行检查**（只测「消费侧」，**不能替代 B**）

复用**已结算**的 `.rddf/plan-topics/build-worker-design/`（7 内容节点已完成，答案节点 = `m2`），在新根会话里：

| 步 | 动作 |
|---|---|
| **0** | **先记起点快照**：读任何东西之前记下 `session_v2.tokens_input`（Probe A 不派发 ⇒ 起点 = **读 `nodes/m2/RESULT.md` 之前**） |
| 1 | 新根会话，**不读**任何 `nodes/n*/RESULT.md` |
| 2 | 只读 `nodes/m2/RESULT.md`（35,265 B），据此回答用户的问题 |
| 3 | 量 `增量` 与 S3 |

- **成本**：0 子会话（纯读 + 答）。
- **能证明什么**：**S3**（无 n1..n7 的 read）✅ 完全成立；**S2**（增量）**窗口不同、不可与 Probe B 直接比** —— Probe A 的起点早于 Probe B（含本会话的准备开销：读 spec/runbook），又不含 dispatch 开销 ⇒ **方向不保证** ⇒ **只判 S3 + 记一个参考数**，不得据此判 V7 通过/失败。
- **用途**：先花 5 分钟确认「只读合成稿就够答」这件事成立；再决定要不要花 8 次子会话跑 B。

## 3. 通过条件

| 判据 | 通过条件 | 备注 |
|---|---|---|
| **S2** | **载体增量** ≤ 60,000（`session_v2.tokens_input` 末值 − 第 0 步的派发前快照） | 对照值 114,842（根自己读完全部材料并写合成稿；**同为会话级口径** ⇒ 可比）。⚠ 若改用本文 §1 的消息级首末差 ⇒ **起点不同、与该对照值不同源** ⇒ 只能作旁证。 |
| **S3** | read 调用中 **0** 命中 `nodes/n[1-7]/RESULT.md` | 只看 `m*/RESULT.md` 与 `BRIEF.md` 不算违规 |
| 附加 | 答案正确（对照 `m2` 的结论） | 只答得省不算；要与合成稿一致 |

## 4. 交接用 prompt（可直接粘贴给新会话）

> 下面这段是给**新根会话**的。请按你的实际情况替换尖括号。

```
任务：跑 plan-synthesis-offload 的 V7 探针（只做这一件事，不要改仓库代码）。

背景：V7 = 「根 per-topic 上下文降幅 ≤ 60,000（对照 114,842）；且根的 tool 调用中无 nodes/n[1-7]/RESULT.md 的 read」。
规格见 .rddf/reviews/plan-synthesis-offload-v7-probe-spec.md，请先读它。

请做 Probe <A|B>：
<Probe A 的话> 复用 .rddf/plan-topics/build-worker-design/：不读任何 nodes/n*/RESULT.md，
              只读 nodes/m2/RESULT.md，然后回答「这个 topic 的结论是什么、最重的三条发现是什么」。
<Probe B 的话> 新开 topic v7-probe，沿用 build-worker-design 的 7 个 BRIEF，逐节点 claim→派 plan-worker→close
              （父不读产物），再加合成节点 m1（deps=7 内容节点，用 subagent 的 model 参数指定强模型），
              close 后父只读 nodes/m1/RESULT.md 作答。

完成后请报告三件事（**第 1 件用载体出结论**，不要估算）：
1. 你的会话 id 与 S2 增量：**先跑载体**
   bun scripts/plan-root-context-check.ts --session <你的会话 id> --start-tokens <你在派发前记的起点> --json
   并把它的 exit / increment / contentReads 原样贴回。
   ⚠ 若无法跑载体，才退到 SQL 旁证：首条/末条 assistant 的
   (json_extract(data,'$.tokens.input') + json_extract(data,'$.tokens.cache.read')) 相减；
   ⚠ 只用 $.tokens.input 会小两个数量级 ⇒ 假绿（2026-11-30 实测勘误，见文首横幅）；
   ⚠ SQL 口径的起点是「首条 assistant」，与载体口径（派发前快照）**不同源** ⇒ 与对照值 114,842 不可直接比。
2. S3：session_part 里 type='tool' 的 data 中，是否有 nodes/n[1-7]/RESULT.md 的 read（逐条列出 read 的路径）。
   ⚠ 若载体报告里 probeHits 非空（bash/grep/execute 等旁路读）⇒ 逐条人工裁决并写明理由。
3. 结论是否与 nodes/m2/RESULT.md（Probe B 用 m1）一致。
⚠ 不要改仓库文件；探针结论贴回来即可，不要提交。
```

## 5. 已知风险 / 陷阱

| 陷阱 | 后果 | 规避 |
|---|---|---|
| **只用 per-message `$.tokens.input` 首末差**（旧口径） | 它是**未命中缓存**的部分 ⇒ 比上下文小两个数量级 ⇒ **系统性低估 ⇒ 假绿 PASS**（2026-11-30 实测：同刻 1,603 vs **同刻上下文 98,755**（会话级末值 104,385 另计）；首末差甚至为负） | 照 §1 的两条 SQL（`input + cache.read`），⇒ **判定用载体**（§2 第 5 步）；本节 SQL 仅作旁证（起点不同源） |
| 用 `tokens_cache_read` **单独**作口径 | ab-verdict 已实测其不可作单次测量 | 禁用单独使用；**必须**与 `$.tokens.input` 相加 |
| 只取 `session_v2.tokens_input` 的末值当增量起点 | 起点 = 终点 ⇒ 增量 0 ⇒ 假绿 | 起点必须取**派发前**的人工快照（载体 `--start-tokens`）；载体对「起点 ≥ 当前值」判 `exit 2` |
| Probe A 的增量被当成 V7 通过 | **窗口不同**（起点早、不含 dispatch）⇒ 与 Probe B 不可直接比 | Probe A **只判 S3** + 记参考数 |
| 父在中途「顺手」读了某个 `n*/RESULT.md` | S3 直接失败 | 派发后只认 pointer + 摘要 |
| 合成节点用了弱模型 | 答案质量下降 ⇒ 「答得省但答错」 | 合成节点必须带 `model`（A 档） |
| 新会话的 system prompt 本身很大 | 首条 `tokens.input` 已含它 ⇒ 增量口径不受影响（首末差已抵消） | 只需保证首末都用同一条口径 |
