# n4 判据面设计 — 结论与论证

> 节点：`n4`（deps = `n2`、`n3`，两者均已产出且 `## STATUS: COMPLETE`）。
> 消费口径：**n2 的隔离 = 每 wave 一个 worktree、树内单写者**（`nodes/n2/RESULT.md:12`）；
> **n3 的合并 = 父派 integration 后端、批 join 点、每 wave 一个 `--no-ff` merge commit + 单独 `git commit`**
> （`nodes/n3/RESULT.md:12-23`）。本稿只设计判据面：**判什么 / 怎么判 / 谁判 / 判红之后算不算失败**，
> 不写实现、不重分类冲突（n3 的 K1–K9 直接消费）、不改 `lib/plan-topics.ts` / `scripts/plan-topic-check.ts` 的任何判据。

---

## 结论（第一屏）

**判据面的形状 = 复用既有两维（阶段 × 严重度）+ 一个派生函数族，把「合并点」识别成 `dispatch` 截面而不是新阶段。**

五条一句话结论：

1. **不新造 `--phase merge`**：合并点要回答的唯一问题是「能不能派下一个后端 / integration 后端」——这就是既有
   `dispatch` 的语义（「只报会阻断下一步派发的问题」，`lib/plan-topics.ts:994`）。新开阶段会让两维退化成三维，
   与 D2 追认的「两维正交」（`docs/adr/ADR-plan-multi-session-collaboration.md:61`）冲突。
2. **「一波做完了」与「这一步合干净了」必须是两条判据**：既有的 `status=done` 只派生自 TODO/RESULT/交付物**在场**
   （`lib/plan-topics.ts:428-462`）⇒ 分支上 done、main 上没有，照样判 done ⇒ 会**假绿**。
3. **越界写判据的输入从「工作树差集」换成「提交差集」**：前者是 delegate 既有谓词（`lib/delegate-core.ts:2099`、
   `:2504`），后者是合并点唯一的正确输入；且提交差集天然是 **topic 级 union** ⇒ 绕开「git 不记录写入者因而不能按节点归因」
   这个根因（`docs/adr/ADR-plan-multi-session-collaboration.md:330`）。
4. **收敛信号不改定义、只加一条阻断码**：`converged` 仍是 D11 的三子句（`docs/adr/ADR-plan-multi-session-collaboration.md:162`）；
   「有 wave 没合」通过一个**阻断码**进入第一子句（零阻断）⇒ 不必给 `converged` 加第四子句，也不会稀释它的调度信号定位。
5. **失败判定分两层**：可机判的只有「失败**形态**」（冲突 / 越界 / 半合并 / 产物缺席）；「失败**原因与取舍**」需人判，
   且判据面**只输出分类与指针，不输出裁决**。

三条必须先被父看见的边界：

- （最重）`merge-ungated-no-gate` —— 合并提交能绕过 commit 门禁：门禁只认 `subcommand === "commit"`
  （`lib/commit-gate.ts:831`、`:871`）且只挂 `shell` 工具（`plugins/commit-gate.ts:7`、`:125`），而 plan 的 shell 首键是
  `"*": "allow"`、只 deny 字面 `git commit`（`opencode.jsonc.opencode-go:132`、`:204`）⇒ `git merge` 不在任何 deny 里，
  merge 产生的提交**没有任何验证门**｜依据 `lib/commit-gate.ts:871`｜建议动作：判据面只判「有没有独立 commit + trailer
  声明」（可机判），**不得**在报告里声称「合并已过验证」；机制补门禁不在本 topic 范围（交 n7）。
- （必须上报）`wave-done-not-merged` —— 「分支上 done」被当成「已交付」：`deriveStatus` 不读 git
  （`lib/plan-topics.ts:428-462`），而 TOPIC 的 P10 已证明「复制旧 RESULT 就能伪造 done」（`TOPIC.md:36`）⇒ 并行的
  worktree 里天然存在一份「done 但不在 main」的产物｜依据 `nodes/n3/RESULT.md:235-237`｜建议动作：合并面单独派生
  `merged`（产物在 main HEAD 上 ∧ wave head 是 main 祖先），**不**拿 `status=done` 当已合并。
- （薄弱点）`merge-evidence-second-book` —— 合并留痕只有 commit trailer 一个可派生位（`nodes/n3/RESULT.md:196`、`:267`），
  任何「合并台账文件」都是第二本账，与「派生而非自述」相冲｜依据 `docs/adr/ADR-plan-multi-session-collaboration.md:56`｜
  建议动作：判据**只读** `git log --merges --format=%B`；`TOPIC.md` 的合并记录节明确写「不参与判据」。

---

