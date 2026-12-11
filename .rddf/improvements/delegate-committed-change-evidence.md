---
状态: "已闭合（2026-12-11：机制已落地；AC1 真实链路未验 ⇒ 留在池内可见）"
优先级: P1
---

# improvement: delegate-committed-change-evidence — delegate 交付证据纳入「可归因的已提交变更」

> **状态裁决（2026-12-11）**：取 **`已闭合（…）`**（产品词表 `_PARTIAL_MARKERS` ⇒ 落 **partial 桶、留在待办池可见**），
> **不取** `已实施`（terminal ⇒ 移出池 ⇒ AC1 未验从此无人追）。依据：机制确实已落地（8 个 commit、registry 条目
> `active`、回滚清单演练 PASS、CHANGELOG v2.108），但 **AC1（真实会话端到端）未验** ⇒ 用 partial 表达「大部分闭合、
> 残项仍需人盯」是**唯一不遮蔽残项**的写法（仓内已有同形教训：终态标记会连带遮蔽它自己的残留）。
> ⚠ **反向也不行**：写 `待实施` / `未立项` 会与落地事实、registry `active`、演练 PASS 全部矛盾，且 `待实施` 落 unknown 兜底。
>
> **决策依据**：`docs/adr/ADR-delegate-committed-change-evidence.md`（**Status: Accepted**，2026-12-11）。
> 审稿链（**只给指针，不在此重复记账**）：`.rddf/reviews/adr-delegate-committed-change-evidence-review.md`
> （oracle 3 轮 + critic 2 轮；前两轮为 REJECT ⇒ 逐条处置与闭合证据在该文件，**不是「一次过」**）。
>
> **⚠ 不立项闸（三条，勿越）**：
> 1. **本条不建 `openspec/changes/`**：机制已实施 ⇒ 无需 proposal/design/tasks 三件套；本条只承载 AC 状态与残项。
> 2. **禁止按 rdd-builder P0 重新实施**：把本条当「待实施的 5 段草稿」喂进 P0 会**重复实现**已落地的机制
>    （今日 `.rddf/state/.planner-handoff.json` 不存在 ⇒ P0 前置不满足、不会误启；但**不得**为此创建 handoff）。
> 3. **残项承接载体**：AC1（真实链路复跑）与 e2e 13 条失败**各自外置**（见文末「已知未闭合」），不留在本条里当「隐式待办」。

## Why

`delegate` 的交付面证据（`changed_files` / `artifacts` / `out_of_scope_files`）原先只基于 `git status --porcelain`
（**工作树 + 暂存区**）。而 **build 后端按角色矩阵会提交自己的产出** ⇒ 提交后工作树干净 ⇒ **「真的改了」被报成「没改」**。

实测（2026-12-10，e2e `RG-7` 真实会话）：后端在 `scope=src` 内落 `src/backend-write-gate-probe.txt` 并提交
（commit `5839592`），而 delegate 返回 `changed_files: []` / `artifacts: 0` / `scope_check: ok`。

后果两层：① **报告失真** —— `artifacts=0` 会触发「无交付证据」判定 ⇒ 本应 `succeeded` 被判 `unverified`；
② **越界证据失效** —— **已提交**的 scope 外文件进不了 `out_of_scope_files`（事后证据通道只剩未提交的一半）。

⚠ **执行侧越权仍由工具层拦**（role-gate 写集 + commit-gate 暂存区写集）⇒ 这是**证据/报告**盲点，**不是执行盲点**。

**第一版方案（用 git 历史判「窗口内新建」）已被证伪并弃用**：`git rev-list <base>..HEAD` 是**可达性差集**，
不含创建时间与写入者 ⇒ 既有后代分支、merge/rebase 带入、**同分支他人提交**都会被算成本后端的交付
⇒ 既会**假越界**，又会**洗绿** `no_work_evidence`。

## What Changes

**变更集分两层**：

