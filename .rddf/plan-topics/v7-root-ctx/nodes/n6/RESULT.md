# RESULT — n6：与 `rdd-builder` P2 worktree 模式的关系

> 类别标注：**〔事实〕** = 本仓文件可直接指认（带 `path:line`，全部于 **2026-11-30** 现读核对）；**〔上游语义〕** = rdd-builder 产品侧语义，**未在本仓核实**；**〔推断〕** = 由多条事实推出、仓内无单条明文；**〔建议〕** = 供父 / m1 取舍，不是判定。
> 范围：只判「P2 worktree/branch 准备」与新通道的关系。**不改** `rdd-builder`、**不重复** n2 的隔离选型、**不设计**合并语义（n3 面）。

## 0. 结论先行（单一推荐）

**〔建议〕关系是「复用」—— 机制复用、路径分层并存；既不是「并存第二套 worktree 机制」，也不是「替代」。**

准确表述：**P2 的 worktree 模式仍是唯一的 worktree 生命周期（隔离单位 `workRoot`、双根状态、`iteration.json` 状态面、归档前 commit 判据全部原样沿用）；新通道只在它**上面**加一层「编排层」——决定建几棵树、何时建、派给谁、何时收（join）；P2 的准备步骤在 wave 路径上由编排者**前置完成**，因而 `worktree context 已设` 这一既有前置让 backend 跳过重复准备。两者是同一机制的两个入口，不是两份实现。**

三条可分别核对的布尔量：

| # | 命题 | 值 | 依据 |
|---|---|---|---|
| B1 | P2 的产物面（worktree / 分支 / `in_worktree` 状态 / 无 commit gate）可被 wave 通道沿用，不必新造 | **真** | `prompts/build.md:413`、`:315`、`:429` |
| B2 | P2 能被 wave 编排器**当函数调用**（可脚本化、可判成功） | **假**（现形态） | 全仓 grep `worktree add` 零命中；只读面仅 `git worktree list`（`scripts/agent-guard-rules.ts:28`） |
| B3 | P2 能在本仓被**核实**到步骤层 | **假** | 项目级 `skills/**` 只有 `cpp-pro`；`~/.agents/skills/**` 为 `external_directory` deny（本会话两条都实测拒读） |

⇒ **推荐「复用」的直接理由**：只有复用能同时满足「worktree 元数据单写者」与「不复制状态口径」；B2/B3 说明复用的是**纸面契约**而非已实测机制，因此复用必须附带一条核实前置（见 §7 的 `p2-unverifiable-upstream`）。

## 1. rdd-builder P2 现状

### 1.1 可核实性声明（先立规矩）

- 〔事实〕`rdd-builder` 属 rdd-workflow 产品侧 skill，**不在本仓**：项目级 `skills/**` 实测只有 `skills/cpp-pro/SKILL.md`；`~/.agents/skills/rdd-workflow/skills/rdd-builder/**` 与 `~/.config/opencode/skills/rdd-builder/**` 两条读取路径均被 `external_directory` 拒绝（`read` / `glob` / `shell` 三通道一致拒）。
- 〔事实〕本仓只做**探测**：`scripts/rdd-skills.sh:56` 把 `rdd-builder` 列在内置兜底清单，且同文件 `:30-34` 明说该清单「正常路径下**不参与判定**」；可用性终裁在 `skill` 工具（`docs/MULTI-AGENT-DESIGN.md:329`「脚本只是预筛」）。
- ⇒ 本节之后凡「P2 做了什么」的细节，只到**本仓语义落点**层；**不编造 SKILL.md 的 `path:line`**（BRIEF 验收口径要求）。
- 唯一可引的上游文本是**本仓二手转述**：`docs/rdd-workflow-product-issues.md:138-140` 引了上游 `skills/rdd-builder/SKILL.md:291`、`:401-403`。它是「本仓作者读上游后的记录」，不是上游现值。

### 1.2 本仓可确认的 P2 事实

