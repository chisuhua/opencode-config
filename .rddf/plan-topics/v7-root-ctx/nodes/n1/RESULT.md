# RESULT — n1：现有派发通道盘点

> 范围：只测绘「本仓当前实际存在、能把工作派给另一个会话」的通道。不设计新机制、不评价好坏、不改任何实现。
> 类别标记：**【事实】** = 仓内可直接指认（配置 / 代码 / ADR 条文）；**【推断】** = 由多条事实推出、仓内无单条明文；**【建议】** = 仅供下游节点取舍，不是判定。

## 0. 判定口径

- 「通道」= 一条**能把一份工作交给另一个会话去执行**的机制（磁盘协作区算，因为它确实产生并行执行体；纯目录/分支准备不算，它是通道的**前置条件**）。
- 「写隔离语义」= 该通道对被派方**能写什么**的约束来源：`权限规则`（配置/会话级）> `scope+差集`（事后）> `协议`（无强制）> `无`。
- 「并发语义」= 同一时刻能否有两个执行体同时写同一工作树；判据只看**写者**，不看读者。
- 严重度标注：带稳定 token（slug 或 `path:line`），便于合成节点机械核对。

### 0.1 读取清单（本节点的全部依据面）

| 材料 | 取到的内容 |
|---|---|
| `opencode.jsonc` | 顶层五项 delegate deny（`:30-34`）；build / plan / front / plan-worker / title 的 `delegate` / `subagent` / `edit` / `skill` |
| `lib/delegate-core.ts` | `ALLOWED_AGENTS`（`:103-105`）、`PLAN_REF_ROOTS`（`:1321-1326`）、`validatePlanRef`（`:1358-1384`）、`CONSTANT_DENY`（`:48-81`）、grants 白名单（`:84-97`）、`scopeEditRules`（`:553-573`）、`slotOccupants`（`:160-186`）、返回字段契约（`:694-722`） |
| `lib/delegate-async.ts` | `claimSlot`（`:594-640`）单槽 + 租约（`:657-680`）；`dispatch` 立即返回（`:1204-1211`）；`plan_ref` 强制（`:1227-1232`） |
| `lib/role-lease.ts` | 独占集（`:283`）、租约拒绝文案（`:485`） |
| `plugins/subagent-contract.ts` | L1 硬门挂在 `tool.hook("execute.before")`（`:87-131`）、默认 `warn`（`:14`）、L2 不能拦（`:134-187`） |
| `scripts/agent-guard-rules.ts` | `GUARDED_AGENTS`（`:84`）= front + 五个只读 + plan-worker；`buildShellRules`（`:132-141`） |
| `docs/adr/ADR-plan-delegate-engineering-session.md` | D1（`:41-49`）、D2（`:51-64`）、D4（`:74-78`）、D7（`:90-118`）、前置事实（`:15`）、「subagent 拉可写 agent」否决（`:29`、`:129`）、残留 #5（`:215`） |
| `docs/adr/ADR-plan-multi-session-collaboration.md` | D1 单一写者表（`:37-51`）、D2 派生状态（`:53-63`）、D3（`:65-71`）、D4（`:73-85`）、D7 独占锁（`:110-115`）、已知不可机判（`:285-302`）、残留 #1 / #15（`:308`、`:351`） |
| `docs/MULTI-AGENT-DESIGN.md` | §3.1 委派矩阵（`:642-662`）、§4.3 权限对比（`:848-867`） |
| `prompts/build.md` | 角色矩阵约束性质（`:197`）、`capability:build`（`:508-513`）、review 配对（`:536`）、builder 的 worktree（`:413`）、被派发后端运行身份（`:679-695`） |
| `prompts/front.md` | 同仓并行须先备 worktree（`:78`） |
| `docs/adr/ADR-front-multi-backend.md` | worktree 生命周期不归插件、目录需显式准备（`:175`、`:321`、`:368`） |

## 1. 通道清单表

