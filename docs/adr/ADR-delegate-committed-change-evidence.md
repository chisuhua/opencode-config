# ADR-delegate-committed-change-evidence：delegate 交付证据纳入「可归因的已提交变更」

## 元数据

| 字段 | 值 |
|------|-----|
| Status | **Accepted**（2026-12-11；用户批准归因路径 **B′**）。critic 首轮 BLOCKER-1（消费面纪律未落盘）已闭合并**经第 2 轮复审确认**；**H2 残余经用户拍板接受并如实登记**（D1.7 / D4 / 后果章）。⚠ 版本史、审稿轮次与 BLOCKER 清单**不在本行维护**⇒ 见 `.rddf/reviews/adr-delegate-committed-change-evidence-review.md` |
| Date | 2026-12-11（归因路径裁决 2026-12-10） |
| Author | architect（机制实现与判别夹具：builder） |
| Parent | **修订（不取代）** 五处已签批口径（**已同批落**，见 D7）：`docs/adr/ADR-delegate-delivery-evidence.md` D2（`artifacts` 口径 + 新增 D2.3 变更集分层）、`docs/adr/ADR-plan-delegate-engineering-session.md` D4（单槽论证）与 D6（不变式清单）、`docs/adr/ADR-canonical-root-normalization.md` D2（证据命令的根 + 用途标签限定）、`docs/adr/ADR-front-knowledge-capability.md` D5（ledger 字段契约）、`.rddf/state/adr-front-agent-redesign.md` D2（差集检测定义）。**各篇的其余决策继续有效** |
| 关联 change | **尚未立项**（**机制面已实现**：`61711f6` / `7be47a0` / `94c0b4b` / `1e91721` / `8305cb3` / `ce89de0` / `121d506` / `7efbaf2` —— **8 个 commit，均为机制代码**）⇒ 已登记为 `backlog: delegate-committed-change-evidence`，**improvement 草稿已落盘**（`0b0f56a`，只新增该文件、不含机制代码）：`.rddf/improvements/delegate-committed-change-evidence.md`（状态 `已闭合（2026-12-11：机制已落地；AC1 真实链路未验 ⇒ 留在池内可见）` —— 取 **partial** 而非 terminal，正是为了让「AC1 未验」不被终态标记遮蔽）⇒ **立项后回填 `openspec/changes/<name>/` 指针** |
| AC 映射 | **本篇 Verification 共 16 条**，按号对应 improvement 的 **AC1–16**（证据与补法见该文件 `## Acceptance`）。⚠ **improvement 另有 AC17–21**（后置追加的判据：口径断点可查 / U 非空时派发方的唯一动作 / H2 残余登记完整性 / `artifacts` 去重口径 / 观测目录生命周期）⇒ **未纳入本篇 Verification**（其中 AC17、AC21 的补法会触及本篇 D3/D4，属**后续修订**而非本篇已含）。⇒ 「16 vs 21」来自 improvement 侧新增 5 条，**不是任何一侧缺条**。⚠ **AC1 的状态列仍写「未验」**
（`.rddf/improvements/delegate-committed-change-evidence.md` 的 AC1 行）⇒ **待 planner 回填**；本篇 **V1** 的 `[x]`
以**复验报告 §4 的 9/9** 为准（两份文本的「已验 / 未验」并存处**以本篇 + 复验报告为准**）。
**V7 的映射缺口已补**（2026-12-13）：improvement 的 AC7 已扩成**三个子形态**（已提交的 scope 外文件 /
普通 worktree 内提交 / **删除文件**的提交）⇒ 本篇 V7 的后半现**已覆盖**；⚠ AC7 的状态列仍写「三形态均未验」，
其中**子形态①已被结构性覆盖**（`tests/delegate-commit-gate-ledger.test.ts` 的「已提交形态：后端直写旧路径并提交 ⇒
仍进 `out_of_scope_files`」——挂在本篇的 **V26③** 名下 ⇒ **待 planner 回填交叉引用**）、
**③ 删除形态确无任何夹具** |
| 审稿报告 | `.rddf/reviews/adr-delegate-committed-change-evidence-review.md`（含**被否的第一版**、oracle 三轮的逐条处置与闭合证据、**critic（arch 档）的 BLOCKER 与闭合**） |

