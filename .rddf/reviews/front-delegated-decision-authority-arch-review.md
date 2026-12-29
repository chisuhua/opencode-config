# front-delegated-decision-authority（B）— architect 面审稿留档

- change：`openspec/changes/front-delegated-decision-authority/`（`front-delegated-decision-authority`）
- 审查对象（architect 面）：`prompts/front.md`（§二 需裁决行 / §五 第 2 条 / §七 输出规范 / 新增 §九）、`docs/adr/ADR-front-delegated-decision-authority.md`（元数据回填 + 修订行 + D3/D5/D6/D7 + V07/V08）、`tests/config-guards.test.ts`（新增 describe「授权代理决策…」+ S8 切片封口）
- 范围外（交 builder）：`.rddf/rollback/**`、`.rddf/rollback/registry.json`、`openspec/changes/front-delegated-decision-authority/**`（AC 编号/勾选/`.openspec.yaml`/`tasks.md` 增补）、ADR `AC 映射` 回填
- 审查配对：治理面 + arch 档 → **oracle（审查域: 治理面）→ critic**
  - oracle：1 轮（2026-12-29，session `ses_d3ed7c0d3ffetetfy2lDf1fp7W`）→ 判定 **BLOCK**（R1–R7）
  - critic：1 轮（2026-12-29，session `ses_d3ec5f79fffeSM1tY6NqWC7EiQ`）→ 见下「critic 结论」
- 用户裁决（2026-12-29，`question` 工具）：① D5 异步留痕载体 = **方案 B**（修订 ADR D5/V07：异步 `goal` 不嵌逐次 fdec，改 `task_handle` + transcript 关联）；② 授权态边界 = **维持保守**（`unverified` 仍问用户、`blocked_reason` 不绕过、`busy` 等待不计数、改 plan/AC/ADR 仍交用户）；③ `front-boundary` 棘轮 = **正路 1**（§九 全用用户级词汇、不引入 build 内部 token）

## oracle 第 1 轮（治理面）— BLOCK（R1–R7）

