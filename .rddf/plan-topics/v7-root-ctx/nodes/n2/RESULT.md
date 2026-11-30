# n2 写隔离方案选型 — 结论与论证

> 节点：`n2`（deps 空，无上游交付物）。本节只回答「若做 `build` 多 wave 并行实施，用哪种写隔离」，
> **不设计判据面（n4）**、**不设计合并语义（n3）**、**不讨论要不要做（n7）**。
> 取证口径：全部引用直接取自本仓文件（含 `path:line`），**未**依赖 `n1` 的测绘结论（`n1` 截至本节点产出时
> 仅有 `BRIEF.md`，无 `RESULT.md`）。凡属上游 git / 宿主行为、本节点未复跑的，显式标注「上游语义」。

---

## 结论（第一屏）

**推荐 = C-A：每 wave 一个独立 git worktree，树内仍单写者。**

- 理由一：现有四条不变式里，唯一把「写隔离」变成可机判事实的是 **`scope` + `git status` 差集**，
  而该判据的判定单元本来就是 **`workRoot`（工作树）**，不是文件、也不是目录
  （`lib/delegate-core.ts:476`、`:2504`）。worktree 方案不改判据，只改「同一工作树」的取值 ⇒ **零判据改动**。
- 理由二：D4 的单槽拒绝是**按工作树**生效的（`docs/adr/ADR-front-multi-backend.md:155`），
  「两个 linked worktree 各派一个都成功」是**既有已验事实**（`docs/MULTI-AGENT-DESIGN.md:1210`、
  `docs/adr/ADR-front-multi-backend.md:419`）⇒ 无需拆槽、无需动 delegate 内核。
- 理由三：其余三个方案要么**机制在 git 层不存在**（C-B 同树多分支），要么**必须拆单槽才成立、拆完即
  正撞 D4 原文**（C-C），要么**放弃目标本身**（C-D）。C-E（subagent 提权可写）已被既有裁决明确否决
  （`docs/adr/ADR-plan-delegate-engineering-session.md:29`）。
- 明确否决：`C-B 分支隔离（同工作树）`、`C-C 目录/子树隔离（同工作树）`、`C-E subagent 提权可写`。
  `C-D 不并行 + 上下文外置` 是**对照项 + C-A 的降级路径**，不是并列推荐。
- 三条必须先被父看见的边界：
  - （最重）`worktree-merge-second-writer` —— worktree **不消灭**第二写者，只把它推迟到合并点；跨树同一文件
    可被写两次 ⇒ 「每文件恰一写者」退化为「每树每文件恰一写者」。合并语义归 `n3`，本节点只登记。
  - （必须上报）`global-quota-caps-waves` —— 全局并发上限默认 **3**（`lib/delegate-async.ts:96`，`countActiveBackends`
    跨 owner / 跨工作树计数），**wave 并行度硬上限 = 3**，与「多 wave 全开」不是同一件事。
  - （必须上报）`plan-ref-existence-in-worktree` —— `plan_ref` 相对路径的解析根是 `project_dir`
    （`lib/delegate-core.ts:1353-1356`），且**只校验文件存在**（`:1358`）⇒ 若 `project_dir` 指向新建 worktree，
    父刚写但**未提交**的计划文件在树内不存在 ⇒ 派发被拒。这是 C-A 唯一会在正例上翻车的点。

---

## 0. 待对照的四条不变式（I1–I4）与机读落点

