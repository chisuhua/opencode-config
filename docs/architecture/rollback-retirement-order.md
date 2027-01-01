# 有序退役链：FPO → FEH / BSO → G1（+ 实例戳证据隔离）

> **本文件是「当前态快照 + 顺序关系」，不承担决策本身**（决策与代价在 `docs/adr/ADR-rollback-manifest-enforcement.md`）。
> ⚠ **快照基线 commit：`a1c8123`（2026-12-31）**；本文含**行号级**测量（import 清单 / 块位置）⇒ 行号会随提交漂移
> ⇒ **执行前一律以 `bun scripts/rollback-registry.ts` 与 `planDrill` 现算为准，禁抄本文的静态计数**。
> ⚠ **本文不改任何机制面**：registry / 清单 / 实现均不动；文中的「缺口」是**如实登记的待办**，不是本文已修的内容。

## 1 为什么要有这张链图

机制退役不是「逐个删文件」，而是**有顺序的**：后一环的回滚面会删掉前一环仍然依赖的文件 ⇒ 顺序错 ⇒ 演练必红。
这条链此前散落在 **2 份 review 文件 + 3 份清单的 `notes` + registry 条目**里 ⇒ 每批都要人重新拼一次。
本文只固定「环序 / 每环的前置 / 当前阻塞 / 解锁动作 / 判据」⇒ **不重复** ADR 的决策叙述。

## 2 真源分层（谁说了算）

| 层 | 真源 | 内容 |
|---|---|---|
| 口径与取舍 | `docs/adr/ADR-rollback-manifest-enforcement.md` | M1–M10 / D5b / V16 / V18 / U1–U14 的定义 |
| 登记与债 | `.rddf/rollback/registry.json` | 条目的 `state` / `manifest_ref` / `watch[]` / `proving_debt`（**债字段在条目上，不在清单里**） |
| 清单操作字段 | `.rddf/rollback/*.json` | `delete[]` / `edits[]` / `retire[]` / `drill_env` / `verify.commands` / `last_drill` |
| 判据代码 | `lib/rollback-registry.ts`（`checkRegistry`）+ `lib/rollback-drill.ts`（`planDrill` / `applyDrill` / `drainGateProblems`） | M1–M10 与 V16 的实现 |
| 真树守卫 | `tests/rollback-manifests.test.ts` / `tests/rollback-registry.test.ts` | 清单在场性 / 可执行性 / 形态基线 / registry 一致性 |

## 3 链的环序

```
退役执行方向（先退 → 后退）；`retirement_requires` 字段住在**下游**条目上，指向**上游**机制：

环 1  front-pipeline-orchestration (FPO)          registry: active（last_drill: pass 2026-12-31）
        ├─ retirement_requires ──► 环 2a  front-engineering-pipeline-handoff (FEH)   proving
        └─ retirement_requires ──► 环 2b  build-side-orchestration (BSO)              proving
                                            └─ retirement_requires ──► 环 3  G1 组（delegate-slot-kernel）4 条
                                                                                       + host-control-state-evidence-isolation
BSO 的另一路下游：G2 组（delegate-knowledge-delivery 3 条）同样 `retirement_requires = ["build-side-orchestration"]`
```

| 环 | 机制（registry `mechanism`） | 清单 | registry 态 | 债（`proving_debt`） | 退役前置（`retirement_requires`） |
|---|---|---|---|---|---|
| 1 | `front-pipeline-orchestration` | `front-pipeline-orchestration.json` | `active` | — | — |
| 2a | `front-engineering-pipeline-handoff` | `front-engineering-pipeline-handoff.json` | `proving` | `upstream_consumer` | `["front-pipeline-orchestration"]` |
| 2b | `build-side-orchestration` | `build-side-orchestration.json` | `proving`（**recut 已落 + 隔离演练 PASS**，`017617f`） | `upstream_consumer` | `["front-pipeline-orchestration"]`（**已解锁**：FPO 已 `retired`） |
| 3 | G1 组 4 条（`front-multi-backend` / `front-stop-confirmation` / `front-stop-ownership` / `front-cancel-release`）+ `host-control-state-evidence-isolation` | `delegate-slot-kernel.json`（组清单） | `proving` | `upstream_consumer`（5 条的 `kind` / `review_epoch` / `close_conditions` / `retirement_requires` 同形；**`evidence` 指向不同**：4 条指 G1 决策文件、host 指其自身证据文件） | `["build-side-orchestration"]` |

