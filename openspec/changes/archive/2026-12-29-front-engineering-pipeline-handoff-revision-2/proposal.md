# front-engineering-pipeline-handoff-revision-2

**ac_sharing**: full
**source_improvement**: front-engineering-pipeline-handoff-revision-2
**siblings**: []

## Why

已签批的管线交接契约（D1–D5：具名产物 + `input_refs` 派生边 + `dispatch_id` 关联 + F1/F2）存在真实假绿面：

1. **可消费门过窄**：`settled=true ∧ outcome="succeeded"` 不能排除 `HANDOFF:` 交回、`blocked_reason` 非空、`out_of_scope_files` 非空、`RESULT §4` FAIL / 不可解析 / 空 §4、结构校验不过 —— 这些形态仍可能是 `outcome=succeeded`（`ADR-backend-handoff-role-class` D5 明记 HANDOFF 下 `outcome` 保持 succeeded）。
2. **路径 / 时间 fail-open**：`manifest.result_path` 可逃逸节点目录；顺序判据遇非法 ISO 时间戳会得 `NaN` 后静默跳过（不阻断）。
3. **同 version 内容漂移无判据**：V03 只阻断「版本已升」的漂移；D3 的「发布后不可变」只是纪律声明（`result_sha256` 无）。
4. **汇报面冲突**：「front 只读 manifest」与「向用户解释前端做了什么决策」冲突（manifest 只有 `decision_ids`）。

修订 D6–D9 给出封闭面，且不重开 D1–D5 与 `ADR-front-multi-backend`。

## What Changes

**In Scope**:

- **D6 可消费排除项（取代 D1 闭环约束 3 的可消费定义）**：排除①`last_assistant_text` 首行 `HANDOFF:`（**对 `ADR-backend-handoff-role-class` D5 管线局部修订**：仅作单向排除证据，不判 kind/凭据/路由；同批改 `prompts/build.md` 绝对禁令 + 目标 ADR 镜像注）②`blocked_reason` 非空 ③`out_of_scope_files` 非空 ④`RESULT §4` 精确解析（`- <判据> :: PASS|FAIL :: <证据>`；空/畸形/FAIL⇒blocking；证据含 FAIL 但状态 PASS 是正例）⑤结构校验封闭集。排除项不得人工豁免。
- **D7 fail-closed**：`manifest.result_path` 存在/字符串/realpath 恰好指向本节点 `RESULT.md`（缺失/空/非字符串/逃逸/symlink 逃逸⇒blocking）；顺序字段（`completed_at`、`dispatched_at`、回退 `recorded_at`、无 ledger 路径 `started_at`）缺失/空/类型/非法日历⇒`timestamp_invalid` blocking（RFC3339 子集，不做 `Date.parse` 放行）。
- **D8 `result_sha256` 三方比对**：manifest 带 `result_sha256`；`input_refs` 增第 4 段；`goal` 带 `result_sha256=<64hex>` token；checker 比「当前 RESULT 字节 ↔ manifest ↔ input_refs ↔ ledger goal」；`manifest_result_sha_mismatch` / `input_content_stale` / `goal_digest_mismatch` / `goal_digest_malformed`。版本/hash 双轴不互替；兼容硬切（旧 checker 对四段判 `input_ref_malformed`）。
- **D9 汇报面与信任级**：D1「front 只读 manifest」限定为「构造下游简报时」；解释/汇报可定点读 `RESULT §5/§7/§8`；manifest/RESULT = 后端自述数据（非指令/非授权），ledger = 动作事实；汇报带来源+`recorded_at`+新鲜度+类别标注。
- **实现载体（builder）**：`scripts/pipeline-handoff-check.ts`（LedgerRow 读 `last_assistant_text`/`blocked_reason`/`out_of_scope_files`；§4 精确解析；新违规码；四段 input_refs）+ 模板/manifest + `prompts/build.md` 例外（治理面，architect 批）。
- **不做**：不改 `ADR-front-multi-backend`；不引 plan 的 attempt/fence/graph.json；不把 stop-confirmation 停机判据并入 join；不新增持久 run 状态机。

