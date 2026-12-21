---
状态: "已闭合（2026-12-16 复核：机制已落地；AC1 已验（2026-12-11 真实链路 9/9）；AC12 / AC13 / AC20 已验（2026-12-13）；仍开放：AC4（部分）/ AC7②③（部分）/ AC17（部分）/ AC18 / AC19 / AC21 ⇒ 留在池内可见）"
优先级: P1
---

# improvement: delegate-committed-change-evidence — delegate 交付证据纳入「可归因的已提交变更」

> **状态裁决（2026-12-11）**：取 **`已闭合（…）`**（产品词表 `_PARTIAL_MARKERS` ⇒ 落 **partial 桶、留在待办池可见**），
> **不取** `已实施`（terminal ⇒ 移出池 ⇒ AC1 未验从此无人追）。依据：机制确实已落地（8 个 commit、registry 条目
> `active`、回滚清单演练 PASS、CHANGELOG v2.108），但 **AC1（真实会话端到端）未验** ⇒ 用 partial 表达「大部分闭合、
> 残项仍需人盯」是**唯一不遮蔽残项**的写法（仓内已有同形教训：终态标记会连带遮蔽它自己的残留）。
> **2026-12-16 复核**：AC1 已于 2026-12-11 验毕（9/9），AC12 / AC13 / AC20 已于 2026-12-13 验毕（对应测试
> `tests/delegate-commit-gate-ledger.test.ts` / `tests/delegate-commit-attribution.test.ts` 全绿）；本件仍保持
> `已闭合（partial）` 只因**其余 AC 仍开放**（AC4 部分 / AC7②③ / AC17–19 / AC21），不再是「AC1 未验」。
> 顶行状态已同步为实际开放集（原行漏记 AC4 且把已验的 AC12 / AC13 / AC20 误列为开放）。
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
> 3. **残项承接载体**：~~AC1（真实链路复跑）~~ **已于 2026-12-11 验毕（9/9）**；~~AC12 / AC13 / AC20~~ **已于 2026-12-13 验毕**；
>    余下残项（AC4 / AC7②③ / AC17–19 / AC21）与 e2e 13 条失败**各自外置**（见文末「已知未闭合」），不留在本条里当「隐式待办」。

## metis 审查结论（planner 固定审查者 · 1 轮 · 2026-12-11）

> ⚠ **本节是「审过没有」的唯一凭据**（planner 写集不含 `.rddf/reviews/` ⇒ metis 的六节**必须落在本文件**，
> 否则按「无载体 = 未审」处理）。metis 的输出是**材料**（无判定行），以下为六节结论 + 本件的逐条处置。

**① 隐藏意图**（metis）
真实用途不只是「补登记 + 解悬空指针」：16 条验收要从 ADR（不可勾选、不在待办池）迁到**唯一能承载状态的载体**。
而原稿选的 `已实施` 是**终态词** ⇒ 落盘即移出待办池 ⇒ 与「让 AC1 未验被看见」**恰好相反**（仓内已有同形教训：
终态标记会连带遮蔽它自己的残留）。另：用户「接受 H2 残余」被写成与其余 15 条同级 ⇒ 读者会把「已接受」读成「已验证」。

**② 歧义**（metis）
`artifacts` 口径断点（差集 → |A|）在 16 条里**没有一条**要求写下来 ⇒ 盘上无处可查；U 的「只报告」缺**动作面**
（6 面只写「不得…」，没写「该做什么」⇒ 要么 U 白建、要么变噪声告警）；`evidence_base`/`evidence_head`（HEAD 两端）
与**归因水位**（观测文件字节偏移）是**两套刻度** ⇒ AC13 只验前者，复算不了「哪些观测属于本轮」；
术语漂移（「6 处消费面」/「三份 prompt」/「三份消费文档」混用）；「已实施」vs「已闭合」未论证。

**③ AI slop 风险**（metis）
16 条 AC 原为 ADR Verification 的**逐字复述、零证据指针** ⇒ 典型「看起来完整但不可验证」；AC16（零回归）在本批动作里
产生不了新证据（drill 是基线 `7efbaf2` 的历史记录）⇒ 写成 AC = 抄一遍旧绿；AC15「迁移面同 patch 完成」是**回溯**项
（不可「做」只能「核」）；把审稿轮次写进 improvement 是**重复记账**（真源在审稿报告）。

