---
状态: "✅ **已完成并归档**（2026-12-31 归档） · 原记录：已立项（planner 完成，待 rdd-builder P0）"
归档路径: "openspec/changes/archive/2026-12-31-front-pipeline-checker-coverage/"
优先级: P1
revision_count: 0
---

# front-pipeline-checker-coverage — B-1 checker D6–D9 全集补齐（门禁可信）+ D1.6 scope 禁令 / 在飞旧 run 收口 / Brief 兼容

> 5 段草稿（Why / What Changes / Acceptance / Capabilities / Impact）。planner 产出（**内置流程**：`rdd-planner` 前置 `.rddf/state/.arch-handoff.json` 缺失；沿用本仓既有内置路径）。
> 决策依据：`docs/adr/ADR-front-pipeline-orchestration.md` **C 修订（2026-12-30 用户签批，commit `da723e9`）**——**D3 第 6 条** 与 **D1.6 inline**；审稿留档 `.rddf/reviews/adr-front-pipeline-orchestration-shouldfix-review.md`。
> 前序 change：`front-pipeline-orchestration`（已归档 2026-12-30）。
> 归属：**builder**（实现 + 测试 + 回滚清单/drill）；proposal 阶段由 planner 写 AC↔V 映射；**ADR `AC 映射` 行由 architect 回填**（builder 不改 ADR）。
> 隐藏意图（metis）：**真正交付物 = `audit.gate === "clear"` 可信（fail-closed 且无假红）**，"35 个 code 覆盖"只是手段；改动面尽量小（避免再引爆回滚锚点）。ADR D3.6 明文把 checker 全集 / scope 禁令 / 在飞旧 run 拒新 submit 规定为**同一个后续 change**（`D3.6 实现归属`）⇒ 本 change 依 ADR 不拆成两个 change，但内部按 Batch 1 / Batch 2 实现序组织（见 What Changes）。

## metis 结论（2026-12-30，planner 侧固定审稿人，1 轮；`ses_d39bcc540ffeQXi1uJSd0F0y69`）

**已采纳（并入本文件）**：
- 目标重述为「门禁可信」（Why 段 + AC-1 口径）。AC-1 改为「D3.6 分桶枚举全量 ∪ core-only 既有码（`supersedes_*`/`stale`/`node_id_invalid`/`run_root_invalid`/`ledger_unobserved`，+ 新增 `run_root_non_node_dir`）」；明示 `checkTrial` 35 code 含两个 `info` 码（`handoff_shape_self_reported`/`evidence_self_reported`），core 须新增 `info` 档；测试改**表驱动一份**（AC-1）/ 等价域仅 AC-3，去重。
- **另一份 active 回滚清单**：`.rddf/rollback/front-engineering-pipeline-handoff.json`（active）在 `scripts/pipeline-handoff-check.ts` 有 **49** 条 `find`、在 `tests/pipeline-handoff-check.test.ts` 有 **62** 条（合计 111 锚）⇒ 写入 Impact + AC-9 机判式（受影响清单全集 → 逐份重切 → `rollback-manifests` 全绿 → 逐份 drill PASS + 回填 `last_drill`）。
- **治理面纠正**：`scripts/**` 属治理面路径（`.rddf/config/governance-paths.json` 的 `"scripts"` 条目）⇒ 本 change 含治理面写面，改 `scripts/pipeline-handoff-check.ts` 须 **oracle → critic（治理面审查）**；builder `governance:true` 只是写权、非审查豁免。
- **抽取最小形态**：`scripts/pipeline-handoff-check.ts` 既有被锚定（49 条）文本尽量不动，**只新增导出薄谓词 + 让 `checkTrial` 调用**；接受「111 锚重切 + 逐份 drill」作为显式成本。`tests/pipeline-handoff-check.test.ts` 列入「只增不改既有断言（禁止删断言换绿）」。
- **`run-root` 非节点目录 code**：新增 `run_root_non_node_dir`（进 `INTERNAL_CODES`/`USER_TEXT`），run 审计兜住已存在的非 `<node_id>` 目录（scope 禁令只挡新写）；补 AC + 正负用例（含 `<run-root>/n1x` 与 `<run-root>/n1` 的路径边界，禁 `startsWith` 误判）。
- **Brief 兼容路径选定**：`input_ref_pointer_mismatch` 扫描域**只取 goal 交接指针块 + `brief-received.md` 固定交接指针块**（协议说明段不入扫描域）；`maxBriefBytes` 取显式常量并给出与「双份 `PIPELINE_NODE_PROTOCOL`（≈1360B）+ 指针块 + 字段」的预算相容关系（初值建议 `12000`；口径回写 ADR 由 architect）。
- **批内归一**：`MAX_PIPELINE_NODES = 8` 边界断言**复用既有 B-2 Task 7（AC-09）断言，本 change 不重复计数**（AC-5 只写 scope 拒绝；`n1→` `8 过/9 拒` 不另立 AC）。
- **AC-2 落到行**：修改 `tests/pipeline-orchestration.test.ts` 既有旧码断言（约 L321/340 `acceptance_failed`、L382 `result_path_escape`、L393 `input_ref_sha_mismatch`、L404-408 `dispatch_id_unresolved`/`out_of_scope_files`、L461 `acceptance_failed`+audit、L618-619 等）并逐条登记；「废止」= core 不再新发 + `INTERNAL_CODES`/`USER_TEXT` 删除旧码 + grep 级断言；`tests/pipeline-handoff-check.test.ts` 已是新码、不受旧码废止影响。
- **AC-10 分责**：proposal 由 **planner** 写 AC↔V 映射表（V03/V04/V05）；**ADR `AC 映射` 行由 architect 回填**。
- **边界/正例 AC 补齐**：三种读取异常 ⇒ `unobserved`；ledger 缺失/空/strict 失败；空 run 分档；`<run-root>/n1x` 前缀；scope symlink/`..` 归一；并发 submit 原子性；`rejected` 文案白名单；旧 run terminal 后新 submit 通过 / cancel 收口后通过 / 跨 `frontSessionId` 不互拒 / 「在飞」判定源与重启语义写死；AC-4 可机判样本；夹具对齐（B-2 合法夹具升级为完整产物；不得删既有断言。
- **同 run `supersedes` 生产者不纳入**：过渡期由新建 run 承载（AC-6 正例覆盖）；D4 目标态分工缺口登记在 ADR D4 行（Out of scope 写明）。

