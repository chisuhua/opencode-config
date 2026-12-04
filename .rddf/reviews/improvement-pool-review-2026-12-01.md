# 改进池审查报告（`rddf status` 待办池 8 份）— 2026-12-01

> **判据来源**：① 用户本次要求（审查 `rddf status` 的改进提案 + 给出下一步推进建议）② 各 proposal 自带的 Acceptance 段 ③ improvement 自述的行为 ④ 关联 ADR 的 Verification 章。
> **审查范围**：`rddf status` 的 **improvement 区 8 份待办**（不含 2 个 active change 的实现层审查）。
> **审查方法**：主会话实测（配置 / 守卫 / 文档 / git）+ metis 1 轮 gap 分析（材料，非判据）。
> **证据口径**：本仓实测命令见各条「实测」行；产品侧读的是 `/workspace/main/rdd-workflow/_lib/**`（只读）。

---

## 一、池态实测（本报告的事实基线）

| 面 | 实测 | 判定 |
|---|---|---|
| 池总数 | `.rddf/improvements/*.md` = **41** 份 | — |
| 待办池 | `rddf status` 报 **Total pending: 8**；用产品侧 `classify_improvement_status` 逐份复算 ⇒ **同样 8 份** | ✅ 池构成与 CLI **一致** |
| 终态件 | 33 份被判 terminal（`已归档` 26 + `已实施` 6 + `已归档` 1） | ✅ 不污染待办池 |
| STATUS 列 | 能反映 frontmatter（`未立项` / `待审查` / `部分闭合` / `待实施` / `规划输入`） | ✅ **v2.95 已修好**（原先全「待讨论」） |
| PRI 列 | 显示 P1–P3（不再是 `-`） | ✅ **v2.95 已修好** |
| A6 守卫 | `bun test tests/config-guards.test.ts` = **156 pass / 0 fail** | ✅ 绿 |
| A6 断言强度 | 只查 **键存在**（`状态`/`优先级`），**不查值**；祖父名单已清空 | ⚠ 已知缺口（CHANGELOG v2.95「已知缺口②」已认账） |

**⇒ 结论 1**：提案 7（`rddf-status-improvement-status-mismatch`）在**本仓侧**的原始症状（STATUS 全「待讨论」/ PRI 全 `-`）**已被 v2.95 + `improvement-pool-status-frontmatter` 消除**。它剩下的不是「修 CLI」，而是**改本仓自己那套 prose 判定口径**（见 §三·2）。

---

## 二、两处口径分歧（本仓自查发现，非 metis 提出）

### 2.1 CLI 判「已关闭」靠 frontmatter；本仓守卫判「已关闭」靠 prose 状态行

| 机制 | 真源 | 读什么 |
|---|---|---|
| `rddf status`（产品侧） | `classify_improvement_status` | **frontmatter** `状态:` 的**前导标记** |
| 本仓 AC20 / AC14（`tests/config-guards.test.ts:69-78`） | `isClosedImprovement()` | **正文散文状态行** `> **实施状态**` / `> **状态**`（**前 15 行窗口**） |

**实测**：41 份中 **29 份根本没有散文状态行**（frontmatter 化之后散文行就没了）⇒ 这 29 份在 CLI 侧判 **terminal**（不进待办池），在本仓守卫侧判 **「未关闭」** ⇒ 仍被 AC14/AC20 当**活文档**扫正文 token。

**实测后果**：这 29 份里确实有 3 处旧路径 token 落在非历史语境（`delegated-verifier-evidence-gap.md:65,82`、`plan-multi-session-collaboration.md:87`），目前靠 `isAllowRootDir` / `owns` 白名单放行 ⇒ **尚未变红**，但这是**白名单兜住的**，不是「已关闭」兜住的。

**⇒ 这正是提案 7 §9 说的「两套口径」的残留面**，且**完全在本仓侧可做**（不需产品侧）。

### 2.2 AC20 的 15 行窗口守卫对「没有散文状态行」的文件**恒不触发**

实测：`idx = -1`（无该行）⇒ `idx >= 15` 不成立 ⇒ 不进 offenders ⇒ **把散文状态行整行删掉，守卫仍绿**。守卫只挡「行位置超窗」，不挡「行不存在」。

而 v2.95 的 CHANGELOG 写「41 份文件里**行号最小**的那条散文状态行也在第 13 行」——**该表述已随 frontmatter 化失效**：现在 41 份里只有 12 份有散文状态行（行号 8–13），29 份**没有**。

---

## 三、逐份审查结论

图例：**P0 = 阻断推进** / **P1 = 应修** / **P2 = 可选**。每条给「可执行的下一步」。

---

### 1. `adr-front-knowledge-librarian-whitelist-annotation`（P3 / 未立项 / 归属 architect）

**实测成立**：ADR `:69` 仍写「深度 2 链由 D3 的 `librarian.subagent: deny` 封死」，`:139` 仍写「`librarian` 去掉 `subagent: allow`」；机器层真值 = `{"*": "deny", "explore": "allow"}` ⇒ **失真属实**（是记法失真，不是决策失真）。

| 级别 | finding | 下一步 |
|---|---|---|
| **P1** | AC 第 2 条「不再声称 … 是字符串 `deny` / 已被整体去掉」= **开集否定**（换个句式即绕过）⇒ 不可机判 | 改成闭集正向：D2/D3 两行**必须含**「增补记录」指针字面，且**全篇不得含** `subagent: deny` |
| **P1** | 无任何手段证明「下一个实施者已不会被 D3 字面误导」；本条对**下一次漂移**零防护 | 同批在 `tests/config-guards.test.ts` 加一组 `anchors`（仓库已有范式：`tests/config-guards.test.ts:5094-5119` 的 `toContain` 列表） |
| **P2** | AC 第 3 条「零改动」无阈值 | 加 `git diff --numstat` 阈值（1 个文件 / ≤ N 行） |
| **P2** | 提案写「沿用「增补记录 1–3」体例」——实际体例是 `增补记录` / `增补记录 2` / `增补记录 3`（**首行无序号**）⇒ 实施者找不到「1」 | 直接指定行标签字面 `增补记录 4` |
| **P2** | 已知边界未写：`:252` 的 Verification 只探 `general`；若将来放开 `explore` 的 subagent，该判据会**假绿** | 补一条风险行 |

