# n7 失败模式与回滚可达性 — 结论与论证

> 节点：`n7`（deps = `n3`、`n4`，两者均已产出且 `## STATUS: COMPLETE`）。
> 消费口径：**「`build` 多 wave 并行实施通道」= n2 的隔离（每 wave 一个 worktree）+ n3 的合并（批 join 点、每 wave 一个
> `--no-ff` merge commit + 单独一次 `git commit`）+ n4 的判据面（J1–J20、违规码候选）**。本稿**只做三件事**：
> ① 列失败模式（含可检出性分档）；② 给三步式回滚路径（每步带可验证判据）；③ 给回滚条目草案 + 反哺清单第二部分。
> **不重复** n3 的冲突分类（K1–K9 直接消费）、**不重复** n4 的判据清单（只在其上写失败面）、**不执行任何真实回滚**、
> **不改机制面**（本 topic 非目标）。凡属「本仓无法核实」的上游语义，显式标注「上游语义」。

---

## 结论（第一屏）

**失败面是三层，不是一层**：**可机判的只有「形态」**（有没有冲突 / 有没有半合并 / 产物在不在 main / attempt 闭没闭合）；
**「是否还活着」只有显示提示**（`TODO.md` mtime，不授权接管）；**「意图与归因」不可检出**（冲突该由哪边改、两个写者谁写了哪一行、
交付是否达成）。⇒ 回滚路径必须按「形态可判」设计判据，**不得**声称能判语义。

三条必须先被父看见的边界：

- （最重）`claim-spawn-gap` —— `claim` 只写 attempt 就返回，**spawn 是父的下一次工具调用**，两者之间无补偿动作；spawn 失败
  （agent 名错 / 深度 / 权限 / 合成模型被 provider 拒识）⇒ 节点**永久在飞、不可再派**，只能人工 `reap --confirm`；且
  「spawn 失败」与「父崩」在台账里**同一个形态**（都是缺 `finished_at`）⇒ 事后不可区分｜依据
  `scripts/plan-topic-check.ts:484-491`（写 attempt 后直接 `return 0`，全文件无 spawn / 无 `abandon`）｜建议动作：加
  `abandon-spawn`（闭合 + 独立 `reason: "spawn_failed"` 字段）或把 `claim` 与 spawn 合成一步（ADR 残留 #18 的 (a)/(b) 二选一），
  **不要只改 prompt**。
- （最重）`reap-no-revoke` —— `reap` 只写 `finished_at` + `inputs_reviewed`，**不吊销旧 subagent session**；旧 worker 在同父会话内
  仍可被 `subagent(sessionID=…)` 续接并继续写 `nodes/<id>/` ⇒ 「人工接管」与「TTL 自动接管」**留同一个复活窗口** ⇒ 双活体写者｜
  依据 `scripts/plan-topic-check.ts:611-617`、`docs/adr/ADR-plan-multi-session-collaboration.md:145`（自述「reap 不吊销」）、
  `:341-346`（残留 #12 补充）｜建议动作：attempt 加 `generation`（claim 递增）+ 产物带 `gen` + 判据比对；在 gen 落地前，
  **至少**让 `reap` 的输出带「旧 worker 未被吊销」告警（危险出现在父的上下文里）。
- （必须上报）`stage3-not-manifestable` —— 回滚第 3 步的本质是「**保留已落盘产物 + 停止写入运行态**」，而
  `.rddf/rollback/*.json` 的字段闭集只有 `delete[]` / `edits[]` / `retire[]` / `drill_env` / `verify` ——「保留」与「停止写入」
  **没有任何字段可表达** ⇒ 只能进 `notes` 散文（drill 不解析、`tests/rollback-manifests.test.ts` 也不校验）⇒ 第 3 步**永远不可复核**｜
  依据 `.rddf/rollback/README.md:152-158`（保留项是散文清单，不是 schema）｜建议动作：父裁决 —— 要么给 schema 加
  `retain[]` / `stop_writes[]`（**改机制面，不在本 topic 写域**），要么接受「第 3 步只有人读纪律」并在清单 `notes` 里写死这句
  免责（本稿给后者）。

另有两条次级边界（同样登记，不当作已解决）：

- （薄弱点）`orphan-worktree-no-lifecycle-owner` —— worktree 清理在 n3 §5.2 归「topic 结算」，但**结算没有 owner**（父？脚本？CLI？）
  ⇒ 失败模式 F6 的可检出性只有 `info`（n4 J19），info 不改退出码 ⇒ 孤儿树**永不修**｜依据 `nodes/n3/RESULT.md:244-248`｜
  建议动作：在 topic 结算里加一条「`git worktree list` 与 `wave/*` 分支对账」清单项（人读，但要在结算记录里留指针）。
- （薄弱点）`adr-line-drift` —— ADR 里引用脚本行号会漂：ADR 残留 #12 写 `scripts/plan-topic-check.ts:499-511`，实树上 `reap`
  在 `:587-629`（写入点 `:611-617`）⇒ **以 ADR 行号为锚点的引用会静默指错**｜依据
  `docs/adr/ADR-plan-multi-session-collaboration.md:342` vs `scripts/plan-topic-check.ts:611`｜建议动作：反哺项统一引
  「函数名 + 形态」，行号只作本稿一次性取证（与 V15「锚点只写语义、不写行号」同口径）。

---

## 0. 输入与口径（消费 n3 / n4，不重做）

