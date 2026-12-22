#!/usr/bin/env bun
/**
 * scripts/model-catalog-check.ts —— **模型 id 的 catalog 存活判据**
 * （降级链候选 + agent 主模型 + 内置默认链 + 变体声明）
 *
 * ## 为什么需要它（判据来源）
 *
 * 2026-12-08/09 的会话审计确认了一类**解析期硬失败**：模型 id 不在 provider
 * 目录里时，宿主在 `SessionContext.load` 阶段就抛 `ModelUnavailableError` /
 * `VariantUnavailableError` —— **早于 `session.retry` 钩子** ⇒ 降级插件
 * **接不住** ⇒ 不是一个会话失败，而是**整条 agent 链路死掉**。
 * 实测代价：12-08/09 两天 7 个 critic 会话因 `commandcode/minimax/minimax-m4`
 * 失败（该 id 已不在 catalog），12-07 一个 oracle 会话因
 * `kimi-code/k3.1-pro: max`（配置未声明该变体）失败。
 *
 * ⇒ 这类缺陷**不能**靠降级保护，只能靠**配置侧**在 id 进入配置前就拦住。
 * 本脚本就是那个拦截器：把「id 必须在 catalog 内」变成**可机判**的判据。
 *
 * ## 覆盖的四类引用
 *
 * | 引用 | 来源 | 失败形态 |
 * |---|---|---|
 * | 降级链候选 | `model-fallback.json` 的 `chains.<agent>[]` | 解析期硬失败（链内死 id ⇒ 切过去即死） |
 * | agent 主模型 | `opencode.jsonc` 的 `agent.<name>.model` + 顶层 `model` | 解析期硬失败（该 agent 整个不可用） |
 * | 内置默认链 | `lib/model-fallback-core.ts` 的 `DEFAULT_FALLBACKS` | 配置文件缺失时**复活死候选** |
 * | 变体声明 | 模型引用里的 `#variant` | `VariantUnavailableError`（解析期） |
 *
 * ## 三种模式
 *
 * | 模式 | 判据源 | 用在哪 | 确定性 |
 * |---|---|---|---|
 * | `--mode live`（默认） | **live catalog**（`opencode models`） | 周期体检 / 换链前实测 | 否（随上游漂移） |
 * | `--mode verified` | **仓内已核验清单**（`tests/fixtures/model-catalog.verified.json`） | 仓内守卫（`tests/model-catalog.test.ts`） | **是**（离线可复现） |
 * | `--refresh` | live catalog ⇒ **写回已核验清单** | 清单更新（新增/换 id 时） | 否 |
 *
 * ⚠ **为什么仓内判据要钉「已核验清单」、而不是直接查 live catalog**：
 *   live catalog 随**上游 models.dev** 与**本机 opencode 版本**漂移 ⇒ 拿它当
 *   仓内判据 = **非确定性判据** ⇒ 上游一次 churn 就能让全仓提交被拒
 *   （本仓已因「假红阻断全仓提交」吃过亏，见 `scripts/check-upstream-anchors.sh`
 *   头注释的 P5 事故）⇒ **仓内判据只认已核验清单**。
 *
 * ⚠ **已核验清单 = 「这些 id 在某次 live 检查里活着」**（记录 `captured_at`）
 *   ⇒ **上游把某个 id 下架**这件事**离线看不见** ⇒ 由 `--mode live` 负责
 *   （周期跑；上游漂移的检出责任在此）。
 *
 * ⚠ **「新增 / 更换 id」必须走 `--refresh`** —— 它会真去查 live catalog，
 *   查不到就退 1 并点名 ⇒ **死 id 进不了配置**。
 *
 * ⚠ **配置文件是严格 JSON**（本仓惯例）：`opencode.jsonc` 实际是严格 JSON
 *   （同 `tests/config-guards.test.ts` / `tests/model-config-schema.test.ts` 的约定）
 *   ⇒ **加注释会整仓判 exit 2**（JSON.parse 失败）。
 *
 * ## 退出码（**四值互斥**；「不可判定」≠「通过」）
 *
 * | 码 | 含义 |
 * |---|---|
 * | `0` | 全部可判引用都活着（live）/ **当前引用均被已核验清单覆盖**（verified） |
 * | `1` | **有死 id / 有未声明变体 / 存在未被已核验清单覆盖的引用** ⇒ 判据 FAIL（逐条列出） |
 * | `2` | 用法错 / **必需**配置（`opencode.jsonc`）缺失或不可解析 / 已核验清单缺失或损坏 |
 * | `3` | **不可判定**：catalog 取不到（无 CLI / 非零退出 / 输出为空 / 超时）**或采样不稳定** ⇒ **不是通过** |
 *
 * ⚠ **verified 模式报的是「未被核验」不是「死 id」**：清单只证明「该 id 在
 *   `captured_at` 那次检查里活着」，**不能**证明「现在还活着」⇒ 死 id 的
 *   确认权在 `--mode live`（对照口径是**单向**的：当前引用 ⊆ 清单）。
 *
 * ⚠ **采样稳定性**：实测 `opencode models` 偶发返回**半截目录**（2026-12-09 观察：
 *   一次 349 条 vs 常态 360 条；2026-12-10 常态为 358 条）⇒ 单次采样会把
 *   「目录里没有」误判成「死 id」⇒ 误红 ⇒ 误删 id。
 *   ⇒ 判死 id 需「**两次采样一致且都缺**」；两次不一致 ⇒ 判「不可判定」。
 *   ⚠ **残余**：两次采样相隔约 0.5s、**同一缓存源** ⇒ 高相关 ⇒ **同源截断**
 *   （两次都只返回半截目录、且缺同一条）仍会被判成死 id ⇒ 另有**体量护栏**
 *   （两次一致但条数 < 清单记录的 90% ⇒ 判「不可判定」）+ **实跑探针复核**提示。
 *
 * ⚠ **catalog 有 ≠ 能用**：目录只证明 ID **存在**；provider 404 / 不在套餐 /
 *   额度耗尽 / 工具调用丢键都查不出来 ⇒ 那部分由 `scripts/probe-models.sh`
 *   （多轮工具形态实跑探针）负责。本脚本**不替代**它。
 *
 * ## 用法
 *
 * ```bash
 * bun scripts/model-catalog-check.ts --mode live       # 查 live catalog
 * bun scripts/model-catalog-check.ts --mode verified   # 查已核验清单（离线、确定性）
 * bun scripts/model-catalog-check.ts --refresh          # 查 live catalog 并写回已核验清单
 * bun scripts/model-catalog-check.ts --json             # 机器可读（stdout）
 * ```
 *
 * 环境变量：`OPENCODE_BIN`（catalog 来源的 CLI，默认 `opencode`）。
 *
 * ⚠ **自包含**：不 import `lib/**`（与 `scripts/plan-synthesis-check.ts` /
 *   `scripts/plan-model-served-check.ts` 同纪律）—— 本文件是**配置体检面**，
 *   不是运行时机制的一部分。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

const ROOT = path.resolve(import.meta.dir, "..")
const CATALOG_TIMEOUT_MS = 60_000

/** 路径（**运行时**解析 ⇒ 环境变量覆盖在调用时生效，便于测「配置缺失」分支） */
export function confPaths(): { fallback: string; opencode: string; verified: string } {
  return {
    fallback: process.env.MODEL_FALLBACK_CONF || path.join(ROOT, "model-fallback.json"),
    opencode: process.env.OPENCODE_CONF || path.join(ROOT, "opencode.jsonc"),
    verified: process.env.MODEL_CATALOG_VERIFIED || path.join(ROOT, "tests", "fixtures", "model-catalog.verified.json"),
  }
}

