# front-pipeline-orchestration

**ac_sharing**: full
**source_improvement**: front-pipeline-orchestration
**siblings**: []

## Why

`ADR-front-engineering-pipeline-handoff` 只定义「产物交接 + 事后检查」的静态契约，未定义运行时编排：试验里 run 根准备与 checker 执行交给了「人 / 会话，不是 front」（试验 §3/§7），且 front 被禁止跑扫描脚本（`prompts/front.md` §4.1）。要支持「无人值守推进管线」，必须裁决 6 个运行时缺口：

1. `run_id` 谁生成 / run 根约定 / 跨 runner 唯一性；
2. 节点目录谁创建（`scope` 只生成 edit 规则，不负责 mkdir）；
3. **join 预检 vs 全 run 审计**由谁执行（现有 checker 只在遍历下游 `input_refs` 时查上游可消费性 ⇒ 下游未创建时上游失败不阻断；终端节点缺 manifest 被放行）；
4. 红灯如何阻断下一次派发；
5. 重试代际（旧产物保留 + 全量 checker 会持续 blocking ⇒ 旧红节点让 run 永远红）；
6. run 维度只读观测（不新增持久状态机）。

**2026-12-29 用户裁决 B′（`ADR-front-pipeline-orchestration` v3 修订，已签批）**：编排**下沉 build 内部** —— 不设 front 第 6 工具 `pipeline_check`、不新增 permission action、`prompts/front.md` 零 diff；执行主体 = build adapter 内部 runner + build 内部共享 checker core；front 仅经既有 5 工具消费用户级投影。本 proposal 按 ADR v3 重写（旧 proposal 的 front 第 6 工具面已作废，见 ADR D7 实施冻结硬门）。

## What Changes

**In Scope**:

- **D1 run 身份 / 目录**：`run_id` 字符集 `^[a-z0-9][a-z0-9._-]{0,63}$`；根已存在拒绝复用 + 随机后缀；run 根 `<workRoot>/.rddf/pipeline-runs/<run_id>/`（启动前核验目标工程 `.gitignore`，未命中 ⇒ 拒绝在该根启动或显式降级并告知；不由 front 写）；版本化根经内部 `Brief` 指定（可追踪、不自动 commit）；run 根 basename / RESULT / manifest 的 `run_id` 三者一致；**runner 宿主（B-2）** = build adapter 内部组件（`task_handle` 基数 = 1、绑定外层协调实体 `S0`、`S0` 不占槽、内部子节点串行各取放一次单槽、控制路由到活动子执行体、内部子节点标识不进 `sessions` 返回）。
- **D2 节点目录**：每节点内部 `Brief.scope` 含 `<run-root>/<node_id>/`，由该节点后端写产物时隐式创建（多级父目录不存在起实测）；checker core 对不存在的 run 根返回「未观测」且不自动创建。
- **D3 build 内部共享 checker core（TS 模块 + build 侧 CLI）**：两判定面（**join 预检** + **run 审计**）；内部 TS 调用与 CLI 共用同一 core（等价性测试）；只读、零 prompt、零写；ledger 由 **canonical 归一的 `stateRoot`** 推导（不接受任意 `--ledger`；worktree 用例 ledger 在主仓）；ledger 缺失/不可读（含 EACCES / 空文件 / JSON 损坏 / 并发半行）⇒ 投影 `unobserved` + gate 恒 `blocking`；run 根 allowed roots + realpath 不逃逸；输入/输出分级为内部接口；**内部 finding → 用户级映射白名单**（D3.3 按载体分列的映射表；映射函数落 `lib/`，adapter 只调用不另写一份；禁内部 `code`/`detail` 原文进对外文本）。
- **D4 `supersedes` 代际（checker 侧）**：字段落 RESULT §1 + manifest 镜像一致；单父 / 同 run / 禁自指 / 禁环（`supersedes` 链自身，与 `input_refs` 依赖图成环判据独立）/ 禁同父分叉；**每条链末端（tip）唯一、run 可多链头**；当前节点 `input_refs` 直接或传递闭包引用已 supersede 节点 ⇒ `stale` ⇒ **current blocking**（查 `supersedes` 关系表判定，不影响无关分支）；旧代际仅 `audit` 级不进 gate blocking；重试新 `node_id`、旧产物保留；改 plan / 放弃 ⇒ 新建整个 run。
- **D5 红灯路由**：join 预检 / run 审计有 current blocking ⇒ **在 build adapter / 内部 runner 内机械阻断**（B-2），不得派发下游；**未授权态只机械阻断并如实汇报**；授权态重试仍由 front 显式发起（不改授权 ADR、build 内不设第二套重试预算、不做隐式自动重试/级联重派）；`needs_user_decision` 走**选项甲**（Phase A 合法载体 = 同步 `delegate` 旧 `outcome`（`failed`/`unknown`）+ 既有可见文本；结束本轮执行窗口，用户下一条消息触发新 `submit`/新 generation、新 `task_handle`；`open_questions[]` / D2 结构化载体属 Phase B 起、本 change 不实施）。
- **D6 只读 run 投影**：现存产物 + ledger 只读派生；不新增持久文件；不改 `sessions` 协议形状与字段（节点/边不进 `sessions`）；不报 `converged=true`；对 front 仅经 adapter 映射既有可见面（Phase A：D3 `state`（非结论）+ 同步 `delegate` 旧 `outcome` 及其可见文本（门禁结论载体）；Phase B 后才 D2 字段）；换 front 后计划未知 ⇒ 停自治。
- **D7 范围与批次**：不重开 pipeline D1–D9 / multi-backend / stop-confirmation / cancel-release / 授权 ADR / 五工具闭集；**不触发 strangler 切换**（不改现行 front 运行时行为）；实施分两批：
  - **B-1** = checker core（TS 模块）+ 内部→用户级映射函数（落 `lib/`，可单测）+ build 侧 CLI + 单测（`tests/pipeline-orchestration.test.ts`）+ 回滚清单 / registry 办理（**B-1 必交项**）；
  - **B-2**（另批）= adapter 内 runner 接线与端到端自动派发（先做 D1.5 `slotBusyHolders` 实测硬门，不成立回 oracle 另裁）。

