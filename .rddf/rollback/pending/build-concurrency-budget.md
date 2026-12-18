# 债指针 — `build-concurrency-budget`（unmanifested）

**机制**：构建作业预算 + `build-gate` 工具层限流（`docs/adr/ADR-build-concurrency-budget.md`，Accepted 2026-12-19）。
**定性依据**：机制**已在跑**（5 个新增文件在场）⇒ 不属 `declared`；但回滚清单未写、未演练 ⇒ 不转 `proving` / `active`。

**本债要还什么（清单的覆盖面，按 ADR D10 的落点逐条逆推）**

- `delete` × 5：`lib/build-budget.ts`、`scripts/build-budget.sh`（100755）、`plugins/build-gate.ts`、`tests/build-budget.test.ts`、`tests/build-gate-plugin.test.ts`。
- `edits` × 3：① `prompts/build.md` 的 `### 构建并发纪律（\`ADR-build-concurrency-budget\`）` 整节（含 `<!-- build-budget:projection … -->` 机读块，**必须与节标题一并还原**，否则守卫面对残留副本 = 半还原态）；② `prompts/build.md` §verifier 产出契约里「工具层拒判是第五类」那条 bullet；③ `tests/config-guards.test.ts` 的 `describe("构建并发预算：投影派生 + 真源在场（ADR-build-concurrency-budget）"` 整块 + 顶部的 `renderBuildBudgetProjectionBlock` import 行。
- **可保留项（须写进清单的 `keep`/说明）**：`lib/commit-gate.ts` 的 `splitCommandSegments` 提取 + `COMPOUND_TOKENS` / `INTERPRETER_WRAPPERS` / `isVarAssignment` 导出 —— 零行为变更（257 条 commit-gate 用例回归全绿），回滚机制时**不必**撤销；撤销反而会连带 commit-gate 自身的结构改动。
- **无需清理运行时状态**：机制零写盘（ADR D3），无 slot 目录、无锁文件、无 `.gitignore` 改动。

**清单写好后的流转**：写清单 → `state: proving` + `manifest_ref` → 隔离副本 drill → PASS 后回填 `last_drill` → `active`（判据 = `ADR-rollback-manifest-enforcement` D5；M1 第二子句要求 `active`/`proving` 的 `manifest_ref` 集合 == `ROLLBACK_DIR` 下的清单集合，**同批**满足，不得先转状态后补清单）。

**治理面索引的示例滞后（本批不动，待 architect 定性）**：`prompts/build.md` §治理面作用域表 与 `docs/MULTI-AGENT-DESIGN.md:332` 的「`plugins/**`（门控挂载：`role-gate.ts` / `commit-gate.ts` / `model-fallback.ts`）」未加 `build-gate.ts`。
⚠ **分类不受影响**：治理面判定按**整文件 / glob** 命中（`plugins/**`、`lib/**`），枚举只是示例 ⇒ 新增门控自动落在受审面内。不加的两条候选修法：① 把该行的 `find` 锚换成**不整块锚定**的短锚再补示例；② 宣布枚举为「非穷尽示例」并加 `…` —— 二者都动清单/文档面，属决策，交 architect。
**顺带债**：V8 / V12 / V13 的实跑证据仍缺 —— 需**新会话**取 `build-gate` 的真实拒判原文与 `/api/plugin` 的 `active` 状态（插件热加载时机所限，见 ADR D10⚠）。

**V14 的取证残余（本批已知，不静默）**：ADR V14 的字面判据是 `git ls-files -s scripts/build-budget.sh` = `100755`。要把它做成机器守卫，需在 `tests/real-repo-git-budget.test.ts::REAL_REPO_GUARDS` 登记一条真实仓调用 —— 而该数组**整块被 `.rddf/rollback/role-class-write-set.json` 的 `edits[124].find` 逐字锚定** ⇒ 任何追加都会让那份回滚清单 `find_count = 0`（按 `ADR-rollback-manifest-enforcement` D5 还须撤 `last_drill` + 重跑隔离副本演练）。本批**不改回滚面**，改为断言文件系统可执行位（索引模式在 `git add` 时由它派生；本批已人工核验 `100755`）。⇒ 待办（交 architect 定性）：要么给 `REAL_REPO_GUARDS` 换一份不整块锚定的 `find`（该清单属**已退役**机制 G3，锚的却是**活数组**），要么把 V14 的判据正式改成「文件系统可执行位 + 提交时人工核对」。
