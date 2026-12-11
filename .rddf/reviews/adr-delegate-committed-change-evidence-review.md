# ADR 修订草案「交付证据纳入可归因的已提交变更」— 审稿记录

- **审稿对象**：`.rddf/reviews/adr-delegate-committed-change-evidence-draft.md`（**Draft 提案**，未入 `docs/adr/`）。
- **审查人**：oracle（独立 AI 会话，只读交叉审）｜**作者**：architect｜**判定：BLOCK（治理面）**。
- **处置**：**不落地**、**不改任何已签批 ADR**；核心论断已由作者**一手自验**（见草案 §7.1）⇒ 交用户裁决归因路径。

## 一、为什么草案不在 `docs/adr/`

`docs/adr/` 的每个文件都被回滚登记表（L2 判据 **M1**）要求「有 registry 条目 + 清单声明」，
而本篇**未获批、机制尚未落地** ⇒ `declared`（要求 watch 路径**尚不存在**）与 `proving`（要求机制**已落地**）**都不成立**
⇒ 放进去就是**撒谎的登记**（实测：放进 `docs/adr/` 立刻 M1 红）。
⇒ 暂放 `.rddf/reviews/`；**获批后**再落成 `docs/adr/ADR-delegate-committed-change-evidence.md`
并同批补 registry 条目 + 回滚清单声明（这是迁移清单的第 9 项）。

## 二、oracle 的 5 条 BLOCKER（摘要，详见草案 §7.2）

| # | 要点 |
|---|---|
| B1 | `git rev-list <base>..HEAD` 是**可达性差集**、不含创建时间/写入者 ⇒ 既有后代分支、merge/rebase 带入、同分支外部提交全部进 A ⇒ 既可能**假越界**，也可能**洗绿** `no_work_evidence` |
| B2 | `beforeSet` 只是**路径级**排除（能挡旧脏路径回流，但会吞掉同一路径后续真实变更）；且 `gitStatusPaths` 与 `rev-list/log/diff` 之间**无统一路径归一规则** |
| B3 | 规格错误：empty-tree 是 tree object（非 commit）不能作 `rev-list` 端点；root/merge/rename/delete 的路径提取未定义；`U` 的非空条件写错 |
| B4 | front 的两条复核命令**不是同一算法**；summary 未返回 `base/head`；`prompts/front.md:93` 的 `base` 是 **verifier 验收基线**（同名不同义）⇒ 可能**误责后端并回滚他人工作**；`scope_check` 恒 `ok` ⇒ 覆盖完整的错觉 |
| B5 | 迁移清单**遗漏多处现行契约**（`prompts/plan.md:94`、`prompts/build.md:700`、`adr-front-agent-redesign.md:86`、`ADR-plan-delegate-engineering-session.md:77`、`ADR-canonical-root-normalization.md:62`、`ADR-front-knowledge-capability.md:158-163`、实现两写入点与字段真源、`tests/config-guards.test.ts` 双向字段守卫、`delegate-knowledge-delivery.json` 的逐字 pin、registry/清单声明） |

## 三、作者的**一手自验**（复现 oracle 的核心论断）

脚本 `/tmp/opencode/revlist-demo.sh`：`B(=A) → feature(C,D)`，以 B 为基线，窗口内 checkout 到**既有**分支 `feature`（**零新提交**）⇒

```
git rev-list B..HEAD      ⇒ fdfcc8c D（既有提交）、6686ca9 C（既有提交）
git diff --name-only B..HEAD ⇒ c.txt  d.txt
```

⇒ 证实「`rev-list` ≠ 窗口内新建」⇒ 草案 D1.1 / D1.2 / D3#2 / D3#3 四处断言**不成立**。

## 四、结论与下一步

- **本篇暂不落地**；不恢复上一版实现（已回退，补丁留档 `.rddf/reviews/delegate-committed-files-evidence.patch`）。
- **归因路径待用户裁决**（草案 §7.3）：
  - **A′ 降级目标**：已提交变化**一律**只进 `changed_files_unattributed`（不可归因报告），不进 `artifacts` / `out_of_scope_files`
    ⇒ 杜绝假成功/假越界，**但原目标未闭合**（不得宣称闭合）。
  - **B′ session 级成功提交观测**（**可行性已验证**，推荐）：宿主有 `execute.after`（带 `sessionID` + `status`）
    ⇒ 插件可观测「本后端 session 本轮提交成功」⇒ 归因键 = sessionID（**不猜 git 身份**）⇒ 原目标可闭合；代价是新增观测点 + 状态契约 + 更大的迁移面。
- **无论选哪条**，先写最小 git 判别夹具（草案 §7.4 的 6 个形态）证明现方案在 ①②③④ 上会红。
- 重拟后需**同时**过机制面与治理面复审。

