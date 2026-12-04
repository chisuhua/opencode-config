---
状态: 已实施（2026-12-01）
优先级: P1
revision_count: 1
last_feedback_id: null
last_feedback_at: null
feedback_status: none
metis_review: 1 轮（2026-11-30，结论见下方「metis 结论与逐条处置」段）
---

# role-gate-edit-tool-contract-drift —— `file_path`/`filePath` 别名键在到达门控前已被上游裁剪 ⇒ 报错文案误归因；其余键形态属门控先天不收（**不是**同一缺陷）

> **决策依据**：`docs/adr/ADR-role-aware-permissions.md` **D2**（门控面 = `edit`/`write` 按路径判）与
> **D5**（免宣称清单）。**本 change 不新增门控语义** —— fail-closed **不动**，只把「合法写盘被误拒且
> 报错误归因」修成**可诊断**；**D5 追加两项免宣称登记**属**既有清单的补记**（Code Mode `Bun.*` /
> `patch`），按 ADR 行走 architect + oracle → critic。
> 5 段草稿（Why / What Changes / Acceptance / Capabilities / Impact）—— planner 产出（2026-11-30）。
> **metis**：1 轮（2026-11-30），26 条 finding 的逐条处置见文件内「metis 结论与逐条处置」段（含 1 条部分采纳）。
> **归属**：机制面（`lib/role-policy.ts` + `plugins/role-gate.ts` + `tests/**`）⇒ **builder**；
> 治理面（ADR D5 补记 + `docs/MULTI-AGENT-DESIGN.md` + `prompts/**`）⇒ **architect**；
> 两者属**同一 patch series** ⇒ 共用一轮 oracle → critic。
> **批准**：2026-12-01（用户明示批准）。批准范围 = 本文件 §What Changes 的 **A 组 / C 组 / D 组**；
> **不批准**任何「扩充路径键词表」与「解析不到就放行」类改法（Non-goal 已写死）。
> **实施结果**：2026-12-01 已实施 —— 载体 = change `openspec/changes/archive/2026-12-05-role-gate-contract-diagnosis/`（**已归档** 2026-12-05；原路径 `openspec/changes/role-gate-contract-diagnosis/`；AC 面 = D5⑦/D5⑧；验收 = `.rddf/reviews/role-gate-contract-diagnosis-verify.md` 14/14 PASS）；
> 审稿记录 = `.rddf/reviews/role-gate-contract-diagnosis-review.md`（oracle 1 轮 **BLOCK** ⇒ 全闭合；critic 1 轮
> **APPROVE_WITH_CONDITIONS**，0 BLOCKER；2 条 SHOULD_FIX + 3 条 NITS **全部处置**）。
> 门：`bun test tests/` **1487 pass / 1 skip / 0 fail**；`scripts/check-upstream-anchors.sh` **31/31、rc=0**。
> ⚠ **两条 AC 的原文在实施期被证明写错，已就地修正并记录理由**（见 §Acceptance 的 A4 / A9 两条）。
> ⚠ **4 项缺口已登记不实现**（诊断代码无独立回滚载体 / `role_gate_contract` 拒绝不落账 / AC 面并集的永久成本与
> 「机读真源」替代路线 / 收窄 `execute` 以缩小 D5⑦）⇒ 见审稿记录 §3。
> **执行路径**：`plugins/**` / `lib/**` = **机制面**（被 `GOVERNANCE_FORBIDDEN_ROOTS` 排除在治理面之外）⇒ **实施归 builder**，**无豁免 ⇒ 必须 oracle → critic**；`docs/adr/**` / `docs/**` / `prompts/**` = **治理面** ⇒ 归 architect（本轮实测：architect 对 `lib/role-policy.ts` 的 edit 被门控拒绝）。
> **根因状态**：✅ **已确证**（2026-11-30，现场数据 + 宿主源码）。上一版并列的 H1/H2/H3 与「恒 fail-closed」「扩充候选键集」**全部作废**，理由见 §Why「被推翻的旧假设」。

## metis 结论与逐条处置

metis 1 轮（2026-11-30）。逐条处置如下（**未采纳项须写明理由**）：

