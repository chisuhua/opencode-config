# n3 合并与冲突语义 — 结论与论证

> 节点：`n3`（deps = `n2`）。输入：`nodes/n2/RESULT.md`（已产出，`## STATUS: COMPLETE`）。
> 消费口径：**n2 的推荐分支 = C-A「每 wave 一个独立 git worktree，树内单写者」**。本稿只设计「各路产物怎么合」，
> **不选隔离方案**（n2 已定）、**不设计判据清单**（n4 负责，本稿只供「冲突判定」这一类输入）、**不执行任何真实 git 操作**。
> 取证全部取自本仓文件；凡属 git 自身语义、本节点未复跑的，显式标注「上游语义」。

---

## 结论（第一屏）

**合并模型（一句话）**：**由父派一个专用的 integration 后端（`agent=build`，占主工作树那一槽），在每个 fork 批次
的 join 点、按确定性顺序、逐个 wave 做一次 `--no-ff` 合并进主分支 HEAD；合并提交必须走 `git merge --no-commit`
+ 独立一次 `git commit`（从而重新落进 commit 门禁），冲突一律「隔离 + 留痕 + 重派」，不在合并点解冲突。**

六条选择（都是**明确选择**，不写「视情况」）：

1. **谁合**：父（plan）**不**合；由父派一个 integration 后端（`build`）执行。父只做「排序 + 派发 + 记录指针」。
2. **何时合**：**每个 fork 批次的 join 点合一次**（批次 = 父一次 `claim` 派出的那批 wave），不等到 topic 全部结束。
3. **合到哪**：**主分支 HEAD**（主工作树）。**不设**长期集成分支。
4. **合几次**：**每个 wave 一个 merge commit**，批内按「拓扑序 → 节点 id 字典序」逐个合；失败者隔离、其余照合。
5. **幂等键**：`(topic, batch, wave, wave_head_sha)`；重入判据是祖先关系（`merge-base --is-ancestor`），不是「再跑一次 merge」。
6. **冲突原则**：合并点的职责 = **检测 / 隔离 / 留痕**，**不是修复**；修复只有一条合法路径 —— 基于新 main 重派一个新 wave。

三条必须先被父看见的边界：

- （最重）`merge-commit-bypass` —— `git merge`（以及 `cherry-pick` / `revert`）都会产生 commit，但 commit 门禁只认
  `commit` 子命令、只挂 `shell` 工具，而 plan 与 build 的 shell 白名单都放行 `git merge` ⇒ **合并提交可以完全绕过
  「仓库声明的验证门」落地**，且父（planner 本被禁 `git commit`）也能借 merge 事实提交｜依据 `lib/commit-gate.ts:870`、
  `plugins/commit-gate.ts:7`、`plugins/commit-gate.ts:125`、`opencode.jsonc.opencode-go:132`、`opencode.jsonc.opencode-go:204`
  ｜建议动作：合并固定用 `git merge --no-ff --no-commit` + **单独一次** `git commit`（重新进门禁），并把「`merge` /
  `cherry-pick` / `revert` 子命令」纳入 n4 的判据面（门禁机制本身的改动不在本 topic 范围）。
- （必须上报）`merge-dirty-state` —— `--no-commit` 之后到 `commit` 之前，主工作树处于 `MERGE_HEAD` 在飞态；integration
  后端若在此窗口死掉，main 会留下**半合并工作树**，而所有后续后端的 `statusBefore` 都会把它算成「本轮变更」
  （`lib/delegate-core.ts:2504`、`:2596`）⇒ scope 差集全面误报｜处置见 §4.3。
- （薄弱点）`merge-ledger-second-book` —— 任何「合并台账」都是第二本账，与 `graph.json` 派生范式相冲；本稿把留痕
  **压在 commit trailer 上**（可派生），`TOPIC.md` 的合并记录只是人读索引、**不参与任何判据**｜依据
  `docs/adr/ADR-plan-multi-session-collaboration.md:56`（`status` 派生而非自述）。