⚠ **环 2a 与 2b 各自独立退役窗口**（都只等环 1 ⇒ 环 1 退役后**二者都解锁**；**不得**放进同一份清单的 `retire[]`、
也**不得**用官方 CLI 一次联合退役（V16④ 单清单归属 + CLI 只收一份清单路径）；二者无相互依赖 ⇒ 本表约定**各自单清单退役**；
若将来要跨清单同窗退役，只能按 §4.3 拓扑 A 式**人工顺序 `applyDrill`**（README **第 9 条 runbook 子项**（顺序 `applyDrill` 的既有先例）+ **第 5 条**（同窗 rebase 纪律）已有做法）或另案扩官方联合通道）
⇒ 且 **FEH 不被 BSO 的 recut 阻塞**（它只等 FPO）。
⚠ **环 3 必须晚于 2b**（V16⑦：上游未 `retired` ⇒ `retire[]` 必拒、**零写入**；V16⑦ 只对**挂着非空
`retirement_requires`** 的条目生效 ⇒ 手工清债路径下该门不再拦 ⇒ 那条路归 **U14 人审**）。

## 4 每环的当前阻塞与解锁动作

| 环 | 当前阻塞（实测） | 解锁动作（谁做） | 判据（机判） |
|---|---|---|---|
| 1 FPO | ✅ **已真实退役**（`3912cee`；排空门 / 隔离演练 PASS / 真仓 `applyDrill` / 验收全绿） | 已完成 | 条目 `state == "retired"` + `retired_at` + `retired_evidence == adr_primary` + 无 `proving_debt`（M6 / M10 / M1 复查）；清单自删 |
| 2a FEH | ✅ **已真实退役**（`f7bef8c`；同批 rebase G2 的 1 条 `find`） | 已完成 | 同上（验收全绿） |
| 2b BSO | 环 1 **已退役**（`3912cee`）；清单已按 post-FPO/post-FEH 文本 **recut + 官方单清单隔离演练 PASS**（`017617f`）⇒ 清单本身可回滚性已闭合。真退役仍开放：post-BSO 树需同批 rebase **6 份下游清单 / 17 条 `find`** + **6 份 active 清单 V8 重演练** | 按路径 B 留作 §3-A1 与 G1 退役同批（自动重锚经验证会产生语义错锚/形态基线违规，已弃用未落真仓）⇒ 之后 `retire[]` 退役 | 同上（**AC-7 整体仍保持未勾**；证据 `.rddf/reviews/front-pipeline-checker-coverage-rollback.md` §8） |
| 3 G1（5 条） | 等环 2b 先退 **且** 清单自身的三类缺口**已补**（2026-12-31 builder 批，见 §4.2）⇒ 余 **G1↔G2 `edits ∩ delete` 交叉边**待环 2b 后处理 | 环 2b 退役后：rebase 失效锚点（`plugins/delegate.ts` / `tests/config-guards.test.ts` / `tests/delegate-tool.test.ts`）⇒ 隔离演练 exit 0 ⇒ 同批 rebase **外围清单**（G2 / `plan-delegate` / `role-class-write-set` 等，执行前 `planDrill` 现算）⇒ 真执行 `retire[]` | 5 条 `state == "retired"` + 无 `proving_debt`/`watch`/`manifest_ref` + 清单文件不存在 + registry CLI exit 0 + 非 drill 全量绿 |

### 4.1 BSO 的**两态**症状对照（recut 的目标就在这里）

| 态 | 合法性 | 残留症状 |
|---|---|---|
| `FPO 在位` + `apply(BSO)` | ⚠ **仅诊断用**（V16⑦ 禁止据此退役） | 残留 FPO 侧两行顶层语句（`pipelineRuntimes.clear()` / `pipelineBeforeNodeHook = undefined`）+ 孤儿 `}`；残留 `from "./build-adapter.ts"` 导入（`:109-116` 块未被 BSO 删）；BSO `edits[129]` 过度删除 `front-contract` / `delegate-commit-attribution` 的 import ⇒ 使用点符号悬空 |
| `apply(FPO)` → `apply(BSO)` | ✅ 合法顺序方向 | `:106-116` **已被 FPO 自己的 edit 删空**；残留 = BSO 删除块**未含收尾 `}`** ⇒ 孤儿 `}`（post-apply `:2658`）⇒ 语法坏 |