**归属 / 审查**：`docs/adr/**` **不属**治理面（本仓特例：ADR 行）⇒ **architect** 写盘；按 §审查配对 的 ADR 行「描述性措辞修订 ⇒ **只 oracle**」（豁免条件可数：只改同一条 bullet 表述，不动表格行/决策条目/选项表/后果章/Verification 章/Status 行）⇒ **不需 critic**。

**下一步**：**本池中最便宜的一份**（纯文档 + 一组 anchors，无跨仓、无契约变更）。建议**第一个推**。

---

### 2. `cross-repo-check-trigger-in-agent-checklist`（P2 / 未立项 / 归属 architect · 治理面）

**实测成立**：`scripts/cross-repo-check.sh` 存在；`docs/guard-authoring.md:239-249` 已指向它；**`prompts/build.md` 零命中 cross-repo-check** ⇒ 缺口属实。

| 级别 | finding | 下一步 |
|---|---|---|
| **P0** | §Why 主张「漏跑可被发现」，但闭环的另一半（verifier 侧判 `implementation_gap`）在本仓**没有任何机检载体** ⇒ 用新散文修散文判据 | 二选一：① 补机检（守卫断言「跨仓类验收报告含 `RESULT:` 行」）**或** ② 把 §Why/§Capabilities 主张**降级为「投递点，不保证执行」** |
| **P1** | AC 第 1 条「逐字文本与本 improvement 一致」把 **improvement 文件当真源**——它会归档 ⇒ 守卫锚变成无真源的孤儿 | 真源改为 **prompt 内单行**；守卫用 `toContain(needle)`，**不复述整句** |
| **P1** | 判别力演练只有「删行 ⇒ 红」（防删），**缺「改成等义字面 ⇒ 红」**（防改写绕过语义） | 补反向演练项 |
| **P1** | 「新增核对项未扩展措辞 ⇒ 谁红」未登记 | 登记（或按 `cross-repo-workspace-check` design D2 的清单声明式扩展） |
| **P2** | §Impact 风险①「两段合起来才闭合」在补齐机检前是**未成立的断言** | 改为「尚未闭合」 |

**归属 / 审查**：`prompts/**` ∈ 治理面 ⇒ **architect** 写盘 + **oracle → critic 必审**（改的是「自查清单项」本身 ⇒ 触发条件命中 ⇒ 不走「只改叙述性文字」的豁免路径）。

---

### 3. `delegate-base-resolved-return`（P2 / 待审查 / 归属 builder）

**实测**：§F 写「**已定：丙**（用户 2026-11-16 拍板）」；`docs/CHANGELOG.md` v2.34 段（2026-11-16）记「定稿为丙」；`prompts/plan.md:102` + `prompts/front.md:93` 都已有「基线身份由派发方持有」段；`DELEGATE_RESULT_FIELDS` 实际 **27** 字段、**不含** `base_resolved`（丙形态正确）⇒ **实际工作已落地，只剩最后一项未勾：「关闭本 improvement」**。

| 级别 | finding | 下一步 |
|---|---|---|
| **P0** | §A–§E + Acceptance + Capabilities + Impact（全文 2/3）仍在为**已否决的甲**（加 `base_resolved` 返回字段）服务 ⇒ 任何人按正文动手会做一遍**已被否决**的工作 | 把 §A–§E 整体封进 `<details>`，头部只留 §F + 一份「关闭清单」 |
| **P0** | 「关闭」无判据：`状态:` 取什么字面？CHANGELOG 写什么？谁在哪轮勾？ | 定义关闭动作：`状态:` → 终态字面 + CHANGELOG 一句「由丙覆盖，本条关闭」 |
| **P1** | 丙未覆盖的**唯一残余**：「非 verifier 却传 base ⇒ 静默忽略」（调用方分不清「不适用」与「没生效」）在丙形态下**无人接手**，原文却写成「现状被钉住」 | 同批登记独立 backlog，**或**明写「这是有意静默，不是缺陷」 |
| **P1** | 全文**未提** `.rddf/rollback/role-class-write-set.json`：G3 会把 `role_class` 收窄为单成员 `builder` ⇒ **退役「verifier 类必填 base」强制**（实测：`lib/delegate-core.ts:1098` `assertVerifierBaseline` 按 `roleClass !== "verifier"` 短路）⇒ 文中四态表（verifier/builder/architect/knowledge）与 AC 4/5/6/7 **全部依赖一个待退役字段** | 在关闭说明里点名 G3 耦合 ⇒ 这构成「选丙之外」的**第二重理由**，应入档 |

**归属**：机制面（`lib/**` 触返回契约）⇒ builder；但**本条的实质动作 = 关闭 + 登记**，不是实现。

---

### 4. `delegation-matrix-fill-semantics`（P2 / 未立项 / 归属 architect）

**实测成立**：`docs/MULTI-AGENT-DESIGN.md:636` 仍含「general … **不能被任何 agent 调**」；矩阵 `build → general = ✅`、`plan → general = ✅✅（优先）` ⇒ 矛盾属实；`:666` 仍含「本矩阵只回答「允许调谁」」。