| # | 不变式 | 现在由什么保证 | 机读落点 |
|---|---|---|---|
| I1 | **写隔离 = `scope` 允许集 + 委托前后 `git status` 差集**，差集外的变更即越界 | 权限组装（每会话） + 事后差集 | `lib/delegate-core.ts:553`（`scopeEditRules`）、`:1266`（`classPermissions`）、`:2099`（`outOfScopeFiles`）、`:2504`（`statusBefore`） |
| I2 | **同一 `workRoot` 同时只允许一个后端**（全局单槽，与 owner 无关） | 占槽拒绝点（同步/异步共用一个谓词） | `docs/adr/ADR-plan-delegate-engineering-session.md:77`、`:96`；`lib/delegate-core.ts:410`（`slotBusyHolders`） |
| I3 | **计划先行**：派可写实施必须带**存在**的计划文件（accepted roots 闭集） | 每次派发的运行期校验 | `lib/delegate-core.ts:1321`（`PLAN_REF_ROOTS`）、`:1358`（`validatePlanRef`）；`docs/adr/ADR-plan-multi-session-collaboration.md:51`（`plan-topics` 不在其中） |
| I4 | **每文件恰一写者**（单一写者 ⇒ 并行零写冲突） | 协议 + 独占锁 + 事后核对，**非权限强制** | `docs/adr/ADR-plan-multi-session-collaboration.md:40`、`:113`、`:213` |

补充一条**范围约束**：D6 明说「写隔离（scope 规则 + `git status` 差集）、单槽…… **全部不动**」
（`docs/adr/ADR-plan-delegate-engineering-session.md:88`）⇒ 任何「拆单槽 / 换差集口径」的方案都在改关闭范围。

---

## 1. 候选方案

### C-A worktree 隔离（推荐）

**机制**：父（根 plan 会话）在每 wave 开始前 `git worktree add <repo>-wave-<k> -b wave/<topic>/<k>`，
把 `project_dir` 指向该 worktree 后派发；`canonicalRoot` 归一得 **`stateRoot` = 主仓、`workRoot` = 该 worktree**
（`lib/delegate-core.ts:482-496`）。生命周期由**父**持有：建树 → 派发（该树唯一后端）→ 交付/合并 → `worktree remove`
+ 分支处置。插件**不自建** worktree（`docs/adr/ADR-front-multi-backend.md:175`）。

**隔离粒度**：**工作树级**（一个 git worktree = 一个 `workRoot` = 一个槽 = 一个写者）。

**对现有不变式的影响**（逐条）：

- **I1 差集**：不破坏，且这是它相对其他并行方案唯一的硬优势。两个 linked worktree 有**独立 git index 与独立工作树**
  ⇒ 差集的 `before`/`after` 恒在同树内可比（`:2504` 的基准就是 `workRoot`，`:476` 已写明「在主仓跑 `git status`
  数不到 worktree 的变更」）。D4 的原话是「按 owner 分槽会让两个后端**同时写同一工作树**」（`:77`）——
  worktree 方案**不是按 owner 分槽，而是按工作树分槽**，两个写者**不在同一工作树** ⇒ D4 的适用前提不成立，
  论证不被绕过、而是被满足。
- **I2 单槽**：不冲突。槽键已是 `workRoot`（`docs/adr/ADR-front-multi-backend.md:155`），每树一槽，树内仍单写者。
  但**全局配额跨树共享**：`countActiveBackends` 按 `listDelegatedSessions` 全量计（`lib/delegate-async.ts:1337`），
  默认上限 3（`:96`）⇒ 并行度 ≤ 3（`global-quota-caps-waves`）。
- **I3 计划先行**：机制上不冲突（校验按次执行，与树数无关），**但有一个正例会翻车的坑**：`plan_ref` 相对路径
  以 `project_dir` 解析（`:1353-1356`）且只判存在（`:1358`）⇒ 未提交的计划文件在新树里不存在
  （`plan-ref-existence-in-worktree`）。绝对路径可绕，但仍须命中 accepted roots 正则（`:1321`）且在盘上。
- **I4 单一写者**：**树内成立、树间失效**。两个 wave 可以在各自分支写**同一文件**，合并时必然出现「第二写者」
  （`worktree-merge-second-writer`）⇒ 范式降级为「每树每文件恰一写者」。这不是实施瑕疵，是并行本身的代价，
  归 `n3` 处理。

**代价**：

