# `.rddf/rollback/` —— 机制退役的回滚清单

每个文件 = **一个机制**的「退役脚本」：`delete`（要删的文件）+ `edits`（逐段改回原措辞）。
由 `scripts/rollback-drill.ts` 在**隔离 clone** 里执行，再跑清单声明的验证命令。

## 用法

```bash
# 只检查清单在当前内容上是否可执行（find 恰好 1 次 / delete 目标存在 / 不同路径重叠）
bun scripts/rollback-drill.ts .rddf/rollback/<mechanism>.json --dry-run

# 真演练：clone → 应用清单 → 跑验证命令（默认 `bun test tests/`）
bun scripts/rollback-drill.ts .rddf/rollback/<mechanism>.json

# 保留副本取证（打印路径）
bun scripts/rollback-drill.ts .rddf/rollback/<mechanism>.json --keep
```

退出码：`0` 通过 / `1` 失败（清单漂移或验证红）/ `2` 跳过（非 git 仓、clone 失败、嵌套调用）。

## 排空门（活跃写入者未排空 ⇒ 不得回滚）

`ADR-build-side-orchestration` D4/D10 / V12：**先停止新提交并排空/确认活跃写入者**，再按清单回退。
`scripts/rollback-drill.ts` 在应用清单前检查**真仓**（`--repo`，默认 git toplevel）的
`.rddf/state/pair.json`：仍有仍占槽（`dispatching` / `active`）的条目 ⇒ `drain_blocked` 拒回滚（exit 1）；
`pair.json` 缺失 = 无活跃写入者；损坏 ⇒ **fail-closed**。隔离 clone 无 `pair.json`（gitignored）
⇒ 演练不受宿主活体状态影响。

## 清单格式

```jsonc
{
  "version": 1,
  "mechanism": "commit-gate",          // 与文件名一致
  "adr": "docs/adr/….md",              // 决策真源（人读）
  "notes": "覆盖面 + 保留项 + 为什么",  // 人读；drill 不解析
  "delete": ["plugins/x.ts"],           // 仓库内相对路径；目标必须存在
  "edits": [{ "path": "prompts/x.md", "find": "…", "replace": "…" }],
  "retire": ["mech-a"],                  // 结构化退役：把这些机制在 registry 里转 `retired`
  "drill_env": {                        // 演练环境准备（不属于回滚步骤）
    "seed_files": [{ "path": ".rddf/state/role.json", "content": "…" }]
  },
  "verify": { "commands": [["bun", "test", "tests/"]] }
}
```

**判据（fail-closed，实现在 `lib/rollback-drill.ts`）**

- schema 非法 ⇒ 拒；
- `delete` 目标**必须存在**（不存在 ⇒ 清单已漂移）；
- `edits.find` 在**运行中的内容**里必须**恰好出现 1 次**（0 次 = 已漂移；≥2 次 = 无从确定改哪处）⇒ 清单与代码**同漂**，措辞一改就红，不会静默变 no-op；
- `delete` 与 `edits` **不得指向同一路径**（判同键 = `path.posix.normalize`，`./a.txt` 与 `a.txt` 视为同一路径）；
- `retire[]`（**结构化退役**，ADR 第 7 轮 / V16）⇒ 六条 fail-closed：registry 存在可解析、条目存在且组内不重名、来源态 ∈ {`active`,`proving`}、同清单归属、与「删整个登记面」互斥、与「edits 触碰登记面」互斥；**校验材料 = 应用前的 registry 原文**（转态按**身份**、不按可变字段 ⇒ 无状态自指）；
- **不做部分应用**：先全内存模拟（同一个文件的多条 edits 按声明顺序作用在运行中的内容上），全过才落盘。
- `edits.find` 是**字符串 pattern**（不是正则）⇒ 里面的正则元字符（`(`, `[`, `?`, `.` …）与 `$&` 都按**字面**匹配；`edits.replace` 也按**字面**落盘（函数式 replacement）⇒ `$&`、`` $` ``、`$'`、`$$`、`$1` 一律原样写入，**不**当作替换模式，无需转义。

**安全**：只在 `mkdtempSync(tmpdir())` 下的 clone 里动手（断言副本路径 ≠ 真仓）；验证命令带 `ROLLBACK_DRILL_CHILD=1`，嵌套调用默认拒绝。