| 级别 | finding | 下一步 |
|---|---|---|
| **P0** | 提案只点名 3 格要改，**没给全表 11×11 的转换表** ⇒ 实施者按自己理解改一批格，reviewer 无法核「只改了这几格」 | 立项前先产出**全表转换基线快照**（每格 `(权限真值, 流程真值)` + `opencode.jsonc` 推导依据）作为 diff 唯一依据 |
| **P0** | AC 2 的格值闭集 `/^(✅\|❌\|—)\/(✅\|❌\|—)$/` 与**实际 5 种形态**冲突（实测现存：`✅` / `✅✅（优先）` / `✅✅（本地搜索）` / `✅（条件）` / `❌（经 delegate 插件工具，非 agent 委派）`）⇒ 按现规格写守卫**必假红** | 先枚举全部现存形态再定转换规则；`✅（条件）` 的流程轴要单独定义 |
| **P1** | §Why 第 3 行仍写 `librarian → explore` 机器层真值 = `"deny"` ⇒ **已失效**（A1 后是字典白名单 `{*: deny, explore: allow}`）⇒ 该格「与机器层相反」的反例**已不成立** | 改写该行（现在该格权限轴是 ✅） |
| **P1** | 「依赖 `librarian-delegate-contradiction` 先落地」——**该依赖已满足**（归档 2026-11-23） | 删该依赖行 |
| **P1** | 行号锚错位：提案写 `:660` / `:630`，**实际是 `:666` / `:636`**；且 `:666` 已带大段双轴澄清 ⇒「单轴自声明」只对**前半句**成立 | 改行号；改「只回答」为「以权限为主轴、流程见旁注」 |
| **P1** | AC 1 对非 agent-委派格无定义：`front → build = ❌（经 delegate 插件工具，非 agent 委派）` 既非权限拒绝也非流程无消费者 | 给第三类（`通道不同`）或对该行豁免并写明理由 |
| **P1** | 缺**旁注 ↔ 格值**一致性判据：旁注是流程轴的第二真源，守卫只查格值 ⇒ 旁注可继续与格值矛盾 | 补判据 |
| **P1** | 缺负向用例（故意把一格权限轴改反 ⇒ 守卫红）+ 守卫**豁免清单** | 补齐 |

**归属 / 审查**：`docs/MULTI-AGENT-DESIGN.md` ∈ 治理面 ⇒ **architect** 写盘 + **oracle → critic 必审**（改表格行 + 自声明 + 可能改守卫）。

---

### 5. `front-agent-redesign`（P1 / 部分闭合 / 跨仓 e2e）

**实测**：验收报告 `.rddf/reviews/front-agent-redesign-acceptance.md`（2026-11-09）的**表头**自称「13 PASS / 3 PARTIAL / 1 判据需改（AC9）/ 3 NOT-TESTED（AC14/AC15/AC17）」，但**逐行复算**（17 行 AC）实为 **10 PASS / 3 PARTIAL / 1 判据需改 / 3 NOT-TESTED**（`13+3+1+3 = 20 > 17` ⇒ 表头数字**自相矛盾**）。

⚠ **AC 编号在 improvement 与验收报告之间已错位**（本报告实测）：报告 `AC9 = scope 越界可见`、`AC10 = 越界文件可见（检测层）`；improvement 的 `AC9 = grants 不可撤`、`AC10 = scope 越界**被拒**或**可见**`（**判据已按报告建议改好**）⇒ 报告的「1 判据需改（AC9）」在 improvement 侧**已经闭环**（落在 improvement 的 AC10），报告只是没回填。

| 级别 | finding | 下一步 |
|---|---|---|
| **P1** | frontmatter 写「已闭合的判据 **3** 条，未实测 **3** 条」⇒ 与验收报告（表头 13 PASS / 逐行 10 PASS）**三者互不一致** | 统一为**逐行复算**值：`部分闭合（10 PASS / 3 PARTIAL / 3 NOT-TESTED: AC14/15/17 · 1 已闭环: scope 越界判据已并入 AC10）` |
| **P1** | 验收报告**表头数字与表体不符**（`13+3+1+3=20` 对 17 行）⇒ 表头不能作判据引用 | 表头改为逐行复算值，或删表头数字只留指向表体的指针 |
| **P1** | `:17` 「本仓库（`~/.config/opencode`）**没有 openspec**，也没有 `openspec/changes/` 流程」= **事实错误**（`openspec/changes/archive/` 有 **42** 份归档），而它是「本 improvement 即 change 工件」的论证前提 | 删此句或改为「本仓多数 change 走内置流程」 |
| **P1** | **AC 编号在 improvement ↔ 验收报告之间错位**（`AC9`/`AC10` 指不同判据）⇒ 两文件按编号对照必然误读 | 二选一：① 验收报告回填为 improvement 的编号；② improvement 加一张「AC ↔ 验收报告编号」映射表 |
| **P1**（订正） | ⚠ **本条原先判为「AC9 缺新判据文本」——经复核为误判**：improvement 的 `AC10` 已是改好的判据（「被拒**或**可见」），缺的只是**验收报告侧的回填**与**编号对齐** | 不做判据改写；只做回填 + 对齐 |
| **P1** | AC14/15/17 全是「一次会话记录」，**无落盘路径 / 无日期 / 无审查者 / 不可机判** | 补落点（`.rddf/reviews/front-agent-redesign-acceptance-2.md`，含 sha/日期/判定行）+ 给未实测项**重测触发点** |
| **P1** | §实施结果「本轮未做」把 AC12（并发）与 AC17（failed/interrupted）列为「已知缺口」，但**仍在 AC 表里且未标不通过** | 逐条改标 `NOT-TESTED（2026-11-06）` |
| **P2** | G1（勿按 ADR D4 字面裁剪）与 G2（ADR 是终验权威，冲突以 ADR 为准）= 同一文档内**相反的顺序规则** | 写死「G1 是 D4 的**加严修订**，须回写 ADR 后才以 ADR 为准」 |

**归属**：跨仓（e2e 仓）+ 本仓 `.rddf/reviews/` 落点。

---

### 6. `model-fallback-runtime-e2e`（P2 / 待实施 / 跨仓 e2e · metis 已审 1 轮）

**实测**：§7 已处置 metis 12 条 finding；e2e 目标文件 `test_model_fallback_runtime.bats` **尚不存在**；探针记录 `.rddf/reviews/model-fallback-runtime-probe.md` **尚不存在**。