⇒ **recut 口径**：`find` **只锚 post-FPO 文本中仍存在的字符串**（对已被 FPO 删空的文本设 `find` ⇒ `find_count = 0` ⇒ 演练在 `planDrill` 阶段即拒）；
目标态 = BSO 自身的语义回退目标（不回退无关的后续增量）；**必须保留** A0 的 `plugins/delegate.ts` legacy import 回退、
存活的 `tests/delegate-plugin-load.test.ts`（回滚后仍须通过）、以及删除评审名单中 BSO 行的 edit。
⚠ BSO 最近一次**已记录**的 PASS 基线 `fdbaef7` **早于 A0** ⇒ **不可整段照搬**其回退产物。

### 4.2 G1 清单的缺口（**已补：2026-12-31 builder 批**；余 1 条交叉边待环 2b 后处理）

⚠ **已补（builder 批，`.rddf/rollback/delegate-slot-kernel.json`）**：

1. **`retire[]` 已增 `host-control-state-evidence-isolation`**（现 5 条）—— 否则 `delete[]` 自删清单 + 删该条的 `watch[]` 文件后，
   它会以 `proving` 指向**已删清单** ⇒ **M1 / M9 / M7** 红（**M2** 间接；⚠ **M10 在该态不触发**，host 的债形状仍合法）。
2. **评审名单清理已补 2 条 `edits`**（删本组 **5 条**长期债行：G1 四条连续块 + host 一行）⇒ M10 的名单 ↔ 长期债集合双向相等
   （与 BSO / FEH 清单同法）。
3. **A1 的两处存活引用已补 4 条 `edits`**：`tests/delegate-tool.test.ts`（去掉 `lib/delegate-async.ts` 的 import，
   墓碑改经 `lib/delegate-core.ts` 的 `readPairs`/`writePairs` + `nextClaimGen` 写）+ `tests/config-guards.test.ts`
   （`:6467` 的 legacy `dispatchToolDefinition` 调用点 ⇒ 改用 `delegateToolDefinition`；`:6495` 的 `readFileSync` 循环去掉
   `lib/delegate-async.ts`）⇒ 删掉 `lib/delegate-async.ts` 后**存活代码不再引用它**（余下命中只在注释里）。

⚠ **仍开放（环 2b 退役后才处理）**：**G1↔G2 的 `edits ∩ delete` 交叉边** —— G1 的 `delete[]` 删 `tests/delegate-async.test.ts`
而 **G2（`delegate-knowledge-delivery`，3 条 `proving`）的 `edits` 仍编辑它** ⇒ G1 退役后 G2 清单会在 `planDrill` 报 `missing_file`；
另：本次把 host 并入 G1 时新增的 `tests/delegate-commit-attribution.test.ts` edit 落在 **G2 的 `delete[]`** 内
⇒ **G1 退役必须同批 rebase G2**（以及仍编辑被删路径的 `plan-delegate` / `role-class-write-set`；**执行前以 `planDrill` 现算，禁抄静态计数**）。

⚠ **口径提示**：`bun scripts/rollback-drill.ts .rddf/rollback/delegate-slot-kernel.json --dry-run` 在当前 HEAD **看不到**第 1 项缺口
（dry-run 只报 V16⑦ 的 `retire_order_blocked`；`find_count` / `missing_file` 均命中）⇒ 它是**应用后**的 registry 状态缺陷
⇒ **只能靠人工核对**发现 ⇒ 修缺口时按 **M1 / M9 / M7** 三门逐条验。

### 4.3 真实退役的**执行通道**与每批必跑门

⚠ **官方 CLI 只做隔离副本演练，不改真仓**（`scripts/rollback-drill.ts`：真仓永远只读 ⇒ clone 到临时目录 ⇒ 只对副本 `applyDrill`）；
`retire[]` **不是 CLI 子命令**（由 `planDrill` 模拟进写入计划、`applyDrill` 落盘）；且 **`lib.applyDrill` 既不查排空也不跑验证**
（排空门在 CLI 包装层 / `drainGateProblems`）⇒ 直接调 `applyDrill` 会绕过排空门。