---

## 附：被否方案与 oracle 审查发现（v1）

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

---

---

# 第二轮（architect 路径）：oracle 审 v2 草案 —— **REJECT**

- **审稿对象**：`docs/adr/ADR-delegate-committed-change-evidence.md`（**Draft 落盘版**）+ 五处已签批口径的修订稿 + 回滚面登记（registry 新条目 / 组清单声明）。
- **审查人**：oracle（独立 AI 会话，只读交叉审）｜**作者**：architect｜**判定：REJECT**（其他审查档位）。
- **意图检查点**：意图已定且**无 ≥2 种合理解读** —— 用户已于 2026-12-11 拍板归因路径 **B′**（观测式归因，不猜 git 身份），并批准「切 architect 落盘」⇒ 无需再问用户；本轮只审「在给定意图下会怎么坏」。

## 一、oracle 的 BLOCKER（逐条处置）

| # | oracle 的论断 | 我方核实 | 处置 |
|---|---|---|---|
| G1 | **unborn 首提交在真实链路必然漏报**：插件 `execute.before` 取不到 HEAD 即 return（`plugins/commit-observer.ts:81-83`）⇒ 无前值 ⇒ `execute.after` 无 prev ⇒ 不记观测 ⇒ D1.3「首个提交必须可见」失效；6 形态夹具只测**纯函数**（手工造观测），**没经过插件** | **属实**（逐行核对插件与夹具） | **不在 architect 权限内修**（机制面 = builder 的写集）⇒ 写入 ADR 的「实现缺口」章（G1）+ registry 条目 notes ⇒ 路由 builder。**ADR 不签批**（Status 保持 Draft） |
| G2 | **观测未按委托窗口切片**：`readObservations` 读该 workRoot 的**全部**观测，只按 sessionID + 可达性过滤，`at` 从不参与 ⇒ resume 时上一轮提交再次进 A ⇒ `artifacts>0` ⇒ **洗绿 `no_work_evidence`**（违反 `ADR-delegate-delivery-evidence` D2.1「只看本轮」） | **属实**（`lib/delegate-commit-attribution.ts:228-251`；`lib/delegate-core.ts:2612-2618`） | 同上 ⇒ 机制缺口 G2；**决策侧**已补 D1.5（观测必须按窗口切片）；同时修掉我方 ADR 的一处**规格矛盾**：Verification 原写「U 只在树差分 ⊋ A 时非空」，而 D1 的公式含「不可达观测」⇒ 已改写（Verification 条 9） |
| G3 | **未跟踪目录折叠**：`gitStatusPathsZ` 用裸 `git status --porcelain -z`（无 `--untracked-files=all`）⇒ git 折叠成 `dir/`，提交路径是 `dir/old.txt` ⇒ `before` 过滤挡不住 ⇒ 委托前的旧文件误收进 A | **属实**（`lib/delegate-commit-attribution.ts:171-177`） | 机制缺口 G3；决策侧补 D1.6；夹具补「未跟踪目录」反例（builder 侧） |
| G4 | **「命令含 commit + HEAD 变化」不是提交成功的充分判据**：`checkout`/`reset`/`rebase` 会改 HEAD 但不产生提交（误记）；`merge`/`cherry-pick`/`am`/alias 会产生提交但文本未必含 `commit`（漏记）；`status=completed` 只表示整个 shell 调用成功 | **属实**（`plugins/commit-observer.ts:72-104`；我方在审查前已独立识别出其中的「分支切换被记成提交」形态，未识别出漏记形态） | 机制缺口 G4；决策侧补 D1.7（须以**结构化的提交事实**判定；宁可漏报不可误归因） |
| G5 | **观测分桶根不一致**：写入按**会话目录**、消费按 canonical `workRoot` ⇒ `project_dir` 为仓内子目录时读写不同桶 ⇒ 提交不可见 | **属实** | 机制缺口 G5；决策侧补 D1.8 |
| G6 | `lib/delegate-core.ts:2696-2697` 的陈旧注释（`no_work_evidence=true` 时 outcome 可能是 succeeded）与紧邻的降级实现矛盾 | 属实 | 机制面清理项 ⇒ 路由 builder |
| G7 | `readNullSeparated` 对路径 `.trim()` ⇒ 合法首尾空白文件名被改写 | 属实 | 低优先 ⇒ 登记为 G7（可选） |
| — | **五处修订的不自洽**：`ADR-front-knowledge-capability` 引用「新 ADR D3/D5」不准（ledger 契约在 **D3**，D5 是判别力）；`.rddf/state/adr-front-agent-redesign.md` 的「D2 其余条款（brief 六字段）」不准（brief 契约在 **D3**，且是**九字段**）；清单 notes 仍写「2 个机制」 | 属实 | **全部采纳并修正**：D7 表第 5 项改为「引用本篇 **D3**」；第 6 项改写为「D2 其余条款 **+ D3 的 brief 九字段契约** 继续有效」并补「该文件在状态目录 ⇒ 写集例外 + `arch-docs-init.sh --check` 对 `arch_paths` 强制要求目录（`-d`）⇒ 该例外会报 `STALE`」；清单 notes 改为「3 个机制 / 这 3 条 registry 条目」 |
| — | **arch_paths 例外登记**：`arch-docs-init.sh --check` 对每条 `arch_paths` 强制要求 `-d` ⇒ 单文件例外立即 `STALE`（未登记） | 属实 | 登记进 ADR D7 第 6 项与「后果 / 代价」章 ⇒ **该例外本身留待决策**（要么让 init/check 支持文件条目，要么把该决策记录迁入 `docs/adr/`）⇒ 因此本轮**撤回**了对 `.rddf/config/arch-docs.json` 的改动，也**撤回**了对该状态目录 ADR 的改写 |
| — | **e2e 归因结论有漏洞**：「两文件都早于 2026-11-13」不成立（class_scope 是 11-15）；「模型未产出 subagent id」是**解析器缺陷**（只匹配 `sessionID=`，实际输出 `sessionID: ses_…`）；class-scope 的 4 条失败源于 `cs_prompt` **未传 verifier 必需的 `base`**（派发在建后端前即被拒）；另有第 5 个失败点（CS-7 违反转述纪律）⇒ 「13 条全部非本批」的笼统封口证据不足 | **全部属实**（我方复核了正则与 fixture 清理逻辑） | **撤回**原表述并改为**逐用例归因**（CHANGELOG v2.109 已改写）；结论收敛为「**未发现只能由本批改动解释的失败**，但失败数与分类以 e2e 仓的逐用例归因表为准」 |

