# n5 — 「build 多 wave 并行实施通道」与 delegate 全局单槽的关系

> 输入：`BRIEF.md`（n5）、`TOPIC.md`、`nodes/n1/RESULT.md`（现状测绘，已产出）、`nodes/n2/RESULT.md`（隔离选型，已产出）。
> 取证口径：全部 `path:line` 取自本仓现盘；**未**依赖上游未核实行为（凡属此类一律标注「上游语义」）。
> 本节点**不改** `delegate` 实现、**不**重选隔离方案（只消费 n2 的 C-A）、**不**设计合并语义（n3）。

---

## 结论（第一屏）

**推荐（单一）= 替代：把 `build` 的多 wave 并行实施整体纳进 `delegate`，`build` 只做编排（派发 + join + 证据核对），自己不实施。**

- 即：**不存在「第二条实施通道」**。wave 并行度的来源是 **worktree 级分槽**（n2 的 C-A：每 wave 一个独立 worktree ⇒ 各自一个 `workRoot` ⇒ 各自一槽），**不是**给 `build` 新建一套槽位。`delegate` 的全局单槽语义**一字不改**即可支撑该并行。
- **明确否决 A「并存」**（新通道自建槽位）：= ADR 选项表已否决的「第二套派发协议」形状（`docs/adr/ADR-plan-delegate-engineering-session.md:128`），且与「delegate 仍是唯一的工程行动出口」不变式正面冲突（同文件 `:45`）。
- **明确否决 C「分槽」**（按 `owner_agent` 拆槽）：D4 的拒绝理由原文就是「按 owner 分槽会让两个后端同时写同一工作树」（`:77`），且选项表把「按 owner 分槽」列为已排除（`:207`）；拆完差集归因不可判（见 K4）。
- 四条必须先被父看见：

  - （最重）`build-plan-ref-bypass` —— `plan_ref` 的必填条件写死为 `callerAgent === "plan"`（`lib/delegate-core.ts:2340`、`lib/delegate-async.ts:1230`）⇒ 一旦调用方变成 `build`，`ownerAgentOf("build")` 归为 `front`（`lib/delegate-core.ts:1413-1415`）⇒ `required=false` ⇒ **「计划先行」门对新主体静默失效**，且不报错。这是「替代」方案的第一号拦路石。
  - （最重）`build-owner-collapses-to-front` —— `owner_agent` 是**二值**（`lib/delegate-core.ts:1413-1415`），`build` 派出的后端一律登记为 `front` ⇒ D7.3 / D7.8 的跨 owner-kind 硬拒（`lib/delegate-async.ts:1274-1294`、`:2126`）对 `build` **不生效**（kind 相等 ⇒ 放行）⇒ `front` 可 resume / cancel `build` 的后端。ADR 已把它登记为残留 #4（`docs/adr/ADR-plan-delegate-engineering-session.md:214`）。
  - （必须上报）`delegate-allow-leaks-to-backend` —— `classPermissions` **不含任何 delegate 规则**（`lib/delegate-core.ts:1266-1288`），而 session 规则 last-match-wins ⇒ 给 `build` 开 agent 级 `delegate: allow` 后，**以 `build` 为后端的后端会话也拿到 delegate** ⇒ 后端可再派后端，击穿「一个 session 只做一个角色类」（`prompts/build.md:679`、`:692`）。ADR 残留 #5（`:215`）已警告「必须与 `classPermissions` 显式 deny 同批」。
  - （必须上报）`builder-lease-blockade` —— 即使开权限，`build` 主会话若持 `builder` 租约，`claimSlot` 在同一临界区取租约（`lib/delegate-async.ts:657-680`，键 = `(workRoot, role)`，`lib/role-lease.ts:283`）⇒ **同树同角色后端被拒** ⇒ `build` 无法在自己那棵树上派实施者 ⇒ 只能每 wave 一树 —— 与 n2 的 C-A 收敛到同一结论（这是相容性证据，不是阻碍）。

**结论的三条判定（供 m1 直接引用）**

