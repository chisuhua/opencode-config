# front-pipeline-orchestration（C）— architect 审稿留档（B-D 决策批：下沉修订）

- change：`openspec/changes/front-pipeline-orchestration/`（V01–V10 重写后 **待 planner/builder 重写 proposal/tasks/plan 并重编 AC**）
> ⚠ **本文 §2「本 patch 改了什么」为第 1 轮送审版快照（与 oracle 审稿并发写）；其 D1/D2/风险段/V 行的旧措辞（`CompileOverrides` / `overrides.scope` / 「B-2 前先裁通道」）已被 §3 修订与 **ADR v3 正文**取代，实施以 ADR 为准。**

- 审查对象（本 patch，3 文件，**零代码/零 prompt/零配置/零 tests**）：
  1. `docs/adr/ADR-front-pipeline-orchestration.md`（全文重写：编排下沉 build 内部、不设 front `pipeline_check` 工具）
  2. `docs/adr/ADR-build-side-orchestration.md`（D10 表 C 行尾部追加「2026-12-29 另裁已闭合」交叉指针）
  3. `.rddf/reviews/front-switch-readiness.md`（§8.5 3c 行括号补「第 6 工具冲突已于 2026-12-29 裁决 B′ 闭合」）
- 审查配对（ADR 修订 → **oracle → critic**，arch 档）：
  - oracle **咨询**（2026-12-29，`ses_d3deb8d56ffe9FmXhEeL2Di0kL`）：推荐 **B′**（修订 C 下沉 + 分 B-1/B-2 分批）
  - oracle **审稿**（2026-12-29，`ses_d3dd71c63ffeos8byzuZQVdkpb`）：见下
  - critic（arch）：见下
- 用户裁决：2026-12-29 选定 **B′**（修订 C 下沉 build 侧；闭合 BSO D10 / readiness §8.5「第 6 工具冲突另裁」= 不设 front `pipeline_check` 工具）

## 1. 冲突与裁决（决策记录）

C ADR（Accepted 2026-12-22）D1–D6 要求 front 生成 `run_id`、持 run 根、加第 6 工具 `pipeline_check`（仅 front allow）、按 `supersedes` 代际编排；但晚于它签批的三份文件 + 现行机判封死了这条路径：
- `ADR-front-user-interface-boundary`（Accepted 2026-12-23）D1 分层 / D6 下沉矩阵（C 行「下沉/取代」）/ V09 去 build 耦合 / 过渡期 Phase A/B 注记（「按裁定读作内部判定结果的用户级协议投影（**不含 `pipeline_check` 标识**）」）；
- `ADR-build-side-orchestration` D2（`run_id`/`node_id`/`supersedes`/`pipeline_check` → build 内部）+ D12（五工具闭集）+ 2026-12-28 裁定块（「不实现 `pipeline_check` 工具」「五工具闭集不变」）；
- 2026-12-28 用户签批裁定第 ④ 条（`pipeline_check` 在 AC-1 判 N/A、真源不含标识、不实现该工具；「实现归 C 另案」= 归口承接，**不是**建造许可）；
- 现行 Phase A 机判立即会拦：`tests/front-d3-tool-surface.test.ts:193`「注册面 = 5 个工具」、`INTERNAL_LEAK` 正则（`pipeline_check|supersedes|run_id|node_id`）、`scripts/front-contract-check.ts` 棘轮（`prompts/front.md` 这些 token 基线 0、只减不增）、`prompts/front.md` §八「只读知识能力不得承担 join gate/重试/调度」；
- 新发现（oracle 咨询指出）：现有 checker 的 ledger 独立取证要求 `dispatch_id` + `settled/outcome=succeeded`（同步 `delegate` 写），异步 `dispatch` ledger 无此两字段 ⇒ C 原样套 Phase A 异步链会全量 fail-closed；Phase B 后冲突更硬（不软）。

**用户裁决（2026-12-29）**：B′ —— C 按下沉方向修订；不设 front 第 6 工具；checker core / `supersedes` 代际 / run 投影归 build 内部；front 仅经既有 5 工具消费 D3 `state` 与 D2 用户级投影。此裁决闭合「另裁」。边界 ADR、12-28 其余裁定、D12 五工具闭集、Phase B 门槛、棘轮基线均不变；`prompts/front.md` / `opencode.jsonc` 权限本批零改动。

