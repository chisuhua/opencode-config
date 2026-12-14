# design：降级链分档（free 收尾档）

> 决策真源：`docs/adr/ADR-model-fallback-handoff-tier.md`（D1–D4、D13）；判据真源：`.rddf/reviews/model-fallback-handoff-spec.md` §2.1。
> 本文只写**ADR 未明说、本 change 必须补的实施细节裁决**（角色矩阵：planner/architect 的产出物；builder 负责实现）。
> 逐条验收：`proposal.md` 的 AC1–AC15。

## 1. 段模型（实现的核心数据结构）

ADR D1 说「有效链 = `[当前模型] + free[agent] + chains[agent]`」+「去重以**付费段**归属为准」，D2 说「按错误类选段」+「已在 free 段内不回落付费段」。落地需要一个能同时表达**段边界**与**段归属**的结构。

**裁决：链与段标记并行返回，段归属用「tier 数组」表达（不新增配置字段、不改 `ModelRef` 的公开形状）。**

```ts
export type ChainTier = "free" | "paid"

export interface BuiltChain {
  /** 有效链（去重后，顺序 = [当前模型] + free 段 + 付费段） */
  chain: ModelRef[]
  /** 与 `chain` 等长的段标记（索引对齐） */
  tiers: ChainTier[]
  /** free 候选的 key 集合（= free 段**去重后**的成员）⇒ 判「当前模型是否在 free 档」 */
  freeKeys: Set<string>
}
```

**组链算法（`buildChainWithTiers`）**：

1. `paidKeys` = 付费候选的 key 集合。
2. `freeOnly` = free 候选中 **key ∉ paidKeys** 的项（保持 free 段配置顺序）⇒ **付费段归属优先**（D1 的去重方向：同一模型在两段 ⇒ free 副本被丢弃 ⇒ 付费段可扫描到它）。
3. `chain` = 去重后的 `[head, ...freeOnly, ...paid]`（**保留首次出现**）。
4. `tiers`：`head` ⇒ **恒 `"paid"`**（链首是「当前模型」，**不属于任何段** —— 2026-12-15 verifier 验收后订正）；`freeOnly` 项 ⇒ `"free"`；付费项 ⇒ `"paid"`。
   ⚠ `head` 若与某个 free 候选重复 ⇒ 去重保留 head 在索引 0（tier `paid`）⇒ 该候选不再出现在 free 段（等价于「主模型不可作为自己的降级候选」）。
5. `freeKeys` = `freeOnly` 的 key 集合。

**为什么不用 `freeEnd` 下标**：head 的 tier 取决于它自己是否在 free 集合里 ⇒ 段**不连续**（典型形态：head 是付费模型 ⇒ 索引 0 付费，索引 1..k 免费，之后付费）⇒ 下标边界表达不了 ⇒ 用等长 tier 数组。

## 2. 选段（按错误类 × 当前位置）

`planRetry` 的既有分支不变（`client-error` 不降级；`transient` / `rate-limited` 先原地退避；`model-unavailable` 直接换）。**只在「换链」这一步**引入段偏好：

| 错误类 | 当前模型 ∈ `freeKeys`（在 free 档内） | 备选段顺序 |
|---|---|---|
| `model-unavailable`（硬不可用） | 任意 | **free 段优先**（段内按链序向后、段内绕回）⇒ free 段耗尽 ⇒ 落**付费段** |
| `transient` / `rate-limited` | **是**（当前模型**在链上的位置** ∈ free 段） | **只在 free 段内**换候选（段内绕回）⇒ free 段耗尽 ⇒ **give-up**（**不回落付费段**，ADR D2 的位置规则） |
| `transient` / `rate-limited` | 否（**含链首 / 主模型**） | **只在付费段内**换候选 ⇒ 付费段耗尽 ⇒ **give-up**（**跳过 free 段**，ADR D2 的错误类规则） |

⚠ **verifier 2026-12-15 验收 finding 的订正**：「在 free 档内」= **当前模型在链上的位置属于 free 段**（`tiers[index] === "free"`），**不是**「当前模型是免费模型」。否则主模型本身是免费模型的 agent（`explore` / `librarian` / `title` / `context-builder`）开局即被判「在 free 档内」⇒ 瞬时错误下 free 段耗尽即 give-up、**永不回落付费段**（回归）。

**两态返回（ADR D2 要求）**：候选查找返回三态 —— 找到下标 / **段耗尽**（本段无候选，但别的段有）/ **全链耗尽**（全链无候选）。
⇒ 「段耗尽」**不是** give-up：硬不可用时它表示「本段用完 ⇒ 落另一段」；「全链耗尽」才是 give-up（既有 reason `no available fallback model` 保留）。

⚠ 与既有「绕回链首」的关系：绕回**在段内**发生（付费段绕回会经过链首 —— 链首是付费段成员，因为它的 tier 由 `freeKeys` 判定 ⇒ 典型形态下链首在付费段 ⇒ 绕回链首的既有语义被保留）。

## 3. 配置解析与合并（纯逻辑落点）

| 落点 | 裁决 | 理由 |
|---|---|---|
| `FallbackConfig` | 增 `free: Record<string, ModelRef[]>` | `parseConfig` **只解析已知键**（未知键静默忽略）⇒ 不显式解析 ⇒ free 段**静默不生效** |
| `parseConfig` | 读 `source.free`（与 `chains` 同构：`{ agent: ModelRef[] }`） | 同上 |
| 候选合并 | **移入 core**：`mergedCandidates(config)` 返回 `{ free, paid }`（配置覆盖 `DEFAULT_FALLBACKS`；**free 无内置默认** ⇒ 缺省即空） | 插件内的 `mergedCandidates` 是模块私有函数 ⇒ 宿主层的 early-return bug（`plugins/model-fallback.ts:129`）**无法被单测覆盖** ⇒ 合并逻辑必须落到纯内核才可机判（AC14） |
| 插件 early return | 「该 agent 是否有候选」= **`chains ∪ free` 任一非空** | 现状只看 `chains` ⇒ 只配 `free` 的 agent 会被整段跳过 |

