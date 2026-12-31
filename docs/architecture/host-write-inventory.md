# 宿主写入面盘点（host write inventory）

> **落点**：`docs/architecture/host-write-inventory.md`（`arch_paths` 命中 ⇒ 架构主题文档）。
> **义务来源**：`docs/adr/ADR-commit-verification-gate.md` 的 **SU 2026-12-11** 段
> 「一类问题的设计约束」——「本 ADR 批交一份 **inventory 记录**（落点 + 责任人 + 每项的可见面风险），
> **实现另案只消费结论**、不重复盘点」。
> **首次盘点**：2026-12-12（architect）；**审稿：oracle 3 轮 ⇒ REJECT / REJECT / APPROVE**（逐轮意见与处置见 §5）。
> **性质**：**当前态快照**（不是决策）⇒ 决策仍在 ADR；本文只回答「**谁在往哪里写、会不会进证据面**」。

## 0. 为什么要有这张表

`delegate` 的交付证据 = **工作树差集 ∪ 提交观测** ⇒ 凡是**宿主自己**在证据窗内写进**该后端 `workRoot` 的
Git 可见集合**的文件，都会被算成「后端的产出」⇒ 既抬高 `artifacts`（可能把真零交付的 `no_work_evidence`
洗成 `false`），又成一条**假越界**。

第一个实例 = `ADR-commit-verification-gate` **SU 2026-12-11**（commit-gate 的留痕账本原先写工作树 ⇒
真实委托里 `out_of_scope_files` 出现 `.rddf/state/commit-gate-notices.jsonl`）。

⇒ **设计约束（已落 ADR）**：后端工具钩子**同步**产生的、**非交付目的**的宿主私有遥测，
默认落点**不得进入该后端 `workRoot` 的 Git 可见集合**；
**不得**以 `.gitignore` 或消费侧路径黑名单代替证明。

## 1. 三个必须分清的口径（读表前先看）

| 口径 | 定义 | 为什么必须分开 |
|---|---|---|
| **物理落点** | 文件在磁盘上相对 `workRoot` 的**位置** | 标准布局下 `<git-common-dir>` **物理就在** `<workRoot>/.git` 里 ⇒ 说「不在仓内」是错的 |
| **Git 可见集合** | 该路径会不会出现在 `git status --porcelain -uall` 里 | `.git` 被 git **特殊排除** ⇒ 物理在 `workRoot` 内 ≠ 可见；**污染判据是这一列，不是上一列** |
| **证据窗** | 委托的**证据采集窗**：`statusBefore` → `statusAfter` | 只有这��窗内的写入才可能进 A；窗口**之外**的写入不影响本轮 |

**`stateRoot` vs `workRoot`**：`stateRoot` = superproject 非空 ? superproject : `dirname(abs(--git-common-dir))`；
`workRoot` = 仓顶层。二者在普通仓**相等**，在 **linked worktree / submodule 下可不同**
⇒ 下表的「落点」一律以 **`stateRoot`** 标注（控制面状态都写那里），「污染判据」一律以 **`workRoot`** 判定。

**`beforeSet` 的语义（易误解，必须记牢）**：`beforeSet` 是**路径集**（`git status --porcelain -z -uall`
的输出 ⇒ **只含已变更 / 未跟踪**的路径），**不是内容快照**。⇒

- 路径在 `before` 时**已脏**（含 untracked）⇒ 窗口内再改它也**不进 A** —— ⚠ 这会**连带吞掉后端对该路径的真实修改**（漏报）；
- 路径在 `before` 时**干净且已跟踪** ⇒ 不在 `beforeSet` ⇒ 窗口内写它 ⇒ 进 A；
- 「被 `beforeSet` 吸收」**不是**「内容没变」的证明。

## 2. 盘点表

> 「Git 可见？」= 是否会进入**该 `workRoot` 的 Git 可见集合** ⇒ **这一列才是污染判据**。

