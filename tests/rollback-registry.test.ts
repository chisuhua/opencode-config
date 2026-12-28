/**
 * 机制登记表（`ADR-rollback-manifest-enforcement`）的一致性守卫
 *
 * ## 覆盖
 *
 * ① **真源在位**：`.rddf/rollback/registry.json` 存在 + schema 合法 + 本仓的判据全绿；
 * ② **判别力（负向）**：每条判据都有一个**能被抓到**的反例（否则守卫是恒真的装饰）。
 * ③ **零成本**：只读文件 + 内存比较 —— **不 spawn 进程 / 不跑 drill / 不 clone**。
 *
 * ## 判据来源
 *
 * `docs/adr/ADR-rollback-manifest-enforcement.md` 的 **M1–M9 / V1–V16**；
 * 实现见 `lib/rollback-registry.ts`（纯逻辑层，判据本体在这里）。
 */
import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import { checkRegistry, contentHash, parseRegistry, REGISTRY_PATH } from "../lib/rollback-registry.ts"

const ROOT = path.join(import.meta.dir, "..")

function loadRegistry(): ReturnType<typeof parseRegistry> {
  return parseRegistry(readFileSync(path.join(ROOT, REGISTRY_PATH), "utf8"))
}

describe("机制登记表：真源在位", () => {
  test("registry 存在 + schema 合法（fail-closed：缺失/非法 ⇒ 红，不当空集）", () => {
    expect(() => loadRegistry()).not.toThrow()
  })

  test("本仓的判据全绿（M1–M9 / V1–V16）", () => {
    const { problems } = checkRegistry(ROOT, loadRegistry())
    expect(
      problems.map((p) => `[${p.code}] ${p.mechanism}：${p.detail}`),
      "机制登记表有判据不通过（改清单/改机制后须同步 registry）",
    ).toEqual([])
  })

  test("census 六态齐（active / proving / unmanifested / exempt / declared / retired）", () => {
    const { census } = checkRegistry(ROOT, loadRegistry())
    expect(Object.keys(census).sort()).toEqual([
      "active",
      "declared",
      "exempt",
      "proving",
      "retired",
      "unmanifested",
    ])
    const total = Object.values(census).reduce((a, b) => a + b, 0)
    expect(total).toBe(loadRegistry().entries.length)
  })
})

/**
 * **判别力（负向）**：在**临时 fixture 仓**上构造反例 ⇒ 每条判据都必须被抓到。
 *
 * ⚠ fixture 只放**判据用到的文件**（ADR 集合 / 清单 / 债指针 / 评审真源）⇒ 不触真实仓历史、不 spawn。
 */