| # | 事实 | 引用 |
|---|---|---|
| F1 | `builder` 的内置流程 = 建 change（proposal/design/tasks）→ 写 `.rddf/plans/<name>.md`（TDD 5 步）→ **worktree 或轻量执行** → 跑测试 → commit；P2 有**两种形态**，worktree 不是唯一路径 | `prompts/build.md:413` |
| F2 | 下游增强 `execute` 的前置写在同一行：「`.rddf/plans/<name>.md` 已存在 + **worktree context 已设（或 lightweight 模式）**」——「**已设**」意味着可由别人设，这是复用的接口面 | `prompts/build.md:413` |
| F3 | P2 的机器可读产物是 **change 状态**：P3 归档门的可检测信号 = `iteration.json` 中 `status ∈ {in_worktree, completed}` 且 `tasks_done == tasks_total > 0` | `prompts/build.md:315` |
| F4 | `iteration.json` 由 `rddf` CLI **单写**，agent / verifier 均不得手写 | `prompts/build.md:375` |
| F5 | P2 **没有** commit gate（v5 起删除）；commit 语义由 `archive.sh::check_worktree_commits` 在**归档前**强制 | `prompts/build.md:429` |
| F6 | P0 / P2.5 是 **HARD pause**：用户必须显式选择，agent 不替用户拍板 | `prompts/build.md:428` |
| F7 | 建树权只在 builder 面：verifier 段明写「**不得** stash / checkout / **新建 worktree**」 | `prompts/build.md:358` |
| F8 | 双根判别式：状态文件恒落 `stateRoot`（worktree 下 = 主仓），`git status` 差集与 scope 解析用 `workRoot` | `prompts/build.md:204-208` |
| F9 | 全仓**零** worktree 脚本：`worktree add` 在 `*.ts|*.sh|*.py|*.jsonc` 中零命中；只读白名单仅 `git worktree list` | `scripts/agent-guard-rules.ts:28` |
| F10 | P2 的三处落点**仍不存在**：`.rddf/wt/**`、`.rddf/state/builder/**`、`.rddf/state/.planner-handoff.json`（2026-11-30 glob 实测无文件）；与既有登记一致 | `.rddf/reviews/adr-plan-multi-session-collaboration-residue-registration.md:60`（X6） |
| F11 | `.rddf/plans/**` 现存 3 份，且首行自述「builder 产出」 | `.rddf/plans/plan-multi-session-collaboration.md:1`（另有 `session-alignment-contract.md`、`cross-repo-workspace-check.md`） |
| F12 | `docs/guard-authoring.md:222` 仍写「`.rddf/plans/**`（rdd-builder P1 产物，**当前不存在**，出现时按注释扩）」——与 F11 直接矛盾（**过期快照未刷新**，X6 的附带发现至今未修） | `docs/guard-authoring.md:222` |
| F13 | `delegate` 侧与 `rdd-builder` **无已登记关联**：`docs/adr/ADR-plan-delegate-engineering-session.md` 全文无 `rdd-builder` 命中；唯一交点是 `build` 在后端白名单里 | `lib/delegate-core.ts:103-105`；ADR 全文（grep 0 命中） |
| F14 | 本仓可核实的「配额」只有两条：① 每 `workRoot` 一槽（同一仓的 linked worktree 各自一槽）；② 全局活跃后端默认 3、可用 `RDDF_MAX_ACTIVE_BACKENDS` 覆盖 | `lib/delegate-core.ts:151-178`、`lib/delegate-async.ts:95-101` |
| F15 | 角色租约键 = `(workRoot, role)`，**主会话 ↔ 后端同角色 ⇒ 拒绝；异角色 ⇒ 并行** | `lib/role-lease.ts:313-317`、`docs/adr/ADR-role-aware-permissions.md:93` |
| F16 | `prompts/build.md` 被多份 **active** 回滚清单逐字节钉住（`find` 串） | `.rddf/rollback/plan-delegate.json:56`、`:241`、`:246`；`.rddf/rollback/governance-paths-config.json:133`、`:138`、`:143`；`.rddf/rollback/role-class-write-set.json:239-279`；状态 `active` 见 `.rddf/rollback/registry.json:41-43`、`:181-183`、`:155-157` |

### 1.3 P2 的「产物 / 落点 / 执行者」

〔事实〕可核实的**产物面**只有三项：
1. **一个 worktree + 一个分支**——形态由 F1 给出；**具体命令、目录（`.rddf/wt/<name>`？）、分支命名属上游语义，未核实**，且 F9 说明本仓没有任何脚本能生成它们。
2. **`iteration.json` 的 change 状态**推进到 `in_worktree`（F3），由 `rddf` CLI 写（F4）。
3. **不设 commit gate**（F5）⇒ P2 结束时工作区**可能未提交**。

