# build-side-orchestration-adr

**ac_sharing**: full
**source_improvement**: build-side-orchestration-adr
**siblings**: []

## Why

`ADR-front-user-interface-boundary`（Accepted）把 front 定位为用户界面层，并在过渡期声明中要求：在「build 侧编排 ADR 签批 **且** build adapter 功能对等 **且** 双协议 contract test 通过」之前，front 行为仍完全按既有 Accepted ADR。按 `ADR-build-side-orchestration` D9/D12 的 **2026-12-28「分面两阶段」修订**（用户确认 oracle 5 条裁定）：**Phase A** = 异步 4 工具（`dispatch`/`sessions`/`suspend`/`cancel`）D3 分面现行（B2 授权 + `f1efb58` 顺序追认）；**Phase B** = 同步 `delegate` 切 D2 信封并保留原全 front 目标字面与最终 readiness 门槛。
`docs/adr/ADR-build-side-orchestration.md`（Status: **Accepted**，2026-12-24 用户签批；2026-12-28 分面口径修订）已承接 D5 最小承接项与 D6 影响矩阵，但**机制尚未完全实现**：无完整 build adapter 公开入口、无完整功能对等落地、双协议 contract test 仅部分证据、front 仅 Phase A 分面切换。本 change 承接 improvement 的 B1/B2/C1 另案工作。

## What Changes

**In Scope**:

- **B1 build adapter 功能对等**（**分面两阶段**：Phase A 异步 D3 分面 / Phase B 同步 `delegate` 切 D2；原全 front 目标字面保留为 Phase B 判据）：覆盖旧 front 可见行为 —— **内部管线/join/门禁判定结果的用户级协议投影（不含 `pipeline_check` 标识）**（`pipeline_check` 子项裁定 **N/A**：机制 `not-implemented`、无旧 front 可见行为，机制归既有另案 `front-pipeline-orchestration`）；停机证据门 / 停机与槽位释放 / 切换四步 + **D5 八项最小安全不变量**（含停机确认窗口内进程内准入守卫）；槽位 / owner-kind；**唯一原子准入点**（过渡期复用既有 `pair`/`.role.lock` 单写者面，adapter 经单写者 API 参与，不直接写登记面、不并列第二套锁）；同步 `delegate` = submit+wait 与 `dispatch` = submit 映射；outcome/state/reason 旧→新枚举映射（含 `interrupted` 按控制意图分支 / `vanished` / cancel / forced cancel）；**task generation 绑定 + terminal latch**；交付证据呈现（`unverified` 措辞义务 + A/U 归因 + `host_observed` 正/负向写权）。
- **B2 双协议 contract test**：以 `docs/front-user-interface-contract.md`（schema_version=3）与既有 `tests/front-contract.test.ts`、`tests/front-boundary-guard.test.ts`（V01/V07）为基线 + build adapter 特定用例（task generation/terminal latch；same-`interrupted` 三夹具；新 adapter×旧 `dispatch` 争同树、两 adapter 争同树；活跃写入者未排空回滚；证据不足且 force 不可用；省略 `as_of` 通过而缺 `schema_version` fail-closed；`host_observed` 写权负向；跨 adapter worktree 互斥与陈旧回收；D2/D3 既有契约全覆盖；非 build mock 与 build adapter 同构）。**同构证据按 ADR D9「场景验收层级规则」分层**（禁止未接线纯函数 / 手写 `adapterSide` / mock 自比计入两侧 `toEqual`）；AC-9 拆 **AC-9a**（mock 同构 + D9:114 场景，保留切换门槛内）/ **AC-9b**（V14 条件不变式另案承接，移出本 change 切换阻塞）。
- **C1 strangler 迁移顺序与回滚**：**分面两阶段** —— Phase A（异步 4 工具 D3 分面，`f1efb58` 于 2026-12-28 被追认为既成事实、不回滚；**追认 ≠ AC-6 达标**）现行；**Phase B 仍严格按顺序**：签批 → build adapter 功能对等 → 双协议 contract test → front 切换 → 按 D6 影响矩阵逐份修订/取代旧 ADR；回滚 = 先停止新提交并排空/确认活跃写入者 → 回退 build adapter 修改面 → 恢复旧 front 协议呈现（可演练留档；**AC-7 修复前禁止拿现有回滚清单执行纠偏回滚**）。
- **front 切换批（Phase B）**：front 侧资产与治理面同步（`prompts/front.md` §八、`opencode.jsonc` 能力投影与守卫、`tests/config-guards.test.ts`、`docs/front-delegate-architecture.md`、`lib/delegate-core.ts` ALLOWED_AGENTS 等）由 architect 写并 oracle→critic 留档；front 只按 D2/D3 协议字段分支。