function fixture(
  entries: Array<Record<string, unknown>>,
  opts?: {
    adrs?: string[]
    manifests?: Record<string, unknown>
    /** registry 的**顶层**字段（如 `proving_review_epoch` / `verify_allowlist`）。 */
    extra?: Record<string, unknown>
    /** 评审真源（`.rddf/reviews/rollback-proving-review.md`）的内容。 */
    review?: string
    /** 额外文件（如 `evidence` 指向的文件）。 */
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

const okEntry = {
  mechanism: "x",
  adr_primary: "docs/adr/ADR-x.md",
  state: "active",
  manifest_ref: "x", // active ⇒ manifest_ref 必填（组清单：多机制可指向同一份）
}
const okManifest = {
  version: 1,
  mechanism: "x",
  adr: "docs/adr/ADR-x.md",
  delete: ["a.txt"],
}

// ── M10 / V18 的夹具件 ──────────────────────────────────────────────────
/** 最小合法 `bootstrap` 债（当期自举；**不入**评审名单）。 */
const BOOTSTRAP_DEBT = {
  kind: "bootstrap",
  review_epoch: 1,
  close_conditions: ["drill_pass"],
  since: "2026-12-28",
}
/** 评审真源（epoch 1 / 2026-12-28；名单为空 ⇒ 无长期债）。 */
const REVIEW_EP1 = "<!-- proving-review-epoch: 1 -->\n<!-- proving-review-date: 2026-12-28 -->\n"
/** `proving` 条目的最小合法形状（M10：必挂债）。 */
const provingEntry = (over: Record<string, unknown> = {}) => ({
  ...okEntry,
  state: "proving",
  watch: ["docs/adr/ADR-x.md"],
  proving_debt: BOOTSTRAP_DEBT,
  ...over,
})
/** 挂 `bootstrap` 债所需的评审期面（顶层投影 + 评审真源）。 */
const bootstrapScope = { extra: { proving_review_epoch: 1 }, review: REVIEW_EP1 }

describe("机制登记表：判别力（每条判据都有反例）", () => {
  test("基线：合规的 registry ⇒ 零问题（证明反例不是「本来就红」）", () => {
    const { problems } = fixture([okEntry], { manifests: { x: okManifest } })
    // 该 fixture 缺 last_drill / 债指针等 ⇒ 只断言「M1/M2/M3 类问题不出现」
    const codes = problems.map((p) => p.code)
    expect(codes.includes("M1")).toBe(false)
    expect(codes.includes("M8")).toBe(false)
  })

  test("M1：ADR 未被覆盖 ⇒ 红", () => {
    const { problems } = fixture([{ ...okEntry, state: "exempt", exempt_class: "no-mechanism", exempt_evidence: "docs/adr/ADR-x.md" }], {
      adrs: ["docs/adr/ADR-x.md", "docs/adr/ADR-y.md"],
    })
    expect(problems.some((p) => p.code === "M1" && p.detail.includes("未被 registry 覆盖"))).toBe(true)
  })

  test("M8：adr_primary 悬空 ⇒ 红", () => {
    const { problems } = fixture([{ ...okEntry, adr_primary: "docs/adr/ADR-missing.md" }])
    expect(problems.some((p) => p.code === "M8")).toBe(true)
  })

  test("M8：adr_primary 不在决策记录闭集内 ⇒ 红（存在但落在闭集外）", () => {
    // ⚠ 反例必须**存在**（否则命中的是「悬空」分支而非「闭集外」分支 ⇒ 判别力错位）
    const { problems } = fixture([{ ...okEntry, adr_primary: "docs/adr-notes.md" }], {
      adrs: ["docs/adr/ADR-x.md", "docs/adr-notes.md"],
    })
    expect(problems.some((p) => p.code === "M8" && p.detail.includes("决策记录闭集"))).toBe(true)
  })

  test("M2：active 条目缺清单 ⇒ 红；清单未声明本机制的 adr_primary ⇒ 红", () => {
    const missing = fixture([{ ...okEntry, manifest_ref: undefined }])
    expect(missing.problems.some((p) => p.code === "M2")).toBe(true)

    const mismatch = fixture([okEntry], {
      manifests: { x: { ...okManifest, adr: "docs/adr/ADR-other.md" } },
      adrs: ["docs/adr/ADR-x.md", "docs/adr/ADR-other.md"],
    })
    expect(mismatch.problems.some((p) => p.code === "M2" && p.detail.includes("未被清单声明"))).toBe(true)
  })

  test("M3：豁免类不在闭集内 ⇒ 红；证据不存在 ⇒ 红", () => {
    const badClass = fixture([{ ...okEntry, state: "exempt", exempt_class: "later", exempt_evidence: "docs/adr/ADR-x.md" }])
    expect(badClass.problems.some((p) => p.code === "M3" && p.detail.includes("exempt_class 非法"))).toBe(true)

    const badEvidence = fixture([{ ...okEntry, state: "exempt", exempt_class: "no-mechanism", exempt_evidence: "docs/adr/ADR-none.md" }])
    expect(badEvidence.problems.some((p) => p.code === "M3" && p.detail.includes("exempt_evidence 不存在"))).toBe(true)
  })

  test("M7：unmanifested 缺债指针 / 债文件与条目不一一对应 ⇒ 红", () => {
    const noDebt = fixture([{ ...okEntry, state: "unmanifested", watch: ["docs/adr/ADR-x.md"] }])
    expect(noDebt.problems.some((p) => p.code === "M7" && p.detail.includes("pending_backlog"))).toBe(true)

    const orphan = fixture([{ ...okEntry, state: "unmanifested", watch: ["docs/adr/ADR-x.md"], pending_backlog: ".rddf/rollback/pending/x.md" }])
    expect(orphan.problems.some((p) => p.code === "M7")).toBe(true)
  })

  test("M4：declared 的 watch 路径已存在 ⇒ 红（实现已落地却仍 declared）", () => {
    const { problems } = fixture([{ ...okEntry, state: "declared", watch: ["docs/adr/ADR-x.md"] }])
    expect(problems.some((p) => p.code === "M4" && p.detail.includes("已存在"))).toBe(true)
  })

  test("M5：no-op 替换（find == replace）与空壳验证命令 ⇒ 红", () => {
    const noop = fixture([okEntry], {
      manifests: {
        x: { ...okManifest, delete: [], edits: [{ path: "docs/adr/ADR-x.md", find: "x", replace: "x" }] },
      },
    })
    expect(noop.problems.some((p) => p.code === "M5" && p.detail.includes("no-op"))).toBe(true)

    const trivial = fixture([okEntry], {
      manifests: { x: { ...okManifest, verify: { commands: [["true"]] } } },
    })
    expect(trivial.problems.some((p) => p.code === "M5" && p.detail.includes("验证命令"))).toBe(true)
  })

  test("V8：last_drill 缺失 / 内容哈希过期 ⇒ 红", () => {
    const noEvidence = fixture([okEntry], { manifests: { x: okManifest } })
    expect(noEvidence.problems.some((p) => p.code === "V8" && p.detail.includes("last_drill"))).toBe(true)

    const stale = fixture([okEntry], {
      manifests: {
        x: {
          ...okManifest,
          last_drill: { sha: "a".repeat(40), at: "2026-01-01", result: "pass", content_hash: "b".repeat(64) },
        },
      },
    })
    expect(stale.problems.some((p) => p.code === "V8" && p.detail.includes("实质改动过"))).toBe(true)
  })

  test("M5：豁免证据自证（指向 adr_primary）⇒ 红", () => {
    const { problems } = fixture([
      { ...okEntry, state: "exempt", exempt_class: "no-mechanism", exempt_evidence: "docs/adr/ADR-x.md" },
    ])
    expect(problems.some((p) => p.code === "M5" && p.detail.includes("自证"))).toBe(true)
  })

  test("proving（过渡态）：缺清单 / 指针不一致 / watch 不存在 ⇒ 红；证据可缺失但存在即须新鲜", () => {
    const noManifest = fixture([provingEntry()], bootstrapScope)
    expect(noManifest.problems.some((p) => p.code === "M2")).toBe(true)

    const badWatch = fixture([provingEntry({ watch: ["docs/adr/ADR-none.md"] })], {
      ...bootstrapScope,
      manifests: { x: okManifest },
    })
    expect(badWatch.problems.some((p) => p.code === "M7" && p.detail.includes("watch 路径不存在"))).toBe(true)

    // 证据**可缺失**（过渡态的定义）⇒ 不得因此判红
    const noEvidence = fixture([provingEntry()], {
      ...bootstrapScope,
      manifests: { x: okManifest },
    })
    expect(noEvidence.problems.some((p) => p.code === "V8")).toBe(false)

    // 但**一旦存在就必须新鲜**（陈旧证据 ⇒ 红）
    const stale = fixture([provingEntry()], {
      ...bootstrapScope,
      manifests: {
        x: {
          ...okManifest,
          last_drill: { sha: "a".repeat(40), at: "2026-01-01", result: "pass", content_hash: "b".repeat(64) },
        },
      },
    })
    expect(stale.problems.some((p) => p.code === "V8" && p.detail.includes("实质改动过"))).toBe(true)
  })

  test("M1（第二子句）：清单文件存在但无 active/proving 条目指向 ⇒ 红（孤儿清单）", () => {
    const { problems } = fixture([{ ...okEntry, state: "exempt", exempt_class: "no-mechanism", exempt_evidence: "docs/adr/ADR-x.md" }], {
      manifests: { x: okManifest },
    })
    expect(problems.some((p) => p.code === "M1" && p.detail.includes("孤儿清单"))).toBe(true)
  })

  test("V15：组清单归属判定（manifest_ref 缺失 / 悬空 / mechanism≠文件名 / 声明集双向）", () => {
    // ① active 缺 manifest_ref ⇒ 红
    const noRef = fixture([{ ...okEntry, manifest_ref: undefined }], { manifests: { x: okManifest } })
    expect(noRef.problems.some((p) => p.code === "M1" && p.detail.includes("缺 manifest_ref"))).toBe(true)

    // ② manifest_ref 指向不存在的清单 ⇒ 红
    const dangling = fixture([{ ...okEntry, manifest_ref: "nope" }], { manifests: { x: okManifest } })
    expect(dangling.problems.some((p) => p.code === "M1" && p.detail.includes("指向不存在的清单"))).toBe(true)

    // ③ 清单的 mechanism ≠ 文件名 ⇒ 红
    const nameMismatch = fixture([okEntry], {
      manifests: { x: { ...okManifest, mechanism: "other" } },
    })
    expect(nameMismatch.problems.some((p) => p.code === "M1" && p.detail.includes("!= 文件名"))).toBe(true)

    // ④ 清单声明了没人指向的 ADR ⇒ 红
    const unclaimed = fixture([okEntry], {
      manifests: { x: { ...okManifest, adr_related: ["docs/adr/ADR-other.md"] } },
      adrs: ["docs/adr/ADR-x.md", "docs/adr/ADR-other.md"],
    })
    expect(unclaimed.problems.some((p) => p.code === "M2" && p.detail.includes("没有条目指向它"))).toBe(true)

    // ⑤ 条目的 adr_primary 未被清单声明 ⇒ 红
    const undeclared = fixture([okEntry], {
      manifests: { x: { ...okManifest, adr: "docs/adr/ADR-other.md" } },
      adrs: ["docs/adr/ADR-x.md", "docs/adr/ADR-other.md"],
    })
    expect(undeclared.problems.some((p) => p.code === "M2" && p.detail.includes("未被清单声明"))).toBe(true)
  })

  test("组清单：两个机制指向同一份清单 ⇒ 绿（1:N 合法），且各指各的 ADR", () => {
    const group = {
      version: 1,
      mechanism: "g1",
      adr: "docs/adr/ADR-x.md",
      adr_related: ["docs/adr/ADR-y.md"],
      delete: ["a.txt"],
    }
    const { problems } = fixture(
      [
        { ...okEntry, mechanism: "x", manifest_ref: "g1" },
        { ...okEntry, mechanism: "y", adr_primary: "docs/adr/ADR-y.md", manifest_ref: "g1" },
      ],
      { manifests: { g1: group }, adrs: ["docs/adr/ADR-x.md", "docs/adr/ADR-y.md"] },
    )
    const codes = problems.map((p) => p.code)
    expect(codes.includes("M1")).toBe(false)
    expect(codes.includes("M2")).toBe(false)
  })

  test("contentHash 排除 last_drill 字段（回填证据不改变哈希 ⇒ 无自指回归）", () => {
    const base = { version: 1, mechanism: "x", adr: "docs/adr/ADR-x.md", delete: ["a.txt"] }
    const h1 = contentHash(base)
    const h2 = contentHash({ ...base, last_drill: { sha: "c".repeat(40), at: "2026-01-01", result: "pass", content_hash: "d".repeat(64) } })
    expect(h2).toBe(h1)
    // 实质改动 ⇒ 哈希变
    expect(contentHash({ ...base, delete: ["b.txt"] })).not.toBe(h1)
  })

  test("contentHash 规范化（递归排序 key）⇒ 键序无关（重排 key 不算实质改动）", () => {
    const a = { version: 1, mechanism: "x", adr: "docs/adr/ADR-x.md", delete: ["a.txt"] }
    const b = { delete: ["a.txt"], adr: "docs/adr/ADR-x.md", mechanism: "x", version: 1 }
    expect(contentHash(b)).toBe(contentHash(a))
    // ⚠ 数组**保持原序**（`edits[]` 的顺序是语义的一部分）⇒ 数组重排 ⇒ 哈希变
    const arr = { version: 1, mechanism: "x", edits: [{ path: "p", find: "a", replace: "b" }, { path: "q", find: "c", replace: "d" }] }
    const arrRev = { version: 1, mechanism: "x", edits: [{ path: "q", find: "c", replace: "d" }, { path: "p", find: "a", replace: "b" }] }
    expect(contentHash(arrRev)).not.toBe(contentHash(arr))
  })

  test("M7：pending_backlog 只属 unmanifested（其它状态挂着它 ⇒ 红）", () => {
    const { problems } = fixture([{ ...okEntry, pending_backlog: ".rddf/rollback/pending/x.md" }], {
      manifests: { x: okManifest },
    })
    expect(problems.some((p) => p.code === "M7" && p.detail.includes("只属 unmanifested"))).toBe(true)
  })
})

describe("V12（2026-12-27 第 9 轮收窄：verify.commands 闭集白名单）", () => {
  /** 同 fixture，但允许给 registry 带可选顶层字段（verify_allowlist）。 */
  function mk(regExtra: Record<string, unknown>, manifests: Record<string, unknown>, files?: Record<string, string>) {
    const dir = mkdtempSync(path.join(tmpdir(), "rb-registry-v12-"))
    try {
      mkdirSync(path.join(dir, "docs", "adr"), { recursive: true })
      writeFileSync(path.join(dir, "docs", "adr", "ADR-x.md"), "# x\n")
      mkdirSync(path.join(dir, ".rddf", "rollback"), { recursive: true })
      for (const [name, m] of Object.entries(manifests)) {
        writeFileSync(path.join(dir, ".rddf", "rollback", `${name}.json`), JSON.stringify(m, null, 2))
      }
      for (const [rel, content] of Object.entries(files ?? {})) {
        const abs = path.join(dir, rel)
        mkdirSync(path.dirname(abs), { recursive: true })
        writeFileSync(abs, content)
      }
      const reg = parseRegistry(
        JSON.stringify({
          version: 1,
          ...regExtra,
          entries: [{ mechanism: "x", adr_primary: "docs/adr/ADR-x.md", state: "active", manifest_ref: "x" }],
        }),
      )
      return checkRegistry(dir, reg).problems
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  const MAN = { version: 1, mechanism: "x", adr: "docs/adr/ADR-x.md", delete: ["a.txt"] }
  const NARROW = { commands: [["bun", "test", "tests/rollback-registry.test.ts"]] }
  const DEFAULT = { commands: [["bun", "test", "tests/"]] }

  test("verify.commands 收窄到非 DEFAULT_VERIFY 且不在白名单 ⇒ V12 红", () => {
    const red = mk({}, { x: { ...MAN, verify: NARROW } })
    expect(red.some((p) => p.code === "V12" && p.detail.includes("DEFAULT_VERIFY"))).toBe(true)
  })

  test("入 verify_allowlist 但**缺 DEFAULT_VERIFY** ⇒ 仍 V12 红（收窄后 `DEFAULT_VERIFY` 必含）", () => {
    const red = mk({ verify_allowlist: NARROW.commands }, { x: { ...MAN, verify: NARROW } })
    expect(red.some((p) => p.code === "V12" && p.detail.includes("DEFAULT_VERIFY"))).toBe(true)
  })

  test("DEFAULT_VERIFY + 白名单命令**并存** ⇒ V12 消（allowlist 是补充闭集，不替代）", () => {
    const green = mk(
      { verify_allowlist: NARROW.commands },
      { x: { ...MAN, verify: { commands: [...DEFAULT.commands, ...NARROW.commands] } } },
    )
    expect(green.some((p) => p.code === "V12")).toBe(false)
  })

  test("verify.commands == DEFAULT_VERIFY ⇒ 无 V12", () => {
    const probs = mk({}, { x: { ...MAN, verify: { commands: [["bun", "test", "tests/"]] } } })
    expect(probs.some((p) => p.code === "V12")).toBe(false)
  })

  test("verify 缺失 / 空 ⇒ V12 红（与 M5 / V4「须显式声明非空 verify.commands」同口径）", () => {
    const missing = mk({}, { x: MAN })
    expect(missing.some((p) => p.code === "V12")).toBe(true)
    expect(missing.some((p) => p.code === "M5")).toBe(true) // M5 亦红（既有判据，口径一致）
  })

  test("verify_allowlist 形状非法 ⇒ parseRegistry 抛 schema_invalid（fail-closed）", () => {
    expect(() => parseRegistry(JSON.stringify({ version: 1, entries: [], verify_allowlist: "nope" }))).toThrow()
    expect(() => parseRegistry(JSON.stringify({ version: 1, entries: [], verify_allowlist: [[""]] }))).toThrow()
    expect(() => parseRegistry(JSON.stringify({ version: 1, entries: [], verify_allowlist: [[]] }))).toThrow()
  })

  test("allowlist 的 argv 形态非法（内联执行 / 目录当脚本 / argv[0] 越界）⇒ V12 红", () => {
    const badArgvs: string[][][] = [
      [["bash", "-c", "true", "tests/"]],
      [["bun", "-e", "x"]],
      [["sh", "-c", "true"]],
      [["bash", "tests/"]], // 目录不算普通文件
      [["python3", "-c", "true"]],
      [["curl", "https://example.com"]],
      // 粘连 / 带值 / stdin 形态（与「独立 token」同义 ⇒ 同样禁）
      [["bash", "-ctrue", "scripts/ok.sh"]],
      [["node", "--eval=process.exit(0)", "scripts/ok.mjs"]],
      [["python3", "-", "scripts/ok.py"]],
    ]
    for (const argv of badArgvs) {
      const probs = mk({ verify_allowlist: argv }, { x: { ...MAN, verify: DEFAULT } })
      expect(
        probs.some((p) => p.code === "V12" && p.mechanism.startsWith("registry.verify_allowlist")),
        `allowlist ${JSON.stringify(argv)} 应当判红`,
      ).toBe(true)
    }
  })

  test("allowlist 的 argv 形态合法（存在的脚本普通文件 / bun test）⇒ V12 消", () => {
    const probs = mk(
      { verify_allowlist: [["bun", "test", "tests/"], ["bash", "scripts/check-upstream-anchors.sh"]] },
      { x: { ...MAN, verify: DEFAULT } },
      { "scripts/check-upstream-anchors.sh": "#!/bin/bash\n" },
    )
    expect(probs.some((p) => p.code === "V12")).toBe(false)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// M10 / V18（`proving` 债务结构化 + 评审周期）—— ADR D5b
// ═══════════════════════════════════════════════════════════════════════════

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

describe("M10 / V18（proving 债务结构化）", () => {
  const REVIEW = "<!-- proving-review-epoch: 1 -->\n<!-- proving-review-date: 2026-12-28 -->\n- x upstream_consumer\n"

  /** 长期债（`upstream_consumer`）的最小合法形状。 */
  const debt = (over: Record<string, unknown> = {}) => ({
    kind: "upstream_consumer",
    review_epoch: 1,
    close_conditions: ["upstream_retired", "adr_decision"],
    retirement_requires: ["up"],
    evidence: ".rddf/reviews/ev.md",
    ...over,
  })
  /** 长期债条目（机制 `x` 依赖上游 `up`）。 */
  const debtEntry = (over: Record<string, unknown> = {}) => ({
    mechanism: "x",
    adr_primary: "docs/adr/ADR-x.md",
    state: "proving",
    watch: ["docs/adr/ADR-x.md"],
    manifest_ref: "x",
    proving_debt: debt(),
    ...over,
  })
  /** 挂长期债所需的评审期面（顶层投影 + 评审真源 + 上游条目 + 证据文件）。 */
  const debtScope = (review = REVIEW) => ({
    extra: { proving_review_epoch: 1 },
    review,
    manifests: { x: okManifest },
    files: { ".rddf/reviews/ev.md": "# ev\n", ".rddf/rollback/registry.json": "{}\n" },
  })
  /** 上游机制条目（`up`）。 */
  const upEntry = { mechanism: "up", adr_primary: "docs/adr/ADR-up.md", state: "active", watch: ["docs/adr/ADR-up.md"] }

  const m10 = (problems: Array<{ code: string; detail: string }>) =>
    problems.filter((p) => p.code === "M10").map((p) => p.detail)

  test("正例：长期债（upstream_consumer）+ 合法上下游 + 合法 evidence ⇒ 无 M10", () => {
    const { problems } = fixture([debtEntry(), upEntry], debtScope())
    expect(m10(problems)).toEqual([])
  })

  test("proving 缺 proving_debt ⇒ 红", () => {
    const { problems } = fixture(
      [{ ...debtEntry(), proving_debt: undefined }],
      debtScope(),
    )
    expect(m10(problems).some((d) => d.includes("缺 proving_debt"))).toBe(true)
  })

  test("非 proving 态残留 proving_debt ⇒ 红", () => {
    const { problems } = fixture([{ ...debtEntry(), state: "active" }], debtScope())
    expect(m10(problems).some((d) => d.includes("非 proving 态残留"))).toBe(true)
  })

  test("kind 非法 / review_epoch 非整数 ⇒ 红", () => {
    const badKind = fixture([debtEntry({ proving_debt: debt({ kind: "nope" }) })], debtScope())
    expect(m10(badKind.problems).some((d) => d.includes("kind 非法"))).toBe(true)
    const badEpoch = fixture([debtEntry({ proving_debt: debt({ review_epoch: 0 }) })], debtScope())
    expect(m10(badEpoch.problems).some((d) => d.includes("review_epoch"))).toBe(true)
  })

  test("proving_debt 含未知字段 ⇒ 红（键集闭集）", () => {
    const { problems } = fixture([debtEntry({ proving_debt: debt({ extra: 1 }) })], debtScope())
    expect(m10(problems).some((d) => d.includes("未知字段"))).toBe(true)
  })

  test("retirement_requires 缺失 / 空 / 重复 / 自指 / 指向不存在 ⇒ 红", () => {
    const missing = fixture([debtEntry({ proving_debt: debt({ retirement_requires: undefined }) })], debtScope())
    expect(m10(missing.problems).some((d) => d.includes("retirement_requires 必须非空"))).toBe(true)
    const dup = fixture([debtEntry({ proving_debt: debt({ retirement_requires: ["up", "up"] }) })], debtScope())
    expect(m10(dup.problems).some((d) => d.includes("重复"))).toBe(true)
    const self = fixture([debtEntry({ proving_debt: debt({ retirement_requires: ["x"] }) })], debtScope())
    expect(m10(self.problems).some((d) => d.includes("自指"))).toBe(true)
    const ghost = fixture([debtEntry({ proving_debt: debt({ retirement_requires: ["nope"] }) })], debtScope())
    expect(m10(ghost.problems).some((d) => d.includes("不存在的机制"))).toBe(true)
  })

  test("retirement_requires 三节点成环 ⇒ 红（必须是 DAG）", () => {
    const cycle = ["a", "b", "c"]
    const entries = cycle.map((m, i) => ({
      mechanism: m,
      adr_primary: `docs/adr/ADR-${m}.md`,
      state: "proving",
      watch: [`docs/adr/ADR-${m}.md`],
      manifest_ref: m,
      proving_debt: debt({ retirement_requires: [cycle[(i + 1) % cycle.length]!] }),
    }))
    const { problems } = fixture(entries, {
      extra: { proving_review_epoch: 1 },
      review: "<!-- proving-review-epoch: 1 -->\n<!-- proving-review-date: 2026-12-28 -->\n" +
        cycle.map((m) => `- ${m} upstream_consumer`).join("\n") + "\n",
      manifests: { a: okManifest, b: okManifest, c: okManifest },
      files: { ".rddf/reviews/ev.md": "# ev\n" },
    })
    expect(m10(problems).some((d) => d.includes("成环"))).toBe(true)
  })

  test("close_conditions 越界 / 重复 / 缺 upstream_retired ⇒ 红", () => {
    const bad = fixture([debtEntry({ proving_debt: debt({ close_conditions: ["nope"] }) })], debtScope())
    expect(m10(bad.problems).some((d) => d.includes("越界"))).toBe(true)
    const dup = fixture([debtEntry({ proving_debt: debt({ close_conditions: ["adr_decision", "adr_decision"] }) })], debtScope())
    expect(m10(dup.problems).some((d) => d.includes("重复"))).toBe(true)
    const miss = fixture([debtEntry({ proving_debt: debt({ close_conditions: ["adr_decision"] }) })], debtScope())
    expect(m10(miss.problems).some((d) => d.includes("upstream_retired"))).toBe(true)
  })

  test("close_conditions **跨 kind 子集渗透**（upstream_consumer 带 drill_pass）⇒ 红", () => {
    // ⚠ 越界判定必须**按 kind 取子集** —— 拿全集（{upstream_retired, adr_decision, drill_pass}）
    //   判 ⇒ `["upstream_retired","drill_pass"]` 会零报错通过（假绿）。
    const { problems } = fixture(
      [debtEntry({ proving_debt: debt({ close_conditions: ["upstream_retired", "drill_pass"] }) })],
      debtScope(),
    )
    expect(m10(problems).some((d) => d.includes("越界"))).toBe(true)
    expect(m10(problems).some((d) => d.includes("kind=upstream_consumer"))).toBe(true)
  })

  test("interlocked：带 retirement_requires 或 close_conditions != [adr_decision] ⇒ 红", () => {
    const withRR = fixture(
      [debtEntry({ proving_debt: debt({ kind: "interlocked", retirement_requires: ["up"], close_conditions: ["adr_decision"] }) })],
      { ...debtScope("<!-- proving-review-epoch: 1 -->\n<!-- proving-review-date: 2026-12-28 -->\n- x interlocked\n") },
    )
    expect(m10(withRR.problems).some((d) => d.includes("interlocked 不得带 retirement_requires"))).toBe(true)
    const badCC = fixture(
      [debtEntry({ proving_debt: debt({ kind: "interlocked", close_conditions: ["upstream_retired"] }) })],
      { ...debtScope("<!-- proving-review-epoch: 1 -->\n<!-- proving-review-date: 2026-12-28 -->\n- x interlocked\n") },
    )
    expect(m10(badCC.problems).some((d) => d.includes('interlocked 的 close_conditions 必须恰为 ["adr_decision"]'))).toBe(true)
  })

  test("bootstrap：缺 since / 带 retirement_requires / close_conditions != [drill_pass] ⇒ 红", () => {
    const bootScope = {
      extra: { proving_review_epoch: 1 },
      review: "<!-- proving-review-epoch: 1 -->\n<!-- proving-review-date: 2026-12-28 -->\n",
      manifests: { x: okManifest },
    }
    const noSince = fixture(
      [provingEntry({ proving_debt: { kind: "bootstrap", review_epoch: 1, close_conditions: ["drill_pass"] } })],
      bootScope,
    )
    expect(m10(noSince.problems).some((d) => d.includes("bootstrap 缺 since"))).toBe(true)
    const withRR = fixture(
      [provingEntry({ proving_debt: { ...BOOTSTRAP_DEBT, retirement_requires: ["up"] } })],
      bootScope,
    )
    expect(m10(withRR.problems).some((d) => d.includes("bootstrap 不得带 retirement_requires"))).toBe(true)
    const badCC = fixture(
      [provingEntry({ proving_debt: { ...BOOTSTRAP_DEBT, close_conditions: ["adr_decision"] } })],
      bootScope,
    )
    expect(m10(badCC.problems).some((d) => d.includes('bootstrap 的 close_conditions 必须恰为 ["drill_pass"]'))).toBe(true)
  })

  test("非 bootstrap 带 since ⇒ 红", () => {
    const { problems } = fixture([debtEntry({ proving_debt: debt({ since: "2026-12-28" }) })], debtScope())
    expect(m10(problems).some((d) => d.includes("不得带 since"))).toBe(true)
  })

  test("evidence：./x / 绝对路径 / 目录 / adr_primary / registry.json / 不存在 ⇒ 红", () => {
    const rel = fixture([debtEntry({ proving_debt: debt({ evidence: "./.rddf/reviews/ev.md" }) })], debtScope())
    expect(m10(rel.problems).some((d) => d.includes("归一化相对路径"))).toBe(true)
    const abs = fixture([debtEntry({ proving_debt: debt({ evidence: "/etc/hosts" }) })], debtScope())
    expect(m10(abs.problems).some((d) => d.includes("绝对路径"))).toBe(true)
    const dir = fixture([debtEntry({ proving_debt: debt({ evidence: ".rddf/reviews" }) })], debtScope())
    expect(m10(dir.problems).some((d) => d.includes("普通文件"))).toBe(true)
    const selfEv = fixture([debtEntry({ proving_debt: debt({ evidence: "docs/adr/ADR-x.md" }) })], debtScope())
    expect(m10(selfEv.problems).some((d) => d.includes("自证"))).toBe(true)
    const regEv = fixture([debtEntry({ proving_debt: debt({ evidence: ".rddf/rollback/registry.json" }) })], debtScope())
    expect(m10(regEv.problems).some((d) => d.includes("自证"))).toBe(true)
    const ghost = fixture([debtEntry({ proving_debt: debt({ evidence: ".rddf/reviews/none.md" }) })], debtScope())
    expect(m10(ghost.problems).some((d) => d.includes("普通文件"))).toBe(true)
  })
})

describe("M10 / V18（评审周期与名单）", () => {
  const review = (epoch: string, date: string, lines: string[] = []) =>
    `<!-- proving-review-epoch: ${epoch} -->\n<!-- proving-review-date: ${date} -->\n${lines.join("\n")}\n`

  const longTerm = (mechanism: string, kind = "upstream_consumer") => ({
    mechanism,
    adr_primary: `docs/adr/ADR-${mechanism}.md`,
    state: "proving",
    watch: [`docs/adr/ADR-${mechanism}.md`],
    manifest_ref: mechanism,
    proving_debt: {
      kind,
      review_epoch: 1,
      close_conditions: kind === "interlocked" ? ["adr_decision"] : ["upstream_retired", "adr_decision"],
      retirement_requires: kind === "interlocked" ? undefined : ["up"],
      evidence: ".rddf/reviews/ev.md",
    },
  })

  /** 长期债条目 + 上游条目（`up`）—— `retirement_requires` 指向的机制必须在 registry 里存在。 */
  const withUp = (es: Array<Record<string, unknown>>) => [
    ...es,
    { mechanism: "up", adr_primary: "docs/adr/ADR-up.md", state: "active", watch: ["docs/adr/ADR-up.md"] },
  ]

  const scope = (reviewText: string, extra: Record<string, unknown> = { proving_review_epoch: 1 }) => ({
    extra,
    review: reviewText,
    manifests: { x: okManifest, up: okManifest },
    files: { ".rddf/reviews/ev.md": "# ev\n" },
  })

  const m10 = (problems: Array<{ code: string; detail: string }>) =>
    problems.filter((p) => p.code === "M10").map((p) => p.detail)

  test("三方精确相等（债 / 顶层 / 评审文件）⇒ 绿", () => {
    const { problems } = fixture(
      withUp([longTerm("x")]),
      scope(review("1", "2026-12-28", ["- x upstream_consumer"])),
    )
    expect(m10(problems)).toEqual([])
  })

  test("epoch 三方不等（评审文件 2 / 顶层与债 1）⇒ 红", () => {
    const { problems } = fixture(
      withUp([longTerm("x")]),
      scope(review("2", "2026-12-28", ["- x upstream_consumer"])),
    )
    expect(m10(problems).some((d) => d.includes("≠ 当期评审 epoch") || d.includes("≠ 评审真源 epoch"))).toBe(true)
  })

  test("顶层 epoch 缺省但存在债 ⇒ 红（投影必填）", () => {
    const { problems } = fixture(
      withUp([longTerm("x")]),
      scope(review("1", "2026-12-28", ["- x upstream_consumer"]), {}),
    )
    expect(m10(problems).some((d) => d.includes("顶层 proving_review_epoch"))).toBe(true)
  })

  test("评审真源缺失但存在债 ⇒ 红", () => {
    const { problems } = fixture(withUp([longTerm("x")]), {
      extra: { proving_review_epoch: 1 },
      manifests: { x: okManifest, up: okManifest },
      files: { ".rddf/reviews/ev.md": "# ev\n" },
    })
    expect(m10(problems).some((d) => d.includes("评审真源必须存在"))).toBe(true)
  })

  test("名单缺一条 / 多一条 / kind 不一致 ⇒ 红", () => {
    const missing = fixture(withUp([longTerm("x"), longTerm("y")]), scope(review("1", "2026-12-28", ["- x upstream_consumer"])))
    expect(m10(missing.problems).some((d) => d.includes("不在当期评审名单"))).toBe(true)
    const extra = fixture(withUp([longTerm("x")]), scope(review("1", "2026-12-28", ["- x upstream_consumer", "- z upstream_consumer"])))
    expect(m10(extra.problems).some((d) => d.includes("没有对应的长期债"))).toBe(true)
    const kind = fixture(withUp([longTerm("x")]), scope(review("1", "2026-12-28", ["- x interlocked"])))
    expect(m10(kind.problems).some((d) => d.includes("kind"))).toBe(true)
  })

  test("epoch 注释重复 / date 缺失 / 非法日历日期 / 非十进制 epoch ⇒ 红", () => {
    const dup = fixture(
      withUp([longTerm("x")]),
      scope(
        "<!-- proving-review-epoch: 1 -->\n<!-- proving-review-epoch: 1 -->\n<!-- proving-review-date: 2026-12-28 -->\n- x upstream_consumer\n",
      ),
    )
    expect(m10(dup.problems).some((d) => d.includes("proving-review-epoch"))).toBe(true)
    const noDate = fixture(
      withUp([longTerm("x")]),
      scope("<!-- proving-review-epoch: 1 -->\n- x upstream_consumer\n"),
    )
    expect(m10(noDate.problems).some((d) => d.includes("proving-review-date"))).toBe(true)
    const badDate = fixture(
      withUp([longTerm("x")]),
      scope(review("1", "2026-13-01", ["- x upstream_consumer"])),
    )
    expect(m10(badDate.problems).some((d) => d.includes("proving-review-date"))).toBe(true)
    // ⚠ 非十进制（`0x1` / `1e0` / `+1`）不是合法 epoch
    //   （`Number()` 会把它们解析成 1 ⇒ 必须用**字面**校验，不能只靠 `Number.isInteger`）
    for (const epoch of ["0x1", "1e0", "+1"]) {
      const nonDec = fixture(
        withUp([longTerm("x")]),
        scope(review(epoch, "2026-12-28", ["- x upstream_consumer"])),
      )
      expect(m10(nonDec.problems).some((d) => d.includes("proving-review-epoch"))).toBe(true)
    }
  })

  test("名单里出现 bootstrap / 机制重复 / 行格式非法 ⇒ 红", () => {
    const boot = fixture(withUp([longTerm("x")]), scope(review("1", "2026-12-28", ["- x bootstrap"])))
    expect(m10(boot.problems).some((d) => d.includes("kind 非法"))).toBe(true)
    const dup = fixture(withUp([longTerm("x")]), scope(review("1", "2026-12-28", ["- x upstream_consumer", "- x upstream_consumer"])))
    expect(m10(dup.problems).some((d) => d.includes("重复"))).toBe(true)
    const badLine = fixture(withUp([longTerm("x")]), scope(review("1", "2026-12-28", ["x upstream_consumer extra"])))
    expect(m10(badLine.problems).some((d) => d.includes("名单行格式非法"))).toBe(true)
  })

  test("空行 / 标题行 / HTML 注释行被容忍 ⇒ 绿", () => {
    const { problems } = fixture(
      withUp([longTerm("x")]),
      scope(
        "# 回滚评审记录\n\n<!-- proving-review-epoch: 1 -->\n<!-- proving-review-date: 2026-12-28 -->\n\n- x upstream_consumer\n\n",
      ),
    )
    expect(m10(problems)).toEqual([])
  })

  test("bootstrap 的 since 早于评审日期 ⇒ 红；同日 ⇒ 绿", () => {
    const boot = (since: string) => ({
      mechanism: "x",
      adr_primary: "docs/adr/ADR-x.md",
      state: "proving",
      watch: ["docs/adr/ADR-x.md"],
      manifest_ref: "x",
      proving_debt: { kind: "bootstrap", review_epoch: 1, close_conditions: ["drill_pass"], since },
    })
    const early = fixture([boot("2026-12-27")], {
      extra: { proving_review_epoch: 1 },
      review: review("1", "2026-12-28"),
      manifests: { x: okManifest },
    })
    expect(m10(early.problems).some((d) => d.includes("早于当期评审日期"))).toBe(true)
    const same = fixture([boot("2026-12-28")], {
      extra: { proving_review_epoch: 1 },
      review: review("1", "2026-12-28"),
      manifests: { x: okManifest },
    })
    expect(m10(same.problems)).toEqual([])
  })

  test("bootstrap 出现在名单 ⇒ 红", () => {
    const boot = {
      mechanism: "x",
      adr_primary: "docs/adr/ADR-x.md",
      state: "proving",
      watch: ["docs/adr/ADR-x.md"],
      manifest_ref: "x",
      proving_debt: { kind: "bootstrap", review_epoch: 1, close_conditions: ["drill_pass"], since: "2026-12-28" },
    }
    const { problems } = fixture([boot], {
      extra: { proving_review_epoch: 1 },
      review: review("1", "2026-12-28", ["- x upstream_consumer"]),
      manifests: { x: okManifest },
    })
    expect(m10(problems).some((d) => d.includes("bootstrap 不得进当期评审名单"))).toBe(true)
  })

  test("零债 ⇒ 评审文件与顶层 epoch 均可缺省 ⇒ 绿", () => {
    const { problems } = fixture([okEntry], { manifests: { x: okManifest } })
    expect(m10(problems)).toEqual([])
  })
})
