# 审稿记录 —— 模型配置体检 + 降级链重写 + 门控诊断补「空参数」形态（v2.96）

> 范围：模型 ID 迁移（`opencode.jsonc.opencode-go` / `model-fallback.json` / `plan-models.json`）+ 门控**诊断文案**修正（`plugins/role-gate.ts` / `plugins/commit-gate.ts` / `lib/commit-gate.ts`）+ 统计脚本数据源与口径（`scripts/tool-json-failure-stats.ts`）+ 文档与回滚清单同步。
> 审查链：**oracle 1 轮（治理面，PASS-WITH-NOTES）→ critic 1 轮（build + arch 档）**；oracle 的全部 finding 已逐条处置，critic 的 BLOCKER 经**只读取证证伪**后撤销（证据见 §3）。
> 判定行：**oracle `治理面判定: PASS-WITH-NOTES`**（0 BLOCKER）→ **critic `REJECT` / `mergeable: no`（1 BLOCKER ⇒ 已取证证伪并按其验证建议补判别力）**。
> ⚠ 本批**未改任何门控判定**（allow/deny 矩阵、fail-closed 边界、租约校验逐字未动）；改的只有**拒绝时的文案**、**降级候选表**与**统计脚本**。

## 0. 根因（现场取证，不是推断）

| 事实 | 出处 |
|---|---|
| 故障会话 `ses_dc6cf3460ffeFdWFCqIqB5ozrj`（仓 `/workspace/main/rdd-workflow-e2e`，2026-12-03 04:23–04:29 + 07:50–07:51）报「read/edit/write 返回 input 类型 = object、顶层键 = []；shell 持续被 commit-gate 拦截」 | `~/.local/share/opencode/opencode.db` 的 `session_part` |
| 宿主把 Provider 发出的**空参数载荷**归一成 `{}` ⇒ 工具带着空参数被执行 ⇒ role-gate / commit-gate / 宿主 schema 校验分别拒绝 | `packages/ai/src/protocols/shared.ts:255-259`（`parseToolInput`：`raw \|\| "{}"`） |
| **失败调用是「裸调用」**：失败消息 `tokens.output` 仅 15–42（模型只吐了函数名 + 空对象，**没生成参数**）；同会话同模型成功与失败交替（04:23:25 成功写 20,638 字节） | 同上 DB（`session_message.tokens.output`） |
| **丢键不止「全丢」**：12 天 **73,293 次**工具调用里，「整段缺失且被拒」64 次 + 「部分丢键」（缺 `path`/`command`/`content`）37 次；按模型 `alibaba-cn/qwen3.7-flash` **396 次调用 65 次丢键（16.4%）**、`minimax-cn/MiniMax-M3.1-Flash` 71/22,486（0.32%）、`minimax-cn-openai/MiniMax-M3.1-Flash` 17/4,094（0.42%）、`opencode-go/deepseek-v4.1-flash` 2/12,474（0.02%） | `scripts/tool-json-failure-stats.ts --days 12` + 丢键统计查询（复核后口径） |
| **本会话自身即现场复现**：实施过程中 3 次 `edit` 调用**丢了 `path` 键**（被 role-gate 拒绝）⇒ 改用脚本确定性写入 | 本会话记录 |
| 旧 role-gate 文案把该形态归因成「宿主 repair 删了别名键」并断言「state.input 保留了 repair 之前的原始键」——**两句都被现场证伪**（`state.input` 实测就是 `{}`；repair 只删**未声明**键，不会把已声明键删空） | `plugins/role-gate.ts`（改前） |
| **既有监控失明**：宿主自 2026-11-25 起把 tool part 改写入 `session_part`，而统计脚本只读 `session_message.data.content` ⇒ **自 11-25 起统计到 0 条**（失明 8 天，含事故窗口） | `scripts/tool-json-failure-stats.ts`（改前）+ DB 布局核对 |
| 死链形态：ID 不存在 ⇒ `provider.no-route`「Model unavailable」（**模型解析阶段、早于 retry 钩子 ⇒ 降级接不到 ⇒ 硬失败**）；不在套餐 ⇒ 400；上游无该模型 ⇒ 404；额度耗尽 ⇒ 429 | 逐模型实跑探针（21 个模型 × 3 轮） |

## 1. oracle 1 轮（治理面）—— PASS-WITH-NOTES，0 BLOCKER，逐条处置

