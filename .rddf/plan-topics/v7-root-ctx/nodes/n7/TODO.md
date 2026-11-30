# n7 TODO — 失败模式与回滚可达性

- [x] 读 n3 / n4 的 RESULT（合并语义 + 判据面），确认消费口径与不复述的边界
- [x] 读 ADR-plan-multi-session-collaboration（D10 / 残留 #12/#14~#18）、ADR-plan-delegate-engineering-session（D7 归属门控）、`.rddf/rollback/README.md` 与 `plan-topics.json`、topic 主题文档 §10
- [x] 核实现行代码落点（`scripts/plan-topic-check.ts` 的 claim / close / reap、`lib/plan-topics.ts` 的 owner / precheck / baseline），拿到可引用的 path:line
- [x] 产出失败模式表（≥6 条，覆盖 7 类必答；可检出性三档分开）
- [x] 产出三步式回滚路径（每步动作 + 落点 + 可验证判据；保留项 / 清理项分开）
- [x] 产出回滚条目草案（`edits[]` / `delete[]` / `retire[]` / `verify`），并列出必须逐字节钉死的 find 串与原因
- [x] 产出反哺清单第二部分（≥4 条，逐条 现象 | 依据 path:line | 建议动作）
- [x] 自检：正文 ≥100 行、path:line ≥8、载荷 token 与严重度标注同行
