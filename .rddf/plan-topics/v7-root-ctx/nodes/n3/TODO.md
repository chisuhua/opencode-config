# TODO — n3 合并与冲突语义

- [x] 读 `BRIEF.md` / `TOPIC.md` / `graph.json`；确认 deps `n2` 已产出 `RESULT.md`（已产出 ⇒ 消费 C-A，不写两支并列结论，只在文中标注另一分支的退化形态）
- [x] 取证①：`lib/delegate-core.ts` 的 scope 差集链（`canonicalRoot` / `statusBefore` / `statusAfter` / `outOfScopeFiles`）与 `PLAN_REF_ROOTS`
- [x] 取证②：commit 门禁的判定面（`lib/commit-gate.ts`、`plugins/commit-gate.ts`）与 plan / build 的 shell 白名单，确认 `git merge` 是否被覆盖
- [x] 取证③：`ADR-plan-multi-session-collaboration` D9 原子写 / D10 短锁 + 硬超时 / D11 收敛；`ADR-plan-delegate-engineering-session` D4/D5/D6
- [x] 取证④：`.rddf/rollback/README.md` + `registry.json` + `ADR-rollback-manifest-enforcement` M1/M2 的回滚口径
- [x] 设计合并模型：谁合 / 何时合 / 合到哪 / 合几次 / 幂等键（每项给明确选择 + 理由）
- [x] 设计冲突分类表（≥4 类，`基线漂移` 独立成类），每类写：形态 / 判定（可机判 or 需人判）/ 处置 / 留痕
- [x] 列「已知不可机判」清单（对齐本仓 ADR 体例：项 / 为何不可判 / 现行兜底）
- [x] 写与既有事务范式的关系：合并是不是多写点、锁粒度、超时策略
- [x] 写「合并产物必须入 git」的理由与反例，并落到回滚可达性（`--no-ff` / 保留分支 / `revert -m 1`）
- [x] 自检：正文 ≥100 行、≥8 处 `path:line`、载荷 token `merge-commit-bypass` 与「（最重）」同行