| # | 写入者 | 写什么 | 落点（`stateRoot` 相对） | 物理在 `workRoot` 内？ | **Git 可见？** | 触发会话 | **同步证据窗内的位置** | **异步后端活跃期可写？** | 风险 | 处置 / 归属 |
|---|---|---|---|---|---|---|---|---|---|---|
| **W1** | `plugins/commit-gate.ts` | 未声明仓的**留痕账本** | `<git-common-dir>/info/commit-gate-notices.jsonl` | 标准布局下**是**（`<workRoot>/.git/info/`） | **否**（git 排除 `.git`）⇒ 另有**不变式自检**兜住非标准布局 | 后端 / 主会话 | **是**（commit 钩子执行时） | 是 | **已修**（原落点 `.rddf/state/…` 在工作树内且**可见** ⇒ 假越界 + 洗绿 `no_work_evidence`） | ✅ **已闭合**（SU 2026-12-11）：落点迁移 + 不变式自检 + 夹具（4 前置态 / linked worktree / prune）+ **delegate 级回归**（4 例，含判别力反证）。⚠ 「落账」**取决于分支**（部分识别/拒绝分支在留痕前返回或抛错） |
| **W2** | `plugins/role-gate.ts` → `lib/role-lease.ts` | 治理面写入门控的**放行/拒绝留痕** + **租约文件** | `<stateRoot>/.rddf/state/ledger.jsonl`、`.role.lock`、**`role-claims.json`** | **`stateRoot = workRoot` 时：是**；**linked worktree / submodule 下：否**（控制面落在 stateRoot = 主仓 / superproject，不在该后端 `workRoot` 内） | **`stateRoot = workRoot` 时：是**（未被 ignore 时可见）；**否则：否**（不在该 workRoot 内 ⇒ 不进其 `git status`） | **主 build 会话**（`shouldGateSession`：`parentID` / `registeredBackend` / `partitionRoleClass` / 非 build ⇒ 全部跳过 ⇒ **后端不触发**） | **否**（后端不触发门控） | 否（后端） | 低（后端 session 走不到）⇒ ⚠ 但「主会话在**别的**后端证据窗内写同一 `workRoot`」这一口径**未排除** | ⚠ **登记（未闭合）**：① 租约文件 `role-claims.json` **原表漏登记**，本版补上；② 口径须限定为「**由该后端自己的 role-gate 钩子触发**」；③ 另案加机判（`role-claims.json` 等控制面文件不得进入证据面） |
| **W3** | `plugins/delegate.ts` → `lib/delegate-core.ts` | **控制面登记**：`role.json` / `pair.json` / `ledger.jsonl` / `.role.lock` / 实例戳 / `writeJsonAtomic` 的 `.tmp-*` | `<stateRoot>/.rddf/state/` | **`stateRoot = workRoot` 时：是**；**linked worktree / submodule 下：否**（落在 stateRoot = 主仓 / superproject） | **`stateRoot = workRoot` 时：是**（未忽略时可见）；**否则：否** | 后端 / 主会话 | 分三组：① **正常主链**：首次 `registerSession` 在 `statusBefore` **之前**、收尾 `registerSession` 在 `statusAfter` **之后** ⇒ 本轮不进 A；② **busy 分支**：`appendLedger` 在 `statusBefore` **之后**、但该分支**直接返回**（无 `statusAfter`、不算 A）；③ **同步拒绝事件**：两处 `appendPriorityBlocked` 均在 `statusBefore` **之前**，随后**抛错** ⇒ 不进本轮 A | **是** —— `lib/delegate-async.ts` 的 `dispatch` 后 `updateSlotState`（写 `pair.json`）、`setPairFields`、名为「只读」的 `sessions` **回填 `pair.json`**、`suspend`/`cancel` 前的 `ensureInstanceStamp`（**真的创建文件**）⇒ **窗口内写入是已存在的现实**，不是「将来改坏时序才有」的假设 | **中—高**（这是本文最需要被消费的一行） | ⚠ **登记（未闭合）**：① 现有异步面**已经**在证据窗内写控制面文件 ⇒ 建议另案：控制面状态迁出仓外，或加机判守卫（不许证据窗内新增/修改控制面文件）；② 注意 `beforeSet` 的**路径级**吸收会连带吞掉后端对同路径的真实修改（漏报）；③ **旧版本（扩展期之前/期间）仍写旧戳位置** `.rddf/state/.instance-*` ⇒ Git 可见残余（退场条件见 `ADR-host-control-state-evidence-isolation` D2 / 用户接受记录 #4）；④ **旧戳删除本身是 Git 可见变更**（已跟踪旧戳的 `rm` / `git rm --cached` 都留可见痕迹 ⇒ 人工清理须在维护窗、证据窗外做，并按「新位置 / 旧未跟踪 / 旧已跟踪」分类处置，见用户接受记录 #7）；⑤ **linked worktree 反向污染主仓 `role.json`**：engineering 后端的 `stateRoot` = 主仓 ⇒ 可能在**主仓后端的证据窗内**写/改主仓 `role.json`（该路径只靠**本地** `.git/info/exclude` 忽略 ⇒ 不随 clone 传播 ⇒ 见用户接受记录 #1） |
| **W4** | `plugins/subagent-contract.ts` | 契约违约**日志** | `config.log`（**任意字符串**）⇒ 默认 `~/.local/share/opencode/subagent-contract.log` | 默认**否**；**配置可指进 `workRoot`** | 默认**否**；**配置指进 `workRoot` 即是** | 任意会话 | **是** | 是 | **中**：与 W1 同类（写进可见集合即污染） | ✅ **已闭合（2026-12-12，`8341a7c`；2026-12-13 按 e2e 复验修正口径）**：判定落在**纯逻辑内核**
`lib/subagent-contract-core.ts::resolveLogPath`（可单测；**判定基准由宿主层注入** `LogBasis`，含
**Git 可见性**谓词）—— `config.log` 落在当前会话的 canonical `workRoot` 内 ⇒ **改用默认的仓外落点**并标注 `log_redirected_from` / `log_redirected_reason`（**保留证据、不丢记录**）；相对路径按**当前会话的 `workRoot`** 解析（不是进程 cwd）；判定 symlink 感知（`lib/path-scope.ts::isPathInside`）。⚠ 落地形态是「**改写落点**」而非「抛错拒绝」—— 日志不得影响主流程。⚠ **口径修正（2026-12-13，e2e 复验实测）**：
判据是「落在 **`workRoot` 的 Git 可见集合**内」，**不是**「路径在 `workRoot` 内」—— **被 git ignore 的路径不可见
⇒ 不构成污染 ⇒ 不改写**（实测依据：e2e 仓的隔离日志在 `<repo>/.tmp-sc/contract.log`，该目录**被 ignore** ⇒
按「路径包含」判定会**误改写**并打断 e2e 的 6/11 用例 ⇒ 守卫的机理口径必须是**可见性**）|
| **W5** | `plugins/model-fallback.ts` | 降级**日志** | `~/.local/share/opencode/model-fallback.log`（**常量**） | **否** | **否** | 任意会话 | 是 | 是 | 无 | ✅ **登记即可**（无风险） |
| **W6** | `plugins/commit-observer.ts` | **提交观测**（归因证据） | `~/.local/share/opencode/commit-observations/<canonical workRoot 哈希>.jsonl` | 默认**否** | 默认**否** | 后端 / 主会话 | 是 | 是 | 低 | ✅ **已闭合（2026-12-12，`8341a7c`）**：`RDDF_COMMIT_OBSERVATIONS_DIR` 覆盖目录落在该仓 `workRoot` 内 ⇒ **忽略覆盖**、改用默认的**仓外**目录（写入方与读取方同一函数 ⇒ 口径一致）；落在仓外 ⇒ 照用（测试隔离缝仍有效）。⚠ 落地形态是「**忽略覆盖 + 写默认**」而非「抛错拒绝」—— 观测是**旁路证据**，写不进不得影响调用方。**判别力已反证**（临时去掉守卫 ⇒ 该例变红） |