## 0. 输入与口径

### 0.1 从 n2 / n3 消费什么

| 事实 | 来源 | 对判据面的后果 |
|---|---|---|
| 每 wave 一个 worktree、树内单写者 | `nodes/n2/RESULT.md:12` | 判据的判定单元是**分支 head**，不是文件、不是目录 |
| 全局并发上限 3（跨 owner / 跨树） | `lib/delegate-async.ts:96` | 批内候选 ≤ 3 ⇒ 顺序判据有意义但 N 小；配额拒绝是 delegate 层既有硬拒，**不新增 plan 侧码** |
| 差集基准是 `workRoot`，主仓 `git status` 看不见 worktree | `lib/delegate-core.ts:2504`、`nodes/n2/RESULT.md:64` | 合并点必须自建「提交差集」口径，既有差集**结构性看不见**它 |
| 合并 = `--no-ff --no-commit` + 单独 `git commit` | `nodes/n3/RESULT.md:134-137` | 「合并提交是否进门禁」在判据面只剩**形状**可判（见 J11） |
| 合并留痕 = commit trailer | `nodes/n3/RESULT.md:265-270` | 判据只读 trailer，禁止台账 |
| 隔离的 wave = 该节点记新 attempt | `nodes/n3/RESULT.md:216-218` | 「失败」在图上表现为「未 done」，不是新的 violations 类别 |

### 0.2 既有判据范式（照抄，不发明）

- **违规码闭集是运行期常量**：`VIOLATION_CODES`（`lib/plan-topics.ts:86-110`），联合类型由数组派生，且测试用
  **完备性断言**（发射点 ⊆ 闭集）钉住（`tests/plan-topics.test.ts:417-425`）⇒ 新增码必须同批进闭集，否则当场红。
- **严重度只有两档**：`INFO_CODES`（`lib/plan-topics.ts:130`）+ `isBlocking`（`:132-134`）；`info` 不改退出码。
- **阶段只有两档**：`dispatch` / `final`（`lib/plan-topics.ts:987`）；`dispatch` 只对「已到期」节点要 BRIEF、只对
  「progress=complete」节点要交付物（`:1060-1061`）。
- **派生优先于缓存**：缓存声称完成而磁盘不支持 = `cache_ahead`（阻断）；缓存落后 = `cache_behind`（info，
  `lib/plan-topics.ts:534-559`）。判据一律按派生值。

### 0.3 计数口径更正（登记，不改他人的文件）

BRIEF 第 2 项写「既有 20 个码」，**当前真源是 23 个**（`lib/plan-topics.ts:86-110`，逐行可数）；旧的 15 是更早的
手抄快照，测试注释已自认（`tests/plan-topics.test.ts:406-409`），文档计数由断言钉在真源上（`:441-448`）。
⇒ 本文所有「不与既有码重名」的判断以 **23 码**为准；BRIEF 的 20 属陈旧计数，BRIEF 是父的写域，本节点只在 §5 登记。

---

## 1. 判据清单（判什么 / 怎么判 / 阶段 / 严重度 / 可判性）

> 阶段列只用既有口径：**派发前截面**（`dispatch`）/ **收尾全量**（`final`）。「合并点」= 合并前的一次派发前截面
> （理由见 §0 结论 1），不是第三阶段。
> 严重度列：`阻断` = 进退出码；`info` = 不改退出码，只进 `summary` / 报告。