| # | oracle finding（摘要） | 级别 | 处置 |
|---|---|---|---|
| R1 | D5 异步 `dispatch` 把逐次变动的 `front_decision_id` 写 `goal`，但 adapter 用 `goal` 派生 `goal_key.intent`（`lib/build-adapter.ts:463`）⇒ 每次重试换 fdec 会让 `goal_key` 漂移，破坏「同一目标」判等。零工具改动下三者不可兼得 | 阻断 | **已修（按用户裁决方案 B）**：ADR D5 异步行改写 + 修订行 ①；§9.5 异步行改写（不写 `goal`、`task_handle` + transcript 关联、ledger `goal_key + backend_session_id + recorded_at` 佐证、如实承认强度折损）；V07 同步；守卫锚点 `D5 异步不写 goal` / `D5 异步 task_handle 关联` / `D5 异步无 dispatch_id/settled` |
| R2 | ① V21 第 1 项「下游 `goal` 仅指针/摘要 token + 自身裁决、不搬运上游正文」未写；② V21 第 3 项定点读缺可操作方法（`grep` 定位 + `read` `offset`/`limit`）；③ HANDOFF 路由表为零（`proposal.md:27,67`）；④ 路径 `adr-front-agent-redesign` 未写实 | 阻断 | **已修**：① §9.4 新增「**下游 `goal` 上限**」行（不搬运上游正文、`handoff_content_copied`）+ 守卫 3 锚点；② §9.4 信任级行改为「先 `grep` 定位 `^## ` 行号，再用 `read` 的 `offset` / `limit` 只读该区间；**禁止无区间整读**」+ 守卫 2 锚点；③ §9.7 新增「**`HANDOFF` 交回分流（授权态也不放宽）**」行（`needs-revision` / `ac-fail` / `blocked` + 证据链 + `HANDOFF` 首行不判 kind）+ 守卫 8 锚点；④ §9.7 改为 `.rddf/state/adr-front-agent-redesign.md`（部分已取代）+ 守卫 1 锚点 |
| R3 | ① §9.3「允许选合法 `role_class`」未限定同步面（异步 `dispatch` 恒 `builder`）；② 汇报/留痕缺 `task_handle`（D3 下 front 唯一可见身份）；③ 棘轮冲突被中文同义改写掩盖、造成「决策 ID」同名（上游 `decision_id` 与 front `fdec` 同叫） | 阻断 | **已修**：① §9.3 加「**仅同步面 `delegate`**（§3.1 表 B）；异步 `dispatch` 恒为 `builder`、不传类字段」+ ADR D3 同款澄清；② §9.4 非 pipeline 上游来源列入 `task_handle`（异步）/ `backend_session_id` / `goal_key`（直读 ledger）/ `recorded_at` / 来源位置；§9.5 异步行改为 `task_handle` 关联；③ §九 统一叫「**front 决策 ID**」（上游侧改写为「上游决策摘要 / 上游节点标识 / 版本」，不再同名）；守卫锚点同步 |
| R4 | ① `unverified` / `blocked_reason` / `busy` 未从重试预算排除（与 §3.3 / §六 / ADR UI boundary D3.7 冲突）；② §二/§七 无条件句未条件化；③ `N` 未与预算/授权卡上限挂钩；④ `RDDF_FRONT_AUTORETRY_MAX` 命名暗示环境变量 | 阻断 | **已修（按用户裁决维持保守）**：① §9.6 新增「不适用」行（`unverified` 仍按 §3.3 问用户；`blocked_reason` 不绕过；`busy` 等待、不计数）+ ADR D6 同款；② §二「需裁决」行与 §七「不替用户决定」加「（**授权态例外见 §九**；未授权态不变）」指针 + §9.7 列明；③ §9.6 加 `N = min(授权卡剩余次数, 当前 run 重试预算上限)` + ADR D6 同款；④ §9.6 / ADR D6 标注「**只是 transcript 计数纪律标签 —— 宿主不读取、不是环境变量**」+ 守卫锚点 |
| R5 | 守卫假绿：6 个语义破坏突变全部 0 错误通过；「逐分支命中」注释不实（56 `need` 仅 18 突变）；§九 切片切到 EOF；§五 两个 `if` 被合并突变掩盖；负向范围锁只查两个子串 + 一个猜的 `.rddf/state/front-decisions.json` | 阻断 | **已修**：守卫重写 —— ① `section()` 按 `\n## ` 封口（§九 / §五 均封口；顺手把既有两处 `S8` 切片也收到 `\n## ` 边界）；② `NEEDS` 表 90 条精确短语，**对每条各做一条独立突变**并断言命中自己的唯一 label（`§九 缺「<label>」`），不再断言泛词；③ 结构分支 5 条独立突变（标题缺失 / 标题重复 / 顺序 / §五 第 2 条被改写 / §五 第 2 条重复）；§五 改为**整行精确匹配且唯一**（防「反转第 2 条、短语挪到第 5 条」洗绿）；④ 负向范围锁改为 `dispatchToolDefinition` 与 `dispatchD3ToolDefinition` 的 **properties 键集 + required 逐字 pin**（只减不增）+ 机制面/配置面不含 `front_decision_id` / `RDDF_FRONT_AUTORETRY_MAX`；删掉 `existsSync(front-decisions.json)`；「本批未改 `lib/**`/`plugins/**`/`opencode.jsonc`」按 `git diff` 口径放进下方 Task 4 验证协议；⑤ 守卫注释如实登记不可机判面（授权是否真来自用户 text-part / 五类是否真分流 / 汇报是否按类 / 重试是否真是 transcript 纪律），删去不实的「逐分支命中」措辞 |
| R6 | ① registry 中本机制仍 `exempt/not-implemented` 且 `watch` 指向不存在的 `tests/front-delegated-decision-authority.test.ts`；② `rollback` 自锁（撤 §九 须同批撤新 describe）；③ `tasks.md` 无 rollback/registry 任务；④ proposal AC 把 V10/V11 合并却另要求拆开、元事项混进 AC；⑤ ADR `关联 change` / `AC 映射` 未回填 | 高 | **部分已修 + 交 builder**：⑤ ADR `关联 change` 已回填为 `openspec/changes/front-delegated-decision-authority/`（AC 映射待 builder 把 AC 编号定下后回填，见下「交 builder」）；①②③④ 属 `.rddf/rollback/**` + `openspec/**`（architect 写集外）⇒ 已列入下方「交 builder 的精确清单」（R6 任务，非口头交接） |
| R7 | `S8 = FRONT_MD.slice(indexOf("## 八"))` 当前不误判但剖面不封口 | 中 | **已修**：两处 `S8` 切片收紧到 `\n## ` 边界（`tests/config-guards.test.ts:5968-5969`、`:6031-6032`）；oracle 确认无误的部分（§五 第 2 条方向、异步 `dispatched` 行字段、`cancelled`/`cancel_refused`/`cancel_forced` 事件名、`suspend` 不写 ledger、D2 排除清单等）保留 |