**Out of Scope**:

- 不重开既有 ADR 决策（`ADR-front-user-interface-boundary` / `ADR-build-side-orchestration` 已定；后者 Accepted 2026-12-24）；不改 `pair.json` / `ledger.jsonl` / `.role.lock` 写面；不引入通用工作流引擎 / DAG 调度器 / 持久 run 状态机；不做任意 backend 并行聚合；不实现 build adapter + mock 之外的其它 adapter；不改 `grants` / `auto_switch_window` / commit 验证门；不做不可逆动作授权；不把 build 内部概念泄漏进 front 契约。**不实现 `pipeline_check` 工具**（归既有 change `front-pipeline-orchestration`；五工具闭集与 D2 禁暴露 `pipeline_check` 见 ADR D9/D10）。
- **签批前置**：`ADR-build-side-orchestration` 已 Accepted（2026-12-24 用户签批；2026-12-28 分面口径修订）；**Phase B 切换前**仍须「adapter 功能对等 + 双协议 contract test + D12 前置 + D13.2 宿主证据提供方前提」同时满足；**本轮（分面口径与未达标台账确认）不签 D12 readiness 达标**。

## Capabilities

- build 侧自持编排语义/策略 + **位于 build 侧的 build adapter**，将内部编排映射到 front 的 D2 用户级结果信封 / D3 通用任务控制协议两协议面。
- **MUST**：过渡期唯一原子准入点 = 既有 `pair`/`.role.lock` 单写者（adapter 经单写者 API 参与）；`interrupted` 按控制意图分支；per-call `force` 保留且「墓碑≠已停机」；切换门槛三者同时满足；回滚前先排空活跃写入者；task generation/terminal latch；**分面两阶段**（Phase A 异步 D3 分面 / Phase B 同步 + 最终 readiness；原全 front 字面保留为 Phase B 判据）；**不把 Phase A 追认当作 AC-6 达标**；**切换回滚与存量退役分离**（V25 绑定 AC-7 修复后的 Task 5 切换回滚清单；G1/G2 7 条 `proving` 为另案退役债，按 `ADR-rollback-manifest-enforcement` M10 处理）。
- **MUST NOT**：不在切换前移除/绕过旧 front 路径（过渡期旧 ADR 仍行为真源）；不并列第二套锁；不迁移登记/审计写面；不把未实现能力写成已具备。

## Impact

- **行为**：build adapter 功能对等且 contract test 通过后，front 可按 D2/D3 接入 build；切换前旧路径继续有效。
- **代价/风险**：新增 build adapter 与双协议 contract test；迁移期双轨一致性窗口；功能对等判据不足会导致假绿；切换批涉及治理面（`prompts/front.md`、`opencode.jsonc`、`tests/config-guards.test.ts`）需 architect 写 + oracle→critic 审稿；回滚若未排空活跃写入者会重新打开双写者窗口。
- **前置**：`docs/adr/ADR-build-side-orchestration.md` 已 Accepted（2026-12-24 签批；2026-12-28 分面口径修订）；实现批须按 D10 影响矩阵逐条落机制 change；**D12 readiness 仍不满足切换门槛**（本轮只确认未达标台账 + 口径修订，不签 readiness 达标）。

## Acceptance

