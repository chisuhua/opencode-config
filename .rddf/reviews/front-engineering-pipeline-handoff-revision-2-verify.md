# front-engineering-pipeline-handoff-revision-2 — 验收报告（builder 内置 verifier 面 / 本地验收）

- **change**：`openspec/changes/front-engineering-pipeline-handoff-revision-2/`
- **验收锚点**：worktree 分支 `openspec/front-engineering-pipeline-handoff-revision-2` HEAD `69f6bfa`（含 master 治理面批 `70d786a` 的合并 `6aa26eb`；验收后随归档提交）
- **验收模式**：**本地验收**（`verifier 产出契约` 1–5 步）
  - 分流判定：`rddf-verifier` skill 三前置不成立 —— ① proposal 标题为 `## Acceptance`（非 skill precondition 字面 `## 验收标准` / `## Acceptance Criteria`）；② `.rddf/state/iteration.json` 不存在（本仓走 openspec/ADR 手工流程，非 rdd-builder 状态机）⇒ 本地验收；以 `tasks.md` **5/5 已勾选** + 全量测试绿替代额外门（同 `front-engineering-pipeline-handoff-verify.md` 先例）。
- **verification_state**：`passed`（15/16 AC pass；**AC-21 deferred → B**，见下）
- **已用轮次**：1 / 3（第 1 轮：实现批期间一次 commit-gate 假红已排除，见「观察项」）

## 判据来源

1. 用户口令（切回 builder 完成 A 的收口）。
2. `openspec/changes/front-engineering-pipeline-handoff-revision-2/proposal.md` 的 `## Acceptance`（AC-16..AC-31 = V16–V22 与补充/回滚/治理面/负向/遗留）。
3. 本次变更提交声明行为（`edee40b` / `c365b0a` / `90c6859` / `c5f0b13` 机制批；`70d786a` 治理面批；`6aa26eb` 合并；`89a9768` / `69f6bfa` 回滚面与 skip_specs）。
4. `docs/adr/ADR-front-engineering-pipeline-handoff.md` 的 Verification **V16–V22**（与 AC-16..AC-22 逐条同号）。

## 验证顺序与结果

1. **静态检查 / 校验**
   - `openspec validate front-engineering-pipeline-handoff-revision-2` → `Change ... is valid`（exit 0；`skip_specs` INFO：本仓无 openspec/specs/）。
   - `bash scripts/check-upstream-anchors.sh` → `RESULT: OK（31/31 个语义锚点全部命中）`。
2. **单元测试**
   - 定向：`bun test tests/pipeline-handoff-check.test.ts` → **78 pass / 0 fail**（118 expect）。
   - 定向：`bun test tests/rollback-manifests.test.ts tests/rollback-registry.test.ts` → **114 pass / 0 fail**。
   - 定向：`bun test tests/config-guards.test.ts` → **189 pass / 0 fail**。
   - 全量：`bun test tests/` → **2325 pass / 1 skip / 0 fail**（2326 tests / 73 files；skip 为「活体：运行中宿主的 commit-gate 插件」在隔离/无宿主时可跳过）
3. **集成 / 回滚演练**
   - `bun scripts/rollback-registry.ts` → `census: proving=7 active=15 ...` + `PASS: 机制登记表一致`。
   - `bun scripts/rollback-drill.ts .rddf/rollback/front-engineering-pipeline-handoff.json` → **PASS: front-engineering-pipeline-handoff 回滚后验证全绿（`bun test tests/`）**（隔离 clone，基线 `89a9768`；首轮曾报 1 fail = `AC10④` real-repo git 预算 12s 超时（当时 load≈19），定向复跑 4.7s 通过、drill 重跑 PASS —— 既有负载 flaky，非本 change 引入）。
4. **边界与错误路径**：由下表 AC 正负例覆盖（含 `blocked_reason`/`out_of_scope_files` 空负例、§4 证据含 FAIL 但状态 PASS 正例、逃逸/绝对外部/symlink 逃逸/同 trial 他节点、非法日历 2026-02-30 与 25:00、四种 sha 摘要违规码、`input_ref_malformed` 五形态、无 `--ledger` 不误报等）。
5. **遗留清扫复核**：见文末。

## 逐条判定 + 证据