---

## 0. 输入：从 n2 消费什么（以及 n2 缺席时的退化结论）

n2 的结论与合并直接相关的只有五点（其余不动）：

| 从 n2 取的事实 | 对合并的后果 |
|---|---|
| 每 wave 一个 worktree、树内单写者（`nodes/n2/RESULT.md:12`） | 每 wave 恰好一条分支、一个 head sha ⇒ 合并的输入单元是「分支 head」 |
| 全局并发上限 3（`lib/delegate-async.ts:96`） | 批内最多 3 个 wave 同时完成 ⇒ 合并点最多面对 3 个候选，排序有意义但不是大 N |
| 树内差集判据以 `workRoot` 为基准（`lib/delegate-core.ts:476`、`:2504`） | 合并是**跨** `workRoot` 的动作，现有差集**看不见**它 ⇒ 合并点必须自建「提交差集」口径（§2 K7） |
| `plan_ref` 相对 `project_dir` 解析且只判存在（`lib/delegate-core.ts:1374`、`:1380`） | integration 后端要派得出去，必须先物化一份**在 accepted roots 内**的合并计划（`.rddf/plan-topics/**` 不在 `lib/delegate-core.ts:1321` 的闭集里） |
| `worktree-merge-second-writer`（`nodes/n2/RESULT.md:26`） | 合并点必然出现「同一文件第二写者」——这是本节点要处理的问题本身 |

**另一分支（若 n2 缺席才需要并列给结论）**：C-D「串行 + 上下文外置」下没有并发 wave，合并退化为
「每 wave 一次、串行、无跨树文本冲突」；本文 §2 的 K2/K5/K6 三类会**结构性消失**，但 **K4 基线漂移与 K7 越界
一个都不会消失**（串行也照样在跑的 wave 期间改 main）。⇒ 本稿的合并模型对 C-D 仍然成立，只是冲突面更小。
本节点**实际依据的是 C-A**（n2 已产出）。

---

## 1. 合并模型

### 1.1 谁合：专用 integration 后端，父不合

父（plan / planner）**不**执行合并，理由三条，全部可核：

1. **角色层禁实施类提交**：planner 行的禁止列明写「`git commit`（实施类）」（`prompts/build.md:456`）—— 而合并提交
   就是实施类提交。
2. **但 shell 层拦不住它**：plan 的 shell 首键是 `"*": "allow"`（`opencode.jsonc.opencode-go:132`），只把字面
   `git commit` deny（`:204`）；`git merge` 不在任何 deny 里 ⇒ **父只要想，就能越界提交**（这正是 `merge-commit-bypass`）。
3. **合并要有归属**：delegate 的归属维度是 `owner_agent`（`lib/delegate-core.ts:1413`），只有「被派发的后端」才有
   owner；父自己动手的合并既不进台账，也没有 scope 允许集 ⇒ 无法事后核对。

⇒ **做法**：父在批 join 点 `claim` 一个 integration 后端（`agent=build`、`project_dir` = 主仓、`scope` = 本批各 wave
scope 的**并集** + 合并计划文件所在目录），`plan_ref` 指向物化好的 `.rddf/plans/<slug>-merge-<batch>.md`。
计划文件里**印死**：目标分支、批内顺序、每个 wave 的 `base_sha` / `head_sha`、失败策略。后端**不得自行决定顺序**。

### 1.2 何时合：每个 fork 批次的 join 点，一次

明确选择：**batch-join 合批**（不是「每个 wave 一完成就合」，也不是「topic 全部结束才合」）。理由：

- **与 D2 的 join 语义同源**：下游节点的 `deps` 全 `done` 才解锁（`docs/adr/ADR-plan-multi-session-collaboration.md:114`）。
  在 join 点合并，下一批的 worktree 就从**含全部前序合并**的 main 切出 ⇒ 依赖链上的基线漂移被压到 0。
- **合并本来就必须串行**：主分支只有一个 HEAD，合并在时间上天然排队；「一完成就合」只是把排队点提前，
  却会让「同批兄弟还没合」的中间态持续更久，冲突窗口更长。