## 背景与问题

`delegate` 的交付面证据（`changed_files` / `artifacts` / `out_of_scope_files`）只基于 `git status --porcelain`，
即**工作树 + 暂存区**。而 **build 后端按角色矩阵会提交自己的产出** ⇒ 提交后工作树干净 ⇒
**「真的改了」被报成「没改」**。

实测（2026-12-10，e2e `RG-7`，真实会话）：后端在 `scope=src` 内落 `src/backend-write-gate-probe.txt`
并提交（commit `5839592 probe: backend write gate check`），而 delegate 返回
`changed_files: []` / `artifacts: 0` / `scope_check: ok`。

后果两层：① **报告失真**（`artifacts=0` ⇒ 「无交付证据」判定可能误触发 ⇒ 本应 `succeeded` 被判 `unverified`）；
② **越界证据失效**（**已提交**的 scope 外文件进不了 `out_of_scope_files`）。
⚠ **执行侧越权仍由工具层拦**（role-gate 写集 + commit-gate 暂存区写集）⇒ 这是**证据/报告**盲点，不是执行盲点。

**第一版方案（用 git 历史判定「窗口内新建」）已被证伪并弃用**：`git rev-list <base>..HEAD` 是**可达性差集**，
不含创建时间与写入者 ⇒ 既有后代分支、merge/rebase 带入、**同分支他人提交**都会被算成「本后端的交付」
⇒ 既会**假越界**，又会**洗绿** `no_work_evidence`。证伪过程见审稿记录（自验脚本可复跑）。

## 决策

**主决策**：交付证据的变更集分两层——**可归因集 A**（能指认到「本后端 session **本轮**」的变更）与
**不可归因集 U**（窗口内另有、但指认不到本后端的变更）；**A** 才进交付判定，**U** 只报告。

### D1 变更集分层

| 集合 | 定义 | 用途 |
|---|---|---|
| **A（可归因）** | ① 工作树差集（`after \ before`，`-z` 归一且**未跟踪文件展开**）② **本后端 session 在本轮窗口内观测到、且该 sha 仍是 HEAD 祖先**的提交路径（同样套 `before` 过滤） | `changed_files` / `artifacts` / `out_of_scope_files` **只用它** |
| **U（不可归因）** | (窗口树差分 − A) ∪ {其它 session 观测到的路径} ∪ {本 session 观测到但 sha 已非 HEAD 祖先的路径}，再套 `before` 过滤 | 只进 `changed_files_unattributed`：**只报告**，不归责后端、不据此判越界、不据此回滚 |

**D1.1 归因键 = sessionID**：由插件在提交**成功**时观测 ⇒ **不猜 git 身份**
（作者 / 提交者 / 提交消息都不可作凭据：可伪造、可共享；rebase / merge 还会改写提交形态）⇒ 外部提交天然进 U。

**D1.2 「可达」= 是 HEAD 的祖先**（不是「对象还在」）：改写历史后旧对象仍在对象库里（实测）⇒ 必须判祖先关系
（`git merge-base --is-ancestor`）。

**D1.3 不得依赖基线**：unborn HEAD（无 HEAD）时任何以 HEAD 为端点的差分都不可用 ⇒ A 只能来自观测 ⇒ **首个提交必须可见**
⇒ 观测面**必须能记录「前值 = 无 HEAD」**（unborn 与「非 git 目录」要能区分）。

**D1.4 U 也套 `before` 过滤**：委托前就脏的路径即便被窗口内提交一并带入，也**不进 U**
（否则会误导「窗口内另有变更」）。已知漏报：同一路径「委托前脏、之后被真实修改」会被吞（**路径级**过滤的固有代价）。

**D1.5 观测必须按委托窗口切片**（**本轮**的唯一凭据是窗口，不是 session）：同一后端 session **resume** 时，
上一轮的提交若仍是 HEAD 祖先，**不得**再次进入本轮 A —— 否则上一轮产物会把本轮 `artifacts` 抬正 ⇒
**洗绿** `no_work_evidence`（违反 `ADR-delegate-delivery-evidence` D2.1「只看本轮」）。同理，
**其它 session 的历史观测**与**本 session 已不可达的历史观测**也不得进入本轮 U。
⇒ 观测记录须带**窗口游标 / round 标识**（委托开始时的观测水位），归因时按窗口过滤。