**drill 基于 HEAD**：`git clone` 只含**已提交**内容 ⇒ 未提交改动不参与。改完清单要**先提交**再跑，否则测的是旧 HEAD。

## 与默认套件的关系（零成本漂移守卫）

`bun test tests/` 里有一条 `tests/rollback-manifests.test.ts`：用**同一个判据**（`planDrill`）在**当前工作树**上做内存校验（毫秒级、零写盘）—— `delete` 目标存在 / `find` 恰好 1 次 / 无路径重叠 / `mechanism` 与文件名一致 / `adr` 存在 / `verify` 非空。

⇒ 任何改动让某条清单漂移，**本次 `bun test` 立刻红**，不必等有人想起来跑 drill。

⚠ 它在 drill 的副本里**跳过**（`ROLLBACK_DRILL_CHILD=1`）：副本正是「清单已执行完」的状态，`find` 必然不再匹配 ⇒ 在那里跑会恒红。**真演练**（clone + 跑验证命令，≈30s/清单）仍按需手动执行 —— 本守卫证明「清单**现在**可执行」，drill 证明「执行后**仓库仍自洽**」，两者不能互替。

## 机制登记表（`registry.json`）—— L2 强制化

**它回答什么**：不是「已有的清单能不能跑」（那是上面的漂移守卫），而是「**该有的清单在不在**」：

```bash
bun scripts/rollback-registry.ts            # 人读：五态 census + 逐条报错（带判据编号）
bun scripts/rollback-registry.ts --json     # 机读
```

退出码：`0` 全绿 / `1` 有判据不通过 / `2` registry 缺失或 schema 非法（**不可判定**，不当通过）。

**组清单（1:N）**：机制之间存在**不可拆的内核耦合**时，退役必须同批 ⇒ 一份清单覆盖**一组**机制。
⇒ registry 条目用 **`manifest_ref`** 指向所属清单（`active` / `proving` 必填）；**多个机制可指向同一份清单**；
清单的 `mechanism` 字段 = **组名**；清单用 `adr` ∪ `adr_related[]` **逐条声明**组内各机制的决策记录
（M2 的**集合相等（双向）**：清单声明集 == 指向它的条目的 `adr_primary` 集 ⇒ 既不能声明没人指的 ADR，也不能漏声明）。
⚠ **组的边界是评审面**（ADR 的 U11）：须给出**调用点行号级依赖证据**；组划错 ⇒ 退役会连带撤掉不该撤的东西。

**存量债的分组（实测内核耦合 ⇒ 3 组）**：

| 组 | 成员 | 为什么同组（证据） |
|---|---|---|
| **G1 `delegate-slot-kernel`** | `front-multi-backend` / `front-stop-confirmation` / `front-stop-ownership` / `front-cancel-release` | `cancel`（CR）调用 `waitStopped`（SC，`lib/delegate-async.ts:2369`）与 `releaseSlotAuthorized`（SO，`:2451`）；`markCancelPending`（CR，`:2575`）是 MB 的 reconcile 排除条件 |
| **G2 `delegate-knowledge-delivery`** | `front-knowledge-capability` / `delegate-delivery-evidence` / `delegate-commit-attribution` | 共用 `kind` 契约与 ledger / `outcome` 枚举；**交付证据的已提交变更归因**与前两者共用同一份 `lib/delegate-core.ts` 接线与同一处退役面（同一 commit 里落地、同一 commit 里退役） |
| **G3 `role-class-write-set`** | `backend-handoff-role-class` / `class-write-scope-alignment` | 共用 `classAllowRoots`（`lib/delegate-core.ts:903`）与 3 份 prompt 的同一行 |

**共享 claim 与顺序纪律（同一文件的文本被多份清单 claim）**：

本仓实测：`prompts/plan.md` 被 **7 份**清单 claim（`plan-topics` / `plan-synthesis-offload` / `plan-collaboration-hardening` / `plan-delegate` / `delegate-slot-kernel` / `role-class-write-set` / `delegate-knowledge-delivery`），其中 **6 份存在字符级重叠（19 对）**（`delegate-knowledge-delivery` 编辑该文件但区间不与其余清单重叠）。按以下口径处理：