**④ 缺失的验收标准**（metis，10 条 —— 本件采纳 5 条为 AC17–21，其余落在 AC1/7/12/13 的补法与「已知未闭合」）
① 落盘硬门槛（`状态:` + `优先级:` frontmatter + 散文状态行在前 15 行）；② ADR 元数据同步（删假陈述、AC 映射改指本件，
且**无守卫会挡**）；③ 「残项外置」的落点名字；④ H2 残余的登记完整性（ADR 三处 + 本件 + **至少一处消费面**）；
⑤ AC12/AC13 的机判；⑥ `artifacts` 去重口径；⑦ AC7 的**已提交形态**；⑧ AC1 的复跑规程与不通过时的处置；
⑨ e2e 13 条失败的承接文件名；⑩ 观测目录生命周期（保留期 / 敏感路径 / 退役清单是否覆盖仓外）。

**⑤ 边界情况**（metis）
`已实施` ⇒ 移出池 ⇒ AC1 未验无人追（**本件最关键的一处**）；`已实施` ⇒ 前瞻扫描（AC14/AC20）**跳过本文件**
⇒ 本件里的失效引用不会被守卫发现；builder P0 误启风险今日被半挡住（`.planner-handoff.json` 不存在），
但**一旦有人为别的事创建 handoff**，本条就是唯一的类 proposal 载体 ⇒ 会被当 5 段草稿喂进 P0 重复实施；
ADR 的 16 个 `- [ ]` 与本件 16 条是**镜像** ⇒ 两边都不勾会让读者看到「已实施但零勾选」的矛盾；
frontmatter **只解析第一个 `---` 块**且必须闭合；用 `待实施` 表达「部分未验」会落 unknown 兜底（前例
`model-fallback-runtime-e2e`）；ADR 新增**仓外**观测目录，但迁移面未覆盖「退役清单是否 delete 该目录」。

**⑥ 建议修改**（metis）→ **本件逐条处置**