## 2. 本 patch 改了什么（逐项）

| 位置 | 改动 |
|---|---|
| 元数据 | Status 留当前态 `Accepted（2026-12-22 用户签批）`；新增 `| 修订（2026-12-29，用户裁决 B′） |` 行（8 条要点）；关联 change 回填 `openspec/changes/front-pipeline-orchestration/`（注明待重写）；AC 映射改「待回填（V01–V10 重写，AC 编号由 builder 定稿）」；签批依赖改「A/B 已 2026-12-29 归档 ⇒ 已满足；front 旧消费面退役仍留 Phase B 后」 |
| 主决策 | 主语改 **build adapter / 内部 runner**；明写「front 不持编排：不设 `pipeline_check` 工具、不新增 permission action、不在 `prompts/front.md` 写 build 内部标识；只经既有 5 工具消费 D3/D2 用户级字段」 |
| D1 | 规则内核全保留；生成者改 build adapter/内部 runner；「跨 front 原子唯一保证」→「跨 runner/跨会话」；`.gitignore` 指目标 `workRoot` 仓、由 build 后端/外部准备保证或显式核验（不由 front 写、不默认声称已 ignored）；版本化根由 runner 在**内部 `Brief`** 层指定（**v3：不用 `CompileOverrides`**——它属异步编译通道、无 run 根字段） |
| D2 | 保留「后端写产物隐式建目录 / scope 不代 mkdir / 多级父目录实测 / 不存在根返回未观测不创建」；`scope` 由 runner 直接写进**节点内部 `Brief.scope`**（v3）；front 零 diff |
| D3 | **删原 D3.2 front 第 6 工具/权限/能力投影**；所得 = build 内部共享 checker core（TS 模块 + build 侧 CLI）；两判定面 + 输入输出分级为**内部接口**；ledger 缺失/不可读 **双轴定型**：投影 `unobserved` + gate 恒 `blocking`；路径安全不变；对外可见串（D2 字段 / D3 入出参 / `summary`/`message`/`reason`）禁 `pipeline_check`/`run_id`/`node_id`/`supersedes` 子串；否决表增「原 front 第 6 工具」 |
| D4 | 代数规则全保留；主语改 build 内部 runner；**新增**「链末端唯一 = 每条重试链头唯一、run 可多当前头（≠ 全 run 单节点）」；**新增** `stale` = 引用旧代际的当前下游 join 判 current blocking（不影响无关分支）；`node_id` 分配归 build runner，对 front 只经 adapter 暴露新 `task_handle` + 用户级摘要 |
| D5 | 分两层：**机械阻断在 build adapter / 内部 runner 强制**；补救分流（build 内部在授权+预算内重派可重试失败；改 plan/AC/ADR 或超预算/缺凭据 ⇒ 经 D2 `needs_user_decision`/用户级摘要交 front 问用户；front 不做 DAG 调度/重试路由判定）；**新增**预算计数归属（内层重试计入同一任务预算或显式封顶，防双层放大） |
| D6 | 投影供 build 侧 checker/CLI 与 adapter 内部判定；**对 front 只经 adapter 映射既有 D3 `state` 与 D2 字段**；不新增持久文件；**不改 `sessions` 协议形状与字段**（节点/边不进 sessions）；不报 `converged=true`；换 front 计划未知 ⇒ 停自治 |
| D7 | 增「遵从边界 ADR D1–D6/V09 与 BSO D2/D9/D12」；**「不触发 strangler 切换」**（机制未实现 ⇒ 不改现行 front 运行时行为；A/B front 消费面到 Phase B 后 D10 批修订）；原「front 生成 run_id / 第 6 工具」字面作废 |
| 选项对比表 | 增「原方案 B：front 第 6 工具」→否决（列冲突理由）；采纳行改「build 内部共享 checker core + front 只消费 D3/D2 投影」 |
| 后果/代价 | 增「需目标工程核验 `.gitignore`」+ 风险「**ledger 证据通道**（**v3 已裁 = 同步 `delegate` 内核**；异步 `dispatch` ledger 无 `dispatch_id`/`settled` ⇒ 不在本篇范围、遵从 pipeline D2.4）」；回滚口径（v3）：「落地同批 `exempt→proving`（补 `manifest_ref`、watch 换真实）→ drill PASS 回填 `last_drill` → `active`；退役走新清单 `retire[]`；`EXPECTED` 登记行进清单 `edits`；`prompts/front.md`/五工具面零 diff 无需回退」 |
| V01–V10 | 重写：V01（主语内部 + `.gitignore` 核验 + 无原子唯一声明）；V02（内部 `Brief.scope` + front 零 diff）；V03（双轴定型 + canonical `stateRoot`/worktree + core/CLI 等价性 + 映射白名单 + 注入负向）；V04（**B-2** D1.5 绑定模型 + ≥2 节点串行端到端 + 控制路由 + 红灯后 front 显式重派；**不得宣称 front 无人值守切换**）；V05（不入全 run 历史 blocking）；V06（**仅 checker 侧**：精确链末端/同父分叉/传递闭包 stale/镜像一致性）；V07（不改 `sessions` 形状 + 映射 D3/D2）；V08（不实施可选字段 + ledger schema 不变负向）；**V09 整条反转为「零权限/工具面回归」**（五权限/五注册面/prompt 零 diff/棘轮 0 violations/基线不增/`INTERNAL_LEAK`）；V10（授权态红仍阻断 + 预算归属） |
| BSO D10 / readiness §8.5 | 仅追加「2026-12-29 另裁已闭合（用户裁决 B′）：不设 front `pipeline_check` 工具」交叉指针（不改决策正文、不勾任何 checkbox） |

