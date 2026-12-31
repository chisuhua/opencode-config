# ADR-host-control-state-evidence-isolation：宿主控制面状态的证据隔离

## 元数据

| 项 | 值 |
|---|---|
| Status | **Accepted**（2026-12-13，**用户批准落盘**；oracle 3 轮 ⇒ REJECT/REJECT/REJECT → 逐条已修；critic 1 轮 ⇒ `APPROVE_WITH_CONDITIONS` / **0 BLOCKER** ⇒ 12 条 SHOULD_FIX + 6 条 NIT **全部已修** ⇒ 逐轮处置见审稿报告） |
| Date | 2026-12-12（落盘批准 2026-12-13） |
| Author | architect（主会话） |
| Parent | **修订** `ADR-front-stop-ownership` D2 的**实例戳写 / 读 / 清理路径**条款（**判活、去重、严格模式判据不变**）；**不改** `ADR-canonical-root-normalization` 的 D2（`stateRoot` / `workRoot` 拆分不变）；承 `ADR-commit-verification-gate` SU 2026-12-11 的「宿主遥测不得进入该后端 `workRoot` 的 Git 可见集合」约束 |
| 关联 change | **已立项（2026-12-31）** ⇒ `openspec/changes/host-control-state-evidence-isolation/`（**沿用同名** ✓）；⚠ 落地批为**部分落地 / 风险收敛**（W2 / W3 仍「开放」）⇒ 证据记录 `.rddf/reviews/host-control-state-evidence-isolation-evidence.md`（AC1–AC11 分层矩阵 + 8 项残余的用户逐项决定 + runbook） |
| AC 映射 | **已立项**（V1 → change 的 **AC1**；V2 → **AC2**；V3 → **AC3**；V4 → **AC4**；V5 → **AC5**；V6 → **AC6**；另 AC7–AC11 = 关键属性 / 健康状态 / 残余逐项处置 / 同批义务 / 分层证据）；⚠ change 侧的 AC1–AC11 与本篇 V1–V6 的对应关系见 `openspec/changes/host-control-state-evidence-isolation/proposal.md` |
| 审稿报告 | `.rddf/reviews/adr-host-control-state-evidence-isolation-review.md`（**命名按本仓惯例** `adr-<name>-review.md`） |
| 修订 | **2026-12-31**：实现落地批（**部分落地 / 风险收敛**，不宣称闭合）—— ① 关联 change 已立项并回填本行；② 「落地与同步」第 ② 条的**清单归属已定** = **并入组清单 `delegate-slot-kernel`**（用户决策）⇒ registry 条目同批由 `exempt(not-implemented)` 转 `proving`（实现落地 ⇒ `not-implemented` 前提失效）；③ 8 项 ③ 类残余**用户已逐项有条件接受**（责任人 `chisuhua`；#4 / #6 退场门禁 = 切 `cutover` 前且同一 `stateRoot` / tripwire 域内全主机升级前旧版清零）⇒ 记录见 `.rddf/reviews/host-control-state-evidence-isolation-evidence.md` §2 / §5（runbook）。⚠ **决策内容未变**（D1–D7 与「仍未闭合」章原样保留）。 **2026-12-13**：用户批准落盘（Status Draft → **Accepted**）；oracle 3 轮 + critic 1 轮的意见与逐条处置见`.rddf/reviews/adr-host-control-state-evidence-isolation-review.md`（**不进正文**）。⚠ 本篇的 **8 项 ③ 类开放残余**须由用户**逐项显式接受**（见「仍未闭合」章）—— 批准本篇**不等于**默认豁免 |

## 背景与问题

`delegate` 的交付证据 = **工作树差集 ∪ 提交观测** ⇒ 凡是宿主自己在**证据窗内**写进该后端 `workRoot` 的
**Git 可见集合**的文件，都会被算成「后端的产出」⇒ **假越界** + `artifacts` 抬高（可能把真零交付的
`no_work_evidence` 洗成 `false`）。第一实例 = commit-gate 留痕（`ADR-commit-verification-gate` SU 2026-12-11，
已闭合）。

本篇处理**第二类**：delegate 自己的**控制面状态**（`<stateRoot>/.rddf/state/`：角色身份 / 租约 / 登记 /
记账 / **实例戳** / 原子写临时文件）。盘点见 `docs/architecture/host-write-inventory.md`（W2 / W3）。

**实测事实**（2026-12-12，本仓）：