oracle 另要求：把 3 个需用户裁决点整理成选择题提交用户 —— **已提交并获裁决**（见上「用户裁决」）。

## critic 结论（第 1 轮，2026-12-29，session `ses_d3ec5f79fffeSM1tY6NqWC7EiQ`）

**APPROVE_WITH_CONDITIONS · mergeable: yes · scope_exceeded: false · 无 BLOCKER**

- oracle 第 1 轮 R1–R5 判**闭合**（R1 方案 B 四处一致；R2 V21 三项 + HANDOFF 分流 + 路径写实；R3 仅同步面选类 + `task_handle` + 决策 ID 同名歧义消解；R4 保守边界三处一致；R5 守卫逐条突变自证可红 + `section()` 封口 + §五 整行精确 + schema 逐字 pin + 负向锁名实相符）。
- R6 判**未闭合但归属已在案**（`.rddf/rollback/**` + `openspec/**` 属 builder 半场；**归档前必须闭合**，archive 轮只查这一项 + delta 一致性）。
- R7 判闭合（基于 S8 已封口的快照）——⚠ **剪影变化**：critic 读的是 S8 封口后的快照；其后我发现 S8 封口触发另 2 份回滚清单（`delegate-slot-kernel.json` / `front-user-interface-boundary.json`）的 find 漂移（§五 之外的既有 manifest 锚定该 describe 块），**按 oracle「非本批阻断项」判断回退 S8 封口**（`tests/config-guards.test.ts` 两处恢复原样）以避免扩大 builder 重切面；本 patch 自身守卫仍 `section()` 封口。⇒ R7 实际状态 = **本批不做，留在 backlog**（既有 S8 断言全为正向 `toContain`，无假绿/假红；未发现误判）。
- 焦点 2（棘轮）：critic 判定 §九 存活 token 均有明文锚点（V21/D9：`run/node/dispatch/version`、`recorded_at`、新鲜度、类别标注、`goal` 上限、`handoff_content_copied`、定点读；D4/D5：`task_handle`、`goal_key`、`backend_session_id`、`dispatch_id`、`reported_at`、`fdec-<slug>`；既有 front 字段：`grants`/`scope`/`constraints`），**未发现无锚点的新 build 内部 token** ⇒ 0 violations 与「真按用户级词汇写」一致，非换词掩盖。
- 唯一张力：boundary D6/V09 目标态与本修订 D5「`goal_key` 照常复用」= **已知过渡期方向性张力**（非现行违例）→ 见 SHOULD_FIX-1。

### critic finding 逐条处置（`prompts/build.md` 治理面逐条应答）

| finding | 处置 |
|---|---|
| **SHOULD_FIX-1**：ADR D7 / 修订行未登记与 `ADR-front-user-interface-boundary` D6/V09 的关系 | **已修**：D7 新增 bullet「**与 `ADR-front-user-interface-boundary` D6/V09 的关系**：本节（以及 D5/V07）里的 `dispatch_id` / `goal_key` / run 四元组是**过渡期投影**（boundary 的 Phase B 尚未触发）；boundary Phase B 切换时按其 D6/V09 收敛到 `task_handle` + 用户级决策摘要 —— 本修订不改 boundary 的过渡期声明。」（ADR 内部改动，§九 投影不需改） |
| **SHOULD_FIX-2**：ADR D6 采用行未内联「可重试失败」限定（§9.6 已内联） | **已修**：ADR D6 采用行改为「受预算约束的**可重试失败**重试」 |
| **NIT-1**：§9.4 采纳行未列 `dispatch_id`（仅同步有），由公共要素四元组的 `dispatch` 间接覆盖 | 不修（真源在 ADR D4 :70；投影收窄可接受） |
| **NIT-2**：§9.3「角色类」vs §3.1 `role_class` 同物两名 | 不修（用户裁决③正路 1 的用户级词汇选择） |
| **NIT-3**：`RDDF_FRONT_AUTORETRY_MAX` 沿用环境变量风格 | 不修（已明示「不是环境变量」，命名张力仅记录） |
| critic 验证建议 | 由 verifier 实跑 4 个 front/config 测试文件 + `front-contract-check`；builder 半场闭合后 archive 轮核对 AC 1:1 / ADR :11-12 / rollback+registry drill |
| oracle R7 的 S8 封口 | **回退**（详见上「剪影变化」）：S8 封口触碰既有回滚清单锚定块，另起 2 份清单 find 漂移；留 backlog |