## 3. oracle 审稿结论（arch 档）

### 第 3 轮（窄复审，2026-12-29，**用户已批准第 3 轮**；`ses_d3dac8f7bffebMCPM2B9A5Xr15`）— **判定: APPROVE**

- H1 / H1b / H2 / H5 四项残留**全部闭合**；四个定向反查全部通过：① 无「先裁执行通道 / B-2 接线前再裁」实施指令残留（仅留档顶部快照说明与历史记录）；② `级联重派` 仅 2 处否定禁令（D1.5/D7「runner **不做**内部自动重试/级联重派」）；③ `CompileOverrides` 仅出现于否定句与选项表否决行，无实施指令；④ Phase A 两列映射格只出现合法枚举（`partial` 仅在载体 C）。
- H3/H4 确认保持闭合。
- 低（仅笔误，非阻塞，已顺手改）：D5.2 未授权态「D3.1 映射表」→「D3.3 映射表」；留档引号非逐字（不改）。
- oracle 权限披露：核查 `slotBusyHolders` 函数体时 `sed` 被 shell 权限拒绝（不重试/不绕过）；「`S0` 不占槽」在 ADR D1.5 本作为待实测假设 + 强制实测硬门（不成立回 oracle 另裁），非已验证事实。

### 第 2 轮（窄复审，2026-12-29，`ses_d3dcc9bd3ffeco0d0EB23NqQoe`）— **判定: REJECT**（H3/H4 闭合；H1/H1b/H2/H5 同项残留）→ 已按第 3 次收口修订（ADR v3，**已被第 3 轮 APPROVE 闭合**）

