# delegation-matrix-fill-semantics — 委派矩阵填充语义双轴化（权限 / 流程）

> **来源**：`.rddf/improvements/delegation-matrix-fill-semantics.md`（planner 产出；metis 1 轮已处置）。
> **判据真源**：该 improvement 的 `## Acceptance` 段；本文件 `## 验收标准` 做 **AC 编号一一对应映射**（判据正文不重复抄写）。
> **执行路径**：常规 change —— 改 `docs/MULTI-AGENT-DESIGN.md` 的矩阵 / 自声明 / ASCII 图，并新增 `tests/config-guards.test.ts` 断言 ⇒ **治理面** ⇒ oracle（`审查域: 治理面`）→ critic。
> ✅ **依赖已满足**（2026-12-16 复核）：`librarian-delegate-contradiction` 已于 2026-11-23 归档；配置真值 `librarian.permission.subagent = { "*": "deny", "explore": "allow" }`。
> ⚠ **行号会漂移**：improvement 写的 `:660` / `:630` / `:641-642` 在 2026-12-16 对应 `docs/MULTI-AGENT-DESIGN.md` `:634`（自声明）/ `:604`（ASCII 图）/ `:616` 起（矩阵表）—— 实施时**按字面检索**，不以行号为锚。

## Why

`docs/MULTI-AGENT-DESIGN.md` §3.1 委派矩阵自声明「本矩阵只回答「允许调谁」」——即**权限语义**。但实测填充规则**三轨并存**：

| 格 | 填的什么 | 机器层真值（`permission.subagent`） | 判定 |
|---|---|---|---|
| `build → general` | `✅` | `build` = `"allow"`（全量） | 按权限 ✅（一致） |
| `build → plan-worker` | `✅` | 同上 | 按权限 ✅（一致） |
| `plan → plan-worker` | `✅` | `plan` = `"allow"`（全量） | 按权限 ✅（一致） |
| `plan → context-builder` | `❌` | `plan` = `"allow"` ⇒ 权限上可调 | 按**流程**填 |
| `librarian → explore` | `✅✅（本地搜索）` | `librarian` = `"deny"`（立项时；现为白名单） | 与机器层相反（已由 `librarian-delegate-contradiction` 裁决为 A1） |

⇒ 同一个 `✅` 有时表示「权限允许」、有时表示「流程会用」；同一个 `❌` 有时是「机器拒绝」、有时是「机器允许但流程不用」。

**同文档还有一处直接矛盾**：ASCII 拓扑图写「general (subagent, 独立分支，**不能被任何 agent 调**，也不能调别人)」，而矩阵 `build → general = ✅`、`plan → general = ✅✅（优先）`。

**后果**：读者无法从矩阵推出「能不能调」；agent 据矩阵做派发决策会误判；不同审查者对同一格给出相反结论（语义歧义已实际发生）。

## What Changes

1. **矩阵改成双值格**（推荐形态，最小结构改动）：`权限/流程`，例如 `✅/✅`、`✅/—`（权限允许但流程无消费者）、`❌/—`（机器拒绝）。
   - 表头下一行给图例：`✅ = 允许 · ❌ = 拒绝 · — = 无消费者（流程上不使用）`
   - `plan → context-builder` ⇒ `✅/—`（旁注说明「流程上只由 build 调」）
   - `build → plan-worker` ⇒ `✅/—`（旁注说明「流程上只由 plan 派」）
   - `librarian → explore` ⇒ `✅/✅`（`librarian-delegate-contradiction` 已采纳 A1：配置白名单放开 `explore`）
   - `front` / `build` / `plan` 是 `mode: "primary"` ⇒ 宿主 `subagent` 拒绝 ⇒ 这三列权限轴恒 `❌/—`
   - `build → general` ⇒ `✅/✅`（流程消费者见 §3.2 场景表；`prompts/general.md` 亦以 build 为调用方）；`plan → general` ⇒ `✅/—`
2. **自声明改写**：把「本矩阵只回答「允许调谁」」改成「本矩阵给**两轴**：`权限`（= 能否经 `subagent` 工具实际调用：`permission.subagent` ∧ 目标 `mode !== "primary"` ∧ 目标 `!hidden`，可机检）+ `流程`（= 在 **subagent 通道内**是否有消费者，指到对应 prompt 段 / §3.2 场景表）」。
3. **修正 ASCII 拓扑图 + 同名消歧行**：general 那句与矩阵二选一 ⇒ 改图（矩阵改成 `❌` 与守卫 AC4 冲突，故改图）；§2.8「同名消歧」行同口径。
4. **加机检断言（落点写死 `tests/config-guards.test.ts`）**：解析矩阵的**权限轴** ↔ 配置 `permission.subagent` ∧ 目标 `mode !== "primary"` ∧ 目标 `!hidden`；**权限轴逐格严格相等**（允许的只是**流程轴**取 `—`：权限 ✅ 时流程可为 `✅` 或 `—`），其余不一致 ⇒ 红。
   - 落 `tests/` 不落 `scripts/` —— 只有落 `tests/` 才在 `bun test` 闭环内。
   - **解析必须两处都闭集化**：**位置闭集**（表头行 == 闭集字面，含 `plan-worker` 列；每行行首标签 ∈ 同一闭集）+ **格值闭集**（格值正则 `/^(✅|❌)\/(✅|—)$/`；新矩阵不设 `✅✅` 例外）。
   - 备选（更彻底，若位置解析仍显脆）：给矩阵加**机读锚注释**（仿 `role-class-write-set` 标记），把权限轴写成一格一块的机读投影，去掉 markdown 结构解析。

