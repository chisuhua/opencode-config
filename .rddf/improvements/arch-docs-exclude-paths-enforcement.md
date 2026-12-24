---
状态: 待审查
优先级: P2
---

# improvement: arch-docs-exclude-paths-enforcement — `resolveArchPaths()` 忽略 `exclude_paths`，配置 note 的排除语义在机制侧未生效

> 5 段草稿。**起草：builder（受 CppTLM handoff `governance_tasks` 移交）；待 planner / metis 审查。**
> 来源：CppTLM `.rddf/reviews/17-tlm-unit-poc-verification-archive.md` §七 F-A（2026-12-24 归档会话附带发现）。
> 关联：`prompts/build.md` §架构文档范围（判定三态；`exclude_paths` 字段描述，约 `:231`）；`lib/role-policy.ts::resolveArchPaths`（`:262-274`）；`lib/delegate-core.ts::archRoots`（`:921-926`）。
> 执行路径：机制面（`lib/role-policy.ts` / `lib/delegate-core.ts` / `tests/**`）⇒ builder；若改 `prompts/build.md` / `docs/**` / `tests/config-guards.test.ts` = 治理面 ⇒ architect；同一 patch series ⇒ 共用一轮 **oracle → critic**（改 `lib/**` = 治理面必审）。

## Why

`lib/role-policy.ts::resolveArchPaths()`（`:262`）只读 `arch_paths`，**完全不读 `exclude_paths`**（`grep exclude_paths lib/` = 0 命中）。配置 note（CppTLM `.rddf/config/arch-docs.json`）写明：`exclude_paths 用于排除 arch_paths 命中但不应由 architect 改写的子路径`；`prompts/build.md:231` 亦把 `exclude_paths[]` 列为「排除目录」。

实测后果（CppTLM 配置：`arch_paths` 含 `docs/architecture`，`exclude_paths` 含 `docs/architecture/examples`）：
`decideWrite(architect, "docs/architecture/examples/x.md")` 仍 `allowed: true` —— `decideWrite`（`:560,612`）的 `allow = policy.allow ∪ archPaths` 未过滤 exclude ⇒ **配置声明的排除语义静默失效**。

第二消费者同源：`lib/delegate-core.ts::archRoots()`（`:921-926`，单一真源 AC16）直接返回 `resolveArchPaths()`
⇒ 它派生的 `archBoundary`（builder 类派发的 edit deny 输入，`:972-1006`）把**被排除子路径也当架构文档目录拦**。

### 候选方案

| 方案 | 内容 | 结论 / 理由 |
|---|---|---|
| (i) 解析函数返回 include+exclude 二元组 | 新增 `resolveArchScope()`（或把 `resolveArchPaths` 改为返回 `{include, exclude}`），`decideWrite` 在 allow 命中后追加 `!matchesAny(exclude)`；`archRoots`/`archBoundary` 消费同一份解析 | **推荐**：前缀匹配下「exclude 子目录」无法靠过滤 `arch_paths` 字符串数组表达（`docs/architecture` ≠ `docs/architecture/examples`），必须把 exclude 传达到匹配点 |
| (ii) 负模式串 | 让 `resolveArchPaths` 返回 `["docs/architecture", "!docs/architecture/examples"]` + 教 `matchesAny` 认 `!` | 次选：`archPaths` 还作为 `input.archPaths` 注入测试/其他调用方，改变数组元素语义会污染既有语义面 |
| (iii) 只把配置过滤后回传（删除整条 arch_path） | 若 arch_path 下有 exclude ⇒ 直接丢弃该 arch_path | 否：会把 `docs/architecture` 整目录从 architect 写集移除，排除面远大于配置意图 |
| (iv) 只修文档（删掉 exclude_paths 语义宣称） | 让 `arch-docs.json` note 与 `prompts/build.md` 不再宣称 exclude 生效 | 兜底：若裁决「exclude_paths 不该生效」，则必须改宣称面（治理面 oracle→critic）；但既有配置已按此语义写了 exclude 条目，废止需说明 |

## What Changes

待方案 (i) 裁定后：

