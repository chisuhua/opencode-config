# 审稿记录：ADR-build-side-orchestration D13 增量（G-4 暂停态终止 / G-1 交付证据通道）

- 对象：`docs/adr/ADR-build-side-orchestration.md` 的 `### D13 D12 缺口裁定（G-4 / G-1）`（D13.1 + D13.2）+ 配套改动（D5 ⑤③/⑤④/控制映射句、D6 两句、D10 影响矩阵、D12 开头句与 `delegate` 出参句、后果/代价、风险、Verification V26/V27、选项对比表 K/L/M/N/O、元数据）+ `.rddf/reviews/front-switch-readiness.md`（§0/§4.1/§4.4/§5 同步登记）
- 日期：2026-12-26
- 审查者：oracle（arch，3 轮）→ critic（arch，2 轮）
- 用户裁决：G-4 与 G-1 **均取选项 ①**（G-4 = 扩展 `cancel` 授权到 `suspended`；G-1 = D2 信封升 `schema_version=3` 并新增 `delivery_evidence`）
- 审稿轮次：oracle 1 轮全审 + 2 轮窄复审（只验闭合）；critic 1 轮全审 + 1 轮窄复审（只验闭合）⇒ 同一 change 的 critic 轮次 = **2**（上限内）

## 1. oracle — 第 1 轮：`判定: REJECT`（7 条阻断）

1. **B1** D13.2 未闭合 `delegate` 的证据生产链与正常完成判据 ⇒ V27 可在缺口未闭合时全绿（假绿）。
2. **B2** `delivery_evidence` 子字段契约、校验器职责与 `delegate` 出参包装三重留白，却已强切共享 `schema_version=3`。
3. **B3** D13.1 机制定位写错（只扩 `expectedStates` 不生效）＋「旧路径保留期改变 `cancel` 行为」与 D9 过渡期真源 / 回滚无损矛盾（legacy `cancel` 与 D3 控制路径共用同一实现）。
4. **B4** 「置 `tombstone` + `claim_gen` ⇒ 旧 resume 不可复活」推理链不成立 ⇒ 可制造 `terminal` 假状态掩护下的幽灵写入者。
5. **B5** 取代关系声明与 D10 矩阵漏登多处已签批 ADR 明文冲突条款，且误述 `ADR-front-cancel-release` D7 现状（现行 D7 标题是「已知行为与 backlog」）。
6. **B6** 「G-4 与 G-1 必须同批」的硬约束因果错误，且与 D9/D12 切换前 readiness 举证顺序冲突。
7. **B7** 回滚清单逐字 `find` 锚点、既有清单回滚语义与钉住旧行为的测试均未纳入同步面 ⇒ 实现即测试红 / 回滚后版本撕裂。

**处置**：B1–B7 全部逐条修订（新增「证据生产与完成语义」小节 + 字段类型表 + 校验器职责 + 出参形状；新增「隔离要求」与「机制落点（更正三处门）」；新增「墓碑无出边」写面守卫并降级为**切换前置项**；取代面逐条列全 4 篇 ADR；「同批」改写为**真实原子性边界**；新增回滚清单与测试迁移清单）；SHOULD_FIX S1–S5 与 NIT N1–N2 一并处置。**每条阻断的机制断言均由 architect 对源码核验后确认属实**（非照单全收）。

## 2. oracle — 第 2 轮（窄复审，只验阻断闭合）：`判定: REJECT`（2 条未闭合）

- **B2** `still_running` / `no_work_evidence` 在类型表中是 `delivery_evidence` **子字段**，但完成判据与 D12 出参句把它们挂在 **`envelope` 顶层** ⇒ 落到 `envelope.still_running` 会被 D2「未知字段忽略」吞掉 ⇒ 实现与判据各写各的（假绿空间仍在）。
- **B1** 完成判据②③与 V27③ 未写死 `delivery_evidence` 非 `null` 前提与 `envelope.delivery_evidence.*` 路径；且「不得给出 `no_work_evidence=true`」在「缺失 ⇒ fail-closed」下不能靠省略键实现（只能取 `false`）。

**处置**：D12 出参句、D13.2 完成判据、D13.2「对 D12 的修订（两处）」②、V27②③ 四处统一改为「`envelope.delivery_evidence` 非 `null` + 子字段齐全 + `envelope.delivery_evidence.*` 明确路径」；形状规则补「标志位必须存在（不得靠省略键表达）⇒ 『不得给出 `=true`』的唯一合法写法 = 取值 `false`」。

## 3. oracle — 第 3 轮（极小复核，只验 B1/B2 闭合）：`判定: APPROVE`

- B1 已闭合：三分支均钉 `envelope.delivery_evidence.*` 路径 + 非 `null` 前提；B2 已闭合：顶层挂法已删（`:157` 与 `:214`② 文本一致）。
- 声明：第 3 轮为第 2 轮所指定的**机械闭合判据**（grep 无顶层挂法 + ②③ 有明确路径）的复核；已闭合项未重开。

## 4. critic（arch）— 第 1 轮：`REJECT`（2 BLOCKER + 3 SHOULD_FIX + 2 NIT）

