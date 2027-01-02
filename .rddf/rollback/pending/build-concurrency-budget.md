# 债指针 — `build-concurrency-budget`（unmanifested）

**机制**：构建作业预算 + `build-gate` 工具层限流（`docs/adr/ADR-build-concurrency-budget.md`，Accepted 2026-12-19）。
**定性依据**：机制**已在跑**（5 个新增文件在场）⇒ 不属 `declared`；但回滚清单未写、未演练 ⇒ 不转 `proving` / `active`。

**本债要还什么（清单的覆盖面，按 ADR D10 的落点逐条逆推）**

- `delete` × 5：`lib/build-budget.ts`、`scripts/build-budget.sh`（100755）、`plugins/build-gate.ts`、`tests/build-budget.test.ts`、`tests/build-gate-plugin.test.ts`。
- `edits` × 3：① `prompts/build.md` 的 `### 构建并发纪律（\`ADR-build-concurrency-budget\`）` 整节（含 `<!-- build-budget:projection … -->` 机读块，**必须与节标题一并还原**，否则守卫面对残留副本 = 半还原态）；② `prompts/build.md` §verifier 产出契约里「工具层拒判是第五类」那条 bullet；③ `tests/config-guards.test.ts` 的 `describe("构建并发预算：投影派生 + 真源在场（ADR-build-concurrency-budget）"` 整块 + 顶部的 `renderBuildBudgetProjectionBlock` import 行。


> **2027-01-02 同步（heavy-offload-gate P1）**：`prompts/build.md` 的该节与第五类 bullet 已被 heavy-offload-gate 同批扩展（加 eci-run 外派入口/先撞 build-gate 的出路/沙箱并发说明；第五类 bullet 加 `heavy-gate:` + eci-run 124/125/126 基建退出码单列）。未来写清单时，上述两处 `edits` 的 `find` 锚点须以**当时文件真实文本**为准（不得照抄本 note 的旧字面）；回滚 build-concurrency-budget 时需决定是否保留 heavy-offload-gate 的扩展行。
- **可保留项（须写进清单的 `keep`/说明）**：`lib/commit-gate.ts` 的 `splitCommandSegments` 提取 + `COMPOUND_TOKENS` / `INTERPRETER_WRAPPERS` / `isVarAssignment` 导出 —— 零行为变更（257 条 commit-gate 用例回归全绿），回滚机制时**不必**撤销；撤销反而会连带 commit-gate 自身的结构改动。
- **无需清理运行时状态**：机制零写盘（ADR D3），无 slot 目录、无锁文件、无 `.gitignore` 改动。

**清单写好后的流转**：写清单 → `state: proving` + `manifest_ref` → 隔离副本 drill → PASS 后回填 `last_drill` → `active`（判据 = `ADR-rollback-manifest-enforcement` D5；M1 第二子句要求 `active`/`proving` 的 `manifest_ref` 集合 == `ROLLBACK_DIR` 下的清单集合，**同批**满足，不得先转状态后补清单）。

**治理面索引的示例滞后（本批不动，待 architect 定性）**：`prompts/build.md` §治理面作用域表 与 `docs/MULTI-AGENT-DESIGN.md:332` 的「`plugins/**`（门控挂载：`role-gate.ts` / `commit-gate.ts` / `model-fallback.ts`）」未加 `build-gate.ts`。
⚠ **分类不受影响**：治理面判定按**整文件 / glob** 命中（`plugins/**`、`lib/**`），枚举只是示例 ⇒ 新增门控自动落在受审面内。不加的两条候选修法：① 把该行的 `find` 锚换成**不整块锚定**的短锚再补示例；② 宣布枚举为「非穷尽示例」并加 `…` —— 二者都动清单/文档面，属决策，交 architect。
**顺带债**：V8 / V12 / V13 的实跑证据仍缺 —— 需**新会话**取 `build-gate` 的真实拒判原文与 `/api/plugin` 的 `active` 状态（插件热加载时机所限，见 ADR D10⚠）。

**V14 的取证残余（2026-12-19 已闭合）**：ADR V14 的字面判据是 `git ls-files -s scripts/build-budget.sh` = `100755`。机器守卫已落地：`tests/helpers/real-repo-git.ts::indexModeInRepo`（单次 `git ls-files -s`，per-call 12s 超时 + `rethrowIfCallTimeout`）+ `tests/real-repo-git-budget.test.ts::REAL_REPO_GUARDS` 登记一条（budget=1）+ `tests/config-guards.test.ts` 的 V14 用例改为按字面判索引 mode。元守卫同步：AC2/AC3b 的 helper 计数 3 → 4、AC5/AC6 的 helper 名正则补 `indexModeInRepo`。原阻塞（`edits[124]` 整块锚定 `REAL_REPO_GUARDS`）已由 2026-12-19 的锚点收窄解除（G3 组清单，机制仍 active）。
