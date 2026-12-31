# G1 `delegate-slot-kernel` 退役分类裁定（`proving_debt.kind = upstream_consumer`）

> 日期：2026-12-28 ｜ 作者：architect ｜ 基线：`fd93420e19f78faecc62101f6f7076ed242e5748`
> 关联：`docs/adr/ADR-rollback-manifest-enforcement.md` D5b（M10 / V18）/ U12 T3 / U14；`.rddf/reviews/rollback-proving-review.md`（epoch 1）
> 定位：本文件是 `.rddf/rollback/registry.json` 中 G1 4 条 `proving_debt.evidence` 的**人读叙事**（4 条共用）；结构化字段唯一真源 = `registry.json`，本文件不重复 JSON 字段块。

## 1 裁定

G1 组（`delegate-slot-kernel`）4 条 `proving` 机制 —— `front-multi-backend` / `front-stop-confirmation` / `front-stop-ownership` / `front-cancel-release` —— 的 `proving_debt.kind` 判为 **`upstream_consumer`**（单向依赖，上游 = `build-side-orchestration`），**不是** `interlocked`。

- `retirement_requires` = `["build-side-orchestration"]`；`close_conditions` = `["upstream_retired", "adr_decision"]`；`review_epoch` = `1`；`evidence` = 本文件。
- 依据（`ADR-rollback-manifest-enforcement` D5b / U12 T3）：`interlocked` 的定义是「**双向互锁 / 无单向解**」；G1 与 `build-side-orchestration`（BSO）之间**存在单向退役通道**（BSO 先退 → G1 rebase 后单清单退）⇒ 按定义应归 `upstream_consumer`。

### 为什么不是原菜单 ①/②/③

- **① 载体/组边界解耦（不动 BSO、G1 不删别人机制文件）——不可行**：
  - 纯拆文件（把 `*D3ToolDefinition` / adapter API 挪出 `lib/delegate-async.ts`）只改路径不改依赖方向：这些函数体内仍调 G1 的 `dispatchToolDefinition` / `suspend` / `cancel` / `claimSlot`；G1 的 `edits` 仍把 4 个工具从 `plugins/delegate.ts` 注销 ⇒ import 通了行为测试与工具注册断言照样红。
  - 把 `setSlotState` 挪到 `lib/delegate-core.ts` 只能消掉唯一非 BSO 引用 `tests/delegate-tool.test.ts:19`，解决不了其余 6 个 BSO 测试文件（见 §2）。
  - 要 G1 在 HEAD 独立 drill 绿，只剩「G1 清单去删/改 BSO 测试文件」（违反范围约束、制造共享删除、反过来打坏 BSO 独立 drill）或「让 BSO 的 D3/adapter 脱离异步槽位内核重写一套运行时」（动 BSO 架构，且与 G1「撤掉异步派发面、只留同步 delegate」的退役定义正面冲突）⇒ 成本/回归风险不成比例。
- **② `interlocked` + `adr_decision`——不选**：与 D5b 定义矛盾（存在单向解）；且 `interlocked` 禁用 `retirement_requires`、`close_conditions` 只能为 `["adr_decision"]` ⇒ 丢掉 `upstream_retired` 表达位与 V16⑦ 的机器顺序门（G1 `retire[]` 在 BSO 未退时不会被机器拦截，只能靠散文 + U14 人审）。仅在用户明确否决本裁定、坚持菜单 ② 时，才按该覆盖包执行。
- **③ 合组（把 BSO 并进 G1 组清单）——排除**：BSO 是叠加在 G1 legacy 内核之上的独立 `active` 层，拥有独立清单、独立 `delete[]` 与新鲜 `last_drill`，设计上就是回退到 legacy 异步内核而非随 G1 同生共死。合组会强制「退役槽位内核必须连带退役 build 编排」、摧毁 BSO 独立回滚能力（与 AC-7/V25 方向倒退），并制造大面积共享 claim 重切与 V8 重演练。
- **跨清单同批 `retire[]`——当前机制直接非法**：V16④ 要求 `retire[]` 目标的 `manifest_ref` == 本清单 `mechanism`；跨清单联合批次只能另案扩 `rollback-drill.ts`（`ADR-rollback:134`），不得塞进 M10 批。