1. **默认允许共享 claim**：每份清单各自**从 HEAD** 出发 drill ⇒ 都能执行、都 PASS。`find` 恰好 1 次不禁止多份清单命中同一段。
2. **为什么 base 必须删合成节（实测因果，已复现）**：`tests/config-guards.test.ts` 的 AC7 用 `sectionOf(PLAN_MD, '交回后的收尾三问')` 取段 —— 段体从 `### 交回后的收尾三问`（`prompts/plan.md:184`）到**下一个 H2/H3**，HEAD 上那个边界是 `## 多会话协作`（`:207`）。**若只删 H2 而保留合成节（= 移除 `[27][28]` 的分层变体）⇒ 段边界消失 ⇒ 段体一路吞并到 `:239`（含 `#### 合成节点`）⇒ AC7 因 `m1`/`synth_*` 等 token 报「新标识符」⇒ 红**（复测：该变体树上**全量**跑 `bun test tests/`（不跳清单守卫）5 fail = **AC7 1 条**（唯一与「保留合成节」直接相关）+ 3 条清单守卫（共享 claim/delete 的连带）+ 1 条形态守卫；其中 AC7 用 `-t AC7` 单跑 1 fail、aSection 185-239）。**全量 base（含删合成节）为绿**（`last_drill` PASS）。⇒ 强行分层（base 不删合成节）会把 base drill 从绿变红。
3. **不要为了「少一处 rebase」移除上层的补丁**（实测反例）：曾把 `plan-collaboration-hardening` 的 6 条 `prompts/plan.md` 编辑移除 ⇒ 该机制单独退役后留下 **3 类 4 处**可执行指令悬空（`:310` 让跑已删的 `scripts/plan-models-check.sh`、`:271` 让用已删的 `plan-topic-check.ts add`、`:314`/`:217` 声称已删代码的 `settlement_missing` 结算门）⇒ **绿但错**，比「清单 rebase」严重得多（本文件开头的「不留仍在宣称该能力的残留载体」判据）。⇒ **纯补丁也不移除**，宁可让后退役者 rebase。
4. **退役顺序的可核口径（从清单 JSON 直接算，不需要新判据 —— 三型，缺一不可）**：
   - **文件删除型**：`A.edits[].path ∩ B.delete[] ≠ ∅ ⇒ A 必须先退役`（B 会删掉 A 要改的文件）。**全库实测 7 对**：`plan-collaboration-hardening → plan-topics`（6 条：`lib/plan-topics.ts` / `prompts/plan-worker.md` / `scripts/plan-topic-check.ts` / `tests/helpers/plan-topic-fixture.ts` / `tests/plan-synthesis.test.ts` / **`docs/architecture/plan-topics-topic-model.md`**）、`plan-collaboration-hardening → plan-synthesis-offload`（2 条：`scripts/plan-synthesis-check.ts` / `tests/plan-synthesis.test.ts`）、`plan-collaboration-hardening → governance-paths-config`（`.rddf/config/governance-paths.json`）、**`plan-synthesis-offload → plan-topics`（`prompts/plan-worker.md`）**、`plan-delegate → delegate-slot-kernel`（`lib/delegate-async.ts` / `tests/delegate-async.test.ts`）、`role-class-write-set → delegate-slot-kernel`（同上）、`delegate-knowledge-delivery → delegate-slot-kernel`（`tests/delegate-async.test.ts`）。⇒ plan 三份的**全序是 hardening → synthesis → base**（原有「base 与 synthesis 顺序自由」的写法是**错的**，已按本行的实测修正）。⚠ 这是**非内核耦合前提下**的图数据：base↔synthesis 按第 7 条须先建组清单，本行的顺序对它们**不适用**。
   - **共享删除型**（`delete[] ∩ delete[] ≠ ∅`）：**无顺序解**（谁后退役谁把该条从自己的 `delete[]` 删掉）。全库实测 2 组：`plan-collaboration-hardening ∩ plan-topics` = 3 个 `tests/plan-topics-{add,goal-review,settlement}.test.ts`；`plan-synthesis-offload ∩ plan-topics` = `tests/plan-synthesis.test.ts`。
   - **区间重叠型**（同一文件的 `edits[]` 字符级重叠）：顺序自由，但**后退役者必 rebase**。（⚠ **逐字重复的共享 claim 还受一条机判约束**：已登记锚点下两份的 `find` 必须**逐字相等** ⇒ `tests/rollback-manifests.test.ts` 的「共享 claim」断言钉住；理由 = drill 只要求 find「恰好命中 1 次」⇒ 整段与其前缀可各自命中 ⇒ 存在静默分叉）plan 相关实测（`prompts/plan.md`）：hardening ⟂ base 3 对、hardening ⟂ synthesis 3 对、base ⟂ synthesis 2 对（逐字重复 2470 + 1798 字符）、`base ⟂ plan-delegate` 1 对（base 改的 `edit:` 行落在 plan-delegate 的 4846 字符整段 `find` 内）。
   - ⚠ 不要用「引入顺序」当口径：它既无字段登记也不可机核。