| # | 判据 | 判什么 | 怎么判 | 阶段 | 严重度 | 可机判? | 依据 |
|---|---|---|---|---|---|---|---|
| J1 | 派发前置：依赖就绪 | deps 全 `done` ∧ BRIEF 在 ∧ 非 done/cancelled ∧ **不在飞** | `dispatchableNodes` | 派发前截面 | 阻断（不可派） | 可机判 | `lib/plan-topics.ts:730-747` |
| J2 | 派发前置：wave base 已钉 | 该 wave 的 `base_sha` 已记且是当前 main 的祖先 | 读 trailer `base=` + `git merge-base --is-ancestor` | 派发前截面 | 阻断（无 base ⇒ 后续 J7 不可判） | 可机判（**但现无写入点**，见 §5-R5） | `scripts/plan-topic-check.ts:484-489` |
| J3 | 派发前置：批次配额 | 同时在跑的后端 ≤ 3 | delegate 既有 `countActiveBackends` 硬拒 | 派发前截面 | 阻断（第 4 个被拒） | 可机判 | `lib/delegate-async.ts:96` |
| J4 | 派发前置：计划已物化 | 合并计划文件存在且命中 accepted roots | `validatePlanRef`（存在性，不是相关性） | 派发前截面 | 阻断 | 可机判 | `lib/delegate-core.ts:1321`、`nodes/n3/RESULT.md:51` |
| J5 | 一波完成（分支侧） | wave head 存在 ∧ 该 wave 的 attempt 已闭合（`finished_at` 晚于批起点）∧ 交付物在**分支树**上非空 | `git rev-parse <wave>` + `attempts[]` + `git cat-file -s` | 派发前截面 | 阻断（下一批不得起） | 可机判 | `lib/plan-topics.ts:467-475`、`TOPIC.md:36` |
| J6 | 一波完成（**已落地**） | 交付物在 **main HEAD** 上非空 ∧ `wave_head` 是 `main` 祖先 | `git show <main>:<path>` + `merge-base --is-ancestor` | 收尾全量 | 阻断 | 可机判 | `nodes/n3/RESULT.md:117-124`、`lib/plan-topics.ts:407-419` |
| J7 | 越界写（提交差集） | `git diff --name-only <base>...<wave_head>` ⊆ 本批 scope 并集，且 ∉ 禁区（`.rddf/plan-topics/**`、`.git*`、生成物） | 同 `outOfScopeFiles` 谓词，输入换成提交差集 | 派发前截面（合并前） | 阻断 | 可机判 | `lib/delegate-core.ts:2099`、`nodes/n3/RESULT.md:131` |
| J8 | 越界写（工作树，单飞） | `statusBefore`/`after` 差集外变更 | 既有 `changedSince` + `outOfScopeFiles` | 派发前截面 | 阻断 | 可机判（并行下不可归因 ⇒ 见 §5-R3） | `lib/delegate-core.ts:2504`、`:2099` |
| J9 | 合并可进行 | 无冲突 ∧ 无在飞合并（`MERGE_HEAD` 不存在） | `git merge-tree`（只读） + `git rev-parse -q --verify MERGE_HEAD` | 派发前截面 | 阻断 | 可机判（git ≥ 2.38；旧版 ⇒ 不可观测） | `nodes/n3/RESULT.md:133`、`:199-200` |
| J10 | 合并提交形状 | 两父 ∧ `--no-ff`（不是 fast-forward） | `git rev-list --parents -n 1 <merge_sha>` | 收尾全量 | 阻断 | 可机判 | `nodes/n3/RESULT.md:241-242` |
| J11 | 合并提交过门 | 合并后**单独一次** `git commit`；trailer 声明验证结论 | 判「提交数与提交形状」可机判；**门禁是否真跑**不可从 git 派生 | 收尾全量 | 阻断（形状）/ info（声明缺失） | 形状可机判、**真伪需人判** | `plugins/commit-gate.ts:7`、`:125`、`lib/commit-gate.ts:871` |
| J12 | 合并留痕完整 | merge message 含 `Wave-Merge: topic/batch/wave/base/head` + `Integration-Session` | `git log --merges --format=%B` 逐行正则 | 收尾全量 | 阻断（缺则合并不可追溯） | 可机判 | `nodes/n3/RESULT.md:265-270` |
| J13 | 半合并残留 | `MERGE_HEAD` 不存在 ∧ 主工作树无未提交合并结果 | `rev-parse -q --verify MERGE_HEAD` + `status --porcelain` | 派发前截面 | 阻断（后续后端会把残骸算成本轮变更） | 可机判 | `nodes/n3/RESULT.md:33-35`、`lib/delegate-core.ts:2504` |
| J14 | 失败判定（形态分类） | 本次合并失败属 K1–K9 的哪一类（冲突/越界/门禁拒/半合并） | 由 J7/J9/J11/J13 的判据输出**聚合**，不新增探测 | 收尾全量 | **info** | 可机判（分类）／取舍需人判 | `nodes/n3/RESULT.md:150-160` |
| J15 | 失败必须落到图上 | 被隔离的 wave：该节点派生 `status ≠ done`，且有新 attempt 指向返工分支 | `deriveStatus` + `attempts[]` | 收尾全量 | 阻断 | 可机判 | `nodes/n3/RESULT.md:216-218` |
| J16 | 中断恢复（僵尸 attempt） | 未闭合 attempt ∧ `liveness_stale` | `ready --json` 的 `in_flight[]` | 派发前截面 | **info** | 可机判（提示）／接管需人判 | `docs/adr/ADR-plan-multi-session-collaboration.md:145` |
| J17 | 恢复点可派生 | 「合到第几批」可从 `git log --merges` 派生，不读任何台账 | `git log --merges` 聚合 `batch=` | 派发前截面 | **info** | 可机判 | `nodes/n3/RESULT.md:196`、`:274` |
| J18 | 产物完整性（收尾） | 每 wave 的 deliverables 在 main 上非空 ∧ wave 分支保留 ∧ `revert -m 1` 目标存在 | `deliverableOk` + `git branch --list` + trailer 反查 | 收尾全量 | 阻断 | 可机判 | `lib/plan-topics.ts:407-419`、`nodes/n3/RESULT.md:244-248` |
| J19 | worktree 清理 | `git worktree list` 无残留 wave 树 | `git worktree list --porcelain` 与 `wave/*` 分支对照 | 收尾全量 | **info** | 可机判 | `nodes/n2/RESULT.md:80-90` |
| J20 | 这次实施算成功 | `converged=true` ∧ J6 全过 ∧ 回滚可达（若合并成了机制则须进 registry） | 一条 `check --json` + registry 集合相等判据 | 收尾全量 | 不适用（布尔信号） | 可机判（**信号**）／「成功」语义需人判 | `docs/architecture/plan-topics-topic-model.md:113`、`:105` |