| # | 通道 | 机制 | 能做什么 | 不能做什么 | 权限依据(path:line) | 写隔离语义 | 并发语义 |
|---|---|---|---|---|---|---|---|
| C1 | 宿主 `subagent`（子会话） | 宿主内建工具：建子会话（原生 `parentID`）、完成时把 `<subagent … state=completed>` 合成消息投回父、`sessionID` 续接（【事实】`docs/adr/ADR-plan-multi-session-collaboration.md:14` 前置事实②③④，本机已实测；仓内插桩位 `plugins/subagent-contract.ts:87`） | `build` 可派 8 个下游中的 7 个（explore / librarian / oracle / metis / general / critic（条件）/ context-builder）以及 `plan-worker`；`background: true` 多派即并行；`sessionID` 续接同一子 | 派不了 `build` / `plan` / `front`（矩阵 ❌）；**无登记、无台账、无 workRoot 槽位、无停机证据门控、无 `git status` 差集**（【事实】`docs/adr/ADR-plan-delegate-engineering-session.md:29`）；子会话权限 = 该 agent 的**静态**配置，父无法给 per-session 权限（同 ADR `:14` 前置事实⑤） | `opencode.jsonc:102`（build `subagent: "allow"`）；`:226`（plan allow）；`:386-393`（front 是 map 白名单，只 5 个只读）；`:1500`（plan-worker deny）；`:7`（`subagent_depth: 2`） | **被派者本身几乎无写权**：explore/librarian/oracle/metis/critic/general 全部 `edit: deny`；`plan-worker` 例外，但只 allow `.rddf/plan-topics/*`（`opencode.jsonc:1491-1494`），且是**前缀语义、到不了 node 粒度**（`docs/adr/ADR-plan-multi-session-collaboration.md:81`） | 天然并行（多 `background`）；**不占** delegate 的 `workRoot` 槽（【事实】`docs/SUBAGENT-ORCHESTRATION.md:59`）；受深度 2 与 L1 契约门约束，但契约门**默认 `warn` 只记录不拦**（`plugins/subagent-contract.ts:14`、`:130` 才是唯一硬拦点） |
| C2 | `delegate` 同步 | 插件工具，`options.permission = "delegate"`（与工具名解耦），建/复用后端 session 后**等到 idle 才返回**（`WAIT_TIMEOUT_MS = 30min`，`lib/delegate-core.ts:444`） | 建 `agent=build` 的工程 session，带 `scope` / `acceptance` / `role_class` / `plan_ref` / `grants`；返回 27 字段（含 `outcome` / `artifacts` / `no_work_evidence`，`lib/delegate-core.ts:694-722`） | `build` **调不到**（顶层 deny + 无 agent 级 override + `capability:build` 钉死 `delegate: no`，见 E1）；不能绕单槽；`question` / `form` / `edit` / `write` **永不可 grant**（`lib/delegate-core.ts:97`）；不返回不结束（长任务把派发方也挂住） | 顶层五项 deny `opencode.jsonc:30-34`；`plan` allow `:228-232`；`front` allow `:395-399`；`build` 无该键（`opencode.jsonc:43-113`）；后端白名单 `lib/delegate-core.ts:103-105` | `scope` → **会话级 edit 规则**（`scopeEditRules`，`lib/delegate-core.ts:553-573`）+ 委托前后 `git status` 差集；`CONSTANT_DENY` 兜底（`:48-81`）；grants 类目白名单（`:84-94`）。**权限级，不是协议级** | **按 `workRoot` 全局单槽**（`lib/delegate-async.ts:594-640`；`docs/adr/ADR-plan-delegate-engineering-session.md:74-77`）⇒ 同工作树串行；**不同工作树各自一槽 ⇒ 可并行**（`prompts/front.md:78`） |
| C3 | `delegate` 异步 `dispatch` | 同插件的 `delegate_dispatch` action：投递简报后**立即返回，不等完成**（`lib/delegate-async.ts:1204-1206`，`:1211` 明写「dispatch 返回 ≠ 任务完成」） | 后台推进长任务，派发方继续做别的；父可轮询 `sessions` 看状态 | 返回 ≠ 完成（不能当同步结果读）；同一工作树仍单槽；`plan` 派 `agent=build` **必带 `plan_ref`**（`lib/delegate-async.ts:1227-1232`）；`dispatching` 也占槽（`lib/delegate-core.ts:111-128` 注释明写）故「刚投递还没跑」也挡住第二个 | 同 C2（`opencode.jsonc:31` 顶层 deny `delegate_dispatch`；`:229` plan allow；`:396` front allow） | 同 C2（同一 `classPermissions` / 同一 `claimSlot`，`lib/delegate-async.ts:657-680`） | 同 C2 的单槽；**它的「并行」只发生在多工作树维度**，不是同树多后端 |
| C4 | `delegate` 控制面（`sessions` / `suspend` / `cancel`） | 三个独立 action，同插件同槽位表 | 列本 owner 名下后端、停机后腾槽、终止后端 | 不派发任何工作；跨 owner-kind 的 resume / cancel 被**硬拒**（`docs/adr/ADR-plan-delegate-engineering-session.md:98-117` D7.3 / D7.8） | `opencode.jsonc:32-34` 顶层 deny；`:230-232` plan allow；`:397-399` front allow | 不改变写集；只改「谁还活着」 | 是单槽的**逃逸阀**（`suspend`/`cancel` ⇒ 槽位释放），本身不增并发 |
| C5 | `.rddf/plan-topics/**` 协作区 | 磁盘协作：`TOPIC.md` / `graph.json` / `nodes/<id>/{BRIEF,TODO,RESULT}.md` **每文件恰一写者**；状态**派生**而非自述（`docs/adr/ADR-plan-multi-session-collaboration.md:37-51`、`:53-63`） | `plan` 父会话按 DAG 并行派 N 个 `plan-worker`，各推进一个 node 的 TODO/RESULT；`claim`/`close` 台账 + 闭锁 + fence（`:136-157`） | **不能派工程实施**：`plan-worker` 的五个 delegate 全 deny（`opencode.jsonc:1502-1506`）；协作产物**不在** `PLAN_REF_ROOTS`（`:51`；`lib/delegate-core.ts:1321-1326`）⇒ 讨论稿**不能直接当计划**去派 `build`，须先物化成 `.rddf/plans/<slug>.md` | `opencode.jsonc:218`（plan `edit` allow `*.rddf/plan-topics/*`）、`:1491-1494`（plan-worker 仅此一条 allow） | **协议级**：权限只到 topic 树粒度，node 级无强制（`docs/adr/ADR-plan-multi-session-collaboration.md:81`、`:213` 自述「单写者在权限层不可保证」）；事后靠 `git status` 路径核对（`docs/adr/ADR-plan-multi-session-collaboration.md:294`） | 并行（多子会话）；同 topic 写互斥靠 **per-topic 短锁**（`:146`）与单一写者表；**topic 独占长锁零机械强制**（残留 #15，`:351`） |
| C6 | `rdd-builder` 的 worktree / branch 准备 | **不是派发通道**：同一条 `build` 会话把 cwd 换到独立 `git worktree`，实现「一个变更一个目录」（`prompts/build.md:413` builder 行「worktree 或轻量执行」；`prompts/front.md:78`「同仓要并行必须先是不同 worktree」） | 提供「同仓并行」的**目录前提**：每个 worktree 在 delegate 侧各占一槽 ⇒ 才可能出现两个后端 | 自己拉不起第二个写者；不创建第二条执行通道；**仓内无自动 worktree 创建**（`docs/adr/ADR-front-multi-backend.md:175`、`:368` 明写「目录由 front/用户显式准备」） | 无专属权限键：走 `build` 的 `shell: allow` 与 `git worktree list` 只读项（`scripts/agent-guard-rules.ts:28`）；`plan-worker` / 只读 agent 的 shell 白名单**无** `git worktree add`（`scripts/agent-guard-rules.ts:132-141`） | 文件系统级隔离（不同目录 + 不同分支）；`stateRoot` 仍指主仓（`prompts/build.md:204-208`）⇒ 状态文件不分裂 | 是**唯一**能让「同仓并行」成立的前置；但对 `build` 自己**不产生并行**（它只有一个会话、一个租约） |
| C7 | 角色租约（`role-lease` / `role-claims.json`） | 独占集：键 = `(workRoot, role)`，同角色至多一个代表（`lib/role-lease.ts:283-313`）；后端在 `claimSlot` 的**同一临界区**内 `acquireLeaseLocked`（`lib/delegate-async.ts:657-680`） | 机械拦住「同工作树同角色的第二个写者」——`build` 主会话持 `builder` 租约时，另派一个 `role_class=builder` 的后端必被拒 | 不派发任何工作；无租约 ⇒ 只能读 + 报告（`prompts/build.md:197`） | `lib/delegate-async.ts:660-679`（拒绝理由 `lease`）；`lib/role-lease.ts:485`（「租约已被会话 … 持有」）；ADR 依据 `ADR-role-aware-permissions` D6 / AC18（代码注释 `lib/delegate-async.ts:658`） | **权限级**（`decideWrite` 走租约校验，`prompts/build.md:197` ①） | 串行化器：把「同角色」压成一个代表 ⇒ 与 C2/C3 的单槽叠加后，`build` 的并行面为 **0** |
| C8 | `skill` 加载（`rdd-*` 等） | 同会话内加载流程脚本，**不是会话**、不产生第二个执行体 | 给当前会话补流程（TDD 5 步、归档门等） | 不并行、不隔离、不派发；`skill` 对 `plan-worker` / explore / oracle / metis / critic / front 是 deny 或非 allow | `opencode.jsonc:107`（build allow）、`:1499`（plan-worker deny）、`:385`（front deny） | 无（沿用当前会话写集） | 无并发语义（单会话内串行） |

