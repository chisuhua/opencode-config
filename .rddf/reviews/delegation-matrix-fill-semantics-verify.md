# 验收报告：delegation-matrix-fill-semantics

> 验收者：verifier（主会话）｜日期：2026-12-16｜轮次：**1 / 3**
> 判据来源（按 `prompts/build.md` §verifier 产出契约 的优先级）：
> ① 用户本次未额外给验收条件 ⇒ ② `openspec/changes/archive/2026-12-21-delegation-matrix-fill-semantics/proposal.md` 的 `## 验收标准` 段（AC1–AC6，**唯一真源**）
> ③ 变更自身声明（commit `4e2968f`）④ 无 ADR Verification（本 change 不改 ADR）。
> 判定结论：**pass**（第 1 轮）

## 1. 门禁（早失败早停）

| 步骤 | 命令 | 结果 |
|---|---|---|
| 静态校验 | `openspec validate delegation-matrix-fill-semantics --strict` | **valid**（skip_specs INFO） |
| 上游语义锚点 | `bash scripts/check-upstream-anchors.sh` | **RESULT: OK（31/31）** |
| 新增守卫（定向） | `bun test tests/config-guards.test.ts -t "委派矩阵双轴守卫"` | **5 pass / 0 fail**（488 expect） |
| 守卫 + 回滚清单 | `bun test tests/config-guards.test.ts tests/rollback-manifests.test.ts` | **218 pass / 0 fail** |
| 全量单测 | `bun test tests/` | **1808 pass / 1 skip / 0 fail**（57 files，96.98s） |
| 记录纪律 | `bash tests/verify_record_discipline.sh` | **OK**（7 条判据全过） |
| 提交状态 | `git log -1 --oneline` / `git show --stat HEAD` | `4e2968f`（5 files, +245/-34）；本 change 文件已全部提交 |

⚠ **本地验收的额外门（`iteration.json` 的 `tasks_done == tasks_total`）不适用**：本仓没有 `.rddf/state/iteration.json`（内置流程，无 rdd-builder 状态机）；本 change 亦无 `tasks.md`（立项走内置流程）。按本仓先例（`model-fallback-free-tier-verify.md` §1）该门不适用，以 proposal 的 AC 表 + 落地提交 `4e2968f` 为判据。`rddf rdd-verify --dry-run` 报 `No eligible changes` ⇒ 未启用 `rdd-verifier` skill，按本地验收执行。

## 2. AC 逐条判定（每条都有工具证据）

| AC | 判定 | 证据（工具调用 → 事实） |
|---|---|---|
| AC1 权限轴 = `permission.subagent ∧ 目标 mode !== "primary" ∧ 目标 !hidden`，逐格严格相等，覆盖三形态 | ✅ | `tests/config-guards.test.ts:498` 新 describe；`:551` `derivePermission`（字符串 `allow`/非 `allow`、字典白名单 last-match-wins、`mode === "primary" \|\| hidden === true` ⇒ ❌）；`:585` 逐格 `expect(perm).toBe(derivePermission(row, target))`（10×11 = 110 格）；`:601` 判别力样例（primary / allow / 字典 / deny）；定向 5 pass。实测矩阵 `docs/MULTI-AGENT-DESIGN.md:618-619` 的 build/plan 行 `front/build/plan` 三列全 `❌/—`；配置 `opencode.jsonc.opencode-go:102/226` = `"allow"`、`:387/:697` = 字典白名单、其余 = `"deny"` |
| AC2 位置与格值都闭集 | ✅ | `tests/config-guards.test.ts:571`：表头行逐字（含 `plan-worker` 列）、分隔行正则、行标签闭集（10 行全等）、列数 = 11、格值正则 `/^(✅\|❌)\/(✅\|—)$/`、重复行标签断言（`:534-547`）；`grep -c "✅✅" docs/MULTI-AGENT-DESIGN.md` ⇒ **0**（无例外）；定向 5 pass |
| AC3 自声明含 `权限` 与 `流程`；不再含单轴旧句 | ✅ | `grep -n "本矩阵给两轴" docs/MULTI-AGENT-DESIGN.md` ⇒ `:637`（同行含 `权限` 与 `流程`）；`grep -n "只回答「允许调谁」" docs/MULTI-AGENT-DESIGN.md` ⇒ **无命中**（rc=1）；守卫 `:615` AC3 断言 pass |
| AC4 ASCII 图不再含 `不能被任何 agent 调` | ✅ | `grep -n "不能被任何 agent 调" docs/MULTI-AGENT-DESIGN.md` ⇒ **无命中**（rc=1）；守卫 `:623` AC4 断言（切含 `general (subagent` 的代码块，不含旧句）pass |
| AC5 `librarian → explore` 权限轴 == 配置推导 | ✅ | `docs/MULTI-AGENT-DESIGN.md:621` librarian 行 `explore` 列 = `✅/✅`；`tests/config-guards.test.ts:601` 判别力断言 `derivePermission("librarian","explore") === "✅"`；AC1 逐格严格相等覆盖该格 |
| AC6 `bun test tests/` 全绿 | ✅ | `bun test tests/` ⇒ **1808 pass / 1 skip / 0 fail**（57 files）；1 skip 为既有 skip，本 change 新增 5 个用例全 pass |

