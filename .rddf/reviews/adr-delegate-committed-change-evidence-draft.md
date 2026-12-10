# ADR 修订草案（Draft）：交付证据纳入「窗口内可归因的已提交变更」

> ⚠ **这是 ADR 草案，不是已签批的决策记录** ⇒ **刻意不放在 `docs/adr/`**：
> 该目录的每个文件都被回滚登记表（L2 判据 M1）要求「有 registry 条目 + 清单声明」，
> 而本篇**尚未获批、机制尚未落地**（`declared`/`proving` 都不成立：前者要求 watch 路径**尚不存在**，
> 后者要求机制**已落地**）⇒ 放进去就是**撒谎的登记**。
> ⇒ **获批后**再按本篇 D2 迁移清单把它落成 `docs/adr/ADR-delegate-committed-change-evidence.md`，
> 并同步补 registry 条目与回滚清单声明（同一 patch）。
> 放置面 = `.rddf/reviews/`（审稿/提案记录面；architect 写集内）。

## 元数据

| 字段 | 值 |
|------|-----|
| Status | **Draft**（2026-12-10；**未获用户批准**；本篇**不改动**任何已签批 ADR，待批准后再按 D2 迁移清单原子落地） |
| Date | 2026-12-10 |
| Author | architect |
| Parent | **修订（不取代）** `ADR-delegate-delivery-evidence` 的 D2「`artifacts` = 本轮 `git status` 差集」口径；**修订（不取代）** `ADR-plan-delegate-engineering-session` D6「关闭范围」中列入的既有不变式「委托前后 `git status` 差集」 |
| 关联 change | `backlog: delegate-committed-change-evidence`（**尚未立项** ⇒ AC 映射暂缺；立项后回填 change 指针与 AC 编号） |
| AC 映射 | 待立项（Verification 1–9 → 立项后逐条映射） |
| 审稿报告 | `.rddf/reviews/adr-delegate-committed-change-evidence-review.md` |

## 背景与问题

`delegate` 的交付面证据（`changed_files` / `artifacts` / `out_of_scope_files`）只基于 `git status --porcelain`，
即**工作树 + 暂存区**。而 **build 后端按角色矩阵会提交自己的产出** ⇒ 提交后工作树干净 ⇒
**「真的改了」被报成「没改」**。

实测（2026-12-10，e2e `RG-7`，真实会话）：后端在 `scope=src` 内落 `src/backend-write-gate-probe.txt`
并提交（commit `5839592 probe: backend write gate check`），而 delegate 返回
`changed_files: []` / `artifacts: 0` / `scope_check: ok`。

后果分两层：

1. **报告失真**：`artifacts=0` ⇒ `ADR-delegate-delivery-evidence` D2 的「无交付证据」判定可能被触发
   ⇒ 本应 `succeeded` 的委托被判 `unverified`；即便未触发，摘要也把「已交付」报成「零变更」。
2. **越界证据失效**：**已提交**的 scope 外文件进不了 `out_of_scope_files`
   ⇒ 事后越界证据通道只剩「未提交」的一半。
   ⚠ **执行侧越权仍由工具层拦**（role-gate 写集 + commit-gate 暂存区写集）⇒ 这是**证据/报告**盲点，不是执行盲点。

一版实现（新增 `gitHeadSha` + `gitCommittedPaths`，与 `gitStatusPaths` 并用）被机制面审查判 **BLOCK**，
三条 BLOCKER 已在 `.rddf/reviews/delegate-committed-files-evidence-finding.md` 逐条记录，其根因是：

- **B1 归因**：`base..HEAD` 是两端点的**树**差分，无写入者信息 ⇒ 委托期间**他人**的提交会被算成
  「本次委托的变更」⇒ 假越界；更重的是它会让 `artifacts>0` ⇒ **掩盖 `no_work_evidence`**
  （本应 `unverified` 的轮次保持 `succeeded`）。
- **B2 非线性**：`base..HEAD` 不是「窗口内新建的提交集合」⇒ 切到委托前已存在的分支（零新提交）、
  rebase / merge 都会带入无关路径；且已提交通道未套 `beforeSet` ⇒ 委托前就脏的文件被一并提交时**回流**。
- **B3 契约**：这是**契约语义变更**，而两篇已签批 ADR 与消费面都写着旧口径 ⇒ 三方矛盾。

## 决策

> ⚠⚠ **本节已被机制面/治理面审查判 BLOCK（oracle，5 条 BLOCKER）⇒ 「D1 的 `rev-list` ⇒ 可归因」这一核心断言已被证伪**
> （自验见 §7.1：窗口内 checkout 到**既有**分支、零新提交时，`git rev-list <base>..HEAD` 仍列出既有提交）。
> ⇒ **D1–D3 暂不落地**，等 §7.3 的两条归因路径裁决后重拟。本节保留原文以供对照。