| **W7** | `plugins/model-fallback.ts` → `lib/handoff.ts` | 交接材料（骨架 / 模型语义；JSON 真源 + `.md` 人读简报） | `<stateRoot>/.rddf/state/handoff/<旧 sid>.json` / `<旧 sid>.md` | **`stateRoot = workRoot` 时：是**；linked worktree / submodule 下：否（落 stateRoot = 主仓 / superproject） | **否**（`.gitignore` 已登记 `.rddf/state/handoff/`） | **主 build 会话**（自动 free 收尾期 / 手动 `/handoff-save`；`/handoff-resume` 回填、`--discard` 撤销；后端 / 子代理不产生） | 否（自动：free 收尾期 / idle / `handoff_dispatch`；手动：`/handoff-save` / `--discard` / `/handoff-resume`） | 否（交接只给主会话 build） | 低—中 | ⚠ **登记（未闭合）**：按 `ADR-host-control-state-evidence-isolation` 判 **W 级**（落在证据窗内 ⇒ 与 W3 同类）；登记风险 ≠ 闭合；手动入口 `handoff_save` / `handoff_resume` 在 build permission 为 **`ask`** |
| **W8** | `plugins/model-fallback.ts` → `lib/handoff.ts` | 交接**墓碑**（旧会话写面关闭真源） | `<stateRoot>/.rddf/state/handoff-tombstone/<旧 sid>.json` | 同 W7 | **否**（`.gitignore` 已登记 `.rddf/state/handoff-tombstone/`） | 主 build 会话（交接成立时写：自动收尾交接 / 手动 `/handoff-resume` 接管） | 否 | 否 | 低—中 | ⚠ **登记（未闭合）**：按 `ADR-host-control-state-evidence-isolation` 判 **W 级**（与 W3 同类）；登记风险 ≠ 闭合 |
| **W9** | `plugins/model-fallback.ts` → `lib/handoff.ts` | **free 收尾态**标记（治理面冻结读点） | `<stateRoot>/.rddf/state/free-phase/<旧 sid>.json` | 同 W7 | **否**（`.gitignore` 已登记 `.rddf/state/free-phase/`） | 主 build 会话（进入 free 收尾档且预检全过；手动 pending 让位时释放） | 否 | 否 | 低—中 | ⚠ **登记（未闭合）**：按 `ADR-host-control-state-evidence-isolation` 判 **W 级**（与 W3 同类）；登记风险 ≠ 闭合 |
| **W10** | `plugins/model-fallback.ts` → `lib/handoff.ts` | **交接幂等 marker**（盘级锁 + attempts / 频率窗口） | `<stateRoot>/.rddf/state/handoff-marker/<旧 sid>.json` | 同 W7 | **否**（`.gitignore` 已登记 `.rddf/state/handoff-marker/`） | 主 build 会话（交接尝试） | 否 | 否 | 低—中 | ⚠ **登记（未闭合）**：按 `ADR-host-control-state-evidence-isolation` 判 **W 级**（与 W3 同类）；登记风险 ≠ 闭合 |
| **W11** | `plugins/model-fallback.ts` | 全局 **free 队列顺序**（降级轮转状态，持久化；锁目录 `${queuePath}.lock` + 原子写临时文件 `${queuePath}.tmp-<pid>-<ts>`） | `~/.local/share/opencode/model-fallback-free-queue.json`（**常量**；`MODEL_FALLBACK_QUEUE` 可覆盖，测试隔离用） | 默认**否**；覆盖指进 `workRoot` 时**是** | 默认**否**；覆盖指进 `workRoot` 时**是** | 任意会话（硬不可用且失败模型在队列中；启动时规范化回写） | 是 | 是 | 低（默认仓外）；中（覆盖进 `workRoot`） | ⚠ **登记（未闭合）**：与 W5 同类默认落仓外；`MODEL_FALLBACK_QUEUE` 覆盖为测试隔离缝，未加 W4/W6 式「落在 workRoot 内则忽略」守卫 ⇒ 仅登记风险，不宣称已闭合 |
| **W12** | `plugins/delegate.ts` → `lib/delegate-async.ts`（build adapter 编排层，D12 前置2） | `task_handle ↔ (session_id, dispatch_id, generation…)` 持久记录（每 handle 一文件 v1 JSON：含 session_id / dispatch_id / generation / phase / terminal / terminalAt / workRoot / stateRoot / frontSessionId）+ 锁目录 `.rddf/state/task-handles.lock` + 原子写 `.tmp-*` + **删除面**（明确 claim 拒绝时清理 `unlink`、TTL/CAP prune `unlink`） | `<stateRoot>/.rddf/state/task-handles/<handle>.json`、`<stateRoot>/.rddf/state/task-handles.lock/` | **`stateRoot = workRoot` 时：是**；**linked worktree / submodule 下：否（相对该后端 workRoot）** —— ⚠ **反向证据面**：linked worktree 写入共享主仓 `stateRoot` ⇒ 可能落在**主仓后端的证据窗**内 | **默认新路径（未跟踪）下：否**（`.gitignore:68-70` 显式登记 `.rddf/state/task-handles/`；锁目录由既有 `.rddf/**/*.lock` 覆盖；崩溃残留 `.tmp-*` 同目录被 ignore）—— ⚠ 但按 D5：`.gitignore` **不覆盖已跟踪文件** ⇒ 若该路径被强制跟踪，后续更新/删除（prune/清理）同样是 Git 可见变更 ⇒ 仍为 **③ 类残余**（不宣称闭合） | **front 主路径（经 build adapter API；Phase B 工具接线后）**；旧工具 schema 未切换 | **否**（异步面，无同步快照） | **是**（submit 持久化完整性绑定 / status 观测 tombstone 落 latch / control 状态变更 / 拒绝清理与 TTL·CAP prune 删除；异步活跃期） | **W 级（与 W3 / W7–W10 同类）** ⇒ ③ 类开放残余（`.gitignore` 缓解；无闭合宣称；linked worktree 下相对该后端 workRoot 不可见但可能进主仓后端证据窗） | ⚠ **登记（未闭合）**：`openspec/changes/task-handle-mapping-persistence/`（实现 `26df158`；**已归档**：`openspec/changes/archive/2026-12-29-task-handle-mapping-persistence/`，验收报告 `.rddf/reviews/task-handle-mapping-persistence-verify.md`）；证据隔离评估 `.rddf/reviews/task-handle-persistence-evidence-isolation.md`（arch oracle 3 轮：REJECT→REJECT→APPROVE）；治理面审稿 `.rddf/reviews/build-side-orchestration-p1-p2-governance-review.md`（oracle BLOCK→PASS-WITH-NOTES；critic APPROVE_WITH_CONDITIONS 0 BLOCKER）；③ 类残余**用户 2026-12-24 指示落 `.rddf` ⇒ 视为接受**；幂等记录仍仅内存（重启不去重，另案/readiness 依赖） |