**未采纳 / 后置**：不另拆 change（ADR D3.6 明文「同一个后续 change」）；逐码手写测试（改表驱动一份，见 AC-1）。

## Why

`front-pipeline-orchestration` 已归档，其 ADR C 修订（2026-12-30 签批）留下**待实施契约**；当前 `audit.gate === "clear"` 可能**假绿/假红/被误用**：

1. **B-1 checker 覆盖面差距（D3.1 / D3.6）**：`lib/pipeline-orchestration-check.ts` 只覆盖 D6–D9 子集——缺 `decision_ids` 镜像、`brief-received.md` 存在、§9 回指、`goal` 摘要 token、顺序时间戳等；`readNode` 读取异常静默、`parseLedger` 未先 strict 预检；`audit.gate === "clear"` 对不可读 RESULT 会产 0 finding（假绿）；`info` 档缺失。D3.6 已给可机判全集枚举 + 四档分档 + 新旧 code 归并表 + 生效时点：**补齐前不得据 `succeeded`/`gate==="clear"` 宣称 D6–D9 达标**。
2. **D1.6 scope 禁令 / 非节点目录审计未实现**：`validatePipelinePlan` 允许 `<run-root>` 内非本节点目录（`<run-root>/shared/`）⇒ `listNodeDirs` 当节点污染审计/代际 `tips` + 共享侧信道；D1.6 定「一律启动前拒绝」，且「非 edit 通道运行期在 run 根产生未声明子目录 ⇒ 审计判 blocking（code 待定义）».
3. **D1.6 在飞旧 run 收口未实现**：`submitPipelineBuildTaskCore` 只新建 run 并起 runner，不查同 `frontSessionId` 在飞旧 pipeline ⇒ 旧子节点仍占槽 / 两 runner 交错写同一 `workRoot`。
4. **D1.6 Brief 兼容前提未闭合**：`PIPELINE_NODE_PROTOCOL` 同时拼进 `task` 与 `acceptance`（≈1360B）+ 模板含裸 `manifest.md`/`/manifest.md` 串 ⇒ D3.6 落地 `input_ref_pointer_mismatch` / `handoff_brief_too_large` 后 B-2 自己生成的完整 Brief / `brief-received.md` 会确定性假红。
5. **AC 追溯缺口**：本 change 新 AC 由自己 proposal 写并挂 V03/V04/V05；立项后由 architect 回填 ADR `AC 映射` 行。