| AC | 判定 | 工具证据（`file:line` / 命令输出） |
|---|---|---|
| AC-16（V16 HANDOFF 首行单向排除） | **pass** | `scripts/pipeline-handoff-check.ts:410` `hasHandoffFirstLine`（仅首行）；`:872`/`:883` `upstream_not_consumable`；测试 `tests/pipeline-handoff-check.test.ts:930`（首行+settled/succeeded ⇒ blocking）、`:938`（后行/子串不触发）、`:946`（无 kind 的 `HANDOFF:` 同样排除，不判凭据/路由）；治理面：`prompts/build.md:723` 例外块 + `docs/adr/ADR-backend-handoff-role-class.md:7,86` 镜像注 + `tests/config-guards.test.ts:6115-6260` 守卫（189 pass），审稿 `.rddf/reviews/front-engineering-pipeline-handoff-revision-2-governance-review.md`（oracle 2 轮 + critic 1 轮，commit `70d786a`） |
| AC-17（V17 blocked_reason / out_of_scope_files） | **pass** | `scripts/pipeline-handoff-check.ts:990-1000`（ledger 行 → `notConsumable.push` → `upstream_not_consumable`）；测试 `:954`、`:962`、`:970`（空值负例不触发） |
| AC-18（V18 §4 精确解析） | **pass** | §4 精确行解析（`- <判据> :: PASS|FAIL :: <证据>`，状态只认第二段）→ `result_acceptance_invalid` `:693`；测试 `:978` 空、`:983` 畸形、`:988` FAIL、`:993`（证据含 FAIL 但状态 PASS 不误杀）、`:998`（上游 FAIL 被消费 ⇒ `upstream_not_consumable`） |
| AC-19（V19 路径/时间 fail-closed） | **pass** | `result_path` 校验 `:721-752`（`manifest_result_path_missing` / `manifest_result_path_escape`，realpath 归一 + 须恰好本节点 RESULT.md）；`isValidTimestamp` `:376`（RFC3339 子集 + 真实日历）；`timestamp_invalid` `:1010,1018,1044,1052`；测试 `:1010`（缺失）、`:1016`（空）、`:1024`（非字符串）、`:1033`（../）、`:1041`（绝对外部）、`:1049`（同 trial 他节点）、`:1057`（symlink 逃逸）、`:1066`/`:1081`（2026-02-30）/`:1086`（25:00）/`:1091`/`:1099`/`:1108`（回退 recorded_at）/`:1118` |
| AC-20（V20 result_sha256 三方比对） | **pass** | `manifest_result_sha_mismatch` `:761-775`；`input_content_stale` `:902`；`goal_digest_mismatch` `:1107`、`goal_digest_malformed` `:1087,1097`；`parseManifest` 增 `result_sha256` `:352`；`extractResultShaTokens` 词边界；测试 `:1133`（manifest 缺）、`:1139`（畸形）、`:1147`（字节改/仅排版 ⇒ mismatch + stale）、`:1155`（未变不误报）、`:1160`（`input_refs` 四段五形态 ⇒ `input_ref_malformed`）、`:1178`/`:1192`/`:1206`/`:1221`/`:1236`/`:1251`/`:1258`/`:1266` |
| **AC-21（V21 D9 汇报面/信任级）** | **deferred → B** | 本项含「按 `ADR-front-delegated-decision-authority` D4 标注类别」——依赖 B 的 D4（未立项实施）与 B 的 `prompts/front.md` 治理批（D9 定点读/prompt 条款）；依 `.rddf/state/.planner-handoff.json` order_note 的 builder 裁量取「把 V21 挂 B」（`feedback-20261229-001`）。A 侧已落可验部分：`goal` 仅指针/摘要 token（测试 `:677`、`:358`/`:612`/`:647` `handoff_content_copied` 仍阻断正文搬运）、`prompts/front.md:36-37,201`（数据非指令/引用来源/`recorded_at`/新鲜度）。**B 落地时须一并验收 V21 三项** |
| AC-22（V22 回归） | **pass** | `bun test tests/pipeline-handoff-check.test.ts` 78 pass；D6 无任何豁免开关（`grep 豁免/override/force/exempt scripts/pipeline-handoff-check.ts` 仅 `:797` 注释「有 ledger 也不豁免」）；授权态无从豁免 D6 |
| AC-23（V16–V22 回填 AC 编号） | **pass** | `proposal.md` `## Acceptance` 现为 **AC-16..AC-31**（V16↔AC-16 … V22↔AC-22，不复用已归档 change 的 AC1–AC15）；补充条 AC-24..AC-31 按序编号 |
| AC-24（V18 补 结构封闭集枚举） | **pass** | `scripts/pipeline-handoff-check.ts:163-171` `STRUCTURE_CHECK_ITEMS` 7 项（RESULT 结构 / run_id / node_id / manifest decision_ids 镜像 / result_path / result_sha256 / §4；无「等」）；`:173+` `STRUCTURAL_BLOCKING_CODES`；测试 `:1003`「结构校验封闭集逐项枚举（7 项，无「等」）」 |
| AC-25（V19 补 同 trial 他节点 + 四段正则） | **pass** | 测试 `:1049`（他节点 ⇒ blocking）、`:1160`（四段正负：空第 4 段 / 5 段 / 非法 hex / 大小写 / 旧 3 段 ⇒ `input_ref_malformed`）；fixture 升级四段与 goal token（`makeTrial` 两遍 sha 计算） |
| AC-26（V20 补 无 ledger 不误报 + 集合语义 + 字节级） | **pass** | 测试 `:1251`（无 `--ledger` 第三项不可算 ⇒ 不误报 `goal_digest_malformed`）、`:1206`（重复）/`:1221`（多余）/`:1236`（词边界）、`:1147`（字节级，仅排版也算变更 ⇒ 不归一化） |
| AC-27（V22 补 显式化条款） | **pass** | `docs/adr/ADR-front-engineering-pipeline-handoff.md:103`（不得人工豁免，含 非授权态「任何操作者」+ 授权态只能修复/重派）、`:105`（恢复口径 = 新建干净后端 session 重派、resume 不保证清除，可引用条款）、`:205`/`:217`（D6 与 V10 同用 `upstream_not_consumable` ⇒ D6 为 V10 充分条件）；`handoff_content_copied` 回归测试 `:358`/`:612`/`:647`/`:677` 全绿 |
| AC-28（回滚面 / registry） | **pass** | `.rddf/rollback/front-engineering-pipeline-handoff.json`：edits 135 条（+5：prompts/build.md 例外块 373 字符 + config-guards 尾块 4 段 2425/2461/2438/2208）；`last_drill={sha:"89a9768…",at:"2026-12-29",result:"pass",content_hash:"eb7668c1…"}`；registry `state=active`（`census proving=7 active=15`）；drill **PASS**（合流树）；`tests/rollback-manifests.test.ts tests/rollback-registry.test.ts` 114 pass；5 份 pin `prompts/build.md` 的清单未漂移（`bun test tests/rollback-manifests.test.ts` 绿，无需改 find 锚） |
| AC-29（治理面 AC） | **pass** | 触碰的治理面文件：`prompts/build.md`（例外块）、`tests/config-guards.test.ts`（守卫 describe）；写者 = architect（主会话，`70d786a`）；oracle（`审查域: 治理面`，第 1 轮 BLOCK → 修复 → 第 2 轮 PASS-WITH-NOTES）+ critic（APPROVE_WITH_CONDITIONS · mergeable yes · 无 BLOCKER）；留档 `.rddf/reviews/front-engineering-pipeline-handoff-revision-2-governance-review.md` |
| AC-30（负向回归） | **pass** | `ADR-front-multi-backend` 未改（`git diff a916697..HEAD --stat` 无该文件）；无 attempt/fence/graph.json（`git diff --stat` 无新文件）；stop-confirmation 未并入；历史 trial 不在新判据下重判（旧三段正例不进「不变」承诺，测试以四段/摘要新 fixture 为准）；回滚须同时撤第 4 段与 goal token（清单对 checker 与测试整文件回退） |
| AC-31（P2-1 遗留） | **pass** | 纳入本批：`scripts/pipeline-handoff-check.ts` 头注 `goal_key.intent` 漂移已改 `dispatch_id`；`parseManifest` 增解析 `result_sha256`/`acceptance`/`open_questions`（测试 `:236`） |

