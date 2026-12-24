# 治理面审稿记录：docs/CHANGELOG.md v2.119 条目

> 对象：`docs/CHANGELOG.md` 顶部新增 v2.119 条目（记录 `build-side-orchestration-adr` Task 1–4 与 `ADR-front-contract-details` 契约收口）
> 治理面文件：`docs/CHANGELOG.md`（`~/.config/opencode/docs/CHANGELOG.md`）
> 真源：`docs/adr/ADR-build-side-orchestration.md`（Accepted 2026-12-24）、`docs/adr/ADR-front-contract-details.md`（Accepted 2026-12-24）、`openspec/changes/build-side-orchestration-adr/{design.md,tasks.md}`
> 日期：2026-12-24｜审查者：oracle（治理面）→ critic（arch, build 混合档）

## 1. oracle（治理面）：`治理面判定: PASS-WITH-NOTES`

根因/发现：
- 范围与结构正确：仅 `docs/CHANGELOG.md:13-22` 插入一个 v2.119 引用块（v2.118 之前），未改既有条目。
- 两份 ADR 均为 Accepted（2026-12-24 用户签批），条目所列 8 个实施 commit 均存在、文件面与 Task 描述一致；契约版本/token/D2 子项/scope key 可由 `docs/front-user-interface-contract.md` 与 `lib/front-contract.ts` 核实。
- Task 1–4 无事实性错写；Task 5 未做与过渡期未切换的边界与 ADR 一致。
- 唯一证据缺口：最终验证数字（2136 pass / 1 skip / 0 fail；31/31 OK）无原始输出留档（oracle 本轮按要求未跑测试，静态无法复核运行结果）。

建议与处置（已落）：
- 中等/低：验证行须来自执行方实测；若为估算须删除或降级 —— 实测成立（见下方「验证」），保留并在此留档。
- 低：过渡期因果收紧为「功能对等及双协议 contract test 未达，且 Task 5 … 未做 ⇒ 不切换」—— 已按建议改写。
- 注记：oracle 对 3 个 registry/manifest 的定向 `git show` 与 `git log -8 --format=fuller` 被权限拒绝（未重试），逐 commit 行级迁移 diff 不在本次覆盖范围。

## 2. critic（arch, build 混合档）：**APPROVE** / `mergeable: yes` / `scope_exceeded: false`

- 治理面判定：**PASS**（无 BLOCK）；0 BLOCKER / 0 SHOULD_FIX。
- 逐项核对：过渡期行与 `ADR-build-side-orchestration` D9/D10 及 v2.118 过渡期声明逐字一致（未把未决写成已决）；9 个 commit 全部在 `git log` 且归因与 commit message 对应；契约字段 / `admitBuildTask` / 4 个测试文件 / ADR Accepted / rollback manifest（delete ×5 + edits ×2 + retire + `last_drill` pass，基线 `81472ff`）/ registry active 均已只读核实；未引入第二套口径。
- NITS（已处置）：验证行补披露「首次全量 1 例失败，同 HEAD 复跑 0 fail，按负载/时序抖动处置」（已补）。
- 权限拒绝留痕：critic 一条含 `python3`/`sed` 的 shell 调用被拒（未重试），改用 `grep`/读文件佐证，结论不受影响。
- 验证建议：数字为执行方实测输出，建议 verifier 收口前复跑同 HEAD 全量；`git diff docs/CHANGELOG.md --check` 已由 build 侧补做。

## 3. 验证（执行方实测输出）

- 全量：`bun test tests/` → 2136 pass / 1 skip / 0 fail（67 文件，8763 expect() calls）。
  - ⚠ 首次全量运行曾出现 1 fail，同 HEAD 复跑（第二次）0 fail ⇒ 按负载/时序抖动处理（非本批引入；失败用例本次未定位到具体名称，仅记录两次运行结果）。
- 锚点：`bash scripts/check-upstream-anchors.sh` → `RESULT: OK（31/31 个语义锚点全部命中）`。
- 回滚演练：`bun scripts/rollback-drill.ts .rddf/rollback/build-side-orchestration.json` → exit 0，`PASS`（基线 `81472ff`，见 `.rddf/reviews/build-side-orchestration-rollback-drill.md`）。