〔事实〕**执行者** = `builder` 角色会话（主会话本身，或 `agent=build` 的 delegate 后端——`ALLOWED_AGENTS` 含 `build`，F13）。
〔上游语义，未核实〕P2 通常还含「按 change 名派生 branch 名」「把 change 标 in_worktree」「HARD pause 让用户选隔离策略（P2.5）」。本节点**不以**这些细节作判据。

### 1.4 两处**本仓内部**的 P2 文档漂移（新发现，影响复用可信度）

- 〔事实〕`docs/MULTI-AGENT-DESIGN.md:330` 仍写「P2 的 **COMMIT GATE** 与全局『commit 由工具层验证门决定』冲突时全局规则优先」；而 `prompts/build.md:429` 明写「P2 **没有** commit gate（v5 起已删除）」⇒ 前者是**历史陈述未撤**。
- 〔事实〕`prompts/build.md:356`「本仓后端**被禁止 commit**」与 `:456`「被派发的**后端 session 可以 commit**」仍并存（X5 登记的矛盾仍在；其原指针 `:455` 已漂到 `:456`）。
- ⇒ 结论：**「P2 到底有没有 commit 门」在本仓有两套说法**，复用时只能以 `prompts/build.md:429`（较新、给了 v5 依据）+ 归档门 `check_worktree_commits` 为准。

## 2. 可复用点（复用方式 + 代价）

| # | 复用机制 | 复用方式 | 代价 / 限制 |
|---|---|---|---|
| R1 | **worktree 作为隔离单位**：每树一槽 + 每树一角色租约 | wave 不新建槽位表：1 wave = 1 linked worktree = 1 后端，`slotOccupants(workRoot)` 与 `leaseKey(workRoot, role)` 自动给出互斥与上界（F14/F15） | 零新代码；但上界被继承为「每树 1 后端 + 全局 3」⇒ wave 数 > 3 必然排队（排期而非并行） |
| R2 | **stateRoot / workRoot 双根归一** | wave 的 `role.json` / `pair.json` / `iteration.json` 自动落主仓 stateRoot（F8），回收 worktree 时无需搬状态 | 零成本；硬约束：wave 的**账**不得落 worktree 副本（否则主仓读不到） |
| R3 | **`worktree context 已设` 前置**（F2） | 编排者先建树，backend 直接视为前置已满足、跳过 P2 准备 | ① **不可机判**（无插件校验 context 由谁设）；② 该前置的载体 `execute` **已退役**（见 §7 `execute-skill-retired`），所以只能复用语**义**、不能复用「调 execute」这种表述 |
| R4 | **`iteration.json` 的 change 状态**（F3/F4） | wave 的完成 / 归档判据沿用同一字段，不新造 wave 状态文件 | change 粒度 ≠ wave 粒度时判不出「哪个 wave 完成了它」（C2）；且只能由 `rddf` CLI 写 |
| R5 | **归档前 `check_worktree_commits`**（F5） | wave backend 在自己树里 commit，P3 归档门无需改动 | 合并（n3）必须早于归档；P2 自身不强制 commit ⇒ 编排者要**自加**「join 前必须有 commit」（C4） |
| R6 | **既有「同仓并行 = 先建独立 worktree 再分别 dispatch」口径** | 把同一条口径从 front 侧搬到 build 侧，不发明新语义 | 使编排者必须持建树权；而 F7 说明建树权只在 builder 面（plan-worker / 只读 agent 的 shell 白名单无 `git worktree add`） |

〔事实·支撑 R1〕`prompts/front.md:78`：「同仓要并行 ⇒ 先准备独立工作树……否则同一工作树只能串行」——新通道不是新发明，是把一层编排加到既有口径上。
〔事实·支撑 R1/R2〕租约与槽位同键同临界区（F15）；「主 `architect` + 后端 `verifier` 同树并行 ✅」是既有用例（`docs/adr/ADR-role-aware-permissions.md:93`、`:98`）⇒「编排者在 A 树、backend 在 B 树」天然合法；「编排者与 backend 同树同角色」则会被拒。

## 3. 冲突点（依据 + 触发条件）

