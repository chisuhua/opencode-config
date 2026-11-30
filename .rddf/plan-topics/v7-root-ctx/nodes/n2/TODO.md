# n2 TODO — 写隔离方案选型

- [x] 读 `BRIEF.md` / `TOPIC.md` / `graph.json`，确认节点边界（只选隔离机制，不碰判据面与合并语义）
- [x] 读必读材料：`ADR-plan-delegate-engineering-session`（D4 单槽论证 + `:29` subagent 裁决）、`ADR-plan-multi-session-collaboration`（D1 单一写者 / D7 独占锁 / 残留 #1 / 残留 #10）、`lib/delegate-core.ts`（scope / 差集 / plan_ref / 权限组装）、`docs/MULTI-AGENT-DESIGN.md`（唯一门控边界）
- [x] 提取四条待对照不变式 I1–I4，并逐条定位机读落点（`path:line`）
- [x] 补读 worktree 相关既有事实（`ADR-front-multi-backend` D6.1/D6.4 + V24、`ADR-role-aware-permissions` D6 租约键、全局并发配额）
- [x] 起草候选：worktree 隔离 / 分支隔离（同树）/ 目录子树隔离 / 不并行+上下文外置（对照）/ subagent 提权可写（补位否决）
- [x] 每个候选写全五要素（机制、粒度、不变式逐条影响、代价、失效模式）
- [x] 出选项对比表（每行含结论 + 理由，不只写被选中的）
- [x] 写「推荐（单一）+ 明确否决项」，否决理由至少一条直接引用 D4 `:77`
- [x] 写「隔离机制与写集粒度的关系」段，区分**权限层强制**与**协议层约定**
- [x] 自检：`path:line` ≥ 8 处、正文 ≥ 100 行、结论第一屏、严重度标记同行带稳定 token