## 二、本轮实际改动（与 oracle 意见对齐后的结果）

1. **ADR 落盘为 Draft**（`docs/adr/ADR-delegate-committed-change-evidence.md`）：决策文本补 D1.5–D1.8；新增「**实现缺口**」章（G1–G7，带 `file:line`）；Verification 修正（第 4/5/7 条标注「须由插件级夹具覆盖」，第 9 条改 U 的非空条件）；D7 表标注 6 项口径修订「**待落**（机制对齐后同批）」。
2. **撤回**对 5 处已签批 ADR + 状态目录 ADR 的改写：口径修订若在机制对齐前落下，会**高估**「本轮」语义（当前 A 未按窗口切片）⇒ 属「撒谎的登记」⇒ 改为在 ADR 的 D7 表登记待落清单。
3. **撤回**对 `.rddf/config/arch-docs.json` 的例外登记（`--check` 会假红，且例外方案本身待决策）。
4. **回滚面**（M1/M2 要求的登记面，随 ADR 同批）：registry 新增 `delegate-commit-attribution`（`proving`，notes 记录 7 处缺口）；组清单 `delegate-knowledge-delivery` 的 `adr_related` / `retire[]` 同步 + notes 计数修正 ⇒ 清单内容实质改动 ⇒ 按 ADR D5 撤 `last_drill`、三条相关条目退 `proving` ⇒ 同批 drill 后回填。
5. **e2e 归因**改为逐用例（CHANGELOG v2.109）。

## 三、未闭合项与下一步（路由）

- **未闭合**：机制缺口 **G1–G5**（+ G6/G7）属**机制面**（`lib/**`、`plugins/**`）⇒ **builder 的写集** ⇒ architect 不得单方面改 ⇒ 路由 builder（改动清单见 ADR「实现缺口」章）。
- **critic 轮次未用**：按「oracle 先于 critic」且 oracle 判 REJECT ⇒ critic 留待机制修复 + oracle 复审闭合后再跑（预算：critic 1 轮 + 复审 1 轮）。
- **签批条件**：机制缺口闭合 + oracle 复审确认闭合 + critic 通过 ⇒ ADR 转 `Accepted`，并把 D7 的 6 处口径修订**同批**落下（此时它们陈述的语义才与实现一致）。

---

# 第三轮：oracle 复审判 **REJECT** ⇒ 追加三条阻断，已修

## 实现缺口的闭合记录（oracle 第 1 轮 REJECT ⇒ 已修）

oracle 的 7 条论断**逐条核实后全部属实**，已按下列方式闭合（G1–G5 + G6/G7）：