**主决策（待重拟）**：把交付证据的变更集扩成**「可归因的窗口内变更」**——即
**工作树差集 ∪ 本次委托窗口内新建提交的文件**；窗口内的**树差分**（他人提交 / 分支切换 / rebase 带入）
只作**报告**，**不得**充当交付证据，也**不得**制造越界告警。

### D1 变更集分层

| 集合 | 定义 | 用途 |
|---|---|---|
| **可归因集** `A` | ① 工作树差集（`status_after \ status_before`，相对 `beforeSet` 过滤）② **窗口内新建提交**的文件（`git rev-list <base>..HEAD` 的每个提交的路径，**同样套 `beforeSet` 过滤**） | `changed_files` / `artifacts` / `out_of_scope_files` **只用它** |
| **不可归因集** `U` | 窗口内**树差分**（`git diff --name-only <base>..HEAD`）减去 `A` | 只进新字段 `changed_files_unattributed`（**仅报告**，不作证据、不判越界） |

**D1.1 可归因性判据**：提交必须**在窗口内新建**（`git rev-list <base>..HEAD` 列出）⇒
切到委托前已存在的分支、rebase / merge 带入的**既有**提交都**不算**可归因 ⇒ B1 / B2 同时闭合。
⚠ **同分支的外部并发提交无法排除**（git 不记录写入者；author / committer / message 三条路均不可靠）⇒
这类提交进 `U` ⇒ 只报告、不作证据 ⇒ 不会假越界、也不会掩盖 `no_work_evidence`。

**D1.2 `artifacts` 只数 `A`** ⇒ 他人的提交**不得**单独把「没干活」洗成「干了活」
（`ADR-delegate-delivery-evidence` D2 的 `artifacts == 0` 判定保持「本轮可归因变更数为 0」的含义）。

**D1.3 `out_of_scope_files` 只用 `A`** ⇒ 分支切换 / rebase 带入的路径**不会**造成假越界告警。

**D1.4 `beforeSet` 过滤对两条通道都生效** ⇒ 委托前就脏的文件（即便被本次窗口的提交一并带入）**不回流**。

**D1.5 unborn HEAD**：无初始提交时基线取 Git 的 **empty-tree**（`git hash-object -t tree /dev/null`），
⇒ 后端创建的**首个提交**可见（现有实现取 `rev-parse HEAD` ⇒ 空仓时为 null ⇒ 漏报）。

**D1.6 变更含删除**：`A` 计入**新增 / 修改 / 删除**（删除越界文件尤其应进 `out_of_scope_files`）。

**D1.7 口径不变的部分**：`.gitignore` 内、工程根外、worktree 子工作区的改动**仍然数不到**
（`artifacts` 的 git 可见口径不变）⇒ `ADR-delegate-delivery-evidence` D2 表里该行的「已知失真」保留。

### D2 迁移清单（**同一 patch 内原子完成**，不允许中间态）

枚举/口径变更属**契约变更**：实现改了而消费方没改 ⇒ 审计口径与 agent 指令三方矛盾（正是 B3）。
以下 **8 项**必须同 patch 落地（与 `ADR-delegate-delivery-evidence` D3.1 的「顺序铁律」同级）：

| # | 消费方 | 位置 | 需要的改动 |
|---|---|---|---|
| 1 | **已签批 ADR** | `docs/adr/ADR-delegate-delivery-evidence.md` D2 的 `artifacts` 行 | 口径改为「本轮**可归因**变更数（工作树差集 ∪ 窗口内新建提交）」；新增「可归因 / 不可归因」分层说明与 `changed_files_unattributed` 字段 |
| 2 | **已签批 ADR** | `docs/adr/ADR-plan-delegate-engineering-session.md` D6 关闭范围句 | 把「委托前后 `git status` 差集」从**全部不动**的清单里**移出并改写**为「可归因窗口差集」；其余条款不动 |
| 3 | **front prompt** | `prompts/front.md`「收回后复核」条 + 证据字段段 | 复核命令由「`git status`」改为「`git status` **+** `git log --name-only <base>..HEAD`」（后端提交后只看 `git status` 恰好为空）；证据字段段补 `changed_files_unattributed` 的读法（**不可**当越界证据） |
| 4 | 使用手册 | `docs/dual-session-delegation.md` 的 `changed_files` 行 + outcome 表 | `changed_files` 口径改为可归因窗口差集；新增 `changed_files_unattributed` 行 |
| 5 | 架构文档 | `docs/front-delegate-architecture.md` §6.7（交付面证据段） | 同口径说明 |
| 6 | 用户手册 | `docs/front-delegate-usage.md` 的证据字段说明 | 同口径说明 |
| 7 | 测试 | `tests/delegate-core.test.ts`（新增 helper 单测 + 5 条反例）、`tests/delegate-tool.test.ts`（集成用例）、`tests/README.md` | 见 D3 |
| 8 | CHANGELOG | `docs/CHANGELOG.md` | **不改历史**：加增补记录（保持审计链） |

