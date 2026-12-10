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