## 2 失败观测（可复现）

- 命令：`bun scripts/rollback-drill.ts .rddf/rollback/delegate-slot-kernel.json`
- 结果：**exit 1**；`1676 pass / 55 skip / 9 fail / 8 errors`（`Ran 1740 tests across 71 files`）。
- 根因：G1 清单 `delete[]` 含 `lib/delegate-async.ts`；而 BSO（`active`）的存活测试仍 import 它 ⇒ `Cannot find module '../lib/delegate-async.ts'`：
  - `tests/build-adapter-admission.test.ts:21`
  - `tests/dual-protocol-contract.test.ts:22`
  - `tests/front-d3-tool-surface.test.ts:34`
  - `tests/build-side-orchestration-contract.test.ts:47`
  - `tests/build-orchestration-adapter-api.test.ts:22`
  - `tests/build-orchestration-task-handle-persistence.test.ts:25,126`
  这 6 个文件在 **BSO 的** `delete[]` 内（`.rddf/rollback/build-side-orchestration.json`），不在 G1 的 `delete[]`；且 `tests/front-d3-tool-surface.test.ts:193-204` 断言 `plugins/delegate.ts` 注册 4 个 D3 工具，而 G1 的 edits 正是把 4 个工具注销（`delegate-slot-kernel.json`）⇒ G1 先退会直接消灭 BSO 的 active 机制。
- 唯一非 BSO 的存活引用：`tests/delegate-tool.test.ts:19` 的 `import { setSlotState }`（`:327` D13.1 墓碑用例）；G1 现有 edits 只改了该文件的注册工具名断言。
- 反方向存在单向解：BSO 先退剥离自己在 `lib/delegate-async.ts` 的段、删掉上述 6 个测试文件、保留 legacy 异步内核 ⇒ G1 的 legacy 内核与机制仍完整在跑（rebase 锚点后即可单清单退役）。
- 附带发现（影响「BSO 先退」承接路径，**不影响分类**）：当前 BSO 回滚清单对 `plugins/delegate.ts` 的唯一 edit 只把 `editor.add(...)` 改回 legacy 名，**没有回退 3-8 行 import 块**（仍 import D3 名）⇒ 隔离回滚副本中动态加载插件后跑 `setup` 抛 `dispatchToolDefinition is not defined`（实测复现）；既有 drill 的 `bun test tests/` 仍 PASS 是因为测试只做源码正则、不动态加载插件。该缺陷记为 **A0**，须在真实执行 BSO 回滚前修（补 import 回退锚点 + 插件加载级用例 + V8 重跑 drill 回填 `last_drill`）；未闭合前不得把当前 `last_drill=fdbaef7` 当作「插件可加载」的证明。

## 3 具名承接回滚方式

**承接方式名称**：`upstream-first-then-g1-retire`（主通道）+ 提前关闭通道 `adr-decision-decoupled-drill-pass`。G1 `retire[]` 的顺序由 V16⑦ 机判（`retirement_requires: ["build-side-orchestration"]`），不依赖跨清单同批执行、无需等待另案扩 `rollback-drill.ts`。

### 通道 A（主通道，`upstream_retired` → 单清单 `retire[]`）

- **A0 前置（builder；BSO 清单可回滚性修补，先于 BSO 真退役）**：修 `.rddf/rollback/build-side-orchestration.json` 的 `plugins/delegate.ts` 锚点，使回滚同时把 `plugins/delegate.ts:3-8` import 块恢复为 `cancelToolDefinition / dispatchToolDefinition / sessionsToolDefinition / suspendToolDefinition`；并在 `tests/` 内新增「动态 `import("../plugins/delegate.ts")` + mock `ctx.tool.transform` 执行 `setup` 并断言注册工具名集」的加载级用例（由既有 `DEFAULT_VERIFY = ["bun","test","tests/"]` 覆盖；**不得**为加检查往 `verify.commands` 塞 `bun -e`，违反 V12 argv 形态）；按 V8 重跑 BSO 隔离 drill 并回填新鲜 `last_drill`。
  - **A0 判据（机判）**：BSO `last_drill` 新鲜且隔离 drill exit 0；应用 BSO 清单后的副本内该插件加载测试通过（注册 5 个工厂为 legacy 名）。
