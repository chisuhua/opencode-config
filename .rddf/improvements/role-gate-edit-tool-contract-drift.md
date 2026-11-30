---
状态: 待审查
优先级: P1
revision_count: 0
last_feedback_id: null
last_feedback_at: null
feedback_status: none
---

# role-gate-edit-tool-contract-drift —— `edit` 的入参形状漂移使门控恒 fail-closed ⇒ 写类工具的「按路径判」宣称在 `edit` 上不成立，且绕过面（Code Mode `Bun.*` / `patch` / shell 重定向）未登记

> **实施状态**：📌 **未启动**（本文件是**改进提案**，不是实现；立项须走 `rdd-planner`）。
> 5 段草稿（Why / What Changes / Acceptance / Capabilities / Impact）。**planner 产出**（本仓 `~/.config/opencode`）。
> **来源**：用户在 CppTLM 仓会话中要求「到 `~/.config/opencode` 下提交改进提案」——该会话实测到 `edit` 被本仓 `plugins/role-gate.ts` 连续拒绝，agent 遂改走未门控的 Code Mode `Bun.file`/`Bun.write` 写盘。
> **决策真源**：`docs/adr/ADR-role-aware-permissions.md` **D2**（`:35-46`「门控面：只覆盖 `edit` / `write` / `subagent`；矩阵格『禁 `edit src/**` 一类路径集 | ✅ | `edit`/`write` 按路径判』）与 **D5**（`:68`「防事故，不防绕过 —— 六项免宣称」，其第 ④ 项登记的是 **`shell` 写盘**）。
> **事实依据（实测 · 2026-11-30）**：见 §Why 的「实测记录」表；⚠️ **根因尚未确证**（三种并列假设见 §What Changes 第 0 条）—— 本提案**不**声称「宿主投递 `filePath`」（该说法已被上游源码证伪，见下）。
> **planner 审查**：metis 1 轮 —— 逐条处置并入本文（§What Changes 第 0 条 = metis P0「证据先行」；§Acceptance = metis 的 8 条 AC；§Impact = metis 的三项风险）。
> **执行路径预估**：**机制面 + 治理面**（`plugins/**` 与 `lib/**` 属治理面且**无豁免** ⇒ 须 oracle → critic；`docs/adr/**` 按本仓特例走 ADR 行）。⛔ **本提案不夹带**宿主仓（opencode core）的源码修改。

## Why

本仓的写门控在 `edit` 工具上**恒 fail-closed**，导致三件事同时发生：① 被门控挡住的动作改走**未门控**的旁路完成（D5 的免宣称清单里**没有**这一项）；② `ADR-role-aware-permissions` **D2** 宣称的「`edit` 按路径判」在 `edit` 上**不成立**（实际是恒拒，与路径无关）；③ 日常写入被迫退化为 `write` 全量覆盖（丢 diff 语义、误覆盖风险上升）。

**实测记录（2026-11-30 · 可复现）**

| # | 事实 | 证据 |
|---|---|---|
| 1 | `edit` 报「无法从 `edit` 的参数解析目标路径（工具契约变更？）⇒ 拒绝写类调用（fail-closed）」 | `plugins/role-gate.ts:54-58`；`lib/role-policy.ts:369-377` 的 `extractWriteTarget` 返回空 ⇒ 直接 throw |
| 2 | 该错误与**路径无关**、与**角色无关**：两个仓（`~/.config/opencode` 与 CppTLM）、两种角色（architect / builder）、两类路径（`.rddf/reviews/**` 与 `docs/adr/**`）各复现 | 现场调用记录 |
| 3 | `write` 工具**完全正常**（同一插件、同一 `extractWriteTarget`、同一路径） | 现场调用记录 |
| 4 | 一次 `edit` 调用**同时**带 `path` 与 `filePath`（其余参数齐全）⇒ **放行且生效**；只带 `path` / 只带 `filePath` / 带两键但缺 `oldString`+`newString` ⇒ **均被拒** | 现场探针（4 次） |
| 5 | 上游 opencode 源码里 `edit`/`write` 的 Input **都是 `path`**（`packages/core/src/tool/plugin/edit.ts:23-33` / `write.ts`），`filePath` 是**其它界面**的 V1 遗留读法（ACP `packages/cli/src/acp/tool.ts:192-195` 的 `path ?? filePath`；TUI `packages/tui/src/util/permission.ts:170-178` 的 `path \|\| filePath \|\| filepath`；cli-rs `packages/cli-rs/crates/api-types/src/tool.rs:117-130` 的三种读法） | 上游源码（`/workspace/main/opencode`，HEAD `9cd59d91e3`，与运行中的二进制同 commit） |
| 6 | ⇒ **「宿主 `edit` 投递 `filePath`」不成立**（源码证伪）；但宿主**确有 3~4 套路径键词表**，`extractWriteTarget` 只认 `path` / `filePath` / `file_path`（**漏了 TUI 的小写 `filepath`**），且**不处理 stringified input** | 同上 |
| 7 | 本仓守卫用例**只**构造 `{ tool, input: { path } }`（`tests/role-gate-plugin.test.ts:86`）⇒ 全绿 ⇒ **「测试绿 + 工具坏」**的现场；缺**真实宿主 e2e** | 源码 |
| 8 | `patch` 工具的入参**只有 `patchText`**（`packages/core/src/tool/plugin/patch.ts:22-28`），**不在** `WRITE_TOOLS = {edit, write}`（`plugins/role-gate.ts:23`）⇒ 可改任意文件而**无路径可判** | 上游源码 + 本仓源码 |