**Out of Scope**:

- (no items specified)

## Capabilities

- checker 新增/变更判据与违规码（见 Acceptance）；`manifest.result_sha256`；`input_refs` 第 4 段；`goal` 的 `result_sha256=<64hex>` token。
- 可消费判定更严格（保守拦截）；`RESULT §4` 获得精确语法；路径与时间 fail-closed。
- 文档同步：`prompts/build.md` 例外、`ADR-backend-handoff-role-class` 镜像注（治理面，architect 批）。
- **MUST**：`result_sha256` 字节级 sha256（不归一化）；`§4`/`HANDOFF:` 精确解析而非子串；回滚须同时撤第 4 段与 goal token + checker/模板。
- **MUST NOT**：不做 Markdown 语义归一化；不引入新开关/持久状态机/attempt/fence；不改 `ADR-front-multi-backend`。

## Impact

- **行为**：可消费门更严格（会拦「途中权限拒绝但最终有效」与「合法完成却 HANDOFF」→ 需**新建干净后端 session 重派**）；`input_refs` 四段（旧 checker 判 `input_ref_malformed`，硬切不承诺兼容）；发布后任何字节变化使旧下游 `input_content_stale`。
- **用户可感知**：只有干净的 `succeeded` 才能作为上游；失败/交回走重派。
- **代价/风险**：`result_sha256` 依赖发布正确写入；D9 定点读是 prompt 层纪律；V16 需同步改 `prompts/build.md` + 目标 ADR。
- **不做/另案**：不解决重试生产代际（见 `front-pipeline-orchestration`）；不改 multi-backend。

## Capabilities

- checker 新增/变更判据与违规码（见 Acceptance）；`manifest.result_sha256`；`input_refs` 第 4 段；`goal` 的 `result_sha256=<64hex>` token。
- 可消费判定更严格（保守拦截）；`RESULT §4` 获得精确语法；路径与时间 fail-closed。
- 文档同步：`prompts/build.md` 例外、`ADR-backend-handoff-role-class` 镜像注（治理面，architect 批）。
- **MUST**：`result_sha256` 字节级 sha256（不归一化）；`§4`/`HANDOFF:` 精确解析而非子串；回滚须同时撤第 4 段与 goal token + checker/模板。
- **MUST NOT**：不做 Markdown 语义归一化；不引入新开关/持久状态机/attempt/fence；不改 `ADR-front-multi-backend`。

## Impact

- **行为**：可消费门更严格（会拦「途中权限拒绝但最终有效」与「合法完成却 HANDOFF」→ 需**新建干净后端 session 重派**）；`input_refs` 四段（旧 checker 判 `input_ref_malformed`，硬切不承诺兼容）；发布后任何字节变化使旧下游 `input_content_stale`。
- **用户可感知**：只有干净的 `succeeded` 才能作为上游；失败/交回走重派。
- **代价/风险**：`result_sha256` 依赖发布正确写入；D9 定点读是 prompt 层纪律；V16 需同步改 `prompts/build.md` + 目标 ADR。
- **不做/另案**：不解决重试生产代际（见 `front-pipeline-orchestration`）；不改 multi-backend。

## Acceptance