**真执行 runbook（顺序固定）**

1. **停新提交**并显式 `drainGateProblems(真仓)` 无 `drain_blocked`（真仓 `.rddf/state/pair.json` 无占槽条目；损坏 ⇒ fail-closed）。
2. **隔离副本预演**：clone 后先按各清单的 `drill_env` 执行 `seedDrillEnv`（`lib.applyDrill` **不**跑它 ⇒ 手工预演必须自己 seed；
   否则缺 gitignored 的 `.rddf/state/role.json` 可能假红）⇒ 按同一序列 apply 计划内清单 ⇒ 完成全部受影响清单 rebase + 评审名单同步 ⇒ 副本内**不带**
   `ROLLBACK_DRILL_CHILD` 跑 `bun test tests/` **与** `bun scripts/rollback-registry.ts` 全绿
   （⚠ drill CLI 给验证命令带 `ROLLBACK_DRILL_CHILD=1`，而 `tests/rollback-manifests.test.ts` 在该环境下**整组跳过**
   ⇒ **两者不可替代**）。
3. **真仓当天**重跑 `applyDrill`（按 `retire[]` 的**应用前磁盘 registry** 逐份串行执行）⇒ ⚠ **禁止从 drill 副本拷回 `registry.json`**。
4. **落地态**再跑非 drill `bun test tests/` + `bun scripts/rollback-registry.ts` 全绿。
5. **内容被改的存活 `active` 清单**同批按 V8 重跑演练回填 `last_drill`；若中间退 `proving` ⇒ 按 M10 挂**当期** `bootstrap` 债
   （`close_conditions: ["drill_pass"]` + `since` 不早于评审日 + 不进评审名单）⇒ 回填转 `active` 时同批清掉。
6. **提交纪律**（ADR D7）：清单改动 ⇒ **先提交**再演练（drill 基于 HEAD）⇒ 回填后再提交（`commit → drill → 回填` 或 `amend`）。

**拓扑已定（用户 2027-01-01 拍板）：拓扑 B** —— FPO 先独立落一个提交（`3912cee`），FEH 已独立退役（`f7bef8c`），BSO 停在 recut+演练 PASS（`017617f`）待 A1 同批

| 拓扑 | 做法 | 代价 |
|---|---|---|
| **A** 同一原子窗口顺序退役 FPO + BSO | 副本从 pre-FPO HEAD 顺序 `applyDrill(FPO)` → `applyDrill(recut BSO)` ⇒ 外围 rebase ⇒ 非 drill 全量 + registry CLI ⇒ 真仓同批顺序落盘 | 一次落地窗口内改两个机制 ⇒ 爆炸半径大 |
| **B** FPO 先落一个提交，BSO 批再 recut | FPO 先真实退役并提交 ⇒ 在 **post-FPO HEAD** 上 recut BSO ⇒ 官方**单清单** CLI 隔离演练 ⇒ 回填 `last_drill` ⇒ 再执行 BSO `retire[]` | 多一个落地窗口；但全程可用官方 CLI + V8 证据链 + 真树守卫闭环 |

⚠ **BSO 不必先转 `active`**：`retire[]` 允许来源态为 `proving`（V16③）⇒ 可 `proving → retired` 直接退役（清单随之自删）。

## 5 机器门（引用 + 精确口径，不复述定义）

