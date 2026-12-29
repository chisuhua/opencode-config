---
description: 从 GitHub issue 补全改进提案 —— 派发工程会话把 CI 占位稿填成可评审稿
agent: plan
---

把「GitHub issue → 改进提案（`.rddf/improvements/<name>.md`）」**派发**到目标仓的工程会话执行。

**issue 模式下本命令自己不写稿**：它只做四件事 —— 确认 issue 存在、判定完成度、组 brief、派发。
真正补全在被派发的会话里做（**那里才有 LLM**：CI 那条 `issue-auto-handler` 链路没有 LLM，
只能产出 `_待 brainstorm 填写 (上游 issue: …)_` 这类占位稿，而占位稿**能过** brainstorm 硬门禁
—— 门禁只查结构不查内容 ⇒ 空壳稿进了待审池却没人补）。

⚠ **issue 模式下本通道只补全「CI 已建的占位稿」**，不新建稿：
上游 CI 在**远端**建占位稿并 push；本通道在**本地**把它补全 ⇒ 产物是**本地未提交**的草稿，
由用户审阅后自行提交。远端在用户提交前仍是占位稿 ⇒ **不在 issue 上发「已就绪」评论**（会误导）。

**用法**：

| 形式 | 含义 |
|---|---|
| `/issue-to-improvement <owner/repo>#<N>` | 已存在的 issue（`repo` 省略 ⇒ 默认 `chisuhua/rdd-workflow`） |
| `/issue-to-improvement --issue <N> --repo <owner/repo> --project-root <dir>` | 显式给全三个参数（headless 入口用这个形式） |
| `/issue-to-improvement --candidates <path.md>` | 候选清单模式：逐条分类 → 本仓在**当前会话**起草 / 其它仓提 issue（+ 后续走 issue 模式补全） |
| `/issue-to-improvement --dry-run …` | 只解析与预演：不派发、不写盘 |

---

## Step 1 — 解析参数

| 参数 | 缺省 | 解析优先级 |
|---|---|---|
| issue 号 | 必填（或走 `--candidates` 模式） | — |
| `owner/repo` | `chisuhua/rdd-workflow` | — |
| 目标仓 checkout 绝对路径 | ① 调用方 prompt 显式给定的绝对路径 ② 按 `.rddf/config/workspace.json` 的 `repos[]`（`url` 精确匹配 `owner/repo` ⇒ `canonical_path`） | 仍解析不到 ⇒ **交互会话**才 `question` 问用户；**headless / 无人值守禁止调 `question`** ⇒ 直接报失败并停 |

⚠ `canonical_path` 为 `"."`（= 本仓自身）或空的条目**不作为目标仓** ⇒ 这类仓用本命令会解析失败 ⇒ 显式给 `--project-root`。

## Step 2 — 确认 issue 存在

```bash
gh issue view <N> --repo <owner/repo> --json number,title,url
```

⚠ **只取 number / title / url，不要取 `body`** —— issue 正文由被派发的后端自己去取。
编排方把全文读进来会白烧上下文、拖慢派发（实测：取全文的 plan 会话 400s 还没派发出去）。

`gh` 未登录 / issue 不存在 ⇒ **报出来并停**，不要用占位内容继续。

## Step 2.5 — 找稿并判定完成度（五态，**每态都绑定本 issue `<N>`**）

先**精确**找出本 issue 的稿（⚠ 子串匹配会把 `issue_ref: 150` 误当成 `issue_ref: 15` ⇒ 必须行首整数值）：

```bash
grep -rlE '^issue_ref:[[:space:]]*<N>[[:space:]]*$' "<project_root>/.rddf/improvements/" --include='*.md'
```

再取该稿 `<file>` 的三个信号：

```bash
BASE_REF="$(git -C "<project_root>" symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null || echo origin/master)"
grep -nE '(_待 brainstorm (填写|确认)|WHEN _|THEN _|MUST( NOT)? _|SHOULD _|- \[ \] _)' "<file>"
bash "<project_root>/skills/rdd-workflow-brainstorm/scripts/pre_create_brainstorm_check.sh" "<file>" --project-root "<project_root>"
git -C "<project_root>" diff --quiet "$BASE_REF" -- "<file>"; echo $?   # 0 = 本地未改（= CI 原样占位稿）
```