### C1 worktree 创建者出现**双候选写者**
〔事实〕P2 把「worktree 或轻量执行」的选择与准备放在 **builder 自己**（F1）；新通道让**编排者**先建树再派。同一时刻 `.git/worktrees/**` 与分支命名空间出现两个候选写者。
〔事实〕工件规则是「同一工件在同一路径上只允许一个写入者」（`prompts/build.md:418`）；仓内**无任何 worktree 仲裁判据**（F9）。
⇒ 冲突是**结构性**的：必须二选一，否则 wave 路径上会出现双建 / 漏建（backend 以为要建，编排者已建好）。

### C2 两套标识：change 名 vs wave 名
〔事实〕P2 侧唯一机器可读标识是 **change 名**（F3）。
⇒ 一个 change 拆 3 个 wave：3 条分支（合法）但只有 1 条 `iteration.json` 条目 ⇒ 「哪个 wave 完成了该 change」在 P2 读入面上**不可判**。反向（1 wave 跨 3 change）语义成立，但 P2.5 的**每 change 一次 pause** 会与「一次批准、N 波并发」冲突（C3）。

### C3 每 change 的 HARD pause vs 每 wave 的无人值守
〔事实〕P0 / P2.5 是 HARD pause（F6）；后端**无人值守**、自检即自审自批（`prompts/build.md:631`、`:696`）。
〔推断〕多 wave 的价值来自「一次批准、N 波并发」。若每个 wave 的 backend 都走 P2 并触发 pause：① 后端会话里没有用户可答；② 交互成本随 wave 数线性增长，吃光并行收益。
⇒ **语义冲突**：P2 的暂停点必须**上提到编排层（一次）**，不能留在每 wave 的执行层。这是新增的批准面，仓内无对应记录位。

### C4 P2 不强制 commit，而 join 需要可判完成证据
〔事实〕P2 无 commit gate（F5），commit 义务延到归档前。
〔推断〕wave 的 join 必须在「有 commit / 有 tip / 差集非空」上判（n3 面）；照抄 P2 的宽松口径会拿到一个**空 tip**。
⇒ 复用 P2 必须**加**一条 P2 没有的前置：join 前该分支必须有 commit。**这是新增约束，不能写成零成本复用**。

### C5 P2 在本仓不可核实（方案级风险）
见 §1.1 与 §7 的 `p2-unverifiable-upstream`：连 `docs/rdd-workflow-product-issues.md:138-140` 登记的上游文本都自述**落点漂移**（SKILL.md 说写 `.planner-feedback.json`，实现写 `.rddf/improvements/*.md`）⇒ 上游文档不能当判据。

### C6（新）改 `prompts/build.md` 会撞**回滚清单逐字节钉子**
〔事实〕`prompts/build.md` 被 ≥3 份 **active** 清单钉住（F16）；机制 `rollback-manifest-enforcement` 于 2026-11-30 转 active 并新增 V1–V17 漂移判据（`docs/adr/ADR-rollback-manifest-enforcement.md:14`、`:20`）。
⇒ 复用若要落地成「在 builder 行里加一句编排层」，必须**同批**改清单 `find` 串 + 重跑 drill，否则 `tests/rollback-manifests.test.ts` 与 drill 双红。**v7-probe 的 n6 未登记这条**（该机制当日尚未转 active）。

## 4. 整合建议（单一推荐 + 否决项）

| 选项 | 判定 | 理由 |
|---|---|---|
| **复用**（P2 的 worktree 模式为唯一生命周期；新通道只加编排层；路径上分层：单 change 交互式走 P2、多 wave 走编排层） | ✅ **推荐** | 唯一不产生第二套 worktree 元数据写者、不复制状态口径的形态；并行能力来自「每树一槽」这一既有事实（F14/F15），不需要新机制 |
| **并存**（P2 一套、wave 一套，各自 provision） | ❌ 否决 | 两套都要写 `.git/worktrees/**` 与分支命名空间 ⇒ 直接违反单写者规则（`prompts/build.md:418`）；且本仓无 worktree 脚本可做仲裁（F9）。**注意**：否决的是「并存两套机制」，不是否决「两条使用路径共存」 |
| **替代**（wave 通道取代 P2） | ❌ 否决 | ① P2 属上游产品侧、本仓改不了（`docs/adr/ADR-plan-multi-session-collaboration.md:119` D8 明说 rdd-builder 的 owns 面不属本仓改）；② P2 内嵌 HARD pause（F6）与归档门 commit 判据（F5），替代等于重写归档判据链；③ 无 `.rddf/plans/**` 的 TDD 计划就不该开工（`prompts/build.md:413`），替代会把「计划先行」一并拆掉 |