### D3 必测的反例（每个都是「关键行为改坏 ⇒ 必红」）

| # | 反例 | 期望 |
|---|---|---|
| 1 | 委托前就脏的越界文件，被窗口内提交**一并提交** | **不得**进 `changed_files` / `out_of_scope_files`（beforeSet 过滤对已提交通道同样生效） |
| 2 | 切到委托前已存在的**后代分支**、零新提交 | **不得**产生任何可归因变更（`artifacts` 仍为 0） |
| 3 | **外部**提交 + 后端停在角色开场白 | `no_work_evidence` 仍为 true ⇒ `outcome` 仍降级 `unverified`（外部提交**不得**洗绿） |
| 4 | **unborn HEAD** 上后端创建首个提交 | 该提交的文件**可见**（`artifacts ≥ 1`） |
| 5 | 后端**提交**了 scope 外文件 | 进 `out_of_scope_files`（已提交不再隐身）；普通 worktree 内提交 + 删除文件同样可见 |

### D4 不做的事

- **不做写入者归因**：git 不记录 session 写入者；author / committer / message 均不可作凭据
  ⇒ 同分支外部并发提交**只报告、不归因**（D1.1）。
- **不引入单写者隔离**（独立 worktree / 写锁）：那是 delegate 隔离模型的架构级改动，
  与本篇要解决的**报告失真**不成比例（见选项表 B）。
- **不改宿主语义**、不改 `unverified` 的判定结构、**不改**执行侧门控（role-gate / commit-gate 仍是越权的强制点）。
- **不改** `artifacts` 的 git 可见边界（`.gitignore` / 工程根外 / worktree 子工作区仍数不到）。

## 选项对比表

| 方案 | 结论 | 理由 |
|---|---|---|
| **A. 可归因窗口差集（工作树差集 ∪ 窗口内新建提交）+ 不可归因集仅报告（选中）** | 采用 | 以有界成本闭合「报告失真」；用 `git rev-list` 排除分支切换/rebase 带来的无关路径；用「不可归因集不作证据」排除 B1 的假越界与掩盖；不触碰 delegate 的隔离模型 |
| B. 后端交付归因（单写者隔离 或「证据不可判定」降级） | 否决（另案） | 需改 delegate 隔离模型与交付契约形态（架构级）；且 git 无写入者信息 ⇒ 同分支外部并发提交**仍**无法归因 ⇒ 复杂度并未减少 |
| C. 维持现状（只登记残留） | 否决 | 「已提交 ⇒ 报告零变更」是**确定的失真**（实测），且会持续误导 `artifacts`/`unverified` 判定 |
| D. 直接把窗口树差分全量当变更（第一版实现） | 否决 | 即 B1/B2 的原型：他人提交造成假越界、掩盖 `no_work_evidence`、分支切换带入无关路径 ⇒ 机制面审查 BLOCK |
| E. 只在 `unverified` 判定里放宽 `artifacts`（不动字段口径） | 否决 | 只治判定不治报告：摘要仍报「零变更」，越界证据仍失效 ⇒ 治标不治本 |

## 后果 / 代价

**正面**

- 后端**提交**产物的真实交付能被看见（`changed_files` / `artifacts` 不再为 0）。
- 已提交的 scope 外文件进入越界证据 ⇒ 事后证据通道恢复完整。
- 口径是**可判**的：可归因 = 「窗口内新建的提交」+「工作树差集」，二者都能用 git 原生命令复核。

**负面 / 代价**

- **契约变更**：两篇已签批 ADR 的口径要改，消费面 4 处（prompt / 3 份文档）要同步 ⇒ 漏改一处即三方矛盾（D2 的 8 项清单）。
- **同分支外部并发提交无法归因** ⇒ 这类变更只进 `changed_files_unattributed` ⇒ 摘要多一个字段，且**它不能当越界证据**
  ⇒ front 的「必须点名告知用户」对该部分**不适用**（须在消费面写明，否则会被误用）。
