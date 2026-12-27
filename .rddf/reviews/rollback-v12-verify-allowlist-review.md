# 审稿记录：回滚 V12 判据落地（verify.commands 闭集白名单）

- **日期**：2026-12-27
- **审查域**：治理面（`lib/rollback-registry.ts` 属机制面 `lib/**` ⇒ 必审）
- **审查链**：oracle 首审（`3bc691b`，**BLOCK**）→ builder 回退 + 单落 V12（`b2b4055` / `8cda584`）→ oracle 窄复审（**PASS-WITH-NOTES**）→ critic（**APPROVE_WITH_CONDITIONS**，mergeable: yes，scope_exceeded: false）
- **预算**：首审 1 + 窄复审 1（BLOCKER 闭合验证）

## 本轮交付（commit）

| commit | 内容 |
|---|---|
| `3bc691b` | 初版：V12（verify 闭集白名单）+ V18/M10（`proving_debt` 结构 + `proving_review_epoch` 棘轮）一起落 |
| `b2b4055` | `git revert 3bc691b`（相对 `3bc691b^ = ce11e6e` 全树无差异）|
| `8cda584` | 单落 **V12**：`verify_allowlist?: string[][]` 形状校验 + 透传；`checkRegistry` 在 M5 后加 V12（`cmds = m.verify?.commands ?? []`；要求至少一条 `== DEFAULT_VERIFY` 或 ∈ `verify_allowlist`）+ 4 条反例测试 |

## oracle 首审 BLOCK 的处置

| # | 严重度 | finding（摘要） | 处置 |
|---|---|---|---|
| F1 | BLOCKER | `retirement_requires` 谓词与语义相反（要求目标清单仍存在，恰在上游退役后变红；且 `retire[]` 删债字段让前置约束消失） | 随 `b2b4055` 整体撤回 |
| F2 | BLOCKER | M10/V18 无 ADR 依据即进强制门，与 U10「proving 停留时长不可机判」冲突 | 随 `b2b4055` 整体撤回；后续须 architect 改 ADR + 用户裁决后重做 |
| F3 | BLOCKER | 评审周期棘轮可绕过（未来 epoch / 删顶层 epoch / 不挂字段 / 有 `last_drill`），且正常 `proving→active` 清债缺步骤 | 随 `b2b4055` 整体撤回 |
| F4 | BLOCKER | 政策旋钮（`proving_review_epoch` / `verify_allowlist`）落在只有 builder 能写的 `registry.json`，architect 写不了 | 随 `b2b4055` 撤回；若重做，评审真源须放 architect 可写面（`.rddf/reviews/`）|
| F5 | BLOCKER（属 ADR 层） | 全局 `verify_allowlist` + `some` 语义给「收窄 verify」开正式绿灯 | **按 ADR 既有语义忠实实现，不擅自改口径** ⇒ 登记为**残余绕过面**（见下），不宣称「收窄 verify 已闭合」|
| F6 | BLOCKER | `proving_debt` 的 `kind`/`close_condition`/`evidence` 语义不自洽，且与债务 JSON 形成无绑定的双真源 | 随 `b2b4055` 整体撤回 |
| F7 | SHOULD_FIX | DAG 节点口径（清单 stem vs 机制名）、部分退役表达不足、同组成员债字段一致性未查 | 随 `b2b4055` 撤回；重做时纳入 |
| F8 | SHOULD_FIX | `proving_debt` 与 M7 目录语义双轨；`evidence` 自证/路径校验弱 | 同上 |
| F9 | SHOULD_FIX | V12 的 `?? DEFAULT_VERIFY` 与 M5/V4 登记口径不一致；测试只断言「无 V12」掩盖 M5 仍红 | 已在 `8cda584` 修正：`cmds = m.verify?.commands ?? []`（缺省/未声明 ⇒ V12 红 + M5 红）；测试同时断言两者 |
| F10 | SHOULD_FIX | `retire[]` 清 `proving_debt` 无测试；多处覆盖声明滞后 | 随 `b2b4055` 撤回（清字段代码已不存在）；覆盖声明更新随重做 |

## oracle 窄复审结论（`8cda584`）

`治理面判定: PASS-WITH-NOTES`

- F1–F4 / F6：随 `b2b4055` 整回退闭合（`b2b4055` 相对 `3bc691b^` 全树零差异；`8cda584` 未回补任何 V18/M10 代码/字段）。
- F9：到位（缺省口径与 M5/V4 一致；测试断言齐；编号映射保持既有）。
- notes：
  - **F5 残余面**保留（ADR `M5`/`V12` 的 `some` + 全局白名单语义），交付结论必须登记，**不得**宣称收窄 verify 已闭合；
  - 措辞精度：显式 `verify.commands: []` 在 `parseManifest` 即被拒（`manifest_invalid`），V12/M5 循环覆盖的是「缺省/未声明」;
  - 复审会话 `shell` 被权限拒绝，未独立复跑测试；静态 diff 与源码核验已覆盖。

## critic 结论（`b2b4055..8cda584`）

```
profile: build
# 审查结论：APPROVE_WITH_CONDITIONS
mergeable: yes
scope_exceeded: false
```

- BLOCKERS：无。
- SHOULD_FIX（记录，不在本轮改，避免未经复审改动判据文案/代码）：
  - `lib/rollback-registry.ts` 的旧 M5「首词 ∈ {bun,bash,node,python3}」与 V12 并存 ⇒ 未来若 `verify_allowlist` 放行非四词开头的命令，会出现 V12 绿而 M5 红（fail-closed 多判）。建议后续在注释或判据里声明两者从属关系。
- NITS：V12 detail 文案「不得收窄验证面」强于判据实际约束力（白名单可放行任意命令）——措辞可注明白名单是登记面人工口径。
- critic 建议的验证命令（已由 builder 实跑，见下）。

## 残余绕过面登记（未闭合，不宣称闭合）

1. **F5 `verify_allowlist` 全局 + `some`**：任何一份进白名单的命令可被所有清单复用；白名单加入如 `bash -c true` 形态即可让清单只跑假验证。属 ADR `M5`/`V12` 既有语义（要求改 ADR 才能收紧）。
2. **M10/V18 未实现**：`proving` 债务结构化与评审周期棘轮仍未落地；推进顺序 = architect 改 ADR（补 M10/V18/U14 决策文本）→ 用户裁决 → oracle→critic → builder 实现。当前 registry 无 `proving_debt` / `proving_review_epoch` 字段。

## 验证（builder 实跑）

- `bun test tests/rollback-registry.test.ts tests/rollback-manifests.test.ts tests/rollback-drill.test.ts` → 121 pass / 0 fail（252 expect）
- `bun scripts/rollback-registry.ts` → PASS（census `active=15 / proving=7 / exempt=6 / unmanifested=1`）
- commit gate `bun test tests/` 全绿（`b2b4055`、`8cda584` 两次）
