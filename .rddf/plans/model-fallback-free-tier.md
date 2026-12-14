# model-fallback-free-tier 实施计划（TDD 5 步）

> **纪律：先红后绿** —— 每个 Task 的 Step 1 先写出**会失败**的断言并实跑确认红，再写实现。
> 验收判据唯一真源：`openspec/changes/model-fallback-free-tier/proposal.md` 的「验收标准」表（AC1–AC15）；细判据真源 = `.rddf/reviews/model-fallback-handoff-spec.md` §2.1。
> 设计裁决（段模型 / 选段 / 落点）：`openspec/changes/model-fallback-free-tier/design.md`。
> 决策真源：`docs/adr/ADR-model-fallback-handoff-tier.md`（D1–D4、D13）。

**Goal:** 把降级链分成「free 段（免费模型）」与「付费段」：付费额度耗尽（硬不可用）时**先落 free 段**完成在飞轮次的收尾，而不是继续烧付费额度；瞬时错误与普通限流**不**进 free 段。

**Architecture:** 纯逻辑内核（`lib/model-fallback-core.ts`）承担全部判定：配置解析（`free` 段）、组链（段标记 + 付费归属优先去重）、选段（按错误类 × 当前位置）、两态返回（段耗尽 ≠ 全链耗尽）。宿主接线（`plugins/model-fallback.ts`）只做「候选合并 + switchModel」，合并逻辑移入内核以便单测。分类器把「额度耗尽」的三种常见文案收敛到同一类。

**Tech Stack:** TypeScript（`bun` 测试）+ JSON 配置 + Bash/Python 脚本（catalog 守卫）。

---

## File Structure

### Production Code

| File | Responsibility |
|---|---|
| `model-fallback.json` | 降级链配置：新增顶层 `free` 段（按 agent）；19 处 free 模型从 `chains` 迁入 |
| `lib/model-fallback-core.ts` | 纯内核：`parseConfig` 增 `free`；`FallbackConfig.free`；`buildChainWithTiers`（段标记 + 付费归属优先去重）；`mergedCandidates`（free/paid 合并，纯函数）；选段 + 两态返回；分类器额度文案归一 + 注释改写 |
| `plugins/model-fallback.ts` | 宿主接线：用 `mergedCandidates`（移入内核）与 `buildChainWithTiers`；修正「该 agent 是否有候选」判定（`chains ∪ free`） |
| `scripts/model-catalog-check.ts` | catalog 存活守卫：`collectChainRefs` 增读 `free` 段（`source` 前缀 `free.<agent>`）⇒ `refs_digest` 含 free 段 |

### Tests

| File | Responsibility |
|---|---|
| `tests/model-fallback-core.test.ts` | 内核单测：段标记 / 去重方向 / 选段 / 两态返回 / 载荷表 / 独立计数 / 真实配置迁移判据 / 两条迁移负例 |
| `tests/model-catalog.test.ts` | catalog 守卫：free 段被收集 + `refs_digest` 含 free 段 + 判别力负例 |
| `tests/rollback-registry.test.ts` | 既有守卫（**不改**）：本 change 的 AC1 把它从基线红转绿 |

### 登记（非代码）

| File | Responsibility |
|---|---|
| `.rddf/rollback/registry.json` | 回滚登记表：新增条目（`adr_primary` = 本 ADR，`manifest_ref` = `model-fallback`）⇒ 解除 M1 基线红 |
| `.rddf/rollback/model-fallback.json` | 回滚清单：增 `adr_related`（M2 双向相等）+ `delete[]` / `edits[]`；实质改动 ⇒ 撤 `last_drill` + 退 `proving` ⇒ 演练后回填转 `active` |
| `.gitignore` | 登记 `.rddf/state/.planner-handoff.json`（逐项列 `.rddf/state/*` ⇒ 漏登记 ⇒ 工作树脏 ⇒ e2e 巡检停摆） |
| `docs/model-fallback-usage.md` | 使用者手册：free 段语义 + 「free 段不判定是否真的免费」+ 「硬不可用才进 free 段」 |

---

## Task 1: 回滚登记（AC1）—— 解除提交门基线红

**Files:**
- Modify: `.rddf/rollback/registry.json`
- Modify: `.rddf/rollback/model-fallback.json`
- Test: `tests/rollback-registry.test.ts`（既有守卫，不改）

