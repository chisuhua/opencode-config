# 验收报告：role-gate-contract-diagnosis

| 字段 | 值 |
|---|---|
| 日期 | 2026-12-05 |
| 角色 | verifier（只验不改） |
| 判据来源 | `.rddf/improvements/role-gate-edit-tool-contract-drift.md` §Acceptance（A1–A9 / C1–C3 / D1–D2）—— 由 `openspec/changes/role-gate-contract-diagnosis/proposal.md:30` 显式指向为唯一真源 |
| 验收路径 | **本地验收**（1–5 步）—— `rddf rdd-verify --dry-run` 返回 `No eligible changes to verify (empty queue)`（无 `.rddf/state/iteration.json` ⇒ P3 archive gate 信号不可得）⇒ 按 `prompts/build.md` §verifier 产出契约「未命中 ⇒ 走本地验收」 |
| 结论 | **14/14 AC 全部通过**（A1–A9 / C1–C3 / D1–D2，逐条工具证据见下）；**归档前另有 1 项阻塞**（见 §五） |
| 已用轮次 | 1 |

---

## 一、逐条判定

### A 组 · 诊断改进（机制面）

| AC | 判定 | 证据 |
|---|---|---|
| **A1** 判定矩阵不变式 | ✅ PASS | ①判定入口逐字未动：`plugins/role-gate.ts:59` `const filePath = extractWriteTarget(input)` + `:60` `if (!filePath)` 为唯一抛错条件 —— `git diff 6b7e1e9..HEAD -- lib/role-policy.ts` **输出为空**（`extractWriteTarget` 本体零改动）②`git diff 6b7e1e9^..6b7e1e9 -- lib/role-policy.ts` 中无 `extractWriteTarget` 函数体改动（仅新增 `diagnoseWriteTarget` 与其注释）③矩阵快照用例 `tests/role-gate-plugin.test.ts:267`「AC-A1 判定矩阵不变式：allow/deny 逐项与改动前快照一致」覆盖 12 种到达门控时的形状（`path`/`filePath`/`file_path` 三键 + `path`+别名 + `write` 允许面；无路径键 / 无路径键+content / `path:""` / `path:123` / `file` / `filepath` / `{}` / 字符串化 / `null` / `[]` 拒绝面）④**反向实证**：诊断只在 `if (!filePath)` 分支内调用 ⇒ 允许面不经过诊断代码 ⇒ 无行为分叉（critic §1 同款论证） |
| **A2** 文案字面判据 | ✅ PASS | ①`plugins/role-gate.ts:82` 抛错文案首行含 `role-gate[contract]:` + 键列表 + 指向 `path` 的下一步 ②全仓 `grep -rn "工具契约变更" plugins/ lib/ tests/` 命中 3 处：`:58` **注释**（「且**不得**把原因归为「工具契约变更」」）、`tests/role-gate-plugin.test.ts:299` 用例名、`:314` `expect(message).not.toContain("工具契约变更")` ⇒ **无残留文案**（注释与断言本身是判据载体，非文案） |
| **A3** 不泄值 + 键名消毒 | ✅ PASS | ①不泄值：`tests/role-gate-plugin.test.ts:328` `expect(message).not.toContain(secret)` ②消毒：`lib/role-policy.ts:403` `DIAG_CONTROL_CHARS = /[\p{Cc}\p{Cf}\u2028\u2029]/gu`（含 bidi 覆盖符 U+202E/U+2066-2069 与行/段分隔符 U+2028/U+2029）+ `:411` 反引号替换 ③用例 `:341` `expect(message).not.toContain("evil\nkey")`（含换行的键名不被注入） |
| **A4** 判定性覆盖 | ✅ PASS | ①钩子级矩阵按「到达门控时」形状枚举（`tests/role-gate-plugin.test.ts:267`），`file`/`filepath`/`{}`/字符串化**单独成组**标注不具判别力（`:262` 注释明示）②单元级判别性事实：`tests/role-policy.test.ts:523` `diagnoseWriteTarget({file_path: "/a/b.md", ...}, "edit")` 验证别名键被识别为写意图键 ③该 AC 的「实施期修正」形态与 improvement §Acceptance A4 修订后文本一致（判别性事实落在单元级） |
| **A5** 诊断自身不抛 | ✅ PASS | `tests/role-policy.test.ts:559` `diagnoseWriteTarget(null, "edit").kind === "null"`、`:560` `undefined` ⇒ `kind === "undefined"`、`:566`「诊断自身不抛：Proxy(ownKeys 抛) ⇒ 降级为空键列表」、`:589`「AC-A5 诊断自身不抛：`get` trap 抛的 Proxy ⇒ pathKey 降级为「不存在」而非抛错」⇒ 形状覆盖 null/undefined/数组/Date/class 实例/Proxy |
| **A6** 无副作用 | ✅ PASS | `tests/role-gate-plugin.test.ts:384`「AC-A6 无副作用：contract 分支不留痕（ledger 行数不变）且非写类工具不触发 contract 错误」—— 覆盖 read/patch/shell 不产生 `contract` 类错误（`:389` 注释）+ `{path}` 调用不触发诊断 + ledger deny 行数不变（B1 不改变留痕） |
| **A7** 既有用例不受影响 | ✅ PASS | `grep -rn "工具契约变更" tests/` 仅命中 AC-A2 用例自身（`:299` 用例名 + `:314` 断言）⇒ 无既有断言依赖该文案 ⇒ 改文案未破既有断言 |
| **A8** `write` 对称覆盖 | ✅ PASS | `tests/role-policy.test.ts:532` `expect(diagnoseWriteTarget({ content: "c" }, "write").intentKeys).toEqual(["content"])` + `:533` 对照 `"edit"` ⇒ `intentKeys` 为 `[]`（键词表按工具分流）⇒ `write` 有独立证据，非从 `edit` 推断 |
| **A9** 契约守卫有判别力 | ✅ PASS | ①**AC9 派生断言**（ADR D5 枚举条数 == 守卫 `EIGHT.length`）：`tests/role-exemptions.test.ts:452`「AC9 派生断言：ADR D5 的枚举条数 == 守卫的 EIGHT（防「八项」与 ADR 悄悄漂移）」—— **实跑 1 pass**；`EIGHT`（`:51`）= D5①–⑧ 共 8 项，ADR `:44-46` 实列 D5①/⑦/⑧ + `:89-93` D5⑧ 段 ⇒ 两侧均为 8 ②**上游证据快照 + 人工复核清单**：`docs/upstream-role-gate-alias-evidence.md`（4204 字节，2026-12-01）含 E1（`edit` schema `additionalProperties: false`，复现命令含 `console.log(JSON.stringify(Schema.toJsonSchemaDocument(...)))` —— **是证据复现命令，不是临时调试代码**）/ E2（`tool-input-repair` `:168-172` `repairObject` 的 `delete next[key]`）/ E3（hook 按注册顺序串行）/ E4（三仓 6 会话现场记录）+ §2 人工复核清单 + §3 与 `--require-src` 的关系；行号锚定上游 `HEAD = 9cd59d91e3`（`:8` 明示仅对该 commit 成立）③**缺仓可机判**：`--require-src` 缺仓 ⇒ **rc=3**（实测 `--src /tmp/opencode/nonexistent-src` ⇒ `ENV: 未找到上游源码…退出码 3`，实测 `rc=3`；默认口径 `rc=0`）；机判用例 `tests/check-upstream-anchors.test.ts` **实跑 3 pass** |

