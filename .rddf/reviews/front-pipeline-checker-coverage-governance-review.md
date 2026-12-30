# front-pipeline-checker-coverage — 治理面审稿记录（oracle → critic）

- 日期：2026-12-30 ~ 2026-12-31
- 变更：`openspec/changes/front-pipeline-checker-coverage`（C 修订实现批）
- 治理面归属：`scripts/pipeline-handoff-check.ts` 在 `.rddf/config/governance-paths.json` 的 `paths`（`"scripts"`）里
  ⇒ 本批含**治理面写面** ⇒ 须 oracle → critic（治理面审查）。
- 审稿档位：`review_profile: plan, build`（`openspec/changes/*/proposal.md`+`tasks.md` ⇒ plan；`lib/**`+`scripts/**`+`tests/**` ⇒ build）。

## 审查链

| 轮 | 审查者 | 结论 | 后续 |
|---|---|---|---|
| 1 | oracle（治理面） | **BLOCK**（2 项：① `hasInFlightPipeline` 持久读 fail-open；② BSO 退役顺序门未机械登记 + 「FPO 在位」态 apply 后不自洽） | 修复批 `694654d` + 口径纠正 + 登记缺口 |
| 2 | oracle（治理面，闭合复审） | **PASS-WITH-NOTES**（无新 BLOCK；第 1 轮 4 项闭合、BSO 2 项转另案） | critic 轮 |
| 1 | critic（`plan, build`） | **APPROVE**（`mergeable: yes`，`scope_exceeded: false`，**0 BLOCKER**） | 收口 |

## 逐条 finding 与处置（每条均已应答）

### oracle 第 1 轮（BLOCK）

| # | finding | 处置 |
|---|---|---|
| 1 | `hasInFlightPipeline` 的「持久读异常 fail-closed」只对目录列举异常成立（`readTaskHandleRecord` 把读/解析/校验失败吞成 `undefined` ⇒ `if (!rec) continue` 跳过 ⇒ 单条损坏 handle 即 fail-open） | **已修**：严格读内联在 `hasInFlightPipeline` 内（不改 `readTaskHandleRecord` —— 它落在 BSO 清单的 `find` 内，改它会连带打漂 BSO）；损坏/校验不过/`handle` 不匹配的持久 handle ⇒ 按在飞处理（`return true`）。判别力用例（`tests/pipeline-orchestration-b2.test.ts`，AC-06）**修复前红**（`Expected "rejected" / Received "accepted"`）⇒ **修复后绿**。FPO 清单该段锚点重切（1 条 ⇒ 2 条 find，replace 仍删整块）⇒ 按 D5 撤 `last_drill` 退 proving ⇒ 提交后 drill PASS ⇒ 回填转 `active`。 |
| 2 | BSO「两态切分」锚点虽能命中，但「FPO 在位」态 apply 后不自洽，且退役顺序无机械门 | **部分闭合（口径纠正 + 缺口显式登记 + builder 侧最小机械门；V16⑦ 机械门待 architect）**：① 留档与清单/registry `notes` 中被证伪的两句（「drill 门天然挡住 BSO」「FPO 在位残留仍是合法语法」）已纠正为如实表述；② FPO→BSO 有序演练**实测红**（`lib/delegate-async.ts` `SyntaxError: Unexpected }` + 6 fail）⇒ BSO 退役**暂不可行**、需另案 recut（不在 AC-9 范围）；③ builder 侧补测试层机械门（`tests/pipeline-orchestration-b2.test.ts`：「BSO 已 retired ⇒ FPO 必须已 retired」，判别力已实测）；④ V16⑦ 形态的机械门需 architect 在评审真源 `.rddf/reviews/rollback-proving-review.md` 补 `- build-side-orchestration upstream_consumer` 一行后，builder 才能把 BSO 债改写为 `upstream_consumer` ⇒ **architect 写面，builder 流程上不得动** ⇒ 交回 architect。 |
| 3 | FPO `last_drill.sha` 指向不含被测清单版本的提交 | **已闭合**：按 ADR L157「清单先提交再 drill、回填后 amend」重做：提交 `694654d`（清单不含 `last_drill`、registry FPO 退 `proving`+bootstrap）⇒ 对该提交跑 FPO 单份 drill **PASS** ⇒ 回填 `last_drill{sha:"694654d7b87930948f86fa8bd6db9ecc6bc302cc", at:"2026-12-31", result:"pass", content_hash:"305852573f3be721c42cd1d6dc4ac9208b4f2e3d839054996ae3fd06ae5e7606"}` + registry 转 `active` ⇒ 再提交 `d7b5559`（只补证据）。 |
| 4 | FEH 清单 `notes` 仍写「5 条陈旧 edit 予以移除」，与实际（已重生成恢复）相反 | **已闭合**：notes 改为「该「移除」已被下一条记录的 18 条重生成取代 —— 这 5 条的回退语义必需」。 |
| 5 | 低/可选：`scripts/rollback-drill.ts` 失败时只输出尾部 3000 字符（失败用例名丢失） | **另案**：`scripts/**` 是治理面路径，改它须另走 oracle→critic；本批已在留档如实记录两次非确定性失败的现象与复演证据（同一 commit 手工复演 0 fail + drill 重跑 PASS）。 |