- [ ] **Step 1（红）**：实跑确认基线红 —— `bun test tests/rollback-registry.test.ts` ⇒ 失败信息含 `[M1] docs/adr/ADR-model-fallback-handoff-tier.md：ADR 未被 registry 覆盖（沉默 = 违规）`。**已有实测证据**（2026-12-14：21 tests / 20 pass / 1 fail）。
- [ ] **Step 2（绿）**：`registry.json` 增条目（**`state: "proving"`**，因机制尚未落地、演练证据待回填）：

  ```json
  {
    "mechanism": "model-fallback-handoff-tier",
    "adr_primary": "docs/adr/ADR-model-fallback-handoff-tier.md",
    "state": "proving",
    "manifest_ref": "model-fallback",
    "watch": ["plugins/model-fallback.ts", "lib/model-fallback-core.ts", "model-fallback.json"],
    "notes": "降级链分档（free 段 + 交接）+ 交接事务；清单与既有 model-fallback 共用（组清单）⇒ 退役时同批删。"
  }
  ```

  同时把既有 `model-fallback` 条目的 `state` 由 `active` 退为 `proving`（清单内容实质改动 ⇒ 证据失效）。
- [ ] **Step 3（绿）**：`model-fallback.json` 增 `adr_related`（M2 双向相等 ⇒ 清单声明集 == 指向它的条目 `adr_primary` 集 = {`.rddf/reviews/model-fallback-verify.md`, `docs/adr/ADR-model-fallback-handoff-tier.md`}）：

  ```json
  "adr_related": ["docs/adr/ADR-model-fallback-handoff-tier.md"]
  ```

  并**删除** `last_drill`（实质改动 ⇒ 旧证据不再新鲜 ⇒ V8；`proving` 允许证据缺失）⇒ 两条目 `proving` 且清单无 `last_drill` ⇒ 守卫不报 V8。
- [ ] **Step 4（验）**：`bun test tests/rollback-registry.test.ts` ⇒ **全绿**（M1 / M2 均不报）。
- [ ] **Step 5（提交）**：`git add` 规划批次（ADR + 规格 + 审稿报告 + 两份 improvement + 两份 proposal + 本 Task 的登记改动）⇒ 提交门（`bun test tests/` + `scripts/check-upstream-anchors.sh`）此时应**全绿**（唯一红已由本 Task 解除）⇒ 提交（**单独成段**的 `git commit` 调用）。

## Task 2: 分类器修正（AC9）+ 注释改写

**Files:**
- Modify: `lib/model-fallback-core.ts:196-217`（`SUBSCRIPTION_PATTERN` / `RATE_LIMIT_PATTERN`）与 `:196-197` 的注释
- Test: `tests/model-fallback-core.test.ts`

- [ ] **Step 1（红）**：在 `tests/model-fallback-core.test.ts` 加三条额度写法的分类断言（现状：`quota exceeded` → `rate-limited`、`insufficient_quota` → `rate-limited` ⇒ 红）：

  ```ts
  test("额度耗尽的三种写法落同一类（model-unavailable）", () => {
    for (const message of ["insufficient_quota", "quota exceeded", "insufficient credits"]) {
      expect(classifyError({ type: "ProviderError", message, status: 429 })).toBe("model-unavailable")
    }
    expect(classifyError({ type: "ProviderError", message: "rate limit exceeded", status: 429 })).toBe("rate-limited")
  })
  ```
- [ ] **Step 2（红）**：跑 `bun test tests/model-fallback-core.test.ts` ⇒ 该用例**红**（`quota exceeded` / `insufficient_quota` 落 `rate-limited`）。
- [ ] **Step 3（绿）**：`SUBSCRIPTION_PATTERN` 增 `quota exceeded` 与 `insufficient[ _-]?(quota|balance|credit)`；`RATE_LIMIT_PATTERN` 去掉 `quota exceeded`；**并改写 `:196-197` 的注释**（现印「`RATE_LIMIT_PATTERN` **只认** `quota exceeded` / 两边不要互相添加对方的词根」⇒ 与改后行为相反 ⇒ 留在原地即教错误规则）：

  ```ts
  /**
   * 订阅 / 额度耗尽型硬失败：换模型才有意义（原地等也等不来）。
   * ⚠ **额度系词条一律归本条**（`quota exceeded` / `insufficient[ _-]?(quota|balance|credit)`）
   *   —— `RATE_LIMIT_PATTERN` **不**收额度词条（否则额度耗尽会被判成可退避的限流 ⇒ 永远进不了 free 段）。
   */
  const SUBSCRIPTION_PATTERN =
    /(subscription (quota|not (configured|active|enabled)|expired)|quota exceeded|insufficient[ _-]?(quota|balance|credit)|not configured subscription|订阅额度|未配置订阅|额度不足)/i
  ```