| 态 | 判据（**全部绑定 `<N>`**） | 走向 |
|---|---|---|
| **A. 未补全的占位稿** | 找到本 issue 的稿 **且** 有占位符 **且** 本地**未修改**（与 `<BASE_REF>` 一致） | **派发**（Step 3）—— 后端就地补全这一篇 |
| **B. 已补全** | 找到本 issue 的稿 **且** **无占位符** **且** 门禁 exit 0（**无论本地是否已修改** —— 含「补全稿已 commit 并 push 上游」的重跑场景） | **不派发** ⇒ 直接 Step 4，末行 `DELEGATED_SESSION: skipped-complete`（附未提交清单：产物是本地未提交草稿，等用户审阅提交） |
| **C. 半截稿** | 找到本 issue 的稿 **且** 有占位符 **且** 本地**已修改**（可能是被截断的后端留下的） | **不派发**（避免在半截稿上叠加）⇒ 报「目标仓有未完成的本地改动」+ 两个处置选项（① `git restore` 该路径回到 CI 占位稿后重跑 ② 人工审阅现状后决定） |
| **D. 无稿** | **找不到**本 issue 的稿 | **不派发** ⇒ 末行 `DELEGATED_SESSION: none` + 原因「无占位稿（CI 未建 / 本地未同步）」+ 提示 `git pull` 同步上游 CI 建的占位稿后重跑 |
| **E. 别的 issue 的稿有本地改动** | 存在**其它** `issue_ref` 的稿且本地已修改 | **不影响本 issue** ⇒ 继续按 A–D 判定本 issue 的稿；但报告里要点名（防串号） |

⚠ **A–D 必须全部绑定 `<N>`** —— 否则会把**上一个 issue** 的已补全稿当成本 issue 的「已补全」⇒
末行 `skipped-complete` ⇒ 机器链把「没做的事」报成「已交付」。

⚠ 本步**只读**：状态/评论的补齐交给后端做 —— 编排方 `plan` 的 `edit` 白名单不含
`.rddf/improvement-suggestions.md`（落 `*: ask`），headless 无人审批 ⇒ 写不成。

## Step 3 — 派发工程会话

用 `delegate` 工具。**字段名照抄下面这份 brief**（不要改名、不要漏字段）：

⚠ `role_class` 只对**工程会话**（`agent=build`）有效 —— 只读 agent（explore / librarian / oracle …）是知识会话，
带 `role_class` 会被后端拒（"知识 session 不接受 role_class"）。本命令要写文件 ⇒ 必须 `agent=build`。

⚠ **`plan_ref` 必填**：派发方是 `plan` 且派的是可写实施的工程会话时，运行期会校验 `plan_ref`
（`required: callerAgent === "plan" && kind === "engineering"`，空值直接抛错；且指向的文件必须**真实存在**）。
本命令的 `plan_ref` = **占位稿相对 `project_dir` 的路径**（`.rddf/improvements/**` 在 accepted roots 内）
⇒ 这也是本通道**只能补全已存在占位稿、不能新建稿**的原因。

⚠ **调用前把 brief 里所有 `<N>`、`<owner/repo>`、`<project_root>`、`<file>`、`<plan_ref>` 全部替换成本次实际值**，
传给工具的字符串里不得残留任何 `<…>` 占位符。

- `project_dir`: 目标仓 checkout 绝对路径
- `agent`: `build`
- `role_class`: `builder`
- `plan_ref`: 占位稿相对 `project_dir` 的路径（如 `.rddf/improvements/<slug>-i<N>.md`）
- `scope`: `[".rddf/improvements", ".rddf/improvement-suggestions.md"]`
- `goal`: 产出 1 份可进 rdd-planner 评审的改进提案（占位符清零、硬门禁过、metis 结论已写入、已注册待审；**产物只留本地未提交**）
- `task`: 见下方 brief 正文
- `acceptance`: 见下方 brief 正文
- `constraints`: 不得 commit / push；不得改 ADR、openspec change、既有 improvement、`.rddf/state/**`；不得实施该提案；不得碰目标仓以外的任何仓；不得在 issue 上发表评论

**最高优先级约束（覆盖简报执行要求里的 commit 条目）**：任何情况下都**不得**执行 `git add` / `git commit` / `git push`
—— 产物只留在本地工作树，由用户审阅后自行提交。

**类消歧（写进 brief，避免后端按「改进稿不是代码」自行停手）**：本任务的产物是**改进提案草稿**
（非代码实现），**明确授权**用 `edit` / `write` 写 `scope` 内的两个路径；本简报**未授权**改其它任何路径。

<details>
<summary>brief 正文（task / acceptance）</summary>

**task**

