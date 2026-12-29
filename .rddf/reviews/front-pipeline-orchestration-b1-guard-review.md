# front-pipeline-orchestration B-1 治理面审稿留档（`tests/config-guards.test.ts` `EXPECTED.lib` 登记行）

- 审查对象（单文件 3 行新增 diff）：`tests/config-guards.test.ts` 的「新增文件闸门」`EXPECTED.lib` 数组追加 `"pipeline-orchestration-check.ts",` + 两行注释。
- 审查域：**治理面**（`tests/config-guards.test.ts` 的字段清单变更 ⇒ `prompts/build.md` 治理面作用域表要求 `oracle → critic`）。
- 顺序：oracle 先行 → critic 后审。

## 授权与机械成因（留档）

- **用户单次显式授权**：用户 2026-12-30 选择「A（推荐）」= 授权 builder 在 worktree 写这一行；授权描述明确要求「改完由我组织 `oracle → critic` 留档，再提交」。**单次用户显式授权 + oracle→critic 成立，非一般路径**（后续不得据此泛化）。
- **为何不是 architect 写**（机械写门误拒）：治理根固定 `~/.config/opencode`（`lib/role-policy.ts:203-205`）；治理面命中按相对治理根匹配（`:550-578`）；worktree 位于 `~/.config/opencode/.rddf/wt/<name>/` ⇒ 相对治理根路径带 `.rddf/wt/...` 前缀，匹配不到 `.rddf/config/governance-paths.json` 的 `tests/config-guards.test.ts` ⇒ `gov.hit=false` ⇒ architect 仓库内写集（架构文档 + `.rddf/reviews`）拒；builder `allow: ["**"]` 机器放行。architect 会话切到 worktree 后两次 `edit` 均被 `role-gate` 拒（原话见本会话记录）。
- 专项约定出处：`openspec/changes/front-pipeline-orchestration/proposal.md:79`（「治理面：architect 写或授权 + oracle→critic」）、`.rddf/reviews/front-pipeline-orchestration-arch-review.md:109`。
- 关联缺陷（另案，不在本批修）：嵌套 worktree 下治理路径匹配漏判（`lib/role-policy.ts` 机制面）——记 backlog，不在本批顺手改。

## oracle（治理面审查，2026-12-30，`ses_d3bcf9dd3ffeGpQU1j1THE0CS9`）

判定：**治理面判定: PASS-WITH-NOTES**

- 根因：`EXPECTED.lib` 双向精确相等（missing/gone）；新增 `lib/pipeline-orchestration-check.ts` 未登记 ⇒ 1 fail（其它 192 pass）。
- 核过：① diff 只新增 2 行注释 + 1 项，`missing`/`gone` 断言逐字未动；② `ls lib` 21 项 = 追加后 `EXPECTED.lib` 21 项；③ 不撞既有回滚 find 锚点（`build-side-orchestration.json:939` 以 `"build-adapter.ts",\n` 结尾，插入点在其后）；④ 文档/回滚/零 diff 面一致。
- Notes 处置：
  - 「必须与 `lib/pipeline-orchestration-check.ts` 原子提交」→ **已采纳**（同批提交含 lib/scripts/tests/config-guards/manifest/registry）。
  - 「必须接着跑 critic」→ **已执行**（见下）。
  - 「C 回滚清单必须配对撤掉这 3 行」→ **已采纳**（`.rddf/rollback/front-pipeline-orchestration.json` 的 `edits` find = 3 行原文、replace = ""，实测 find 命中 1）。
  - 「标注单次授权、非一般路径」→ **已采纳**（本文件 + commit message）。
  - 「登记嵌套 worktree 治理路径漏判缺陷（另案）」→ **已登记为 backlog**（本批不修 `lib/role-policy.ts`）。

## critic（治理面审查，2026-12-30，`ses_d3bcb991dffe2vt4W0Z7YmLE55`）

结论：**APPROVE · mergeable: yes · scope_exceeded: false · 0 BLOCKER / 0 SHOULD_FIX**

- 核过 focus 三点：判别力未削弱（双向集合比较，是收紧方向）；既有 find 锚点唯一性未破坏（`build-side-orchestration.json:939`）；流程单次授权成立（用户授权原文在案 + oracle 先行 + proposal 预留「或授权」分支，未写入任何常例化文档）。
- NITS 处置：
  - 「注释未提授权链」→ **已采纳**：commit message 与本留档写明单次用户授权 + oracle→critic（注释本体不动，守最小 diff）。
  - 「`scripts/` 不在 `EXPECTED` 闸门目录内」→ 记录不修（既有闸门范围形态，非本 patch 引入）。
- 验证建议（本批实跑）：`bun test tests/pipeline-orchestration.test.ts` 40 pass；`bun test tests/config-guards.test.ts tests/rollback-manifests.test.ts tests/pipeline-orchestration.test.ts` 297 pass / 0 fail；`bash scripts/check-upstream-anchors.sh` 31/31 OK；`bun scripts/rollback-registry.ts` PASS；worktree 全量 `bun test tests/` 2375 pass / 1 skip / 0 fail。