| # | 缺口 | 闭合方式（`file:line`） | 判据 |
|---|---|---|---|
| G1 | unborn 首提交在真实链路漏报 | 插件取不到 HEAD 时**再判是不是仓库**（`git rev-parse --git-dir`）⇒ 是仓库 ⇒ 记 `head=null` 前值（`plugins/commit-observer.ts:121-127`） | 插件级夹具「unborn 仓的**首个提交**必须被观测」 |
| G2 | 观测未按委托窗口切片 | 新增**窗口游标**（观测文件字节偏移）：派发前取一次（`lib/delegate-core.ts:2524`），归因只读游标之后的行（`lib/delegate-core.ts:2620`、`lib/delegate-commit-attribution.ts` 的 `observationWatermark` / `readObservations(workRoot, fromOffset)`） | lib 级夹具「上一轮产物不进本轮 A ⇒ 本轮 artifacts 归零」 |
| G3 | 未跟踪目录折叠 | 采集加 `--untracked-files=all`（`lib/delegate-commit-attribution.ts` 的 `gitStatusPathsZ`） | lib 级夹具「未跟踪目录里的文件**逐个**出现」+「委托前的未跟踪目录文件被一并提交不得回流」 |
| G4 | 观测判据不充分 | 不再按命令文本过滤；改用 **reflog 动作**（`plugins/commit-observer.ts:142-152`），reflog 不可用时退化为 committer 时间窗 | 插件级夹具：`checkout` / `reset --hard` / 失败提交**不**产生观测；`merge`（文本不含 commit）**要**产生观测 |
| G5 | 观测分桶根不一致 | 分桶键统一为 **canonical workRoot**（`plugins/commit-observer.ts:154`，复用 `lib/delegate-core.ts::canonicalRoot`） | 插件级夹具「子目录会话 ⇒ 观测落在仓库根的桶」 |
| G6 | 陈旧注释 | `lib/delegate-core.ts` 的 summary 注释改为「outcome **已被改写成** `unverified`」 | — |
| G7 | 路径 `.trim()` | 采集不再 trim（`lib/delegate-commit-attribution.ts` 的 `readNullSeparated` / `gitStatusPathsZ`） | lib 级夹具「含首尾空格的文件名原样保留」+ 插件级同款 |

⚠ **G1–G5 不是「报告噪声」**（oracle 判定，已采信）：G1 使 D1.3 的硬判据在真实链路失效，
G2 会**洗绿** `no_work_evidence`（本篇要消除的静默失败）⇒ 不得以「登记为已知边界」代替修复。

### 第二轮复审追加的三条阻断（oracle 复审判 REJECT ⇒ 已修）

| # | 阻断 | 闭合方式（`file:line`） | 判据 |
|---|---|---|---|
| H1 | **fast-forward 会把既有提交误归本后端**：`merge`/`pull`/`rebase` 一律当「产生提交」，而 fast-forward **只把 HEAD 移到既有提交** ⇒ 该既有提交满足「own + reachable」⇒ 进 A ⇒ 违反「既有侧线提交不得进 A」。且原 merge 夹具**默认就是 fast-forward** ⇒ 反而把错误语义钉进了夹具 | ① reflog 动作排除 `…: Fast-forward`（`plugins/commit-observer.ts` 的 `FAST_FORWARD_REFLOG`）；② 叠加 D1.7 的**首父**判据（新 HEAD 的第一父必须 == 调用前 HEAD ⇒ fast-forward 目标的首父是更早的基点 ⇒ 排除）；③ **夹具改写**：fast-forward 用例改为**断言不产生观测**，另建 `--no-ff` 真合并用例 | 插件级夹具「fast-forward 的 `merge` ⇒ 不得被观测」+「真合并（`--no-ff`）⇒ 要被观测」 |
| H2 | **HEAD 前后值 + 最后一条 reflog 不具备调用级因果性**：外部会话/用户在调用窗口内提交 ⇒ HEAD 变化 + `commit` reflog ⇒ 该提交被记到**本 session** 名下 ⇒ 冒名 | 判据收紧为**四条同时成立**（D1.7）：动作 ∧ 首父 ∧ 时间窗 ∧ 路径非空；并把时间窗收窄到「**调用末尾**的一段窗口」⇒ 长耗时调用期间的外部提交被压出窗口。⚠ **残余仍不可判**（外部进程恰在窗口内、以调用前 HEAD 为父创建 ⇒ 与本调用创建的提交**完全同形**）⇒ 已登记为**已知边界**（D1.7 + 后果章），**不假装闭合**；要消除它必须换证据通道（另案） | 插件级夹具「外部进程在窗口内提交 ⇒ 记录为观测（**残余登记**）」——把该形态钉成可执行事实，将来换归因通道时会立刻变红 |
| H3 | **字节偏移被当 UTF-16 下标用**：`observationWatermark()` 给的是**字节数**，`readObservations()` 却按 JS 字符串下标 `slice` ⇒ 观测文件含非 ASCII（每条都存 `workRoot`，路径也可能是中文）时**错位** ⇒ 当前轮观测被整段跳过 | 改用 **Buffer** 读文件并 `subarray(byteOffset)` 后再 UTF-8 解码（`lib/delegate-commit-attribution.ts` 的 `readObservations`） | 插件级夹具「Unicode 历史游标 ⇒ 本轮仍只返回新观测」 |

