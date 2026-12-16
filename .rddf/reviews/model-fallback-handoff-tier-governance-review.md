# 审稿记录：ADR D7 书面裁定 + 归档 change 回填 + 治理面 CHANGELOG（2026-12-16）

范围：`docs/adr/ADR-model-fallback-handoff-tier.md`、`openspec/changes/archive/2026-12-15-model-fallback-handoff-tier/{proposal.md,design.md}`、`docs/CHANGELOG.md`（4 文件，纯文档，不改实现代码）。

执行身份：handoff `ses_d824c993fffelvghWFdHxP1Hih` 的 `governance_tasks` 逐项执行（本会话 session 分区角色 `general`；按 handoff 授权执行 architect 归属的收口项，审查链按治理面 / ADR 行口径走 oracle → critic）。

## 0. 意图

- 任务 1：commit `58a0864` 实现已改为「交接资格按 `resolveRole` 解析出的角色分支（`default→general` 可继承，仍须持本会话 `active` `general` 租约）」，但 ADR D7 / `proposal.md` AC3 仍写「旧角色读不到 ⇒ 不交接」。落书面裁定并同步措辞与登记。
- 任务 2：`model-fallback.json` 的 `handoff.enabled` 已由 `false` 转 `true`，补 `docs/CHANGELOG.md` v2.113 条目（含副作用面）。
- 任务 3：裁决两个延期项 —— M2 付费目标额度亲和性（`backlog: handoff-paid-target-quota-affinity`，另立 change 交 planner 立项）；M3 `notify: "log"` 与 D5 收尾指令注入（裁定收窄语义、不改行为）。

## 1. oracle 第 1 次（ADR 行，`审查域: 其他审查`）—— `判定: APPROVE`

- 按 `role` 不按 `source` 分支不构成放权：`general` 本就是写集 `**` + governance 上界，`default→general` 与显式 `general` 同权；租约硬门与 D7 三门控禁则未被削弱。
- M2 延期成立（`pickPaidCandidate` 无额度元数据，沿 `free-tier-stickiness-bound` 范式登记 backlog 交 planner）。
- M3「非绕过」成立（`notify: "synthetic"` 仅门控切档通知；D5 收尾指令由 `handoffInstructed` 独立去重发送）。
- 非阻断后续建议（本批未改，见 §4）：① `.rddf/reviews/model-fallback-handoff-spec.md:55` B6 旧措辞；② `docs/model-fallback-usage.md:247` `notify` 表限定语。

## 2. oracle 第 2 次（`审查域: 治理面`，CHANGELOG）—— `治理面判定: PASS-WITH-NOTES`

- v2.113 条目事实与 `58a0864` / ADR 真源一致，无阻断性 overclaim；未混入逐轮过程日志。
- 处置：
  - 建议 1（ADR/AC3 须与 CHANGELOG 同批提交）：**采纳** —— 四文件同批提交，排除工作区无关改动。
  - 建议 2（治理面审稿记录落盘，避免悬空指针）：**采纳** —— 本文件落 `.rddf/reviews/model-fallback-handoff-tier-governance-review.md`。
  - 建议 3（交接时序与冻结豁免面）：**采纳** —— CHANGELOG 改为「预检全过（含存在可用付费目标）⇒ 冻结并注入收尾指令；收尾后经 `handoff_dispatch` / `experimental.idle` 兜底新建会话、写 handoff 与墓碑、`interrupt` 旧会话（未确认走补偿）」并补「`shell` / `patch` / Code Mode 仍可绕开，非强隔离」。
  - 建议 4（「每分钟用量上限」负例前置条件）：**采纳** —— 改为「不带前置套餐/账户语义的「每分钟用量上限」等瞬时限流仍 `rate-limited`」。

## 3. critic（`review_profile: arch`）—— `APPROVE_WITH_CONDITIONS` / 0 BLOCKER / `mergeable: yes` / `scope_exceeded: true`

逐条处置（仅 BLOCKER 触发返工与复审；本批 0 BLOCKER ⇒ 不复审）：

| 级别 | 项 | 处置 |
|---|---|---|
| BLOCKER | 无 | — |
| SHOULD_FIX 1 | `proposal.md` AC3 判据列仍为「同上」（`tests/role-policy.test.ts`）与 AC3 子句错配——`default→general` / `no-role` 实际覆盖在 `tests/model-fallback-plugin.test.ts`，新分区继承在 `tests/handoff-core.test.ts` | **已修**：判据列改为 `tests/handoff-core.test.ts` + `tests/model-fallback-plugin.test.ts` |
| SHOULD_FIX 2 | M3 裁定「`notify` 只管切档通知」与 `docs/model-fallback-usage.md:247` 表冲突，且缺被否掉的备选 | **已修**：ADR 裁定改为明写「**收窄** `notify` 在交接路径上的语义：usage 表 `"log"` 行不适用于 D5 收尾指令注入」，并补被否掉的备选「抑制注入 ⇒ 模型收不到 `handoff_dispatch` 指令 ⇒ 交接退化为纯 idle 骨架兜底 / 静默失效」 |
| SHOULD_FIX 3 | `.rddf/reviews/model-fallback-handoff-spec.md:55` B6 仍写「旧角色读不到」 | **记 backlog（`scope_exceeded=true`，不在本批 4 文件范围）**：见 §4 |
| NIT 1 | D7「`warning` 括注」与「与 role-gate 同口径」表述不精确（`no-session-id` / role-gate 不按 `warning` 分支） | **已修**：括注补 `no-session-id` 不可达；改为「与 role-gate 按 `role` 判权保持同一角色口径，差异仅在 `warning=no-session-id`（fail-closed，插件内不可达）」 |
| NIT 2 | 风险章「`experimental.idle` / 首条 assistant 可观测性未实测」与 `handoff-probe.md` 已实测不一致（既有缺陷） | **不本批改（范围外 / 既有缺陷）**：见 §4 backlog |
| NIT 3 | `proposal.md:35` 点 12「`enabled` 缺省 false ⇒ 交付即未启用」与当前 `enabled: true` 历史陈述差异 | **不改**（归档件历史陈述；CHANGELOG v2.113 已记启用） |

## 4. 后续 / backlog（本批不做）

1. `.rddf/reviews/model-fallback-handoff-spec.md:55` B6 措辞同步为「解析带 `warning` / `no-role` ⇒ 不交接」。
2. `docs/model-fallback-usage.md:247` `notify` 表补限定语「`handoff.enabled=true` 且预检全过时仍会注入一条 synthetic 收尾指令」。
3. ADR 风险章对 `experimental.idle` / 首条 assistant 可观测性的「未实测」表述与 `handoff-probe.md` 对齐（既有缺陷）。
4. `backlog: handoff-paid-target-quota-affinity`（M2）由 planner 适时另立 change 立项。
5. `r.session.model` 宿主字段形态真机探针确认（既有后续任务，见 handoff `tasks`）。

## 5. 验证

- `bun test tests/config-guards.test.ts`：170 pass / 0 fail。
- `bash scripts/check-upstream-anchors.sh`：OK（31/31）。
- 提交门：`bun test tests/` 全绿后提交（4 文档文件 + 本审稿记录同批）。

## 6. 遗留清扫（本批范围内）

- 改动文件内 TODO / 注释掉的代码 / 临时调试日志 / 被 skip 的测试 / 未替换的 mock：**无**。
- 工作区既有无关改动（4 个 `.rddf/improvements/*.md` + 未跟踪 `.rddf/reviews/improvement-pool-review-2026-12-16.md`）：**未纳入、未还原**。