- **BLOCKER 1** `evidence_base`/`evidence_head` 的 unborn 与非 git 编码自相矛盾且写死表内不可实现：`:195` 要求「须能区分『前值 = 无 HEAD』与『非 git 目录』」，而类型表写「unborn ⇒『无 HEAD』」（哨兵串 ⇒ 与「不可用 = null」冲突、格式未定义）且 `scope_check` 无权承载 repo-kind 区分。
- **BLOCKER 2** `verification=verified` 的 `provenance` 升级路径未定义：D6 写死 `host_observed` 仅由 host/插件写 ⇒ 严格读法下 adapter 只能写 `backend_self_report` ⇒ ① 分支不可达 ⇒ G-1 核心目的落空。
- **SHOULD_FIX** ① `:180`「仍不可达」缺「非 force」限定（`force` 只跳证据门 ⇒ 目标态仍可达墓碑）；② V27③「远小于超时窗」非机判用语；③ V26⑤「真实无后台写者」超出写面守卫覆盖面（上游复活残留为继承的既有残留）；④ `:175` 含行号级机制定位会 stale。
- **NIT** ① 审稿指针指向待创建文件；② readiness §4.4「实现待做」首条仍只列 `expectedStates` 扩集合。

**处置**：BLOCKER 1 → 新增三值 `evidence_basis`（`head`/`no_head`/`no_repo`）作区分载体（`scope_check` 不承担该区分）+ 端点编码三分支写死 + V27② 同步；BLOCKER 2 → 完成判据① 写死「`verified` 升级落点 = front 插件侧宿主证据提供方；**该提供方未落地前** adapter 保持 `backend_self_report` + 按 D6 降级 ⇒ ① 分支此前不可达、G-1 以该提供方落地为前提」+ 后果/代价增记该依赖（D6 写者句**未改** ⇒ 无新增取代面）；SHOULD_FIX ①–④ 与 NIT ①② 全部处置。

## 5. critic（arch）— 第 2 轮（窄复审，只验闭合）：**APPROVE**

- 0 BLOCKER / 0 SHOULD_FIX；2 BLOCKER + 3 SHOULD_FIX + 2 NIT **逐条确认闭合**（含四处「非 force」口径一致、V27③ 改为可机判、V26⑤ 收窄登记上游复活残留、机制落点加「起草时点快照」标注、审稿报告落盘 ⇒ 指针不悬空）。
- 声明：**不构成**对切换达标（AC-1/2/3、V02/V04、V20–V27）或 D12 readiness 的批准。

## 6. 状态

- **D13 已落入** `docs/adr/ADR-build-side-orchestration.md`（Status 仍 Accepted —— 本增量不改变整篇 ADR 的已决状态；与 D12 增量同例）。
- **未勾项保持**：AC-1/AC-2/AC-3、V02/V04、V20–V27、`openspec/changes/build-side-orchestration-adr/tasks.md` Task 5 ⇒ **本 ADR 不宣称 D12 readiness**。
- **机制面全部待 builder**（本批**只出语义**，未实现）：G-1 = 契约文档升 `schema_version=3` + 校验器新增 `delivery_evidence` 分支 + 全部 D2 生产者 + 证据生产链 + 完成判据 + **宿主证据提供方**（`verified` 升级前提）；G-4 = 隔离开关 + 三处门 + 映射层 + **墓碑无出边写面守卫**（切换前置项）；另须**同批重切回滚清单锚点**（`mapCancelPayload` / `submitAndWaitBuildTask` 段）与迁移 4 个测试文件、保持 legacy 用例不动。
- **待 planner 回填**（architect 无写权）：`proposal.md` 的 B2 正文行与 AC-4 的「（`schema_version=2`）」标注 + 建立 V26/V27 → AC 的映射。
- **归属未变**：G-2 治理面时态翻转/守卫迁移（`prompts/front.md` §八、`opencode.jsonc` 能力投影、`tests/config-guards.test.ts` 守卫对照表）仍归 architect 的**切面批**，且须与注册面切面（builder）同批；旧 ADR 消费面修订（D10）仍归切换后；D12 收口仍须用户签批。
- **登记项（不静默留尾巴）**：① ADR 正文 287 行 > 250 行目标（多决策 ADR 既有形态；D13 增量只增 2 条与配套段，决策/后果/备选仍占主体 ⇒ 未拆分，拆分需跨 ADR 引用 D1–D12 ⇒ 改动面远大于本次增量；**是否拆篇交用户裁决**）；② 多实例严格模式下「暂停后可终止」**非 force 路径**仍不可达（`force` 仍可达墓碑）⇒ 已写入 ADR/代价/readiness 四处；③ 上游复活残留（`ADR-front-stop-ownership` D3⑤）为**继承的既有残留**，本裁定不声称关闭 ⇒ 缓解仍是「释放后复检判活 + `stop_raced` 留痕」；④ 选项 O（D2 保持 v2、证据放工具包装层）已登记为备选（用户维持 ①）。
- **验证**：`bun test tests/` → **2198 pass / 1 skip / 0 fail**（71 文件）；`bash scripts/check-upstream-anchors.sh` → **OK（31/31）**。