| # | 窄复审残留 | v3 处置 |
|---|---|---|
| H1 | 审稿留档 §2/§5 仍留「B-2 前先裁通道 / `CompileOverrides`」旧口径，与前向交办矛盾 | **已修**：本文 §2 顶部加「第 1 轮送审版快照（已被 §3 与 ADR v3 取代，不作实施依据）」并改 D1/D2/风险段/V 行措辞；§5 item 4 重写（「**执行通道已裁 = 同步 `delegate` 内核**；异步 `dispatch` 管线节点不在本 change 范围（遵从 pipeline D2.4，需另立裁决）; B-2 按 D1.5 宿主/绑定模型接线」） |
| H1b | 只钉 `task_handle` 基数 = 1，未钉绑定模型（外层 `S0` / 动态改绑二读法均不通） | **已修**：D1.5 扩为**宿主与绑定模型**（6 条）：runner 属 adapter 内部（`submit` 立即返回、不阻塞）；handle 绑定外层协调实体 `(S0, D0, G0)`，一次 `submit` 一代、**内部节点重试/升代不改变 front generation 与 handle**；**`S0` 不占 workRoot 写槽**（idle 协调实体），内部子节点逐个串行各取/释放单槽（并发 1）——并注「B-2 接线前须实测确认 `slotBusyHolders` 判定成立；不成立回 oracle 另裁」；状态聚合取外层协调状态 + adapter 内部阶段（不暴露节点标识）；控制路由 = `suspend`/`cancel(handle)` 解析到**当前活动子执行体**（节点间隙 ⇒ 置 terminal + 停后续派发；不得只停不干活的 `S0`）；红灯 = runner 停止派发 + 选项甲，**重派由 front 显式发起**（新 submit ⇒ 新 handle/新 generation），runner 不做内部自动重试。V04 增 ≥2 节点串行 + 中途红灯/控制查询端到端断言 |
| H2 | ① D5 禁 build 自主重派，但 D7/V06 又写「runner 触发级联重派」；② D3.3 映射表混写三套词（`partial` 既非 D3 state 也非 legacy outcome）；③ 无条件 `verification=verified` 缺 host 前提；④ Phase A `sessions.summary` 不能当交付结论（`prompts/front.md:155-161` 零 diff）与 ADR 假设冲突 | **已修**：① 删 D7/V06 的「级联重派」（改「红灯后**停止派发** + 用户级阻断结果；**任何重派 = front 显式发起**（新 submit/新 generation；授权态逐次 `front_decision_id`/汇报、只计 front 预算）」）；② D3.3 映射表改**按载体分列单值合法枚举**：载体 A = D3 `state`（`accepted/running/suspended/terminal/unknown`）、载体 B = Phase A 同步 `delegate` 旧 `outcome`（`succeeded/unverified/failed/unknown/busy/interrupted`）、载体 C = D2 `user_outcome`（Phase B 起）；③ 删无条件 `verified`，明写「宿主证据提供方（D13.2）落地前 adapter 不得升 `verified`，只可 `unverified`/`unknown`」；④ 明写 **Phase A 门禁结论合法载体 = 载体 B（同步 `delegate` 旧 `outcome`）**；**异步 `sessions.summary` 按现行 `prompts/front.md` §3.1 不是交付结论、不作门禁载体**（投影留 Phase B 或另案）；主决策 / D5.2 选项甲 / D6.1 同步改写（Phase A 闭环只在同步 `delegate` 路径成立） |
| H5 | V06 仍跨 B-1/B-2 单一 checkbox；runner 级联重派归属未消歧 | **已修**：V06 **只含 checker 侧**（删「runner 级联重派属 B-2」括注）；B-2 的端到端（含「红灯后**front 显式重派**」）并入 V04；D7 批次定义删级联重派并写明「任何重派 = front 显式发起」 |
| H3/H4 | 窄复审确认闭合 | 不回退 |


### 第 1 轮（2026-12-29，`ses_d3dd71c63ffeos8byzuZQVdkpb`）— **判定: REJECT**

方向认定成立（「换主语」之后্ঞ修「换执行基座」）；5 条高影响 + 4 条中等 + 3 条低。逐条处置：