- 实现面新增 git 调用（`rev-parse` / `rev-list` / `diff`）⇒ 委托收尾路径多几次子进程调用（可忽略量级）。
- `artifacts` 语义从「工作树差集」变为「可归因变更数」⇒ **数值口径变化**（历史台账里的 `artifacts` 与新口径不可直接比较）。

**风险**

- ⚠ **「窗口内新建提交」的时间边界依赖 `base` 取点**：若委托开始时工作树已被他人提交，
  那些提交**在** `base` 之前 ⇒ 不算可归因（保守方向正确）。
- ⚠ **外部提交与本轮提交混在同一 commit**（他人替后端提交）⇒ 归因到本轮 ⇒ **无法避免**（无写入者信息）；
  影响面限于「越界证据多一条」与「artifacts 偏大」，不改变执行侧门控。
- ⚠ **`prompts/front.md` 的复核命令变更**会让 front 多一次 git 调用；若 `base` 不可得 ⇒ 退回 `git status`（保守）。

## Verification（可勾选验收判据，前瞻）

- [ ] 后端**提交**产物（真实会话）⇒ `changed_files` 含该文件、`artifacts ≥ 1`、`outcome` 仍为 `succeeded`。
- [ ] 反例 1：委托前的脏越界文件被窗口内提交一并提交 ⇒ **不得**出现在 `changed_files` / `out_of_scope_files`。
- [ ] 反例 2：切到委托前已存在的后代分支、零新提交 ⇒ `artifacts == 0`、`changed_files` 为空。
- [ ] 反例 3：外部提交 + 后端停在角色开场白 ⇒ `no_work_evidence == true` 且 `outcome == "unverified"`。
- [ ] 反例 4：unborn HEAD 上后端创建首个提交 ⇒ 该文件可见（`artifacts ≥ 1`）。
- [ ] 反例 5：后端提交 scope 外文件 ⇒ 进 `out_of_scope_files`；普通 worktree 内提交与删除文件同样可见。
- [ ] `changed_files_unattributed` 只在「窗口树差分 ⊋ 可归因集」时非空，且**不参与** `artifacts` / `out_of_scope_files` 判定。
- [ ] **迁移清单 8 项同 patch 完成**：两篇 ADR 口径、双 session 手册、`prompts/front.md` 复核命令、
      `docs/front-delegate-architecture.md`、`docs/front-delegate-usage.md`、测试、`docs/CHANGELOG.md` 增补记录。
- [ ] 本仓零回归：`bun test tests/` 全绿 + `bash scripts/check-upstream-anchors.sh` 全绿。

---

## §7 审查结论（oracle，治理面）：**BLOCK** —— 核心机制被证伪，待归因路径裁决

### §7.1 核心论断的**自验**（builder 一手复现，非引述）

脚本 `/tmp/opencode/revlist-demo.sh`（可复跑）：造 `B(=A) → feature(C,D)`，把 **B 当基线**，
在「窗口内」checkout 到**既有**分支 `feature`（**零新提交**）：

```
基线 B = b5b18a0 A: 初始
HEAD  = fdfcc8c D: 既有提交（B 的后代）
git rev-list B..HEAD  ⇒  fdfcc8c D: 既有提交（B 的后代）
                         6686ca9 C: 既有提交（B 的后代）      ← 既有提交被当成「窗口内新建」
git diff --name-only B..HEAD  ⇒  c.txt  d.txt                 ← 既有路径也进树差分
```

⇒ **`git rev-list <base>..HEAD` 是「可达性差集」，不是「窗口内新建的提交集合」** ⇒ 本篇 D1.1 的
核心断言（D1.1 / D1.2 / D3#2 / D3#3 四处）**不成立** ⇒ 本篇不得按现文案落地。

### §7.2 oracle 的 5 条 BLOCKER（摘要）