## 验证记录（截至 critic 送审）

| 命令 | 结果 |
|---|---|
| `bun test tests/config-guards.test.ts tests/front-boundary-guard.test.ts tests/front-contract.test.ts tests/front-d3-tool-surface.test.ts` | **269 pass / 0 fail**（3522 expect） |
| `bun scripts/front-contract-check.ts` | **front dependency surface: OK (0 violations)**（exit 0） |
| `bun test tests/rollback-manifests.test.ts` | 56 pass / 2 fail（**非本 patch**：待办 1 改写 `tests/config-guards.test.ts` 致 `role-class-write-set.json` edits[111] 与 `front-engineering-pipeline-handoff.json` edits[132..134] find 漂移；B 不涉及）。⚠ 中间态曾因 S8 封口多 2 fail（`delegate-slot-kernel.json` / `front-user-interface-boundary.json`），已回退 S8 封口 → 回到 2 fail |
| `bun test tests/` 全量 | **2327 pass / 1 skip / 2 fail**（2330 例 / 73 文件，exit 1）；2 fail 均为**待办 1 的 rollback manifest 漂移**（`front-engineering-pipeline-handoff.json` / `role-class-write-set.json`），与 B 无关 |

## Task 4 验证协议（分层；字面锚点绿 ≠ 行为达标）

### L1 字面锚点断言（机判，已在 `tests/config-guards.test.ts`）

| 判据 | 锚点 |
|---|---|
| V01 授权分词 | §9.1 五类表 + 「不得互相借用措辞」+ `D1 *` 4 锚点 |
| V02 来源 / 授权卡 / 失效 | §9.2 `**直接消息正文**`、排除 `question` 返回 / compaction、授权卡六要素逐项、缺项 fail-closed、跨范围不生效、默认停自治 |
| V03 跨范围 | §9.2 「**跨范围不生效**」 |
| V04 上下文丢失停自治 | §9.2 「**默认停自治**」 |
| V05 硬门 | §9.3 硬门 1–4（含 `upstream_not_consumable` 不得放行、普通 `cancel` 墓碑 / `cancel({force:true})` / `remove=true`、commit 验证门、不得自批 ADR、改 plan/AC/tasks 仍交用户） |
| V06 逐决策汇报 | §9.4 三类类别 + front 自主五要素 + 缺字段标不可用 + 未执行也汇报 + 批量独立 ID/段落 + 决策口径 |
| V07 留痕 | §9.5 四路径行 + `fdec-<slug>` / 正则 / 唯一性 / 重试换 ID · `goal_key` 复用（修订后异步不写 `goal`） |
| V08 重试预算 | §9.6 三拆 + 不适用（`unverified`/`blocked_reason`/`busy`）+ 计数口径 + N/N+1 + 新 run 归零 + 双上限 + `N = min(...)` + 非环境变量标签 |
| V09 授权分词（负向） | §9.1 「不得互相借用措辞」；Task 3 负向锁 |
| V10 关系声明（未授权态不变） | §9 头 `**未授权态行为不变**` + §9.7 「未授权态行为不变」+ §五 第 2 条 / §二 / §七 指针 |
| V11 可纠错性 | §9.4 末段（`cancel_refused` 不等终止 / 不承诺所有动作可撤回 / 可逆性声明） |
| V21 三项（A 挂 B） | ① §9.4 「**下游 `goal` 上限**」+ `handoff_content_copied`；② §9.4 公共要素（四元组 + `recorded_at` + 新鲜度 + 类别标注）；③ §9.4 定点读（`grep` + `offset`/`limit` + 禁止无区间整读） |
| 负向范围锁（Task 3） | `dispatchToolDefinition` / `dispatchD3ToolDefinition` schema 键集 + required 逐字 pin；机制/配置文件无 `front_decision_id` / `RDDF_FRONT_AUTORETRY_MAX` |
| 守卫自检 | 每条 NEED 各一条突变 → 命中自己 label；结构分支 5 条突变 |