| 从哪来 | 取什么 | 对本节点的后果 |
|---|---|---|
| `nodes/n3/RESULT.md:150-160` | 冲突分类 K1–K9（K1 可并、K2/K5/K6 必须隔离、K3 文本干净树坏、K4 基线漂移、K7 越界、K9 语义冲突） | 失败模式表的 F1/F2 直接引用 K2/K5/K6 + K9，**不重新分类** |
| `nodes/n3/RESULT.md:131` | 合并步骤 0：`git diff --name-only <base>...<wave_head>` ⊆ scope 并集，且不含 `.rddf/plan-topics/**` | F7（越界/违反闭集）的唯一**合并前**硬闸 |
| `nodes/n3/RESULT.md:196-200` | 不引入合并台账；唯一非原子窗口 = `MERGE_HEAD` 在飞 | F2 的「半合并」是可机判且**可恢复动作固定**的那一类 |
| `nodes/n3/RESULT.md:235-237` | 「不提交 = 静默失败」：后续 wave 在旧代码上开发，且无判据会红 | F2/F3 的「不可检出」面不是理论风险，是已命名的反例 |
| `nodes/n4/RESULT.md:87-104` | J2 / J5 / J6 / J9 / J11 / J13 / J16 / J18 / J19 的判定与阶段 | 失败模式表「可检出性」列 = 这些 J 的**潜在**能力；**今天都没落地**（见 §2 的诚实口径） |
| `nodes/n4/RESULT.md:196-291` | 反哺 R1–R8（owner / 锁 / scope union / precheck / baseline / exit 3 / 计数 / 假绿） | 本节点反哺清单从 **R9 续号**，逐条补「失败面视角」，不重述 R1–R8 的论证 |
| `docs/adr/ADR-plan-delegate-engineering-session.md:88`、`:103`、`:109-112`、`:118` | delegate 通道**有**的三件：停机证据门控 / 归属门控（owner 存活 ⇒ 拒绝顶掉）/ 亡主接管（owner 消亡 ⇒ 放行，判据复用 `frontAlive`）；D7 明确**不做自动抢占** | F4/F5 的对照组：plan 通道**三件都没有**（见 R17），⇒ 「接管」在 plan 侧不能照抄 delegate 语义 |

**「现行兜底」列的口径（重要）**：只写**今天在仓里能跑的东西**（git 命令、既有 CLI 子命令、既有测试、prompt 纪律）。
n4 的 J1–J20 是**设计**（本 topic 非目标 = 不改机制面）⇒ 它们进另一列「n4 设计判据（未落地）」。混在一起写会让读者
误以为「可机判」是现状 —— 这是本稿要避免的第一个假绿。

---

## 1. 失败模式表（F1–F8）

> 可检出性三档：**可机判** = 有确定性命令/谓词给出是/否；**仅显示提示** = 有信号但不授权动作、不改退出码；
> **不可检出** = 无任何机械信号。**每一格都必须落到具体命令或具体缺失面。**

| # | 失败模式 | 触发条件（具体操作序列） | 可见症状 | 可检出性 | 现行兜底（今天能跑的） | 残余风险 |
|---|---|---|---|---|---|---|
| **F1** | **并行写冲突**（K2 同 hunk / K5 add-add / K6 改删） | 父派两个 wave（各自 worktree），BRIEF 的写域有重叠；join 点 integration 后端 `git merge --no-ff --no-commit` | `git merge` 非零退出 + `git status --porcelain` 出现 `UU`/`AA`/`DU`；`git merge-tree` 预演即可提前看到 | **可机判**（git 自身判定；`git merge-tree` 退出码；旧 git 无 `--write-tree` ⇒ 退化为**不可观测**） | n3 §1.6 步骤 2 预演 + 冲突即 `git merge --abort` + 隔离 + 基于新 main 重派（`nodes/n3/RESULT.md:133-137`） | 冲突**检测**可判、**取舍**需人判（K9 完全不可判）；并行下无法归因到「谁写坏了」（`docs/adr/ADR-plan-multi-session-collaboration.md:330`） |
| **F2** | **合并残留**（半合并 / 未提交合并结果） | integration 后端 `--no-commit` 后死亡、超时被杀、或门禁拒后没 `--abort`；也可能「合完了但没 commit」就收工 | `git rev-parse -q --verify MERGE_HEAD` 为真；`git status` 一大片；下一个 `workRoot`=主仓 的后端把它算成「本轮变更」⇒ scope 差集全面误报（`lib/delegate-core.ts:2504`） | **可机判**（`MERGE_HEAD` + `status --porcelain`）；**但只在有人跑判据时**——本 topic 不改机制面 ⇒ 今天只能人眼看 | `git merge --abort`（动作固定、幂等） | ① 若无人跑判据，残留会被后续后端当成「委托前就脏」而**豁免**，或当成自己越界而**假红** —— 两个方向都错；② 「合完了没 commit」不产生 `MERGE_HEAD`，只剩未提交改动 ⇒ 只有 `status` 能看出来，且会被下一次差集吞掉（`nodes/n3/RESULT.md:235-237`） |
| **F3** | **中途中断**（父死在 `claim`↔`spawn` 或 `close` 之前；子会话死亡） | 父 `claim` 成功 → 父崩溃/被杀；或子完成但父在 `close` 前崩溃；或子自身死亡 | 节点末条 attempt 缺 `finished_at` ⇒ 在飞 ⇒ `ready` 不再列出、`claim` 硬拒 ⇒ `converged=false`（V36 的「绿着但不收敛」） | **可机判**（未闭合 attempt 是磁盘事实）；**但「该等还是该 reap」仅显示提示**（`liveness_stale` 只看 `TODO.md` mtime，ADR `:145`） | `reap --confirm`（显式 flag、非交互，`scripts/plan-topic-check.ts:591-594`）；换根后按 node 重建（D6） | reap 后旧 worker 可复活（F5）；「子会话中途死亡」在 ADR 里**已被列为不可机判**（`docs/adr/ADR-plan-multi-session-collaboration.md:290`） |
| **F4** | **僵尸 worker**（父已死、子仍活并继续写） | 父会话被关掉/压缩后失联，子会话仍在写 `nodes/<id>/TODO.md`、`RESULT.md` | **症状是「看起来正常」**：`TODO.md` 反而**新鲜**（`liveness_stale=false`）⇒ 判活信号给出**反向结论** | **不可检出**（宿主 session 探针生产不可用：`ctx.session.get` 对已死会话仍返回记录 ⇒ 探针恒真，`docs/adr/ADR-plan-multi-session-collaboration.md:299`） | 协议：`TODO.md` 头写 `owner_session_id`（ADR `:375` 审计缺口①）；新根按 node 重建 | 双写者（F5）；「父死子活」在实施记录里**明确仍成立**（`docs/adr/ADR-plan-multi-session-collaboration.md:375`） |
| **F5** | **双活体写者** | 父对节点 A `reap --confirm` → 重新 `claim` → 派新 worker；旧 worker 的 subagent session 仍可被**同一父** `subagent(sessionID=…)` 续接（ADR `:145` 自述）⇒ 两活体写同一 `nodes/A/` | `TODO.md` / `RESULT.md` 交错覆盖（后写覆盖前写，看不出两次写）；两次 `close` 只会闭合**一个** attempt（另一个仍是同一个 attempt）⇒ 台账不报 | **不可检出**（无 `claim_gen` 式围栏、无 generation 字段；git 不记录写入者） | 人确认「旧 worker 已死**且不再被 resume**」（ADR `:145`） | **最高**：这正是 D10 拒绝 TTL 自动接管的理由，但残留 #12 已证明**人工 reap 路径同样成立**（`docs/adr/ADR-plan-multi-session-collaboration.md:341-346`）⇒ 「不做自动接管」并不等于「没有双写者」 |
| **F6** | **孤儿 worktree**（树在、分支在、节点已终结） | 合并后 `worktree remove` 失败/漏执行；wave 被隔离后无人清理；topic 结束时批量收尾缺失 | `git worktree list` 多出 `wave/*` 树；`git branch --list 'wave/*'` 累积；`du` 涨 | **可机判**（`git worktree list --porcelain` 与分支对照 = n4 J19）但**只有 info 级** ⇒ 不阻断、不改退出码 | n3 §1.6 步骤 6（`worktree remove`，**保留分支**）；分支保留到 topic 结算（`nodes/n3/RESULT.md:244-248`） | 生命周期**无 owner**（n2 的 `worktree-lifecycle-ownerless`，n3 §7.4 只是假设「归父」）；info 级 = 永不修（`cache_behind` info 化的同款教训，`lib/plan-topics.ts:120-129` 附近的严重度分向） |
| **F7** | **越界 / 闭集违规**（合并前硬闸失守） | wave 分支里改了 `.rddf/plan-topics/<slug>/TOPIC.md`、`graph.json`、`prompts/*.md` 或生成物；或 merge 顺手把未提交的别处改动带进来 | `git diff --name-only <base>...<wave_head>` 出现禁区路径；**合并后**才在 `git show --stat` 里看到 | **可机判**（提交差集谓词，形态同 `lib/delegate-core.ts:2099`） | n3 §1.6 步骤 0（越界预检）+ K7（拒绝合并、不是警告） | ① 现行 `scope-check` 只有单节点口径（`scripts/plan-topic-check.ts:259-263`），并行下**必然假阳性** ⇒ 告警疲劳（`docs/architecture/plan-topics-topic-model.md:145`）；② 工作树差集（`lib/delegate-core.ts:2504`）看不见 worktree ⇒ 只有「提交差集」这一条路，而它**尚未实现** |
| **F8** | **上游语义漂移** | 宿主升级改 `parentID` 校验 / 完成合成消息 / 权限解析；git < 2.38 无 `merge-tree --write-tree`；锚点钉函数名（2026-11-25 P5 假红事故） | 派发失败或续接行为悄悄变化；`merge-tree` 不可用 ⇒ 预演**静默缺失**；锚点假红 ⇒ 全仓不可提交 | **部分可机判**（`bash scripts/check-upstream-anchors.sh` 30/30；`git --version`）；**「建会话不传 per-session permissions」不可正向断言**（ADR `:260`）⇒ 上游一旦新增该通道，锚点**不报警** | 锚点只钉**语义 token**（ADR `:377` 教训）；V15 | 上游引入第二处 `agent?.permissions` ⇒ P5b 无声失效（ADR `:260`）；`git merge-tree` 版本退化只会让判据返回「不可观测」——若有人把它当绿，就是假绿 |