> 表读法：C1 与 C5 是**唯一真正并行**的两条；C2/C3 的并行是「多工作树」而非「同树多写者」；C6 是 C2/C3 并行的**前置**；C7 是 C2/C3 并行的**上限**；C8 不是通道。

## 2. 可派矩阵

### 2.1 权限可达（配置层「能不能调」）

| 调用方 | `subagent` 可达 | `delegate*` 可达 | 依据 |
|---|---|---|---|
| `build` | ✅ 全量（字符串 allow，**含 `plan-worker`**） | ❌ 五项全 deny（无 agent 级 override） | `opencode.jsonc:102`；`:30-34` + build 块 `:43-113` 无该键 |
| `plan` | ✅ 全量 | ✅ 五项 | `opencode.jsonc:226`、`:228-232` |
| `front` | ✅ 仅 5 个只读（map 白名单） | ✅ 五项 | `opencode.jsonc:386-393`、`:395-399` |
| `plan-worker` | ❌ | ❌ | `opencode.jsonc:1500`、`:1502-1506` |
| `title` | ❌（无 permission 块 ⇒ 继承顶层 deny；且 `hidden: true`） | ❌ | `opencode.jsonc:1247-1251` + `:30-34` |
| 其余 subagent（explore/librarian/oracle/metis/general/critic/context-builder） | 仅 librarian → explore | ❌ | `opencode.jsonc:694-697`（librarian）；其余 `subagent: "deny"` |