| 事实 | 证据 |
|---|---|
| **实例戳是正常可达的污染源** | `ensureInstanceStamp` 在 `<stateRoot>/.rddf/state/` 直接**创建** `.instance-<pid>-<ts>.json`（`lib/delegate-core.ts:2048-2083`）；`suspend` / `cancel` 在**后端活跃期**调用它（`lib/delegate-async.ts:1881-1884`、`:2337-2340`）；**版本化 `.gitignore` 未覆盖该路径** ⇒ git 可见 ⇒ 进 `after \ before` ⇒ 抬高 A |
| **实例戳不是唯一的污染源** | 异步 `claimSlot` → `writeRoleSession` 写 `<stateRoot>/.rddf/state/role.json`（`lib/delegate-async.ts:701-709` → `lib/delegate-core.ts:1804-1820`）；**反向布局场景**：主仓 knowledge 后端同步委托时其登记**不写** `role.json`（`lib/delegate-core.ts:1951-1953`），而 **linked worktree** engineering 后端 dispatch 的 `stateRoot` **是主仓** ⇒ 后者可在**主仓后端的证据窗内**创建 / 修改主仓的 `role.json` |
| `pair.json` 在异步面仍写 | 消费确认 / 字段回填 / `sessions` 回填（`lib/delegate-async.ts:1533-1562`、`:1631-1652`）⇒ 窗口内写（该路径本仓已 ignore） |
| **`role.json` 的 ignore 不传播** | 本仓靠 **`.git/info/exclude:7`**（**本地**文件，不随 clone 传播）⇒ 新 clone 的仓里它 **git 可见**；版本化 `.gitignore` 不含它 |
| `.tmp-*` 残留 | `writeJsonAtomic` 默认**失败不清理**（`lib/delegate-core.ts:1772-1787`），且 `writeRoleSession` 实际未传 `cleanupOnError: true`（`:1820`）⇒ 残留**可见**（`role-lease.ts` 的路径**已**传 `cleanupOnError: true`） |
| 已被 ignore | `pair.json` / `role-claims.json` / `ledger.jsonl` / `verifier/` / `plan-sessions/` / `*.lock` |
| **同步主链的时序是安全的** | `registerSession` 在 `statusBefore` **之前**、收尾登记在 `statusAfter` **之后** ⇒ 本轮不进 A；busy 分支的 `appendLedger` 在快照后但**直接返回**（不算 A）；同步拒绝的两处 `appendPriorityBlocked` 在快照前且抛错 |
| **停机保护依赖跨 host 的戳** | `ADR-front-stop-ownership` 的 tripwire 明确考虑**跨 host** 的实例戳（`:99-107`）⇒ 落点若迁到**主机本地** XDG，共享仓的跨主机实例会互不可见 ⇒ **停机保护正确性回归** |

⚠ **一个必须记住的副作用**：`beforeSet` 是**路径集**（`git status --porcelain -z -uall` ⇒ 只含**已变更 / 未跟踪**
路径），**不是内容快照** ⇒ 已脏路径被吸收时，会**连带吞掉后端对该路径的真实修改**（**真实交付漏报**）。

## 决策

### D1 · 实例戳的落点：以「**Git 不可见**」为目标；解析基准 = `stateRoot`

- 落点 = **`<common-dir(stateRoot)>/info/rddf-instance-stamps/`**（**独立子目录** ⇒ 与 W1 的
  `info/commit-gate-notices.jsonl` 不冲突；后者是**单份追加账本**，实例戳是**多份、可变、临时文件**）。
- ⚠ **解析口径必须钉死**（critic 第 1 轮指出，否则**检测域会被拆开**）：
  - **单一真源** = `lib/delegate-core.ts::absoluteGitCommonDir(stateRoot)`（**禁止**在别处重写第二份；
    与 SU 2026-12-11 对 W1 的同款纪律）；
  - **`rev-parse` 的 cwd = `stateRoot`**（**不是** `workRoot`）⇒ 否则 submodule 场景会解析到
    `<super>/.git/modules/<sub>` ⇒ 戳落进 submodule 的私有 git dir ⇒ **tripwire 检测域被拆开**
    （正是 D1 要防的形态）；
  - **旧 Git 回退**口径与 canonical-root D1 一致（`--path-format=absolute` 优先，git < 2.31 回退
    「裸 `--git-common-dir` + 以**调用 cwd** 为基准 resolve」）；
  - **非 git 目录**（canonical-root D1 的非 git 分支：`stateRoot = workRoot = 目录本身`、`vcs = false`）
    ⇒ **无 common dir 可解析** ⇒ 落点回**旧路径** `<stateRoot>/.rddf/state/`（此时**没有** Git 可见集合
    ⇒ 无污染可言；且与 canonical-root 的非 git **零行为变化**一致）。
  - ⚠ **一手证据（2026-12-13 实测，submodule 夹具）**：
    `rev-parse --path-format=absolute --git-common-dir` 在 **cwd = submodule 工作树**时返回
    `<super>/.git/modules/vendor/sub` ⇒ 其 dirname = `.git/modules/vendor`（**submodule 的私有 git dir**），
    **≠** canonical-root 的 `stateRoot`（= superproject 工作树 `<super>`）；而 **cwd = superproject** 时返回
    `<super>/.git` ⇒ dirname = `<super>` ✓ ⇒ **以 `stateRoot` 为解析基准**才能让同一 superproject 的
    所有 submodule **共用一个检测域**（canonical-root D1 的 superproject 优先规则）。