- **A1（BSO 退役 + 同批 rebase 受影响清单，单一原子落地窗）**：先确认排空（`drainGateProblems` 通过，真仓 `.rddf/state/pair.json` 无 `dispatching/active`）。在隔离副本执行 `applyDrill(bso)` 并完成受影响清单 rebase 后，**不带 `ROLLBACK_DRILL_CHILD`** 跑 `bun test tests/`（使 `tests/rollback-manifests.test.ts` 真树守卫也跑到）全绿后落真仓。真仓同一原子批次：BSO 经自身 `retire[]` 转 `retired`（无 `proving_debt` 残留、清单自删），并同批 rebase 被 BSO 回退打漂锚点的清单（当前 HEAD 静态预算 6 份：`delegate-slot-kernel` 17 处 `find_count=0`、`delegate-knowledge-delivery` 1 处、`front-user-interface-boundary` 5 处、`model-fallback` 1 处、`plan-delegate` 3 处、`role-class-write-set` 5 处；**执行前以 `planDrill` 现算为准，禁照抄计数**）。
  - 对被波及的 `active` 清单（`front-user-interface-boundary` / `model-fallback` / `plan-delegate` / `role-class-write-set` 组内 active 成员）：rebase 改内容哈希 ⇒ 按 V8 重跑隔离 drill 并回填 `last_drill` 保 `active`；若中间提交退 `proving`，M10 生效后须同批挂当期 `bootstrap`（`close_conditions:["drill_pass"]` + `since` 不早于评审日、不进评审名单）并在回填转 `active` 时同批清掉。
  - 对 G1 `delegate-slot-kernel.json` 的 rebase（4 条保持 `proving` + `proving_debt`，**不转 `active`**）：把失效锚点改锚到 BSO 回退后的 legacy 文本；确保删 `lib/delegate-async.ts` 后无存活代码引用——post-BSO 需处理的只剩 3 个文件的锚点（`plugins/delegate.ts`、`tests/config-guards.test.ts`、`tests/delegate-tool.test.ts`，`tests/role-lease-claims.test.ts` 由 G1 既有 edits 覆盖），其中 `tests/delegate-tool.test.ts:19,327` 的 `setSlotState` 用 **G1 自身 `edits`** 改为通过 `lib/delegate-core.ts` 已有的 `readPairs`/`writePairs` 直接写入 `tombstone`（不改生产代码、不删任何 BSO 文件、不把 BSO 文件并入 G1 `delete[]`），同时清除 `config-guards` 的 legacy `dispatchToolDefinition` import、`readFileSync(delegate-async.ts)` 与 `EXPECTED.lib` 的 `"delegate-async.ts"`。G1 `watch[]` 目标在 G1 退役前仍存在 ⇒ 满足 M7/V14 `proving` 条件。
  - **A1 判据（机判）**：`registry.json` 中 `build-side-orchestration` 为 `state=="retired"` 且无 `proving_debt`；G1 4 条仍为 `proving` 且 `manifest_ref=="delegate-slot-kernel"`、`watch` 全存在；`bun scripts/rollback-registry.ts` exit 0 且非 drill `bun test tests/` exit 0。