**C1【判定】** build 侧的并行实施**必须**复用 `delegate`，不得自建通道；新通道与既有单槽的「并存」形态不成立（不是冲突可调和，而是语义重复 + 判据缺位）。
C1 ← 不变式「delegate 仍是唯一的工程行动出口」（`docs/adr/ADR-plan-delegate-engineering-session.md:45`）+ 选项表否决「新建独立派发工具」（同文件 `:128`）+ `planWorker` 侧的同类否决（`docs/adr/ADR-plan-multi-session-collaboration.md:71`）⇒ 任何第二条实施通道都是在同一 `workRoot` 上制造第二套不变式；而 `slotOccupants` 只读 `pair.json`（`lib/delegate-core.ts:160-178`）⇒ 自建通道的执行体对既有判据完全隐形（K1）。

**C2【判定】** 「分槽」不可取：拆的不是 `owner_agent` 维度，而是**工作树**维度；按 worktree 分槽是既有已验行为（`docs/adr/ADR-front-multi-backend.md:155`，n2 已引），不构成对 D4 的修改。
C2 ← 单槽键 = `workRoot`（`docs/adr/ADR-plan-delegate-engineering-session.md:74-77`）+ `slotOccupants` 按 `entry.work_root === workRoot` 过滤（`lib/delegate-core.ts:166-171`）⇒ 「每树一槽」已是现状语义；把同样的事实改写成「按 owner 一槽」才会引入同树双写者 ⇒ 差集双向假阳性（K4）。

**C3【判定】** 「替代」的可行性**取决于三个 backlog 的同批闭合**（残留 #4 / #5 + `plan_ref` 的 agent 判定），任一漏做都会静默失效；因此推荐是**方向**，不是「现在可以立即实施」。
C3 ← `plan_ref.required` 硬编码 `callerAgent === "plan"`（`lib/delegate-core.ts:2340`）+ `ownerAgentOf` 二值（`:1413-1415`）+ `classPermissions` 无 delegate 规则（`:1266-1288`）⇒ 三处都是「改配置不会报错、但保护消失」的静默面（K2/K3/K5），与 ADR 残留 #4/#5 的登记完全对应。

---

## 0. 判据口径与既有不变式

| # | 不变式 | 现由什么保证 | 机读落点 |
|---|---|---|---|
| I1 | **写隔离 = `scope` 允许集 + 委托前后 `git status` 差集** | 每会话权限组装 + 事后差集 | `lib/delegate-core.ts:1273-1276`、`:2504`、`:2593-2604` |
| I2 | **同一 `workRoot` 同时只允许一个后端**（与 owner 无关） | 锁内 `claimSlot` + 锁外活体 `planSlot` | `lib/delegate-async.ts:533-564`、`:594-640`、`:635` |
| I3 | **计划先行**：派可写实施必须带**存在**的计划文件 | 运行期 `validatePlanRef` | `lib/delegate-core.ts:1321-1326`、`:1358-1384` |
| I4 | **一次派发一个角色类**，写集创建时定型 | `classPermissions` + `role_class` 相容性硬拒 | `lib/delegate-core.ts:1266-1288`、`prompts/build.md:679` |
| I5 | **停机证据门控**：停机期间不得派发 | 进程内 `pendingStops`（键 = `stateRoot\0workRoot`） | `lib/delegate-core.ts:363-397`、`lib/delegate-async.ts:612-617` |

> 范围约束（沿用）：D6 明说写隔离 / 单槽 / 停机门控 / `canonical_root` 归一口径**全部不动**（`docs/adr/ADR-plan-delegate-engineering-session.md:86-88`）⇒ 任何「拆单槽 / 换差集口径 / 旁路停机门控」的方案都在改关闭范围。

### 0.1 前置事实（与 n1 一致，不重复测绘）

- `build` 的 delegate 五项**顶层 deny**（`opencode.jsonc:30-34`），`build` 块**无该键**（`opencode.jsonc:43-113`），能力面块写死 `delegate: no`（`prompts/build.md:508-513`）。
- `plan` 五项**仍 allow**（`opencode.jsonc:228-232`）—— 与 ADR 的「2026-11-20 半退役」订正（`docs/adr/ADR-plan-delegate-engineering-session.md:152-157`）**不一致**，见 §6.
- `delegate` 与 `dispatch` 共用同一张槽位表与同一份 `classPermissions`（`lib/delegate-core.ts:1256-1258`、`lib/delegate-async.ts:2361-2377`）。

---

## 1. 冲突点清单（6 条）

### K1（最重）槽位竞争：自建通道的执行体对 `slotOccupants` 隐形

