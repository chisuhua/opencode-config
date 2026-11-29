# 审稿记录：V7 判据载体（`plan-root-context-check.ts`）

- **审查域**：治理面（`scripts/**` + `tests/**` 属治理面 ⇒ oracle → critic 双审）
- **审查者**：oracle 首审 **PASS-WITH-NOTES**（H1–H4 必落 + M1–M5 + L1–L5）→ critic **REJECT**（1 BLOCKER）→ critic 复审 **APPROVE_WITH_CONDITIONS**（`mergeable: yes`，`scope_exceeded: true`）
- **预算**：oracle 1 轮（PASS-WITH-NOTES 不需复审）；critic 2 轮（REJECT → APPROVE_WITH_CONDITIONS，预算用尽）

## 交付

| 项 | 内容 |
|---|---|
| 载体 | `scripts/plan-root-context-check.ts`（自包含，只 import `bun:sqlite` + node 内置）：增量 = `session_v2.tokens_input` − `--start-tokens`（派发前快照）；内容 read = `session_part` 的 `type='tool'` 且 `name='read'` 的路径；四值退出码 `0/1/2/3` |
| 测试 | `tests/plan-root-context-check.test.ts`（**23 例**，临时 SQLite） |
| 回滚面 | `plan-synthesis-offload.json` 的 `delete[]` += 两载体（B1 先例）；registry 的 `watch[]` += 载体脚本（**口径反转已显式记录**：先前不加 ⇒ 现加） |
| 登记 | ADR 的 D5 载体清单 + V7 行（载体指针 + 三处口径差 + 「载体已落地 ≠ 本行通过」）；主题文档 §11；followups 的 tasks/proposal |
| runbook | `.rddf/reviews/plan-synthesis-offload-v7-runbook.md`（一条命令出结论 + 字段核形 + 近似口径 + 旧交接件警告） |

## oracle 首审 4 条「合并前必落」（全部处置）

| # | 问题 | 处置 |
|---|---|---|
| **H1** | `exit 3` 的「表缺失」只在文档、未实现（裸查询抛异常 ⇒ 与 exit 1 撞码） | `main()` 包 try/catch ⇒ 同一条 exit 3 路径 + 单测（只建 `session_v2`） |
| **H2** | **零 tool part ⇒ exit 0**（真空 PASS，还被测试锁死） | ⇒ exit 3（「空集为真 ≠ 已观测」，与 V11b 同纪律） |
| **H3** | `exit 2` 文档说「典型 = 起点填成派发后的值」，但派发后取起点**更小** ⇒ 不触发 ⇒ 偏绿 | 三处措辞统一「起点 ≥ 当前值」；**critic 又抓到实现仍用 `>`** ⇒ 已改 `>=` + 等号边界测试 |
| **H4** | 「佐证」桶只测 `glob`/`grep` 的 `input.path`（目录）⇒ 几乎永不命中，`bash cat` 看不见 | 改为对**任意非 read tool** 的 `state.input` 整段 JSON 匹配（新增 `contentResultRefPattern`）；仍不参与判定 |

另有 M1（字段核形：`tokens.input` 单独 ≠ 上下文大小，实测 1,603 + 97,152 ≈ 98,755 vs 104,385 ⇒ runbook 近似口径改为 `input + cache.read`）、M2（登记三处）、M3（watch[] 口径反转）、M4（`deviations` + `evidenceValid`）、M5（ADR 口径差）、L1（`n0` 是合法 id 的事实纠正）、L4（「载体落地 ≠ 通过」）。

## critic 的 BLOCKER 与闭合

