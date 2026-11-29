# 审稿记录：`plan-synthesis-offload` 归档 + 两项转交（治理面）

- **审查域**：治理面（`docs/CHANGELOG.md` 在治理面作用域内；同批触及 `docs/adr/ADR-plan-synthesis-offload.md` / `docs/architecture/plan-topics-topic-model.md` = **ADR 行 / 主题文档行**：只同步 ⇒ **只 oracle、不需 critic**；`openspec/changes/**` 与 `.rddf/improvements/**` 是实施工件，不属治理面）
- **审查者**：oracle（只读；未改文件、未跑测试）
- **轮次**：第 1 轮 ⇒ **BLOCK**（2 条 BLOCK + 6 条 finding）→ 修 → 第 2 轮**复审** ⇒ **PASS-WITH-NOTES**（复审会话曾被中断，已在同会话内恢复并完成判定）
- **critic 是否需要**：**不需要** —— 本 patch 未增删/修改表格行、不变式条目、自查清单项、触发条件；ADR 侧只改**链接/状态指针**（审查配对的豁免项）。

## 本批做了什么

主 change 的 B1 批已落地并验收，但两项**在批内不可完成**（V11b 需新增响应级查询载体；V7 需新根会话，而该 change 的实施会话根已吸收全部材料 ⇒ 增量不可归因）。用户决定「**拆成新 change、主 change 立即归档**」⇒ 本批把它如实落库：① 归档主 change（`openspec archive -y`，24/24）；② 两项**显式转交具名 change**（不转交 ⇒ 归档记录会声称「全绿」而事实不是）；③ 归档前修掉 AC 表的 9 行陈旧状态（否则归档记录说谎）与 tasks 的「未完成」形态；④ 同步所有指向该 change 的指针。

## 第 1 轮 BLOCK 的闭合证据

| # | BLOCK | 闭合 | 证据 |
|---|---|---|---|
| **B1** | 新 change 三处来源指针写 `archive/2026-11-28-…`（实为 `2026-11-29-…`）⇒ **指向不存在的目录** | 三处改 `2026-11-29-…` | `grep -rn '2026-11-28-plan-synthesis-offload' openspec/changes/plan-synthesis-offload-followups/` ⇒ **零命中**；复审全仓 grep 亦零命中 |
| **B2** | V7 口径被抄成「8 内容 + 1 合成」，而 ADR 判据枚举 `nodes/n[1-7]`（源场景 = 7 内容 + `m1`）⇒ 「同口径」不成立、AC2 不可判 | 改为「**7 内容 + 1 合成（与判据同构）**；实跑 8 内容 ⇒ **不得判 PASS**，须先由 architect 改判据」 | 复审实测两个真实 topic（`build-worker-design` / `v7-probe` 的 `graph.json`）都只有 `n1–n7` + `m*` ⇒ 7+1 即实况 |

**第 1 轮的其余 finding 亦全部闭合**（N1 improvement 的第三份 AC 表**整表降为指针**；N2 主题文档「B1 待落地」⇒ 已落地；N4 ADR Status 单元格死路径 ⇒ 归档路径；N5 AC15「顺序完成」⇒「由构造保证；四步先后无外部可核痕迹，属自述」；N6 V11b 两个决定点：空会话 ⇒ exit 3、期望模型来自入参而非 `plan-models.json`；L4 先例指针 ⇒ 归档目录）。

## 第 2 轮复审（PASS-WITH-NOTES）的处置

