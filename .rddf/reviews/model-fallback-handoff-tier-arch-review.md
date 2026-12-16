# 审稿记录：真实额度耗尽链路修复（2026-12-16，review_profile: build）

范围：`lib/model-fallback-core.ts` / `plugins/model-fallback.ts` / `model-fallback.json` /
`tests/model-fallback-core.test.ts` / `tests/model-fallback-plugin.test.ts` / `docs/model-fallback-usage.md`。

起因：真实事件 `2026-12-16T04:15:12Z`，`minimax-cn/DeepSeek-Flash` 返回
`provider.rate-limit/429: 当前已达到 Token Plan 用量上限…` ⇒ 修复前 `classifyError` 判
`rate-limited`（按 ADR D2 **跳过** free 段，直接切付费备份）；且 `handoff.enabled=false`
使「免费收尾 + 交接」链路整体休眠。

## 1. oracle（审查域: 治理面）第 1 轮 —— `治理面判定: BLOCK`

| # | finding | 处置 |
|---|---|---|
| B1 | 用户手动 `/model` 切回付费模型后 `free-phase/<sid>.json` 未清理 ⇒ `experimental.idle` 兜底可能误交接、写墓碑并 `interrupt` 健康会话 | **已修**：`plugins/model-fallback.ts::performHandoff` 入口按 `session.model` 校验必须仍命中该 agent 的 `free` 候选，否则 `removeFreePhase` + 清理 `freeTierSessions` / `handoffInstructed` 并 abort（不建会话、不写墓碑、不中断）。`handoff_dispatch` 与 `experimental.idle` 两入口均汇入该函数，无绕过路径 |
| B2 | `resolveRole` 落 `default → general` 的真实主会话（本机无 `.rddf/state/role.json`）被切到 free 段，但 `computeFeasibility` 把 `source === "default"` 当「角色读不到」⇒ 预检必败、卡在免费档不交接 | **已修**：改为 `resolved.warning ? null : resolved.role`（与 `plugins/role-gate.ts` 同口径）；D10 / D12 ④ 的租约硬门保留（必须持本会话 `active` 的 `general` 租约） |
| M1 | `用量上限` 裸子串会误匹配瞬时限流 / 中文上下文超限文案 | **已修**：收紧为带套餐/账户语义（`token plan|套餐|账户|账号` … `用量上限`）单分支，并补负例（`每分钟用量上限，请升级套餐` ⇒ `rate-limited`；`单次请求用量上限，请升级到长上下文模型` ⇒ `client-error`） |
| M2 | 交接付费目标可能落在同额度池 / 死模型 | **不改**（明示延期）：缺额度元数据，需 live probe 与架构取舍 |
| M3 | `notify: "log"` 被收尾指令的 synthetic 注入绕过 | **不改**（明示延期）：ADR D4 既定行为，属独立改动 |
| M4 | 收尾期 commit 面未冻结（`commit-gate` 只接墓碑读点，不接 `freePhase`） | **不改**（既有登记，见 change design.md §4「已知残留」） |

## 2. oracle 第 2 轮（复审，只验 B1 / B2 闭合）—— `治理面判定: PASS-WITH-NOTES`

- B1 闭合：入口校验位于 `computeFeasibility` / `runHandoff` 之前，失败方向 fail-safe（字段不可得 ⇒
  不交接 + 释放冻结，不会反向误杀健康会话）；回归测试
  `tests/model-fallback-plugin.test.ts`「收尾态下手动 /model 切回付费 ⇒ idle 不交接、不写墓碑、删除标记」有判别力。
- B2 闭合：与 `role-gate` 身份 + 租约口径一致，不放大权限；回归测试
  「真实 429 + 中文用量上限 + 无分区 default→general 主会话（持 general 租约）⇒ 落 free 且冻结」覆盖分类器 →
  预检 → 冻结全链路；`no-role` / 无租约的负面对照保留。
