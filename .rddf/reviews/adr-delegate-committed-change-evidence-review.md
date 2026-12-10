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