### 2.1 边界外（按「调用链不可达」排除，不是「人工触发」）

`scripts/**`（`commit-gate-doctor.ts` / `commit-gate-baseline-doctor.ts` / `role-switch.sh` 等）**未**被任何 `plugins/`
自动调用 ⇒ 不属「宿主遥测」⇒ 不在本表。⚠ 若本主题将来扩到「全 host 控制面」，
`scripts/plan-topic-check.ts` 是**明确候选**（写 graph 锁与 owner、原子写 `graph.json`；其 `claim`/`close`
设计上在 spawn 前 / join 后，但 `add`/`cancel`/`reap` 可能与其它后台节点的活跃期重叠）。

## 3. 结论（当前态）

| 结论 | 内容 |
|---|---|
| **已消除** | W1（唯一真实发生过污染的实例）⇒ 门禁留痕不再进入交付证据面（真实链路复验 9/9 ＋ **V26 相关用例 19 例** = 夹具级 14 例 ＋ delegate 级 5 例；另有 baseline 6 例属 V20–V25 回归面、不计入） |
| **默认不可见** | W5（常量落点，仓外） |
| **默认不可见但可被配置/环境变量指进可见集合** | W4（配置 `config.log`）、W6（env）、W11（`MODEL_FALLBACK_QUEUE` env）⇒ **W4/W6 已加机判守卫（2026-12-12，`8341a7c`）**：落在仓内 ⇒ 改写 / 忽略到**仓外**落点；**W11 未加守卫**（仅登记，见待办 #6） |
| **落在 `stateRoot`（`stateRoot = workRoot` 时即仓内）、且当前不在后端证据窗内** | W2（后端不触发门控；口径需限定）⇒ ⚠ linked worktree / submodule 下 `stateRoot ≠ workRoot` ⇒ 这些文件**不在该后端的 `workRoot` 内**，不进其 `git status` |
| **落在 `stateRoot`、且窗口内写入是现实** | **W3**（同步主链靠时序、busy 分支不算 A、同步拒绝在快照前、**异步活跃期已在写**）⇒ 最需要被「实现另案」消费的一行。⚠ W3 为旧工具生产路径；W12 为 adapter API 路径（Phase B 工具接线前非旧工具生产路径）。⚠ 同样受布局约束：`stateRoot ≠ workRoot` 时这些文件不在该后端 `workRoot` 内 ⇒ 不污染该后端的证据面。**W12**（`task_handle` 映射持久化：`.rddf/state/task-handles/` + 锁目录 + `.tmp-*` + 清理/prune 删除；`.gitignore` 缓解，W 级 / ③ 类残余，用户已接受落 `.rddf`）⇒ 与 W3 同类，未宣称闭合；⚠ 该面在 **adapter API 路径已可实现**，**Phase B 工具接线前并非旧工具生产路径**（`plugins/delegate.ts` 当前仍只注册旧工具）；linked worktree 下相对该后端 workRoot 不可见但可能进主仓后端证据窗 |