| # | 要点 |
|---|---|
| B1 | `rev-list` 不含创建时间/写入者 ⇒ 既有后代分支、merge/rebase 带入、同分支外部提交**全部**进 A ⇒ 既可能假越界，也可能**洗绿** `no_work_evidence`（`artifacts>0` 会清除该标志） |
| B2 | `beforeSet` 只是**路径级**排除：能挡「委托前就脏的同一路径被一并提交后回流」，但会**吞掉**同一路径后续的真实变更；且 `gitStatusPaths` 与 `rev-list/log/diff` 之间**没有统一的路径归一规则**（`-z` / 引号 / rename） |
| B3 | 规格错误：empty-tree 是 **tree object** 不是 commit（不能作 `rev-list` 端点）；root/merge/rename/delete 的路径提取规则未定义；`U = T − A` 的非空条件是 `T \ A ≠ ∅`，不是「`T ⊋ A`」 |
| B4 | front 的两条复核命令**不是同一算法**：summary 没有返回 `base/head`；`prompts/front.md:93` 里的 `base` 是 **verifier 的验收基线**（同名不同义 ⇒ 会拿错 ref）；原始 `git log` 无 `beforeSet` 过滤、无 A/U 分层 ⇒ front 可能**误责后端并回滚他人工作**；且 `scope_check` 恒为 `ok`（有 VCS 即 ok）⇒ 用户仍收到「检查完整」的错觉 |
| B5 | 迁移清单**遗漏多处现行契约**：`prompts/plan.md:94`、`prompts/build.md:700`、`.rddf/state/adr-front-agent-redesign.md:86`、`ADR-plan-delegate-engineering-session.md:77`（D4 单槽论证）、`ADR-canonical-root-normalization.md:62`（证据命令必须在 `workRoot` 执行）、`ADR-front-knowledge-capability.md:158-163`（若 U 写 ledger ⇒ 触字段契约）、实现自身两个写入点与 `DELEGATE_RESULT_FIELDS`／critical fields、`tests/config-guards.test.ts` 的双向字段守卫、`.rddf/rollback/delegate-knowledge-delivery.json` 的逐字 pin（不同批刷新清单 ⇒ 直接破坏回滚漂移守卫）、以及 registry/清单声明 |

### §7.3 两条候选归因路径（**待用户裁决**）

| 路径 | 做法 | 能闭合什么 | 代价 / 代价边界 |
|---|---|---|---|
| **A′ 降级目标**（oracle 建议的低风险路） | 窗口内的**已提交**变化**一律**只进 `changed_files_unattributed`（不可归因报告），**不进入** `artifacts` / `out_of_scope_files` | 杜绝**假成功**与**假越界** | ❗**不能**闭合原目标（「后端已提交交付可作正面证据」）⇒ 必须如实降级目标、不得宣称已闭合；仍需改 front/plan/build 的复核措辞（U 的处置口径） |
| **B′ session 级成功提交观测**（**可行性已验证**，推荐） | 在**插件**侧用宿主的 `execute.after` 观测**本后端 session 本轮**的**提交成功**（`execute.after` 带 `sessionID` + `status`；配合 `execute.before` 记录的 HEAD 前值 ⇒ HEAD 增量 ⇒ 提交成功 + 其路径）⇒ 归因集 A = **该 session 观测到的提交**；其余全部进 U | ✅ 真归因（**不猜 git 身份**）⇒ 原目标可闭合；外部提交、分支切换、rebase 一律进 U | 新增：插件观测点 + 观测数据的状态契约 + delegate 侧消费；迁移面比 A′ 大（实现两写入点、字段真源、三份 prompt、config guards、回滚清单 pin、registry 声明）；仍需先写最小 git 判别夹具证明 #2/#3/#4 会红 |

**B′ 的可行性证据（一手核查，宿主源码）**：
- `packages/core/src/tool.ts:200-217` ⇒ 宿主**有** `execute.after` 事件，携带 `sessionID` / `agent` / `tool` / `input` / `status("completed"|"error")` / `result`。
- `packages/plugin/src/effect/tool.ts:36-48` ⇒ 同款类型定义。
- ⇒ 插件可在 `execute.after` 里判定「本次 shell/commit 调用**成功**」，并用 `execute.before` 记下的 HEAD 前值对比出**新提交**及其路径 ⇒ 归因键 = **sessionID**（不是 git 身份）⇒ 天然排除「他人提交」。
- ⚠ 边界须登记：提交后被 amend/rebase ⇒ 观测到的 sha 可能已不在历史；「一次 shell 调用里既有 commit 又有其它命令」⇒ 以 HEAD 增量判定为准。

### §7.4 无论选哪条都要先做的事（oracle 的第 2 步）

写**最小 git 判别夹具**（每个形态一例会红/会绿都钉死）：
① 既有后代分支 checkout（零新提交）② 同分支外部新文件提交 ③ merge 既有侧线 ④ rebase
⑤ unborn 首提交 ⑥ 预存脏路径被一并提交 ⇒ 先证明现方案在 ①②③④ 上**会红**，再谈落地。

### §7.5 审查流程记录

- 审查人：oracle（独立交叉审）｜作者：builder｜**判定：BLOCK（治理面）**。
- 处置：本篇**不落地**、**不改任何已签批 ADR**；已把核心论断**自验**并落盘（本节）⇒ 交用户裁决归因路径。