| # | oracle finding | 处置 |
|---|---|---|
| H1 | **执行通道自相矛盾**：D1/D2 把 `CompileOverrides` 当 run 根/scope 下发通道（它属异步编译通道、无 run 根字段），而证据判据（ledger `dispatch_id`/`settled`）只认同步 `delegate`；异步 `dispatch` ledger 无此二字段 ⇒ 恒阻断；且把已裁的通道又写成「B-2 前再裁」与 D7「不改 pipeline D1–D9」冲突 | **已修**：重写「背景·执行通道 = 同步 `delegate` 内核」（遵从 pipeline D2.4：异步节点在 `--ledger` 严格模式恒阻断、支持异步管线节点不在本篇范围须另立裁决）；D1.2 版本化根改由 runner 在**内部 `Brief`** 层指定（删 `CompileOverrides` 表述）；D2.2 `scope` 写入**节点内部 `Brief.scope`**；选项表增「异步 dispatch 管线节点 → 否决（遵从 D2.4）」；风险段删「B-2 前再裁通道」 |
| H1b | **runner 宿主 / `task_handle` 基数未定**（两种读法均不成立） | **已修**：D1.5 选定 —— runner 运行在 **build adapter 的一次任务执行之内**（B-2 接线），逐节点串行调用同步 `delegate` 内核（内部调用不经 front 工具面）；**对 front 的 `task_handle` 基数 = 1**（一次 `submit` ⇒ 一 handle，绑定 `(session_id, dispatch_id, task generation)`，合 BSO D3）；内部句柄只由 adapter 持有；front 不跨 handle 编排 |
| H2 | **D5 授权/预算与补救出口**：不得宣称 build 内部自动重试承接授权 ADR（授权主体=front、限用户直接消息、front 显式发起、预算为 front transcript 纪律）；`needs_user_decision` 被当「既有」字段（实为 Phase B 未实现能力）；缺内部状态 → 用户级映射；V10 二选一未定型 | **已修**：D5 重写（未授权态**只机械阻断并如实汇报**；授权态重试仍 **front 显式发起**、**预算只计 front 任务级授权重试预算**、build 内部不设第二套预算；`needs_user_decision` 定**选项甲**：本轮结束 + `open_questions[]`、`needs_user_decision: []`、用户下一条消息触发**新 `submit`/新 generation/新 `task_handle`**、不承诺跨轮挂起恢复；结构化通道属 Phase B 后另案）；D3.3 新增「内部判定 → 用户级状态映射表」；元数据/主决策改「D2 字段消费在 Phase B 后才成立」；V10 改单一归属；选项表增「build 内部自主重派 → 否决」 |
| H3 | **防泄漏只引用现有哨兵 = 假安全**：`NOT_INTERNAL` 不在 `lib/build-adapter.ts`（是 `tests/build-orchestration-adapter-api.test.ts` 测试局部正则）、`INTERNAL_LEAK` 亦只是测试局部正则；既有注入用例只注入多余键；`summary`/`message` 字符串值原样透传；checker 报错码本身含禁用子串（`run_id_missing_or_mismatch`、`supersedes_cycle`） | **已修**：D3.3 新增「**内部 finding → 用户级映射白名单**」（禁把内部 `code`/`detail` 原文拼进对外文本）+ 如实写出两哨兵的出处与局限；V09 改为**真实映射入口上的字符串值注入负向用例**（注入 `run_id`/`node_id`/`supersedes`/`pipeline_check`/`supersedes_cycle`/`run_id_missing_or_mismatch`，断言 D2 全字段与 D3 `message`/`reason`/`summary` 不匹配 `INTERNAL_LEAK`） |
| H4 | **缺实施冻结硬门**：旧 proposal/tasks/plan/improvement/handoff/builder state 仍可执行（会改 `prompts/front.md` / `config-guards` ⇒ 撞 3 份 active 回滚清单锚点） | **已修**：D7 增「**实施冻结硬门**」（旧工件涉 front 第 6 工具内容自本修订生效起作废；按 B′ 重写并重走 P0 前禁止进入 builder P1/P2/执行旧 plan；点出会撞的 3 份清单）；修订行 ⑧ 写入冻结；元数据「关联 change」标「旧 proposal/tasks/plan 已作废、待重写」 |
| H5 | **假留档引用** + **B-1/B-2 未定义** + V04 绑未定义批次；V06 混 runner 级联重派 | **已修**：审稿报告文件已落盘（写本记录与 oracle 审稿并发——文件现存在）；D7 新增「**批次边界定义（B-1 / B-2）**」段（B-1 = core/CLI/单测/回滚清单，覆盖 V01/V02/V03/V05/V06-checker/V07/V08/V09/V10；B-2 = adapter 内 runner 接线 + 端到端，覆盖 V04）；V04 标（B-2）、V03 标（B-1）、V06 标（checker 侧）——⚠ **v3 已删「runner 级联重派」**（见第 2 轮） |
| M1 | **D4 术语与 stale 判据**：「禁多链头」与「run 可多当前头」同句打架；「当前代际子图」未定义下游；`stale` 须查 `supersedes` 关系表（`result_sha256` 查不出升代） | **已修**：改「**禁同父分叉**（同一 `old_node_id` 至多被一节点引用）」+「**每条链末端唯一、run 可多链末端**」；定义**当前节点 = 未被任何同 run 节点 `supersedes`**；「当前节点 `input_refs` **直接或间接（传递闭包）**引用了已被 supersede 的节点 ⇒ `stale` ⇒ current blocking」；明写 `stale` 必须查 `supersedes` 关系表（三方比对查不出） |
| M2 | **worktree 下 `stateRoot` 推导未写**（否则恒 `unobserved`） | **已修**：D3.4 写死 `stateRoot` 按 **canonical 归一**（`superproject 非空 ? superproject : dirname(git rev-parse --git-common-dir)`；`workRoot` = `git rev-parse --show-toplevel`），worktree 场景 ledger 在**主仓**；V03 增「worktree 用例」+ 风险段 |
| M3 | **回滚口径违 registry 机械规则**（当前 `exempt`；`retire[]` 只接受 `active`/`proving`；须走新清单 `retire[]` + `EXPECTED` 登记进 `edits`） | **已修**：回滚口径段重写（落地同批 `exempt → proving`（补 `manifest_ref`、watch 换真实）→ drill PASS 回填 `last_drill` → `active`；退役走新清单 `retire[]`、与 `edits` 改 registry 互斥、清单自删；共享接线点与 `EXPECTED` 登记行进清单 `edits` 并重跑 drill；`prompts/front.md`/五工具面零 diff 无需回退） |
| M4 | **AC 映射责任写错**（proposal 归 planner；AC 映射回填归 architect） | **已修**：元数据 AC 映射改「planner 重写 proposal 定 AC↔V → architect 回填 ADR `AC 映射`；tasks.md/plan 归 builder」（亦写入交办清单） |
| L1 | 「棘轮基线 0」措辞不准（现存 `role_class:5`、`worktree:3`） | **已修**：改「`pipeline_check`/`run_id`/`supersedes` 基线为 0 且总棘轮只减不增」 |
| L2 | `.gitignore` 核验失败未写处置 | **已修**：V01/D1.2/后果段「**核验未命中 ignore 规则 ⇒ 拒绝在该根启动**（或显式降级并告知）」 |
| L3 | 「run 根残留为只读文件」措辞；「只能报已观测项 + 会话内计划」主语 | **已修**：改「run 根残留产物不再被消费、无需迁移清理」；D6.3 改「build/adapter 侧…；front 会话内计划仅过渡期成立」 |