```
你在 <project_root>（rdd-workflow 系仓）里**就地补全**一篇已存在的改进提案占位稿。

占位稿路径（相对 project_root）：<plan_ref>
它由上游 CI 的 issue-auto-handler 创建，内容全是占位符；frontmatter 里有 issue_ref: <N> / gh_repo: <owner/repo>。

1) 取原文：gh issue view <N> --repo <owner/repo> --json number,title,body

2) 先判幂等：grep -nE '(_待 brainstorm (填写|确认)|WHEN _|THEN _|MUST( NOT)? _|SHOULD _|- \[ \] _)' <plan_ref>
   - 还有占位符 ⇒ 继续第 3 步补全
   - 没有占位符 ⇒ **正文一个字都不要改**，直接跳到第 6 步做收尾

3) 补全（你就是 LLM）：
   逐段把占位符替换成真内容。**保留原有章节结构**（含 `## 技术约束`），frontmatter 的 issue_ref / gh_repo 不动。
   - 依据 = issue 正文 + 本仓现状（读 .rddf/ 与相关代码；**不许凭空写**）
   - `**主题**:` 逐字取自 `.rddf/roadmap/phases/*.md` 或 `.rddf/roadmap/features/*.md` 中**行首 `主题:`** 的值
     （判定口径同 pre_create_brainstorm_check.sh）；**找不到就如实写「无匹配主题」，不要自造**
   - `## Acceptance` ≥3 条**具体可判定**条目（能勾 / 能跑一条命令），不许留空

4) 校验：bash skills/rdd-workflow-brainstorm/scripts/pre_create_brainstorm_check.sh <plan_ref> --project-root .
   必须退出码 0（过门禁 = 结构齐；内容质量由 rdd-planner 评审把关）。

5) metis 审查（按本仓角色矩阵：新建 / 大改 improvement 须过 metis 1 轮）：
   调 metis subagent 做 1 轮改进稿审查，把 6 节结论写进该稿头部的 `## metis 结论` 段。
   ⚠ metis 是**后台**子会话，结果可能**晚于你本回合结束** ⇒ 若本回合结束时结果还没到，
     **不要**把该段留空就交差：明确报告「metis 未到」+ 给出 metis 的 session id
     （编排方会 `resume_session` 续接你补写）。

6) 收尾（幂等）：
   - `.rddf/improvement-suggestions.md` 里该稿对应行的状态改成 `待审`（已是 `待审` 就不动）
   - **不要在 issue 上发评论**（本通道只产本地草稿，远端仍是 CI 占位稿 ⇒ 公开「已就绪」会误导）

7) 报告：稿路径、门禁结果、`## metis 结论` 段是否写入、改了哪些文件（相对 project_root）。
```

**acceptance**

```
1. `<plan_ref>` 存在，且**仍是同一篇**（没有新建第二篇 `-i<N>` 稿）
2. 该稿不含任何占位符：`_待 brainstorm 填写` / `_待 brainstorm 确认` / `WHEN _` / `THEN _` / `MUST _` / `MUST NOT _` / `SHOULD _` / `- [ ] _`
3. `## Acceptance` ≥3 条，每条非空且非占位
4. `bash skills/rdd-workflow-brainstorm/scripts/pre_create_brainstorm_check.sh <plan_ref> --project-root .` 退出码 0
5. 该稿头部有 `## metis 结论` 段
6. `.rddf/improvement-suggestions.md` 该行状态为 `待审`
7. **未在 issue 上新增评论**
8. 改动只落在 `.rddf/improvements/` 与 `.rddf/improvement-suggestions.md`（`out_of_scope_files` 为空）
9. `evidence_base == evidence_head`（窗口内没有发生 commit）
```

</details>

## Step 3.5 — 交付自愈（`## metis 结论` 段缺失 ⇒ 续接后端会话）

派发返回后**必须**核实稿头部有没有 `## metis 结论` 段：

```bash
grep -q '^## metis 结论' "<project_root>/<plan_ref>"
```

- **有** ⇒ 交付成立 ⇒ 进 Step 4，末行 `DELEGATED_SESSION: <session id>`。
- **没有** ⇒ 后端在 metis 子会话的结果到达前就结束了回合（metis 是**后台**子会话，结果可能晚到）
  ⇒ **续接**该工程会话补完（用 `delegate` 的 `resume_session` = 上一次返回的**后端** session id）：
  - `project_dir` / `agent` / `role_class` / `scope` / `plan_ref` **照旧再填一遍**（resume 也要过 `plan_ref` 运行期校验）
  - `task`: metis 结论段未写入。请：① 先看你会话里是否已收到 metis 的结果（收到就写入）；② 没收到就**重新调一次 metis subagent** 做 1 轮改进稿审查，把 6 节结论写进稿头 `## metis 结论` 段；③ 复跑硬门禁确认 exit 0；④ 报告。
  - `acceptance`: 1. 稿头部有 `## metis 结论` 段；2. 硬门禁 exit 0；3. 稿的其它章节内容未被改动；4. 未执行 git add/commit/push、未在 issue 上评论
  - `constraints`: 不得 git add/commit/push；不得改其它文件；不得在 issue 上评论
  ⇒ 续接是**同步面** ⇒ 返回时后端已写完 ⇒ **再核实一次** `grep -q '^## metis 结论'`