### oracle 第 2 轮（PASS-WITH-NOTES）的 NOTES 处置

| finding | 处置 |
|---|---|
| BSO 清单/registry `notes` 仍保留被推翻的「合法语法 / 两态都可执行」旧句 | **已清理**（commit `0142bf6`）：改为「锚点在两态都可命中（`planDrill` 层面）；apply 后的产物在两态均不自洽」。 |
| 切勿为润色改 FPO 清单 `notes`（`notes` 计入 `contentHash` ⇒ 改了立刻 V8 红） | **已遵守**：FPO 清单自 `d7b5559` 起未再改动（`last_drill` 的 `content_hash` 仍匹配）。 |
| FPO→FEH 真退役时须同批 rebase G2 清单（`delegate-knowledge-delivery.json` 的 `lib/delegate-core.ts` edit#17） | **已写入留档**（备查段）。 |
| `hasInFlightPipeline` 残余理论边界（跨进程并发、外部删/改名文件、合法形状内的语义篡改、全局误伤面） | **已记录**（代码注释 + 留档「运维出路」段）：均属 AC-6 判定源口径外或需外部篡改；全局误伤面为刻意保守（归属不可判 ⇒ 按在飞），运维出路 = 人工核查清理该 handle 文件。 |
| 可选：不等 architect 先立 builder 最小机械门 | **已采纳**：见上表第 2 项 ③（测试层机械门，判别力已实测）。 |

### critic 第 1 轮（APPROVE，0 BLOCKER）的 NITS 处置

| NIT | 处置 |
|---|---|
| `proposal.md` AC-9 列 2 份回滚清单，实际本批重切了 3 份（多出 BSO 的两态锚点）⇒ proposal 枚举与实际影响面漂移 | **记 backlog，不改 proposal**（proposal 属 planner 写面）：本批 `tasks.md` 与留档均已如实记录第三份（BSO）；AC-9 的两份清单（FPO / FEH）判定已满足。 |
| FPO→FEH 有序演练含 1 个环境相关红仍记作「PASS」 | **措辞已收紧 + 警示入留档**：该演练**不作为**任何 registry 转态的证据门（FPO 的 `last_drill` 用的是 exit 0 的**单份** drill）；留档已写明「未来 FEH 转 `active` 的 drill 必须以 `verify.commands` exit 0 为准，不得沿用『含环境红仍记 PASS』的措辞口径」。 |
| 严格读下任一损坏 handle（含非 pipeline 普通任务 handle）会全局挡住新 submit | **仅 awareness**：归属不可判时这是唯一安全的保守形态（代码注释已给运维出路），不算缺陷；已在留档登记。 |

### critic 的验证建议（未全部执行的部分）

- ✅ HEAD 复跑 `bun test tests/` + `check-upstream-anchors.sh`：由 commit-gate 在每个提交自动执行（4 次提交全绿）。
- ⏳ 「非 pipeline（coordinator 非 `ses_pipe_`）的损坏持久 handle 也 fail-closed」补充判别力用例 —— 属 NIT 级增强，未本批实现（当前用例已覆盖 pipeline handle 的坏 JSON 分支；非 pipeline 分支的**全局挡住**语义已在代码注释与留档登记）。
- ⏳ 「`maxBriefBytes: 4000`（`checkTrial` 默认档）等价域对照跑」—— 未本批实现（AC-3 的等价用例显式传同值，`tests/pipeline-orchestration.test.ts` 现有断言在 12000 档成立；4000 档对照属测试增强，登记为 backlog）。
- ⚠ 在 `.rddf/rollback/README.md` 登记 `tests/commit-gate-doctor.test.ts` 活体组抖动 —— **本批不改该 README**：它被 `rollback-manifest-enforcement.json` 的 `find` 锚定（改它需同批重切该清单）；抖动登记留在本留档。另核：README 第 27 行「演练不受宿主活体状态影响」指的是**排空门**（隔离 clone 无 `pair.json`），与本处**套件**的活体查询不是同一件事 ⇒ 不构成口径冲突。

## 交回 architect / 下一批（不在本批写面）

1. architect：评审真源 `.rddf/reviews/rollback-proving-review.md` 补 `- build-side-orchestration upstream_consumer` 一行 ⇒ builder 同批把 BSO 债改 `upstream_consumer`（`retirement_requires:["front-pipeline-orchestration"]`）⇒ V16⑦ 顺序门机械生效。
2. architect：AC-10 的 ADR `AC 映射` 行（AC-1..AC-10 → V03/V04/V05）+ `maxBriefBytes` 口径（`checkTrial`/CLI 默认 4000 不变、core 显式 12000、固定交接指针块格式）。
3. 另案：BSO 清单 recut（以 BSO 清单在最后一次 drill PASS 的基线树上的回退态为目标，按 FEH 同法重生成 edit）+ FPO→BSO 有序演练转绿。
4. 另案：`scripts/rollback-drill.ts` 失败时输出完整失败用例名（治理面路径，须另走 oracle→critic）。
5. backlog：proposal AC-9 枚举漂移（3 份 vs 2 份）、等价域 4000 档对照、非 pipeline 损坏 handle 判别力用例。
