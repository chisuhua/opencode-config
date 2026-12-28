# front 切换批 · 治理面审稿留档（ADR-build-side-orchestration D12 / AC-8）

> **日期**：2026-12-26（2026-12-27 接手会话补闭合）｜**起草**：architect（治理面批，与 builder 机制面**同批落**）｜**状态**：oracle BLOCK 已逐条闭合；critic 第 3 轮（用户批准）见 §3 —— **其 3 SHOULD_FIX + 3 NITS 已于 2026-12-27 全部闭合（证据见 §3.3）**
> **真源**：`docs/adr/ADR-build-side-orchestration.md`（D12/D13）、`docs/adr/ADR-front-user-interface-boundary.md`、`docs/front-user-interface-contract.md`（D2/D3 唯一权威命名处）
> **切面配方**：`.rddf/reviews/front-switch-readiness.md` §5｜**计划**：`.rddf/plans/build-side-orchestration-task5-p1.md`（Task 5 = 工具层接线/切换）
> ⚠ **本批不宣称 D12 readiness**：AC-1/AC-2/AC-3、V02/V04、V20–V27 保持未勾。

---

## 0. 一句话结论

治理面三件套（`prompts/front.md` / `prompts/plan.md` / `tests/config-guards.test.ts`）已按「**异步面 D3 现行 / 同步面未切**」重写并经 oracle 审稿（BLOCK）逐条闭合；**机制面与消费面属 builder 段**，与本批**同提交**落盘（同批原子性见 §5）。

---

## 1. 意图检查点处置记录（ADR-role-session-identity 审查链前置）

| 项 | 处置 |
|---|---|
| 意图是否已定 | **已定**（可判定陈述见 §2），无需 metis 先行 |
| 是否存在 ≥2 种合理解读 | **有 2 处，已由用户裁定**（见下表）⇒ 本批按裁定读法执行，未自造 |
| 问过用户什么 | ① 切面批是否含同步 `delegate` 面 ⇒ 用户选 **B2（不含）**；② ② 治理面审稿预算归哪个 change ⇒ 用户选 **D-②（并入现有 change + 批准第 3 轮 critic）** |
| 意图陈述原文 | §2 |

---

## 2. 意图陈述（可判定）

**要解决的问题**：front / plan 两个 agent 的**治理面**与**已落地并被测试钉住的 D3 runtime** 一致 ——
① 异步派发面（`dispatch`/`sessions`/`suspend`/`cancel`）= 已切 D3、**现行**（入参 = 用户级载荷；出参 = D3 形状）；
② 旧 reason 码、用户可见 `resume`、front 侧的 `scope`/类选择/`base`/`goal_key` 选择必须从**现行**规则退役；
③ **同步 `delegate` 面未切**（仍按既有 Accepted ADR 的 legacy outcome 口径）⇒ §八 必须显式区分「已切（现行）/ 未切（目标态）」，不得把目标态写成现行；
④ D13.1 的破坏性变化（对 `suspended` 的 `cancel` = 真终止）与 ADR:245⑤ 的**事前**迁移说明义务必须写透。

**范围边界**：本批**只改治理面**（3 文件）；不改 `lib/**` 与 `plugins/**`（机制面归 builder，同批提交）；不改已签批 ADR 正文（D10 消费面修订 = 下一批）；不改同步 `delegate` 面（依据 ADR:252「宿主证据提供方未落地 ⇒ 不得宣称已闭合」）。

---

## 3. 审稿记录

### 3.1 oracle（第 1 轮）—— `治理面判定: BLOCK`

**审查域**：治理面（`prompts/**` + `tests/config-guards.test.ts` 命中 `.rddf/config/governance-paths.json`）。判定行原文：`治理面判定: BLOCK`。

**逐条闭合**（finding → 处置）：