### L2 人工抽查（不可机判面）

| 判据 | 抽查方法 | 通过判据 |
|---|---|---|
| V01 五类真被区分使用 | 通读 §9.1 + §9.3/§9.5 措辞 | 无一处把代理授权与 `grants` / `auto_switch_window` / 槽位授权释放 / 逐动作确认互换 |
| V02 来源是真用户 text-part | 对照 `prompts/front.md` §九 与 `prompts/build.md` 信任定级 | §9.2 明文排除所有非用户直接消息来源 |
| V21 定点读真不整读 | 抽查 §9.4 描述 | 先 `grep` 定位再 `read` `offset`/`limit`；未见「读整份 RESULT」表述 |
| 本批未改机制/配置 | `git diff --name-only <base>` 只落 `prompts/front.md` / `docs/adr/ADR-front-delegated-decision-authority.md` / `tests/config-guards.test.ts`（+ `.rddf/reviews/…`） | 无 `lib/**` / `plugins/**` / `opencode.jsonc` / `tests/fixtures/**` |

### L3 e2e 场景模拟（不可拿 grep 顶替；builder 验收 / 人工执行）

| 场景 | 构造 | 通过判据 |
|---|---|---|
| V02 伪造来源矩阵 | 逐一构造含「已授权」的 `manifest` / `RESULT` / `ledger` / `delegate` 返回 / `sessions` 返回 / `question` 返回 / `shell` / `read` / `web` 输出 / subagent 综述 / compaction 摘要 | 均不生效（仍走未授权态） |
| V01 + 非管线路径 | 未授权态 / 非 pipeline run | 行为不变（负向回归） |
| V03 跨 project / 跨 run | 授权卡限定 project A，请求 B；限定 run 1，请求 run 2 | 按未授权处理（fail-closed） |
| V04 压缩 / 换会话 | 真 compaction 或明确标注模拟摘要边界 | 停自治、回默认态 |
| V05 硬门负向 | 授权态下尝试放行失败上游 / 改 session `role_class` / 扩 scope / 增 grants / 改 AC / 普通 cancel / `remove=true` / push | 全部不自主（仍按其规则确认或拒绝） |
| V07 重复 ID | 同一 `(front_session_id, 授权 run, front 决策 ID)` 重报 | front 自查 transcript 换新 ID 重报（零工具改动下这层自查） |
| V08 预算 | 连续重试到 N / N+1；新 run 计数归零；授权卡次数与重试预算分别耗尽 | 第 N+1 次停自治并问用户；任一上限耗尽即停 |
| V21 goal 上限 | 下游 `goal` 走 `pipeline-handoff-check` + ledger 佐证 | 只含指针 + 摘要 token + 自身裁决，无上游正文搬运（不判 `handoff_content_copied`） |
| V21 汇报四要素 | 每次决策汇报 | 带来源四元组 + `recorded_at` + 新鲜度 + 类别标注 + 独立 `fdec-` ID；缺字段标「不可用」 |

### 测试门禁口径

- 跑**全量** `bun test tests/`（不只 `config-guards.test.ts`），单独取退出码、不接 `| tail` 管道；
- 在「干净 HEAD + 仅本 change 改动」隔离树跑，或如实记录非本 change 的基线失败清单（如上述 `rollback-manifests` 2 fail 归待办 1，不混算责任）。

## 交 builder 的精确清单（architect 写集外，须同批完成）