- **续接后仍没有** ⇒ 交付**不成立** ⇒ 末行 `DELEGATED_SESSION: none`（原因：metis 结论段未写入，续接后仍未到位），并写明后端 session id 供人工续接。

⚠ 为什么要有这一步：metis 是**后台**子会话 ⇒ 后端可能「已交付但没写 metis 段」。
实测（issue #16 首轮）：后端自陈「⏳ 等 subagent」⇒ 稿 187 行、门禁过、但 `## metis 结论` 段缺失
⇒ 靠本步续接才补上（+86 行）⇒ **没有这一步，后端会把「半份交付」报成「已交付」**。

## Step 4 — 报告（**输出契约：末行只有三种形态**）

`delegate` 是**同步面**：返回时后端已跑完一轮并带回 `outcome` / `out_of_scope_files` / `no_work_evidence`。
**不要**说「后端还在跑、去查 `delegate_sessions`」—— 同步派发不产生 `task_handle`，查不到。

末行**顶格、原样**写以下三者之一（不加反引号、不加额外字符）：

| 末行 | 何时用 |
|---|---|
| `DELEGATED_SESSION: skipped-complete` | Step 2.5 判为 B 态（已补全）而跳过派发（附未提交清单） |
| `DELEGATED_SESSION: <session id>` | 交付成立：`outcome == "succeeded"`、`no_work_evidence` 为假、`out_of_scope_files` 为空、`evidence_base == evidence_head`，且编排方已核实 `<project_root>` 下稿件存在、门禁真跑过 exit 0 |
| `DELEGATED_SESSION: none` | 其余一切情况（C 态半截稿 / D 态无稿 / `failed` / `unverified` / `busy` / `unknown` / 超时 / 越界 / 工具抛错）—— 并写明真实 `outcome`、`blocked_reason`、`last_assistant_text` 摘要 |

报告正文另附：目标仓 + issue 链接 + 提案相对路径 + 门禁结果 + 后端列出的假设 + **未提交文件清单**
（`git -C <project_root> status --short -- .rddf/improvements .rddf/improvement-suggestions.md`）+
E 态点名（若存在别的 issue 的本地改动）。

---

## 候选清单模式（`--candidates <path.md>`）

对清单里**每条候选**做归类判定（逐条给理由）：

| 归类 | 落点 | 动作 |
|---|---|---|
| **opencode-config 的问题**（本仓的 prompt / 权限真源 / 工具面 / 门控 / 脚本） | 本仓 `~/.config/opencode` | **在当前会话里起草**（不走 `delegate` —— 新稿不存在 ⇒ `plan_ref` 运行期校验必拒）：写 `.rddf/improvements/<name>.md`，frontmatter `状态: 待审查` + `优先级: P1/P2/P3`，正文 5 段（`## Why` / `## What Changes` / `## Acceptance` / `## Capabilities` / `## Impact`）。⚠ 本仓**不适用** `**主题**:` 字段（本仓无 roadmap Phase Skeleton，见 `.rddf/improvements/commit-gate-d9-three-place-registration.md` 注记），也**不注册** `improvement-suggestions.md`（本仓无此文件）。⚠ 编排方 `plan` 的 `edit` 对 `.rddf/improvements/**` 落 `*: ask` ⇒ **交互会话需用户批准**；**headless 下不可做 ⇒ 跳过该候选并在报告里列出**（不硬写） |
| **其它仓的问题**（rdd-workflow 等） | 那个仓 | ① `gh issue create --repo <owner/repo> --title … --body … --label needs-proposal,manual,needs-triage`；② 等该仓 CI 建出占位稿并 push（本地 `git pull` 同步后），再按 **issue 模式** 走 Step 2.5 → Step 3 补全 |

归类存疑 ⇒ **交互会话**用 `question` 问用户（plan 有 question 权限），别硬分；**headless 禁止调 `question`** ⇒ 归类存疑的候选**跳过并列出**，不硬分。

报告：逐条列出「候选 → 归类 → 落点（issue URL / 提案路径 / 派发 session id / 跳过原因）」。
