# 审稿记录：V11b 判据载体落地（治理面双审：oracle → critic）

- **审查域**：治理面（`scripts/plan-model-served-check.ts` 落在 `governance-paths.json` 的 `scripts` 之下 ⇒ 按 ADR D6 B1 走 **oracle → critic 双审**）
- **审查者**：oracle（第 1 腿，**PASS-WITH-NOTES**）→ critic（第 2 腿，**REJECT / mergeable: no**）⇒ 全部 finding 处置后收口
- **critic 是否需要**：**需要**（`scripts/**` ⇒ 治理面必审）—— 已跑，1 BLOCKER + 5 SHOULD_FIX + 5 NIT 全部处置
- **改动范围**：`scripts/plan-model-served-check.ts`（新）+ `tests/plan-model-served-check.test.ts`（新）+ 该机制的回滚清单（`delete[]` += 2）+ registry（`watch[]` += 1 / `active→proving→active` 往返）+ ADR 四处同步 + 主题文档 §11 + improvement 两处 + change 的 AC1/tasks + CHANGELOG v2.82。

## 判据真源与实现的对应（critic 逐字核过）

- ADR 的 V11b 字面：「合成会话**全部** `type='assistant'` 消息的 `$.model.id` + `$.model.providerID` == 覆盖模型 ⇒ PASS；任一不同 ⇒ FAIL」⇒ 实现**只**查 assistant 消息、**逐条**比 id + providerID、**未排除**任何消息、变体差异**不**当通过、不可观测**不**当 PASS ⇒ **无放宽**。
- **三态**（PASS / FAIL / **不可观测**）与「空集为真」：空会话 ⇒ **exit 3**（无观测），比字面读法**更收紧**（fail-closed，绝不开假绿）。
- **exit 优先级**：已观测到的**真 mismatch 优先**（exit 1）⇒ 不把确定的 FAIL 降级成可重试项（oracle F5 已闭，附回归用例）。
- **判据正文一字未改**；新增的只是**指针**（三态语义、两个决定点、载体路径）。

## oracle（第 1 腿）的 finding 与处置

| # | finding | 处置 |
|---|---|---|
| **F1（BLOCK）** | ADR `:213`（已知不可机判清单的 provider 行）仍写「待后续批实现」⇒ 与 `:178`/`:199`/`:250` 自相矛盾 | 改为「载体已落地 ⇒ **已可机判**」 |
| **F2** | 「按既有口径『新增两个，不扩清单』」**与先例相反**（B1 先例 = 本机制清单覆盖自己的新载体） | **按先例**把两个载体纳入 `delete[]` + registry `watch[]` ⇒ 两段式演练 |
| **F3** | improvement 草稿两处「未实现」 | 已改 |
| **F4** | 主题文档 §11 载体清单漏第三个载体 | 已补 |
| **F5** | 真 mismatch 被「不可观测」降级（exit 3） | `exit` 改 **mismatch 优先** + 回归用例 |
| **F6** | `hasMismatch` 用截断后长度 | 改读全量 `mismatchCount` |
| **F7** | tasks §3 两项未勾（同批已报） | **拆开**：V11b 半 ✅ / V7 半待实测 |
| **F8** | CHANGELOG 的「43 files」与盘上不符 | 复跑后更新为 **44 files / 1414 tests / 1413 pass** |
| F10 | tasks 缺「节点 → session id」的推导口径（仓内不含 `ses_*`） | 已补（从 `session_v2.title` 推） |
| F11 | problems 文案不区分「非法 JSON」与「缺 model 字段」 | 已改 |

## critic（第 2 腿）的 finding 与处置