**oracle 治理面审查处置（2026-12-16，判定 BLOCK）**：

- F1（primary 目标）：权限轴口径改为「`permission.subagent` ∧ 目标 `mode !== "primary"`」⇒ `front` / `build` / `plan` 三列恒 `❌/—`；补 `plan → build` 走 `delegate` 的对称旁注。
- F2（general 流程轴矛盾）：采「§3.2 场景表是消费者」读法 ⇒ `build → general = ✅/✅`、`plan → general = ✅/—`；删除「general 流程上不用」的绝对表述（ASCII 图 / 同名消歧行同步）。
- F3（判据）：AC2 去掉 `✅✅` 白名单、流程轴收窄为 `✅|—`；Capabilities 的流程轴 MUST 降级为「人工核对 + 闭集形状机检」。
- F4（残余）：`:551` 行号引用改指「v1.2 变更注」；补 `title` 不列入矩阵的说明。

**备选方案（已排除）**：

| 方案 | 内容 | 为什么不选 |
|---|---|---|
| D2 | 统一按**权限**填 + 流程限定全移旁注 | 会让 `plan → context-builder` 从 ❌ 变 ✅；旁注承担 5 条以上限定 ⇒ 旁注变成第二套矩阵 |
| D3 | 统一按**流程**填 + 旁注标「权限上可调」 | `build → plan-worker` 要变 ❌，与守卫 AC4c（可派者集合 == `{build, plan}`）直接矛盾；已否决 |
| D4 | 删掉矩阵，只留 ASCII 图 | 图无法表达 11×11；且矩阵是 agent 的可查表 |

## 验收标准

> 判据正文真源见 `.rddf/improvements/delegation-matrix-fill-semantics.md` 的 `## Acceptance` 段；本表 AC 编号与之一一对应。

- [ ] **AC1** 矩阵每一格的**权限轴**都能由 `permission.subagent` **∧ 目标 `mode !== "primary"` ∧ 目标 `!hidden`** 机检复现（`tests/config-guards.test.ts` 断言；primary 目标列恒 ❌ —— 宿主 `subagent` 工具对 primary agent 直接拒绝，见 `docs/adr/ADR-plan-multi-session-collaboration.md` 前置事实①）；**权限轴逐格严格相等**（允许的只是**流程轴**取 `—`：权限 ✅ 时流程可为 `✅` 或 `—`）；推导逻辑覆盖配置三种形态（字符串 `"allow"` / 字典白名单 / 字符串 `"deny"`；`ask` 等非 `allow` 取值按 ❌ 计 —— 当前配置无此类取值）。
- [ ] **AC2** 解析**位置**与**格值**都闭集：表头行 == 闭集字面（含 `plan-worker` 列）、每行行首标签 ∈ 闭集、格值匹配 `/^(✅|❌)\/(✅|—)$/`（新矩阵不设 `✅✅` 例外；旧 `✅✅` 格已按双轴拆开）。**流程轴只取 `✅` / `—`**：`—` = 无消费者（流程上不使用）；不引入流程 `❌`。
- [ ] **AC3** 自声明文本**含字面** `权限` 与 `流程`（双轴）；不再含「只回答「允许调谁」」这一单轴表述。
- [ ] **AC4** ASCII 图**不再含字面** `不能被任何 agent 调`。
- [ ] **AC5** `librarian → explore` 格的权限轴 == 配置推导结果（由 AC1 的机检断言覆盖，不单独判）。
- [ ] **AC6** `bun test tests/` 全绿。

## Out of Scope

1. **不改 `opencode.jsonc` 的 `permission.subagent`**：机器层真值已由 `librarian-delegate-contradiction` 定下。
2. **不改任何 `prompts/**`**：流程轴只引用既有 prompt 段落，不新增流程。
3. **不新增 `scripts/` 解析脚本**：守卫落 `tests/config-guards.test.ts`。
4. **不顺手同步矩阵之外的文档**（如 §2.3 卡片等）：如发现直接矛盾，另记 backlog。

## Capabilities

- **MUST**：任一格的两个轴都能追溯到一个真源 —— **权限轴可机检**（配置 `permission.subagent` ∧ 目标 `mode`）；**流程轴**指名到 prompt 段 / §3.2 场景表（人工核对项；闭集形状由 AC2 机检，不设文本守卫）
- **MUST NOT**：保留「同一符号两种语义」的双轨填充
- **MUST NOT**：用旁注替代矩阵的第二轴（旁注只解释，不承担判据）

## Impact

- **影响面**：`docs/MULTI-AGENT-DESIGN.md` §3.1 矩阵 + ASCII 图 + 自声明；`tests/config-guards.test.ts` 新增断言（治理面必审）。
- **审查**：治理面 ⇒ **oracle → critic**（改表格行 + 自声明 + 改守卫）。
- **回滚**：纯文档 + 一条守卫；`git revert` 即可。
- **风险**：双值格会略微降低可扫读性 —— 用图例行 + 旁注补偿。
  **退路（须满足条件才可走）**：若**双值格在 oracle/critic 双审中被判定「不可读」**，才退到「只把 `plan → context-builder` 改为 `✅/—` 并在该格注明『已知例外』」。
  ⚠ 该退路**只在上述条件成立时才允许** —— 否则它会变成「用旁注替代第二轴」，与 D2 的排除理由冲突。