> **锚点覆盖（U13 的可机判形态）**：`tests/rollback-manifests.test.ts` 的 `anchorCoverageProblems` 断言每个已登记锚点在**同一字面 `path`** 上被 **≥2 份**清单的 `find` 首行命中（删锚点行 / 路径分裂（含 `./` 写法）/ 空集合 / 重复 / 前缀歧义 ⇒ 红）。⚠ 未登记的新共享 claim 与「`find` 收窄到只剩锚点行」仍属评审面。

5. **累积退役时后退役者需 rebase**：前一份执行后，后者的 `find`（共享文本已删/已改）与 `delete` 目标（文件已删）可能失效 ⇒ 重算清单后再跑。这是**顺序退役的正常维护**，不是清单错误；drill 的「单清单从 HEAD」模型本就无法验证累积状态。「后退役者」= 本轮序列里较晚执行的那份；同 commit 退役两份时按第 4 条决定谁先、另一份在同 commit 里 rebase。
6. **顺序与 rebase 需求只记录在本文件与清单 notes**：退役动作本身**不留痕**（`retire[]`/M6 会删掉退役者自己的清单；registry 的 `active` 分支不校验 `watch[]` 存在性）⇒ **退役前**按第 4 条自检，不要指望事后发现。
7. **与「组清单（1:N）」的关系（本批不裁定，登记为阻塞前置）**：base↔synthesis **疑似**构成 `:72` 的「不可拆内核耦合」——载体级证据：base 的 `delete[]` 携带 `tests/plan-synthesis.test.ts`，而该测试从 `lib/plan-topics.ts` 取 `parseGraph` ⇒ base 单独退役会连带删掉 synthesis 的判据载体（synthesis 仍 `active`、`scripts/` 仍在，却已无测试）。按 `:72` 的「**必须同批**」与 U11「组边界归评审（须**调用点行号级**证据 + 反向代价确认）」⇒ **退役 base 或 synthesis 的前置条件是先建组清单**，本批**不裁定**该组是否成立、也**不建**组清单；**本批的第 4/5 条顺序+rebase 口径只适用于非内核耦合的共享 claim**（区间重叠、共享 delete、纯文本补丁），**不得**被用来绕过 `:72` 的「必须同批」。根因修法（影响面小于组清单）= 把 `parseGraph` 抽到共享模块。
8. **验证口径**：单清单 drill 的 PASS = 「该机制退役后 `bun test` 全绿」；它**不**证明「其余清单仍可执行」（副本里被跳过的清单守卫正是这一面）。要检查其余清单的 `find` 是否仍有效，在 `--keep` 副本里手动跑一次清单守卫，并按错误类型区分：`find_count`/`mismatch` = 共享 claim 的顺序耦合（按第 5 条 rebase）；`missing_file` = 共享 `delete`（第 4 条第二型，删掉该条）或上游已删文件（第 5 条 rebase）。
9. **第 4 型：符号/契约被依赖型（单向分层依赖，2026-12-27 补）**：A 的 `delete[]` / `edits[]` 会移除模块、导出符号或输入字段语义，而 B 清单覆盖的**存活代码或测试**仍 import / 调用 / 传入它，且上面三型（`edits∩delete`、`delete∩delete`、区间重叠）都推不出这条边 ⇒ 适用本型。
   - 判据（可核）：`bun scripts/rollback-drill.ts <A> --keep` 的失败根因是「B 的存活代码/测试仍引用 A 删除或改语义的符号」；且 **B 自身 drill 可独立 PASS**（可独立退役）。
   - 处置：B 先于 A（记 `B → A`）；后退役者在同批按第 5 条 rebase。**只有双向不可拆**（两侧都无法独立 drill PASS）才走第 7 条的组清单合并。
   - 已登记边：`build-side-orchestration → delegate-knowledge-delivery`（A=G2 删 `lib/delegate-commit-attribution.ts` 与 `lib/delegate-core.ts` 的交付证据段；B=bso 的 `lib/delegate-async.ts:96-102` import 该模块 6 符号 + `:4150-4169` `assembleDeliveryEvidence`）—— 证据 = `.rddf/rollback/registry.json` 的 `proving_debt`（`kind:"upstream_consumer"` / `retirement_requires:["build-side-orchestration"]` / `review_epoch:1`）+ 评审真源 `.rddf/reviews/rollback-proving-review.md`（epoch 1）。
   - ⚠ 第 4 条首项「全库实测 7 对」是手维护快照；2026-12-27 静态重算 `A.edits[].path ∩ B.delete[]` 得 **12 条有向边**（含 `commit-gate ↔ delegate-knowledge-delivery` 互逆对、`build-side-orchestration → delegate-slot-kernel`）⇒ **退役前从清单 JSON 现算，勿照抄散文表**。
   - **有序退役 runbook（G2 若真退役）**：① 隔离 clone 顺序 `applyDrill(bso)` → `applyDrill(g2)`，**跑全量 `bun test tests/`（`ROLLBACK_DRILL_CHILD=1`）取证之前**先同步评审真源 `.rddf/reviews/rollback-proving-review.md` 的**对应成员行**（`- <mechanism> <kind>`）—— `retire[]` 会清 `registry.json` 里的 `proving_debt`，而名单与「挂长期债集合」**双向相等**（M10）⇒ 名单里残留已退役成员 ⇒ `M10` 红 ⇒ drill 的验证段必红；**只推进 epoch 无效**（成员行仍双向不等）⇒ 要么给清单补针对这些唯一成员行的 `edits` 使其随 `applyDrill` 原子落盘，要么由 architect 在同批改评审真源；② 真仓**同一原子批次**应用两份 + 重算被 bso 弄漂的其余清单锚点（2026-12-27 静态预筛 4 份：`delegate-slot-kernel`（当时 `proving`）/ `role-class-write-set` / `front-user-interface-boundary`（`active`）/ `model-fallback`（`active`）；后两份改锚点即触发 V8 重跑 drill 回填）+ **同批同步评审真源成员行**；③ 从 `proving` 经 `retire[]` 直接转 `retired`（**不**先转 `active`）。⚠ 全部 **`proving_debt`（含 `bootstrap`）**清零时，评审文件与顶层 `proving_review_epoch` 可同批删除/缺省；**若仅剩 `bootstrap` 债**（当期自举，不进名单）⇒ 须**保留**评审文件与**相等**的 epoch（成员名单可为空）—— 机器判据的豁免条件是「零 `proving_debt`」，不是「零长期债」。
   - ⚠ **评审真源的书写格式（机器判据面）**：全文**恰好 1 个**单行 `<!-- proving-review-epoch: N -->` 与**恰好 1 个**单行 `<!-- proving-review-date: YYYY-MM-DD -->`；其余行只能是 `- <mechanism> <kind>`（`kind ∈ {upstream_consumer, interlocked}`）—— 空行、`#` 标题行、单行 HTML 注释行被容忍，但**普通散文段落、多行 HTML 注释、表格**都会被 M10 判红 ⇒ 评审文件里只写这几种形态。