| # | finding（oracle） | 处置 |
|---|---|---|
| 1A-1 | `cancel` 的 `rejected` 有多种成因（未占槽幂等 / 授权归属拒绝 / 停机证据不足带 `forcedAvailable`），治理面一律当「停机证据不足」⇒ 诱导误 `force` | **已闭合**：`prompts/front.md` §2.2 第 3 步改为按 `forcedAvailable` 分支（**只有**带 `forcedAvailable: true` 才是「证据不足 + force 出口可用」；其它 `rejected` 一律**不加 force**）；§六 新增对应两行 |
| 1A-2 | `unknown` 被写成「没有终止、没有让出工作目录」⇒ 与契约「partial cancel ⇒ `unknown`」矛盾 | **已闭合**：§2.2 第 3 步与 §六 改为「**不可判**（可能已发生部分取消动作 ⇒ **不等于「确定没终止」**）⇒ 先只读 `sessions` 复查，未明前不派新任务、不 force」 |
| 1A-3 | `succeeded` 一律写成「不表示已停机」（与「非 force succeeded = 已暂停/已终止」自相矛盾）；且风险字段名写错（`verification` → 实为 `riskText` + `envelopeVerification`） | **已闭合**：§3.3 A 分写「非 force `succeeded` = 已暂停 / 已确认停机并让出工作目录」与「force 放行的 `succeeded` ⇒ **不表示已停机**（带风险文案，`envelopeVerification` 为 unknown）」；§六 同步 |
| 1A-4 | `state` 映射未披露：`idle` 映射为 `accepted`、**正常跑完一轮不会自动变 `terminal`** ⇒ front 会干等或误报 | **已闭合**：§3.3 A 明写「`accepted` 是『已受理但还没在跑』的合集」「**不得等 `state` 变 `terminal` 才判完成**」「不得把 `accepted` 一律说成还在排队」；§八「D3 status 取代」保持一致 |
| 1A-5 | `sessions` 出参外层是 `{tasks:[...]}`、支持单任务查询；`summary` 不是后端汇报文本 | **已闭合**：§3.3 A 写明外层形状 + 可选 `task_handle` 单查 + `summary` 的真实含义 |
| 1A-6 | handle **格式非法**返回 `rejected` + `task_handle_invalid`（不是 `unknown`） | **已闭合**：§六 拆成两行（格式非法 ⇒ 重取 handle；跨会话/未知/过期 ⇒ `unknown` ⇒ 交用户协调） |
| 1A-7 | §八「禁止 build 内部编排字段（列了 8 个）… 不在此枚举」自相矛盾；§八「出参只有 `result` 与 `state` 枚举」与实际字段不符 | **已闭合**：§八 提交口径改为「**禁止** build 内部编排字段（它们不在 schema 内，见 D12/D6 影响矩阵；**不在此枚举**）」；§八 时态条改为「出参只取契约枚举（`result` ∈ …；`state` ∈ …）」 |
| 1B-1 | `plan.md` 硬规则 2 仍教「拒绝信息给出占槽者 session id / `owner=front` / 照常 `suspend` 它」⇒ D3 下不可执行 | **已闭合**：`prompts/plan.md` 硬规则 2 改为**分面读**（同步面报错含占槽者信息；异步面 `dispatch` 被拒不抛错、`reason` 是用户级粗粒度串、**不含**占槽者身份、名册里没有 ⇒ 交用户协调、**不要盲试**） |
| 1B-2 | `plan.md` 交回三问仍教「读 `sessions` 看到 `running=false`」/「不必等 `state=idle`」⇒ D3 无此字段/状态；且被 AC12 逐字钉住 | **已闭合**：`plan.md` 交回三问改 D3 口径（「**没有** `running` 布尔字段、状态枚举里也没有『空闲』这一档 ⇒ 不要按布尔值或某一档状态判完成」）；**同批改守卫**：`tests/config-guards.test.ts` 的 AC12 改为退役旧判据 + 钉新口径；AC2 同样改口径（只禁**异步面 bullet**里的旧判据 —— 台账 `pair.json` 的 `state=idle` 仍是合法表述） |
| 1B-3 | `front.md` §2.1「`sessions` 只列当前仍存在的后端（被删的会消失）」⇒ D3 列的是持久化记录，被删后**仍在名册**呈 `unknown` | **已闭合**：§2.1 该 bullet 改写为「列的是**持久化的任务标识记录**（按 TTL 保留）⇒ 后端被外部删除后**仍在名册**、状态 `unknown`」 |
| 1B-4 | `front.md` §4.3 仍无条件提议「可以继续上次那个 session」 | **已闭合**：§4.3 限定为「**同步面**可…（⚠ 仅限**未被终止**的条目：已 `cancel` 成终态的**不可续接**）」 |
| 2-1 | 「异步无 resume 入口」被写成「已暂停任务**无法恢复**」⇒ 与 ADR:160「旧 resume 能力在旧路径保留期内按旧入口」矛盾 ⇒ 教 front 谎报能力 | **已闭合**：§2.2 改为「异步面**内**没有恢复入口，但**暂停 ≠ 立刻不可恢复**」——未终止（非墓碑）的已暂停任务仍可经**同步面 `delegate` 的 `resume_session`** 续接（须补齐同步简报必填字段、沿用原登记信息）；并给出**两个知情选项**（带上下文续接 / 另派新任务，不替用户拍板） |
| 2-2 | 真正不可逆点是「对已暂停任务 `cancel`」（墓碑 ⇒ 连同步续接也拒），不是 `suspend` | **已闭合**：§2.2 与 §六 均把不可逆点改为「对**已暂停**任务 `cancel`」；§八 控制纪律保持「force succeeded 不表示已停机」 |
| 2-3 | 迁移说明义务时点写反（事后通知）⇒ ADR:245⑤ 要求**事前** | **已闭合**：§六 新增「**事前**」两行（① 调 `suspend` 前 / 用户想「稍后继续」时；② 准备对已暂停任务 `cancel` 前 ⇒ 明示「之后连同步续接也会被拒、永久不可续接」） |
| 2-4 | runtime 工具 description 在同屏**反方向**教（「只想切走、稍后继续 ⇒ 用暂停」） | **移交 builder 段**（机制面）：`lib/delegate-async.ts` 的 `suspend`/`cancel` description 必须同批改写（见 §4 M-2）；**同批加守卫**（AC10-⑤ 扩展到 `suspend`/`cancel` description 的断言） |
| 3A | `replace` → `replaceAll` 稀释了判别力（单点改门槛一个「且」仍假绿） | **已闭合**：AC-B1 与 Task5 判别力用例改为「**锚定门槛句的合取链**（该行必须 `build 侧编排 ADR … 且 … adapter 功能对等 … 且 … 双协议 contract test 通过`，且不含「或」）+ **单点**变异（`adapter 功能对等**且**双协议` → `**或**`）」；`replaceAll` 已撤 |
| 3B-1 | AC10-⑤ 的 `dEnd` 锚点找错（源码用 shorthand `input,` 而非 `input:`）⇒ 切片混入 `execute` 代码 | **已闭合**：AC10-⑤ 改为**读运行时 description**（`dispatchD3ToolDefinition({}).description`）⇒ 免疫源码排版/形参名变化；`:1775` 的形态守卫仍按源码切片（其锚点在 `input:` 上，位置不变） |
| 3B-2 | 覆盖面漏钉（`suspend`/`cancel` description、旧码负向只认 `reason:"…"` 字面、表 A 手抄无派生守卫） | **已闭合（部分随机制面）**：AC10-⑤ 扩展到 `suspend`/`cancel` description；**新增**「§3.1 表 A 字段集/必填集 == `dispatchD3ToolDefinition` schema」派生守卫（含「删一行 / 选填翻必填」判别力）；旧码负向改为钉**正向行为规则锚句** |
| 3C | 同批原子性账面漏项（棘轮 / AC14·15·18 / 多份清单锚点 / 两个测试文件钉 legacy 注册名） | **已闭合（治理面侧）**：棘轮 `role_class` 11 → **5**（基线值）、`worktree` 3 未增 ⇒ 绿；AC14/AC15/AC18 已绿（front.md 保留「旧码已退役」与「不要反复重试」「多实例」等措辞，**不是**把旧码当现行）；其余项**移交 builder 段**（§4） |
| 中-1 | `plan.md` 选类块未标面 | **已闭合**：选类标题加「⚠ **仅同步面 `delegate` 适用**；异步面 `dispatch` 恒为 `builder`」 |
| 中-2 | `front.md` §3.1 `idempotency_key` 约束漏字（校验器拒绝**任何位置**的空白/控制字符，含内嵌空格） | **已闭合**：改为「1–128 字符、**不含任何空白 / 控制字符**（含内嵌空格）」 |
| 中-3 | 改 `plan.md` 交回三问会触发 AC7（反引号标识符白名单）/ AC8（`state=` 值域） | **已闭合（规避，不扩白名单）**：新句只用 `known` 内已有标识符（`sessions`/`running`/`rddf`/`feedback`/`list`/`last_assistant_text`/`HANDOFF`），且不写 `state=`/`outcome=` 赋值形 ⇒ AC7/AC8 无需改动 |
| 低-1 | 棘轮基线 5→4 收紧（可选） | **不做**：本批 `role_class` 计数为 5（未低于基线）⇒ 无「基线下降后收紧」的触发条件 |