| # | metis finding | 处置 |
|---|---|---|
| P0-1 | 标题仍写「使门控**恒** fail-closed」，与正文自相矛盾 | ✅ **已改**：标题与全篇改为「仅非 `path` 键恒拒」 |
| P0-2 | 把 `file_path`/`filePath` 与 `file`/`filepath`/`{}`/stringified 混成同一根因 | ✅ **已改**：新增 §「三类键形态对照表」，后一组移出根因例证 |
| P0-3 | B2 目标「不删键 / 放开 `additionalProperties`」不成立 —— `edit` 工具本身要求 `path`，改这两样**不会**让 `{file_path}` 成功 | ✅ **已采纳**：B2 目标改为**上游把别名归一成 `path`**；并写明「若不可控 ⇒ 只登记，不承诺可用性」 |
| P0-4 | 缺「判定矩阵不变式」⇒ B1 可顺手改判定还全绿 | ✅ **已加**（AC-A1） |
| P0-5 | What Changes §0「`{file_path}` 必须仍被拒」是假绿（缺陷存在时必绿 / B2 落地后会把正确修复判红） | ✅ **已改**：改为「行为快照 + 变更条件」 |
| P0-6 | `{file}`/`{}`/stringified 不具判别力，不得当「不是 fail-open」的证据 | ✅ **已改**：AC 单独分组并声明无判别力 |
| P1-7 | `diagnoseWriteTarget` 缺 `pathKey` 字段 ⇒ `{path:""}` 会给出误导性诊断（与它要修的错归因同类） | ✅ **已采纳**：加 `pathKey { present, valueKind, nonEmpty }` |
| P1-8 | 文案须双成因、提示而非断言、键名截断去控制字符、不得含「工具契约变更」 | ✅ **已采纳**（AC-A2/A3） |
| P1-9 | 用 grep 钉上游**行为**的锚点易误报/恒绿；且 ``verify_commands` 被 `tests/config-guards.test.ts:200-209` 逐条锁死 ⇒ 锚点脚本 SKIP 退 0 = 假绿 | ✅ **已采纳**：锚点改为**独立证据快照 + 人工复核清单**；缺仓用 `--require-src` 退 **3**；「全绿」重定义为「rc=0 **且** 实际命中锚点数 ≥ N」 |
| P1-10 | D5 只应新增两项：`shell` 写盘**已在 D5①** | ✅ **已改**（`ADR-role-aware-permissions.md:72` 已含 `sed -i`/`tee`/`>`/`cp`） |
| P1-11 | `.rddf/rollback/governance-paths-config.json` 内嵌 `plugins/role-gate.ts` 的 find 锚点 ⇒ 改文案会失配 | ✅ **已核实并加 AC**（C2） |
| P1-12 | 诊断改进（机制面）与 D5 登记（治理面）混在一个提案 ⇒ 审查配对/写权混淆 | ⚠️ **部分采纳**：不拆文件（避免再添重复项），改为 **A 组 = 机制面**（含守卫）· **C 组 = 治理面** · **D 组 = 跨仓**，三组**可独立验收** |
| P2-13 | 1,356 条「无一条命中」缺**分母**（那些会话是否加载了 role-gate 未知）⇒ 只能算「无反例」不是「反证」 | ✅ **已改**：措辞降级为「无反例」并标注分母限制 |
| P2-14 | 边界用例未清单化 ⇒ 实施者自行发挥 | ✅ **已加**（§边界用例清单） |
| P2-15 | Why 段实测表 + 旧假设表重复 | ✅ **已压缩** |
| — | 隐藏意图：B1 净收益只是「换措辞」，成本转嫁给运行时 agent；D5 登记本质是**责任转移**（缺陷降级为已宣称边界） | ✅ **已写入** §Impact ①③，不再用「与本根因正交」掩盖 |
| — | 拒绝对下游的影响：被拒后模型常见降级是「`write` 整文件覆盖」，这条**也不在**绕过面清单里 | ✅ **已登记**为残留（见 §Impact ⑤） |

## Why

本仓写门控对**非 `path` 的路径键**恒 fail-closed：`ADR-role-aware-permissions` **D2** 宣称的「`edit`/`write` 按路径判」在实际流量里退化为「按**键名拼写**判」；报错文案又把原因归为「工具契约变更」，把排查引向错误方向。

### 根因（已确证 · 每环有出处）

1. **宿主 `edit`/`write` 的 input schema 是闭合的**：`packages/core/src/tool/plugin/edit.ts:23-33` 声明 `{path, oldString, newString, replaceAll?}`；实测生成的 JSON Schema 为 `additionalProperties: false`（`packages/core/src/tool/runtime.ts:169-174` → `Schema.toJsonSchemaDocument(schema, {onExcessProperty:"error"})`）。
2. **核心插件 `tool-input-repair` 会删掉未声明的键**：`packages/core/src/plugin/tool-input-repair.ts:41-67` 在同一 `execute.before` 上 `event.input = repair(...)`；`repairObject`（`:169-173`）对「未声明键 + `additionalProperties===false`」执行 `delete next[key]`。
3. **它先于本仓插件执行**：`packages/core/src/plugin/hooks.ts:80-88` 的 `trigger` 按**注册顺序**串行；`tool-input-repair` 是 core 插件、`plugins/role-gate.ts` 是用户插件。
   （反推自洽：`extractWriteTarget` 收 `file_path`，若 role-gate 先跑就不会报错。）
4. ⇒ role-gate 拿到的 input 里**已无任何路径键** ⇒ `extractWriteTarget` 返回 `null` ⇒ fail-closed。

### 三类键形态对照表（**关键：只有中间一列属本根因**）

| 键形态 | `extractWriteTarget` 是否收 | 是否被 repair 删 | 与本根因的关系 |
|---|---|---|---|
| `path` | ✅ 收 | 不删（已声明） | **正常路径** |
| `file_path` / `filePath` | ✅ 收（`lib/role-policy.ts:369-377`） | **删** | ✅ **本根因**：全靠 repair 才失败 |
| `file` / `filepath` / `{}` / stringified | ❌ 先天不收 | 删（`file`/`filepath`）或无语义 | ❌ **独立缺陷**：删不删都拒，**不能**用作根因证据 |

⚠ 后果：修复预期必须按行分开看 —— B2（上游归一）**只可能**修好第 2 行；第 3 行不在任何"归一"方案的射程内，只能登记。

### 实测记录（2026-11-30 · 现场数据）

数据源：`~/.local/share/opencode/opencode.db` 的 `session_part`（67,316 行，2026-11-12 → 11-30），筛 `type='tool'` 且 `state.error.message` 含本门控文案。

| # | 事实 | 出处 |
|---|---|---|
| 1 | 失败 `edit` 的实际 `input`：`{"file_path":…,"oldString":…,"newString":…}` | `ses_dddc01d5…` 11-29 01:20:49 / 01:53:08（rdd-workflow）；`ses_de7dcca7…`（CppTLM 11-29/30）；`ses_dd92f11a…`（CppHDL 11-29） |
| 2 | `{"filePath":…}` 被拒（单独送、无 `path`） | `ses_de7dcca7…` 11-30 07:12:31 |
| 3 | `{"file":…}` / `{}` 被拒 | CppHDL 11-24 17:08:22；`ses_ded5434b…` 11-26 04:24:12 |
| 4 | 带 `path` 的 `edit` 全部放行（短文本 / 全角字符 / `**`+多行 / **≈2.7KB**） | 本会话 4 次实测 |
| 5 | 旧库 1,121 条 `edit` + 235 条 `write` 中**无反例**（无一条命中此错误） | `part` 表 2026-10-09→10-12。⚠ **分母限制**：未核那些会话当时是否加载了 role-gate ⇒ 只能算「无反例」 |
| 6 | ⇒ 与**参数体大小**、**字符内容**、**角色/仓库**均无关；判别变量是**键名** | 1–5 归纳 |
| 7 | 本仓守卫用例只构造 `{input:{path}}`（`tests/role-gate-plugin.test.ts:86`）⇒ 全绿 ⇒ 「测试绿 + 工具坏」 | 源码 |

**被推翻的旧假设（压成一行，避免再次漂移）**：上一版的 H1（小写 `filepath` 投递）· H2（stringified input）· H3（`filePath` 投递）**均非本次成因** —— 别名键一律被 repair 删除，故这是**删键**问题而非**投递**问题；「恒 fail-closed」「只带 `path` 被拒」两条事实陈述亦被 #4/#5 反证。

## What Changes

**A 组（机制面 · builder + oracle→critic）**

1. **B1 · 主修法：fail-closed 分支改为「可行动诊断」，判定不变**。
   - `lib/role-policy.ts` 新增 `diagnoseWriteTarget(input)`，返回**只含形状**：`kind`（`typeof`，`null` 单独归一）、`keys`（顶层键名，排序、**不 trim**）、`intentKeys`（**按 tool 计算**：`edit`→`oldString`/`newString`；`write`→`content`）、`pathKey { present, valueKind, nonEmpty }`。
   - `plugins/role-gate.ts` 拒绝文案改为：前缀 `role-gate[contract]:` + `input 类型` + 截断后的键列表 + **双成因提示**（① 调用方未提供 `path`；② 上游 repair 按 `additionalProperties:false` 删除了别名键）+ 一句固定措辞「请改用 `path`」。
   - ⚠ **文案是提示、不是断言**（根因依赖插件注册顺序，顺序一变断言即假）；⛔ **不得出现**字面量「工具契约变更」；⛔ **只报键名不报值**，且**键名同样不可信**（LLM 控制）⇒ 截断（键数上限 + 每键长度上限 + 去控制字符/换行）。
2. **不扩充路径键词表**（并在注释写死理由）：键词表是**开集**（现场已见 `file_path`/`filePath`/`file`），且键在门控之前已被删除 ⇒ 扩充永远追不上。
3. **契约守卫换判据**：上一版 §3「宿主声明键 ⊆ 候选键集」**恒绿**（`path` 本就在候选集）⇒ 改为「repair 之后 `Object.keys(input)` 不含该别名键」，并附红证据。
4. **（可选，默认不做）两类错误前缀**：仅在存在**外部消费者解析前缀**时才做；否则视为接口美化 ⇒ 本提案不为其单列 AC。

**C 组（治理面 · architect 可写）**

5. **D5 只新增两项**（`shell` 写盘已在 D5①，**不重复登记**）：Code Mode `Bun.file`/`Bun.write` + `path` 全局；`patch` 工具（入参只有 `patchText`，见 `packages/core/src/tool/plugin/patch.ts:22-28`，且不在 `WRITE_TOOLS = {edit, write}`）。按 **V13** 三处登记（ADR + 测试注释 + `docs/MULTI-AGENT-DESIGN.md`）。
6. **文档更正**：`plugins/role-gate.ts:52-53` 的注释（「宿主字段名是 `path`（层 2 e2e 实测）」——该实测只对 `path` 形态成立，此前被误登记为普遍事实）与 `lib/role-policy.ts` 的 `extractWriteTarget` 注释（补「键集有先天上限，不能靠多收键修掉误拒」）。

**跨仓项 B2（不属本仓可控 · 只登记）**

7. **上游把路径别名归一到 `path`**（⚠ **不是**「不删键」、**不是**「放开 `additionalProperties`」—— 那两样只会把错误从门控挪到工具层，`{file_path}` 仍然失败，因为 `edit` 的 schema `required` 含 `path`）。
   - 落法：`scripts/check-upstream-anchors.sh` 增**独立证据快照 + 人工复核清单**（⛔ 不用 grep 钉「删键行为」，那会误报或恒绿）；缺仓用 `--require-src` 退 **3**；「全绿」定义改为「rc=0 **且** 实际命中锚点数 ≥ N」。
   - ⛔ **本提案不承诺可用性**：若上游不做归一，`file_path` 调用仍会失败（且本应失败）。

**明确不做（Non-goal）**

- ⛔ 不把「解析不到就放行」当兜底 —— fail-closed 不动；
- ⛔ 不扩充路径键词表；⛔ 不为 `patch`/`execute` 写正则取路径；
- ⛔ 不改 `evaluateWrite` / 路径归一 / 治理面双命中逻辑；
- ⛔ 不在 `prompts/**` 里教 agent「`edit` 要带 `filePath`」；
- ⛔ 不在本仓改宿主源码。

## Acceptance

### A 组 · 诊断改进（机制面）

- [x] **A1 判定矩阵不变式（最关键的闸）**：对 `path` / `file_path` / `filePath` / `file` / `filepath` / `{}` / `null` / 数组 / stringified / `path`+别名 / `path:""` / `path:123` 逐项，**allow/deny 与改动前逐项相同**（B1 = 纯诊断，判据不许动）。
- [x] **A2 文案字面判据**：拒绝文案**必须包含** `role-gate[contract]:`、键列表、指向 `path` 的固定措辞；**不得包含**字面量「工具契约变更」。
- [x] **A3 不泄值 + 键名消毒**：断言文案**不含** `oldString`/`newString`/`content` 的任何内容片段；键名含换行/控制字符/超长时被截断且不注入。
- [x] **A4 判定性覆盖（实施期修正）**：⚠ **本条原文写错了层级** —— 原写「`{file_path}` 与 `{filePath}` 各一例（判别性用例）」。实施期由 **AC-A1 判定矩阵不变式**逼出：`extractWriteTarget` **收** `file_path`/`filePath` ⇒ 别名键**在被 repair 删掉之前**是 **allow 面**；门控实际看到的是**删键后**的 `{oldString,newString}`（= 与「模型压根没给路径键」**形状不可区分**）⇒ **hook 级不存在别名键的判别性用例**。⇒ 改为：**判别性事实落在单元级**（`extractWriteTarget({file_path})` **接受** ⇒ 问题不在我们的键词表，在上游删键）；hook 级矩阵按**到达门控时**的形状（= repair 之后）枚举，并**单独分组**标注 `file`/`filepath`/`{}`/stringified **不具判别力**（门控先天不收）。
- [x] **A5 诊断自身不抛**：`input` 为 `null`/`undefined`/数组/`Date`/class 实例/`Proxy` 时，诊断层不得抛错（否则会替换掉 `contract` 文案，变成新的不可读错误）。
- [x] **A6 无副作用**：`read`/`patch`/`shell` 不产生 `contract` 类错误；`{path}` 调用不触发诊断；**ledger deny 行数不变**（B1 不改变留痕）。
- [x] **A7 既有用例不受影响**：已 grep 确认 `tests/role-gate-plugin.test.ts` **无一处**断言该错误文案 ⇒ 改文案不破既有断言（实施者不必改一堆用例）。
- [x] **A8 `write` 对称覆盖**：至少一条 `write` 证据（现场或 hook 级），否则「`edit`/`write` 同病」仍是推断。
- [x] **A9 契约守卫有判别力（实施期修正）**：⚠ **本条原文形态不可实现** —— 用 grep 钉上游「删键**行为**」极易误报/恒绿（oracle 同一判断）⇒ 改为**三件可机判/可复核**的载体：① **AC9 派生断言**（ADR D5 段枚举条数 == 守卫 `EIGHT.length` ⇒ ADR 增删免宣称项而守卫未同步 ⇒ 必红）；② **上游证据快照 + 人工复核清单**（`docs/upstream-role-gate-alias-evidence.md`，按**行为**判定、钉上游 `9cd59d91e3`）；③ **缺仓可机判**（`--require-src` ⇒ rc=3，用例 `tests/check-upstream-anchors.test.ts`）。（原「构造一个会被 repair 删掉的键形状 ⇒ 守卫必须红」**无法在本仓实现** —— 上游源码不在本仓 ⇒ 改用上述载体，理由记在审稿报告。）

### D 组 · 跨仓（B2）

- [x] **D1 行为快照 + 变更条件**：`{file_path}` 的 `edit` **当前被拒**这一用例，标为「行为快照」；**B2 归一落地后允许翻绿**（不得写成永久硬要求）。
- [x] **D2 SKIP 可机判**：缺仓 ⇒ `--require-src` 退 3，**不算一致**；⛔ 不得靠 rc=0 混过。

### C 组 · 文档与登记（治理面）

- [x] **C1** D5 两项 + **V13 三处登记**（ADR / 测试注释 / `docs/MULTI-AGENT-DESIGN.md`）。
- [x] **C2 rollback 锚点同步**：`.rddf/rollback/governance-paths-config.json` 内嵌 `plugins/role-gate.ts` 的 find 锚点须与改后源码逐字匹配，并按 `proving → active` 更新（已核实该文件含 3 条 `plugins/role-gate.ts` 锚点）。
- [x] **C3 孪生提案收尾**：`/workspace/main/rdd-workflow/.rddf/improvements/fix-role-gate-edit-target-parse-fail-closed.md` 头部标 `superseded by`（指向本文件）或删除。

### 门

- [x] `bun test tests/` 与 `bash scripts/check-upstream-anchors.sh` 全绿；机制面（`plugins/**`/`lib/**`）改动走 **oracle → critic**。

## 边界用例清单（实施者不得自行发挥）

| `input` | 期望 |
|---|---|
| `{path, oldString, newString}` | 允许（既有行为） |
| `{path, file_path, oldString, newString}` | **允许**，且**不产生诊断噪音**（别名被删但 `path` 存活） |
| `{file_path, oldString, newString}` | 拒绝 + 诊断（intentKeys 命中，pathKey.present=false） |
| `{filePath, oldString, newString}` | 同上 |
| `{file, oldString, newString}` | 拒绝 + 诊断（属第 3 类，非判别性） |
| `{path: ""}` / `{path: 123}` | 拒绝 + 诊断，**且 pathKey.present=true**（文案必须能区分「缺失」与「存在但不可用」） |
| `{"oldString":…}`（无 newString） | 拒绝 + 诊断 |
| stringified JSON / `null` / `[]` / `{args:{path}}` | 拒绝；**诊断不抛**；深层包装登记为「不属于本缺陷，仅拒」 |
| `{}` | 拒绝 + 诊断（无 intentKeys ⇒ 文案走"无写意图"分支） |

## Capabilities

- ✅ **本仓侧**：误拒**可诊断**（形状 + 双成因 + 下一步）· 契约守卫**有判别力** · 键词表扩充这条被**明确否定**，避免重复投入 · 杀掉一条恒绿守卫（恢复对门控测试的信心）。
- ⛔ **不承诺**：宿主侧修复（B2 跨仓）· `patch` / Code Mode / shell 写盘的路径门控（不可按路径判，只能登记）· **`file_path` 调用恢复可用**（见 §Impact ①）。

## Impact

- **① 净收益有限（须明说）**：B1 **只改可诊断性**，`file_path` 等别名键调用**照样失败**（且本应失败）。**不得**把本提案读作「`edit` 会恢复」；真正恢复可用性需要上游归一（B2），不在本仓可控范围。成本转嫁给运行时 agent（失败后仍需自行换用 `path`）—— 本提案**不**通过 `prompts/**` 教学来分摊这部分，属已承认的残留。
- **② 审查面扩大**：D5 新增两项免宣称；新增免宣称本身就是一次宣称 ⇒ 须与 ADR 同批审（⛔ 不得先改代码后补 ADR）。
- **③ 责任转移（明说）**：D5 登记的本质是把该绕过面**降级为已宣称边界**，**不等于**「问题已处理」。审稿人不得据此判定绕过面已安全。
- **④ 守卫面**：新锚点若在上游源码缺失时误判 PASS，会把漂移重新藏起来 ⇒ SKIP 语义与 `--require-src` 退 3 必须写进守卫注释与 AC。
- **⑤ 未登记的降级路径**：`edit` 被拒后模型常见降级是「`write` 整文件覆盖」或「shell 追加」；前者丢 diff 语义、后者本身就在 D5① 的免宣称里。本提案**只登记**，不处理。
- **⑥ 重复投入**：rdd-workflow 孪生提案的根因假设已证伪 ⇒ 按 AC-C3 收尾，避免两份并存。