**W2 / W3 的决策归属（2026-12-13）**：已由 `docs/adr/ADR-host-control-state-evidence-isolation.md`
（**Accepted**，2026-12-13；oracle 3 轮 + critic 1 轮 ⇒ **0 BLOCKER**）定下**落点口径**（实例戳 ⇒
`<common-dir(stateRoot)>/info/rddf-instance-stamps/`，目标 = **Git 不可见**；持久状态**留在 `stateRoot`**）。
⇒ 本表的 W2 / W3 **状态仍标「开放」**：该 ADR 的实现已**部分落地**（2026-12-31：实例戳落点/phase/host 编码/读旧+新合并/exit 清理接线 + `writeRoleSession`/`writePairs` cleanupOnError；证据见 `.rddf/reviews/host-control-state-evidence-isolation-evidence.md`），
但 ADR 自己列明的 **8 项 ③ 类开放残余**（含 `role.json` 反向布局 / `.tmp-*` / 旧版读写 / 旧戳删除 /
`beforeSet` 漏报 / 非标准 Git 布局 / 扩展期旧位置 / pair·ledger·role-claims 窗口内写入）**仍开放**，且 V1–V6/AC 全量证据未闭 ⇒ **不得**把 W2 / W3 标成「已闭合」。

## 4. 待办（不静默留；**实现另案只消费本表结论、不重复盘点**）