**D1.6 未跟踪路径必须展开**：采集 `git status` 须用 `--untracked-files=all` —— 否则 git 把整棵未跟踪目录折叠成
`dir/`，而提交路径是 `dir/old.txt` ⇒ `before` 过滤（路径级）挡不住 ⇒ **委托前就存在的旧文件会被误收进 A**
（可致假越界）。

**D1.7 观测判据必须能识别「本次调用新建了提交」**：「命令文本含 `commit`」+「HEAD 变了」**不是**充分判据 ——
`checkout` / `reset` 会改 HEAD 但不产生提交（⇒ 误记），而 `merge` / `cherry-pick` / `am` / alias
会产生提交但命令文本未必含 `commit`（⇒ 漏记）；`merge --ff-only` 只把 HEAD 移到**既有**提交（⇒ 又一种误记）。
⇒ 观测须以**结构化的提交事实**判定，**四条同时成立**才记（⚠ ① 只在 **reflog 可读**时参与判定；
reflog 不可用 ⇒ 跳过 ①，②③④ 仍在 ⇒ 此时**误归因面相对增大**，首父与时间窗仍保留）：
① **动作** = HEAD 的**最后一条 reflog 动作**是提交类动作（`commit` / `merge` / `cherry-pick` / `pull` /
`rebase` / `am` / `revert`），且**不是** `…: Fast-forward`（fast-forward **不新建提交** ⇒ 不记）；
② **首父** = 新 HEAD 的**第一父提交**必须**就是调用前的 HEAD**（unborn 时：新 HEAD 必须是**根提交**）
⇒ 只有「在我们看到的状态**之上新建**」的提交才算数；
③ **时间窗** = 新 HEAD 的 **committer 时间**落在本次调用窗口内，且落在**调用末尾**的一段窗口内
⇒ 排除「切到早就存在的提交」，并把「长耗时调用期间的外部提交」压出窗口；
④ **路径非空** = 该提交的路径集非空（**merge commit 按「与第一父的差分」取** —— `git show` 对 merge 的
合并 diff 默认为空 ⇒ 不特判则合并永远观测不到）。

⚠ **仍不可判的残余（如实登记，不假装闭合）**：外部进程**恰在本次调用窗口内**、**以调用前 HEAD 为父**创建的提交，
与「本次调用创建的提交」在 git 留下的痕迹上**完全同形**（git **不记录写入者/进程**）⇒ 可能被冒名归到本 session。
缓解：delegate 的**单槽租约**（同工作树同时只有一个后端在写）+ 上述四重判据把残余压到极窄；
代价与后果登记在「后果 / 代价」章。**该残余不可由观测通道消除** —— 要消除它必须换证据通道
（例如由受管提交入口出具事实），属另案。

**D1.8 观测分桶的根必须统一**：观测写入按**会话目录**取 HEAD 与分桶，而消费按 canonical `workRoot` 读 ⇒
`project_dir` 是仓内子目录时**读写落在不同桶** ⇒ 提交不可见 ⇒ 须统一到 canonical `workRoot`。

### D2 观测面（插件 `plugins/commit-observer.ts`）

- `execute.before`：**每个** shell 调用都记该调用所在**会话目录**的 `HEAD`（前值；**unborn 时记 null**）
  与调用起始时刻（⚠ **不再按命令文本过滤** ⇒ `merge`/`cherry-pick`/`am` 不再漏记）。
- `execute.after`：调用成功（`status === "completed"`）且 `HEAD` 变了 ⇒ 再判「这次 HEAD 移动**是不是一次提交动作**」
  （D1.7）⇒ 记一笔 `{sessionID, sha, paths}`。
- 观测落**仓外** `~/.local/share/opencode/commit-observations/<workRoot 哈希>.jsonl`
  （写进仓内会**自污染 diff**；仓外路径不依赖目标仓库的忽略规则 ⇒ 任何仓库都安全）。
- 归因核心 = `lib/delegate-commit-attribution.ts::attributeChanges`（**纯函数**，可单测）。