- **冲突描述**：单槽的判据是 `pair.json` 里的条目（`lib/delegate-core.ts:160-178`）；「并存」方案若自建执行体而不写 `pair.json`，则 delegate 侧看到的槽位**永远是空的** ⇒ 两个写者同时写同一 `workRoot`，且 `claimSlot` 的 reconcile 也不会把它翻 `idle`（`lib/delegate-async.ts:620-633`）。反过来，若自建通道为了可见而写 `pair.json`，它就必须复制 `claim_gen` / 归属版本 / `cancel_pending` 钉住 / 墓碑语义（`:627`、`:630`）—— 这就是「双份不变式」。
- **触发条件**：同一 `workRoot` 上一个 delegate 后端 + 一个自建通道执行体同时活跃。
- **涉及不变式**：I2（单槽）。
- **依据**：`lib/delegate-core.ts:160-178`、`lib/delegate-async.ts:594-640`、`docs/adr/ADR-plan-delegate-engineering-session.md:74-77`。

### K2（最重）归属门控的 owner 语义：`build` 塌成 `front`

- **冲突描述**：`owner_agent` 只认 `plan`，其余一律 `front`（`lib/delegate-core.ts:1413-1415`）。`build` 一旦成为派发主体，其后端在 `pair.json` / `ledger.jsonl` / `sessions` / D7.3 resume / D7.8 cancel **五处**全部登记为 `front` ⇒ ① 归属不可追溯（与 D5「字段语义化」的目的相反，`docs/adr/ADR-plan-delegate-engineering-session.md:80-84`）；② 跨 owner-kind 硬拒退化为同 kind 放行（`lib/delegate-async.ts:1274-1279`、`:2125-2131`）⇒ `front` 能直接接管 `build` 的活后端。
- **触发条件**：`build` 派发任何工程后端（无论是否开权限，只要调用方是 `build`）。
- **涉及不变式**：D5 归属可追溯 + D7.3 / D7.8 的跨 kind 保护。
- **依据**：`lib/delegate-core.ts:1413-1415`、`lib/delegate-async.ts:1274-1294`、`:2125-2131`、`docs/adr/ADR-plan-delegate-engineering-session.md:214`（残留 #4）。

### K3（必须上报）停机证据门控的适用性：进程内 + 按树单键

- **冲突描述**：停机门控是**进程内** `Map`（`lib/delegate-core.ts:363-397`，键 = `(stateRoot, workRoot)`），且它在两条派发面上都是**前置拒**（`lib/delegate-async.ts:612-617` 锁内重验、`:1236-1237`）。自建通道若不在同一插件进程内（或虽同进程但直接调 agent），就**看不到**该守卫 ⇒ 在「正在停机」的窗口里插入第二个写者 —— 这正是 `ADR-front-stop-confirmation` D2 要防的形状（注释 `lib/delegate-async.ts:571`、`:580-586`）。此外「停机证据」的另一半（`no_work_evidence` / `outcome` / `out_of_scope_files`）是从**后端 session 消息**派生的（`lib/delegate-core.ts:2590-2628`）⇒ 新通道没有等价观测面。
- **触发条件**：任一派发发生在某后端的 suspend 窗口内，或需要「停机后是否有交付证据」的判断。
- **涉及不变式**：I5 + 交付面证据（`DELEGATE_RESULT_FIELDS`，`lib/delegate-core.ts:692-722`）。
- **依据**：`lib/delegate-core.ts:363-397`、`:2590-2628`、`lib/delegate-async.ts:1234-1237`。

### K4（必须上报）`scope` 差集在多写者下结构性失效

- **冲突描述**：差集的 `before` 是**整树** `git status`（`lib/delegate-core.ts:2504`），`after` 同为整树（`:2593`），`changed` = 后减前（`:2594-2596`），越界 = 变更减去 `scope` 前缀（`:2597-2604`）。git **不记录写入者**（仓内已登记该事实：`docs/adr/ADR-plan-multi-session-collaboration.md:330`）⇒ 同树两个写者时，**每个**后端都把对方的文件算成本轮自己的变更 ⇒ 双向假阳性；实测同类后果是「15+ 条假阳性 ⇒ alert fatigue ⇒ 真越界被一并忽略」（同文件 `:336-337`）。更关键：`out_of_scope_files` 只是**写进 ledger 的字段**（`lib/delegate-core.ts:2625`），**不是拒绝门** ⇒ 越界靠人读台账发现；自建通道连这一条观测都没有。
- **触发条件**：同 `workRoot` 存在 ≥2 个写者（或自建通道产生的写入不与 delegate 的 `statusBefore` 对齐）。
- **涉及不变式**：I1。
- **依据**：`lib/delegate-core.ts:2504`、`:2593-2604`、`:2625`、`docs/adr/ADR-plan-multi-session-collaboration.md:330`、`:336-337`。