**info 项计数**：J14 / J16 / J17 / J19 共 4 条（≥ 2 的要求已满足）。

**为什么 J14 是 info 而不是阻断**：失败已由 J7/J9/J11/J13 表达为阻断；J14 只是**分类**。若分类也阻断，就会出现
「同一个失败报两次红」⇒ 与 `cache_behind` 的 INFO 化是同一个教训（`lib/plan-topics.ts:120-129`）。

**为什么 J16 是 info**：在飞**不是违规**（`docs/adr/ADR-plan-multi-session-collaboration.md:144`），陈旧只是数据不是判决。

---

## 2. 违规码候选表

命名纪律：新码统一 `merge_*` / `wave_*` 前缀（与 `synth_*` 同构），**只加真正新语义的码**；同一语义不许两个码。
「与既有 23 码的关系」列必须写清，不允许「重名而不加说明」。

| 候选码 | 触发条件 | 严重度 | 与既有 23 码的关系 |
|---|---|---|---|
| `out_of_scope`（**复用，不新增**） | 提交差集里有路径 ∉ scope 并集 | 阻断 | 既有码（`lib/plan-topics.ts:104`）语义就是「写域外变更」；建议**只扩判定输入**（commit diff）并让 `detail` 标明 `kind=commit`，不新增 `wave_out_of_scope`（否则同义两码，消费者要 OR 两次） |
| `merge_trailer_missing` | merge commit 缺 `Wave-Merge:` / `Integration-Session:` 任一行，或 `base=`/`head=` 不可解析 | 阻断 | **无重名**；与 `missing_deliverable` 不同族（后者判 topic 树内文件，前者判 commit message 结构） |
| `merge_not_two_parents` | merge commit 父数 ≠ 2（含 fast-forward 后的单父） | 阻断 | **无重名**；不复用 `git_error`（后者是「git 命令失败」，这里是「git 命令成功但结果形状不对」） |
| `merge_unfinished` | `MERGE_HEAD` 存在（有一轮合并没 abort 也没 commit） | 阻断 | **无重名**；命名刻意避开 `in_flight`（在飞是 attempt 概念） |
| `merged_artifact_missing` | 该 wave 声明的产物在 main HEAD 上缺失或为空 | 阻断 | **语义相邻** `missing_deliverable`：后者只查 topic 树内且按派生路径，**看不见 main 与分支的差别** ⇒ 不复用，避免把「节点产物」语义撑大成「任意 repo 路径」 |
| `wave_base_unrecorded` | 判 J2/J7 时找不到可解析的 `base=`（含 `attempts[].baseline` 为空） | 阻断（fail-closed） | **无重名**；这是「判据缺输入」，必须与「判据不通过」区分开（见 §3 的 exit 3 讨论） |
| `orphan_worktree` | 存在 `wave/*` 工作树但对应 wave 已终结（已合并 / 已隔离） | **info** | **无重名**；与 `orphan_node_dir` 同族但对象不同（目录 vs git worktree），不合并 |
| `merge_gate_unevidenced` | merge commit 存在但 trailer 未声明验证结论，或声明了却无可解析的门禁引用 | **info** | **无重名**；`merge-ungated-no-gate` 说明「**门禁面本身不存在**」，本码只覆盖「**声明缺失**」这一层，不得冒充「验证真伪」 |

**明确不设的码**（避免膨胀与假判据）：

- `wave_over_quota`：配额在 delegate 层已是硬拒（`lib/delegate-async.ts:96`）⇒ plan 侧再判一次就是双判，且两处口径会漂移。
- `merge_conflict`：冲突已经被 git 自己判了（`merge-tree` 退出码）；把它变成 plan 违规码只会让「git 说冲突」与「plan 说冲突」两处各说各话。冲突的**处置**归 J14 + n3 的隔离流程。
- `merge_ledger_drift`：天下没有台账 ⇒ 无从漂移（`merge-evidence-second-book` 的反面）。

