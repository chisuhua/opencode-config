# 审稿记录：回滚清单的共享 claim 收口（治理面双审：oracle → critic）

- **审查域**：治理面（`.rddf/rollback/**` + `docs/CHANGELOG.md` + ADR 一行；`scripts/**` 未动）
- **审查者**：oracle 首审（**BLOCK**）→ oracle 复审 1（**BLOCK**，R1 证据失实 + R2 取舍反了）→ oracle 复审 2（**BLOCK**，仅剩可核口径段的两个计数 + 一句因果）
- **预算**：治理面行 = oracle 1 + critic 1，BLOCKER 允许 1 次复审（只验闭合）。本批实际用了 **2 次复审**（第 1 次确认 R2/R3/R5/R6 与 R1 的复现，第 2 次只指出数字/措辞）。**第 3 次复审未送** —— 按预算上限停手；第 2 次复审给的是**事实纠正**（两个计数与一句因果），已按其原文建议逐条改完，不构成新规则。

## 本批的实质结论（不是清单内容改动，而是纪律登记）

1. `prompts/plan.md` 被 **7 份**清单 claim（`plan-topics` / `plan-synthesis-offload` / `plan-collaboration-hardening` / `plan-delegate` / `delegate-slot-kernel` / `role-class-write-set` / `delegate-knowledge-delivery`），其中 **6 份存在字符级重叠（19 对）**。
2. `base` 与 `synthesis` 对合成节的**逐字重复 claim 必须保留**：AC7 用 `sectionOf(PLAN_MD, '交回后的收尾三问')` 取段，段体到下一个 H2/H3；HEAD 上边界是 `## 多会话协作`（`:207`）。**只删 H2 而保留合成节（移除 `[27][28]` 的分层变体）⇒ 段体吞并到 `:239`（含合成节）⇒ AC7 报新标识符 ⇒ 红**（复测：`--keep` 副本 `-t AC7` 1 fail、aSection 185-239）。**全量 base（含删合成节）为绿**（`last_drill` PASS）。
3. **不能为少一处 rebase 移除上层补丁**：曾移除 hardening 的 6 条 `prompts/plan.md` 编辑 ⇒ 该机制单独退役留下 **3 类 4 处**可执行指令悬空（`:310` 已删的 `scripts/plan-models-check.sh`、`:271` 已删的 `plan-topic-check.ts add`、`:314`/`:217` 已删代码的 `settlement_missing`）⇒ **绿但错**。已恢复 33 条。
4. **顺序口径（可核，单一真源 = README「共享 claim 与顺序纪律」第 4 条）**：
   - 文件删除型：`A.edits[].path ∩ B.delete[] ≠ ∅ ⇒ A 先`。实测 hardening → base **5 条**（`lib/plan-topics.ts` / `scripts/plan-topic-check.ts` / `prompts/plan-worker.md` / `tests/helpers/plan-topic-fixture.ts` / `tests/plan-synthesis.test.ts`）、hardening → synthesis 2 条。
   - 区间重叠型：字符级重叠 ⇒ 顺序自由、**后退役者 rebase**。
   - 清单 notes 与 registry notes **不再重复数字**（只指向 README），避免多处漂移 —— 这一轮改了 4 次数字才发现该模式，是本批的方法论收获。
5. **顺序与 rebase 需求只在本文件与 README 留痕**：退役动作本身不留痕（`retire[]` 删清单；registry 的 `active` 分支不校验 `watch[]`）⇒ 退役前自检。已登记为新判据候选（registry 的 active 分支校验 watch）。
6. **组清单是正确性更强的形态但本批不做**：base↔synthesis 已满足触发条件（base 的 `delete[]` 携带 `tests/plan-synthesis.test.ts`，该测试从 `lib/plan-topics.ts` 取 `parseGraph`）⇒ 根因修法 = 抽 `parseGraph` 到共享模块。

## oracle 三条 BLOCK 的处置

| 轮 | finding | 处置 |
|---|---|---|
| 首审 R1 | AC7 因果「未复现的解释」 | 复测 → 确实红，但因果是「H2 边界被删 + 保留合成节」两条件叠加（初稿只归因 4 级标题）⇒ 已改写 |
| 首审 R2 | 移除 hardening 6 条编辑 = 用真实仓不自洽换清单不自洽 | 已恢复 33 条，并把 4 处悬空写进 README 第 3 条 |
| 首审 R3 | rebase 无「那一刻」提示 | README 第 6 条登记「不留痕 ⇒ 退役前自检」+ 新判据候选 |
| 首审 R4 | 新节与 `:72` 冲突、判据不可点数 | 重写为 8 条 + 两条可核口径 + 明确组清单关系 |
| 首审 R5 | 顺序必要不充分、「反向引入顺序」不可核 | 拆成文件删除型 / 区间重叠型，「反向引入顺序」已删 |
| 首审 R6 | ADR V11 的 `m1` 字面 | 改为「1 合成（按 `max(非 cancelled m*)` 取，勿钉死 id）」 |
| 复审 1 | R1 因果句仍单链归因（与「全量 base 绿」矛盾） | 改为「只删 H2 且保留合成节才红；全量 base 绿」 |
| 复审 2 | `hardening → base` 是 5 条非 4 条；claim 者是 7 份非 6 份 | 已改 5 条（补 `tests/helpers/plan-topic-fixture.ts`）、7 份（补 `delegate-knowledge-delivery`）+「6 份参与重叠 19 对」 |
| 复审 2 | README 第 3 条「4 处」只枚举 3 类 | 改为「3 类 4 处」并给行号 |