1. **`lib/role-policy.ts`**：解析函数补读 `exclude_paths`（字段缺失/类型错 ⇒ 空数组，不报错）；`decideWrite` 的 architect 分支（`:612`）在 `archPaths` 命中后按 exclude 否决（错误文案可诊断）；`WriteCheckInput` 注入面（`archPaths?`）保留可测试入口并兼容既有用例。
2. **`lib/delegate-core.ts::archRoots`**：若裁决「exclude 也退出 builder 类 deny」（见 §Impact R1），按同一解析结果派生 `archBoundary`；若裁决「exclude 只约束 architect 写权」，`archRoots` 保持原样并在注释写明差异。
3. **`prompts/build.md`**（治理面）：「架构文档范围」字段描述与「目录集口径」明确 exclude 判定语义（前缀匹配 / 是否影响 builder 类 deny）；改规则行/表项 ⇒ 必审（oracle→critic）。
4. **测试**：`tests/role-policy.test.ts` 新增 exclude 正/负用例；若动 `archBoundary` ⇒ `tests/delegate-core.test.ts` 补对应用例；若改 `prompts/build.md` 的机读/守卫断言 ⇒ `tests/config-guards.test.ts` 同步（治理面）。
5. **`docs/CHANGELOG.md`** 一条（落地时写）。

## Acceptance

- [ ] `arch_paths=["docs/architecture"]` + `exclude_paths=["docs/architecture/examples"]`：`architect` 写 `docs/architecture/01-x.md` ⇒ allow；写 `docs/architecture/examples/x.md` ⇒ deny（文案含被 exclude 原因）
- [ ] 配置缺失 / 损坏 / `exclude_paths` 字段缺失或类型错 ⇒ exclude 视为空数组，行为与现状一致（不新增拒绝）
- [ ] `builder` / `general` 行为不受影响（builder `**` 仍放行，AC12 不回归）；`planner` / `verifier` 仍拒写架构文档
- [ ] 解析仍**单一真源**（AC16）：`archRoots` 不复制排除逻辑（如消费 exclude 则走同一解析/匹配函数）
- [ ] 若裁决 exclude 不影响 builder 类 deny：`archRoots` 输出**保持不变**且注释写明「exclude 只约束 architect 写权」；若裁决影响：`archBoundary` 不含被 exclude 根，且有对应守卫用例
- [ ] `prompts/build.md` 的 exclude 语义与实现一致（按字面/机读守卫）
- [ ] `bun test tests/` 全绿 +（若改 prompts）`scripts/check-upstream-anchors.sh` rc=0

## Capabilities

- `arch-docs.json` 的 `exclude_paths` 从「文档承诺、机制不认」变为**可机判生效**：配置 owner（architect）能真正排除「arch_paths 命中但不应由 architect 改写」的子路径（如 `docs/architecture/examples/**`、实施笔记）。
- architect 写权收窄到配置声明的确切范围，不再多出未声明的子目录。
- 单一解析真源不分裂（v1 `resolveArchPaths` 语义一处收敛）。

## Impact

- **改动面**：`lib/role-policy.ts`（必改）+ `lib/delegate-core.ts`（视裁决）+ `tests/role-policy.test.ts` / `tests/delegate-core.test.ts`（+ 若改 prompts：`prompts/build.md` + `tests/config-guards.test.ts`）⇒ **改 `lib/**` = 治理面必审（oracle → critic）**。
- **回滚**：纯规则收窄 + 配置驱动，无持久化格式；回滚 = revert 提交（无迁移成本）。
- **风险 / 待裁决**：
  - **R1（需 architect 裁决）**：exclude 是否同时退出 builder 类 `archBoundary` deny？两者语义不同（「architect 不可写」≠「builder 类可写」）。本提案默认「仅约束 architect 写权」，见 AC 对应条目。
  - **R2**：CppTLM 既有 `exclude_paths` 中 `docs/implementation` / `docs/archive` / `docs/research` 不在 `arch_paths` 内（本就不命中）⇒ 对现状无额外影响；仅 `docs/architecture/examples` 真受影响。
  - **R3**：`tests/verify_arch_docs_scope.sh`（`arch-docs-init.sh --check` 的 STALE 判定）不读 `exclude_paths`；本提案不动该脚本，但需确认 exclude 变更不被误报为 `STALE`（既有断言「单行配置不把 exclude_paths 当路径」）。
- **不在本次范围**：`arch-docs-init.sh` 的 survey 启发式 / `--refresh` 键序；`delegate-core` 的 role_class 边界其他条目。
