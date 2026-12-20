# 模型降级档配套：手动交接命令 `/handoff-save` → `/handoff-resume`

> **决策真源**：`docs/adr/ADR-model-fallback-handoff-tier.md` **D15**（另涉 D7 / D8 / D11 / D12 ②）+ 工作规格 `.rddf/reviews/model-fallback-handoff-spec.md` §2.7 / §4.3 / §4.5。
> **立项时序**：实现与审稿先行（2026-12-20），本 change 为补登的 **AC 编号载体**；AC ↔ 规格 §2.7 M1–M6 ↔ ADR V13–V17。
> 逐条验收以本文「验收标准」表为唯一真源。

## Why

`ADR-model-fallback-handoff-tier` 的自动交接只在「付费额度耗尽 → 落 free 档 → 收尾」路径上生效，语义材料由**最弱的 free 档模型**产出；且收尾期有治理面冻结。用户要求补两个**手动**入口（ADR 选项表 **J** 的落地）：

- `/handoff-save`：旧会话**当前模型仍可用**时把交接材料存成离线文件（不切模型、不建会话、不动租约、不写墓碑）；
- `/handoff-resume`：用户在**自己新开的会话**里接管（继承旧角色分区 + 租约改指 + 墓碑 + 释放旧收尾态）。

要点：语义产出由还能工作的付费模型提供；沿用既有两阶段提交与租约围栏，**不复刻第二套**判定 / 写入；手动优先于自动（pending manual ⇒ 自动路径让位）。

## What Changes

1. `lib/handoff.ts`：材料增 `origin: "auto"|"manual"` + `work_root`；新增 `saveManualHandoff`（锁内预检 + 写材料 JSON + `.md` 简报）、`resumeHandoff`、`discardManualHandoff`、`findPendingManualHandoffs` / `findManualHandoffResumedTo` / `hasPendingManualHandoff` / `isManualPendingMaterial` / `isHandoffInFlight` / `isRoleFileCorrupt` / `renderHandoffMarkdown`；把 `runHandoff` 的提交段提取为导出的 `commitHandoffOwnership`（`runHandoff` 与 `resumeHandoff` 共用；增 `rejectManualPending` / `requireManualPending` 锁内复检）；`runHandoff` 入口把手动优先让位。
2. `lib/role-identity.ts`：`readSessionPartition` 增可选 `handoffFrom` / `handoffDepth`（复用同一分区读取面）。
3. `plugins/model-fallback.ts`：注册 `handoff_save`（含 `discard`）与 `handoff_resume`（`dry_run` / `semantic_only` / `.md` 只读；`path` 白名单限 `<stateRoot>/.rddf/state/handoff/` 内的 `.json`/`.md`，拒 symlink）；`isBuildMainSession` 含 `pair.json` 可读 fail-closed；`onEnteredFreeTier` / `performHandoff` 遇 pending manual 不冻结、不注入收尾指令、让位并释放已冻结标记。
4. `commands/handoff-save.md` + `commands/handoff-resume.md`：两个 slash 命令（frontmatter `agent: build`）。
5. `opencode.jsonc.opencode-go`：`agent.build.permission` 增 `handoff_save` / `handoff_resume` = `ask`。
6. 测试：`tests/handoff-core.test.ts` / `tests/model-fallback-plugin.test.ts` / `tests/config-guards.test.ts` 新增用例。
7. 文档与登记面：`docs/model-fallback-usage.md` §4/§7；`docs/CHANGELOG.md` v2.116；`docs/architecture/host-write-inventory.md` W7–W10；`.rddf/rollback/model-fallback.json` 重锚 + `.rddf/rollback/registry.json` 两条目退 `proving`；ADR D15 / D12② / `ADR-role-session-identity` D2 写入口表补登。

## 验收标准

| AC | 判据 | 证据载体 | 规格映射 |
|---|---|---|---|
| AC1 | **保存零副作用**：`/handoff-save` 写 manual 材料（JSON 真源 + `.md` 简报）且不切模型 / 不建会话 / 不动租约 / 不写墓碑 / 不动收尾态；预检不过（无租约 / 在途 marker / 墓碑 / `role.json` 损坏）⇒ 拒且零写 | `tests/handoff-core.test.ts` · `tests/model-fallback-plugin.test.ts` | §2.7 M1 |
| AC2 | **接管成立与可重入**：分区继承角色（+ `handoff_from` / `handoff_depth`）+ 租约改指 + 墓碑 + 回填 `to_session` + 删收尾态；重复接管 ⇒ `already-resumed`；终态未写完可重跑补齐；无关旧会话不被误墓碑 | 同上 | §2.7 M2 |
| AC3 | **接管预检零写**：材料缺失 / 非 manual / 已交接他人 / `work_root` 不符 / 目标带 `role_class` 或其它角色 / 租约归属不符 / 墓碑存在 ⇒ 拒且零写 | 同上 | §2.7 M3 |
| AC4 | **手动优先**：pending manual ⇒ 自动路径让位（`stage=manual-pending`，不冻结 / 不注入 / 释放已有收尾态）；自动侧与 `saveManualHandoff` 共用 `.role.lock`（复检 + 取 marker + 写骨架同锁）；`backfillToSession` 与 `commitHandoffOwnership` 锁内复检（`create` 期间 TTL 过期覆盖 / `--discard` 竞态 ⇒ 让位补偿或拒提交） | 同上 | §2.7 M4 |
| AC5 | **权限与 fail-closed**：`handoff_save` / `handoff_resume` = `ask`；材料路径仅 handoff 目录内 `.json`/`.md`（拒 symlink）；`semantic_only` / `.md` 路径零写；`pair.json` / `role.json` / claims 损坏 fail-closed | `tests/model-fallback-plugin.test.ts` · `tests/config-guards.test.ts` | §2.7 M5 |
| AC6 | **登记面**：ADR D15 / D12②（+ `ADR-role-session-identity` D2 写入口表）+ 规格 §4.3 / §4.5 + usage doc / host-write-inventory / CHANGELOG 同步；回滚清单重锚 + 两条目退 `proving`；**归档前**须隔离副本演练 PASS 并回填 `last_drill` + 转回 `active` | 文档 + `.rddf/rollback/*` + `bun scripts/rollback-drill.ts .rddf/rollback/model-fallback.json` | §2.7 M6 |

**回归口径**（非本功能判据）

- `bun test tests/` 全绿。
- `bash scripts/check-upstream-anchors.sh` 全绿。

## Out of Scope

1. **不改自动交接的既有语义**（free 档触发 / 两阶段 / 墓碑 / 上限 / 收尾态四终态）：手动入口只让位与复用。
2. **不改 `handoff.enabled` 语义**（手动入口不读它 —— 显式调用即用户授权）。
3. **不改 ADR `Status`**（`ADR-model-fallback-handoff-tier` 仍 `Proposed`，待用户签批 `Accepted`）。
4. **不做跨机材料传输**（跨机粘贴只经 `semantic_only` / `.md` 只读路径，不接管身份）。
5. **不改 `prompts/`**（无需刷新其它回滚清单锚点）。