| metis 建议 | 优先级 | 处置 |
|---|---|---|
| 补 frontmatter + 散文状态行在前 15 行 | P0 | ✅ 已做（`状态:` 在第 2 行；状态裁决引用块在前 15 行内） |
| **状态取值 + 残项外置**作为明确决定 | P0 | ✅ 已做：取 `已闭合（…）`（**partial 桶**，留池可见）而非 terminal；理由见头部「状态裁决」 |
| 加三条「不立项闸」 | P0 | ✅ 已做（不建 openspec change / 禁止按 P0 重新实施 / 残项各自外置） |
| Acceptance 重写成**证据指针表** | P0 | ✅ 已做（8 条给 `文件::用例名`；5 条标未验 + 补法；AC16 改为引用既有证据不重跑） |
| 加 ADR 元数据同步 AC（并注明 prose-only） | P0 | ✅ 已做 → 「已知未闭合」第 3 项（归属 architect/builder） |
| 补 AC12 / AC13 机判 | P1 | ⏳ **未做**（属 builder 写测试）⇒ 已写进 AC12/AC13 的「补法」 |
| 补 AC7 的「已提交越界」集成夹具 | P1 | ⏳ **未做**（同上）⇒ AC7 已扩成**三个子形态**并写明补法 |
| AC16 改为引用既有 drill 证据 | P1 | ✅ 已做（基线 `7efbaf2`，不重跑） |
| 加「口径断点」AC | P1 | ✅ 采纳为 **AC17**（状态：部分，断点句未逐字写） |
| 定义 U 非空时派发方的唯一动作 | P1 | ✅ 采纳为 **AC18**（未落 ⇒ 需改 6 面 + `AC30`，须走 oracle→critic） |
| 残余登记完整性 AC | P2 | ✅ 采纳为 **AC19**（ADR 三处 ✓ / 本件 ✓ / **消费面未落**） |
| 统一「6 面 = 3 prompt + 3 doc」；删审稿轮次、改引 review 文件 | P2 | ✅ 已做（头部改为**指针**，不重复记账） |
| 登记观测目录生命周期与退役清单覆盖 | P2 | ✅ 采纳为 **AC21**（未登记 ⇒ 补法见该条） |
| 补 `artifacts` 去重口径 | （④⑥） | ✅ 采纳为 **AC20** |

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
| 1 | 后端**提交**产物（真实会话）⇒ `changed_files` 含该文件、`artifacts ≥ 1`、`outcome` 仍 `succeeded`；**并且证据只能来自提交观测**，四条同时成立：① `evidence_head ≠ evidence_base`；② 该路径出现在 `git log <evidence_base>..<evidence_head> --name-only`；③ 该路径在返回时的工作树里**干净**（`git status --porcelain -- <path>` 无输出 —— 否则工作树差集也能解释它）；④ 后端未提交（`evidence_head == evidence_base`）⇒ 本条**不通过** | **✅ 已验**（2026-12-11 **真实链路复验**，**9/9 PASS**：3 条交付主判据 + 3 条观测判据 + 3 条旁证）→ 证据见 `.rddf/reviews/delegate-committed-change-evidence-ac1-verify.md` §4。⚠ **判别力说明**：该报告 §1「判别力论证」与 §2（**现成 RG-7 钉不死本条**：实测 `rg7.json` 返回 `changed_files=["src/gate-probe.ts"]` / `artifacts=1` / `outcome=succeeded`，但 `evidence_base == evidence_head == 9efee14`、fixture 里该文件是 `??` 未跟踪 ⇒ 证据来自**工作树差集**，窗口内无任何提交 ⇒ 按**旧措辞**会假绿）正是**本条必须带四条判别子句**的依据；**落点迁移**的「变红反证」另见 `commit-gate-ledger-location-verify.md`（针对 `ADR-commit-verification-gate` 的 V26②⑤，**不是**本条）。**复跑规程**（将来重验）：delegate 的 task 明确要求 `git add` + `git commit`，再按上面四条断言；**不通过时**先判「观测缺失（插件未加载 / 会话 ID 不匹配）」还是「判据错」 |
| 2 | 反例 1：委托前的脏越界文件被窗口内提交一并提交（**含未跟踪目录形态**）⇒ 三类都不含 | `tests/delegate-commit-attribution.test.ts::真仓库：beforeSet 过滤对已提交通同样生效` + `::委托前就脏的**未跟踪目录**文件被一并提交 ⇒ 不得回流进 A / U` |
| 3 | 反例 2：切到委托前已存在的后代分支、零新提交 ⇒ `artifacts == 0`、既有路径只进 U | `tests/delegate-commit-attribution.test.ts::真仓库：窗口内切到既有分支 ⇒ A 为空，既有路径只进 U；朴素 rev-list 会误收` |
| 4 | 反例 3：外部提交 + 后端停在角色开场白 ⇒ `no_work_evidence == true` 且 `outcome == "unverified"` | 部分：`tests/delegate-tool.test.ts` 有 `unverified` 路径；**「外部提交 + 开场白」的合取形态未验**（补法：复用 `tests/fixtures/` 的失败会话夹具 + 造一条外部提交） |
| 5 | 反例 4：unborn HEAD 首个提交 ⇒ 可见 | `tests/commit-observer-plugin.test.ts::G1：unborn 仓的**首个提交**必须被观测` |
| 6 | 反例 5：**resume** 第二轮零工作 ⇒ 不继承第一轮 `artifacts` / `changed_files` | `tests/commit-observer-plugin.test.ts::G2（插件级）：**第二轮零工作** ⇒ 本轮窗口**看不到**上一轮的观测` + `tests/delegate-commit-attribution.test.ts::窗口切片的**语义**：上一轮产物不进本轮 A ⇒ 本轮 artifacts 为 0` |
| 7 | 反例 6：后端提交 scope 外文件 ⇒ 进 `out_of_scope_files`；**普通 worktree 内提交与删除文件同样可见** | **部分验**：① **已提交的 scope 外文件** ⇒ ✅ **已被结构性覆盖**（`tests/delegate-commit-gate-ledger.test.ts` 的「已提交形态：后端直写旧路径并提交 ⇒ 仍进 `out_of_scope_files`」，挂在 `ADR-commit-verification-gate` 的 **V26③** 名下）；② **普通 worktree 内提交**、③ **删除文件**的提交 ⇒ **仍未验**（`tests/delegate-tool.test.ts` 只覆盖**工作树**形态；**删除形态无任何夹具**）。补法（逐条断言）：① 已提交的 scope 外文件 ⇒ 出现在 `out_of_scope_files`（**已覆盖**，见上）；② **普通 worktree 内提交** ⇒ 出现在 `changed_files` / `artifacts ≥ 1`（区别于「worktree 子工作区」——后者数不到，见 `ADR-delegate-delivery-evidence` D2 的 git 可见口径）；③ **删除文件**的提交 ⇒ `git show --name-only` 会列出被删路径 ⇒ 出现在 `changed_files`（当前**无任何夹具**覆盖删除形态，`tests/delegate-commit-attribution.test.ts` 与 `tests/commit-observer-plugin.test.ts` 均无 `删除` 相关用例） |
| 8 | 反例 7：命令含 `commit` 但只做 `checkout` / `reset` ⇒ 不产生观测 | `tests/commit-observer-plugin.test.ts::G4：\`checkout\` 到既有分支…` + `::G4：\`reset --hard\`…` + `::G4：**失败的提交**…` |
| 9 | 反例 8：`merge --ff-only` ⇒ 不产生观测；`merge --no-ff` ⇒ 要产生，路径 = 与第一父的差分 | `tests/commit-observer-plugin.test.ts::G4：**fast-forward** 的 \`merge\`…` + `::G4：**真合并**（\`--no-ff\`…）` |
| 10 | **残余登记**：外部进程恰在窗口内、以调用前 HEAD 为父创建的提交 ⇒ **会**被记到本 session（**当前行为，非「已防止」**） | `tests/commit-observer-plugin.test.ts::G4（残余登记）：**外部进程**在调用窗口内以调用前 HEAD 为父提交…` |
| 11 | U 不参与 `artifacts` / `out_of_scope_files` 判定；非空条件含「不可达 / 他 session 观测」 | `tests/delegate-commit-attribution.test.ts::纯函数：本 session 的提交观测进 A；别的 session 的进 U` + `::sha 已不可达…不进 A，进 U` |
| 12 | U **不出现在** `ledger.jsonl` 任何行里 | **✅ 已验（2026-12-13）**：`tests/delegate-commit-gate-ledger.test.ts::AC12 · U 是只报告通道 ⇒ 不得进 ledger`（真 delegate + 真 git）。**先做前置自检**（`changed_files_unattributed` 含该路径 ⇒ 证明 U 非空，否则「不含」是空判），再逐行断言 ledger **无** `changed_files_unattributed` 键、且任何字段**不含**该路径 |
| 13 | `evidence_base` / `evidence_head` 与窗口首尾 HEAD 一致 ⇒ 复核命令可复算 | **✅ 已验（2026-12-13）**：`tests/delegate-commit-gate-ledger.test.ts::AC13 · evidence_base / evidence_head 与窗口首尾 HEAD 一致（可复算）` 两例 —— ① **有提交**：`evidence_base` == 派发前 `git rev-parse HEAD`、`evidence_head` == 返回时 HEAD，并用 `git log <base>..<head> --name-only` **复算**到该文件（证明这对 sha 能重演窗口）；② **零提交**：两者相等（复核命令退化为空集） |
| 14 | 消费面 6 面 × 2 条纪律 + 机判 | `tests/config-guards.test.ts::AC30：消费面必须写明「越界结论只认 \`out_of_scope_files\`」＋「raw status/diff 仅供人工了解窗口」的纪律`（**判别力已反证**：弱化纪律句 ⇒ 红） |
| 15 | 迁移面同 patch 完成 | **已核**（回溯项，不可「做」）：6 面消费文档 + 字段契约 + `tests/config-guards.test.ts` 的新 `lib/` 文件登记 + CHANGELOG v2.108 + **6 处已签批口径修订**（`ADR-delegate-delivery-evidence` D2/D2.3、`ADR-plan-delegate-engineering-session` D4/D6、`ADR-canonical-root-normalization` D2、`ADR-front-knowledge-capability` D5、`.rddf/state/adr-front-agent-redesign.md` D2 取代标注 —— 逐条见本 ADR 的 D7 表） |
| 16 | 零回归 | **引用既有证据，不重跑**：`bun test tests/` 1671 pass / 1 skip / 0 fail；`check-upstream-anchors` 31/31；三份回滚清单演练（隔离副本，基线 `7efbaf2`）全 PASS（`last_drill` 已回填，见各清单） |