| # | oracle finding | 处置 |
|---|---|---|
| 高影响 | 文档残留 3 处（`MULTI-AGENT-DESIGN.md:277` context-builder 卡片 / `:300` title 卡片 / `:1149` §6.2 全局默认示例仍写旧模型） | ✅ 已改（卡片 ×2 → `commandcode/stealth/glyph-cluster:free`；§6.2 示例 → `alibaba-cn/qwen3.8-flash` + 注释订正） |
| 中等 | 「原 ID / 11 月底切过」的表述与 git 历史不符（HEAD 旧值实为 `commandcode/deepseek/deepseek-v4.1-flash`） | ✅ 已订正为「本批开始前的**工作区中间态**曾填 …」（`MAD` §2.1 注记 + CHANGELOG v2.96 ②） |
| 中等 | 申报清单不准：`cli.json` 在 diff 中未申报；「删三个模型声明」无对应 diff（**HEAD 本就没有**）；新增链漏报 title/context-builder | ✅ 已申报（CHANGELOG「申报更正」段：① `cli.json` = 本批前已有改动，**不纳入本批提交**；② 三个 ID 相对 HEAD 净 diff 为零；③ `opencode.jsonc.minimax` 变体有意保留）；链数改述为「相对 HEAD 净增 5 条」 |
| 低 | `empty-args` 会把**合法的无参调用**（`list_projects({})`）误计 | ✅ 口径加「**且该调用被拒**」条件 + 补判别力用例（合法无参成功调用不计入） |
| 潜在 | `lib/model-fallback-core.ts` 的 `DEFAULT_FALLBACKS` 仍是死候选（配置文件缺失时会复活） | ✅ 已与 `model-fallback.json` 的 build 链**逐条对齐**（4 条同序）+ 改 `tests/model-fallback-core.test.ts` 的 4 处**事实断言**（非判据放宽） |
| 潜在 | `opencode.jsonc.minimax` 变体是否遗漏 | ✅ 已申报为**有意保留**（变体文件，不是生效配置；生效配置 = `opencode.jsonc` 符号链接 → `opencode.jsonc.opencode-go`） |
| 建议 | 守卫「agent 模型清单」只校验每篇**第一个**含模型列的表 ⇒ §2.3 卡片与 §6.2 示例行的漂移对守卫不可见 | ⚠ **本批不做**（守卫加固须另立 improvement；改守卫断言属治理面必审面）⇒ 已登记为 CHANGELOG v2.96 已知缺口 **④** |

## 2. critic 1 轮（build + arch 档）—— REJECT（1 BLOCKER）→ 取证证伪后撤销；SHOULD_FIX / NITS 全部处置

### 2.1 BLOCKER：双布局去重键字段名不对称 ⇒ 判为「双计、分母虚高」

critic 的论断：旧内嵌兼容路径取 `part.id`、主源取 `session_part.call_id` **列**，两者是不同字段（`prt_` vs `call_`）⇒ 键永不匹配 ⇒ 双写窗口双计 ⇒ 事故窗口的分母不可信；且 fixture 用同一值填两处 ⇒ 该用例零判别力。

**取证（只读 SQL，2026-12-03）**：
1. `session_part.call_id` 列 **==** `json_extract(session_part.data,'$.id')`（同为 `call_…`）；tool part 的 JSON 里**没有** `callID` 字段（`json_extract(data,'$.callID')` 为空）⇒ 两侧键**本就相等**。
2. **两种布局实测不重叠**：内嵌 tool part 172,801 条、`session_part` tool part 58,982 条、**同时存在于两者的 call = 0**（`emb ⋈ sp ON session_id + call_id` 的 join 命中 0）⇒ 11-24 之前只有内嵌、11-24 起只有 `session_part` ⇒ **双计 = 0**，根因数字（71,769 / 75 / 68）**不受影响**。

⇒ **BLOCKER 撤销**（critic 自带撤销条件：「若确证真实数据中两者相等，本条撤销」）。

**但 critic 的「判别力缺口」成立 ⇒ 已按其建议补强**：
- 脚本的兼容路径去重键改为 `part.callID ?? part.id`（`callID` 为未来兜底），并把「迁移窗口两种布局并存」的错误事实陈述**订正**为「实测不重叠 ⇒ 去重是防御性的」；
- fixture 新增 `splitIds` 开关 + 新用例「两种布局的 call id 不同 ⇒ **不得**合并」⇒ 若脚本改成按「消息/序号/工具名」去重，该用例会红（真判别力）。

### 2.2 SHOULD_FIX（2 条，已处置）