| 级别 | finding | 下一步 |
|---|---|---|
| **P1** | AC 前 6 条把「探针不通过 ⇒ 标不实施」与「实施完成」**混在同一批可勾 AC** ⇒ **零交付也能全绿闭合** | 分成两套终态（`已实施` / `已判不可达`），各自指定终态字面 |
| **P1** | 探针**总次数无上限**（探针⑤「换组合重探」），而对照臂有 2 次上限 ⇒ **不对称**（且探针花真额度） | 加探针上限（≤ 2 个 provider×id 组合，超则登记 token 终止） |
| **P1** | hermetic 断言「真配置 `~/.config/opencode/model-fallback.json` 逐字节不变」**缺存在性前置** ⇒ 真配置不存在时该断言**假绿** | 加「真配置存在」前置断言；不存在 ⇒ 该 AC 记 SKIP 并写明 |
| **P1** | 「全 skip」与「真跑通过」不可区分（bats 全 skip 也是 exit 0） | 显式区分两种终态 |
| **P1** | AC 要求 `auditor ≠ author`，但**没指定 auditor 是谁** | 指名（architect 或用户）或降级为「记录 auditor 字段，可为同一会话不同角色」 |
| **P2** | 探针① 若结论是「启动期被拒」⇒ 需把 `opencode.jsonc` 也转真文件 ⇒「真配置逐字节不变」的断言对象变成**两份**，AC 只写了 `model-fallback.json` | 补第二份 |

**归属**：e2e 仓新增 bats（本仓零产品代码改动）。

---

### 7. `rddf-status-improvement-status-mismatch`（P2 / 未立项 / 跨仓 + **本仓侧可做**）

**实测**：§9 已裁决 re-scope（2026-11-26，用户决定 B = 登记不承诺时点）；**本仓侧症状已被 v2.95 消除**（见 §一）；但正文与 §9 **两套判据并存**。

| 级别 | finding | 下一步 |
|---|---|---|
| **P0** | 同一文件两套判据：AC 1–2（「Total pending 不含已归档」/「STATUS 显示已归档」）vs §9（「**不做**按正文指针自动判 terminal」）⇒ 读者按 Acceptance 做会被 §9 否决 | Acceptance 改为**只剩本仓侧可做的一条**；产品侧模板项保留为独立 backlog 段落 |
| **P0** | 缺**终态枚举** + 守卫；且 `状态:` 值是**自由文本**（实测 26 份的 raw 值形如 `"✅ **已完成并归档**（2026-11-14 归档）"` ⇒ 前导标记解析靠产品侧 `_strip_markup` + `_LEADING_SYMBOL_RE`）⇒ 「什么是终态」在本仓**无判据** | 本仓侧立「`状态:` 前导标记**闭集枚举** + 守卫」（值 ∈ {未立项/待立项/已立项/规划输入/待审查/待回填/已推迟/部分闭合/待实施/已实施/已归档/已完成/已作废/…}）—— **本仓侧独立可做** |
| **P0** | 缺**反向漂移**用例：frontmatter 已归档但无散文状态行 ⇒ 本仓 `isClosedImprovement` 仍判**未关闭** ⇒ 29 份被当活文档扫（实测 §二·2.1） | 同批补该用例 + 明确本仓守卫的关闭判定**改为读 frontmatter**（与 CLI 同源） |
| **P1** | §Why 第 33 行「本仓的 improvement **没有** `状态:` frontmatter（本仓惯例 = 5 段无 frontmatter）」= **事实已过期**（现在 41 份**全有** frontmatter） | 删/改该句 |
| **P1** | §9 反例名单把 `delegate-base-resolved-return` 与另两份并列为「表面已完成、实际未完成」——**与事实相反**（它真做完了，只是**没关**）⇒ 该名单会被后人当判据引用而误判 | 改为「两份失真 + 一份**已完成待关闭**」 |
| **P2** | §What Changes 3 把窗口一致性写成「可行性已核」，但 AC20 窗口**确实会翻转**（`tests/config-guards.test.ts:5064-5075` 明写）⇒ 且 29 份**根本没有散文状态行** ⇒ 那条窗口守卫对它们**恒不触发** | 补耦合说明；窗口守卫加「行不存在 ⇒ 也算违规」 |

**⇒ 这份的最高杠杆点是池级的「终态枚举 + 守卫」**：它同时修 §二·2.1 的口径分歧、提案 5 的状态串错、提案 6 的不可达终态、提案 3 的关闭字面 —— **且全部本仓侧可做，不必等产品侧**。**建议单独立项**。

---

### 8. `role-matrix-allow-deny-guard-design`（P3 / 规划输入 / 归属 architect）

**实测**：§2 表格列了 3 种候选形态（B = 机读块 + 逐字比对）；§3 建议「分两步走」；§5 明写「为什么现在**不**直接实施」（两件都是设计决策 ⇒ 等用户裁决）。另实测：`.rddf/rollback/role-class-write-set.json` 的 `retire[]` 含 `class-write-scope-alignment` ⇒ **§2 后注记的警告属实**（G3 回滚会删掉 `role-class-write-set:verifier` 块）。

| 级别 | finding | 下一步 |
|---|---|---|
| **P0** | §3 步骤 1「文件系统可表达的部分」**无闭集定义**（按路径？按工具名？按动词？12 格谁分类、粒度多细都未定） | 立项前置工件：「6 行 × 2 列」**分类表**（每格标 机读/散文；若机读 ⇒ 指向 `capability:*` 的哪一行） |
| **P1** | §2 后注记把维护义务写成「若将来真执行回滚…请同步改写」= **读者提醒式散文义务**（本仓明令避免的形态） | 改为立项时**读 registry 的前置检查**，或把例子换成不受 G3 影响的块 |
| **P1** | AC3「复用 E-4/E-6」= **空 AC**（今天已满足 ⇒ 勾了等于没做） | 改为「点名某一行某一列并证其被覆盖」 |
| **P1** | 无 owner、无触发重估的事件 ⇒ 会永久停在池里（与提案 7 担心的「沉底」同型） | 立项前先定「触发重估的事件」，或明确降级为 ADR 输入 |
| **P2** | §1 的「6 行 × 4 列」是快照；`prompts/build.md` 的 `capability:build` 块**被 rollback 清单 pin**（`.rddf/rollback/commit-gate.json` edits[9]，实测 pin 的是 `prompts/build.md` 的 `capability:build` 块）⇒ 在角色表插逐字副本会**撞 pin**（同批须改清单） | 补该耦合说明 |

