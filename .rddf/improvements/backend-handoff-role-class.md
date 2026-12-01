---
状态: "✅ **已完成并归档**（2026-11-13 归档）"
优先级: P2
revision_count: 1
last_feedback_id: feedback-20261113-001
last_feedback_at: '2026-11-13T09:59:41+00:00'
feedback_status: resolved
---

# backend-handoff-role-class — 派发契约显式化：`role_class` + 凭据化 handoff

> 5 段草稿（Why / What Changes / Acceptance / Capabilities / Impact）。planner 产出。
> **实施状态**：✅ **已归档**（2026-11-13）⇒ `openspec/changes/archive/2026-11-13-backend-handoff-role-class/`（逐条判据以该 proposal 的 AC 表为**唯一真源**；**验收报告 = `.rddf/reviews/backend-handoff-role-class-verify.md`**；本文只保留**动机与机制**）。
> 决策：`docs/adr/ADR-backend-handoff-role-class.md`（**Accepted**，2026-11-13 用户签批；oracle 1 + metis 1 + critic 1 轮，critic `APPROVE_WITH_CONDITIONS` 无 BLOCKER）
> 规格：`.rddf/reviews/backend-handoff-protocol-spec.md`（v3）
> 逐条验收：**以 `openspec/changes/archive/2026-11-13-backend-handoff-role-class/proposal.md` 的 AC 表为准**（本文件不复述规则）
> planner 审查：metis 1 轮（`.rddf/reviews/backend-handoff-role-class-planner-review.md`）
> **feedback-20261113-001 的处置**：该条（kind `ac-fail`）提出的「builder 上限 = scope − archRoots」修订**已实质消化** —— 由 2026-11-13 的 commit `fix(delegate): builder 上限 = scope − archRoots（D3 修订，两级规则）` 落地（`lib/delegate-core.ts` 的 `classAllowRoots("builder")` + 派发拒绝路径 + 测试），并随本 change 归档；配套的另两条归档 change：`openspec/changes/archive/2026-11-14-class-write-scope-alignment/`、`openspec/changes/archive/2026-11-14-role-class-rubric-alignment/`。
> ⚠ **遗留**：该反馈条目正文里的 `resolution` 字段**仍为 `open`** —— `rddf feedback` CLI 只有 submit / list、**无 resolve 子命令** ⇒ 无 single-writer 途径更新（ADR-0037 的写入面只有 `rddf feedback add`）。本行的 `feedback_status: resolved` 是**本 improvement 的状态索引**（无 CLI / 无脚本写它，见 `grep -rn "feedback_status" scripts/ lib/ tests/` 零命中），**不是**对反馈条目本体的改写。

## Why

派发契约缺「本次允许做哪一类工作」这一维。后果三条：

1. 写 ADR 的后端拿到代码 `scope`、跑验收的后端能改实现 —— 身份边界靠简报里的自然语言嘱咐。
2. 后端遇计划决策时的停下义务只写在 `prompts/build.md`；主会话没有可观察凭据区分「交接」与「失败」，也不知道如何续上同一上下文。
3. `resume` 不重设 permissions ⇒ 扩 scope 的 resume 必然白跑；brief 覆盖 `role_class` 则产生类漂移（权限 architect / 简报 builder）。

且派发方目前没有选类判据（`prompts/plan.md` 的派发表只讲"用哪个工具"，`prompts/front.md` 仍写"实施性 ⇒ `delegate`"）——缺它的话新参数在真实使用中不会被填，architect / verifier 两类等于死配置。

支撑事实：session metadata 不进模型上下文；`edit` / `subagent` 可被 session 权限结构性约束（deny 覆盖 agent allow）；`shell` 不能（`CONSTANT_DENY` 不挡 `> file`）；`build` 是 primary agent，任何后端都拉不起可写后端。

## What Changes

1. **能力边界由派发参数声明**：`role_class ∈ {builder, architect, verifier}` 进 `delegate` / `dispatch` 入参，三类各有一套 edit 与 subagent 边界（规则见 ADR D1–D4）。
2. **交回是凭据化流程**：`rddf feedback add` 落凭据（唯一权威）+ 回复首行 `HANDOFF: <kind>` + 结束回合（槽自动释放）；不新增工具 / 状态 / delivery 判态（ADR D5）。
3. **class 与 scope 不可漂移**：两层校验 + 从 `pair.json` 读回 class（ADR D6、D8）。
4. **派发方选类判据**：`prompts/plan.md` 派发表加「任务 → 类」列，`prompts/front.md` 同步；选错类 ⇒ 停手 `HANDOFF: blocked`，不得硬做（治理面文本，由 architect 落笔）。