### D 组 · 跨仓（B2）

| AC | 判定 | 证据 |
|---|---|---|
| **D1** 行为快照 + 变更条件 | ✅ PASS | improvement `:143` 判据文本写明「`{file_path}` 的 `edit` **当前被拒**这一用例，标为「行为快照」；**B2 归一落地后允许翻绿**（不得写成永久硬要求）」；`:44` 记录 P0-5 处置「✅ **已改**：改为「行为快照 + 变更条件」」⇒ 判据强度未漂移（未写成永久硬要求） |
| **D2** SKIP 可机判 | ✅ PASS | `scripts/check-upstream-anchors.sh:10/14/19/21` 声明 `--require-src` 语义（`:21` 明写「3 = 环境不满足（仅 --require-src）：上游源码缺失 ⇒ **不算一致**」）；**实测** 缺仓 ⇒ `rc=3`、默认 ⇒ `rc=0` ⇒ ⛔ 未靠 rc=0 混过；机判用例 `tests/check-upstream-anchors.test.ts` 3 pass |

### C 组 · 文档与登记（治理面）

| AC | 判定 | 证据 |
|---|---|---|
| **C1** D5 两项 + V13 三处登记 | ✅ PASS | ①**ADR**：`docs/adr/ADR-role-aware-permissions.md:15` 修订表含「**2026-12-01**：D5「六项」→**八项** —— 追加 **D5⑦**…与 **D5⑧**…」+ `:44-46` 免宣称表列 D5①/⑦/⑧ + `:89-93` D5⑧ 完整段（含「⚠ **本 ADR 选择不做**（**范围选择**，不是能力上限）」）②**测试注释**：`tests/role-exemptions.test.ts:51` `const EIGHT = ["D5①",…,"D5⑧"]` + 文件头注释（`:58-59` 记「该面**只允许写新增两项**…⇒ 六项面缺失也判绿（假绿）⇒ 由 `AC8` 用例守卫」）③**主题文档**：`docs/MULTI-AGENT-DESIGN.md:545`「#### 2.8.7 免宣称八项（**防事故，不防绕过**）」+ `:549-556` 逐条 D5①–⑧（`:555` D5⑦、`:556` D5⑧ 含「⚠ 这是**本 ADR 的范围选择**…**不是**能力上限」）④**V13**：ADR `:199`「- [ ] **V13** **免宣称八项**在 AC + 测试注释 + 主题文档三处登记」；`prompts/build.md:197` 已同步「八项」提法 |
| **C2** rollback 锚点同步 | ✅ PASS | ①`.rddf/rollback/governance-paths-config.json` 内 `plugins/role-gate.ts` 的 **2 条** `find` 锚点**逐字命中当前源码**（实测 `edits[7]`/`edits[8]` 均 `True`）②两段式状态：`last_drill = {sha:"6b7e1e9…", at:"2026-12-01", result:"pass", content_hash:"dfe275d8…"}`；registry `governance-paths-config` = **`active`**（notes 记「2026-12-01：…已同步；撤 last_drill + 退 proving ⇒ 演练 PASS ⇒ 已回填 last_drill 并转回 `active`」）③**V8 新鲜度实测**：清单去掉 `last_drill` 后算哈希 = `dfe275d8…` == `last_drill.content_hash` ⇒ 清单内容在演练后**未再被实质改动** ⇒ 演练证据仍新鲜 |
| **C3** 孪生提案收尾 | ✅ PASS | 产品仓 `/workspace/main/rdd-workflow/.rddf/improvements/fix-role-gate-edit-target-parse-fail-closed.md` frontmatter `状态: 已取代（superseded by ~/.config/opencode/.rddf/improvements/role-gate-edit-tool-contract-drift.md）` + 正文首行「⚠ **本提案已被取代**（2026-11-30）—— **请勿按本稿实施**」⇒ 已收尾 |