### 3.2 critic（第 3 轮 · 用户批准）—— 见 §3.3

> ⚠ 本轮为该 change 的**第 3 轮** critic（用户 2026-12-26 明确批准；见 §1 裁定表）。

### 3.3 critic（第 3 轮 · 用户批准）—— `APPROVE_WITH_CONDITIONS`（mergeable: yes / scope_exceeded: false）

**判定**：未发现架构级 BLOCKER（不代表没有）；治理面与 ADR D12/D13.1/D13.2 / front-contract v3 的已核对面一致；D13.1 事前迁移说明义务已落位（front.md:72 + §六事前两行）。

**SHOULD_FIX（3）—— ✅ 已闭合（2026-12-27 接手会话，architect）**：
1. `prompts/front.md` §2.2 括注：把「多实例 ⇒ 表现为 `unknown`」改为「可能表现为 `unknown`（不可判）或 `rejected`（证据不足，可能带 `forcedAvailable`）⇒ 一律按第 3 步分支判读，不按部署形态预判结果」（runtime：严格模式非 force 停机证据不足可回 `rejected`+`forcedAvailable`；`unknown` 只对应 `foreign_instance` 等不可判源）。
   - ✅ **已闭合**：`prompts/front.md:56` —— 括注改为「⚠ **无法确认停机的情形（如多实例部署）⇒ 可能表现为 `unknown`（不可判）或 `rejected`（证据不足，可能带 `forcedAvailable`）⇒ 一律按第 3 步分支判读，不按部署形态预判结果**。」
     ⇒ **runtime 核对**：`lib/delegate-async.ts:3672-3673`（`forced_available` ⇒ `rejected` + `forcedAvailable: true`）、`:3675`（`foreign_instance` ⇒ `unknown`）、`:3625`（suspend 侧 `foreign_instance` ⇒ `unknown`）⇒ 新措辞与映射一致，**不再按部署形态预判结果**。
