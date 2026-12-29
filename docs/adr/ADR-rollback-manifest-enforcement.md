# ADR：回滚可达性的强制化（L2）—— 机制登记表 + 机器判据（M1–M10）

## 元数据

| 字段 | 值 |
|---|---|
| Status | **Accepted**（2026-11-21：L2 已实施落地 —— 机制登记表 + 守卫 + 5 份清单的隔离副本演练全 PASS + 退役副本 `bun test tests/` **1032 pass / 1 skip / 0 fail**；第 6 轮增量：清存量债 ⇒ 加**组清单**能力（`manifest_ref`）+ baseline 按**组**重写。审查轮次与逐条处置见审稿报告） |
| Date | 2026-11-20 |
| Author | architect（主会话） |
| Parent | `ADR-commit-verification-gate`（「回滚 ≠ 彻底删除」+ V12 的机械载体）＋ `ADR-plan-delegate-engineering-session`（「形式可逆 ≠ 实质可逆」的实测）＋ `ADR-plan-multi-session-collaboration`（首个自包含清单） |
| 关联 change | **已归档**（2026-12-29）：`openspec/changes/archive/2026-12-29-rollback-manifest-enforcement/`（沿革：`backlog: rollback-manifest-enforcement` → 立项 → 实施 → 归档；AC1–AC9 见其 `proposal.md`） |
| AC 映射 | 本文 **V12 / V14 / V16 / V18** ↔ change 的 **AC1–AC9**（`openspec/changes/archive/2026-12-29-rollback-manifest-enforcement/proposal.md` 的 `## Acceptance`；第 9 轮实现批）：**AC1–AC2 → V18**（M10 形状与必填 / 评审周期与名单；V14 的「`proving` 缺 `proving_debt` ⇒ 红」子句亦由 AC1 覆盖）、**AC3–AC4 → V16**（V16⑦ 退役顺序 + 真树断言解耦）、**AC5 → V12**（M5 / V12 收窄）、**AC6 → V18 + V14**（`proving` 数据迁移与评审文件对应 —— 7 条 `proving` 合法态 + census + registry PASS）、**AC7 → V18**（D5b 旧债清理与指针）；**AC8–AC9 为实施级附加判据**（测试与全量验证 / 审查与原子批次，无对应 V 项）。逐条证据：`.rddf/reviews/rollback-manifest-enforcement-verify.md` |
| 审稿报告 | `.rddf/reviews/adr-rollback-manifest-enforcement-review.md`（审查完成后誊写，审查者只读） |
| 修订 | **2026-12-27（第 9 轮，用户授权路径 A；architect）**：① 新增 **M10 / V18**：`proving` **必填** `proving_debt`（`kind ∈ {bootstrap, upstream_consumer, interlocked}`；`retirement_requires` 按 **registry `mechanism` 身份** + 跨条目 **DAG**；`retire[]` 前置 = 目标已 `retired` 或同批 `retire[]`；评审周期真源 = `.rddf/reviews/rollback-proving-review.md` 的 `<!-- proving-review-epoch: N -->` + `<!-- proving-review-date -->` + 名单，registry 仅投影且须**精确相等**；`bootstrap` 仅当期：`since` 不早于评审日）；② 新增 **U14**（U12 T3 三选一 + `proving_debt` 语义面）；③ 收窄 **M5 / V12**：`verify.commands` 每条须 ∈ `{DEFAULT_VERIFY} ∪ verify_allowlist`（`DEFAULT_VERIFY` 必含）+ 白名单 argv 形态约束。**实现（`lib/**`）归后续 builder 批**。 **2026-11-30（第 8 轮，用户批准）**：补登 **V17**（已登记锚点上的共享 claim 相等）为 `tests/rollback-manifests.test.ts` 的「共享 claim」断言的**判据面出处** —— 闭合 v2.89 的「本批未做 ②」与 critic 的 SF7（新机器判据无治理出处）；**判据实现零改动**（`tests/**` 一行未动），只登记出处 + 对齐表述。⚠ 为什么不只在 `README.md` / `CHANGELOG` 登记：README 不是判据面，CHANGELOG 是仓库史（与文档史不可互替）。 |
| 修订（前序） | **2026-11-21（第 7 轮，用户批准）**：清单加**结构化退役** `retire[]` —— 组清单（G1）演练实测：`proving` 要求 `watch[]` 每条存在，而组清单的退役面正是删掉那两个 watch 文件 ⇒ drill 恒红；且 literal `edits` 的 `find` 必须锚定条目**当前状态文本**（`proving` / `active` 随证据流转 ⇒ 状态自指）⇒ 清单表达不了「把条目转 `retired`」⇒ D5 补机械退役通道 + 结构化操作的六条 fail-closed 约束 + V16 + U10③。**2026-11-21（第 6 轮，用户批准）**：清 10 条存量债的实测给出**组**这个粒度 ⇒ ① **组清单**能力：registry 条目加 `manifest_ref`（多机制可指向同一份清单）+ M1 第二子句改「清单集合 == {`manifest_ref` 去重集}」+ M2 改「清单声明的决策记录集合 == 指向它的条目的 `adr_primary` 集合（双向）」⇒ 清单 schema 加 `adr_related[]` + V15 + U11（组边界归评审）；② **baseline 按组重写**：10 条债 → **8 条合 3 组**（G1 delegate 槽位/停机/归属/取消释放内核链 4 条、G2 knowledge+delivery 2 条、G3 role_class+写集 2 条）+ **2 条判为「退役 = 重写」**（`role-session-identity` / `canonical-root-normalization`：教学面在原生段 + 实现面被 8 个（身份/租约）/ 5 个（`canonicalRoot`）生产文件依赖 ⇒ 归 `no-single-baseline` 豁免，证据 `.rddf/reviews/rollback-exempt-role-identity-canonical.md` + U12）。**2026-11-21（第 5 轮，用户批准）**：L2 **实施落地**后收口三处口径分歧 —— ① **新增 `state=proving` 过渡态**（实施期实测的**自举死锁**：机制落地的那个 commit 里，条目无法同时满足「`declared` 的 watch 路径尚不存在」与「`active` 的演练证据已回填」—— 证据只能由**已提交**的清单跑出来 ⇒ 必然晚一个 commit ⇒ 没有过渡态就永远转不了 `active`）⇒ M9 + D5 表行 + V14 + U10；② **V8 的判据形态**由「`git show` + 深比较」改为「**内容哈希**」（去掉 `last_drill` 后的 sha256）—— 同一谓词、**零 git / 零成本 / 不占真实仓预算 / 无自指回归**（按提交号比对会永远「晚于」）；③ **D4 的归类数字订正**为实测（**5 active / 10 unmanifested / 1 exempt / 0 declared**；`canonical-root-normalization` 的 change 已于 2026-11-10 归档 ⇒ 实现已落地 ⇒ 从 `not-implemented` 豁免改归 `unmanifested`）。**2026-11-21（第 4 轮）**：实施期发现**豁免闭集装不下 9 篇「机制在跑、清单待写」的 ADR**（现有 5 类都是「该机制**不该**有清单」的判断 ⇒ 硬塞即谎）⇒ 新增 `state=unmanifested`（**债**而非豁免）：必填 `pending_backlog`（存在性可机判）+ M7 + V13；D4 归类口径改「按真实性质归类」。**2026-11-21（第 3 轮）**：第二份清单（`model-fallback`）暴露 **M2 指针闭集缺口**（机制可以没有 ADR ⇒ 决策真源在 `.rddf/reviews/`）⇒ M2 改「决策记录闭集」+ U8 登记；并把 **V8 的判据形态**写实（按内容比对、排除 `last_drill` 字段 —— 按提交号比对会自指回归）。**2026-11-21**：实施期实测发现豁免闭集缺「无单一可回退状态」这一类（`role-gate` 的教学面自初始提交即存在）⇒ 新增 `exempt_class=no-single-baseline`（成立性归 U7）+ 背景段补论证。**2026-11-20**：首版 —— 逐条处置见审稿报告，本文只保留**结论** |
| 回滚清单 | `.rddf/rollback/rollback-manifest-enforcement.json`（`state: active`）—— 本 ADR 的退役 = 撤守卫 + 删 registry + 删本清单，属**低不可逆性**。⚠ **退役清单必须删本清单自身**：清单描述的是「如何撤掉 L2」⇒ L2 撤掉后它再无用途，且它的 `delete` 目标已不存在 ⇒ 漂移守卫对它恒红 ⇒ 必须同批删 |

## 背景与问题

**现状（L1）**：`.rddf/rollback/<mechanism>.json`（`delete` + `edits`）+ `bun scripts/rollback-drill.ts`（隔离 clone 里执行并跑验证）+ `tests/rollback-manifests.test.ts`（零成本漂移守卫：`find` 不唯一 ⇒ 套件红）。3 份清单已实测 PASS（`commit-gate` / `plan-topics` / `plan-delegate`）。

**L1 判不了的两件事**：

1. **「该有的清单在不在」** —— 现有守卫只判「已有的清单是否可执行」。一份清单都不写，套件照样绿（`≥2 份` 的计数断言对「删掉其中一份」零判别力）。
2. **「退役是否彻底」** —— `ADR-plan-delegate-engineering-session` 的实测给出反例：三步 + 3 处同步 ⇒ **套件绿**，但 `prompts/plan.md` 仍在教 plan 派发、文档仍说「plan 也是放行主体」、20 余处守卫仍要求 plan 覆盖派发契约 ⇒ **prompt 与权限层互相矛盾**（`docs/CHANGELOG.md` 的 v2.44 事故形态）。⇒ 判据不是「套件绿不绿」。

**要解决的问题**：把「机制退役前先备好可执行清单」从**善意**变成**流程义务**，并让「ADR ↔ 清单」的映射**可机判**（存在性 / 指针 / 生命周期），同时**不假装**判得了语义覆盖。

**闭合边界（必须写明，防误读）**：本 ADR **只能机判闭合 ①**（该有的清单在不在 / 映射是否完整）；对 **② 它只闭合「前置条件」**（机制落地时不得没有清单/豁免，见 D5 的落地 tripwire）——**检测「退役是否彻底」仍是 U3 / 评审**。不要按「② 也必须变红」来读本文。