### 门（回归）

| 判据 | 判定 | 证据 |
|---|---|---|
| `bun test tests/` + `bash scripts/check-upstream-anchors.sh` 全绿 | ⚠ **部分通过** | ①`bash scripts/check-upstream-anchors.sh` ⇒ `RESULT: OK（31/31 个语义锚点全部命中）`，`rc=0` ②本 change 相关三组测试 **91 pass / 0 fail**（`tests/role-policy.test.ts` + `tests/role-gate-plugin.test.ts` + `tests/role-exemptions.test.ts`）；`tests/check-upstream-anchors.test.ts` 3 pass ③**全量 `bun test tests/` 存在 1 条红**，归属与本 change **无因果关系**，详见 §五 |

---

## 二、与本 change 直接相关的回归（隔离复跑）

| 测试 | 结果 |
|---|---|
| `bun test tests/role-policy.test.ts tests/role-gate-plugin.test.ts tests/role-exemptions.test.ts` | **91 pass / 0 fail**（331 expect） |
| `bun test tests/role-exemptions.test.ts` | **25 pass / 0 fail**（107 expect） |
| `bun test tests/role-exemptions.test.ts -t "AC9"` | **1 pass / 0 fail**（A9① 派生断言） |
| `bun test tests/check-upstream-anchors.test.ts` | **3 pass / 0 fail**（D2 机判） |
| `bun test tests/config-guards.test.ts -t "AC10④"` ×8（单跑，无并发负载） | **8 绿 / 0 红** |
| `bash scripts/check-upstream-anchors.sh` | `RESULT: OK（31/31）`，rc=0 |
| `bash scripts/check-upstream-anchors.sh --require-src --src <不存在目录>` | `ENV: …退出码 3`，**rc=3** |
| `openspec validate role-gate-contract-diagnosis --strict` | `Change 'role-gate-contract-diagnosis' is valid`，rc=0 |

