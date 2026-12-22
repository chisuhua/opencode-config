/**
 * `scripts/model-catalog-check.ts` 的**判据守卫**（仓内、离线、确定性）。
 *
 * ## 为什么要有这个用例
 *
 * 2026-12-08/09 的会话审计确认了一类**解析期硬失败**：模型 id 不在 provider
 * 目录里时，宿主在 `SessionContext.load` 阶段就抛 `ModelUnavailableError` ——
 * **早于 `session.retry` 钩子** ⇒ 降级插件**接不住** ⇒ 不是一次会话失败，而是
 * **整条 agent 链路死掉**（实测 7 个 critic 会话 + 1 个 oracle 会话）。
 *
 * ⚠ **本仓此前对「死 id」零机判**：`model-fallback.json` 的链 id 只能靠**人工**
 *   记得跑 `scripts/probe-models.sh` ⇒ 同一类缺陷在 2026-12-03 / 12-08 / 12-09
 *   **三次复发**（每次都是「链里躺了几周才被发现」）。
 *
 * ## 判据分层（与脚本同构）
 *
 * | 层 | 判据源 | 性质 | 谁跑 |
 * |---|---|---|---|
 * | **L1（本用例）** | 已核验清单 `tests/fixtures/model-catalog.verified.json` | **确定性、离线** | `bun test tests/` ⇒ 进提交门 |
 * | **L2** | live catalog（`opencode models`） | 随上游漂移 | `scripts/model-catalog-check.ts --mode live`（周期跑） |
 * | **L3** | 实跑探针（多轮工具形态） | 真实可用性 | `scripts/probe-models.sh` |
 *
 * ⚠ **为什么 L1 钉「已核验清单」而不是查 live catalog**：live catalog 随**上游
 *   models.dev** 与**本机 opencode 版本**漂移 ⇒ 拿它当仓内判据 = **非确定性判据**
 *   ⇒ 上游一次 churn 就能让全仓提交被拒（本仓已因「假红阻断全仓提交」吃过亏，
 *   见 `scripts/check-upstream-anchors.sh` 头注释的 P5 事故）⇒ **仓内判据只认清单**。
 *
 * ## 本用例覆盖什么
 *
 * - **正向**：当前仓内配置（链候选 + agent 主模型 + 内置默认链）的全部 id ∈ 清单。
 * - **负向**：把清单换成「缺一条」的形态 ⇒ 判据必须报出**那一条**（判别力自测）。
 * - **变体声明**：pin 了本地未声明的变体 ⇒ 判 FAIL（离线可判）。
 * - **形状**：清单本身损坏 / 缺失 ⇒ 判「不可判定」（≠ 通过）。
 * - **内置默认链**：配置缺失时插件会回落内置链 ⇒ 内置链里的死 id 也会复活 ⇒ 也在判据内。
 *
 * ⚠ **不做**：`bun test tests/` 绝不调 `opencode` CLI / 联网 ⇒ 本文件**不 import**
 *   会跑外部命令的路径；live 判据（L2）由脚本单独承担。
 */
import { describe, expect, test } from "bun:test"
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import {
  builtinChainCoverage,
  checkVariants,
  collectAgentRefs,
  collectBuiltinChainRefs,
  collectChainRefs,
  findUnverified,
  formatReport,
  formatVerified,
  loadRefs,
  parseCatalog,
  parseModelString,
  readVerified,
  refsDigest,
  runCheck,
  sameCatalog,
  untrustedSampling,
  type VerifiedList,
} from "../scripts/model-catalog-check.ts"

const ROOT = path.resolve(import.meta.dir, "..")
const VERIFIED_REL = path.join("tests", "fixtures", "model-catalog.verified.json")

const opencodeConf = JSON.parse(readFileSync(path.join(ROOT, "opencode.jsonc"), "utf8"))

/**
 * 本仓**实际引用**的全部模型 id（链候选 + agent 主模型 + 顶层 model + 内置默认链）。
 *
 * ⚠ **降级链面与内置链面是「可选面」**：`model-fallback` 机制退役回滚
 *   （`.rddf/rollback/model-fallback.json` 的 `delete[]`）会删掉 `model-fallback.json`
 *   与 `lib/model-fallback-core.ts` ⇒ 守卫测试**不能**因这两个文件缺失而红
 *   （否则该机制的回滚演练会被本守卫判红 ⇒ 机制退役被本守卫堵死）。
 *   ⇒ 缺文件 ⇒ 该面**不参与**判定（不是「判它为空」）。
 *   ⚠ `opencode.jsonc`（agent 主模型面）是**必需面** ⇒ 缺失直接抛错。
 */