- M1 闭合：正则两分支有界、无回溯风险，负例已同步。
- 保留备注（非阻断）：① `r.session.model` 的宿主字段形态待一次实跑确认；② 纯读 / 从未触发
  `role-gate` 懒占租约的 `default→general` 会话仍按 D12 ④ 不交接（既有硬约束）；③ M2–M4 维持延期。

## 3. critic（review_profile: build）—— `APPROVE_WITH_CONDITIONS` / `mergeable: yes` / `scope_exceeded: false`

0 BLOCKER。判定依据：free 段校验是 ADR D12 终态 ④「会话离开 free 段 ⇒ 删除收尾态标记」的补实现，
不是新决策；角色预检放宽与写门同口径（同一 `resolveRole` 调用）且租约硬门保留；分类器判定顺序
（`CONTEXT_LIMIT_PATTERN` → `SUBSCRIPTION_PATTERN` → `RATE_LIMIT_PATTERN`）安全。

| # | SHOULD_FIX / NIT | 处置 |
|---|---|---|
| S1 | `docs/model-fallback-usage.md` 仍写「缺省关闭 / 交付即未启用」，与 `handoff.enabled: true` 不一致 | **已修**：节标题、样例 JSON、`enabled` 行改为「配置缺省关闭，本仓已启用」 |
| S2 | `default → general` 口径翻转缺书面裁定来源（ADR D7 / `proposal.md` AC3 与实现现在相反） | **已登记**：`openspec/changes/archive/2026-12-15-model-fallback-handoff-tier/design.md` §3 #1 追加 2026-12-16 实现口径翻转段（含依据、租约硬门、待 architect 落一行书面裁定）。ADR 决策正文**未改**（不属 builder 决策面） |
| S3 | 注释声明「要求带套餐/账户语义」与正则第二分支不一致 | **已修**：删除第二分支（`用量上限…升级/套餐/积分`），只保留带套餐/账户语义的单分支，并补判别力负例 |
| S4 | 「字段不可得」与「用户切走」共用一条日志 ⇒ 承重假设失效时链路静默全灭且看不出来 | **已修**：日志与 abort reason 分两支（`session.model` 缺失 vs 已不在 free 段） |
| N1 | 两分支字符类不一致 | **已修**（随 S3 合并为单分支，字符类排除 `。；;\n`） |
| N2 | 16 字符窗口跨 `，` 可误命中 | **不改**（窗口现在只落在「套餐/账户语义 → 用量上限」之间，无跨标点误判面） |
| N3 | `docs/CHANGELOG.md` 记一条 | **本次不做**：该文件属**治理面作用域**（`~/.config/opencode/docs/CHANGELOG.md`），单独改动须另走 oracle→critic；本批交付态描述已同步在 `docs/model-fallback-usage.md` |

## 4. 验证

- `bun test tests/`：1813 pass / 1 skip / 0 fail。
- `bash scripts/check-upstream-anchors.sh`：OK（31/31）。
- 目标 5 文件单测：全绿。

## 5. 遗留（backlog，不在本批范围）

| 项 | 为什么不在本批 |
|---|---|
| `r.session.model` 宿主字段的一次真机探针确认 | 需真实触发额度耗尽，消耗额度 |
| ADR D7 / `proposal.md` AC3 的书面裁定（按「解析出的角色」而非「来源」分支） | 决策正文归 architect |
| 付费目标的额度亲和性、`notify: "log"` 的 synthetic 注入、`pruneSessions` 内存淘汰 | 本批明确延期（见 §1 M2–M4） |
| `docs/CHANGELOG.md` 条目 | 治理面，须另走审查链 |

## 6. 遗留清扫（本批范围内）

- 本次改动文件内 TODO / 注释掉的代码 / 临时调试日志 / 被 skip 的测试 / 未替换的 mock：**无**。
- 测试替身新增 `session.model` 跟踪与 model tag（`-q1` / `-m1`）：属隔离需要，非临时代码。
- 未纳入本批的工作区既有改动：4 个 `.rddf/improvements/*.md` + 未跟踪
  `.rddf/reviews/improvement-pool-review-2026-12-16.md`（与本批无因果关系，不提交、不还原）。
