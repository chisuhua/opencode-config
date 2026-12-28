# D12 §8.4 五条裁定真源修订 — 审稿记录（2026-12-28）

> 对象：用户 2026-12-28 确认 oracle 对 `.rddf/reviews/front-switch-readiness.md` §8.4 的 5 条裁定后，architect + planner 落的**纯文档真源修订批**。
> 基线：`5cfcf83`；提交：`bb4cebc`（ADR×2 + readiness）、`38bbb71`（proposal + V14 backlog）、`29c139a`（AC-9a 口径对齐，critic SHOULD_FIX）；签批提交另附（本记录随签批提交入库）。
> 修订范围：`docs/adr/ADR-build-side-orchestration.md`、`docs/adr/ADR-front-user-interface-boundary.md`、`.rddf/reviews/front-switch-readiness.md`、`openspec/changes/build-side-orchestration-adr/proposal.md`、`.rddf/improvements/build-internal-form-isomorphism-v14.md`。
> **边界**：不请求 D12 readiness 达标签批；不翻任何未达标 checkbox（ADR 仅 V13/V17 `[x]`；proposal 仅 AC-4 `[x]`）；不改 `prompts/front.md` / `lib/**` / `tests/**` / `.rddf/rollback/**` / `openspec/changes/archive/**`。

## 1. metis（backlog improvement 草稿，1 轮）

- 对象：`.rddf/improvements/build-internal-form-isomorphism-v14.md`（V14/AC-9b 另案 backlog）。
- 结论：P0 4 条 + P1 3 条 + NIT 1 条；**全部处置**（见该文件「metis 结论」段）：
  - 补「第二形态」定义（整体编排形态；局部渐进亦算触发）并显式排除 `ROLE_CLASS_SUBAGENTS`/`classSubagentRules`；
  - 补「接入 front」可查观察点（`plugins/delegate.ts` 注册面 / `prompts/front.md` 工具表 / front 可见出参形状）；
  - AC2 可核验（复用 `dual-protocol-harness::present`、两侧实现互异、负向 mutant 必红、未触发 `[ ]` 不进 gate）；
  - 补四处 slug 反向锚点（ADR D8 注记、ADR V14 注记、readiness §8.3 V14 行、proposal AC-9b；文本片段不写行号）；
  - 同 change 内闭合口径、未闭合 fail-closed、contract 版本绑定、并发不适用、`- [ ]` 载体。

## 2. oracle 窄复审（会话 `ses_d45330666ffeO2hMA0QZFgaIWJ`）

- 首轮：**REJECT**（3 高影响 + 1 中等）：
  1. readiness `:278` 残留「待 planner 修 proposal:49」（且 `:49` 现为 AC-8）；AC-9 行/§8.4 C 仍指 `proposal.md:48`（现为 AC-7）；§8.5 planner 移交把本轮已完成项仍列为待办；多处行号引用因插行漂移（`ADR:110-116`/`:121`/`:152`/`:276`）。
  2. proposal AC-10 的 `ADR:121,276` 错指；AC-6a 未写 `controlShapeOrUnknown` 改动的锚点重切+V8 drill 约束。
  3. backlog 的 AC1–AC4 缺 `- [ ]` 载体；反向锚点落点集合与「已预置/未来时」多处不一致；`状态` 长括注。
- 处置（已落）：清全部 stale/错指（改节名锚）；AC-10 引用改 `ADR` D10 落点口径、V15；AC-6a 与 ADR D9 补锚点重切+drill 约束；backlog AC 改 `- [ ]`、锚点统一四处并注明已预置、`状态` 简写「待立项」。
- 窄回复核：**判定: APPROVE**（逐项核闭合、grep 级残留 0 命中、checkbox/禁区零变、引入错指无）。

## 3. critic 第 4 轮（用户已批准；会话 `ses_d4510b65bffehZQEPIpZdExWRU`）

- `review_profile: arch, plan`；基线 `5cfcf83`；只审本轮 diff。
- 结论：**APPROVE_WITH_CONDITIONS**（`mergeable: yes`，`scope_exceeded: false`），**0 BLOCKER**。
- **SHOULD_FIX（2 条，均已闭合）**：
  1. [plan] `proposal.md` AC-9a：把「六类 V07 场景在真实 build adapter 公开入口闭环」改为「按 D9 场景验收层级规则在各自适用面（真实公开入口 / 协议消费口）闭环（类型①能力差异仅在协议消费口验证，不得在 build 公开入口冒充产出）」—— 已落 `29c139a`。
  2. [arch] `ADR` D10 `ADR-front-pipeline-orchestration` 行：「机制：后续具名 change（待立项…）」改为「机制：已具名 proposal `openspec/changes/front-pipeline-orchestration/`（机制未实施、registry `exempt/not-implemented`）」—— 已落本签批提交。
- **NITS（2 条，已登记/就近处理）**：
  1. [arch] ADR 元数据 2026-12-28 修订行偏长（接近版本史形态）—— 记录，后续轮次只留指针（→ readiness §8.4）。
  2. [plan] readiness §8.1「HEAD 已推进至 `5cfcf83`」滞后 —— 已更新为含本轮修订提交并注「签批提交将使 HEAD 再前移」。
- 验证建议（已执行）：`git log --format='%H %P %s' -1 11bbefe` 证实 `11bbefe` 为 merge（父 `7045f53` / `10e5180`）；`git diff --stat 7045f53..11bbefe` 证实 merge 带入 `tests/dual-protocol-contract.test.ts` + helpers + improvement；`5cfcf83` archive 带入归档 proposal/design/tasks（AC5 原文未改）。

## 4. 校验与状态

- `bun test tests/config-guards.test.ts` → 185 pass / 0 fail（AC10④ 在宿主机高负载下偶发 per-call 12s 超时假红，单跑/重跑通过；commit-gate 活体测试同属已知瞬时假红）。
- `bash scripts/check-upstream-anchors.sh` → OK（31/31）；`git diff --check` 干净。
- 评审预算：本批 critic 第 4 轮 = 1 轮（无 BLOCKER，不触发复审）；oracle 窄复审已 APPROVE；metis 已审。
- **用户签批**：✅ 2026-12-28 用户确认签批（性质 = **分面两阶段口径 + `f1efb58` 顺序追认 + 未达标台账确认**；**不是** D12 readiness 达标签批，D12 readiness 仍未满足切换门槛、继续保持未收口）。
