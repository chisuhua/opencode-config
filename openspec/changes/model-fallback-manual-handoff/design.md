# Design — model-fallback-manual-handoff

> 决策真源：`docs/adr/ADR-model-fallback-handoff-tier.md` **D15**（手动交接入口）与 D7 / D8 / D11 / D12②。
> 规格判据：`.rddf/reviews/model-fallback-handoff-spec.md` §2.7 / §4.3 / §4.5。本文件只记实现落点与取舍，不复述判据。

## 落点

| 面 | 文件 | 内容 |
|---|---|---|
| 交接核心 | `lib/handoff.ts` | `saveManualHandoff`（锁内预检 → 写材料 + `.md`）、`resumeHandoff`（预检 → `commitHandoffOwnership` → `finalizeResume`）、`discardManualHandoff`、`commitHandoffOwnership`（从 `runHandoff` 提取共用）、`runHandoff` 入口让位 |
| 身份读取 | `lib/role-identity.ts` | `readSessionPartition` 增可选 `handoffFrom` / `handoffDepth`（单一分区读取面，不另写一份 reader） |
| 插件接线 | `plugins/model-fallback.ts` | `handoff_save` / `handoff_resume` 工具；`isBuildMainSession`（`pair.json` 可读 fail-closed）；`onEnteredFreeTier` / `performHandoff` 让位 + 释放收尾态 |
| 命令 | `commands/handoff-save.md` · `commands/handoff-resume.md` | 两个 slash 命令的模型调用说明 |
| 配置 | `opencode.jsonc.opencode-go` | build permission：两工具 = `ask` |
| 登记 | `.rddf/rollback/model-fallback.json` · `registry.json` · `docs/architecture/host-write-inventory.md` · `docs/model-fallback-usage.md` · `docs/CHANGELOG.md` | 清单重锚（`delete[]` 增两个 command 文件 + 3 条 edit）、两条目退 `proving`、文档同步 |

## 关键取舍

- **手动优先**：旧会话存在 pending manual 材料（`origin==="manual"` ∧ `to_session==null`）⇒ 自动路径让位（`aborted` stage `manual-pending`，零写；插件侧不冻结 / 不注入收尾指令；已冻结 ⇒ 删收尾态标记，归 D12②）。`commitHandoffOwnership` 锁内复检同一条件，覆盖 `create` / 确认窗口内才保存的竞态。
- **提交段共用**：`resumeHandoff` 复用 `commitHandoffOwnership`（写序 ①`role.json` 分区 → ②`role-claims.json` 改指，锁内纯同步），不再写第二套；终态写序 = 墓碑 → 回填 `to_session` → 删收尾态（可重入）。
- **可重入判据**：`ownsRole && (material.to_session === toSession || part.handoffFrom === fromSession)` —— 不得只看「租约指向本会话」（可能早已接管过另一个旧会话）。
- **竞态收口**：`commitHandoffOwnership.requireManualPending` 锁内复检材料仍是 pending manual（预检后被 `--discard` ⇒ `stage=material` 拒提交，不留半成品）。
- **读取白名单**：`handoff_resume` 的 `path` 仅允许 `<stateRoot>/.rddf/state/handoff/` 内的 `.json`/`.md`，`lstatSync` 拒 symlink + `realpathSync` 目录比对；`semantic_only` / `.md` 零写。
- **深度**：手动路径不受 `handoff_depth ≤ 2` 约束（深度照实记录；「一个旧会话只交接一次」由墓碑保证）。
- **`origin` 缺省**：存量无 `origin` 材料按 `auto`（不被手动路径接管）。

## 审稿链

- oracle（治理面）1 轮：`治理面判定: BLOCK`，6 条 MUST 当轮处置（任意路径读 / 缺 `ask` 门 / 保存-提交竞态 / 预检对齐与撤销 / `pair.json`·`role.json` fail-closed / 登记面）。
- critic 1 轮：`APPROVE_WITH_CONDITIONS` / 0 BLOCKER / `mergeable: yes`；SHOULD_FIX 处置见 `docs/CHANGELOG.md` v2.116。