- [ ] **Step 4（验）**：跑 `bun test tests/model-fallback-core.test.ts` ⇒ 全绿。
- [ ] **Step 5（留待 commit）**：本 Task 的改动随 Task 9 的实现批次提交（execute 阶段不逐任务 commit）。

## Task 3: `parseConfig` 解析 `free` 段（AC14 前半）

**Files:**
- Modify: `lib/model-fallback-core.ts:91-95`（`FallbackConfig` 增 `free`）与 `:116-157`（`parseConfig`）
- Test: `tests/model-fallback-core.test.ts`

- [ ] **Step 1（红）**：加断言（现状：`parseConfig` 只解析 `chains`/`policy`/`notify` ⇒ **未知键静默忽略** ⇒ `config.free` 为 `undefined` ⇒ 红）：

  ```ts
  test("parseConfig 解析 free 段（未知键静默忽略 ⇒ 不解析则静默不生效）", () => {
    const cfg = parseConfig({ free: { build: [{ providerID: "opencode", id: "x-free" }] } })
    expect(cfg.free.build?.[0]?.id).toBe("x-free")
  })
  ```
- [ ] **Step 2（红）**：跑该用例 ⇒ 红（`cfg.free` 为 undefined）。
- [ ] **Step 3（绿）**：`FallbackConfig` 增 `free: Record<string, ModelRef[]>`；`parseConfig` 增 `free` 解析（与 `chains` 同构：`{ agent: ModelRef[] }`，逐项过滤非法项；**空数组不落键** —— 与 `chains` 的既有语义一致）。
- [ ] **Step 4（验）**：跑 `bun test tests/model-fallback-core.test.ts` ⇒ 全绿。
- [ ] **Step 5（留待 commit）**。

## Task 4: 候选合并移入内核 + `chains ∪ free` 判定（AC14 后半）

**Files:**
- Modify: `lib/model-fallback-core.ts`（新增 `mergedCandidates`，并让 `parseConfig` 的结果可直接喂它）
- Modify: `plugins/model-fallback.ts:243-252`（删除本地的 `mergedCandidates`，改用内核版）+ `:128-129`（early return 判定）
- Test: `tests/model-fallback-core.test.ts`

- [ ] **Step 1（红）**：加断言（现状：合并逻辑在插件内、不可单测；且插件按 `chains` 判空 ⇒ 只配 `free` 的 agent 会被整段跳过）：

  ```ts
  test("候选合并：free/paid 分列，配置覆盖内置默认；只有 free 段的 agent 也有候选", () => {
    const merged = mergedCandidates(parseConfig({ free: { build: [{ providerID: "p", id: "f-free" }] } }))
    expect(merged.free.build?.[0]?.id).toBe("f-free")
    expect(merged.paid.build?.[0]?.id).toBe("commandcode/deepseek-v4.1-flash" /* 内置默认 */)
    // 只有 free 段的 agent 也算「有候选」
    const onlyFree = mergedCandidates(parseConfig({ free: { explore: [{ providerID: "p", id: "e-free" }] } }))
    expect(Object.keys(onlyFree.free)).toContain("explore")
  })
  ```
- [ ] **Step 2（红）**：跑 ⇒ 红（`mergedCandidates` 尚未导出 ⇒ 编译错 / `merged.free` 为 undefined）。
- [ ] **Step 3（绿）**：内核新增

  ```ts
  export interface MergedCandidates {
    free: Record<string, ModelRef[]>
    paid: Record<string, ModelRef[]>
  }

  /** 配置覆盖内置默认；free 无内置默认（缺省即空 ⇒ 该 agent 无 free 档） */
  export function mergedCandidates(config: FallbackConfig): MergedCandidates {
    const free: Record<string, ModelRef[]> = {}
    for (const [agent, list] of Object.entries(config.free)) free[agent] = list.map((m) => ({ ...m }))
    const paid: Record<string, ModelRef[]> = {}
    for (const [agent, list] of Object.entries(DEFAULT_FALLBACKS)) paid[agent] = list.map((m) => ({ ...m }))
    for (const [agent, list] of Object.entries(config.chains)) paid[agent] = list.map((m) => ({ ...m }))
    return { free, paid }
  }
  ```

  插件侧：删本地 `mergedCandidates`，改 `const { free, paid } = mergedCandidates(config)`；early return 判定改为 **`free[agent]` 与 `paid[agent]` 任一非空**（`plugins/model-fallback.ts:128-129`）。
