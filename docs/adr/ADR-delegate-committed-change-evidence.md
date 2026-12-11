# ADR-delegate-committed-change-evidence：delegate 交付证据纳入「可归因的已提交变更」

## 元数据

| 字段 | 值 |
|------|-----|
| Status | **Draft**（2026-12-11）。决策**已获用户批准**（归因路径 **B′**）；**审稿未闭合** —— oracle 判 **REJECT**（4 处机制面缺口，见「实现缺口」章）⇒ 机制对齐 + critic 通过后方转 `Accepted`。⚠ **本篇不声称「已实现」**：机制面（v2.108）已落地但存在下列缺口 |
| Date | 2026-12-11（归因路径裁决 2026-12-10） |
| Author | architect（机制实现与判别夹具：builder） |
| Parent | **修订（不取代）** 五处已签批口径（**待机制对齐后同批落**，见 D7）：`docs/adr/ADR-delegate-delivery-evidence.md` D2（`artifacts` 口径）、`docs/adr/ADR-plan-delegate-engineering-session.md` D4（单槽论证）与 D6（不变式清单）、`docs/adr/ADR-canonical-root-normalization.md` D2（证据命令的根）、`docs/adr/ADR-front-knowledge-capability.md` D5（ledger 字段契约）、`.rddf/state/adr-front-agent-redesign.md` D2（差集检测定义） |
| 关联 change | **尚未立项**（机制面已实现：commit `61711f6` / `7be47a0` / `94c0b4b`）⇒ 暂记 `backlog: delegate-committed-change-evidence`（improvement 草稿尚未创建 ⇒ 立项时补，并回填本行与 AC 映射） |
| AC 映射 | 待立项（Verification 1–13 → 立项后逐条映射到 change 的 AC 编号） |
| 审稿报告 | `.rddf/reviews/adr-delegate-committed-change-evidence-review.md`（含**被否的第一版**、oracle 对 v1 的 5 条 BLOCKER、**v2 的 oracle REJECT 与逐条处置**） |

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

**D1.7 观测判据必须能识别「提交成功」**：「命令文本含 `commit`」+「HEAD 变了」**不是**充分判据 ——
`checkout` / `reset` / `rebase` 会改 HEAD 但不产生提交（⇒ 误记），而 `merge` / `cherry-pick` / `am` / alias
会产生提交但命令文本未必含 `commit`（⇒ 漏记）。⇒ 观测须以**结构化的提交事实**判定（提交对象存在且其父为前值等可判定条件），
并且**宁可漏报、不可误归因**。

**D1.8 观测分桶的根必须统一**：观测写入按**会话目录**取 HEAD 与分桶，而消费按 canonical `workRoot` 读 ⇒
`project_dir` 是仓内子目录时**读写落在不同桶** ⇒ 提交不可见 ⇒ 须统一到 canonical `workRoot`。

### D2 观测面（插件 `plugins/commit-observer.ts`）

- `execute.before`：命令含 `commit` 时记该调用所在**会话目录**的 `HEAD`（前值；**unborn 时记 null**）。
- `execute.after`：调用成功（`status === "completed"`）且 `HEAD` 变了 ⇒ 记一笔 `{sessionID, sha, paths}`。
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
  **含 U** ⇒ 只能用于**人工了解窗口**，**不得**据此归责后端（否则 U 的「只报告」语义会被消费面绕过）。

### D4 已知边界（如实登记）

shell 里 `cd` 到别处再提交 ⇒ 观测不到；一次调用提交多次 ⇒ 只记末次 `HEAD`（更早的提交路径会漏）；
插件缺席 ⇒ 无观测 ⇒ 归因退化为「只有工作树差集」（= 原口径，不会更差）；
「同一路径委托前脏、之后被真实修改」会被路径级过滤吞掉。

### D5 判别力（6 形态，真 git 仓库，非 mock）

① 既有后代分支 checkout（零新提交）② 同分支外部提交 ③ merge 既有侧线 ④ rebase/amend 改写历史
⑤ unborn HEAD 首个提交 ⑥ 委托前脏路径被一并提交 ⇒ **A 为空 / U 正确 / 首个提交可见**；
且同时断言「朴素 `rev-list` 在该形态下**会**误收」⇒ 证明夹具本身有判别力。

⚠ **夹具的覆盖边界（oracle 指出，已采信）**：这 6 条覆盖的是**纯函数**（给定一条观测 ⇒ 归因是否正确），
**没有覆盖观测插件本身**（`execute.before` / `execute.after` 的真实触发）⇒ 「首个提交可见」「resume 不继承上一轮」
这类**端到端性质**必须另有**插件级**夹具（真实 hook 调用），不得由本节的夹具代证。