**必答覆盖核对**（防表格读漏）：并行写冲突 = F1；合并残留 = F2；中途中断 = F3；僵尸 worker = F4；双活体写者 = F5；
孤儿 worktree = F6；上游语义漂移 = F8。F7 是**必答之外**、但与 n3 K7 直接相连的一条（越界是唯一「合并前」硬闸，漏了它
失败模式表就没有闸门侧）。

---

## 2. 失败面 → 判据面的映射（只消费 n4，不重设计）

| 失败模式 | n4 设计判据（未落地） | 落地后**可机判**的部分 | 落地后**仍不可判**的部分 |
|---|---|---|---|
| F1 | J9（`merge-tree` 预演）+ J10（两父形状） | 有没有冲突、是不是真 merge | 冲突该由哪边改（K2/K5/K6 需人判） |
| F2 | J13（`MERGE_HEAD` + `status --porcelain`） | 半合并残留 | 「合完没 commit」= 只能看到「脏」，不能看到「这是一个 merge 的残骸」 |
| F3 | J16（`in_flight[]`）+ J15（失败落到图上） | 在飞 / 未 done | 该 reap 还是该等 |
| F4 | J16 的 `liveness_stale`（**info**） | 只给提示 | 活体（探针恒真） |
| F5 | 无（n4 的 J 清单里**没有**双写者判据） | — | 全部 |
| F6 | J19（**info**） | 有无残留树 | 该不该由它阻断（info ⇒ 不） |
| F7 | J7（提交差集）+ J8（工作树差集，并行下不可归因） | 越界路径 | 谁写的（归因） |
| F8 | 无（锚点脚本不在 J 清单内） | 锚点全绿 | 语义等价 |

**诚实口径（必须写下来）**：这张表里「可机判」**全部依赖尚未落地的判据**（n4 的 J1–J20 是设计，本 topic 非目标）。
⇒ 在机制落地前，本表的可检出性应读作「**潜在能力**」，而「现行兜底」列才是现状。**不得**在合成稿里把两列合并成
「已可机判」。同时注意 **F5 在 n4 的判据清单里没有对应项** —— 这不是遗漏，是 D10 的已知边界（无围栏）；但它意味着
「双活体写者」在判据面上**只会以 F3 的形态出现**（未闭合 attempt），两个写者里**死掉一个也不会有任何信号**。

---

## 3. 回滚路径（三步，回到现状）

> 体例对齐 `docs/adr/ADR-plan-multi-session-collaboration.md:230-234`（「**回滚口径**（三步，回到现状）」+ 逐增补的回退段）。
> 每步必须给**动作 + 落点 + 可验证判据**；判据要么是命令，要么是断言，**不写「确认一下」**。
> 前提：本通道若落地，落点推测 = `prompts/plan.md` 新增一节 + 可能的 `scripts/` 脚本 + `tests/` 用例 + registry 条目。
> 真实文件名由落地批确定（本稿用 `<wave-*>` 占位，**不得**当成已存在的文件）。