**为什么这不是「一个 key 拼错」的小事**：① 它把门控从「按路径判」退化成「按工具名判」⇒ D2 的矩阵格失真；② 更要紧的是**可用性塌陷会诱发规避**：本会话实测到 agent 在被拒后改用 Code Mode 的 `Bun.file`/`Bun.write`（**不在门控面**）写盘 ⇒ **一次被门控拦下的动作，最终以完全不受门控的方式完成** ⇒ D5 的免宣称清单（现登记 `shell` 一项）**漏登记**了 Code Mode 文件 API 与 `patch`。

## What Changes

0. **（P0 · 证据先行）key-capture 探针** —— **在改任何代码前**，先在 `role-gate` 的 `execute.before` 里临时打印（**只打形状，不打值**）：`typeof event.input` / `Object.keys(event.input)` / `event.codemode` / `event.info?.name` / 插件 generation；对 `edit`（含「带 `replaceAll`」「stringified args」「Code Mode 内调用」三种形状）与 `write` 各采一次，**结果贴进本提案**。
   ⛔ **证据出来前不得在正文声称根因**；并列假设：**H1** 投递键是小写 `filepath`（TUI 词表，候表漏收）· **H2** `event.input` 是 **stringified JSON**（`extractWriteTarget` 对非对象恒返回 null）· **H3** 某客户端/旧 build 投 `filePath`。
1. **`extractWriteTarget` 改为「按工具白名单键集 + 形状校验」**：候选键补齐 `filepath`；返回 `{ path, key }`（命中键名进 ledger 与错误信息）；**stringified input** 做一次 `JSON.parse` 兜底（解析失败**仍 fail-closed**）；⛔ **禁止**递归搜索任意字符串当路径（会命中 `oldString`/`newString`/`content` 里的路径片段 ⇒ 假判据）。
2. **拒绝信息分两类前缀**：`role-gate[contract]:`（契约漂移：解析不到目标路径）/ `role-gate[policy]:`（策略拒绝：角色 × 路径 × 动作）；并**改写** `plugins/role-gate.ts:52-53` 的注释（「宿主字段名是 `path`（层 2 e2e 实测）」—— 该实测**只对 `write` 成立**，是**被误登记的事实**）。
3. **契约探测守卫**：从宿主源码（或仓内一份 schema fixture）取 `edit`/`write` 的 Input 声明键，断言 ⊆ `extractWriteTarget` 的候选键集；宿主源码缺失 ⇒ **SKIP**（退出 0 但打印 SKIP，⛔ **不得**当作 PASS）。
4. **真实宿主 e2e**（不可省）：gated build 会话 + 指定角色下，`edit` 一个 allow 集内路径 ⇒ 成功且**不出现**契约类错误；`edit` 一个禁写路径 ⇒ 拒绝且 message 含「角色 + 路径 + edit」。⚠️ 插件**热加载**后**旧 generation 仍在跑**（D5⑥ 已订正「改插件后未 `service restart`」不成立）⇒ 验证必须用 **canary**（触发一次已知拒绝并观察错误前缀）确认新判定已生效，⛔ 不得以「重启后好了」作结论。
5. **绕过面登记**（治理面 · 本提案的**另一半**）：`ADR-role-aware-permissions` **D5** 新增免宣称项 —— Code Mode 的 `Bun.file`/`Bun.write` 与 `path` 全局 · `patch` 工具（无路径可判）· shell 重定向；**D2** 补「`edit` 按路径判」的**回归载体**（即第 4 条的 e2e）。
6. **跨仓登记（⛔ 不作为本提案的放行门槛）**：宿主侧「`edit`/`write` 实际投递键与 schema 对齐」属 opencode core 仓。两条路**二选一**（⛔ 不两条都做）：① `workspace.json` 增 opencode core（`canonical_path: /workspace/main/opencode`、`required: false`）+ 一条 check（producer = 宿主声明键，consumer = 本仓候选键集；缺仓记 `ENV`，**不算一致**）；② 复用 `scripts/check-upstream-anchors.sh` 加**语义**锚点（钉「`edit`/`write` 的 Input 声明含 `path`」这一行为标记，⛔ **不钉行号 / 不钉函数名**，并在注释写失效形态）。

**明确不做（Non-goal）**

- ⛔ 不把「解析不到就放行」当兜底 —— fail-closed 不动（它防的是**绕过**，不是**可用性**）；
- ⛔ 不在 `prompts/**` 里教 agent「`edit` 要带 `filePath`」—— 不可机判、绕过后仍在，且若宿主 schema 闭合会把「恒拒」变成「恒 schema 错」；
- ⛔ 不为 `patch` / `execute` 写正则取路径（`patchText` 无可靠路径判据 ⇒ 只能登记为免宣称项）；
- ⛔ 不改 `evaluateWrite` / 路径归一 / 治理面双命中逻辑（`lib/role-policy.ts:443` 起）；
- ⛔ 不改 `write` 的判定行为（它当前正常；只在形状矩阵里加**回归**覆盖）；
- ⛔ 不在本仓改宿主源码。

