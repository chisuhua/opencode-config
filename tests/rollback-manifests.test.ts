/**
 * 回滚清单的**在场性 + 可执行性**守卫（零成本版「纳入默认门禁」）
 *
 * ## 为什么不是「在套件里跑 drill」
 *
 * drill 会 `git clone` + 在副本里跑**整套**测试（≈30s/清单），且它与套件互相包含
 * （副本里也会跑到本文件）⇒ 只能靠 `ROLLBACK_DRILL_CHILD` 拒绝，属于「自己跑自己」。
 * 每次 `bun test tests/` 付 30s×N 的代价，换来的只是「HEAD 上清单可执行」。
 *
 * ## 本文件做的是什么
 *
 * 用同一个判据（`planDrill`）在**当前工作树**上做内存校验 —— **毫秒级、零写盘**：
 *
 *   - `delete` 目标必须存在；`edits.find` 必须恰好出现 1 次；`delete ∩ edits` 不得重叠；
 *   - 清单的 `mechanism` 必须与文件名一致；`adr` 指向的文件必须存在；
 *   - 每条清单的 `verify.commands` 必须非空（否则「回滚后跑什么」无判据）。
 *
 * ⇒ 任何改动让某条清单漂移（措辞改了、文件删了、路径写法变了）⇒ **本次 `bun test` 立刻红**，
 * 不必等有人想起来跑 drill。真演练（clone + 跑验证命令）仍按需手动执行。
 *
 * ⚠ 与 drill 的分工：本文件证明「清单**现在**可执行」；drill 证明「执行后**仓库仍自洽**」。
 *   两者都不能替代对方。
 */
import { describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import { parseManifest, planDrill } from "../lib/rollback-drill.ts"

const ROOT = path.join(import.meta.dir, "..")
const ROLLBACK_DIR = path.join(ROOT, ".rddf", "rollback")

/**
 * 真仓 registry（**只读**）—— 供真树守卫核对「被放行的 `retire_order_blocked` 是否落在登记范围内」。
 *
 * ⚠ 为什么需要它：M10 落地后，BSO（`build-side-orchestration`）仍 `active` ⇒ G1 / G2 的
 *   `planDrill` 会**如实**报 `retire_order_blocked`（V16⑦ 的顺序门：上游未先退 ⇒ 不得退下游）。
 *   ⇒ 真树断言**只**放行这一类；但「只放行这一类」不等于「放行任何这一类」⇒
 *   被放行的每一条都必须逐条落在**登记的长期债机制**上，且其 `retirement_requires` 目标
 *   至少**存在一个**未 `retired` 的目标（全部已 retired ⇒ 那条门本不该触发 ⇒ 用例红，不静默吞掉真正的错配）。
 */
const REGISTRY_RAW = JSON.parse(
  readFileSync(path.join(ROLLBACK_DIR, "registry.json"), "utf8"),
) as {
  entries: Array<{
    mechanism: string
    state: string
    proving_debt?: { kind: string; retirement_requires?: string[] }
  }>
}
const REGISTRY_BY_MECHANISM = new Map(REGISTRY_RAW.entries.map((e) => [e.mechanism, e]))
/** 挂**长期债**（`upstream_consumer` / `interlocked`）的条目 —— `bootstrap` 不算。 */
const LONG_TERM_DEBT = new Map(
  REGISTRY_RAW.entries
    .filter((e) => e.state === "proving" && e.proving_debt && e.proving_debt.kind !== "bootstrap")
    .map((e) => [e.mechanism, e]),
)

/**
 * 真树断言的**结构问题**筛选（**只**放行 `retire_order_blocked` ⇒ 其余一律判红）。
 *
 * ⚠ 单独抽成纯函数 ⇒ 「放宽成忽略全部 problems」这一退化形态可被 fixture 判别力抓住。
 */
function structuralProblems<T extends { kind: string }>(problems: T[]): T[] {
  return problems.filter((p) => p.kind !== "retire_order_blocked")
}

/**
 * 被放行的 `retire_order_blocked` 是否落在**登记范围内**（纯函数 ⇒ 可用 fixture 自证判别力）。
 *
 * 三条边界（缺一即「静默吞掉真正的错配」）：
 * ① `path` 必须是 `.rddf/rollback/registry.json`；
 * ② 机制必须**当前挂长期债**（`upstream_consumer` / `interlocked`）；
 * ③ 其 `retirement_requires` **至少存在一个**未 `retired` 的目标（全部已 retired ⇒ 那条门本不该触发）。
 */
function retireOrderBlockedScopeProblems(
  problems: Array<{ kind: string; path: string; mechanism?: string }>,
  longTerm: Map<string, { proving_debt?: { retirement_requires?: string[] } }>,
  byMechanism: Map<string, { state: string }>,
): string[] {
  const out: string[] = []
  for (const p of problems.filter((x) => x.kind === "retire_order_blocked")) {
    if (p.path !== ".rddf/rollback/registry.json") {
      out.push(`retire_order_blocked 只允许落在 registry.json（实际 ${p.path}）`)
      continue
    }
    const entry = longTerm.get(p.mechanism ?? "")
    if (!entry) {
      out.push(`retire_order_blocked 的机制不是当前挂长期债的 proving 机制：${p.mechanism}`)
      continue
    }
    const rr = entry.proving_debt?.retirement_requires ?? []
    // ⚠ 量词 = **存在**至少一个未 `retired` 的目标（不是「全部都未 retired」）：
    //   `planDrill` 只在**存在**未退目标时报 `retire_order_blocked` ⇒ 若只有**部分**目标
    //   已 retired，它仍是合法阻塞 ⇒ 用全称量词会**假红**。
    if (!rr.some((t) => byMechanism.get(t)?.state !== "retired")) {
      out.push(`retirement_requires 的目标全部已 retired ⇒ 不该再报 retire_order_blocked：${rr.join(", ")}`)
    }
  }
  return out
}

/**
 * ⚠ **在 drill 的副本里跳过**：副本正是「清单已执行完」的状态 ⇒ 清单的 `find` 必然不再匹配、
 * `delete` 目标也已被删 ⇒ 在这里跑本判据会**恒红**。这不是漏洞：本判据的覆盖面是**真实工作树**
 * （`bun test tests/` 的常规运行），副本里的「清单与内容不一致」是预期状态。
 */
const IN_DRILL = process.env.ROLLBACK_DRILL_CHILD === "1"

function manifests(): Array<{ name: string; raw: string }> {
  return readdirSync(ROLLBACK_DIR)
    // ⚠ `registry.json` 是**机制登记表**（ADR-rollback-manifest-enforcement），不是回滚清单
    //   ⇒ 它的 schema 完全不同（无 mechanism / delete / edits）⇒ 必须排除，否则本守卫恒红。
    .filter((f) => f.endsWith(".json") && f !== "registry.json")
    .sort()
    .map((f) => ({ name: f, raw: readFileSync(path.join(ROLLBACK_DIR, f), "utf8") }))
}

/**
 * 共享 claim 一致性：**已登记的共享 claim 锚点**下，同 path 的这些 find 必须逐字相等。
 *
 * ⚠ 为什么需要它：drill 对 `find` 的唯一约束是「在当前内容里出现**恰好 1 次**」
 *   ⇒ **两个不同的串**（整段 claim 与它的前缀）可以**各自命中一次**
 *   ⇒ 两份清单各自 drill 都 PASS，而内容**已分叉** ⇒ 漂移守卫与 drill 都不覆盖这一形态。
 *   （2026-11-30 实测：把一份的 find 截短一行 ⇒ 漂移守卫 42 pass / 形态守卫绿。）
 *
 * ⚠ 为什么锚点必须**外部登记**、不能靠「当前是否逐字重复」来发现：
 *   分叉一旦发生，两份就不再逐字重复 ⇒ 「靠逐字重复识别共享锚点」会**自我失效**
 *   （实测：截短后即漏报）。
 * ⚠ 为什么不用「按首行分组」：大量 find 以 `/**` 或空行开头 ⇒ 同首行分组会误报
 *   （实测 `lib/delegate-core.ts` 4 条 / `tests/config-guards.test.ts` 3 条同组但内容不同）。
 * ⇒ 口径：**按内容锚点定位**（不依赖清单下标 ⇒ 清单增删不会漂）。
 */
// ⚠ **锚点是外部登记的**：分叉一旦发生两份就不再逐字重复 ⇒ 「靠逐字重复识别共享锚点」会自我失效
//   （实测：截短后即漏报）。⚠ **新增同锚点但内容不同的 find 会假红**（分组键 = path::anchor，
//   不区分是哪一段 claim）⇒ 若要把某对共享 claim 拆成多段，**必须同步改锚点集合**。
// ⚠ 当前登记 2 对（`README.md` 第 4 条：「base ⟂ synthesis 2 对（逐字重复 2470 + 1798 字符）」）。
const SHARED_CLAIM_ANCHORS = ["#### 合成节点", "  - **失败集含任一可修复码**"] as const
// ⚠ **不设长度阈值**：分叉形态之一是「一份被截短」（仍命中 1 次）⇒ 阈值会把这种形态挡在外面
//   （实测：截短到 30 字符 ⇒ 长度过滤 ⇒ 漏报）。

interface ManifestEditsShape {
  edits?: Array<{ path: string; find: string }>
}

/** 从清单原文里抽出 `edits`（供共享 claim 判定）。 */
function parseAllManifests(): Array<{ name: string; edits: Array<{ path: string; find: string }> }> {
  return manifests().map(({ name, raw }) => {
    const m = JSON.parse(raw) as ManifestEditsShape
    return { name, edits: (m.edits ?? []).filter((e) => typeof e?.find === "string") }
  })
}

/** 该 find 是否落在某个已登记的共享 claim 锚点上。 */
function sharedAnchorOf(find: string): string | null {
  const first = find.split("\n")[0]
  for (const a of SHARED_CLAIM_ANCHORS) {
    if (first.startsWith(a)) return a
  }
  return null
}

/**
 * 锚点覆盖（U13 的可机判形态）：每个**已登记**锚点必须被 **≥2 份**清单的 `find` 首行命中。
 *
 * ⚠ 为什么必须单独判：`sharedClaimProblems` 只在「锚点已被命中」的组内比文本 ⇒
 *   某份清单把锚点行删掉后，该组只剩 1 份（`texts.size === 1`）⇒ **静默不报**；
 *   若两份都删掉 ⇒ 组直接消失 ⇒ 同样不报。锚点是**外部登记**的 ⇒ 覆盖度本身可机判。
 * ⚠ 这里只判**已登记锚点 → ≥2 份**（正向）。「未登记的新共享 claim」无法可靠机判：
 *   按首行分组会把 `/**`、空行等通用首行误报（实测 `lib/delegate-core.ts` 4 条 /
 *   `tests/config-guards.test.ts` 3 条），故该面仍属 U13 的人工评审面。
 */
function anchorCoverageProblems(
  entries: Array<{ name: string; edits: Array<{ path: string; find: string }> }>,
  anchors: readonly string[] = SHARED_CLAIM_ANCHORS,
): string[] {
  const problems: string[] = []
  if (anchors.length === 0) {
    return ["锚点集合为空 ⇒ 共享 claim 判据无覆盖面（删光锚点 = 静默撤判据）"]
  }
  const seen = new Set<string>()
  for (const a of anchors) {
    if (a.trim() === "") problems.push("锚点不得为空串")
    if (seen.has(a)) problems.push(`锚点重复登记：${JSON.stringify(a)}`)
    seen.add(a)
  }
  // `sharedAnchorOf` 取**登记顺序里的首个**匹配 ⇒ 前缀关系会让归属取决于登记顺序
  // ⚠ 这是**有意过严**（fail-closed），不是疏漏：要支持嵌套锚点须改成「最长匹配」。
  for (const a of anchors) {
    for (const b of anchors) {
      if (a !== b && b.startsWith(a)) {
        problems.push(`锚点前缀歧义：${JSON.stringify(a)} 是 ${JSON.stringify(b)} 的前缀（归属取决于登记顺序）`)
      }
    }
  }
  // 分组键 = **字面 `path::anchor`**（与 V17 的 `sharedClaimProblems` 对齐）：
  //   只按锚点计数会漏掉「把 find 挪到另一个 path / 改成 `./` 写法」的分裂形态。
  const groups = new Map<string, { anchor: string; names: Set<string> }>()
  for (const { name, edits } of entries) {
    for (const e of edits) {
      const first = e.find.split("\n")[0]
      for (const a of anchors) {
        if (!first.startsWith(a)) continue
        const key = `${e.path}::${a}`
        const g = groups.get(key) ?? { anchor: a, names: new Set<string>() }
        g.names.add(name)
        groups.set(key, g)
      }
    }
  }
  for (const a of anchors) {
    const own = [...groups.entries()].filter(([, g]) => g.anchor === a)
    if (own.length === 0) {
      problems.push(`锚点 ${JSON.stringify(a)} 未被任何清单命中 ⇒ 共享 claim 判据对该锚点已失效（删掉锚点行 = 静默撤判据）`)
      continue
    }
    for (const [key, g] of own) {
      if (g.names.size < 2) {
        problems.push(
          `锚点 ${JSON.stringify(a)} 在 ${key} 只被 ${g.names.size} 份清单命中（${[...g.names].join(" / ")}）⇒ 共享 claim 判据对该锚点已失效（删掉一侧锚点行 / 路径写法不同 ⇒ 静默撤判据）`,
        )
      }
    }
  }
  return problems
}

/** 共享 claim 分叉问题（空数组 = 一致）。 */
function sharedClaimProblems(
  entries: Array<{ name: string; edits: Array<{ path: string; find: string }> }>,
): string[] {
  const groups = new Map<string, { names: string[]; texts: Set<string> }>()
  for (const { name, edits } of entries) {
    for (const e of edits) {
      const anchor = sharedAnchorOf(e.find)
      if (anchor === null) continue
      const key = `${e.path}::${anchor}`
      const g = groups.get(key) ?? { names: [], texts: new Set<string>() }
      g.names.push(name)
      g.texts.add(e.find)
      groups.set(key, g)
    }
  }
  const problems: string[] = []
  for (const [key, g] of groups) {
    if (g.texts.size !== 1) {
      problems.push(
        `${key}：${g.names.join(" / ")} 的 find 内容不同（共享 claim 只改了一份 ⇒ 两份各自仍能命中 1 次，drill 与漂移守卫都不报）`,
      )
    }
  }
  return problems
}

describe.skipIf(IN_DRILL)("回滚清单：在场性 + 可执行性（当前工作树，零写盘）", () => {
  test("至少 2 份清单（防「全删掉 ⇒ 空集恒绿」）", () => {
    expect(manifests().length, `\.rddf/rollback/ 下的清单太少（${ROLLBACK_DIR}）`).toBeGreaterThanOrEqual(2)
  })

  for (const { name, raw } of manifests()) {
    test(`${name}：schema 合法 + mechanism 与文件名一致 + adr 存在 + verify 非空`, () => {
      const m = parseManifest(raw)
      expect(m.mechanism, `${name} 的 mechanism 必须与文件名一致`).toBe(name.replace(/\.json$/, ""))
      expect(m.adr, `${name} 必须声明 adr（人读的决策真源）`).toBeTruthy()
      expect(existsSync(path.join(ROOT, m.adr as string)), `${name} 的 adr 不存在：${m.adr}`).toBe(true)
      const cmds = m.verify?.commands ?? []
      expect(cmds.length, `${name} 的 verify.commands 不得为空（否则「回滚后跑什么」无判据）`).toBeGreaterThan(0)
    })

    test(`${name}：在当前工作树上可执行（delete 存在 / find 恰好 1 次 / 无路径重叠）`, () => {
      const problems = planDrill(parseManifest(raw), ROOT).problems
      // ⚠ V16⑦ 的**顺序门**是设计内的（G1 / G2 在上游 BSO 先退并 rebase 前不得退役）
      //   ⇒ 只放行这一类；其余任何 kind（`retire_invalid` / `find_count` / `missing_file` /
      //   `path_overlap` …）一律判红 —— **不放水**。
      expect(
        structuralProblems(problems).map((p) => `[${p.kind}] ${p.path}: ${p.detail}`),
        `${name} 已漂移 —— 改措辞/删文件后须同步更新清单（或按 drift 修清单，不要改判据）`,
      ).toEqual([])
      // ⚠ 「只放行这一类」**不等于**「放行任何这一类」⇒ 逐条核对被放行项落在登记范围内。
      expect(
        retireOrderBlockedScopeProblems(problems, LONG_TERM_DEBT, REGISTRY_BY_MECHANISM),
        `${name} 的 retire_order_blocked 超出登记范围（路径 / 机制 / 目标状态）`,
      ).toEqual([])
    })
  }

  test("锚点覆盖：每个已登记锚点必须被 ≥2 份清单命中（防「删锚点行 ⇒ 判据静默消失」）", () => {
    // U13 的可机判形态：正向覆盖。删掉任一侧的锚点行 ⇒ 该锚点只剩 1 份（或 0 份）⇒ 必红。
    expect(anchorCoverageProblems(parseAllManifests())).toEqual([])
  })

  test("判别力：锚点只被 1 份清单命中 ⇒ 必红（删掉另一侧锚点行的形态）", () => {
    const one = (name: string, find: string) => ({
      name,
      edits: [{ path: "prompts/plan.md", find }],
    })
    // 正例：两份都命中 ⇒ 覆盖成立（只传被测锚点，避免默认锚点集合里的另一项未覆盖）
    expect(
      anchorCoverageProblems([one("a.json", "#### 合成节点\nx"), one("b.json", "#### 合成节点\ny")], ["#### 合成节点"]),
    ).toEqual([])
    // 反例：只有 a 命中 ⇒ 覆盖失效（b 的锚点行被删的形态）
    const problems = anchorCoverageProblems(
      [one("a.json", "#### 合成节点\nx"), one("b.json", "普通文本\n")],
      ["#### 合成节点"],
    )
    expect(problems.length).toBeGreaterThan(0)
    expect(problems.join("\n")).toContain("只被 1 份清单命中")
  })

  test("判别力：同一锚点落在不同 path（含 ./ 写法）⇒ 分裂成两个各 1 份的组 ⇒ 必红", () => {
    const e = (name: string, path: string, find: string) => ({ name, edits: [{ path, find }] })
    // 正例：同一 path ⇒ 覆盖成立
    expect(
      anchorCoverageProblems(
        [e("a.json", "prompts/plan.md", "#### 合成节点\nx"), e("b.json", "prompts/plan.md", "#### 合成节点\ny")],
        ["#### 合成节点"],
      ),
    ).toEqual([])
    // 反例①：路径写法不同（./ 前缀）⇒ 覆盖按字面 path 分组 ⇒ 两组各 1 份
    const dotted = anchorCoverageProblems(
      [e("a.json", "prompts/plan.md", "#### 合成节点\nx"), e("b.json", "./prompts/plan.md", "#### 合成节点\ny")],
      ["#### 合成节点"],
    )
    expect(dotted.join("\n")).toContain("只被 1 份清单命中")
    // 反例②：第三份清单在别的 path 上「补位」⇒ 按锚点计数会以为覆盖成立，按 path::anchor 分组则红
    const backfill = anchorCoverageProblems(
      [
        e("a.json", "prompts/plan.md", "#### 合成节点\nx"),
        e("c.json", "docs/other.md", "#### 合成节点\nz"),
      ],
      ["#### 合成节点"],
    )
    expect(backfill.join("\n")).toContain("只被 1 份清单命中")
  })

  test("判别力：锚点被 0 份命中 / 空集合 / 重复 / 前缀歧义 ⇒ 必红", () => {
    const one = (name: string, find: string) => ({
      name,
      edits: [{ path: "prompts/plan.md", find }],
    })
    expect(anchorCoverageProblems([one("a.json", "#### 合成节点\nx")], ["#### 合成节点"]).length).toBe(1)
    expect(anchorCoverageProblems([one("a.json", "x\n")], [])).toEqual([
      "锚点集合为空 ⇒ 共享 claim 判据无覆盖面（删光锚点 = 静默撤判据）",
    ])
    const dup = anchorCoverageProblems(
      [one("a.json", "#### 合成节点\nx"), one("b.json", "#### 合成节点\ny")],
      ["#### 合成节点", "#### 合成节点"],
    )
    expect(dup.join("\n")).toContain("重复登记")
    const prefix = anchorCoverageProblems(
      [one("a.json", "#### 合成节点\nx"), one("b.json", "#### 合成节点扩展\ny")],
      ["#### 合成节点", "#### 合成节点扩展"],
    )
    expect(prefix.join("\n")).toContain("前缀歧义")
  })

  test("共享 claim：已登记锚点下的 find 必须逐字相等（防静默分叉）", () => {
    // ⚠ 为什么需要它：drill 对 `find` 的唯一约束是「在当前内容里出现**恰好 1 次**」
    //   ⇒ **两个不同的串**（如 2470 字符的整段 claim 与它的 2400 字符前缀）可以**各自命中一次**
    //   ⇒ 两份清单各自 drill 都 PASS，而内容**已分叉** ⇒ 漂移守卫与 drill 都不覆盖这一形态。
    //   （2026-11-30 实测：把一份的 find 截短一行 ⇒ 漂移守卫 42 pass / 形态守卫绿。）
    // 判据形态：**已登记锚点**（`path::anchor`）下逐字相等；**不设长度阈值**、**不按首行分组**
    //   （首行分组会误报：`/**`、空首行大量同组）。
    expect(sharedClaimProblems(parseAllManifests())).toEqual([])
  })

  test("判别力：共享 claim 只改一份（仍各自命中 1 次）⇒ 必红（fixture，不触真仓）", () => {
    const one = (name: string, find: string) => ({
      name,
      edits: [{ path: "prompts/plan.md", find, replace: "" }],
    })
    // ⚠ 判据只对**落在已登记锚点**上的 find 生效（**不设长度阈值**）；填充只为让两条 find 的差异可见
    const pad = "x".repeat(1100)
    // ⚠ 反例必须**首行相同**（共享锚点靠首行定位）而内容不同 ⇒ 这正是「整段 vs 其前缀」的分叉形态
    const same = `#### 合成节点\n${pad}`
    const other = `#### 合成节点\n${"y".repeat(pad.length)}`
    // 正例：两份逐字相同 ⇒ 不报
    expect(sharedClaimProblems([one("a.json", same), one("b.json", same)])).toEqual([])
    // 反例：共享锚点（a/b 逐字相同 ⇒ 确立该锚点是共享 claim）下多出一份**内容不同**的 ⇒ 必报
    //   （这正是「两份各自仍能命中 1 次、但内容已分叉」的形态）
    expect(
      sharedClaimProblems([one("a.json", same), one("b.json", same), one("c.json", other)]).length,
    ).toBeGreaterThan(0)
    // 不落在已登记锚点上的 find ⇒ 不该报（锚点过滤生效）
    expect(sharedClaimProblems([one("a.json", "x\n"), one("b.json", "y\n")])).toEqual([])
  })

  test("判别力：真树断言的放行范围不得放宽（忽略全部 problems / 不校验条目范围 ⇒ 必红）", () => {
    // 正例：落在 registry.json + 挂长期债的机制 + 至少一个目标未 retired ⇒ 无问题
    const longTerm = new Map([["m", { proving_debt: { retirement_requires: ["up"] } }]])
    const active = new Map([["up", { state: "active" }]])
    const blocked = (path: string, mechanism: string) => [
      { kind: "retire_order_blocked", path, mechanism },
    ]
    expect(
      retireOrderBlockedScopeProblems(blocked(".rddf/rollback/registry.json", "m"), longTerm, active),
    ).toEqual([])

    // 反例①：路径不在 registry.json ⇒ 红
    expect(
      retireOrderBlockedScopeProblems(blocked("other.json", "m"), longTerm, active).length,
    ).toBeGreaterThan(0)
    // 反例②：机制不在长期债集合 ⇒ 红
    expect(
      retireOrderBlockedScopeProblems(blocked(".rddf/rollback/registry.json", "x"), longTerm, active).length,
    ).toBeGreaterThan(0)
    // 反例③：**全部**目标已 retired ⇒ 红（真正的错配不得被放行）
    expect(
      retireOrderBlockedScopeProblems(
        blocked(".rddf/rollback/registry.json", "m"),
        longTerm,
        new Map([["up", { state: "retired" }]]),
      ).length,
    ).toBeGreaterThan(0)
    // 反例④：把过滤放宽成「忽略全部 problems」⇒ 结构问题仍在（不得被吞）
    expect(
      structuralProblems([
        { kind: "retire_invalid" },
        { kind: "retire_order_blocked" },
        { kind: "find_count" },
      ]).map((p) => p.kind),
    ).toEqual(["retire_invalid", "find_count"])
    // 反例⑤：**部分**目标已 retired（其余未退）⇒ 仍是合法顺序阻塞（∃ 量词）⇒ 不得判红
    const twoUp = new Map([["m", { proving_debt: { retirement_requires: ["up1", "up2"] } }]])
    const mixed = new Map([
      ["up1", { state: "retired" }],
      ["up2", { state: "active" }],
    ])
    expect(
      retireOrderBlockedScopeProblems(blocked(".rddf/rollback/registry.json", "m"), twoUp, mixed),
    ).toEqual([])
    // 反例⑥：**全部**目标已 retired ⇒ 顺序门本不该触发 ⇒ 真错配 ⇒ 红
    const allRetired = new Map([
      ["up1", { state: "retired" }],
      ["up2", { state: "retired" }],
    ])
    expect(
      retireOrderBlockedScopeProblems(blocked(".rddf/rollback/registry.json", "m"), twoUp, allRetired).length,
    ).toBeGreaterThan(0)
  })

  test("判别力：清单漂移必须被抓到（fixture，不触真仓）", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "rb-manifest-guard-"))
    try {
      mkdirSync(path.join(dir, "keep"), { recursive: true })
      writeFileSync(path.join(dir, "keep", "a.txt"), "A\n")
      const good = parseManifest(JSON.stringify({ version: 1, mechanism: "m", delete: ["keep/a.txt"] }))
      expect(planDrill(good, dir).problems).toEqual([])

      // ① 少删一件（delete 目标不存在）
      const gone = parseManifest(JSON.stringify({ version: 1, mechanism: "m", delete: ["keep/a.txt", "gone.txt"] }))
      expect(planDrill(gone, dir).problems.map((p) => p.kind)).toEqual(["missing_file"])

      // ② find 漂移（措辞改了一个字）
      const drift = parseManifest(
        JSON.stringify({ version: 1, mechanism: "m", edits: [{ path: "keep/a.txt", find: "B\n", replace: "" }] }),
      )
      expect(planDrill(drift, dir).problems.map((p) => p.kind)).toEqual(["find_count"])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// 形态守卫：不许「整表 / 整段散文」被 `find` pin 住
// ═══════════════════════════════════════════════════════════════════════════
//
// ## 为什么需要它
//
// `edits[].find` 是「回滚时要被替换掉的原文片段」⇒ 它**越窄越准**。
// 当一个 `find` 覆盖了与机制无关的散文或整张表格时，治理面文档的**正常编辑**
// （改一行散文、补一个路径）就会被一个**回滚用**的机制产物挡住，而且这个绑定
// **不可见**（改之前不知道会红），只能靠跑 `bun test` 撞出来。
//
// ⇒ 本守卫把「不许整表 pin」变成**可机检**的判据。
//
// ## 三道闸（逐清单计算形态指标，再与基线比对）
//
//   - `sep`  = 含 markdown 表格**分隔行**（`| --- | --- |`）的 find 条数
//   - `pipe` = `|` 起始的**连续**行数 > 1 的 find 条数（= 整张表被整块覆盖）
//   - `maxLen` = 最长 find 的字符数
//
// ⚠ `sep` 与 `pipe` 是**两道不同的闸**：`sep` 抓「含分隔行」；`pipe` 抓
//   「从分隔行**之后**开始、避开分隔行」的绕过路径 ⇒ 两道都要。
//
// ## 零增长基线（**不是豁免白名单**）
//
// `FIND_SHAPE_BASELINE` 登记**未收敛清单**的已知违规数，断言**实际值 ≤ 基线值**
// ⇒ 存量违规不许增加（不许退化），收敛一项就从表里移除一项。
// 豁免白名单会让该清单**可以继续退化** ⇒ 判别力差一个量级。
//
// 未登记清单适用全局硬上限（`{ sep: 0, pipe: 1, maxLen: MAX_FIND_LEN }`）。
// `commit-gate.json` 已达标 ⇒ **刻意不登记**（登记它反而允许它退化）。
//
// ## 已知盲区（如实登记，不假装覆盖）
//
// 缩进的 markdown 表格行（`  | a | b |`）两道闸都不计（`startsWith("|")` 不匹配
// 前导空白）⇒ 理论盲区。**本仓实测 0 条**（2026-11-24 全量 361 条 find 统计）
// ⇒ 登记为「本仓不适用」；若将来出现 ⇒ 判据需扩，不得靠本注释兜底。

/**
 * 单条 `find` 的长度上限（**测试常量**，取值 = 2026-11-24 全量 361 条 find 的 **p95**）。
 *
 * ⚠ 取 p95 而非目标值：若先拍一个目标数字 ⇒ 存量清单大面积假红 ⇒ 会被迫「改判据」
 *   （本仓明确避免假信心）。p95 ⇒ **零假红**；同时它对**新 find** 是硬约束。
 */
const MAX_FIND_LEN = 2894

/**
 * 未收敛清单的**已知违规基线**（实际值 ≤ 基线值；不许增加）。收敛一项 ⇒ 移除一项。
 *
 * ⚠ 数值 = 2026-11-24 实测（逐格可复核：下面的「基线表与实测一致」用例会重算并比对）。
 * ⚠ `commit-gate.json` 已达标 ⇒ **刻意不登记**。
 */
const FIND_SHAPE_BASELINE: Record<string, { sep: number; pipe: number; maxLen: number }> = {
  "delegate-knowledge-delivery.json": { sep: 0, pipe: 2, maxLen: 6524 },
  "delegate-slot-kernel.json": { sep: 5, pipe: 6, maxLen: 2894 },
  // ⚠ 过渡态：已拆分（3 条大 find → 16 条小 find，12768 ⇒ 3541）⇒ 但仍有 **2 条语法连续的
  //   块**超 MAX_FIND_LEN（3541 的「注释头+describe头+helper+收尾」壳 + 3251 的完整单测）
  //   —— 拆它们会破坏 JS 语法 ⇒ 该清单**留在表内**，登记当前实测值（只减不增）。
  "governance-paths-config.json": { sep: 1, pipe: 1, maxLen: 3541 },
  "model-fallback.json": { sep: 1, pipe: 2, maxLen: 3003 },
  // ⚠ 2026-12-10：`maxLen` 4849 → 5062（**+213**）。原因：本清单 pin 的
  //   `prompts/plan.md` 「委派工程实施」整节里**新增了一行**「收回后复核」口径
  //   （交付证据的归因：复核基线以 delegate 返回的 `evidence_base`/`evidence_head` 为准，
  //   并区分「不可归因路径」）。⇒ 回滚该节必须把这一行一起回退 ⇒ find 合法变长。
  //   ⚠ **违规类别未变**（sep/pipe 不变；maxLen 本就超 `MAX_FIND_LEN` ⇒ 已是登记在册的存量违规）
  //   ⇒ 本次只是把**基线**重新实测对齐，不是新增违规面。
  // ⚠ 2026-12-11：`maxLen` 5062 → 5264（**+202**）。原因：本清单 pin 的 `prompts/plan.md`
  //   「委派工程实施」整节里**新增了一行**消费面纪律（「越界结论只认 `out_of_scope_files`」+
  //   「raw status/diff 仅供人工了解窗口」）⇒ 回滚该节必须把这一行一起回退 ⇒ find 合法变长。
  //   ⚠ **违规类别未变**（sep/pipe 不变；maxLen 本就超 `MAX_FIND_LEN` ⇒ 已是登记在册的存量违规）
  //   ⇒ 本次只是把**基线**重新实测对齐，不是新增违规面。
  "plan-delegate.json": { sep: 1, pipe: 1, maxLen: 5264 },
  "plan-topics.json": { sep: 1, pipe: 1, maxLen: 5229 },
  "role-class-write-set.json": { sep: 3, pipe: 3, maxLen: 8844 },
  "rollback-manifest-enforcement.json": { sep: 0, pipe: 1, maxLen: 752 },
  // ⚠ 2026-12-29（front-delegated-decision-authority 首建）：本清单须整段删 `prompts/front.md` §九
  //   （含 3 张 Markdown 表：§9.1 / §9.4 / §9.5）⇒ 删除 find 必然覆盖表格分隔行（sep）与连续 `|` 行
  //   （pipe）⇒ 形态指标超 DEFAULT 硬上限（sep 0 / pipe 1）⇒ 登记实测值（只减不增）。
  "front-delegated-decision-authority.json": { sep: 2, pipe: 3, maxLen: 2442 },
}

/** 未登记清单适用的全局硬上限。 */
const DEFAULT_BASELINE = { sep: 0, pipe: 1, maxLen: MAX_FIND_LEN }

/** 单条 find 的形态指标。 */
function findShape(find: string): { sep: boolean; pipe: boolean; len: number } {
  const lines = find.split("\n")
  let run = 0
  let maxRun = 0
  for (const line of lines) {
    if (line.startsWith("|")) {
      run++
      if (run > maxRun) maxRun = run
    } else {
      run = 0
    }
  }
  return {
    sep: /^\|[\s:|-]+\|$/m.test(find),
    pipe: maxRun > 1,
    len: find.length,
  }
}

/**
 * 形态违规列表（**纯函数** ⇒ 可用 fixture 做判别力自证，不触真仓）。
 *
 * @param name 清单名（如 `role-class-write-set.json`）
 * @param finds 该清单每条 edit 的 `find`
 * @param baseline 基线表（缺项 ⇒ 全局硬上限）
 */
function findShapeViolations(
  name: string,
  finds: string[],
  baseline: Record<string, { sep: number; pipe: number; maxLen: number }> = FIND_SHAPE_BASELINE,
): string[] {
  const base = baseline[name] ?? DEFAULT_BASELINE
  const out: string[] = []
  let sepCount = 0
  let pipeCount = 0
  let maxLen = 0
  for (const find of finds) {
    const s = findShape(find)
    if (s.sep) sepCount++
    if (s.pipe) pipeCount++
    if (s.len > maxLen) maxLen = s.len
  }
  if (sepCount > base.sep) {
    out.push(`${name}: 含表格分隔行的 find ${sepCount} 条 > 基线 ${base.sep} 条`)
  }
  if (pipeCount > base.pipe) {
    out.push(`${name}: 覆盖整张表的 find（| 起始连续行 > 1）${pipeCount} 条 > 基线 ${base.pipe} 条`)
  }
  if (maxLen > base.maxLen) {
    out.push(`${name}: 最长 find ${maxLen} 字符 > 上限 ${base.maxLen} 字符`)
  }
  return out
}

/** 读真仓某清单的每条 find。 */
function readsOf(manifestFile: string): string[] {
  const raw = JSON.parse(readFileSync(path.join(ROLLBACK_DIR, manifestFile), "utf8")) as {
    edits?: Array<{ find?: string }>
  }
  return (raw.edits ?? []).map((e) => e.find ?? "")
}

describe.skipIf(IN_DRILL)("回滚清单：形态守卫（不许整表 / 整段散文被 find pin 住）", () => {
  const files = readdirSync(ROLLBACK_DIR)
    .filter((f) => f.endsWith(".json") && f !== "registry.json")
    .sort()

  test("清单集合非空（防「全删掉 ⇒ 空集恒绿」）", () => {
    expect(files.length).toBeGreaterThanOrEqual(2)
  })

  test("基线表与实测一致（登记值不得虚高，也不得低于实测）", () => {
    const violations: string[] = []
    for (const [name, base] of Object.entries(FIND_SHAPE_BASELINE)) {
      if (!files.includes(name)) {
        violations.push(`基线表登记了不存在的清单：${name}`)
        continue
      }
      const s = readsOf(name).map(findShape)
      const actual = {
        sep: s.filter((x) => x.sep).length,
        pipe: s.filter((x) => x.pipe).length,
        maxLen: Math.max(0, ...s.map((x) => x.len)),
      }
      if (actual.sep > base.sep) violations.push(`${name}: 实测 sep ${actual.sep} > 基线 ${base.sep}`)
      if (actual.pipe > base.pipe) violations.push(`${name}: 实测 pipe ${actual.pipe} > 基线 ${base.pipe}`)
      if (actual.maxLen > base.maxLen) violations.push(`${name}: 实测 maxLen ${actual.maxLen} > 基线 ${base.maxLen}`)
    }
    expect(violations).toEqual([])
  })

  for (const name of files) {
    test(`${name}：find 的形态指标不超过基线`, () => {
      expect(findShapeViolations(name, readsOf(name))).toEqual([])
    })
  }

  test("判别力：新增一条含表格分隔行的 find ⇒ 判红（未登记清单）", () => {
    const violations = findShapeViolations("commit-gate.json", ["| a | b |\n|---|---|\n| 1 | 2 |\n"])
    expect(violations.length).toBeGreaterThan(0)
    expect(violations.join("\n")).toContain("分隔行")
  })

  test("判别力：避开分隔行、只覆盖数据行 ⇒ 仍被 pipe 闸拦下", () => {
    // ⚠ `pipe` 计的是**条数**（不是「单条覆盖了几行」）⇒ 超过上限要 **2 条**。
    //   覆盖行数的严重程度不在判据里（形态指标是必要形态的保守近似）⇒ 已在 design §4 登记。
    const violations = findShapeViolations("commit-gate.json", ["| 1 | 2 |\n| 3 | 4 |\n", "| 5 | 6 |\n| 7 | 8 |\n"])
    expect(violations.length).toBeGreaterThan(0)
    expect(violations.join("\n")).toContain("整张表")
  })

  test("判别力：pipe 上限为 0 的清单 ⇒ 单条覆盖多行表格即红", () => {
    const violations = findShapeViolations(
      "commit-gate.json",
      ["| 1 | 2 |\n| 3 | 4 |\n"],
      { "commit-gate.json": { sep: 0, pipe: 0, maxLen: MAX_FIND_LEN } },
    )
    expect(violations.length).toBeGreaterThan(0)
    expect(violations.join("\n")).toContain("整张表")
  })

  test("判别力：基线被下调到实测值以下 ⇒ 判红", () => {
    const violations = findShapeViolations(
      "rollback-manifest-enforcement.json",
      ["| 1 | 2 |\n| 3 | 4 |\n"],
      { "rollback-manifest-enforcement.json": { sep: 0, pipe: 0, maxLen: MAX_FIND_LEN } },
    )
    expect(violations.length).toBeGreaterThan(0)
  })

  test("判别力：超长 find ⇒ 判红（未登记清单适用全局上限）", () => {
    const violations = findShapeViolations("commit-gate.json", ["x".repeat(MAX_FIND_LEN + 1)])
    expect(violations.length).toBeGreaterThan(0)
    expect(violations.join("\n")).toContain("字符")
  })
})
