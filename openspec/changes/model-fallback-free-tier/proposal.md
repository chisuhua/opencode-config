# 降级链分档（第一刀）：`free` 收尾档 —— 付费额度耗尽后不再继续烧付费额度

> **实施前置**：`docs/adr/ADR-model-fallback-handoff-tier.md` 转 `Accepted`（当前 **Proposed**）。
> 决策真源：ADR（机制与推导）＋ `.rddf/reviews/model-fallback-handoff-spec.md`（判据全表与落地登记清单）。
> **本 change 是两刀的第一刀**：`model-fallback-free-tier`（本条）｜`model-fallback-handoff-tier`（交接刀，依赖本刀的段边界）。
> 逐条验收以本文「验收标准」表为**唯一真源**；规格里的 63 条细判据（A/B/C/D/E/F 六组）**不在此复述**（复述 ⇒ 两份必然漂移）。

## Why

`model-fallback` 是本仓唯一的降级机制：链头 = 失败时正在用的模型，其余候选来自 `model-fallback.json` 的 `chains`（`lib/model-fallback-core.ts:102` `buildChain`）。

当前模型因**付费额度耗尽**硬不可用时，换到链上下一个付费候选只是把同一堵额度墙往后推：会话上下文继续增长，长任务继续消耗付费额度，没有任何「换个干净上下文重新开始」的机制。

第一刀交付的是**额度保护**这一半：把链分成 **free 段**（免费模型）与既有**付费段**，硬不可用时**先落 free 段**完成在飞轮次的收尾，而不是继续烧付费额度。

> ⚠ **本 change 不承诺**长期审计留存（handoff 材料按 TTL 清理且不入库）、不承诺跨 server 实例一致性、不做 free 档模型选型 —— 见「Out of Scope」。

## What Changes

1. **配置形状**：`model-fallback.json` 新增**独立顶层 `free` 段**（按 agent）。段归属由组链来源决定（不新增配置字段）。
2. **配置迁移（生死项）**：现配置 `chains` 里的 **19 处** free 模型（**10 个 agent**）**移入** `free` 段。⚠ **不迁移 ⇒ free 段被去重规则吃空 ⇒ 功能静默为零，而 fixture 单测全绿**（迁移表见 `.rddf/improvements/model-fallback-free-tier.md` §What Changes 2）。`oracle` / `metis` 无 free 模型 ⇒ 这两个 agent 的 `free` 段留空 ⇒ 行为与今天一致。
3. **档位语义**：按错误类选段 —— 硬不可用 ⇒ 先 free 段；瞬时（5xx / 网络）与普通限流（429）⇒ **跳过** free 段；**已在 free 段内** ⇒ 瞬时错误在 free 段内换候选 / 延长退避，**不回落付费段**。落地面 = `nextAvailableIndex` 增「候选段是否可选」入参 + **两态返回**（段耗尽 ≠ 全链耗尽）。
4. **分类器修正**：`quota exceeded` 从限流类移入额度类、`insufficient[ _-]?quota` / `credits` 一并收编 ⇒ 三种额度写法落**同一**档位；`lib/model-fallback-core.ts:196-197` 的旧注释**同批改写**（否则注释在教错误规则）。
5. **free 段独立计数**：不占付费链的换链预算（冷却键仍是模型级 ⇒ 已知副作用，如实登记）。
6. **解析面**：`parseConfig` **显式解析** `free` 段（未知键静默忽略 ⇒ 不解析则静默不生效）；「某 agent 是否有候选」改为 **`chains ∪ free` 任一非空**（修 `plugins/model-fallback.ts:129` 的 early return）。
7. **仓内登记**：catalog 存活守卫覆盖 free 段（collector + `refs_digest` + 判别力负例）｜回滚登记表条目（解除当前基线红）｜`.gitignore`｜巡检映射｜文件集合守卫｜手册同步。

## 验收标准

**结构性（feature 级）**