- ⚠ **目标口径是「Git 不可见」，不是「物理仓外」**：`info/` 在标准布局下**物理就在** `<workRoot>/.git` 里，
  只是被 git **特殊排除**。
- ⚠ **解析基准 = `stateRoot`**（不是 `workRoot`）⇒ 保持现有 tripwire 的**检测域**；submodule 下
  `stateRoot = superproject`、`workRoot = submodule` ⇒ 若改按 `workRoot` 解析，会把原本同一 `stateRoot`
  的 tripwire **拆成不同检测域**。⇒ 由此**同时**必须验证：该落点对该后端 `workRoot` **以及**共享该
  `stateRoot` 的**反向证据面**（linked worktree ⇒ 主仓）都不可见。
- ⚠ **不得照搬 W1 的「不可见就静默不写」**：少戳会**削弱停机保护** ⇒ 需要**可见的健康状态**而非静默。

**非标准布局的 fallback（二选一，本篇取①为默认、②为可选）**：

| 选项 | 落点 | 性质 | 代价 |
|---|---|---|---|
| **① 最低回归（默认）** | 非标准可见布局（`--separate-git-dir=<仓内路径>` / `GIT_DIR` 指仓内）⇒ **继续写旧 `stateRoot` 路径** | **安全语义不变**（戳照写、判活照旧） | 该布局的证据污染**登记为开放残余**；并返回**可见的 `instance_stamp_degraded` 健康状态** ⇒ 运维可察。⚠ **不得**宣称该布局已闭合。**消费面（critic 要求钉死）**：通道 = **落点函数的返回值字段** `instance_stamp_degraded: boolean`（写入方在降级时置真）+ **一行诊断日志**（含降级原因）；⚠ **不进 front 文案**（它不是交付证据面的一部分）⇒ 可观测性由**调用方 / doctor**消费 |
| **② 必须 Git 不可见（可选，需显式配置）** | **显式配置的共享外部根** `<shared-root>/<stable-repo-id>/`（**所有主机必须指向同一共享存储**） | 同时满足「Git 不可见」+「跨主机可见」 | 需要**共享存储配置**；⚠ **稳定仓 ID 不能仅由本机绝对路径哈希产生**（各主机路径不同 ⇒ 桶不同 ⇒ 跨主机互不可见）；**无配置时不得假装有通用安全落点** |

⚠ **主机本地 XDG 只在另加「实例可见性未知 ⇒ 保守停机」语义时才可考虑**；裸用 XDG 会让跨主机实例互不可见
（⇒ 停机保护正确性问题，**不是**可用性问题）。

### D2 · 滚动升级：**两阶段协议**（不是单向兼容）

单「新写旧读」**不足**：旧进程**只读旧位置** ⇒ 看不到新进程的新戳 ⇒ 旧进程执行 `suspend/cancel` 时可能把
实际的多实例**误判为单实例** ⇒ 未进入严格模式（现行调用点正是**先写戳再判活**）。

| 阶段 | 写入 | 读取 | 进入条件 / 退场条件 |
|---|---|---|---|
| **① 扩展期** | **仍写旧**位置（可见） | **旧 + 新**都读 | 所有**受支持版本**都先具备「旧新都读、仍写旧」⇒ **过渡残余**（旧位置仍产生 Git 可见写）**须登记**，并带**明确退场条件** |
| **② 切换期** | **只写新**位置 | **旧 + 新**都读 | **车队底版本确认后**（所有在用版本都已具备扩展期能力）才切换 |
| **③ 升级前旧版退场前** | — | — | 不得让**升级前旧版独自**承担 `suspend/cancel`；否则必须**明确接受**「旧进程看不到新进程」的过渡残余 |

⚠ **三类「进程」必须分清**（oracle 第 2 轮纠正）：
- **升级前旧版**（尚未具备双读能力）：**只扫旧目录** ⇒ 看不到切换期实例写在**新位置**的戳 ⇒
  「旧版读到新戳」**不可能成立**（本篇明确**不双写**）⇒ 只能登记为**过渡残余** + 准入限制（不得独自执行
  `suspend/cancel`）。
- **扩展期实例**（已具备「旧新都读、仍写旧」）：**能**读到新位置的戳（若新位置的戳由**切换期实例**写入）。
- **切换期实例**（只写新、旧新都读）：**能**读到扩展期实例写在旧位置的戳。