- **A2（G1 单清单退役）**：从当时 HEAD 跑 `bun scripts/rollback-drill.ts .rddf/rollback/delegate-slot-kernel.json`（隔离 drill）exit 0 后执行 G1 `retire[]`：V16⑦ 机判 4 条 `retirement_requires` 的 `build-side-orchestration` 在应用前 registry 已为 `retired`（否则 `planDrill` 拒绝、零写入）；`retire[]` 同批将 4 条转 `retired`、清除 `proving_debt`、自删清单；同一原子批次 rebase 被 G1 删除/编辑波及的其余清单（按 `README.md` 第 4 条与从清单 JSON 现算 `edits∩delete` 与区间重叠，重点核 `plan-delegate` / `role-class-write-set` / `delegate-knowledge-delivery`）。
  - **A2 判据（机判）**：4 条 `state=="retired"` + `retired_at` + `retired_evidence==adr_primary` + 无 `proving_debt`/`watch`/`manifest_ref`；`.rddf/rollback/delegate-slot-kernel.json` 不存在；`bun scripts/rollback-registry.ts` 与非 drill `bun test tests/` 均 exit 0。

### 通道 B（提前关闭，`adr_decision` → `proving→active`）

仅在 BSO 仍 `active` 时由 architect/用户通过 ADR 归属修订或完成真实载体解耦、使 G1 退役不再删改 BSO 存活面，且从该 HEAD 对当前内容的 G1 清单跑隔离 drill exit 0 时，才允许手工 `proving→active` 并同批清 `proving_debt`、回填新鲜 `last_drill{sha,at,result:"pass",content_hash}`。机器对该路径只判形状与哈希新鲜（`ADR-rollback:133`），`adr_decision` 凭据真实性由 U14 人审 `registry.json` diff 与 drill 证据。

### 禁走捷径

禁止在 BSO 未 `retired` 时强行真执行 G1 `retire[]`（V16⑦ 必拒）；禁止把 BSO 测试并入 G1 `delete[]` 或删改 BSO 存活测试来凑 drill 绿；禁止回填未经隔离 drill 的 `last_drill`；禁止用一份清单的 `retire[]` 写 BSO 条目（V16④ 禁跨清单归属）——跨清单同批联合退役须另案扩 `rollback-drill.ts` 并单独验收。


---

## 4 增补（2026-12-31）：G1 新增成员 + 当前阻塞点前移

> 本节是**当前态与阻塞点**的事实更新（过程日志不进 ADR 正文）—— §1 的裁定与 §3 的承接方式**不变**；
> 本节不引入新决策：退役顺序的机器门已在 `ADR-rollback-manifest-enforcement` V16⑦（`retirement_requires`）+ M10
> （`proving_debt`）中；G1 × BSO 的关系已在 §1 裁定 ⇒ **不需要新 ADR**。

### 4.1 G1 组新增成员 `host-control-state-evidence-isolation`（用户决策「并入组清单」）

- **事实**：本机制的实现落地批（2026-12-31）同批把 registry 条目由 `exempt(not-implemented)` **原地迁移**为
  `proving` + `manifest_ref = delegate-slot-kernel` + `watch[]` = **当前存在**的实现/测试锚点
  （`lib/delegate-core.ts` / `tests/delegate-core.test.ts` / `tests/instance-stamp-isolation.test.ts`）
  + `proving_debt`（`kind = upstream_consumer`、`review_epoch = 1`、`retirement_requires = ["build-side-orchestration"]`
  ⇒ **与同组四条同形**）；组清单同批增 `adr_related[]`（M2 声明集双向相等）、`delete[]`（本机制的新夹具）
  + **58 条 `edits[]`**（把实现/测试/`.gitignore` 逐块回退到落地前形态 ⇒ 已机验「应用后 == 落地前」）。
- **归属依据（为何不是凑数）**：本 ADR 的 **Parent = 修订 `ADR-front-stop-ownership` D2 的实例戳写/读/清理路径条款**
  ⇒ `front-stop-ownership` 是 G1 组成员 ⇒ 本机制是 **G1 的从属机制** ⇒ 回滚面随 G1 走属**语义归属**，
  不是「把别人的面塞进别人的清单」。
- **回退后的无害性**：G1 退役删 `lib/delegate-async.ts`（实例戳的**唯一写入方**）⇒ 本机制的落点代码回退后是
  **死代码** ⇒ 那 58 条 `edits` 在 G1 退役时**不产生功能风险**（只恢复落地前形态）。