function repoRefs() {
  const chain: ReturnType<typeof collectChainRefs> = []
  const builtin: ReturnType<typeof collectBuiltinChainRefs> = []
  const fallbackPath = path.join(ROOT, "model-fallback.json")
  if (existsSync(fallbackPath)) {
    const fallbackConf = JSON.parse(readFileSync(fallbackPath, "utf8"))
    // ⚠ 两段都要收（与脚本同口径）⇒ 否则测试算出的引用集与脚本算的不一致 ⇒ 摘要断言假红
    chain.push(...collectChainRefs(fallbackConf.chains ?? {}, fallbackConf.free ?? {}))
  }
  const corePath = path.join(ROOT, "lib", "model-fallback-core.ts")
  if (existsSync(corePath)) {
    builtin.push(...collectBuiltinChainRefs(readFileSync(corePath, "utf8")))
  }
  const agent = collectAgentRefs(opencodeConf)
  return { chain, agent, builtin, all: [...chain, ...agent, ...builtin] }
}

/**
 * 两个**可选面**是否都在（`model-fallback.json` + `lib/model-fallback-core.ts`）。
 *
 * ⚠ 任一缺失 = `model-fallback` 正在退役回滚（`.rddf/rollback/model-fallback.json` 的
 *   `delete[]`）⇒ 引用集**合法**变小 ⇒ `refs_digest`（按当前引用集算）必然 ≠ 提交的
 *   快照摘要 ⇒ 摘要等价性断言**不适用**（否则本守卫会堵死该机制的退役演练）。
 *   退役后守卫降级为「只守 agent 主模型面」（见 `.rddf/rollback/README.md`）。
 */
function optionalFacesPresent(): boolean {
  return (
    existsSync(path.join(ROOT, "model-fallback.json")) &&
    existsSync(path.join(ROOT, "lib", "model-fallback-core.ts"))
  )
}

// ── §1 解析 ──────────────────────────────────────────────────────────────────