**为什么现在做**：L1 的三份清单已验证格式泛化（含一个触到骨架的机制）⇒ 强制化的前置条件（格式稳定）已具备；再晚做，每新增一个机制就多一笔存量债。

**第二条实测发现（证据见审稿报告 §8）**：**机制 ⇒ ADR 并不成立** —— `model-fallback` 没有 ADR（其验收报告自述「本仓库无 ADR」）⇒ 决策记录可能在 `.rddf/reviews/` ⇒ M2 的指针闭集必须包含它，否则这类机制无法登记。

⚠ **该路径的机器覆盖从「登记那一刻」才开始**（登记后的机判完整：M2 强制指针存在 + ∈ 闭集 + == 清单 `adr`；无清单 ⇒ M2 必红）⇒ **「这个无 ADR 的机制该不该进 registry」这个触发器本身仍无机器信号** ⇒ 与 U6 同类，归评审（如实登记，不得宣称机器兜底）。

**清单做不到什么（实施期实测，证据见审稿报告 §7）**：清单的隐含前提是「存在一个可回退的先前状态」。**没有单一可回退状态**的机制（教学面自初始提交即存在、实现面被多个增量重塑过，回退任一面都会留下 prompt 与权限层的矛盾）⇒ 退役是**重写**，不是回退 ⇒ 需要 `no-single-baseline` 这个合法状态（否则会被硬塞进某个豁免类，或永远红）。

## 决策

### D1 登记面 = 以 **mechanism** 为键的 registry（`.rddf/rollback/registry.json`）

每条记录：`{ mechanism, adr_primary, adr_related[], state, watch[], manifest_ref?, exempt_class?, exempt_evidence?, retired_at?, notes?, proving_debt? }`（`proving_debt`：**`proving` 必填**，M10）。

- **键是 mechanism，不是 ADR**：一 ADR 多机制（`ADR-front-multi-backend` 的 D1/D7/D11 可独立退役）与一机制多 ADR（`plan-delegate` 的退役面横跨 4 个增量）都真实存在 ⇒ 以 ADR 为键必然表达不了。
- `adr_primary` 单值（用于「一致性」的判据锚点），`adr_related[]` 表达其余关联。
- `state ∈ {declared, unmanifested, proving, active, retired, exempt}`（**六态**；`proving` = **过渡态**，见 D5 的「自举死锁」段）。
- `pending_backlog?`（仅 `unmanifested` 必填）：指向**存在的**债指针文件，**按机制命名**（`.rddf/rollback/pending/<mechanism>.md`）—— 「该有清单但还没写」的**可查证、逐机制**出处。
- `manifest_ref?`（**`active` / `proving` 必填**）：指向**该机制所属清单**的文件名（`.rddf/rollback/<name>.json`）。⚠ **多个机制可指向同一份清单**（**组清单**）—— 机制之间存在**不可拆的内核耦合**时，退役必须同批 ⇒ 一份清单覆盖一组机制。**实测动因**（清 10 条存量债）：delegate 的槽位 / 停机 / 归属 / 取消释放是一条内核链（`cancel` 调用 `waitStopped` 与 `releaseSlotAuthorized`），拆开退役 ⇒ 另三者编译或判据破裂 ⇒ 「一机制一清单」的 1:1 模型**表达不了**。⇒ 组边界的正确性是**评审面**（U11）。
- **清单的 `adr`（单值）与 `adr_related[]` 的分工**：组清单的 `adr` = **组内核的引入 ADR**（G1 ⇒ `ADR-front-multi-backend`），组内其余机制的 ADR 进 `adr_related[]`；单机制清单的 `adr` = 该机制的 ADR、`adr_related[]` 留空。⚠ 机器**只判并集**（M2）⇒ 「谁坐 `adr` 单值」是**约定**（本行），不是判据 —— 写死是为了让未来的判据不会误依赖这个单值。
- registry 的**顶层**另有 `verify_allowlist[]`（M5 的**补充命令闭集白名单** —— **不替代** `DEFAULT_VERIFY`；条目可随时增删，不要求单调只增）与 `proving_review_epoch`（M10；须 == `.rddf/reviews/rollback-proving-review.md` 所载当期 epoch 的投影；**零 `proving_debt` 时可缺省**，缺省按 0）。
- registry 是**唯一登记面**；清单里不再重复登记 ADR 之外的元信息。

### D2 一致性只保留 **机器判据（M1–M10）**，其余**明确登记为不可判**

| # | 机器判据 | 判什么 |
|---|---|---|
| M1 | **集合相等（双向）** | `docs/adr/*.md` 全集 == registry 中**落在 `docs/adr/` 的 `adr_primary` 全集**（⚠ **只统计 `docs/adr/` 的 `adr_primary`** —— `adr_related[]` 只登记不校验（U5） —— `.rddf/reviews/` 指针**不参与** M1，其存在性/一致性由 M2 + U8 面负责；否则 review 指针会让右侧多出集合外元素 ⇒ 落地首日恒红）；**除 `registry.json` 外**的 `.rddf/rollback/*.json` 全集 == {`state ∈ {active, proving}` 条目的 `manifest_ref`}（**去重**后的集合；⚠ **含 `proving`** —— 过渡态**已写清单**，它的清单文件同样在集合里 ⇒ 只算 `active` 会把 `proving` 的清单判成孤儿文件 ⇒ 恒红）。⚠ **1:N 关系**（组清单）：一份清单可被多个机制指向 ⇒ 集合比对按**去重后的引用集**；反向：**每个 `active` / `proving` 条目必须有 `manifest_ref` 指向**存在的**清单文件**（清单的 `mechanism` == 文件名；组清单的 `mechanism` = **组名**） |
| M2 | **指针有效 + 有范围** | `state=active` 的 `adr_primary` 必须存在、必须落在**决策记录闭集**（`docs/adr/` ∪ `.rddf/reviews/*-verify.md`）、且**必须被其 `manifest_ref` 指向的清单声明**（清单的 `adr` ∪ `adr_related[]`）—— **集合相等（双向）**：该清单声明的决策记录集合 == 指向它的 **`active` ∪ `proving`** 条目的 `adr_primary` 集合（⇒ 一份清单不能声明没人指的 ADR，也不能漏声明；组清单的一组机制各指各的 ADR ⇒ 清单须**逐条声明**）。⚠ **必须含 `proving`** —— 过渡态也要过这一条（否则 M9（`proving` 的 `adr_primary` ∈ 声明集）与本条（声明集 == 指向者的 `adr_primary` 集）在「还没转 `active`」的中间态**互斥** ⇒ 债永远还不清）。⚠ **机制不一定有 ADR**（实测 `model-fallback` 无 ADR ⇒ 决策真源是其验收报告）⇒ 只认 `docs/adr/` 会让这类机制**无法合法登记** |
| M3 | **豁免闭集 + 前提可判** | `exempt_class ∈ {no-mechanism, one-way, not-implemented, superseded, no-single-baseline}`（`no-single-baseline` = **无单一可回退状态 ⇒ 退役=重写**）；多类同时成立时**按实际理由归类** —— 能举出**混合基线的 `git log` 事实证据**（教学面自初始提交即存在 / 实现面被多个增量重塑）时**不报 `one-way`**；成立性按所报类对应的 **U 条目或机器前提**评审；**所有豁免类**：`exempt_evidence` 必须指向**存在的**文件（把「任意写一句」的表态成本从 0 变成 >0）；`not-implemented`：`watch[]` 非空且**每条**路径当前**都不得存在**（任一存在 ⇒ 实现已落地 ⇒ `not-implemented` 是谎言 ⇒ 红）；`superseded`：`exempt_evidence` 指向存在的 successor |
| M4 | **落地 tripwire（`declared` 的出口）** | `state=declared` 必须带 `watch[]`（实现合入后**将存在**的路径）；其中**任一**路径已存在 ⇒ 该条目必须已转 `active`（有清单）或合法 `exempt` ⇒ 否则红 |
| M5 | **清单形态（防空壳）** | `edits[].find ≠ edits[].replace`（no-op 替换不算回滚）；`verify.commands` 非空 **且** 至少一条 == `DEFAULT_VERIFY`（`["bun","test","tests/"]`）**且** 每条 `c` ∈ `{DEFAULT_VERIFY} ∪ verify_allowlist[]`（逐元素精确相等；**2026-12-27 收窄**——原文「至少一条 == DEFAULT_VERIFY **或** ∈ allowlist」的 or 语义废弃）；`verify_allowlist[]` 每条为合法 argv（形态规则同 V12：非空字符串数组；`argv[0] ∈ {bun, bash, node, python3}`；`bun` ⇒ 第二 token 为 `test` 或存在的 `scripts/`/`tests/` 普通文件；shell/解释器 ⇒ 首个脚本操作数前**禁** `-c`/`-e`/`--eval`/`-p`（含 `sh -c`/`bash -c`），且 argv 须含至少一个**存在**的 `tests/`/`scripts/` 下普通文件）；`exempt_evidence` **不得**指向 `adr_primary` 或 `registry.json`（自证不算证据） |
| M6 | **退役证据可判** | `state=retired` 的 `retired_at` 形状合法（ISO 日期）+ `retired_evidence` 指向**存在的**文件 |
| M7 | **债可见（`unmanifested`）** | ① `pending_backlog` = `pending/<mechanism>.md`（**按机制命名** ⇒ 债文件集合 == `unmanifested` 机制集合，双向相等）；② `watch[]` 非空且**每条当前都存在**（**机制在跑的锚点** —— 与 M4 的 `declared`（watch 指向**未来**路径）恰是对偶，两态机器可分）；③ `adr_primary` 见 **M8**（指针闭集对全部状态生效） |
| M8 | **指针闭集（全部状态）** | **任何** `state` 的 `adr_primary` 必须存在、且 ∈ 决策记录闭集（`docs/adr/` ∪ `.rddf/reviews/*-verify.md`）⇒ 根治**全部状态**的悬空指针洞（此前只有 `active` 受 M2 约束）；M2 保留 `active` 专属的「== 对应清单的 `adr` 字段」 |
| M9 | **过渡态（`proving`）可判** | `state=proving` ⇒ 清单**必须存在**（`manifest_ref` 指向它）+ `adr_primary` ∈ 该清单声明的决策记录集合（**∈ 关系**；M2 的**集合相等**是另一条谓词，两者并存不冲突）+ `watch[]` 非空且**每条当前都存在**（机制**已落地**）+ **不得**挂 `pending_backlog`（它有清单 ⇒ 不是债）+ `last_drill` **可缺失**（**一旦存在则按 V8 判新鲜**）⇒ 回填证据 ⇒ 转 `active` |
| M10 | **`proving` 债务结构化 + 评审周期** | 详 **D5b**：`state=proving` ⇒ `proving_debt` **必填**（非 `proving` 态挂它 ⇒ 红）；`kind ∈ {bootstrap, upstream_consumer, interlocked}`；`upstream_consumer` ⇒ `retirement_requires[]` 非空（= registry `mechanism` 名，存在、≠ 自身、跨条目成 **DAG**）+ `close_conditions[]` 非空 ⊆ `{upstream_retired, adr_decision}` 且**含** `upstream_retired` + `evidence`；`interlocked` ⇒ 无 `retirement_requires` + `close_conditions == ["adr_decision"]` + `evidence`；`bootstrap` ⇒ `close_conditions == ["drill_pass"]` + 无 `retirement_requires` + **不在评审名单** + `since` 日期 **>=** 评审记录 `proving-review-date`（同日允许；无评审记录按 epoch=0）；`evidence` = 归一化（`normRel(p)===p`、无 `..`、非绝对、resolve 不出仓）相对路径的**普通文件**（`isFile`）、同归一化后 ≠ `adr_primary`/`registry.json`；`review_epoch` == `registry.proving_review_epoch` == 评审记录 `<!-- proving-review-epoch: N -->`（**精确相等**）；评审名单（`- <mechanism> <kind>`）↔ 长期债 mechanism 集合**双向相等**且 kind 一致；有 `proving_debt` 而记录缺失/非法 ⇒ 红（零债时可无记录）；**关闭凭据（选项 1）**：① `retire[]` 路径 ⇒ `retirement_requires` 每个目标须 `state === "retired"`（应用前 registry）或同批 `retire[]`（V16⑦ 硬判）；② 手工 `proving→active` 路径 ⇒ 机器只判「同批清 `proving_debt`（残留 ⇒ 红）」+ `close_conditions` 只作声明集合、**不**作机器旁路（含 `adr_decision` 亦然）；上游已 `retired` 前置与 `interlocked` 关闭凭据真实性 ⇒ **U14**（机器只判形状/证据存在） |