## 4. 分类器修正（D2 + 载荷表）

| 载荷 | 改前 | 改后 |
|---|---|---|
| `429 + "insufficient_quota"` | `rate-limited`（两条 pattern 都不命中） | `model-unavailable` ⇒ **落 free 段** |
| `429 + "quota exceeded"` | `rate-limited`（被 `RATE_LIMIT_PATTERN` 截走） | `model-unavailable` ⇒ **落 free 段** |
| `429 + "insufficient credits"` | `model-unavailable` | 不变 ⇒ **落 free 段** |
| `429 + "rate limit exceeded"` | `rate-limited` | 不变 ⇒ **落付费段**（跳过 free） |

**裁决**：`SUBSCRIPTION_PATTERN` 增 `quota exceeded` 与 `insufficient[ _-]?quota` / `insufficient[ _-]?credits`；`RATE_LIMIT_PATTERN` 去掉 `quota exceeded`。
⚠ **`lib/model-fallback-core.ts:196-197` 的注释同批改写**（现印「`RATE_LIMIT_PATTERN` **只认** `quota exceeded` / 两边不要互相添加对方的词根」⇒ 与改后行为相反 ⇒ 留在原地即教错误规则）。

## 5. 配置迁移表（人工；`free` 段不判定「是不是真的免费」）

`model-fallback.json` 的 `chains` → `free` 迁移（**19 处 / 10 个 agent**；`oracle` / `metis` 无 free 候选 ⇒ 这两个 agent 的 `free` 段留空 ⇒ 行为与今天一致）：

| agent | 迁入 `free` 的模型 |
|---|---|
| `build` | `opencode/deepseek-v4.1-flash-free`、`opencode/mimo-v2.6-flash-free` |
| `plan` / `front` / `critic` | `opencode/deepseek-v4.1-flash-free` |
| `explore` / `librarian` / `title` / `context-builder` | `commandcode/stealth/glyph-cluster:free`、`opencode/deepseek-v4.1-flash-free`、`opencode/hy4-flash-free` |
| `general` / `plan-worker` | `opencode/mimo-v2.6-flash-free` |

⚠ **迁移必须从 `chains` 移除**（D1 的去重方向 = 付费段归属优先 ⇒ 留在 `chains` 的同名模型会把 free 段副本吃掉 ⇒ **free 段整段吃空 ⇒ 功能静默为零而单测全绿**）⇒ 这是 AC11/AC12 专治的失败模式。

## 6. 登记落点（缺一条即红或静默失效）

| 登记项 | 落点 | 本 change 的动作 |
|---|---|---|
| 回滚登记表 | `.rddf/rollback/registry.json` | 新增条目（`adr_primary` = `docs/adr/ADR-model-fallback-handoff-tier.md`）⇒ **解除当前基线红（M1）** |
| 回滚清单 | `.rddf/rollback/model-fallback.json` | 增 `adr_related: ["docs/adr/ADR-model-fallback-handoff-tier.md"]`（M2 双向相等）；`delete[]` 增本 change 的新文件；`edits[]` 增分类器行 |
| catalog 守卫 | `scripts/model-catalog-check.ts` | `collectChainRefs` 增读 `free` 段（`source` 前缀 `free.<agent>`）⇒ `refs_digest` 含 free 段 ⇒ `--refresh` 重算清单 |
| `.gitignore` | `.gitignore` | 登记 `.rddf/state/.planner-handoff.json`（**本仓 `.gitignore` 逐项列 `.rddf/state/*`** ⇒ 该文件未登记 ⇒ 落盘即让工作树变脏 ⇒ e2e 巡检停摆）—— 第二刀的四个状态目录同批登记 |
| 文件集合守卫 | `tests/config-guards.test.ts:1672` | 若本 change 新增 `lib/*.ts` ⇒ 登记（**本 change 不新增 lib 文件** ⇒ 不触发） |
| 巡检映射 | `scripts/e2e-runtime.sh:161` | 若新增插件/内核文件 ⇒ 加 `map_cases` 映射（**本 change 不新增** ⇒ 不触发） |
| 手册 | `docs/model-fallback-usage.md` | 同步 free 段语义 + 「free 段不判定是否真的免费」+ 「hard 才进 free 段」 |

## 7. 已知代价与顺序约束

- ⚠ **提交门当前是红的**：`.rddf/commit-gate.json` 声明 `bun test tests/` + `check-upstream-anchors.sh`；而 ADR 文件的**存在本身**就让 M1 变红 ⇒ **AC1（登记）必须是第一个落地项**，否则任何 commit 都会被拒。
- ⚠ **回滚清单实质改动 ⇒ 既有 `model-fallback` active 条目被同批拉回 `proving`** ⇒ 须撤 `last_drill` + 重跑隔离副本演练 + 回填（成本真实，不隐藏）。
- ⚠ **分类器修正独立生效**：即使 free 段未交付，`quota exceeded` 的分类也会变（限流 ⇒ 立即换链）⇒ 两者**必须同批上线**（AC9 的三条写法同档 + 回滚等价性）。