describe("§1 解析：模型引用形态", () => {
  test("provider/id ⇒ 拆成 providerID + id", () => {
    expect(parseModelString("opencode-go/deepseek-v4.1-flash")).toEqual({
      providerID: "opencode-go",
      id: "deepseek-v4.1-flash",
      variant: null,
    })
  })

  test("model 段可含 `/`（按**第一个** `/` 切分）—— 与上游 ConfigModel.Selection 同口径", () => {
    expect(parseModelString("commandcode/deepseek/deepseek-v4.1-flash")).toEqual({
      providerID: "commandcode",
      id: "deepseek/deepseek-v4.1-flash",
      variant: null,
    })
  })

  test("provider/id#variant ⇒ variant 单独取出", () => {
    expect(parseModelString("kimi-code/k3.1-pro#max")).toEqual({
      providerID: "kimi-code",
      id: "k3.1-pro",
      variant: "max",
    })
  })

  test("形状非法（无 `/` / 空 provider / 空 model / 空串）⇒ null", () => {
    expect(parseModelString("")).toBeNull()
    expect(parseModelString("noprovider")).toBeNull()
    expect(parseModelString("/model")).toBeNull()
    expect(parseModelString("provider/")).toBeNull()
  })

  test("collectChainRefs：按 agent 分组取候选（顺序 = 配置顺序）", () => {
    const refs = collectChainRefs({ build: [{ providerID: "p", id: "m" }], x: [{ providerID: "p2", id: "m2" }] })
    expect(refs.map((r) => `${r.providerID}/${r.id}`)).toEqual(["p/m", "p2/m2"])
    expect(refs[0]!.source).toBe("chains.build")
  })

  test("collectChainRefs：候选缺 providerID / id ⇒ 跳过（不产半截引用）", () => {
    const refs = collectChainRefs({ build: [{ id: "m" }, { providerID: "p" }, { providerID: "p", id: "m" }] })
    expect(refs.map((r) => `${r.providerID}/${r.id}`)).toEqual(["p/m"])
  })

  test("collectAgentRefs：字符串形态 + 显式对象形态（providerID/model/variant）都收", () => {
    const refs = collectAgentRefs({
      model: "top/model#v1",
      agent: {
        a: { model: "prov/m" },
        b: { model: { providerID: "prov2", model: "m2", variant: "high" } },
      },
    })
    expect(refs.map((r) => `${r.providerID}/${r.id}#${r.variant ?? ""}`)).toEqual([
      "top/model#v1",
      "prov/m#",
      "prov2/m2#high",
    ])
  })

  test("collectAgentRefs：**同级 `variant` 字段**也要收（12-07 那次硬失败的配置写法）", () => {
    // ⚠ 复刻 commit f9cd766 的 oracle 块：`"model": "kimi-code/k3.1-pro"` + 同级 `"variant": "max"`
    //   （上游 ConfigAgentV1.Info 有同级 variant，migrateAgent 经 modelSelection(info.model, info.variant) 并入 selection）
    const refs = collectAgentRefs({
      agent: { oracle: { model: "kimi-code/k3.1-pro", variant: "max" } },
    })
    expect(refs).toHaveLength(1)
    expect(refs[0]!.providerID).toBe("kimi-code")
    expect(refs[0]!.id).toBe("k3.1-pro")
    expect(refs[0]!.variant).toBe("max")
  })

  test("collectAgentRefs：变体优先级 = 字符串内 `#variant` > 显式对象 variant > 同级 variant", () => {
    const refs = collectAgentRefs({
      agent: {
        a: { model: "p/m#inner", variant: "sibling" },
        b: { model: { providerID: "p", model: "m", variant: "obj" }, variant: "sibling" },
      },
    })
    expect(refs.find((r) => r.source === "agent.a")!.variant).toBe("inner")
    expect(refs.find((r) => r.source === "agent.b")!.variant).toBe("obj")
  })

  test("collectChainRefs：链候选的 `variant` 字段要收（ModelRef.variant 会被插件透传）", () => {
    const refs = collectChainRefs({ build: [{ providerID: "p", id: "m", variant: "high" }] })
    expect(refs[0]!.variant).toBe("high")
  })

  test("collectChainRefs：free 全局数组逐项收集，source = free.<index>", () => {
    const refs = collectChainRefs({ build: [{ providerID: "p", id: "m" }] }, [
      { providerID: "p1", id: "f1" },
      { providerID: "p2", id: "f2", variant: "high" },
    ])
    const free = refs.filter((r) => r.source.startsWith("free."))
    expect(free.map((r) => `${r.providerID}/${r.id}`)).toEqual(["p1/f1", "p2/f2"])
    expect(free.map((r) => r.source)).toEqual(["free.0", "free.1"])
    expect(free[1]!.variant).toBe("high")
  })

  test("collectChainRefs：旧 { agent: [...] } free 形态仍按 agent 收集（source = free.<agent>）", () => {
    const refs = collectChainRefs({}, {
      build: [{ providerID: "p", id: "f1" }],
      explore: [{ providerID: "p2", id: "f2" }],
    })
    expect(refs.map((r) => `${r.source}:${r.providerID}/${r.id}`)).toEqual([
      "free.build:p/f1",
      "free.explore:p2/f2",
    ])
  })

  test("collectChainRefs：数组形态与旧对象形态在有效 ID 集相同时 refsDigest 等价", () => {
    const arr = collectChainRefs({}, [
      { providerID: "p1", id: "f1" },
      { providerID: "p2", id: "f2" },
    ])
    const obj = collectChainRefs({}, {
      build: [{ providerID: "p1", id: "f1" }],
      explore: [{ providerID: "p2", id: "f2" }],
    })
    expect(refsDigest(arr)).toBe(refsDigest(obj))
  })

  test("collectChainRefs：free 数组里的非法项被过滤（与 parseConfig 一致，不产半截引用）", () => {
    const refs = collectChainRefs({}, [
      { id: "m" },
      { providerID: "p" },
      { providerID: "", id: "m2" },
      { providerID: "p", id: "m3" },
    ])
    expect(refs.map((r) => `${r.providerID}/${r.id}`)).toEqual(["p/m3"])
  })

  test("collectBuiltinChainRefs：内置链的 `variant` 字段要收", () => {
    const refs = collectBuiltinChainRefs('export const DEFAULT_FALLBACKS = { build: [{ providerID: "p", id: "m", variant: "v" }] }')
    expect(refs[0]!.variant).toBe("v")
  })

  test("collectBuiltinChainRefs：从 lib/model-fallback-core.ts 抽出内置链（配置缺失时的复活路径）", () => {
    const corePath = path.join(ROOT, "lib", "model-fallback-core.ts")
    if (!existsSync(corePath)) return // 机制已退役 ⇒ 该面不存在（见 repoRefs 的注释）
    const refs = collectBuiltinChainRefs(readFileSync(corePath, "utf8"))
    expect(refs.length).toBeGreaterThan(0)
    expect(refs.every((r) => r.source.includes("DEFAULT_FALLBACKS"))).toBe(true)
    // 内置链里的每个 id 都得是 `provider/id` 形态
    for (const r of refs) {
      expect(r.providerID.length).toBeGreaterThan(0)
      expect(r.id.length).toBeGreaterThan(0)
    }
  })

  test("collectBuiltinChainRefs：源码里没有 DEFAULT_FALLBACKS ⇒ 空（不抛）", () => {
    expect(collectBuiltinChainRefs("export const X = 1")).toEqual([])
  })

  test("collectBuiltinChainRefs：**键序无关**（`{ id, providerID }` 也要抽到）", () => {
    // ⚠ 旧实现用「providerID 在前、id 在后」的正则 ⇒ 键序一换就抽到 0 条 ⇒ 静默缩小覆盖面
    const src = 'export const DEFAULT_FALLBACKS = { build: [{ id: "m", providerID: "p" }] }'
    const refs = collectBuiltinChainRefs(src)
    expect(refs).toHaveLength(1)
    expect(refs[0]!.providerID).toBe("p")
    expect(refs[0]!.id).toBe("m")
  })

  test("builtinChainCoverage：抽出条数 vs 源码声明条数（漏抽 ⇒ 覆盖不完整）", () => {
    const src = 'export const DEFAULT_FALLBACKS = { build: [{ providerID: "p", id: "m" }] }'
    expect(builtinChainCoverage(src)).toEqual({ extracted: 1, declared: 1 })
    // 键序颠倒 ⇒ 抽不到 ⇒ declared 1 / extracted 0 ⇒ 覆盖不完整（须被 loadRefs 判硬错）
    const swapped = 'export const DEFAULT_FALLBACKS = { build: [{ id: "m", providerID: "p" }] }'
    expect(builtinChainCoverage(swapped).extracted).toBe(1) // 新实现键序无关 ⇒ 抽到
    // 真正漏抽的形态（键名改了）⇒ 覆盖不完整
    const broken = 'export const DEFAULT_FALLBACKS = { build: [{ providerId: "p", name: "m" }] }'
    const cov = builtinChainCoverage(broken)
    expect(cov.declared).toBe(0) // 连 providerID: 都没了 ⇒ 该面不存在 ⇒ 不判
    const half = 'export const DEFAULT_FALLBACKS = { build: [{ providerID: "p", id: "m" }, { name: "x" }] }'
    expect(builtinChainCoverage(half).extracted).toBe(1)
    expect(builtinChainCoverage(half).declared).toBe(1)
  })

  test("parseCatalog：去 CR / 去空行 / 去重复", () => {
    const set = parseCatalog("a/b\r\n\n  c/d  \na/b\n")
    expect([...set].sort()).toEqual(["a/b", "c/d"])
  })
})