**不可判（写进本文末尾的「已知不可机判」表，任何守卫不得宣称覆盖）**：

- U1 **语义覆盖**：清单的 `delete+edits` 是否覆盖 ADR 回滚口径宣称的**全部面**（配置 / 实现 / prompt / 文档 / 守卫五类）。
- U2 **豁免理由成立性**：`one-way` 是否真是单向门、`no-mechanism` 是否真没有可退役增量。
- U5 **归属诚实性**：`adr_related[]` 只登记不校验 ⇒ 把新机制挂到旧 ADR 的 `adr_related` 里、`adr_primary` 指一篇无关 ADR，M1/M2 仍绿。**只登记、不加判据**（加判据需要语义判断）。

### D3 强制点 = `bun test tests/`；效力边界写死

- 判据落在**唯一真实闸门**（本仓无 CI、无生效 git hook）。
- 文案必须写明：**「不跑测试 ⇒ 不强制」**。禁止写成「CI 强制」「流程保证」。
- **沉默 = 违规**：**新增** ADR 若既不给清单也不给闭集豁免 ⇒ 必红（由 M1 的「ADR 全集」一侧兜住）。⚠ **修订既有 ADR 新增一个机制**时集合不变 ⇒ **零信号** ⇒ 登记为 U6（评审面）。
- 「必须」的**时点** = **实现合入时**（不是签 ADR 时）：未实施的 ADR 用 `state=declared` 或 `exempt(not-implemented)` 表达，不产出物理上不可能存在的清单。

### D4 追溯口径 = **baseline 快照**，不逐篇补清单

- 15 篇 ADR（含本文）**全部**进 registry（存量债可见），**外加**「无 ADR 的机制」条目（`model-fallback` ⇒ 其决策记录在 `.rddf/reviews/`）。每条按**真实性质**归类，不硬塞：
  - `active` = 已有清单（**5**：`commit-gate` / `plan-topics` / `plan-delegate` / `model-fallback` / **本文自身**）；
  - `unmanifested` = **机制在跑、清单待写**（存量债：带 `pending_backlog` 逐机制指针）—— **8** 条，按**内核耦合**合成 **3 组**（**组清单** ⇒ 一份清单覆盖一组机制 ⇒ 退役**必然连带**同组机制 ⇒ 组边界的正确性归评审，见 U11）：
    - **G1 `delegate-slot-kernel`**（**4** 条：`front-multi-backend` / `front-stop-confirmation` / `front-stop-ownership` / `front-cancel-release`）—— 槽位 / 停机 / 归属 / 取消释放构成**不可拆的内核链**：实测 `cancel`（CR）直接调用 `waitStopped`（SC，`lib/delegate-async.ts:2369`）与 `releaseSlotAuthorized`（SO，`:2451`），而 `markCancelPending`（CR，`:2575`）是 MB 的 reconcile 排除条件 ⇒ 拆开退役 ⇒ 另三者**编译或判据破裂**；
    - **G2 `delegate-knowledge-delivery`**（**2** 条：`front-knowledge-capability` / `delegate-delivery-evidence`）—— 共用 `kind` 契约与 ledger / `outcome` 枚举（DE 的判定式第二行就是 `kind === "engineering"`）；
    - **G3 `role-class-write-set`**（**2** 条：`backend-handoff-role-class` / `class-write-scope-alignment`）—— 共用 `classAllowRoots`（实现在 `lib/delegate-core.ts:903`，**不在** `lib/role-policy.ts`）与 3 份 prompt 的同一行；
  - `exempt` = **该机制不该有清单**（**3** 条，全为 `no-single-baseline`）：教学面自初始提交即在的 `role-aware-permissions` + **混合基线的 2 条**（`role-session-identity` / `canonical-root-normalization`）—— 判据是**两环**（缺一不可）：① **教学面原生 ⇒ 没有 `find/replace` 形态** —— 回退教学面 = 删 `prompts/build.md` 的**原生**角色矩阵段（实测 **39 处红** + `## 输出` / `§HANDOFF` / `§越权处理` 的引用悬空）⇒ 只能**重写**；② **连带面落在 `active` 机制上 ⇒ 「回退到先前状态」的前提不成立** —— 身份/租约被 **8** 个生产文件 import（含机制自身 2 个 ⇒ **6** 个外部依赖方），`canonicalRoot` 被 **5** 个 import ⇒ 退役要连带回退 **G1 的 delegate 两根基模型**与**两个门禁插件**（`commit-gate` / `role-gate`，二者各有自己的清单 ⇒ 已被登记为 `active`）⇒ 目标态是**新设计**而非历史态 ⇒ `delete + edits` 表达不了。证据见 `.rddf/reviews/rollback-exempt-role-identity-canonical.md`；
  - `declared` = 已签未落地（本文落地前；落地后转 `active` ⇒ 实测 **0** 条）。
  - ⚠ **实施期订正（第一批 · 数字）**：本文初稿把 `canonical-root-normalization` 归为 `not-implemented` 豁免（其 ADR 的 Status 行写「未实施」）⇒ **实施期核实：其 change 已于 2026-11-10 归档** ⇒ 实现**已落地** ⇒ 不是 `not-implemented`。
  - ⚠ **实施期订正（第二批 · 粒度）**：清这 10 条债的实测给出**组**这个粒度 —— **8 条**按内核耦合合成 3 组（各组一份清单），另 **2 条**（`role-session-identity` / `canonical-root-normalization`）经依赖图核实为**退役 = 重写**（身份/租约被 7 个生产文件依赖、根归一被 5 个依赖 ⇒ 退役要连带回退 delegate 的两根基模型与两个门禁插件）⇒ 归 `no-single-baseline` 豁免。⇒ 豁免从 1 条增至 **3** 条，但**每条都带可查证的证据文件**（M3 的表态成本 > 0）。
  - ⚠ **实施期订正（第三批 · G1 落地，第 7 轮）**：G1 的组清单已写（`delegate-slot-kernel`）⇒ registry 中该组转 `proving`（演练回填后 `active`）⇒ 上文「`unmanifested` 8 条」是**签批时的快照**；当前数字以 registry / census 为准（G2/G3 亦已写清单并转 `active` ⇒ 当前 census = **14 `active` + 3 `exempt` + 0 `unmanifested`**）。
- 新增/修订 ADR：只允许 `active` / `proving`（**带清单 + `manifest_ref`**）或闭集 `exempt_class`（**新登记的机制先落 `proving`**，演练回填后转 `active` —— 见 D5 的自举死锁段）。
- ⚠ **`unmanifested` 仅限 baseline 存量**（本次实施期一次性登记）—— 它**不是**新增 ADR 的出口。⚠ **本句是评审面约束**（机器判不了「这条是不是 baseline 存量」；新增 ADR 冒充存量只能靠评审拦）⇒ 与 U6 同类，如实登记见 U9。
- **不得**逐篇补清单：`role-aware-permissions` 的「回滚」是**切换失败的回退语义**、`front-multi-backend` 的「不可回滚」是**单向门表述** ⇒ 关键词口径会把它们判成假阳性（实测 7 篇命中里 2 篇是假的）。

### D5 生命周期：`declared → proving → active → retired`（**落地即红**）