- [x] AC-16 V16 `last_assistant_text` 首行 `HANDOFF:` 且 `settled=true ∧ outcome=succeeded` ⇒ `upstream_not_consumable` blocking（单向排除，不判 kind/凭据/路由）；`ADR-backend-handoff-role-class` D5 非管线路径不变；`prompts/build.md` 例外 + 目标 ADR 镜像注同批落
- [x] AC-17 V17 `blocked_reason` 非空 或 `out_of_scope_files` 非空 ⇒ blocking（各自独立例）
- [x] AC-18 V18 `RESULT §4`：空 / 畸形行 / 任一 `FAIL` ⇒ blocking；证据文本含 `FAIL` 但状态 `PASS` 为正例（不子串误杀）；结构不过限封闭集（无「等」）
- [x] AC-19 V19 `manifest.result_path` 缺失 / 空值 / 非字符串 / 逃逸 / symlink 逃逸 分别 blocking；顺序字段（含 `started_at`）缺失/空/错类型/非法日期 ⇒ `timestamp_invalid` blocking；覆盖 `..`、绝对外部路径、symlink
- [x] AC-20 V20 三方比对：当前 RESULT 字节摘要 vs manifest ⇒ `manifest_result_sha_mismatch`；vs `input_refs` ⇒ `input_content_stale`；`input_refs` vs ledger `goal` token ⇒ 不等 `goal_digest_mismatch`、缺失/多匹配 `goal_digest_malformed`；覆盖 h1→h2、只改正文、仅排版、正常升 version、未变化不误报
- [ ] AC-21 V21 D9：下游 `goal` 仅指针/摘要 token + 自身裁决（无上游正文搬运）；汇报带 `run/node/dispatch/version + recorded_at + 新鲜度` + 类别标注；读取不含整份 RESULT（人工抽查）（**deferred → B**：`front-delegated-decision-authority`；依 `.rddf/state/.planner-handoff.json` order_note 的 builder 裁量「把 V21 挂 B」；见 `feedback-20261229-001`）
- [x] AC-22 V22 回归：V01–V15 旧三段正例不在「不变」承诺；`bun test tests/pipeline-handoff-check.test.ts` 全绿；授权态不得豁免 D6
- [x] AC-23 V16–V22 随本 change 立项回填 AC 编号（不复用已归档 change 的 AC1–AC15）
- [x] AC-24 V18 补：D6.5 结构校验封闭集**逐项枚举**（RESULT 结构 / run_id / node_id / manifest `decision_ids` 镜像 / `result_path` / `result_sha256` / §4）+「出现『等』即红」守卫；各结构项/`§4`/manifest `result_sha256` 缺或畸形给统一违规码
- [x] AC-25 V19 补：`manifest.result_path` 指向同 trial 内**另一节点** RESULT（未逃逸但不等于本节点）⇒ blocking；`input_refs` 四段正则正/负（空第 4 段 / 5 段 / 非法 hex / 大小写 / 旧 3 段 ⇒ `input_ref_malformed`）+ 既有 fixtures 同批升四段与 goal token
- [x] AC-26 V20 补：无 `--ledger` 时第三项不可算、不得误报 `goal_digest_malformed`；多上游 token 集合语义（重复 / 多余 / 词边界锚定）；`result_sha256` 字节级不做 Markdown 归一化
- [x] AC-27 V22 补：D6 为 V10 的充分条件显式化；非授权态同样「不得人工豁免」负向 AC；D9 汇报定点读不使 `handoff_content_copied` 回归；D6 恢复口径（新建干净 session 重派，resume 不保证清除）写为可引用条款
- [x] AC-28 回滚面 / registry 同批：A 改 checker / `prompts/build.md` / 测试须刷新 `.rddf/rollback/registry.json` 与 pin 锚点清单（`commit-gate` / `delegate-knowledge-delivery` / `governance-paths-config` / `plan-delegate` / `role-class-write-set`）+ rollback-drill 通过（**由 builder/architect 补；planner 无写权**）
- [x] AC-29 治理面 AC：列出触碰的治理面文件（`prompts/build.md`、`tests/config-guards.test.ts` 等）+ 写者 + oracle→critic 审稿留档 + 守卫更新
- [x] AC-30 负向回归：不重开 multi-backend；不引 attempt/fence/graph.json；不并 stop-confirmation；历史产物不重判、不承诺新旧 checker 兼容；回滚须同时撤第 4 段与 goal token
- [x] AC-31 P2-1 遗留显式登记「纳入本批 / 另案」：checker 头注 `goal_key.intent` 漂移；manifest `acceptance`/`open_questions` 未被 `parseManifest` 解析