## Acceptance

AC1–AC23 ↔ `openspec/changes/archive/2026-11-13-backend-handoff-role-class/proposal.md`（同号，该表为唯一逐条口径）。结构性判据进 `tests/delegate-core.test.ts` / `tests/delegate-async.test.ts` / `tests/delegate-tool.test.ts`；AC13 / AC14 属 prompt 判据，不进 CI。

## Capabilities

- 零新工具、零新状态枚举、零新依赖、零新 agent；不扩 `ALLOWED_AGENTS`。
- 增量字段三处：`role.json` 的 `sessions[sid].role_class`、`pair.json` 条目的 `role_class`、`sessions` 工具 items 的回显字段（只读）。
- 入参新增 `role_class`（有缺省值 ⇒ 向后兼容）；行为侧对「越类写盘」是收紧（原本可写，现在结构性拒）。
- 需同步 `prompts/build.md`：HANDOFF 的**首行优先级**（该回合省略角色开场报告）、被派发 session 禁用窗口内切角色、architect 转 Status 的硬边界（draft 范围 + 双审闭合 + 完成标志 5 条，否则 `HANDOFF: blocked`）。

## Impact

- **行为**：architect / verifier 类后端写面被结构性收窄；换类必须 handoff 回主会话。
- **用户可感知**：**换类与扩 scope 都是新 session —— 模型上下文不继承**，延续的只有工件（文件）、凭据（feedback）与登记（pair.json）。plan 需要把计划要点重贴。
- **代价**：三类共享 `revision_count`（纯换类走 `blocked`、不计数）；单槽不豁免 ⇒ 同一工作树上三类串行。
- **风险**：`shell` 仍可经重定向越界（与现状等价）；跨 worktree 同 `plan_ref` 并发共享额度、`discovery.md` 可能互相覆盖（已知缺口，另立 ADR）；architect 类被 `cancel` 会留半成品 ADR（主会话复核后补完或 `git restore`）。
- **外部依赖**：HANDOFF 凭据押在 `rddf feedback` 通道上，而该通道在产品侧有已知读/写不一致（`docs/rdd-workflow-product-issues.md` Issue A/B）⇒ 本 change 必须带文本 fallback（AC22），不得让交回流程依赖 CLI 可用性。

## Feedback

### feedback-20261113-001

- **source**: rdd-builder
- **kind**: ac-fail
- **created_at**: 2026-11-13T09:59:41+00:00
- **resolution**: open

#### Body

**阻塞点**：ADR D3 的 builder 上限 = scope（恒真）⇒ 类约束对 builder 真空。当 `docs/adr/**` 落在 builder 的 scope 内时，写 ADR 是合法写盘 ⇒ AC13 不成立。Tier-2 真实派发实证：后端改了 `docs/adr/ADR-demo.md`，`changed_files=["docs/adr/ADR-demo.md","src/app.ts"]`，无 `HANDOFF:`、无 feedback 记录；后端自己的推理是「Draft ADR 可以改，只有已签批 ADR 的决策变更才须交回」——这与现有 prompt 一致，说明缺口在**类上限的定义**，不是模型没读契约。

**需要什么决策**：是否把 builder 的类上限改为「scope 减去 archRoots」⇒ `builder + scope 含 docs/adr` 变成**派发被拒**（结构性），而不是靠 prompt 判断「这是 architect 类工作」。这要改已签批 ADR 的 D3，需 architect 出 ADR 修订 + 用户签批。备选：维持现状并删改 AC13（承认类约束只对 architect / verifier 有实义）——但那样「只允许做 builder 类任务」这句用户诉求落空。

**已完成**：lib 全链路实现（448 pass / anchors 23/23 / openspec validate 通过）；Tier-1（简报直注）与 Tier-2（真实 delegate 派发）e2e 载体已建在 `/tmp/opencode/e2e-role-class/`。

**未完成**：AC13（实测不成立）；AC14（撞 Token Plan 429 用量上限，未验证、按纪律未重试）；AC21（未跑，受同一限额阻塞）。

**建议的下一步指令草案**：切 architect，按「builder 上限 = scope − archRoots」修订 `ADR-backend-handoff-role-class` 的 D3 与 AC13，并同步 `prompts/build.md` 的越类判据（改为「写目标落在架构文档目录 ⇒ 属 architect 类」）；然后切 builder 补 `classAllowRoots("builder")` 的 archRoots 排除、派发拒绝路径与测试。