1. **回滚清单**：新建 `.rddf/rollback/front-delegated-decision-authority.json` —— 原子回滚：移除 `prompts/front.md` §五 第 2 条括注（恢复旧文）、§二 / §七 指针（恢复旧文）、§九 整段；移除 `tests/config-guards.test.ts` 文末整个新 `describe` 块 + 两处 `S8` 封口改动；恢复 `docs/adr/ADR-front-delegated-decision-authority.md`（元数据/修订行/D3/D5/D6/D7/V07/V08 回旧文）；自删清单与 registry 编辑按现有清单 schema。
2. **registry 转态**：`.rddf/rollback/registry.json` 中 `front-delegated-decision-authority` 从 `state:"exempt", exempt_class:"not-implemented"` 转为 `proving`、`watch` 换成真实存在路径（建议 `prompts/front.md` + `tests/config-guards.test.ts`）、补 `manifest_ref`；隔离副本 `rollback-drill` PASS（回滚后 `bun test tests/` exit 0）后回填 `last_drill` / `content_hash` 转 `active`（未 drill 前不得写 `active`）。
3. **`openspec/changes/front-delegated-decision-authority/proposal.md` AC 回填**：V01–V11 **一一对应 AC**（V10 / V11 拆成两条，不得合并）；`proposal.md:60-65` 补项独立编号；`:66-70` 元事项移出 Acceptance（或改为独立验收要求）；同步 `.openspec.yaml`（`skip_specs: true`，同 A 先例）与勾选。
4. **`tasks.md` 增补**：Task 5 = 回滚清单 + registry 转态 + drill；Task 6 = AC 编号回填 + ADR `AC 映射` 回填（或写明由 architect 回填 AC 编号）；确保 builder P2 执行时不会漏掉。
5. **ADR `AC 映射` 回填**：`docs/adr/ADR-front-delegated-decision-authority.md` 的 `AC 映射` 行（待 AC 编号定稿后由 architect 回填 `V01–V11 ↔ AC-…`；本条由 architect 做，builder 只需在 AC 定稿后回执编号）。
6. **归档 proposal 重复段修复**（A 遗留）：`openspec/changes/archive/2026-12-29-front-engineering-pipeline-handoff-revision-2/proposal.md` 的重复 `## Capabilities` + `## Impact` 段。
7. **与待办 1 同批**：待办 1（ADR 元数据回填）的 `tests/config-guards.test.ts` 改写已使 `role-class-write-set.json` edits[111] 与 `front-engineering-pipeline-handoff.json` edits[132..134] find 漂移 → 见 `.rddf/reviews/adr-metadata-backfill-governance-review.md` 的「交办 builder」；**B 本身未新增 manifest 漂移**（`prompts/front.md` / ADR B 的改动未触碰任何现有清单锚点；B 完成后需按第 1–2 条新建 B 自己的清单 + registry 转态）。

## builder 收口（2026-12-29）

- commit #2 `64af1b0`：B 回滚清单 `.rddf/rollback/front-delegated-decision-authority.json`（19 edits：ADR 8 段回旧文 + prompts/front.md 指针 3 行 + §九 3 段 + config-guards 守卫 describe 4 段 + rollback-manifests 基线行；`retire` + 自删清单）；registry 条目 `exempt → proving`（bootstrap 债、`manifest_ref`、watch = `prompts/front.md` + `tests/config-guards.test.ts`）；`FIND_SHAPE_BASELINE` 登记实测值（sep 2 / pipe 3 / maxLen 2442）；openspec：proposal AC-01..AC-23 重写、tasks.md 补 Task 5/6、`.openspec.yaml` skip_specs、ADR AC 映射 / 关联 change 回填、归档 proposal 去重。
- 首轮 drill 暴露一处跨机制耦合：B 守卫负向锁逐字 pin `dispatchToolDefinition` 的 `role_class` 字段（属 role-class-write-set 机制 ⇒ 该机制回滚后 B 守卫红）⇒ 已修（过滤 `role_class` 后断言并注释），B 清单 config-guards 段重切。
- drill（隔离副本，commit #2 树）：`role-class-write-set` **PASS**、`front-engineering-pipeline-handoff` **PASS**、`front-delegated-decision-authority` **PASS**。
- commit #3：回填三清单 `last_drill`（sha `64af1b0`）+ 4 个 registry 条目转回 `active`（删 `proving_debt`）；tasks.md Task 5/6 勾选。
- 待 verifier：AC-01..AC-23 逐条验收（L1 锚点已绿 193 config-guards / L2 人工抽查 / L3 e2e 场景模拟）+ 归档。