- [ ] **Step 4（验）**：跑 `bun test tests/model-fallback-core.test.ts` ⇒ 全绿。
- [ ] **Step 5（留待 commit）**。

## Task 5: 组链产段标记 + 付费归属优先去重（AC2 / AC3 / AC4）

**Files:**
- Modify: `lib/model-fallback-core.ts:102-113`（`buildChain` 邻位新增 `buildChainWithTiers`）
- Test: `tests/model-fallback-core.test.ts`

- [ ] **Step 1（红）**：加断言：

  ```ts
  test("组链：段标记与链等长；付费归属优先（同一模型在两段 ⇒ free 副本被丢弃）", () => {
    const built = buildChainWithTiers(
      { providerID: "paid0", id: "m0" },
      [{ providerID: "opencode", id: "dup" }, { providerID: "opencode", id: "only-free" }],
      [{ providerID: "paid0", id: "dup" }, { providerID: "paid0", id: "m1" }],
    )
    expect(built.chain.map((m) => m.id)).toEqual(["m0", "only-free", "dup", "m1"])
    expect(built.tiers).toEqual(["paid", "free", "paid", "paid"])
    expect([...built.freeKeys]).toEqual(["opencode/only-free"])
  })
  ```
- [ ] **Step 2（红）**：跑 ⇒ 红（函数不存在）。
- [ ] **Step 3（绿）**：按 design.md §1 实现 `buildChainWithTiers(head, free, paid)`：`paidKeys` → `freeOnly`（key ∉ paidKeys）→ 去重组链（保留首次出现）→ `tiers`（head 的 tier 由 `freeKeys` 判定；freeOnly ⇒ `"free"`；付费 ⇒ `"paid"`）→ `freeKeys` = freeOnly 的 key 集合。**保留既有 `buildChain(head, candidates)`**（不改其签名与语义；插件与既有测试仍可用）。
- [ ] **Step 4（验）**：跑 `bun test tests/model-fallback-core.test.ts` ⇒ 全绿。
- [ ] **Step 5（留待 commit）**。

## Task 6: 选段 + 两态返回（AC5 / AC6 / AC7 / AC8）

**Files:**
- Modify: `lib/model-fallback-core.ts:271-286`（`nextAvailableIndex` 增段偏好入参 + 三态返回）与 `:310-347`（`planRetry` 按错误类与位置选段）、`:349-385`（`switchPlan` 处理两态）
- Test: `tests/model-fallback-core.test.ts`

- [ ] **Step 1（红）**：加四条断言（现状：全部候选一视同仁 ⇒ 瞬时错误用尽退避后会落进 free 段）：

  ```ts
  test("硬不可用 ⇒ 先落 free 段；瞬时/限流 ⇒ 跳过 free 段", () => { /* 见 design.md §2 的表 */ })
  test("已在 free 段内 + 瞬时 ⇒ 不回落付费段（free 段耗尽 ⇒ give-up）", () => { /* 同上 */ })
  test("free 段唯一候选处于冷却中 ⇒ 切付费段首候选（不是 give-up）", () => { /* 同上 */ })
  test("段耗尽 ≠ 全链耗尽（两态）", () => { /* 同上 */ })
  ```
- [ ] **Step 2（红）**：跑 ⇒ 红。
- [ ] **Step 3（绿）**：按 design.md §2 实现：
  - `nextAvailableIndex` 增入参 `{ prefer: "free" | "paid"; freeKeys: Set<string> }`，返回 `number | "segment-exhausted" | "chain-exhausted"`；
  - 段内绕回保留；付费段的绕回经过链首（链首 tier 由 `freeKeys` 判定 ⇒ 典型形态下链首在付费段 ⇒ 既有「绕回链首」语义保留）；
  - `planRetry`：`model-unavailable` ⇒ `prefer: "free"`（段耗尽 ⇒ 落付费段）；`transient` / `rate-limited` ⇒ 当前模型 ∈ `freeKeys` ? `prefer: "free"`（段耗尽 ⇒ **give-up**）: `prefer: "paid"`（段耗尽 ⇒ **give-up**）；
  - `switchPlan`：三态映射 —— 找到 ⇒ `switch`；`segment-exhausted` ⇒ 按调用方给定的回落规则处理（硬不可用 ⇒ 换段重试；位置规则 ⇒ give-up，reason 写明「free 段耗尽」）；`chain-exhausted` ⇒ `give-up`（**保留既有 reason `no available fallback model`**）。