// ── 类型 ─────────────────────────────────────────────────────────────────────

export interface ModelRef {
  /** provider id（如 `opencode-go`） */
  providerID: string
  /** 模型 id（**可能含 `/`**，如 `deepseek/deepseek-v4.1-flash`） */
  id: string
  /** 该引用的来源（用于报告定位） */
  source: string
  /** `#variant` / 同级 `variant` 字段（无 ⇒ null）—— **变体声明判据的输入** */
  variant: string | null
}

/**
 * `provider/id` 或 `provider/id#variant` ⇒ 拆解；形状非法 ⇒ null。
 *
 * ⚠ **按第一个 `/` 切分**（与上游 `ConfigModel.Selection` 的 `Short` 形态同口径：
 *   provider 不得含 `/`，model 段**可以**含 `/`，如 `commandcode/deepseek/deepseek-v4.1-flash`）。
 */
export function parseModelString(raw: string): { providerID: string; id: string; variant: string | null } | null {
  const s = raw.trim()
  if (!s) return null
  const hash = s.indexOf("#")
  const variant = hash >= 0 ? s.slice(hash + 1) : null
  const head = hash >= 0 ? s.slice(0, hash) : s
  const slash = head.indexOf("/")
  if (slash <= 0 || slash === head.length - 1) return null
  const providerID = head.slice(0, slash)
  const id = head.slice(slash + 1)
  if (!providerID || !id) return null
  return { providerID, id, variant: variant && variant.length > 0 ? variant : null }
}

/** 变体字段归一：非空字符串 ⇒ 该值；其余 ⇒ null */
function normVariant(raw: unknown): string | null {
  return typeof raw === "string" && raw.length > 0 ? raw : null
}

/**
 * 降级链候选 → 引用列表（顺序 = 配置顺序；不去重 ⇒ 报告能指出重复位置）。
 *
 * ⚠ **链候选的 `variant` 字段要收**（`lib/model-fallback-core.ts` 的 `ModelRef.variant`
 *   会被插件原样透传给宿主 ⇒ 链里 pin 了本地未声明的变体 = 同样解析期硬失败）。
 */
export function collectChainRefs(
  chains: Record<string, unknown>,
  free?: Record<string, unknown> | unknown[],
): ModelRef[] {
  const out: ModelRef[] = []
  // ⚠ **两段都要收**（ADR D1）：`free` 段（全局免费队列）与 `chains`（付费段）都是**会被实际调用**的候选
  //   ⇒ 只收 chains ⇒ free 段的死 id **不被核验** ⇒ 解析期硬失败（`ModelUnavailableError`
  //   早于 retry 钩子 ⇒ 降级接不住）⇒ 整条 agent 链路哑火。
  const pushList = (list: unknown, source: string): void => {
    if (!Array.isArray(list)) return
    for (const item of list) {
      const m = item as { providerID?: unknown; id?: unknown; variant?: unknown }
      if (typeof m?.providerID !== "string" || typeof m?.id !== "string") continue
      if (!m.providerID || !m.id) continue
      out.push({ providerID: m.providerID, id: m.id, variant: normVariant(m.variant), source })
    }
  }
  for (const [agent, list] of Object.entries(chains ?? {})) pushList(list, `chains.${agent}`)
  // free 现为全局数组（source = free.<index>）；旧 `{agent: [...]}` 形态仍兼容（source = free.<agent>）
  if (Array.isArray(free)) {
    free.forEach((item, index) => pushList([item], `free.${index}`))
  } else {
    for (const [agent, list] of Object.entries(free ?? {})) pushList(list, `free.${agent}`)
  }
  return out
}

/**
 * agent 主模型 → 引用列表（含顶层 `model`）。
 *
 * ⚠ **三种形态都收**（上游 `ConfigModel.Selection` = 字符串 `provider/id[#variant]`
 *   **或** 显式对象 `{providerID, model, variant}`）：
 *
 * ① **字符串形态**：`"provider/id"` 或 `"provider/id#variant"`；
 * ② **显式对象形态**：`{providerID, model, variant}`；
 * ③ **同级 `variant` 字段**：`{ model: "provider/id", variant: "max" }` ——
 *   ⚠ **这一形态就是 2026-12-07 那次硬失败的配置写法**（commit `f9cd766` 的
 *   oracle 块：`"model": "kimi-code/k3.1-pro"` + 同级 `"variant": "max"`）：
 *   上游 `ConfigAgentV1.Info` 有同级 `variant` 字段，且 `migrateAgent` 经
 *   `modelSelection(info.model, info.variant)` **把它并入 selection**
 *   ⇒ 同级 variant **真的生效** ⇒ 收不到它 = 漏判。
 *   ⚠ 优先级：`#variant`（字符串内）> 显式对象 `variant` > 同级 `variant`
 *   （与上游 `modelSelection` 的 `selection.variant ?? variant` 同序）。
 */
