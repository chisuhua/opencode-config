# front-pipeline-checker-coverage Implementation Plan（TDD 5-step）

> **For agentic workers:** Implement task-by-task, TDD 5-step, checkboxes track progress.

**Goal:** 落实 `ADR-front-pipeline-orchestration` **C 修订（2026-12-30 签批）** 的待实施契约：D3 第 6 条 checker 判据全集 + 分档 + code 归并 + 防漂移 + 等价域 + Brief 兼容 + 生效时点；D1.6 `<run-root>` 非本节点目录 scope 拒绝；D1.6 在飞旧 run 收口。使 `audit.gate === "clear"` 可信（fail-closed + 无假红）。

**依据**：`.rddf/improvements/front-pipeline-checker-coverage.md`（metis 1 轮已并入）；`docs/adr/ADR-front-pipeline-orchestration.md` D3 第 6 条 / D1.6；`openspec/changes/front-pipeline-checker-coverage/proposal.md`（AC-1..AC-10 + AC↔V 映射）。

**Tech Stack:** TypeScript (bun test)；`scripts/pipeline-handoff-check.ts` 共享谓词；回滚清单/drill。

---

### Task 1: 共享纯谓词抽取（最小增量）+ 两份 active 回滚清单盘点

**Files:**
- Modify: `scripts/pipeline-handoff-check.ts`
- Modify: `tests/pipeline-handoff-check.test.ts`（只增不改既有断言）
- Inspect: `.rddf/rollback/front-engineering-pipeline-handoff.json`（49+62 锚）、`.rddf/rollback/front-pipeline-orchestration.json`

- [ ] **Step 1**: 盘点 `scripts/pipeline-handoff-check.ts` 被 `front-engineering-pipeline-handoff.json` 锚定的 49 条 find 文本，确定「只新增导出薄谓词、不动既有被锚文本」的落点；列出 `checkTrial` 内联谓词清单（结构/§4/manifest、ledger 可消费、边交接/回指/版本/三方摘要）。
- [ ] **Step 2**: 写失败测试：新增导出谓词的直接单测（各谓词输入夹具 → 期望结果；`tests/pipeline-handoff-check.test.ts` 仅追加新 test 块，不改既有断言）。
- [ ] **Step 3**: 在 `scripts/pipeline-handoff-check.ts` 末尾追加导出薄谓词（复用既有解析函数；补导出/复用 `isValidTimestamp`/`extractResultShaTokens`/`REQUIRED_SECTIONS`/`DEFAULT_MAX_BRIEF_BYTES`/`SHA256_HEX_RE`），并让 `checkTrial` 调用它们（尽量不改既有被锚定文本）。
- [ ] **Step 4**: `bun test tests/pipeline-handoff-check.test.ts` 全绿；`tests/rollback-manifests.test.ts` 确认清单锚点状态（记录需重切的锚点，Task 7 统一重切 + drill）。
- [ ] **Step 5**: 治理面改动（`scripts/**`）留待 oracle→critic 审查（Task 7 之前/之后按流程补）；`checkTrial` 对外行为与 `pipeline-handoff-check.test.ts` 无回归。

### Task 2: checker 判据全集补齐 + 四档分档 + 新旧 code 归并（lib/pipeline-orchestration-check.ts）

**Files:**
- Modify: `lib/pipeline-orchestration-check.ts`
- Modify: `tests/pipeline-orchestration.test.ts`（表驱动判据用例 + 旧码断言行级处置）

