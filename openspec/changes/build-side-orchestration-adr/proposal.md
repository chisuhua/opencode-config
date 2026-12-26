# build-side-orchestration-adr

**ac_sharing**: full
**source_improvement**: build-side-orchestration-adr
**siblings**: []

## Why

`ADR-front-user-interface-boundary`（Accepted）把 front 定位为用户界面层，并在过渡期声明中要求：在「build 侧编排 ADR 签批 **且** build adapter 功能对等 **且** 双协议 contract test 通过」之前，front 行为仍完全按既有 Accepted ADR。
`docs/adr/ADR-build-side-orchestration.md`（Status: **Proposed**；oracle 第 1 轮 REJECT → 修订 → 复审 → 窄范围闭合 APPROVE；critic arch 档 APPROVE_WITH_CONDITIONS 0 BLOCKER；待用户签批）已承接 D5 最小承接项与 D6 影响矩阵，但**机制尚未实现**：无 build adapter、无功能对等落地、无双协议 contract test、front 尚未切换。本 change 承接 improvement 的 B1/B2/C1 另案工作。

## What Changes

**In Scope**:

- **B1 build adapter 功能对等**：覆盖旧 front 可见行为 —— `pipeline_check` 判定呈现；停机证据门 / 停机与槽位释放 / 切换四步 + **D5 八项最小安全不变量**（含停机确认窗口内进程内准入守卫）；槽位 / owner-kind；**唯一原子准入点**（过渡期复用既有 `pair`/`.role.lock` 单写者面，adapter 经单写者 API 参与，不直接写登记面、不并列第二套锁）；同步 `delegate` = submit+wait 与 `dispatch` = submit 映射；outcome/state/reason 旧→新枚举映射（含 `interrupted` 按控制意图分支 / `vanished` / cancel / forced cancel）；**task generation 绑定 + terminal latch**；交付证据呈现（`unverified` 措辞义务 + A/U 归因 + `host_observed` 正/负向写权）。
- **B2 双协议 contract test**：以 `docs/front-user-interface-contract.md`（schema_version=3）与既有 `tests/front-contract.test.ts`、`tests/front-boundary-guard.test.ts`（V01/V07）为基线 + build adapter 特定用例（task generation/terminal latch；same-`interrupted` 三夹具；新 adapter×旧 `dispatch` 争同树、两 adapter 争同树；活跃写入者未排空回滚；证据不足且 force 不可用；省略 `as_of` 通过而缺 `schema_version` fail-closed；`host_observed` 写权负向；跨 adapter worktree 互斥与陈旧回收；D2/D3 既有契约全覆盖；非 build mock 与 build adapter 同构）。
- **C1 strangler 迁移顺序与回滚**：签批 → build adapter 功能对等 → 双协议 contract test → front 切换 → 按 D6 影响矩阵逐份修订/取代旧 ADR；回滚 = 先停止新提交并排空/确认活跃写入者 → 回退 build adapter 修改面 → 恢复旧 front 协议呈现（可演练留档）。
- **front 切换批**：front 侧资产与治理面同步（`prompts/front.md` §八、`opencode.jsonc` 能力投影与守卫、`tests/config-guards.test.ts`、`docs/front-delegate-architecture.md`、`lib/delegate-core.ts` ALLOWED_AGENTS 等）由 architect 写并 oracle→critic 留档；front 只按 D2/D3 协议字段分支。

**Out of Scope**:

- 不重开既有 ADR 决策（`ADR-front-user-interface-boundary` / `ADR-build-side-orchestration` 已定；后者待用户签批）；不改 `pair.json` / `ledger.jsonl` / `.role.lock` 写面；不引入通用工作流引擎 / DAG 调度器 / 持久 run 状态机；不做任意 backend 并行聚合；不实现 build adapter + mock 之外的其它 adapter；不改 `grants` / `auto_switch_window` / commit 验证门；不做不可逆动作授权；不把 build 内部概念泄漏进 front 契约。
- **签批前置**：`ADR-build-side-orchestration` 尚未 Accepted；**签批前不得进入 front 切换/旧 ADR 消费面修订**（adapter/contract test 可先做，但切换门槛须三者同时满足）。

## Capabilities

- build 侧自持编排语义/策略 + **位于 build 侧的 build adapter**，将内部编排映射到 front 的 D2 用户级结果信封 / D3 通用任务控制协议两协议面。
- **MUST**：过渡期唯一原子准入点 = 既有 `pair`/`.role.lock` 单写者（adapter 经单写者 API 参与）；`interrupted` 按控制意图分支；per-call `force` 保留且「墓碑≠已停机」；切换门槛三者同时满足；回滚前先排空活跃写入者；task generation/terminal latch。
- **MUST NOT**：不在切换前移除/绕过旧 front 路径（过渡期旧 ADR 仍行为真源）；不并列第二套锁；不迁移登记/审计写面；不把未实现能力写成已具备。

## Impact

- **行为**：build adapter 功能对等且 contract test 通过后，front 可按 D2/D3 接入 build；切换前旧路径继续有效。
- **代价/风险**：新增 build adapter 与双协议 contract test；迁移期双轨一致性窗口；功能对等判据不足会导致假绿；切换批涉及治理面（`prompts/front.md`、`opencode.jsonc`、`tests/config-guards.test.ts`）需 architect 写 + oracle→critic 审稿；回滚若未排空活跃写入者会重新打开双写者窗口。
- **前置**：`docs/adr/ADR-build-side-orchestration.md` 待用户签批（Proposed）；实现批须按 D10 影响矩阵逐条落机制 change。