### D3 字段契约（契约变更 ⇒ 与消费面同 patch）

- 新增 `changed_files_unattributed`（U，只报告）/ `evidence_base`（窗口起始 HEAD）/
  `evidence_head`（窗口结束 HEAD）—— 后两者是**复核用的唯一基线** ⇒ 派发方不要自己猜基线
  （⚠ `prompts/front.md` 里那个 `base` 是 **verifier 的验收基线**，同名不同义 ⇒ prompt 已写明以返回值为准）。
- `artifacts` 的口径随之变化：**= |A|**（原为「`git status` 差集的文件数」）。
- `changed_files_unattributed` **不进 ledger**（只在 summary 返回）：U 是「窗口内另有」的路径，
  落台账会被读成「本后端的事实」。
- **消费面的越界结论只认 `out_of_scope_files`**：复核用的 `git status` / `git diff <evidence_base>..<evidence_head>`
  里有两类**不属于 A** 的路径 —— ① **U**（不可归因）；② **第三类：委托前就脏、窗口内被一并提交**的路径
  （它被 `before` 过滤**同时排除在 A 与 U 之外** ⇒ **只出现在 raw diff 里**）。⇒ 这两条命令只能用于
  **人工了解窗口**，**不得**据此归责后端（否则①的「只报告」语义会被绕过，②会被判成**假越界** ——
  正是 `.rddf/state/adr-front-agent-redesign.md` 当年修掉的形态）。

### D4 已知边界（如实登记）

shell 里 `cd` 到别处再提交 ⇒ 观测不到；一次调用提交多次 ⇒ 只记末次 `HEAD`（更早的提交路径会漏）；
一次调用里**先提交再跑很久** ⇒ 提交时刻离调用结束超过末尾窗口 ⇒ 不记（漏报）；
一次调用里**先提交再切分支** ⇒ 最后一条 reflog 动作是 `checkout` ⇒ 不记（漏报）；
reflog 不可用 ⇒ 退化为「首父 + 时间窗」兜底（**误归因面相对增大**，首父与时间窗仍保留）；插件缺席 ⇒ 无观测 ⇒ 归因退化为「只有工作树差集」
（= 原口径，不会更差）；「同一路径委托前脏、之后被真实修改」会被路径级过滤吞掉；
观测文件**并发追加**时读到半行 ⇒ 该行被跳过（可能漏一条 U）；**session 被 move** ⇒ 观测按**新目录**取 HEAD 与分桶
（目录**不缓存** ⇒ 与消费侧同口径），但 move 之前产生的观测仍在旧桶里（该路径不可见 ⇒ 漏报）。

### D5 判别力（6 形态，真 git 仓库，非 mock）

① 既有后代分支 checkout（零新提交）② 同分支外部提交 ③ merge 既有侧线 ④ rebase/amend 改写历史
⑤ unborn HEAD 首个提交 ⑥ 委托前脏路径被一并提交 ⇒ **A 为空 / U 正确 / 首个提交可见**；
且同时断言「朴素 `rev-list` 在该形态下**会**误收」⇒ 证明夹具本身有判别力。

⚠ **夹具的覆盖边界**：这 6 条覆盖的是**纯函数**（给定一条观测 ⇒ 归因是否正确），**不覆盖观测插件本身**
⇒ 「首个提交可见」「resume 不继承上一轮」这类**端到端性质**另有**插件级**夹具
（`tests/commit-observer-plugin.test.ts`：真 git 仓库 + 真 `execute.before`/`execute.after` 调用）：
unborn 首个提交可见 / `checkout`、`reset`、fast-forward `merge`、失败提交**不**产生观测 /
真合并（`--no-ff`）**要**产生观测 / 第二轮零工作**看不到**上一轮的观测 / Unicode 历史游标不漏本轮 /
分桶落在 canonical workRoot / 含首尾空格的文件名原样保留 / `status=error` 不产生观测 /
外部提交冒名（**残余登记**）。
⚠ **本篇的审稿闭合记录在 `.rddf/reviews/adr-delegate-committed-change-evidence-review.md`**
（过程日志不进决策正文）。

### D6 已落地的迁移面

