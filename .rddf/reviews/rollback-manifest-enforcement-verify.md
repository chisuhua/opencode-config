# rollback-manifest-enforcement —— 验收报告（M10 实现批）

> **性质**：builder 自带的**逐 change 验收**（角色内建的 verifier 面）。⚠ **未启用 `rdd-verifier` skill** —— 该 skill 的 canonical 前置「P3 archive gate 触发（`iteration.json` 里该 change 的 `status ∈ {in_worktree, completed}`、`tasks_done == tasks_total > 0`、未归档）」**不成立**：本仓无 `.rddf/state/iteration.json`（P0/P1 均打印「not in iteration.json」⇒ change 未登记）⇒ 按角色矩阵走**本地验收**（判据来源：proposal 的 `## Acceptance` 段 = AC1–AC9，逐条与 improvement 逐字节一致）。
> **实施位置**：worktree `/home/ubuntu/.config/opencode/.rddf/wt/rollback-manifest-enforcement`（分支 `openspec/rollback-manifest-enforcement`）。

## 1. 判据来源

| 优先级 | 来源 | 内容 |
|---|---|---|
| 1（用户） | 本次指令 | 「实施 M10 实现批对应 planner 已起草的 improvement（metis 已审）」 |
| 2 | `openspec/changes/rollback-manifest-enforcement/proposal.md` 的 `## Acceptance` | **AC1–AC9**（与 `.rddf/improvements/rollback-manifest-enforcement.md` 的 `## Acceptance` 段**逐字节相同**，ADR-0065 AC-2 由 P0 生成器保证） |
| 3 | 本次变更自身声明 | W1–W9 / S1–S9（proposal 的 `## What Changes` + `### 关键场景`） |
| 4 | ADR 的 Verification 章 | `docs/adr/ADR-rollback-manifest-enforcement.md` 的 V12 / V14 / V16 / V18（**决策前瞻判据**，经 ADR 元数据的 AC 映射对应到 AC1–AC9） |

**AC 计数**：9（AC1–AC9）。**已用轮次**：1。

## 2. 逐条判定

### AC1（M10 / V18 形状与必填）—— ✅ PASS

- **实现**：`lib/rollback-registry.ts` 的 M10 段（判别联合 + 键集闭集 + `evidence` 形状 + DAG）；`parseRegistry` 保留并校验顶层 `proving_review_epoch`。
- **证据**：
  - `tests/rollback-registry.test.ts` 的 `describe("M10 / V18（proving 债务结构化）")` —— 12 条用例覆盖：`proving` 缺债 / 非 `proving` 残留 / `kind` 非法 / `review_epoch` 非整数 / **未知字段** / `retirement_requires` 缺失·空·重复·自指·不存在 / **三节点成环** / `close_conditions` 越界·重复·缺 `upstream_retired`·**跨 kind 子集渗透** / `interlocked` 带 `retirement_requires`·`close_conditions≠["adr_decision"]` / `bootstrap` 缺 `since`·带 `retirement_requires`·`close_conditions≠["drill_pass"]` / 非 `bootstrap` 带 `since` / `evidence` 的 `./x`·绝对路径·目录·`adr_primary`·`registry.json`·不存在。
  - `bun test tests/rollback-registry.test.ts` ⇒ 全部用例 PASS（失败即红）。
  - 顶层 epoch 非法（非整数/0/负）⇒ `parseRegistry` 抛 `schema_invalid`（`describe("顶层 proving_review_epoch…")` 3 条用例）。
- **实测**：`bun scripts/rollback-registry.ts` ⇒ exit 0 / `PASS`。

### AC2（评审周期与名单精确相等）—— ✅ PASS

- **实现**：`lib/rollback-registry.ts::parseProvingReview` + `checkRegistry` 的「⑤ 评审周期」段。
- **证据**：`describe("M10 / V18（评审周期与名单）")` —— 9 条用例覆盖：三方精确相等（绿）/ epoch 三方不等 / 顶层 epoch 缺省 / 评审真源缺失 / 名单缺一条·多一条·kind 不一致 / epoch 注释重复·date 缺失·`2026-13-01` / 名单含 `bootstrap`·机制重复·行格式非法 / 空行·标题行·HTML 注释行容忍 / `bootstrap` 的 `since` 早于评审日期（同日放行）/ `bootstrap` 进名单 / **零债 ⇒ 评审文件与顶层 epoch 均可缺省 ⇒ 绿**。