- ⚠ **不建议双写**：会把正要消除的 Git 可见写**重新引入**。
- **阶段选择面（critic 第 1 轮要求钉死，否则两格判据不可构造）**：实例**如何知道自己处在哪一阶段** ——
  取 **显式配置**（如 `<stateRoot>/.rddf/state/instance-stamp-phase` 的一行：`extension` / `cutover`），
  **默认 `extension`**（保守：仍写旧位置）；**不依赖版本属性**（版本自省不可靠 ⇒ 混版环境会误判）。
  ⇒ **测试中可显式构造**两阶段（写该配置文件即可），⇒ V1 的「扩展期 / 切换期」两格与 V3④ **可判**。
- **阶段回退口径**：切换期（②）现场出问题 ⇒ **退回阶段①**（写回旧位置 ⇒ 旧读者仍可见 ⇒ **可逆**）
  ⇒ 回退只改那行配置 ⇒ 无迁移、无数据搬迁。
- **去重口径**：读取时**合并两位置**后按 **`(host, pid)`** 去重（**不按文件名、也不仅按 pid**）；
  同一键的多个戳**仍算一个实例**；**判活规则不变**。
- **反向用例（必须）**：**扩展期实例**（读旧 + 读新）+ **切换期实例**（写新）⇒ **扩展期实例仍触发严格模式**。
  ⚠ **不是**「升级前旧版」：它只扫旧目录、本篇**不双写** ⇒ 看不到新位置戳（属过渡残余 + 准入限制，见上表 ③）。

### D3 · 持久状态留在 `stateRoot`：**保留的是「仓内可查性」，不是「Git 不可见」**

`role.json` / `pair.json` / `ledger.jsonl` / 租约文件**继续留在 `<stateRoot>/.rddf/state/`** ——
用户能在仓里查看、diff、备份自己的角色与租约状态。⇒ **不承诺**它们 Git 不可见；
版本化 `.gitignore` 只是**缓解**，**不是**闭合证明（见 D5）。

### D4 · `.tmp-*` 残留：登记为残余（可选缩小）

`writeJsonAtomic` 失败不清理 ⇒ 残留可见。⇒ 登记为**开放残余**；可选：让 `writeRoleSession` / `writePairs`
显式清理临时文件以**继续缩小**残余面（**不作为本篇的验收项**）。

### D5 · 结论口径：**完整矩阵**，逐行归类

⚠ **口径边界（critic 第 1 轮纠正）**：SU 2026-12-11 的约束**原文**限定于
「后端工具钩子**同步**产生的、**非交付目的**的**宿主私有遥测**」⇒ **控制面状态本就不在它的绑定范围内**。
⇒ 本篇**主动把同一纪律扩展到控制面状态**（扩展声明），并在此之上按 D5 逐行归类；
**③ 类 = 对该扩展口径的显式接受项**（不是「豁免」）。

已扩展后，SU 约束**适用于已登记的宿主自有文件，没有「登记后豁免」**：
登记只证明「知道它是宿主文件」，**不能**证明某个 Git 变更由宿主产生；`.gitignore` **不覆盖已跟踪文件**；
本地 `.git/info/exclude` **不传播**；消费侧名单**会吞掉**后端对同一路径的真实写入
⇒ 三者都只能做**辅助缓解**或**显式残余**，**不能**当闭合证明。

⇒ **合法结论只有三种**：**① 写方落点由构造保证不可见** / **② 时序证明不进入窗口** / **③ 用户明确接受开放残余**。
⇒ **归类粒度**：按该写入面的**调用路径**的可判定性归类（同一文件可能同时存在 ② 路径（同步主链，背景节已判
时序安全）与 ③ 路径（异步活跃期））⇒ **「逐项接受」的对象 = 开放写入路径，不是整文件**。
逐行归类（**用户批准时须逐项接受，不从「批准 ADR」推断空白豁免**）：

| 写入面 | 归类 | 说明 |
|---|---|---|
| 实例戳（新位置） | **①** | 写方构造保证 Git 不可见（D1） |
| 实例戳（扩展期旧位置） | **③** | 过渡残余，带退场条件（D2①） |
| 实例戳（非标准布局 fallback） | **③** | 该布局的污染未消除 + `instance_stamp_degraded` 可察（D1①） |
| `role.json` | **③** | 反向布局场景（linked worktree engineering ⇒ 主仓 `role.json` ⇒ 主仓后端的假 A） |
| `pair.json` / `ledger.jsonl` / `role-claims.json` | **③** | ⚠ **ignore 既不是 ①（构造保证）也不是 ②（时序证明）**：`.gitignore` 不覆盖**已跟踪**文件，且本地 exclude 不传播 ⇒ 只能作**缓解**说明。**只有能逐路径给出 `statusBefore/statusAfter` 时序证据**的调用路径才可另列 ②（如同步主链的首次登记在快照前）；W2 的「主会话在别的后端证据窗内写租约 / 台账」**开放场景**同样登记为 ③ |
| `.tmp-*` 残留 | **③** | 仅在原子写失败时出现（D4） |
| 旧版本进程写旧位置 | **③** | 混合版本期的残余（D2③） |
| 旧戳的**删除** | **③** | ⚠ 删除旧位置的**已跟踪**戳**同样是 Git 可见变更** ⇒ 不能简单「双删」（见 D7） |
| `beforeSet` 路径级吸收 | **③** | 真实交付**漏报**（前置脏、窗口内被后端真实修改 ⇒ A/U 同时吞掉） |