---

## 四、推进建议（下一步做什么）

### 4.0 裁决项 —— 4 个待裁决点 + 推荐

> **裁决依据**：每个裁决点给出「选项 / 各自代价 / **推荐** / 推荐的一行理由」。凡涉及**归档门 / 验收门 / 治理面**的，一律标「**需用户拍板**」—— 这三项都超出「下一步做什么」的技术判断范围。

#### 裁决 1：`role-gate-contract-diagnosis`（18/18 已完成，未归档）怎么收口？ —— **需用户拍板**

| 选项 | 代价 | 评价 |
|---|---|---|
| **① 补 verify 报告 + 手工归档** | 需写一份 `.rddf/reviews/role-gate-contract-diagnosis-verify.md`（逐条 AC + 工具证据）+ `git mv` 到 `archive/2026-12-02-…` + `openspec archive --skip-specs` + 指针同步 | ✅ **推荐**。与本仓既有 **42 份**归档的形态一致（`0161d3a` 即此形态）；`openspec` CLI **已可用**（v1.14.3）且 `openspec list` 认它 `✓ Complete` ⇒ 机械步骤无阻 |
| ② 保持不归档，显式登记缺口 | 零成本，但「每个 change 完成时必审」环节**持续未闭合**，且 `rddf status` 的 Active changes 区**长期挂 18/18** | ❌ 代价是持续性的：缺口每天都在待办池里 |
| ③ 走 `rddf archive` | — | ⛔ **不可用**（实测）：需 `openspec/<name>` worktree 分支，本仓 `git worktree list` 只有一个 master ⇒ 该路径走不通 |

**推荐 ①**，理由：机械路径已通（openspec CLI 可用 + 任务全勾），代价是一次 verify 报告的书写，而收益是**关掉一条永久挂在活跃列表里的 18/18**。⚠ 但**注意一个技术事实**：归档门的 `verifier_contract_check` 读的是 `.rddf/state/iteration.json` 的 `verification` 字段，而**本仓该文件不存在** ⇒ 严格模式（`RDDF_REQUIRE_VERIFIER_CONTRACT=yes`）会拒「verification missing」。⇒ 走 ① 时**不能只写报告**：还要么写 `iteration.json` 的 verification 条目，要么按「legacy fallback（仅告警）」走并**如实登记**该 fallback。**这一点必须由用户决定是否可接受**（用不用严格模式 = 是否承认「没跑 rdd-verifier skill」）。

#### 裁决 2：`subagent-contract-critic-reeval` 的入场门槛 `N ≥ 150` 怎么办？ —— **需用户拍板**

**实测（今天重算）**：`N = 93`（首轮 585 / 违例 93 / 豁免 78），门槛 150 ⇒ **不满足**。但更要紧的是**这个数字的口径已失效**：

| 事实 | 实测 |
|---|---|
| 规则自 2026-11-12 起**未变**（`lib/subagent-contract-core.ts` / `subagent-contract.json` / `prompts/critic.md` / 审计脚本全无后续 commit） | ✅ 核实 |
| 但 N 从基线 **112 → 92 → 93**（调用量同期 **349 → 536 → 585**，只增不减） | ⇒ **N 不是单调累积量**，与原提案「N 随调用增长」的假设**矛盾** |
| 拆开看：**93 条里 68 条是 `profileMissing`**（首轮 prompt 未装载 `review_profile` 段 ⇒ 被判 `missing-sections`），**真正的契约违规只有 25 条** | ⇒ 门槛 150 里**大部分是「profile 未装载」噪声** |
| 25 条真违规的周桶：W44:3 / W45:3 / **W46:19 / W47:0 / W48:0** ⇒ **近两周真违规已归零** | ⇒ 若按「真违规」计，趋势是**已达标**，不是「不够」 |

| 选项 | 代价 | 评价 |
|---|---|---|
| **① 改判据：以「真违规」（排除 `profileMissing`）为 N** | 需改提案的 AC 文本（判据真源在**归档 change** 的 proposal 里 ⇒ 须开新 change 承接，不能回改） | ✅ **推荐**。当前口径把「profile 未装载」与「真违规」混算 ⇒ 门槛**测的不是它声称要测的东西**（这与原提案「判据必须可被 audit 直接重算」的自设标准冲突） |
| ② 维持 `N ≥ 150` 不变 | 零成本 | ❌ 实测该门槛**近期不可能达成**（真违规已归零，剩余增长只来自衰减中的 profileMissing：W41:9 → W48:1）⇒ 会**永久挂活跃列表** |
| ③ 按「样本不足」结论直接关闭 | 需判断 AC13 的「继续 warn」结论是否还成立 | ⚠ 可行但**信息量低**：真违规归零本身就是更强的结论（不是「样本不足」，而是「近两周零真违规」） |

**推荐 ①**，理由：N 的口径问题不是本次新发现的**小瑕疵**，而是「门槛测的不是它声称要测的东西」——真违规 25 条且近两周归零，而混算噪声 68 条在衰减。⚠ 但**改判据要开新 change**（判据真源在归档件里，不可回改）⇒ 这是**跨 change 的动作**，建议与裁决 1 的归档动作**分开两个批次**，避免一次动两条判据链。

#### 裁决 3：池级「`状态:` 终态闭集」的**边界画在哪**？ —— **需用户拍板**

| 选项 | 代价 | 评价 |
|---|---|---|
| **① 闭集 = 产品侧现有词表**（终态 16 项：`已完成并归档`/`已实施并验收`/`已归档`/`已完成`/`已实施`/`已落地`/`已拆分`/`已取代`/`已合并`/`已拒绝`/`已作废`/`作废`/`implemented`/`completed`/`superseded`/`archived`；非终态 9 项：`未立项`/`待立项`/`已立项`/`draft`/`规划输入`/`backlog`/`待审查`/`待回填`/`已推迟`；部分闭合 1 项：`已闭合`） | 零跨仓依赖；**但产品侧词表无「已判不可达」** ⇒ 「不可达」只能用 `已作废（已判不可达）` 表达（实测 `terminal=True`） | ✅ **推荐**。闭集的作用是**防自造**（卡点 A 的教训）⇒ 闭集**必须能被 CLI 认**，否则守卫会把「合法但 CLI 不认」的值判红，或反之放过「CLI 不认却留在池里」的值 |