- **生命周期无主**：建树/清理策略全归调用方；`ctx.worktree.create` 拿不到 `projectID`（`docs/adr/ADR-front-multi-backend.md:175`，
  「不配即定时炸弹」）⇒ 新增一层运维面（`worktree-lifecycle-ownerless`）。
- **运行态不随树**：`stateRoot` 恒主仓（pair / ledger / `role-claims.json`，`lib/delegate-core.ts:469-476`、
  `docs/adr/ADR-role-aware-permissions.md:88`），而 `.rddf/state` 是被 ignore 的运行态 ⇒ 新树里没有角色/租约文件，
  需每树重生（好在租约键含 `workRoot`，不同树不互斥，`docs/adr/ADR-role-aware-permissions.md:88`）。
- **新增不变式**（须写死，否则是隐形债）：树命名与归属、清理时机、合并顺序（`n3`）、失败树是否保留。
- **`stateRoot` 共享是双向的**：好处是台账与配额天然统一、可观测；坏处是一个 wave 的资源占用会挤压另一个 wave 的配额。

**失效模式**（该方案自身会怎么坏）：

1. **清理泄漏**：父崩溃 / 忘 `worktree remove` ⇒ 目录与 `wave/*` 分支累积，下一次 `git worktree add` 撞同名分支。
2. **未提交输入缺失**：计划文件、`.rddf/` 声明类文件未提交 ⇒ 树内不存在 ⇒ 派发被 `plan_ref` 拒，或构建/判据假红
   （**假红比漏判更危险**，会训练父忽略红）。
3. **上游 git 语义**（未在本仓复核）：同分支被两个 worktree checkout 会被 git 拒（`docs/adr/ADR-front-multi-backend.md:157`
   记为已测），detached HEAD / 手动 `update-ref` 仍可造成 ref 竞态 ⇒ 属**可检测的失败**，但检测点在 git，不在本仓判据。
4. **配额 starvation**：第 4 个 wave 被 fail-fast 拒（不排队，`lib/delegate-async.ts:1337-1347`）⇒ 父必须自己排波次，
   并行不会「自动铺满」。
5. **合并期无判据**：两个树都对、合起来红（语义冲突）⇒ 本方案对此**零防护**，全部外推到 `n3`/`n4`。

### C-B 分支隔离（同工作树）

**机制**：设想两个后端在同一 `workRoot` 上各 checkout 一条分支 —— **git 层不允许**：一个工作树同一时刻只有一个 HEAD
与一份 index；「同工作树两分支并存」不是待实现的功能，是**不存在的机制**。唯一可变体是**单后端顺序切分支**
（`git checkout` 在两次派发之间），那已是串行，不是隔离。

**隔离粒度**：名义**分支级**，实际 **0**（共享工作区 + 共享 index）。

**对现有不变式的影响**：

- **I2**：直接撞墙 —— 两次派发落在同一 `workRoot` ⇒ 第二个被 `slotBusyHolders` 拒（`lib/delegate-core.ts:410`）；
  若要为它让路就得拆单槽，那正是 D4:77 禁止的形状。
- **I1**：即使强推（拆槽后），差集也会失真 —— `statusBefore` 取自切分支前的树，`after` 取自切分支后的树，
  `changedSince`（`:2093`）会把**分支间差异全部算成本轮变更** ⇒ 差集语义被污染。
- **I3**：无关（不变）。
- **I4**：字面上「同一时刻一个写者」，但那只是串行，**没有任何隔离**价值。

**代价**：改动面看起来小（只动分支），实际要么不可实现、要么必须改单槽 → 与「不改写隔离与单槽」（D6:88）冲突。

**失效模式**：切分支会**覆盖另一后端未提交的产物**；共享 index 的锁争用；构建产物目录互相污染
（`docs/adr/ADR-front-multi-backend.md:148` 已写明「同一工作树上两个后端并发写 = 共享工作树互踩」，
「事后检测兜不住工作树层的破坏」）。

