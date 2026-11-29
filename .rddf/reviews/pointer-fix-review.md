# 审稿记录：死指针修复批（3 处指针 + 2 条 find 刷新）

- **审查域**：治理面（`prompts/plan.md` 在治理面清单内；`.rddf/rollback/**` 与 `docs/CHANGELOG.md` 同）
- **审查者**：oracle **PASS-WITH-NOTES** → critic **APPROVE_WITH_CONDITIONS**（`mergeable: yes`，`scope_exceeded: false`，0 BLOCKER）
- **预算**：oracle 1 轮 + critic 1 轮（**未超**；NOTE/SHOULD_FIX 不触发复审）

## 修了什么

| # | 位置 | 修法 |
|---|---|---|
| ① | `prompts/plan.md` 合成节 | 设计规格指针 → `archive/2026-11-29-plan-synthesis-offload/design.md`（**v2.81 的「仍未做 ①」闭合**） |
| ② | `.rddf/improvements/commit-gate-d9-three-place-registration.md:69` | 主句保留**原路径**、archive 路径放括注（保留沿革；见下「被判两次的因果」） |
| ③ | `docs/review-automation-backlog.md:131` | 同形 |

**未动**：`docs/adr/ADR-commit-verification-gate.md:12`/`:424` —— 沿革引用（同句并列 archive 路径 ⇒ 可解析 ⇒ 不报红），改写会破坏「归档前在 X、归档后在 Y」的叙述（与「归档记录不回改」冲突）。oracle 与 critic 均确认此判定。

## 三个数（本批最容易混的地方）

| 数 | 含义 |
|---|---|
| **7** | **claim 面** = 触及**合成节**的 edit 条数（`plan-synthesis-offload` ×2 + `plan-topics` ×2 + `plan-collaboration-hardening` ×3，与 v2.81 记录吻合） |
| **38** | **文件面** = 涉及 `prompts/plan.md` 的 edit 总数（7 份清单） |
| **2** | **刷新面** = `find` **文本包含被改字节**的条数（实际需要刷新的） |

⇒ **归因更正**：我曾在 CHANGELOG 写「oracle 的 7 条是按『涉及 `prompts/plan.md` 的 edit 条数』估的 ⇒ 差 3.5×」——**错**（7 是 claim 面，38 才是文件面）。oracle 复核后已改为三个数分别说明。
⇒ **判据更正**：C7 从「字符区间是否覆盖」改为「**`find` 文本是否包含被改字节**」（子串式，不依赖坐标；清单无 `offset/range` 字段，patch 是纯 `find`→`replace` 文本锚定）。oracle 的理由：**判据应与机制同源**。

## critic 抓到的因果倒置（我的错）

②③ 的第一版把**主句宾语**换成了 archive 路径 ⇒ 句子变成「既有 AC23 守卫把 `<archive 路径>` 写死 ⇒ 该 change 一归档即断」⇒ **逻辑不成立**（写死 archive 路径不会因归档而断）。⇒ 已改回「主句保留**原路径**（当时写死的那个）、archive 路径放括注（现已移到哪）」。

⚠ **为什么先例不能直接照搬**：先例 `.rddf/improvements/config-guards-ac10-timeout-flake.md:15` 是**纯「关联 change」引用**（无因果从句）⇒ 形状同构但**语义位置不同**。这条差异是本批唯一被两级审查先后指出的地方（oracle 说「形状同构」，critic 指出「形状同构不等于语义可移植」）。

## 验证（含 critic 点名的实跑项）

- 三份 drill **PASS**：`plan-synthesis-offload`（基线 `5f61cc8`，content_hash `9748e162…`）、`plan-topics`（基线 `0f2965b`，`be5a9ee8…`）、`plan-collaboration-hardening`（基线 `eaa4560`，**content_hash 不变** —— 清单未变、仅树变）。
- **共享 claim 一致性（critic 的验证建议，已实跑）**：两份清单的 prompt `find` 交集 **2 条且逐字相同**（`len 2489` / `len 1798`）⇒ 我刷新的那条（2489）与另一条（1798）在两份清单里**都保持逐字对齐**。
- 死指针复扫（排除 `archive/**`、文件级）= **0**。
- 门禁：`bun test tests/` **1437 pass / 1 skip / 0 fail**（1438 tests / 45 files）；anchors **31/31**；record-discipline **OK**；registry **PASS**（16 active / 0 proving）。

## 「仍未做」（本批只登记）

1. C5 兜底**逐指针化** + **同批** selftest 正反例（反例在当前实现下必不报、正例是假通过 ⇒ 拆开会得到「门禁红」或「无判别力的空绿」）。
2. **目录级**死指针（C5① 的「假零区」）—— 例 `docs/review-automation-backlog.md:129` 仍指已归档的 `oracle-governance-scope-declaration/`；本批的「文件级 = 0」**不含**这一面。
3. 给「逐字重复共享 claim」加**相等断言**（本批只能人工核一次；无人机判钉住 ⇒ 有人只改一份时只有 drill 会红，而 drill 不常跑）。

## 未改动（自证）

- 未改 `scripts/**`、`tests/**`、`lib/**`、任何 ADR 判据正文。
- 清单改动只有 2 条 `find`（字符级：插入 `archive/` 8 + `2026-11-29-` 11 = 19 字符，**全在行内、不含换行** ⇒ 行号不变，anchors 31/31 不受影响）。