`lib/delegate-core.ts`（接线 + 字段契约）、`lib/delegate-commit-attribution.ts`（新）、`plugins/commit-observer.ts`（新）、
`tests/delegate-commit-attribution.test.ts`（新，6 形态夹具）、`tests/config-guards.test.ts`（新 `lib/` 文件登记）、
`prompts/front.md` / `prompts/plan.md` / `prompts/build.md`（复核口径 + U 处置口径）、
`docs/dual-session-delegation.md` / `docs/front-delegate-architecture.md` / `docs/front-delegate-usage.md`（消费面）、
`docs/CHANGELOG.md`（v2.108）。

### D7 已签批口径的修订（**同批落**）

| # | 决策记录 | 修订点 | 状态 |
|---|---|---|---|
| 1 | `ADR-delegate-delivery-evidence` D2 | `artifacts` 口径：差集 → **\|A\|**；`changed_files` 的定义同步指向 D1（另补 D2.3 变更集分层与元数据「后续修订」行） | **已落**（D1.5 已实现 ⇒ 「本轮」语义与实现一致） |
| 2 | `ADR-plan-delegate-engineering-session` D6 | 不变式清单里的「委托前后 `git status` 差集」→「差集 ∪ **本轮窗口内**观测到的提交」（= A） | **已落** |
| 3 | 同篇 D4 | 单槽论证的前提「`scope` + `git status` 差集检测」→「`scope` + A 集检测」 | **已落** |
| 4 | `ADR-canonical-root-normalization` D2 | 证据命令的根：`git status` 差集**与** `git diff <base>..<head>` 都以 **workRoot** 为根（并补「不拆开的后果」段：观测分桶同样按 canonical 根）；**另加用途标签限定**（越界结论只认 `out_of_scope_files`）与元数据自侧修订行 | **已落** |
| 5 | `ADR-front-knowledge-capability` D5 | ledger 字段契约：显式声明 `changed_files_unattributed` **不进 ledger**（引用本篇 **D3**，不是 D5） | **已落** |
| 6 | `.rddf/state/adr-front-agent-redesign.md` D2 | 「委托前后 `git status --porcelain` 取差集」的检测定义 → 由本篇取代（元数据「被取代条款（2026-12-11）」行 ⑥ + D2 检测子条款的就地取代标注；⚠ 该篇的 brief 契约在 **D3** 且是**九字段** ⇒ 取代声明里按此措辞） | **已落**（本批由 **builder** 落盘 —— 该文件在 `.rddf/state/` 下，不在 architect 的机器写集内 ⇒ architect 后续若要再改它，仍需在 `.rddf/config/arch-docs.json` 登记**单文件**例外，而 `arch-docs-init.sh --check` 对每条 `arch_paths` 强制要求是**目录**（`-d`）⇒ 该例外会让 `--check` 报 `STALE` ⇒ **留作后续项**） |
| 7 | `.rddf/rollback/delegate-knowledge-delivery.json` | 本批 pin 的文件随本批改动 ⇒ `find` 锚点同步刷新；新增件纳入 `delete[]`；机制缺口修复批把 `lib/delegate-core.ts` 的 pin **整体重生成** ⇒ 按 ADR D5 撤 `last_drill` 并退 `proving`，同批 drill 后回填 | **已落** |
| 8 | `.rddf/rollback/registry.json` | 新增本篇的机制条目（`delegate-commit-attribution`）⇒ 清单声明同步（M1/M2 双向） | **已落** |

## 选项对比表

| 方案 | 结论 | 理由 |
|---|---|---|
| **B′ session 级成功提交观测（选中）** | 采用 | 归因键 = sessionID ⇒ **观测**而非**推断** ⇒ 真归因；`execute.after` 宿主已提供（带 `sessionID` + `status`）⇒ 无需改宿主；外部提交/分支切换/rebase 天然进 U |
| A′ 降级目标（已提交变化只进 U） | 否决 | 杜绝假越界/假成功，但**不闭合**原目标（后端已提交交付仍不能作正面证据）⇒ 不得宣称闭合；仍需改三份 prompt 的复核措辞，风险不比 B′ 小 |
| 第一版：`git rev-list` 判定「窗口内新建」 | 否决（已证伪） | 可达性差集 ≠ 窗口内新建 ⇒ 既有/他人/rebase 带入的提交全被误收 ⇒ 既假越界又洗绿 `no_work_evidence` |
| B″ 单写者隔离 / 「证据不可判定」降级 | 否决（另案） | 需改 delegate 隔离模型与交付契约形态；且 git 无写入者信息 ⇒ 同分支外部并发提交**仍**无法归因 |
| 维持现状（只登记残留） | 否决 | 「已提交 ⇒ 报告零变更」是确定的失真（实测 RG-7） |

