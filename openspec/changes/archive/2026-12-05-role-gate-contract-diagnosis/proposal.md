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

## Acceptance（勾选镜像）

> 判据真源 = improvement `.rddf/improvements/role-gate-edit-tool-contract-drift.md` 的 §Acceptance（**编号与正文均在那里，此处不复制**）。
> 逐条判定与工具证据 = `.rddf/reviews/role-gate-contract-diagnosis-verify.md`（verifier，2026-12-05，14/14 PASS）。

- [x] **A1** 判定矩阵不变式（allow/deny 逐项与改动前快照一致）
- [x] **A2** 文案字面判据（`role-gate[contract]:` + 键列表 + 指向 `path` 的下一步；不再归因「工具契约变更」）
- [x] **A3** 不泄值 + 键名消毒（控制字符 / bidi / 行分隔符；值片段不入文案）
- [x] **A4** 判定性覆盖（判别性事实落单元级；hook 级按到达门控时的形状枚举）
- [x] **A5** 诊断自身不抛（null / undefined / 数组 / Date / class 实例 / Proxy）
- [x] **A6** 无副作用（contract 分支不留痕；read / patch / shell 不触发）
- [x] **A7** 既有用例不受影响（无既有断言依赖该文案）
- [x] **A8** `write` 对称覆盖（独立证据，非从 `edit` 推断）
- [x] **A9** 契约守卫有判别力（AC9 派生断言 + 上游证据快照 + `--require-src` 缺仓机判）
- [x] **D1** 行为快照 + 变更条件（B2 归一落地后允许翻绿）
- [x] **D2** SKIP 可机判（缺仓 ⇒ `--require-src` 退 3，不算一致）
- [x] **C1** D5 两项 + V13 三处登记（AC 面 / 测试注释 / 主题文档）
- [x] **C2** rollback 锚点同步（`find` 逐字命中 + `proving → active` 两段式）
- [x] **C3** 孪生提案收尾（产品仓该稿标 `已取代`）

> ⚠ **门（回归）**：`bun test tests/` + `bash scripts/check-upstream-anchors.sh` 全绿 —— anchors **31/31 rc=0** ✓；本 change 相关测试 **91 + 25 + 3 pass / 0 fail** ✓；
> 全量 `bun test tests/` 存在 **1 条红**（`AC10④` 真实仓 git pickaxe 超时）⇒ **既存 flake、与本 change 无因果关系**（判据对象 = G3 的 `ADR-backend-handoff-role-class.md` + `lib/delegate-core.ts`，本 change 未碰）⇒ **登记为阻塞项**，处置见 verify 报告 §五。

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