**受修后复审**：见下（第 2 轮窄复审：只验 REJECT 高影响 1–5 闭合）。

## 4. critic 结论（arch 档）

### 第 1 轮（2026-12-29，`ses_d3da9158cffeaFSXfH2j9D8pap`）— **APPROVE_WITH_CONDITIONS · mergeable: yes · scope_exceeded: false · 0 BLOCKER**

- critic 逐项反查闭合：`stateRoot` canonical 归一口径 ↔ `lib/delegate-core.ts` 的 `canonicalRoot`；回滚口径 ↔ `registry.json` + `lib/rollback-drill.ts:447`（`retire[]` 只接 `active/proving`）；执行通道 ↔ pipeline D2.4 原文；D5.2 授权边界 ↔ 授权 ADR D6/D7；签批依赖（`2bd44d8..52f140c`）；BSO D10 / readiness §8.5 仅追加注记未动决策正文；D1.5 `S0` 不占槽按「待实测假设 + 硬门」未写成已决。
- SHOULD_FIX 逐条处置（本批已改）：

| finding | 处置 |
|---|---|
| S1 `prompts/front.md` §3.1 引用错节（实际在 §3.3） | **已修**：3 处 `§3.1` → `§3.3`（`:37`/`:77`/`:102`） |
| S2 V07 括注漏 **载体 B**（Phase A 门禁结论唯一合法载体） | **已修**：V07 括注改「**Phase A：D3 `state`（非结论）+ 同步 `delegate` 旧 `outcome` 及其可见文本（门禁结论载体）**；Phase B 后才 D2 字段」 |
| S3 D4.3「要求级联重试」无主体（旧读法入口） | **已修**：补「**级联重试由 front 显式发起的新执行窗口承载，非 runner 自动级联**（见 D1.5/D5.2）」 |
| S4 映射白名单主语 = adapter，但 V09 注入负向归 B-1（B-1 无 adapter 接线） | **已修**：D3.3 与 D7 B-1 定义均明写「**映射函数落 `lib/`（随 checker core 的投影件，B-1 可单测）**，adapter 只调用它、不另写一份」 |