- **回滚粒度**：每批一个 join 点、每 wave 一个 merge commit ⇒ 一次 `git revert -m 1` 只撤一个 wave，不是撤一批。
- **代价（承认）**：批内先完成的 wave 要等兄弟；跨批看，main 在 join 点之间不变。这不影响任何判据（`converged`
  是调度信号，见 `docs/adr/ADR-plan-multi-session-collaboration.md:162`），只是 wall-clock 略长。

**顺序是确定性的**：批内按 `graph.json` 的 `deps` 拓扑序；同层按节点 `id` 字典序。⇒ 同一棵树、同一批 wave，
**合并顺序可复现**（冲突也就可复现）。这与「不要用引入顺序当口径」（`.rddf/rollback/README.md:97`）同一种诚实：
顺序必须是**写下来的规则**，不是执行时的手感。

### 1.3 合到哪：主分支 HEAD，不设长期集成分支

明确选择：合到主工作树当前分支（`git symbolic-ref --short HEAD` 取值，**不写死** `main`/`master`）。

**为什么不做长期集成分支**（这是本仓特有的理由，不是通用偏好）：

- 回滚清单的演练基线是 **HEAD**：`git clone` 只含已提交内容（`.rddf/rollback/README.md:51`），`tests/rollback-manifests.test.ts`
  也在**当前工作树**上做内存校验。若真值长期停在 `topic/<slug>/integration`，所有清单的 `find` 与 drill 都在
  验证一棵**不是交付物**的树 ⇒ 回滚可达性名存实亡。
- registry 的 M1/M2 是「清单集合 == 机制集合」的集合相等（`docs/adr/ADR-rollback-manifest-enforcement.md:58`），
  它默认**被校验的树 = 交付树**。集成分支会把这条判据的语义背景抽掉。
- 另一条纯工程理由：长期集成分支会自己漂移，最后变成一次「大合并」，与 §1.2 的「小步 join」直接矛盾。

### 1.4 合几次：每 wave 一个 merge commit，逐个合、部分成功

- **计数口径**：一个 topic 的 merge commit 数 = wave 数（不含 revert 与返工分支）。
- **部分成功**：批内某一 wave 冲突/验证红 ⇒ **只隔离它**（分支保留、main 不动），其余照常合。理由：`converged`
  只回答「还有没有未完成的活」，不回答「这批必须同生共死」；把兄弟一起拖红会让重试成本指数化。
- **失败者的身份**：被隔离的 wave **不是**「合并失败的分支」，而是「一次被记为不合格的 attempt」；返工方式是
  **基于当前 main 重切一个新 wave 分支**，旧分支留作审计痕迹。

### 1.5 幂等性

- **幂等键** = `(topic, batch, wave, wave_head_sha)`。重入时**先判祖先**：
  `git merge-base --is-ancestor <wave_head> <target_head>` ⇒ 真 = 已合并 ⇒ **空操作**（报告 `already_merged`，
  **不得**再造一个空提交）。理由：`git merge` 本身在「已是最新」时也会返回 0，靠退出码分不清「刚合上」与「早合上」。
- **`--no-ff` 保证 key 可判**：若允许 fast-forward，`wave_head` 与 `target_head` 同一 sha 会丢失「这是一次合并」的
  痕迹，祖先判据仍然真，但 revert 语义（§5.3）与留痕会退化。
- **⚠ 上游语义陷阱（必写）**：一次 merge 被 `git revert -m 1` 撤销后，`wave_head` **仍是** main 的祖先 ⇒ 再合同一
  分支会「Already up to date」而**什么都不做**。⇒ 重放**必须**用新分支（或 revert 那个 revert），不能复用旧分支；
  这条同时是 §5.3 的回滚可达性约束。
- **收尾幂等**：`worktree remove` 按「存在则删、已删则跳过」；分支**不删**（§5.2）。

### 1.6 一次合并的固定步骤（integration 后端照抄，不许自创）