### 2.2 流程有消费者（「谁会真的这么用」）

- **`build → plan-worker`：权限可达，流程无消费者。** 【事实】矩阵把它标 ✅（`docs/MULTI-AGENT-DESIGN.md:646`），但同文档 `:661` 明写「**流程上只由 plan 派**…`prompts/build.md` 未列该路径」⇒ 与 `context-builder` 同型的「可达 ≠ 有消费者」。且该路径**不构成提权**：`plan-worker` 工具集 ⊆ `build` 自身（`docs/adr/ADR-plan-multi-session-collaboration.md:85`）。
- **`build →` 任何可写实施者：不可达。** 【事实】矩阵 `build` 行对 `build` / `plan` / `front` 全 ❌（`docs/MULTI-AGENT-DESIGN.md:646`）；可派集合里唯一的写者是 `plan-worker`，而它只能写 topic 树。
- **`front → build`：不是 agent 委派。** 【事实】走的是 `delegate` 插件工具，进程内建 agent=build 的后端 session（`docs/MULTI-AGENT-DESIGN.md:655`、`:659`），**不进宿主会话树**（`docs/adr/ADR-plan-multi-session-collaboration.md:26`）⇒ 拿不到父子关系、拿不到完成合成消息。
- **`plan → build`：同型**，额外强制 `plan_ref`（`lib/delegate-core.ts:1358-1384`、`lib/delegate-async.ts:1227-1232`）。
- **父 `plan` → `plan-worker`（C5）：流程有消费者。** 【事实】`prompts/plan.md` 离线协作节 + 本 topic 自身即活体实例（`graph.json` 7 内容节点 + 1 合成节点）。

## 3. `build` 缺口的判定

问题：**`build` 主会话是否存在并行实施通道？若不存在，这是能力缺口还是刻意设计？**

### 3.1 证据（逐条带类别与归类）

**E1【事实｜刻意】`build` 的 delegate 不是「漏配」，而是被机读块钉死。**
顶层五项 deny（`opencode.jsonc:30-34`），`build` 的 permission 块**根本没有 delegate 键**（`opencode.jsonc:43-113`）⇒ 继承 deny；同时 `prompts/build.md:508-513` 的 `<!-- capability:build -->` 块写死 `delegate: no`，而该块**由配置派生、守卫逐字比对**（同文件 `:505-507` 自述「配置改了而本块没改 ⇒ 红」）⇒ 想给 build 开 delegate **必须同时改配置与块**，不可能悄悄发生。