⚠ 另修两处**实现缺口之外的残留**：① **merge commit 的路径集恒为空**（`git show` 对 merge 走合并 diff，默认输出空）
⇒ 合并提交永远观测不到 ⇒ 改为按「与**第一父**的差分」取路径（`lib/delegate-commit-attribution.ts` 的 `gitCommitPaths`）；
② 插件的**会话目录缓存**是永久的（session move 后会写进旧目录的桶 ⇒ 与消费侧口径错位）⇒ **取消缓存**，每次调用重新取目录。


### 复审判定的逐条处置

| # | oracle 的论断 | 处置 |
|---|---|---|
| G1 / G3 / G5 / G6 / G7 / 文档①②③④ / e2e | （第 1 轮的论断） | **已闭合**（见上表） |
| H1 | fast-forward 把既有提交误归本后端；原 merge 夹具默认就是 fast-forward ⇒ 把错误语义钉进了夹具 | **已修**：reflog 排除 `…: Fast-forward` + 叠加「首父 == 调用前 HEAD」判据；**夹具改写**（fast-forward ⇒ 断言不观测；另建 `--no-ff` 真合并 ⇒ 断言观测） |
| H2 | HEAD 前后值 + 最后一条 reflog 不具备**调用级因果性** ⇒ 外部提交被冒名 | **部分修 + 残余登记**：判据收紧为**四条同时成立**（动作 ∧ 首父 ∧ 时间窗 ∧ 路径非空），时间窗收窄到「调用末尾窗口」⇒ 长耗时调用期间的外部提交被压出窗口。⚠ **残余不可判**（外部进程恰在窗口内、以调用前 HEAD 为父创建 ⇒ 与本调用创建的提交**完全同形** ⇒ git 不记录写入者/进程）⇒ 已登记进 ADR 的 D1.7 / D4 / 后果章，并加了**残余登记夹具**（把它钉成可执行事实 ⇒ 将来换归因通道时会立刻变红）。⇒ **是否接受该残余、或改为收窄 A（放弃提交归因 ⇒ 等价 A′，原目标不闭合）⇒ 交用户裁决** |
| H3 | 字节偏移被当 UTF-16 下标用 ⇒ 非 ASCII 观测文件错位 ⇒ 本轮观测被整段跳过 | **已修**：改用 **Buffer** 读 + `subarray(byteOffset)` + UTF-8 解码；加 Unicode 游标夹具 |

⚠ 另修两处残留：**merge commit 的路径集恒为空**（`git show` 对 merge 走合并 diff，默认空）⇒ 改按「与第一父的差分」取；
插件的**会话目录永久缓存**（session move 后写进旧桶）⇒ **取消缓存**。

### 预算与后续

- oracle 已用 **2 轮**（第 1 轮 REJECT + 第 1 次复审 REJECT）⇒ 按 §评审预算，**第 3 轮须用户明确批准**。
- critic 轮次**未用**（顺序要求 oracle 先于 critic）⇒ 待 oracle 闭合并获批后使用。
- ⚠ **未闭合**：H2 的残余（外部提交冒名）**不是**「登记即可」—— 它要么换证据通道（另案），要么把 A 收窄（放弃提交归因）⇒ **用户裁决**。

---

# 第四轮：oracle 三审（闭合验证）—— **APPROVE**

- **审查人**：oracle（只读静态核验）｜**作者**：builder｜**判定：APPROVE**（其他审查档位）。
- **依据**：用户在 2026-12-11 批准**第 3 轮 oracle 复审**（预算已用满 2 轮 ⇒ 须用户批准）。
- **H1 已闭合**：fast-forward 由 reflog 文本（`…: Fast-forward`）排除 + 首父/时间窗/路径非空判据；
  夹具双向钉住（fast-forward **不**观测 / `--no-ff` 真合并 **要**观测，且真合并实测了「按第一父取路径」的修复。
- **H2**：用户拍板**接受并登记** ⇒ 实现与 ADR 都承认该残余不可判（git 不记录写入者/进程），
  单槽只减少受管后端并发、**不被描述成**能排除用户或其他进程 ⇒ 边界未夸大；
  残余夹具**明确断言当前会记录**（而非伪装成已防止冒名）⇒ 将来换归因通道时会立刻变红。
  ⚠ oracle 指出残余**经 A 集传导**到 `artifacts` / `out_of_scope_files`（不只是无害的误登记）⇒ ADR 后果章已按此措辞。