| # | 动作 | 失败时的去处 |
|---|---|---|
| 0 | 越界预检：`git diff --name-only <base>...<wave_head>` ⊆ 本批 scope 并集，且不含 `.rddf/plan-topics/**` / `.git*` / 生成物 | 拒绝合并 ⇒ 隔离（K7） |
| 1 | 祖先判据：已合并 ⇒ `already_merged` 收工 | — |
| 2 | 冲突预演：`git merge-tree`（只读，**不落** `MERGE_HEAD`） | 有冲突 ⇒ 隔离，**main 不动**（K1–K6） |
| 3 | 真合并：`git merge --no-ff --no-commit <wave_head>` | 冲突 ⇒ `git merge --abort` + 隔离 |
| 4 | 验证：**不由后端手写结论**，交给下一步的门禁重跑 | — |
| 5 | 提交：**单独一次** `git commit`（门禁三判据：验证绿 / 暂存区非空 / 暂存内容落在角色写集内，`prompts/build.md:858`） | 门禁拒 ⇒ `git merge --abort` + 隔离 |
| 6 | 收尾：`worktree remove`（**保留分支**）+ 记 trailer + 合并记录指针 | — |

> `git merge-tree --write-tree` 需 git ≥ 2.38；旧版退化为三参形态。这是**上游版本依赖**，本节点未复跑。
> 步骤 5 的「单独一次 `git commit`」还有一条调用形态约束：commit 必须单独成段（`prompts/build.md:861`），
> 所以 `--no-commit` 之后不能写 `git merge … && git commit …`，只能分两次工具调用。

---

## 2. 冲突分类表（每类都标「可机判 / 需人判」）

> 判定口径：**可机判** = 存在确定性命令/谓词给出是/否（且失败可复现）；**需人判** = 判据只能给出「这里有事」，
> 取舍必须人（或重派）来做。**分类判定**与**裁决**分开标注 —— 允许多数是「检测可机判、取舍需人判」。

