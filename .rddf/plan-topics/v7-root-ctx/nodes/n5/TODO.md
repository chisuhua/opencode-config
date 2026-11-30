# TODO — n5 与 delegate 全局单槽的关系

- [x] 读 BRIEF / TOPIC / graph.json，确认 deps（n1、n2）是否已有 RESULT.md（两者均已产出，已全文读完）
- [x] 读 n1（现状测绘）、n2（写隔离选型），提取可消费的约束（单槽按 workRoot、每 wave 一树）
- [x] 读 `ADR-plan-delegate-engineering-session` 的 D1 / D2 / D4 / D5 / D6 / D7 / 已排除替代方案 / 回滚订正 / 残留 #4 #5
- [x] 读 `ADR-plan-multi-session-collaboration` 的 D1 / D3 / D4 / D8 / 残留 #10（假阳性 15+）
- [x] 读 `lib/delegate-async.ts`：`planSlot` / `claimSlot` / 配额 / 停机守卫 / 归属门控 / `plan_ref` 必填条件 / resume 硬拒
- [x] 读 `lib/delegate-core.ts`：`slotOccupants` / `PLAN_REF_ROOTS` / `validatePlanRef` / `ownerAgentOf` / `classPermissions` / 差集与 `out_of_scope_files`
- [x] 核对 `opencode.jsonc` 与 `prompts/build.md` 的当前能力面（build 无 delegate 键、capability 块 `delegate: no`；plan 五项仍 allow）
- [x] 写冲突点清单 6 条（槽位竞争 / 归属门控 / 停机证据 / scope 差集 / plan_ref 门 / 配额）
- [x] 三种处置（并存 / 替代 / 分槽）各写改动面 + 新增不变式 + 失败面 + 代价 + ADR 冲突程度
- [x] 给出单一推荐（替代）+ 明确否决项（并存 / 分槽 / subagent 拉可写执行体），否决理由均带出处
- [x] 写「替代」的前置条件 P1–P7（含 `plan_ref` 从哪来、`build` 是否产出计划）
- [x] 写对既有 ADR 的影响面（D1/D2/D4/D5/D6/D7 + ADR-multi D3/D4/D8），逐条标「增补 / 取代 / 不动 / 相容」
- [x] 写严重度标注（带稳定 token）+ 待父裁决 + 未核实项，末行 `## STATUS: COMPLETE`