### 3.1 第 1 步：通道关闸（能力面，最先做）

- **动作**：① 从 `opencode.jsonc.opencode-go` 撤掉本通道新增的 `edit` / `shell` 放行（若加了）；② `prompts/plan.md` 删掉
  「多 wave 并行实施」整节（含它的 H2/H3 行首与尾部换行）；③ `prompts/plan-worker.md` 撤掉该节的消费侧教学（否则留下
  「还在讲怎么用」的死教学）。
- **落点**：`opencode.jsonc.opencode-go`、`prompts/plan.md`、`prompts/plan-worker.md`。
- **可验证判据**：
  ```bash
  rg -n "多 wave 并行实施" prompts/plan.md prompts/plan-worker.md   # 期望：无输出（退出 1）
  bun test tests/                                                   # 期望：全绿（capability 派生守卫会红 ⇒ 说明有漏改）
  git diff --name-only                                              # 期望：⊆ {上述三文件}
  ```
  ⚠ 第 2 条不是形式主义：`prompts/plan.md` 的 `<!-- capability:plan -->` 块与配置是**派生相等**关系（ADR V05 / AC23），
  改配置不改投影必红；反之改投影不改配置也必红。它是本步**唯一的机械交叉验证**。

### 3.2 第 2 步：机制面删除（脚本 / 判据 / 测试 / 登记）

- **动作**：① 删 `scripts/<wave-*>.ts`（若做成 CLI）；② 删对应 `tests/<wave-*>.test.ts`，并从
  `tests/config-guards.test.ts` 的 `EXPECTED` 平铺清单里撤掉；③ `.rddf/rollback/registry.json` 的本机制条目转 `retired`
  （`retired_at` + `retired_evidence` 须存在），并删本机制的清单文件（`retired` ⇒ **清单不得存在**，README `:114`）；
  ④ 若新增了 ADR，ADR 正文保留（退役的是机制，不是决策记录，README `:154`）。
- **落点**：`scripts/`、`tests/`、`.rddf/rollback/registry.json`、`.rddf/rollback/<wave-*>.json`。
- **可验证判据**：
  ```bash
  ls scripts/<wave-*>.ts                     # 期望：No such file（退出非 0）
  bun scripts/rollback-registry.ts --json    # 期望：exit 0 且本机制 state == "retired"
  ```
  registry 的 `exit 0` 是**集合判据**：M1 要求 `.rddf/rollback/*.json` 全集 == `{active, proving}` 的 `manifest_ref` 去重集
  ⇒ 清单删了但条目没转态 ⇒ 红；条目转了但清单还在 ⇒ 红。**这条是第 2 步唯一能自证「删干净」的判据。**

### 3.3 第 3 步：运行态与已落盘产物（保留为主，清理有限）

| 类别 | 对象 | 动作 | 判据 |
|---|---|---|---|
| **必须保留** | `.rddf/plan-topics/**`（含本 topic 的 `graph.json` / `nodes/*/RESULT.md`） | **不删**，停止写入即可（版本化产物、无副作用；README `:158` 同款口径） | `git status --porcelain -- .rddf/plan-topics` 期望**空**（说明没人还在写） |
| **必须保留** | ADR / `docs/CHANGELOG.md` / 评审报告 / 演练证据 | **不删**（退役的是机制，不是记录；README `:154`） | 文件存在即可（无判据可写，如实声明） |
| **必须清理** | wave 分支对应的 worktree（`.git/worktrees/<x>` 与工作树目录） | `git worktree remove <path>`（分支**保留**，n3 §5.2） | `git worktree list --porcelain \| rg 'wave/'` 期望**无输出** |
| **必须清理** | 运行态锁残留：`.rddf/state/plan-topics/<slug>.graph.lock`（硬超时未回收时） / agent 级临时锁 | 删目录（先删 `owner` 再 `rmdir`，或 `rm -rf`）；**topic 长锁按人确认处置** | `ls .rddf/state/plan-topics/*.lock` 期望无输出；⚠ `e2e-probe.lock` 这类**历史泄漏**不属于本次回滚范围（不是本机制产物） |
| **可保留** | wave 分支（`wave/*`） | **保留**到 topic 结算；本步不动 | `git branch --list 'wave/*'` 只作对账，不作判据 |
| **必须确认不在** | 半合并态 | `git rev-parse -q --verify MERGE_HEAD` | 期望**非 0**（不存在）；存在 ⇒ 先 `git merge --abort` 再回滚 |

**第 3 步的判据强度是断崖式的**：worktree 有 `--porcelain`、`MERGE_HEAD` 有 `rev-parse`，而「保留」与「停止写入」**只有
`git status` 的间接证据**。「停止写入」本质上是一个**未来时**断言（「此后不再有写」），任何"当下为空"的检查都只能证明
「刚刚没人写」。⇒ 这就是 `stage3-not-manifestable`：第 3 步的**主内容**（保留 + 停写）在清单 schema 里无载体。

---

## 4. 回滚条目草案（按 `.rddf/rollback/plan-topics.json` 的结构）

### 4.1 草案 JSON（**不可直接落地：占位符未替换 ⇒ 会被 `lib/rollback-drill.ts` 判 `find` 不匹配**）