⚠ 另有 **2 条已判为「退役 = 重写」⇒ 豁免**（`no-single-baseline`，证据 `.rddf/reviews/rollback-exempt-role-identity-canonical.md`）：
`role-session-identity` / `canonical-root-normalization` —— 教学面落在 `prompts/build.md` 的**原生**角色矩阵段内（实测删段 ⇒ 39 处红 + 引用悬空 ⇒ 没有 `find/replace` 形态），且连带面落在**已登记为 active 的机制**上 ⇒「回退到先前状态」的前提不成立。

**六态**（判据编号见 `docs/adr/ADR-rollback-manifest-enforcement.md` 的 M1–M9）：

| 状态 | 含义 | 清单 | 证据 | 债指针 |
|---|---|---|---|---|
| `declared` | 已签、**未落地** | 无 | — | — |
| `unmanifested` | **机制在跑、清单待写**（存量债） | **不得有** | — | **必填**（`pending/<mechanism>.md`，逐机制命名） |
| `proving` | **过渡态**：已落地、清单已写、**演练证据待回填** | 必填 | 可缺失（存在即须新鲜） | — |
| `active` | 已落地 + 清单齐 + **演练证据齐且新鲜** | 必填 | 必填 | — |
| `retired` | 已退役 | **不得有** | `retired_at` + `retired_evidence` | — |
| `exempt` | **该机制不该有清单**（闭集 5 类） | **不得有** | `exempt_class` + `exempt_evidence` | — |