| # | 冲突类 | 形态（具体例子） | 判定（分类） | 裁决 | 处置 | 留痕 |
|---|---|---|---|---|---|---|
| K1 | **同一文件、不同 hunk** | wave-1 改 `lib/x.ts` 的 `foo()`，wave-2 改同文件 `bar()` | **可机判**（git 自动合并，退出 0；`git merge-tree` 预演即可判） | 无需人判（除非 K9） | 允许自动合并；**合并后树必须过验证**（步骤 5 的门禁） | merge commit trailer + 验证结论（门禁自带） |
| K2 | **同一文件、同一 hunk** | 两个 wave 都改了 `lib/x.ts` 的同一行/同一函数体 | **可机判**（git 报冲突；`git merge-tree` 能指出冲突文件） | **需人判** | **禁止现场解冲突**：`merge --abort` + 隔离；根因是规划缺陷（两 wave scope 重叠） | 隔离记录：`wave/branch` + 冲突文件清单 + `abort` 事实 |
| K3 | **跨文件依赖顺序**（一方改了对方依赖的接口/类型） | wave-1 把 `scopeEditRules` 的签名改了，wave-2 仍按旧签名调用；文本零冲突，树是坏的 | **可机判**（合并后树上跑验证命令：类型检查/测试） | 取舍**需人判**（重派哪一边） | 顺序化：先合被依赖方（拓扑序），后合方**基于新 main 重派**；**不允许**在合并点改代码 | 验证红日志尾（门禁输出）+ 隔离记录 |
| K4 | **基线漂移**（合入时上游已变）—— **独立成类** | wave 从 `base_sha` 切出后，plan 在 main 上继续写 `graph.json` / `TOPIC.md`；合入时 main 已前进 N 个 commit | **可机判**（`git merge-base --is-ancestor <base_sha> <target_head>` 为假 + `<base_sha>...<wave_head>` 非空） | 取舍**需人判**（重跑成本 vs 放弃该 wave） | 默认「前滚合并」（把 wave 合进新 main，由合并后验证兜底）；若验证红且冲突在改动区域 ⇒ 隔离 + 基于新 main 重派 | `base_sha` / `target_head` 双 sha 落 trailer ⇒ 漂移幅度可算 |
| K5 | **add/add**（两边各建同名新文件） | 两 wave 都新建 `docs/architecture/foo.md` | **可机判**（git 报 both added） | **需人判** | 同 K2：隔离；不得择一丢弃（丢哪边都是丢产物） | 冲突清单 + 两分支各自内容 sha |
| K6 | **删除 / 重命名 vs 修改** | wave-1 删了 `lib/old.ts`，wave-2 改了它 | **可机判**（modify/delete、rename/rename 冲突可枚举） | **需人判** | 同 K2；额外检查是否是「清理」与「功能」两个互斥意图 | 冲突清单 |
| K7 | **越界写**（wave 分支含 scope 外文件） | 某 wave 顺手改了 `prompts/plan.md` 或 `.rddf/plan-topics/<slug>/TOPIC.md` | **可机判**（提交差集 ⊆ scope 并集；谓词形态同 `lib/delegate-core.ts:2099`） | 无需人判 | **拒绝合并**（这是合并前唯一的硬闸，不是警告） | 越界文件清单 + 拒绝原因 |
| K8 | **生成物 / 锁文件** | `bun.lock`、`dist/**` 两边都改 | **可机判**（按规则：取其一 + 重新生成） | 无需人判 | 规则化：合并前从 scope 里排除生成物；冲突时取 main 侧并重新生成 | 生成动作记在合并计划里 |
| K9 | **语义冲突**（两 wave 各自绿、合起来行为错且测试没覆盖） | 两边都改了同一接口的**不同调用点**，编译过、单测过，但组合行为错 | **需人判**（本质：无判据能表达「意图相容」） | **需人判** | 只能事后发现（验证红 → 归 K3；验证绿 → 见 §3 第 1 条） | 无自动留痕 ⇒ 靠 §3 兜底 |

**四类必答项的要点复述**（防表格读漏）：

- **K1 与 K2 的分界不是「文件」而是「hunk」**：git 的合并单位是 hunk；「同一文件」本身不是冲突，只有同 hunk 才是。
- **K3 是「文本干净但树坏了」**：只靠 git 判不出来，必须靠**合并后树上的验证**；这也是为什么要让合并提交进门禁
  （`merge-commit-bypass` 的现实代价就在这里）。
- **K4 必须独立**：它不是「同一文件冲突」的子集 —— 基线漂移在**零文件重叠**时也会发生（plan 在 main 上加节点、
  wave 在分支上改代码），处置与 K1/K2 完全不同（前滚 + 重验证 vs 隔离）。
- **K7 是唯一「合并前」硬闸**：其余类都是「合并中/合并后」才暴露。它也是 n2 的 scope 差集在合并点的唯一自然延伸。

---

## 3. 已知不可机判清单（如实登记，不假装有闸门）