| state | 清单 | 必填字段 | 机器前提（不满足 ⇒ 红） |
|---|---|---|---|
| `declared` | 不需要 | `watch[]` | `watch[]` 非空；**任一**路径已存在 ⇒ 必须已转 `active` 或合法 `exempt` |
| `proving` | **必须存在** | `adr_primary`、清单 `adr` 一致、`watch[]`（每条**当前都存在**）；`last_drill` **可缺失**；`proving_debt` **必填**（M10） | M1 + M2 + M9 + **M10**（形状/周期/状态约束）；证据回填 ⇒ 转 `active`（**同批清 `proving_debt`**） |
| `active` | **必须存在** | `adr_primary`、清单 `adr` 一致、清单 `last_drill{sha,at,result}`（**存量清单逐份回填**） | M1 + M2 + M5 + **M10**（不得留 `proving_debt`） |
| `retired` | **不得存在**（执行后删除） | `retired_at`（ISO 日期）+ `retired_evidence`（机读路径字段，**须存在**；`notes` 只留人读，不参与判定） | M1（清单集合不含它）+ M6 + **M10**（不得留 `proving_debt`） |
| `unmanifested` | **不得存在** | `pending_backlog`（**须存在**）、`watch[]`（每条**当前都存在**） | M7（债可见；**不是**豁免 ⇒ 不得用它躲清单） |
| `exempt` | 不需要 | `exempt_class`、`exempt_evidence`（**须存在**） | M3（`no-single-baseline` 的成立性见 U7） |

- `retired` ⇒ **删除清单文件**：退役后的清单 `find` 必然不匹配 ⇒ 留着会让 `planDrill` 恒红 ⇒ 恒红的守卫会被绕过。`retired_evidence`（**机读字段**）= 该条目的 `adr_primary`（**退役依据出处**）；演练 / 评审报告走 `notes`（人读）+ git 历史兜底 —— 两者**不同物**，不共用一个字段（第 7 轮口径统一）。
- `declared` **不是零成本恒绿口**：`watch[]` 是实现落地后将出现的路径（例：`plugins/foo.ts`）⇒ 实现一落地，路径就存在 ⇒ 该条目**必须**同批转 `active`（或给合法豁免）⇒ 否则红。这把「评审义务」变成机械信号。
- **两态不变式（机器可分的对偶）**：`declared` = 机制**未落地**（`watch[]` 指向未来路径，任一存在 ⇒ 必须离态）；`unmanifested` = 机制**已落地、清单未写**（`watch[]` 指向现有路径，锚点腐烂 ⇒ 红，逼迫重新表态）。
- **自举死锁 ⇒ `proving` 过渡态（实施期实测）**：机制**落地**的那个 commit 里，条目无法同时满足「`declared` 的 watch 路径尚**不存在**」（M4 的落地 tripwire）与「`active` 的演练证据**已回填**」（D5 的必填）—— **证据只能由已提交的清单跑出来 ⇒ 必然晚一个 commit** ⇒ 二选一 ⇒ 永远转不了 `active` ⇒ 登记表本身无法完成一次登记。`proving` = **已落地 + 清单已写 + 演练待回填**：证据**可缺失**（存在即须新鲜 ⇒ V8 照判），回填 ⇒ 转 `active`。
- **`proving` 的允许迁移边**：回填证据 ⇒ `active`；重新定性为「不该有清单」⇒ `exempt`（须给闭集 class + 证据）；机制退役 ⇒ `retired`（删清单 + `retired_at` + 证据）。⚠ **任何非 `proving` 态均不得残留 `proving_debt`**（含 `proving → exempt`；M10）。
- `unmanifested` 的**允许迁移边**：写清单 ⇒ `active`；重新定性为「不该有清单」⇒ `exempt`（须给闭集 class + 证据）；机制退役 ⇒ `retired`（删清单 + `retired_at` + 证据）。
- `active` 的**允许迁移边**（第 7 轮补齐）：机制退役 ⇒ `retired`（清单 `retire[]` 转态 + 同批自删）；清单内容变 ⇒ `proving`（V8 哈希不匹配 ⇒ 红 ⇒ 重跑演练后回填）。
- **退役的机械通道 = 清单的 `retire[]`**（第 7 轮，实施期实测倒逼）：清单加 `retire?: string[]`（机制名列表）—— drill 在隔离副本里按**结构**（解析 JSON 对象，不做文本替换）把条目转 `retired`：`retired_at` = 演练日期、`retired_evidence` = 该条目的 `adr_primary`、撤 `watch` / `manifest_ref` / `pending_backlog` / `proving_debt`。**为什么不能用 `edits`**：literal `find` 必须逐字锚定条目**当前状态**（`proving` / `active` 随证据流转）⇒ 同一份清单无法同时适用于过渡态与稳态（实测：G1 清单锚 `proving`，回填证据转 `active` 后 `find` 命中 0 次 ⇒ 漂移守卫恒红）⇒ **状态自指**。结构化操作只依赖条目**身份**（mechanism），不依赖可变字段。
- **`retire[]` 的 fail-closed 约束**（`planDrill` 判，不猜意图；**编号与 V16 逐条对齐**）：① registry 存在且可解析；② 名字在 registry 中存在（**组内重名 ⇒ 红**）；③ 来源态 ∈ {`active`, `proving`}（已是 `retired` ⇒ 红：重复退役只会掩盖漂移）；④ 该条目的 `manifest_ref` == 本清单的 `mechanism`（**不得跨清单改别人的条目**）；⑤ 清单不得同时 `delete` 掉 `registry.json`（唯一例外 = **L2 自身清单**：`mechanism == rollback-manifest-enforcement`，它退役整个登记面 ⇒ 不用 `retire[]`；**该清单若同时声明 `retire[]` ⇒ 红**）；⑥ 清单的 `edits` 不得触碰 `registry.json`（同一文件两条写入的胜负未定义）；⑦ 待退役条目的 `proving_debt.retirement_requires` 每个目标 T 须已 `retired`（应用前 registry）或同批 `retire[]`（V16⑦）。⚠ **校验材料 = 应用前的 registry 原文**（在 `edits` 模拟**之前**读）—— 否则 `edits` 改 registry 会以另一种形态制造状态自指。⚠ `unmanifested` 的退役仍走人工（无清单可承载 ⇒ 删债指针 + 转 `retired` 两步）。⚠ **部分退役**（组里只退一部分）⇒ 清单须**同批**更新（`retire[]` 去掉已退役者、`delete` / `edits` 收窄到剩余面），否则漂移守卫红（重复退役 / 目标不存在）。
- **真执行 = 在真实仓重跑 `applyDrill`，禁止搬运旧 drill 副本的产物**：`retired_at` 取**实际执行**当天；把旧副本里已转 `retired` 的 `registry.json` 拷回真实仓会让日期撒谎且机器判不了（与 U10② 同族，见 U10③）。
- **退役完整性由 M1 兜住（不另设判据）**：清单 `retire[]` 掉自己的全部指向者后若还留着自身 ⇒ 它成了**孤儿清单**（refs 去重集不含它）⇒ M1 红 ⇒ 逼清单自删（与 D5「`retired` ⇒ 删除清单」一致）。
- 豁免不得成为洗白通道：`exempt_class` 闭集之外的值 ⇒ 红；`exempt_evidence` 必须指向存在的文件（表态成本 > 0）。豁免条目**只增不减**本身不红（避免为绿而逼人补假清单），但新增豁免需在评审里说明（U2）。

### D5b `proving` 债务登记与退役顺序（2026-12-27；M10 / V18 / U14）

- **必填（判别联合）**：`state=proving` ⇒ **必须**带 `proving_debt`（缺 ⇒ 红；非 `proving` 态挂它 ⇒ 红）。三种 `kind`：`bootstrap` = **正常两提交自举**（`commit → drill → 回填`；不进评审名单；**只允许当期**：`since` 日期须**不早于**（`>=`）评审记录 `proving-review-date`（同日建档允许）⇒ 评审周期推进后仍为 `bootstrap` 的条目**自动红**，须重新定性为长期债并进当期名单、或关闭）；`upstream_consumer` / `interlocked` = **长期债**（须进当期评审名单）。
- **形状（唯一真源 = registry，M10）**：`proving_debt{ kind, review_epoch, close_conditions[], retirement_requires?, evidence?, since? }`：
  - `upstream_consumer`（**单向依赖**）：`retirement_requires[]` 非空（元素 = registry **`mechanism` 名**，须存在、≠ 自身；跨条目边须成 **DAG**）；`close_conditions[]` 非空 ⊆ `{upstream_retired, adr_decision}` 且**含** `upstream_retired`；`evidence` 必填。
  - `interlocked`（**双向互锁 / 无单向解**）：**不得**带 `retirement_requires`；`close_conditions == ["adr_decision"]`；`evidence` 必填（指向评审裁定/证据文件）。
  - `bootstrap`：`close_conditions == ["drill_pass"]`；**无** `retirement_requires`；`since` 必填（YYYY-MM-DD）；不入评审名单。
  - `evidence`：仓库内**归一化**（`normRel(p)===p`、无 `..`、非绝对、`resolve(root,p)` 不出仓）相对路径的**普通文件**（`isFile`）、同归一化后 ≠ `adr_primary` / `registry.json`；**只承载人读叙事**（观测失败 / 根因 / 禁走捷径）—— 结构化字段**唯一真源 = registry**；既有 `.rddf/rollback/debt/*.json` 的重复结构化字段随实现批废止/迁移（`debt/` 孤儿文件同批清理）；现状它不参与判据 ⇒ 非双真源。
  - **评审周期**：真源 = `.rddf/reviews/rollback-proving-review.md`（architect 写面；builder 技术上可写、流程上不得动）—— 全文**恰好 1 个** `<!-- proving-review-epoch: <N> -->`（N ≥ 1 整数）与 1 个 `<!-- proving-review-date: YYYY-MM-DD -->`，其后逐行 `- <mechanism> <kind>`（kind ∈ `{upstream_consumer, interlocked}`）；**名单 ↔ 挂长期债的 mechanism 集合双向相等**，每条 kind 与 registry 一致。`registry.proving_review_epoch` 是 `N` 的**投影**；每条 `proving_debt.review_epoch == N`（**精确相等**，禁未来值）。**零 `proving_debt` ⇒ 评审文件与顶层 epoch 均可缺省**（缺省按 0）；**首次挂任一 `proving_debt` 必须同批建评审文件 + 写顶层投影**（缺/非法 ⇒ 红）。⚠ `registry.json` 由 builder 写、评审真源由 architect 写 ⇒ **epoch 变更须两角色同批同步**（否则红）；评审是否**真发生** ⇒ U14。