### C-C 目录/子树隔离（同工作树）

**机制**：同一 `workRoot` 内放两个后端，各自 `scope` 指向不相交目录（权限层能表达：`scopeEditRules` 按
`<dir>` 与 `<dir>/*` 双条放行，`lib/delegate-core.ts:553-573`）。前提是**先拆单槽**或新增并行旁路。

**隔离粒度**：**目录级**（权限层可表达），但**检测层不可归因**。

**对现有不变式的影响**：

- **I2**：必须拆 —— D4:77 的原文就是把「两个后端同时写同一工作树」判为不可接受；一旦拆槽，D4 的整条推理
  （单槽是写隔离的来源）被推翻，而 D6:88 明说单槽不动。
- **I1**：**结构性失败**。`git status` 差集是**整树 union**，git **不记录写入者**
  （`docs/adr/ADR-plan-multi-session-collaboration.md:330`）⇒ `outOfScopeFiles`（`:2099`）对每个后端都会把
  **对方的变更**判成越界 ⇒ 双向假阳性。实测先例：单节点口径下报出 15+ 条假阳性，后果是
  「alert fatigue ⇒ 父学会忽略 scope-check ⇒ 连真越界也被一并忽略」（同上 `:336-337`）。
- **I3**：无关（不变）。
- **I4**：字面成立（写集不相交）；但「字面成立」正是本方案的危险之处 —— 判据看不到，协议才看到。

**代价**：改动面**最大**（槽表 / `claimSlot` / 锁 / 台账全部要按「同树多槽」重写），却换来一个
**判据层无法证实的不变式**；且与「不改写隔离与单槽」的关闭范围正面冲突。

**失效模式**：假阳性常态化；共享路径（构建产物、lock 文件、`.rddf/state/`、`.git/`）仍互踩；跨 scope 的
rename / 移动天然越界；`git index` 锁争用（`docs/adr/ADR-front-multi-backend.md:148`）；真正的越界被噪声淹没。

### C-D 不并行 + 上下文外置（对照项）

**机制**：一个 worktree 一个后端，wave **串行**；把「多 wave 需求」换成**上下文外置** —— 子产出落
`RESULT.md`、父只读指针与摘要、必要时用合成节点卸载根上下文（`docs/adr/ADR-plan-synthesis-offload.md:130`）。

**隔离粒度**：**进程级串行**（同一时刻零竞争），写集 = 整树。

**对现有不变式的影响**：**四条全部零新增、零改动**（I1/I2/I3/I4 原样成立）。这是本方案唯一但决定性的优点。

**代价**：**放弃并行**（wall-clock 线性）；根上下文仍要吸收每波产出 —— 实测根全 topic 增量 ≈ 114,842 tokens，
其中合成读入占 69%（`docs/adr/ADR-plan-multi-session-collaboration.md:291`）⇒ 不配合成节点时，「不并行」并不等于「省上下文」。

**失效模式**：长波阻塞整体；口径上容易被误当「已经解决了并行问题」（实际上只是把问题换成等待）。

### C-E subagent 提权可写（补位否决项）

**机制**：给 `plan-worker` 开 `edit src/**`，或用 `subagent` 拉一个可写 agent 顶替 delegate。

**隔离粒度**：名义「按节点」，实际 **0**（无 scope 允许集、无差集、无槽位、无台账）。

**对现有不变式的影响**：I1 无（没有 scope 概念）、I2 无（不进槽位表）、I3 无（不受 `plan_ref` 约束）、
I4 无（无登记、无归属）。四条全部缺席 —— 这正是它被否决的原因，不是它「没影响」。

**代价**：看起来最低（不改任何机制），实际把最危险的东西（能写但无保护）免费发给模型。

**失效模式**：不可观测、不可回收、不可归因；越界写只能靠人眼比对。

---

## 2. 选项对比表