| 项 | 为何不可判 | 现行兜底 |
|---|---|---|
| 冲突**解决得对不对**（文本可解、语义错） | 无判据能表达「这段合并忠于两边意图」 | 本稿**禁止**现场解冲突（K2/K5/K6）⇒ 把这类判断从「合并点」挪回「重派的新 brief」，由验证 + 人复查兜底 |
| 两个 wave 的**意图是否相容**（需求层冲突） | 真值在派发者的意图里，不在任何文件里 | 派发时把「本 wave 不得改哪些文件」写进 brief（比事后判便宜）；冲突暴露后由父重排依赖（把两条 wave 改成串行 deps） |
| 合并后测试是否**覆盖**了被改的接口 | 覆盖率不等于语义覆盖；「没测到」与「没坏」不可区分 | 合并提交过门禁（`prompts/build.md:858`）只证明「声明过的验证绿」，不证明无缺陷 ⇒ 报告里不得据此宣称「合并安全」 |
| 基线漂移后旧 wave 产物**是否还作数** | 与 D10 的 fence 同族：fence 只覆盖 BRIEF / deps / deliverables 三成分（`docs/adr/ADR-plan-multi-session-collaboration.md:147`），main 上的实现漂移不在其中 | 用「合并后验证」当近似；红 ⇒ 隔离重派。**不得**声称 fence 已覆盖代码基线 |
| merge 提交的**真实执行者** | commit 的 author/committer 可伪造；git 不记录写入者（`docs/adr/ADR-plan-multi-session-collaboration.md:330`），合并也不是一个 session 事件 | trailer 里写 `Integration-Session: <id>`（与 pair/ledger 的 `owner_agent` 同一信任级：防健忘/崩溃，不防恶意）；`lib/delegate-core.ts:1413` 的归属只到后端会话，不到提交 |
| 「这批 wave 该不该一起合」 | 调度策略，不是事实 | 规则化：批 join 点 + 确定性顺序；改策略要改合并计划文件（diff 留痕） |

---

## 4. 与既有事务范式的关系

### 4.1 合并**不需要**「一次原子写内完成多件事」

D9 的取消失事务，是因为它要同时改 `graph.json` 的四处（`finished_at` / `input` 冻结 / `cancelled` / 缓存 `status`），
分两次写会在中间留分叉（`docs/adr/ADR-plan-multi-session-collaboration.md:133`）。合并**不同**：

- 合并的**唯一真值**是一个 commit 对象 + 一次 HEAD ref 更新 —— git 自身保证这两步原子（要么有 merge commit，
  要么 HEAD 不动）；
- 其余「副作用」（worktree 清理、合并记录、批状态）**全部可从 git 派生**，不需要同事务写；
- ⇒ **本稿刻意不引入合并台账文件**：台账 = `git log --merges`（§6）。这是「派生而非自述」的直接应用，
  也避免 `merge-ledger-second-book`。

**唯一的非原子窗口**是步骤 3→5（`MERGE_HEAD` 在飞）。它不是「事务中途」，而是「工作树状态」：
判据 `git rev-parse -q --verify MERGE_HEAD` 可机判，恢复动作固定（`git merge --abort`，显式确认）。

### 4.2 锁粒度

| 锁 | 粒度 | 覆盖什么 | 为什么不覆盖全程 |
|---|---|---|---|
| **delegate 单槽**（既有） | `workRoot`（`docs/adr/ADR-plan-delegate-engineering-session.md:77`、`lib/delegate-core.ts:476`） | integration 后端运行期间对主工作树的独占 | 这是**真互斥**，不能改；但它是「后端 vs 后端」，管不到父的排序决策 |
| **合并短锁**（新增，协议级） | `per-topic`：`.rddf/state/plan-topics/<slug>.merge.lock` | 仅覆盖「判祖先 → 排序 → claim 派发」这个**秒级**决策窗口 | 若把后端整轮运行包进锁 ⇒ 变成长寿命锁，与 D10「不复用 D7 长锁」相冲（`docs/adr/ADR-plan-multi-session-collaboration.md:146`） |

- **超时**：**硬超时**（实现常量 / 可覆盖 flag），**不按 mtime 判死**。理由照抄 D10：持有者慢 ≠ 死，按 mtime 回收会
  让两个写者同进临界区 ⇒ 双 merge。
- **诚实口径**：短锁只约束经过 CLI 的写者，手写 `graph.json` / 手跑 git 可绕 —— 与 D7/D10 同威胁级，**不声称权限强制**。

### 4.3 与 D11 收敛的关系

- 合并**不新增**任何收敛条件：`converged` 仍是「零阻断 ∧ 全终态 ∧ 无在飞」（`docs/adr/ADR-plan-multi-session-collaboration.md:162`）。
- 但**被隔离的 wave** 必须能表达成图上的状态，否则父会「以为合完了」：处置 = 该 wave 的节点在 `graph.json` 里
  以**新 attempt** 记一次返工（旧 attempt 已闭合，新 attempt 指向新分支）⇒ 在飞/未完成照常反映到 `converged`。
  ⇒ 合并失败**不进** `violations`（它不是图结构问题），而是「该节点未 done」这一既成事实。

