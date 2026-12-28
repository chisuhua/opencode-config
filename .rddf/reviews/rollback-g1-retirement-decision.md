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