export function collectAgentRefs(config: { model?: unknown; agent?: unknown; variant?: unknown }): ModelRef[] {
  const out: ModelRef[] = []
  const push = (raw: unknown, siblingVariant: unknown, source: string) => {
    if (typeof raw === "string") {
      const parsed = parseModelString(raw)
      if (!parsed) return
      out.push({
        providerID: parsed.providerID,
        id: parsed.id,
        variant: parsed.variant ?? normVariant(siblingVariant),
        source,
      })
      return
    }
    if (raw && typeof raw === "object") {
      const o = raw as { providerID?: unknown; model?: unknown; id?: unknown; variant?: unknown }
      const providerID = typeof o.providerID === "string" ? o.providerID : null
      const id = typeof o.model === "string" ? o.model : typeof o.id === "string" ? o.id : null
      if (!providerID || !id) return
      out.push({
        providerID,
        id,
        variant: normVariant(o.variant) ?? normVariant(siblingVariant),
        source,
      })
    }
  }
  push(config?.model, config?.variant, "model")
  const agents = (config?.agent ?? {}) as Record<string, { model?: unknown; variant?: unknown }>
  for (const [name, spec] of Object.entries(agents)) {
    push(spec?.model, spec?.variant, `agent.${name}`)
  }
  return out
}

/**
 * 内置默认链 → 引用列表（`lib/model-fallback-core.ts` 的 `DEFAULT_FALLBACKS`）。
 *
 * ⚠ **为什么也要判**：配置文件缺失时插件会**回落到内置链** ⇒ 内置链里的死 id
 *   会「复活」（2026-12-03 的换线记录：内置链曾带着已 429 的 id）。
 *
 * ⚠ 解析方式 = 从**源码文本**里抽（脚本自包含 ⇒ 不 import `lib/**`）。
 *   **键序无关**：逐个对象字面量里分别找 `providerID` / `id` / `variant`
 *   ⇒ 键序颠倒、尾逗号增删都不影响抽取（实测：键序颠倒后旧正则抽到 0 条 ⇒
 *   **静默缩小覆盖面** ⇒ 现按「对象字面量」抽，且与 `providerID:` 出现次数交叉核对）。
 */
export function collectBuiltinChainRefs(source: string): ModelRef[] {
  const out: ModelRef[] = []
  const start = source.indexOf("DEFAULT_FALLBACKS")
  if (start < 0) return out
  const open = source.indexOf("{", start)
  if (open < 0) return out
  let depth = 0
  let end = -1
  for (let i = open; i < source.length; i++) {
    const ch = source[i]
    if (ch === "{") depth++
    else if (ch === "}") {
      depth--
      if (depth === 0) {
        end = i
        break
      }
    }
  }
  if (end < 0) return out
  const block = source.slice(open, end + 1)
  // 逐个对象字面量（`{ … }`）⇒ 键序无关
  const objRe = /\{([^{}]*)\}/g
  let m: RegExpExecArray | null
  while ((m = objRe.exec(block)) !== null) {
    const body = m[1]!
    const providerID = /providerID:\s*"([^"]+)"/.exec(body)?.[1]
    const id = /\bid:\s*"([^"]+)"/.exec(body)?.[1]
    if (!providerID || !id) continue
    const variant = /variant:\s*"([^"]+)"/.exec(body)?.[1]
    out.push({
      providerID,
      id,
      variant: normVariant(variant),
      source: "lib/model-fallback-core.ts:DEFAULT_FALLBACKS",
    })
  }
  return out
}

/**
 * 内置链面的**覆盖完整性**核对：抽出的条数 vs 源码里 `providerID:` 的出现次数。
 *
 * ⚠ 抽少了 ⇒ **静默缩小覆盖面**（面还在、条目漏了 ⇒ 内置链里的死 id 漏判）
 *   ⇒ 不得当「面已退役」放行 ⇒ 由调用方判硬错。
 */
export function builtinChainCoverage(source: string): { extracted: number; declared: number } {
  const start = source.indexOf("DEFAULT_FALLBACKS")
  if (start < 0) return { extracted: 0, declared: 0 }
  const open = source.indexOf("{", start)
  if (open < 0) return { extracted: 0, declared: 0 }
  let depth = 0
  let end = -1
  for (let i = open; i < source.length; i++) {
    const ch = source[i]
    if (ch === "{") depth++
    else if (ch === "}") {
      depth--
      if (depth === 0) {
        end = i
        break
      }
    }
  }
  if (end < 0) return { extracted: 0, declared: 0 }
  const block = source.slice(open, end + 1)
  const declared = (block.match(/providerID:/g) ?? []).length
  return { extracted: collectBuiltinChainRefs(source).length, declared }
}

// ── 已核验清单 ───────────────────────────────────────────────────────────────

/**
 * 已核验清单格式：
 * ```
 * {
 *   "captured_at": "<YYYY-MM-DD>",
 *   "live_catalog_count": <n>,
 *   "refs_digest": "<sha256(引用集)>",     ← 引用集摘要（见下）
 *   "verified": ["provider/model", …]
 * }
 * ```
 *
 * ⚠ **`verified` = 「这些 id 在 `captured_at` 那次 live 检查里活着」**（**不是**
 *   「已核验可用」的白名单 —— 「catalog 有 ≠ 能用」，后者由 `scripts/probe-models.sh` 负责）。
 *
 * ⚠ **`refs_digest` = 当前引用集（链候选 + agent 主模型 + 内置链）的摘要** ⇒
 *   **引用集一变 ⇒ 摘要就变 ⇒ 清单失效 ⇒ 守卫要求刷新**。
 *   动机（critic SF1）：清单是「当前引用集的派生副本」+ 子集口径 ⇒
 *   **一个已在清单里的 id 被挪进另一条链**（最常见的改链编辑）时，引用集变了但
 *   子集口径仍成立 ⇒ 门仍绿 ⇒ 若该 id 在上次 refresh 之后被上游下架，死 id 进链且门不红
 *   ⇒ 正是本批要治的形态。⇒ 用摘要把「引用集变了」变成**门内可机判**的红。
 */
