# rollback-manifest-enforcement Implementation Plan

> **For agentic workers:** Implement this plan task-by-task, following the TDD 5-step structure below. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 `ADR-rollback-manifest-enforcement` 第 9 轮已签批的 **M10 / V18**（`proving` 债务结构化 + 评审周期）、**V16⑦**（退役顺序前置）与 **M5 / V12 收窄**（`verify.commands` 白名单）落成可机判形态，并把 7 条 `proving` 的债务从「无结构化登记」迁到 `registry.json` 的 `proving_debt`（含旧债文件清理与指针改指）。

**Architecture:** 判据本体全部落在 `lib/rollback-registry.ts`（纯逻辑层：读文件 + 内存比较，不 spawn 进程）；执行面（退役顺序门）在 `lib/rollback-drill.ts` 的 `planDrill` 里，与既有 V16①–⑥ 同源（校验材料 = 应用前 registry，校验与变异分离）。数据真源 = `.rddf/rollback/registry.json`（顶层 `proving_review_epoch` 是评审文件 epoch 的投影）；评审真源 = `.rddf/reviews/rollback-proving-review.md`（architect 写面，builder 不改其内容）。

**Tech Stack:** TypeScript（Bun runtime）· `node:fs` / `node:path` · `bun:test` · 无新依赖。

---

## File Structure

### Production Code

| File | Responsibility |
|---|---|
| `lib/rollback-registry.ts` | M10 / V18 的判据本体：`proving_debt` 判别联合、`evidence` 形状、评审真源解析与三方精确相等、`retirement_requires` DAG；M5 / V12 收窄（`verify.commands` 白名单 + allowlist argv 形态）；`parseRegistry` 保留顶层 `proving_review_epoch` |
| `lib/rollback-drill.ts` | V16⑦ 退役顺序前置（独立 `ProblemKind` `retire_order_blocked`）；`retire[]` 转态清 `proving_debt`；导出 `normRel`（供 registry 侧做 `evidence` 归一化判据）；`DrillProblem` 增可选 `mechanism` |

### Tests

| File | Responsibility |
|---|---|
| `tests/rollback-registry.test.ts` | M10 / V18 全部正负向（形状 / 周期 / 名单 / evidence / DAG / 顶层 epoch）；M5 / V12 收窄的正负向与存量举证 |
| `tests/rollback-drill.test.ts` | V16⑦ 正负向（上游未 `retired` ⇒ 拒且零写入 / 上游已 `retired` 或同 `retire[]` ⇒ 放行）+ `retire[]` 转态清 `proving_debt` |
| `tests/rollback-manifests.test.ts` | 真树清单守卫：只放行 `retire_order_blocked` 一类，并逐条校验被放行项落在登记范围内 |

### Data / Docs

| File | Responsibility |
|---|---|
| `.rddf/rollback/registry.json` | 顶层 `proving_review_epoch: 1` + 7 条 `proving` 各挂 `proving_debt` |
| `.rddf/rollback/delegate-knowledge-delivery.json` | G2 组清单：`delete[]` 去掉旧债文件路径；`notes` 指针改指迁移后位置 |
| `.rddf/rollback/debt/delegate-knowledge-delivery.json` | 旧结构化债文件（M10 形状不兼容）⇒ **删除** |
| `.rddf/rollback/README.md` | 第 4 型「已登记边」的证据指针改指 `registry.json` 的 `proving_debt` |
| `.rddf/improvements/rollback-manifest-enforcement.md` | 补 `## 关键场景` 段（P0 生成器输入契约 B 的必填段；内容由既有 W1–W9 / AC1–AC9 推导，未新增决策） |

---

### Task 1: `parseRegistry` 保留并校验顶层 `proving_review_epoch`

**Files:**
- Modify: `lib/rollback-registry.ts:96-179`（`RegistryFile` 类型 + `parseRegistry`）
- Test: `tests/rollback-registry.test.ts`

- [ ] **Step 1: Write the failing test**

在 `tests/rollback-registry.test.ts` 的 `describe("V12（…）")` 之前新增：

```ts
describe("顶层 proving_review_epoch（parseRegistry 保留 + 校验）", () => {
  test("缺省 ⇒ 不出现在解析结果里（判据侧按 0 处理）", () => {
    const reg = parseRegistry(JSON.stringify({ version: 1, entries: [] }))
    expect(reg.proving_review_epoch).toBeUndefined()
  })

  test("合法整数 ≥1 ⇒ 保留", () => {
    const reg = parseRegistry(JSON.stringify({ version: 1, entries: [], proving_review_epoch: 1 }))
    expect(reg.proving_review_epoch).toBe(1)
  })

  test("非整数 / 0 / 负数 ⇒ schema_invalid（fail-closed）", () => {
    for (const bad of [0, -1, 1.5, "1", null]) {
      expect(() => parseRegistry(JSON.stringify({ version: 1, entries: [], proving_review_epoch: bad }))).toThrow(
        /proving_review_epoch/,
      )
    }
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/rollback-registry.test.ts -t "proving_review_epoch"`
Expected: FAIL —— `parseRegistry` 当前把顶层未知字段直接丢掉（`RegistryFile` 无该字段 ⇒ `reg.proving_review_epoch` 恒 `undefined`；非法值也不抛）。