**Out of Scope**:

- **不设 front 第 6 工具 `pipeline_check`**（不新增 permission action；`plugins/delegate.ts` 仍 5 工具；`opencode.jsonc` / `prompts/front.md` / `tests/fixtures/front-boundary-allowlist.json` 零 diff）。
- 不把异步 `dispatch` 作为管线节点执行通道（遵从 pipeline D2.4：异步 ledger 无 `dispatch_id`/`settled`，支持异步管线节点须另立裁决）。
- 不重开既有 ADR 决策（`ADR-front-user-interface-boundary` / `ADR-build-side-orchestration` / `ADR-front-engineering-pipeline-handoff` / `ADR-front-delegated-decision-authority` / `ADR-front-multi-backend` / `ADR-front-stop-confirmation` / `ADR-front-cancel-release`）；不改 pipeline D1–D9 交接判据；不改 `sessions` 协议形状与字段。
- 不新增持久 run 状态机 / 持久 run 元数据文件；不引入 `graph.json` / `attempt[]` / `converged`；不做 build 内部自主重派；不实施可选 brief/ledger `run_id`/`node_id` 字段（不复用 `goal_key`）；不实施 D2 `open_questions[]` / `needs_user_decision` 结构化载体（Phase B 起）。
- 不做 Phase B 后 front 旧消费面退役与 D10 批修订（留 Phase B 后）；不宣称 front 已完成无人值守切换（Phase B 门槛不变）。

## Capabilities

- build 内部管线运行时编排：**内部 runner**（B-2：run 身份 / 逐节点同步 `delegate` 派发 / 红灯停止派发）+ **共享 checker core**（B-1：join 预检 + run 审计两判定面，TS 模块 + build 侧 CLI）+ `supersedes` 代际代数 + 只读 run 投影 + 内部 finding → 用户级白名单映射函数。
- **MUST**：ledger 由 canonical 归一的 `stateRoot` 推导且不接受任意路径；ledger 缺失/不可读 ⇒ `unobserved` + gate 恒 `blocking`；join 预检不得用「全 run 任一历史 blocking」直接当 join 结果；TS 调用与 CLI 共用同一 core；对外文本经映射白名单枚举；红灯在 build adapter / runner 内机械阻断；授权态重试由 front 显式发起、预算只计 front 任务级；旧代际仅 `audit` 级。
- **MUST NOT**：不设 front 第 6 工具 / 不新增 permission action / 不改 `plugins/delegate.ts` 注册面 / 不改 `opencode.jsonc` / 不改 `prompts/front.md` 与 `docs/front-user-interface-contract.md`；不新增持久 run 状态机 / 不改 ledger schema / 不改 `sessions` 协议形状；不做隐式自动重试或内部第二套重试预算；不重开既有 ADR 与 pipeline D1–D9。