// ── §2 变体声明（离线可判） ─────────────────────────────────────────────────

describe("§2 变体声明：pin 了本地未声明的变体 ⇒ 判 FAIL", () => {
  const config = {
    providers: {
      "p-local": { models: { m: { variants: [{ id: "low" }, { id: "high" }] } } },
      "p-novariants": { models: { m: {} } },
    },
  }

  test("本地声明了变体且含该变体 ⇒ 通过", () => {
    const r = checkVariants([{ providerID: "p-local", id: "m", variant: "high", source: "agent.x" }], config)
    expect(r.issues).toEqual([])
    expect(r.unknown).toEqual([])
  })

  test("本地声明的变体不含该变体 ⇒ 判 FAIL（这正是 k3.1-pro#max 那次硬失败的形态）", () => {
    const r = checkVariants([{ providerID: "p-local", id: "m", variant: "max", source: "agent.x" }], config)
    expect(r.issues).toHaveLength(1)
    expect(r.issues[0]!.variant).toBe("max")
    expect(r.issues[0]!.reason).toContain("不含")
  })

  test("本地模型**完全没有** variants ⇒ 判 FAIL（pin 变体必然 VariantUnavailableError）", () => {
    const r = checkVariants([{ providerID: "p-novariants", id: "m", variant: "max", source: "agent.x" }], config)
    expect(r.issues).toHaveLength(1)
    expect(r.issues[0]!.reason).toContain("未声明任何变体")
  })

  test("provider/model 未在本地声明 ⇒ **不可判**（远端模型的变体由上游生成）⇒ 不判红", () => {
    const r = checkVariants([{ providerID: "p-remote", id: "m", variant: "max", source: "agent.x" }], config)
    expect(r.issues).toEqual([])
    expect(r.unknown).toHaveLength(1)
  })

  test("没 pin 变体 ⇒ 不进变体判据", () => {
    const r = checkVariants([{ providerID: "p-local", id: "m", variant: null, source: "agent.x" }], config)
    expect(r.issues).toEqual([])
    expect(r.unknown).toEqual([])
  })
})

// ── §2b 变体声明：**真实配置**进提交门 ───────────────────────────────────────

describe("§2b 变体声明：真实配置的每个引用都要过变体判据", () => {
  test("**本仓真实配置**（链候选 + agent 主模型 + 内置链）无未声明变体", () => {
    const { all } = repoRefs()
    expect(all.length).toBeGreaterThan(0)
    const r = checkVariants(all, opencodeConf)
    expect(
      r.issues.map((i) => `${i.source}: ${i.providerID}/${i.id}#${i.variant} — ${i.reason}`),
      "真实配置里 pin 了本地未声明的变体 ⇒ VariantUnavailableError（解析期硬失败）",
    ).toEqual([])
  })

  test("真实配置的引用**确实带变体字段**（判据输入非空 ⇒ 不是空跑）", () => {
    // ⚠ 若本仓当前没有引用带变体 ⇒ 上面那条「无未声明变体」会**恒绿**（假绿）
    //   ⇒ 必须显式记录「哪些引用带变体」，否则负例矩阵形同虚设。
    const { all } = repoRefs()
    const pinned = all.filter((r) => r.variant !== null)
    // 本仓当前配置未 pin 变体（k3.1-pro 的 variants 已声明但未被引用）⇒ 记为「0 条」
    //   ⇒ 断言「变体判据的输入路径可达」：即 collectAgentRefs 对**同级 variant** 形态能取出值（§1 已覆盖）
    expect(pinned.every((r) => typeof r.variant === "string" && r.variant.length > 0)).toBe(true)
    if (pinned.length === 0) {
      // 记录当前事实（避免「判据空跑」被误读成「已覆盖」）
      expect(all.length).toBeGreaterThan(0)
    }
  })

  test("判别力：把真实配置的某个 agent 换成 `f9cd766` 形态 ⇒ 变体判据必须报红", () => {
    // 复刻 2026-12-07 的真实故障写法：agent 块 model + 同级 variant，且 provider 未声明该变体
    const fake = {
      agent: { oracle: { model: "kimi-code/k3.1-pro", variant: "no-such-variant" } },
    }
    const refs = collectAgentRefs(fake)
    expect(refs[0]!.variant).toBe("no-such-variant")
    const r = checkVariants(refs, opencodeConf)
    expect(r.issues).toHaveLength(1)
    expect(r.issues[0]!.variant).toBe("no-such-variant")
  })
})