### K5（必须上报）与 `PLAN_REF_ROOTS`「计划先行」门的关系：两处失效

- **冲突描述**：① **闭集不含协作产物** —— `PLAN_REF_ROOTS` 只有 `.rddf/plans/**` / `.rddf/improvements/**` / `.rddf/roadmap/**` / `openspec/changes/*/proposal.md`（`lib/delegate-core.ts:1321-1326`），`.rddf/plan-topics/**` 不在其中（ADR 已登记为有意边界：`docs/adr/ADR-plan-multi-session-collaboration.md:51`）⇒ 由 plan 讨论稿驱动的并行实施**不能**直接把讨论稿当 `plan_ref`，必须先物化成 `.rddf/plans/<slug>.md`。② **新主体直接免责** —— 必填条件写死 `callerAgent === "plan"`（`lib/delegate-core.ts:2340`、`lib/delegate-async.ts:1230`）⇒ `build` 派工程实施时该门**完全不触发**。③ 即便把条件放宽，`build` 自己的产出是代码/测试（`prompts/build.md:685`），它唯一能引用的计划是 **planner 的计划**或 **builder P1 的 TDD 计划**（`docs/adr/ADR-plan-delegate-engineering-session.md:57`）⇒ 「自己写计划、自己派实施」会把门降成形式（`:59` 明说存在性校验不是相关性证明）。
- **触发条件**：`build` 派发 `kind=engineering` 的后端。
- **涉及不变式**：I3。
- **依据**：`lib/delegate-core.ts:1321-1326`、`:2340`、`lib/delegate-async.ts:1227-1232`、`docs/adr/ADR-plan-delegate-engineering-session.md:57`、`:59`。

### K6（薄弱点）全局配额不再守恒

- **冲突描述**：全局并发上限默认 3（`lib/delegate-async.ts:96`），且计数**跨 owner / 跨树全量**（`:1036-1041`），超限 fail-fast（`:1336-1348`）。自建通道若不进 `listDelegatedSessions`，则「物理写者数 ≤ 3」这条守恒量消失 ⇒ 配额从「并行度上限」退化成「delegate 自己的上限」。ADR 已把「配额 owner 无关」写成 D3 硬约束（`docs/adr/ADR-plan-delegate-engineering-session.md:72`）。
- **触发条件**：自建通道与 delegate 混用，且自建通道不记账。
- **涉及不变式**：配额守恒（D3 硬约束）。
- **依据**：`lib/delegate-async.ts:96`、`:1036-1041`、`:1336-1348`、`docs/adr/ADR-plan-delegate-engineering-session.md:72`。

---

## 2. 三种处置评估

> 评估维度按 BRIEF：改动面 / 新增不变式 / 失败面 / 与既有 ADR 冲突程度；每项另给至少一条**代价**与一条**失败面**。

### A. 并存（新通道自建槽位，与 delegate 槽并列）

| 维度 | 内容 |
|---|---|
| 改动面 | 新建派发 + 台账 + 槽位 + 归属 + 停机 + 差集六件套（或将执行体强行塞进 `pair.json`：`lib/delegate-core.ts:160-178`、`lib/delegate-async.ts:594-640`）；配额计数（`:1036`）扩外部执行体；`sessions` / `suspend` / `cancel` 三条控制面各加一支 |
| 新增不变式 | 「外部执行体必须与 `pair.json` 同源登记，且 `claim_gen` / 归属版本与 delegate 同步」—— 这条本身**没有机械抓手**（手写 `pair.json` 即可绕过，ADR 已承认写互斥是协议级） |
| 失败面 | 不登记 ⇒ 双写者无声（K1）；登记但状态不同步 ⇒ 假占槽（永久堵树）或假空闲（双写者）；停机窗口不可见（K3）；配额失真（K6） |
| 代价 | 双份不变式与漂移源 —— 正是 ADR 否决「新建独立派发工具」的原句理由（`docs/adr/ADR-plan-delegate-engineering-session.md:128`）；测试面翻倍且要维护两套回归 |
| ADR 冲突程度 | **正面冲突**：D1 不变式（`:45`）、选项表 `:128`、ADR-multi D3「拒绝新造派发通道」（`docs/adr/ADR-plan-multi-session-collaboration.md:71`）三处同时被撞 |

