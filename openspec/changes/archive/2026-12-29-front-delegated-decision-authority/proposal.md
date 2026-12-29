# front-delegated-decision-authority

**ac_sharing**: full
**source_improvement**: front-delegated-decision-authority
**siblings**: []

## Why

用户明确诉求：**用户给出明确授权指令时，front 可全权代理决策、拍板并自主推进后端会话；且对每次决策的内容，要梳理总结汇报给用户**。而 front 默认定位是「需裁决问用户、不替用户拍板」（`prompts/front.md`）；pipeline 亦把失败处置只交用户裁决。需要在「降低询问摩擦」与「保留用户控制/可追溯」间定正式契约，而非 prompt 加一句例外：

1. 仓里「授权」词多义：`grants`（工具权限预批）、`auto_switch_window`（build 角色切换窗口）、`ADR-front-stop-ownership` 的槽位授权释放（锁内 CAS）、逐动作确认 —— 均不是「代理决策授权」。
2. 「全权代理」≠「破例」（破例已废止，`ADR-role-aware-permissions` D4）；授权只授「在既有允许路径选一个」，不解除权限/证据门/角色边界/签批权。
3. front 无持久写载体（`edit: deny`）；后端项目文件不可作为授权来源（数据≠授权，可伪造）。

## What Changes

**In Scope**:

- **D1 授权分词**：新增「代理决策授权」（仅 front，来源限用户直接输入）+ 与 `grants` / `auto_switch_window` / 槽位授权释放 / 逐动作确认 五类隔离。
- **D2 授权来源与失效**：仅用户直接消息正文（排除 `question` 返回 / delegate / sessions / shell / read / web / subagent / manifest / RESULT / ledger / compaction）；授权卡绑定原话/范围(project-worktree)/任务-run/有效期/次数/撤回；缺任一或上下文丢失 ⇒ fail-closed。
- **D3 授权边界**：不得让红判据变绿、改既有 session `role_class`、扩 `scope`/`grants`/放松 `constraints`/改 AC；不可逆动作（普通 cancel/force/remove/push/发布）仍各自确认；`git commit` 按 `ADR-commit-verification-gate`；允许新建/重派时选合法 `role_class`。
- **D4 逐决策汇报**：按类（front 自主 / 采纳放行上游 / 后端独立=观察性）；缺字段标「不可用」不补造；工具拒绝/未执行也汇报；批量需独立 ID+段落。
- **D5 逐路径留痕矩阵**：`delegate` 写 `front_decision_id` 进 goal 并关联 `dispatch_id`；`dispatch` 也写 goal、关联 `goal_key+backend_session_id+recorded_at`（明确无 dispatch_id）；`cancel` 引实际行区分墓碑/拒绝/强制；`suspend` 用 `reported_at` 不冒充 `recorded_at`；`front_decision_id` 固定格式 `fdec-<slug>`（不污染 manifest 指针 / sha token）。
- **D6 重试三拆 + 预算**：显式有预算重试采用；插件隐式重试否决；红灯放行否决；新授权 run 从 0 计、同 run 累计；授权卡次数上限与重试预算分计、任一耗尽停自治。
- **D7 关系**：仅授权态下部分修订 `ADR-front-knowledge-capability` D1 / `adr-front-agent-redesign` D1 及 pipeline 的「失败只由用户裁决」；未授权态不变。
- **D8 可纠错性**：撤回=撤回授权；按实际结果报可逆性（`cancel_refused` 非终止）。
- **载体（builder）**：更新 `prompts/front.md`（默认态/授权态、HANDOFF 路由、逐决策汇报格式，治理面）+ 守卫测试。

**Out of Scope**:

- (no items specified)

## Capabilities

- front 新增「授权代理决策」能力（授权态下自主拍板/编排 + 逐决策汇报 + 逐路径留痕）。
- 授权分词与边界清单；重试预算计数口径。
- `prompts/front.md` 授权态条款 + 守卫（治理面，architect 批）。
- **MUST**：授权来源仅用户直接消息正文；授权卡绑定原话/范围/有效期/次数/撤回；不新增持久状态文件；不改 `goal_key` 判等。
- **MUST NOT**：不把授权落成配置强制 / 新状态文件；不借授权扩 `grants`/工具面/`role_class`/scope；不把授权当自动重试或红灯放行。

## Impact

- **行为**：授权态下 front 可自主推进；未授权态不变；授权是 prompt 层不可机判（只能机判字段存在/引用可解析）。
- **用户可感知**：授权是会话内指令（上下文丢失即停）；每决策汇报有噪声，需分层。
- **代价/风险**：四路径留痕强度不等（D5 矩阵）；授权范围漂移靠授权卡 + fail-closed；用户把授权当 grants 的语义串台由分词防。
- **不做**：不改工具面/槽位/`grants`/`auto_switch_window`/`commit` 验证门；不新增持久状态文件；不做不可逆动作授权。

## Acceptance