- [ ] **Step 3: Write minimal implementation**

`lib/rollback-registry.ts`：

```ts
export interface RegistryFile {
  version: 1
  entries: RegistryEntry[]
  /** V12：`verify.commands` 的**闭集**白名单（缺省空 ⇒ 只有 `DEFAULT_VERIFY` 合法）。 */
  verify_allowlist?: string[][]
  /** M10 / V18：评审周期 epoch 的**投影**（真源 = `.rddf/reviews/rollback-proving-review.md`；缺省按 0）。 */
  proving_review_epoch?: number
}
```

`parseRegistry` 内（`verify_allowlist` 校验之后、`const entries` 之前）：

```ts
  // M10 / V18：顶层 `proving_review_epoch`（评审真源的投影）—— 出现则须为 ≥1 整数
  let provingEpoch: number | undefined
  if (r.proving_review_epoch !== undefined) {
    const v = r.proving_review_epoch
    if (typeof v !== "number" || !Number.isInteger(v) || v < 1) {
      throw new RegistryError(
        "schema_invalid",
        `registry.proving_review_epoch 必须是 ≥1 的整数（实际 ${JSON.stringify(v)}）`,
      )
    }
    provingEpoch = v
  }
```

并在 return 处补：

```ts
  return {
    version: 1,
    entries,
    ...(verifyAllowlist !== undefined ? { verify_allowlist: verifyAllowlist } : {}),
    ...(provingEpoch !== undefined ? { proving_review_epoch: provingEpoch } : {}),
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/rollback-registry.test.ts -t "proving_review_epoch"`
Expected: PASS（3 pass / 0 fail）。

- [ ] **Step 5: Defer commit**

按仓库约定，execute 阶段不逐任务 commit；所有变更将在 archive 阶段统一提交。

---

### Task 2: M10 / V18 —— `proving_debt` 判别联合 + `evidence` 形状 + DAG

**Files:**
- Modify: `lib/rollback-registry.ts`（新增 `ProvingDebt` / `ProvingDebtKind` 类型 + `checkRegistry` 内的 M10 段）
- Test: `tests/rollback-registry.test.ts`

- [ ] **Step 1: Write the failing test**

在 `tests/rollback-registry.test.ts` 新增 `describe("M10 / V18（proving 债务结构化）")`。先扩 `fixture()` 助手以支持顶层字段与评审文件：

```ts
  function fixture(
    entries: Array<Record<string, unknown>>,
    opts?: {
      adrs?: string[]
      manifests?: Record<string, unknown>
      extra?: Record<string, unknown>
      review?: string
      files?: Record<string, string>
    },
  ) {
    const dir = mkdtempSync(path.join(tmpdir(), "rb-registry-"))
    try {
      mkdirSync(path.join(dir, "docs", "adr"), { recursive: true })
      for (const a of opts?.adrs ?? ["docs/adr/ADR-x.md"]) {
        writeFileSync(path.join(dir, a), "# x\n")
      }
      mkdirSync(path.join(dir, ".rddf", "rollback", "pending"), { recursive: true })
      for (const [name, m] of Object.entries(opts?.manifests ?? {})) {
        writeFileSync(path.join(dir, ".rddf", "rollback", `${name}.json`), JSON.stringify(m, null, 2))
      }
      if (opts?.review !== undefined) {
        mkdirSync(path.join(dir, ".rddf", "reviews"), { recursive: true })
        writeFileSync(path.join(dir, ".rddf", "reviews", "rollback-proving-review.md"), opts.review)
      }
      for (const [rel, content] of Object.entries(opts?.files ?? {})) {
        const abs = path.join(dir, rel)
        mkdirSync(path.dirname(abs), { recursive: true })
        writeFileSync(abs, content)
      }
      const reg = parseRegistry(JSON.stringify({ version: 1, ...(opts?.extra ?? {}), entries }))
      return { dir, problems: checkRegistry(dir, reg).problems }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
```

然后新增用例（最小合法 `proving_debt` 夹具）：

