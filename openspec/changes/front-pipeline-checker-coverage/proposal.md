# front-pipeline-checker-coverage

**ac_sharing**: full
**source_improvement**: front-pipeline-checker-coverage
**siblings**: []

## Why

`front-pipeline-orchestration` 已归档，其 ADR C 修订（2026-12-30 签批）留下**待实施契约**；当前 `audit.gate === "clear"` 可能**假绿/假红/被误用**：
…

> 完整 Why 见 `.rddf/improvements/front-pipeline-checker-coverage.md`

## What Changes

**In Scope**:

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

### 关键场景

- 合法 A→B 管线（完整产物：manifest / §9 回指 / `brief-received.md` / `input_refs` 四段行 / `decision_ids` 镜像）跑完 → `auditRun().gate === "clear"` → 成功路径产 `succeeded`（不再靠子集 gate 假绿）。
- 上游缺判据（缺 §9 回指 / 缺 `brief-received.md` / `decision_ids` 镜像不符 / `RESULT.md` 不可读）→ join/审计判 `blocking` 或 `unobserved`，不产 `succeeded`。
- 计划某节点 scope 填 `<run-root>/shared/`（或归一后落入该处）→ 启动前 `rejected`，无 handle / 无 run 根残留；等于或位于 `<run-root>/<nodeId>` 仍允许。
- run 根下运行期出现非 `<node_id>` 目录（`shared/`、`notes.txt`）→ run 审计判 `run_root_non_node_dir` blocking；`<run-root>/n1x` 不误判为 `<run-root>/n1`。
- 同 `frontSessionId` 旧 pipeline 在飞时再次 submit → `rejected`（或先 cancel 旧 handle 收口后提交成功）；旧 run 已 terminal 后重派成功；跨 `frontSessionId` 不互拒。
- B-2 合法产物（双份 `PIPELINE_NODE_PROTOCOL` + 指针块 + 字段）在全集判据下不因 `input_ref_pointer_mismatch` / `handoff_brief_too_large` 假红；注入裸 `manifest.md` 仍真红。
- 改 `scripts/pipeline-handoff-check.ts`（治理面路径）与两份 active 回滚清单覆盖的文件 → 需 oracle→critic + 逐份锚点重切 + drill PASS。

**Out of Scope**:

- (no items specified)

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

## AC ↔ V 映射（ADR-front-pipeline-orchestration）

| AC | V | 说明 |
|---|---|---|
| AC-1 | V03 | checker 判据全集（D6–D9）与分档 |
| AC-2 | V03 | 内部 code 归并 / `INTERNAL_CODES`/`USER_TEXT` 收敛 |
| AC-3 | V03 | core 与 `checkTrial` 防漂移共享谓词 + 等价域 |
| AC-4 | V03 / V05 | join 预检求值方向 |
| AC-5 | V04 | D1.6 `<run-root>` 内非本节点目录 scope 拒绝 |
| AC-6 | V04 | D1.6 在飞旧 run 收口（重派前置） |
| AC-7 | V04 / V03 | Brief 兼容前提 + D8 判据 |
| AC-8 | V03 / V04 | 生效时点（checker 全集 + runner 门禁同批切换） |
| AC-9 | V08 / V09 | 零 diff 面回归 + 回滚面（两清单重切 + drill） |
| AC-10 | V03 / V04 / V05 | AC 映射回填（ADR `AC 映射` 行由 architect） |