## What Changes

> **归档指针**：change `front-pipeline-checker-coverage` 已于 2026-12-31 归档 → `openspec/changes/archive/2026-12-31-front-pipeline-checker-coverage/`（proposal + tasks 快照）；实施 commit `390c4f0`…`ba1cb53`（分支 `openspec/front-pipeline-checker-coverage` 已 fast-forward 合入 `master` 并删除 worktree）；回滚面留档 `.rddf/reviews/front-pipeline-checker-coverage-rollback.md`；治理面审稿留档 `.rddf/reviews/front-pipeline-checker-coverage-governance-review.md`；验收报告 `.rddf/reviews/front-pipeline-checker-coverage-verify.md`。

按 ADR D3.6 **同一后续 change**，内部按两批实现序：

**Batch 1（必须同批 —— 门禁可信，含 Brief 兼容前置）**
- **`lib/pipeline-orchestration-check.ts`**：
  - 判据全集补齐（D3.6 分桶枚举全量 ∪ core-only 既有码 ∪ 新增 `run_root_non_node_dir`）；四档分档（`info` 不进 blocking；ledger 或 RESULT/manifest/brief 读取异常 ⇒ `unobserved`；`parseLedger` 须先经 `parseLedgerStrict` 预检）；`manifest_missing` 按本篇刻意严于 `checkTrial` 的「每节点必有（含链尾）」；空 run `trial_empty` 在 `auditRun` 判 `unobserved`、join 首节点 `upstream=[]` 不阻断；`node_id` 缺失判不一致；无 ledger 时边交接判据「不可算 ⇒ 不报」与 `checkTrial` 一致。
  - 新旧 code 归并/去重表落地：`INTERNAL_CODES`/`USER_TEXT` 同步、旧码废止（不再新发 + 枚举/文案删除）；既有旧码断言测试逐行处置并登记。
  - join 预检求值方向（D3.6）：U 自身可消费终结 + U 作为消费方对其前序的交接/回指/版本/三方摘要；候选下游未生成判据不在该次 join。
- **`scripts/pipeline-handoff-check.ts`**：以**最小增量**抽导出薄谓词（不搬移被 49 锚钉住的既有文本），`checkTrial` 与 core 共调；导出/复用补齐 `isValidTimestamp`/`extractResultShaTokens`/`REQUIRED_SECTIONS`/`DEFAULT_MAX_BRIEF_BYTES`/`SHA256_HEX_RE`。
- **`lib/delegate-async.ts`**：Brief 编译/模板与 `brief-received.md` 可机判（固定交接指针块）+ `maxBriefBytes` 常量与预算相容；checker 全集与 runner 成功门禁（`audit.gate==="clear"`）同批切换（D3.6 生效时点）。
- **测试**：表驱动判据用例 + 等价域（含差异豁免）+ 假红/假绿负向 + 读取异常/ledger 异常/空 run/前缀边界；B-2 合法夹具升级为完整产物（manifest/§9/`brief-received.md`/`input_refs` 四段行/`decision_ids` 镜像），**不得删减既有断言**（仅可因口径变更改期望值并逐条登记）。

**Batch 2（同 change，实现序可后；ADR 同批归属）**
- **`lib/build-adapter.ts`**：`validatePipelinePlan`/`scopeItemProblem` 增 `<run-root>` 内非本节点目录 scope 拒绝（允许等于/位于 `<run-root>/<nodeId>`；`<run-root>/n1/../shared` 归一后拒、symlink 指向 `<run-root>/shared` 或 `<run-root>` realpath 后拒；`<run-root>/<m>`/内部文件重叠既有拒）；**`MAX_PIPELINE_NODES = 8` 边界复用既有 B-2 Task 7 断言不重定义**。
- **`lib/pipeline-orchestration-check.ts` + `lib/delegate-async.ts`**：`run_root_non_node_dir` 审计（对 run 根下已存在/运行期产生的非 `<node_id>` 目录判 blocking，`path.relative`/分隔符边界判，不得 `startsWith` 误判 `<run-root>/n1x`）；同 `frontSessionId` 在飞旧 pipeline 时新 submit ⇒ `rejected`（或先取消旧 handle 收口后再提交）；「在飞」判定源与重启语义写死（内存 `pipelineRuntimes` 丢则按持久 handle/保守口径，二选一并测）；`rejected` 的 `reason` 不含 `run_id`/`node_id`/`pipeline_check`/`supersedes` 子串（字符串值注入负向）；并发两次 submit 原子性（检查+占位同一同步段）。

