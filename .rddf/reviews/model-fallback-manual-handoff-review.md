# 审稿记录：ADR D15 手动交接入口（2026-12-20）

范围：`docs/adr/ADR-model-fallback-handoff-tier.md`（D15 / D12② / V13–V17）、`docs/adr/ADR-role-session-identity.md`（D2 写入口表）、`.rddf/reviews/model-fallback-handoff-spec.md`（§2.7 / §4.3 / §4.5）、`lib/handoff.ts`、`lib/role-identity.ts`、`plugins/model-fallback.ts`、`commands/handoff-{save,resume}.md`、`opencode.jsonc.opencode-go`、相关 tests、登记面（`host-write-inventory` / 回滚清单 / registry / CHANGELOG）、`openspec/changes/archive/2026-12-20-model-fallback-manual-handoff/`。

执行身份：本会话 `general` 角色（`resolveRole` 落 `default`）。按治理面 / ADR 行口径走 oracle → critic。

意图：`ADR-model-fallback-handoff-tier` 选项表 **J** 的落地 —— 补 `/handoff-save`（旧会话当前模型可用时保存离线材料，零副作用）与 `/handoff-resume`（用户新开会话里接管：角色分区 + 租约改判 + 墓碑 + 释放收尾态）；手动优先于自动；复用既有 `commitHandoffOwnership` / 墓碑 / 写入口，不复刻第二套。

## 1. oracle 第 1 轮（治理面）—— `治理面判定: BLOCK`

6 条 MUST：① `handoff_resume` 的 `path` 可读任意文件（缺白名单）；② 两工具无 `ask` 权限门；③ `saveManualHandoff` 与自动提交段竞态；④ 保存/接管预检未对齐（无租约也能存）与缺撤销出口；⑤ `pair.json` / `role.json` 损坏未 fail-closed；⑥ 登记面（`host-write-inventory` W7–W10 + 回滚清单重锚 + registry 退 `proving`）。

处置：① `path` 白名单限 `<stateRoot>/.rddf/state/handoff/` 内 `.json`/`.md`；② `opencode.jsonc.opencode-go` 的 `agent.build.permission` 增两工具 `ask` + 守卫测试；③ `saveManualHandoff` 在 `.role.lock` 内预检、`commitHandoffOwnership` 锁内复检 `rejectManualPending`；④ 预检对齐（旧会话须持该角色 active 租约 / 在途 marker 拒存等）+ `discardManualHandoff`（`--discard`）；⑤ `isBuildMainSession` 含 `pair.json` 可读 fail-closed、`resolveRole` 告警拒、`isRoleFileCorrupt` / claims 损坏拒；⑥ `host-write-inventory` W7–W10、回滚清单重锚（`delete[]` 增两个 command 文件、`last_drill` 撤、registry 两条目退 `proving`）。

## 2. critic 第 1 轮（`review_profile: build, arch`）—— `APPROVE_WITH_CONDITIONS` / 0 BLOCKER / `mergeable: yes` / `scope_exceeded: false`

| 级别 | 项 | 处置 |
|---|---|---|
| BLOCKER | 无 | — |
| SHOULD_FIX 1 | `resumeHandoff` 预检-提交窗口的 `--discard` 竞态 | **已修**：`commitHandoffOwnership` 增 `requireManualPending` 锁内复检（+ 测试） |
| SHOULD_FIX 2 | `resolveMaterialFile` 白名单可被 symlink 绕过 | **已修**：`lstatSync` 拒 symlink + `realpathSync` 目录比对（+ 测试） |
| SHOULD_FIX 3 | ADR 未同步手动入口 / D12② 未补新终态 | **已修**：后续批补 D15、D12②、V13–V17、规格 §2.7 / §4.3 / §4.5 |
| NIT 1 | `runHandoff` 早退不释放收尾态缺说明 | 已补注释（后在 oracle 第 2 轮修复中改为一致地释放） |
| NIT 2 | `session.model` 缺失 ⇒ `handoff_model=""` | 已修：记 `"unknown"`（+ 测试） |
| NIT 3 | `saveManualHandoff` 覆盖 auto 材料无提示 | 已修：`notice` 字段（+ 测试） |
| NIT 4 | usage doc 未说明非 build agent 仅 `semantic_only` 可达 | 已补 |