- **H3 已闭合**：水位取**文件字节数**，读取侧改 **Buffer + `subarray(byteOffset)` + UTF-8 解码** ⇒ 单位一致；
  Unicode 历史后追加第二轮的夹具直接覆盖原错位形态。
- **五处修订的核心口径与实现一致**：`artifacts` = `|A|`（`changed` → `summarizeDelivery`）；
  D2.1 的**消息切片**与**提交观测水位**是两条独立窗口、均已接线（不存在「消息只看本轮、产物却继承历史」的断裂）；
  U 只进 summary、**不进** ledger 登记对象。

## oracle 三审的三处措辞校准（已随收口批处理，不另开复审）

1. **「首父判据排除 fast-forward」过强** ⇒ fast-forward 的排除**实际依赖 reflog 动作**（目标提交的首父恰好
   就是调用前 HEAD 时首父判据会通过）⇒ 已改 `plugins/commit-observer.ts` 与 `lib/delegate-commit-attribution.ts`
   的注释（**不普遍排除 fast-forward**），ADR 的 D1.7 相应保留「动作判据是 fast-forward 的排除点」。
2. **D1.7 的「四条同时成立」应限定为正常路径**：reflog 不可用 ⇒ 跳过动作判据 ⇒ **误归因面相对增大**
   （首父与时间窗仍保留）⇒ 已改 ADR D1.7 与 D4 的措辞（原文写「更易漏报」，方向不准）。
3. **`ADR-canonical-root-normalization.md` 的分桶措辞**：HEAD 在**会话目录**取，但**分桶键必须显式 canonical 化**
   ⇒ 否则才会读写不同桶 ⇒ 已改该篇 D2 表的表述。

---

# 第五轮：critic（arch 档）—— **REJECT / mergeable: no / scope_exceeded: true** ⇒ BLOCKER 已闭合

- **审查人**：critic（arch 档，只读）｜**作者**：builder｜**判定：REJECT**（1 条 BLOCKER + 2 条 SHOULD_FIX + 3 条 NITS）。
- **预算**：critic 第 **1** 轮（每 change 2 轮）；BLOCKER 闭合后允许 1 次复审。

## BLOCKER-1（已闭合）：消费面纪律未落盘，而 D6/Verification 把它记为「已满足」

| 项 | 内容 |
|---|---|
| critic 的论断 | 本篇 D3 定「**越界结论只认 `out_of_scope_files`**」，但三份 prompt 与三份消费文档里**没有这句话**（实测：6 个文件 `grep` 命中 0）；而 D6 / Verification 把「迁移面已落」当事实 ⇒ **决策与自称已落的迁移面自相矛盾**。且树差分 T 里还有**第三类路径**（委托前就脏、窗口内被提交）——被 `before` 过滤**同时排除在 A 与 U 之外**、**只出现在 raw diff 里** ⇒ 按 prompt 逐字执行即**假越界**（正是 `adr-front-agent-redesign.md` 当年修掉的形态）。另：`ADR-canonical-root-normalization` D2 把树差分写进「越界检测」的来源而未限定用途 ⇒ 与 D3 冲突且未走修订流程 |
| 核实 | **全部属实**（6 个文件的 grep 命中率 0；`lib/delegate-commit-attribution.ts` 的 attributable/unattributable 两条过滤确实让该类路径三类都不出现） |
| 闭合 | ① **六处消费面**逐字写入两条纪律（`prompts/{front,plan,build}.md` + `docs/dual-session-delegation.md` + `docs/front-delegate-{usage,architecture}.md`）；② **机判守卫 `AC21c`**（`tests/config-guards.test.ts`）：6 个消费面 × 2 条纪律 ⇒ prose 纪律有了落点，下次改 prompt 再漂会红；③ `ADR-canonical-root-normalization` D2 的用途标签限定为「**采集**（`artifacts` 计数 + 越界**证据**采集）」+ 注明「不得直接据此判越界」；④ ADR 的 D3 在 Verification 里补消费面判据（第 14 条） |
| 判据 | `bun test tests/config-guards.test.ts -t AC21c`（1 pass / 34 expect） |

## SHOULD_FIX（已随本批做）

1. **Status 行滞后**（仍写「审稿未闭合 —— oracle 判 REJECT（4 处机制面缺口，见「实现缺口」章）」，
   而该章已在 `18ed8ee` 后删除 ⇒ 元数据与事实不自洽 + 悬空引用）⇒ 已改为 **Accepted**（含审稿轮次摘要，
   版本史指针指向本审稿报告）。