---

## 三、遗留清扫复核

对本 change 触及的全部文件扫 `TODO|FIXME|XXX|HACK|console.log|debugger|\.only\(|\.skip\(`：

- `lib/role-policy.ts`、`plugins/role-gate.ts`、`tests/role-policy.test.ts`、`tests/role-gate-plugin.test.ts`、`tests/role-exemptions.test.ts`、`scripts/check-upstream-anchors.sh` ⇒ **无命中**（干净）
- `docs/upstream-role-gate-alias-evidence.md:19` 命中 `console.log` ⇒ **不是遗留调试代码**：该行是 E1 的**上游 schema 复现命令本体**（`bun -e '…console.log(JSON.stringify(Schema.toJsonSchemaDocument(E.Input,{onExcessProperty:"error"}).schema))'`）⇒ 保留

⇒ **无遗留清扫欠账**。

---

## 四、登记与实物的偏差（不影响验收，如实登记）

1. **tasks.md C3 与 improvement C2 的锚点条数与实际不符**：两处都写「`plugins/role-gate.ts` 的 import 行内嵌在 find 里 ⇒ 必然失配」/「已核实该文件含 **3 条** `plugins/role-gate.ts` 锚点」，而清单中 `plugins/role-gate.ts` 的 `find` 锚点实为 **2 条**（另 1 条在 `tests/role-gate-plugin.test.ts`）⇒ 涉 role-gate 的锚点共 3 条，疑为「把测试文件那条一并计入」。**不影响判据**（C2 要求的是「锚点逐字匹配」+「状态按 proving → active 更新」，二者均已满足）⇒ **记录不修**（属叙述性计数偏差，非判据强度问题；改动它需触碰已归档 change 的说明文本，按「历史不回改」惯例不追改）。
2. **oracle BLOCK 的 3 处治理文字 + 3 处代码已全部在位**（逐条实证）：治理①（`ADR:91` patch 项「本 ADR 选择不做（范围选择），不是能力上限」）、治理②（`ADR:97`「本节列举**非穷尽**」总句）、治理③（`ADR:15` 修订表「宣称面收窄」）；代码①（`plugins/role-gate.ts:86`「事后取证：该 tool part 的 state.input 只保留**到达门控时**的形状」）、代码②（`lib/role-policy.ts:457` `intentRaw` 在**原始键**上判定）、代码③（`:403` 控制字符类）。

---

## 五、归档前阻塞项（**不属本 change 的缺陷，但会挡住归档提交**）

### 全量 `bun test tests/` 有 1 条红

```
(fail) 能力面写集对齐（class-write-scope-alignment 投影守卫）
       > AC10④：父篇 ADR 的 commit 必须是代码 commit 的祖先或同一 commit（父篇滞后必红）
```

**归属判定：与本 change 无因果关系。**