- **状态转移**：`proving → active` / `retire[]` 必须**同批**清 `proving_debt`（非 `proving` 残留 ⇒ 红）；`proving` 内**不得**无凭据改长期债定性（`kind` 须与当期评审名单一致 ⇒ 改 kind / 删 `retirement_requires` 须先改评审名单）。
- **关闭须凭据（选项 1）**：`upstream_consumer` 离开 `proving` 的两条路径分开判 —— ① **`retire[]` 路径**由 `planDrill` **V16⑦** 硬判：`retirement_requires` 每个目标须 `state === "retired"`（应用前 registry）或同批 `retire[]`；② **手工 `proving→active` 路径**机器只判「同批清 `proving_debt`（残留 ⇒ 红）」+ `close_conditions` 只作**声明集合**、**不**作机器旁路开关（含 `adr_decision` 不豁免）—— 转后快照已不含 `retirement_requires`，无历史输入的 `checkRegistry` 判不了上游前置 ⇒ **上游已 `retired` 前置归 U14 人审核 `registry.json` diff**。`interlocked` 无上游 ⇒ 机器只判形状与 `evidence` 存在，关闭凭据真实性 ⇒ **U14** 人审。V16⑦ / V18 判机判面。⚠ **同 `manifest_ref` 成员不要求债字段一致**（机制身份为主键，部分退役按 D5；组级意图归 U11 评审）。
- **退役顺序前置（`planDrill` / `retire[]`，V16⑦）**：待退役条目若有 `proving_debt.retirement_requires`，每个目标机制 T 须满足「应用前 registry `state === "retired"`」**或**「T 也在本清单同一 `retire[]` 内」；否则红（fail-closed）。⚠ **跨清单「同一原子批次联合退役」当前不支持**（drill 一次只应用一份清单）⇒ 只能按「先退上游（并 rebase 下游清单）→ 再退下游」的顺序单清单通道；多清单有序联合退役**另案**。

### D6 单向树，不成环

- ADR → registry：ADR 元数据加**机读行** `<!-- rollback: mechanism=<name> -->`（可选，仅用于人读导航）。
- registry → 清单 / ADR：单向引用。
- **清单不反向读 ADR 正文**；**新增** ADR 正文**不写清单路径**（避免改名级联与第二真源）。
- **`retire[]` 不构成反向引用**（第 7 轮）：清单由此获得的只是**退役操作声明**（按 `mechanism` 身份），它**不读** registry / ADR 的内容做判断；状态真源仍只在 registry，且写通道被 V16 ⑤⑥ 收敛为唯一一条结构化路径（`delete` / `edits` 触碰 `registry.json` 均红）⇒ 是对写入面的**收窄**，不是 D6 树的反向边。
- ⚠ **既有 ADR 已在正文写了清单路径**（`ADR-commit-verification-gate` 的「可执行真源」段）⇒ 不追溯改写；但**退役执行时**必须同批改述仍活着的 ADR 里指向该清单的句子（否则退役后文档仍在宣称一个已撤掉的清单 —— 正是本文要治的病）。

### D6b 自指闭环（本文自己怎么登记）

- 守卫落地前：`state=declared`，`watch[] = [<守卫文件路径>]`。
- 守卫落地**同批**：self 转 **`state=proving`** + **一份自清单**（`delete` = [守卫文件, `.rddf/rollback/registry.json`, **本清单自身**]；`edits` = `tests/README.md` 覆盖表的新增行 + `tests/config-guards.test.ts` 的 `EXPECTED.lib` 登记 + `.rddf/rollback/README` 的指针行）—— 退役本机制 = 撤守卫 + 删 registry，属**低不可逆性**。
  ⚠ **自清单必须删本清单自身**：L2 撤掉后它再无用途，且它的 `delete` 目标已不存在 ⇒ 漂移守卫对它恒红 ⇒ 恒红的守卫会被绕过。
- 落地**之后**：跑演练（隔离副本）⇒ PASS ⇒ 回填 `last_drill` ⇒ self 转 `state=active`（**这正是 `proving` 存在的理由**：证据只能由已提交的清单跑出来 ⇒ 必然晚一个 commit）。
- ⚠ **退役记录落在 `.rddf/rollback/README.md`**（registry 随机制被删 ⇒ 无法在其中记 `retired` 态）；**刻意不编辑 ADR 的 Status 行** —— ADR 是**决策记录**（保留），且 Status 行的文本会随 ADR 自身状态流转而变 ⇒ 作 `find` 锚点会**自指破裂**（退役时 find 匹配不上 ⇒ 清单恒红）。
- ⚠ **不得**用 `exempt(one-way)` 绕开：`exempt_evidence` 对本文**无自然指向**（没有一个存在的文件能证明「本文是单向门」）⇒ 那会变成「为绿而编证据」。

### D7 证据时效 + 三层命名

- 清单加 `last_drill: { sha, at, result, content_hash? }`；套件判**形状** + 「清单内容在演练之后被**实质改动** ⇒ 字段必须同批更新」。
- **判据形态 = 按内容比对，排除 `last_drill` 字段本身**；实现为**内容哈希**（去掉 `last_drill` 后的**规范化** JSON 的 sha256；规范化 = **递归排序 key** ⇒ 键序无关）—— 同一谓词（「演练之后内容是否变过」），但**零 git / 零成本 / 不占真实仓历史预算**（`git show` 每次 6s 上限 × N 份清单 ⇒ 触及 `tests/helpers/real-repo-git.ts` 的预算纪律）且**无自指回归**（回填 `sha` 本身要再提交 ⇒ 按**提交号**比对会永远「晚于」⇒ 永远红）。⚠ `sha` 退为**溯源**用（不参与判定）。
- **操作口径（写实，不易实现）**：drill 基于 HEAD ⇒ 拿不到「将来那个 commit」的 sha ⇒ 合法形态只有两种：① `commit → drill → 回填证据（`last_drill` 整组，含 `content_hash`）→ amend`（净一个提交）；② 两次提交（先 drill，再补字段）。**不接受**「事后任意时刻补一行日期」。
- **不再 fail-open（如实登记变更）**：内容哈希形态**不依赖 git** ⇒ 无 git 环境也**照判**（比原口径更强）。⚠ 代价：`sha` 与证据之间的**绑定变弱**（哈希是「演练时那一份内容」的指纹，`sha` 只说明「大致是哪个 commit」）⇒ 若有人在演练之后**手改** `content_hash` ⇒ 判据失效 ⇒ 登记为**弱判据**（见 U10 的同族登记纪律）。
- **不在套件里跑 drill**（`clone` + 整套测试 ≈30s/清单）。
- 三层各自证明什么，措辞不许混：

| 层 | 载体 | 证明什么 | 不证明什么 | 何时跑 |
|---|---|---|---|---|
| **presence** | `tests/rollback-manifests*.test.ts` | 映射完整 / 指针有效 / 豁免合法 | 清单可执行 | 每次 `bun test`；**跨清单共享 claim 逐字一致（V17）** |
| **executability** | 同上（`planDrill`） | 清单**现在**可执行（`find` 唯一 / 目标存在） | 执行后仓库自洽 | 每次 `bun test` |
| **drill** | `scripts/rollback-drill.ts` | 隔离副本里执行后**套件绿** | 语义覆盖（U1） | 手动 + 退役前必须 |

## 选项对比表

| 选项 | 结论 | 理由 |
|---|---|---|
| **A. registry（mechanism 为键）+ 机器判据（M1–M9：映射 / 指针 / 豁免 / 落地 tripwire / 形态 / 退役 / 债 / 闭集 / 过渡态）+ baseline 快照**（本文） | **采纳** | 唯一能同时表达「一 ADR 多机制 / 一机制多 ADR」且可机判的形态；baseline 让存量债可见而不逼人补假清单 |
| B. 只约定、不强制（现状 + README 说明） | 否决 | 已在 L1 证明不可靠：`plan-delegate` 的清单是「有人想起来才做」的结果；且 L1 的计数守卫对「删一份」零判别力 |
| C. 按 ADR 散文解析「回滚」段推导 | 否决 | 实测 7 篇命中里 **2 篇假阳性**（切换回退 / 单向门）⇒ 分类器准确率连现状都不支撑；且散文换句式即失效 |
| F. registry 顶层 `groups[]` / 清单 `members[]`（**人读**的组声明） | 否决 | 第二真源（D6 单向树：组名已住在清单的 `mechanism` 字段、成员已由 `manifest_ref` 反查得到 ⇒ V15 已机判）；「谁在组里」的正确性归 U11 评审，人读表只会让人改表而不改清单 |
| G. 放宽 M7：`proving` 不查 `watch` 存在性（与 `active` 对齐） | 否决（第 7 轮） | 省一次修订，代价是**永久撤掉过渡态的「机制已落地」机器锚**（那是 `proving` 自称已落地的唯一客观校验）⇒ 半退役机制可在过渡态无限期不红（正是 M7 要治的病）；且**不解决**状态自指（退役的 registry 面仍靠手工两步）。**不对称代价**：A 付一次结构化操作，G 付一条判据的永久缺口 |
| H. 反序证据流：先回填证据进 `active` 再 drill | 否决（第 7 轮） | 倒置 V8 的 `commit → drill → 回填` 因果 ⇒ 证据在验证之前写进清单 = **声称**而非实测；drill 若红则证据已撒谎（U10② 的放大版）；同样不解决手工两步 |
| E. 不加过渡态（`declared` / `active` 二选一，实施期实测**自举死锁**） | 否决 | 机制落地的那个 commit 里，`declared` 的落地 tripwire（M4）与 `active` 的证据必填（D5）**互斥** ⇒ 条目永远转不了 `active` ⇒ 登记表本身无法完成一次登记 ⇒ 机制可登记但**不可激活** |
| D. 每机制一个声明文件 + 派生索引（避免单文件合并冲突） | 否决（本期） | 并发冲突只在「两个 agent 同时改 registry」时出现（本仓单主会话为主）；代价是多一层派生及其漂移判据。若将来并行度上升可再议 |
| **P. `proving` 停留 = **必填** `proving_debt` 判别联合（`bootstrap` 当期 / `upstream_consumer` / `interlocked`）+ architect 写面的评审周期（`.rddf/reviews/rollback-proving-review.md`）+ `retire[]` 顺序前置**（M10 / V18 / U14，2026-12-27） | **采用** | 把「该不该停在 proving / 停留多久」从纯评审变成「形状 / 周期 / DAG / 退役顺序可机判」；**不挂字段**不再豁免（必挂 `bootstrap` 且跨评审日即红）；备选（可选 `proving_debt` / 只留债 JSON / 纯 U10）已否决 |
| **Q. `verify_allowlist` = 补充命令闭集（不替代）+ `DEFAULT_VERIFY` 必含 + 每条 `verify.commands` ∈ `{DEFAULT_VERIFY}∪allowlist` + 白名单 argv 形态约束**（M5 / V12 收窄，2026-12-27） | **采用** | 关闭 oracle 证实的「全局 allowlist + `some`」残余绕过面（白名单写入 `bash -c true` 或未入白名单的额外命令即可假验证）；代价 = 实现批须跟改 V12 判据 |