2. **后果 ⑤ 已失效**（原写「本篇暂不签批 ⇒ 口径不一致的窗口继续存在」）⇒ 改为「ADR 文本**不可回退**
   ⇒ 退役时五篇已签批 ADR 的引用成为**悬空教学指针** ⇒ 按 `.rddf/rollback/README.md` 的「死教学」登记法留痕」。

## NITS（处置）

1. `registry` 的 `delegate-commit-attribution` notes 里「机制面有 7 处已知缺口…本条目保持 `proving`」已过期
   （条目现为 `active`）⇒ **保留为留痕，但追加状态**（见本批 registry notes 更新；`notes` 不参与机判）。
2. `Parent` 字段语义（该字段惯例是「上位决策记录」，本篇填的是「修订对象列表」）⇒ 维持现状并在
   本篇 D7 表里以「修订对象」列表达（避免为一个字段语义引入新行而撑大元数据头）。
3. `.rddf/state/adr-front-agent-redesign.md` 的单文件例外（`--check` 会报 STALE）⇒ 已在本篇 D7 #6 登记为后续项 ✓。

## scope_exceeded: true（登记为 backlog，不返工）

- `.rddf/rollback/governance-paths-config.json`（2 处 find 锚点陈旧）、
  `role-class-write-set.json`（1 处）、e2e 仓 13 条运行时失败（已逐用例分类）⇒ **本批范围外的存量漂移**，
  按 critic 的 `scope_exceeded` 规则**不进返工队列**。

---

# 收口记录（2026-12-11）

| 项 | 结论 |
|---|---|
| 最终 Status | **Accepted**（用户批准 B′；oracle 三轮 + critic 两轮；0 未闭 BLOCKER） |
| oracle 轮次 | 1（判据）→ 2（复审）→ 3（闭合验证，用户批准后）：**APPROVE** |
| critic 轮次 | 1（arch 档）：REJECT（1 BLOCKER）→ 2（复审）：**APPROVE_WITH_CONDITIONS / mergeable: yes / 0 BLOCKER** |
| SHOULD_FIX 处置 | 全部按 critic 复审意见修掉（Status 瘦身 / D3 补第三类路径 / Verification 14 对齐 / canonical-root §2 与元数据自侧修订 / `AC21c`→`AC30` 消除同名不同义 / 两份清单登记「撤销该判据」的已知收窄 / registry notes 过期标注 / `adr-front-agent-redesign.md:218` 订正） |
| 判据可核 | `AC30` 有判别力反证（弱化纪律句 ⇒ 红）；`plan-delegate` 的 maxLen +202 = 纪律行长度（201 + 换行）⇒ 基线是重新实测对齐 |
| 演练 | 三份清单（隔离副本，基线 `7efbaf2`）全 PASS（0 fail / 0 problems）⇒ `last_drill` 已回填、registry 17 active / 0 proving |
| 零回归 | `bun test tests/` 1671 pass / 1 skip / 0 fail；`check-upstream-anchors` 31/31 |

## 仍未闭合 / 待他人补的项（如实登记，不静默留尾巴）

1. **`backlog:` 指针悬空**：`.rddf/improvements/delegate-committed-change-evidence.md` **尚未创建**
   （创建 improvement 是 **planner** 的写集）⇒ 本 ADR 的「关联 change」行已显式写明「指针待 planner 补建后回填」，
   **不伪造指针**。⇒ 下一手：planner 阶段补建 improvement 草稿 → 回填 ADR 的 change 指针与 AC 映射（Verification 1–16）。
2. **Verification 16 条保持前瞻形态（未勾选）**：ADR 的 Verification 章按契约是**前瞻判据**、不是实测日志；
   其中已由自动化判据覆盖的条目（反例 1/5/6/7/8、消费面纪律、零回归）已在正文里注明对应的测试文件
   ⇒ **勾选动作留给 verifier 阶段**（立项后的 change 验收），不在本批代勾。
3. **端到端实证缺口**：「delegate 摘要的 `changed_files` 里出现**已提交**产物」这条真实链路，**仍未**在真实委托中验收
   （D5 的「实证边界」章已登记；ADR Verification 第 1 条保持未勾选）⇒ 下一手：一次真实 RG-7 复跑（含 resume 第二轮零工作）。
4. **`arch-docs-init.sh --check` 与 `.rddf/state/adr-front-agent-redesign.md` 的单文件例外**
   （D7 #6 已登记为后续项）：目前由 builder 落盘该文件的修订；若 architect 后续需再改它，须先让
   init/check 支持**文件条目**（或把该决策记录迁入 `docs/adr/`）。