### B. 替代（build 的实施纳入 delegate，`build` 只编排）

| 维度 | 内容 |
|---|---|
| 改动面 | ① `opencode.jsonc`：`build` 块加五项 `allow`（块在 `:43-113`，顶层 deny 在 `:30-34` 不动）；② `prompts/build.md:508-513` 的 `capability:build` 块 `delegate: no → yes`（配置派生守卫，两处必须同批）；③ `lib/delegate-core.ts:1266-1288` 追加 delegate deny；④ `:1413-1415` `ownerAgentOf` 扩三值 + 五处消费点（`pair` / `ledger` / `sessions` / resume / cancel）；⑤ `:2340` 与 `lib/delegate-async.ts:1230` 的 `required` 判定改为与调用方 agent 解耦；⑥ `prompts/build.md` 增「编排 vs 实施」边界段；⑦ `tests/config-guards.test.ts` 与 `.rddf/rollback/plan-delegate.json` 同批 |
| 新增不变式 | ①「工程实施派发一律需 `plan_ref`（与调用方 agent 无关）」；②「后端会话不得再派 delegate」（`classPermissions` 显式 deny）；③「`build` 不 `edit` 实施路径，只编排」（协议层，非权限层） |
| 失败面 | 只开权限不改 `:2340` ⇒ 计划先行门静默失效（K5）；只开权限不改 `classPermissions` ⇒ 后端可再派后端（残留 #5）；不扩 `ownerAgentOf` ⇒ 归属塌成 front（K2）；`build` 手上没有 accepted roots 内的计划 ⇒ **派发被拒、编排直接卡死**（`lib/delegate-core.ts:1377-1382`）；`build` 持 builder 租约时同树派 builder 后端被拒（`lib/delegate-async.ts:657-680`）⇒ 必须先每 wave 一树 |
| 代价 | 派发主体 2 → 3 ⇒ 冲突面扩大（ADR 已对 1 → 2 记过同款代价：`docs/adr/ADR-plan-delegate-engineering-session.md:144`）；三处 backlog（#4 / #5 / `plan_ref` 判定）必须**原子**同批，否则出现「配置改了、保护没了、测试还绿」的静默退化 |
| ADR 冲突程度 | **相容并可增补**：D1 的论证（复用同一出口）被强化而非推翻；D4 不动；D6 关闭范围不动；D7 需增补（owner-kind 三值）；ADR-multi D3/D8 相容 |

### C. 分槽（按 `owner_agent` 细拆槽位，扩展既有单槽语义）

| 维度 | 内容 |
|---|---|
| 改动面 | `slotOccupants`（`lib/delegate-core.ts:160-178`）改键 → 所有消费方连带改：`slotHolder`（`:181-186`）、`slotBusyHolders`（`:410-420`）、`planSlot`（`lib/delegate-async.ts:533-564`）、`claimSlot`（`:594-640`）、D7.2 的 holder 结构体与两种文案（`:1434-1447`、`lib/delegate-core.ts:2361-2377`）、`releaseSlotAuthorized`（`:760`）、`countActiveBackends` 与配额语义（`:1036-1041`） |
| 新增不变式 | 「同树多 owner-kind 的写者必须有互不相交的 `scope`，且差集可归因到写者」—— 但 git 不记录写入者（`docs/adr/ADR-plan-multi-session-collaboration.md:330`）⇒ 该不变式**不可机判** |
| 失败面 | 差集双向假阳性 ⇒ alert fatigue（`:336-337`）；停机守卫按 `(stateRoot, workRoot)` 单键（`lib/delegate-core.ts:366`）⇒ 同树两写者时一方停机、另一方照派（K3 的反向失效）；D7.5 逃生阀失效（`docs/adr/ADR-plan-delegate-engineering-session.md:109`：冲突判定只看后端活体，拆槽后「谁的活体」不再唯一） |
| 代价 | 改动面最大（槽表 + 锁 + 台账 + 文案四条线同时重写），收益为负（把可判的不变式换成不可判的不变式）；且与 D6「单槽不动」（`:88`）正面冲突 |
| ADR 冲突程度 | **直接违反** D4 的理由（`:77`）与 D6 关闭范围（`:88`）；选项表已把「按 owner 分槽」列为排除（`:207`） |

