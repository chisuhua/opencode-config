# ADR 修订草案（Draft）：交付证据纳入「可归因的已提交变更」

> ⚠ **本草案已被取代（2026-12-11）** → 正式决策记录 = `docs/adr/ADR-delegate-committed-change-evidence.md`（**Status: Accepted**）。
> 本文件**保留为审稿附件**（第一版方案与其证伪过程的历史证据，见 `.rddf/reviews/adr-delegate-committed-change-evidence-review.md`）；**不作为现状依据**。

> ⚠ **这是 ADR 草案，不是已签批的决策记录** ⇒ **刻意不放在 `docs/adr/`**：
> 该目录的每个文件都被回滚登记表（L2 判据 M1）要求「有 registry 条目 + 清单声明」，
> 而本篇**尚未获批**（机制面已落地、但口径变更涉及**已签批 ADR** ⇒ 等用户批准）⇒ 放进去就是**撒谎的登记**。
> ⇒ **获批后**再落成 `docs/adr/ADR-delegate-committed-change-evidence.md`，
> 并同批补 registry 条目 + 回滚清单声明 + 4 处已签批口径的修订（见 D7′）。

## 元数据

| 字段 | 值 |
|------|-----|
| Status | **Draft**（2026-12-10；**未获用户批准**；机制面已实现，**已签批 ADR 尚未改动**） |
| Date | 2026-12-10 |
| Author | architect（实现与判别夹具：builder） |
| Parent | **修订（不取代）** `ADR-delegate-delivery-evidence` 的 D2「`artifacts` = 本轮 `git status` 差集」口径；**修订（不取代）** `ADR-plan-delegate-engineering-session` D6「关闭范围」中列入的既有不变式「委托前后 `git status` 差集」 |
| 关联 change | `backlog: delegate-committed-change-evidence`（**尚未立项** ⇒ AC 映射暂缺；立项后回填 change 指针与 AC 编号） |
| AC 映射 | 待立项（Verification 1–9 → 立项后逐条映射） |
| 审稿报告 | `.rddf/reviews/adr-delegate-committed-change-evidence-review.md`（含**被否的第一版**与 oracle 5 条 BLOCKER 的闭合证据） |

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
⇒ 既会**假越界**，又会**洗绿** `no_work_evidence`。证伪过程见审稿记录附节（自验脚本可复跑）。

## 决策

**主决策**：交付证据的变更集分两层——**可归因集 A**（能指认到「本后端 session 本轮」的变更）与
**不可归因集 U**（窗口内另有、但指认不到本后端的变更）；**A** 才进交付判定，**U** 只报告。

### D1′ 归因集

| 集合 | 定义 | 用途 |
|---|---|---|
| **A（可归因）** | ① 工作树差集（`after \ before`，`-z` 归一）② **本后端 session 观测到、且该 sha 仍是 HEAD 祖先**的提交路径（同样套 `before` 过滤） | `changed_files` / `artifacts` / `out_of_scope_files` **只用它** |
| **U（不可归因）** | (窗口树差分 − A) ∪ {其它 session 观测到的路径} ∪ {本 session 观测到但 sha 已非 HEAD 祖先的路径}，再套 `before` 过滤 | 只进 `changed_files_unattributed`：**只报告**，不归责后端、不据此判越界、不据此回滚 |

**D1′.1 归因键 = sessionID**：由插件在提交**成功**时观测 ⇒ **不猜 git 身份**
（作者 / 提交者 / 提交消息都不可作凭据：可伪造、可共享；rebase / merge 还会改写提交形态）⇒ 外部提交天然进 U。
**D1′.2 「可达」= 是 HEAD 的祖先**（不是「对象还在」）：改写历史后旧对象仍在对象库里（实测）⇒ 必须判祖先关系。
**D1′.3 不得依赖基线**：unborn HEAD（无 HEAD）时任何以 HEAD 为端点的差分都不可用 ⇒ A 只能来自观测 ⇒ **首个提交必须可见**。
**D1′.4 U 也套 `before` 过滤**：委托前就脏的路径即便被窗口内提交一并带入，也**不进 U**
（否则会误导「窗口内另有变更」）。已知漏报：同一路径「委托前脏、之后被真实修改」会被吞（**路径级**过滤的固有代价）。

### D2′ 观测面（插件 `plugins/commit-observer.ts`）

- `execute.before`：命令含 `commit` 时记该调用所在**会话目录**的 `HEAD`（前值）。
- `execute.after`：`status === "completed"` 且 `HEAD` 变了 ⇒ **发生了提交** ⇒ 记 `{sessionID, sha, paths}`。
- 观测落**仓外** `~/.local/share/opencode/commit-observations/<workRoot 哈希>.jsonl`
  （写进仓内会**自污染 diff**；仓外路径不依赖目标仓库的忽略规则 ⇒ 任何仓库都安全）。
- 归因核心 = `lib/delegate-commit-attribution.ts::attributeChanges`（**纯函数**，可单测）。

### D3′ 新增字段（契约变更 ⇒ 与消费面同 patch）