⚠ **`proving` 为什么存在（自举死锁）**：机制落地的那个 commit 里，条目无法同时满足
「`declared` 的 watch 路径尚不存在」与「`active` 的演练证据已回填」——
**证据只能由已提交的清单跑出来 ⇒ 必然晚一个 commit** ⇒ 没有过渡态就永远转不了 `active`。
⇒ `proving` = 清单已写、机制已落地、**演练待跑**；回填证据后转 `active`。

**债指针**（`pending/<mechanism>.md`）：`unmanifested` 机制的**逐机制**欠账说明（为什么还没写 / 清单要覆盖哪些落点 / 锚点在哪）⇒ 债**可见、可清账**（写完清单 ⇒ 删债文件 + 条目转 `active`）。
⚠ 债**不是豁免**：`exempt` = 「不该有清单」，`unmanifested` = 「该有但还没写」⇒ 两者表态成本相同，但机器前提不同（`exempt` 要**闭集理由 + 证据**，`unmanifested` 要**逐机制债指针 + 在跑锚点**）。

**守卫**：`tests/rollback-registry.test.ts`（零成本：只读文件 + 内存比较，不 spawn / 不跑 drill / 不 clone）；
判据本体在 `lib/rollback-registry.ts`（纯逻辑层，**ADR 是决策真源**，两处口径冲突回 ADR）。

## 现有清单

| 清单 | 机制 | 规模 | 实测 |
|---|---|---|---|
| `commit-gate.json` | commit 工具层验证门（`ADR-commit-verification-gate`） | delete 9 + edits 29 | `809 pass / 0 fail`（隔离副本） |
| `plan-topics.json` | plan 侧多会话协作：`plan-worker` + topic checker（`ADR-plan-multi-session-collaboration`） | delete 4 + edits 14 | `983 pass / 0 fail`（隔离副本） |
| `plan-delegate.json` | plan 侧工程派发（`ADR-plan-delegate-engineering-session`）—— **能力面**退役 | delete 0 + edits 48 | `1024 pass / 0 fail`（隔离副本） |
| `model-fallback.json` | 模型降级链插件（**无 ADR** ⇒ 决策真源 = 验收报告） | delete 6 + edits 14 + retire 1 | 见清单的 `last_drill` |
| `delegate-slot-kernel.json` | **G1 组清单**（delegate 槽位 / 停机 / 归属 / 取消释放内核链 ⇒ 4 机制同批退役） | delete 5 + edits 35 + retire 4 | 见清单的 `last_drill` |
| `delegate-knowledge-delivery.json` | **G2 组清单**（知识后端 `kind` + 交付证据 + **交付证据的已提交变更归因** ⇒ **3 机制**同批退役） | delete 5 + edits 79 + retire 3 | 见清单的 `last_drill` |
| `role-class-write-set.json` | **G3 组清单**（`role_class` 选类能力 + verifier 写集 ⇒ 2 机制同批退役；**退役能力、保留字段**） | delete 2 + edits 126 + retire 2 | 见清单的 `last_drill` |
| `rollback-manifest-enforcement.json` | **L2 强制化机制自身**（退役 = 撤守卫 + 删 registry + 删本清单） | delete 5 + edits 3 | 见清单的 `last_drill` |