---

## 3. 推荐与明确否决

**推荐（单一）：B「替代」。** `build` 不做实施执行体，只做编排者：每 wave 建一个 worktree（n2 的 C-A）→ `dispatch` 一个 `agent=build` 的后端到该树 → 收集 `outcome` / `out_of_scope_files` / `no_work_evidence` → join 下一波。`build` 自己的 `edit` 仍为 `all`（`opencode.jsonc:50-54`）但纪律上不用它写实施路径；写动作只发生在被派后端。

**明确否决 A「并存」**：理由是**双份不变式 + 判据隐形**，依据 `docs/adr/ADR-plan-delegate-engineering-session.md:128`（「第二套协议 = 双份不变式与漂移源；两套通道还会争同一 `workRoot` 槽位，冲突处理无处安放」）与 `:45`（「delegate 仍是唯一的工程行动出口」）；同类否决亦见于 `docs/adr/ADR-plan-multi-session-collaboration.md:71`。

**明确否决 C「分槽」**：理由是**破坏写隔离前提**，依据 `docs/adr/ADR-plan-delegate-engineering-session.md:77`（按 owner 分槽 ⇒ 两个后端同时写同一工作树）+ `:207`（该方案已被排除）+ `:88`（单槽在不改范围）；机判面依据 `lib/delegate-core.ts:2504`、`:2593-2604` 与 `docs/adr/ADR-plan-multi-session-collaboration.md:330`（git 不记写者）。

**一并否决「给 build 开 subagent 拉可写执行体」**（n1 的 C-E 同型）：`docs/adr/ADR-plan-delegate-engineering-session.md:29` 与 `:129` 已判「能写但没有上述任何保护」的通道「比没有更危险」；`docs/adr/ADR-plan-multi-session-collaboration.md:83`（plan-worker 的 deny 清单）同口径。

**定位说明**：`build` **无并行实施通道**（n1 结论 `build-no-parallel-impl`）是**现状**，本节点的推荐是**补缺口的形状**，不是「现状已在并行」。若父判定「build 单写者即终态」，则本推荐降为「未来若要补，只准走这一形状」。

---

## 4. 若采用「替代」：`build` 作为 delegate 调用方的前置条件

| # | 前置条件 | 为什么是前置（不给会怎样） | 落点 |
|---|---|---|---|
| P1 | 配置与能力面**同批**开：`build` 块五项 `allow` + `capability:build` 块 `delegate: yes` | 块由配置**派生比对**，改一处必红（`prompts/build.md:505-507` 自述），但也意味着「只改一处」不可能悄悄发生 | `opencode.jsonc:43-113`、`prompts/build.md:508-513` |
| P2 | `classPermissions` 显式追加 `delegate*: deny` | 否则以 `build` 为后端的后端也拿到 delegate ⇒ 后端再派后端，I4 被击穿 | `lib/delegate-core.ts:1266-1288`；依据 `docs/adr/ADR-plan-delegate-engineering-session.md:215` |
| P3 | `ownerAgentOf` 扩三值，并同步五处消费点（`pair` / `ledger` / `sessions` / resume / cancel） | 否则 `build` 的后端登记为 `front` ⇒ D7.3/D7.8 保护对 `build` 无效，且 `front` 可直接接管 | `lib/delegate-core.ts:1413-1415`、`lib/delegate-async.ts:1274-1294`、`:2125-2131`；依据 `:214` |
| P4 | `plan_ref.required` **与调用方 agent 解耦**：`kind=engineering` ⇒ 必填 | 否则 `build` 派实施**完全不经计划门**，且不报错 | `lib/delegate-core.ts:2340`、`lib/delegate-async.ts:1230`；依据 `:1370` 的错误文案需同步 |
| P5 | **`plan_ref` 从哪来**（回答 BRIEF 第 4 问）：`build` **不产出**计划类文件（产出是代码/测试，`prompts/build.md:685`），因此只允许引 ① planner 的 `.rddf/plans/<slug>.md`（口径收敛见 `docs/adr/ADR-plan-delegate-engineering-session.md:46-49`）② builder P1 的 TDD 计划 `.rddf/plans/<name>.md`（`:57`）③ `.rddf/improvements/**`。**禁止**「先派后补计划」与「把 `.rddf/plan-topics/**` 塞进 accepted roots」（后者会破 `docs/adr/ADR-plan-multi-session-collaboration.md:51` 的有意边界） | 否则 P4 一开就撞「`build` 无计划可引 ⇒ 派发被拒」的循环 | `lib/delegate-core.ts:1321-1326`、`:1358-1384` |
| P6 | 编排者**不持实施树**的 `builder` 租约：每 wave 一个 worktree，`build` 在主树只读 + 派发 | 否则 `claimSlot` 的租约校验（`lib/delegate-async.ts:657-680`）把同树同角色后端拒掉，而且报错理由是「租约冲突」而非「模式不对」——误导 | `lib/role-lease.ts:283`、`lib/delegate-async.ts:657-680`；n2 的 C-A |
| P7 | 守卫与回滚清单同批：`tests/config-guards.test.ts` + `.rddf/rollback/plan-delegate.json`（48 条字节钉死 `edits`） | 回滚清单的 `find`/`replace` 串内嵌 capability 块与配置片段 ⇒ 改配置不改清单，未来回滚会把旧值写回 | `docs/adr/ADR-plan-delegate-engineering-session.md:155` |