### D6 · 不改 `ADR-canonical-root-normalization` 的**两根拆分语义**；新增的**派生绑定**须登记

canonical-root D2 是「哪个根给哪个用途」的**唯一真源**。⇒ 本篇：

- **不改**其 **D1 判别式**（`stateRoot` / `workRoot` 的取值）与 **D2 三行绑定**（逐字不变）；
- **但新增一类用途**：戳落点 = `common-dir(stateRoot)`（既非 `stateRoot` 也非 `workRoot`）
  ⇒ 为避免两篇各自可写、漂移 ⇒ **canonical-root D2 表加一行指针**（指向本篇的 D1 解析口径），
  本篇则**只引用** canonical-root 的根定义，**不复制**取值公式。

⇒ canonical-root ADR **不是不动**：**加一行指针**（事实性登记，不改其决策）。

### D7 · 清理规则（**写 / 读 / 删**三条路径一起定）

- **写**：只写新位置（切换期后）；**读**：旧 + 新都读，按 `(host, pid)` 去重；**删**：与写同一套落点解析。
- **退出删除**（进程退出时清自己的戳）：只删**自己 `(host, pid)`** 的戳 ⇒ **不得**「双删」旧位置
  （**已跟踪**的旧戳删除是 **Git 可见变更** ⇒ 取保守侧：不双删；未跟踪戳删除后 `git status` 无痕）。
  ⚠ **含接线义务**：现行 `removeInstanceStamp`（`lib/delegate-core.ts`）**全仓无调用点** ⇒ 进程退出时戳
  **并不被删除** ⇒ 本篇的实现批**必须补上退出接线**（否则这条规则空转）。
- **文件名是否编码 host**（决策层钉住，免实现期二次决策）：文件名**编码 `host`**（如
  `.instance-<host>-<pid>-<ts>.json`）⇒ 删除与去重都只需读文件名 ⇒ 不必逐文件读内容；现状文件名**只含 pid**
  ⇒ 实现批须一并改（或至少在实现批明确记录取舍）。
- **旧位置的存量戳**：**不自动迁移、不自动删除**（删除同样是可见变更）⇒ 登记为**人工清理**事项，
  并写明「清理动作本身会产生可见变更」。

## 选项对比表

| 方案 | 结论 | 收益 | 必须登记的代价 |
|---|---|---|---|
| **A. 整体迁出仓内**（`stateRoot` 落盘根改到 XDG） | ❌ 否决 | 最强地消除仓内证据污染 | 改 canonical D2 及**全部**读写方 + 迁移与兼容 + 非 git 行为；**共享仓跨主机部署**下租约与戳按主机拆桶 ⇒ 可能破坏互斥 / tripwire ⇒ **正确性回归**，回归成本最高 |
| **B. 消费侧窄名单排除** | ❌ 否决 | 改动最小 | **无法区分宿主与后端写同一路径** ⇒ 制造真实漏报；名单随新文件漂移 ⇒ 不能闭合（正是 SU 已否决的方向） |
| **C. 全部接受残余** | ❌ 否决 | 零实现成本 | 实例戳这种**正常可达路径**仍会造成假越界 + 抬高 `artifacts` + 可能洗绿 `no_work_evidence` ⇒ 证据可信度持续受损 |
| **D′. 逐项收敛 + 两阶段滚动（采纳）** | ✅ 采纳 | 小改动消除**最可达**的实例戳污染；保留持久状态的仓内语义 | 增加落点解析 + **两阶段滚动协议** + 布局夹具；**D5 矩阵里的 ③ 类残余**全部仍开放 ⇒ 只能声明「**风险收敛**」，不能声明「全量闭合」 |
| **实例戳直接迁主机本地 XDG** | ❌ 否决 | 简单 | 除非另加「实例可见性未知 ⇒ 保守停机」语义，否则**跨主机 tripwire 失效**（正确性问题） |
| **混合期旧新双写** | ❌ 否决 | 旧进程也看得到新戳 | 持续制造 **Git 可见写** ⇒ 直接违背本篇首要目标 |
| **复用单份追加账本**（W1 的 `info/commit-gate-notices.jsonl` 或同型新账本） | ❌ 否决 | 复用既有可见面 | 追加账本**不可删行** ⇒ 与 D7「退出删除**只删自己 `(host,pid)`**」**不兼容**（戳需要独立生命周期与单独删除） |