| 方案 | 隔离粒度 | 结论 | 理由 |
|---|---|---|---|
| **C-A worktree 隔离** | 工作树级 | **推荐** | 判据判定单元本就是 `workRoot`（`lib/delegate-core.ts:476`）⇒ 零判据改动；每树一槽是既有已验行为（`ADR-front-multi-backend.md:155`、`MULTI-AGENT-DESIGN.md:1210`）；D4 的前提（同一工作树）自然不成立 |
| C-B 分支隔离（同工作树） | 名义分支 / 实际 0 | 否决 | 机制在 git 层不存在（一树一 HEAD）；强做则落回同一 `workRoot` ⇒ 正撞 D4:77，且差集跨分支失真（`changedSince` `:2093`） |
| C-C 目录/子树隔离（同工作树） | 目录级（权限层可表达、检测层不可归因） | 否决 | 必须先拆单槽（撞 D4:77 与 D6:88）；差集是树级 union 且 git 不记写者（残留 #10 `:330`）⇒ 双向假阳性 + alert fatigue（实测 15+，`:336`） |
| C-D 不并行 + 上下文外置 | 进程级串行 | 对照项 / 降级路径（**非**推荐） | 四条不变式零改动，但**放弃目标**（无并行）；且不配合成节点时根上下文仍要吞 114,842 tokens（`:291`） |
| C-E subagent 提权可写 | 无 | 否决 | 既有裁决：「能写但没有上述任何保护」的通道「比没有更危险」（`ADR-plan-delegate-engineering-session.md:29`） |

---

## 3. 推荐与明确否决

**推荐（单一）**：**C-A —— 每 wave 一个独立 git worktree，树内严格单写者（一个后端）**。
配套硬约束（否则推荐不成立）：① 一个 worktree 同时只派一个后端；② wave 数受全局配额 3 约束；
③ 计划文件在派发前必须对目标树可见（提交，或走绝对路径且命中 accepted roots）；④ 树的清理与合并顺序在
`n3`/`n4` 落地前**不得**由模型自由裁量。

**明确否决 C-B（分支隔离，同工作树）**：否决理由**直接引用 D4 的单槽论证** —— 「单槽是写隔离的来源；
按 owner 分槽会让两个后端**同时写同一工作树**，破坏 `scope` + `git status` 差集检测的前提」
（`docs/adr/ADR-plan-delegate-engineering-session.md:77`）。分支隔离的全部可变体都落在「同一工作树」内，
正是该句禁止的形状；且 git 层根本不提供同树多分支并存（`docs/adr/ADR-front-multi-backend.md:157`）。

**明确否决 C-C（目录/子树隔离）**：两条理由，均引既有条文而非自创：① 与 I2 冲突，且拆除单槽即违反
D6「写隔离（scope 规则 + `git status` 差集）、…… 全部不动」（`docs/adr/ADR-plan-delegate-engineering-session.md:88`）；
② 与 I1 的**归因缺口**冲突 —— git 不记录写入者 ⇒ 同树并行时越界核对必然假阳性（`docs/adr/ADR-plan-multi-session-collaboration.md:330`、`:336`）。

**明确否决 C-E（subagent 提权可写）**：`subagent` 的定位是「临时、只读、单次问答」，「无登记、无台账、无 workRoot
槽位、无停机证据门控、无 scope 越界检测」，用它拉可写 agent 得到的通道「比没有更危险」
（`docs/adr/ADR-plan-delegate-engineering-session.md:29`）；且它同时绕过 I3（`plan_ref` 强制，`:1321`）。

**C-D 的定位**：不是第三个「也可以」，而是 **C-A 不可用时的降级路径**（非 git 目录、worktree 无法准备、
配额被占满）。降级必须在产物里写明「本次未并行」，不得伪装成并行成功。

---

## 4. 隔离机制与写集粒度的关系（最细能到哪一级）

必须先分清两层，否则「隔离到文件级」是空话：

