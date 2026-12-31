---
状态: 待审查
优先级: P2
---

# improvement: subagent-shell-prompt-permission-alignment — 只读 subagent 的 shell 提示语与权限真源不一致（136 次拒绝 / 2 天）

> 5 段草稿。**起草：2026-12-28 会话教训候选复核（general 会话）；待 planner / metis 审查。**
> 来源：`.rddf/reviews/session-lesson-mining-2026-12-28-improvement-candidates.md` §2.1（`lesson-mining-daily` 首次产出）。
> 改动面：`prompts/oracle.md` / `prompts/critic.md` / `prompts/metis.md` / `prompts/explore.md` = **治理面** ⇒ oracle → critic；**不改** `opencode.jsonc` / `scripts/agent-guard-rules.ts` 的权限真源。

## Why

`lesson-mining-daily` 首次产出（窗口 2026-12-26..28）里，`failure_signature` 的最大一类是 **`Permission denied: shell` 136 次 / 46 会话**（metis 42 / critic 41 / oracle 40 / explore 12 / build 1）。逐条对照 `opencode.jsonc` 的只读 subagent `shell` 三段式规则，**prompt 写的规则与权限真源不一致**，且多处是 prompt 自己引导模型去撞的：

| 实测类别 | 次数 | 权限真源 | prompt 现状 |
|---|---:|---|---|
| 复合命令（含 `;` `\|` `&&` `\|\|`） | 95 | 按段判定，任一段不在白名单即拒 | 已写（仍高发） |
| 单命令 `sed` | 11 | **不在**只读白名单 | 动词表写 `…`，易被读成"其它只读命令也行" |
| 单命令含绝对路径 | 11 | `"* /*": "deny"`（含 `" /"` 即拒） | **未提**；且 `prompts/explore.md:20` 写「所有路径必须**绝对路径**」（未限定 read/grep/glob vs shell） |
| 单命令 `git … --format` | 8 | `"git * --format*": "deny"`（尾部守卫） | 只把 `git log` / `git show` 列为允许 |

⇒ 模型按 prompt 去用 `sed` / 绝对路径 / `git --format`，每次都被拒一次 ⇒ 白烧轮次（2 天 136 次）。拒绝本身是**设计**（fail-closed），不改；该改的是 prompt 与权限真源的**口径一致**。

## What Changes

1. **4 份只读 subagent prompt 的「工具使用纪律」段**（`oracle.md:33-36` / `metis.md:40-43` / `explore.md:32-35` / `critic.md:156-159`）补三条：
   - `shell` 命令**不得含绝对路径**（`"* /*": deny`：含 `" /"` 即拒）⇒ 用相对路径 + `workdir`（`read`/`grep`/`glob` 工具仍用绝对路径）；
   - `sed` / `for` / `pwd` / `python3` / `bun` / `rdd` **不在**只读白名单（动词表的 `…` 不是"其它都行"）；查看文件用 `read` / `cat` / `head` / `tail`；
   - `git log/show --format*` / `--pretty*` 被尾部守卫拒 ⇒ 用 `git log --oneline`、`git show --stat` 等。
2. **`prompts/explore.md:20`**「所有路径必须绝对路径」加上范围限定：「`read`/`grep`/`glob` 用绝对路径；`shell` 命令用相对路径」。
3. **不改**权限真源（`opencode.jsonc` / `scripts/agent-guard-rules.ts`）；不把 `sed` 加入白名单（如需另案做安全评估：`sed -i` / `sed w` 可写盘）。

## Acceptance

- [ ] 4 份只读 subagent prompt 都写出以下三条（可按字面 grep 到）：绝对路径禁令（`^` 含 `"* /*"` / 「含 `" /"` 即拒」的表述）、非白名单常见动词（`sed` / `for` / `pwd` / `python3` / `bun` / `rdd`）、`git --format` / `--pretty` 守卫
- [ ] `prompts/explore.md:20` 不再有无范围限定的「所有路径必须绝对路径」（明确：`read`/`grep`/`glob` 工具 vs `shell` 命令）
- [ ] `opencode.jsonc` / `scripts/agent-guard-rules.ts` 的权限规则**零改动**（`git diff --name-only` 不含它们）
- [ ] 改 `prompts/**` 的 patch 走 oracle → critic 各 1 轮（治理面）
- [ ] `scripts/check-upstream-anchors.sh` rc=0（若锚点引用了被改的 prompt 行）

## Capabilities

- 只读 subagent 的首轮工具调用不再命中已知必拒形态（绝对路径 / `sed` / `git --format` / 非白名单复合段）⇒ `Permission denied: shell` 次数下降。

## Impact

- 仅 4 份 prompt 的说明文字 + explore.md 一处消歧；不改任何判定语义与权限规则。
- `prompts/**` 属治理面 ⇒ oracle → critic 必审（改的是说明文字，但同文件涉及规则表述）。
- 残余：prompt 改完仍可能有违反（行为层无法机判）；可用 `lesson-mining-daily` 的后续产出看 `Permission denied: shell` 频次是否下降。