2. `prompts/front.md` §3.3 A + `prompts/plan.md` 硬规则 3：「要拿交付结论 ⇒ 走同步面 delegate」对**已异步派出的任务不可执行**（`delegate` 是 submit+wait，**没有**对既有 handle 取回 D2 信封的入口）⇒ 改为「已用异步面派出的任务：以 `sessions` 的 `state`/`summary` 与 §4.1 台账、工程侧证据判进展；今后要当场拿交付结论的任务 ⇒ 派发时就走同步面 delegate（B）」。
   - ✅ **已闭合**：`prompts/front.md:156`（§3.3 A `state` 行）、`prompts/front.md:161`（§3.3 A 末行）、`prompts/plan.md:129`（硬规则 3）三处同口径改为「**已用异步面派出的任务 ⇒ 以 `sessions` 的 `state`/`summary` 与（front 侧 §4.1 台账 / plan 侧 `rddf feedback`）工程侧证据判进展；今后要当场拿交付结论的任务 ⇒ 派发时就走同步面 `delegate`（B）**」⇒ **消除「对既有 handle 取回交付结论」这一不可执行指令**。
3. `prompts/front.md` §八 门槛句：把「宿主证据提供方落地」从「D12 前置」里拆出，补齐 D12 真正前置（用户级输入编译、`task_handle` 持久化另案结论落地）+ D13.2 前提（宿主证据提供方落地）—— 否则按现文四项即会过早宣称切换达标（方向放宽）。
   - ✅ **已闭合**：`prompts/front.md:256` —— 门槛句改为「…**且** D12 前置（用户级输入编译、`task_handle` 持久化另案结论落地）**与** D13.2 前提（宿主证据提供方落地）—— 宿主证据提供方**尚未落地** ⇒ 同步面**保持旧路径**」。
     ⇒ 守卫兼容：`tests/config-guards.test.ts` 的 AC-B1 门槛合取链（`build 侧编排 ADR` **且** `adapter 功能对等` **且** `双协议 contract test 通过`、整行无「或」）与「宿主证据提供方\*\*尚未落地\*\*」断言仍绿（`bun test tests/config-guards.test.ts` ⇒ 184 pass / 1 fail，唯一 fail = 机制面 AC10-⑤，见 §4 M-1b，**非本批**）。

