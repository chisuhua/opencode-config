# 审稿记录 —— role-gate-contract-diagnosis（契约类拒绝可行动诊断 + D5 八项登记）

> 载体：`openspec/changes/role-gate-contract-diagnosis/`（AC 面）+ improvement
> `.rddf/improvements/role-gate-edit-tool-contract-drift.md`（已批准·待实施 → 已实施）。
> 决策真源：`docs/adr/ADR-role-aware-permissions.md` **D2 / D5 / V13**。
> 审查链：**oracle 1 轮（治理面）→ critic 1 轮（build + arch 档）**；oracle 的 BLOCK 全部闭合后进入 critic。
> 判定行：**治理面判定: BLOCK**（oracle，2026-12-01）→ 闭合后 **critic: APPROVE_WITH_CONDITIONS（mergeable: yes / scope_exceeded: false，0 BLOCKER）**。

## 1. oracle 1 轮（治理面）—— BLOCK 的闭合证据

oracle 的判定行 `治理面判定: BLOCK`，BLOCK **范围限 3 处治理文字**，机制面判为可接受。逐条闭合：

| # | oracle finding | 闭合 |
|---|---|---|
| 治理① | ADR D5⑧ + MAD 的「⛔ 不是待修缺陷」与「另立提案」自相矛盾；「无路径可判」只在 hook 入参层成立（宿主自己逐 hunk 解析路径 + `permission: "edit"`） | ADR D5⑧ / MAD / **测试注释**（V13 三处之一）三处同批改述为「**本 ADR 的范围选择**（从 `patchText` 自解析路径与宿主格式耦合、不可靠）+ 宿主侧 `permission: \"edit\"` 与逐 hunk 解析仍在，但**不是**本 ADR 的写门/租约」；「不是能力上限」 |
| 治理② | D5⑦ 的「以及 Code Mode 直接可达的**其它文件 API**」使「八项」变开集 ⇒ 计数守卫失去意义 | D5⑦ 删掉该括注；D5 段末补**独立总句**「本节列举**非穷尽**：凡不经 `edit`/`write` 的写盘路径一律不在门控内」⇒ **八项重新可计数** |
| 治理③ | 修订表把「收窄宣称面」写成「不改决策」⇒ 决策层措辞漂移 | 修订表改为「**宣称面收窄**（新增两项免宣称），门控语义不变」+ change 路径 + 审稿指针；并写明「**登记 ≠ 处理**」 |
| 代码① | 「下一步：把路径键改成 path」在成因①下无对象可改；且「形状不足以区分」漏掉了**调用方自知**与**事后取证** | 文案改为「判读两路」（① 调用方未给路径 ⇒ 本就缺 schema 必填 `path`，宿主也会拒；② 调用方确实给了路径 ⇒ 几乎必然是上游删键）+ **事后取证指引**（该 tool part 的 `state.input` 保留 repair 前的原始键）+ 下一步「用 `path` 提供目标路径后重试」 |
| 代码② | `intentKeys` 在**消毒后**的键名上判定 ⇒ `old\nString` 这类名字会自造「有写意图」假阳性 | 意图判定改在**原始**键名上做，显示用消毒后的名字（补用例） |
| 代码③ | 消毒面窄于宣称（只剥 C0+DEL ⇒ bidi 覆盖符 / U+2028/2029 仍可伪造新行或 RTL 伪装）；键名清单被 `join(", ")` 拼进方括号可伪造后续行外观 | 控制字符类扩到 `/[\p{Cc}\p{Cf}\u2028\u2029]/gu`；键名反引号替换为单引号；文案里键名**加反引号包裹** |
| 中等① | `input.path` 直取 ⇒ `get` trap 抛的 Proxy 会替换掉 contract 文案 | `input.path` 独立 try/catch 降级；AC-A5 补 `get` trap 用例 |
| 中等② | 先排序后截断会把 `path` 挤掉 | 截断顺序改「路径键 ∪ 意图键优先 → 其余按序 → 溢出指示」 |
| 中等③ | `--require-src` 无机判 ⇒ AC-D2 只是手工纪律 | 新增 `tests/check-upstream-anchors.test.ts`（rc=3 / 默认 rc=0 / 未知参数 rc=1） |
| 中等④ | 「新增项面缺失 ⇒ 红」是**全局红灯定时炸弹**；防假绿检查带假红面 | 缺失文案改为指向**载体归属**（归档后仍生效、只可移动不得删除）；防假绿检查**收窄**为「仅当六项面确实缺项时才报」（六项面齐全时，新增项面只是引用 `D5①` 不判红） |
| 低① | 证据快照缺锚定 SHA、行号当契约 | 钉上游 `HEAD 9cd59d91e3` + 声明「行号只作定位，判据是行为」+ **人工复核清单按行为判定** |
| 低② | `docs/CHANGELOG.md` 缺本批条目 | 已补 v2.94 条目 |
| 低③ | tasks.md 未认账 | §F1–F4 显式认账 |