### AC3（V16⑦ 退役顺序机判 + 清债）—— ✅ PASS

- **实现**：`lib/rollback-drill.ts` 的 V16⑦ 段（**独立** `ProblemKind` `retire_order_blocked`；校验在**任何** `e.state` 赋值/`delete` 之前；材料 = 应用前 registry）+ 转态 `delete e.proving_debt`。
- **证据**：`tests/rollback-drill.test.ts` 的 `describe("retire[] 退役顺序前置（V16⑦）")` —— 6 条用例：上游未 `retired` ⇒ 报 `retire_order_blocked`（且**不含** `retire_invalid`）/ `applyDrill` 抛且 **registry 字节未变** / 上游已 `retired` ⇒ 放行 / 同一 `retire[]` ⇒ 放行 / 转态清 `proving_debt` + 撤 `watch`/`manifest_ref` / 不挂债的条目不受影响。
- **真树实测**：G1 4 条 + G2 3 条如实报 `retire_order_blocked`（BSO 仍 `active` ⇒ 按设计不得退役）。

### AC4（碰撞 A 真树断言解耦，不放水）—— ✅ PASS

- **实现**：`tests/rollback-manifests.test.ts` 的真树用例改为「`structuralProblems()` 只滤 `retire_order_blocked` + `retireOrderBlockedScopeProblems()` 逐条校验放行范围」。
- **证据**：判别力用例 6 条反例 —— 路径不在 `registry.json` / 机制不在长期债集合 / 全部目标已 retired / **过滤放宽成忽略全部 problems ⇒ 结构问题仍在** / **部分**目标已 retired ⇒ 仍合法阻塞（∃ 量词，不假红）/ 全部已 retired ⇒ 真错配红。
- **实测**：`bun test tests/rollback-manifests.test.ts` ⇒ 58 pass / 0 fail；真树 7 条 `retire_order_blocked` 被逐条校验后放行（**非空集 ⇒ 非恒真**）。

### AC5（M5 / V12 收窄）—— ✅ PASS

- **实现**：`lib/rollback-registry.ts` 的 V12 段（`DEFAULT_VERIFY` **必含** + **每条** ∈ `{DEFAULT_VERIFY} ∪ allowlist`）+ allowlist argv 形态约束（`argv[0]` 白名单 / `bun` 第二 token / 禁内联执行（独立·粘连·`--eval=`·stdin）/ 须含存在的 `tests/`·`scripts/` 普通文件）。
- **证据**：`describe("V12（2026-12-27 第 9 轮收窄…）")` —— 8 条用例：非 `DEFAULT_VERIFY` 且未入白名单 ⇒ 红 / **入白名单但缺 `DEFAULT_VERIFY` ⇒ 仍红** / `DEFAULT_VERIFY` + 白名单并存 ⇒ 消 / `== DEFAULT_VERIFY` ⇒ 消 / verify 缺失 ⇒ V12+M5 双红 / allowlist 形状非法 ⇒ `parseRegistry` 抛 / **argv 形态 6 种反例 ⇒ 红** / argv 形态合法 ⇒ 消。
- **存量举证**（AC5 明写要求）：`.rddf/rollback/*.json` 共 **14 份**清单，逐份 `verify.commands` 实测**全部**为 `[["bun","test","tests/"]]`；`registry.verify_allowlist` **未设置** ⇒ 收窄后**零误红**。

### AC6（registry 数据迁移 + 评审文件对应）—— ✅ PASS

- **实现**：`.rddf/rollback/registry.json` 顶层 `proving_review_epoch: 1`；7 条 `proving` 各挂 `proving_debt`（G1 4 → `evidence:.rddf/reviews/rollback-g1-retirement-decision.md`；G2 3 → `evidence:.rddf/reviews/front-switch-governance-review.md`；全体 `kind:"upstream_consumer"` / `retirement_requires:["build-side-orchestration"]` / `close_conditions:["upstream_retired","adr_decision"]` / `review_epoch:1` / **无** `since`）。
- **证据**：`bun scripts/rollback-registry.ts` ⇒ `census: declared=0 unmanifested=1 proving=7 active=15 retired=0 exempt=6`（**与 AC6 要求的 `active=15 / proving=7 / exempt=6 / unmanifested=1` 一致**）+ `PASS`（exit 0）。
- 无旧 `close_conditions` 对象数组（`.rddf/rollback/debt/delegate-knowledge-delivery.json` 已删除）。