⚠ **闭集的判定必须是「前缀匹配」而非「全值相等」**（实测决定，否则守卫会假红 35 处）：产品侧 `classify_improvement_status` 的算法 = `_strip_markup`（去 `*` `` ` `` `"` `'` 与空白）→ `_LEADING_SYMBOL_RE`（去首部非字类符号，即 `✅` 等）→ **对前导标记做 `startswith`**。
⇒ 本仓现存 41 份里 **35 份的 `状态:` 值带后缀**（如 `已完成并归档 （2026-11-14 归档）`、`已实施（2026-11-25）`、`已完成并归档 … · 原记录：已批准·待实施`）⇒ **按全值相等比对会把这 35 份全判红**。
⇒ **正确形态**：守卫复用同一套「去标记 → 取前导标记 → **前缀命中闭集**」判定（与产品侧**同算法**），而非字符串相等。
⚠ 另注：`_PARTIAL_MARKERS` 的判定是 **`in`（子串）不是 `startswith`**（`已闭合` 命中 `部分闭合（…）`）⇒ 本仓的 `部分闭合（已闭合的判据 3 条，未实测 3 条）` 之所以能被识别为「部分闭合」，靠的是这条子串规则 ⇒ 闭集守卫若只做 `startswith`，会与 CLI **不一致**（CLI 判「部分闭合」，守卫判「未知」）。**⇒ 闭集守卫必须与产品侧逐条同算法，否则它自己就制造 §二·2.1 的那类分歧。**

⚠ **本仓已有一个「自造值」的活实例**（实测）：`model-fallback-runtime-e2e.md` 的 `状态: 待实施` —— **`待实施` 不在产品侧 OPEN 词表里**（OPEN 只有 `未立项`/`待立项`/`已立项`/`draft`/`规划输入`/`backlog`/`待审查`/`待回填`/`已推迟`），且它**不以 `已实施` 开头** ⇒ 它落进 CLI 的 **unknown fallback**（`return False, marker[:16]`）⇒ **它留在待办池是靠「未知 ⇒ 非终态」的巧合**，而不是靠一个被承认的状态值。
⇒ 这是卡点 A 的**现成反例**：它现在显示正常（`rddf status` 显示「待实施」），但**没有词表依据**；若产品侧哪次收紧 unknown fallback 的处理（例如把未知值也判为待讨论并折叠），或若有人把 `待实施` 归一化，这条就会变形。⇒ **闭集落地时必须把它一并处理**：要么把 `待实施` 加进产品侧 OPEN 词表（跨仓），要么本仓改用词表内既有值（如 `已立项` —— 该条确已由 planner 审完、有 `openspec/changes/` 载体）。**这个选择属于裁决 3 的一部分。**
| ② 闭集扩入「已判不可达」等新词 | 需**产品侧同批扩词表**（`improvement_status.py::TERMINAL_MARKERS`）⇒ 跨仓 | ⚠ 更干净但**跨仓**；且产品侧扩展需其自身的 oracle → critic |
| ③ 只做「本仓守卫改读 frontmatter」，不做闭集 | 成本最低 | ❌ 治标不治本：§二·2.1 的口径分歧只解决一半（「谁算终态」仍是散文） |

**推荐 ①**，理由：闭集的第一性目的是**本仓与 CLI 对同一份文件得出同一结论**；只要闭集取自 CLI 现有词表，这个一致性就**天然成立**，无需跨仓。⚠ 连带必须同步登记：「已判不可达」在产品侧**没有**对应词 ⇒ 本仓若要用它，**只能用 `已作废（已判不可达）`**（实测 `terminal=True`）；这也意味着**提案 6 的 AC 文字要改**，不能自造 `已判不可达` 当终态。

#### 裁决 4：`role-matrix-allow-deny-guard-design`（P3）现在动不动？ —— **需用户拍板**

| 选项 | 代价 | 评价 |
|---|---|---|
| **① 降级为 ADR 输入，不进改进池** | 零实现成本；草案已在 `.rddf/improvements/` 里，可作为 architect 的**讨论素材** | ✅ **推荐**。该草案 §5 自己写明「两件都是设计决策（哪些能机器表达 / 禁止怎么机读）⇒ 先出草案，**等用户裁决后再立项**」——**它要的是一次设计裁决，不是一个 change**；留在池里只会被当成「8 件待办之一」反复出现（这正是提案 7 担心的「沉底」同型） |
| ② 先落「6×2 分类表」再立项 | 需先做一次逐格分类（12 格 × 机读/散文判定） | ⚠ 可行，但**在裁决发生前做分类表是本末倒置** —— 分类表的切法本身就是那个待裁决的设计问题 |
| ③ 直接立项实施 | — | ⛔ 提案自己否掉了（§5） |

**推荐 ①**，理由：§3 步骤 1 的「文件系统可表达的部分」**无闭集定义**（按路径？工具名？动词？粒度？）⇒ 这不是可以边做边定的事。而草案的唯一价值是**给用户一次设计裁决的机会** ⇒ 做成 ADR 输入（architect 场景）比躺在改进池里更有效。

---

### 4.0.1 先决：两个会**卡住执行**的前置（实测确认，必须先解决）