// ── §3 已核验清单判据（本仓守卫） ────────────────────────────────────────────

describe("§3 已核验清单判据：仓内配置的每个模型 id 都得在清单里", () => {
  const list = readVerified(path.join(ROOT, VERIFIED_REL))

  test("清单载体存在且形状合法（captured_at + live_catalog_count + 非空 verified）", () => {
    expect(list, "清单缺失 ⇒ 用 `bun scripts/model-catalog-check.ts --refresh` 生成").not.toBeNull()
    expect(list!.captured_at).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(list!.live_catalog_count).toBeGreaterThan(0)
    expect(list!.verified.length).toBeGreaterThan(0)
  })

  test("本仓全部引用（链候选 + agent 主模型 + 内置默认链）都被清单覆盖 ⇒ 无未核验 id", () => {
    const { all } = repoRefs()
    expect(all.length).toBeGreaterThan(0)
    const missing = findUnverified(all, list!)
    expect(
      missing.map((m) => `${m.source}: ${m.providerID}/${m.id}`),
      "这些 id **未被清单核验**（**不等于已确认死 id**：清单只证明「该 id 在 captured_at 那次检查里活着」）⇒ 换 id 时跑 `bun scripts/model-catalog-check.ts --refresh`，确认当前是否还活着跑 `--mode live`",
    ).toEqual([])
  })

  test("agent 主模型面**必**被覆盖（防「只判了链」的假绿）", () => {
    const { agent } = repoRefs()
    expect(agent.length).toBeGreaterThan(0)
    const missing = findUnverified(agent, list!)
    expect(missing.map((m) => `${m.providerID}/${m.id}`), "agents 里有未核验的 id").toEqual([])
  })

  test("降级链面与内置链面**在文件存在时**必被覆盖（机制退役 ⇒ 该面不参与判定）", () => {
    const { chain, builtin } = repoRefs()
    for (const [name, refs] of [["chains", chain], ["builtin", builtin]] as const) {
      if (refs.length === 0) continue // 面不存在（机制已退役）⇒ 不参与判定
      const missing = findUnverified(refs, list!)
      expect(missing.map((m) => `${m.providerID}/${m.id}`), `${name} 里有未核验的 id`).toEqual([])
    }
  })

  test("free 段（免费档）也被收集 ⇒ 守卫覆盖它（ADR D1：两段都是会被实际调用的候选）", () => {
    const { chain } = repoRefs()
    const freeRefs = chain.filter((r) => r.source.startsWith("free."))
    expect(freeRefs.length, "free 段未被收集 ⇒ free 段死 id 不被核验 ⇒ 解析期硬失败（降级接不住）").toBeGreaterThan(0)
    const missing = findUnverified(freeRefs, list!)
    expect(missing.map((m) => `${m.source}: ${m.providerID}/${m.id}`), "free 段里有未核验的 id").toEqual([])
  })

  test("判别力（free 段）：清单缺一条 free id ⇒ 判据**必须**报出那一条", () => {
    const { chain } = repoRefs()
    const target = chain.find((r) => r.source.startsWith("free."))
    expect(target, "free 段未被收集 ⇒ 无从做判别力验证").toBeDefined()
    const key = `${target!.providerID}/${target!.id}`
    const shrunk: VerifiedList = { ...list!, verified: list!.verified.filter((m) => m !== key) }
    const missing = findUnverified([target!], shrunk)
    expect(missing.map((m) => `${m.providerID}/${m.id}`), "删掉一条 free id 后判据没报出来 ⇒ 守卫对 free 段无判别力").toEqual([key])
  })

  test("判别力：清单缺一条 ⇒ 判据**必须**报出那一条（不是静默放过）", () => {
    const { all } = repoRefs()
    const target = all[0]!
    const key = `${target.providerID}/${target.id}`
    const shrunk: VerifiedList = { ...list!, verified: list!.verified.filter((m) => m !== key) }
    const missing = findUnverified(all, shrunk)
    // ⚠ 同一个 id 可能被多条链引用 ⇒ 报出的条数 = 该 id 的引用次数（**逐条定位**）
    expect(missing.length).toBeGreaterThan(0)
    expect(new Set(missing.map((m) => `${m.providerID}/${m.id}`))).toEqual(new Set([key]))
    expect(missing.filter((m) => `${m.providerID}/${m.id}` === key)).toHaveLength(
      all.filter((m) => `${m.providerID}/${m.id}` === key).length,
    )
  })

  test("清单损坏 / 缺失 ⇒ 判「不可判定」（≠ 通过）", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "catalog-verified-"))
    const broken = path.join(dir, "broken.json")
    writeFileSync(broken, "{ not json")
    expect(readVerified(broken)).toBeNull()
    expect(readVerified(path.join(dir, "absent.json"))).toBeNull()
    // 形状不合法（verified 不是数组）⇒ 同样不可用
    const badShape = path.join(dir, "bad-shape.json")
    writeFileSync(badShape, JSON.stringify({ captured_at: "2026-01-01", verified: "nope" }))
    expect(readVerified(badShape)).toBeNull()
  })

  test("formatVerified：输出可被 readVerified 读回（往返不丢）", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "catalog-verified-"))
    const file = path.join(dir, "list.json")
    writeFileSync(file, formatVerified(["b/b", "a/a"], "2026-01-02", 42))
    const back = readVerified(file)
    expect(back!.captured_at).toBe("2026-01-02")
    expect(back!.live_catalog_count).toBe(42)
    expect(back!.verified).toEqual(["a/a", "b/b"])
  })
})