> **清单清单以 `registry.json` 为准**（L2 强制化）：本表只是**人读摘要**，改清单/改机制都先改 registry。

### 无回滚面的新增件（2026-12-04 登记）

`tests/plugins-tracked.test.ts`（插件目录**入库完整性**守卫）、`scripts/probe-models.sh`（模型**实跑探针**）、
`tests/helpers/real-repo-git.ts::trackedFilesInRepo`（第 3 个真实仓 git helper）——
它们是**新增件**（不是「可回退到某个过去状态」的机制）⇒ **不进清单**（退役 = 直接删文件）。

**2026-12-10 登记**（catalog 存活守卫批）：`scripts/model-catalog-check.ts`（模型 id 的 **catalog 存活判据** CLI）、
`tests/model-catalog.test.ts`（它的守卫用例）、`tests/fixtures/model-catalog.verified.json`（**已核验清单**快照）——
同为**新增件** ⇒ 不进清单（退役 = 直接删文件）。

⚠ **与 `model-fallback` 清单的耦合（登记）**：`docs/model-fallback-usage.md` 在
`model-fallback.json` 清单的 `delete[]` 内 ⇒ 该机制退役后**文档被删、守卫脚本留存**。
⇒ 本守卫**刻意不随 `model-fallback` 退役**（它还覆盖 agent 主模型与内置链面；且对
`model-fallback.json` / `lib/model-fallback-core.ts` 缺失做了「该面不参与判定」容错）
⇒ 退役后它**降级为「只守 agent 主模型面」并继续可用**（不是孤儿载体）。

✅ **已解除的耦合（2026-12-19）**：`role-class-write-set.json` 的 `edits[124]` 原先整块锚定
`tests/real-repo-git-budget.test.ts` 的 `REAL_REPO_GUARDS` 并把数组清空（⇒ 新增真实仓守卫即触发
`find_count` 漂移，且回滚会误抹 `plugins-tracked` 守卫的预算登记）；已收窄为只移除 AC10④ 那一项
（`replace: ""`，数组其余项保留）⇒ 上述守卫的**预算登记**在回滚后保留。

✅ 无悬空引用的一处：`docs/model-fallback-usage.md` 的探针指向（`scripts/probe-models.sh`）在 `model-fallback` 回滚时**随该文件一并删除**（该文件本身在该清单的 `delete[]` 内）⇒ 回滚后不留「指向已删脚本」的引用。**不处置**：处置它需要把元守卫的断言改成
「凡用 git 的测试文件都必须在清单里」⇒ 那会让本清单的回滚**当场变红**（清单自身要改自己的回滚面 ⇒ 循环）。

## 「骨架机制」怎么退役（plan-delegate 的实测结论）

`plan-delegate` 是第一个**触到骨架**的清单 —— 但它能做，靠的是「**有回退基线**」（plan 的五项 delegate 放行是 2026-11-13 才加的），不是「它是能力面」。

- **能做**：配置关闸（撤 plan 的五项 delegate 放行）+ 代码回退一处（`sessions` 的 owner 过滤）+ 退役 prompt 的**发起侧**教学（通道 / 选类表 / 派发参数 / 硬规则）+ **20 余处守卫从「两个主体」收窄为「一个」**。
- **不能做（不属清单能力范围）**：退役**内核**（D2 `plan_ref` / D5 `owner_agent` / D7 优先级 / `role_class`）—— 那要连带回退四个其它 ADR 的增量（≈11k 行代码与测试）⇒ 是**重构**，不是清单。
- **代价**：① 守卫覆盖面**变窄**（对象从 front+plan 变成 front）⇒ 这是**收窄**，不是放宽 —— 但每处收窄都是一次判断（本次 48 条 edits 里 20 余条是这类判断）；② 退役后 `plan.md` 的**消费侧**三小节成为**死教学**（plan 不再派发却仍在讲怎么读派发结果）⇒ 登记为残留。
- **教训**：ADR 的「回滚口径」是**写它那天**的快照。实测（留痕 `.rddf/reviews/plan-delegate-rollback-drill.md`）：「三步即可回到现状」**形式上成立**（三步 + 3 处同步 ⇒ 套件可绿），**实质上已半退役**（prompt / 文档 / 守卫仍宣称 plan 能派发 ⇒ prompt 与权限层互相矛盾 ⇒ 复现 v2.44 事故形态）⇒ 判据不是「套件绿不绿」，而是「prompt / 文档 / 守卫是否还在宣称那个能力」。