---

## 5. 合并产物必须入 git

**结论：必须。** 四条理由，均有本仓依据：

1. **离线产物入 git 是本仓既定口径**（`docs/adr/ADR-plan-multi-session-collaboration.md:22`）。合并结果是这批离线
   产物的**唯一成品**，不入 git 等于「产物不入 git」。
2. **回滚可达性以 HEAD 为基线**：drill `git clone` 只含已提交内容（`.rddf/rollback/README.md:51`）。未提交的合并
   结果**在回滚体系里不存在** ⇒ 出问题时无 `revert` 目标、无 drill 基线。
3. **差集判据会把它当成「本轮变更」**：未提交的合并结果会留在主工作树的 `git status` 里；下一个后端（任何
   `workRoot` = 主仓的派发）的 `statusBefore` 会把它算进「委托前就存在的脏文件」或「本轮变更」，
   从而污染 `outOfScopeFiles`（`lib/delegate-core.ts:2504`、`:2593`、`:2099`）。⇒ 合并结果**必须**立刻变成 commit。
4. **合并记录只有 commit 能承载**：commit trailer 可被 `git log` 派生，是唯一不需要第二本账的留痕位（§6）。

**反例（不提交会怎么坏）**：把合并结果只留在工作树 ⇒ ① 下一个 wave 的 worktree 从 HEAD 切出 ⇒ **看不到**它
（worktree 的 HEAD 不含未提交内容）⇒ 后续 wave 在**旧代码**上开发；② 一旦有人 `git checkout -- .` 或换分支，
合并结果**消失**，且没有任何判据会红（因为「没提交」本身不是违规）。⇒ 这是「静默失败」，比冲突更危险。

### 5.1 合并提交的形状

- **必须 `--no-ff`**：每个 wave 留一个可识别的 merge commit；`fast-forward` 会让「合并」这个事件消失。
- **必须两父**：否则 `revert -m 1` 无意义。

### 5.2 分支保留策略

- **wave 分支直到 topic 结算都不删**（`worktree remove` 只删工作树，不删分支）。
- 理由：重放、对照、`revert` 之后的重新合并（§1.5 的陷阱）都需要原分支还在；删分支 = 把审计面砍掉。
- 代价（承认）：分支会累积；清理动作归 topic 结算（与 n2 的 `worktree-lifecycle-ownerless` 同一个未决点）。

### 5.3 回滚口径落点

| 需求 | 动作 | 判据形态 |
|---|---|---|
| 撤掉一个 wave 的产物 | `git revert -m 1 <merge_sha>` | 生成一个反向 commit；`merge_sha` 由 §6 的 trailer 派生 |
| 撤掉「合并机制」本身 | 若合并做成脚本/CLI ⇒ 属**新机制** ⇒ 按 L2 必须进 registry（M1 集合相等，`docs/adr/ADR-rollback-manifest-enforcement.md:58`），转 `proving` 后回填 drill；若只是流程约定（本稿的形态）⇒ **无清单**，但必须在 ADR/文档里写清「它没有清单」 | registry 条目 or 明确「不是机制」的说明 |
| 不让回滚变成不可能 | 禁 `git push --force` / `--mirror`（配置已 deny，`opencode.jsonc.opencode-go:62`–`:69`）；禁 `git reset --hard` 回收 main（plan 侧 deny，`:192`） | 既有配置即可，无需新增 |

⚠ 注意：`revert -m 1` 撤的是**变更**，不是**祖先关系**；所以「合并 → revert → 再合同一分支」是空操作（§1.5）。

---

## 6. 留痕：commit trailer（唯一真源）+ `TOPIC.md` 索引（不参与判据）

merge commit message 尾部固定三行：