**NITS（3）—— ✅ 已闭合（2026-12-27 接手会话，architect）**：

- `prompts/plan.md` 表格 suspend 行：「不再保留『之后可 resume』语义」补限定「异步面内」（与硬规则 4 / front.md:71 对齐）。
  - ✅ **已闭合**：`prompts/plan.md:57` —— 「⚠ **异步面内**不再保留「之后可 resume」语义」。
- `prompts/plan.md` 硬规则 2：「跨会话 suspend/cancel 只会回 `unknown`/`rejected`」收紧为 `unknown`（跨会话；格式非法才 `rejected`）。
  - ✅ **已闭合**：`prompts/plan.md:128` —— 「跨会话 `suspend`/`cancel` 只会回 `unknown`（**格式非法**才回 `rejected`）」。
    ⇒ **runtime 核对**：`lib/delegate-async.ts:3472-3473`（handle 格式非法 ⇒ `rejected` + `task_handle_invalid`）、`:3504-3505` 与 `:3534`（跨会话 / 未知 / 过期 ⇒ `unknown`）⇒ 措辞与映射一致。
- `prompts/front.md:72` / `prompts/plan.md` 硬规则 4：补半句「`cancel` 对任何状态皆终态不可逆；D13.1 新增的是已暂停态同样可被终止」。
  - ✅ **已闭合**：`prompts/front.md:72`、`prompts/plan.md:130` —— 两处同口径补「⚠ **`cancel` 对任何状态皆**终态、不可逆**（D13.1 新增的是「**已暂停态同样可被终止**」——此前暂停态无法真正终止）」。
    ⇒ **真源核对**：`docs/adr/ADR-build-side-orchestration.md` D13.1（目标态 D3 控制路径的授权重验预期状态集 = `{active, dispatching, suspended}`；`idle` 一支不变 ⇒ backlog `cancel-idle-tombstone` 未闭合）。

**critic 已核对的正向点（摘）**：§2.2 第 3 步 `forcedAvailable` 分支 / `unknown`=不可判 / 非 force 与 force `succeeded` 分写 / `task_handle_invalid`、§3.3 A 的 `accepted` 合集与「正常跑完不自动 terminal」、§六 两行事前迁移说明、§八 分面时态——与 runtime 映射一致；「异步面恒 builder」与 `compileUserSubmit` 缺省一致；墓碑无出边守卫三处门已落地。

