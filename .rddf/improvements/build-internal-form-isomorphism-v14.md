---
状态: "待立项"
优先级: P2
revision_count: 0
---

# improvement: build-internal-form-isomorphism-v14 — 第二 build 内部形态接入 front 前的 V14 同构前置（AC-9b 另案承接）

> 5 段草稿（Why / What Changes / Acceptance / Capabilities / Impact）。planner 产出（2026-12-28，按 D12 §8.4 裁定 #3 登记 backlog；来源：`docs/adr/ADR-build-side-orchestration.md` D12 §8.4 2026-12-28 裁定 #3 / proposal AC-9b）。
> 真源：`docs/adr/ADR-build-side-orchestration.md` D8（V14 触发时点注记）/ Verification V14（条件不变式，保持 `[ ]`）；`openspec/changes/build-side-orchestration-adr/proposal.md` AC-9b（另案承接，移出本 change 切换阻塞）。
> **性质**：backlog 候选登记，**非已立项 change**；在「第二 build 内部形态接入 front」触发前不阻塞当前 work；触发时须以本项立项并闭合 V14。
> 关联 change：尚未立项（`backlog: build-internal-form-isomorphism-v14`）。
> **metis 审查**：1 轮（2026-12-28）已处置 —— 见文末「metis 结论」。

## Why

`ADR-build-side-orchestration` D8 与 V14 要求 build 内部形态无关（`build↔build` 与角色 subagent 两种形态对 front 的 D2/D3 面产生同构结果）。2026-12-28 用户确认的 oracle 裁定 #3 将 V14 定性为**条件不变式**（不是线性前置）：本 change 范围只含一种 build 内部形态 ⇒ AC-9 / V14 不阻塞当前切换，但任一新内部形态接入 front 前必须闭合 V14。当前仓内无第二形态入口与同构 contract test ⇒ 需登记为具名另案承接（AC-9b / V14 保持 `[ ]`）。

**「第二形态」判定口径（消歧，防误触发）**：
- **形态** = build 的**整体编排形态**（`build↔build` 派发 vs 角色 subagent 编排）；**局部/渐进引入**（仅一个阶段改用 subagent、其余仍 `build↔build`）**同样算触发**（半触发即触发）。
- **不算触发（显式排除）**：既有 `lib/delegate-core.ts::ROLE_CLASS_SUBAGENTS` 权限白名单 / `classSubagentRules`（工程 session 可拉起只读 role subagent 的既有权限面）—— 不因它存在就认为「第二形态已接入」。
- **「接入 front」的可查观察点**：`plugins/delegate.ts` 注册面变化、`prompts/front.md` 工具表变化、或 front 可见出参形状变化（任一命中即视为接入）。

## What Changes

- 在任何引入第二 build 内部形态（整体或局部）的 change 中，按当时的 `docs/front-user-interface-contract.md` 版本，对两形态各自经**现有公开入口**跑一遍 D2 + D3 两面（Phase A 四工具 + 若涉及 `delegate` 则含其 D2 信封/`delivery_evidence`）的同构对照；**复用 `tests/helpers/dual-protocol-harness.ts::present`**（只读协议键），不新建夹具框架、不要求两形态并存、不加形态开关/双注册。
- 以 `ADR-build-side-orchestration` D9「场景验收层级规则」为分层判据：禁止未接线纯函数 / 手写 `adapterSide` / mock 自比；**两侧实现须互异**（不同形态标识/入口路径），并补**负向 mutant**（故意让第二形态在 D2 或 D3 一面返回不同 ⇒ 同构测试必红）。
- **反向锚点（本轮已预置）**：slug `build-internal-form-isomorphism-v14` 已预置在四处：`docs/adr/ADR-build-side-orchestration.md` D8 注记与 V14 注记（architect 写）、`.rddf/reviews/front-switch-readiness.md` §8.3 V14 行（architect 写）、`openspec/changes/build-side-orchestration-adr/proposal.md` AC-9b（planner 写）；用文本片段锚、不写行号。立项/触发时核验指针仍在（proposal 归档后路径变 `openspec/changes/archive/…/proposal.md`，须随之更新指针路径）。
- **触发检查（不新增 gate/脚本）**：每次新 change 立项（planner 起草 proposal 时）与验证（builder/verifier 核对）时检查上述观察点是否命中；命中则先立项/同 change 内闭合本项。
- **未触发期间（负向）**：本项不改任何生产代码、不改 ADR/守卫、不进任何 gate；若已合入第二形态而未闭合 V14 ⇒ **fail-closed：不得宣称已接入 front**。
- 并发/大数据量：不适用。