| # | finding | 处置 |
|---|---|---|
| 建议 1 | 「仍未做」漏了第四项同类面：**活** ADR `ADR-plan-collaboration-hardening.md:254` 的 V11 观察项仍写「同 8 内容 + 1 合成」（⇒ 该观察项当前不可执行）；`.rddf/rollback/plan-synthesis-offload.json:5` 的 notes 仍写「需人工决定是否归档」 | **已登记**进 v2.81「仍未做 ②」（属另一篇 ADR + 清单 notes ⇒ 改它们会触发「改被 pin 的文件 ⇒ 刷新清单 + 重跑演练」，归下一批独立 patch） |
| 建议 2 | 「同节双 claim」**低估**：同一合成节实际被**三份**清单 claim（`plan-synthesis-offload` ×2、`plan-topics` ×2、**`plan-collaboration-hardening` ×3**） | **已更正** CHANGELOG 的措辞（「两份」→「三份」），并写明「只改其中两份会让第三份的 drill 失配」 |
| 建议 3 | 新 change 把 7+1 口径归因成「主 change 的同口径」，而主 change 的转移项字面是「8 内容 + 1 合成」⇒ **归属不实** | **已改**：归属改为「**ADR 的 V7 判据口径**」，并在 tasks 里显式登记「主 change 转移项字面与判据不同构 ⇒ **以 ADR 为准**」；归档记录**不回改** |
| 建议 4 | 勘误段把两处指针并成「命中两份 find」—— 实际只有 `prompts/plan.md:298` 命中；`scripts/plan-synthesis-check.ts:5` **不在任何 find 串里** ⇒ 成本被高估 | **已拆开**：脚本头部的死指针**同批已修**（零 find 成本）；prompt 那处仍留作独立治理 patch（成本高、三份清单联动） |
| 建议 5 | v2.81「复审修」段漏了第 8 项（`plan-collaboration-hardening.md:15` 先例指针），且未记 L2 的「归档记录不回改」 | **已补 ⑧⑨⑩** 三项 |
| 建议 6 | `.rddf/improvements/plan-synthesis-offload.md:53` 的「**本表**只做映射」指代悬空（主 AC 表已删） | **已改**为「本节只留指针」 |
| 建议 7 | 「dated artifact 不改」这档未登记 ⇒ 下一批可能把审稿/探针文本当死指针去改 | **已登记**进 v2.81「仍未做 ⑤」（点名 `.rddf/reviews/**` 与 `.rddf/plan-topics/v7-probe/**`） |
| 建议 8 | 记录纪律守卫的 archive 兜底 ⇒ 这类死路径**本来就不会被 C5 变红** | **已写进**勘误段 ③（并说明「下次别用 C5 绿来证明『无悬空』」） |

## 关于「`[x] 已转交` 是否诚实」

oracle 的判断：**可接受，但「靠正文救的」**。`[x]` 在既有约定里读作「已完成的工作」，而两项的正文写的是「判据未实现 / 需新根会话实测」⇒ **只数 checkbox 的工具/人会读到 24/24 全绿**。故 v2.81 的勘误段 ④ 明写「归档的 24/24 **依赖读正文**（两项的勾选文案是『已转交』，不是『已实现』）」。更诚实的形态（无 checkbox 的「## 转交」节 + 一条 `[x] 已建立转交链接`）**未采用** —— oracle 判现形态可接受，且本批显式转交的价值就在「任务 → 新 change」这条**可 grep 的链接**。

## 判据未被改动（自证）

- 未改任何 ADR 的**决策句**与**判据正文**（只改链接/状态指针 + 一处「未闭合项」行的归属）；未改机制面（`lib/plan-topics.ts` / `scripts/plan-topic-check.ts` / `scripts/plan-synthesis-check.ts` 的**判据逻辑**零改动 —— 本批只改了后者的**头部注释**里的路径指针）。
- 闸门：`bun test tests/` **1395 pass / 1 skip / 0 fail**（1396 tests / 43 files）；`scripts/check-upstream-anchors.sh` **31/31**；`bun scripts/rollback-registry.ts` **PASS**（16 active / 0 proving / 0 unmanifested / 3 exempt）；`tests/rollback-manifests.test.ts` **42 pass**；`openspec validate` 两份均通过；`tests/verify_record_discipline.sh` **OK**（C3 的「勘误须自足」也在本批被实际触发并修过一次）。
- ⚠ 一次全量跑在机器高负载下出现 **2 个超时型偶发失败**（复跑与逐文件单跑均绿；`record-discipline` 单跑 13s）⇒ 已在提交信息里如实登记。