**metis 追加、本件采纳的判据**：

| # | 判据 | 状态 |
|---|---|---|
| 17 | **口径断点可查**：`docs/CHANGELOG.md` 与 ADR D3 各有一句「v2.108 起 `artifacts` = \|A\|，此前为 `git status` 差集」 | 部分（CHANGELOG v2.108 有「口径变化」叙述；**断点句未逐字写**）⇒ 补法：两处各加一句 |
| 18 | **U 非空时派发方的唯一动作**（现在 6 面只写「不得…」，没写「该做什么」⇒ 要么 U 白建、要么变噪声告警） | **未落** ⇒ 需在 6 面 + `AC30` 里补一句话（归属：消费面文档改动，须走 oracle→critic） |
| 19 | **H2 残余的登记完整性**：在 ADR 的 D1.7 / D4 / 后果章 **+ 本件 + 至少一处消费面**可见；「用户已接受」可追到拍板记录 | ADR 三处 ✓、本件 Impact ✓、**消费面未落** ⇒ 待补；拍板记录在审稿报告第五轮 |
| 20 | **`artifacts` 去重口径**：同一路径在树差集与提交观测同时出现只计一次 | **✅ 已验（2026-12-13）**：`tests/delegate-commit-attribution.test.ts::AC20 · 去重口径：同一路径在多路来源同时出现只计一次` 三例 —— A 侧（工作树差集 × 自己的观测重叠）、A 侧（同观测内重复 + 多观测重叠）、U 侧（树差分 × 他人观测重叠） |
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
| 1 | **AC1 真实链路未验**（「delegate 摘要里出现已提交产物」） | ✅ **已闭合（2026-12-11 真实链路复验 9/9 PASS）** ⇒ 证据 `.rddf/reviews/delegate-committed-change-evidence-ac1-verify.md` §4（复跑规程见 AC1 行）。⚠ 本件仍保持 `已闭合（partial）` ⇒ **因为其余 AC 仍开放**（AC4 部分 / AC7②③ / AC17–19 / AC21），不是因 AC1 |
| 2 | **e2e 仓 13 条运行时失败**（逐用例归因：过期断言 / fixture 只清 pair-role 不清 ledger / 解析器只匹配 `sessionID=` / `cs_prompt` 未传 verifier 必需的 `base` / CS-7 转述纪律） | **另开对齐批**（`rdd-workflow-e2e` 仓）；已登记于 CHANGELOG v2.109 与 ADR 审稿报告「收口记录」 |
| 3 | **ADR 元数据回填** —— **✅ 已闭合（2026-12-11，`6c51356`）**：`docs/adr/ADR-delegate-committed-change-evidence.md` 的「关联 change」行已删去「该 improvement 草稿目前不存在」的假陈述（改为「**improvement 草稿已落盘**（`0b0f56a`，只新增该文件、不含机制代码）」），「AC 映射」行已改为「本篇 Verification 共 **16 条** → 本件 AC1–16」，并**显式登记 V7 的映射缺口**（AC7 原缺「普通 worktree 内提交与删除文件同样可见」⇒ 本批已把 AC7 扩成三个子形态）。⚠ **遗留（历史判定原文不改写）**：回填过程中 oracle 判 REJECT 3 条（commit 归类 / V7 映射缺口 / 「经 metis 审查」缺载体），已逐条修正；**「经 metis 审查」现由本文件 `## metis 审查结论` 节承接**（ADR 侧已删该断言，不再无凭据断言）。见审稿报告第六轮 |
| 4 | **AC18 / AC19 / AC21 的消费面落点**（U 的处置动作、H2 残余可见性、观测目录生命周期） | 消费面文档改动 ⇒ 须走 oracle→critic（治理面）；登记于此，不静默留 |
| 5 | **`arch-docs-init.sh --check` 与 `.rddf/state/adr-front-agent-redesign.md` 的单文件例外** | ADR D7 #6 已登记为后续项 |
| 6 | **ADR V1 的措辞同样可被「工作树形态」假绿**（`docs/adr/ADR-delegate-committed-change-evidence.md` 的 Verification 1 只写「`changed_files` 含该文件 / `artifacts ≥ 1` / `outcome` 仍 `succeeded`」，未要求 `evidence_head ≠ evidence_base`）⇒ 本件 **AC1 已收紧**（见该条四条子句），但 **ADR 侧未同步** | **归属 architect**（`docs/adr/` 不在 planner 写集）⇒ 立项后回填或另行修订；在此之前「ADR V1 = 已验」不得据工作树形态勾选 |