- [x] AC-1a（B1 · Phase A 异步 D3 分面）异步面 build adapter 覆盖：`dispatch`/`sessions`/`suspend`/`cancel` 的 D3 协议形状（submit accepted/rejected 语义、状态/控制枚举映射、终态幂等、post-submit 未知）；用户级输入编译（`compileUserSubmit`；注入内部字段不采信）；`interrupted`/`vanished`/cancel/forced cancel 目标态分支；task generation/terminal latch；交付证据呈现（`unverified` 措辞义务 + A/U 归因）；内部管线/join/门禁判定结果映射到 D3 状态 / D2 信封（**不含 `pipeline_check` 标识**；`pipeline_check` 子项 **N/A** —— 机制 `not-implemented`、无旧 front 可见行为，归另案 `front-pipeline-orchestration`）。**Phase A 依据已补齐（2026-12-28 `fd93420`；readiness §8.2 AC-1a 建议勾）⇒ 勾选**
- [ ] AC-1b（B1 · Phase B 同步 `delegate` 切 D2 信封）同步面 build adapter 覆盖：`delegate`=submit+wait 的 D2 信封复合结果（`{result:"accepted", task_handle, envelope}`）+ 等待落定判据；交付证据通道（`schema_version=3` + `delivery_evidence`）；取消分支 D2 映射符合 D6（cancel/tombstone ⇒ `failed/unknown`、`no_work_evidence` 正确）；`unverified` 询问/决策字段闭环；`host_observed` → `verified` 信任链（宿主证据提供方）；旧→新枚举映射全覆盖（含 `interrupted` 分支）。**原全 front 目标字面保留为 Phase B 判据；本轮保持 `[ ]`**
- [x] AC-2（B1 D5 八项最小安全不变量）停机判据 = 终态落定（非 `interrupt` 返回值）；证据不足整单拒绝（不墓碑、不放槽）；`claim_gen` 锁内重验；`cancel_pending` 防 reconcile 后门；多实例严格模式；`NotFound` 特例；per-call `force` 保留且「墓碑≠已停机」；进程内准入守卫（`dispatch`/`dispatch(resume)`/同步 `delegate` 均拒；`finally` 清理；复检落 `stop_raced`）
- [x] AC-3（B1 唯一原子准入点）过渡期复用 `pair`/`.role.lock` 单写者（adapter 经单写者 API 参与、不直接写登记面）；旧 `delegate`/`dispatch` 与所有 adapter 共用同一张槽位表/同一原子准入点；不并列第二套锁
- [x] AC-4（B2 contract test 基线）以 `docs/front-user-interface-contract.md`（schema_version=3）与 `tests/front-contract.test.ts`、`tests/front-boundary-guard.test.ts` 为基线覆盖 D2/D3 + front V07 双后端同构；不另写与规格漂移的第二份清单
- [ ] AC-5（B2 build 特定 contract test）same-`interrupted` 三夹具（suspend⇒`suspended`/`terminal=false`；cancel⇒终态 failed；来源不明⇒`unknown`）；task generation/terminal latch（A 终态→同 session 跑 B→查 A 仍 `terminal`）；新 adapter×旧 `dispatch` 争同树；两 adapter 争同树；活跃写入者未排空回滚；证据不足且 force 不可用；省略 `as_of` 通过而缺 `schema_version` fail-closed；`host_observed` 写权负向；跨 adapter worktree 互斥与陈旧回收
- [x] AC-6a（C1 · Phase A 顺序追认后的证据补齐）用户 B2 授权与 2026-12-28 顺序追认留档，且：异步面用户级输入编译/D3 映射已证（AC-1a）+ 真实入口停机守卫与互斥测试补齐（AC-2 三入口真实入口用例、AC-3 真实工具入口 + 真 git worktree、V20 `controlShapeOrUnknown` 键集与注入判别、V26 并发/force 负向）；改 `controlShapeOrUnknown` 须同批重切 `build-side-orchestration.json` 受影响 `find` 锚点并按 V8 drill 回填（见 readiness §8.5 3a）。**追认 ≠ 达标；依赖已补齐（2026-12-28 `fd93420`；readiness §8.2 AC-6a 建议勾）⇒ 勾选**
- [ ] AC-6b（C1 · Phase B 严格顺序）签批 → 功能对等 → contract test → front 切换 → D6 旧 ADR 逐份修订/取代；切换门槛三项同时满足 + D12 前置 + 宿主证据提供方前提；切换前旧 ADR 仍行为真源；顺序不可逆。**保持 `[ ]`**
- [ ] AC-7（C1 回滚可演练）先停止新提交并排空/确认活跃写入者 → 回退 build adapter 修改面 → 恢复旧 front 协议呈现；活跃写入者未排空时不得回滚
- [ ] AC-8（front 切换批）治理面同步（`prompts/front.md` §八、`opencode.jsonc` 能力投影与守卫、`tests/config-guards.test.ts` 等）经 architect 写 + oracle→critic 留档；front 仅按 D2/D3 协议字段分支（不按 backend 名/kind/旧 reason 特判）
- [ ] AC-9a（同构 · 保留切换门槛内）非 build mock 与 build adapter 跑同一 front 得同构结果（按 ADR D9「场景验收层级规则」分层：禁止未接线纯函数 / 手写 `adapterSide` / mock 自比计入两侧 `toEqual`）；D9:114 六类 V07 场景按 D9 场景验收层级规则在**各自适用面**（真实公开入口 / 协议消费口）闭环（类型①能力差异仅在协议消费口验证，不得在 build 公开入口冒充产出）。**仍 `[ ]`**
- [ ] AC-9b（同构 · V14 条件不变式；另案承接，移出本 change 切换阻塞）build 内部形态无关（build↔build vs 角色 subagent 同构 D2/D3 结果，V14）：任一第二内部形态接入 front 前必过本判据；由具名另案承接（backlog 条目：`.rddf/improvements/build-internal-form-isomorphism-v14.md`）；**V14 保持 `[ ]`**
- [x] AC-10（registry 同批；按 2026-12-28 裁定解耦后）**前半**：**本 change 新落地机制**（不含存量 G1 `delegate-slot-kernel` / G2 `delegate-knowledge-delivery`）落地同批补 `.rddf/rollback/registry.json`（`exempt→proving/active` + 新建清单 + drill PASS 回填 `last_drill`）；**后半**：旧 ADR 消费面按 D10 影响矩阵留机制落点（四列具名落点即满足「留机制落点」，不等于机制已落盘/完整承接——`ADR` D10 落点口径、V15）。**G1/G2 7 条 `proving` 属存量退役债（另案按 `ADR-rollback-manifest-enforcement` M10 处理），不属本 AC 前半主语**；按新文本已核（2026-12-28；readiness §8.2 AC-10 建议勾）⇒ 勾选
- **AC-4 证据**（2026-12-26 回填）：基线文档 = `docs/front-user-interface-contract.md`（当前 `schema_version = 3`；`1`/`2` ⇒ `unknown_schema_version` fail-closed）；基线测试**自带双协议覆盖** —— `tests/front-contract.test.ts` 的 `describe("envelope (D2)")` + `describe("generic task control protocol (D3)")` + D3 纯函数段，`tests/front-boundary-guard.test.ts` = front V01/V07 双后端 behavior test；校验器断言 `expect(SCHEMA_VERSION).toBe(3)`（`tests/front-contract.test.ts:109`）；命令 `bun test tests/front-contract.test.ts tests/front-boundary-guard.test.ts` ⇒ **52 pass / 0 fail（exit 0）**；清单真源唯一（契约文档 + 上述两个既有测试文件）⇒ **未另写第二份清单**。
- **V26 / V27 → AC 映射**（2026-12-26 回填；V 判据真源 = `docs/adr/ADR-build-side-orchestration.md` 的 Verification 段）：**V26**（D13.1：`cancel` 对 `suspended` 真终止 + 墓碑无出边写面守卫 + 终态幂等）⇒ **AC-1a / AC-1b**（停机与槽位释放 / 旧→新枚举映射）、**AC-2**（证据不足整单拒绝 / `claim_gen` 锁内重验 / per-call `force` 保留）、**AC-5**（证据不足且 force 不可用）；**V27**（D13.2：D2 信封 `schema_version=3` + `delivery_evidence` + 行为判据）⇒ **AC-1a / AC-1b**（交付证据呈现：`unverified` 措辞义务 + A/U 归因 + `host_observed` 信任链）、**AC-4**（基线升 v3 + `1`/`2` fail-closed）、**AC-5**（缺 `schema_version` fail-closed）。⚠ 本映射只标归属，**不代表** AC-1/AC-2/AC-5 已达标（readiness 未达标 ⇒ 保持未勾）。
- **V13 / V14 / V17 → AC 映射**（2026-12-28 回填；V 判据真源 = `docs/adr/ADR-build-side-orchestration.md` 的 Verification 段）：**V13**（非 build mock 与 build adapter 同构 + front 不按 backend 名/kind/旧 reason 特判）⇒ **AC-9a**（mock 同构子项；限定 = protocol-only harness `present`，非 `prompts/front.md` / 同步 legacy `delegate` 现行面；V13 已 `[x]` 不代表 AC-9a 已达标）；**V14**（两形态同构）⇒ **AC-9b**（条件不变式，另案承接；V14 保持 `[ ]`）；**V17**（双协议 contract test 以权威契约与既有测试为基线并全绿 + 同构）⇒ **AC-4** 基线 + **AC-5 / AC-9a** 证据留档面（V17 已 `[x]` 不代表 AC-5 / AC-9a 达标或 D12 切换门槛通过）。⚠ 上述映射只标归属，**不代表** AC-9a/AC-9b/AC-5 达标（**D12 readiness 仍未达标** ⇒ 未勾项保持 `[ ]`）。