---

## 4. 机制面 / 消费面移交清单（builder 段 · 与本批同提交）

> ✅ **2026-12-27 回填（切面批已落地 `f1efb58`；drill 收口 `e17cb69` / `33f3b7c` / `0c1cf96`）**：
> - **M-1a..M-1d / M-2a..M-2c / M-3a..M-3f / M-4 已随 `f1efb58` 落地**（注册面 4 个 `*D3ToolDefinition` / D3 description 清话术 / 注释块 / 测试 / 消费面 / 锚点重切）；**M-5** 经核实无需 diff（`opencode.jsonc` 能力投影逐字不变）。
> - **回滚清单新增 edit 已登记**：`build-side-orchestration.json` 增 `plugins/delegate.ts`（1 条）+ `tests/delegate-tool.test.ts`（1 条）—— 实证：清单 `edits` 路径统计（`lib/delegate-async.ts` 32 / `tests/config-guards.test.ts` 6 / `tests/README.md` 3 / `plugins/delegate.ts` 1 / `tests/delegate-tool.test.ts` 1 / `.gitignore` 1）。
> - **M-4 的 drill 结果**：5 份清单回填 `last_drill` 转 `active`（含 ②-soft 后的 `role-class-write-set`）；`delegate-knowledge-delivery`（G2）保持 `proving`（有向分层债务，债文件 `.rddf/rollback/debt/delegate-knowledge-delivery.json`）；`delegate-slot-kernel`（G1，4 条）保持 `proving`（互锁未裁）。

### M-1 机制面（`lib/**` + `plugins/**`）

| # | 落点 | 动作 |
|---|---|---|
| M-1a | `plugins/delegate.ts:4-8,17-20` | 导入/注册切到 `dispatchD3ToolDefinition` / `sessionsD3ToolDefinition` / `suspendD3ToolDefinition` / `cancelD3ToolDefinition`（工具名仍是 5 个不变；**同步 `delegate` 面不动**） |
| M-1b | `lib/delegate-async.ts:3768-3769` | 清 D3 dispatch description 的过渡话术（`旧路径的基线（base）、verifier 取证基线与续接（resume）…`）⇒ **新 AC10-⑤ 断言其不含 `base`/`verifier`/`resume`** |
| M-1c | `lib/delegate-async.ts:3843-3844`（`suspend` description）/ `:3895`（`cancel` description「只想切走、稍后继续 ⇒ 用暂停」） | 改写为 D3 口径：**声明「异步面不含恢复（resume）入口」**（suspend）、**声明「不可再续接」**（cancel）、**删掉「稍后继续 ⇒ 用暂停」**（cancel）⇒ **新 AC10-⑤ 断言这三处** |
| M-1d | `lib/delegate-async.ts` 的「当前未注册 / 旧形状 = 当前注册面」注释块（:1248-1256、:3682-3696） | 同步为「已切 D3」口径 ⇒ **其文字是回滚清单 `build-side-orchestration.json` 的 `find` 锚点 ⇒ 同批重切** |

### M-2 机制侧测试

| # | 落点 | 动作 |
|---|---|---|
| M-2a | `tests/front-d3-tool-surface.test.ts:192-206` | 反向守卫改写：注册期望 = 4 个 `*D3ToolDefinition` + `delegateToolDefinition`；删除「注册面不含 D3」这条旧断言 |
| M-2b | `tests/delegate-tool.test.ts:950-961`（AC11） | 同样硬编码 legacy 工厂名 ⇒ 同步改 D3 工厂名 |
| M-2c | `tests/delegate-async.test.ts` 的 AC14（:2991-3001）/ AC18（:1419-1427） | 两者的 **usage.md 侧**断言随 `docs/front-delegate-usage.md` 迁 D3 后同步改写（front.md 侧已由 architect 闭合）。⚠ **AC12/AC13 与 162 条 legacy 用例逐字不动**（ADR:255） |

### M-3 消费面

