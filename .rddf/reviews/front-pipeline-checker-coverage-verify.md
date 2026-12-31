# front-pipeline-checker-coverage — 验收报告（AC 逐条判定）

- 日期：2026-12-31
- 变更：`openspec/changes/front-pipeline-checker-coverage`（C 修订实现批）
- 角色：builder 流程内的**验收轮**（角色内建 verifier；只验不改，本轮未改实现代码）
- 基线 commit：`96f7339`（立项）→ 实现/回滚面 `ba1cb53`（HEAD）

## 判据来源

按优先级取：① 用户本次给出的验收条件（「请归档」⇒ 归档前置：全部完成 + 治理面审查闭环 + drill 证据齐）→ ② `proposal.md` 的 `## Acceptance` 段（AC-1..AC-10）→ ③ 本变更自身声明的行为（commit / diff 承诺）→ ④ ADR 的 Verification 章（不适用）。

## 验证顺序与结果

| 序 | 项 | 命令 / 证据 | 结果 |
|---|---|---|---|
| 1 | 编译 / 静态检查 | 本仓无 `package.json` / `tsconfig.json` ⇒ 无 `tsc`/lint 步骤；静态口径由 `bun test` 覆盖类型相关断言 | ✅ N/A（无该步骤） |
| 2 | 单元测试 | `bun test tests/`（commit-gate 在 6 个提交上各跑一次）⇒ 末次 `2419 pass / 1 skip / 0 fail`；`bun test tests/rollback-manifests.test.ts tests/rollback-registry.test.ts` ⇒ `120 pass / 0 fail`；`bun test tests/config-guards.test.ts tests/model-catalog.test.ts tests/pipeline-orchestration.test.ts tests/pipeline-orchestration-b2.test.ts tests/pipeline-handoff-check.test.ts` ⇒ `408 pass / 0 fail` | ✅ |
| 3 | 集成 / E2E（真跑） | FPO 单份隔离副本 drill：`bun scripts/rollback-drill.ts .rddf/rollback/front-pipeline-orchestration.json --json` ⇒ `ok: true`；FPO→FEH 有序联合演练（隔离副本，先 FPO 后 FEH）⇒ `2214 pass / 59 skip / 1 fail`；FPO 回滚态整树（不带 `ROLLBACK_DRILL_CHILD`）⇒ `2338 pass / 1 skip / 0 fail`；B-2 E2E 用例 `tests/pipeline-orchestration-b2.test.ts` 全绿 | ✅（唯一 1 fail 为环境项，见 AC-9） |
| 4 | 边界与错误路径 | 坏 JSON 持久 handle（`tests/pipeline-orchestration-b2.test.ts:839`）、scope 越界/符号链接逃逸（`:126`）、缺 §9 回指 / 缺 `brief-received.md` / `decision_ids` 镜像不符（`:797`）、并发 submit 原子性（`:779`）、重启孤儿 handle（`:815`）、旧码不再出现（`tests/pipeline-orchestration.test.ts:847-856` 负向断言） | ✅ |
| 5 | 遗留清扫复核 | `git diff 96f7339..HEAD -- lib scripts tests` 内新增行的 `console.log|debug|warn` / `TODO` / `FIXME` / `debugger` / `@ts-ignore` / `.only(` 命中 **0**；被 skip 的测试仅 `tests/commit-gate-doctor.test.ts`「宿主不可达 ⇒ 跳过」分支（按设计）；无未替换 mock / 临时 fallback / 调试日志 | ✅ |

## AC 逐条判定