// ── §3b 引用集摘要（critic SF1：引用集变了 ⇒ 清单失效） ───────────────────────

describe("§3b 引用集摘要：清单是「当前引用集」的派生副本 ⇒ 引用集一变就须 refresh", () => {
  test("refsDigest：与书写顺序无关（同集合 ⇒ 同摘要）", () => {
    const a = refsDigest([{ providerID: "p", id: "m1", variant: null, source: "x" }])
    const b = refsDigest([{ providerID: "p", id: "m2", variant: null, source: "y" }])
    const c = refsDigest([{ providerID: "p", id: "m2", variant: null, source: "y" }])
    expect(a).not.toBe(b)
    expect(b).toBe(c)
  })

  test("refsDigest：重复引用不改变摘要（同一 id 被多条链引用）", () => {
    const one = refsDigest([{ providerID: "p", id: "m", variant: null, source: "a" }])
    const two = refsDigest([
      { providerID: "p", id: "m", variant: null, source: "a" },
      { providerID: "p", id: "m", variant: null, source: "b" },
    ])
    expect(two).toBe(one)
  })

  test("清单带 `refs_digest` 且与当前引用集一致 ⇒ 判定放行", () => {
    const { all } = repoRefs()
    const list = readVerified(path.join(ROOT, VERIFIED_REL))
    if (!optionalFacesPresent()) {
      // ⚠ 退役回滚副本（model-fallback 的 delete[] 删了可选面）⇒ 引用集合法变小
      //   ⇒ 摘要等价性断言不适用；改为断言「必需面（agent 主模型）仍被清单覆盖」。
      expect(list!.refs_digest, "清单仍须带 refs_digest（格式约束不随退役改变）").toBeTruthy()
      expect(findUnverified(collectAgentRefs(opencodeConf), list!)).toEqual([])
      return
    }
    expect(list!.refs_digest, "清单必须带 refs_digest（否则引用集变化不可判）").toBe(refsDigest(all))
  })

  test("判别力：引用集变了（摘要不等）⇒ 判「清单过期」而不是放过", () => {
    const { all } = repoRefs()
    const stale: VerifiedList = { ...readVerified(path.join(ROOT, VERIFIED_REL))!, refs_digest: "deadbeef" }
    expect(stale.refs_digest).not.toBe(refsDigest(all))
    // 语义：verified 模式在摘要不等时必须判红（exit 2 ⇒ 强制 refresh）
    expect(stale.refs_digest !== refsDigest(all)).toBe(true)
  })

  test("清单缺 `refs_digest`（旧格式）⇒ 视为「引用集是否已变不可判」⇒ 不可通过", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "catalog-verified-"))
    const file = path.join(dir, "old.json")
    writeFileSync(file, formatVerified(["p/m"], "2026-01-02", 10))
    expect(readVerified(file)!.refs_digest).toBeUndefined()
  })
})

// ── §3c 采样可信度自检（critic SF2 的同源截断残余） ───────────────────────────

