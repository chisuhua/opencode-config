# TODO — n6：与 `rdd-builder` P2 worktree 模式的关系

- [x] 读 `BRIEF.md` + `TOPIC.md` + `nodes/n1/RESULT.md`（dep 已闭合，取 C6 通道行）
- [x] 核实 `rdd-builder` skill 可加载性（项目级 `skills/**` 与 `~/.agents/skills/**` 两条路径）
- [x] 收集 P2 在本仓的**可核实**事实（`prompts/build.md` 角色矩阵行 / 状态面 / commit 面 / 双根 / verifier 边界）
- [x] 实测 P2 三处落点是否在本仓存在（`.rddf/wt/**`、`.rddf/state/builder/**`、`.rddf/state/.planner-handoff.json`）
- [x] 核实 `delegate` 与 `rdd-builder` 是否有已登记关联（ADR + `ALLOWED_AGENTS`）
- [x] 写「可复用点」（≥2，含复用方式与代价）与「冲突点」（≥2，含依据）
- [x] 给单一整合建议（复用 / 并存 / 替代）+ 被否决项
- [x] 写「复用边界 + 职责归属（owner）」与「工件归属影响」（逐路径，含 `.rddf/rollback/**` 新面）
- [x] 落 4 个载荷 token 到 `RESULT.md`（逐字、与严重度标注同行）
- [x] 复核每条 `path:line` 为 2026-11-30 现读结果，不复制旧节点行号
- [x] 写 `RESULT.md` 并附 `## STATUS: COMPLETE`