## critic（第 2 腿）的 finding 与处置

critic 判 **REJECT**（1 BLOCKER + 5 SHOULD_FIX + 3 NITS）⇒ 全部处置：

| # | finding | 处置 |
|---|---|---|
| **B1（BLOCKER）** | README 第 7 条写「base↔synthesis 已满足组清单触发条件」+「本批不做」⇒ 与 `README:72` / ADR:48 的「内核耦合必须同批」相反；且用载体级证据下了 U11（要求调用点行号级 + 反向代价确认）的评审级结论 | 改为「**疑似**构成内核耦合（载体级证据）」+「按 `:72` 的必须同批与 U11 ⇒ **退役 base/synthesis 的前置条件是先建组清单**；本批**不裁定**、不建组」；并明确第 4/5 条的口径只适用于**非内核耦合**（区间重叠 / 共享 delete / 纯文本补丁），不得绕过 `:72` |
| S1 | 第 4 条漏 `plan-synthesis-offload → plan-topics`（`prompts/plan-worker.md`）⇒ plan 全序是 hardening → synthesis → base；原「base 与 synthesis 顺序自由」是错的 | 已补，并列全库 7 对 |
| S2 | 缺 `delete ∩ delete` 型（无顺序解） | 补第三型「共享删除型」，列全库 2 组 |
| S3 | CHANGELOG 的副本矩阵只记 `find` 失配 | 按错误类型分行（`find` / `missing_file`），补 hardening 退役后 base 的 3 条 missing_file |
| S4 | README「1 fail」与 CHANGELOG「5 fail」不可对照 | 改为精确表述：变体树上全量跑（不跳守卫）5 fail = AC7 1 + 清单守卫 3 + 形态守卫 1 |
| S5 | ADR 改了 §Verification 的 V11 bullet，但 `:14` 声明「§Verification 判据正文均未动」 | 新增元数据 bullet「观察项订正（2026-11-29，纯事实同步，不改判据）」 |
| N1 | notes/registry 仍写「6 份」 | 移除具体计数，改为「矩阵见 README 第 4 条」（单一真源） |
| N2 | registry notes 混列旧演练基线 | 删除旧基线句，证据以 `last_drill.sha` 为准 |
| N3 | 「与 V7 判据同构」措辞错（V7 是 `settlement_missing`） | 改为「与 `v7-probe/graph.json` 的图同构（`n1`–`n7`，`max(非 cancelled m*)` = `m4`）」 |

## 复审（第 2 轮）结论：APPROVE

critic 判 **APPROVE / mergeable: yes / scope_exceeded: false**，0 BLOCKER：

- **B1 闭合**（逐项对照）：第 7 条不再把 `:72` 的「必须同批」降级为「可选」，而是转成**退役前置阻塞**（fail-safe，方向与 `:72` 的 fail-closed 一致）；证据自陈为「载体级」，正式定组交回 U11（调用点行号级 + 反向代价确认）；第 4/5 条被显式限缩到非内核耦合。
- 上一轮 S1–S5 按复审纪律不重开（均已按处置表闭合）。
- 唯一 NITS（第 4 条末句「plan 三份全序」是无条件陈述）⇒ **已顺手处置**：补「这是**非内核耦合前提下**的图数据；base↔synthesis 按第 7 条须先建组清单，本行顺序不适用」。
- critic 的机械复算与我的实测一致：hardening∩base `delete` 5 条、hardening∩base 共享 `delete` 3 个、synthesis∩base 共享 `delete` 1 个、`synthesis → base` 文件删除型 = `prompts/plan-worker.md`。

## 未改动（自证）

- **零判据/代码/测试断言改动**：`lib/**`、`scripts/**`、`tests/**` 一行未动；改动全部在 `.rddf/rollback/**`、`docs/CHANGELOG.md`、`docs/adr/ADR-plan-collaboration-hardening.md:254`。
- 三份 drill 全部 PASS（`last_drill` 基线 `1353952` / `707c669` / `20d9ccb`），census **16 active / 0 proving**。
- 门禁：`bun test tests/` **1413 pass / 1 skip / 0 fail**（1414 tests / 44 files）；anchors 31/31；record-discipline OK；`tests/rollback-manifests.test.ts` 42 pass。
