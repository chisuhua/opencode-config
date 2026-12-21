# 改进池 pending 提案审查（2026-12-16）

- 对象：`rddf status` 报出的 8 条 pending improvement（`.rddf/improvements/*.md`）
- 审查方式：逐条对照**当前仓状态**（配置 / prompts / docs / tests / git 历史）核对有效期，不重复实施
- 本轮直接修订：`delegate-base-resolved-return`（关闭）、`delegate-committed-change-evidence`（状态行失准）、
  `adr-front-knowledge-librarian-whitelist-annotation`（审查路径更正）、`delegation-matrix-fill-semantics`（依赖已满足 + 行号漂移注记）、
  `front-agent-redesign`（状态行补齐验收构成）

## 结论总表

| # | improvement | PRI / 状态（审查后） | 实况核对 | 结论 | 下一步建议 |
|---|---|---|---|---|---|
| 1 | `adr-front-knowledge-librarian-whitelist-annotation` | P3 / 未立项 | `docs/adr/ADR-front-knowledge-capability.md` D2 `:69` 仍写 `librarian.subagent: deny`、D3 `:139` 仍写「去掉 `subagent: allow`」；真值已是 `{ "*": "deny", "explore": "allow" }`（`opencode.jsonc` + AC4b）。仍有效 | 有效，未办 | **切 architect** 做 ADR 措辞修订。⚠ 已更正：含「新增元数据表行 + 两处措辞」⇒ 不满足「只 oracle」豁免 ⇒ 须 **oracle → critic**（原稿写「只 oracle」有误，已改） |
| 2 | `cross-repo-check-trigger-in-agent-checklist` | P2 / 未立项 | `scripts/cross-repo-check.sh` 与 `.rddf/config/workspace.json` 均在；`prompts/build.md` 自查清单（`:841`）仍无该条 ⇒ 漏跑口子仍在。有效 | 有效，未办 | **切 architect**（治理面 `prompts/**` + `tests/config-guards.test.ts`）⇒ oracle → critic 后立一项小改动 |
| 3 | `delegation-matrix-fill-semantics` | P2 / 未立项 | 依赖 `librarian-delegate-contradiction` 已归档（2026-11-23）；矩阵仍是单轴自声明（`docs/MULTI-AGENT-DESIGN.md:634`「只回答「允许调谁」」）、ASCII 图 `:604` 仍写「不能被任何 agent 调」。有效且已解除阻塞 | 有效、已解锁 | **planner 立项** → 治理面 MAD 改动（oracle → critic）。已补注：依赖已满足 + 行号已漂移（`:660→:634` / `:630→:604` / 矩阵头 `:616`） |
| 4 | `delegate-base-resolved-return` | P2 / ~~待审查~~ → **已实施** | 用户 2026-11-16 拍板选丙（派发方持有 sha，零契约变更），已落地 `b27eda9`（`prompts/plan.md:103`、`prompts/front.md:93`、两工具 `base` description）。§A–§E 是未采用的甲案 | **已关闭**（本轮直接修订） | 无。`rddf status` pending 8 → 7。⚠ 余留「无代码强制」是丙案已认代价，不另立项 |
| 5 | `delegate-committed-change-evidence` | P1 / 已闭合（partial） | AC1 已验（2026-12-11 真实链路 9/9）；AC12 / AC13（`tests/delegate-commit-gate-ledger.test.ts`）、AC20（`tests/delegate-commit-attribution.test.ts`）已验（2026-12-13）且定向 3 个测试文件 39 pass / 0 fail；AC17/18/19/21 未见落地；AC4/AC7②③ 仍部分 | 有效，状态行失准 | 已更正状态行开放集（AC4 / AC7②③ / AC17–19 / AC21）。**剩余项分两批**：① 测试补齐 AC4 / AC7②③（builder，小批）；② AC17 / AC18 / AC19 / AC21 消费面 + ADR 修订（治理面 ⇒ oracle → critic，architect）。⚠ 不得重跑 P0 / 不得新建 openspec change 重做已落地机制 |
| 6 | `critic-contract-reeval-trigger` | P2 / 未立项 | `scripts/audit-subagent-prompts.ts` 在、`scripts/audit-contract-buckets.ts` 不存在、`subagent-contract.json` 仍 `mode: warn` ⇒ 空窗仍在。已含 metis 1 轮（25 条全采纳）。有效 | 有效，未办 | **planner 立项**（大项：judgment-chain 修订 + `scripts/audit-contract-buckets.ts` + tests + 新判据文档）。优先级 P2，可排在前述小项之后 |
| 7 | `front-agent-redesign` | P1 / 部分闭合 | 验收报告：13 PASS / 3 PARTIAL（AC10/12/13）/ 1 判据需改（AC9）/ 3 未实测（AC14/15/17）+ 已知缺口 5（pair 过期清理未实现）等；状态行原写「已闭合 3 条」失准 | 有效，部分闭合 | 已补准状态行。**先核判据是否已被后续 ADR 演进取代**（front 知识能力 / 交付证据 / 多后端），再决定「补测（AC14/15/17 + 并发 AC12）」还是「按现态改判据（AC9/AC10/AC13）」；缺口 5（pair 过期清理）单列小项。不要直接按 11-06 原判据补测 |
| 8 | `role-matrix-allow-deny-guard-design` | P3 / 规划输入 | 设计草案（未立项）：两个设计决策未定（「禁止」列怎么机读 / 哪些能机械表达）；引用的 `role-class-write-set:verifier` 块仍在 | 有效，待用户裁决 | **需用户裁决**：是否立项 + 「禁止」表达形态（新增 `deny:` 段？）。P3，不阻塞；无需本轮动作 |

## 核对命令（可复跑）

```bash
rddf status
grep -n "librarian.*subagent\|去掉 .subagent" docs/adr/ADR-front-knowledge-capability.md
grep -n "只回答\|不能被任何 agent 调" docs/MULTI-AGENT-DESIGN.md
grep -n "基线身份由派发方持有" prompts/plan.md prompts/front.md
grep -n "cross-repo-check.sh" prompts/build.md
ls scripts/audit-contract-buckets.ts
bun test tests/delegate-commit-attribution.test.ts tests/delegate-commit-gate-ledger.test.ts tests/commit-observer-plugin.test.ts
```

## 流程提示

- 本轮会话解析出的角色为 `general`（未登记 session 分区 ⇒ `resolveRole` 兜底 `default`，无 warning；门控按 general 执行），
  因此上述直接修订由 general 执行；其中「未立项 → 实施」仍需按对应角色（architect / planner）与审查链推进。
- 未触碰任何已经签批的 ADR 决策内容、也未改动 `prompts/**` 等治理面文件（本轮只在 `.rddf/improvements/` 与 `.rddf/reviews/` 落盘）。