## Acceptance

- [ ] AC1（触发判定）引入第二 build 内部形态（整体或局部）并命中「接入 front」观察点（`plugins/delegate.ts` 注册面 / `prompts/front.md` 工具表 / front 可见出参形状）时，须先（或同一 change 内）立项并闭合本项；显式排除 `lib/delegate-core.ts::ROLE_CLASS_SUBAGENTS` / `classSubagentRules`；同 change 内落地时以**同一 change 的 AC 闭合**消歧，不要求前序 change。未触发时本项 AC 保持 `[ ]`、不进任何 gate（不判 N/A）。
- [ ] AC2（非空洞同构测试）两形态各自经现有公开入口（复用 `tests/helpers/dual-protocol-harness.ts::present`）对 D2/D3 两面 `toEqual` 同构；两侧实现互异（不同形态标识/入口路径）；按 D9 场景验收层级规则分层（禁未接线纯函数 / 手写 `adapterSide` / mock 自比）；**负向 mutant 必红**；若第二形态入口不过 `present`（无协议层可测）⇒ 显式 fail-closed 记为「未证」。
- [ ] AC3（落点与证据）四处 slug 文本片段指针仍在且归档路径有效（`docs/adr/ADR-build-side-orchestration.md` D8 注记与 V14 注记、`.rddf/reviews/front-switch-readiness.md` §8.3 V14 行、`openspec/changes/build-side-orchestration-adr/proposal.md` AC-9b；2026-12-28 已预置，不写行号）；证据链按 V24 口径「实现文件:函数 → commit → 命令 + 退出码 → 正/负向用例」；同构基线绑定当次 `docs/front-user-interface-contract.md` 版本。
- [ ] AC4（未触发负向 / 已合入未闭合）未触发期间无生产代码/守卫/gate 改动；已合入第二形态而未闭合 ⇒ 不得宣称已接入 front（fail-closed）。

## Capabilities

- 条件不变式（V14）的可执行承接：提供具名立项、触发判定刻度与前置门槛；防止在未验证同构前把第二形态接入 front；防止把既有权限白名单误判为「第二形态已接入」。

## Impact

- 无当前生产代码改动；为未来形态扩展提供前置门槛；不改变 D12 readiness 当前状态（仍未达标）。

## metis 结论（2026-12-28，1 轮；已处置）

- 采纳 P0①：补「形态」定义 + 显式排除 `ROLE_CLASS_SUBAGENTS` + 「接入 front」观察点。
- 采纳 P0②：补反向锚点（四处 slug 指针：ADR D8/V14、readiness §8.3 V14、proposal AC-9b；已在本轮预置；文本片段不写行号；归档路径提示）。
- 采纳 P0③：AC2 改可核验（复用 `present`、互异实现、负向 mutant、未触发 `[ ]` 不进 gate）；AC3 指定上述四处落点 + V24 证据链。
- 采纳 P0④：锁定 D2/D3 两面 + 「不要求共存、不加开关」。
- 采纳 P1⑤⑥⑦：同 change 闭合同口径、fail-closed、contract 版本绑定、并发不适用。
- 采纳 NIT⑧：标题改 `# improvement: <slug> — …`、`状态` 短枚举（详情在正文）。