export interface VerifiedList {
  captured_at: string
  live_catalog_count: number
  /** 引用集摘要（缺 ⇒ 旧格式清单 ⇒ 判「需刷新」） */
  refs_digest?: string
  verified: string[]
}

/** 引用集的稳定摘要（排序后去重 ⇒ 与配置书写顺序无关） */
export function refsDigest(refs: ModelRef[]): string {
  const ids = [...new Set(refs.map((r) => `${r.providerID}/${r.id}`))].sort()
  let h = 0x811c9dc5
  for (const id of ids) {
    for (let i = 0; i < id.length; i++) {
      h ^= id.charCodeAt(i)
      h = Math.imul(h, 0x01000193) >>> 0
    }
    h ^= 0x0a
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, "0")
}

export function readVerified(file: string): VerifiedList | null {
  let raw: string
  try {
    raw = readFileSync(file, "utf8")
  } catch {
    return null
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  const o = parsed as Partial<VerifiedList>
  if (!o || !Array.isArray(o.verified)) return null
  return {
    captured_at: typeof o.captured_at === "string" ? o.captured_at : "",
    live_catalog_count: typeof o.live_catalog_count === "number" ? o.live_catalog_count : 0,
    refs_digest: typeof o.refs_digest === "string" ? o.refs_digest : undefined,
    verified: o.verified.map(String),
  }
}

export function formatVerified(
  verified: string[],
  capturedAt: string,
  liveCount: number,
  digest?: string,
): string {
  return (
    JSON.stringify(
      {
        captured_at: capturedAt,
        live_catalog_count: liveCount,
        ...(digest ? { refs_digest: digest } : {}),
        verified: [...verified].sort(),
      },
      null,
      2,
    ) + "\n"
  )
}

/** 引用 → 已核验清单里没有的那些（**未核验 ⇒ 判红**） */
export function findUnverified(refs: ModelRef[], verified: VerifiedList): ModelRef[] {
  const set = new Set(verified.verified)
  return refs.filter((r) => !set.has(`${r.providerID}/${r.id}`))
}

// ── catalog 获取 ─────────────────────────────────────────────────────────────

export interface CatalogFetch {
  status: "ok" | "unavailable"
  catalog: Set<string>
  reason?: string
}

/** catalog 输出 ⇒ `provider/model` 集合（去空白、去 CR、忽略空行） */
export function parseCatalog(stdout: string): Set<string> {
  const out = new Set<string>()
  for (const line of stdout.split("\n")) {
    const t = line.replace(/\r/g, "").trim()
    if (!t) continue
    out.add(t)
  }
  return out
}

/** 跑 `opencode models` 取 catalog；任何异常形态 ⇒ `unavailable`（**不静默当成空**） */
export async function fetchCatalog(bin = process.env.OPENCODE_BIN || "opencode"): Promise<CatalogFetch> {
  let proc: ReturnType<typeof Bun.spawn>
  try {
    proc = Bun.spawn([bin, "models"], { stdout: "pipe", stderr: "pipe" })
  } catch (e) {
    return { status: "unavailable", catalog: new Set(), reason: `无法启动 \`${bin} models\`：${(e as Error).message}` }
  }
  const timer = setTimeout(() => {
    try {
      proc.kill()
    } catch {
      /* 已退出 */
    }
  }, CATALOG_TIMEOUT_MS)
  let stdout = ""
  let stderr = ""
  let code = 0
  try {
    stdout = await new Response(proc.stdout).text()
    stderr = await new Response(proc.stderr).text()
    code = await proc.exited
  } catch (e) {
    return { status: "unavailable", catalog: new Set(), reason: `读取 \`${bin} models\` 输出失败：${(e as Error).message}` }
  } finally {
    clearTimeout(timer)
  }
  if (code !== 0) {
    return {
      status: "unavailable",
      catalog: new Set(),
      reason: `\`${bin} models\` 退出码 ${code}${stderr.trim() ? `：${stderr.trim().slice(0, 200)}` : ""}`,
    }
  }
  const catalog = parseCatalog(stdout)
  if (catalog.size === 0) {
    return { status: "unavailable", catalog: new Set(), reason: `\`${bin} models\` 输出为空 ⇒ 无法判定（不是「全部通过」）` }
  }
  return { status: "ok", catalog }
}

/** 两个采样是否等价（集合相等） */
export function sameCatalog(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false
  for (const v of a) if (!b.has(v)) return false
  return true
}

/**
 * **采样可信度自检**：catalog 采样里是否**包含本地配置自己声明的全部模型**。
 *
 * ⚠ **为什么需要这条不变量**（实测）：
 *   ① `opencode models` 会把**本仓 `opencode.jsonc` 自建 provider 的模型**合并进目录
 *      （如 `kimi-code/k3.1-pro`、`kimi-code/kimi-for-coding`、`kimi-code/k3-256k`）；
 *   ② 实测采样会**整体丢条目**（一次 347 条 vs 常态 358 条；更极端的一次连
 *      `kimi-code/*` 这 3 条**自建 provider 的模型**都不在采样里）
 *      ⇒ **两次采样一致**也可能同时截断 ⇒ 旧的「一致且都缺 ⇒ 死 id」判据**不牢**。
 *   ③ 但**本地声明的模型必然在目录里**（它们来自本地配置，不是上游目录）
 *      ⇒ 「采样缺了本地声明的模型」= **采样不可信** ⇒ 该采样判「不可判定」，
 *      **不得**据此判死 id。
 *
 * ⇒ 这条不变量把「同源截断」从**漏判死 id**降级为**明确不可判定**。
 *
 * @returns 本地声明但不在采样里的模型（空 ⇒ 采样可信）
 */
export function untrustedSampling(config: { providers?: unknown }, catalog: Set<string>): string[] {
  const providers = (config?.providers ?? {}) as Record<string, { models?: Record<string, unknown> }>
  const missing: string[] = []
  for (const [providerID, spec] of Object.entries(providers)) {
    for (const model of Object.keys(spec?.models ?? {})) {
      const key = `${providerID}/${model}`
      if (!catalog.has(key)) missing.push(key)
    }
  }
  return missing.sort()
}

// ── 变体声明（离线可判） ─────────────────────────────────────────────────────

export interface VariantIssue {
  source: string
  providerID: string
  id: string
  variant: string
  reason: string
}

/**
 * 变体声明检查（**离线可判**）：只对**本地声明**的 provider+model 判。
 *
 * - 本地声明了 `providers.<p>.models.<m>` 但没有 `variants`（或变体 id 不在其中）
 *   ⇒ **判 FAIL**（这正是 `kimi-code/k3.1-pro: max` 那次硬失败的形态）。
 * - provider 或 model **不在本地声明** ⇒ **不可判**（该模型来自远端目录，
 *   变体由上游按 capability 生成，本地无从得知）⇒ 记 NOTE，不判红。
 */
export function checkVariants(
  refs: ModelRefWithVariant[],
  config: { providers?: unknown },
): { issues: VariantIssue[]; unknown: VariantIssue[] } {
  const providers = (config?.providers ?? {}) as Record<string, { models?: Record<string, { variants?: unknown }> }>
  const issues: VariantIssue[] = []
  const unknown: VariantIssue[] = []
  for (const ref of refs) {
    if (!ref.variant) continue
    const provider = providers[ref.providerID]
    const model = provider?.models?.[ref.id]
    if (!provider || !model) {
      unknown.push({
        source: ref.source,
        providerID: ref.providerID,
        id: ref.id,
        variant: ref.variant,
        reason: "该 provider/model 未在 opencode.jsonc 本地声明 ⇒ 变体清单不可知（不判红）",
      })
      continue
    }
    const declared = Array.isArray(model.variants) ? model.variants : []
    const ids = declared
      .map((v) => (typeof v === "object" && v && typeof (v as { id?: unknown }).id === "string" ? (v as { id: string }).id : null))
      .filter((v): v is string => typeof v === "string")
    if (!ids.includes(ref.variant)) {
      issues.push({
        source: ref.source,
        providerID: ref.providerID,
        id: ref.id,
        variant: ref.variant,
        reason:
          declared.length === 0
            ? "本地未声明任何变体 ⇒ pin 该变体必然 VariantUnavailableError（解析期硬失败）"
            : `本地声明的变体是 [${ids.join(", ")}] ⇒ 不含 "${ref.variant}"`,
      })
    }
  }
  return { issues, unknown }
}

// ── 判据主体 ─────────────────────────────────────────────────────────────────

export interface CheckOptions {
  /** 判据源：`live`（查 live catalog）/ `verified`（查已核验清单） */
  mode?: "live" | "verified"
  /** catalog 来源 CLI（仅 live 模式） */
  bin?: string
}

export interface CheckReport {
  /** ⚠ **≡ (exit === 0)** —— 「不可判定」(exit 3) **不是**「通过」 */
  ok: boolean
  exit: number
  /** 判据源：`live`（查 live catalog）/ `verified`（查仓内已核验清单）—— 决定 `missing` 的语义 */
  mode: "live" | "verified"
  /** `ok` = 判据跑完；`unavailable` = catalog 取不到；`unstable` = 采样不稳定 */
  catalog: "ok" | "unavailable" | "unstable"
  /** 参与判定的引用数 */
  checked: number
  /**
   * `mode=live`：**两次采样都缺** ⇒ 死 id（已确认不在 catalog）。
   * `mode=verified`：**不在已核验清单里** ⇒ **未被核验**（**不等于**死 id：快照只证明
   * 「当时在目录里」，不能证明「现在还活着」⇒ 上游下架离线不可见）。
   */
  missing: ModelRef[]
  /** 采样不稳定（一次缺一次不缺）⇒ 不可判定 */
  unstable: ModelRef[]
  /** 变体未声明（本地可判） */
  variantIssues: VariantIssue[]
  /** 变体不可判（远端模型） */
  variantUnknown: VariantIssue[]
  notes: string[]
}

/** 读取四类引用（**必需**配置缺失 ⇒ 硬错；**可选**面**文件不存在** ⇒ 跳过该面） */
export function loadRefs(): {
  refs: ModelRef[]
  agentRefs: ModelRef[]
  /** 解析后的 `opencode.jsonc`（供「采样可信度自检」用：本地声明的模型必然在 catalog 里） */
  config: { providers?: unknown }
  problems: string[]
  fatal: boolean
} {
  const paths = confPaths()
  const problems: string[] = []

  // ① 必需面：opencode.jsonc（agent 主模型 + 变体声明都靠它）
  let configRaw = ""
  try {
    configRaw = readFileSync(paths.opencode, "utf8")
  } catch (e) {
    return {
      refs: [],
      agentRefs: [],
      config: {},
      problems: [`读取必需配置 ${paths.opencode} 失败：${(e as Error).message}`],
      fatal: true,
    }
  }
  let config: { model?: unknown; agent?: unknown; providers?: unknown; variant?: unknown }
  try {
    config = JSON.parse(configRaw)
  } catch (e) {
    return {
      refs: [],
      agentRefs: [],
      config: {},
      problems: [`opencode.jsonc 不可解析：${(e as Error).message}`],
      fatal: true,
    }
  }

  // ② 可选面：降级链配置
  //    ⚠ **只容忍「文件不存在」**（机制退役后该文件被删 ⇒ 该面不参与判定）；
  //      **文件存在但读/解析失败 ⇒ 不是「面不存在」⇒ 硬错**（否则静默缩小覆盖面）。
  const chainRefs: ModelRef[] = []
  if (existsSync(paths.fallback)) {
    try {
      const fallback = JSON.parse(readFileSync(paths.fallback, "utf8")) as {
        chains?: Record<string, unknown>
        free?: Record<string, unknown> | unknown[]
      }
      chainRefs.push(
        ...collectChainRefs(
          (fallback.chains ?? {}) as Record<string, unknown>,
          fallback.free ?? [],
        ),
      )
    } catch (e) {
      return {
        refs: [],
        agentRefs: [],
        config,
        problems: [`降级链配置 ${paths.fallback} 不可解析：${(e as Error).message}`],
        fatal: true,
      }
    }
  } else {
    problems.push(`跳过降级链面（${paths.fallback} 不存在 ⇒ 该机制已退役）`)
  }

  // ③ 可选面：内置默认链（同上）
  //    ⚠ 额外核对**覆盖完整性**：文件在、但抽出的条目少于源码里 `providerID:` 的出现次数
  //      ⇒ 抽取漏了（键序/字面量形态变化）⇒ **静默缩小覆盖面** ⇒ 硬错（不静默放行）。
  const builtinRefs: ModelRef[] = []
  const corePath = path.join(ROOT, "lib", "model-fallback-core.ts")
  if (existsSync(corePath)) {
    try {
      const coreSource = readFileSync(corePath, "utf8")
      builtinRefs.push(...collectBuiltinChainRefs(coreSource))
      const cov = builtinChainCoverage(coreSource)
      if (cov.declared > 0 && cov.extracted !== cov.declared) {
        return {
          refs: [],
          agentRefs: [],
          config,
          problems: [
            `内置默认链抽取不完整：源码声明 ${cov.declared} 条、抽出 ${cov.extracted} 条 ⇒ 覆盖面被静默缩小（不判红 ⇒ 漏判）`,
          ],
          fatal: true,
        }
      }
    } catch (e) {
      return {
        refs: [],
        agentRefs: [],
        config,
        problems: [`内置默认链 ${corePath} 不可读：${(e as Error).message}`],
        fatal: true,
      }
    }
  } else {
    problems.push(`跳过内置默认链面（${corePath} 不存在 ⇒ 该机制已退役）`)
  }

  const agentRefs = collectAgentRefs(config as { model?: unknown; agent?: unknown; variant?: unknown })
  return {
    refs: [...chainRefs, ...agentRefs, ...builtinRefs],
    agentRefs,
    config,
    problems,
    fatal: false,
  }
}

/** 跑一次判据 ⇒ 报告 */
export async function runCheck(opts: CheckOptions = {}): Promise<CheckReport> {
  const mode = opts.mode ?? "live"
  const notes: string[] = []
  const paths = confPaths()
  const { refs, problems, fatal, config: opencodeConfig } = loadRefs()
  notes.push(...problems)
  if (fatal) {
    return {
      ok: false,
      exit: 2,
      mode,
      catalog: "unavailable",
      checked: 0,
      missing: [],
      unstable: [],
      variantIssues: [],
      variantUnknown: [],
      notes,
    }
  }

  // 变体声明（离线可判）—— ⚠ **对全部引用判**（链候选 / 内置链同样能 pin 变体）
  // ⚠ `opencodeConfig` = 已解析的 opencode.jsonc（`loadRefs` 已解析过 ⇒ 不重复读盘）
  const variants = checkVariants(refs, opencodeConfig)

  let missing: ModelRef[] = []
  let unstable: ModelRef[] = []
  let catalogState: CheckReport["catalog"] = "ok"

  if (mode === "verified") {
    const list = readVerified(paths.verified)
    if (!list) {
      notes.push(`已核验清单缺失或损坏：${paths.verified} ⇒ 不可判定（用 \`--refresh\` 生成）`)
      return {
        ok: false,
        exit: 2,
        mode,
        catalog: "unavailable",
        checked: refs.length,
        missing: [],
        unstable: [],
        variantIssues: variants.issues,
        variantUnknown: variants.unknown,
        notes,
      }
    }
    notes.push(
      `已核验清单：captured_at=${list.captured_at || "?"}，${list.verified.length} 条已核验 / live catalog ${list.live_catalog_count} 条（**上游下架离线不可见** ⇒ 上游漂移由 \`--mode live\` 负责）`,
    )
    missing = findUnverified(refs, list)
    // 引用集摘要核对（critic SF1）：清单是「当前引用集」的派生副本 ⇒ 引用集变了 ⇒ 清单失效
    const digest = refsDigest(refs)
    if (!list.refs_digest) {
      notes.push(
        `已核验清单**缺 refs_digest**（旧格式）⇒ 引用集是否已变**不可判** ⇒ 跑 \`--refresh\` 重新生成`,
      )
      return {
        ok: false,
        exit: 2,
        mode,
        catalog: "unavailable",
        checked: refs.length,
        missing,
        unstable: [],
        variantIssues: variants.issues,
        variantUnknown: variants.unknown,
        notes,
      }
    }
    if (list.refs_digest !== digest) {
      notes.push(
        `引用集已变（当前摘要 ${digest} ≠ 清单摘要 ${list.refs_digest}）⇒ **清单已过期** ⇒ 跑 \`--refresh\` 重新核验（否则「已核验」判定对新引用集无效）`,
      )
      return {
        ok: false,
        exit: 2,
        mode,
        catalog: "unavailable",
        checked: refs.length,
        missing,
        unstable: [],
        variantIssues: variants.issues,
        variantUnknown: variants.unknown,
        notes,
      }
    }
  } else {
    const first = await fetchCatalog(opts.bin)
    if (first.status === "unavailable") {
      notes.push(`catalog 不可判定：${first.reason}`)
      return {
        ok: false,
        exit: variants.issues.length > 0 ? 1 : 3,
        mode,
        catalog: "unavailable",
        checked: refs.length,
        missing: [],
        unstable: [],
        variantIssues: variants.issues,
        variantUnknown: variants.unknown,
        notes,
      }
    }
    // ⚠ **采样可信度自检**（critic SF2 的同源截断残余）：本地配置自己声明的模型
    //   必然在目录里 ⇒ 采样缺了它们 = **采样不可信**（实测会整体丢条目）⇒ 判不可判定。
    const untrusted = untrustedSampling(opencodeConfig, first.catalog)
    if (untrusted.length > 0) {
      notes.push(
        `采样不可信：catalog 采样缺了**本地配置声明**的模型（${untrusted.join(", ")}）⇒ 判「不可判定」而非死 id（采样整体截断）`,
      )
      return {
        ok: false,
        exit: variants.issues.length > 0 ? 1 : 3,
        mode,
        catalog: "unavailable",
        checked: refs.length,
        missing: [],
        unstable: [],
        variantIssues: variants.issues,
        variantUnknown: variants.unknown,
        notes,
      }
    }
    const missingFirst = refs.filter((r) => !first.catalog.has(`${r.providerID}/${r.id}`))
    if (missingFirst.length === 0) {
      missing = []
    } else {
      // 双采样：**两次一致且都缺** ⇒ 死 id；两次不一致 ⇒ 不可判定
      const second = await fetchCatalog(opts.bin)
      if (second.status === "unavailable") {
        notes.push(`catalog 不可判定（第二次采样失败：${second.reason}）`)
        return {
          ok: false,
          exit: variants.issues.length > 0 ? 1 : 3,
          mode,
          catalog: "unavailable",
          checked: refs.length,
          missing: [],
          unstable: [],
          variantIssues: variants.issues,
          variantUnknown: variants.unknown,
          notes,
        }
      }
      const untrusted2 = untrustedSampling(opencodeConfig, second.catalog)
      if (untrusted2.length > 0) {
        notes.push(
          `采样不可信（第二次）：catalog 采样缺了**本地配置声明**的模型（${untrusted2.join(", ")}）⇒ 判「不可判定」而非死 id`,
        )
        return {
          ok: false,
          exit: variants.issues.length > 0 ? 1 : 3,
          mode,
          catalog: "unavailable",
          checked: refs.length,
          missing: [],
          unstable: [],
          variantIssues: variants.issues,
          variantUnknown: variants.unknown,
          notes,
        }
      }
      if (!sameCatalog(first.catalog, second.catalog)) {
        catalogState = "unstable"
        notes.push(
          `两次采样的 catalog 不一致（${first.catalog.size} vs ${second.catalog.size} 条）⇒ 判「不可判定」而非死 id`,
        )
        unstable = missingFirst
        missing = []
      } else {
        // 体量护栏（critic SF2 ②）：两次**一致**但条数明显偏小 ⇒ 疑似同源截断
        const prev = readVerified(paths.verified)
        const baseline = prev?.live_catalog_count ?? 0
        if (baseline > 0 && first.catalog.size < baseline * 0.9) {
          catalogState = "unstable"
          notes.push(
            `两次采样一致但条数明显偏小（${first.catalog.size} vs 清单记录的 ${baseline} 条，<90%）⇒ 疑似同源截断 ⇒ 判「不可判定」而非死 id`,
          )
          unstable = missingFirst
          missing = []
        } else {
          missing = missingFirst
          notes.push(
            `判死 id（两次采样一致且都缺，且采样通过可信度自检）⚠ **同源截断仍可能** ⇒ 从链里删 id 前建议用 \`scripts/probe-models.sh\` 实跑复核（判死 id 会驱动不可逆编辑）`,
          )
        }
      }
    }
  }

  // 退出码优先级：确定性 FAIL（1） > 不可判定（3） > 通过（0）
  const exit = missing.length > 0 || variants.issues.length > 0 ? 1 : unstable.length > 0 || catalogState === "unavailable" ? 3 : 0
  return {
    // ⚠ **ok ≡ (exit === 0)** —— 「不可判定」不是「通过」⇒ 机器消费方不得把 ok:true 当通过
    ok: exit === 0,
    exit,
    mode,
    catalog: catalogState,
    checked: refs.length,
    missing,
    unstable,
    variantIssues: variants.issues,
    variantUnknown: variants.unknown,
    notes,
  }
}

/**
 * 刷新已核验清单：查 live catalog ⇒ **全部引用都活着才写**。
 *
 * ⚠ 有死 id ⇒ **不写**（写了就是把死 id 登记成「已核验」⇒ 守卫失效）⇒ 退 1 并点名。
 * ⚠ **必需配置缺失/损坏 ⇒ 退 2 且不写**（否则会把正常清单覆盖成空清单 ⇒ 守卫静默失效）。
 * ⚠ **采样不一致 ⇒ 退 3 且不写**（半截目录写进清单 = 假「已核验」）。
 */
export async function refreshVerified(opts: { bin?: string; file?: string } = {}): Promise<{
  ok: boolean
  exit: number
  reason?: string
  dead?: string[]
  count?: number
  catalogCount?: number
}> {
  const file = opts.file ?? confPaths().verified
  // ① 先判配置（**先于**任何写操作）⇒ 必需配置坏 ⇒ 退 2，不写
  const { refs, problems, fatal, config } = loadRefs()
  if (fatal) {
    return { ok: false, exit: 2, reason: `配置不可用 ⇒ **不写清单**：${problems.join("；")}` }
  }
  // ② 再取 catalog（两次一致 + 采样可信才采信）
  const first = await fetchCatalog(opts.bin)
  if (first.status === "unavailable") return { ok: false, exit: 3, reason: first.reason }
  const second = await fetchCatalog(opts.bin)
  if (second.status === "unavailable") return { ok: false, exit: 3, reason: `第二次采样失败：${second.reason}` }
  if (!sameCatalog(first.catalog, second.catalog)) {
    return {
      ok: false,
      exit: 3,
      reason: `两次采样不一致（${first.catalog.size} vs ${second.catalog.size} 条）⇒ 拒绝写入（防止半截目录写进清单）`,
    }
  }
  // 采样可信度自检：本地配置声明的模型必然在目录里 ⇒ 缺了它们 = 采样整体截断 ⇒ 不写
  const untrusted = untrustedSampling(config, first.catalog)
  if (untrusted.length > 0) {
    return {
      ok: false,
      exit: 3,
      reason: `采样不可信：缺了本地配置声明的模型（${untrusted.join(", ")}）⇒ 拒绝写入（采样整体截断）`,
    }
  }
  // ③ 死 id ⇒ 不写
  const dead = refs
    .filter((r) => !first.catalog.has(`${r.providerID}/${r.id}`))
    .map((r) => `${r.source}: ${r.providerID}/${r.id}`)
  if (dead.length > 0) {
    return {
      ok: false,
      exit: 1,
      reason: "下列 id 不在 live catalog 里 ⇒ **不写清单**（死 id 进不了配置）",
      dead,
    }
  }
  const verified = [...new Set(refs.map((r) => `${r.providerID}/${r.id}`))]
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(
    file,
    formatVerified(verified, new Date().toISOString().slice(0, 10), first.catalog.size, refsDigest(refs)),
    "utf8",
  )
  return { ok: true, exit: 0, count: verified.length, catalogCount: first.catalog.size }
}

// ── CLI ──────────────────────────────────────────────────────────────────────

function usage(msg: string): never {
  process.stderr.write(`${msg}\n`)
  process.stderr.write(
    "用法：bun scripts/model-catalog-check.ts [--mode live|verified] [--refresh] [--json]\n" +
      "  --mode live      （默认）判据源 = live catalog（`opencode models`）\n" +
      "  --mode verified  判据源 = 仓内已核验清单（离线、确定性）\n" +
      "  --refresh        查 live catalog 并写回已核验清单（有死 id ⇒ 不写、退 1）\n" +
      "  --json           机器可读报告（stdout）；人读摘要走 stderr\n",
  )
  process.exit(2)
}

export function formatReport(report: CheckReport): string {
  const lines: string[] = []
  const live = report.mode === "live"
  // ⚠ **verified 模式的 `missing` = 「未被核验」**（≠ 死 id）⇒ 措辞必须分开
  lines.push(
    live
      ? `catalog：${report.catalog}　判定引用数：${report.checked}　死 id：${report.missing.length}　不可判定：${report.unstable.length}　变体未声明：${report.variantIssues.length}`
      : `已核验清单：${report.catalog}　判定引用数：${report.checked}　未被核验：${report.missing.length}　不可判定：${report.unstable.length}　变体未声明：${report.variantIssues.length}`,
  )
  for (const m of report.missing) {
    lines.push(
      live
        ? `  ✗ 死 id  ${m.source}：${m.providerID}/${m.id}　（不在 catalog ⇒ 解析期硬失败，降级接不住）`
        : `  ✗ 未被核验  ${m.source}：${m.providerID}/${m.id}　（不在已核验清单里 ⇒ 该 id 未经 catalog 存活核验；跑 \`--mode live\` 确认它现在是否还活着）`,
    )
  }
  for (const u of report.unstable) {
    lines.push(`  ? 不可判定  ${u.source}：${u.providerID}/${u.id}　（采样不一致 ⇒ 不可判死 id）`)
  }
  for (const v of report.variantIssues) {
    lines.push(`  ✗ 变体未声明  ${v.source}：${v.providerID}/${v.id}#${v.variant}　（${v.reason}）`)
  }
  for (const v of report.variantUnknown) {
    lines.push(`  ? 变体不可判  ${v.source}：${v.providerID}/${v.id}#${v.variant}　（${v.reason}）`)
  }
  for (const n of report.notes) lines.push(`  ! ${n}`)
  lines.push(
    report.exit === 0
      ? live
        ? "PASS：全部可判引用都在 live catalog 里（**目录有 ≠ 能用** ⇒ 实跑可用性另见 scripts/probe-models.sh）"
        : "PASS：当前引用均被已核验清单覆盖（**清单是快照** ⇒ 上游下架离线不可见 ⇒ 漂移由 `--mode live` 负责）"
      : report.exit === 1
        ? live
          ? `FAIL：${report.missing.length} 个死 id / ${report.variantIssues.length} 个未声明变体`
          : `FAIL：${report.missing.length} 个引用未被核验 / ${report.variantIssues.length} 个未声明变体`
        : report.exit === 3
          ? "不可判定（exit 3）：catalog 取不到或采样不稳定 ⇒ **不是通过**"
          : "用法/配置错（exit 2）",
  )
  return lines.join("\n")
}

if (import.meta.main) {
  let json = false
  let mode: "live" | "verified" = "live"
  let refresh = false
  const argv = process.argv.slice(2)
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg === "--json") json = true
    else if (arg === "--mode" || arg.startsWith("--mode=")) {
      const v = arg === "--mode" ? argv[++i] : arg.slice("--mode=".length)
      if (v !== "live" && v !== "verified") usage(`--mode 只接受 live|verified（收到 ${v}）`)
      mode = v
    } else if (arg === "--refresh") refresh = true
    else usage(`未知参数：${arg}`)
  }

  if (refresh) {
    const r = await refreshVerified()
    if (r.ok) {
      const msg = `已核验清单已刷新：${r.count} 条引用（live catalog ${r.catalogCount} 条）→ ${confPaths().verified}`
      if (json)
        process.stdout.write(
          JSON.stringify({ ok: true, exit: 0, count: r.count, catalog_count: r.catalogCount, verified: confPaths().verified }, null, 2) + "\n",
        )
      process.stderr.write(msg + "\n")
      process.exit(0)
    }
    if (json) process.stdout.write(JSON.stringify({ ok: false, exit: r.exit, reason: r.reason, dead: r.dead ?? [] }, null, 2) + "\n")
    process.stderr.write(`刷新失败（exit ${r.exit}）：${r.reason}\n`)
    for (const d of r.dead ?? []) process.stderr.write(`  ✗ ${d}\n`)
    process.exit(r.exit)
  }

  const report = await runCheck({ mode })
  if (json) process.stdout.write(JSON.stringify(report, null, 2) + "\n")
  process.stderr.write(formatReport(report) + "\n")
  process.exit(report.exit)
}