**回滚 / 治理面 / AC 映射**
- **回滚清单（两份 active！）**：`front-pipeline-orchestration.json`（锚 `lib/build-adapter.ts`/`lib/delegate-async.ts`）**与** `front-engineering-pipeline-handoff.json`（锚 `scripts/pipeline-handoff-check.ts` 49 条 + `tests/pipeline-handoff-check.test.ts` 62 条 = 111 条）⇒ 同批重切锚点 + 逐份隔离副本 drill PASS + 回填 `last_drill`（撤→proving→drill→active 流程）。
- **治理面**：`scripts/pipeline-handoff-check.ts` 属治理面路径（`governance-paths.json` 的 `"scripts"`）⇒ 本 change 含治理面写面，改动须 **oracle → critic（治理面审查）**；`tests/config-guards.test.ts` 若有 `EXPECTED.lib` 变更亦属治理面。
- **AC 追溯**：proposal 由 planner 写本 change AC 编号 + AC↔V 映射（挂 V03/V04/V05）；立项后由 architect 回填 ADR `AC 映射` 行。

**Out of scope**：同 run `supersedes` 运行时生产者（D1.6 重派口径定「不在 B-2 实现范围、留后续 change」；过渡期由新建 run 承载 — 同内容重派 = 旧 run terminal 后新 submit 成功，由 AC-6 正例覆盖；`supersedes` 代际 checker 侧现有码保持现状；D4 目标态分工缺口登记在 ADR D4 行）；不改 V01–V10 文本；不改 front 5 工具 / 权限 / `prompts/front.md` / 其他 ADR；不改 `prompts/build.md` 等治理面正文（C 修订 NITS 消歧为独立小批）。

## 关键场景

- 合法 A→B 管线（完整产物：manifest / §9 回指 / `brief-received.md` / `input_refs` 四段行 / `decision_ids` 镜像）跑完 → `auditRun().gate === "clear"` → 成功路径产 `succeeded`（不再靠子集 gate 假绿）。
- 上游缺判据（缺 §9 回指 / 缺 `brief-received.md` / `decision_ids` 镜像不符 / `RESULT.md` 不可读）→ join/审计判 `blocking` 或 `unobserved`，不产 `succeeded`。
- 计划某节点 scope 填 `<run-root>/shared/`（或归一后落入该处）→ 启动前 `rejected`，无 handle / 无 run 根残留；等于或位于 `<run-root>/<nodeId>` 仍允许。
- run 根下运行期出现非 `<node_id>` 目录（`shared/`、`notes.txt`）→ run 审计判 `run_root_non_node_dir` blocking；`<run-root>/n1x` 不误判为 `<run-root>/n1`。
- 同 `frontSessionId` 旧 pipeline 在飞时再次 submit → `rejected`（或先 cancel 旧 handle 收口后提交成功）；旧 run 已 terminal 后重派成功；跨 `frontSessionId` 不互拒。
- B-2 合法产物（双份 `PIPELINE_NODE_PROTOCOL` + 指针块 + 字段）在全集判据下不因 `input_ref_pointer_mismatch` / `handoff_brief_too_large` 假红；注入裸 `manifest.md` 仍真红。
- 改 `scripts/pipeline-handoff-check.ts`（治理面路径）与两份 active 回滚清单覆盖的文件 → 需 oracle→critic + 逐份锚点重切 + drill PASS。

## Acceptance