## 失败项与路由建议

- 无失败 AC；**AC-21（V21）deferred → B**：`front-delegated-decision-authority` 落地时一并验收（`feedback-20261229-001`；B 的 AC 里已有 V06/V06补 的类别标注项）。
- 另账（非 A 阻塞，architect 面）：`docs/adr/ADR-front-engineering-pipeline-handoff.md:11-12` 的「关联 change / AC 映射」回填（现仍写 `backlog: front-engineering-pipeline-handoff-revision-2` 与「立项后回填 AC」；现 AC 编号已回填为 AC-16..AC-31，归档路径为 `openspec/changes/archive/2026-12-29-front-engineering-pipeline-handoff-revision-2/`）。

## 观察项（非阻断）

1. **commit-gate 假红（load flaky）**：首轮回填 last_drill 的 commit 被拒，原因 `tests/config-guards.test.ts` 的 `AC10④`（真实仓 git 3 子进程预算 12s）在 load≈19 下耗时 12.1s 超时；定向复跑 4.7s 通过，重试 commit 全绿。非本 change 引入（该测试测试的是既有 ADR 顺序判据，本 change 未改相关文件）。
2. **drill 首轮 1 fail**：同上负载 flaky 类（首轮 drill 未存失败名；`--keep` 重跑 PASS；`bun test tests/` 全量绿）。
3. **D9 prompt 面**：`prompts/front.md` 的 「定点读 RESULT §5/§7/§8」文字尚未落（随 AC-21 挂 B；ADR D9 现为文本条款，line 132 注明「prompts/front.md 既有口径」指来源/`recorded_at`/新鲜度）。

## 遗留清扫结果

- 改动范围内 `grep TODO|FIXME|console.log|skip|only`（`scripts/pipeline-handoff-check.ts`、`tests/pipeline-handoff-check.test.ts`、`tests/config-guards.test.ts` 新 describe）**无命中**（唯一 `process.exit(main(...))` 是 CLI 入口，非调试残留）。
- 无被 skip 的新测试、无未替换 mock、无临时调试日志、无 'for future use' 死代码。
- 范围外既有遗留（未触碰）：主仓脏文件 `model-fallback.json`、`.rddf/reviews/task-4-idempotency-persistence-decision.md`（他人会话在途）；worktree 内 `.rddf/state/*` 运行时未跟踪项。
- **交 B 的尾巴**：AC-21 三项（见上）；交 architect：ADR 元数据回填（见「另账」）。