### AC7（碰撞 C 清理 + 指针）—— ✅ PASS

- **实现**：删除 `.rddf/rollback/debt/delegate-knowledge-delivery.json`（同一提交）；G2 清单 `delete[]` 去掉该路径；registry G2 三条 `notes`、G2 清单 `notes`、`.rddf/rollback/README.md:117` 的旧债指针改指 `registry.json` 的 `proving_debt`。
- **证据**：`grep -rn 'debt/delegate-knowledge-delivery' .rddf/rollback/ | wc -l` ⇒ **0**；全仓 grep 只剩**历史记述**（`front-switch-readiness.md` / `front-switch-governance-review.md` / `docs/CHANGELOG.md`）与本 change 自己的工件（improvement / plan / design / proposal）。
- **真树**：`bun test tests/rollback-manifests.test.ts` ⇒ G2 清单**不报** `missing_file`（`delete[]` 已同步）。

### AC8（测试与全量验证）—— ✅ PASS

| 命令 | 期望 | 实测 |
|---|---|---|
| `bun scripts/rollback-registry.ts` | exit 0 / `PASS` | exit 0 / `PASS` ✅ |
| `bun test tests/rollback-registry.test.ts tests/rollback-manifests.test.ts tests/rollback-drill.test.ts` | exit 0 | 164 pass / 0 fail ✅ |
| **非 drill 环境**（无 `ROLLBACK_DRILL_CHILD`）`bun test tests/` | exit 0 | **2280 pass / 1 skip / 0 fail** ✅ |
| `bash scripts/check-upstream-anchors.sh` | exit 0 | `RESULT: OK（31/31）` exit 0 ✅ |

⚠ **未**用钻量子进程掩盖：以上全量运行均在**无** `ROLLBACK_DRILL_CHILD` 的环境下执行；真树清单守卫（`tests/rollback-manifests.test.ts`）在同批运行中**未被 skip**。

### AC9（审查与原子批次）—— ✅ PASS

- **治理面审查链**：`lib/**`（机制面）改动经 **oracle（`审查域: 治理面`）** → **critic**。
  - oracle 第 1 轮：**BLOCK**（1 BLOCKER + 2 SHOULD_FIX + 2 NIT）—— 逐条处置见 §4。
  - oracle 第 2 轮（闭合复审）：见 §4 末尾。
  - critic：见 §4 末尾。
- **原子提交**：`registry.json` + `lib/**` + G2 清单/旧债删除/指针 + tests + `openspec/changes/**` + `.rddf/plans/**` + improvement 补段 **同一 commit**（显式 `git add <路径>`，**未**带入其它会话的未提交改动）。
- **不改 `tests/README.md`**：未改（`git diff --cached --name-only` 不含该文件）⇒ L2 清单 `rollback-manifest-enforcement.json:21` 的 `find` 锚点与 `last_drill` 均未受影响。
- **未把 A0 混入本批**：`.rddf/rollback/build-side-orchestration.json` **未改**。
- **不宣称 U14 已机判覆盖**：实现与 design §6 均显式声明 U14 语义面归评审。

## 3. 边界与错误路径

| 形态 | 覆盖 |
|---|---|
| `proving_debt` 键集拼错 | M10 未知字段 ⇒ 红 |
| `retirement_requires` 三节点成环 / 自指 / 指向不存在 / 重复 | M10 ⇒ 红（DFS 三色标记） |
| `evidence` 为 `./x` / 绝对路径 / 目录 / `adr_primary` / `registry.json` / 不存在 | M10 ⇒ 红 |
| 评审真源 epoch 重复 / date 缺失 / `2026-13-01` / 名单格式非法 / kind 越界 / 机制重复 | M10 ⇒ 红 |
| `verify_allowlist` argv：`bash -c` / `bun -e` / `sh -c` / 粘连形 / `--eval=` / stdin `-` / 目录当脚本 / 空数组 | `parseRegistry` 抛（空数组）或 V12 ⇒ 红 |
| `retire[]` 上游未退 | `retire_order_blocked` ⇒ `applyDrill` 抛且**零写入** |
| 手工 `proving→active` | 机器**只**判「残留 `proving_debt` ⇒ 红」，**不**加上游检查（归 U14）—— 与 ADR D5b「选项 1」一致 |

## 4. 审查记录（治理面 oracle → critic）

### oracle 第 1 轮（治理面）—— `治理面判定: BLOCK`