## 后果 / 代价

**正面**
- 「该有的清单在不在」从**人读**变**机判**：新增 ADR 不给清单/豁免 ⇒ 套件红。
- 存量债**可见**（15 篇全登记，含本文）而不阻塞；新增债不许欠。
- **组清单的代价**：① **一个机制的退役粒度不再等于一份清单** —— 退役 G1 的任一机制**必然连带**同组 3 个 ⇒ 组划得越粗，退役的连带面越大（U11）；② M1 的「清单 ↔ 机制」从 **1:1 变 1:N** ⇒ 判据复杂度上升（多两条集合相等：去重引用集 + 声明集合双向）；③ 组清单的 `mechanism` 是**组名**而非机制名 ⇒ registry 里**看不到**「这份清单覆盖哪些机制」⇒ 必须靠 `manifest_ref` 反查（可机判）⇒ 但**组名本身**是评审产物（U11）。
- **自举死锁有解**（`proving`）⇒ 新机制可**自助登记**：写清单 → 演练 PASS → 回填证据 → 转 `active`（全程有机械信号 ⇒ 不依赖「记得表态」）。
- 三层命名把「映射完整」「清单可执行」「退役后自洽」分开 ⇒ 不再用「套件绿」冒充「可退役」。
- 与既有守卫**不重叠**：`planDrill` / drill 的能力原样保留，本 ADR 只补 presence 层。

**负面 / 代价**
- **改 ADR 就要同步 registry**（M1 的 ADR 全集）⇒ 每新增一篇 ADR 必须有一次「有没有机制」的判断（约 1 分钟，但不可省）。
- **`last_drill` 需同批更新**（清单改动后）⇒ 多一步；`sha` 记录只对那一个 commit 成立（如实登记）。⚠ V8 的「实质改动」判定（剥 `last_drill` 后**规范化 + 内容哈希**）**不区分 key 序 / 缩进 / 纯换行**（规范化时**递归排序 key** ⇒ 键序无关 ⇒ 不判红）；残余噪声只有两类：**数组元素重排**（`edits[]` 顺序敏感 —— 规范化**不重排数组**）与**字符串值内的换行**（属实质内容变更）⇒ 代价是同批回填一次证据（缓解成本低，噪声可接受）。
- registry 是**单文件**：两个 agent 并发各加一条会冲突（JSON 缩进下通常可按块合并，但不是零成本）。
- 豁免的语义成立性（U2）**仍靠评审** ⇒ 强制化只解决了「忘了表态」，没解决「表态错」。
- **`proving` 可被长期停留**：机器判不了「该不该停在这个过渡态」（⇒ U10）⇒ 缓解只有两条：census 的**计数暴露** + 评审兜底。⇒ 它是**短期**态，不该成为新的默认停留处。
- **V8 改为内容哈希 ⇒ 证据与 `sha` 的绑定变弱**：`sha` 退为溯源用 ⇒ 「手改 `content_hash` 伪造新鲜度」是残余逃逸面（机器判不了「这个哈希是不是真的跑出来的」）⇒ 如实登记为弱判据。
- **`unmanifested` 是债不是豁免**：它把「该有清单但还没写」变成**可见且可查证**的一条记录（`pending_backlog`）⇒ 但**没有到期机制**（不引入「N 天后必须…」这类时间债）⇒ 存量债的清偿只能靠后续 change 主动写清单 ⇒ 如实登记。
- **M10/V18/U14 的代价（2026-12-27）**：每条 `proving` 须挂 `proving_debt`（含正常自举 `bootstrap` + `since`；跨评审日即须重新定性 ⇒ 每次评审后要同步 `registry.proving_review_epoch` 与各条 `review_epoch`/名单）；多一份评审记录（`.rddf/reviews/rollback-proving-review.md`，architect 写面但 builder 技术上亦可写 ⇒ 流程靠 U14）；`retire[]` 增第 ⑦ 条顺序前置（上游未 `retired` 时不得退下游；跨清单联合批次当前不支持 ⇒ 只能先退上游再 rebase 下游）；机器只判形状 / 周期 / DAG 一致性（评审是否真发生、分类是否对、`since` 是否伪造 ⇒ U14）；`verify_allowlist` 收窄为「补充命令闭集 + `verify.commands` 每条 ∈ `{DEFAULT_VERIFY}∪allowlist`」⇒ 原白名单替代语义废止；该白名单仍住 `registry.json`（builder 写面）；现有实现 `lib/rollback-registry.ts` 的 V12 须按新口径更新（后续 builder 批）。

**风险**
- **误报成本落在每次 `bun test`**：若 baseline 登记不全 ⇒ 立刻红。缓解：本 ADR 实施时一次性把 15 篇登记完（V5）。
- **`exempt` 变成默认选项**（全部标 `no-mechanism` ⇒ 恒绿）。缓解：M3 要求**所有豁免类的 `exempt_evidence` 指向存在的文件**（表态成本 > 0）+ `not-implemented` 的 `watch[]` 每条都不得存在；M4 让 `declared` 也有落地 tripwire；另外 V7 对「存在即证明在跑」的实现（`lib/role-*` / `plugins/commit-gate.ts` 等）断言**不得**标 `no-mechanism` —— 该枚举手维护，**如实登记为弱判据**。
- **`.rddf/state/adr-*.md` 在扫描面之外**（含 Status Accepted 的 `adr-front-agent-redesign.md`）⇒ 永久管外，登记为已知盲区。

## Verification（可勾选验收判据，前瞻）

> 形态：V1–V18 全部**可机判**（毫秒级、不 clone、不跑 drill；V16 的 ①–⑦ 在 `planDrill` 里判；**V17 的载体在 `tests/rollback-manifests.test.ts`，不在 registry 守卫 `tests/rollback-registry.test.ts` 里**）；U1/U2 只能评审。**关键判据必须配变红演练**（各条已内联突变动作）。