## Impact

- **行为**：build 内部可无人值守跑合法 A→B（内部 join gate 自动放行）；红灯阻断下游并产出用户级非完成结果；`supersedes` 代际隔离旧红；run 视图只读派生。**front 运行时行为零变化**（不触发 strangler 切换；既有 front 测试套件全绿）。
- **用户可感知**：无新 front 工具/权限/提示词变化；run 根默认 gitignored 且须在目标工程核验；无 `converged`；Phase A 门禁结论仍走同步 `delegate` 旧 `outcome`。
- **代价 / 风险**：新增 build 内部 checker core（TS 模块 + CLI + 接线 + 测试）；`supersedes` 代数判据复杂度；路径逃逸 / worktree `stateRoot` 推导 / 内部报错码经可见文本透传泄漏（须映射白名单 + 字符串值注入负向测试）；旧 node 产物累积（清理策略待定）；`needs_user_decision` 选项甲下不是跨轮挂起恢复。
- **不做**：不重开交接契约 / 单槽 / 工具面 / 停机释放 / 授权 ADR；不引 `graph.json` / `attempt` / `converged`；不新增持久 run 状态机。

## Acceptance

> **B-1 验收方式**：B-1 无 adapter / runner（B-2 才接线）⇒ AC-01 / AC-02 / AC-05 的 B-1 证据 = **纯函数单测**（run_id 生成器、根校验与 `.gitignore` 核验函数、`Brief.scope` 构造、join 预检返回 blocking）；端到端「下游未派发」归 AC-09（B-2）。B-1 测试不得 import / 依赖 B-2 adapter 代码。

