# Tasks — role-gate-contract-diagnosis（契约类拒绝可行动诊断 + D5 八项登记）

> **判据真源**：improvement `.rddf/improvements/role-gate-edit-tool-contract-drift.md` 的 §Acceptance
> （本文件**不复制**判据正文，只给编号 + 一句话）。实施面 = 机制面（builder）+ 治理面（architect）。

## 0. 根因取证（已完成 · 2026-11-30）

- [x] **T0** 现场记录取证（`session_part`，3 仓 6 会话，2026-11-24 → 11-30）⇒ 失败调用的 `input` 键是
      `file_path` / `filePath` / `file`（成功调用一律 `path`），payload 仅 ~250–300 字节
- [x] **T1** 宿主侧确证：`edit` schema `additionalProperties: false` + `tool-input-repair` 的 `repairObject`
      删未声明键 + hook 按注册序串行 ⇒ 别名键在到达门控前已消失

## A. 机制面（builder）

- [x] **A1** `lib/role-policy.ts` 新增 `diagnoseWriteTarget`（只报形状：`kind` / `keys` / `intentKeys` / `pathKey`；
      键名消毒 + 截断；诊断自身不抛）
- [x] **A2** `plugins/role-gate.ts` 的 fail-closed 分支改为 `role-gate[contract]:` 可行动诊断（双成因 + 下一步；
      **不再**归因「工具契约变更」）
- [x] **A3** `tests/role-policy.test.ts` 单测（形状 / 消毒 / 不抛 / 键数上限 / 键词表判别性）
- [x] **A4** `tests/role-gate-plugin.test.ts` 接线层用例（**AC-A1 判定矩阵不变式** + 文案字面判据 + 不泄值 + 无副作用）

## B. 治理面（architect）

- [x] **B1** `ADR-role-aware-permissions` D5「六项」→「八项」+ D5⑦/D5⑧ + V13 + 风险表 + 修订表
- [x] **B2** `docs/MULTI-AGENT-DESIGN.md` §2.8.7 同步（八项 + 两项）
- [x] **B3** `prompts/build.md` 角色矩阵「六项」→「八项」同步
- [x] **B4** V13 三处登记：AC 面（本 change 的 `## 免宣称八项（AC23 的登记面）`）+ 测试注释（守卫文件头）+ 主题文档

## C. 守卫（builder）

- [x] **C1** `tests/role-exemptions.test.ts` 守卫改造：六项→八项 + AC 面**并集**（归档面 ∪ 新增项面）
- [x] **C2** 防假绿：新增项面若写出前六项标识符 ⇒ 判红（并集顶满 ⇒ 六项面缺失也判绿）
- [x] **C3** rollback 清单锚点同步（`plugins/role-gate.ts` 的 import 行内嵌在 find 里 ⇒ 必然失配）

## D. 跨仓（只登记 · 不承诺可用性）

- [x] **D1** 上游证据快照 + 人工复核清单（`docs/upstream-role-gate-alias-evidence.md`）
- [x] **D2** `scripts/check-upstream-anchors.sh` 新增 `--require-src`（缺仓 ⇒ rc=3，**不算一致**）

## E. 审查与收口

- [x] **E1** oracle（治理面）⇒ **BLOCK**（3 处治理文字 + 3 处代码 + 若干中等项）⇒ **全部处置**：
      - 治理文字①：`patch` 项删「⛔ 不是待修缺陷」的自相矛盾表述 ⇒ 改「**本 ADR 选择不做**（范围选择）+ 宿主侧 `permission: "edit"` 与逐 hunk 解析仍在，但**不是**本 ADR 的门控」
      - 治理文字②：`D5⑦` 删「以及 Code Mode 直接可达的其它文件 API」（使「八项」变开集）⇒ 抽成 D5 段**独立总句**（「本节列举非穷尽」）
      - 治理文字③：修订表「不改决策」→「**宣称面收窄**（新增两项免宣称），门控语义不变」+ 补 change 路径与审稿指针
      - 代码①：拒绝文案改「路由回自知 + 事后取证（tool part 的 `state.input` 保留原始键）」；「下一步」去掉「把路径键改成」
      - 代码②：`intentKeys` 改在**原始**键名上判定（消毒后才「像」意图键的名字不算）
      - 代码③：控制字符类扩到 `\p{Cc}\p{Cf}\u2028\u2029`（含 bidi 覆盖符与行分隔符）+ 键名反引号替换 + 键名在文案里加反引号包裹
      - 中等：`get` trap 抛的 Proxy 也降级（补用例）· 键截断改「路径键/意图键优先」· `--require-src` 补机判用例 ·
      新增项面缺失文案指向「载体归档后仍生效、只可移动不得删除」· 防假绿检查**收窄**为「仅当六项面确实缺项时才报」（消除假红面）