| # | 待办 | 归属 | 验收入口（建议） |
|---|---|---|---|
| 1 | **W3 的机判守卫** —— ✅ **决策已定**（2026-12-13，`ADR-host-control-state-evidence-isolation` **Accepted**）：落点口径 = 实例戳迁 `<common-dir(stateRoot)>/info/rddf-instance-stamps/`（Git 不可见）+ 持久状态留 `stateRoot`；⇒ **实现另案**按该 ADR 的 D1–D7 + V1–V6 落地（含**退出删除的接线义务**与**两阶段滚动协议**） | builder（实现另案） | ADR 的 V1–V6（阶段 × 布局期望矩阵 / 防 `beforeSet` 空判 / 判别力与不退化 / `role.json` 传播口径 / `.tmp-*` 残余 / `beforeSet` 漏报登记） |
| 2 | ~~**W4 的机判守卫**~~ | builder | ✅ **已闭合**（`8341a7c`）：`resolveLogPath` + `isPathInside`；形态覆盖绝对 / 相对 / symlink 双向 / 兄弟目录前缀 / 无基准 / 未配置 |
| 3 | ~~**W6 的约束成文**~~ | builder | ✅ **已闭合**（`8341a7c`）：覆盖目录落在该仓 `workRoot` 内 ⇒ 忽略覆盖、写默认仓外；仓外 ⇒ 照用（测试隔离缝仍有效）。⚠ 落地形态是「忽略覆盖」而非「拒」（观测是旁路证据，不得影响调用方） |
| 4 | **W2 的口径限定 + `role-claims.json` 守卫** —— `role-claims.json` **已补进本表**（口径补登记完成）；落点决策**已定**（同待办 1 的 ADR）⇒ 守卫随该实现另案落地；⚠ 「主会话在**别的**后端证据窗内写同一 `workRoot`」属该 ADR 的 **③ 类开放残余**（须逐项显式接受） | builder（实现另案） | 该 ADR 的 D5 矩阵第 6 行 + V4 的反向布局用例 |
| 5 | 本表**随机制变更同步**（新增宿主写入点 ⇒ 同批登记） | architect | 触发条件 = `plugins/` 新增写盘点，或已有写入点的落点 / 可覆盖性变化 |
| 6 | **W11 的机判守卫** —— `MODEL_FALLBACK_QUEUE` 覆盖落在该仓 `workRoot` 内 ⇒ 忽略覆盖 / 改用默认仓外落点（与 W4/W6 同款）；目前仅登记风险（2026-12-22 全局 free 队列批） | builder | 与 `8341a7c` 的 W4/W6 守卫同款机判（覆盖落 workRoot 内 ⇒ 忽略 / 改写仓外）；判别力负例（临时去掉守卫 ⇒ 该例变红） |