补充（非前置但必须写进 prompt）：`dispatch` 返回 ≠ 完成（`prompts/plan.md:122` 同款纪律），`build` 的 join 必须看 `sessions` / `outcome`，不能以「投递成功」当交付（`lib/delegate-core.ts:692-722` 的 27 字段是唯一真源）。

---

## 5. 对既有 ADR 的影响面（逐条点名）

| ADR / 决策 | 关系 | 具体影响 |
|---|---|---|
| `ADR-plan-delegate-engineering-session` **D1**（派发主体 = plan 与 front 并列，共用同一通道；`docs/adr/ADR-plan-delegate-engineering-session.md:41-49`） | **增补**（不是取代） | 主体从 2 → 3；**不变式「delegate 仍是唯一工程行动出口」原样保留**（这正是本推荐成立的理由，`:45`）。不可写成「取代」——取代意味着换掉复用逻辑 |
| 同篇 **D2**（`plan_ref`；`:51-64`） | **增补**（需改代码判定，不只是文档） | `plan_ref` 从「plan 专属强制」泛化为「工程实施派发通用强制」；accepted roots 闭集**不动**（`:57-58` 的「可写 ≠ 可引用」仍是边界） |
| 同篇 **D4**（`workRoot` 全局单槽；`:74-78`） | **不动** | 本推荐靠「每 tree 一槽」实现并行，**不是**按 owner 分槽；需在新 ADR 正文显式写一句「按树分槽 ≠ 按 owner 分槽」，否则读者会按 D4 的字面把 worktree 方案误判为违规 |
| 同篇 **D5**（`owner_agent` 二值 + 缺失按 front；`:80-84`） | **取代**（该条的二值前提） | 三值后「缺失按 front」的兼容读须复核（残留 #4 原文即此，`:214`） |
| 同篇 **D6**（关闭范围；`:86-88`） | **不变** | D6 自述「本篇只改谁可以派发」⇒ 再加一个主体仍在该面内 |
| 同篇 **D7.3 / D7.8**（跨 owner-kind 硬拒；`:98-105`、`:117`） | **增补** | 判据仍是 **owner-kind 而非 session id**（`:102` 的理由不变），但 kind 集合从 2 变 3；拒绝文案（`:107`）需第三种指名 |
| 同篇 **已排除替代方案**（`subagent` 拉可写 agent；`:29`、`:129`） | **不改** | 本推荐的「否决 A 并存」直接复用该理由 |
| `ADR-plan-multi-session-collaboration` **D3**（拒绝新造派发通道；`docs/adr/ADR-plan-multi-session-collaboration.md:65-71`） | **相容（被遵守）** | 本推荐正是「不新造通道」；该 ADR 的插桩位/闸门与通道的区分（`:71`）也支持 P2（deny 是闸门，不是通道） |
| 同篇 **D4**（可派者集合 / `plan-worker`；`:73-85`） | **不受影响** | `build` 早已能派 `plan-worker`（`opencode.jsonc:102` 字符串 allow），缺的是 prompt 消费者（n1 已记）；若 `build` 要做 plan-topic 级编排，只改 prompt 不改权限 |
| 同篇 **D8**（关闭范围：单槽 / 归属门控 / 停机证据 / accepted roots 不改；`:117-119`） | **增补** | 「不改」仍成立：本推荐不动单槽键、不动停机门控、不动 accepted roots；只加主体与 `plan_ref` 适用面 |