| # | 卡点 | 实测证据 | 处置 |
|---|---|---|---|
| **A** | **`已判不可达` 不是 CLI 的终态标记** ⇒ 提案 6 判「不可达」后，条目会**永远留在待办池** | `classify_improvement_status('不实施（已判不可达）')` = `terminal=False`；产品侧终态词表**无**「已判不可达」（实测可用：`已作废` / `已取代` / `已归档` / `已完成` / `已实施`） | 提案 6 的「不可达终态字面」必须用**词表内**的字面（建议 `已作废（已判不可达）` ⇒ `terminal=True`），**不能自造**。⚠ 这正是第 2 项（终态闭集枚举）要根治的东西 ⇒ **第 2 项应先于第 7 项** |
| **B** | **`role-gate-contract-diagnosis` 归档门缺 verify 报告，且 `rddf archive` 路径不可用** | 该 change `tasks_complete=True` 但 `derive_status='committed'` ⇒ **不在** verifier 资格集 `{in_worktree, completed}` ⇒ `rddf rdd-verify --dry-run` 跳过它；`archive_gate_check` 的 `verifier_contract_check` 读 `.rddf/state/iteration.json` 的 `verification` 字段（**本仓该文件不存在** ⇒ 缺 ⇒ 「verification missing」，严格模式即拒）；且 `rddf archive` 需要 `openspec/<name>` **worktree 分支**（本仓 `git worktree list` 只有一个 master ⇒ 无此分支 ⇒ 该路径不可用） | **已由裁决 1 收敛** ⇒ 推荐「补 verify 报告 + 手工归档（`git mv` + `openspec archive --skip-specs` + 指针同步，见 `0161d3a` 的形态）」，并**同时**决定是否写 `iteration.json` 的 verification 条目（否则只能走 legacy fallback 告警并如实登记） |

### 4.0.2 推荐执行顺序（裁决后照此推进）

| 批次 | 内容 | 依赖 | 为什么这个顺序 |
|---|---|---|---|
| **批 1** | **关闭 `delegate-base-resolved-return`**（第一梯队第 1 项） | **无**（不需任何裁决） | 纯关闭动作，零风险、零依赖 ⇒ 裁决期间就能做完，先把池从 8 降到 7 |
| **批 2** | **池级终态闭集 + 守卫**（第一梯队第 2 项） | 裁决 3（闭集边界） | 闭集边界决定实现内容 ⇒ 必须先有裁决；**它同时是提案 6/7 与卡点 A 的前置** ⇒ 放在第二梯队之前 |
| **批 3** | **`role-gate-contract-diagnosis` 归档**（裁决 1） | 裁决 1 | 涉及验收门 ⇒ 需你拍板「是否承认 legacy fallback」；**独立于判据链**，可与批 2 并行 |
| **批 4** | **`subagent-contract-critic-reeval` 判据修正**（裁决 2） | 裁决 2 | ⚠ **必须与批 3 分开**：批 3 动的是归档门 + verify 报告，批 4 动的是**判据链**（真源在归档 change 的 proposal 里）⇒ 同批会同时动两条判据链，出问题无法二分定位 |
| **批 5** | 第一梯队第 3 项（ADR 增补，architect）+ 第二梯队第 4/5/6/8 项 | 各自裁决 | 独立于前四批 |
| **随时** | `model-fallback-runtime-e2e` 的**探针**（第二梯队第 7 项） | 批 2（终态字面） | ⚠ 探针**可能直接判「不可达」** ⇒ 在批 2 之前跑，会得到一个**无法正确落状态**的结论（卡点 A）⇒ **跑探针可以，但落状态必须等批 2** |

### 第一梯队 —— 本轮就能推，且**不依赖任何跨仓决策**

| 序 | 动作 | 归属 | 审查 | 理由 |
|---|---|---|---|---|
| **1** | **关闭 `delegate-base-resolved-return`**：封存 §A–§E、`状态:` 改终态字面、同批登记「非 verifier 传 base ⇒ 静默忽略」残余 | builder | 无需新审（纯关闭 + 登记） | 池中**最明确的一份**：工作已落地（v2.34 已记丙），只差关闭动作；不关就永远占待办池。⚠ **`docs/CHANGELOG.md` 无需再动**（v2.34 段已记「甲/乙关闭」）⇒ **不触治理面**；`.rddf/improvements/**` **不在**治理面清单 ⇒ builder 写集覆盖 ⇒ **本条可单方面完成**。实测：该文件无 verifier token、无散文状态行 ⇒ 关闭不引入扫描风险；A6 守卫只查**键存在** ⇒ 改**值**不触发 |
| **2** | **单独立项：池级「`状态:` 终态闭集枚举 + 守卫 + 本仓守卫改读 frontmatter」** | builder（机制面 `tests/**`） | **oracle → critic 必审**（`tests/config-guards.test.ts` ∈ 治理面清单 ⇒ 断言增删属治理面） | 一次修 4 份提案的表面失真 + 修 §二·2.1 的口径分歧 + **根治卡点 A**；**本仓侧独立可做**（不需产品侧）。⚠ 连带需处理：产品侧终态词表**当前无**「已判不可达」⇒ 本仓闭集若含它，CLI 侧不认 ⇒ 闭集须**以产品侧现有词表为准**，或同批登记产品侧词表扩展（跨仓，单独一批） |
| **3** | **推 `adr-front-knowledge-librarian-whitelist-annotation`**（先补闭集正向 AC + anchors） | architect | **只 oracle**（ADR 描述性措辞修订豁免路径） | 池中最便宜的一份：纯文档 + anchors，无契约变更、无跨仓 |

### 第二梯队 —— 需先补提案自身（**先改提案，再立项**）

| 序 | 动作 | 归属 | 前置 |
|---|---|---|---|
| **4** | `cross-repo-check-trigger-in-agent-checklist`：先裁决「补机检 vs 降级为主张」，真源改 prompt 内单行 | architect | 裁决 + 改 AC ⇒ 再走 oracle → critic |
| **5** | `delegation-matrix-fill-semantics`：先产出**全表 11×11 转换基线快照** + 修 5 种格值形态 + 修 `:666`/`:636` 行号 + 修失效的 librarian 反例 | architect | 基线快照 ⇒ 再走 oracle → critic（改表格行 ⇒ 必审） |
| **6** | `front-agent-redesign`：统一三处状态数（frontmatter / 验收报告表头 / 表体逐行复算）+ 对齐 AC 编号 + 修 `:17` 事实错误 + 给 3 条 NOT-TESTED 补落点与重测触发点 | builder（`.rddf/reviews/` 落点） | 状态串改动属「治理面元数据」⇒ 与第 2 项同批做 |
| **7** | `model-fallback-runtime-e2e`：补探针上限 / **两套终态字面（须用 CLI 词表内字面，见卡点 A）** / hermetic 前置断言 / auditor 指名 ⇒ 再开跑 | builder（跨仓 e2e） | 探针**可能直接判「不可达」** ⇒ 先跑探针再决定要不要写 bats |
| **8** | `role-matrix-allow-deny-guard-design`：先落「6×2 分类表」+ 定 owner + 定触发重估事件 | architect | 设计决策 ⇒ **待用户裁决**（§5 已明写） |