- **已知边界（如实登记）**：当前**不可表达**「**保留异步派发面、只回退实例戳落点**」这一单独回滚
  ⇒ 若将来出现该需求 ⇒ 另立专属清单（`host-control-state-evidence-isolation.json`）另案裁定。
- **A1 rebase 预算影响 = 0 新增（机验）**：58 条 `edits` 锚定的文件（`lib/delegate-core.ts` /
  `tests/delegate-core.test.ts` / `tests/delegate-commit-attribution.test.ts` / `.gitignore`）**不被** BSO 清单的
  `edits` 触及；其中 `.gitignore` 那条锚点在「post-BSO 内容」里仍**恰好出现 1 次**（已机算）⇒
  §3-A1 的 rebase 静态预算**不因本次合并增加**。
- ⚠ **建议（待 builder 执行；registry 属 builder 写面）**：本成员的 `proving_debt.evidence` 现指向本 change 自身的
  证据文件（`.rddf/reviews/host-control-state-evidence-isolation-evidence.md`）⇒ 与同组四条共用本文件的叙事**不一致**
  ⇒ 建议改为指向本文件（本组债的人读叙事），或在本文件加注「本成员另见其自身证据文件」—— 二者取一，**由 builder 决定**。

### 4.2 当前阻塞点已前移到 **FPO→BSO 有序联合演练**（2026-12-31 实测）

- §3 通道 A 的 **A0（builder 前置）已落地**（2026-12-28）：BSO 清单补了 `plugins/delegate.ts` 的 **import 块回退锚点**
  （D3 工厂名 → legacy 工厂名）+ 新增 `tests/delegate-plugin-load.test.ts`（动态 import + `setup()` 加载级用例）
  ⇒ 「回滚副本插件加载失败」这个假绿已被堵住。
- **但 A1 的「BSO 可退役」前提当前不成立**，原因是**更下一层**：**2026-12-31 实测 FPO→BSO 有序联合演练红**
  （`lib/delegate-async.ts` 报 `SyntaxError: Unexpected }` + 6 fail + 4 errors）⇒ BSO 清单在「FPO 已退役」态 apply 后
  **产物仍不自洽**（BSO 的删除块未完整覆盖该文件）⇒ **BSO 退役暂不可行** ⇒ 需**另案 recut**
  （以 BSO 最后一次 drill PASS 的基线树上的回退态为目标**重生成 edits**；**不在** FPO 的 AC-9 范围）。
- 该口径已落在 `openspec/changes/build-side-orchestration-adr/proposal.md` 的 **AC-7（2026-12-31 核）** 与
  `tasks.md` 的 **Task 4**（出路③ = 如实登记 + 推迟到 FPO 真退役那批按 `.rddf/rollback/README.md` 第 5 条 rebase）。
- ⇒ **对本组的结论**：G1（含新成员 `host-control-state-evidence-isolation`）**继续停在 `proving`**，
  直到「FPO 真退役 → BSO 清单 recut → BSO 退役」完成，再走 §3 的 A1（rebase）→ A2（G1 单清单退役）。

### 4.3 触发式下一步（可机判）

当 `front-pipeline-orchestration` 的机制条目转 `retired`（FPO 真退役）时，按序：

1. 按 `.rddf/rollback/README.md` 第 5 条 **rebase BSO 清单**（重生成 edits，目标态 = BSO 最后一次 drill PASS 基线树上的回退态）；
2. 重跑 **FPO→BSO 有序联合演练** ⇒ 绿 ⇒ 回填 BSO 的 `last_drill`（V8 内容哈希）；
3. 执行 **A1**（BSO 退役 + 同批 rebase 受影响清单，含本组 G1 的 3 处锚点；**本成员新增 0 处**）；
4. 执行 **A2**（G1 单清单退役 ⇒ 本成员随之回滚；如需「保留异步面只回退落点」⇒ 走 §4.1 的边界另案）。