## 3. oracle 第 2 轮（复审，治理面）—— `治理面判定: BLOCK`

6 条 MUST 逐条核验：① ② ④ ⑤ ⑥ **已闭合**；③ **未闭合**（残余窗口）：自动侧 `runHandoff` 的「复检 → `acquireHandoffMarker` → 写骨架 → `backfillToSession`」都在 `.role.lock` 外 ⇒ 跨进程 / marker TTL 过期时 `/handoff-save` 写入手动材料会被自动骨架（origin:auto）覆盖或被回填 `to_session` 掩盖「pending manual」。
增量（第 1–5 项）通过；2 条文案 NIT（`--semantic-only` 跨机粘贴、`--discard` 跳过三件套）+ 1 笔误。

处置：自动侧「复检 pending manual + 取 marker + 写骨架」收进**同一 `.role.lock` 同步段**；`backfillToSession` 锁内先复检 pending manual（命中 ⇒ 补偿 + `aborted` `manual-pending`）；`commitHandoffOwnership` 锁内补 `isRoleFileCorrupt`（stage `role-file`，纵深防御）；补测试 2 例（TTL 过期回填竞态 / role.json 损坏提交拒）；NIT 文案已改。

## 4. critic 第 2 轮（增量复审，继承第 1 轮）—— `APPROVE_WITH_CONDITIONS` / 0 BLOCKER / `mergeable: yes` / `scope_exceeded: false`

上一轮 2 条 SHOULD_FIX 已闭合；本轮 0 BLOCKER。

| 级别 | 项 | 处置 |
|---|---|---|
| SHOULD_FIX 1 | 自动路径让位（prelock 锁内命中）漏删收尾态标记，与 D12② / §4.3 字面不符 | **已修**：两处 `manual-pending` 分支补 `removeFreePhase`（+ 断言） |
| NIT 1 | `step("material")` / `step("backfill")` 落在 try 外（`onStep` 抛错不补偿） | **已修**：回到补偿面（+ 测试） |
| NIT 2 | `withLock` 抛错（marker 未取得）仍无条件补偿 ⇒ 白写 `attempts` | **已修**：按 `markerAcquired` 分支 |
| NIT 3 | `ADR-role-session-identity` D2 调用方应写 `commitHandoffOwnership` | **已修** |
| NIT 4 | usage doc 路径白名单未提拒符号链接 | **已修** |
| NIT 5 | proposal AC4 判据未覆盖 M4 的另两处复检 | **已修**（AC4 同步） |

## 5. 验证

- 聚焦（6 文件）349 pass / 0 fail；含 `record-discipline` 的 7 文件 351 pass / 0 fail；`bash scripts/check-upstream-anchors.sh` 31/31 OK；`openspec validate model-fallback-manual-handoff` valid；`git diff --check` 干净。
- 全仓 `bun test tests/` 在提交门放行时绿；提交后高负载（loadavg ≈ 19）复跑出现 2 例环境 flake（`AC10④` / 活体 commit-gate doctor），单独重跑均绿。
- 回滚演练 `bun scripts/rollback-drill.ts .rddf/rollback/model-fallback.json` ⇒ PASS（基线 `9fcba29`）；`last_drill` 回填、两条目转回 `active`。
- 提交：`9fcba29`（实现 + 审稿修复）、`b3902a2`（演练回填）、`b8844b4`（验收 + 归档）。
- 本地验收报告：`.rddf/reviews/model-fallback-manual-handoff-verify.md`（PASS，1/3 轮）。

## 6. 遗留清扫

- 范围内无可疑残留（TODO / 注释代码 / 临时日志 / skip 测试 / 未替换 mock：无）。
- 登记 backlog（本次不做）：`lib/delegate-core.ts` 的 `writeSessionRolePartitionLocked` JSDoc 仍表述为「handoff 专用 D7」，未提 D15 与新写入口表登记；改它会使回滚清单 `find` 锚点失效、须同批重跑 drill 并回填（另案处理）。
- `/tmp/opencode/external-commit-observability.main-tree-backup-2026-12-20`（另一会话主树未跟踪副本，经用户裁决移出）不属本批范围。