### 第三梯队 —— 现在**不**动

- `rddf-status-improvement-status-mismatch` 的**产品侧**部分（模板默认字段）：用户 2026-11-26 已决定「登记不承诺时点」⇒ 触发重估 = 产品侧下一次模板修订批。**本仓侧部分**并入第 2 项。

### 顺带 —— 两个 active change 的状态（非本轮审查对象，但影响待办池可见性）

| change | 实测 | 建议 |
|---|---|---|
| `role-gate-contract-diagnosis` | **18/18 tasks 全勾** + 已 commit（`6b7e1e9`）+ 已有 critic 审稿报告；**但未归档**（不在 `archive/` 下）+ **无 verify 报告**；**且 `derive_status='committed'` ⇒ 不在 verifier 资格集**（`{in_worktree, completed}`）⇒ `rddf rdd-verify --dry-run` 直接跳过它；`rddf archive` 需 `openspec/<name>` worktree 分支（本仓**没有** ⇒ 该路径不可用） | 走 verifier 验收 → 落 `.rddf/reviews/role-gate-contract-diagnosis-verify.md` → **手工归档**（本仓既有 42 份的形态：`git mv` + `openspec archive --skip-specs` + 指针同步，见 `0161d3a`）⇒ 详见 **§4.0 卡点 B**（含需用户裁决的分叉） |
| `subagent-contract-critic-reeval` | 1/14 tasks；**入场条件实测**：core hash ✅ 相同；`t1 − t0 ≥ 7 天` ✅（t0=2026-11-14 → 今 17 天）；**`N ≥ 150` ❌ —— 实测 N = 93**（首轮 585 / 违例 93 / 豁免 78） | ⇒ **N 的口径已失效，不只是「不够」**：① 规则自 2026-11-12 起**未变**（`lib/subagent-contract-core.ts` / `subagent-contract.json` / `prompts/critic.md` / 审计脚本全无后续 commit），但 N **112 → 92 → 93**，同期调用量 **349 → 536 → 585**（只增不减）⇒ **N 非单调累积**，与原提案「N 随调用增长」的假设矛盾；② 93 条里 **68 条是 `profileMissing`**（首轮 prompt 未装载 `review_profile` 段 ⇒ 判 `missing-sections`），**真契约违规只有 25 条**；③ 25 条真违规周桶：W44:3 / W45:3 / **W46:19 / W47:0 / W48:0** ⇒ **近两周真违规归零**。⇒ 详见 **§4.0 裁决 2**（推荐：改判据为「真违规」，须开新 change 承接，**不与归档批次混做**） |

---

## 五、本报告未覆盖 / 已知残留

1. **未逐条重跑 8 份的 Acceptance 判据**（多数是未立项的散文草案，AC 描述的是「实施后」的世界）⇒ 本报告审的是**提案内容质量与推进就绪度**，不是「方案该不该做」（后者归 architect / 用户）。
2. **未审查两个 active change 的实现正确性**（只看了它们的流程状态与归档门）。
3. **产品侧只读**：`/workspace/main/rdd-workflow` 全程只读，未改任何文件。
4. **metis 的 6 节输出是材料不是判据**；本报告逐条核对了它的关键事实断言（§二的口径分歧、`:666`/`:636` 行号、5 种格值形态、A6 名单已清空、29 份无散文状态行、`config-guards.test.ts:5094` 的 anchors 范式、`commit-gate.json` edits[9] 的 pin）—— **全部属实**；未逐条采纳其 P0/P1 建议（采纳与否见 §三各条「下一步」列）。
5. **未做**：任何写盘动作（除本报告本身）。提案文件**一个字未改** —— 改提案属 planner/architect 职责，不在本轮范围。
6. **本报告自身的一处订正**（见 §三·5 的「订正」行）：我最初把 `front-agent-redesign` 的「1 条判据需改」判成「缺新判据文本」，复核后为**误判** —— improvement 的 `AC10` 已是改好的判据，缺的只是验收报告侧的回填与编号对齐。已订正并把「表头数字 ≠ 表体逐行复算」作为**新 finding** 补入。
7. **未执行 §四 的任何动作** —— 本报告只给建议。§4.0 的 **4 个裁决项**（归档门 / N 的口径 / 闭集边界 / role-matrix 草案定位）都需要**用户拍板**后才动手；§4.0.2 给了按批次推进的顺序（批 1 关闭 `delegate-base-resolved-return` **不依赖任何裁决**，可先做）。
8. **工作树残留（非本报告造成）**：`.rddf/reviews/improvement-pool-review-2026-12-01.md`（本报告，唯一新增）与 `opencode.jsonc.opencode-go`（**新增 Alibaba Cloud provider 配置，与本任务无关、非本会话所写**；会话开始时工作树是干净的）⇒ 提交前需确认后者来源。
9. **§4.0 裁决 2 的 N 拆解已实测到「字段级」**：93 = 68 `profileMissing` + 25 真违规（`missing-sections`）；`profileMissing` 的定义在 `lib/subagent-contract-core.ts:352`（`!isResume && !hasSection(text, "review_profile")`）⇒ 「真违规」口径的**可机判表达式已存在**（`profileMissing === false`），换口径不需要新造判据机制。⚠ 但**换口径要开新 change**（判据真源在**归档** change 的 proposal AC 表里 ⇒ 不可回改）—— 这也是推荐 ① 的成本所在。