| 证据 | 内容 |
|---|---|
| 失败用例归属 | `tests/config-guards.test.ts:3045` `describe("能力面写集对齐（class-write-scope-alignment 投影守卫）")` ⇒ 判的是 **G3 机制**（`class-write-scope-alignment`），**不是** role-gate-contract-diagnosis |
| 判据对象 | `ADR_PARENT_REL = "docs/adr/ADR-backend-handoff-role-class.md"` + `lib/delegate-core.ts` ⇒ 本 change **未碰**这两个文件（`git show --stat 6b7e1e9` 无二者） |
| 失败形态 | **超时**，不是断言失败：`git log -1 -S<锚点>` 越过 per-call 预算 6000ms（`tests/helpers/real-repo-git.ts:25` `REAL_REPO_GIT_CALL_TIMEOUT_MS = 6_000`） |
| 成本实测 | 同一条命令重复 5 次：**2854 / 6039 / 1866 / 2188 / 2198 ms**（尾部越过 6s ⇒ 假红）；常态 ~2s |
| 历史增长 | 该 pickaxe 走 pathspec 全历史；全仓提交数 581（`git rev-list --count HEAD`）⇒ 成本随历史增长（已归档的 `config-guards-ac10-timeout-flake` 于 2026-11-19 把预算从 bun 默认 5000ms 提到 6000ms/用例级 20s，**当时**实测常态 0.18–0.29s、负载尾 5.0–5.1s ⇒ 6s 余量充足；**此后仓库增长到 581 提交，余量已被吃掉**） |
| 隔离复跑 | 本次**单跑该用例 8 次全绿** ⇒ 负载依赖，非确定性失败 |

**⇒ 处置建议（不挂在本 change 上）**：调整 `REAL_REPO_GIT_CALL_TIMEOUT_MS`（按 `docs/test-authoring.md`「触真实仓历史的守卫」口径调整预算常量，**不得改成吞超时**——那会让判据静默消失），或收窄该守卫的判据对象。**两条都属另立改进的范围。**

**对归档的影响**：`.rddf/commit-gate.json` 的 `verify_commands` = `["bun","test","tests/"]` + `["bash","scripts/check-upstream-anchors.sh"]` ⇒ 全量测试非 0 ⇒ **工具层验证门 fail-closed ⇒ 拒绝提交** ⇒ 归档 commit 在该红消除前**无法落盘**。

**本报告不代改**：调预算常量属机制面改动（`tests/**`），且 `tests/config-guards.test.ts` 属治理面路径（`.rddf/config/governance-paths.json` 清单内）⇒ 需 architect 落笔 + oracle → critic；且 verifier 角色**不改实现**（`ROLE_WRITE_POLICY.verifier.allow = [".rddf/reviews", ".rddf/state/verifier"]`）。

---

## 六、结论与路由

**验收结论：PASS（14/14 AC 通过）**，无一条需要回 builder 修实现。

| 项 | 结论 |
|---|---|
| AC 判定 | **14/14 PASS**（A1–A9 / C1–C3 / D1–D2），逐条工具证据见 §一 |
| 回归 | 本 change 相关 **91 + 25 + 3 pass / 0 fail**；anchors 31/31 rc=0；openspec validate valid |
| 遗留清扫 | **无欠账**（唯一 `console.log` 命中为证据复现命令） |
| 归档动作 | **受阻于 §五 的存量红**（与本 change 无因果）⇒ 归档 commit 需先处置该红，或走 `known_failures` 基线机制 |
| 建议路由 | ①先处置 §五 的 AC10④ 预算/收窄（另立改进，机制面 + 治理面需 oracle → critic）；②或在本仓 `commit-gate.json` 声明 `known_failures` 基线（ADR D10 机制，`lib/commit-gate.ts::matchKnownFailure` 已实现且要求「巡检载体」满足三条硬约束）；③二者择一后，本 change 即可归档 |

**失败分类：无 `implementation_gap`、无 `proposal_drift`**（两者均为 0 ⇒ 不需回 builder / planner）。§五 的红**不属本 change 的判据**，故不构成本 change 的 ac-fail。

**已用轮次：1**（本 change）。