- [ ] **Step 1**: 写失败测试（表驱动一份）：覆盖 D3.6 分桶枚举全量 ∪ core-only 既有码（`supersedes_*`/`stale`/`node_id_invalid`/`run_root_invalid`/`ledger_unobserved`）∪ 新增 `run_root_non_node_dir`；含 `checkTrial` 全 35 code（含 2 个 `info` 码进入 `info` 档）；断言四档分档、`readNode` 对 RESULT/manifest/brief 不可读 ⇒ `unobserved`、`parseLedger` strict 预检、`manifest_missing` 链尾加严、`node_id` 缺失判不一致、空 run `trial_empty`（`auditRun` `unobserved` / join 首节点不阻断）、无 ledger 边交接不误报、`<run-root>/n1x` 不误判。
- [ ] **Step 2**: 运行失败。
- [ ] **Step 3**: 实现判据全集 + 分档（新增 `info` 档；读取异常 `unobserved`；strict 预检）；落地新旧 code 归并表（`INTERNAL_CODES`/`USER_TEXT` 更新、旧码废止）；逐行处置 `tests/pipeline-orchestration*.test.ts` 旧码断言（登记清单）。
- [ ] **Step 4**: `bun test tests/pipeline-orchestration.test.ts` 全绿。
- [ ] **Step 5**: grep 级断言：旧码不在 `INTERNAL_CODES`/`USER_TEXT`、测试不再断言旧码；无残留 TODO/半截。

### Task 3: join 预检求值方向 + 等价域（含差异豁免表）

**Files:**
- Modify: `lib/pipeline-orchestration-check.ts`
- Modify: `tests/pipeline-orchestration.test.ts`

- [ ] **Step 1**: 写失败测试：① 下游 n2 目录不存在时 `checkJoin(["n1"])` 不因 n2 的 RESULT/brief-received 判据产 finding 的具体输入/期望；② 「按 `selected.has(f.node)` 丢边判据」反例（构造会产生丢边的图，断言不丢）；③ 等价域测试：core `auditRun` vs `checkTrial` 在等价域（无 supersedes / strict ledger / 同 maxBriefBytes / 同树）对阻断级 code 集合等价、`info` 单列、差异豁免表（`manifest_missing` 链尾 / `node_id` 缺失两码 / `trial_empty` 只比 code 存在性与 `gate==="blocking"`）。
- [ ] **Step 2**: 运行失败。
- [ ] **Step 3**: 实现 join 求值方向 + 等价域断言（既有 `checkTrial` 与新 core 共调 Task 1 的共享谓词）。
- [ ] **Step 4**: 全绿。
- [ ] **Step 5**: 扫 TODO/临时 stub。

### Task 4: Brief 兼容（交接指针块扫描域 + maxBriefBytes）+ runner 成功门禁切换

**Files:**
- Modify: `lib/delegate-async.ts`（Brief 编译/模板 + 门禁切换）
- Modify: `tests/pipeline-orchestration-b2.test.ts`

- [ ] **Step 1**: 写失败测试：合法 B-2 产物（完整 manifest/§9/`brief-received.md`/`input_refs` 四段行/`decision_ids` 镜像）在 D3.6 判据下 `auditRun().gate==="clear"` → `succeeded`（正例）；缺任一判据 → `blocking`/`unobserved` 且不产 `succeeded`（假绿负例）；注入裸 `manifest.md` ⇒ 真红；`maxBriefBytes` 常量（初值 12000）与双份 `PIPELINE_NODE_PROTOCOL`（≈1360B）+ 8 上游指针块 + 字段预算相容（上界测试）；`brief-received.md` 固定交接指针块 / `input_ref_pointer_mismatch` 扫描域只取指针块。
- [ ] **Step 2**: 运行失败。
- [ ] **Step 3**: 实现 Brief 模板/可机判格式 + `maxBriefBytes` 常量；checker 全集与 runner 成功门禁同批切换（`audit.gate==="clear"` 口径生效）。
- [ ] **Step 4**: 全绿（含 AC-8 两条可机判对）。
- [ ] **Step 5**: 扫 TODO；确认 AC-7/AC-8 可机判。

### Task 5: D1.6 `<run-root>` 内非本节点目录 scope 拒绝（Batch 2）

**Files:**
- Modify: `lib/build-adapter.ts`
- Modify: `tests/pipeline-orchestration-b2.test.ts`