```jsonc
{
  "version": 1,
  "mechanism": "plan-wave-parallel",          // 与文件名一致（README:55 的机制名一致性判据）
  "adr": "<新 ADR 或 .rddf/reviews/<x>-verify.md>",  // M2 允许 reviews 指针，见 ADR-rollback-manifest-enforcement M2
  "notes": "覆盖面 = 三步回滚：① 配置/教学关闸；② 脚本/判据/测试删除 + registry 转 retired；③ 运行态清理 + `.rddf/plan-topics/**` 保留（停止写入）。⚠ 第 3 步的「保留/停写」无清单字段可表达（见 n7 §3.3 / stage3-not-manifestable），只在本 notes 与人读文档里声明。",
  "delete": [
    "scripts/<wave-*>.ts",
    "tests/<wave-*>.test.ts"
    // 若新机制未做成 CLI（纯 prompt 约定）⇒ delete 为空 ⇒ 本清单只剩 edits，须在 notes 说明「无代码面」
  ],
  "edits": [
    { "path": "prompts/plan.md", "find": "<新节全文，逐字节：从 '## 多 wave 并行实施' 行首到下一个 H2 行首之前>", "replace": "" },
    { "path": "prompts/plan.md", "find": "<插入点前一个 H3 的末行 + '\\n\\n'>", "replace": "<同一行 + '\\n'>" },   // 补洞：只删中间节会留下双空行 ⇒ 与 AC7 段边界同源风险
    { "path": "opencode.jsonc.opencode-go", "find": ",\\n    \\"<新增放行键>\\": \\"allow\\"", "replace": "" },
    { "path": "prompts/plan-worker.md", "find": "<消费侧教学整段，逐字节>", "replace": "" },
    { "path": "tests/config-guards.test.ts", "find": "        \\"<new-file>.ts\\",\\n", "replace": "" }
  ],
  "retire": ["plan-wave-parallel"],
  "verify": { "commands": [["bun", "test", "tests/"]] },
  "last_drill": null
}
```

**形状说明（为什么这样摆）**：

- `retire[]` 而不在 `edits[]` 里改 registry：README `:45` 明写「`retire[]` 与『edits 触碰登记面』**互斥**」⇒ 结构化退役
  是唯一合规通道；手写 `find/replace` 改 registry 会被 fail-closed 拒。
- `delete[]` 里**不**放 `.rddf/rollback/plan-wave-parallel.json` 自身？**必须放**（`plan-topics.json` 的 `delete[]` 第一段就有它
  自己，`:14`）—— 退役后清单**不得存在**（README `:114`），而 M1 又要求删清单与转态同时发生 ⇒ 清单自删是唯一办法。
  ⇒ **本草案的 `delete[]` 应包含 `".rddf/rollback/plan-wave-parallel.json"`**（上框里为突出「占位」略去，落地时必须补）。
- `last_drill: null`：新机制只能先落 `proving`（自举死锁：证据只能由**已提交**的清单跑出来 ⇒ 必然晚一个 commit，
  README `:117-120`）⇒ 草案阶段**不得**伪造证据。

### 4.2 必须**逐字节钉死**的 `find` 串（7 处）与原因

> 「逐字节」不是修辞：`edits.find` 是**字面字符串**（不是正则，README `:47`），且必须**恰好命中 1 次**（README `:43`；
> 0 次 = 已漂移、≥2 次 = 无从确定改哪处）⇒ 少一个空格、多一个空行、换行符从 `\n` 变别的一律红。

| # | 必须钉死的串 | 原因（引用本仓同型经验） |
|---|---|---|
| P1 | `prompts/plan.md` 新节的**整节字节**（H2 行首 → 下一个 H2 行首**之前**） | 只删 H2 一行不删节体 ⇒ 留下悬空教学；而节体边界靠「下一个 H2/H3」判定 ⇒ 两端口都要在 `find` 内，否则 `replace: ""` 之后段边界会变（README `:91` 实测：段体吞并到下一个边界 ⇒ AC7 报新标识符 ⇒ 红） |
| P2 | `prompts/plan.md` 插入点的**前一个 H3 末行 + 两个换行** | 不钉 ⇒ 回滚后留**双空行**（或零空行），而 AC7 用 `sectionOf` 取段 ⇒ 段体首尾多一行也算内容变化；`find` 必须带上它才能把空行**一起**收掉 |
| P3 | `opencode.jsonc.opencode-go` 新增放行的**整块（含前导 `,\n` 与缩进）** | 本仓既例就是这么钉的：`plan-topics.json` 的 `edits[0]` 的 `find` 以 `",\n    \"plan-worker\": {"` 开头（前导逗号 + 4 空格缩进）；JSON 的逗号位置是**结构**，只删键不删逗号 ⇒ JSON 语法坏 ⇒ 全仓 `schema_invalid` |
| P4 | `replace` 串也**钉死原文**（不是空串时） | D5 落地硬约束 ③（`docs/adr/ADR-plan-multi-session-collaboration.md:101`）：「**replace 也钉死旧路径** —— 只改 find 会让未来回滚把旧 `edit` 行写回 ⇒ AC23 派生守卫回滚后撞红」。⇒ 任何「改一行」型 edit 的 `replace` 必须逐字节等于**回滚目标态**，不许写「看起来差不多」的文本 |
| P5 | 与其它清单**共享 claim** 的 `find`（若本通道也改 `prompts/plan.md` 的「多会话协作」节） | README `:96`：逐字重复的共享 claim 受机判约束 —— 「已登记锚点下两份的 `find` 必须**逐字相等**」（`tests/rollback-manifests.test.ts` 的共享 claim 断言）。理由：drill 只要求 find 命中 1 次 ⇒ 整段与它的前缀可各自命中 ⇒ 存在**静默分叉** |
| P6 | `tests/config-guards.test.ts` 的 `EXPECTED` 行（含**行首缩进与尾随逗号**） | 该文件是「新增文件闸门」的机械命中面（`tests/config-guards.test.ts:1463` 附近平铺清单）；只删文件名不删逗号 ⇒ TS 语法错；只删一行不动括号 ⇒ 也是错。⚠ 该闸门对 `docs/adr/**` 是**盲区**（`:1491-1494` 自述 `readdirSync` 平铺），所以**ADR 不需要**进 `EXPECTED` —— 别顺手加 |
| P7 | `delete[]` 里的**共享删除**目标（若与 `plan-topics.json` 的 `delete[]` 相交） | README `:95`：共享删除型**无顺序解** —— 谁后退役谁把该条从自己的 `delete[]` 删掉；`plan-topics.json` 已经删 `tests/plan-synthesis.test.ts` 等 ⇒ 本清单若也删同名文件，两份清单的 `delete` 交集必须同批处理，否则后跑的那份 `delete` 目标不存在 ⇒ `missing_file` |

**草案**的诚实边界：以上 7 条里，P1/P2/P6 的**具体字节**现在**无法**写出（新节文本不存在）⇒ 本节点只能给「钉哪、为什么」，
不能给「钉成什么」。这不是偷懒 —— 把不存在的字节写成「看起来对」的串，正是 README `:43` 要防的漂移。

---

## 5. 反哺清单（第二部分：R9–R17，续 n4 的 R1–R8）

> 每条三段：**现象 / 依据 `path:line` / 建议动作**。R1–R8 已覆盖 owner / 锁 / scope union / precheck / baseline / exit 3 /
> 计数 / 假绿；本节只补**失败面**视角的新证据，**不重述**它们的论证。

### R9 `claim-spawn-gap` —— claim 与 spawn 之间无补偿动作

- **现象**：`claim` 写 attempt（`agent`/`started_at`/`precheck`/`input`）后直接 `return 0`；spawn 是父的下一次工具调用。
  spawn 失败（agent 名错 / 深度 / 权限 / provider 拒识合成模型）⇒ attempt 仍开 ⇒ `claim` 硬拒重派 ⇒ 节点**永久不可派**，
  出口只有人工 `reap --confirm`。更糟：**「spawn 失败」与「父崩」在台账上同形**（都只是缺 `finished_at`）⇒ 事后无法区分
  「这次该重派」还是「这次该等」。
- **依据**：`scripts/plan-topic-check.ts:484-491`（写 attempt 后 `return 0`；全文件无 spawn、无 `abandon`）；
  `prompts/plan.md:268`（父纪律：「先 claim 再同一轮多次 `subagent`」——**两步**）；`prompts/plan.md:311`（合成节点的
  「spawn 失败同回合 close」是**纯散文**）；`docs/adr/ADR-plan-multi-session-collaboration.md:358-359`（残留 #18 自认）。
- **建议动作**：二选一 —— (a) `claim --spawn` 把登记与建会话合进一条命令（失败即不落盘）；(b) 新增
  `abandon-spawn <topic> <node> --reason spawn_failed`（闭合 + **独立字段**，消掉「`finished_at` 读作正常完工」的歧义，
  ADR `:298` 已登记该歧义）。**不要只改 prompt**（ADR `:359` 原话）。

### R10 `reap-no-revoke` —— reap 不吊销旧 worker ⇒ 人工接管同样留复活窗口

- **现象**：`reap` 只写 `finished_at` + `inputs_reviewed`（`note: "reap 接手复核"`），**没有任何吊销动作**；同一父会话里
  旧 subagent session 仍可被 `subagent(sessionID=…)` 续接（ADR `:145` 自述「同父仍可复活它」）⇒ 接管后两个活体写
  `nodes/<id>/`。⇒ 「不做 TTL 自动接管」只关掉了**自动**那条门，**人工**这条门留同一个洞（残留 #12 的 2026-11-26 补充）。
- **依据**：`scripts/plan-topic-check.ts:611-617`；`docs/adr/ADR-plan-multi-session-collaboration.md:145`、`:341-346`；
  `docs/architecture/plan-topics-topic-model.md:143`（「TTL 自动重派会造双活体写者」—— 只写了 TTL，没写 reap）。
- **建议动作**：短期= `reap` 的 JSON 输出与 stderr 增加 `warn: "旧 worker 未吊销；同父仍可 resume 它"`（让危险进父上下文，
  ADR `:346` 已给这条最小方案）；长期= attempt 加 `generation`（claim 递增）+ 产物带 `gen` + 判据比对 `gen`（同 ADR `:345`）。
  ⚠ 加 `gen` 会让 `attempt` schema 变更 ⇒ 需新 change，不在本 topic。

### R11 `topic-lock-no-enforcement` —— 长锁是只读报告，释放步骤本身不可执行

- **现象**：`lock` 子命令**纯只读**；写命令只取 graph **短**锁 ⇒「同 topic 独占」是协议；文档的释放动作 `rmdir` 对
  **含 `owner` 文件**的锁目录必然失败；本仓唯一真实使用留下的 `e2e-probe.lock` 6 天未释放 ⇒ 泄漏已发生。
  ⇒ 「派 integration 后端前必须先拿锁」在代码里**一条都没判**。
- **依据**：`scripts/plan-topic-check.ts:312`（`cmdLock` 只读）；`:362`（`acquireGraphLock`，短锁）；`prompts/plan.md:282-283`
  （`mkdir` / `rmdir` 纪律）；`docs/architecture/plan-topics-topic-model.md:148`；`docs/adr/ADR-plan-multi-session-collaboration.md:351-353`。
- **建议动作**：① 把「拿锁 + 校验归属」合成一条原子命令，`claim` 内先判 `lock owner != 自己 ⇒ 拒`（新阻断码
  `topic_lock_foreign`）；② 释放改「先删 `owner` 再 `rmdir`」（或 `rm -rf`）；③ `lock` 改名 `lock-status`（**命名即承诺**，
  ADR `:353`）。三条都属机制面 ⇒ 只登记。

### R12 `cross-node-unattributable` —— 并发下「跨 node 污染」不可检出

- **现象**：worker 的 `edit` 白名单只到 **topic 树**（`*.rddf/plan-topics/*`）⇒ 节点 A 的 worker **权限上**可写
  `nodes/B/RESULT.md`；而 git 不记录写入者 ⇒ 节点级核对在并行下**必然把兄弟产物算成自己的越界** ⇒ 假阳性 ⇒ 告警疲劳 ⇒
  真越界也被忽略。⇒ 「A 写了 B 的文件」这件事**既无权限闸、也无归因手段**。
- **依据**：`docs/architecture/plan-topics-topic-model.md:141`（写域只到 topic 树）、`:145`（并行假阳性 +
  `scripts/plan-topic-check.ts:259-263` 单节点口径）；`docs/adr/ADR-plan-multi-session-collaboration.md:330`（git 不记写入者）、
  `:308-312`（残留 #1：实测 0 例 ⇒ 感知风险下调一档，**但不归零**）。
- **建议动作**：① 判据只做 **topic 级 union**（提交差集 vs 本批 scope 并集，n4 J7）—— 这是「把判据设计在不依赖缺陷修复的位置」；
  ② 并行时**不做**节点级 `scope-check`（主题文档 `:145` 的现行处置）；③ 若要真归因 ⇒ 需 per-node 写域（宿主不传 permissions
  ⇒ 自建派发通道，已被 D3 否决）⇒ 落 backlog，**不要**声称有闸门。

### R13 `owner-declared-unconsumed` —— 声明即承诺，字段在场而无人读

- **现象**：`owner` 只在 schema 枚举校验里出现；`dispatchableNodes` / `claim` / `deriveStatus` / 违规码**全部不读** ⇒
  `owner: "parent"` 的节点照样进 `ready`、照样被 `claim` 派给 worker（活体复现见 ADR `:349`）。
  ⇒ 对**失败面**的后果：父以为「这个 node 我自己做」，实际可能被派出去 —— 这是**误派发**的一种，而判据**零信号**。
- **依据**：`lib/plan-topics.ts:61`（字段声明）、`:211-213`（只校验，全文件无第三处）；`docs/architecture/plan-topics-topic-model.md:147`；
  `docs/adr/ADR-plan-multi-session-collaboration.md:348-350`。
- **建议动作**：二选一 —— (a) `dispatchableNodes` 输出 `executor: "parent"` + `claim` 对非父会话拒（新阻断码 `owner_mismatch`）；
  (b) 删字段（schema 迁移）。**不可维持现状**（ADR `:350` 原话「声明即承诺 ⇒ 读者必然误信」）。

### R14 `precheck-baseline-dead-fields` —— 两个「长得像闸门」的字段都不被消费

- **现象**：① `precheck` 由 `claim` 写入（含 `exit` / `graph_rev`），但 checker **从不读**，且 `claim` 自注「不因此拒绝」
  ⇒「派发前 check 必须 exit 0 才派」无机械强制；② `baseline` 有类型、有文档示例，但**全仓无写入点** ⇒ 合并判据需要 `base_sha`
  却无处可取（n4 只能把它寄望在 trailer 的 `base=` 上）。
- **依据**：`scripts/plan-topic-check.ts:481-483`（注释「不因此拒绝」）、`:484-489`（attempt 字段清单，**无 baseline**）；
  `lib/plan-topics.ts:49-50`（`precheck?` / `baseline?` 仅类型）；`docs/adr/ADR-plan-multi-session-collaboration.md:354-357`；
  `docs/architecture/plan-topics-topic-model.md:149`。
- **建议动作**：`precheck` 二选一（进 `summary` 并标「不参与判定」/ 删除）；`baseline` 二选一（`claim` 写 `git rev-parse HEAD`
  全 SHA / 删除字段 + 文档示例）。**「保留 + 不消费 + 名字像闸门」是三件坏事同时发生**（ADR `:357`）。

### R15 `adr-line-drift` —— ADR 里的脚本行号引用会静默指错

- **现象**：ADR 残留 #12 写「`scripts/plan-topic-check.ts:499-511` 只写 `finished_at` + `inputs_reviewed`」，实树 `reap` 在
  `:587-629`（写入点 `:611-617`）；原因是 `add` / `cancel` 等子命令插进来后行号整体下移。⇒ 以行号为锚的复核会被引到
  **另一个函数**（往往是 `cancel` 的事务段），读起来「像是证据」但对象错了。
- **依据**：`docs/adr/ADR-plan-multi-session-collaboration.md:342` vs `scripts/plan-topic-check.ts:611`
  （本次逐行核实：`cmdClose(opts, reap)` 在 `:587`，`open.finished_at = now` 在 `:612`）。
- **建议动作**：ADR / 评审里对代码的引用改为「**函数名 + 语义形态**」（`reap` 只写 `finished_at` + `inputs_reviewed`），
  行号只作**一次性取证**并在同句标注「行号可能漂」；与 V15「锚点只写语义、不写行号」同口径。⚠ 本仓已有反面先例
  （2026-11-25 P5 假红让全仓不可提交，ADR `:377`）⇒ 这不是洁癖。

### R16 `flow-convention-registry-gap` —— 「流程约定」在 registry 六态里落不进合法态

- **现象**：n3 §5.3 已把「合并机制」的两种形态分开：若做成脚本/CLI ⇒ **新机制** ⇒ 必须进 registry（M1 集合相等）；
  若只是**流程约定**（prompt 里的一段纪律）⇒ 无清单，但必须写清「它没有清单」。问题：registry 六态里，
  「有 ADR、无清单、也不属于 5 类 exempt」**没有合法落点** —— `active` 要清单、`proving` 要清单、`unmanifested` 要
  `pending/<mech>.md` 债指针、`exempt` 要闭集 class。⇒ 作者只能在「编一份空壳清单」与「硬塞 `no-mechanism`」之间选，
  两者都是「为绿而编证据」（M3 / U6 的典型失败）。
- **依据**：`docs/adr/ADR-rollback-manifest-enforcement.md:47`（六态）、`:60`（exempt 闭集 5 类）、`:64`（M7 债指针）、
  `:78`（「修订既有 ADR 新增一个机制时集合不变 ⇒ 零信号」= U6）；`nodes/n3/RESULT.md:254-255`（§5.3 的两种形态）。
- **建议动作**：父裁决 —— ① 若本通道**落地为纯 prompt 约定**，在 ADR 里显式写「本机制无清单，理由 = 无代码面」并把
  registry 条目标 `exempt(no-mechanism)` + `exempt_evidence` 指向该 ADR 段落（表态成本 > 0，符合 M3 精神）；
  ② 若**落地为 CLI**，按 `proving → active` 正常流程走，且第 3 步的「保留/停写」缺口见 §4 的 `stage3-not-manifestable`。

### R17 `no-stop-evidence-no-takeover` —— delegate 有的三件门控，plan 通道一件都没有

- **现象**：delegate 通道的三件是**同一套**：① **停机证据门控**（后端停没停有可判事实）；② **归属门控**（owner 会话仍存活
  ⇒ 拒绝被静默顶掉）；③ **亡主接管**（owner 消亡 ⇒ 放行，判据**复用**共享谓词 `frontAlive`，明令禁止第三套判活谓词）。
  plan 通道（`subagent` + attempt 台账）三件**全部缺失**：无「worker 已停」的可判事实（探针恒真，ADR `:299`）、
  `attempts[]` 按 D5 **不含 session id**（没有 owner 可判）、也没有可复用的判活谓词 ⇒ 「接管」只能落到人工确认
  （`reap --confirm`，`scripts/plan-topic-check.ts:591-594`）。⇒ **不能把 delegate 的「亡主接管语义」照抄到 plan 侧**：
  它的前提（`frontAlive`）在 subagent 会话上不成立。
- **依据**：`docs/adr/ADR-plan-delegate-engineering-session.md:88`（停机证据门控与亡主接管「全部不动」）、`:103`
  （亡主例外：**复用 `frontAlive`**，不另写第二份判断）、`:109-111`（「活后端 + 亡主」的唯一出口 = 既有亡主门控，
  **owner 亡主本身不消解冲突**）、`:118`（D7 不做自动抢占）；对照面：`docs/adr/ADR-plan-multi-session-collaboration.md:299`
  （探针恒真）、`:375`（父死子活的双写者缺口）。
- **建议动作**：① 在 plan 侧文档里**明写**「本通道无停机证据门控、无归属门控、无亡主接管」，禁止用 delegate 的词；
  ② 若父要补，先解决可判活谓词（`frontAlive` 不适用 ⇒ 需新谓词，而这正是 D7.5 明令禁止的「第三套谓词」风险）
  ⇒ 与 R10 的 generation 围栏**同批**考虑；③ 在此之前，接管一律写「人工确认 + 风险自担」，并把 F4/F5 的「不可检出」
  留在报告里（不得在合成稿里说成「有接管机制」）。

---

## 6. 待父裁决

1. **草案的字节何时钉**：本稿只能给「钉哪、为什么」（P1–P7），具体字节要等机制落地后从真树抽。父是否接受
   「先定字段与钉死点、后钉字节」这个顺序？（若不接受，任何现在写出的 `find` 都是**猜测**，会违反 README `:43` 的漂移守卫精神。）
2. **第 3 步的载体**：接受 `notes` 散文（本稿推荐，零机制改动）还是给 rollback schema 加 `retain[]` / `stop_writes[]`？
   后者是**改机制面**，本 topic 非目标 ⇒ 需另开 change。选前者时，必须在清单 `notes` 里写死「第 3 步不可机判」。
3. **`flow-convention-registry-gap`（R16）的归类**：`exempt(no-mechanism)` 是否适用于「prompt 纪律型机制」？
   M3 的 5 类里没有「有决策记录但无代码面」这一型；若父认为 `no-mechanism` 就是为它准备的，请明确（否则下一次
   有人会给它编空壳清单）。
4. **F5（双写体）是否要进判据面**：n4 的 J1–J20 里**没有**双写者判据；本稿也不新增（需 generation 围栏 = 机制改动）。
   若父要求「失败模式表里每条都必须有判据对应」，则 F5 这一条就是**结构性缺口**，必须在报告里如实写「无判据」。
5. **回滚顺序与既有清单的耦合**：本机制的清单若改 `prompts/plan.md` 的「多会话协作」节，就进入 README `:94` 的
   「文件删除型 / 共享删除型 / 区间重叠型」三型耦合 ⇒ 退役顺序 = `plan-collaboration-hardening → synthesis → base` 之外
   还要插本机制。本稿只登记，不裁定插入位置。

---

## 7. 自检

- 正文行数：> 100（含表格与代码块）。
- 失败模式：**8 条（F1–F8）**，必答 7 类全覆盖（F1 并行写冲突 / F2 合并残留 / F3 中途中断 / F4 僵尸 worker /
  F5 双活体写者 / F6 孤儿 worktree / F8 上游语义漂移），另加 F7 越界（唯一合并前硬闸）。
- 可检出性**三档都出现**：可机判（F1/F2/F3/F6/F7，且均注明前置条件）、仅显示提示（F3 的 `liveness_stale`、F6 的 info 级）、
  不可检出（F4/F5，以及 F1–F8 的「意图/归因」面）。
- 回滚路径：三步，每步**动作 + 落点 + 可验证判据**（含具体命令与期望输出）；保留项 / 清理项 / 对账项分表。
- 回滚条目草案：给了 JSON（含 `delete` / `edits` / `retire` / `verify`）与 **7 处必须逐字节钉死的串 + 原因**（P1–P7）。
- 反哺清单第二部分：**9 条（R9–R17）**，全部落到「现象 + 依据 path:line + 建议动作」；必覆盖项 = R9 / R10 / R11 / R12 / R13。
- `path:line` 引用 ≥ 8 处（实际 > 30，见正文；关键锚点：`scripts/plan-topic-check.ts:444-503`、`:484-491`、`:481-483`、
  `:587-629`、`:611-617`、`:312`、`:362`、`:259-263`；`lib/plan-topics.ts:49-50`、`:61`、`:211-213`；
  `prompts/plan.md:268`、`:282-283`、`:311`；`docs/adr/ADR-plan-multi-session-collaboration.md:142`、`:145`、`:230-234`、
  `:290`、`:298`、`:299`、`:330`、`:341-346`、`:348-350`、`:351-353`、`:354-357`、`:358-359`、`:375`、`:377`；
  `docs/adr/ADR-plan-delegate-engineering-session.md:88`、`:103`、`:109-112`、`:118`；
  `docs/adr/ADR-rollback-manifest-enforcement.md:47`、`:58-60`、`:64`、`:78`；
  `.rddf/rollback/README.md:43`、`:45`、`:47`、`:51`、`:91`、`:94-96`、`:114`、`:117-120`、`:150`、`:152-158`；
  `docs/architecture/plan-topics-topic-model.md:141`、`:143`、`:145`、`:147`、`:148`、`:149`；
  `nodes/n3/RESULT.md:131`、`:133-137`、`:196-200`、`:235-237`、`:244-248`、`:254-255`；`nodes/n4/RESULT.md:87-104`。
- 载荷 token：三条（`claim-spawn-gap` / `reap-no-revoke` / `stage3-not-manifestable`）**均与各自严重度标注同行**出现在
  「结论（第一屏）」的前三条边界；另两条次级边界（`orphan-worktree-no-lifecycle-owner` / `adr-line-drift`）各带单 token slug。
- 与 n3 / n4 的边界：冲突分类只引用不重写（F1 引 K2/K5/K6）、判据只在失败面消费（§2 表 + 「未落地」诚实口径），
  未改任何机制文件、未执行任何真实回滚。

## STATUS: COMPLETE