- [ ] **V1 映射集合相等（双向）**：`docs/adr/*.md` 全集 == registry 中**落在 `docs/adr/` 的 `adr_primary` 全集**（`adr_related[]` 与 `.rddf/reviews/` 指针均不参与本判据）；`.rddf/rollback/*.json` 全集 == {`state ∈ {active, proving}` 条目的 `manifest_ref`}（**去重**后的引用集；**清单已写、证据待回填**的过渡态**也占一份清单** ⇒ 不能漏；组清单 ⇒ 多条机制指向同一份 ⇒ 必须去重后再比）。**变红**：新增一篇 ADR 不登记 ⇒ 红；删一份清单不登记 ⇒ 红（现有「≥2 份」断言抓不到这一支）。
- [ ] **V2 指针有效且有范围**：**任何状态**的 `adr_primary` 都存在、且**在决策记录闭集内**（`docs/adr/` ∪ `.rddf/reviews/*-verify.md` —— 与 M8 同闭集）；**`active` 另须** == 清单的 `adr`。**变红**：把 `adr` 指向另一篇存在但无关的 ADR ⇒ 红；把 `model-fallback` 的 `adr` 改指另一份**存在的** `-verify.md` ⇒ 红（reviews 指针同样受「== 清单 `adr`」与 M2 闭集约束）。
- [ ] **V3 豁免闭集 + 前提可判**：`exempt_class` 取闭集（含 `no-single-baseline`）；**所有豁免类**的 `exempt_evidence` 指向存在的文件；`not-implemented` ⇒ `watch[]` 非空且**每条**路径当前**都不得存在**（任一存在 ⇒ 红）；`superseded` ⇒ evidence 指向存在的 successor。**变红**：写 `exempt_class: "later"` ⇒ 红；`not-implemented` 的 `watch[]` 里有一条已存在 ⇒ 红；`exempt_evidence` 指向不存在的路径 ⇒ 红。
- [ ] **V4 必填性单一真源**：**治理面必填性**（`adr` 存在且 == `adr_primary`、`verify.commands` 非空、`last_drill` 形状）只在 `tests/rollback-manifests.test.ts` 断言；`lib/rollback-drill.ts` 的 schema **保持最小**（只保证 drill 能跑）并在注释里声明「必填性由 registry 守卫负责，schema 不重复」。**变红**：在 schema 里另加一份必填性断言（第二真源）⇒ 红；注释里的分工声明缺失 ⇒ 红。
- [ ] **V5 baseline 完整**：15 篇 ADR 全有 registry 条目（一次性核对）。**变红**：删一条 ⇒ V1 红。
- [ ] **V6 生命周期 + 落地 tripwire**：`declared` 的 `watch[]` 非空且**任一已存在 ⇒ 必须已非 `declared`**；`proving` 必须有清单 + `watch[]` 每条当前存在 + `last_drill` **可缺失**（存在即须新鲜）；`active` 必须有清单 + `last_drill`；`retired` 不得有清单且 `retired_at` + `retired_evidence` 齐（证据路径须存在）。**变红**：`declared` 的 watch 路径已落地却不转 `active` ⇒ 红；退役后保留清单 ⇒ 红；`retired` 缺 `retired_at` / 证据路径不存在 ⇒ 红。
- [ ] **V7 弱判据（如实登记）**：对「存在即证明在跑」的实现（`lib/role-identity.ts` / `lib/role-lease.ts` / `lib/role-policy.ts` / `plugins/role-gate.ts` / `plugins/delegate.ts` / `plugins/commit-gate.ts` / `plugins/subagent-contract.ts` / `plugins/model-fallback.ts`）断言其对应条目**不得**标 `no-mechanism`。**变红**：把 `role-gate` 标 `no-mechanism` ⇒ 红。⚠ 该枚举**手维护** ⇒ 弱判据（新增插件不会自动被覆盖）；若能从 `plugins/` + `lib/` 目录派生则升级，否则维持自登。
- [ ] **V8 证据时效**：`last_drill {sha, at, result, content_hash?}` 形状合法；清单在演练之后**实质改动过** ⇒ 字段必须同批更新。**操作口径** = `commit → drill → 回填 → amend`（或两次提交）。**判据形态（按内容比对，排除 `last_drill` 字段本身）**：把清单**解析为对象后剥除顶层 `last_drill`**，算**内容哈希**（规范化 JSON 的 sha256）⇒ 与当前内容的哈希比对（不做字节比较、不用正则剥文本 ⇒ 防 key 序/缩进假红；**排除该字段 ⇒ 回填证据本身不改变哈希 ⇒ 无自指回归**；按**提交号**比对会永远「晚于」⇒ 永远红 ⇒ 弃用）。**变红**：改清单（`delete` / `edits` / `notes` 等实质字段）后不回填 ⇒ 红（哈希不再匹配）；只改 `last_drill` ⇒ 绿。✅ **不依赖 git** ⇒ 无 git 环境也照判（原口径的 fail-open 已不需要）。
- [ ] **V9 零成本**：新守卫不 spawn 进程、不在套件里调 drill；套件时长增幅 ≤ 1s。
- [ ] **V10 文档登记**：`tests/README.md` 覆盖表**新增** rollback 守卫行（现状该表**没有**任何 rollback 行 ⇒ 是新增不是改行）；`.rddf/rollback/README.md` 的「现有清单」表改为**派生**（或删除并指向 registry）。**变红**：表与目录不一致 ⇒ 红；新守卫未登记 ⇒ 红。
- [ ] **V12 清单形态（防空壳，M5）**：每条 `edits` 的 `find ≠ replace`；`verify.commands` 非空 + 至少一条 == `DEFAULT_VERIFY` + **每条** `c` ∈ `{DEFAULT_VERIFY} ∪ verify_allowlist[]`（逐元素精确相等；**2026-12-27 收窄**——原文 or 语义废弃）；`verify_allowlist[]` 每条为合法 argv（非空字符串数组；`argv[0] ∈ {bun, bash, node, python3}`；`bun` ⇒ 第二 token 为 `test` 或存在的 `scripts/`/`tests/` 普通文件；shell/解释器 ⇒ 首个脚本操作数前**禁** `-c`/`-e`/`--eval`/`-p`（含 `sh -c`/`bash -c`），且 argv 须含至少一个**存在**的 `tests/`/`scripts/` 下普通文件（归一化相对路径））；`exempt_evidence` 不得指向 `adr_primary` / `registry.json`。**变红**：`find == replace` ⇒ 红；`verify.commands` 缺 `DEFAULT_VERIFY` ⇒ 红；`verify.commands` 含未入白名单的额外命令（如 `bash -c true` 排第一）⇒ 红；白名单含 `["bash","-c","true","tests/"]` ⇒ 红；证据指向 ADR 自身 ⇒ 红。⚠ 这是**形态**判据 —— 它不证明清单**有效**（U1），只证明它不是空壳。
- [ ] **V14 过渡态（`proving`）可判**：`proving` ⇒ 清单存在 + `adr_primary` == 清单 `adr` + `watch[]` 非空且每条当前存在 + **无** `pending_backlog` + `last_drill` 可缺失（存在即须新鲜）。**变红**：`proving` 缺清单 ⇒ 红；`watch[]` 指向已不存在的路径 ⇒ 红；`proving` 却挂了 `pending_backlog` ⇒ 红；回填了**陈旧**证据（哈希不匹配）⇒ 红；`proving` 缺清单却出现在「清单集合 == `active`∪`proving`」的左侧 ⇒ 红（M1 第二子句）；`proving` 缺 `proving_debt` ⇒ 红（M10/V18）。
- [ ] **V13 债指针可查 + 债是逐机制的**：`state=unmanifested` 的 `pending_backlog` = `pending/<mechanism>.md` 且存在；`watch[]` 每条当前都存在；该机制**无清单**；债文件集合 == `unmanifested` 机制集合（双向）。**变红**：指针指向不存在的文件 ⇒ 红；`unmanifested` 却有清单 ⇒ 红；两个 `unmanifested` 共指一份债文件 ⇒ 红；`watch[]` 指向已不存在的路径 ⇒ 红。
- [ ] **V15 组清单归属判定**：每个 `active` / `proving` 条目有 `manifest_ref` 指向**存在的**清单文件；该清单声明的决策记录集合（`adr` ∪ `adr_related[]`）== 指向它的 **`active` ∪ `proving`** 条目的 `adr_primary` 集合（**双向**；⚠ 含 `proving` —— 否则过渡态与 M9 互斥 ⇒ 债永远还不清）。**变红**：两条机制指向不同清单却声明同一 ADR ⇒ 红；清单声明了没人指的 ADR ⇒ 红；`active` 条目缺 `manifest_ref` ⇒ 红；`manifest_ref` 指向不存在的文件 ⇒ 红；清单的 `mechanism` ≠ 文件名 ⇒ 红。
- [ ] **V16 结构化退役（`retire[]`）可判**：`planDrill` 对每个 `retire[]` 名字 fail-closed，**校验材料 = 应用前的 registry 原文**（在 `edits` 模拟之前读）—— ① registry 存在且可解析；② 条目存在；③ 来源态 ∈ {`active`, `proving`}；④ 该条目 `manifest_ref` == 本清单 `mechanism`；⑤ 与 `delete` 含 `registry.json` 互斥（唯一例外 = `mechanism == rollback-manifest-enforcement` 的 L2 自身清单，它不用 `retire[]`）；⑥ 与 `edits` 触碰 `registry.json` 互斥；⑦ **退役顺序前置**（2026-12-27）：待退役条目的 `proving_debt.retirement_requires` 每个目标机制 T 须已 `state === "retired"`（应用前 registry）**或** T 也在同一 `retire[]` 内 ⇒ 否则红（跨清单联合批次不支持 ⇒ 另案）。**变红**：`retire` 一个不存在的机制 / 已 `retired` 的机制 / 别的清单的条目 ⇒ 红；组内重名 ⇒ 红；清单既删 registry 又声明 `retire[]` ⇒ 红；`edits` 改 registry 又声明 `retire[]` ⇒ 红；`retirement_requires` 的目标未 `retired` 且不在同批 `retire[]` ⇒ 红。⚠ 应用后的 `retired_evidence`（= 该条目 `adr_primary`）存在性由 **M6** 复查（不重复断言）；退役完整性（是否漏退某指向者）由 **M1** 的孤儿清单判据兜住（不另设判据）。
- [ ] **V17 共享 claim 相等（已登记锚点上）**：对**同一 `path`**、`find` **首行**以**已登记锚点**开头的**全部** `edits[].find`，必须**逐字相等** —— 触发条件是「同一 `path::anchor` 下出现 **≥2 种不同**的 `find` 文本 ⇒ 红」（**只有 1 种不判**；⚠ 注意这与「≥2 份清单」**不是**同一条件：两份文本**完全相同**时不触发，而**单份**清单内两条同锚点不同文本**也会**触发）；分组键 = `path::anchor`。判据载体 = `tests/rollback-manifests.test.ts` 的「共享 claim」断言。**锚点集合（快照，真源 = 该文件的 `SHARED_CLAIM_ANCHORS`）**：当前 2 项 = `#### 合成节点`、`  - **失败集含任一可修复码**`。**为什么必须**：可执行性层（`lib/rollback-drill.ts` 的 `find_count`）对 `find` 只要求「在当前内容里**恰好命中 1 次**」（⚠ **不属 M5**（形态：`find ≠ replace` + verify 白名单）**、也不属 V16**（`retire[]` 结构化退役）—— 二者都不判命中次数）⇒ **两个不同的串**（整段与其前缀，或整段被截短后的一行）可**各自**命中一次 ⇒ 两份清单各自 drill 都 PASS 而内容**已分叉** ⇒ 漂移守卫与 drill **都不覆盖**（2026-11-30 实测）。**变红**：把任一份的该 `find` **截短一行（必须仍保留首行/锚点行）** ⇒ 该断言红；恢复 ⇒ 绿。⚠ **四条边界**：① 锚点必须**外部登记**（分叉一旦发生两份就不再逐字重复 ⇒ 靠「逐字重复」自动识别会**自我失效**）；② 新增同锚点但内容不同的 `find` ⇒ **假红**（分组键 `path::anchor` 不区分是哪一段）⇒ 拆段须同步改锚点集合；③ **截掉/改掉锚点行 ⇒ 该 `find` 退出分组 ⇒ 本判据静默不报**（`texts.size == 1` 恒绿的直接后果）⇒ 删锚点行 = 静默撤判据；④ **分组键用的是字面 `path`（未做 `normRel` 归一）** ⇒ 若某份清单把同一文件写成 `./prompts/plan.md` 而另一份写 `prompts/plan.md`，两者落入**不同分组** ⇒ **静默逃过**本判据 ⇒ 跨清单**必须用同一相对路径写法**（✅ **2026-11-30 已由 U13 的覆盖判据机判**：按字面 `path::anchor` 分组，路径分裂 ⇒ 各 1 份 ⇒ 红）。⚠ **不属本判据**：退役**顺序**与后退役者的 rebase 纪律见 `.rddf/rollback/README.md` 第 4 条的三型口径。
- [ ] **V18（M10）`proving` 债务结构化 + 评审周期**：`state=proving` ⇒ `proving_debt` **必填**；非 `proving` 态残留 ⇒ 红；`kind ∈ {bootstrap, upstream_consumer, interlocked}`；`upstream_consumer` ⇒ `retirement_requires` 非空 + 每项为存在 registry `mechanism` + ≠ 自身 + 跨条目 DAG（成环 ⇒ 红）+ `close_conditions` ⊆ `{upstream_retired, adr_decision}` 且含 `upstream_retired` + `evidence`；`interlocked` ⇒ 无 `retirement_requires` + `close_conditions == ["adr_decision"]` + `evidence`；`bootstrap` ⇒ `close_conditions == ["drill_pass"]` + 无 `retirement_requires` + `since` >= 评审记录 `proving-review-date`（同日允许；无记录按 epoch=0）+ 不在评审名单；`evidence` 归一化（`normRel(p)===p`）普通文件且 ≠ `adr_primary`/`registry.json`；`review_epoch === registry.proving_review_epoch ===` 评审记录 `<!-- proving-review-epoch: N -->`（**精确相等**，未来值/不等 ⇒ 红）+ 名单（`- <mechanism> <kind>`）↔ 长期债 mechanism 集合**双向相等**且 kind 一致；`retire[]` 路径 V16⑦ 判：`retirement_requires` 每个目标须 `state === "retired"`（应用前 registry）或同批 `retire[]`；`proving→active` 路径机器只判同批清 `proving_debt`（残留 ⇒ 红）+ `close_conditions` 只作声明、不作机器旁路（上游已 `retired` 前置归 U14 人审 —— 转后快照无 `retirement_requires`）；`proving` 内改长期债 `kind`/删 `retirement_requires` 须与当期名单一致（否则红）。**变红**：`proving` 无 `proving_debt`、`proving_debt` 挂 `active`、`retirement_requires` 成环/自指/指向不存在机制、evidence 指向自身、`review_epoch` 未来值或不等、评审名单与挂长期债集合不相等（含旧名单残留）、长期债改成 `bootstrap` 逃名单、`bootstrap` 跨评审日仍存（`since` < 评审日）、上游未 `retired` 即 `retire[]`、留 `proving` 时删 `retirement_requires` ⇒ 红。**正向**：`proving` 挂 `bootstrap`（`since` 不早于当期评审日）+ 无 `last_drill` ⇒ 绿（正常两提交自举不受评审名单约束）。
- [ ] **V11 退化可见性（census）**：守卫输出打印 `active / proving / unmanifested / exempt / declared / retired` **六态**计数（`unmanifested` = **存量债**的规模；`proving` = **过渡态的堆积**（长期停在这里 = 未完成的登记））—— 两者的规模若在退化信号里不可见，就**没有 ratchet 压力**（给人读评审一个一瞥即见的退化信号）。**变红**：输出缺失 ⇒ 红；计数与 registry 不符 ⇒ 红。⚠ 只做可见性，**不做**「active 只增不减」之类的计数断言（与 `retired` 生命周期冲突）。