## 后果 / 代价

**正面**：后端**提交**产物的真实交付可见；已提交的 scope 外文件进入越界证据；口径**可判**（观测 + git 原生命令可复核）。

**负面 / 代价**：① **契约变更** —— 字段集变化 ⇒ 消费面（3 份 prompt + 3 份文档 + 5 处已签批口径）必须同批改
（漏改即三方矛盾）；② 新增一个**插件**与**仓外观测文件**（多一个需要清理的目录）；
③ `artifacts` 数值口径变化（历史台账不可直接比较）；④ U 是**新字段** ⇒ 旧 prompt 不认识时会被忽略（故 prompt 已同步）；
⑤ **ADR 文本不可回退**：本篇与五处口径修订是**同批**落盘，但回滚面是「清单式」的（回退清单 pin 的是**文件内容**）
⇒ 若将来退役本机制，五篇已签批 ADR 里的引用会成为**悬空教学指针** ⇒ 按 `.rddf/rollback/README.md` 的「死教学」登记法留痕（不在本 ADR 维护）。

**风险**：① 同分支外部提交**若与本轮提交混在同一个 commit**（他人代提交）⇒ 归因到本轮 ⇒ **无法避免**（无写入者信息）；
② **外部进程在调用窗口内以调用前 HEAD 为父提交** ⇒ 与本调用创建的提交**同形** ⇒ 可能被冒名（D1.7 的残余，
不可由观测通道消除 ⇒ 换证据通道属另案）；③ 观测缺失（插件缺席 / shell 内 `cd`）⇒ 退化为原口径（漏报而非误报）；
④ `before` 过滤是**路径级** ⇒ 同一路径的真实后续变更会被吞；⑤ 观测文件并发追加读到半行 ⇒ 可能漏一条 U。

## Verification（可勾选验收判据，前瞻）

- [x] 后端**提交**产物（真实会话）⇒ `changed_files` 含该文件、`artifacts ≥ 1`、`outcome` 仍为 `succeeded`；
      **并且证据只能来自提交观测** —— **三条判别子句 + 一条判卷纪律**：① `evidence_head ≠ evidence_base`；② 该路径出现在
      `git log <evidence_base>..<evidence_head> --name-only`；③ 该路径在返回时的工作树里**干净**
      （`git status --porcelain -- <path>` 无输出 —— 否则**工作树差集**也能解释它；⚠ ③ 是**排除工作树差集混淆的
      判别前提**，不是「交付成立」前提：**已提交的删除**仍满足 ③；提交后另有未提交改动属**非判别场景**）；
      ④ 后端未提交（`evidence_head == evidence_base`）⇒ 本条**不通过**（④ 是 ① 的**逆否命题**，
      作用是**判卷纪律**：不得用未提交的一次运行勾本条）。
      ⚠ **为什么必须有这四条**（2026-12-13 补记）：按字面读，**工作树形态**也能满足本条
      （实测：产物未提交时 `changed_files` 同样含该文件、`artifacts ≥ 1`、`outcome == succeeded`）⇒
      不加判别子句 ⇒ **假绿**（把旧口径的证据当新口径的证明）。
      ⚠ **排除「已被否决的推断方案」**：①②③④ 本身**也能**被 `git rev-list <base>..HEAD` 式的可达性推断满足 ⇒
      真正证明「证据来自**本 session 的提交观测**」的是复验报告的**两条旁证**：观测文件里**有本后端 session 的记录**，
      且其 `sha == evidence_head`。
      **证据**（2026-12-11 真实链路复验，**9/9 PASS**）→
      `.rddf/reviews/delegate-committed-change-evidence-ac1-verify.md`
      （**§4** 的 9 行 = **3 条交付主判据** + **3 条观测判据**（`evidence_head ≠ base` / 路径在 `base..HEAD` /
      该路径工作树干净）+ **3 条旁证**；**§1「判别力论证」**与 **§2（RG-7 未提交的反例：产物未提交却
      `changed_files` 仍含它 ⇒ 按旧措辞会假绿）**是本条必须加判别子句的依据；
      ⚠ **落点迁移的「变红反证」另见** `commit-gate-ledger-location-verify.md`（针对 `ADR-commit-verification-gate`
      的 V26②⑤，**不是**本条）。