**为什么不是「并存」的进一步说明**：本节点判的是**机制**关系。路径上确实会有两种用法，但**机制只有一套**（worktree 隔离 + 双根状态 + `iteration.json` + 归档 commits）。若父要的词是「路径并存」，本节点的答案是：**路径分层并存、机制复用** —— 措辞可争，方案只有一个。

## 5. 复用边界与职责归属

### 5.1 原样复用（不改）

| 面 | 依据 | 维护者 |
|---|---|---|
| worktree 作为隔离单位 + 每树一槽 | `lib/delegate-core.ts:151-178` | 本仓 `delegate` 插件（既有） |
| 角色租约 `(workRoot, role)` 与「同角色主/后互斥、异角色并行」 | `lib/role-lease.ts:313-317`、`docs/adr/ADR-role-aware-permissions.md:93` | 本仓 `role-lease` / `role-gate`（既有） |
| `stateRoot` / `workRoot` 双根判别式 | `prompts/build.md:204-208` | `lib/delegate-core.ts`（既有） |
| `.rddf/plans/<name>.md` 作为开工前置 | `prompts/build.md:413`、`.rddf/plans/plan-multi-session-collaboration.md:1` | 编排者产出 / backend 执行 |
| `.rddf/state/iteration.json` 作为 change 状态读入面 | `prompts/build.md:315`、`:375` | `rddf` CLI 单写 |
| 归档前 `check_worktree_commits` | `prompts/build.md:429` | 上游 `archive.sh`（未在本仓核实） |

### 5.2 必须新做（P2 不提供）

1. **worktree 生命周期编排**：建 N 棵树、命名、登记、回收——本仓零实现（F9）。
2. **wave ↔ worktree ↔ 会话 映射**：P2 的 `iteration.json` 只有 change 粒度（C2）。
3. **一次批准、N 波派发**：把 HARD pause 上提到编排层（C3）。
4. **join 前「必须有 commit」前置**（C4）。
5. **核实前置**：立项前实读 `rdd-builder` 的 P2 步骤（B3），否则复用建立在未验证契约上。

### 5.3 职责归属（owner，每个动作单一）

| 动作 | owner | 依据 / 理由 |
|---|---|---|
| 决定「这个 change 走 P2 还是走 wave」 | **用户**（在 build 主会话里显式选择） | P0/P2.5 本就是 HARD pause（F6），agent 不得代拍 |
| 建 / 删 wave worktree、建分支 | **build 主会话（编排者）** | 只有它有 `shell: "*": "allow"`（`opencode.jsonc:58-101`）；且这是 C1 二选一里的单写者；verifier 侧被明禁（F7） |
| 实施（改代码、跑测试、commit） | **wave backend（`agent=build` 的 delegate 后端）** | `lib/delegate-core.ts:103-105`；写动作只发生在后端 |
| 写 `.rddf/plans/<name>.md` 的执行段 | **wave backend（builder 类）** | `prompts/build.md:413`；plan 侧在同路径只有草稿权（`opencode.jsonc:214`） |
| 改 `.rddf/state/iteration.json` | **`rddf` CLI** | `prompts/build.md:375`「不得手写」 |
| 合并决策（wave → integ） | **build 主会话** | n3 范围；本节点只声明「不是 P2 的职责」 |
| 归档 gate | 上游 `archive.sh` | `prompts/build.md:429` |
| 若要改 `prompts/build.md` 的 builder 行 | **builder（治理面写者）+ 同批改回滚清单 + drill** | F16；治理面作用域含 `prompts/**`（`docs/MULTI-AGENT-DESIGN.md:332` 的工件归属规则同源） |

〔建议〕落成一句边界：**编排者不实施、实施者不编排**。它**不可机判**（差集只给路径不给写入者，见 §7 的 `orchestrator-write-unattributable`），只能靠事后 `git status` 差集 + 人工复核。

