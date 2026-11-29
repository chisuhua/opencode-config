# 审稿记录：P1 判据可靠性（主题文档指针名断言 + base 清单处置该文档）

- **审查域**：治理面（`.rddf/rollback/**`）+ build（`tests/**`、`docs/CHANGELOG.md`）
- **审查者**：oracle 首审 **BLOCK**（根因 1–7）→ oracle 复审 **PASS-WITH-NOTES** → critic **APPROVE_WITH_CONDITIONS**（`mergeable: yes`，`scope_exceeded: true`）
- **预算**：oracle 1 + 复审 1（已用尽）；critic 1 轮（APPROVE_WITH_CONDITIONS，无需复审）

## 交付

| 项 | 内容 |
|---|---|
| 断言 | `tests/plan-topics-settlement.test.ts`：主题文档 §4 的 **7 个**导出名须（a）出现在文档里（`\b` 正则）（b）以 `export const <name>\b` 形态存在于 `lib/plan-topics.ts`；**双缺**才跳过、单缺必红 |
| 回滚清单 | `plan-topics.json` 的 `delete[]` 增补 `docs/architecture/plan-topics-topic-model.md` |
| 顺序口径 | `README` 第 4 条 `hardening → plan-topics` 由 5 条改为 **6 条**（补该文档） |
| 记录 | CHANGELOG v2.84；base notes 登记 Doc Map 残留；「仍未做」补 ⑧（V8 不比对树）与 ⑤b（§11 悬空） |

## oracle 首审 BLOCK 的 7 条根因与处置

| # | 根因 | 处置 |
|---|---|---|
| R1 | 断言放在 `tests/plan-topics.test.ts`（不在 hardening 的 `delete[]`）⇒ hardening 的 `edits[23]` 把 §4 还原成手抄 20 码 ⇒ **hardening drill 必红**，且 V8 看不见 | **迁到 `tests/plan-topics-settlement.test.ts`**（hardening 与 base 的 `delete[]` 都含）⇒ 生命周期与判据重合；drill 重跑 PASS |
| R2 | 违反 §4 自写的「回滚兼容」约束 | 同上（断言随文件退役消失） |
| R3 | V8 只比对清单内容哈希、不比对树 ⇒ `active` 证据可过期 | 本轮**手工重跑 hardening + base 的 drill**（两次树变各一次）；机制缺口登记进「仍未做 ⑧」 |
| R4 | CHANGELOG 写「双缺」，代码是「缺任一」 | 代码改 `&&` + 单缺断言必须存在；文档与代码一致 |
| R5 | lib 侧是文本匹配（注释留旧名可蒙混） | 改 `export const <name>\b` |
| R6 | 可核顺序口径未同步（5 条） | 改 6 条并列出该文档 |
| R7 | N7 只是从文档挪到索引（Doc Map 行） | **登记为残留**（不修）：形态守卫 `pipe` 计「起始 `|` 且连续 >1 行」；干净删表格行需 ≥2 行 pipe ⇒ 实测 2 fail ⇒ 现行模型表达不了。根因修法进「仍未做 ④」 |

oracle 复审 **PASS-WITH-NOTES**：建议补 ⑧（已补）+ 给 ④ 指定归属（已补）；建议 8（反向闭式）不做可接受（已列「仍未做」）。

## critic 的 SHOULD_FIX / NITS 与处置

| # | finding | 处置 |
|---|---|---|
| SF1 | §4 还有 `INFO_CODES` / `SETTLEMENT_CRITERIA_SINCE` 两个同形导出未覆盖 | **已补**（断言扩到 7 名）；判别力实测：改坏 `INFO_CODES` ⇒ 1 fail、恢复 ⇒ 绿 |
| SF2 | **只退役 synthesis** 时 §11 代码地图仍宣称其 4 个已删载体，指针名断言只查 §4 ⇒ 静默通过 | `scope_exceeded: true` ⇒ **记 backlog**（「仍未做 ⑤b」），不在本批 |
| SF3 | Doc Map 残留以「保持可见」收口、无机判载体 | 明确为未决 + ④ 指定归属；**不冒充已决**（critic 判非 BLOCKER） |
| N1 | CHANGELOG 对形态守卫的表述不准（`pipe` 计「起始 `|` 且连续 >1 行」，单行不触发；真正障碍是「干净删表格行需 ≥2 行上下文」） | **已按实现精确化** |
| N2 | `export const ${n}\b` 对合法重构（`export { X } from`）会假红 | 登记（可接受） |

## 判据未被放宽（自证）

- 未改任何既有判据谓词：`tests/plan-topics.test.ts:441-448` 的计数断言原样；`lib/**`、`scripts/**` 零改动。
- 新断言只增不减：7 名硬性 + `export const` 形态 ⇒ 比「文本匹配 + ≥4 阈值」严格（初版被实测证伪：改坏一个名字仍 40 pass）。
- 回滚面：base 的 `delete[]` 只增一项；无 edit 与 delete 指向同一路径（`docs/architecture/README.md` 的 edit 已撤回，理由见 R7）。

## 门禁

`bun test tests/` **1414 pass / 1 skip / 0 fail**（1415 tests / **44** files）｜anchors **31/31**｜record-discipline **OK**｜清单守卫 **42 pass**｜registry **PASS**（census **16 active / 0 proving**）｜drill：hardening 基线 `1be3bdf`、base 基线 `fe1aee5`。