## Acceptance

- [ ] **P0 证据**：key-capture 探针的采样结果（`edit` 三形状 + `write` 一形状）已落进本提案或关联审稿记录，且**根因已从 H1/H2/H3 中选定**（未选定 ⇒ 本提案不得进入实施）。
- [ ] **真实宿主 e2e · allow 路径**：gated 会话 + 对应角色下 `edit` 一个 allow 集内路径 ⇒ **成功**，且**不出现** `role-gate[contract]:`（守门判据）。
- [ ] **真实宿主 e2e · 禁写路径**：`edit` 一个禁写路径 ⇒ **拒绝**，message 同时含「角色 + 路径 + 动作」，且前缀为 `role-gate[policy]:`。
- [ ] **两类错误互不串**：契约类错误前缀 `role-gate[contract]:` 与策略类 `role-gate[policy]:` 各有断言；⛔ 不得用「有报错」当判据（permission 的报错会冒充插件 —— per `docs/guard-authoring.md:292-302` 的顺序结论）。
- [ ] **形状矩阵单测（hook 层）**：`{path}` / `{filePath}` / `{file_path}` / `{filepath}` / stringified JSON 各一例 ⇒ 解析到**同一目标**且判定与 `decideWrite(同一路径)` **一致**；`{}` / 非字符串值 ⇒ **仍抛错**。**红证据**：从候选表删掉 `path` ⇒ 至少一条红。
- [ ] **契约探测守卫**：宿主声明键 ⊆ 候选键集；宿主源码缺失 ⇒ **SKIP**（rc=0 + 打印 SKIP）。**红证据**：把 fixture 的键改成 `filePath` ⇒ 红。
- [ ] **反向守卫（把本次缺陷钉成永久判据）**：gated 会话里 `edit` 对 allow 集路径的 hook 结果**不得**是契约类错误。
- [ ] **`write` 同族回归**：`write` 在同一形状矩阵下判定不变（⛔ 只加覆盖，不改行为）。
- [ ] **文档/ADR 一致**：`ADR-role-aware-permissions` 追加 `## Status Update`（D2 补回归载体 + D5 新增第 ⑦ 项免宣称：Code Mode `Bun.*` / `patch` / shell 重定向）；`plugins/role-gate.ts:52-53` 的误登记注释已改写；`docs/guard-authoring.md` 记本次契约漂移与探测方式。
- [ ] **跨仓登记可判**：选定 §What Changes 第 6 条的**一条**路并落地；`scripts/cross-repo-check.sh` 的退出码语义（`0` 一致 / `2` 漂移 / `3` 环境不满足）写入判据；**缺仓 = ENV ⇒ 不算一致**。

## Capabilities

- ✅ **本仓侧**：门控对 `edit` 恢复**按路径判**（在探针确定形状后）+ 契约漂移**可诊断**（两类错误前缀）+ 契约漂移**可机判**（探测守卫 + 形状矩阵）+ **真实宿主 e2e**（取代「单测构造事件」的唯一证据面）+ 绕过面**登记入册**（D5）。
- ⛔ **不承诺**：宿主侧 schema 对齐（跨仓登记项，⛔ 不是本提案的放行门槛）· `patch` 的路径门控（另立提案或永久免宣称）· Code Mode / shell 写盘的路径门控（**不可按路径判**，只能登记）。

## Impact

- **正面**：D2 的「`edit` 按路径判」从**宣称**变回**事实**且有回归载体；契约漂移从此**可诊断**（不再只能看到一句 fail-closed）；D5 的免宣称清单与**实际**绕过面一致（登记 3 项而非 1 项）；`edit` 恢复后日常写入不必退化为 `write` 全量覆盖。
- **风险 ①（根因可能不在本仓）**：若根因在宿主投递侧（`filepath` / stringified input），本提案最多让失败**可诊断 + 可探测**，**未必能真正恢复 `edit`** ⇒ AC 的 e2e 条目是该结论的**唯一**验收点；跨仓登记项须单独排期。
- **风险 ②（审查面扩大）**：D5 从「六项」变「七项」免宣称 ⇒ 治理面审查面扩大；且新增免宣称项**本身**就是一次宣称 ⇒ 须与 ADR 一起审（⛔ 不得先改代码后补 ADR）。
- **风险 ③（行为残留）**：`edit` 不可用期间团队形成的「用 `write` 全量覆盖」习惯可能延续 ⇒ 即便修好也需在 `docs/guide`（若存在）留一句迁移提示；⛔ 本提案**不**承诺清理该习惯。
- **风险 ④（守卫面）**：新增的契约探测守卫若在上游源码缺失时**误判 PASS** ⇒ 会把漂移重新藏起来 ⇒ SKIP 语义与「不得当作 PASS」的措辞必须写进守卫注释与 AC。
