# 审稿记录：记录纪律守卫 C5 死指针判据精确化（v2.89）

- **审查域**：治理面（`tests/**` + `docs/**` + `.rddf/reviews/**`）
- **审查者**：oracle 首审 **PASS-WITH-NOTES** → critic 首审 **REJECT**（arch 档 1 BLOCKER）→ critic 复审 **APPROVE_WITH_CONDITIONS**（`mergeable: yes`，B1 已闭合）
- **预算**：oracle 1 轮；critic 2 轮（用尽）⇒ 剩余项按「处置 + 记录」收口，未再复审

## 交付

1. **`check_c5` 重写**（`tests/verify_record_discipline.sh`）：旧实现的两条兜底是**文件级**的 ⇒ 真悬空一并放过 ⇒ 「命中 0」是**假零**。新实现 = **逐指针三态**（活 change ⇒ 文件级目标必须存在 / 已归档 ⇒ 同行 ±1 行并列**该 change 的**归档路径 = 沿革引用，不报红也不登记 / change 不存在 ⇒ 报红）+ 通配占位豁免 + **显式扫描面**（`prompts/**` + `docs/**`（排除 CHANGELOG）+ `.rddf/improvements/**` + `openspec/changes/**`（排除 archive/））。
2. **判别力自测同批落**：新增 C5b（已归档未同步 ⇒ 必红）、C5c（沿革引用 ⇒ 不报红）、C5d（name 含 `.` 不得通配到别的 change 的归档目录 ⇒ 必红）；旧正例从「建目录」改为「建**文件**」。`--selftest` **7 条全绿**。
3. **共享 claim 一致性断言**（`tests/rollback-manifests.test.ts`）：drill 只要求 find「**恰好命中 1 次**」⇒ **两份不同**的 find（整段与其前缀）可各自命中 ⇒ 两份清单各自 drill 都 PASS 而**内容已分叉** ⇒ 漂移守卫与 drill 都不覆盖。断言用**外部登记的内容锚点**（2 对）+ **不设长度阈值** + **不按首行分组**。判别力实测（两对各一次）：截短任一对 ⇒ 红（43 pass / 1 fail）⇒ 恢复 ⇒ 44 pass。
4. **顺带修**：新判据下唯一剩下的真红 `docs/review-automation-backlog.md:129`（目录级、change 已归档未同步）⇒ 改为「主句保留**原路径** + archive 路径放括注」。

## critic 首审的 1 BLOCKER + 9 SHOULD_FIX + 2 NIT 的处置

| # | finding | 处置 |
|---|---|---|
| **B1** | checklist C5 与实现/CHANGELOG 三方口径矛盾（题头「已落地」而正文仍是 v2.88 前提） | C5 条整条重写为 v2.89 口径（逐指针三态、**目录级已在覆盖内**、`:129` 已修、扫描面 + CHANGELOG 排除、C5 不受 EPOCH 约束） |
| SF1 | `name` 里的 `.` 被当正则 ⇒ 假绿 | **改实现**：归档目录查找改**字面后缀比较**；**沿革窗口也改字面**（原只改了目录查找 ⇒ 只闭合一半）；新增 selftest C5d（且 fixture 加一行 archive 路径 ⇒ 旧实现绿、新实现红 ⇒ 红绿可区分） |
| SF2 | 文件级指针报两次 | **改实现**：文件级优先 + 目录级去重；**去重范围收进当前文件、键改 `ln:name`**（原为裸 name 跨文件累积 ⇒ 会压掉别的文件里同名 change 的目录级命中 ⇒ 窄假绿） |
| SF3 | 记录写「同行」实现是「±1 行」 | CHANGELOG 就地改为「同行 ±1 行」+ 理由与不串味论证 |
| SF4 | 三处机制陈述不自洽 | ① drill 要求「**恰好命中 1 次**」（不是「不要求唯一落点」）② 拆段风险方向 = **漏检（假绿）** ③ C6 不再描述已移除的兜底 |
| SF5 | 测试注释旧口径残留 | 已删 |
| SF6 | 锚点只覆盖一对 + 假红面未登记 | 锚点**补第二对**；「新增同锚点 ⇒ 假红」已登记；两对判别力各实测一次 |
| SF7 | 新机器判据无治理出处 | 登记进 `.rddf/rollback/README.md` 第 4 条；**写进 ADR 判据面属 architect 面 ⇒ 本批不改 ADR**（已登记 backlog） |
| SF8 | 承诺「只允许 info 级登记」但实现静默 | 改为「**不报红且不登记**（脚本无 info 通道）」—— 承诺 ≠ 机制 |
| SF9 | 沿革要求归档路径带尾斜杠（误红面） | 登记为覆盖边界 ⑥ |
| SF10 | 块级保鲜期无 backlog 载体 | 已登记到 `docs/review-automation-backlog.md` |
| NIT1 | `c5_judge` 形参与外层同名易误读 | 形参加 `pf_` 前缀 |
| NIT2 | 每指针一次 `ls`（成本线性增长） | 归档目录列表**缓存一次** |

## 被推翻的一处推理（我自己的）

曾写「两份 find 若都匹配当前内容 ⇒ 必然逐字相同 ⇒ 相等断言恒绿 ⇒ 撤回」——**前半句为假**（drill 要求「恰好命中 1 次」⇒ 对同一个串就是唯一落点；真实风险是「**两份不同**的 find 可各自恰好命中 1 次」）。那次「实测没单独触发」是**变异选错**（把一份改成不再匹配的串 ⇒ 漂移守卫先红）⇒ 断言**保留**并按机制重做。
⇒ 纪律已写入 checklist C6：**恒绿断言的撤回理由必须是机制事实，不得是「实测没单独触发」**。

## 验证

`bash tests/verify_record_discipline.sh` **OK**｜`--selftest` **7/7**｜`bun test tests/` **1439 pass / 1 skip / 0 fail**（1440 tests / 45 files）｜anchors **31/31**｜registry **PASS**（16 active / 0 proving）。

## 仍未做（backlog）

① CHANGELOG 的**块级保鲜期**（比整文件排除更窄）；② 把「共享 claim 相等」写进 `ADR-rollback-manifest-enforcement` 的判据面（architect 面）。