---

## 3. 退出码口径

**结论：沿用 0/1/2/3，不新增第 4 个值；但把 `3` 的语义在合并面**扩**为「判据输入不可读」。**

理由（按重要性）：

1. **ADR 已明文否决 exit 4**：`docs/adr/ADR-plan-multi-session-collaboration.md:193` 对「退出码扩 4 = 未收敛」的否决
   理由是「唯一消费方是 LLM，看 JSON 即可」且「exit 0 收窄为『收敛』会破坏中场健康检查」。合并没有引入新的消费方
   ⇒ 同一条理由继续成立。
2. **`exit 0` 必须保持「健康」而不是「完成」**：中场跑 check 时未合的 wave 是**正常态**（并行在飞），若 exit 0 表示
   「已收敛」，父在中场就不敢跑 check ⇒ 同一段历史（`docs/adr/ADR-plan-multi-session-collaboration.md:167`）。
3. **「不可观测」必须与「失败」分开**：`git merge-tree` 在 git < 2.38 上不可用、仓库不可读、`base` 不可解析 ——
   这三种都是**没有观测**，不是**观测到失败**。把不可观测报成 1，等于教父忽略红；报成 0，则是冒充全绿。
   本仓已有同构先例：新载体 `scripts/plan-root-context-check.ts:36` 把 `3` 定义为「不可观测」并写死「绝不静默当成全绿」。
4. **代价（承认）**：`scripts/plan-topic-check.ts:19` 现在把 `3` 描述为「`graph.json` 缺失或不可解析」；扩语义后
   该行注释、`--help`、`prompts/plan.md` 的纪律段三处要同批改（否则语义漂移）。这一改动**不在本 topic 的写域**
   （本 topic 非目标：不改机制面）⇒ 只登记，交父裁决。

**备选（若父不接受扩 `3`）**：保留 `3` = graph 不可读，合并面的不可观测走 `exit 1` + `--json` 的
`observable: false` + `reason: "unobservable"`。这样不退化成全绿，但会让「红」与「看不见」在退出码上同码 ——
比现状差一档，因此不推荐。

---

## 4. 收敛信号设计

### 4.1 一条命令能否回答「还有没有未完成的活」

**能。** 就是既有 `check --json` 的 `converged` + `summary`（`lib/plan-topics.ts:1121-1155`），**不新增命令**：

- `converged = 零阻断 ∧ 每节点派生 status ∈ {done, cancelled} ∧ 无在飞`（`:1153`）；
- 判据面新增的 `merged_artifact_missing` / `merge_trailer_missing` / `merge_unfinished` / `wave_base_unrecorded`
  全部是**阻断码** ⇒ 自动进入第一子句 ⇒ **不必给 `converged` 加第四子句**。
- 需要新增的只是 `summary` 的一个明细桶（建议字段名 `waves`：`{ merged: [], pending_merge: [], quarantined: [] }`），
  它是**导航**不是新布尔（与 D11「`ready` 只是明细导航」同款，`docs/adr/ADR-plan-multi-session-collaboration.md:165`）。

**合并点的一条命令**：与 `check --phase dispatch` 同一条命令，不同截面 —— 因为「能不能派 integration」正是
dispatch 要回答的问题（`lib/plan-topics.ts:994`）。⇒ 命令面零新增。

### 4.2 为什么它是调度信号而非交付信号

**照抄 D11 的口径，不重造**（`docs/adr/ADR-plan-multi-session-collaboration.md:162-166`、
`docs/architecture/plan-topics-topic-model.md:113`）：

- **调度信号**回答「还有没有未完成的活」——纯派生、可复算、可操纵但操纵留痕；
- **交付信号**回答「这件事做完了吗」——要对 `TOPIC.md` 的目标段做语义理解，**天然不可机判**；
- 合并面继承同一定位：`converged=true` 只证明「没有未合并的 wave、没有阻断」，**不证明**「合出来的东西是对的」。
  语义冲突（n3 的 K9）可以在全绿状态下存在 —— 这一点必须写进报告，否则就是拿调度信号冒充交付信号。
- 可操纵性的新入口：父可以「合了但不写 trailer」吗？不行 —— 缺 trailer 是阻断码；父可以「不合并也不隔离」吗？
  也不行 —— 该 wave 的 `merged_artifact_missing` 恒红。⇒ 操纵只剩「批量 cancel wave」，与 D11 的既有操纵面同构
  （`cancelled` 桶逐条列 `{id, reason, at}`，可审计）。