**oracle 另提的替代路线处置**：走「并集」路线（替代方案 = 免宣称项改**机读真源**）⇒ 已按 oracle 建议**收窄**并集方案的两颗地雷，并把「机读真源」登记为待办（F3）。

## 2. critic 1 轮（build + arch 档）—— APPROVE_WITH_CONDITIONS

判定：**APPROVE_WITH_CONDITIONS** · `mergeable: yes` · `scope_exceeded: false` · **0 BLOCKER**。

critic 对三问 focus 的结论：D5 八项与 D2 自洽（不改变门控面，只是同一门控面边界内补登记盲区）；「判定不变」可证（`extractWriteTarget` 逐字未动 + AC-A1 矩阵 + 诊断只在拒绝分支调用 ⇒ 无行为分叉）；守卫改造的永久成本已如实登记且假红面已消除。

**SHOULD_FIX（2 条，已处置）**
1. `tests/role-exemptions.test.ts` 文件头仍写「能力边界 … 不是待修缺陷」⇒ 与 ADR 新口径相反（测试注释是 V13 三处登记面之一）⇒ 已同批改述为「本 ADR 的范围选择」。
2. ADR 的 **D2 矩阵**对 `shell` 有显式「不在」行、却对 `execute`/`patch` 沉默 ⇒ 单读 D2 容易当穷尽清单 ⇒ D2 表**补两行**（`execute` → D5⑦、`patch` → D5⑧），与既有 `shell` 行对齐。

**NITS（3 条，已处置）**
1. `event?.input ?? {}` 把 `null`/`undefined` 归一成 `{}` ⇒ `kind: "null"` 在接线层不可达 ⇒ 诊断改用**原始** `event?.input`（判定仍用归一后的 `{}`，**判定语义不变**）。
2. D5⑦ 把 `path` 全局列为「文件写盘」绕过面易被误读 ⇒ 措辞改为「`Bun.file`/`Bun.write` **及用于构造任意路径的** `path` 全局（`path` 本身不写盘，但可用于拼出任意目标）」。
3. `EIGHT` 硬编码与 ADR D5 枚举无耦合 ⇒ 新增 **AC9 派生断言**（ADR D5 段枚举条数 == `EIGHT.length`）⇒ ADR 增删免宣称项而守卫未同步 ⇒ 必红。

**critic 的验证建议**处置：`bun test tests/`（**1487 pass / 1 skip / 0 fail**）；`check-upstream-anchors.sh`（31/31、rc=0）与 `--require-src`（rc=3）均有**机判用例**；回滚清单演练在 commit #1 之后跑（清单在 **clone 出来的 HEAD** 上执行 ⇒ 演练前必然报锚点失配，属协议预期）；`patch.ts` 的事实前提已核实（`Input = {patchText}`，`permission: "edit"`）。

