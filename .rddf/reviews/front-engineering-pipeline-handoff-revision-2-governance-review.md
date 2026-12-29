# 治理面审稿留档：A（`front-engineering-pipeline-handoff-revision-2`）的 HANDOFF 管线例外

- 日期：2026-12-29
- 角色/写者：architect（主会话，cwd = `/home/ubuntu/.config/opencode`）
- 审查者：oracle（`审查域: 治理面`，session `ses_d3f54e01bffe8sLQ2PYU55S2s2`）
- 审的 patch（主仓 master 工作树，3 文件）：
  - `prompts/build.md`（HANDOFF 契约段：绝对禁令原句下方新增管线例外块）
  - `docs/adr/ADR-backend-handoff-role-class.md`（Status 行修订记载 + D5 段 1 条镜像注 bullet）
  - `tests/config-guards.test.ts`（新增投影守卫 describe，块作用域 + 逐分支突变自检）
- 决策真源：`docs/adr/ADR-front-engineering-pipeline-handoff.md` 的 D6 / V16（已 Accepted 2026-12-22）；`openspec/changes/front-engineering-pipeline-handoff-revision-2/proposal.md` 的 V16 / 治理面 AC
- 验证（修复后）：
  - `bun test tests/config-guards.test.ts` → **189 pass / 0 fail**
  - `bun test tests/rollback-manifests.test.ts` → **58 pass / 0 fail**
  - `bun test tests/` → **2284 pass / 1 skip / 0 fail**（73 files / 2285 例，含复审追加 3 条突变后的全量复跑）
  - `bash scripts/check-upstream-anchors.sh` → 31/31 OK

## oracle 第 1 轮

**治理面判定: BLOCK**

### BLOCKER-1（守卫判别力）→ 已修

oracle 用纯内存复算列出多处「假绿」（例：把「首行 `HANDOFF:`」改成「任意行」仍绿 / 删「确认交回凭据」仍绿 / 非管线尾句反转仍绿 / D5 镜像注 kind·凭据反转仍绿 / `outcome` 反转仍绿 / 例外块挪位或 HTML 注释包裹仍绿 / Status 修订句挪出 `| Status |` 行仍绿 / EXC_HEAD 复制仍绿），且突变自检只覆盖 19 个 `if` 中 5 个、只断言 `.length > 0`。

**处置（已修，全在 `tests/config-guards.test.ts`）**：

- 段作用域：`#### HANDOFF：交回主会话的凭据化契约` 到下一个 `^#### `；原禁令句逐字常量比对（`PROHIBITION`），并要求与原句**相邻**（中间恰 1 空行）紧跟 `EXC_HEAD` 开头的行；`EXC_HEAD` 全文出现恰 1 次。
- 例外块改**精确短语**：`` `last_assistant_text` **首行 `HANDOFF:`** `` / `单向排除证据` / `` `upstream_not_consumable` blocking `` / `不可人工豁免` / `不得**据它判 kind、确认交回凭据或路由` / `不得把它当通用门禁` / 消歧句 / `非管线路径不受此例外影响` / 尾句 `triage 提示、不作门禁`。
- ADR：Status 只取唯一 `| Status |` 行；D5 用 `/^### D5\b.*$/m` 到 `/^### /m` 切片，镜像注按 bullet 前缀 `- **管线局部修订（` 过滤并断言恰 1 条；镜像注内精确断言 9 项（指向 / 首行形态 / 单向排除 / 违规码 / 不可人工豁免 / 仅用于判不可消费 / kind·凭据·路由禁令 / `` `outcome` 仍保持 `succeeded` `` / `仍按「triage 提示，不作门禁」`）。
- 突变自检表驱动 **31 条**（覆盖 `violations` 全部 **28/28** 个 `if` 分支，含 D5 镜像注 0 条 / 2 条两边，以及 3 个 `length` 判空/计数分支：缺 HANDOFF 契约段标题 / `| Status |` 行缺失 / D5 段标题缺失）且逐条断言**命中预期错误标签**；另加「不误伤」正例（D5 另一 bullet 合法提及「管线局部修订」、标题措辞微调）与基准全绿用例。

### BLOCKER-2（跨分支回滚残留）→ 留档 + 交接 builder（不越权改）