## 5. 第 1 轮 oracle（REJECT）的 8 条意见 → 逐条处置

| # | oracle 的意见 | 处置 |
|---|---|---|
| 1 | **W3「控制面写入都在快照外」不成立**，且漏了已接线的写入面：busy 分支的 `appendLedger` 在 `statusBefore` 之后；**异步面**多处后端活跃期写入（`updateSlotState` / `setPairFields` / `sessions` 回填 / `suspend`·`cancel` 的 `ensureInstanceStamp`）⇒ 是**现成的窗口内写入**，不是假设风险 | ✅ **属实**（已独立核实 `lib/delegate-async.ts` 的调用点）⇒ W3 **拆成三组时序**；「未来时序变化风险」改写为「**现有异步及并发控制面写入已开放**」 |
| 2 | **W2 漏写租约文件**（`role-claims.json`），且「后端不触发」不能推出「任何后端窗口内都不写」 | ✅ W2 补 `role-claims.json` + 锁文件；口径限定为「**由该后端自己的 role-gate 钩子触发**」，并显式登记「主会话在别的后端证据窗内写同一 `workRoot`」这一未排除口径 |
| 3 | **`beforeSet` 是路径集不是内容快照** ⇒ 被吸收的路径会连带吞掉后端对该路径的真实修改（漏报） | ✅ §1 新增「`beforeSet` 的语义」专段，三种情形写清，并注明「被吸收**不是**内容没变的证明」 |
| 4 | **W1 的「在仓内？否」混淆了物理位置与 Git 可见**；「每次 commit 尝试」过宽 | ✅ W1 拆成「物理在 `workRoot` 内？= 是（标准布局）」与「**Git 可见？= 否**」两列；「落账取决于分支」写进备注 |
| 5 | **W6 的「仅测试」只是当前仓的事实**，运行时无「仅测试」机制 | ✅ 改为「当前仓内 setter 仅测试；**生产 env 无守卫**」⇒ 列入待办 3 |
| 6 | **W4 不能因为「登记」就当处置完成** | ✅ 状态写「**开放风险 · 未闭合**」，并写明「当前无路径校验、无守卫」 |
| 7 | **窗口列混用三种语义**（同步快照时序 / 异步活跃期 / 触发会话） | ✅ 拆成三列：**触发会话** / **同步证据窗内的位置** / **异步后端活跃期可写？** |
| 8 | **scripts 的排除理由应是「调用链不可达」而非「人工」**；若扩到全 host 控制面，`plan-topic-check.ts` 是候选 | ✅ §2.1 改为「按**调用链不可达**排除」；并把 `plan-topic-check.ts` 列为「扩面时的明确候选」 |