## 保留项（实测得出，不是偏好）

回滚**退役的是机制**，不是决策记录本身 —— ADR / CHANGELOG / 评审报告一律保留。除此之外，以下**必须保留**，否则套件红：

- `tests/commit-gate-d9-registration.test.ts`（commit-gate 的 V10 载体）与 `.rddf/commit-gate.json`（门禁声明）—— 各有守卫断言其存在；
- `docs/MULTI-AGENT-DESIGN.md` 的 §2.8.8（D9 索引段）与 §3.4 的 **D9⑯ 指针行** —— 载体用例以「索引段之外仍提到 D9⑯」为前提。
- `.rddf/plan-topics/**` / `.rddf/state/plan-sessions/`（每会话一文件；plan-topics）—— 已落盘的协作文档是版本化产物，退役后停止写入即可。

## 机制 ⇒ ADR **并不成立**（实测）

`model-fallback` **没有 ADR**（它的验收报告自述「本仓库无 ADR（§arch-docs 判定态 3）」，决策记录 = 该报告）。
⇒ 本仓存在**无 ADR 的机制** ⇒ 清单的 `adr` 字段允许指向**验收报告 / 其他决策记录**（`model-fallback.json` 即指向 `.rddf/reviews/model-fallback-verify.md`）。
⇒ 这同时暴露了 `ADR-rollback-manifest-enforcement` 的 **M2 口径缺口**：`adr_primary`「必须落在 `docs/adr/`」对这类机制**不成立** ⇒ 该机制无法合法登记 ⇒ **已补口径**（2026-11-21 第 3 轮增量）：M2 的指针闭集改为「**决策记录闭集**」= `docs/adr/` ∪ `.rddf/reviews/*-verify.md`（指针**语义**是否对应本机制归评审，见 U8）。

## 哪些机制适合做清单（边界）

**真正的判别式不是「能力面 vs 内核」，而是「有没有回退基线」**：

| 机制类型 | 可做清单？ | 为什么 | 实测样本 |
|---|---|---|---|
| **后加机制**（有「引入之前」的状态可回退） | ✅ | 回退目标是一个**真实存在过**的状态 ⇒ 逐段 `find/replace` 即可到达 | `commit-gate` / `plan-topics` / `plan-delegate` |
| **原生机制**（自初始提交就在） | ❌ | **没有回退目标** ⇒ 所谓「退役」= 从零设计一个没有它的状态 = **重写** ⇒ 需 ADR + change，不是清单 | `role-gate`（见下） |

**原生机制的实测数据（2026-11-20，隔离副本）**：
- `## 角色矩阵` 段在 `prompts/build.md` 里 **608 行**、97 处 `role` 提及；删掉它 ⇒ **39 处红**（而 `plan-delegate` 的「三步」只有 4 处红）。
- `git log --diff-filter=A -- prompts/build.md` ⇒ 最早版本 = **`132f389`（初始提交）** ⇒ 角色系统**没有「之前」**；`auto_switch_window` / 授权窗口同样自 `132f389` 起就在。
- 删掉后会留**悬空引用**：`## 输出`、`§HANDOFF`、`§越权处理` 都 `⇒ 按 §需要用户裁决时 …`，而该节在角色段内 ⇒ 必须**重写**这些引用，不是删掉就完。
- `role_class` 增量同样不可清单化：跨 **19 个文件**（`lib/delegate-core.ts` 64 处、`tests/delegate-core.test.ts` 58 处）；其 ADR 的回滚口径是「**停传** `role_class`」（**运行期用法**），不是代码/文档回退。

⇒ **结论**：清单适合**后加机制**（能指出「退回到哪天」）；**原生机制**的退役是一次**产品形态变更**，必须走 ADR + change。

⚠ **清单之间会耦合**：每个清单只对**它写就时的树**有效；在真实仓执行过一次回滚后，其它清单可能因措辞已变而失效（`tests/rollback-manifests.test.ts` 会立刻红）。回滚是**单向**操作。