**（a）权限层强制 —— 运行期真的能拦住写**：
- delegate 后端：允许集是**每会话组装**的（`classPermissions`，`lib/delegate-core.ts:1266-1288`），
  `scope` 项既可是目录也可是单文件，落成 `edit` allow 两条（`<p>` 与 `<p>/*`，`:553-573`），
  外层由 `edit:* deny` 兜底（`:555`），并有 `role_class` 上限硬拒（`:1134-1195`）。
  ⇒ **粒度上界 = `scope` 项（目录或单文件前缀）**。
- `plan-worker`（subagent 通道）：权限 = **该 agent 的静态配置**（`docs/adr/ADR-plan-multi-session-collaboration.md:14` 事实⑤），
  路径匹配是 Wildcard 前缀语义、`*` 跨斜杠（同文件事实⑦）⇒ 只能到 **topic 树粒度**，到不了 `nodes/<id>/`。

**（b）核对层（事后判定）—— 只能到整树**：
- `git status` 差集与 `outOfScopeFiles` 以 `workRoot` 为基准（`lib/delegate-core.ts:476`、`:2504`、`:2099`），
  git 不记录写入者（`docs/adr/ADR-plan-multi-session-collaboration.md:330`）⇒ **同一工作树内无法把变更归因到
  写者/节点**。实测结论是同树并行下 `scope-check` 报 15+ 条假阳性（`:336`）。

**⇒ 由此得到本节点最关键的判据性结论**：在现有宿主能力下，**可机判的写隔离最细 = 一个 git 工作树一个写者**。
再往下（同树内目录级 / 文件级）只能做到「权限层**可能**拦得住，但事后**判不出、出事归不了因**」。
后果具体有三条：

1. **假阳性常态化**：每个后端都把兄弟的变更当越界 ⇒ 父开始忽略越界告警 ⇒ 真越界与噪声不可区分（`:336-337`）。
2. **假阴性不可见**：权限层漏一条（如构建产物目录、共享 `lock` 文件）⇒ 无任何核对能发现，因为差集看不出谁写的。
3. **「每文件恰一写者」退化为**「每**树**每文件恰一写者」（`docs/adr/ADR-plan-multi-session-collaboration.md:40`
   的范式在并行下只在树内成立）；这条**不是**权限层问题，而是判定单元问题，任何不改 git 的方案都无法修。

补充一条限制：**非 git 目录**下 `canonicalRoot` 回退为 `vcs:false`（`lib/delegate-core.ts:500`）⇒ 差集恒空、
worktree 也不可用 ⇒ 这类工程**只能**走 C-D（串行 + 协议），不能宣称有写隔离。

---

## 5. 遗留与待父裁决

1. （薄弱点）`worktree-lifecycle-ownerless` —— worktree 的创建/清理归父会话还是归一个薄 CLI，本节点无裁决权；
   既有条文只说「不自建」（`ADR-front-multi-backend.md:175`），没说不许「薄 CLI 代建」。
2. （必须上报）`plan-ref-existence-in-worktree` 的处置口径（要求 wave 前提交计划 vs 允许绝对路径引用主仓计划）
   属流程约定，建议交 `n4` 收进判据面，避免落到「模型每次自己猜」。
3. （最重）`worktree-merge-second-writer` 的合并语义与冲突裁决点**全部**在 `n3` 的写域内，本节点只登记不设计。
4. `n1` 未产出 `RESULT.md` ⇒ 本稿的四条不变式直接取自 ADR 与 `lib/`；若 `n1` 的测绘与本稿冲突，请父裁决以谁为准
   （本稿的所有主张都带 `path:line`，可逐条复核）。
5. 上游语义（未在本仓复核）：git「同一分支不能被两个 worktree 同时 checkout」、`git worktree add` 的 ref 行为。
   本稿引用的是 `docs/adr/ADR-front-multi-backend.md:157` 的**既有实测记录**，**未**在本节点重跑。

## STATUS: COMPLETE