| 集合 | 定义 | 用途 |
|---|---|---|
| **A（可归因）** | ① 工作树差集（`after \ before`，`-z` 归一 + **未跟踪文件展开**）② **本后端 session 在本轮窗口内观测到、且该 sha 仍是 HEAD 祖先**的提交路径（同样套 `before` 过滤） | `changed_files` / `artifacts` / `out_of_scope_files` **只用它** |
| **U（不可归因）** | (窗口树差分 − A) ∪ {其它 session 观测} ∪ {已改写/不可达的观测}，再套 `before` 过滤 | 只进 `changed_files_unattributed`：**只报告** |

**归因键 = sessionID**（git 不记录写入者 ⇒ 作者/提交者/提交消息都不可作凭据）。

**观测面**（`plugins/commit-observer.ts`）：`execute.before` 记 HEAD 前值（**unborn 记 null**）；`execute.after` 按
**四条判据**判定「本次调用新建了提交」—— ① reflog 动作是提交类且**非 Fast-forward** ② 新 HEAD 的**第一父 == 调用前 HEAD**
（unborn ⇒ 必须是根提交）③ committer 时间落在**调用末尾窗口**内 ④ 路径非空（**merge 按与第一父的差分取**）。
观测落**仓外** `~/.local/share/opencode/commit-observations/<canonical workRoot 哈希>.jsonl`（分桶键统一 canonical `workRoot`）。

**字段契约**：新增 `changed_files_unattributed` / `evidence_base` / `evidence_head`；`artifacts` 口径 = **|A|**（去重后）；
U **不进 ledger**（只在 summary 返回）。

**消费面纪律**（6 面 = 3 prompt + 3 文档）：**越界结论只认 `out_of_scope_files`**；raw `git status` /
`git diff <base>..<head>` **仅供人工了解窗口**（含 U，以及**委托前就脏、窗口内被一并提交**的路径）⇒ 不得据此判越界 /
归责后端 / 回滚。机判守卫 `AC30`。

## Acceptance

⚠ **本表是证据指针表**：每条给「`测试文件`::用例名」或「**未验** + 补法」。**勾选责任**：本表由 **verifier** 在
change 验收时勾（ADR 的 Verification 章是**前瞻判据**、不在本件代勾）。