- [ ] AC-01 V01（B-1）`run_id` 生成器（字符集 `^[a-z0-9][a-z0-9._-]{0,63}$` / 64 字符边界 / 非法字符 / 根已存在拒绝复用 / 随机后缀 / TOCTOU 冲突时判定）；固定 run 根 `<workRoot>/.rddf/pipeline-runs/<run_id>/`；`.gitignore` 在目标工程**核验**（worktree 下核验目标 `workRoot` 仓的 ignore 规则；未命中 ⇒ 拒绝在该根启动或显式降级并告知，不得默认声称已 ignored）；版本化根不自动 commit（负向）；run 根 basename / RESULT / manifest 的 `run_id` 三者一致（checker 侧）；「无跨 runner 原子唯一保证」与 ADR D1 陈述一致（文档一致性断言）
- [ ] AC-02 V02（B-1）每节点目录由该节点后端经 `scope`（**runner 写入节点内部 `Brief.scope`**，含 `<run-root>/<node_id>/`）隐式创建（多级父目录不存在起实测）；B-1 验 `Brief.scope` 构造纯函数 + 目录创建实测；front 不写任何文件 / 不建 run 根（零 diff 面见 AC-12）
- [ ] AC-03 V03（B-1）checker core 两判定面：join 预检（下游未创建时上游失败/缺 manifest 也阻断）+ run 审计；**只读 / 零 prompt / 零写可机判**（运行前后目录树一致 + 静态守卫禁调用 delegate/dispatch/写 fs）；ledger 由 **canonical 归一的 `stateRoot`** 推导（不接受任意路径；**worktree 用例：ledger 在主仓**；非 git 仓 / `git rev-parse` 失败 ⇒ fail-closed）；**ledger 缺失/不可读（EACCES / 空文件 / JSON 损坏 / 并发半行）⇒ 投影 `unobserved` + gate 恒 `blocking`**；run 根 / realpath 不逃逸（`..`、绝对外部路径、symlink、文件冒充目录）；**内部 TS 调用与 CLI 共用同一 core 的等价性测试**；输入/输出分级是内部接口（不进 front schema）；**内部→用户级映射白名单**（映射函数落 `lib/`；禁内部 `code`/`detail` 原文进对外文本）
- [ ] AC-04 V03 补（B-1）不存在 run 根返回「未观测」且不自动创建（含 run 根是普通文件 / symlink / 指向外部）；allowed roots 双路径（默认根 + `workRoot` 内显式版本化根；显式根越出 `workRoot` 拒绝；**B-1 验 checker 侧，runner 选根侧归 AC-09**）；空/退化输入（零节点 run、拟消费上游集为空＝首节点）
- [ ] AC-05 V03 补（B-1）**CLI 契约定型**：子命令 / 入参（run root、stateRoot、join|audit、上游集合）/ 输出格式 / exit code 语义（blocking / unobserved / audit-only 各自返回码）；作为等价性测试的锚
- [ ] AC-06 V03 补（B-1）**D3.3 映射表逐格单测**：三载体（D3 `state` / Phase A 同步 `delegate` 旧 `outcome` / D2 `user_outcome` 仅 Phase B）× 四判定类（`current blocking` 两子情形 / `unobserved` / `audit` / `info`）所有合法枚举值、`audit`/`info` 不变、`unobserved` 恒 `blocking`、D13.2 宿主证据提供方未落地前 `verification` 不得写 `verified`（只可 `unverified`/`unknown`）、内部 finding `code` 闭集全覆盖 + 未知/未来新 code 走兜底（如 `unknown`）且不回显原文
- [ ] AC-07 V05（B-1 判定；端到端归 AC-09）上游红灯 ⇒ 下游未派发（含「只有失败 A、无 B」必红、「成功 A 缺 manifest」必红）；join 预检**不得**用「全 run 任一历史 blocking」直接当 join 结果（无关旧红节点不阻断合法上游）
- [ ] AC-08 V06（**仅 checker 侧**，B-1）`supersedes` 代数：单父 / 同 run / 禁自指 / 禁环（`supersedes` 链自身，与 `input_refs` 依赖图成环判据独立）/ 禁同父分叉；**每条链末端（tip）唯一、run 可多链头**；旧代际仅 `audit` 不进 gate blocking；当前节点 `input_refs` 直接或传递闭包引用已 supersede 节点 ⇒ `stale` ⇒ **current blocking**（查 `supersedes` 关系表判定；不影响无关分支）；覆盖 A1→A2→B、分支重试、悬空引用（引用目标不存在 / 不可读的判定定型）、代际环；`supersedes` 不参与 `input_refs` 依赖图派生、不触发依赖环误报（负向）；`supersedes` 在 RESULT §1 与 manifest 镜像一致性（缺一 / 不一致 ⇒ blocking）
- [ ] AC-09 V04（**B-2**，另批）build 侧编排路径在**无人工准备 root / 无人工跑 checker** 下由内部 join gate 自动放行合法 A→B（D1.5：adapter 内 runner 逐节点串行调同步 `delegate` 内核、`task_handle` 基数 = 1、`S0` 不占槽、控制路由到活动子执行体）；**≥2 节点串行 + 中途红灯 / 控制查询的端到端断言**：同一 handle 查到的状态对应当前真实执行阶段；`cancel(handle)` 作用到活动子执行体（不止停 `S0`）；`suspend(handle)` 在节点执行中 / 节点间隙的语义；节点间隙取消 / 首节点即红灯端点用例；内部子节点不因外层协调实体自撞槽位被拒；红灯后 runner **停止派发**并按 D3.3 载体 B 产出非完成结果，**重派由 front 显式发起**（新 `submit`）；runner 选根侧 allowed roots 执法；**不得**宣称 front 已完成无人值守切换（Phase B 门槛不变）
- [ ] AC-10 V07（B-1）run 投影只读派生自现存产物 + ledger；不新增持久文件；**不改 `sessions` 协议形状与字段**（节点 / 边不进 `sessions` 返回）；对 front 仅经 adapter 映射既有可见面（**Phase A：D3 `state`（非结论）+ 同步 `delegate` 旧 `outcome` 及其可见文本（门禁结论载体）**；Phase B 后才 D2 字段）；无计划真源不得报 `converged=true`；未创建节点报「未观测 / 未知」；换 front 后计划未知且停自治
- [ ] AC-11 V08（B-1）本 change **不实施**可选 brief / ledger `run_id` / `node_id` 字段（**守卫测试**：ledger schema 快照 + 无 `goal_key` 复用 grep 断言，不靠文字自证）
- [ ] AC-12 V09（B-1）**零权限 / 工具面回归**：`opencode.jsonc` 五 delegate 权限（顶层 deny + front/plan 各 allow 五项）不变；`plugins/delegate.ts` 仍注册原 5 个工具工厂；`prompts/front.md` 与 `docs/front-user-interface-contract.md` **零 diff** 且 `scripts/front-contract-check.ts` **0 violations**、`tests/fixtures/front-boundary-allowlist.json` 基线**不增**；**真实映射入口上的字符串值注入负向用例**（向内部 finding 的 `code`/`detail` 注入 `run_id`/`node_id`/`supersedes`/`pipeline_check` 与 `supersedes_cycle`/`run_id_missing_or_mismatch`，断言 D2 全字段与 D3 `message`/`reason`/`summary` 均不匹配 `INTERNAL_LEAK`；真实映射入口 = `lib/` 内映射函数本身的导出入口）；pipeline D1–D9 判据不变；multi-backend / stop-confirmation / cancel-release 职责不变；**front 既有相关测试套件全绿**（不触发 strangler 切换）
- [ ] AC-13 V10（B-1，checker / 映射侧）授权态红灯仍判 blocking（checker 不因授权把红判变绿）；build 内部不设第二套重试预算、不做隐式自动重试（断言「不设」）；`needs_user_decision` 的 Phase A 合法载体 = 同步 `delegate` 旧 `outcome`（`failed`/`unknown`）+ 既有可见文本；`open_questions[]` / D2 结构化载体属 Phase B 起 ⇒ 本 change 不实施（负向）
- [ ] AC-14 V10（**B-2**，adapter 侧）未授权态只机械阻断并如实汇报；**选项甲**（结束本轮执行窗口，用户下一条消息触发新 `submit` / 新 generation / 新 `task_handle`，不承诺跨轮挂起恢复）；重派由 front 显式发起且预算只计 front 任务级授权重试预算；runner 不做隐式自动重试 / 级联重派
- [ ] AC-15 **负向：不设 front 第 6 工具 `pipeline_check`**（无新工具 / 无新 permission action；front 依赖面棘轮 `pipeline_check`/`run_id`/`supersedes` 基线为 0 且总棘轮**只减不增**；源自 ADR 修订行 ①②）