| # | finding | 处置 |
|---|---|---|
| 1 | `registry.json` 的 model-fallback 条目 notes 尾巴写的是 plan-topics 的内容（「本次仅 `plan-worker` 行随 Context 列订正」）⇒ **台账归属失真** | ✅ 已订正为「本次改了 4 处锚点：§5.1 `opencode-go` 行 / `openstarry` 行、§5.2 `build` 行、§5.4 整段」 |
| 2 | `MULTI-AGENT-DESIGN.md:106` 的 v2.96 注记引用「§5.4 生效链」，而 model-fallback 清单回滚时**删除 §5.4 整段** ⇒ 回滚后**悬空引用** | ✅ 按 `plan-topics` 清单同款先例（「Doc Map 行悬空 = 已登记残留」）**登记为已登记残留**（写入该清单的 `notes`），不处置（处置需删 v2.96 历史注记的字，与回滚语义相悖） |

### 2.3 NITS（2 条，已处置）

| # | finding | 处置 |
|---|---|---|
| 1 | `docs/model-fallback-usage.md` 示例链只列 3 个候选（生产是 4 个），且「上例里 build **实际生效**的链是」措辞锚到现实 | ✅ 示例补齐第 4 个候选；措辞改为「**示例值**；你当前的实际链以 `model-fallback.json` 为准」 |
| 2 | `failures[].len` 恒为 0 且输出侧已不消费 ⇒ 死字段 | ✅ 已删（类型 + push） |

### 2.4 critic 的验证建议（4 条）的执行结果

| # | 建议 | 结果 |
|---|---|---|
| 1 | 用只读 SQL 确证去重键是否匹配 | ✅ 已执行（§2.1）⇒ 匹配且两种布局不重叠 ⇒ BLOCKER 撤销 |
| 2 | drill 分两批提交（清单改动 → 基于 HEAD 跑 drill → 回填 `last_drill` + 转回 `active`） | ✅ 已执行：批一 = 清单改动 + 撤 `last_drill` + 转 `proving`（提交 `4a9f2a9`）；批二 = 基于该基线跑两份清单的 drill（**均 PASS**：隔离副本里 `bun test tests/` exit 0）⇒ 回填 `last_drill{sha:4a9f2a9, at:2026-12-03, result:pass, content_hash}` + 条目转回 `active` |
| 3 | front 降级可见性实跑（临时指向死模型，验证 retry 钩子切换 + TUI 指示器 + 日志留痕） | ✅ **间接实证**：`explore` / `context-builder` 实跑时**首次撞上游暂时不可用 → 由新链自动降级 → 最终 rc=0**，日志留痕 `build: opencode-go/deepseek-v4.1-flash -> kimi-code/kimi-for-coding`（`~/.local/share/opencode/model-fallback.log`）⇒ 「失败兜底 + 可见性」成立；⚠ 未做「front 指向死模型」的定向注入（需临时改配置再还原，风险高于收益 ⇒ 记为**未做**） |
| 4 | 复跑监控口径核对 71,769 / 75 / 68 | ✅ 已复跑（§4 证据）⇒ 三数自洽 |

## 3. critic 判「无冲突」的三处（focus 闭合记录）

- **focus 1（判定面 / 诊断面边界）**：`extractWriteTarget` / `evaluateWrite` / `detectCommitInvocation` 的**判定值逐字未动**；文案分叉条件 `d.keys.length === 0` 依赖的 `diagnoseWriteTarget` 对 null/数组/Proxy 恒返回数组（`lib/role-policy.ts:444-454`，AC-A5 有判据）；全仓 grep 确认**无机器消费方匹配旧文案**；AC-A4 的两条 `not.toContain`（被证伪表述）+ 「hook 不 throw 则全红」结构 ⇒ 有判别力、非恒绿 ⇒ **fail-closed 未被间接放宽**。
- **focus 2（降级链不变式）**：`DEFAULT_FALLBACKS.build` 与 `model-fallback.json` 的 build 链**逐条一致**（4 条同序）；`mergedCandidates`（`plugins/model-fallback.ts:243`）配置文件整体覆盖内置、内置只兜底 build ⇒ 两处关系自洽；**全部 12 条 agent 链的链头（= jsonc 默认模型）均不在各自候选里**（`buildChain` 去重兜底）；front/general/plan-worker 新链只在 retry 钩子（失败时）生效、切换触发 `session.model.selected` + 日志 ⇒ 与 model-fallback 的 D 方案（失败兜底 + 可见性）立场一致；`plan-models.json` 换线不冲突 `ADR-plan-collaboration-hardening` D1（该 ADR 决策的是**配置化机制**，正文里的 `gemini-4-argon#high` 是格式示例，真源即 `plan-models.json`）。
- **focus 3（回滚可达性）**：撤 `last_drill` + 转 `proving` 符合 ADR D5/V8 的过渡态语义（清单实质改动 ⇒ 证据同批更新；两批提交 = ADR D7 认可的形态②）；`proving` 的 M9 前提满足；形态守卫**未绕过** —— `model-fallback.json` 登记基线 `maxLen: 3003`，新 §5.4 find **2996** 在基线内；§5.4 find 末尾与文档逐字一致；`replace` 侧无 §5.4 悬空引用（唯二的 §5.4 引用在 §2.1 的 v2.96 注记 ⇒ 已登记为残留，见 §2.2②）。