## 3. 边界与错误路径

- 解析边界：分隔行缺失 / 行标签重复 / 列数不对 / 格值越界（如 `✅✅`）均有断言（`tests/config-guards.test.ts:534-582`）。
- 权限推导边界：primary 目标（宿主直拒）、hidden 目标、`ask` 等非 `allow` 取值按 ❌、字典白名单 last-match-wins；字典通配符的简化重实现已登记在注释（当前配置无通配键 ⇒ fail-closed）。
- 无资源释放面（纯文档 + 测试断言）。

## 4. 遗留清扫复核（build 的自查项，verifier 确认）

- `grep` `TODO|FIXME|XXX|debugger|console.log(|.skip(|.only(|test.todo` 在 4 个改动文件中 ⇒ 命中 3 处均为**既有文本**（`docs/MULTI-AGENT-DESIGN.md:59/245` 的 `TODO.md`、`:108` 的示例 `console.log`），非本 change 引入的调试残留。
- 新 describe 的 5 个用例无 `skip` / `only`；本 change 未新增注释掉的代码、临时 fallback 或未替换的 mock。
- 工作树残留（**非本 change**，前序会话遗留）：`.rddf/improvements/{adr-front-knowledge-librarian-whitelist-annotation,delegate-base-resolved-return,delegate-committed-change-evidence,front-agent-redesign}.md` 的修改 + untracked `.rddf/reviews/improvement-pool-review-2026-12-16.md` ⇒ 未纳入 `4e2968f`，另行登记。
- 审查记录已落 `.rddf/reviews/delegation-matrix-fill-semantics-review.md`（oracle 首轮 BLOCK → 复审 PASS-WITH-NOTES → critic APPROVE_WITH_CONDITIONS，逐条处置齐全）。

## 5. 失败项与路由

无失败项 ⇒ `verdict = pass`，可进入归档（archive 由 builder/用户执行）。

## 6. 说明 / 未做

1. `proposal.md` 的 AC 复选框（`- [ ]`）未勾选：verifier 写集 = `.rddf/reviews` + `.rddf/state/verifier`，不含 `openspec/changes/**` ⇒ 本报告即判定凭据，勾选留给 builder / 归档路径。
2. 未做变异检查（critic 建议的 4 条判别力演练，属增强项）；守卫的逐格 110 格比对 + 判别力样例已实跑，不阻断。
3. 轮次：**1 / 3**（`RDDF_VERIFIER_MAX_LOOPS=3`）；无返工需求。