```ts
  const REVIEW = `<!-- proving-review-epoch: 1 -->\n<!-- proving-review-date: 2026-12-28 -->\n- x upstream_consumer\n`

  const debt = (over: Record<string, unknown> = {}) => ({
    kind: "upstream_consumer",
    review_epoch: 1,
    close_conditions: ["upstream_retired", "adr_decision"],
    retirement_requires: ["up"],
    evidence: ".rddf/reviews/ev.md",
    ...over,
  })

  const provingEntry = (over: Record<string, unknown> = {}) => ({
    mechanism: "x",
    adr_primary: "docs/adr/ADR-x.md",
    state: "proving",
    watch: ["docs/adr/ADR-x.md"],
    manifest_ref: "x",
    proving_debt: debt(),
    ...over,
  })
```

用例清单（每条都要有**能被抓到**的反例）：

1. `proving` 缺 `proving_debt` ⇒ `M10` 红；
2. `active` 挂 `proving_debt` ⇒ `M10` 红；
3. `kind` 非法（`"nope"`）⇒ 红；
4. `review_epoch` 非整数 / `<1` ⇒ 红；
5. `proving_debt` 含未知字段（`{"extra": 1}`）⇒ 红；
6. `upstream_consumer` 缺 / 空 `retirement_requires` ⇒ 红；
7. `retirement_requires` 重复 ⇒ 红；
8. `retirement_requires` 指向不存在的机制 ⇒ 红；
9. `retirement_requires` 自指 ⇒ 红；
10. 三节点成环（`a→b→c→a`）⇒ 红；
11. `close_conditions` 重复 / 越界 / 缺 `upstream_retired` ⇒ 红；
12. `interlocked` 带 `retirement_requires` ⇒ 红；`close_conditions != ["adr_decision"]` ⇒ 红；
13. `bootstrap` 缺 `since` ⇒ 红；带 `retirement_requires` ⇒ 红；`close_conditions != ["drill_pass"]` ⇒ 红；
14. 非 `bootstrap` 带 `since` ⇒ 红；
15. `evidence` 为 `./x` / 绝对路径 / 目录 / `adr_primary` / `registry.json` / 不存在 ⇒ 红；
16. 正例：`upstream_consumer` + 合法 `retirement_requires` + 合法 `evidence` ⇒ 无 `M10`。

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/rollback-registry.test.ts -t "M10"`
Expected: FAIL —— `checkRegistry` 当前完全不判 `proving_debt` ⇒ 所有反例都不报红。

- [ ] **Step 3: Write minimal implementation**

`lib/rollback-registry.ts` 顶部新增：

```ts
/** M10 / V18：`proving_debt` 的 `kind` 闭集。 */
export const PROVING_DEBT_KINDS = ["bootstrap", "upstream_consumer", "interlocked"] as const
export type ProvingDebtKind = (typeof PROVING_DEBT_KINDS)[number]

/** M10：`close_conditions` 的取值闭集（逐 kind 有子集约束）。 */
export const PROVING_CLOSE_CONDITIONS = ["upstream_retired", "adr_decision", "drill_pass"] as const

/** M10：`proving_debt` 的**键集闭集**（未知字段 ⇒ 红）。 */
const PROVING_DEBT_KEYS = new Set(["kind", "review_epoch", "close_conditions", "retirement_requires", "evidence", "since"])

export interface ProvingDebt {
  kind: ProvingDebtKind
  review_epoch: number
  close_conditions: string[]
  retirement_requires?: string[]
  evidence?: string
  since?: string
}
```

`RegistryEntry` 增 `proving_debt?: ProvingDebt`。

`checkRegistry` 内新增 M10 段（放在「逐状态判据」循环之后、V12 段之前）：

- 非 `proving` 态残留 ⇒ 红；
- `proving` 缺债 ⇒ 红；
- 逐字段校验（未知字段 / `kind` / `review_epoch` / `close_conditions` 去重与闭集 / `retirement_requires` 去重、存在、非自身 / `evidence` 形状 / `since` 形状）；
- 逐 kind 的专属约束（见 design §2）；
- `retirement_requires` 的跨条目 DAG（DFS 三色标记 ⇒ 成环红）。

`evidence` 的形状判据需要文件系统 ⇒ 在 `checkRegistry` 内用 `root` 解析：

```ts
  const isPlainFile = (rel: string): boolean => {
    try {
      return statSync(abs(rel)).isFile()
    } catch {
      return false
    }
  }
```

`normRel` 从 `lib/rollback-drill.ts` 导出（见 Task 5）⇒ 本任务先在 registry 侧引用；**若 Task 5 未先行，本任务改为本地实现 `const normRel = (p: string) => path.posix.normalize(p.replace(/\\/g, "/"))` 并在 Task 5 统一为导出引用**（避免中间态编译失败）。实现时**直接按 Task 5 的导出引用写**，并把 Task 5 提前执行。

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/rollback-registry.test.ts`
Expected: PASS（含既有 20+ 用例；`proving` 夹具用例在 Task 6 之前需补最小合法 `proving_debt`，否则既有 `proving` 用例会因 M10 变红 ⇒ 见 Task 6 的夹具改口）。