## 4. 证据

- `bun test tests/`：**1493 pass / 1 skip / 0 fail**（基线 **1486 / 1 / 1 fail** —— 基线那条红是「配置已改而文档未改」导致的 agent 模型清单守卫，本批已修）。
- `scripts/check-upstream-anchors.sh`：**31/31 OK**（rc=0）。
- `scripts/plan-models-check.sh`：exit 0（合成模型 + 2 个兜底均在 catalog 内）。
- `tests/rollback-manifests.test.ts` 48 pass / `tests/rollback-registry.test.ts` 20 pass（清单锚点与登记态一致）。
- **逐 agent 实跑**：build / plan / front / plan-worker / oracle / critic / metis / general / explore / librarian / context-builder / title **全部 rc=0**；`explore` 与 `context-builder` 首次撞上游暂时不可用 ⇒ **由新链自动降级后成功**（日志留痕）。
- **逐模型探针**（21 个模型 × 3 轮）：`opencode-go/deepseek-v4.1-flash-free` / `big-pickle` / `flint-40b-free` = 400「不在套餐」；`opencode-go/qwen3.8-flash` / `minimax-m3` / `gemini-4-argon` / `qwen3.8-max` / `qwen3.7-plus` / `claude-haiku-5-5` = 404；`commandcode/deepseek/*` = 429 额度耗尽；`commandcode/deepseek/glyph-cluster-free` / `flint-v1-0-free` / `opencode-go/mimo-v2.6-flash-free` = `no-route`（ID 不存在）⇒ **一律不得进链**。
- 监控口径复跑（**空参数口径已加「且该调用被拒」条件后**）：`bun scripts/tool-json-failure-stats.ts --days 12` ⇒ 12 天 **73,293 calls / input-json 18 / empty-args 64**（12-03 单日 29，empty-rate 0.46%）；按模型 `alibaba-cn/qwen3.7-flash` **7.07%**、`minimax-cn-openai/MiniMax-M3.1-Flash` 0.26%、`minimax-cn/MiniMax-M3.1-Flash` 0.07%、其余 ≤0.06%。
- 两种布局重叠核对：内嵌 tool part 172,801 / `session_part` tool part 58,982 / **重叠 0**（§2.1）。
- **回滚演练**（隔离副本，基于提交 `4a9f2a9`）：`.rddf/rollback/model-fallback.json` **PASS**、`.rddf/rollback/plan-topics.json` **PASS**（两份的 verify = `bun test tests/`，副本内 exit 0）⇒ `last_drill` 已回填、registry 条目已转回 `active`。

## 5. 已知残留（认账）

1. **守卫盲区**：`tests/config-guards.test.ts` 的「agent 模型清单」只校验每篇**第一个**含模型列的表 ⇒ §2.3 卡片与 §6.2 示例行的漂移对守卫不可见 ⇒ **另立 improvement**（本批只补文档，不动守卫断言）。
2. **`plan-models-check.sh` 的可用性判据偏弱**：只校验「模型在 `opencode models` 清单里」⇒ 查不出「清单里有但 provider 404 / 不在套餐」⇒ 本次靠人工探针发现 ⇒ 另立**周期体检脚本**（不进派发关键路径）。
3. **空参数率无自动巡检**：脚本只统计不告警 ⇒ 换模型后仍需人工看一次。
4. **统计脚本读 2GB 会话库**：12 天窗口约 **2 分钟**（`session_part` 无独立时间索引 ⇒ 强制 `CROSS JOIN` + `INDEXED BY` 才不慢）。
5. **§5.4 悬空引用**：见 §2.2②（已登记为残留）。
6. **front 降级的定向注入未做**：见 §2.4③（间接实证已成立；定向注入需临时改配置再还原 ⇒ 未做）。