| # | finding | 处置 |
|---|---|---|
| **B1（BLOCKER）** | tasks §1b 的**实测证据表**仍写旧回滚口径（「不扩任何清单 / 需人工删」）⇒ 与同文件 `:13` 及清单实态**直接矛盾** | **已改**（该行改为「已按 B1 先例纳入 `delete[]` + `watch[]`」）—— ⚠ 这条是 oracle 已指出但**我上批漏改**的同一处 |
| **S1** | 「17 例」与实际 18 例矛盾（ADR ×2 / proposal / tasks / CHANGELOG） | 四处同步为 **18** |
| **S2** | `watch[]` 与载体集的关系可疑（像是替换了旧测试路径） | 实查：原 `watch[]` 只有 1 条（脚本）⇒ 本批是 **+1**；**刻意只锚脚本**并登记理由：base 机制（`plan-topics`）的回滚会**删掉** `tests/plan-synthesis.test.ts` ⇒ 把测试路径放进 `watch[]` 会让 base 的 drill 副本里本条目触发 M7 ⇒ **跨机制耦合**；同时订正 B1 期那句不准确的 watch 描述 |
| **S3** | ADR 的 D5 载体清单未随本批更新（三处载体集合不一致） | D5 补一行「V11b 判据载体（同口径）= `scripts/plan-model-served-check.ts` + `tests/plan-model-served-check.test.ts`」 |
| **S4** | 真源未登记载体**三态**与两个已决点 ⇒ 只读 ADR 的人会实现出另一套语义（尤其「空集为真」） | V11b 行的状态格补指针（三态 + 期望模型来自入参 + 变体不参与判定），**判据正文未动** |
| **S5** | CHANGELOG / tasks 的 census 写「16 active / 0 proving」，实态是 15 active / **1 proving**（本批的刻意过渡态） | 过渡态期间改 **15/1**；drill PASS 回填后改回 **16/0**（最终态） |
| NIT(a)/(e) | usage 未指明覆盖模型的来源；派发侧 vs 判定侧易混 | usage 补「覆盖模型来自**判定侧入参**；⚠ 不读 plan-models.json（那是**派发侧**配置）」 |
| NIT(b) | tasks 里写的 JSON 形状与实现实际输出不同 | 已按实现补全（`ok/exit/expect/problems/models/mismatchCount/anomalyCount/switches` + 列出上限 20） |
| NIT(c) | proposal 的 Why 仍写「判据载体没有实现」 | 加「（已于 2026-11-29 落地，见 AC1）」 |
| NIT(d) | registry 的 B1 期 watch 描述易误读 | 与 S2 同源，已订正 |

## 演练（两段式，已闭合）

1. 过渡态：撤 `last_drill` + 条目转 `proving`（证据可缺失）⇒ 提交 `c5ce017`；
2. `bun scripts/rollback-drill.ts .rddf/rollback/plan-synthesis-offload.json --keep` ⇒ **PASS**；
3. **保留副本核实**（F2 的修复点）：回滚后两个新载体**确已删除**、清单自身亦已删除、条目转 `retired`（无 `manifest_ref`）⇒ **回滚不留「仍在宣称该能力」的残留载体**；
4. 回填 `last_drill{sha c5ce017…, content_hash a8e7a9fe…}` + 条目转回 `active` ⇒ census 回到 **16 active / 0 proving**。

## 判据未被改动（自证）

- **未新增机判码**、未改 `VIOLATION_CODES`、未动任何既有检查器逻辑；**V11b 的判据正文一字未改**（新增的全是**指针**与状态同步）。
- 闸门：`bun test tests/` **1413 pass / 1 skip / 0 fail**（1414 tests / **44** files）；`scripts/check-upstream-anchors.sh` **31/31**；`bun scripts/rollback-registry.ts` **PASS**（16 active / 0 proving / 0 unmanifested / 3 exempt）；`tests/rollback-manifests.test.ts` **42 pass**；`tests/verify_record_discipline.sh` **OK**；`openspec validate` 通过。
- 真实判定留痕：v7-probe 的三个合成会话（m1/m2/m4）**全部** assistant 消息命中覆盖模型 ⇒ PASS（exit 0）；FAIL 路径用真实会话验证（3,801 条消息 ⇒ 1,500 条 mismatch ⇒ exit 1）。
