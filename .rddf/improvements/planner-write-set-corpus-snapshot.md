---
状态: 待审查
优先级: P1
---

# improvement: planner-write-set-corpus-snapshot — planner 写集与 improvement 语料账本的耦合

> 5 段草稿。**起草：architect（受 rdd-workflow handoff `governance_tasks` 移交）；待 planner / metis 审查。**
> 来源：`rdd-workflow` 仓 `.rddf/reviews/governance-handoff-planner-corpus-coupling-2026-12-21.md`
> （builder 执行期实测 3 次 commit-gate 拒提交）；magic 文件：
> `rdd-workflow tests/fixtures/proposals_corpus_snapshot.json`。
> 执行路径：治理面 / 机制面（`lib/**` + `prompts/**` + `tests/config-guards.test.ts`）⇒ **oracle → critic**。

## Why

`add-improve` / planner 的 HARD-GATE 要求 planner **产出并维护** `.rddf/improvements/*.md`；
而 rdd-workflow 的测试账本 `tests/fixtures/proposals_corpus_snapshot.json` 把每份 improvement 的
生成物指纹锁进 `tests/**` —— **该路径不在 planner 写集内**（建 `lib/role-policy.ts::ROLE_WRITE_POLICY.planner.allow`
只含 `.rddf/improvements` 等，不含 `tests/**`）。结果：**planner 无法独立完成一次 tracked improvement
修订提交**。

实测（rdd-workflow builder 三次 commit-gate 输出，非推断）：

| # | 触发动作 | 守卫报错 | 需要的补救 | 谁能做 |
|---|---|---|---|---|
| 1 | 新建 4 份 improvement 后提交 | `快照缺 add-test-coverage-baseline-gate ⇒ 同 PR 必须刷新快照` | `tests/fixtures/refresh_proposals_corpus_snapshot.py` | builder / general（planner 被写集拒） |
| 2 | P2.5 落债务回执 | 同上（语料 385→386，两次拒提交） | 同上 | builder |
| 3 | 回填决策到 2 份 tracked improvement | `test_generated_output_matches_golden_snapshot` 指纹不一致 | 同上 | builder |

⇒ 治理面缺陷：** planner 的产出动作与被刷新的测试账本分属两个写权主体**，每次都必须绕去 builder/general 才能提交
（或直接 `SKIP_LOCAL_GATES` — 刀刃朝自己）。

### 候选方案

| 方案 | 内容 | 结论 / 理由 |
|---|---|---|
| **(i) 单文件粒度扩权** | 把 `tests/fixtures/proposals_corpus_snapshot.json` 这一个文件加入 planner 写集 | **推荐**：单文件粒度，不放开 `tests/**`；planner 可独立完成改进提案交付；改动只 1 条 allow + 机读投影 + 守卫 |
| (ii) 放宽账本锁 | 只锁语料计数 + 形态枚举分布，不锁逐份内容指纹 | 判别力下降（写歪但计数不变漏检）；且改的是 rdd-workflow 守卫语义（跨仓决策） |
| (iii) 把账本移出 `tests/` | 移到 agent 层可写目录 | `_lib/core/rddf_layout.py` 已把 `.rddf/config` 归类 external-tool；语义不符；且改测试账本本身是判据变更 |
| (iv) 只文档化耦合 | planner 行写明「需刷快照且写权不在 planner」 | 隐成本显性化但仍是每次切 builder；仅作 (i) 被否时的兜底 |

## What Changes

采用 **(i) 单文件粒度扩权 + 显式耦合说明**：

1. **`lib/role-policy.ts`**：`ROLE_WRITE_POLICY.planner.allow` 增加**单文件**
   `tests/fixtures/proposals_corpus_snapshot.json`（**不得**写成 `tests/**`）；同步 `why` 文案。
2. **`prompts/build.md`**：
   - 刷新 `<!-- role-write-set:planner ... -->` 机读投影块（由 `ROLE_WRITE_POLICY` 渲染，逐字副本）；
   - 在角色矩阵 `planner` 行（约 `:462`，按字面检索）**显式写明耦合**：
     改进项修订提交需同步刷新 `tests/fixtures/proposals_corpus_snapshot.json`，
     该写权 = planner 写集中的**单文件**（不是 `tests/**`），避免再靠切 builder 绕过。
3. **`tests/config-guards.test.ts`**：
   - 断言 `ROLE_WRITE_POLICY.planner.allow` 含该单文件 **且不**含 `tests/**`（负向）；
   - 断言 `prompts/build.md` 的 planner 投影块与渲染结果逐字相等（沿用既有写集机读块守卫形态）；
   - 断言 planner 对 `tests/fixtures/proposals_corpus_snapshot.json` 的 `decideWrite` 为 allow，
     对 `tests/unit/x.py` 与 `tests/fixtures/other.json` 为 deny。
4. **rdd-workflow 侧不改**（快照守卫/刷新脚本原样保留）。

## Acceptance

- [ ] `lib/role-policy.ts` 的 `planner.allow` 含字面 `tests/fixtures/proposals_corpus_snapshot.json`，且**不含** `tests/**`
- [ ] `prompts/build.md` 的 `role-write-set:planner` 投影块与 `ROLE_WRITE_POLICY` 渲染结果**逐字相等**（守卫断言）
- [ ] `prompts/build.md` 的角色矩阵 `planner` 行含显式耦合句（按字面检索，含
      `proposals_corpus_snapshot.json` 与「单文件」/「不是 tests/**」语义）
- [ ] 守卫负向：planner 写 `tests/unit/x.py` / `tests/fixtures/other.json` 被拒；写该单文件被放行
- [ ] `tests/config-guards.test.ts` 新增断言全绿；`bun test tests/config-guards.test.ts` 全绿
- [ ] rdd-workflow 的 `proposals_corpus_snapshot` 守卫与刷新脚本未放宽（跨仓 diff 为空）
- [ ] 若评审否决 (i) 而取 (iv)：仍必须落地上述 planner 行耦合说明（不阻塞本条的文档义务）

## Capabilities

- **MUST**：planner 写权扩为**单文件粒度**，不得扩大到 `tests/**`。
- **MUST**：写集真源（`ROLE_WRITE_POLICY`）与 `prompts/build.md` 机读投影保持逐字一致（守卫）。
- **MUST NOT**：不得放宽 rdd-workflow 的语料指纹守卫来「修」耦合。

## Impact

- 触及：`lib/role-policy.ts`、`prompts/build.md`（机读块 + planner 行）、`tests/config-guards.test.ts`。
- **审查**：治理面 + 机制面（`lib/**` 无豁免）⇒ **oracle → critic** 必审。
- **风险**：该 allow 是全局路径（对所有项目生效）——但只有一个精确文件名，且文件语义天然是语料账本；
  仍保「不得写 `tests/**`」负向守卫防漂移。
- **回滚**：`git revert` 单 patch（1 条 allow + 投影 + 守卫）。