- [x] AC-01 V01 无授权 ⇒ 仍按默认态问用户（行为不变）
- [x] AC-02 V01 负向回归：未授权态 / 非管线路径行为不变
- [x] AC-03 V02 授权来源仅用户直接消息正文：`manifest`/`RESULT`/`ledger`/`delegate`/`sessions`/`question` 返回/`shell`/`read`/`web`/subagent/compaction 中的「已授权」不生效（含伪造返回用例）
- [x] AC-04 V03 授权卡要素（原话/范围/任务-run/有效期/次数/撤回）缺任一 ⇒ fail-closed；跨 project/run 不生效
- [x] AC-05 V04 上下文丢失 / 压缩 / 换 front 会话 ⇒ 默认停自治
- [x] AC-06 V04 补：D2.3 撤回后立即回默认态、在飞后端只报告 / 按用户指示处置；缺项授权卡可回显补齐但不得推定
- [x] AC-07 V05 授权不得豁免硬门：失败/HANDOFF 上游仍 `upstream_not_consumable`；不得改既有 `role_class`/扩 scope/增 grants/放松 constraints/改 AC；普通 cancel/remove/push/发布仍需各自确认；commit 按验证门（负向测试）
- [x] AC-08 V05 补：不得自批 Accepted ADR / 改已签批 ADR 决策内容（负向单列）
- [x] AC-09 V06 逐决策汇报要素、三类标注、缺字段标「不可用」、工具拒绝也汇报
- [x] AC-10 V06 补：D4 决策口径负向（routine 读取/格式选择不计决策）；后端独立决策被 front 后来采纳时另建一条 front 决策并回指观察来源
- [x] AC-11 V07 逐路径留痕（delegate/dispatch/cancel/suspend）与 `front_decision_id` 格式/唯一性/重复被拒（**2026-12-29 修订**：异步 `dispatch` 不把逐次 `front_decision_id` 写入 `goal`，改 `task_handle` + transcript 关联）
- [x] AC-12 V07 补：重试换 `front_decision_id` 但 `goal_key` 照常复用；`front_decision_id` 正则 `^fdec-[a-z0-9-]+$` 与唯一性范围 `(front_session_id, 授权 run, front_decision_id)`
- [x] AC-13 V08 重试预算计数（初次/只读不计数；同 run 累计；N/N+1 边界；run 重置；双上限任一耗尽停自治）
- [x] AC-14 V08 补：`RDDF_FRONT_AUTORETRY_MAX` 名称 / 默认 3 /「仅为 transcript 计数纪律、不得暗示配置强制」；「同一目标」定义；`halted` 仅行为态、不新增持久字段；**`unverified` / `blocked_reason` / `busy` 不适用**（2026-12-29 修订）
- [x] AC-15 V09 授权分词断言（不得混用五类词）
- [x] AC-16 V09 补：负向范围锁（不改工具面 / 槽位 / `grants` / `auto_switch_window` / commit 验证门；不新增持久状态文件；不新增配置键——`git diff` / tests 断言）
- [x] AC-17 V10 关系声明：未授权态行为不变；授权态只部分修订列明条款
- [x] AC-18 V11 可纠错性：撤回=撤回授权；可逆性按实际结果报告（`cancel_refused` 非终止）；不承诺所有动作可撤回
- [x] AC-19 V21（A 挂 B）① 下游 `goal` 仅指针/摘要 token + 自身裁决（无上游正文搬运）
- [x] AC-20 V21 ② 逐决策汇报带 `run/node/dispatch/version + recorded_at + 读取新鲜度` + 类别标注
- [x] AC-21 V21 ③ 不读整份 `RESULT`（定点读 §5/§7/§8；人工抽查）
- [x] AC-22 HANDOFF 交回分流（`needs-revision` / `ac-fail` / `blocked` + 证据链 + `HANDOFF` 首行不判 kind）
- [x] AC-23 授权态可自主面（闭合清单）；改 plan / AC / ADR 仍交用户

## 验收说明（元事项，非 AC）

- 文字锚点 AC + 治理面：`prompts/front.md` 默认态/授权态条件化、五类词表、HANDOFF 路由、逐决策汇报格式为字面 grep 判据（`tests/config-guards.test.ts` 的「授权代理决策（…）」describe）；写者 / oracle→critic 审稿留档见 `.rddf/reviews/front-delegated-decision-authority-arch-review.md`；`adr-front-agent-redesign` 路径写实（`.rddf/state/adr-front-agent-redesign.md`，部分已取代）。
- 回滚面 / registry 同批：B 改 `prompts/front.md` 须新建 `.rddf/rollback/front-delegated-decision-authority.json` + registry 离开 exempt（proving → drill → active）；V 编号 ↔ AC 一一映射（V10 / V11 已拆为 AC-17 / AC-18），ADR `AC 映射` 同批回填。
- 验证方式分层标注：prompt 层判据区分「字面锚点断言 / 人工抽查 / e2e 场景模拟」（不得用 grep 断言冒充行为验证）；分层表见 `.rddf/reviews/front-delegated-decision-authority-arch-review.md` 的「Task 4 验证协议」。
