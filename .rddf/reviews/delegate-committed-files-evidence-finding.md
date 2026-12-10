# 发现：delegate 的交付证据看不到「已提交」的变更（**待裁决，未实施**）

- **批次**：2026-12-10（收尾 ② 时顺带发现）；实施角色 = builder；**状态：已回退，未落地**。
- **触发**：e2e `RG-7` 的后端**提交**了自己的产物（`src/backend-write-gate-probe.txt`，commit `5839592 probe: backend write gate check`），
  而 delegate 返回里是 `changed_files: []` / `artifacts: 0` / `scope_check: ok` ⇒ **「真的改了」被报成「没改」**。
- **根因**：`lib/delegate-core.ts` 的变更集只基于 `git status --porcelain`（**工作树 + 暂存区**）⇒ 后端一提交，工作树干净 ⇒ 变更不可见；
  且**已提交的越界文件**也进不了 `out_of_scope_files`（事后越界证据通道失效）。
- **缓解面（为什么不是执行盲点）**：写/提交的**越权**由工具层拦（role-gate 写集 + commit-gate 暂存区写集）⇒ 这是**证据/报告**盲点。

## 一、已做过的实现尝试（**已回退**；补丁留档：`/tmp/opencode/delegate-committed-evidence.patch`，168 行）

新增 `gitHeadSha(root)` + `gitCommittedPaths(root, baseSha)`（`git diff --name-only base..HEAD`），
与 `gitStatusPaths` **并用**：`changed = 工作树差集 ∪ 已提交通道`，并补单测 + 假会话集成用例
（「后端提交产物 ⇒ changed_files 仍可见」；判别力实测：摘掉通道 ⇒ 该用例红、还原 ⇒ 绿）。

## 二、oracle（机制面）判定：**BLOCK**（3 条 BLOCKER + 1 条中等问题）

| # | finding | 要点 |
|---|---|---|
| B1 | **「窗口内仓库差分」≠「后端本人的交付证据」** | `base..HEAD` 无写入者信息 ⇒ 委托期间**别人**（主会话 / 用户 / 其他进程）在同一工作树提交 ⇒ 也会进 `changed_files` / `out_of_scope_files`（**假越界**）；更重的是：若后端停在角色开场白或发生 model switch，别人的提交会让 `artifacts>0` ⇒ **掩盖 `no_work_evidence`** ⇒ 本应降为 `unverified` 的轮次保持 `succeeded`。单槽约束不了（ADR-role-aware-permissions 明说主会话与后端可共存、不同角色可并行） |
| B2 | **`base..HEAD` 是两端点的**树**差分，不是「窗口内新建的提交集合」** | 切到委托前已存在的分支（即使零新提交）⇒ 报出基线树与该分支树的全量差异；rebase / merge ⇒ 带入上游路径；且**已提交通道没套 `beforeSet` 过滤** ⇒ 委托前就脏的越界文件被 `git add -A && git commit` 一并提交时会**回流** ⇒ 直接违反旁边「委托前就存在的脏文件不算越界」的口径与既有判据（`.rddf/state/adr-front-agent-redesign.md:83-86`） |
| B3 | **这是契约语义变更，却保留了明确禁止变更该口径的 ADR** | `artifacts` 的 Accepted 定义仍是「本轮 `git status` 差集」（`docs/adr/ADR-delegate-delivery-evidence.md:54-62`）；`docs/adr/ADR-plan-delegate-engineering-session.md:86-88` 明确把「委托前后 `git status` 差集」列为**全部不动**的不变式；消费面 `docs/dual-session-delegation.md:124-126` 仍如此承诺；`prompts/front.md:138-140` 还要求 front 收回后**仅用 `git status`** 复核（后端提交后该通道恰好为空）⇒ 实现 / 审计口径 / agent 指令三方矛盾 |
| M1 | **unborn HEAD 的首个提交漏报** | 空仓时 `gitHeadSha` ⇒ null ⇒ 无基线 ⇒ 后端创建首个 commit 后仍 `changed_files=[]`（现有 fixture 都预置初始提交 ⇒ 未覆盖该形态） |