- [ ] **Step 1**: 写失败测试：`validatePipelinePlan` 拒 `<run-root>/shared/` 及 `<run-root>` 内任何非本节点目录（含 `<run-root>/n1/../shared` 归一后拒、symlink 指向 `<run-root>/shared` 或 `<run-root>` realpath 后拒）；允许等于/位于 `<run-root>/<nodeId>`（含 `<run-root>/n1` 本身、`<run-root>/n1/RESULT.md`）；`<run-root>/<m>`/内部文件重叠既有拒保持。`MAX_PIPELINE_NODES = 8` 边界复用既有 B-2 Task 7 断言（不重复计数）。
- [ ] **Step 2**: 运行失败。
- [ ] **Step 3**: 实现 `scopeItemProblem` 扩展（`path.relative`/边界判，禁 `startsWith` 误判 `n1x`）。
- [ ] **Step 4**: 全绿。
- [ ] **Step 5**: 扫 TODO。

### Task 6: `run_root_non_node_dir` 审计 + 在飞旧 run 收口（Batch 2）

**Files:**
- Modify: `lib/pipeline-orchestration-check.ts`（`run_root_non_node_dir` 审计）
- Modify: `lib/delegate-async.ts`（在飞旧 run 拒新 submit / 收口）
- Modify: `tests/pipeline-orchestration.test.ts` / `tests/pipeline-orchestration-b2.test.ts`

- [ ] **Step 1**: 写失败测试：① run 根下出现/存在非 `<node_id>` 目录（`shared/`、`notes.txt`）⇒ `run_root_non_node_dir` blocking，`<run-root>/n1x` 不误判；② 在飞旧 run 收口：「在飞」判定源与重启语义写死并测；同 `frontSessionId` 旧 pipeline 未终态/未取消时新 submit ⇒ `rejected`；正例：旧 run terminal 后新 submit 通过；cancel 收口后新 submit 通过；跨 `frontSessionId` 不互拒；并发两次 submit 原子性（检查+占位同一同步段）；`rejected` 的 `reason` 不含 `run_id`/`node_id`/`pipeline_check`/`supersedes` 子串（字符串值注入负向）。
- [ ] **Step 2**: 运行失败。
- [ ] **Step 3**: 实现 `run_root_non_node_dir` 审计 + 在飞旧 run 判定/拒新 submit（原子检查与占位）+ 文案白名单。
- [ ] **Step 4**: 全绿。
- [ ] **Step 5**: 扫 TODO。

### Task 7: 回归 / 零 diff 面 / 两份回滚清单重切 + 逐份 drill + AC 映射回填

**Files:**
- Modify: `.rddf/rollback/front-engineering-pipeline-handoff.json`（重切 `scripts/pipeline-handoff-check.ts` 49 + `tests/pipeline-handoff-check.test.ts` 62 锚）
- Modify: `.rddf/rollback/front-pipeline-orchestration.json`（重切 `lib/build-adapter.ts`/`lib/delegate-async.ts` 锚）
- Modify: `.rddf/rollback/registry.json`（逐份 proving→drill→active）
- Optional: `docs/adr/ADR-front-pipeline-orchestration.md`（**architect** 回填 `AC 映射` 行 / `maxBriefBytes` 口径）

- [ ] **Step 1**: 零 diff 面断言：`prompts/front.md`、`opencode.jsonc`、`plugins/delegate.ts`、`tests/fixtures/front-boundary-allowlist.json` 零 diff；`bun scripts/front-contract-check.ts` 0 violations；`bash scripts/check-upstream-anchors.sh` 全过。
- [ ] **Step 2**: 重切两份回滚清单锚点（逐段 find 重切 + 形态守卫 maxLen/sep/pipe 不超基线），`bun test tests/rollback-manifests.test.ts` 全绿；registry 逐份转 `proving` + bootstrap `proving_debt`。
- [ ] **Step 3**: 逐份隔离副本 drill PASS（`bun scripts/rollback-drill.ts .rddf/rollback/<manifest>.json`），回填 `last_drill` + registry 转 `active` 并删 `proving_debt`。
- [ ] **Step 4**: 治理面审查：`scripts/**` 改动走 oracle→critic 并落 `.rddf/reviews/` 留档；全量 `bun test tests/` 全绿。
- [ ] **Step 5**: 收尾：请 architect 回填 ADR `AC 映射` 行（C 修订后续承接）+ `maxBriefBytes` 口径；tasks 勾选；进 P2.5。