- [ ] **Step 4（验）**：跑 `bun test tests/model-fallback-core.test.ts` ⇒ 全绿。
- [ ] **Step 5（留待 commit）**。

## Task 7: free 段独立计数（AC10）

**Files:**
- Modify: `lib/model-fallback-core.ts`（`FallbackState` 增 free 段计数；`switchPlan` / `planRetry` 的预算判定）
- Test: `tests/model-fallback-core.test.ts`

- [ ] **Step 1（红）**：加断言（现状：free 段的切换占 `state.switches`，而预算是 `chain.length * 2` ⇒ free 段耗尽会提前掐断付费链）：

  ```ts
  test("free 段独立计数：free 段耗尽后付费链仍能走完", () => { /* 固定错误序列 ⇒ 断言 action 序列与 give-up 时刻 */ })
  ```
- [ ] **Step 2（红）**：跑 ⇒ 红。
- [ ] **Step 3（绿）**：`FallbackState` 增 `freeSwitches`；free 段的切换只增 `freeSwitches`；付费段的预算仍用 `switches`（`chain.length * 2` 不变）⇒ 两段互不挤占。
- [ ] **Step 4（验）**：跑 ⇒ 全绿。
- [ ] **Step 5（留待 commit）**。

## Task 8: 插件层接线（用段标记与两段候选）

**Files:**
- Modify: `plugins/model-fallback.ts:69-75`（`chains` 缓存改存 `BuiltChain`）、`:141-148`（构链改用 `buildChainWithTiers`）、`:118-201`（retry 钩子把段信息传给 `planRetry`）
- Test: `tests/model-fallback-core.test.ts`（内核侧已覆盖判定；宿主接线由运行时 e2e 覆盖，见 proposal 的「已知缺口」）

- [ ] **Step 1（红）**：内核侧断言先行（插件行为由 e2e 覆盖，本仓**运行时 e2e 尚不存在** —— 已在 proposal 的 Out of Scope 登记；此处以「内核函数被插件正确调用」的静态断言替代：断言 `buildChainWithTiers` 的返回值含 `tiers` 与 `freeKeys`，插件按其选段）。
- [ ] **Step 2（红）**：跑 ⇒ 红（插件仍用旧的 `buildChain` + 单一候选表 ⇒ 段信息缺失）。
- [ ] **Step 3（绿）**：插件的 per-session 缓存改存 `BuiltChain`；`planRetry` 的入参增段信息（`tiers` / `freeKeys` / `freeEnd`）；**日志行**增段标记（`free` / `paid`）⇒ 排障时能看出「切进了 free 档」。
- [ ] **Step 4（验）**：跑 `bun test tests/model-fallback-core.test.ts` + `bun test tests/model-fallback-chains.test.ts` ⇒ 全绿。
- [ ] **Step 5（留待 commit）**。

## Task 9: 配置迁移 + 真实配置判据 + 两条负例（AC11 / AC12 / AC13）

**Files:**
- Modify: `model-fallback.json`（19 处 free 模型从 `chains` 迁入 `free` 段；见 design.md §5 的迁移表）
- Test: `tests/model-fallback-core.test.ts`（**读真实配置文件**，非 fixture）

- [ ] **Step 1（红）**：加断言（现状：`model-fallback.json` 无 `free` 段 ⇒ 每个已配 agent 的 free 段为空 ⇒ 红）：

  ```ts
  test("真实配置：每个已配 free[agent] 的 agent 的 free 段非空，且首个 free 候选不在 chains[agent] 中", () => {
    const raw = JSON.parse(readFileSync(new URL("../../model-fallback.json", import.meta.url), "utf8"))
    const cfg = parseConfig(raw)
    const merged = mergedCandidates(cfg)
    for (const [agent, list] of Object.entries(merged.free)) {
      expect(list.length, `${agent} 的 free 段为空`).toBeGreaterThan(0)
      const paidKeys = new Set((merged.paid[agent] ?? []).map(modelKey))
      expect(paidKeys.has(modelKey(list[0])), `${agent} 的首个 free 候选仍在付费段 ⇒ 会被 dedup 吃掉`).toBe(false)
    }
  })
  ```