## 验收说明（元事项，非 AC）

- **AC ↔ V 映射**：AC-01↔V01、AC-02↔V02、AC-03/AC-04/AC-05/AC-06↔V03、AC-07↔V05、AC-08↔V06、AC-09↔V04（**B-2**）、AC-10↔V07、AC-11↔V08、AC-12↔V09、AC-13/AC-14↔V10、AC-15↔修订行 ①②（由修订行派生，无独立 V 编号）。AC 编号定稿后由 **architect** 回填 ADR `AC 映射` 行。
- **批次**：**B-1** = AC-01..AC-08、AC-10..AC-13、AC-15；**B-2**（另批）= AC-09、AC-14（AC-12 / AC-15 的零 diff / 棘轮断言为跨批次回归）。B-2 先做 D1.5 `slotBusyHolders` 实测硬门，不成立回 oracle 另裁。
- **回滚面 / registry 同批（B-1 必交项，缺则不算完成）**：新建 C 回滚清单 + `registry.json` 离开 `exempt`（`proving` → 隔离副本 drill → `active`）；`tests/config-guards.test.ts` 的 `EXPECTED.lib` 新增文件登记行（**治理面**：architect 写或授权 + oracle→critic）。
- **复用既有解析函数**：复用 `scripts/pipeline-handoff-check.ts` 已导出的 `splitSections`/`parseResult`/`parseManifest`/`parseLedger`/`checkTrial` 时**零改或末尾纯追加**；若须改该共享文件则同批进回滚清单 `edits` 并重跑 drill。
- **tasks.md / `.rddf/plans/`**：由 builder（P0 重走 / P1 重写）对齐 ADR v3 与 B-1/B-2 分批；`.openspec.yaml` `skip_specs: true` 同由 builder 落。
- **实施冻结硬门（ADR D7）**：旧 proposal / tasks / plan / improvement / handoff 中涉 front 第 6 工具的内容已作废，按 B′ 重写并重走 P0。