**oracle 确认无问题的两点**：`Set + sort()` 去重排序（本仓消费者只做过滤/计数/整体返回，无位置语义）；删除文件计入变更（`gitStatusPaths` 本就识别 `D`，且删除越界文件尤其应进 `out_of_scope_files`；但文档宜写明「新增/修改/删除」）。

## 三、需要裁决的两个语义（**这是设计决策，不是实现细节**）

| 选项 | 定义 | 收益 | 代价 / 前提 |
|---|---|---|---|
| **A. 仓库窗口差分** | 字段 = 「本窗口内仓库树的变化」 | 改动小；能看见后端提交的产物 | ① 文档必须**不再**归因成「后端改了」；② **不可归因的路径不得单独充当后端的 `artifacts` / `no_work_evidence` 正面证据**（否则 B1 的掩盖问题仍在）；③ 同批修订 2 篇 ADR + `docs/dual-session-delegation.md` + `prompts/front.md` 的复核命令 |
| **B. 后端交付归因** | 字段 = 「后端本人产出的文件」 | 语义最强 | 需要**单写者隔离**（独立 worktree / 单写者锁）或「检测不到该前提 ⇒ 报**证据不可判定**」的降级路径（不能继续 `scope_check: ok`）；检出 checkout/rebase 可用分支名 / HEAD / 祖先关系，但**解决不了同分支的外部并发提交** ⇒ 成本高 |

⇒ **在裁决之前保持现状**（不改口径、不改 ADR、不改 prompt）；本条登记为**残留**，不假装闭合。

## 四、后续若选 A 的最小工作包（备查）

1. 同步修订：`docs/adr/ADR-delegate-delivery-evidence.md`（artifacts 定义）、`docs/adr/ADR-plan-delegate-engineering-session.md`（不变式清单）、
   `docs/dual-session-delegation.md`、`prompts/front.md`（复核命令）—— **均属治理面 ⇒ 归 architect**。
2. 实现侧：已提交通道**必须套 `beforeSet` 过滤**（B2 的脏文件回流）；提交集合改用 `git rev-list base..HEAD`（窗口内新建的提交）而非树差分；
   区分「可归因（窗口内新建提交）」与「不可归因（树差分）」两类路径，后者**不进** `artifacts` 的正面证据。
3. 补反例（当前 226 pass 只覆盖顺向场景）：委托前脏文件被一并提交 ⇒ 不得回流；切到委托前已存在的后代分支、零新提交 ⇒ 不得当交付证据；
   外部提交 + 后端角色开场白 ⇒ 不得仅凭外部提交抑制 `unverified`；unborn HEAD 首个提交 ⇒ 必须可见；提交删除文件 ⇒ 可见且越界可判。
4. 空仓基线可用 Git 计算出的 empty-tree 对象，而不是硬编码仅适用于 SHA-1 的空树 SHA。

## 五、已排除的替代方案（记录，避免下一轮重复讨论）

- **继续只用 `git status` 差集**：能避免新增假阳性，但「后端提交后交付完全不可见」的原问题仍在。
- **改用 `git log` / `git rev-list base..HEAD` 收集路径**：仍含他人提交、rebase/merge 带入路径、切到既有分支的提交 ⇒ 不解决归因。
- **按 author / committer / commit message 判断是不是后端提交**：Git 不记录 session 写入者；merge / rebase 会改变提交形态 ⇒ 不可作归因凭据。
- **只加 `beforeSet` 过滤或祖先检查**：分别能缩小「旧脏文件」与部分非线性历史问题，但盖不住「委托前已存在的后代分支」与「同分支外部并发提交」⇒ 不足以解除 BLOCK。