- **`cancelled` 在合并面的语义要说死**：一个被取消的 wave 分支**不要求**合并（它不是交付物）⇒ 判 J6 时跳过 cancelled
  节点，但**分支是否保留**仍由 J18 判（审计痕迹）。这与既有「cancelled 豁免交付物」（`lib/plan-topics.ts:1052-1055`）同源。

---

## 5. 反哺清单（对既有 `plan` / `plan-worker` 机制）

每条四段：**现象 / 依据 / 在新判据面里如何避免 / 建议动作**。前三条为 BRIEF 指定的必覆盖项。

### R1 `owner` 字段被声明但从不消费

- **现象**：`owner: "parent" | "child"` 只出现在 schema 枚举校验里；`dispatchableNodes` 完全不读它 ⇒
  `owner="parent"` 的节点仍进 `ready`、仍可被 `claim` 派给子会话。D2 的承诺「父自己做」**没有生效**。
- **依据**：`lib/plan-topics.ts:211-213`（只校验）、`lib/plan-topics.ts:730-747`（不读 owner）、
  测试把该缺陷钉住（`tests/plan-topics-dag.test.ts:235-240`）、文档自认（`docs/architecture/plan-topics-topic-model.md:147`）。
- **如何避免重演**：本设计的判据清单**每条都写了「怎么判」的输入源**（§1 第 5 列）；任何声明字段若没有消费点，
  就不许进 schema。合并面唯一的新「声明式输入」是 trailer 的 `batch=` / `base=` / `head=`，三者全部有判据消费
  （J2 / J7 / J12 / J17）。
- **建议动作**：二选一 —— ① 让 `dispatchableNodes` 过滤 `owner === "child"`，并把 parent 节点显式报成
  「需父自己完成、不可派」（要同批改 `ready` 语义与 plan prompt）；② 从 schema 删除该字段（`version` 迁移）。
  无论选哪个，都要把 `tests/plan-topics-dag.test.ts:235` 的「钉住缺陷」用例改成正向断言。裁决归父（机制改动不在本 topic）。

### R2 topic 独占锁无机械强制（且释放步骤本身不可执行）

- **现象**：`lock` 子命令是**纯只读报告**；写命令只取 graph **短**锁 ⇒「同 topic 独占」是协议约定，不是机械保证。
  更糟的是文档写的释放动作 `rmdir` 对**含 `owner` 文件**的目录必然失败 ⇒ 锁泄漏已在盘上发生。
- **依据**：`scripts/plan-topic-check.ts:312-346`（只读报告）、`:362-398`（写得只有 graph 短锁）、
  `docs/architecture/plan-topics-topic-model.md:148`（自认 + `e2e-probe.lock` 泄漏）、
  `tests/plan-topics-dag.test.ts:374-383`（锁被他人持有仍可派）、`prompts/plan.md:282-283`（`rmdir` 释放步骤）。
- **如何避免重演**：合并面**不声称**任何「锁保证串行」。合并的串行性来自 git 自身：主分支只有一个 HEAD，
  且 J9/J13 用 `MERGE_HEAD` 判「有没有在飞合并」⇒ 判据的机械性来自**被观测对象**而不是**协议声明**。
- **建议动作**：① 给 `claim` 加一个「lock owner ≠ 自己 ⇒ 拒绝」的硬前置（新码 `topic_lock_foreign`，阻断）；
  ② 或至少把 `prompts/plan.md:283` 的 `rmdir` 改成 `rm -rf` 并明写「协议级、不防手写 graph.json」。
  两条都要同批改 `docs/architecture/plan-topics-topic-model.md:148` 的「已发生泄漏」记录。

### R3 `scope-check` 文档承诺的 union 口径未实现

- **现象**：`cmdScopeCheck` **强制**要求 `<node-id>`，`allowedPrefix` 恒为 `nodes/<nodeId>` ⇒ 并行时会把兄弟节点的
  产物算成自己的越界（假阳性）⇒ alert fatigue ⇒ 父学会忽略它 ⇒ 真越界也被忽略。
- **依据**：`scripts/plan-topic-check.ts:226-268`（`allowedPrefix` 构造）、
  `docs/adr/ADR-plan-multi-session-collaboration.md:331-338`（2026-11-26 更正：union 在 CLI 中**不存在**）、
  `docs/architecture/plan-topics-topic-model.md:145`（并行应「暂不做」）、
  `tests/plan-topics-dag.test.ts:395-404`（钉住假阳性）。