## 6. 对本仓工件归属的影响（逐路径，不写「按惯例」）

规则底座：**同一工件在同一路径上只允许一个写入者**（`prompts/build.md:418`；`docs/MULTI-AGENT-DESIGN.md:332`）。

### 6.1 `.rddf/plans/**`

- **owner = 执行该 wave 的 `build` 后端**（builder 类）。依据：`prompts/build.md:413` 把「写 `.rddf/plans/<name>.md`（TDD 5 步）」列为 builder 内置流程；盘上 3 份首行即自述 builder 产出（F11）。
- **plan 侧是草稿权、不是 owner**：`opencode.jsonc:214` 给了 `.rddf/plans/*.md` 的 `edit: allow`；一旦该文件被当 `plan_ref` 派发（accepted root，`lib/delegate-core.ts:1321-1326`），plan 必须**停写**。
- **编排者零写权**：build 主会话不得代写计划（否则与后端同路径双写）。
- ⚠ **文档面已过期**：`docs/guard-authoring.md:222` 仍称该路径「当前不存在」⇒ 该行**不再可作归属判据**，只能作历史（F12）。

### 6.2 `.rddf/plan-topics/**`

- **owner = plan 侧**：父 `plan` 写 `TOPIC.md` / `graph.json` / `BRIEF.md`（`opencode.jsonc:218`）；`plan-worker` 只写自己 node 的 `TODO.md` / `RESULT.md`（`opencode.jsonc:1491-1494`，前缀级、到不了 node 粒度）。
- **build 侧（编排者与 wave backend）在本路径零写权，且不得把 wave 计划放这里**：
  - `.rddf/plan-topics/**` **不在** `PLAN_REF_ROOTS`（`lib/delegate-core.ts:1321-1326`）⇒ 放这里的「计划」不能当 `plan_ref`，会被 `validatePlanRef` 拒；
  - 该路径已有写者集合（plan 侧），再加 build 侧即违反单写者（`prompts/build.md:418`）；
  - D8 明说 plan-topics 的写域与 rdd-workflow owns 面都不在本期改动范围（`docs/adr/ADR-plan-multi-session-collaboration.md:119`），没有可给第三方复用的写门。
- ⇒ wave 的任何产物都不进 `.rddf/plan-topics/**`；wave 契约要版本化，走 `.rddf/plans/**` 或 openspec。

### 6.3 `openspec/changes/**`（逐文件，不同文件不同 owner）

| 文件 | owner | 依据 |
|---|---|---|
| `proposal.md` | 增强层路径下 `rdd-builder` P0；内置流程下 `planner` 起草 | `prompts/build.md:436` |
| `tasks.md` | `rdd-builder` **owns**；`rdd-quick` 在 mode a 最小化生成 | `prompts/build.md:437` |
| `design.md` | **无 skill owns**，由执行该 change 的 agent 写并定稿 | `prompts/build.md:438` |
| 目录级 | 同一 change 同一时刻只允许一个 backend 写 | `lib/delegate-core.ts:151-178`（每树一后端） |

- **wave 模式下三段写动作全部只能发生在 wave backend 内**，编排者不写。
- 〔事实〕本仓现存 change 仍显式声明「**本路径未启用 `rdd-planner` / `rdd-builder`**」（例：`openspec/changes/plan-synthesis-offload-followups/proposal.md:5`）⇒ 这些 change 走**内置流程**。〔推断〕编排者必须先判「该 change 是否在 P2 路径上」，不能假设全部经过 P2（否则会与内置流程 change 的 owner 撞车）。

### 6.4 `.rddf/rollback/**`（**本节点新增的路径**，v7-probe 未列）

- **owner = 实施该机制的 builder/change**，不是编排者、也不是 wave backend 的顺手动作。依据：清单本体带 `state`（`.rddf/rollback/registry.json:41-43` 等），漂移由 `tests/rollback-manifests.test.ts` 判（`docs/adr/ADR-rollback-manifest-enforcement.md:20`、`:150`）。
- **具体约束**：若复用要改 `prompts/build.md` 的 builder 行或 `prompts/plan.md` 的派发面，被钉住的 `find` 串必须**同批**更新（F16；`docs/adr/ADR-plan-multi-session-collaboration.md:329` 亦有同型先例），否则套件红。
- ⇒ 「复用 P2」的工件归属成本里有**第四类路径**：`.rddf/rollback/**`。

