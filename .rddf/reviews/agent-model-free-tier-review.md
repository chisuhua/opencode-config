# 审稿记录：三个轻量 agent 主模型换 OpenCode 免费档

- **性质**：治理面改动（`opencode.jsonc` agent 段 + `docs/MULTI-AGENT-DESIGN.md` + `docs/SUBAGENT-ORCHESTRATION.md` + `docs/CHANGELOG.md` 均在治理面清单内）⇒ 按 `prompts/build.md` §审查配对 走 **oracle → critic**。
- **起因**：librarian / context-builder / title 的主模型 `commandcode/recursive/flint-v1.1:free` / `commandcode/reflection/beam-contributor:free` 已不在 `opencode models`（死 id）⇒ 三 agent 触发 `Model unavailable`（死链整链中止、不受降级保护）。
- **审查者可用性**：常驻服务持有旧降级链（含已修的死 id `opencode/glm-5.3-flash`、已不存在的 `opencode/minimax-m4`）⇒ `subagent` 工具派生的 oracle/critic 间歇失败；改用 `opencode run --standalone --agent <oracle|critic>`（读当前配置、不连常驻服务）实跑通过。

## 改动（working tree，相对 HEAD）

- `opencode.jsonc.opencode-go`：librarian → `opencode/hy4-flash-free`；context-builder → `opencode/hy4-flash-free`；title → `opencode/deepseek-v4.1-flash-free`；title `description` 旧模型名同步。
- `docs/MULTI-AGENT-DESIGN.md`：§2.1 表 3 行（Model+Context）+ §2.3 卡片正文（context-builder / title）同步。
- `docs/SUBAGENT-ORCHESTRATION.md`：模型表 3 行 + 「模型选型原则」段同步。
- `docs/CHANGELOG.md`：新增 v2.101。
- explore 保持 `commandcode/stealth/glyph-cluster:free`（有效，未动）；`model-fallback.json` 未改（链头按 agent 主模型动态生成 + 候选去重）。

## 功能探针（可行性，非纸面）

| agent | 模型 | 结果 |
|---|---|---|
| librarian | `opencode/deepseek-v4.1-flash-free` | 正确调用 `read`+`glob`，输出 5 段式 ✓ |
| librarian | `opencode/hy4-flash-free` | 正确调用 `read` ✓ |
| context-builder | `opencode/deepseek-v4.1-flash-free` | 产出完整 7 字段 prompt、推断项标注、主动核文件 ✓ |
| title | `opencode/deepseek-v4.1-flash-free` | 输出短标题 ✓ |

models.dev：`hy4-flash-free` ctx=1,048,576 out=65,536 tools=true；`deepseek-v4.1-flash-free` ctx=200,000 out=32,000 tools=true。

## oracle（治理面一审）判定：`PASS-WITH-NOTES`

3 条须提交前修，**均已闭合**：
1. `cli.json` 的 `thinking` 改动属范围外 ⇒ 已排除出本批（不暂存）。
2. `MAD:231`（context-builder 正文）/ `:254`（title 正文）旧模型名 ⇒ 已改为新模型。
3. `opencode.jsonc.opencode-go` title `description` 里旧模型名 ⇒ 已改为 `opencode/deepseek-v4.1-flash-free`。

oracle 关键结论：title 免费档 429 会被 retry 钩子接住并切链（**好于旧死 id 的「彻底无标题」**）；链头与候选去重正确（`buildChain` 链首优先按 modelKey 去重，不会空链/空转）；换 agent 主模型不触既有不变式。

## critic（治理面二审）判定：`APPROVE_WITH_CONDITIONS` / mergeable: yes / scope_exceeded: true

无 BLOCKER。SHOULD_FIX / NIT 处置：

| # | 级别 | finding | 处置 |
|---|---|---|---|
| 1 | SHOULD_FIX | 修的是**实例**，失败类「agent 主模型死 id 无机判」未闭合（v2.96/v2.97/本批三次复发） | CHANGELOG v2.101「已知代价」③ 登记为另批 improvement 待办（本 patch 不新建机制）。**已登记** |
| 2 | SHOULD_FIX | CHANGELOG「仅延迟无功能损失」把未取证的运行时行为写成已决 | 改为「预期仅延迟，429→换链待实测取证」。**已修** |
| NIT | — | 指向 `.rddf/reviews/agent-model-free-tier-review.md` 但文件不存在（悬空） | 本文件即该路径。**已消除** |
| NIT | — | `docs/model-fallback-usage.md:143`「去重后仍排第二位」与实现不符（既有缺陷，非本批引入） | **范围外，只记录不改**（build 纪律：不趁机清理历史遗留）。建议另批订正。 |

## 验证（working tree）

- `bun test tests/`：1505 pass / 1 skip / 0 fail
- `tests/verify_record_discipline.sh`：OK
- `scripts/check-upstream-anchors.sh`：31/31
- 活文档 / 配置 / 脚本 / 测试中旧 id 残留：0（历史 CHANGELOG / reviews 除外）
- config-guards 模型清单守卫：五处（config / MAD §2.1 / MAD §2.3 / SUBAGENT-ORCHESTRATION 表 / 选型原则）一致

## 遗留（明确不做）

- `docs/model-fallback-usage.md:143` 的去重措辞（既有、范围外）。
- 「agent 主模型死 id ⇒ 解析期 `Model unavailable` 无机判」的守卫 —— 另立 improvement（超出本 patch 范围）。
