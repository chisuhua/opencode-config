# ADR 证据回填审稿记录：AC-9 同构子项 + V13/V17 勾选（2026-12-28，architect）

- 审查域：其他审查
- 审查者：oracle（首审 + 窄复审同一会话 `ses_d47a6c28affejLkq8enC1F1QDH`）
- 意图：verifier 对 change `dual-protocol-contract-test-mock-fixtures` 首轮 10 pass / 1 fail（proposal AC5 缺口 = architect 侧 `front-switch-readiness.md` §8 AC-9 回填、ADR V13/V17 勾选、`build-side-orchestration-adr` proposal AC-9 勾选；architect 写集内只做前两项）。
- 范围（仅两份文件 + 本记录）：`.rddf/reviews/front-switch-readiness.md` §8（增量 bullet、§8.1 G/H/I、§8.2 AC-9 行、§8.3 V13/V17 两行、§8.4 C、§8.5 移交、头部 2026-12-27 行与 :169 状态注记）与 `docs/adr/ADR-build-side-orchestration.md`（仅 V13 / V17 两条 Verification `[ ]`→`[x]`；判据文本不改）。
- 第 1 轮 oracle：`判定: REJECT`（高影响 5 项：AC-9 漏登 D9:114 六类场景 + ①② 未接线纯函数/⑤ mock 自比等未分层；:11 残留「AC-9 未做/需另立项」；AC5 结构性冲突未点明；V13/V17 缺限定；未合并/worktree 锚点与 §8.1 交叉引用缺失）。
- 第 2 轮（窄复审，仅验闭合）：`判定: APPROVE`（5 项高影响全部闭合；无新过度声称；4 处低影响排版/措辞建议已顺手修，未再复审）。
- 结论：两份文件采纳落盘；`V13` / `V17` 勾选采读法 (A)（`front` = protocol-only harness `present`，非 `prompts/front.md`/同步 legacy 面；限定写于 readiness §8.3）；`V14` / AC-9 / `build-side-orchestration-adr` proposal AC-9 保持未勾。
- 遗留（移交）：planner/用户修订 `dual-protocol-contract-test-mock-fixtures/proposal.md` AC5 的结构性冲突（不得为消 fail 勾 AC-9）；分支合并后回填主仓 sha / 重跑 verifier（刷新 cache）。