### D6 已落地的迁移面

`lib/delegate-core.ts`（接线 + 字段契约）、`lib/delegate-commit-attribution.ts`（新）、`plugins/commit-observer.ts`（新）、
`tests/delegate-commit-attribution.test.ts`（新，6 形态夹具）、`tests/config-guards.test.ts`（新 `lib/` 文件登记）、
`prompts/front.md` / `prompts/plan.md` / `prompts/build.md`（复核口径 + U 处置口径）、
`docs/dual-session-delegation.md` / `docs/front-delegate-architecture.md` / `docs/front-delegate-usage.md`（消费面）、
`docs/CHANGELOG.md`（v2.108）。

### D7 已签批口径的修订（**待机制对齐后同批落**）

| # | 决策记录 | 修订点 | 状态 |
|---|---|---|---|
| 1 | `ADR-delegate-delivery-evidence` D2 | `artifacts` 口径：差集 → **\|A\|**；`changed_files` 的定义同步指向 D1 | **待落**（D1.5 未实现前，落了会高估「本轮」语义） |
| 2 | `ADR-plan-delegate-engineering-session` D6 | 不变式清单里的「委托前后 `git status` 差集」→「差集 ∪ 本轮观测到的提交」（= A） | **待落**（同上） |
| 3 | 同篇 D4 | 单槽论证的前提「`scope` + `git status` 差集检测」→「`scope` + A 集检测」 | **待落**（同上） |
| 4 | `ADR-canonical-root-normalization` D2 | 证据命令的根：`git status` 差集**与** `git diff <base>..<head>` 都以 **workRoot** 为根 | **待落**（同上；观测分桶的根见 D1.8） |
| 5 | `ADR-front-knowledge-capability` D5 | ledger 字段契约：显式声明 `changed_files_unattributed` **不进 ledger** | **待落**（引用本篇 **D3**，不是 D5） |
| 6 | `.rddf/state/adr-front-agent-redesign.md` D2 | 「委托前后 `git status --porcelain` 取差集」的检测定义 → 由本篇取代（该篇的「被取代条款」登记范式；⚠ 该文件在**状态目录**下 ⇒ 须先在 `.rddf/config/arch-docs.json` 显式登记该**单文件**例外，而 `arch-docs-init.sh --check` 对每条 `arch_paths` 强制要求是**目录**（`-d`）⇒ 该例外会让 `--check` 报 `STALE` ⇒ 需同时决定「让 init/check 支持文件条目」还是「把该文件迁入 `docs/adr/`」） | **待落**（连同写集例外一并决策） |
| 7 | `.rddf/rollback/delegate-knowledge-delivery.json` | 本批 pin 的文件随本批改动 ⇒ `find` 锚点同步刷新；新增件纳入 `delete[]` ⇒ 按 ADR D5 撤 `last_drill` 并退 `proving`，同批 drill 后回填 | **已落** |
| 8 | `.rddf/rollback/registry.json` | 新增本篇的机制条目（`delegate-commit-attribution`）⇒ 清单声明同步（M1/M2 双向） | **已落** |

## 实现缺口（oracle 判 REJECT ⇒ 待 builder 修，**不在本篇范围内解决**）

| # | 缺口 | 证据 | 触犯本篇 |
|---|---|---|---|
| G1 | **unborn 首提交在真实链路必然漏报**：插件 `execute.before` 取不到 HEAD 即返回 ⇒ 无前值 ⇒ `execute.after` 无 prev ⇒ 不记观测 | `plugins/commit-observer.ts:81-83, 86-90` | D1.3、Verification 5 |
| G2 | **观测未按委托窗口切片**：`readObservations` 读该 workRoot 的**全部**观测，只按 sessionID + 可达性过滤，`at` 从不参与 ⇒ resume 时上一轮提交会再次进 A ⇒ 洗绿 `no_work_evidence` | `lib/delegate-commit-attribution.ts:228-251`；`lib/delegate-core.ts:2612-2618` | D1.5、Verification 4 |
| G3 | **未跟踪目录折叠**：`gitStatusPathsZ` 用裸 `git status --porcelain -z`（无 `--untracked-files=all`）⇒ `dir/` vs `dir/old.txt` 不匹配 ⇒ 委托前的旧文件会被误收进 A | `lib/delegate-commit-attribution.ts:171-177` | D1.6、Verification 2 |
| G4 | **观测判据不充分**：「文本含 `commit`」+「HEAD 变了」既会误记（`checkout`/`reset`/`rebase`）也会漏记（`merge`/`cherry-pick`/`am`/alias）；`status=completed` 只表示整个 shell 调用成功，不表示其中的 `git commit` 成功 | `plugins/commit-observer.ts:72-104` | D1.7 |
| G5 | **观测分桶根不一致**：写入按会话目录、消费按 canonical `workRoot` ⇒ `project_dir` 为仓内子目录时读写不同桶 | `plugins/commit-observer.ts:55-60,98-100`；`lib/delegate-core.ts:2612` | D1.8 |
| G6 | **陈旧注释**：`no_work_evidence=true` 时 outcome 可能是 succeeded —— 与紧邻的降级实现矛盾 | `lib/delegate-core.ts:2696-2697` | —（实现面清理） |
| G7 | **路径 `.trim()`**：`readNullSeparated` 对每个路径 `trim()` ⇒ 合法首尾空白文件名会被改写 | `lib/delegate-commit-attribution.ts:117-120,197` | 低优先（可选） |

