# heavy-offload-gate 合主分支 · 预演结论与操作清单（builder 落盘）

- 日期：2027-01-02
- 目的：把「`openspec/heavy-offload-gate` 分支合入 master」的**真实成本与阻塞点**在**不写主仓、不提交他人改动**的前提下算清楚，供**主仓当前那批未提交改动的 owner** 收口后 1 步合入。
- 结论先行：**本分支是 merge-ready 的** —— 合并只需解 **1 处**冲突（`docs/architecture/README.md` 的一行）；阻塞合并的唯一原因是**主仓工作树未提交**（git 直接拒绝合并），而那批改动**自带 2 个守卫红**，需其 owner 收口。

## 1. 阻塞点（实测）

主仓工作树当前有 **35 项未提交改动**（delegate-async 退役批：6 项删除 + 29 项新增/修改）。其中与本分支改动**路径重叠**的有 3 个：

| 路径 | 本分支的改动 | 主仓那批的改动 |
|---|---|---|
| `.rddf/rollback/registry.json` | 新增/更新 `heavy-offload-gate` 条目（`state` / `notes` / `last_drill` 证据） | 多个机制退 `proving`（`plan-delegate` 等）+ `proving_debt` |
| `docs/architecture/README.md` | heavy-offload-gate 索引行（当前态文案） | 同一行（旧的「设计快照，待实施」文案） |
| `tests/config-guards.test.ts` | 重任务外派门投影守卫 + `EXPECTED.lib` 增项 | 删除 delegate-async 相关断言 |

⇒ 在主仓直接 `git merge openspec/heavy-offload-gate` 会被 git **拒绝**（`Your local changes to the following files would be overwritten by merge`）—— 这是 git 的保护，不是冲突本身。

## 2. 预演方法（零写主仓、零提交）

在 `/tmp` 的临时克隆里复现，全程**不动真实主仓**：

1. `git clone /home/ubuntu/.config/opencode /tmp/.../merge-sim`（拿到 master 的已提交态 `96cb19f`）。
2. 把主仓那批未提交改动**按真删/真改**复制进克隆（6 项删除按删除处理、29 项新增/修改按内容复制）。
3. `git stash create`（只造对象、**不动工作树**）⇒ 得到「他那批」的 commit。
4. `git merge --no-commit --no-ff <本分支 tip>` ⇒ 真实 3 路合并。
5. 解冲突 ⇒ 跑守卫。

## 3. 预演结论

**冲突：仅 1 处**

```
Auto-merging .rddf/rollback/registry.json          ← 自动合并成功
Auto-merging docs/architecture/README.md            ← 唯一冲突
Auto-merging tests/config-guards.test.ts            ← 自动合并成功
```

冲突内容 = heavy-offload-gate 的索引行，双方各一版：

| 侧 | 该行文本 |
|---|---|
| 主仓那批（旧文案） | `… \| 重任务外派门：判据面 / 模块关系 / 不变量（设计快照，待实施） \| ADR-heavy-offload-gate \|` |
| 本分支（现文案，**取这版**） | `… \| 重任务外派门：判据面 / 模块关系 / 不变量（当前态快照；P1 已落地并验收 PASS，P2 按 AC9 量化门 NO-GO + 用户签批不实施） \| ADR-heavy-offload-gate \|` |

⇒ **取本分支那版**。理由：① 与已归档的 change / ADR Status（`Accepted`（P1 范围；P2 NO-GO））/ 主题文档一致；② **清单 `.rddf/rollback/heavy-offload-gate.json` 的 `edits[9].find` 正逐字锚在这一行**（该清单已于 `14c67ec` 重切锚点、`6be6a14` drill PASS 回填证据）⇒ 换回旧文案会让该清单**不可执行**（`find` 不再命中 1 次 ⇒ 守卫红）。

**合并树上的 2 个守卫红：全部来自主仓那批，与本分支无关**（他单独存在时同样红）：

| 失败项 | 性质 | 修法（属他那批的 owner） |
|---|---|---|
| `回滚清单：在场性 + 可执行性` → `role-class-write-set.json`：`find 恰好 1 次` 不成立 | 他那批改了 `.rddf/rollback/role-class-write-set.json`（清单本体）但**未重切** `role-class-write-set.json` 清单里指向它的 `find` 锚点 | 重切该 `find`（锚到改后真实文本）⇒ 按 L2 两段式：撤 `last_drill` → 退 `proving` → 隔离副本 drill → 回填 `last_drill` → 转 `active` |
| `subagent 输入契约` → `SUBAGENT-ORCHESTRATION.md 引用的仓库内路径都存在（索引防漂移）` | 他那批删了 `lib/delegate-async.ts` / `tests/delegate-async.test.ts` / `tests/probes/probe-cancel-release.ts` / `scripts/mutate-cancel-release.sh` / `tests/instance-stamp-isolation.test.ts` / `.rddf/rollback/delegate-slot-kernel.json`，但 `docs/SUBAGENT-ORCHESTRATION.md` 的路径引用未同步 | 同步该索引（删已删路径的引用 / 改指现存路径） |

⇒ **本分支不引入任何新的冲突或守卫红**；合入前只需把那 2 项收口掉。

## 4. 他那批收口后的合入清单（1 步）

```bash
# 前提：主仓那批已提交，且其自带的 2 个守卫红已收口
cd /home/ubuntu/.config/opencode
git merge openspec/heavy-offload-gate        # 唯一冲突：docs/architecture/README.md
#   → 取「本分支那版」的行（见 §3 表）
bun test tests/rollback-manifests.test.ts tests/rollback-registry.test.ts tests/config-guards.test.ts
git push origin master
```

**不要用 `rddf archive heavy-offload-gate`**：它的收尾会**删 worktree + 删分支** ⇒ 会连带删掉本分支上尚未合入的 A（`build-budget-parse-boundary`）change 与两份 improvement 稿的工作载体 ⇒ 改为**手动 merge + push**，worktree 保留到 A / B 落地之后再收。

## 5. 预演取证

- 本分支 tip：`25f6294`（`openspec/heavy-offload-gate`，已推 origin）。
- 主仓 master HEAD：`96cb19f`；他那批 = 主仓**当前工作树**（35 项）。
- 预演副本：`/tmp/opencode/merge-sim`（已删除）；真实主仓在预演前后**工作树与 HEAD 均未变动**（预演只读其内容、写操作全在 `/tmp`）。