| finding | 级别 | 处置 |
|---|---|---|
| **F1** `upstream_consumer` 的 `close_conditions` 未卡 `{upstream_retired, adr_decision}` 子集 ⇒ `["upstream_retired","drill_pass"]` 零报错通过（**实证假绿**） | BLOCKER | **已修**：新增 `PROVING_CLOSE_CONDITIONS_BY_KIND`，越界判定**按 kind 取子集**；补负向用例（`kind=upstream_consumer` 带 `drill_pass` ⇒ 红） |
| **F2** `retire[]` 清债与评审名单同步在 runbook / design 未闭环（下一批执行必踩 M10 假红）；design 误写「或推进 epoch」 | SHOULD_FIX | **已修**（口径层）：`.rddf/rollback/README.md` 第 9 条 runbook 第①②步 + 评审真源书写格式纪律行；`design.md` §已知后果第 2 条（「**只推进 epoch 无效** —— 成员行必须同批移除」）。**未动评审真源文件本身** |
| **F3** 真树守卫放行范围校验用**全称**量词 ⇒ 多上游部分退役时假红 | SHOULD_FIX | **已修**：改为**存在**量词（`!rr.some(t => state !== "retired")` ⇒ 红）；补 2 条判别力 fixture；`LONG_TERM_DEBT` 过滤补 `state === "proving"` |
| **F4** allowlist argv 粘连形 / stdin 形残留绕过 | NIT | **已修**：`isInlineExecFlag` 覆盖独立 / 粘连（`-ctrue`）/ `--eval=` / stdin `-` |
| **F5** 评审真源格式防呆说明 + `Number("0x1")` / `Number("1e0")` 被当合法 epoch | NIT | **已修**：格式纪律写进 README（不改评审真源）；epoch 加 `/^\d+$/` 纯十进制校验 |

### oracle 第 2 轮（闭合复审）—— `治理面判定: PASS-WITH-NOTES`

**F1 BLOCKER 已闭合**（oracle 复核确认：`PROVING_CLOSE_CONDITIONS_BY_KIND` 与 ADR 一致；`kind` 非法先 `continue` ⇒ 取不到 `undefined`；新用例有真实判别力 —— 旧全集逻辑下 `["upstream_retired","drill_pass"]` 不触发任何「越界」报错）。**本轮新增 diff 未引入新 BLOCKER。**

oracle 留 2 条 note，逐条处置：

| note | 级别 | 处置 |
|---|---|---|
| **「全部长期债清零时评审文件可删除」措辞宽于代码与 ADR** —— 代码的豁免条件是「**零 `proving_debt`**」（含 `bootstrap`），不是「零长期债」 | SHOULD_FIX | **已修**：README 第 9 条 + design §已知后果第 2 条改为「全部 **`proving_debt`（含 `bootstrap`）**清零时才可删除评审文件并缺省顶层 epoch；**若仅剩 `bootstrap` 债 ⇒ 须保留**评审文件与**相等**的 epoch（成员名单可为空）」 |
| **allowlist argv 的短选项簇残留**（`["bash","-lc","true","scripts/x.sh"]` 与 `bash -c true` 同义 ⇒ 未被拦） | NIT（oracle 明示**不阻本轮**） | **不修**，理由：① oracle 定级 NIT 且建议**不要**用「单横线内任意位置含 c/e/p」的粗正则（会误伤带参数的合法短选项，如 `-r<module>`），彻底封死需**按解释器维护允许 flag 闭集**（另案工程）；② 结构兜底充分 —— `DEFAULT_VERIFY` **必含** + drill **执行全部**命令且任一非 0 即 break ⇒ 白名单命令只可能**追加**一条信号，**不能替代**全量套件；③ 已在 `lib/rollback-registry.ts::isInlineExecFlag` 的注释里**如实登记该残留**（不宣称已封死内联执行）。**另已补定向单测**：粘连形 `-ctrue` / `--eval=…` / stdin `-` 三类形态 ⇒ 红 |

另按 oracle 建议补齐：`0x1` / `1e0` / `+1` 三种非十进制 epoch ⇒ 红的定向单测；F3 的量词注释对齐（`∃` 口径）。

### critic（架构方向与关键决策）—— **APPROVE**（`mergeable: yes` / `scope_exceeded: false` / **0 BLOCKER** / 0 SHOULD_FIX）