- [ ] AC-1 **D3.6 checker 判据全集（表驱动一份）**：checker core（join 预检 + run 审计）覆盖「D3.6 分桶枚举全量 ∪ core-only 既有码（`supersedes_*`/`stale`/`node_id_invalid`/`run_root_invalid`/`ledger_unobserved`）∪ 新增 `run_root_non_node_dir`」；含 `checkTrial` 全 35 code（含两个 `info`：`handoff_shape_self_reported`/`evidence_self_reported`）且 core 新增 `info` 档（不进 blocking）；分档正确（`info` 不进 blocking；读取异常 ⇒ `unobserved`）；`readNode` 对 RESULT/manifest/brief 任一不可读 ⇒ `unobserved`（不落 blocking/不静默）；`parseLedger` 须先经 `parseLedgerStrict` 预检；`manifest_missing` 按「每节点必有（含链尾）」；`node_id` 缺失判不一致；空 run `trial_empty`（`auditRun` `unobserved`、join 首节点 `upstream=[]` 不阻断）；无 ledger 时边交接判据不可算 ⇒ 不报；`<run-root>/n1x` 不误判为 `<run-root>/n1`。
- [ ] AC-2 **新旧 code 归并**：归并表落地 —— `INTERNAL_CODES`/`USER_TEXT` 旧码删除（`node_id_mismatch`/`result_path_escape`/`dispatch_id_unresolved`/`input_ref_sha_mismatch`/`acceptance_failed`/`handoff`/`blocked_reason`/`out_of_scope_files`）、新码登记（含 `run_root_non_node_dir`）；grep 级断言：旧码不在 `INTERNAL_CODES`/`USER_TEXT`、`tests/pipeline-orchestration*.test.ts` 不再以旧码断言（逐行处置清单：约 L321/340/382/393/404-408/461/618-619 等已登记）；不双码重报、不以旧码抵新码；`tests/pipeline-handoff-check.test.ts` 不受旧码废止影响（已是新码）。
- [ ] AC-3 **防漂移 + 等价域**：`checkTrial` 谓词抽为 `scripts/pipeline-handoff-check.ts` 导出薄纯函数（被 49 锚钉住的既有文本尽量不动）、两判定面共调、core 无手抄比较逻辑；core `auditRun` vs `checkTrial` 在等价域（无 supersedes/单代际、strict ledger、同 `maxBriefBytes`、同树）对阻断级 code 集合等价（`info` 单列），并固定差异豁免表（`manifest_missing` 链尾 / `node_id` 缺失触发的两码 / 空 run `trial_empty` 只比 code 存在性与 `gate==="blocking"`）；`tests/pipeline-handoff-check.test.ts` 既有断言「只增不改」。
- [ ] AC-4 **join 预检求值方向（可机判样本）**：对拟消费上游 U 检查 U 自身可消费终结 + U 作为消费方对其前序的交接/回指/版本/三方摘要一致性；给定「下游 n2 目录不存在时 `checkJoin(["n1"])` 不因 n2 的 RESULT/brief-received 判据产 finding」的具体输入/期望；另给「按 `selected.has(f.node)` 丢边判据」的反例（构造会产生丢边的图，断言不丢）。
- [ ] AC-5 **`<run-root>` 内非本节点目录 scope 拒绝**：`validatePipelinePlan` 拒 `<run-root>/shared/` 及 `<run-root>` 内任何非本节点目录（含 `<run-root>/n1/../shared` 归一后拒、symlink 指向 `<run-root>/shared` 或 `<run-root>` realpath 后拒）；允许等于/位于 `<run-root>/<nodeId>`（含 `<run-root>/n1` 本身、`<run-root>/n1/RESULT.md`）；`<run-root>/<m>`/内部文件重叠既有拒保持；正负向测试。`MAX_PIPELINE_NODES = 8` 边界复用既有 B-2 Task 7 断言，不重复计数。
- [ ] AC-6 **在飞旧 run 收口（含正例与语义）**：语义写死「在飞」判定源（内存 `pipelineRuntimes` vs 持久 handle）与重启行为；同 `frontSessionId` 旧 pipeline 未终态/未取消时新 submit ⇒ `rejected`（或先取消旧 handle 收口后再提交）；正例：旧 run 自然 terminal（完成/红灯停）后新 submit 通过；取消收口完成后新 submit 通过（含节点在飞时 cancel 收口信号）；跨 `frontSessionId` 不互拒；并发两次 submit 原子性（检查+占位同一同步段）；`rejected` 的 `reason` 不含 `run_id`/`node_id`/`pipeline_check`/`supersedes` 子串（字符串值注入负向）。
- [ ] AC-7 **Brief 兼容前提**：选定「`input_ref_pointer_mismatch` 扫描域只取 goal 交接指针块 + `brief-received.md` 固定交接指针块（协议说明段不入扫描域）」；`maxBriefBytes` 显式常量（初值建议 `12000`）且与双份 `PIPELINE_NODE_PROTOCOL`（≈1360B）+ 8 上游指针块 + `task`/`goal`/`acceptance` 预算相容（给公式/上界测试）；合法 B-2 产物在 D3.6 判据下 0 假红（正例），注入裸 `manifest.md` ⇒ 真红（负例）；`maxBriefBytes` 口径回写 ADR 由 architect 同批（见 AC-10）。
- [ ] AC-8 **生效时点（门禁切换可机判对）**：checker 全集与 runner 成功门禁同批落地（同一提交内）；① 完整合法 B-2 产物 → `auditRun().gate === "clear"` → 成功路径产 `succeeded`；② 缺任一判据（如缺 §9 回指 / 缺 `brief-received.md` / `decision_ids` 镜像不符）→ `gate === "blocking"` 且不产 `succeeded`。
- [ ] AC-9 **零 diff 面 + 回归 + 回滚面**：`prompts/front.md`、`opencode.jsonc`、`plugins/delegate.ts`、`tests/fixtures/front-boundary-allowlist.json` 零 diff；`front-contract-check` 0 violations；全量 `bun test tests/` + `check-upstream-anchors.sh`；**受影响回滚清单全集列出并逐份处理**：`front-pipeline-orchestration.json` 与 `front-engineering-pipeline-handoff.json`（后者锚 `scripts/pipeline-handoff-check.ts` 49 + `tests/pipeline-handoff-check.test.ts` 62 = 111 条）逐份重切锚点 → `tests/rollback-manifests.test.ts` 全绿 → 逐份隔离副本 drill PASS + 回填 `last_drill` 转 `active`；治理面改动（`scripts/**`）走 oracle→critic 并留档。
- [ ] AC-10 **AC↔V 映射与回填**：proposal 写本 change AC 编号与 AC↔V 映射表（挂 V03/V04/V05）；立项后由 **architect** 回填 ADR `AC 映射` 行（C 修订后续承接）与 `maxBriefBytes` 口径（若属 ADR 决策）；builder 不直接改 ADR。