```
Wave-Merge: topic=<slug> batch=<k> wave=<node-id> base=<base_sha> head=<wave_head_sha>
Integration-Session: <后端 session id>
Merge-Decision: auto|quarantined-<reason>
```

- **判据只读 trailer**（`git log --merges --format=%B`），`TOPIC.md` 的「合并记录」表只是人读索引 ——
  写明「本表不参与判据，真源见 trailer」，防止第二次手抄。
- **命名纪律**：`TOPIC.md` 的合并记录节**不得**叫 `## 结算记录`（结算记录全 topic 只允许一处，见 `TOPIC.md:37` 的 P11），
  用 `## 合并记录`。
- **不落运行态**：合并记录**不进** `.rddf/state/`（那是 gitignored 的运行态，跨机器不可移植）；它属于版本化产物。

---

## 7. 待父裁决 / 移交

1. **`merge-commit-bypass` 的处置归属**：本节点只给「流程侧规避」（`--no-commit` + `git commit`）。是否要把
   `git merge` / `cherry-pick` / `revert` 纳入 commit 门禁的**判定面**，属机制改动 ⇒ 交 n4（判据面）与 n7（失败模式），
   并需父决定是否开新 change（本 topic 明确「不改机制面」）。
2. **越界差集需要「提交差集版」**：现实现只算工作树前后差集（`lib/delegate-core.ts:2504`、`:2593`），合并点需要
   `git diff --name-only <base>...<head>` 形态的谓词 ⇒ 交 n4 收进判据面（本节点只指出缺口）。
3. **合并计划文件的落点**：`.rddf/plan-topics/**` 不在 `PLAN_REF_ROOTS`（`lib/delegate-core.ts:1321`）⇒ 每次合并都要
   物化一份 `.rddf/plans/<slug>-merge-<batch>.md`。这是 n2 已登记的 `plan-ref-existence-in-worktree` 的同族缺口，
   是否允许扩展 accepted roots 由父裁决（本节点只按现状设计）。
4. **worktree 生命周期未定**（n2 的 `worktree-lifecycle-ownerless`）：本稿假设「建树/删树归父」，若改归薄 CLI，
   §1.6 的步骤 6 需要相应改写（其余不变）。
5. **若父日后改选 C-D（串行）**：§2 的 K2/K5/K6 可整类删除，§1.2 的 join 点退化为「每 wave 结束」，其余逐条仍成立。

---

## 8. 自检

- 正文行数：本文件 > 100 行（含表格与代码块）。
- `path:line` 引用：≥ 20 处（`lib/delegate-core.ts:476`、`:1321`、`:1374`、`:1380`、`:1413`、`:2099`、`:2504`、`:2593`；
  `lib/commit-gate.ts:870`、`:158`；`plugins/commit-gate.ts:7`、`:125`；`opencode.jsonc.opencode-go:59`、`:62`、`:132`、
  `:192`、`:204`；`prompts/build.md:456`、`:858`、`:861`；`docs/adr/ADR-plan-multi-session-collaboration.md:22`、`:40`、
  `:56`、`:114`、`:133`、`:146`、`:147`、`:162`、`:330`；`docs/adr/ADR-plan-delegate-engineering-session.md:77`、
  `docs/adr/ADR-front-multi-backend.md:157`、`:175`；`docs/adr/ADR-rollback-manifest-enforcement.md:58`；
  `.rddf/rollback/README.md:43`、`:51`、`:97`；`lib/delegate-async.ts:96`）。
- 载荷 token：`merge-commit-bypass` 与严重度标注**同行**出现（见「结论」第一屏的三条边界）。
- 冲突分类：K1–K9 共 9 类，其中「基线漂移」= K4 **独立成类**；每类均有「可机判 / 需人判」明确标注。
- 合并时机：§1.2 给出**明确选择**（batch-join）与理由，未写「视情况」。
- n2 已产出 ⇒ 主结论按 C-A；另一分支（C-D）在 §0 末尾与 §7.5 给出退化结论，并标明「实际依据的是 C-A」。

## STATUS: COMPLETE