5. **e2e 仓的 13 条运行时失败**：已改为逐用例归因（过期断言 / fixture 污染 / 解析器缺陷 / `cs_prompt` 缺 `base` /
   CS-7 转述纪律）⇒ **另开对齐批**处理，不在本批范围。
6. **存量锚点漂移（本批范围外）**：`governance-paths-config.json`（2 处）、`role-class-write-set.json`（1 处）的 find
   在 HEAD 上已失配 ⇒ 记 backlog，不在本批返工。

---

# 第六轮：元数据回填（ADR 完成标志第 4 条）—— oracle 判 REJECT ⇒ 已按意见修正

- **触发**：planner 于 `0b0f56a` 创建 `.rddf/improvements/delegate-committed-change-evidence.md` ⇒ 本篇
  「关联 change」行原写的「该 improvement 草稿目前不存在」**成假陈述**；「AC 映射」行仍写「待立项」。
  按 ADR 完成标志第 4 条（尚未立项 ⇒ 登记 backlog；立项后回填指针与 AC 映射）做**元数据回填**。
- **修订分类（举证）**：两行均为**元数据表格行** ⇒ 按 `prompts/build.md` 的判例**不满足**「描述性措辞」豁免
  （豁免要求「不动表格行」）⇒ 举证责任在修订者 ⇒ 仍送 oracle（并依其结论升级为需 critic）。

## oracle 的三条论断（逐条核实 + 处置）

| # | oracle 的论断 | 核实 | 处置 |
|---|---|---|---|
| 1 | **`0b0f56a` 被误归入「机制面已实现」的 commit 列表** —— 它只新增 improvement 文件，不含机制代码；improvement 自己也写「8 个 commit」 | **属实**（`git show --stat 0b0f56a` ⇒ `1 file changed, 131 insertions(+)`，只新增该文件） | **已修**：commit 列表收回到 8 个**机制代码** commit；`0b0f56a` 改为挂在「**improvement 草稿已落盘**（`0b0f56a`，只新增该文件、不含机制代码）」之后 |
| 2 | **V7 的映射不完整** —— ADR V7 还含「普通 worktree 内提交与删除文件同样可见」，improvement 的 AC7 只保留了「提交 scope 外文件」 | **属实**（ADR `:194` vs improvement AC7） | **ADR 侧**：在「AC 映射」行**显式登记该映射缺口**（「待 planner 补齐」）；**improvement 侧补 AC7 属 planner 写集** ⇒ 不在本轮（architect）做，已列入本记录「待办」 |
| 3 | **「经 metis 审查追加」缺凭据** —— improvement 只有结果标签，没有 metis 六节；规则是「**无载体 = 未审**」 | **属实**（我确曾跑 metis 并拿到六节，但**未把六节落进 improvement 头部**） | **ADR 侧**：删去「经 metis 审查追加」的来源断言，改为「**后置追加的判据**」（不写成已证实事实）；**补载体属 planner 写集** ⇒ 列入待办 |

## 其余核对（与 oracle 一致）

- 状态字符串逐字一致；`已闭合` 命中 partial 词表、不会被判 terminal ⇒ **partial 与「机制已落地」不矛盾**
  （partial 表达的是 AC1 等验收残项仍开放，不是机制未实现）。
- 本篇 Verification 确为 **16 条**；improvement Acceptance 确为 **AC1–21**；AC17–21 的五个主题逐项一致。
- 「16 vs 21」的不对称已在 AC 映射行写清（来自 improvement 侧新增 5 条，不是任何一侧缺条）。

## 待办（跨写集，本轮做不了）

| # | 待办 | 归属 | 说明 |
|---|---|---|---|
| 1 | **补 improvement 的 AC7**：加回 V7 的后半（「普通 worktree 内提交与删除文件同样可见」）及其证据/补法 | **planner** | `architect` 不得写 `.rddf/improvements/**` |
| 2 | **补 metis 六节的落盘载体**：写进 improvement 头部「metis 结论」段（planner 写集不含 `.rddf/reviews/` ⇒ 载体是 improvement 本身） | **planner** | 在此之前，「经 metis 审查」**不得**被当作已证实事实（本轮已从 ADR 删除该断言） |
| 3 | **improvement「已知未闭合」第 3 项的闭合记录**：该项现仍写「ADR 元数据待回填」⇒ 本轮已回填 ⇒ 须追加闭合记录（不改写历史判定原文） | **planner** | 同上 |
| 4 | **critic 复审** | **须用户批准** | oracle 指出：本批改的是表格行 ⇒ 不满足描述性豁免 ⇒ 需 oracle→critic；而该 ADR **critic 已用 2 轮** ⇒ 第 3 轮须用户明确批准（评审预算） |