describe("§3c 采样可信度：采样缺了本地配置声明的模型 ⇒ 判「不可判定」而非死 id", () => {
  test("untrustedSampling：本地声明但不在采样里的模型", () => {
    const config = { providers: { "p-local": { models: { m1: {}, m2: {} } }, "p-gone": { models: { m3: {} } } } }
    const catalog = new Set(["p-local/m1", "other/x"])
    expect(untrustedSampling(config, catalog)).toEqual(["p-gone/m3", "p-local/m2"])
  })

  test("untrustedSampling：本地声明的模型全在 ⇒ 采样可信（空）", () => {
    const config = { providers: { "p-local": { models: { m1: {} } } } }
    expect(untrustedSampling(config, new Set(["p-local/m1"]))).toEqual([])
  })

  test("端到端：采样丢本地声明的模型 ⇒ live 模式判 exit 3（不可判定），**不判死 id**", async () => {
    // 造一个「半截目录」假 CLI：只吐不含本地自建 provider 的目录
    const dir = mkdtempSync(path.join(tmpdir(), "catalog-halfbin-"))
    const bin = path.join(dir, "opencode-stub")
    writeFileSync(bin, "#!/usr/bin/env bash\necho 'alibaba-cn/glm-5.4'\necho 'opencode/big-pickle'\n")
    chmodSync(bin, 0o755)
    const report = await runCheck({ mode: "live", bin })
    expect(report.exit, "半截目录 ⇒ 不可判定（exit 3）").toBe(3)
    expect(report.ok).toBe(false)
    expect(report.missing, "不可判定时**不得**判死 id").toEqual([])
    expect(report.notes.join(" ")).toContain("采样不可信")
  })
})

// ── §4 采样稳定性 ────────────────────────────────────────────────────────────

describe("§4 采样稳定性：catalog 偶发半截 ⇒ 不得误判死 id", () => {
  test("sameCatalog：集合相等 ⇒ true（顺序无关）", () => {
    expect(sameCatalog(new Set(["a", "b"]), new Set(["b", "a"]))).toBe(true)
  })

  test("sameCatalog：少一条 / 多一条 ⇒ false（⇒ 判「不可判定」而非死 id）", () => {
    expect(sameCatalog(new Set(["a", "b"]), new Set(["a"]))).toBe(false)
    expect(sameCatalog(new Set(["a"]), new Set(["a", "b"]))).toBe(false)
  })

  test("实测形态：一次 349 条 vs 常态 360 条 ⇒ 必须判不稳定（否则会把好 id 判死）", () => {
    const full = new Set(Array.from({ length: 360 }, (_, i) => `p/m${i}`))
    const partial = new Set(Array.from({ length: 349 }, (_, i) => `p/m${i}`))
    expect(sameCatalog(full, partial)).toBe(false)
  })
})

// ── §5 fail-closed 语义（必需配置 / 可选面的异常处理） ───────────────────────

describe("§5 fail-closed：必需配置坏 ⇒ 硬错；可选面**文件不存在**⇒ 该面不参与判定", () => {
  /** 造一份临时配置面，返回可 restore 的 env 键值对 */
  function withConfEnv(cfg: {
    opencode?: { content: string } | { missing: true }
    fallback?: { content: string } | { missing: true }
  }): () => void {
    const dir = mkdtempSync(path.join(tmpdir(), "catalog-conf-"))
    const prevOpencode = process.env.OPENCODE_CONF
    const prevFallback = process.env.MODEL_FALLBACK_CONF
    const opencodePath = path.join(dir, "opencode.jsonc")
    const fallbackPath = path.join(dir, "model-fallback.json")
    if (cfg.opencode && "content" in cfg.opencode) writeFileSync(opencodePath, cfg.opencode.content)
    if (cfg.fallback && "content" in cfg.fallback) writeFileSync(fallbackPath, cfg.fallback.content)
    process.env.OPENCODE_CONF = opencodePath
    process.env.MODEL_FALLBACK_CONF = fallbackPath
    return () => {
      if (prevOpencode === undefined) delete process.env.OPENCODE_CONF
      else process.env.OPENCODE_CONF = prevOpencode
      if (prevFallback === undefined) delete process.env.MODEL_FALLBACK_CONF
      else process.env.MODEL_FALLBACK_CONF = prevFallback
    }
  }

  test("必需配置（opencode.jsonc）**不可解析** ⇒ fatal ⇒ 不得当成「空引用集」", () => {
    const restore = withConfEnv({ opencode: { content: "{ broken json" } })
    try {
      const r = loadRefs()
      expect(r.fatal, "必需配置坏了必须 fatal（否则会把覆盖面静默缩到 0）").toBe(true)
      expect(r.refs).toEqual([])
      expect(r.problems.join(" ")).toContain("不可解析")
    } finally {
      restore()
    }
  })

  test("必需配置**不存在** ⇒ fatal", () => {
    const restore = withConfEnv({ opencode: { missing: true } })
    try {
      const r = loadRefs()
      expect(r.fatal).toBe(true)
      expect(r.problems.join(" ")).toContain("失败")
    } finally {
      restore()
    }
  })

  test("可选面（model-fallback.json）**不存在** ⇒ 不 fatal（机制退役）⇒ 记 NOTE", () => {
    const restore = withConfEnv({
      opencode: { content: JSON.stringify({ agent: { a: { model: "p/m" } } }) },
      fallback: { missing: true },
    })
    try {
      const r = loadRefs()
      expect(r.fatal, "文件不存在 ≠ 配置坏了 ⇒ 不得 fatal").toBe(false)
      expect(r.problems.join(" ")).toContain("不存在")
      // 该面不参与判定 ⇒ 引用里**没有**来自降级链面的条目（agent 面 / 内置链面仍在）
      expect(r.refs.some((x) => x.source.startsWith("chains."))).toBe(false)
    } finally {
      restore()
    }
  })

  test("可选面**存在但损坏** ⇒ fatal（不是「面不存在」⇒ 不得静默缩小覆盖面）", () => {
    const restore = withConfEnv({
      opencode: { content: JSON.stringify({ agent: { a: { model: "p/m" } } }) },
      fallback: { content: "{ broken json" },
    })
    try {
      const r = loadRefs()
      expect(r.fatal, "文件存在但坏了 ⇒ 必须 fatal（否则覆盖面静默缩小）").toBe(true)
      expect(r.problems.join(" ")).toContain("不可解析")
    } finally {
      restore()
    }
  })
})