## 后果 / 代价

**正面**：
- 实例戳（正常可达的「窗口内新建 + 可见」文件）在**切换期后**不再进交付证据面 ⇒ 假越界与 `artifacts` 虚高少一源。
- 持久状态的**仓内可查性**保留（用户仍能在仓里 diff 自己的角色 / 租约状态）。

**负面 / 代价**：
- **跨主机 tripwire 语义必须保持** ⇒ 实例戳**不迁主机本地 XDG** ⇒ 落点解析 + **两阶段滚动** + 布局测试的新增复杂度。
- **扩展期（阶段①）内旧位置仍被写** ⇒ 过渡残余**带退场条件**（车队底版本确认后切阶段②）。
- **`role.json` 仍是开放残余**：linked worktree engineering 后端 ⇒ 主仓 `role.json` ⇒ 可能进入**主仓**后端的 A
  ⇒ **假 A 仍可能发生**（本篇**不闭合**）。
- **`.tmp-*` 残留 / 旧戳删除 / 旧版本写旧位置 / `beforeSet` 漏报** 均为开放残余（D5 矩阵）。
- **非标准 Git 布局**（`--separate-git-dir` / `GIT_DIR`）下污染**未消除** ⇒ 只能靠 `instance_stamp_degraded`
  健康状态暴露。
- **结论口径**：本篇只把风险**收敛**；inventory 的 W2 / W3 **不得**标成「已闭合」。

## Verification（可勾选验收判据，前瞻）

- [ ] **V1 实例戳污染：按「阶段 × 布局」的期望矩阵**（**每格写明通过条件**；不得把「空交集」套到所有格）：

  | 阶段 / 布局 | 期望 | 通过条件 |
  |---|---|---|
  | **切换期 · 标准布局**（`stateRoot == workRoot`，`<workRoot>/.git/info/rddf-instance-stamps/`） | 写方构造保证不可见 | 实际写入集合 ∩ `gitStatusPathsZ(workRoot)` = **∅** **且**断言**新位置确有写**（⚠ 只判「不可见」会**蒙混**：写到仓外任意路径 / 主机本地 XDG 同样不可见，但 D1 的跨主机语义已破 ⇒ 落点必须是 `absoluteGitCommonDir(stateRoot)/info/rddf-instance-stamps/`，**由落点断言**而非「不可见」来证） |
  | **扩展期**（仍写旧位置） | **已接受的可见残余** | 断言旧位置**确有**新增写（即残余**如实存在**）＋ 新位置**无**写；**不得**用「空交集」当通过条件 |
  | **fallback（非标准可见布局）** | **已接受的可见残余** | 断言旧 `stateRoot` 路径**确有**写 ＋ 健康状态 `instance_stamp_degraded` **在约定消费面可见**（不得静默少戳） |
  | **混合版本** | 已登记的过渡残余 | **单测可判部分**：断言升级前旧版**看不到**新位置戳（characterization）＋ 扩展期实例**看得到**切换期实例的新戳。**不由单测承担**：「升级前旧版不得独自执行 `suspend/cancel`」属**车队 / 运维门禁**（旧二进制自身无新代码可强制）⇒ 由**发布 / 运维流程**核验 |
  | **非 git 目录** | 无 Git 证据面 | **单独断言**：落点可解析、**戳确实存在**、读取 / 判活可用（**不得**只断言交集为空 —— 否则根本没写戳也会绿） |
  | **symlink 布局** | 构造保证不可见 | 比较前用 **`realpath`**（必要时解析**已存在父目录**）或统一 canonical root ⇒ 不得只靠 `path.resolve`（否则 `/link/...` 与 `/real/...` 别名会给出假空交集） |

  ⚠ 「实际写入集合」的取法：hermetic 单写者夹具 + **底层写接口测试写日志**（create / write / rename / utimes / unlink）
  或操作前后**全树内容哈希**；⚠ **两次 `git status` 的差集只作辅助**（漏掉前置脏文件的再次修改 = V6 机理），
  **不得**单独定义「宿主引入」；⚠ 所有比较先 `path.resolve(workRoot, entry)` **归一**（否则重演 W1 的空判）；
  并**穿过真实 delegate** 断言 A / U / `out_of_scope_files`。

- [ ] **V2 防 `beforeSet` 空判**：按「旧戳**不存在** / **未跟踪已存在** / **已跟踪干净** / **已跟踪脏**」四种前置态运行 ⇒
  断言**旧目录没有新增文件**、既有文件内容与**预设 mtime 不变**，并断言**新戳确实生成**；
  零交付委托仍须 `artifacts = 0` / `no_work_evidence = true`。
  ⚠ **适用范围**：本条针对**切换期 · 标准布局**（旧目录本就不该再被写）；
  **扩展期**（仍写旧）与 **fallback**（继续写旧）下「旧目录没有新增」**不成立** ⇒ 那两格按 V1 矩阵断言
  **已接受的可见残余**（⇒ 不得复用本条的通过条件，否则必然变红或被空心化）。