| AC | 判定 | 证据 |
|---|---|---|
| **AC-1** checker 判据全集 + 四档分档 | ✅ | `lib/pipeline-orchestration-check.ts:84` `FindingSeverity = "current blocking" \| "audit" \| "unobserved" \| "info"`；`:930` `INTERNAL_CODES` 闭集（含 `:932` `run_root_non_node_dir`）；`:275` ledger 解析失败 ⇒ `unobserved`；`:600`/`:614` run 根非节点目录判 blocking；用例 `tests/pipeline-orchestration.test.ts:1121`（AC-1 缺口补齐组） |
| **AC-2** 新旧 code 归并 | ✅ | 旧码在 `INTERNAL_CODES`/`USER_TEXT` 命中数 **0**（`node_id_mismatch`/`result_path_escape`/`dispatch_id_unresolved`/`input_ref_sha_mismatch`/`acceptance_failed` 逐个 grep）；`tests/pipeline-orchestration.test.ts:847-856` `OLD_CODES` 列表 + 负向断言「旧码已从枚举删除」 |
| **AC-3** 防漂移 + 等价域 | ✅ | core 共调共享谓词：`lib/pipeline-orchestration-check.ts:28`/`:668` `evaluateTrialPredicates`、`:29`/`:742` `ledgerConsumabilityProblems`；core 内 `out_of_scope_files|blocked_reason|last_assistant_text` 手抄命中 **0**；等价域用例在 `tests/pipeline-orchestration.test.ts:1121` 组内 |
| **AC-4** join 预检求值方向（上游闭包） | ✅ | `lib/pipeline-orchestration-check.ts:813-830` `upstreamClosure` + `:842-858` 按闭包过滤 node/run 级 finding；丢边反例用例在 `tests/pipeline-orchestration.test.ts:1121` 组内（「AC-4 丢边反例」） |
| **AC-5** `<run-root>` 内非本节点目录 scope 拒绝 | ✅ | `lib/build-adapter.ts:643-650`（位于 run 根内但非本节点目录 ⇒ 拒）；用例 `tests/pipeline-orchestration-b2.test.ts:126`（工程外/全工程根/run 根/与其它节点目录重叠/内部文件/symlink 逃逸/超外层 scope） |
| **AC-6** 在飞旧 run 收口 | ✅ | `lib/delegate-async.ts`：`hasInFlightPipeline` 严格读（损坏 handle ⇒ 按在飞处理）+ `submitPipelineBuildTaskCore` 拒 `pipeline_in_flight` + 孤儿 handle 收口 `markPersistedHandleTerminal`；用例 `tests/pipeline-orchestration-b2.test.ts:752`（拒新 submit / 取消后放行 / 跨 frontSessionId 不互拒 / reason 白名单）、`:779`（并发原子性）、`:815`（重启孤儿）、`:839`（损坏 handle fail-closed 判别力，**修复前红 → 修复后绿**） |
| **AC-7** Brief 兼容前提（指针块 + 预算） | ✅ | `lib/pipeline-orchestration-check.ts:50` `DEFAULT_PIPELINE_MAX_BRIEF_BYTES = 12000` + `:53-80` 固定指针块常量 / `composeHandoffPointerBlock` / `extractHandoffPointerBlock`；`scripts/pipeline-handoff-check.ts` `DEFAULT_MAX_BRIEF_BYTES = 4000` 保持（`checkTrial`/CLI 默认不变，core 显式传 12000）；`pointerScan` 两侧只扫块内；`PIPELINE_NODE_PROTOCOL` 含指针块格式说明；正/负例在 `tests/pipeline-orchestration.test.ts:1121` 组内 |
| **AC-8** 生效时点（门禁同批切换） | ✅ | checker 全集与 runner 成功门禁同批落地（同一提交 `390c4f0` 内）：`lib/delegate-async.ts` runner 用 `pipelineCheckJoin`/`pipelineAuditRun`；成功路径 `gate === "clear"` ⇒ `succeeded`（B-2 E2E 全绿）；负向 `tests/pipeline-orchestration-b2.test.ts:797`（缺 §9 回指 / 缺 brief / 镜像不符 ⇒ `blocking` 且不产 `succeeded`） |
| **AC-9** 零 diff 面 + 回归 + 回滚面 | ✅ | 零 diff：`git diff 96f7339 -- prompts/front.md opencode.jsonc plugins/delegate.ts tests/fixtures/front-boundary-allowlist.json` ⇒ 空；`bun scripts/front-contract-check.ts` ⇒ `0 violations`；`bash scripts/check-upstream-anchors.sh` ⇒ `RESULT OK（31/31）`；全量套件绿；**两份清单逐份处理**：FPO 单份 drill `ok: true` ⇒ 回填 `last_drill{sha:694654d…, content_hash:305852…}` + registry 转 `active`；FEH 清单自洽修复（重生成 18 条 edit + 2 条漏项）⇒ FPO→FEH 有序演练通过（`2214/59/1`，唯一 fail = `tests/commit-gate-doctor.test.ts` 活体组查**运行中宿主**插件列表 ⇒ 环境相关，单跑 `13 pass / 1 skip / 0 fail`，其源码注释已登记该抖动 ⇒ 非回滚缺陷）；治理面改动走 oracle→critic 并留档 `.rddf/reviews/front-pipeline-checker-coverage-governance-review.md` |
| **AC-10** AC↔V 映射与回填 | ⚠️ **部分满足（外部依赖，跨角色）** | builder 侧：proposal 已写本 change 的 AC 编号与 AC↔V 映射表（`proposal.md`「AC ↔ V 映射（ADR-front-pipeline-orchestration）」段：AC-1↔V03 … AC-9↔V08/V09、AC-10↔V03/V04/V05）✅；architect 侧（ADR `AC 映射` 行 + `maxBriefBytes` 口径）**未完成** ⇒ 按 architect 产出形态契约「AC 映射…立项后回填指针与 AC 映射 —— 跨角色收口，**不要求在本回合完成**」判定为**不阻断本 change 归档**；跟踪点：`.rddf/reviews/front-pipeline-checker-coverage-governance-review.md` 的「交回 architect」段 + ADR D3 第 6 条「立项回填本 ADR `AC 映射` 行」 |

## 失败项与路由建议

- **无实现类失败**（无 `implementation_gap`）。
- **无 proposal 漂移**（无 `proposal_drift`）：实现与 AC 一致；AC-10 的未完成部分归属 architect（跨角色，非 proposal 漂移）。
- 路由：**无需回 builder**；AC-10 的 architect 部分 + BSO 清单 recut 另案。

## 遗留清扫结果

- 本批新增/改动行内**无** TODO / FIXME / 调试日志 / `@ts-ignore` / `.only(` / `fdescribe` ⇒ grep 命中 0。
- 被 skip 的测试：仅 `tests/commit-gate-doctor.test.ts`「宿主不可达 ⇒ 跳过」分支（按设计；不可判定 ≠ 健康）⇒ 非遗留。
- 无未替换的 mock / 临时 fallback 分支；`.rddf/state/*` 运行态文件均为 gitignored（不入库）。
- 已知环境抖动（非遗留）：`tests/commit-gate-doctor.test.ts` 活体组（查运行中宿主插件列表）本批触发 3 次（drill 2 次 + commit-gate 1 次），单跑恒绿 ⇒ 已在留档登记；根因（宿主重载窗口）与其源码注释一致。

## 已用轮次

1（AC 逐条判定 1 轮；未触发打回）。