| 门 | 落点 | 对本链的含义 |
|---|---|---|
| **V16⑦** 退役顺序前置 | `lib/rollback-drill.ts::planDrill`（`retire_order_blocked`） | 只对**挂着非空 `retirement_requires`** 的条目生效；拒的是 `planDrill`/`applyDrill`（**零写入**），不是「测试跑红」 |
| **V16③** 退役来源态 | `lib/rollback-drill.ts`（`retire[]` 六条 fail-closed） | 来源态 ∈ {`active`,`proving`} ⇒ **`proving` 可直接退役**；`retired_evidence` 由 `planDrill` 写成 `adr_primary` |
| **M10** 长期债结构化 | `registry.json` 条目的 `proving_debt` + `.rddf/reviews/rollback-proving-review.md` 名单 | 每条 `proving` 必挂债；名单 ↔ 长期债集合**双向相等**；非 `proving` 态不得残留债 |
| **M9 / M1 / M2** 清单 ↔ 条目 | `bun scripts/rollback-registry.ts` | `proving` 的 `watch[]` 每条**当前存在**（`active` **不查** `watch`）；清单声明的决策记录集 == 指向它的 **`active ∪ proving`** 条目的 `adr_primary` 集（**双向**） |
| **V8** 演练证据形态 | 各清单 `last_drill.content_hash` | 剥掉顶层 `last_drill`、递归排序 key 后算规范化 sha256 ⇒ 改 `last_drill` / key 序 / JSON 空白**不**改哈希；`proving` 的 `last_drill` **可缺失**，一旦存在才查匹配 |
| **V12** 演练命令形态 | `lib/rollback-registry.ts`（`verify.commands` 校验） | 三条同时成立：`verify.commands` **非空** ＋ **至少一条逐元素等于** `["bun","test","tests/"]` ＋ 每条 ∈ `DEFAULT_VERIFY ∪ verify_allowlist` |
| **排空门** | `scripts/rollback-drill.ts` / `drainGateProblems` | 真仓仍有占槽条目 ⇒ `drain_blocked` 拒回滚；`pair.json` 损坏 ⇒ fail-closed |

**机器明确不判（人审面，引用 ADR 的 U 条目）**：`U1` 语义覆盖、`U3` 实质退役（prompt / 文档 / 守卫是否还在宣称该能力）、
`U10②` `content_hash` 的真实性、`U10③` `retired_at` 真实性 / 禁搬旧演练产物、`U11` 组边界、`U14` 手工 `proving→active` 的上游前置与债语义。

## 6 禁走捷径

- ❌ 上游未 `retired` 时真执行下游 `retire[]`（V16⑦ 机判必拒、零写入）。
- ❌ **用未经 U14 人审的手工 `proving→active` 清债**，来洗掉 `retirement_requires` 绕过顺序门。
- ❌ 把上游的存活测试并入下游清单的 `delete[]` / 删改上游存活测试来凑演练绿。
- ❌ 回填未经隔离演练的 `last_drill`；❌ 从 drill 副本拷回 `registry.json`；❌ 拿**早于 A0** 的 PASS 基线当 recut 目标。
- ❌ 把「演练绿」写成「退役已就绪」—— **实质退役归 U1/U3 人审**（套件绿不证明 prompt / 文档 / 守卫不再宣称该能力）。
- ❌ 引用 AC 编号不写 change 名（`ADR-rollback-manifest-enforcement` 的 **AC7 ↔ V18**；`build-side-orchestration-adr` 的 **AC-7 ↔ C1 回滚可演练**）。

## 7 变更纪律

- **本表是索引，不是真源**：真源 = `registry.json` + 各清单 + `lib/rollback-registry.ts` / `lib/rollback-drill.ts`。冲突时以真源为准，并**同批修本表**。
- **机制面变更 ⇒ 同批更新本表**（新增 / 删除退役环节、依赖方向变化、清单归属变化）。
- 本文**不重复** ADR 的决策叙述（为什么这么定 / 代价是什么）⇒ 只写当前态、顺序、门与判据。

## 8 指针

| 主题 | 位置 |
|---|---|
| 门与判据（决策） | `docs/adr/ADR-rollback-manifest-enforcement.md`（M1–M10 / D5b / V16 / V18 / U1–U14） |
| G1 组的裁定与承接方式 | `.rddf/reviews/rollback-g1-retirement-decision.md`（§1 裁定 / §3 承接方式 / §4 增补 / §5 勘误） |
| FPO / BSO 侧的回滚面与出路③ | `.rddf/reviews/front-pipeline-checker-coverage-rollback.md`（§⑦ 根因与出路③） |
| 清单写法与演练用法 | `.rddf/rollback/README.md`（§排空门 / §清单格式 / 第 4–5 条 rebase 口径） |
| 本链的机制侧 change | `openspec/changes/build-side-orchestration-adr/`（C1 strangler 顺序；**AC-7 = 回滚可演练**） |