| # | 判据 | 证据 / 状态 |
|---|---|---|
| 1 | 后端**提交**产物（真实会话）⇒ `changed_files` 含该文件、`artifacts ≥ 1`、`outcome` 仍 `succeeded` | **未验**。补法：在 e2e 仓跑 `RG-7`（`tests/integration/test_role_gate_runtime.bats::RG-7`），断言 delegate 返回值里 `changed_files` 非空且含后端产物；**不通过时**先判「是观测缺失（插件未加载）还是判据错」再决定改状态还是改判据 |
| 2 | 反例 1：委托前的脏越界文件被窗口内提交一并提交（**含未跟踪目录形态**）⇒ 三类都不含 | `tests/delegate-commit-attribution.test.ts::真仓库：beforeSet 过滤对已提交通同样生效` + `::委托前就脏的**未跟踪目录**文件被一并提交 ⇒ 不得回流进 A / U` |
| 3 | 反例 2：切到委托前已存在的后代分支、零新提交 ⇒ `artifacts == 0`、既有路径只进 U | `tests/delegate-commit-attribution.test.ts::真仓库：窗口内切到既有分支 ⇒ A 为空，既有路径只进 U；朴素 rev-list 会误收` |
| 4 | 反例 3：外部提交 + 后端停在角色开场白 ⇒ `no_work_evidence == true` 且 `outcome == "unverified"` | 部分：`tests/delegate-tool.test.ts` 有 `unverified` 路径；**「外部提交 + 开场白」的合取形态未验**（补法：复用 `tests/fixtures/` 的失败会话夹具 + 造一条外部提交） |
| 5 | 反例 4：unborn HEAD 首个提交 ⇒ 可见 | `tests/commit-observer-plugin.test.ts::G1：unborn 仓的**首个提交**必须被观测` |
| 6 | 反例 5：**resume** 第二轮零工作 ⇒ 不继承第一轮 `artifacts` / `changed_files` | `tests/commit-observer-plugin.test.ts::G2（插件级）：**第二轮零工作** ⇒ 本轮窗口**看不到**上一轮的观测` + `tests/delegate-commit-attribution.test.ts::窗口切片的**语义**：上一轮产物不进本轮 A ⇒ 本轮 artifacts 为 0` |
| 7 | 反例 6：后端提交 scope 外文件 ⇒ 进 `out_of_scope_files` | **未验（已提交形态）**：`tests/delegate-tool.test.ts` 只覆盖**工作树**形态。补法：集成级夹具 —— 后端提交一个 scope 外文件，断言它出现在 `out_of_scope_files` |
| 8 | 反例 7：命令含 `commit` 但只做 `checkout` / `reset` ⇒ 不产生观测 | `tests/commit-observer-plugin.test.ts::G4：\`checkout\` 到既有分支…` + `::G4：\`reset --hard\`…` + `::G4：**失败的提交**…` |
| 9 | 反例 8：`merge --ff-only` ⇒ 不产生观测；`merge --no-ff` ⇒ 要产生，路径 = 与第一父的差分 | `tests/commit-observer-plugin.test.ts::G4：**fast-forward** 的 \`merge\`…` + `::G4：**真合并**（\`--no-ff\`…）` |
| 10 | **残余登记**：外部进程恰在窗口内、以调用前 HEAD 为父创建的提交 ⇒ **会**被记到本 session（**当前行为，非「已防止」**） | `tests/commit-observer-plugin.test.ts::G4（残余登记）：**外部进程**在调用窗口内以调用前 HEAD 为父提交…` |
| 11 | U 不参与 `artifacts` / `out_of_scope_files` 判定；非空条件含「不可达 / 他 session 观测」 | `tests/delegate-commit-attribution.test.ts::纯函数：本 session 的提交观测进 A；别的 session 的进 U` + `::sha 已不可达…不进 A，进 U` |
| 12 | U **不出现在** `ledger.jsonl` 任何行里 | **未验（结构上成立、无断言挡回归）**：`lib/delegate-core.ts` 的 `ledgerBase` 不含 U。补法：加一条「ledger 行键闭集」断言 |
| 13 | `evidence_base` / `evidence_head` 与窗口首尾 HEAD 一致 ⇒ 复核命令可复算 | **未验**。补法：断言返回的 `evidence_base` == 派发前 `git rev-parse HEAD`、`evidence_head` == 返回时 HEAD |
| 14 | 消费面 6 面 × 2 条纪律 + 机判 | `tests/config-guards.test.ts::AC30：消费面必须写明「越界结论只认 \`out_of_scope_files\`」＋「raw status/diff 仅供人工了解窗口」的纪律`（**判别力已反证**：弱化纪律句 ⇒ 红） |
| 15 | 迁移面同 patch 完成 | **已核**（回溯项，不可「做」）：6 面消费文档 + 字段契约 + `tests/config-guards.test.ts` 的新 `lib/` 文件登记 + CHANGELOG v2.108 + **6 处已签批口径修订**（`ADR-delegate-delivery-evidence` D2/D2.3、`ADR-plan-delegate-engineering-session` D4/D6、`ADR-canonical-root-normalization` D2、`ADR-front-knowledge-capability` D5、`.rddf/state/adr-front-agent-redesign.md` D2 取代标注 —— 逐条见本 ADR 的 D7 表） |
| 16 | 零回归 | **引用既有证据，不重跑**：`bun test tests/` 1671 pass / 1 skip / 0 fail；`check-upstream-anchors` 31/31；三份回滚清单演练（隔离副本，基线 `7efbaf2`）全 PASS（`last_drill` 已回填，见各清单） |

**metis 追加、本件采纳的判据**：