### 5.1 第 2 轮（oracle 复审）：**REJECT** —— 原 8 条已闭合，但重写引入 2 处新缺陷

| # | oracle 的意见 | 处置 |
|---|---|---|
| 1 | **W2/W3 把 `stateRoot` 落点无条件写成「物理在 `workRoot` 内、Git 可见」** —— 与本文自己的口径冲突：linked worktree / submodule 下 `stateRoot ≠ workRoot`（`canonicalRoot`：submodule → superproject；linked worktree → common-dir 主仓）⇒ 控制面文件通常**不在该后端的 `workRoot` 内**，更不进其 `git status` | ✅ **两列改为按布局分支**：「`stateRoot = workRoot` 时：是；linked worktree / submodule 下：否（落在 stateRoot = 主仓 / superproject）」；「Git 可见？」同理（否则：否）；§3 结论表同步限定为「落在 `stateRoot`（`stateRoot = workRoot` 时即仓内）」 |
| 2 | **W3 第③组没给出同步拒绝事件相对快照的位置** —— 两处 `appendPriorityBlocked` 均早于 `statusBefore`，随后抛错 ⇒ 根本不会形成该调用的 `statusAfter` ⇒ 放在「同步证据窗内的位置」列里无法判断是窗前还是窗内 | ✅ 补准：「两处 `appendPriorityBlocked` 均在 `statusBefore` **之前**，随后**抛错** ⇒ 不进本轮 A」 |

### 5.2 第 3 轮（oracle 终审，只验这两处）：**APPROVE**

- 两个缺陷**均标记 closed**；未发现仍把「物理位置 / Git 可见」混写、或把「同步证据窗 / 异步活跃期」混用的表述；
  两处修订**未引入新的阻断缺陷**。
- ⚠ **本次 APPROVE 只覆盖这两处修订** ⇒ **不代表** W2/W3 已登记的**开放风险**或**另案守卫**已实施完成（见 §4）。

**自检**：`docs/architecture/README.md` 的 Doc Map 已加本行（表行数 + 1 = 目录内 `*.md` 数 ✓）；ADR SU 段的
inventory 落点指针已补（**未改任何决策内容**）。

## 6. 与其它记录的关系

- 决策与理由：`docs/adr/ADR-commit-verification-gate.md` 的 **SU 2026-12-11** 段（落点决策 + 选项对比 + 代价）。
- 该 SU 的审稿记录：`.rddf/reviews/adr-commit-gate-ledger-location-review.md`（oracle 3 轮 + critic 1 轮）。
- D1 的取证与复验：`.rddf/reviews/delegate-committed-change-evidence-ac1-verify.md`（发现）
  与 `.rddf/reviews/commit-gate-ledger-location-verify.md`（修复后的真实链路复验 + 夹具 + delegate 级用例）。