### 6.5 状态面

- `.rddf/state/iteration.json`：owner = `rddf` CLI（`prompts/build.md:375`）；编排者只能**读**它判定 change 是否 `in_worktree`（F3），不得写。

### 6.6 汇总句

`.rddf/plans/**` = wave backend；`.rddf/plan-topics/**` = plan 侧（build 侧不可入）；`openspec/changes/**` = 逐文件（P0/`rdd-builder` · `rdd-quick` · 执行 agent）；`.rddf/rollback/**` = 实施方（非编排者）；`iteration.json` = `rddf` CLI。**编排者在上述所有路径上都零写权**（它只写 worktree 元数据与分支，而这两样本身无仓内 owner 判据——C1）。

## 7. 后果与代价（含反向代价 + 载荷项）

1. **正面**：不新增第二套 worktree 机制 ⇒ 无新账本、无新槽位表、无新围栏；上界继承既有语义（每树 1 后端、全局 3，F14）。
2. **反向**：复用把「P2 的不提交形态」一并继承（C4）⇒ wave 必须**加**前置（join 前有 commit）。
3. **反向**：复用把「P2 的每 change 暂停」一并继承（C3）⇒ 必须上提为编排层一次批准；本仓没有可机判的批准记录位。
4. **反向**：C6 的回滚清单同批改动成本（F16）——复用落地不是纯 prompt 措辞。
5. **反向**：复用面含一个**已退役 skill 的引用面**（`execute`），见下。
6. **反向**：复用面含一个**无法核实的上游契约**，见下。

### 载荷（严重度标注项，父的强制约束）

- （最重）`p2-unverifiable-upstream` —— 本节点所有「P2 做什么」都只到本仓语义落点层，到不了 SKILL.md 步骤层（项目级 `skills/**` 无 rdd-builder、`~/.agents/skills/**` 为 `external_directory` deny，B3/F10）｜依据 `docs/MULTI-AGENT-DESIGN.md:329`、`.rddf/reviews/adr-plan-multi-session-collaboration-residue-registration.md:60`｜建议动作：立项前补一次 SKILL.md 实读，或在方案里显式声明「带一个未核实的上游依赖」。
- （必须上报）`execute-skill-retired` —— `prompts/build.md:413` 仍把 `execute` 列为 P2 之后的可选增强并给前置「worktree context 已设」，而 `scripts/rdd-skills.sh:38-45` 明写 **`execute` skill 已于 2026-11-20 归档退役**（能力由「执行该 change 的 agent」承担）⇒ 该引用已陈旧 **10 天**未修｜依据 `prompts/build.md:413`、`scripts/rdd-skills.sh:39-42`｜建议动作：m1 只复用「worktree context 已设」的**概念前置**，不得写「调 execute」；另单列一条 prompt 清理项。
- （最重）`p2-upstream-drift` —— 复用面向的是一个本仓不可核实、且**自述落点漂移**的上游 skill（`docs/rdd-workflow-product-issues.md:138-140` 记录 SKILL.md 与实现不符）；上游一改 P2 步骤/命名，本仓所有「复用 P2」的判据只能靠 `skill` 工具加载结果兜底，无 CI 可测｜依据 `docs/rdd-workflow-product-issues.md:132-140`、`docs/MULTI-AGENT-DESIGN.md:329`｜建议动作：把「P2 语义」写成可核对的**本仓语义落点表**（即本 RESULT §1.2 的 F1–F8），不引用上游行号。
- （薄弱点）`orchestrator-write-unattributable` —— 「编排者没写 wave worktree / 没写计划」**不可机判**：`changedSince` 只返回路径、不含写入者（`lib/delegate-core.ts:2092-2096`），越界判定也只比路径前缀（`lib/delegate-core.ts:2099-2105`）⇒ 复用的边界只能靠 prompt 纪律 + 事后人工复核｜依据 `lib/delegate-core.ts:2092-2105`｜建议动作：报告里明写「owner 结论是流程级、非机判」，不得宣称已机判。

## 8. 与 `v7-probe` 同题稿的差异（同题不同解，逐条给依据）

