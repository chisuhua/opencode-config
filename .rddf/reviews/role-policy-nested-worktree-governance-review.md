# role-policy 嵌套 worktree 治理面匹配修复 — 审稿留档（2026-12-30）

- 改动对象：`lib/role-policy.ts::decideWrite` 的治理面命中逻辑 + 回归测试 + `.rddf/rollback/governance-paths-config.json` 锚点重切 + `.rddf/rollback/registry.json` 过渡态
- 审查域：治理面（`lib/**` 属机制面，改它必须 oracle → critic，顺序不可颠倒）
- 来源 backlog：嵌套 worktree 下治理路径匹配漏判（`architect` 在 `.rddf/wt/<name>/` 写治理面被机械误拒）

## 意图陈述

- 要解决：当会话/工作目录已在嵌套 worktree（`repoRoot` = `<gov>/.rddf/wt/<name>`）时，`decideWrite` 用相对治理根的 `govRel`（带 `.rddf/wt/<name>/` 前缀）直接匹配 `govPaths`，`prompts/**` 等治理面前缀不匹配 ⇒ 被误判为非治理面 ⇒ architect 被拒。
- 范围边界：只在「`repoRoot` 自身就是嵌套 worktree（`repoGovRel` 匹配 `^\.rddf/wt/[^/]+$`）」时把该树内文件映射为逻辑主仓相对路径参与匹配，`relPath` 仍报物理相对治理根路径；不改 `ROLE_WRITE_POLICY`、不改 `resolveGovernancePaths`、不扩跨 workRoot 写面（租约键仍按会话 workRoot）。
- 独立修复保留：该逻辑映射不随 `governance-paths-config` 机制回滚被抹掉（回滚清单 `replace` 保留同一套逻辑与纯函数 `isNestedWorktreeRel`）。

## oracle 第 1 轮 — 治理面判定: BLOCK（F1–F5）

| Finding | 级别 | 处置 |
|---|---|---|
| F1 回滚清单 find 失效 / 回滚后新 worktree 用例仍会红 / maxLen 棘轮 | BLOCK 主因 | 已修：`governance-paths-config.json` edit 6 `find` 重切（len 3432 ≤ 基线 3541）、`replace` 回退 `GOVERNANCE_PATHS` 形态时**保留**嵌套 worktree 逻辑路径与 `isNestedWorktreeRel`；notes 补重切原因；registry 退 `proving` + bootstrap `proving_debt`；待 drill PASS 后回填 `last_drill` 转 `active` |
| F2 无条件剥离 ⇒ 跨 workRoot 放行 + 残留/同形非 worktree 目录误判 | 高 | 已修：仅当 `repoGovRel` 匹配 `^\.rddf/wt/[^/]+$` 才映射；real 支仅 `inRepo`、invoked 支仅 `invokedInRepo`，否则回退物理路径；补成对用例（主仓会话写 B 拒、A 会话写 B 与改动前一致、wtfoo/other 不映射、`wt/A/wt/B` 只剥一层） |
| F3 `relPath` 违背契约 / 留痕跨 worktree 串树 | 高 | 已修：`gov.relPath` 恢复物理 `govRel`/`govRelInvoked`；匹配用逻辑路径；用例期望改为物理路径 |
| F4 `lib` 负向断言无判别力（默认清单不含 lib/plugins） | 中 | 已修：新增注入 `governancePaths: ["**"]` 的用例覆盖 `lib/x.ts` 与 `plugins/y.ts`，断言 `hit=false` 且 architect `allowed=false` |
| F5 worktree 逻辑治理路径的审查义务未明（`.rddf/wt` 易被当 `.rddf` 豁免） | 中 | 本留档 + 提交说明登记：**`<gov>/.rddf/wt/<name>/` 下逻辑命中 `govPaths` 的文件仍按治理面走 `oracle → critic`，不属 `.rddf/**` 实施工件豁免**；`prompts/build.md` 正文消歧留作独立小批待办（避免再引爆其他清单锚点） |

## oracle 第 2 轮（复审，只验 F1–F5 闭合）— 治理面判定: PASS-WITH-NOTES

- F2 / F3 / F4 完全闭合；F1 实现侧闭合（锚点/replace 回滚语义/过渡态形状已核实），剩余 drill + 回填属标准收口门禁（Note-1）；F5 方案接受，留档与提交说明须落盘（Note-2）。
- Note-1：drill 必须在 commit #1（含最终清单）之后跑并 PASS → 再 commit #2 只回填 `last_drill{sha,at,result:"pass",content_hash}` + registry 转 `active` 并删 `proving_debt`；drill 失败不得回填。
- Note-2：本留档在 commit #1 前创建（已满足）；提交说明写明上述审查义务。

## critic（治理面）— APPROVE / mergeable: yes / scope_exceeded: false

- BLOCKER：无。SHOULD_FIX：无。
- 逐 focus 核对通过：① 越权/放行面：唯一行为变化 = architect 在**自己** worktree 内获得治理面写权；跨 workRoot 成对负向用例钉住（主仓写 B 拒、A 写 B 与改动前一致）；机制面禁区作用在逻辑路径上不被映射绕开；双命中 union 不变。② 回滚语义：edit 6 replace 保留嵌套映射四行、`isNestedWorktreeRel` 定义在锚点外回滚后存活；4 个新用例静态推演回滚后仍绿；过渡态（proving + bootstrap 债）合规。③ relPath 恒报物理路径、留痕可取证；F5 留档登记已闭合。
- NITS 处置（记录不阻断）：
  - NIT-1（回滚树上「注入 `governancePaths`」变惰性，用例 2 的负向改由 `GOVERNANCE_PATHS` 不含 lib/plugins 给出）：机理记录于此；结论不变。
  - NIT-2（`repoGovRel` 基于未 realpath 的 `path.resolve(input.repoRoot)`：若 govRoot/repoRoot 一实一链，`nestedWorktree=false` ⇒ 回退物理路径 ⇒ 保守漏判，非越权放行）：记录为已知边界；生产环境链式 govRoot 复现原状可按需另批补 realpath。
- Backlog（F5 尾项）：`prompts/build.md` 正文消歧（`.rddf/wt/<name>/` 逻辑治理路径仍属治理面）留作独立小批待办，避免引爆其他清单锚点。

## 收口记录

- commit #1：`906ea84`（代码 + 测试 + 清单锚点重切 + registry 退 proving + 本留档）。
- 隔离副本演练：`bun scripts/rollback-drill.ts .rddf/rollback/governance-paths-config.json` → **PASS**（回滚后 `bun test tests/` 全绿，含 4 个新 worktree 用例；未保留副本）。
- commit #2：回填 `last_drill{sha:"906ea84…", at:"2026-12-30", result:"pass", content_hash:"a710fcc1…"}`，`governance-paths-config` 转回 `active` 并删除 `proving_debt`。
- 实跑：`rollback-registry` + `rollback-manifests` 120 pass；`role-policy` 54 pass；`config-guards` 193 pass；commit-gate 全量 `bun test tests/` + `check-upstream-anchors.sh` 通过。