- [ ] **Step 5: Defer commit**

---

### Task 3: M10 —— 评审周期真源解析与三方精确相等

**Files:**
- Modify: `lib/rollback-registry.ts`（新增评审真源解析器 + 周期判据）
- Test: `tests/rollback-registry.test.ts`

- [ ] **Step 1: Write the failing test**

在 `describe("M10 / V18（proving 债务结构化）")` 内新增：

```ts
  const review = (epoch: number | string, date: string, lines: string[] = ["- x upstream_consumer"]) =>
    `<!-- proving-review-epoch: ${epoch} -->\n<!-- proving-review-date: ${date} -->\n${lines.join("\n")}\n`
```

用例：

1. `proving_review_epoch` 顶层 = 1，评审文件 epoch = 2 ⇒ 红；
2. 评审文件 epoch = 1，顶层缺省 ⇒ 红（存在债 ⇒ 顶层投影必填）；
3. `proving_debt.review_epoch` = 2 而顶层/文件 = 1 ⇒ 红；
4. 名单少一条 / 多一条 / `kind` 不一致 ⇒ 红；
5. epoch 注释出现两次 ⇒ 红；date 注释缺失 ⇒ 红；`2026-13-01` ⇒ 红；
6. 名单里出现 `bootstrap` ⇒ 红；名单内重复机制 ⇒ 红；
7. 空行 / 标题行 / HTML 注释行被容忍 ⇒ 绿；
8. `bootstrap` 的 `since` 早于评审日期 ⇒ 红；同日 ⇒ 绿；
9. **零债**（无任何 `proving_debt`）⇒ 评审文件与顶层 epoch 都缺省 ⇒ 绿。

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/rollback-registry.test.ts -t "评审"`
Expected: FAIL —— 周期判据尚未实现。

- [ ] **Step 3: Write minimal implementation**

`lib/rollback-registry.ts`：

```ts
/** M10：评审真源路径（architect 写面；builder 只读不改）。 */
export const PROVING_REVIEW_PATH = ".rddf/reviews/rollback-proving-review.md"

interface ProvingReview {
  epoch: number
  date: string
  members: Map<string, "upstream_consumer" | "interlocked">
}

function parseProvingReview(raw: string): ProvingReview { /* 见下 */ }
```

解析规则（design §2.2）：epoch 注释恰好 1 个且 `N ≥ 1` 整数；date 注释恰好 1 个且为**合法日历日期**（`2026-13-01` 红）；空行 / `#` 开头行 / `<!--` 开头行忽略；其余行必须匹配 `^-\s+(\S+)\s+(\S+)\s*$`（恰好两 token）；`kind ∈ {upstream_consumer, interlocked}`；机制不重复。非法 ⇒ 抛 `RegistryError("schema_invalid", …)`（由调用方转成 `M10` problem，不让整个 registry 不可判）。

`checkRegistry` 内：存在任一 `proving_debt` ⇒ 评审文件必填 + 顶层 epoch 必填且 == N + 每条 `review_epoch` == N + 名单与长期债集合**双向相等**且 kind 一致 + `bootstrap` 不在名单 + `bootstrap` 的 `since >= date`。

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/rollback-registry.test.ts`
Expected: PASS。

- [ ] **Step 5: Defer commit**

---

### Task 4: M5 / V12 收窄 —— `verify.commands` 白名单 + allowlist argv 形态

**Files:**
- Modify: `lib/rollback-registry.ts:602-618`（V12 段）
- Test: `tests/rollback-registry.test.ts`

- [ ] **Step 1: Write the failing test**

改口既有 `describe("V12（2026-12-27 补：verify.commands 闭集白名单）")`：

```ts
  const MAN = { version: 1, mechanism: "x", adr: "docs/adr/ADR-x.md", delete: ["a.txt"] }
  const NARROW = { commands: [["bun", "test", "tests/rollback-registry.test.ts"]] }
  const DEFAULT = { commands: [["bun", "test", "tests/"]] }