| # | 落点 | 动作 |
|---|---|---|
| M-3a | `docs/front-delegate-usage.md` | 旧 reason 码（`wait_no_op`/`slot_already_released`/`foreign_instance`/`pinned`/`degraded_no_evidence`）与 `resume_session` 语义 ⇒ 改 D3 口径（与 §2 的新措辞一致） |
| M-3b | `docs/front-delegate-architecture.md`（`scope`×31 / `session_id`×5 / `resume_session`×5 / `goal_key`×2） | 同上 |
| M-3c | `docs/front-delegate-testing.md`（`scope`×6 / `goal_key`×1） | 同上 |
| M-3d | `openspec/changes/build-side-orchestration-adr/design.md:3,10` | v2 口径 → v3（D13.2 已落地） |
| M-3e | `.rddf/reviews/front-switch-readiness.md` | §0 结论 + §4.1（G-1 已落地，`71bc615`）+ §5（切面状态）+ §7（drill 回填） |
| M-3f | `.rddf/plans/build-side-orchestration-task5-p1.md:36,112` | v2 口径标注（「已被 D13.2 取代（v3）」；**不改写历史决策**） |

### M-4 回滚清单锚点重切（实测 6 份红）

| 清单 | 失效 `find` |
|---|---|
| `front-user-interface-boundary.json` | 3 处：§八 整段（find 形如旧 §八）、AC-B1..B4 守卫块、Task5 守卫块 |
| `delegate-slot-kernel.json` | 6 处：旧 §2.2 整块、§六 旧 3 列行、`plan.md` 旧引言 + 2 列表、`import { dispatchToolDefinition } …` 导入行、`:1775` 旧形态守卫块、AC10-⑤ 旧尾部 6 行 |
| `build-side-orchestration.json` | 因 M-1b/M-1d 改动而失效（其 `find` **逐字包含**那段过渡话术 + 「当前未注册」注释）⇒ **同批重切**；并**新增 `plugins/delegate.ts` 回滚 edit**（D3 注册切回 legacy）—— 否则回滚该机制会删掉 `lib/delegate-async.ts` 里的 D3 实现却留下插件 import ⇒ 加载即坏 |
| `delegate-knowledge-delivery.json` / `governance-paths-config.json` / `plan-delegate.json` / `role-class-write-set.json` | 实测 `find` 命中 0 次 ⇒ 逐份重切 |

⚠ **锚点形态约束**（ADR:164 + `tests/rollback-manifests.test.ts`）：每块 `find` ≤ `maxLen`（默认 2894）且**恰好命中 1 次**；**禁**整文件快照恢复；**禁**抬高 `maxLen` 绕守卫（`FIND_SHAPE_BASELINE` 钉着各清单的 `sep`/`pipe`/`maxLen`）。新 §八 比旧 §八 长 ⇒ 必须**分块**。

⚠ **清单内容实质改动 ⇒ V8 流程**：撤 `last_drill` 退 `proving` → 隔离副本 drill PASS → 回填 `last_drill{sha, at, result, content_hash}` 转回 `active`（两提交模式）。

### M-5 已核销（**不改**）

- `opencode.jsonc` 能力投影：工具名与权限动作名（`delegate` / `delegate_dispatch` / `delegate_sessions` / `delegate_suspend` / `delegate_cancel`）均未变 ⇒ `capability:front` 投影**逐字不变** ⇒ AC23 守卫（配置派生比对）仍绿 ⇒ **本批无需 diff**。

---

## 5. 同批原子性（切面必须同提交）

