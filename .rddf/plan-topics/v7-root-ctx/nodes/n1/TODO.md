# TODO — n1：现有派发通道盘点

- [x] 读 `opencode.jsonc`：顶层五个 delegate action + build/plan/front/plan-worker/title 的 agent 级 `delegate` / `subagent` / `edit`
- [x] 读 `docs/adr/ADR-plan-delegate-engineering-session.md`：D1 / D2 / D4 / D7、前置事实②④⑤、「用 subagent 拉可写 agent」的裁决
- [x] 读 `docs/adr/ADR-plan-multi-session-collaboration.md`：D1 / D3 / D4 / D7 / 已知不可机判清单 / 残留 #1 #15
- [x] 读 `lib/delegate-core.ts`：`ALLOWED_AGENTS` / `PLAN_REF_ROOTS` / `validatePlanRef` / `CONSTANT_DENY` / `scopeEditRules`
- [x] 读 `lib/delegate-async.ts`：`claimSlot` 单槽 + 租约 + `dispatch` 立即返回
- [x] 读 `plugins/subagent-contract.ts`：L1 门挂在 `tool.hook("execute.before")`，默认 `warn`
- [x] 读 `scripts/agent-guard-rules.ts`：`GUARDED_AGENTS` 覆盖 front + 五个只读 + plan-worker
- [x] 读 `docs/MULTI-AGENT-DESIGN.md` §3.1 委派矩阵 / §4.3 权限对比、`prompts/build.md` 角色矩阵与 `capability:build` 块
- [x] 盘点 worktree/branch 那一条：确认它是「目录隔离前置」而非派发通道（`prompts/front.md:78`、`ADR-front-multi-backend.md:368`）
- [x] 写通道清单表（8 条通道 × 7 字段）
- [x] 写可派矩阵（含「权限可达 ≠ 流程有消费者」）
- [x] 写 `build` 缺口判定（7 条证据，每条标 事实/推断 + 刻意/缺口 + `path:line`）
- [x] 写结论段（可判定布尔）+ 薄弱点 + 待父裁决
- [x] 落 `RESULT.md`