oracle 核实：在合成树上应用 worktree 的 `.rddf/rollback/front-engineering-pipeline-handoff.json` 后，checker 的 HANDOFF 检测与 `upstream_not_consumable` 被剥除，但 `prompts/build.md` 例外块与新增守卫 describe **不被清单触碰** ⇒ 回滚后守卫仍绿、prompt 仍宣称已不存在的判据 ⇒「绿但错」（`.rddf/rollback/README.md` 明文反对）。

**处置**：architect 写集不含 `.rddf/rollback/**` / `openspec/**`（`lib/role-policy.ts` 判定）；且 worktree 分支已大改同名清单，主仓并行改必冲突 ⇒ **登记为阻塞项交 worktree builder（Task 5）**：

1. 在 worktree `.rddf/rollback/front-engineering-pipeline-handoff.json` 的 `edits[]` 尾部按序增 **5 条**（唯一 `find` 锚，find 形态受 `tests/rollback-manifests.test.ts` 约束：`maxLen ≤ 2894`（该清单不在 `FIND_SHAPE_BASELINE` ⇒ 适用 `DEFAULT_BASELINE`）、不得含表格分隔行（`| --- |` 形态 `sep`）、不得有连续 >1 行以 `|` 起始（`pipe` 指标，与 JS `||` 无关））：
   - 第 1 条：`path: "prompts/build.md"`，`find` = 前导 `\n\n` + 整行例外块（`> **管线可消费门的例外…不作门禁）。`，共 373 字符），`replace: ""`；
   - 第 2–5 条：`path: "tests/config-guards.test.ts"`，把从 `\n\n/**\n * 管线可消费门对 HANDOFF 的**局部例外**` 起到文件末的 **9198 字符**尾块按**原顺序切成互不重叠的 4 段**（按行贪心打包、每段 ≤ 2500 字符，实测四段长度 **2425 / 2461 / 2438 / 1874**）；每段作一条 `find`：
     - 第 2 条（第一段）`replace: "\n"`（保留 `})` 行尾换行）；第 3–5 条 `replace: ""`；
     - `planDrill` 按声明顺序消费同一内存缓冲 ⇒ 逐条各命中 1 次，最终落盘即干净整段移除（已实测：应用后 `tests/config-guards.test.ts` 逐字节 == master 改前版本，`prompts/build.md` 亦逐字节还原）。
2. 清单内容实质改动 ⇒ 按 ADR D5 撤 `last_drill` 退 `proving`，对**合流后（master 治理批 + worktree 机制批同树）**的提交跑 `bun scripts/rollback-drill.ts .rddf/rollback/front-engineering-pipeline-handoff.json`，PASS 后回填 `last_drill{sha,at,result,content_hash}` 并转回 `active`。
3. 回填 `proposal.md:62` 的回滚面 AC 证据；合流时序：两批应在同一集成窗口合并，避免 master 长时间停在「prompt 宣称有例外、master 脚本尚未实现」半态。

### 中等（SHOULD_FIX）→ 全部采纳

- **D6「不可人工豁免」未写**：已在例外块与 D5 镜像注的 `upstream_not_consumable blocking` 后补「**不可人工豁免**」（oracle：同 `ADR-front-engineering-pipeline-handoff.md:103,217` 授权态不得豁免）。
- **豁免主体歧义**：已在例外块补「豁免对象是该脚本的判定逻辑，不改变本节对后端交回的约束；」（位置不挪动，仍紧贴原禁令下方）。
  - ⚠ 措辞用了「后端交回」而非「被派发后端」：后者会引入 HANDOFF 契约段内第 2 处「被派发后端」，实测使既有守卫的突变（删归属句）假绿 ⇒ 已避开该字面。

### 低 / 可选 → 记录不修

- worktree `hasHandoffFirstLine` 用 `/^\s*HANDOFF:/`（允许首行前导空白）略宽于文案「首行 `HANDOFF:`」⇒ 不在本 patch 改机制面；记入 Task 5 由 builder 确认是预期容错还是收为列首匹配（现为 `/^\s*HANDOFF:/`，与「首行只能是 HANDOFF: <kind>」不冲突，作预期容错保留）。

## oracle 复审（第 2 轮，仅验 BLOCKER 闭合；2026-12-29）

**治理面判定: PASS-WITH-NOTES**

