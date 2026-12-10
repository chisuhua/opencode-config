# commit-gate 跳过循环去重（S3）— 审稿记录

- **批次**：2026-12-10（接 `session-history-defects-fix-review.md:58` 登记的 S3）；实施角色 = builder。
- **范围**：**仅** `lib/commit-gate.ts`。行为等价重构，不改判定语义、不改导出面、不改 push-gate / 测试 / ADR。
- **问题**：`parseGitSubcommandIndex` 与 `hasNonOptionTokenAfter` 各写一份完全相同的「跳过 git 全局选项及其分离值」循环 ⇒ 未来改一处漏一处 ⇒「解析子命令」与「有没有子命令」口径可能分裂（`git --version` 与 `git "commit"` 的分流会受影响）。

## 一、改动

- 新增 `skipGitOptions(tokens, start): number`（不导出）：跳过 `-` 前缀选项与 `GIT_VALUE_OPTIONS` 的分离值，返回首个非选项 token 的下标。
- `parseGitSubcommandIndex` 改用 `skipGitOptions`；其余逻辑（quoted 子命令默认拒绝、`allowQuotedSub`）不变。
- `hasNonOptionTokenAfter` 改为 `skipGitOptions(tokens, start) < tokens.length`。
- 注释补「返回值可 ≥ `tokens.length`（末尾带值选项越过末尾）⇒ 只能判 `<`，不得判 `===`」。

## 二、验证证据

| 项 | 结果 |
|---|---|
| `bun test tests/commit-gate.test.ts tests/push-gate.test.ts` | **257 pass / 0 fail** |
| `bun test tests/` | **1644 pass / 1 skip / 0 fail** |

## 三、oracle（治理面）：PASS-WITH-NOTES

逐场景静态等价核验通过（空 tokens / `start` 越界 / 首个非选项 / quoted 非选项 / `--` / `--opt=value` / 带值选项在末尾越过 length / 其它 token 形态），未发现新增错误行为场景。

- **N1**：注释「全是选项 ⇒ `tokens.length`」不准（末尾分离带值可越过）⇒ ✅ 已改为「≥ `tokens.length`，不得判 `===`」。
- 已排除的替代方案（记录）：用 `parseGitSubcommandIndex(...) !== null` 实现 `hasNonOptionTokenAfter` —— **不安全**（quoted 子命令 parse 返回 null 但非选项 token 存在 ⇒ 会把 `git "commit"` 从 fail-closed 拒绝变成放行，破坏 D9⑯）。
- 与 ADR 一致性：D5④ / D5⑥ / D9⑯ 口径未变。

## 四、critic（治理面第二审）：APPROVE

`mergeable: yes` / **无 BLOCKER / 无 SHOULD_FIX** / `scope_exceeded: true`（其 NITS 指向**范围外**的同形残留 ⇒ 按评审规则记 backlog，不进返工队列）。

- 逐场景证明 `hasNonOptionTokenAfter` 新旧严格等价（`return true` 只发生在循环内 break 于非选项 ⇒ 下标恒 `< length`；`return false` 只发生在 `i >= length` ⇒ 新式恒假）。
- `git "commit"` 仍走 `unparsable` 拒绝（`hasNonOptionTokenAfter` 为 true ⇒ 不落 `no-subcommand`），D9⑯ 未变。
- D5④ / D5⑥ / D9⑯ 逐句对齐；`skipGitOptions` 未导出、原入口签名不变 ⇒ API 面未扩大。

**NITS（登记，本批不做）**：

1. `lib/commit-gate.ts` 另有两份逐字相同的「包装命令选项跳过」循环（`WRAPPER_VALUE_OPTIONS` 口径，含 `--` 终止、quoted 不跳）—— 与 S3 同形但**语义不同，不可**与 `skipGitOptions` 合并 ⇒ 既有残留，另批处理。
2. `skipGitOptions` 的「≥ `tokens.length`」哨兵是 `hasNonOptionTokenAfter` 的承重前提；helper 不导出 ⇒ 目前只由 `tests/commit-gate.test.ts` 的 `git --exec-path`（唯一越界形态）与 `git -c foo=bar --version` 间接承重。再动该 helper 时那组用例是红线（已在 helper 注释写明「不得判 `===`」）。

**critic 未实跑**：以上为静态核验；`bun test tests/commit-gate.test.ts tests/push-gate.test.ts` 257 pass 与全量 1644 pass 由 build 侧实跑。