⚠ **禁走捷径（沿用 §3）**：BSO 未 `retired` 前不得真执行 G1 `retire[]`（V16⑦ 机判必拒）；不得把 BSO 存活测试并入
G1 `delete[]` 凑绿；不得回填未经隔离 drill 的 `last_drill`；不得用一份清单的 `retire[]` 写 BSO 条目（V16④）。

### 4.4 当日 HEAD 的依赖面复核（2026-12-31，独立交叉核对）—— **BSO recut 的具体范围已可定位**

**（a）`lib/delegate-async.ts` 的 importer 集合比 §2 记录的大**（§2 记的是 2026-12-28 的基线：6 个 BSO 文件 + 1 个非 BSO 存活引用）。
当日 HEAD 实测：**13 个文件 / 14 处 import**：

- **在 BSO `delete[]` 内**（BSO 退役时随 BSO 消失）：`tests/build-adapter-admission.test.ts:21`、
  `tests/build-orchestration-adapter-api.test.ts:22`、`tests/build-orchestration-task-handle-persistence.test.ts:25`、
  `tests/build-side-orchestration-contract.test.ts:47`、`tests/dual-protocol-contract.test.ts:22`、
  `tests/front-d3-tool-surface.test.ts:34`。
- **在 G1 `delete[]` 内**：`tests/delegate-async.test.ts:38,40`、`tests/probes/probe-cancel-release.ts:21`。
- **存活引用（须由 G1 自身 edits 覆盖 / 或随上游先退）**：`plugins/delegate.ts:8`（G1 edits 覆盖）、
  `tests/config-guards.test.ts:32`（G1 edits 覆盖，见 §3-A1）、`tests/delegate-tool.test.ts:19`
  （G1 edits 改写为经 `lib/delegate-core.ts` 的 `readPairs`/`writePairs` 写 `tombstone`，见 §3-A1）、
  `tests/role-lease-claims.test.ts:13`（G1 既有 edits 覆盖）、**`tests/pipeline-orchestration-b2.test.ts:99`**
  ⇒ **新增项**：该文件属 **FPO**（`front-pipeline-orchestration` 的 `delete[]` 含
  `tests/pipeline-orchestration-b2.test.ts`）⇒ 按退役顺序 **FPO 先退** ⇒ 它在 G1 退役前已随 FPO 消失
  ⇒ **不阻断 G1**（⚠ 但若任何路径让 FPO 先于 G1 退役的顺序被跳过 ⇒ G1 的 drill 会因这个 import 变红 ⇒
  V16⑦ 顺序门必须被执行）。

**（b）BSO 的 recut 范围已可定位到一处具体缺口（新增发现）**：
BSO 清单对 `lib/delegate-async.ts` 的 41 条 edits 中，**第 1 处** build-adapter 导入块（当前 `:67-104`）被覆盖
（`find` 含该块，`replace` 换成 `import type { GoalKey, SlotState } from "./delegate-core.ts"`）；
但 **第 2 处（B-2 管线块，当前 `:106-116`：`validatePipelinePlan` / `runPipelineCore` / `CompiledBuildTask` /
`PipelineRunResult` / `PipelineRunStatus` / `ValidatedPipelineNode` `from "./build-adapter.ts"`）未被任何一条 edit 覆盖**
（对清单全文检索 `runPipelineCore` / `validatePipelinePlan` / `PipelineRunResult` ⇒ **0 命中**）
⇒ **BSO 回退后的 `lib/delegate-async.ts` 仍 import `./build-adapter.ts`，而该文件在 BSO 的 `delete[]` 内**
⇒ 必然 `Cannot find module` ⇒ **recut 必须把这一块一并覆盖**（与 BSO 清单 notes 所记「BSO 的删除块未完整覆盖该文件」
的具体形态对应；§4.2 记录的 `SyntaxError: Unexpected }` 是同一处缺口的另一面 —— 删块边界切在 FPO 侧行之后）。

⇒ **综合（a）+（b）**：BSO recut 的验收判据应至少包含「**FPO→BSO 有序联合演练 exit 0**」；
在此之前 **G1（含本成员）保持 `proving`**（§4.2 的结论不变）。

---