- 闭合：BLOCKER-1（11 类假绿形态逐条复算均已抓；31 条表驱动突变逐条命中预期错误标签）+ BLOCKER-2（留档交接可核销）均闭合；不误伤正例返回 `[]`。
- 注记 1（低影响，已处置）：留档覆盖口径原写「全部断言分支」与实测 25/28 不符 ⇒ 已补 3 条突变（缺 HANDOFF 契约段标题 / `| Status |` 行缺失 / D5 段标题缺失）使覆盖达 28/28，并同步改口径为「31 条突变 / 28 个 `if` 分支」。
- 注记 2（交接可执行性，已处置）：原「增 2 条 edits」（第二条 9198 字符 `find` > `DEFAULT_BASELINE.maxLen=2894`）不可照字面执行 ⇒ 已改写为「5 条顺序 edits」可执行规格（见上方第 1 项：1 条 build.md 373 字符 + 4 段测试尾块分块，第一段 `replace: "\n"`，其余 `replace: ""`），并写明 `sep`/`pipe` 的准确口径。

## critic 审稿（第 1 轮，2026-12-29）

**结论：APPROVE_WITH_CONDITIONS · mergeable: yes · scope_exceeded: false · BLOCKER 无**

- arch 档：修订有签批依据（`ADR-front-engineering-pipeline-handoff` D6 :97 + V16 :211 强制要求；仿 D3 修订先例）；冲突面压到最小（`outcome` 仍保持 `succeeded`、feedback 仍权威、非管线不变、例外锁死在 `scripts/pipeline-handoff-check.ts` 的 D6 封闭面）；指出 D5 :84 与镜像注不构成无法判断的二义（scope 标记显式）。
- build 档：守卫断言与 V16 / proposal V16 逐条对得上；与三处既有 HANDOFF 守卫（:938 归属段、:2878 kind 集合抽取、:4225）无冲突（新增 `>` 引文块不破坏；例外块用「后端交回」避开第二处「被派发后端」字面）；无越权；边界授权扩散风险已由三重限定 + 消歧句 + 非管线尾句 + 守卫精确断言防住。
- catch（逐条处置）：
  - **SHOULD_FIX-1（Status 行已承载 3 条修订史，元数据头膨胀）**：记录不修（属既有债、不阻断；另案/backlog；若动手须同步守卫 `statusLines` 断言与回滚 find 锚）。
  - **SHOULD_FIX-2（5 条 rollback edits 的 find 锚与当前文本逐字节耦合）**：记录并显式化顺序约束 —— master 治理文本先定稿提交，之后由 builder 在 worktree 上用**当前**文本重新实测 5 条 find 规格再写入清单；留档的 373 / 2425·2461·2438·1874 规格仅对本次提交有效，再改任何字面须重生成。合流后 drill 兜底不变。
  - **NITS-1（「豁免」双语义碰撞）**：记录不修 —— 改措辞会使 Task 5 的 find 锚失效（联动 SHOULD_FIX-2），且上下文可消歧；留待后续整理批连回滚规格一并改。
  - **NITS-2（守卫正向包含式，追加逃逸从句不抓）**：记录不修（守卫风格固有限度，低优先）。
  - **NITS-3 / 验证建议**：归档前须确认 worktree 4 commits 已合入 master、合流树上 rollback-drill PASS 且 `last_drill` 回填、`proposal.md:62` 回滚面 AC 证据已回填；ADR-front-engineering-pipeline-handoff 的「关联 change / AC 映射」回填另账关闭前**不要归档本 change**。
- **master 半态**（critic 已只读核实）：master 的 `scripts/pipeline-handoff-check.ts` 有 V10 的 `upstream_not_consumable` 但无 HANDOFF 首行检测 ⇒ 目前确处「prompt/ADR/守卫宣称例外、脚本未实现」的过渡态；被 BLOCKER-2 的「同窗口合流 + 合流后 drill」处置覆盖，属可接受过渡（verifier 归档前按上方 NITS-3 核对）。

## 收口状态

- oracle 两轮（BLOCK → PASS-WITH-NOTES，注记已处置）+ critic 1 轮（APPROVE_WITH_CONDITIONS，无 BLOCKER）完成。
- 本批（主仓 master）待提交：`prompts/build.md` / `docs/adr/ADR-backend-handoff-role-class.md` / `tests/config-guards.test.ts` + 本留档。
- 交 worktree builder（Task 5）的阻塞义务：按「BLOCKER-2 / 处置」段 5 条顺序 edits（find 规格在 master 治理批定稿后重新实测）；撤 `last_drill` 退 `proving` → 合流后 drill PASS → 回填 `last_drill` 转 `active` → 回填 `proposal.md:62` 回滚面 AC 证据。