## Acceptance

- [ ] AC-1（B1 功能对等）build adapter 覆盖旧 front 可见行为：`pipeline_check` 判定呈现、停机证据门/停机与槽位释放/切换四步、槽位/owner-kind、唯一原子准入点、同步 `delegate`=submit+wait 与 `dispatch`=submit 映射、旧→新枚举映射（含 `interrupted` 分支/`vanished`/cancel/forced cancel）、task generation/terminal latch、交付证据呈现（`unverified` 措辞义务 + A/U 归因 + `host_observed` 信任链）
- [ ] AC-2（B1 D5 八项最小安全不变量）停机判据 = 终态落定（非 `interrupt` 返回值）；证据不足整单拒绝（不墓碑、不放槽）；`claim_gen` 锁内重验；`cancel_pending` 防 reconcile 后门；多实例严格模式；`NotFound` 特例；per-call `force` 保留且「墓碑≠已停机」；进程内准入守卫（`dispatch`/`dispatch(resume)`/同步 `delegate` 均拒；`finally` 清理；复检落 `stop_raced`）
- [ ] AC-3（B1 唯一原子准入点）过渡期复用 `pair`/`.role.lock` 单写者（adapter 经单写者 API 参与、不直接写登记面）；旧 `delegate`/`dispatch` 与所有 adapter 共用同一张槽位表/同一原子准入点；不并列第二套锁
- [x] AC-4（B2 contract test 基线）以 `docs/front-user-interface-contract.md`（schema_version=3）与 `tests/front-contract.test.ts`、`tests/front-boundary-guard.test.ts` 为基线覆盖 D2/D3 + front V07 双后端同构；不另写与规格漂移的第二份清单
- [ ] AC-5（B2 build 特定 contract test）same-`interrupted` 三夹具（suspend⇒`suspended`/`terminal=false`；cancel⇒终态 failed；来源不明⇒`unknown`）；task generation/terminal latch（A 终态→同 session 跑 B→查 A 仍 `terminal`）；新 adapter×旧 `dispatch` 争同树；两 adapter 争同树；活跃写入者未排空回滚；证据不足且 force 不可用；省略 `as_of` 通过而缺 `schema_version` fail-closed；`host_observed` 写权负向；跨 adapter worktree 互斥与陈旧回收
- [ ] AC-6（C1 strangler 顺序）签批 → 功能对等 → contract test → front 切换 → D6 旧 ADR 逐份修订/取代；切换门槛三项同时满足；切换前旧 ADR 仍行为真源
- [ ] AC-7（C1 回滚可演练）先停止新提交并排空/确认活跃写入者 → 回退 build adapter 修改面 → 恢复旧 front 协议呈现；活跃写入者未排空时不得回滚
- [ ] AC-8（front 切换批）治理面同步（`prompts/front.md` §八、`opencode.jsonc` 能力投影与守卫、`tests/config-guards.test.ts` 等）经 architect 写 + oracle→critic 留档；front 仅按 D2/D3 协议字段分支（不按 backend 名/kind/旧 reason 特判）
- [ ] AC-9（同构）非 build mock 与 build adapter 跑同一 front 得同构结果；build 内部形态无关（build↔build vs 角色 subagent 同构 D2/D3 结果）
- [ ] AC-10（registry 同批）新机制落地同批补 `.rddf/rollback/registry.json`（`exempt→proving/active` + 新建清单 + drill PASS 回填 `last_drill`）；旧 ADR 消费面按 D10 影响矩阵留机制落点
- **AC-4 证据**（2026-12-26 回填）：基线文档 = `docs/front-user-interface-contract.md`（当前 `schema_version = 3`；`1`/`2` ⇒ `unknown_schema_version` fail-closed）；基线测试**自带双协议覆盖** —— `tests/front-contract.test.ts` 的 `describe("envelope (D2)")` + `describe("generic task control protocol (D3)")` + D3 纯函数段，`tests/front-boundary-guard.test.ts` = front V01/V07 双后端 behavior test；校验器断言 `expect(SCHEMA_VERSION).toBe(3)`（`tests/front-contract.test.ts:109`）；命令 `bun test tests/front-contract.test.ts tests/front-boundary-guard.test.ts` ⇒ **52 pass / 0 fail（exit 0）**；清单真源唯一（契约文档 + 上述两个既有测试文件）⇒ **未另写第二份清单**。
- **V26 / V27 → AC 映射**（2026-12-26 回填；V 判据真源 = `docs/adr/ADR-build-side-orchestration.md` 的 Verification 段）：**V26**（D13.1：`cancel` 对 `suspended` 真终止 + 墓碑无出边写面守卫 + 终态幂等）⇒ **AC-1**（停机与槽位释放 / 旧→新枚举映射）、**AC-2**（证据不足整单拒绝 / `claim_gen` 锁内重验 / per-call `force` 保留）、**AC-5**（证据不足且 force 不可用）；**V27**（D13.2：D2 信封 `schema_version=3` + `delivery_evidence` + 行为判据）⇒ **AC-1**（交付证据呈现：`unverified` 措辞义务 + A/U 归因 + `host_observed` 信任链）、**AC-4**（基线升 v3 + `1`/`2` fail-closed）、**AC-5**（缺 `schema_version` fail-closed）。⚠ 本映射只标归属，**不代表** AC-1/AC-2/AC-5 已达标（readiness 未达标 ⇒ 保持未勾）。