## 5 勘误（2026-12-31 · architect 自查 + oracle 复审后修订）

> **权威源**：本节 = 这三处口径的**唯一权威**（主题文档与后续批次一律以本节为准）。
> 本节**修订 §4 的三处失实**，§4 原文保留仅作历史记述（**主题文档以本节口径为准**：`docs/architecture/rollback-retirement-order.md`）。
> 触发：oracle 对新主题文档的事实一致性审查（REJECT）指出 §4 与清单 JSON / `planDrill` 实际谓词冲突；
> **原文位置** = §4.1 / §4.2 / §4.4（逐条对应见本节 §5.1–§5.3）。

### 5.1 失实一：§4.4(b)「BSO recut 必须覆盖 `:106-116` 块」——**仅对「BSO 单独回退」成立，对合法顺序路径不成立**

- **FPO→BSO（合法顺序方向）**：FPO 清单自己的 edit 已把 `lib/delegate-async.ts:106-116` 整段（含 `:109-116` 的
  `from "./build-adapter.ts"`）替换为空 ⇒ 该文本在 post-FPO 树里**已不存在** ⇒ 若给 BSO 加一条 `find` 含该块的 edit
  ⇒ **`find_count = 0`** ⇒ `planDrill` 直接拒（连测试都进不去）。该路径的真实残留 = BSO 删除块**未含收尾 `}`**
  ⇒ 孤儿 `}`（post-apply `:2658`）⇒ 语法坏。
- **BSO 单独回退（FPO 在位）**：才是「残留 `from "./build-adapter.ts"` import + FPO 侧两行 `clear` + 孤儿 `}`」的那一态
  ⇒ 但该态**本就不是合法退役态**（V16⑦ 拦截）⇒ **仅作诊断面**，不得据此设计 recut。
- ⇒ **recut 口径（修订）**：`find` **只锚 post-FPO 文本中仍存在的字符串**；目标态 = BSO 自身的语义回退目标；
  **必须保留** A0 的 `plugins/delegate.ts` legacy import 回退、存活的 `tests/delegate-plugin-load.test.ts`
  （回滚后仍须通过）、以及删除评审名单 BSO 行的 edit；**不得**照搬**早于 A0** 的 PASS 基线 `fdbaef7` 的回退产物。

### 5.2 失实二：§4.4(a)「`tests/delegate-tool.test.ts:19` 由 G1 既有 edits 覆盖」——**不成立**

- G1 清单对该文件**只有 1 条 edit**（改注册工具名断言）⇒ `import { setSlotState } from "../lib/delegate-async.ts"`（`:19`）
  与 `setSlotState(..., "tombstone")`（`:327`）**原样残留** ⇒ 与 §3-A1 的待办一致（**A1 待新增** `readPairs`/`writePairs` 改写 edit），
  不是「已覆盖」。§4.4 的表述属**照抄自身 §3-A1 时的失真**。
- 另有一处漏网：`tests/config-guards.test.ts:6495-6499` 的 `readFileSync` 循环仍读 `lib/delegate-async.ts`
  ⇒ G1 删该文件后会读不存在文件 ⇒ **post-BSO 残留检查须纳入这一处**。
- ⇒ **存活引用的准确口径**（当日 HEAD 实测）：静态 `from ".../delegate-async.ts"` 共 **13 文件 / 14 语句**
  = BSO `delete[]` 6 文件/6 处 + G1 `delete[]` 2 文件/3 处 + FPO `delete[]` 1 文件/1 处 + **三环删后仍存活 4 文件/4 处**
  （`plugins/delegate.ts:8` / `tests/config-guards.test.ts:32` / `tests/delegate-tool.test.ts:19` / `tests/role-lease-claims.test.ts:13`）；
  另有 2 处**动态** `import()`（`tests/delegate-async.test.ts:1962,2160`，该文件在 G1 `delete[]` 内 ⇒ 随删消失）。

### 5.3 失实三：§4.1「A1 rebase 预算影响 = 0 新增」的**口径**需限定