| AC | 判据 | 证据载体 | 规格映射 |
|---|---|---|---|
| AC1 | **基线红 → 绿**：`.rddf/rollback/registry.json` 新增条目（`adr_primary` = `docs/adr/ADR-model-fallback-handoff-tier.md`）+ 清单 `adr_related` + M1/M2 双向相等 ⇒ `tests/rollback-registry.test.ts` 从**基线红**（实测：`[M1] docs/adr/ADR-model-fallback-handoff-tier.md：ADR 未被 registry 覆盖`）转**绿** | `tests/rollback-registry.test.ts` | §1 #2 / #3 |
| AC2 | `free` 段缺失 / 为空 / 未配该 agent ⇒ 组装出的有效链与改动前**逐字相等**（快照对比） | `tests/model-fallback-core.test.ts` | §2.1 A1 |
| AC3 | 有效链 = `[当前模型] + free[agent] + chains[agent]`，free 段**全在**付费段之前；组链结果**携带段边界** | 同上 | A2 / A11 |
| AC4 | 去重以**付费段**归属为准：同一模型在两段 ⇒ 只出现一次且归属付费段；`chains[agent]` 的每个 id 都能被付费段扫描选中（正向断言） | 同上 | A3 |
| AC5 | 硬不可用 ⇒ 第一次切换落 `free[agent]` 首候选；free 全挂 ⇒ 落付费段首候选 | 同上 | A4 |
| AC6 | 瞬时 / 普通 429 ⇒ **不**落 free 段（仍原地退避 / 等待，失败后直接落付费段） | 同上 | A5 |
| AC7 | **已在 free 段内** + 连续瞬时 ⇒ action 序列**不出现**切到付费段（按位置规则） | 同上 | A6 / A12 |
| AC8 | free 段唯一候选处于冷却中 ⇒ 切付费段首候选（**不是** give-up；两态返回） | 同上 | A7 |
| AC9 | 载荷表：`429 + insufficient_quota` / `429 + quota exceeded` / `429 + insufficient credits` ⇒ **同一**档位（free 段）；`429 + rate limit exceeded` ⇒ `rate-limited`（付费段） | 同上 | A10 + §3 |
| AC10 | free 段独立计数：给定固定错误序列 ⇒ action 序列与 `give-up` 时刻与今天一致（付费链仍能走完，不被换链预算提前掐断） | 同上 | A8 |
| AC11 | **配置迁移（生死项）**：仓内**真实** `model-fallback.json`（非 fixture）迁移后 ⇒ 对每个已配 `free[agent]` 的 agent：`free` 段**非空** **且** 其首个 free 候选**不在** `chains[agent]` 中（dedup 未削） | 同上（读真实配置文件） | §4-1 |
| AC12 | **迁移负例两条**：① 某 agent 的 `free` 段被删空 ⇒ 该 agent 链与今天**逐字相等**（且该 agent 无 free 档）② 某 free 候选同时留在 `chains` ⇒ free 段被 dedup 削短 ⇒ 断言红 | 同上 | §4-1 负例 |
| AC13 | 真实配置下的档位落点：硬不可用错误序列 + **真实配置** ⇒ 第一次切换落 `free[agent]` 首候选（fixture 版 AC5 不能替代） | 同上 | §4-2 |
| AC14 | `parseConfig` 显式解析 `free` 段；`chains ∪ free` 任一非空 ⇒ 该 agent 有候选（`oracle` / `metis` 无 free 候选 ⇒ 行为与今天一致） | 同上 + `plugins/model-fallback.ts` | §1 #12 / A9 |
| AC15 | catalog 守卫覆盖 free 段：`collectChainRefs` 收集到 free 段 id、`refs_digest` 含 free 段；**判别力负例**（从已核验清单删掉一条 free id ⇒ `tests/model-catalog.test.ts` **报红**） | `tests/model-catalog.test.ts` | §1 #1 |
| AC16 | **主模型本身是免费模型的 agent**（`explore` / `librarian` / `title` / `context-builder`）：瞬时 / 普通 429 在 free 段候选用尽后**仍落付费段**（**不** give-up）；**链首（主模型）的段标记恒为 `paid`**（「在 free 档内」= 当前模型**在链上的位置**属 free 段，**不是**「当前模型是免费模型」） | `tests/model-fallback-core.test.ts`（AC16 用例 + 链首 tier 用例） | §2.1 **A14**（2026-12-15 verifier 验收 finding 的订正） |

**回归口径（非本功能判据，单列）**

- [ ] `bun test tests/` **全绿**（当前基线为 1708 pass / 1 skip / **1 fail**，唯一失败即 AC1 的 M1 ⇒ 本 change 落地后应全绿）。
- [ ] `bash scripts/check-upstream-anchors.sh` 全绿。
- [ ] `git status --porcelain` 无新增未跟踪项（本 change 新增的状态目录已登记 `.gitignore` ⇒ 巡检不停摆）。

**实施期登记清单（人工项，不计入 AC）**

- ⚠ **顺序约束（实测）**：ADR 文件的**存在本身**就让 M1 变红 ⇒ 提交门（`.rddf/commit-gate.json` 声明 `bun test tests/` + `check-upstream-anchors.sh`）在 **AC1 落地前会拒掉任何 commit** ⇒ **AC1 必须是本 change 的第一个落地项**（先补 registry 条目 + 清单 `adr_related` ⇒ M1/M2 绿 ⇒ 再提交其余产物）。
- `docs/model-fallback-usage.md` 同步（使用者手册：free 段的语义与「free 段不判定是否真的免费」）。
- `lib/model-fallback-core.ts:196-197` 的分类器注释改写（口径与改后行为相反 ⇒ 同批改）。
- ADR 元数据的「关联 change / AC 映射」回填（**architect 动作**：planner 不能写 `docs/adr/**`）。

## Out of Scope

1. **交接、墓碑、租约改指、治理面冻结** —— 属第二刀 `model-fallback-handoff-tier`。
2. **不判定「free 段是否真的免费」**（无价格元数据；由配置语义保证）。
3. **free 档模型选型 / 质量提升**（上游下架与额度窗口是既有运维面）。
4. **plan 侧会话交接**（用户已定：交接只给主会话 build）。
5. **跨 server 实例一致性**（冷却表等进程内状态跨实例不可见）。
6. **长期审计留存**。
7. **不改 `prompts/build.md`**（⇒ 规格 §1 第 10 条「5 份回滚清单锚点刷新」的成本**不发生**）。
8. **不改 `opencode.jsonc`**（`model-fallback-single-source` 的领土）。
9. **`model-fallback-single-source` 的归档**（tasks 6/6 已勾、只差归档动作）—— **顺序约束：它必须先归档**（其 AC3「`model-fallback.json` 逐字未变」与本 change 互斥）。