```

- 既有用例 `verify.commands 收窄到非 DEFAULT_VERIFY 且不在白名单 ⇒ V12 红` **保持**（`NARROW` 不在 allowlist ⇒ 红，detail 仍含 `DEFAULT_VERIFY`）。
- 改口 `green` 用例：`commands: [DEFAULT_VERIFY, ...NARROW]` 且 `verify_allowlist: NARROW.commands` ⇒ 无 V12；并**拆开**「allowlist 命中但缺 `DEFAULT_VERIFY` ⇒ 仍红」这一新负向。
- 新增 allowlist argv 形态负向：`["bash","-c","true","tests/"]` / `["bun","-e","x"]` / `["sh","-c","true"]` / `["bash","tests/"]`（目录不算普通文件）⇒ 红。
- 新增 allowlist argv 正向：`["bash","scripts/ok.sh"]`（文件存在）⇒ 绿。

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/rollback-registry.test.ts -t "V12"`
Expected: FAIL —— 现口径只判「至少一条命中」，`[DEFAULT_VERIFY, ...NARROW]` 缺 `DEFAULT_VERIFY` 时仍绿、allowlist 形态完全不管。

- [ ] **Step 3: Write minimal implementation**

`lib/rollback-registry.ts` 的 V12 段改为：

```ts
  const sameCmd = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i])
  const allowCmd = reg.verify_allowlist ?? []
  const allowedCmds = [...DEFAULT_VERIFY, ...allowCmd]
  for (const [name, { m }] of manifests) {
    const cmds = m.verify?.commands ?? []
    if (cmds.length === 0) {
      problems.push({ code: "V12", mechanism: name, detail: "verify.commands 为空（须显式声明验证命令）" })
      continue
    }
    if (!cmds.some((c) => DEFAULT_VERIFY.some((d) => sameCmd(c, d)))) {
      problems.push({
        code: "V12",
        mechanism: name,
        detail: "verify.commands 必须至少一条 == DEFAULT_VERIFY（bun test tests/）",
      })
    }
    if (!cmds.every((c) => allowedCmds.some((d) => sameCmd(c, d)))) {
      problems.push({
        code: "V12",
        mechanism: name,
        detail: "verify.commands 的每一条都必须 ∈ {DEFAULT_VERIFY} ∪ registry.verify_allowlist（闭集白名单；不得收窄验证面）",
      })
    }
  }
```

另加 allowlist argv 形态校验（需要 `root` ⇒ 放 `checkRegistry` 内）：

```ts
  const ALLOWED_ARGV0 = ["bun", "bash", "node", "python3"]
  const isRepoScriptFile = (p: string): boolean => {
    const n = path.posix.normalize(p.replace(/\\/g, "/"))
    if (!/^(tests|scripts)\//.test(n)) return false
    try {
      return statSync(abs(n)).isFile()
    } catch {
      return false
    }
  }
  for (const [i, argv] of allowCmd.entries()) {
    const label = `registry.verify_allowlist[${i}]`
    const bad = (detail: string) => problems.push({ code: "V12", mechanism: label, detail })
    if (!ALLOWED_ARGV0.includes(argv[0] ?? "")) {
      bad(`argv[0] 非法：${argv[0]}（闭集：${ALLOWED_ARGV0.join(" | ")}）`)
      continue
    }
    if (argv[0] === "bun") {
      if (argv.length < 2) {
        bad("bun 命令缺第二 token（须为 test 或存在的 scripts/、tests/ 普通文件）")
      } else if (argv[1] !== "test" && !isRepoScriptFile(argv[1])) {
        bad(`bun 的第二 token 必须是 test 或存在的 scripts/、tests/ 普通文件：${argv[1]}`)
      }
      continue
    }
    const operand = argv.findIndex((t, idx) => idx >= 1 && isRepoScriptFile(t))
    if (operand < 0) {
      bad("argv 须含至少一个存在的 tests/、scripts/ 普通文件（目录不算）")
      continue
    }
    const forbidden = argv.slice(1, operand).filter((t) => ["-c", "-e", "--eval", "-p"].includes(t))
    if (forbidden.length > 0) {
      bad(`首个脚本操作数之前禁 ${forbidden.join(" / ")}（禁内联执行）`)
    }
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/rollback-registry.test.ts`
Expected: PASS。

- [ ] **Step 5: Defer commit**

---

### Task 5: `lib/rollback-drill.ts` —— V16⑦ 退役顺序前置 + 转态清债

**Files:**
- Modify: `lib/rollback-drill.ts:228-234`（`ProblemKind` / `DrillProblem`）、`:320`（导出 `normRel`）、`:413-459`（`retire[]` 校验与转态）
- Test: `tests/rollback-drill.test.ts`

- [ ] **Step 1: Write the failing test**

在 `tests/rollback-drill.test.ts` 的 `describe("retire[]（结构化退役）")` 内新增：