- 该结论的**口径**仅是：「host 的 58 条 `edits` 锚定的文件/区域**不被 BSO 清单的 `edits` 触及**」
  （含 `.gitignore` 那条在 post-BSO 内容里仍恰好 1 次，已机算）。
- ⚠ 它**不覆盖** G1↔G2 之间的 `edits ∩ delete` 交叉边：本次并入新增的 `tests/delegate-commit-attribution.test.ts` edit，
  而该文件在 **G2 `delete[]`** 内；且 G1 的 `delete[]` 删 `tests/delegate-async.test.ts`，而 **G2 的 `edits` 仍编辑它**
  ⇒ G1 退役后 G2 清单会在 `planDrill` 报 `missing_file` ⇒ **G1 退役必须同批 rebase G2**（以及仍编辑被删路径的
  `plan-delegate` / `role-class-write-set` 等存活清单；**执行前以 `planDrill` 现算，禁抄静态计数**）。

### 5.4 新登记的**清单缺口（builder 面；本次并入引入 ⇒ 须补）**

把 host 并入 G1 清单时，只补了 `adr_related[]` / `delete[]` / `edits[]`，**漏了三处**：

1. **`retire[]` 未含 `host-control-state-evidence-isolation`**（当前仅 4 条）⇒ 而 `delete[]` 同时**自删清单**并删掉 host 的
   `watch[]` 文件（`tests/instance-stamp-isolation.test.ts`）⇒ **原样执行 G1 的 `retire[]` 会留下**
   「`proving` 指向已删清单 + `watch` 指向已删文件」⇒ **M1**（引用集双向不等 + 反向「条目指向不存在清单」）/ **M9**（`proving` 必须有清单且清单存在）/ **M7**（`watch[]` 指向已删文件）必红；**M2** 随清单缺失间接报错；⚠ **M10 在该态不触发**（host 的债形状仍合法）⇒ 修缺口时按 **M1 / M9 / M7** 三门核对。
2. **未清理评审名单**（`.rddf/reviews/rollback-proving-review.md`）中本组 **5 条**长期债行 ⇒ M10 要求名单 ↔ 长期债集合**双向相等**
   ⇒ 合法做法二选一：给 G1 清单补**逐条 `edits`**（BSO / FEH 已用此模式）**或**由 architect 在同批改评审文件。
3. **A1 的两处存活引用改写尚未进清单**（见 §5.2）⇒ `delegate-tool.test.ts:19,327` 与 `config-guards.test.ts:6495-6499`。

⚠ 这三条**属 builder 写面**（`.rddf/rollback/**`）⇒ architect 不得直接改 ⇒ 已作为**待 builder 批的前置缺口**登记在
`docs/architecture/rollback-retirement-order.md` §4.2。

### 5.5 出路③与拓扑（§4.2 / §4.3 的口径收敛）

- **recut 的时机仍按出路③**：**当前不做** BSO recut；BSO 保持 `proving` + 长期债，**推迟到 FPO 真退役那批**
  （按 post-FPO 文本 recut / rebase；引 `front-pipeline-checker-coverage-rollback.md` §⑦ 出路③ +
  `openspec/changes/build-side-orchestration-adr/proposal.md` AC-7 + `tasks.md` Task 4）。
- **拓扑未拍板**：§4.3 字面的「FPO 已转 `retired` 后再跑 FPO→BSO 联合演练并回填 `last_drill`」是**未定义的组合**
  （FPO 已退役 ⇒ 其 `delete[]` 目标不存在 ⇒ 官方单清单 CLI 无法再 apply FPO）⇒ 改为**显式二选一**：
  **拓扑 A**（同一原子窗口顺序退役 FPO+BSO）/ **拓扑 B**（FPO 先落一个提交，BSO 在 post-FPO HEAD 上 recut + 单清单演练）
  ⇒ 取舍与代价见主题文档 §4.3 ⇒ **由用户 / architect 确认，本文不单边拍板**。
- **BSO 不必先转 `active`**：`retire[]` 允许来源态为 `proving`（V16③）⇒ 可 `proving → retired` 直接退役。