- NITS（记录不修）：D3.3 载体 C `unobserved` 格为复合约束（表下注记已自认）；本篇 D2 与 BSO「D2 信封」同符号两义（对外引用可写「BSO D2 信封」，记录）。
- 验证建议（交 verifier 在主仓 HEAD 复核）：4 个测试文件 269 pass、`front-contract-check` 0 violations、`verify_record_discipline` OK；V09 注入判别力（planner 重写后）、B-2 `slotBusyHolders` 实测硬门、V03 worktree 用例。
- 下一步：4 条 SHOULD_FIX 收口（措辞/锚点级，无需再走全轮 oracle）→ 按 §5 交 planner 重写 proposal/tasks。

## 5. 交 planner / builder（本批不做，按序）

1. **planner（`openspec/**` 写集）**：按修订重写 `openspec/changes/front-pipeline-orchestration/proposal.md`（In/Out Scope、Capabilities、Acceptance 按新 V01–V10 重编 AC-01..AC-nn；元事项移出 Acceptance；补「不设 front 第 6 工具 / zero-diff 面」负向项）与 `tasks.md`（按 B-D/B-1/B-2 重排任务；`.openspec.yaml` `skip_specs: true`）；退出 `awaiting_builder`（待用户安排重开）。
2. **builder（阶段重置）**：经 rdd-builder 流程使旧 P0/P1.5 `approved` 失效、重走 P0 → P1（重写 `.rddf/plans/front-pipeline-orchestration.md`）→ P1.5（重算 deps：旧 plan 的 `plugins/delegate.ts` / `opencode.jsonc` 冲突面已消失）。
3. **builder（B-1，决策批签批后）**：新建 `lib/pipeline-orchestration-check.ts`（内部 checker core：join 预检 + run 审计 + `supersedes` 代际 + 投影；复用 `scripts/pipeline-handoff-check.ts` 已导出 `splitSections`/`parseResult`/`parseManifest`/`parseLedger`/`checkTrial`，尽量零改/末尾纯追加以免触碰 A 的 52 段 find 锚点）+ `tests/pipeline-orchestration.test.ts`；`tests/config-guards.test.ts` 的 `EXPECTED.lib` 登记一行（**治理面，由 architect 写或授权 + oracle→critic**）；`registry.json` 离开 `exempt`（`proving` → 隔离副本 drill → `active`）；新建 C 回滚清单（避免与 BSO `delete[]` 的 `lib/build-adapter.ts` / `tests/front-d3-tool-surface.test.ts` 互踩）。
4. **builder（B-2，另批）**：adapter 内 runner 接线与端到端自动派发（V04）。**执行通道已裁 = 同步 `delegate` 执行内核**（ledger 有 `dispatch_id`/`settled`，遵从 pipeline D2.4）；**异步 `dispatch` 管线节点不在本 change 范围**（需另立裁决，勿另行补 adapter 取证映射绕过 D2.4）。按 D1.5 宿主/绑定模型实现（`S0` 不占槽须先实测确认 `slotBusyHolders`；控制路由到活动子执行体；状态聚合不暴露节点标识）；红灯后停止派发 + 选项甲出口；**重派由 front 显式发起**（新 `submit` ⇒ 新 handle/新 generation；预算只计 front 任务级）。B-2 同时验单槽/worktree 互斥、V05「下游未派发」硬证据。
5. **Phase B 后（D10 批）**：front 旧消费面退役与 ADR 消费面逐份修订。
6. **零 diff 面（不得动）**：`prompts/front.md`、`opencode.jsonc`、`plugins/delegate.ts`（5 工具）、`tests/fixtures/front-boundary-allowlist.json`（基线不增）、边界 ADR、D12 五工具闭集。

## 6. 签批与遗留处置（2026-12-29）

- **用户签批 ADR v3 修订**：2026-12-29 用户选择「选 A 签批 ADR v3」→ 修订批（commit `0ea9dd3`）通过；下一步交 planner 重写 `openspec/changes/front-pipeline-orchestration/{proposal.md,tasks.md}`（AC 由 V01–V10 派生）→ 之后切 builder 重走 P0。AC 编号定稿后由 architect 回填 ADR `AC 映射` 行。
- **commit `2bd44d8` 混入 2 个无关文件**：用户裁决「选 A：保留并在后续说明/记录中注明」（`commands/issue-to-improvement.md`、`scripts/lesson-mining-submit-issue.py`，标签改名）——不 revert，此处留档。