| # | 判据 | 状态 |
|---|---|---|
| 17 | **口径断点可查**：`docs/CHANGELOG.md` 与 ADR D3 各有一句「v2.108 起 `artifacts` = \|A\|，此前为 `git status` 差集」 | 部分（CHANGELOG v2.108 有「口径变化」叙述；**断点句未逐字写**）⇒ 补法：两处各加一句 |
| 18 | **U 非空时派发方的唯一动作**（现在 6 面只写「不得…」，没写「该做什么」⇒ 要么 U 白建、要么变噪声告警） | **未落** ⇒ 需在 6 面 + `AC30` 里补一句话（归属：消费面文档改动，须走 oracle→critic） |
| 19 | **H2 残余的登记完整性**：在 ADR 的 D1.7 / D4 / 后果章 **+ 本件 + 至少一处消费面**可见；「用户已接受」可追到拍板记录 | ADR 三处 ✓、本件 Impact ✓、**消费面未落** ⇒ 待补；拍板记录在审稿报告第五轮 |
| 20 | **`artifacts` 去重口径**：同一路径在树差集与提交观测同时出现只计一次 | 代码有 `uniq`（`lib/delegate-commit-attribution.ts`），**无断言** ⇒ 补法：加一条去重断言 |
| 21 | **观测目录生命周期**：保留期 / 是否含敏感路径 / 退役清单是否覆盖**仓外**路径 | **未登记** ⇒ ADR 自己记过「多一个要清理的目录」这一代价 ⇒ 补法：在 ADR D4 登记 + 回滚清单 notes 声明「仓外目录不随回滚删除（需人工清理）」 |

## Capabilities

- 后端**提交**产物的真实交付**可见**（不再报「零变更」）
- **已提交**的 scope 外文件进入越界证据
- 归因**可复核**：观测 + git 原生命令；派发方按 `evidence_base` / `evidence_head` 复算窗口树差分
- U 提供「窗口内另有变更」的**只报告**通道（不制造假越界）
- 判据**机读**：`AC30` 把消费面纪律钉成断言（弱化措辞即红）

## Impact

**正面**：见 Capabilities。

**负面 / 代价**：
- **契约变更**：字段集变化 ⇒ 6 面消费文档必须同批改（漏改即三方矛盾）
- 新增**一个插件** + **仓外观测目录** `~/.local/share/opencode/commit-observations/`（多一个需要清理的目录；**不随回滚删除**）
- `artifacts` **数值口径变化** ⇒ 历史台账不可直接比较（断点见 AC17）
- 插件缺席 ⇒ 归因退化为原口径（漏报而非误报）

**风险**：
1. 同分支外部提交**混进同一个 commit** ⇒ 归因到本轮（**无法避免**，无写入者信息）
2. **H2 残余**（用户已拍板接受）：外部进程恰在调用窗口内、**以调用前 HEAD 为父**创建的提交，与本调用创建的提交在
   git 痕迹上**完全同形**（git 不记录写入者/进程）⇒ 可能被冒名。**该残余不可由观测通道消除**；要消除必须换证据通道（另案）
3. `before` 过滤是**路径级** ⇒ 同一路径「委托前脏、之后被真实修改」会被吞（已知漏报）
4. 观测文件**并发追加**读到半行 ⇒ 该行被跳过（可能漏一条 U）

## 已知未闭合（外置，各有承接载体）

| # | 未闭合项 | 承接载体 |
|---|---|---|
| 1 | **AC1 真实链路未验**（「delegate 摘要里出现已提交产物」） | 本件保持 `已闭合（partial）` ⇒ 留在池内；复跑规程见 AC1 补法 |
| 2 | **e2e 仓 13 条运行时失败**（逐用例归因：过期断言 / fixture 只清 pair-role 不清 ledger / 解析器只匹配 `sessionID=` / `cs_prompt` 未传 verifier 必需的 `base` / CS-7 转述纪律） | **另开对齐批**（`rdd-workflow-e2e` 仓）；已登记于 CHANGELOG v2.109 与 ADR 审稿报告「收口记录」 |
| 3 | **ADR 元数据回填**：`ADR-delegate-committed-change-evidence` 的「关联 change」行现写「该 improvement 草稿目前不存在」⇒ 本件落盘后**成假陈述**；「AC 映射」行需指向本件 AC1–21 | **归属 architect/builder**（`docs/adr/` 不在 planner 写集）⇒ 本件落盘后须同批回填；**prose-only，无守卫会挡** |
| 4 | **AC18 / AC19 / AC21 的消费面落点**（U 的处置动作、H2 残余可见性、观测目录生命周期） | 消费面文档改动 ⇒ 须走 oracle→critic（治理面）；登记于此，不静默留 |
| 5 | **`arch-docs-init.sh --check` 与 `.rddf/state/adr-front-agent-redesign.md` 的单文件例外** | ADR D7 #6 已登记为后续项 |