```ts
  const debtRepo = (upstreamState: string): string => {
    const d = registryRepo()
    const reg = JSON.parse(readFileSync(path.join(d, ".rddf/rollback/registry.json"), "utf8"))
    reg.entries.find((e) => e.mechanism === "m2")!.proving_debt = {
      kind: "upstream_consumer",
      review_epoch: 1,
      close_conditions: ["upstream_retired", "adr_decision"],
      retirement_requires: ["up"],
      evidence: "docs/adr/ADR-m1.md",
    }
    reg.entries.push({
      mechanism: "up",
      adr_primary: "docs/adr/ADR-up.md",
      state: upstreamState,
      watch: ["lib/up.ts"],
      manifest_ref: "grp",
    })
    write(d, ".rddf/rollback/registry.json", JSON.stringify(reg, null, 2) + "\n")
    return d
  }
```

用例：

1. 上游 `active` ⇒ `planDrill` 报 `retire_order_blocked`（且**不含** `retire_invalid`）；
2. 同上 ⇒ `applyDrill` 抛 `DrillError`，且 registry **字节未变**；
3. 上游 `retired` ⇒ 放行（`problems` 为空），转态后 `m2` 的 `proving_debt` 被清除、`state === "retired"`；
4. 上游与目标在同一 `retire[]` ⇒ 放行；
5. `retire_order_blocked` 的 `problem.mechanism` 指向被阻机制名。

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/rollback-drill.test.ts -t "retire"`
Expected: FAIL —— `ProblemKind` 无 `retire_order_blocked`，且转态不清 `proving_debt`。

- [ ] **Step 3: Write minimal implementation**

`lib/rollback-drill.ts`：

```ts
export type ProblemKind =
  | "missing_file"
  | "find_count"
  | "path_overlap"
  | "retire_invalid"
  | "retire_order_blocked"
  | "drain_blocked"

export interface DrillProblem {
  kind: ProblemKind
  path: string
  detail: string
  /** V16⑦：被阻的机制名（`retire_order_blocked` 专用；其余 kind 省略）。 */
  mechanism?: string
}
```

`normRel` 改为导出：

```ts
export const normRel = (p: string) => path.posix.normalize(p.replace(/\\/g, "/"))
```

`planDrill` 的 `retire[]` 段：在**逐名校验循环之后**、**变异之前**插入 V16⑦ 判定：

```ts
        // ── V16⑦：退役顺序前置（上游未 retired ⇒ 不得退下游）────────────────
        // ⚠ 校验材料 = **应用前**的 registry 原文（与 V16①–⑥ 同源，不按可变字段）。
        // ⚠ 与 V16①–⑥ 的六条**结构**约束分开：顺序未满足是**独立** kind
        //    （`retire_order_blocked`），不与 `retire_invalid` 混。
        const sameBatch = new Set(names)
        for (const name of names) {
          const e = byName.get(name)!
          const req = (e.proving_debt as { retirement_requires?: unknown } | undefined)?.retirement_requires
          if (!Array.isArray(req) || req.length === 0) continue
          const blocked = req.filter(
            (t): t is string =>
              typeof t === "string" &&
              !sameBatch.has(t) &&
              String(byName.get(t)?.state) !== "retired",
          )
          if (blocked.length > 0) {
            problems.push({
              kind: "retire_order_blocked",
              path: REGISTRY_REL,
              mechanism: name,
              detail: `退役顺序前置不满足：${name} 的 retirement_requires 目标尚未 retired（且不在同一 retire[] 内）：${blocked.join(", ")} ⇒ 先退上游`,
            })
            bad = true
          }
        }
```

转态块补一行：

```ts
            delete e.pending_backlog
            delete e.proving_debt
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/rollback-drill.test.ts`
Expected: PASS。

- [ ] **Step 5: Defer commit**

---

### Task 6: registry 数据迁移（顶层 epoch + 7 条 `proving_debt`）

**Files:**
- Modify: `.rddf/rollback/registry.json`
- Test: `tests/rollback-registry.test.ts`（既有 `proving` 夹具补最小合法 `proving_debt`）

- [ ] **Step 1: Write the failing test**

先改口既有夹具（否则 M10 会把既有 `proving` 用例判红）：`tests/rollback-registry.test.ts` 的 `describe("proving（过渡态）…")` 内，`state: "proving"` 的夹具补：

```ts
        proving_debt: {
          kind: "bootstrap",
          review_epoch: 1,
          close_conditions: ["drill_pass"],
          since: "2026-12-28",
        },
```

并让该 fixture 同时写评审文件（`opts.review`）：

```ts
    const REVIEW = "<!-- proving-review-epoch: 1 -->\n<!-- proving-review-date: 2026-12-28 -->\n"
```

（`bootstrap` 不进名单 ⇒ 名单可为空。）

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/rollback-registry.test.ts`
Expected: FAIL —— 既有 `proving` 夹具被 M10 判红（缺 `proving_debt` / 评审文件）。

- [ ] **Step 3: Write minimal implementation**

`.rddf/rollback/registry.json`：