- **如何避免重演**：本设计的越界判据（J7）**不需要按节点归因** —— 输入是「本批 scope 的并集」与「提交差集」，
  两者都是 topic 级的。这不是绕过缺陷，而是**把判据设计在不依赖缺陷修复的位置上**：git 不记录写入者 ⇒
  任何需要「谁写的」的判据在并行下都注定假阳性 ⇒ 判据面只问「这批的写域内吗」。
- **建议动作**：给 `scope-check` 加 `--union`（或 `--scope a,b,c`）形态并同批删掉 `docs/architecture/plan-topics-topic-model.md:92`
  表行里的「topic 级 union」承诺（要么实现、要么删承诺，不许第三态）。规范操作在落地前 = **并行时不做节点级 scope-check**。

### R4 `precheck` 写而不读 ⇒ 「派发前 check 必须 exit 0」无机械强制

- **现象**：`claim` 每次都跑一次 dispatch 口径 check 并把 `precheck.exit` 写进 attempt，但**不因此拒绝**；checker
  与任何消费方都不读 `precheck` ⇒ 它是一条纯留痕。prompt 里已自认这是「残留 #17 的协议债」。
- **依据**：`scripts/plan-topic-check.ts:481-489`（写入点 + 注释「不因此拒绝」）、`prompts/plan.md:268`（自认协议债）、
  `docs/architecture/plan-topics-topic-model.md:149`（`precheck` 不被消费）。
- **如何避免重演**：合并面的 J1–J4 必须在**派 integration 之前**同步跑并且**拒绝派发**，而不是「记录一个 exit」。
  §1 的每条判据都写明它属于「阻断（不可派）」还是「info（只提示）」，不存在「写下来但不看」的第三态。
- **建议动作**：`claim` 在 `precheck.exit !== 0` 时拒绝（并给出阻断码清单），或明确把「派发前 check」从纪律降级为
  建议（并删掉 `precheck` 字段 —— 死字段比没有字段更糟，`docs/adr/ADR-plan-multi-session-collaboration.md:153` 的
  「要么实装要么删除」同款）。

### R5 `attempts[].baseline` 是死字段 ⇒ 合并判据需要 base 却没有落点

- **现象**：类型/schema 文档里有 `baseline`，但 `claim` 写入的字段只有 `agent` / `started_at` / `precheck` / `input`
  ⇒ 全仓无写入点。合并面的 J2/J7 都需要 `base_sha`（不然「差集」无左端）。
- **依据**：`scripts/plan-topic-check.ts:484-489`（写入字段清单，无 baseline）、
  `docs/adr/ADR-plan-multi-session-collaboration.md:354`（残留 #16 自认死字段）。
- **如何避免重演**：本设计**不把 base 寄望在 `baseline` 上**，而是把它写进 merge commit trailer（`base=`），
  并给一个 fail-closed 码 `wave_base_unrecorded`：找不到 base ⇒ **判据不可判 ⇒ 阻断**，不猜、不退化。
- **建议动作**：二选一 —— ① `claim` 时把 `baseline`（= 批次起点 main HEAD）写进去，判据直接消费；
  ② 删除 `baseline` 字段，base 唯一真源 = trailer。两条都可，但**必须删掉「声明了却没人写」**的中间态。

### R6 同一仓两套 `exit 3` 语义

- **现象**：`plan-topic-check` 的 `3` = 「graph.json 缺失或不可解析」；新载体 `plan-root-context-check` 的 `3` =
  「不可观测（DB 不可读 / 会话不存在 / 空 tool part）」。同一退出码在两套载体内涵不同 ⇒ 任何聚合脚本都会误读。
- **依据**：`scripts/plan-topic-check.ts:15-20`（四值定义）、`scripts/plan-root-context-check.ts:36`（不可观测）。
- **如何避免重演**：§3 明确选「扩 `3` 为判据输入不可读」并列出必须同批改的三处文案；不新增第 4 值。
- **建议动作**：三处文案同批改；若父不接受扩语义，则合并面用 `exit 1 + observable:false`（§3 备选），
  但**不许**出现「不可观测 ⇒ exit 0」。

### R7 违规码计数漂移（20 / 23 / 15）

- **现象**：BRIEF 写「既有 20 个码」，真源 23 个，更早的手抄快照是 15 个；三者曾是各自独立的手抄副本。
- **依据**：`lib/plan-topics.ts:86-110`（23 个）、`tests/plan-topics.test.ts:406-409`（自认旧快照 15）、
  `tests/plan-topics.test.ts:441-448`（文档计数钉在真源上）。
- **如何避免重演**：本文**不写死任何计数于新载体**（§2 只给码名与关系）；新增码走「同批进闭集 + 完备性断言」，
  不引入第二份手抄清单。
