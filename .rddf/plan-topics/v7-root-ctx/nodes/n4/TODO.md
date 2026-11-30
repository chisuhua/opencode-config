# n4 TODO — 判据面设计

- [x] 读齐必读材料：n2/n3 的 RESULT、`lib/plan-topics.ts`、`scripts/plan-topic-check.ts`、topic-model 文档、两份 ADR、三份测试
- [x] 取既有判据范式：违规码闭集（真实个数）、`INFO_CODES` / `isBlocking`、两维（阶段 × 严重度）、退出码四值
- [x] 设计判据清单，覆盖 派发前置 / 一波完成 / 合并干净 / 越界写 / 失败判定 / 中断恢复 / 产物完整性
- [x] 每条判据标注「可机判 / 需人判」，且严重度列至少 2 条 info（实际 4 条：J14/J16/J17/J19）
- [x] 产出违规码候选表：码名 / 触发条件 / 严重度 / 与既有 23 码的重名与语义冲突分析
- [x] 给出退出码口径（沿用 0/1/2/3 + 3 语义扩展）与理由
- [x] 设计收敛信号：一条命令（`check --json`）回答「还有没有未完成的活」，并对齐 D11
- [x] 产出反哺清单 8 条（含 owner 不消费 / topic 锁无强制 / scope-check union 未实现），每条落到 `path:line`
- [x] 自检：≥ 8 处 `path:line`、正文 321 行、载荷 token `merge-ungated-no-gate` 同行带标注