---

## 6. 待父裁决 / 薄弱点 / 未核实

- （最重）`build-orchestrator-trigger` —— 本节点的推荐是**方向**而非「现在实施」：n1 已判「`build` 需要并行实施」在仓内**无 ADR 承载**（`build-no-parallel-impl` 的「缺口」半边）。故**开启触发条件**为三条同时成立：① 出现至少一个「单会话 wall-clock 是真实阻塞」的实测案例（不是设想）；② P1–P7 可同批落地（尤其残留 #4/#5 的代码改动与守卫、回滚清单一起）；③ 至少一条 accepted roots 内的计划来源已确定（P5）。任一不成立 ⇒ **维持单写者**，不得以「先开权限再说」推进。
- （必须上报）`plan-delegate-semi-retired` —— ADR 订正段记 2026-11-20 已「半退役」并给了回滚清单（`docs/adr/ADR-plan-delegate-engineering-session.md:152-157`），但**当前配置 `plan` 五项仍 allow**（`opencode.jsonc:228-232`）⇒ 文档与配置不一致。本节点按**配置**判定「plan 仍是派发主体」；若父按「已退役」口径读 ADR，则 D7 的三值增补应改为「二值 → 一值 + build」重新评估。
- （必须上报）`build-capability-dual-source` —— `build` 的 delegate 能力面有**两个真源**（配置 `opencode.jsonc:43-113` 与能力块 `prompts/build.md:508-513`），且守卫是逐字派生比对 ⇒ 开权限是原子改动。这是**安全属性**（不可能悄悄发生），但也是改动成本：任何「临时试点」都会撞红。
- （薄弱点）`stop-guard-inprocess` —— 停机门控是进程内 `Map`（`lib/delegate-core.ts:363-397`）；本 RESULT 按「`build` 与 delegate 插件同宿主进程」假设推导 K3。若未来出现跨进程派发（如独立 CLI），该守卫**结构上不可见**，需另立机制。**未实测**。
- （薄弱点）`adr-line-drift` —— ADR `:15` 把 `ALLOWED_AGENTS` 记作 `lib/delegate-core.ts:96-98`、把 `PLAN_REF_ROOTS` 记作同文件 `:1278`（`docs/adr/ADR-plan-multi-session-collaboration.md:51` 亦记 `:1278`），当前实为 `:103-105` 与 `:1321`。本 RESULT 一律按**代码现行号**引用，不复抄 ADR 行号。
- （薄弱点）`scope-diff-not-a-gate` —— `out_of_scope_files` 只是 ledger 字段（`lib/delegate-core.ts:2625`），**不改变** `outcome`（只有 `no_work_evidence` 会把 `succeeded` 降为 `unverified`，`:2615-2618`）⇒ 「越界被记录」≠「越界被拦」。BRIEF 所说的「差集检测」实为**事后观测**；若下游（n4）要把它做成闸门，属新增判据，不在本节点。
- **待父裁决**：`build` 编排 `plan-worker` 波次（现权限已允许、无 prompt 消费者）是否算「第二条通道」？本节点按 n1 的通道定义判**不算**（`plan-worker` 只能写 topic 树，`opencode.jsonc:1491-1494`，不产生实施写者），故未纳入「并存」评估。若父按「执行体数量」计，则应把它补进 K1 的触发条件。
- **上游语义（未在本仓核实）**：`git worktree` 的 ref / 锁行为、宿主 `subagent` 的并行实现方式 —— 本节点仅转引 n2 与 `docs/adr/ADR-front-multi-backend.md:155`、`:157` 的既有实测记录，未重跑。

## STATUS: COMPLETE