- 顶层加 `"proving_review_epoch": 1`；
- G1 4 条（`front-multi-backend` / `front-stop-confirmation` / `front-stop-ownership` / `front-cancel-release`）与 G2 3 条（`front-knowledge-capability` / `delegate-delivery-evidence` / `delegate-commit-attribution`）各挂：

```json
      "proving_debt": {
        "kind": "upstream_consumer",
        "review_epoch": 1,
        "close_conditions": ["upstream_retired", "adr_decision"],
        "retirement_requires": ["build-side-orchestration"],
        "evidence": ".rddf/reviews/rollback-g1-retirement-decision.md"
      }
```

（G2 三条的 `evidence` 用 `.rddf/reviews/front-switch-governance-review.md`。）

- [ ] **Step 4: Run test to verify it passes**

Run: `bun scripts/rollback-registry.ts` ⇒ exit 0、`census: declared=0 unmanifested=1 proving=7 active=15 retired=0 exempt=6` + `PASS`。
Run: `bun test tests/rollback-registry.test.ts` ⇒ PASS。

- [ ] **Step 5: Defer commit**

---

### Task 7: 碰撞 C —— 删旧债文件 + 清单 `delete[]` + 指针改指

**Files:**
- Delete: `.rddf/rollback/debt/delegate-knowledge-delivery.json`
- Modify: `.rddf/rollback/delegate-knowledge-delivery.json`（`delete[]` + `notes`）、`.rddf/rollback/registry.json`（G2 三条 `notes`）、`.rddf/rollback/README.md`（第 4 型已登记边）

- [ ] **Step 1: Write the failing test**

（真树守卫即判据）：`bun test tests/rollback-manifests.test.ts` 在旧债文件被删而 `delete[]` 未同步时必红（`missing_file`）；在 `delete[]` 已同步但指针仍指旧文件时由**人工核对 + `grep`** 兜底（机器无对应判据 ⇒ 如实登记为「人核 + grep」）。

- [ ] **Step 2: Run test to verify it fails**

Run: `grep -rn 'debt/delegate-knowledge-delivery' .rddf/rollback/ | wc -l`
Expected: `3`（G2 清单 `notes` 1 处 + `delete[]` 1 处 + registry G2 三条 `notes` 3 处 + README 1 处 —— 实际命中 6 处）。

- [ ] **Step 3: Write minimal implementation**

1. `rm .rddf/rollback/debt/delegate-knowledge-delivery.json`（目录随之清空）；
2. G2 清单 `delete[]` 去掉 `".rddf/rollback/debt/delegate-knowledge-delivery.json"`；
3. G2 清单 `notes` 末句的「债文件 `.rddf/rollback/debt/delegate-knowledge-delivery.json`」改为「结构化债已迁入 `.rddf/rollback/registry.json` 的 `proving_debt`（`kind:"upstream_consumer"` / `retirement_requires:["build-side-orchestration"]`；旧债文件已随 M10 批删除）」；
4. registry 的 G2 三条 `notes` 里的「**2026-12-27（① 强化版登记）**：债文件 `.rddf/rollback/debt/delegate-knowledge-delivery.json`（…）」改为同义的「结构化债见本条目的 `proving_debt`（评审真源 `.rddf/reviews/rollback-proving-review.md` epoch 1）」；
5. `.rddf/rollback/README.md` 第 4 型的「证据 `.rddf/rollback/debt/delegate-knowledge-delivery.json`」改为「证据 = `.rddf/rollback/registry.json` 的 `proving_debt`（`retirement_requires:["build-side-orchestration"]`）+ `.rddf/reviews/rollback-proving-review.md`（epoch 1）」。

- [ ] **Step 4: Run test to verify it passes**

Run: `grep -rn 'debt/delegate-knowledge-delivery' .rddf/rollback/ | wc -l` ⇒ `0`。
Run: `bun test tests/rollback-manifests.test.ts` ⇒ PASS（真树 `planDrill` 对 G2 不报 `missing_file`）。
Run: `grep -rn 'debt/delegate-knowledge-delivery' . | grep -v '^./.git/'` ⇒ 只剩历史记述（readiness / CHANGELOG / 旧 review）与本仓 improvement 草稿。

- [ ] **Step 5: Defer commit**

---

### Task 8: 真树清单守卫解耦（碰撞 A，不放水）

**Files:**
- Modify: `tests/rollback-manifests.test.ts:201`
- Test: `tests/rollback-manifests.test.ts`

- [ ] **Step 1: Write the failing test**

在 `tests/rollback-manifests.test.ts` 的真树用例里，把「全部 problems 为空」改成「只放行 `retire_order_blocked` + 逐条校验放行范围」：