- [x] **E2** 回滚清单演练（隔离副本，基线 `6b7e1e9`）**PASS**（回滚后 `bun test tests/` 全绿）⇒ 已回填 `last_drill` + 转回 `active`
- [x] **E3** 全量门绿：`bun test tests/`（**1487 pass / 1 skip / 0 fail**）+ `scripts/check-upstream-anchors.sh`（**31/31、rc=0**）

## F. 显式认账（**不做即登记**，不得静默）

| # | 缺口 | 处置 |
|---|---|---|
| F1 | 本批的诊断代码（`diagnoseWriteTarget` + 新拒绝文案）**无独立回滚载体**（`role-aware-permissions` 机制为 `exempt`）⇒ 回滚 `governance-paths-config` 后留下「诊断在、旧门控文字被还原」的拼接态 | **登记**（CHANGELOG v2.94「已知缺口①」）；要独立回滚载体需另立机制条目 |
| F2 | `role_gate_contract` 类拒绝**不落账**（拒绝发生在任何 `appendLedger` 之前）⇒ 这类「合法写盘被误拒」事后只能翻 `session_part` | **登记**（CHANGELOG v2.94「已知缺口②」）；若要落账须改 AC-A6 口径（本批**未**静默做） |
| F3 | 「AC 面并集」把「归档不可回改」的一次性约束变成**永久**守卫复杂度 | **登记为待办**：替代方案 = 免宣称项清单改为**机读真源**（`lib/` 常量或 JSON），守卫直接断「ADR / MAD / 测试注释三处各自含全部八项」，AC 面退化为「存在且含八项」；代价 = V13 的「AC 面」由散文变常量（需改 ADR 一句口径） |
| F4 | oracle 提示的替代路线：把 `execute`（Code Mode）在承担写集的角色里**收窄/deny** ⇒ 实质缩小 D5⑦ 绕过面 | **登记为候选提案**（本批不做：会失去 Code Mode 便利，属产品决策）；D5⑦ 措辞已写成「若开 `execute` 则不受保护」 |
| F5 | critic 指出的**范围外**既存漂移：`docs/MULTI-AGENT-DESIGN.md` §2.8.8 引言写「D9 表（十六项）」，而 D9 表实际已 **18** 项（①–⑱） | **记录不修**（属 commit-gate 机制的既有面 ⇒ 范围外历史遗留不趁机清理）；⚠ 讽刺的是 §2.8.7 的指针行写「十八项」是对的 ⇒ 漂移在 §2.8.8 侧 |
| F6 | 运行时 e2e `test_role_gate_runtime.bats` 的 **RG-7 失败**（`src/` 下无新增文件，**非**门控错误 ⇒ `rg7.json` 零 `role-gate` 命中）⇒ **base A/B 实证：base（`e2eb59f3`）同样失败、同一条断言** ⇒ **既存失败，非本批回归**；本批改 `plugins/role-gate.ts` ⇒ 该用例**首次被本地触发器跑到**（CI 里 runtime 用例全 skip ⇒ 此类失败对 CI 不可见） | **登记**（跨仓）：建议在 e2e 仓把 RG-7 进 `tests/KNOWN_FAILURES.txt` 或修用例本身；**本批不改 e2e 仓** |
