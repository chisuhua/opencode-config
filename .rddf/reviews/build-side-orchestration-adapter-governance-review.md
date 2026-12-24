# 治理面审稿记录：tests/config-guards.test.ts 新增文件闸门 EXPECTED.lib 登记 build-adapter.ts

> 对象：`tests/config-guards.test.ts`（EXPECTED.lib 新增 `"build-adapter.ts"` + 两行注释）
> 日期：2026-12-24
> 角色：architect（主会话，授权窗口内切角色）
> 审查者：oracle（治理面，PASS-WITH-NOTES）→ critic（治理面 / profile build，APPROVE / mergeable: yes / scope_exceeded: false / 0 BLOCKER）
> 意图：`ADR-build-side-orchestration`（Accepted 2026-12-24）Task 1 落 `lib/build-adapter.ts` 纯核；守卫「新增文件闸门」要求 `lib/` 集合 == EXPECTED 清单（双向相等），新增文件须登记。范围：仅登记（1 条目 + 注释），不放宽断言/不改守卫逻辑/不改其它清单。
> 出处：`openspec/changes/build-side-orchestration-adr/tasks.md` Task 1；`docs/adr/ADR-build-side-orchestration.md` D3/D6。

## oracle 治理面判定：PASS-WITH-NOTES

- 根因：hunk 仅纳入文件集合基线，未改断言/权限/触发逻辑；风险在**登记与实现的交付时序**——闸门 `gone` 侧检查会使「单独交付三行」得到 `gone=["build-adapter.ts"]`，失败文案可能诱导 agent 错删登记或放宽断言。
- 注记（已处置）：
  1. **同批落地**：登记条目 + `lib/build-adapter.ts` 实现 + 测试同批交付（不单独合入这三行）；不得通过删条目/豁免 `gone`/放宽相等断言消除中间红。
  2. **纯核边界**：注释里「无 I/O 无锁无持久」属范围声明（用例只查文件集合，不验语义）⇒ 实现面须另行核对 D4/D7 单写者、不并列第二套锁、不直写登记面（由 Task 1/2 实现批与守卫/测试验证）。
  3. **可追溯性**：注释可写「change Task 1」出处（可选）。
- 未发现权限冲突或第二套文件判定标准；正确分工 = architect 改治理面清单、builder 落 `lib/` 实现。

## critic（治理面 / profile build）：APPROVE

- 逐条核对：闸门语义未变（L1872-1887 双向相等断言一字未动，无第二套基准）；与 ADR D3/D6、change Task 1 一致；登记 ≠ 放宽（`gone` 侧判定保留）；无遗漏连带清单（全仓 grep 确认 `EXPECTED.lib` 是 lib 文件清单唯一真源）。
- SHOULD_FIX 无；NITS：工作树 `opencode.jsonc.opencode-go` 未提交改动不属本审对象，提交时勿纳入。
- 验证建议：单独提交本 hunk 时 `bun test tests/config-guards.test.ts` 应红（`gone=["build-adapter.ts"]`——设计行为）；与 `lib/build-adapter.ts` 同批落地后应全绿；并确认 `lib/build-adapter.ts` 无 I/O/锁/持久导入。

## 收口状态

- 审稿完成（oracle PASS-WITH-NOTES → critic APPROVE）；同批实现由 builder 落地：`lib/build-adapter.ts` + `tests/build-adapter.test.ts`（+ change `design.md` / tasks 更新）。
- 文件：本记录落 `.rddf/reviews/`；与实现同批提交（未单独提交本 hunk）。