- [ ] **V3 判别力与功能不退化**：① 后端自行写**旧实例戳路径**的未提交 / 已提交两例仍进 `out_of_scope_files`
      （证明**没有**消费侧过滤）；② 两个存活 `(host, pid)` 仍触发严格模式；③ 同 pid 多戳仍去重；
      ④ **扩展期实例（仍写旧、已具备双读）+ 切换期实例 ⇒ 双方都进入严格模式**（注意：**不是**「升级前旧版」——
      后者只扫旧目录，看不到新位置的戳，属**过渡残余** + 准入限制）；⑤ 新旧重复戳按 `(host, pid)` 去重；
      ⑥ 跨 host 残戳清理路径可判；
      ⑦ common-dir 解析域**不退化**（submodule 下检测域不被拆开）。
- [ ] **V4 `role.json` 的传播口径**（hermetic Git 配置隔离全局 / system exclude）：
      ① origin A **不含**版本化 role ignore，只在 origin 的 `.git/info/exclude` 放 role 规则 ⇒ clone 后用
      **生产写者**创建 `role.json` ⇒ 断言 `check-ignore` **不命中**且 status **可见** ⇒ 证明本地 exclude **不传播**；
      ② origin B 在克隆前已提交含 `.rddf/state/role.json` 的 `.gitignore` ⇒ clone 后断言 `git check-ignore -v`
      命中**克隆内的版本化 `.gitignore`**；③ `git add -f` 并提交 role 后由生产写者修改 ⇒ status 仍出现 `M`
      （防把 ignore 缓解错写成闭合证明）；④ **反向布局用例明确断言「当前仍会污染主仓 A」**
      （characterization test，**不得**写成已通过隔离）。
- [ ] **V5 `.tmp-*` 残余如实**：分别对 `writeRoleSession` / `writePairs` **注入 rename 失败** ⇒
      **明确断言**当前是否留下 `.tmp-*`、是否进入 `gitStatusPathsZ`（不得只「记录」）；
      `role-lease.ts` 已传 `cleanupOnError: true` 的路径**单独断言无残留**。
- [ ] **V6 `beforeSet` 漏报登记**（characterization test，**不计入「污染已闭合」的证据**）：
      保留并扩展 `tests/delegate-commit-attribution.test.ts` 的「已提交前置脏路径」用例 ⇒ 断言
      「前置脏、窗口内被后端真实修改」仍被 A/U 同时吞掉；本 ADR 与 inventory 必须明确写
      「这是**路径级过滤造成的真实交付漏报**，不是『内容未变』的证明」（与
      `ADR-delegate-committed-change-evidence.md` 的已知边界对齐）。

## 落地与同步（同批义务）

1. `docs/adr/ADR-host-control-state-evidence-isolation.md`（本篇定稿）+ **registry 条目**：
   M1 要求 `docs/adr/` 每个文件被 registry 覆盖；机制**未实施** ⇒ `state: exempt` + class `not-implemented`
   ⇒ ⚠ 该状态要求 **`watch[]` 非空且每条当前都不存在**，并有**独立** `exempt_evidence`
   （`ADR-rollback-manifest-enforcement` 的 exempt 判据）⇒ **不得**把已存在的 `lib/delegate-core.ts`
   直接列为 watch。
   ⇒ **`watch[]` 的具体未来路径**（实现批会新建、**当前不存在** ⇒ 满足 M3）：
   `lib/instance-stamps.ts`（落点解析 / 写 / 读 / 删 / 判活的独立模块）、
   `tests/instance-stamps.test.ts`（V1–V3 的 hermetic 夹具）、
   `tests/fixtures/instance-stamp-phase.json`（阶段选择面的夹具）。
   ⇒ **状态迁移义务（实现批必须同批完成）**：`exempt(not-implemented)` 一旦 watch 路径**存在** ⇒ 立刻红 ⇒
   实现落地批须**同批离开 exempt**（转 `proving` / `active` + 补 `manifest_ref` 指向**新建清单** +
   `watch[]` 换成**当前存在**的路径 + 写 `exempt_evidence` 的替代证据）；⚠ `exempt` 态**不得**带
   `manifest_ref`（M3）。