**E2【事实｜刻意】「delegate 是唯一工程行动出口」是明文不变式，且派发主体集合不含 build。**
`docs/adr/ADR-plan-delegate-engineering-session.md:45`「不变式：**delegate 仍是唯一的工程行动出口**」；主体是 `front` 与 `plan` 并列（`:41-43`）。`build` 在后端白名单里是**被派对象**，不是派发方：`ALLOWED_AGENTS = {build} ∪ READONLY_AGENTS`（`lib/delegate-core.ts:103-105`）。

**E3【事实｜刻意】「用 `subagent` 拉一个可写 agent」被显式否决，且给了理由。**
`docs/adr/ADR-plan-delegate-engineering-session.md:29`：「`subagent` 的定位是**临时、只读、单次问答的子会话**：无登记、无台账、无 workRoot 槽位、无停机证据门控、无 scope 越界检测…用 subagent 拉一个可写 agent 会得到『能写但没有上述任何保护』的通道 —— 比没有更危险。」选项表同条否决（`:129`）。⇒ 即便 `build` 有 `subagent: allow`，仓内**也不承认**它是实施通道。

**E4【事实｜刻意】第二道机械闸门：同工作树同角色至多一个活跃 session。**
`lib/role-lease.ts:283`「独占集（同角色至多一个代表）」；后端在 `claimSlot` 同一临界区内取租约，冲突即拒并指名持有者（`lib/delegate-async.ts:657-679`，注释标明依据 `ADR-role-aware-permissions` D6 / AC18）。⇒ 就算有别的路径能派第二个 `builder`，也会在租约层被拒。【推断】这使「同树并行实施」在本仓**不可能**，而不是「不推荐」。

**E5【事实｜能力缺口（相对需求）】`build` 的可派集合里没有任何可写实施者。**
矩阵 `build` 行（`docs/MULTI-AGENT-DESIGN.md:646`）9 个 ✅ 中 8 个是只读（`edit: deny`），第 9 个 `plan-worker` 的 `edit` 只 allow `.rddf/plan-topics/*`（`opencode.jsonc:1491-1494`）。⇒ 「把实施交给另一个会话」这条路对 `build` **在权限层就断了**；`build` 只能自己做。

**E6【推断｜缺口 + 刻意并存】存在并行实施路径，但它的入口不是 `build`。**
并行实施在本仓**是存在的**：`front`/`plan` 先 `git worktree add`（`prompts/front.md:78`）、再对**不同 worktree** 各 `dispatch` 一次（`docs/adr/ADR-plan-delegate-engineering-session.md:74-77` 单槽按工作树）。但这条路径要求调用方持有 `delegate*`，而 `build` 五项全 deny（E1）⇒ `build` **既不能自己派、也不会被派成「并行兄弟」**（`front → build` 是 delegate 后端，`docs/MULTI-AGENT-DESIGN.md:659`；一次一个角色类，`prompts/build.md:679`）。⇒ 结论：并行能力**在系统层存在**，**在 `build` 主体上不存在**。

**E7【建议】若下游要补这条缺口，候选有三条（本条不选型，仅供 n2–n7）。**
① 给 `build` 也开 delegate 五项（不变式「唯一出口」仍成立，只是主体 +1；⚠ 风险见 `docs/adr/ADR-plan-delegate-engineering-session.md:215` 残留 #5：agent 级 `delegate: allow` 会**泄漏到以该 agent 为后端的后端会话**，必须与 `classPermissions` 显式 deny 同批）；② 新造一个「只写既定 scope 的 subagent 实施者」（形态上撞 E3 的否决，须先有无保护反驳）；③ 保持 `build` 单写者，把并行下放到 `front`/`plan` 层（= 现状，最省改动）。

### 3.2 归类小结

| 证据 | 类别 | 归类 | 一句理由 |
|---|---|---|---|
| E1 | 事实 | **刻意** | capability 块与配置双向派生，改一处必红 ⇒ 不是遗漏 |
| E2 | 事实 | **刻意** | ADR D1 明文「唯一出口」+ 主体 = front/plan |
| E3 | 事实 | **刻意** | 对「subagent 拉可写 agent」的显式否决与理由 |
| E4 | 事实/推断 | **刻意** | 租约独占集 + AC18，机械串行化 |
| E5 | 事实 | **缺口** | 可派集合里无写者 ⇒ 实施交付不出去（相对「build 要并行」这一需求） |
| E6 | 推断 | **刻意**（机制）+ **缺口**（主体） | 并行路径存在但入口是 front/plan，不是 build |