- **建议动作**：BRIEF 下次修订把 20 改 23（BRIEF 是父的写域，本节点只登记）；并把「计数」从散文移到
  `check --json` 的 `code_count` 字段（可被断言直接读，零手抄）。

### R8 「done 派生只看文件在场」⇒ 合并面天然假绿

- **现象**：`deriveStatus` 只看 TODO 全勾 + RESULT 非空 + 交付物存在，**不看 git、不看 main** ⇒ 并行的 worktree 里
  一份「done 但未合并」的产物会被判 `done`。TOPIC 的 P10 已证明「复制旧 RESULT 即可伪造 done」。
- **依据**：`lib/plan-topics.ts:428-462`（派生公式）、`:374-383`（`isNonEmptyResult` 只判非空）、`TOPIC.md:36`（P10）。
- **如何避免重演**：J6 把「已落地」单独派生（产物在 main HEAD ∧ wave head 是 main 祖先），J5 的 attempt 要求
  「已闭合且 `finished_at` 晚于批次起点」（形状防伪，与 P10 同口径）。
- **建议动作**：在合并面**不要**复用 `status=done` 作为「已交付」代称；报告用词固定为「分支侧 done / main 侧 merged」，
  避免父在合成时把两者混为一谈。

---

## 6. 待父裁决

1. **J2 的 base 落点**：写进 trailer（本稿推荐）还是补 `attempts[].baseline`（R5）？前者零 schema 变更但有「trailer 靠后端自觉」的弱点；后者改 `claim` 写入点、属机制改动。
2. **exit 3 语义扩展**（§3）：接受则须同批改 `scripts/plan-topic-check.ts:19` 注释、help、`prompts/plan.md` 三处；不接受则走 `exit 1 + observable:false` 备选。两者都不在本 topic 写域。
3. **`out_of_scope` 复用 vs 新码**（§2）：本稿推荐复用（扩判定输入），但这会让既有码的 `detail` 语义变宽 ⇒ 需要父确认「同一码可对应两种检测输入」这条口径。
4. **R1 / R2 / R3 / R4 的修复归属**：四条都是机制面（`lib/plan-topics.ts` / `scripts/plan-topic-check.ts` / `prompts/plan.md`），本 topic 明确不改 ⇒ 只登记，需父决定是否另开 change。
5. **「这次实施算成功」的语义层**：本稿只给可机判的信号组合（J20），「成功」的最终判定仍属父的采纳判断（与 doc §6 的定位一致）。

---

## 7. 自检

- 正文行数 > 100（含表格）。
- `path:line` 引用 ≥ 8 处：`lib/plan-topics.ts:86-110`、`:130`、`:211-213`、`:428-462`、`:467-475`、`:730-747`、`:987`、`:1052-1055`、`:1121-1155`；
  `scripts/plan-topic-check.ts:15-20`、`:226-268`、`:312-346`、`:362-398`、`:481-489`；
  `scripts/plan-root-context-check.ts:36`；`lib/delegate-core.ts:1321`、`:2099`、`:2504`；`lib/delegate-async.ts:96`；
  `lib/commit-gate.ts:831`、`:871`；`plugins/commit-gate.ts:7`、`:125`；`opencode.jsonc.opencode-go:132`、`:204`；
  `docs/adr/ADR-plan-multi-session-collaboration.md:61`、`:144`、`:145`、`:153`、`:162`、`:165`、`:167`、`:193`、`:331-338`、`:354`；
  `docs/architecture/plan-topics-topic-model.md:92`、`:113`、`:145`、`:147`、`:148`、`:149`；
  `tests/plan-topics-dag.test.ts:235-240`、`:374-383`、`:395-404`；`tests/plan-topics.test.ts:406-409`、`:441-448`；
  `prompts/plan.md:268`、`:282-283`；`nodes/n2/RESULT.md:12`、`:64`、`:80-90`；`nodes/n3/RESULT.md:117-124`、`:131`、`:196`、`:216-218`、`:265-270`。
- 判据清单 20 条（J1–J20），覆盖 派发前置 / 一波完成 / 合并干净 / 越界写 / 失败判定 / 中断恢复 / 产物完整性 七类；每条均标可判性。
- info 级判据 4 条（J14 / J16 / J17 / J19），未全填「阻断」。
- 违规码候选 8 条 + 3 条明确不设，逐条给了与既有 23 码的重名/冲突关系。
- 反哺清单 8 条（R1–R8），必覆盖项（owner / topic 锁 / scope-check union）在 R1 / R2 / R3。
- 载荷 token：`merge-ungated-no-gate` 与「（最重）」标注**同行**出现在「结论」第一屏三条边界的第一条。

## STATUS: COMPLETE