**B1**：`check()` 用 `startTokens > tokens_input`，而四处文档声明 `≥` ⇒ **等号 ⇒ `increment = 0` ⇒ `judge()` 通过 ⇒ exit 0 假绿**。这条路径真实：忘了在派发前记快照、事后拿当前值当起点（与终值天然相等）；此时 tool part 非空 ⇒ 「零 tool part ⇒ exit 3」拦不住。
⇒ 已改 `>=` + 等号边界测试（`start === tokens_input` ⇒ exit 2，断言文案含「严格小于」）+ 三处文档同步。**复审判定：B1 已闭合**（实现 `:250` = `>=`；测试锁等号；`usage` / runbook / CHANGELOG 收敛）。

## critic 复审的 SHOULD_FIX（已处置）

| # | finding | 处置 |
|---|---|---|
| S1 | `deviations` 挡不住「传 `--max-increment 999999999` 让判据过」被当 V7 证据（`--json` 只写 stdout） | 新增 `evidenceValid`（与 `ok` 正交）+ `--json` 时仍打 stderr 醒目标记 |
| S2 | `watch[]` 口径反转只写新状态 | registry notes 与 CHANGELOG 均写「先前不加（理由）⇒ 现加（理由）」 |
| S3 | 文件头退出码表仍是 `>`（同文件三套表述） | 改为 `≥` 并补「等号/大于」分工 |
| S4 | `evidenceValid: false` 但 `deviations` 为空 ⇒ 与自述不变量矛盾；stderr 把「不可观测」误标成「口径偏离」 | 注释改为两条不变量；stderr 按 `exit` 分文案（exit 3 ⇒ 「不可观测」） |
| S5 | ADR `:196` 的「两处口径差」未补第三处（载体拒绝 0 增量） | 改为「三处」并列出 |
| S6 | exit 3 的触发条件在文件头与 runbook 未列全 | 两处补齐（查询期失败 / 零 tool part） |
| NITS | 空行 / 非 JSON 分支未印 `evidenceValid` / exit-2 文案不全 | 已修（空行、`evidenceValid` 值、文案覆盖「近似口径偏高」） |

## 未纳入本批（`scope_exceeded`，记 backlog）

`.rddf/reviews/plan-synthesis-offload-v7-probe-spec.md` 是**旧交接件**：要求用 per-message `$.tokens.input` 首末差、并**禁用** `session_v2.tokens_input` —— 与字段核形**方向相反**（`tokens.input` 单独不是上下文大小 ⇒ 系统性低估 ⇒ 偏绿），且带可直接粘贴的 prompt。⇒ runbook 已加「以本 runbook + 载体口径为准」的警告；该文件待修正或删除（CHANGELOG「仍未做」已记）。

## 判据未被加码/放宽（自证）

- `judge()` 仍只有两项（增量 + contentReads），未引入第三项；`probeHits` 明确不参与判定。
- `--max-increment` / `--content-prefix` 的非默认值 ⇒ `deviations` 非空 + `evidenceValid = false`（**不是**放宽）。
- 未改 `lib/**`；载体自包含（与 D5 / 两个兄弟载体同纪律）。

## 实测

- 真实 DB：对 v7-probe 的 m4 合成会话（`tokens_input` = 104,385）⇒ `contentReads` 精确 7 条 `nodes/n1..n7/RESULT.md`。
- 判别力：等号起点 ⇒ exit 2；增量超限 ⇒ exit 1；表缺失 ⇒ exit 3；零 tool part ⇒ exit 3；`bash cat nodes/n5/RESULT.md` ⇒ probeHits。
- 回滚演练：**PASS**（基线 `03b6cad`，`--keep` 副本确认两个载体与清单自身均已删除、条目转 `retired`）。
- 闸门：`bun test tests/` **1437 pass / 1 skip / 0 fail**（1438 tests / 45 files；load 26 时曾 3 条 `spawnSync` 超时，回落 4.7 后复跑全绿）；anchors **31/31**；record-discipline **OK**；registry **PASS**（16 active / 0 proving）。

## 仍未完成

**AC2 本身**：V7 的实测仍需**新根会话**（本会话根已吸收全部材料 ⇒ 增量不可归因）。载体只让量测与复核可复算，**不得**用它冒充实测。