> 本 topic 的 P1 前提是「复用旧 BRIEF ⇒ 同题不同解」，仓内已于 2026-11-29 / 11-30 变化。以下差异均为 **2026-11-30 现读**结论。

| # | 差异 | 依据 |
|---|---|---|
| D1 | **新增冲突 C6**：回滚清单逐字节钉子 + `rollback-manifest-enforcement` 已转 `active`（V1–V17）⇒ 改 `prompts/build.md` 的成本被机制化 | `.rddf/rollback/registry.json:52-54`、`.rddf/rollback/plan-delegate.json:56`、`docs/adr/ADR-rollback-manifest-enforcement.md:14` |
| D2 | **新增路径 `.rddf/rollback/**` 的 owner 结论**（旧稿 §6 只有三条路径） | `.rddf/rollback/registry.json:181-183` |
| D3 | **新增事实 F12**：`docs/guard-authoring.md:222` 的「`.rddf/plans/**` 当前不存在」在盘上已有 3 份时仍是原文 ⇒ 该行不可作归属判据 | `docs/guard-authoring.md:222`、`.rddf/plans/plan-multi-session-collaboration.md:1` |
| D4 | **新增事实 F15/X5 型漂移**：`prompts/build.md:356`（后端被禁止 commit）与 `:456`（后端可以 commit）并存；旧节点的 `:455` 指针已漂 | `prompts/build.md:356`、`:456` |
| D5 | **P2 未跑过的结论被再次实测加固**（旧稿依据是 2026-11-27 的登记；本次三处落点 glob 仍空） | `.rddf/reviews/adr-plan-multi-session-collaboration-residue-registration.md:60` |
| D6 | **不变**：单一推荐仍是「复用」；`execute-skill-retired` 的判定不变（且已从「刚退役」变为「退役 10 天未跟进」） | `scripts/rdd-skills.sh:39-42` |

## 9. 验证判据（本节点主张的可测面）

| 判据 | 怎么测 | 可机判 |
|---|---|---|
| 不新增 worktree 机制 | `grep -rn "worktree add" scripts/ lib/ plugins/` 仍为空（现仅 `git worktree list`，F9） | ✅ |
| 每树一槽未被改动 | `slotOccupants` 键仍是 `workRoot`（`lib/delegate-core.ts:151-178`） | ✅ |
| 编排者零写权（`.rddf/plans/**`） | backend 在场时，编排会话 `git status` 差集落在 worktree 之外 | ⚠ 只到路径级 |
| 复用接口存在 | `prompts/build.md:413` 仍含「worktree context 已设」 | ✅（文本断言） |
| P2 步骤语义未漂 | 只能 `skill` 工具加载 + 人读 SKILL.md | ❌ 不可机判 |
| 改 prompt 未漏回滚清单 | `bun test tests/rollback-manifests.test.ts` + drill | ✅（但需真写盘，本节点不跑） |

## 10. 待父裁决

1. **措辞**：本节点推荐「复用」，并解释为「**机制复用 + 路径分层并存**」。若 m1 需要一个词，请裁定取「复用」还是「分层并存」——方案等价，只差用词。
2. **C1 二选一**：worktree 创建者定为**编排者**（本节点推荐）还是 **wave backend 沿用 P2 自建**？选后者则 R3 不成立，复用面收窄为 R1/R2/R4/R5。
3. **C2 承载**：一个 change 拆多 wave 时，是否接受「以分支是否合并进 integ 为唯一判据」（n3 路线），还是要求「一个 change 只能一个 wave」（显著降并行度）？
4. **`p2-unverifiable-upstream` 的处置**：是否要求立项前实读 SKILL.md 并把结果落成「本仓语义落点表」？本节点受 `external_directory` deny 限制无法完成这一步。
5. **C6 的责任面**：若复用最终要改 `prompts/build.md`，回滚清单同批改动由谁承担（builder 治理面写 + drill，还是另立 change）？
6. **是否单列 prompt 清理项**：`execute` 陈旧引用（`prompts/build.md:413`）、`docs/MULTI-AGENT-DESIGN.md:330` 的 COMMIT GATE 历史陈述、`docs/guard-authoring.md:222` 的过期快照、`prompts/build.md:356` vs `:456` 的矛盾——四条都属既有漂移，**不是本提案引入**。

## STATUS: COMPLETE