⚠ **G1–G5 不是「报告噪声」**：G1 使 D1.3 的硬判据（首个提交可见）在真实链路失效，G2 使上一轮产物**洗绿**
`no_work_evidence`（静默失败正是本篇要消除的那一类）⇒ 不得以「登记为已知边界」代替修复。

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
⑤ 本篇**暂不签批**（oracle REJECT）⇒ 已签批 ADR 与实现的口径不一致的窗口**继续存在**（如实登记，不掩盖）。

**风险**：① 同分支外部提交**若与本轮提交混在同一个 commit**（他人代提交）⇒ 归因到本轮 ⇒ **无法避免**（无写入者信息）；
② 观测缺失（插件缺席 / shell 内 `cd`）⇒ 退化为原口径（漏报而非误报）；③ `before` 过滤是**路径级** ⇒ 同一路径的真实后续变更会被吞；
④ **G1–G5 未修前**，真实链路存在漏报（首提交、resume）与误归因（未跟踪目录、分支切换）⇒ 见「实现缺口」章。

## Verification（可勾选验收判据，前瞻）

- [ ] 后端**提交**产物（真实会话）⇒ `changed_files` 含该文件、`artifacts ≥ 1`、`outcome` 仍为 `succeeded`。
- [ ] 反例 1：委托前的脏越界文件被窗口内提交一并提交（**含未跟踪目录形态**）⇒ **不得**出现在 `changed_files` / `out_of_scope_files` / `changed_files_unattributed`。
- [ ] 反例 2：切到委托前已存在的后代分支、零新提交 ⇒ `artifacts == 0`、`changed_files` 为空、既有路径只进 U。
- [ ] 反例 3：外部提交 + 后端停在角色开场白 ⇒ `no_work_evidence == true` 且 `outcome == "unverified"`。
- [ ] 反例 4：unborn HEAD 上后端创建首个提交 ⇒ 该文件**可见**（`artifacts ≥ 1`）—— **须由插件级夹具覆盖**（G1）。
- [ ] 反例 5：**resume** 第二轮零工作 ⇒ 不得继承第一轮的 `artifacts` / `changed_files`（**须由插件级夹具覆盖**，G2）。
- [ ] 反例 6：后端提交 scope 外文件 ⇒ 进 `out_of_scope_files`；普通 worktree 内提交与删除文件同样可见。
- [ ] 反例 7：命令文本含 `commit` 但只做 `checkout` / `reset` ⇒ **不得**产生观测（**须由插件级夹具覆盖**，G4）。
- [ ] `changed_files_unattributed` 不参与 `artifacts` / `out_of_scope_files` 判定；其非空条件 = 「存在窗口树差分之外的路径」**或**「存在不可达 / 他 session 的观测路径」（**不是**「树差分 ⊋ A」——D1 的公式含后者）。
- [ ] `changed_files_unattributed` **不出现在** `ledger.jsonl` 的任何行里。
- [ ] `evidence_base` / `evidence_head` 与派发窗口的首尾 HEAD 一致 ⇒ 复核命令 `git diff --name-only <evidence_base>..<evidence_head>` 可复算窗口内树差分。
- [ ] **消费面**：越界结论只认 `out_of_scope_files`；三份 prompt 明确「raw status / diff 含 U，仅供人工核对」。
- [ ] **迁移面同 patch 完成**：三份 prompt 的复核口径与 U 处置口径、三份消费文档、字段契约、`config-guards` 文件登记、CHANGELOG 增补、D7 的 6 项已签批口径修订。
- [ ] 本仓零回归：`bun test tests/` 全绿 + `bash scripts/check-upstream-anchors.sh` 全绿 + 回滚清单演练（隔离副本）全 PASS。