2. **实现批的清单归属**：新实例戳落点与清理路径要么**并入既有组清单**（如 `delegate-slot-kernel` 组），
   要么**新建清单** ⇒ 决定时必须同步 registry 的 `manifest_ref`（**不能只补一条 registry 就结束**）。
   > ⚠ **执行记录（2026-12-31，用户决策 · 非决策变更）**：归属已定 = **并入组清单 `delegate-slot-kernel`**
   > （registry 条目同批由 `exempt(not-implemented)` 转 `proving` + `manifest_ref` 指向该组清单 + `watch[]` 换成
   > 当前存在的实现/测试锚点 + `proving_debt`（`upstream_consumer`，与同组四条同形））。
   > ⚠ **落点偏差（如实登记）**：本篇「落地与同步」第 ① 条预设的三个未来 watch 路径
   > （`lib/instance-stamps.ts` / `tests/instance-stamps.test.ts` / `tests/fixtures/instance-stamp-phase.json`）
   > **未新建** —— 实现落在既有 `lib/delegate-core.ts`（避免第二份实现与第二份真源），夹具落在
   > `tests/instance-stamp-isolation.test.ts`（**故意不叫** `tests/instance-stamps.test.ts`：那是被 `exempt` 态
   > 判据（M3「watch 每条当前都不存在」）占用的名字 ⇒ 迁移前创建会立刻把条目判红）⇒
   > 组清单的回滚面 = 该文件 + `lib/delegate-core.ts` / `tests/delegate-core.test.ts` /
   > `tests/delegate-commit-attribution.test.ts` / `.gitignore` 的**逐块字面回退**。
   > ⚠ **耦合代价**：同清单 ⇒ 一次 drill 同时回退「G1 退役」与「本机制」⇒ 单独回退本机制需另案拆分。
   > ⚠ **停在 `proving`**：该组清单自 `build-side-orchestration` 落地起**结构性不可 drill** ⇒ 本机制条目
   > 与同组四条同形挂债，转 `active` 须先另案裁定该互锁（详见 `.rddf/rollback/registry.json` 与
   > `.rddf/reviews/rollback-proving-review.md`）。
3. `docs/adr/ADR-front-stop-ownership.md`：加「后续修订」指针，**用内容锚点**（标题 + 原文片段，不用行号 ——
   行号会漂；本仓做法见 `ADR-commit-verification-gate.md` 的「修订」行）：① D2 的**实例戳落点**段（旧路径不再当作
   现行真源）；② D2 的**清理指引**段（「删掉 `.rddf/state/.instance-*` 即可」⇒ 迁移后须**两处都删**：
   新位置 `common-dir(stateRoot)/info/rddf-instance-stamps/` + 旧位置存量戳）；③ **S11 生命周期**段
   （进程退出删戳）⇒ 指向本篇的 D7 与其**接线义务**；**tripwire 判活、去重与严格模式不变**。
4. `docs/adr/ADR-commit-verification-gate.md` SU 2026-12-11：加一行「同类裁定指针」（本篇的 D5 口径）。
5. `docs/architecture/host-write-inventory.md`：W2 / W3 补登 `pair.json` / `ledger.jsonl` / `role-claims.json`、
   旧版本写旧戳、**旧戳删除**（删除也是 Git 可见变更）与「linked worktree **反向**污染主仓 `role.json`」场景；
   状态**仍标「开放」**（实现证据出现前不得标「已闭合」）。
6. `docs/CHANGELOG.md`：新版本块。
7. **实现另案**：先落实例戳落点 + 旧新读兼容 + 两阶段切换 + 布局夹具（V1–V3），再据实更新 inventory。

## 仍未闭合（本篇明确不做，须用户逐项接受）

1. `role.json` 的**反向布局场景**（linked worktree engineering ⇒ 主仓 `role.json` ⇒ 主仓后端的假 A）。
2. `.tmp-*` 残留（可选缩小，不作为验收项）。
3. `beforeSet` 的**路径级漏报**（真实交付漏报；如实登记，不修）。
4. **扩展期**旧位置的 Git 可见写（过渡残余，带退场条件）。
5. **非标准 Git 布局**下的污染未消除（靠 `instance_stamp_degraded` 暴露）。
6. **升级前旧版进程的读写两侧**：**写**侧 = 仍写旧位置（扩展期之前/期间 ⇒ Git 可见残余）；
   **读**侧 = 只扫旧目录、**看不见**切换期实例写在新位置的戳（本篇**不双写** ⇒ **不可能**做到）
   ⇒ 退场前**不得让其独自承担** `suspend/cancel`。⚠ 这是「不双写」这一选择的**直接代价**，已如实登记。
7. **旧戳删除**本身是 Git 可见变更（人工清理）。
8. **`pair.json` / `ledger.jsonl` / `role-claims.json` 的开放写入残余**（D5 矩阵归 **③**）：
   含**异步活跃期写 `pair.json`**（消费确认 / 字段回填 / `sessions` 回填）与 **W2 的「主会话在别的后端证据窗内
   写租约 / 台账」**开放场景 ⇒ ⚠ **ignore 仅作缓解**（`.gitignore` 不覆盖已跟踪文件、本地 exclude 不传播），
   **不是**闭合证明。本条为**显式接受项**：用户批准本篇 ≠ 自动豁免本条。