```ts
/** 真仓 registry（用于校验被放行的 `retire_order_blocked` 是否落在登记范围内）。 */
const REGISTRY_RAW = JSON.parse(
  readFileSync(path.join(ROOT, ".rddf", "rollback", "registry.json"), "utf8"),
) as {
  entries: Array<{
    mechanism: string
    state: string
    proving_debt?: { kind: string; retirement_requires?: string[] }
  }>
}
const BY_MECHANISM = new Map(REGISTRY_RAW.entries.map((e) => [e.mechanism, e]))
const LONG_TERM_DEBT = new Map(
  REGISTRY_RAW.entries
    .filter((e) => e.proving_debt && e.proving_debt.kind !== "bootstrap")
    .map((e) => [e.mechanism, e]),
)
```

用例体内：

```ts
      const problems = planDrill(parseManifest(raw), ROOT).problems
      // ⚠ V16⑦ 的顺序门是**设计内**的（G1/G2 在上游 BSO 先退并 rebase 前不得退役）
      //   ⇒ 只放行这一类；其余任何 kind（retire_invalid / find_count / missing_file / path_overlap …）一律判红。
      const structural = problems.filter((p) => p.kind !== "retire_order_blocked")
      expect(
        structural.map((p) => `[${p.kind}] ${p.path}: ${p.detail}`),
        `${name} 已漂移 —— 改措辞/删文件后须同步更新清单（或按 drift 修清单，不要改判据）`,
      ).toEqual([])
      // ⚠ 被放行的每一条都必须**逐条**落在登记范围内（否则就是「静默吞掉真正的顺序错配」）
      for (const p of problems.filter((x) => x.kind === "retire_order_blocked")) {
        expect(p.path, "retire_order_blocked 只允许落在 registry.json").toBe(".rddf/rollback/registry.json")
        const entry = LONG_TERM_DEBT.get(p.mechanism ?? "")
        expect(entry, `retire_order_blocked 的机制必须是当前挂长期债的 proving 机制：${p.mechanism}`).toBeDefined()
        for (const t of entry!.proving_debt!.retirement_requires ?? []) {
          expect(
            BY_MECHANISM.get(t)?.state,
            `${t} 当前已 retired ⇒ 不该再报 retire_order_blocked（真错配不得被放行）`,
          ).not.toBe("retired")
        }
      }
```

另加一条**判别力**用例（fixture，不触真仓）：

```ts
    test("判别力：把 retire_order_blocked 的放行范围放宽到「忽略全部 problems」⇒ 必红", () => {
      const structural = (kinds: string[]) => kinds.filter((k) => k !== "retire_order_blocked")
      expect(structural(["retire_invalid"])).toEqual(["retire_invalid"])
      expect(structural(["retire_order_blocked"])).toEqual([])
    })
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/rollback-manifests.test.ts`
Expected: FAIL —— M10 数据落地后 G1/G2 报 `retire_order_blocked`，而现断言要求 `problems` 全空 ⇒ 红。

- [ ] **Step 3: Write minimal implementation**

见 Step 1（测试即实现 —— 本任务只改测试）。

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/rollback-manifests.test.ts` ⇒ PASS。

- [ ] **Step 5: Defer commit**

---

### Task 9: 全量验证 + 治理面审查 + 原子提交

**Files:**
- Modify: `openspec/changes/rollback-manifest-enforcement/tasks.md`（勾选）

- [ ] **Step 1: Write the failing test**

（无新增用例 —— 本任务是验证与收口。）

- [ ] **Step 2: Run test to verify it fails**

（不适用。）

- [ ] **Step 3: Write minimal implementation**

1. `bun scripts/rollback-registry.ts` ⇒ exit 0（`PASS` + census `active=15 / proving=7 / exempt=6 / unmanifested=1`）；
2. `bun test tests/rollback-registry.test.ts tests/rollback-manifests.test.ts tests/rollback-drill.test.ts` ⇒ exit 0；
3. **非 drill 环境**（无 `ROLLBACK_DRILL_CHILD`）`bun test tests/` ⇒ exit 0；
4. `bash scripts/check-upstream-anchors.sh` ⇒ exit 0；
5. **治理面审查**：`lib/**` 改动送 oracle（显式 `审查域: 治理面`）→ critic ⇒ 0 BLOCKER；
6. 原子提交：`registry.json` + `lib/**` + G2 清单 / 旧债删除 / 指针 + tests + `openspec/changes/**` + `.rddf/plans/**` + improvement 补段 **同一 commit**（显式 `git add <路径>`，不带入其它会话的未提交改动）。

- [ ] **Step 4: Run test to verify it passes**

Run: 同 Step 3 的 1–4 ⇒ 全 exit 0。

- [ ] **Step 5: Defer commit**

按仓库约定，execute 阶段不逐任务 commit；所有变更在 archive 阶段统一提交。