| 边界 | 内容 |
|---|---|
| 真实原子性边界 | **切面**（注册面 + `prompts/front.md` §八 + `prompts/plan.md` + `opencode.jsonc` + 守卫对照表）同批翻转；G-1（契约 v3 内部）与 G-4（机制原子）**已各自先行落地**（`71bc615` / `d620369`） |
| 当前工作树状态 | 「治理面已切 / runtime 未切」⇒ 中间态**有意红**：1 项守卫（AC10-⑤，待 M-1b/M-1c 清话术）+ 6 份回滚清单锚点（待 M-4 重切）+ 2 项**负载假红**（AC10④ 与 commit-gate 活体，单跑即绿） |
| ⚠ 活窗口 | `opencode.jsonc` 的 front agent 以 `{file:./prompts/front.md}` **实时读工作树** ⇒ 在 M-1a 合入前，**新开的 front 会话会读到新治理面 + 旧 runtime**（照新载荷调旧工具 ⇒ 被 schema 拒）。⇒ **同批原子提交 + 期间不开放 front 会话**；若必须并行使用 front，先把 `prompts/front.md` 暂存回 `HEAD` |
| 两提交模式 | ① 切面提交（机制面 + 治理面 + 消费面 + 锚点重切 + registry 退 `proving`）→ ② 隔离副本 drill PASS → 回填 `last_drill` 转 `active` + readiness §7 更新（`chore(rollback): … drill 收口`） |

---

## 6. 待用户裁定 / 未闭合项

| # | 项 | 状态 |
|---|---|---|
| 6-1 | **`delegate-slot-kernel` 组清单的独立 drill 结构性互锁**（它删 `lib/delegate-async.ts`，而幸存 `tests/front-d3-tool-surface.test.ts` 等仍 import 它 ⇒ 副本必红；共享 `delete` 与 `build-side-orchestration` 互锁）—— 本批**必须**改它的锚点（否则清单测试红），但改后**无法**靠重跑独立 drill 恢复 `active` | **待裁定**：① 按退役顺序/绑定关系裁定与 `build-side-orchestration` 联合回滚或组清单边界修订（另走裁决）；② 本批走「撤 `last_drill` → 退 `proving` → 能跑的清单 drill PASS 回填转 `active`；跑不了的 `delegate-slot-kernel` **如实保持 `proving`** 并在 registry notes / runbook 登记债务与后续退役约束」。**不**允许改锚点却保留旧 `last_drill`（V8 必红） **（2026-12-27 更新：已按 ② 执行 —— 4 条 entry 退 `proving` + `last_drill` 缺失；① 路仍待裁）** |
| 6-2 | 同步 `delegate` 面的 D2 信封切换 | **阻塞于**「宿主证据提供方」未落地（ADR:252）⇒ 本批不做（B2），属另案 |
| 6-3 | 旧 ADR 消费面修订（D10 逐份）+ `lib/front-contract.ts` 共享核心归属 | 属**下一批**（architect；`ADR-front-contract-details` 的 V05 第三分句必须随之改写 —— D10 已明文要求） |
| 6-4 | `scripts/model-catalog-check.ts` 报告拆分（local-declared vs upstream-catalog） | 独立小单（`scripts/**` 属治理面 ⇒ architect），任意时段插空 |
| 6-5 | **G2 `delegate-knowledge-delivery` 的分层债务**（drill FAIL：`lib/delegate-async.ts:96-102` import 被删载体 `delegate-commit-attribution.ts`） | **已登记债务**（`proving` + 无 `last_drill`；结构化债 M10 批迁入 `.rddf/rollback/registry.json` 的 `proving_debt`（`kind:"upstream_consumer"`、`retirement_requires:["build-side-orchestration"]`），旧债文件 `.rddf/rollback/debt/delegate-knowledge-delivery.json` 随该批清理；评审真源 `.rddf/reviews/rollback-proving-review.md`（epoch 1）；退役 runbook = README 第 9 条）。判定依据：oracle 咨询（2026-12-27，G3→②-soft / G2→① 强化版） |
| 6-6 | **G3 `role-class-write-set` ②-soft 收窄**（显式 `builder` ≡ 缺省；非 `builder` 才硬拒） | **已落地并 drill PASS 转 `active`**（`33f3b7c` / `0c1cf96`）—— 口径：G3 退役 = schema 去 `role_class` + 非 `builder` 硬拒 + 显式 `builder` 视为缺省 |