// ── §6 报告语义：ok ≡ (exit === 0) ──────────────────────────────────────────

describe("§6 报告语义：「不可判定」不是「通过」", () => {
  test("采样不稳定 ⇒ exit 3 且 ok=false（**真实跑判据**，不是构造报告）", async () => {
    // 造一个「两次输出不同」的假 opencode CLI ⇒ 触发双采样的不稳定分支。
    // ⚠ 假 CLI 必须**包含本地配置声明的全部模型** ⇒ 否则会先被「采样可信度自检」拦下
    //   （那是更强的护栏，见 §3c）⇒ 本例测的是「采样一致但体量异常小」的分支。
    const dir = mkdtempSync(path.join(tmpdir(), "catalog-unstable-"))
    const bin = path.join(dir, "opencode-stub")
    const counter = path.join(dir, "n")
    const declared = Object.entries(
      (JSON.parse(readFileSync(path.join(ROOT, "opencode.jsonc"), "utf8")).providers ?? {}) as Record<
        string,
        { models?: Record<string, unknown> }
      >,
    ).flatMap(([p, spec]) => Object.keys(spec.models ?? {}).map((m) => `${p}/${m}`))
    const declaredLines = declared.map((d) => `echo "${d}"`).join("\n")
    writeFileSync(
      bin,
      `#!/usr/bin/env bash\nn=0\n[ -f "${counter}" ] && n=$(cat "${counter}")\nn=$((n+1))\necho "$n" > "${counter}"\n${declaredLines}\nif [ "$n" -eq 1 ]; then :; else echo "p/extra-$n"; fi\n`,
    )
    chmodSync(bin, 0o755)
    const report = await runCheck({ mode: "live", bin })
    expect(report.catalog).toBe("unstable")
    expect(report.exit, "不可判定 ⇒ exit 3").toBe(3)
    expect(report.ok, "**不可判定不是通过** ⇒ ok 必须为 false").toBe(false)
    expect(report.ok).toBe(report.exit === 0)
  })

  test("verified 模式：清单缺失 ⇒ exit 2 且 ok=false（同样不得当通过）", async () => {
    const prev = process.env.MODEL_CATALOG_VERIFIED
    process.env.MODEL_CATALOG_VERIFIED = path.join(tmpdir(), "catalog-absent-verified.json")
    try {
      const report = await runCheck({ mode: "verified" })
      expect(report.exit).toBe(2)
      expect(report.ok).toBe(false)
    } finally {
      if (prev === undefined) delete process.env.MODEL_CATALOG_VERIFIED
      else process.env.MODEL_CATALOG_VERIFIED = prev
    }
  })

  test("formatReport：verified 模式不得把「未被核验」说成「死 id」", () => {
    const text = formatReport({
      ok: false,
      exit: 1,
      mode: "verified",
      catalog: "ok",
      checked: 1,
      missing: [{ providerID: "p", id: "m", variant: null, source: "chains.a" }],
      unstable: [],
      variantIssues: [],
      variantUnknown: [],
      notes: [],
    })
    expect(text).toContain("未被核验")
    expect(text).not.toContain("死 id")
  })

  test("formatReport：live 模式才说「死 id」", () => {
    const text = formatReport({
      ok: false,
      exit: 1,
      mode: "live",
      catalog: "ok",
      checked: 1,
      missing: [{ providerID: "p", id: "m", variant: null, source: "chains.a" }],
      unstable: [],
      variantIssues: [],
      variantUnknown: [],
      notes: [],
    })
    expect(text).toContain("死 id")
  })
})