> 区分要点：「刻意」= 仓内有**明文决策**（ADR D1 / 选项表 / capability 块 / 租约）说明**为什么这样设计**；「缺口」= 仓内**没有任何 ADR 承诺** `build` 应能并行实施 ⇒ 需求无承载，但不与既有决策冲突。两者可同时成立：**缺口是刻意设计的结果，不是实现事故**。

## 4. 结论

**`build` 主会话不存在并行实施通道 —— 判定为 `false`。**

一句话拆解：【事实】它不能派（delegate 五项 deny + 无写型 subagent 下游），也不能被派成并行兄弟（一次一个角色类、单槽按工作树、租约同角色单代表）；【推断】该缺失是本仓**刻意串行化**（E1–E4 均有明文出处）的**结果**，但「build 需要并行实施」这一需求在仓内**无 ADR 承载** ⇒ 就需求而言同时是**能力缺口**。

## 5. 薄弱点 / 待父裁决 / 未核实

- （最重）`build-no-parallel-impl` —— 本节点结论是布尔 `false`，但**「有没有需求」不是机判项**：若父认为「build 单写者」就是终态，则 E5/E6 的「缺口」应改写为「无此需求 ⇒ 非缺口」。这是本节点唯一的分类分歧点，须父裁决（BRIEF 要求区分，但需求侧无 ADR 可引）。
- （必须上报）`design-doc-missing-delegate-row` —— `docs/MULTI-AGENT-DESIGN.md:852-867` 的「各 agent 权限对比」表**没有 `delegate` 行**（只有 `task（subagent 委派）`）⇒ 「build 无 delegate」在文档面**无一行直说**，读者只能从配置 + `capability:build` 推。而这正是本节点要回答的问题 ⇒ 文档可读性缺口（非功能缺陷）。
- （必须上报）`worktree-prereq-unenforced` —— 同仓并行的**唯一**前提是「先 `git worktree add`」，但该步骤**无机械闸门**：不建 worktree 也能 `dispatch`，只是随后撞单槽（`prompts/front.md:78` 是 prompt 契约；`docs/adr/ADR-front-multi-backend.md:368` 自述「目录由 front/用户显式准备」）。⇒ C6 的「能做什么」实际依赖调用方记性。
- （薄弱点）`adr-line-drift` —— 本节点引用的 ADR 内嵌行号已有两处漂移：`docs/adr/ADR-plan-delegate-engineering-session.md:15` 把后端白名单记作 `lib/delegate-core.ts:96-98`（现为 `:103-105`）；`docs/adr/ADR-plan-multi-session-collaboration.md:26` 记「delegate 后端不进会话树」为 `lib/role-policy.ts:287`（现该行是 `GovernancePathsResolution` 接口，内容不在那儿）。⇒ 本 RESULT 对这两条**按 ADR 语义引用**，不按行号复制。
- （薄弱点）`adr-profile-fact-stale` —— 同 ADR `:15` 前置事实②写「仅 `front` 在 agent 级 `allow`」，与当前配置（`plan` 也 allow，`opencode.jsonc:228-232`）不一致 ⇒ 前置事实表未随 D1 更新；引用前置事实时不能当「唯一 front」用。
- （薄弱点）`l2-gate-cannot-block` —— `subagent` 通道的 L2 兜底（`plugins/subagent-contract.ts:138-187`）**结构上不能拦**（`:134-137` 自述 session 钩子抛错会打成 defect），且默认 `warn`（`:14`）⇒ C1 的输入契约门当前是**观测面**，不是闸门。
- **待父裁决**：C6（worktree/branch 准备）是否应算作「一条实施通道」？本节点的处理是**不计入**（列在表里但标明「不是派发通道」），依据是它不产生第二个执行体、且仓内无自动创建。若父要按「并行能力」口径计数，C6 应升为并列通道。
- **上游语义（未在本仓核实）**：宿主 `subagent` 的 `background` / `parentID` / 完成合成消息 / `sessionID` 续接四项，本 RESULT 只按 `docs/adr/ADR-plan-multi-session-collaboration.md:14` 的**本机实测记录**转述，**未**在本仓代码里核实上游实现（仓内只有插桩位 `plugins/subagent-contract.ts`）。「宿主的并行是单进程内多 execution 还是多进程」亦未核实。

## STATUS: COMPLETE