## Capabilities

- `audit.gate === "clear"` 可信（fail-closed + 无假红），可作为 ADR D3.6 全计划成功依据。
- run 根保持「仅 `<node_id>` 节点目录」命名空间（scope 禁令 + 审计兜底），无共享侧信道。
- 管线重派不并发抢单槽（旧 run 收口前置）。
- B-2 生成的 Brief / `brief-received.md` 在全集判据下合法（不假红）。

## Impact

- 文件面：`lib/pipeline-orchestration-check.ts`、`lib/build-adapter.ts`、`lib/delegate-async.ts`、`scripts/pipeline-handoff-check.ts`、`tests/pipeline-orchestration*.test.ts`、`tests/pipeline-handoff-check.test.ts`、`.rddf/rollback/front-pipeline-orchestration.json`、`.rddf/rollback/front-engineering-pipeline-handoff.json`（+ registry）。
- 风险：**两份 active 回滚清单**（`front-pipeline-orchestration` 锚 `build-adapter.ts`/`delegate-async.ts`；`front-engineering-pipeline-handoff` 锚 `scripts/pipeline-handoff-check.ts` 49 + `tests/pipeline-handoff-check.test.ts` 62 = 111 条）⇒ 改这些文件必触发重切 + 撤 `last_drill` 退 `proving` + 逐份 drill + 回填；`scripts/pipeline-handoff-check.ts` 抽取须保 `pipeline-handoff-check.test.ts`「只增不改」；全集落地可能令既有管线夹具变红（升级为完整产物对齐，**不得删断言**）；`INTERNAL_CODES`/`USER_TEXT` 收敛影响既有测试。
- **治理面**：`scripts/pipeline-handoff-check.ts` 属治理面路径（`governance-paths.json` `"scripts"`）⇒ 本 change 含治理面写面，须 oracle→critic 审查留档。
- 规模：中等偏大（单 change 内部 Batch 1 / Batch 2 实现序；ADR D3.6 要求同批归属）。