critic 对三个 focus 的结论：① **判据与 ADR 一致** —— M10 / V18 / V16⑦ / M5 / V12 的实现逐字对应 ADR 第 9 轮（`:62` / `:67` / `:222` / `:228` / D5b `:123-133`）；U14 面**未偷加**机器检查（手工 `proving→active` 只判残留、`close_conditions` 只作声明集合）；**未放宽**（键集闭集 / 逐 kind 子集 / DAG / 三方精确相等 / 名单双向相等全是硬判据）；V12 收窄**未引入 ADR 未签批的新语义**（builder 的粘连形收紧在同一规则内）。② **V16⑦ 拆分自洽** —— 独立 kind + 真树守卫的**排除式**过滤（只滤 `retire_order_blocked`）⇒ 顺序门无法掩盖结构错配；与 M1/M2/M5/M7/M8/V8/V10 零重复计数，census 不变。③ **跨文件耦合口径自洽** —— design §6 + README 第 9 条已闭环三个运维动作；epoch 跨角色同步红窗是 ADR `:201` 明文登记的**代价**（fail-closed 方向），非本批引入。

critic 的 3 条 NIT 与处置：

| NIT | 处置 |
|---|---|
| proposal 的 `Out of Scope: (no items specified)` 是模板占位（真实边界在 Impact 的「不在本 change」段） | **已修**：proposal 的 `## What Changes` 的 Out of Scope 回填为 8 条真实边界（与 improvement 的「不在本 change」逐条一致） |
| `tasks.md` Task 9 未勾 | **已修**（critic 本轮即该任务的组成 ⇒ 同批勾选） |
| 附给 reviewer 的 diff 快照过期一轮 | **已登记**（本轮 critic 以 worktree 现文件为准；下一轮 prompt 直接给 `git diff --cached`） |

**critic 建议的 2 条补充突变（已实跑）**：

1. **epoch 红窗取证**：临时把 `.rddf/reviews/rollback-proving-review.md` 的 epoch 注释改 2 ⇒ `bun scripts/rollback-registry.ts` **exit 1**，逐条报 8 条 M10（顶层投影不等 + 7 条 `review_epoch` 三方不等）⇒ 回滚后 exit 0 / `PASS` ✅（三方精确相等的**变红**证明）。
2. **原子提交核验**：`git show --stat HEAD` 一次含 `lib/**` + `registry.json` + G2 清单 + 旧债删除（`-`）+ README 指针 + 3 份 tests + 立项工件（plan / proposal / design / tasks）+ improvement + 验收报告 ⇒ **15 files, +2499 / -207**，单 commit ✅。

**真树顺序门取证**：`bun scripts/rollback-drill.ts .rddf/rollback/delegate-slot-kernel.json --dry-run` ⇒ **exit 1**，4 条 `[retire_order_blocked]`（G1 4 条机制逐条列出，目标 `build-side-orchestration` 仍 `active`）⇒ CLI 层面的机器门已生效 ✅（G2 同理 3 条；非 `retire[]` 清单如 `commit-gate.json` 仍 exit 0）。

## 5. 遗留清扫（本次范围内）

- `TODO` / `FIXME` / `XXX` / `HACK` / `console.log` / `debugger` / `test.skip` / `describe.skip` ⇒ **0 命中**（对本次变更的 9 个已跟踪文件逐个 grep）。
- 半截实现 / 未替换的 mock / 临时 fallback 分支 ⇒ **无**（新增代码无 TODO、无占位分支；`parseProvingReview` 的失败路径全部是显式 `throw RegistryError` ⇒ fail-closed）。
- 未替换的临时文件 ⇒ **无**（旧债文件已**删除**并同批清理 `delete[]` 与指针）。

## 6. 范围外遗留（如实登记，本批不做）

- `docs/adr/ADR-rollback-manifest-enforcement.md:11` 的「关联 change」行与 AC 映射 ⇒ **architect** 在立项后回填（improvement 已登记）。
- `.rddf/reviews/rollback-proving-review.md` 的 epoch 推进到 2 / 长期债机制退役时的成员行同步落地 ⇒ 下一批（BSO 先退 + G1/G2 rebase）。
- `tests/README.md:36` 覆盖行的更新 ⇒ 需同批 rebase L2 清单 + 重跑隔离 drill + 回填 `last_drill`（本项**明确不做**）。
- A0（BSO 清单 `plugins/delegate.ts` import 回退）⇒ 独立 builder 批。
- U14 语义面机判化 ⇒ 归评审，本批不宣称覆盖。