`changed_files_unattributed` / `evidence_base` / `evidence_head`（**复核用的唯一基线** ⇒ 派发方不要自己猜基线；
⚠ `prompts/front.md` 里那个 `base` 是 **verifier 的验收基线**，同名不同义 ⇒ prompt 已写明以返回值为准）。

### D4′ 已知边界（如实登记）

shell 里 `cd` 到别处再提交 ⇒ 观测不到；一次调用提交多次 ⇒ 只记末次 `HEAD`（更早的提交路径会漏）；
插件缺席 ⇒ 无观测 ⇒ 归因退化为「只有工作树差集」（= 原口径，不会更差）。

### D5′ 判别力（6 形态，真 git 仓库，非 mock）

① 既有后代分支 checkout（零新提交）② 同分支外部提交 ③ merge 既有侧线 ④ rebase/amend 改写历史
⑤ unborn HEAD 首个提交 ⑥ 委托前脏路径被一并提交 ⇒ **A 为空 / U 正确 / 首个提交可见**；
且同时断言「朴素 `rev-list` 在该形态下**会**误收」⇒ 证明夹具本身有判别力。

### D6′ 已落地的迁移面（本次同 patch）

`lib/delegate-core.ts`（接线 + 字段契约）、`lib/delegate-commit-attribution.ts`（新）、`plugins/commit-observer.ts`（新）、
`tests/delegate-commit-attribution.test.ts`（新，6 形态夹具）、`tests/config-guards.test.ts`（新 `lib/` 文件登记）、
`prompts/front.md` / `prompts/plan.md` / `prompts/build.md`（复核口径 + U 处置口径）、
`docs/dual-session-delegation.md` / `docs/front-delegate-architecture.md` / `docs/front-delegate-usage.md`（消费面）、
`docs/CHANGELOG.md`（v2.108）。

### D7′ **仍未落地**（⇒ 已签批 ADR 尚未改动，等批准）

① `ADR-delegate-delivery-evidence` D2 的 `artifacts` 口径；② `ADR-plan-delegate-engineering-session` D6 的不变式清单；
③ `ADR-plan-delegate-engineering-session` D4 的单槽论证（同篇第二处旧口径）；④ `ADR-canonical-root-normalization`
的「证据命令以 `workRoot` 为根」；⑤ `ADR-front-knowledge-capability` 的 ledger 字段契约（若 U 写进 ledger）；
⑥ `.rddf/state/adr-front-agent-redesign.md:86` 的差集检测定义；
⑦ 回滚清单 `delegate-knowledge-delivery.json` 的逐字 pin（改这些文件须同批刷新清单，否则回滚漂移守卫红）；
⑧ registry 条目与新清单声明。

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

**负面 / 代价**：① **契约变更** —— 字段集变化 ⇒ 消费面（3 份 prompt + 3 份文档）必须同批改（漏改即三方矛盾）；
② 新增一个**插件**与**仓外观测文件**（多一个需要清理的目录）；③ `artifacts` 数值口径变化（历史台账不可直接比较）；
④ U 是**新字段** ⇒ 旧 prompt 不认识时会被忽略（故 prompt 已同步）。

**风险**：① 同分支外部提交**若与本轮提交混在同一个 commit**（他人代提交）⇒ 归因到本轮 ⇒ **无法避免**（无写入者信息）；
② 观测缺失（插件缺席 / shell 内 `cd`）⇒ 退化为原口径（漏报而非误报）；③ `before` 过滤是**路径级** ⇒ 同一路径的真实后续变更会被吞。

## Verification（可勾选验收判据，前瞻）

- [ ] 后端**提交**产物（真实会话）⇒ `changed_files` 含该文件、`artifacts ≥ 1`、`outcome` 仍为 `succeeded`。
- [ ] 反例 1：委托前的脏越界文件被窗口内提交一并提交 ⇒ **不得**出现在 `changed_files` / `out_of_scope_files` / `changed_files_unattributed`。
- [ ] 反例 2：切到委托前已存在的后代分支、零新提交 ⇒ `artifacts == 0`、`changed_files` 为空、既有路径只进 U。
- [ ] 反例 3：外部提交 + 后端停在角色开场白 ⇒ `no_work_evidence == true` 且 `outcome == "unverified"`。
- [ ] 反例 4：unborn HEAD 上后端创建首个提交 ⇒ 该文件**可见**（`artifacts ≥ 1`）。
- [ ] 反例 5：后端提交 scope 外文件 ⇒ 进 `out_of_scope_files`；普通 worktree 内提交与删除文件同样可见。
- [ ] `changed_files_unattributed` 只在「窗口树差分 ⊋ A」时非空，且**不参与** `artifacts` / `out_of_scope_files` 判定。
- [ ] **迁移面同 patch 完成**：三份 prompt 的复核口径与 U 处置口径、三份消费文档、字段契约、`config-guards` 文件登记、CHANGELOG 增补。
- [ ] **批准后**再落 `docs/adr/` + registry 条目 + 回滚清单声明 + D7′ 的 8 项已签批口径修订。
- [ ] 本仓零回归：`bun test tests/` 全绿 + `bash scripts/check-upstream-anchors.sh` 全绿。