**已知不可机判（不得宣称覆盖）**

| # | 判不了什么 | 兜底 |
|---|---|---|
| U1 | 清单的 `delete+edits` 是否覆盖 ADR 回滚口径的**全部宣称面**（配置 / 实现 / prompt / 文档 / 守卫五类） | 评审 rubric：每类至少一处落点，缺类必须写进清单 `notes` 的「残留」段 |
| U2 | 豁免理由是否成立（`one-way` / `no-mechanism`） | 评审 |
| U3 | 「实质退役 vs 半退役」（`plan-delegate` 的教训：套件绿 ≠ 实质退役） | 评审：逐条核对「prompt / 文档 / 守卫是否仍在宣称该能力」 |
| U4 | 机制**改名**（语义变、文件名不变） | 无机械信号 ⇒ 登记备查 |
| U5 | `adr_related[]` 的归属诚实性（把新机制挂进旧 ADR 的 related 里，M1/M2 仍绿） | 只登记、不加判据（加判据需语义判断） |
| U6 | **修订**既有 ADR 时**新增**一个机制（ADR 集合不变 ⇒ M1 零信号） | 评审：修订 ADR 时须说明「新增/撤掉了哪个机制」 |
| U7 | `no-single-baseline` 的成立性（是否真的没有单一可回退状态） | 评审：须能指出「教学面自初始提交即存在 / 实现面被多个增量重塑」的具体证据（`git log --diff-filter=A` 的输出存档） |
| U8 | `adr_primary` 指向 `.rddf/reviews/` 时，它**是否真对应本机制**（路径存在 ≠ 相关） | 评审 |
| U9 | `unmanifested` 的「仅限 baseline 存量」成立性（新增 ADR 冒充存量） | 评审（机器只能给审计线索：与 baseline diff 比对） |
| U10 | ① `proving` 的**停留时长**（机器判不了「该不该停在这个过渡态」——**已挂 `proving_debt`** 者的形状/周期/DAG/顺序由 **M10/V18** 机判；`since` 伪造与评审真实性归 U14）② `content_hash` 的**真实性**（机器判不了「这个哈希是不是真跑出来的」）③ `retired_at` 的**真实性**（把旧 drill 副本里已转 `retired` 的 `registry.json` 拷回真实仓 ⇒ 日期撒谎，机器判不了） | 评审：census 计数暴露 + **评审过程钩**（「`proving` 跨一个评审周期仍未转 `active` ⇒ 评审必须说明原因」）+ 变更评审时核对演练记录；③ 的纪律写进 D5「真执行 = 重跑 `applyDrill`，禁止搬运旧产物」 |
| U11 | **组边界**的正确性（哪些机制**必须同批**退役 —— 机器判不了「这两个机制的内核是不是真的耦合」） | 评审 **rubric（标准形）**：① **调用点行号级依赖证据**（如「`cancel`（`:2369`）调用 `waitStopped`」—— 不接受「它们有关联」这类散文）；② **反向代价确认**（组划错 ⇒ 退役连带撤掉不该撤的东西 ⇒ 须说明该连带面有多大）。⚠ **不设机判**：组内 `watch[]` 交集为空**不是**判据（耦合走**调用链**，不走 watch 锚点） |
| U13 | **已登记锚点的在场性/覆盖**（V17 的锚点行被删除或**无前缀改名** ⇒ 覆盖判据变红；**仍不可机判** = ① 锚点集合是否完备（未登记的新共享 claim） ② 锚点是否仍应存在 ③ `find` 被收窄到只剩锚点行） | 兜底 = 评审 + **V17 边界③**。✅ **正向覆盖已机判（2026-11-30）**：`tests/rollback-manifests.test.ts` 的 `anchorCoverageProblems` 要求每个已登记锚点在**同一字面 `path`** 上被 **≥2 份**清单的 `find` 首行命中（0 / 1 份、路径分裂（含 `./` 写法）、空集合 / 重复 / 前缀歧义 ⇒ 红）。⚠ **反向（未登记的新共享 claim）仍不可靠机判**（按首行分组会误报 `/**` / 空行）；`find` 收窄到只剩锚点行仍是双绿盲区 ⇒ 仍属评审面。⚠ 该判据须与 `tests/README.md` 的 `rollback-manifests.test.ts` 行及 L2 清单的 `find` **同批**改并重跑 drill |
| U12 | `no-single-baseline` 对 `role-session-identity` / `canonical-root-normalization` 的**成立性**（是否真的「混合基线 ⇒ 退役=重写」） | 评审 **rubric（三测）**：**T1 教学原生**：`git log --diff-filter=A -- <教学文件>` 的最早提交 = 初始提交？；**T2 删后可达性**：隔离副本里删掉该机制**全部落点**后，剩余红色是否**全部**属于该机制自身的判据测试？（是 ⇒ 可清单化；出现**无关**的结构性红 / 悬空引用 ⇒ 退役 = 重写）；**T3 依赖归属**：grep 该机制面的 import 方，若命中**另一条已登记条目**（尤其 `active`）⇒ **三选一**（2026-12-27，U14）：① **合组**（联合退役能到达真实历史态）② **豁免**（联合也不行）③ **有向分层债务**（能单向表达「上游先退、下游后退」⇒ `proving_debt.kind=upstream_consumer` + `retirement_requires`；无单向解的双向互锁 ⇒ `kind=interlocked` + `close_conditions:["adr_decision"]`）。⚠ **选③ = 推翻 `no-single-baseline` 定性**：须先离开 `exempt`、建清单转入 `proving` 后才能挂 `proving_debt`（M10 禁止非 `proving` 挂它）。另须给出「教学面自初始提交即存在」+「实现面被多个增量重塑」的**具体 git 事实**（存档于 `.rddf/reviews/rollback-exempt-role-identity-canonical.md`） |
| U14 | `proving_debt` 的**语义面**：U12 T3 三选一的归属裁定（该用合组 / 豁免 / 有向分层 / 双向互锁）、`retirement_requires` 边是否真对应依赖、`evidence` 是否与债相关、评审是否**真发生过**（机判只核评审记录形状 + epoch 一致，M10/V18）、`bootstrap` 的 `since` 是否被伪造续期、长期债 `kind` 改写是否绕过名单（机判只核当期快照）、`interlocked` 关闭凭据是否真实（机器只判形状/证据存在）、`upstream_consumer` 手工 `proving→active` 时上游是否已 `retired`（核 `registry.json` diff；`retire[]` 路径已由 V16⑦ 机判） | 评审：census（`proving` 计数 + 债数）+ 评审记录 `.rddf/reviews/rollback-proving-review.md` + 证据文件人读核对；DAG 本身已机判（V18） |

**范围外（已知盲区）**：`.rddf/state/adr-*.md`（含 Status Accepted 的 `adr-front-agent-redesign.md`）不在扫描面；`docs/adr/archive/**` 若建立归档目录，需另立决定（本期无该目录）。