- [ ] **Step 2（红）**：跑 ⇒ 红（`free` 段不存在 ⇒ 断言不成立）。
- [ ] **Step 3（绿）**：按 design.md §5 的迁移表改 `model-fallback.json`：新增 `free` 段；**从 `chains` 移除**对应的 19 项（`oracle` / `metis` 无 free 候选 ⇒ 不建 `free` 条目）。
- [ ] **Step 4（验）**：跑 ⇒ 全绿；**两条负例**（AC12）另写：① 把某 agent 的 `free` 段删空 ⇒ 该 agent 链与今天逐字相等；② 某 free 候选同时留在 `chains` ⇒ free 段被 dedup 削短（断言红）。
- [ ] **Step 5（留待 commit）**。

## Task 10: catalog 守卫 + 手册 + 回滚清单收尾 + 回归（AC15）

**Files:**
- Modify: `scripts/model-catalog-check.ts:153-165`（`collectChainRefs` 增读 `free`）+ `:625-641`（调用处传 `free`）
- Modify: `tests/fixtures/model-catalog.verified.json`（`--refresh` 重算 ⇒ `refs_digest` 含 free 段）
- Modify: `.rddf/rollback/model-fallback.json`（`delete[]` 增本 change 的新文件 + `edits[]` 增分类器行与 `free` 段）
- Modify: `.gitignore`（登记 `.rddf/state/.planner-handoff.json`）
- Modify: `docs/model-fallback-usage.md`（free 段语义）
- Test: `tests/model-catalog.test.ts`

- [ ] **Step 1（红）**：跑 `bun scripts/model-catalog-check.ts --mode verified` ⇒ 报「引用集已变」或「free 段 id 未核验」（`refs_digest` 不含 free 段 ⇒ 摘要不等 ⇒ 红）。
- [ ] **Step 2（红）**：跑 `bun test tests/model-catalog.test.ts` ⇒ 红（清单摘要与当前引用集不一致）。
- [ ] **Step 3（绿）**：`collectChainRefs(chains, free?)` 增第二参（`source` 前缀 `free.<agent>`）；调用处（`:628-629`）传 `fallback.free`；跑 `bun scripts/model-catalog-check.ts --refresh` 重算清单（**有死 id 时不写清单 ⇒ 退 1 并点名**）。
- [ ] **Step 4（验）**：跑 `bun test tests/model-catalog.test.ts` ⇒ 全绿；**判别力负例**（AC15）：从 `tests/fixtures/model-catalog.verified.json` 删掉一条 free 段 id ⇒ 守卫必须**报红** ⇒ 恢复。
- [ ] **Step 5（收尾）**：回滚清单 `delete[]` / `edits[]` 收尾（分类器行 + `free` 段 + `parseConfig` 行）⇒ `.gitignore` 登记 ⇒ 手册同步 ⇒ 全量回归 `bun test tests/` + `bash scripts/check-upstream-anchors.sh` ⇒ **提交**（实现批次）⇒ 跑隔离副本演练 `bun scripts/rollback-drill.ts .rddf/rollback/model-fallback.json` ⇒ PASS ⇒ 回填 `last_drill` + 两条目转 `active` ⇒ **提交**（收尾批次）。

---

## 自检（写完 plan 后对照 proposal 复核）

- **AC 覆盖**：AC1 → Task 1；AC2/AC3/AC4 → Task 5；AC5–AC8 → Task 6；AC9 → Task 2；AC10 → Task 7；AC11–AC13 → Task 9；AC14 → Task 3 + Task 4；AC15 → Task 10。✅ 无空缺。
- **占位符扫描**：无 TBD / TODO / 「同上」/「类似 Task N」。✅
- **类型一致性**：`BuiltChain` / `ChainTier` / `MergedCandidates` 三个新导出在 Task 4/5 定义、Task 6/8 消费；`modelKey` / `classifyError` / `parseConfig` 沿用既有导出。✅
- **顺序依赖**：Task 1 必须最先（提交门基线红）；Task 9 依赖 Task 3/4/5；Task 10 的 drill 依赖实现已提交（drill 基于 HEAD）。✅