- [ ] 反例 1：委托前的脏越界文件被窗口内提交一并提交（**含未跟踪目录形态**）⇒ **不得**出现在 `changed_files` / `out_of_scope_files` / `changed_files_unattributed`。
- [ ] 反例 2：切到委托前已存在的后代分支、零新提交 ⇒ `artifacts == 0`、`changed_files` 为空、既有路径只进 U。
- [ ] 反例 3：外部提交 + 后端停在角色开场白 ⇒ `no_work_evidence == true` 且 `outcome == "unverified"`。
- [ ] 反例 4：unborn HEAD 上后端创建首个提交 ⇒ 该文件**可见**（`artifacts ≥ 1`）—— **须由插件级夹具覆盖**（G1）。
- [ ] 反例 5：**resume** 第二轮零工作 ⇒ 不得继承第一轮的 `artifacts` / `changed_files`（**须由插件级夹具覆盖**，G2）。
- [ ] 反例 6：后端提交 scope 外文件 ⇒ 进 `out_of_scope_files`；普通 worktree 内提交与删除文件同样可见。
- [ ] 反例 7：命令文本含 `commit` 但只做 `checkout` / `reset` ⇒ **不得**产生观测（**须由插件级夹具覆盖**，G4）。
- [ ] 反例 8：`merge --ff-only`（**只把 HEAD 移到既有提交**，不新建提交）⇒ **不得**产生观测；
      `merge --no-ff`（**确实新建了 merge commit**）⇒ **要**产生观测，且其路径集 = **与第一父的差分**
      （`git show` 对 merge 的合并 diff 默认为空 ⇒ 不特判则合并永远观测不到）。
- [ ] 残余登记（**当前行为，非「已防止」**）：外部进程恰在调用窗口内、以调用前 HEAD 为父创建的提交 ⇒
      **会**被记到本 session 名下 ⇒ 夹具**断言当前行为**，将来换归因通道时它会变红。
- [ ] `changed_files_unattributed` 不参与 `artifacts` / `out_of_scope_files` 判定；其非空条件 = 「存在窗口树差分之外的路径」**或**「存在不可达 / 他 session 的观测路径」（**不是**「树差分 ⊋ A」——D1 的公式含后者）。
- [ ] `changed_files_unattributed` **不出现在** `ledger.jsonl` 的任何行里。
- [ ] `evidence_base` / `evidence_head` 与派发窗口的首尾 HEAD 一致 ⇒ 复核命令 `git diff --name-only <evidence_base>..<evidence_head>` 可复算窗口内树差分。
- [ ] **消费面（6 处：`prompts/{front,plan,build}.md` + `docs/dual-session-delegation.md` + `docs/front-delegate-{usage,architecture}.md`）逐字写入两条纪律**：① 「越界结论只认 `out_of_scope_files`」；② 「raw `git status` / `git diff <base>..<head>` **仅供人工了解窗口**（含 U，以及**委托前就脏、窗口内被一并提交**的路径）⇒ 不得据此判越界 / 归责后端 / 回滚」；并由 `tests/config-guards.test.ts` 的 `AC30` **机判**（6 面 × 2 条纪律）。
- [ ] **迁移面同 patch 完成**：三份 prompt 的复核口径与 U 处置口径、三份消费文档、字段契约、`config-guards` 文件登记、CHANGELOG 增补、D7 的 6 项已签批口径修订。
- [ ] 本仓零回归：`bun test tests/` 全绿 + `bash scripts/check-upstream-anchors.sh` 全绿 + 回滚清单演练（隔离副本）全 PASS。
