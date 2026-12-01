# role-gate-contract-diagnosis —— 契约类拒绝改为**可行动诊断** + D5 追加两项免宣称登记

> 来源：improvement `role-gate-edit-tool-contract-drift`（**已批准·待实施**，2026-12-01；根因已确证到机制级）。
> 判据真源：`.rddf/improvements/role-gate-edit-tool-contract-drift.md`（Why / What Changes / Acceptance / Capabilities / Impact）。
> ⚠ **本 change 不产生 openspec 的 spec delta**（本仓不使用 openspec 的 spec registry）。
> ⚠ **本路径未启用 `rdd-planner` / `rdd-builder`**：canonical 前置不存在 ⇒ 走**内置流程**。

## Why

宿主 `edit`/`write` 的 input schema 是 `additionalProperties: false`，核心插件 `tool-input-repair` 挂在**同一个**
`execute.before`、注册早于本仓用户插件，会 `delete` 掉**未声明的键** ⇒ 形如 `file_path` / `filePath` / `file` 的
路径别名键**在到达门控前已消失** ⇒ `extractWriteTarget` 取不到路径 ⇒ 门控 fail-closed 拒绝写盘。

⇒ 现象**属实**（现场记录：`~/.local/share/opencode/opencode.db` 的 `session_part`，3 仓 6 会话，2026-11-24 → 11-30），
但门控的报错文案把原因归为「工具契约变更？」 ⇒ **排查方向被引向错误的地方**。

⇒ 同时：**两条绕过面此前未登记**（Code Mode 的 `Bun.file`/`Bun.write`、`patch` 工具）⇒ D5 的免宣称清单与实际绕过面不一致。

## What Changes

1. **机制面（builder）**：`lib/role-policy.ts` 新增 `diagnoseWriteTarget`（只报形状）+ `plugins/role-gate.ts` 的
   fail-closed 分支改为可行动诊断（`role-gate[contract]:` 前缀 + input 类型 + 顶层键 + path 键状态 + 双成因 + 下一步）。
   **判定不变**（AC-A1 判定矩阵不变式）—— fail-closed 边界不动。
2. **治理面（architect）**：`ADR-role-aware-permissions` D5「六项」→「**八项**」（追加 D5⑦/D5⑧）+ V13 + 风险表 + 修订表；
   `docs/MULTI-AGENT-DESIGN.md` §2.8.7 同步；`prompts/build.md` 的「六项」提法同步。
3. **跨仓（只登记）**：上游把路径别名**归一**为 `path`（B2）—— 本仓不可控 ⇒ 不承诺可用性。

## Acceptance

判据编号与正文见 improvement 的 §Acceptance（A1–A9 / C1–C3 / D1–D2）；**本节只登记 V13 要求的 AC 面**。

## 免宣称八项（AC23 的登记面）

> 判据真源：`docs/adr/ADR-role-aware-permissions.md` D5。**三处登记**：本节（AC 面 · 本 change 只登记**本次引入的 ⑧ 两项**）
> + `tests/role-exemptions.test.ts` 的文件头（测试注释）+ `docs/MULTI-AGENT-DESIGN.md` §2.8.7（主题文档）。
> ⚠ 前六项的 AC 面登记**仍在已归档 change** `openspec/changes/archive/2026-11-19-role-aware-permissions/proposal.md`
> （归档 proposal **不可回改**）⇒ 守卫按「多标题 + 并集」收集两面（D9 十七项的同款做法）。
> ⚠ **本段刻意不逐字写出前六项的标识符** —— 并集是**文本拼接** ⇒ 若本段写出那些标识符，
>   六项面缺失也会被本段「顶满」⇒ 守卫失去判别力（假绿）。此项由守卫用例 `AC8` 守卫。
> 语义：**防事故，不防绕过** —— 八项之下，门控**不保证**拦住越权动作。

- **D5⑦** **Code Mode 的 `Bun.file` / `Bun.write` 与 `path` 全局**（宿主 `execute` 工具内的 Bun 文件 API）**不在**门控内 ——
  门控面只有 `edit` / `write`（`plugins/role-gate.ts` 的 `WRITE_TOOLS`）⇒ Code Mode 里直接写文件**绕过**写门与租约围栏。
- **D5⑧** **`patch` 工具不在门控内** —— 它的入参**只有** `patchText`（上游 `packages/core/src/tool/plugin/patch.ts`）
  ⇒ **无路径可判** ⇒ 不可能做路径门控；同样绕过写门与租约围栏。
