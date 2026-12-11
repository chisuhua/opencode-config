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