**critic 指出的既存漂移（范围外 ⇒ 记录不修）**：`docs/MULTI-AGENT-DESIGN.md` §2.8.8 的引言写「D9 表（**十六项**）」，而 D9 表实际已是 **18** 项（①–⑱）⇒ 计数漂移属**另一个机制**（commit-gate）的既有面 ⇒ 按「范围外历史遗留只记录不趁机清理」登记为 F5，**本批不改**。

## 3. 已登记不实现（F1–F5）

| # | 缺口 | 处置 |
|---|---|---|
| F1 | 本批诊断代码**无独立回滚载体**（`role-aware-permissions` 机制为 `exempt`）⇒ 回滚 `governance-paths-config` 后留拼接态 | 登记（CHANGELOG v2.94） |
| F2 | `role_gate_contract` 类拒绝**不落账**（发生在任何 `appendLedger` 之前）⇒ 事后只能翻 `session_part` | 登记；要落账须改 AC-A6 口径（本批**未**静默做） |
| F3 | 「AC 面并集」把「归档不可回改」的一次性约束变成永久守卫复杂度 | 登记为待办（替代路线 = 免宣称项改**机读真源**） |
| F4 | 收窄 `execute` 可实质缩小 D5⑦ 绕过面 | 登记为候选提案（属产品决策） |
| F5 | MAD §2.8.8 引言「十六项」与 D9 表实际 18 项漂移 | **范围外**（commit-gate 机制）⇒ 记录不修 |

## 4. 运行时 e2e 的 A/B 判定（`test_role_gate_runtime.bats` ⇒ fail，**非本批回归**）

本批改了 `plugins/role-gate.ts` ⇒ e2e-runtime 的触发表命中 `test_role_gate_runtime.bats` ⇒ 实跑**失败**。
⇒ 做了 **base A/B**（把机制文件还原到 base `e2eb59f3` 跑同一用例，再还原）：

| 版本 | RG-7（AC17）真后端不受门控 | RG-8（AC17）plan 主会话不参与门控 |
|---|---|---|
| **base**（`e2eb59f3` 机制文件） | ❌ **失败**（同一断言：`git status --porcelain -- src` 无新增） | — |
| **本批**（HEAD） | ❌ 失败（**同一断言**） | ✅ 通过 |

⇒ **既存失败，非本批引入**：① 失败断言是「`src/` 下没有新增文件」，**不是**门控错误 ——
`rg7.json` 里 **零** `role-gate` 命中 ⇒ 该用例的 `! grep -q 'role-gate'` 断言**通过** ⇒ 后端写没落地的原因在
**门控之外**（模型行为 / 宿主写工具层）；② 本批**逐字未改抛错条件**（`extractWriteTarget` 返回 null 才抛），
且新文案仍以 `role-gate[contract]:` 开头 ⇒ 断言的命中与否前后**必然一致**；③ 触发它的是**本批改了 `plugins/role-gate.ts`**
⇒ 该用例**首次被本地触发器跑到**（CI 里 runtime 用例全部 skip ⇒ 这类失败对 CI 不可见）。
⇒ **处置**：登记为 F6（跨仓；建议在 e2e 仓把 RG-7 进 `tests/KNOWN_FAILURES.txt` 或修用例本身），**本批不改 e2e 仓**。

## 5. 机械载体

- 判定矩阵不变式：`tests/role-gate-plugin.test.ts`（AC-A1）
- 诊断单测：`tests/role-policy.test.ts`（形状 / 消毒 / 不抛 / 键数上限 / 原始键意图判定 / 路径键优先 / 判别性事实）
- 免宣称守卫：`tests/role-exemptions.test.ts`（八项 + 并集 + 防假绿 + AC9 派生断言）
- 跨仓判定机判：`tests/check-upstream-anchors.test.ts`（`--require-src` ⇒ rc=3）
- 上游证据 + 人工复核清单：`docs/upstream-role-gate-alias-evidence.md`
- 回滚清单：`.rddf/rollback/governance-paths-config.json`（`find` 锚点内嵌 import 行 ⇒ 机制改动后必然失配 ⇒ 已同步；两段式：`proving` → 演练 → `active`）
