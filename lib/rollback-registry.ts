/**
 * rollback-registry —— **机制登记表**的一致性判据（L2 强制化的纯逻辑层）
 *
 * ## 它回答什么
 *
 * 「回滚可达性」从**约定**（有人记得写清单）变成**机制**（忘了就红）时，必须能回答：
 * ① **该有的清单在不在**（M1：ADR 全集 == registry 覆盖集）；
 * ② **指针指得对不对**（M2 / M8：存在 + ∈ 决策记录闭集 + `active` 还要 == 清单的 `adr`）；
 * ③ **豁免 / 欠账是不是合法的**（M3 / M7：闭集 + 证据 / 逐机制债指针 + 在跑锚点）；
 * ④ **清单本身是不是空壳**（M5：`find ≠ replace`、验证命令不得是 `true` 之类、证据不得自证）；
 * ⑤ **证据还新鲜吗**（V8：`last_drill` 的形状 + 内容比对）。
 *
 * ## 判据来源
 *
 * `docs/adr/ADR-rollback-manifest-enforcement.md`（L2 强制化 ADR）的 **M1–M9 / V1–V14**。
 * 本文件是**判据的可执行形态**；ADR 是**决策真源**（两处不得各说一半 ⇒ 口径冲突回 ADR）。
 *
 * ## 设计要点
 *
 * - **fail-closed**：registry 缺失 / schema 非法 ⇒ 抛（不静默当空集 ⇒「删掉 registry = 全部豁免」不成立）。
 * - **零成本**：只读文件 + 内存比较；**不 spawn 进程**、不跑 drill、不 clone。
 * - **git 依赖可插拔**：V8 的「内容比对」需要 `git show <sha>:<path>` ⇒ 由调用方注入
 *   `readAt(sha, rel)`；**未注入时只判形状**（形状红、内容比对判不了 ⇒ 如实登记，不假装）。
 */
import { createHash } from "node:crypto"
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import path from "node:path"

import { DEFAULT_VERIFY, normRel, parseManifest, type Manifest } from "./rollback-drill.ts"

/**
 * registry 里的状态（ADR D1）。
 *
 * ⚠ `proving` 是**过渡态**：「机制已落地、清单已写、**演练证据待回填**」。
 * 它解决**自举死锁**：机制落地的那个 commit 里，条目无法同时满足
 * 「`declared` 的 watch 路径尚不存在」与「`active` 的演练证据已回填」
 * （证据只能由**已提交**的清单跑出来 ⇒ 必然晚一个 commit）⇒ 没有过渡态就永远转不了 `active`。
 */
export type RegistryState = "declared" | "unmanifested" | "proving" | "active" | "retired" | "exempt"

export const REGISTRY_STATES: readonly RegistryState[] = [
  "declared",
  "unmanifested",
  "proving",
  "active",
  "retired",
  "exempt",
]

/** 豁免类闭集（ADR D2 / M3）—— 闭集之外的值一律红（不发明新理由）。 */
export const EXEMPT_CLASSES = [
  "no-mechanism",
  "one-way",
  "not-implemented",
  "superseded",
  "no-single-baseline",
] as const

/** 决策记录闭集（ADR D2 / M8）—— ADR 或验收报告。 */
export const DECISION_RECORD_ROOTS = ["docs/adr", ".rddf/reviews"] as const

/** registry 文件位置（相对仓库根）。 */
export const REGISTRY_PATH = ".rddf/rollback/registry.json"
/** 清单目录（相对仓库根）。 */
export const ROLLBACK_DIR = ".rddf/rollback/"
/** 债指针目录（相对仓库根）—— 每个 `unmanifested` 机制一个文件。 */
export const PENDING_DIR = ".rddf/rollback/pending/"

// ── M10 / V18：`proving` 债务的结构化形状（ADR D5b）────────────────────────

/** `proving_debt.kind` 闭集 —— 之外的值一律红（不发明新分类）。 */
export const PROVING_DEBT_KINDS = ["bootstrap", "upstream_consumer", "interlocked"] as const
export type ProvingDebtKind = (typeof PROVING_DEBT_KINDS)[number]

/** **长期债**的两种 `kind`（进当期评审名单）；`bootstrap` 是当期自举，不进名单。 */
export type ProvingLongTermKind = "upstream_consumer" | "interlocked"

/** `close_conditions` 的取值**全集**（= 各 kind 允许集的并集）。 */
export const PROVING_CLOSE_CONDITIONS = ["upstream_retired", "adr_decision", "drill_pass"] as const

/**
 * `close_conditions` 的**逐 kind 允许集**（ADR D5b 的判别联合）。
 *
 * ⚠ **为什么不能只用一个全集判「越界」**：`upstream_consumer` 的允许集是
 *   `{upstream_retired, adr_decision}` —— 若拿全集 `{upstream_retired, adr_decision, drill_pass}`
 *   去判，`["upstream_retired","drill_pass"]` 会**零报错通过** ⇒ 跨 kind 子集渗透（假绿）。
 *   ⇒ 越界判定必须**按 kind 取子集**。
 */
export const PROVING_CLOSE_CONDITIONS_BY_KIND: Record<ProvingDebtKind, readonly string[]> = {
  upstream_consumer: ["upstream_retired", "adr_decision"],
  interlocked: ["adr_decision"],
  bootstrap: ["drill_pass"],
}

/** 评审真源（**architect 写面**；builder 技术上可写、流程上不得动）。 */
export const PROVING_REVIEW_PATH = ".rddf/reviews/rollback-proving-review.md"

/**
 * `proving_debt` 的**键集闭集** —— 未知字段 ⇒ 红。
 *
 * ⚠ 为什么闭集：字段拼错（如 `retirement_require`）若被静默忽略 ⇒ 债务登记「看着齐了」，
 *   而机器判不到 ⇒ 假绿。
 */
const PROVING_DEBT_KEYS: ReadonlySet<string> = new Set([
  "kind",
  "review_epoch",
  "close_conditions",
  "retirement_requires",
  "evidence",
  "since",
])

/**
 * `proving` 条目的**结构化债务**（M10）—— `state=proving` 必填。
 *
 * ⚠ **唯一真源 = `registry.json`**；`.rddf/reviews/rollback-proving-review.md` 是评审真源，
 *   registry 里的 `review_epoch` 只是它的**投影**（三方须精确相等）。
 */
export interface ProvingDebt {
  kind: ProvingDebtKind
  /** 当期评审 epoch（= `registry.proving_review_epoch` = 评审文件所载 N，三方精确相等）。 */
  review_epoch: number
  /** 关闭凭据的**声明集合**（机器只判形状，不作机器旁路）。 */
  close_conditions: string[]
  /** 上游依赖（registry `mechanism` 名；跨条目成 DAG）。仅 `upstream_consumer` 可带且必填。 */
  retirement_requires?: string[]
  /** 归一化相对路径的**普通文件**（人读叙事；不得自证）。 */
  evidence?: string
  /** 首次挂债日期（`YYYY-MM-DD`）。仅 `bootstrap` 可带且必填。 */
  since?: string
}

export interface RegistryEntry {
  mechanism: string
  adr_primary: string
  adr_related?: string[]
  state: RegistryState
  /**
   * `declared` ⇒ 未来路径（机制**未**落地）；
   * `unmanifested` / `proving` ⇒ 当前已存在的路径（机制在跑的锚点）。
   */
  watch?: string[]
  /** 仅 `unmanifested` 必填：逐机制债指针（必须 = `pending/<mechanism>.md`）。 */
  pending_backlog?: string
  /**
   * **该机制所属清单**的文件名（`.rddf/rollback/<name>.json`）—— `active` / `proving` 必填。
   *
   * ⚠ **多个机制可指向同一份清单**（**组清单**，ADR D1 / M1 / M2）：机制之间存在
   * **不可拆的内核耦合**时，退役必须同批 ⇒ 一份清单覆盖一组机制。
   * ⚠ 清单的 `mechanism` 字段 = **组名**（不是某个成员的机制名）。
   */
  manifest_ref?: string
  exempt_class?: string
  exempt_evidence?: string
  retired_at?: string
  retired_evidence?: string
  notes?: string
  /**
   * **结构化债务**（M10 / V18）—— `state=proving` **必填**；非 `proving` 态**不得残留**。
   *
   * ⚠ 形状（唯一真源 = 本字段；旧债文件的对象数组形状**不兼容**）见 `ProvingDebt`。
   */
  proving_debt?: ProvingDebt
}

export interface RegistryFile {
  version: 1
  entries: RegistryEntry[]
  /** V12：`verify.commands` 的**闭集**白名单（缺省空 ⇒ 只有 `DEFAULT_VERIFY` 合法）。 */
  verify_allowlist?: string[][]
  /**
   * M10 / V18：**评审周期 epoch 的投影**（真源 = `.rddf/reviews/rollback-proving-review.md`）。
   *
   * ⚠ 缺省按 `0`（= 无评审记录）；出现则须为 ≥1 整数（`parseRegistry` 判）。
   */
  proving_review_epoch?: number
}

export class RegistryError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

export interface RegistryProblem {
  /** 判据编号（M1…M8 / V8 / V10 …）—— 报错必须指向**判据**，不是「顺带红了别的」。 */
  code: string
  mechanism: string
  detail: string
}

export interface RegistryCheckResult {
  problems: RegistryProblem[]
  /** 五态计数（V11：退化可见性）。 */
  census: Record<RegistryState, number>
}

/** 解析并校验 registry（schema 非法 ⇒ 抛；fail-closed）。 */
export function parseRegistry(raw: string): RegistryFile {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (e: any) {
    throw new RegistryError("schema_invalid", `registry 不是合法 JSON：${e?.message ?? e}`)
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new RegistryError("schema_invalid", "registry 必须是 JSON 对象")
  }
  const r = parsed as Record<string, unknown>
  if (r.version !== 1) throw new RegistryError("schema_invalid", `registry.version 必须是 1（实际 ${JSON.stringify(r.version)}）`)
  if (!Array.isArray(r.entries)) throw new RegistryError("schema_invalid", "registry.entries 必须是数组")
  // V12：verify_allowlist 形状（闭集白名单；可选）
  let verifyAllowlist: string[][] | undefined
  if (r.verify_allowlist !== undefined) {
    if (!Array.isArray(r.verify_allowlist)) {
      throw new RegistryError("schema_invalid", "registry.verify_allowlist 必须是数组")
    }
    for (const [i, c] of r.verify_allowlist.entries()) {
      if (!Array.isArray(c) || c.length === 0 || c.some((x) => typeof x !== "string" || x.length === 0)) {
        throw new RegistryError("schema_invalid", `registry.verify_allowlist[${i}] 必须是非空字符串数组`)
      }
    }
    verifyAllowlist = r.verify_allowlist as string[][]
  }
  // M10 / V18：顶层 `proving_review_epoch`（评审真源的**投影**）—— 出现则须为 ≥1 整数。
  // ⚠ 缺省**不出现**（判据侧按 0 = 无评审记录处理）；显式写 `0` 是非法值（不是「缺省」的写法）。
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
  const entries: RegistryEntry[] = []
  const seen = new Set<string>()
  for (const [i, raw2] of r.entries.entries()) {
    if (!raw2 || typeof raw2 !== "object" || Array.isArray(raw2)) {
      throw new RegistryError("schema_invalid", `entries[${i}] 必须是对象`)
    }
    const e = raw2 as Record<string, unknown>
    if (typeof e.mechanism !== "string" || e.mechanism.length === 0) {
      throw new RegistryError("schema_invalid", `entries[${i}].mechanism 必须是非空字符串`)
    }
    if (seen.has(e.mechanism)) throw new RegistryError("schema_invalid", `mechanism 重复：${e.mechanism}`)
    seen.add(e.mechanism)
    if (typeof e.adr_primary !== "string" || e.adr_primary.length === 0) {
      throw new RegistryError("schema_invalid", `entries[${i}].adr_primary 必须是非空字符串`)
    }
    if (!REGISTRY_STATES.includes(e.state as RegistryState)) {
      throw new RegistryError("schema_invalid", `entries[${i}].state 非法：${JSON.stringify(e.state)}（闭集：${REGISTRY_STATES.join(" | ")}）`)
    }
    if (e.adr_related !== undefined && !Array.isArray(e.adr_related)) {
      throw new RegistryError("schema_invalid", `entries[${i}].adr_related 必须是数组`)
    }
    if (e.watch !== undefined && !Array.isArray(e.watch)) {
      throw new RegistryError("schema_invalid", `entries[${i}].watch 必须是数组`)
    }
    entries.push(e as unknown as RegistryEntry)
  }
  return {
    version: 1,
    entries,
    ...(verifyAllowlist !== undefined ? { verify_allowlist: verifyAllowlist } : {}),
    ...(provingEpoch !== undefined ? { proving_review_epoch: provingEpoch } : {}),
  }
}

const isSha = (s: unknown): boolean => typeof s === "string" && /^[0-9a-f]{40}$/.test(s)
const isDate = (s: unknown): boolean => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s)

/** 去掉 `last_drill` 后的清单内容（V8 的内容比对要排除它，否则自指回归）。 */
export function stripLastDrill(m: unknown): unknown {
  if (!m || typeof m !== "object" || Array.isArray(m)) return m
  const c = { ...(m as Record<string, unknown>) }
  delete c.last_drill
  return c
}

/**
 * **规范化**：递归排序对象的 key（数组**保持原序** —— `edits[]` 的顺序是语义的一部分）。
 *
 * ⚠ 键序**不是**实质改动 ⇒ 规范化后哈希与键序无关 ⇒ 重排 key 不会误判「清单变过」。
 */
function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (value && typeof value === "object") {
    const src = value as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const k of Object.keys(src).sort()) out[k] = canonicalize(src[k])
    return out
  }
  return value
}

/**
 * 清单（**去掉 `last_drill`**）的规范内容哈希 —— V8 的判据形态。
 *
 * 为什么用哈希而不是 `git show <sha>:<file>`：后者的谓词是「该 commit 处的清单内容 == 当前内容」，
 * 哈希给的是**同一谓词**（内容是否变过）却**不依赖 git 历史** ⇒ 零 git、零成本、不占真实仓预算。
 * ⚠ 哈希**排除 `last_drill` 字段** ⇒ 回填证据本身不会改变哈希（无自指回归）。
 * ⚠ 哈希**规范化后**（递归排序 key）计算 ⇒ 键序无关（ADR D7 / V8）。
 */
export function contentHash(manifest: unknown): string {
  const canonical = JSON.stringify(canonicalize(stripLastDrill(manifest)))
  return createHash("sha256").update(canonical).digest("hex")
}

function listDir(root: string, rel: string): string[] {
  const abs = path.join(root, rel)
  if (!existsSync(abs)) return []
  return readdirSync(abs).filter((f) => !f.startsWith("."))
}

export interface CheckOptions {
  /**
   * 读取**某个 commit 处**的文件内容（V8 的**可选** git 侧交叉核对）。
   *
   * ⚠ **不注入也不影响 V8 的判定** —— 主判据是**内容哈希**（不依赖 git）⇒
   *   未注入时**照判**（不再 fail-open）；注入时额外核对「`sha` 处的内容 == 当前内容」
   *   （补上「`sha` 与哈希各说各话」的那个窗口，见 ADR U10②）。
   */
  readAt?: (sha: string, rel: string) => string | null
}

// ── M10 / V18：评审真源的解析（周期面）──────────────────────────────────

/** 合法**日历日期**（`2026-13-01` / `2026-02-30` 之类 ⇒ false）。 */
export function isCalendarDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const [y, m, d] = s.split("-").map(Number)
  if (m < 1 || m > 12 || d < 1) return false
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

export interface ProvingReview {
  /** 当期评审 epoch（N ≥ 1）。 */
  epoch: number
  /** 当期评审日期（合法日历日期）。 */
  date: string
  /** 当期**长期债名单**（机制名 → kind）。 */
  members: Map<string, ProvingLongTermKind>
}

/**
 * 解析评审真源 `.rddf/reviews/rollback-proving-review.md`（M10 / V18）。
 *
 * 判据（ADR D5b）：
 * - **恰好 1 个** `<!-- proving-review-epoch: <N> -->`（N ≥ 1 整数）；
 * - **恰好 1 个** `<!-- proving-review-date: YYYY-MM-DD -->`（合法日历日期）；
 * - 名单逐行 `- <mechanism> <kind>`（**恰好两个 token**；kind ∈ {`upstream_consumer`, `interlocked`}；
 *   `bootstrap` 出现在名单 ⇒ 红 —— bootstrap 只能当期）；
 * - 机制在名单内不重复；
 * - 容忍：空行、标题行（`#` 开头）、HTML 注释行；行尾空白与 CRLF 归一。
 *
 * ⚠ 非法 ⇒ 抛 `RegistryError`（由调用方转成 `M10` problem —— **不**让整个 registry 不可判）。
 */
export function parseProvingReview(raw: string): ProvingReview {
  const norm = raw.replace(/\r\n/g, "\n")
  const epochs = [...norm.matchAll(/<!--\s*proving-review-epoch:\s*([^\s>]+)\s*-->/g)].map((m) => m[1]!)
  if (epochs.length !== 1) {
    throw new RegistryError(
      "schema_invalid",
      `评审真源的 proving-review-epoch 注释必须恰好 1 个（实际 ${epochs.length} 个）`,
    )
  }
  const epoch = Number(epochs[0])
  if (!/^\d+$/.test(epochs[0]!) || !Number.isInteger(epoch) || epoch < 1) {
    throw new RegistryError(
      "schema_invalid",
      `评审真源的 proving-review-epoch 必须是 ≥1 的十进制整数（实际 ${epochs[0]}）`,
    )
  }
  const dates = [...norm.matchAll(/<!--\s*proving-review-date:\s*([^\s>]+)\s*-->/g)].map((m) => m[1]!)
  if (dates.length !== 1) {
    throw new RegistryError(
      "schema_invalid",
      `评审真源的 proving-review-date 注释必须恰好 1 个（实际 ${dates.length} 个）`,
    )
  }
  if (!isCalendarDate(dates[0]!)) {
    throw new RegistryError(
      "schema_invalid",
      `评审真源的 proving-review-date 必须是合法日历日期（实际 ${dates[0]}）`,
    )
  }
  const members = new Map<string, ProvingLongTermKind>()
  for (const line of norm.split("\n")) {
    const t = line.trim()
    if (t === "") continue
    if (t.startsWith("#")) continue // 标题行
    if (t.startsWith("<!--")) continue // HTML 注释行
    const m = /^-\s+(\S+)\s+(\S+)\s*$/.exec(t)
    if (!m) {
      throw new RegistryError(
        "schema_invalid",
        `评审真源的名单行格式非法（须为 "- <mechanism> <kind>"）：${t}`,
      )
    }
    const mechanism = m[1]!
    const kind = m[2]!
    if (kind !== "upstream_consumer" && kind !== "interlocked") {
      throw new RegistryError(
        "schema_invalid",
        `评审真源的名单 kind 非法：${kind}（闭集：upstream_consumer | interlocked；bootstrap 只允许当期，不进名单）`,
      )
    }
    if (members.has(mechanism)) {
      throw new RegistryError("schema_invalid", `评审真源的名单机制重复：${mechanism}`)
    }
    members.set(mechanism, kind)
  }
  return { epoch, date: dates[0]!, members }
}

export function checkRegistry(root: string, reg: RegistryFile, opts: CheckOptions = {}): RegistryCheckResult {
  const problems: RegistryProblem[] = []
  const census: Record<RegistryState, number> = {
    declared: 0,
    unmanifested: 0,
    proving: 0,
    active: 0,
    retired: 0,
    exempt: 0,
  }
  const abs = (rel: string) => path.join(root, rel)
  const exists = (rel: string) => existsSync(abs(rel))
  const read = (rel: string) => readFileSync(abs(rel), "utf8")

  /**
   * V8 的证据检查（`active` ⇒ 证据必填；`proving` ⇒ 证据可缺失，但**一旦存在就必须新鲜**）。
   *
   * 判据形态 = **内容比对**（去掉 `last_drill` 后算哈希）⇒ 零 git、零成本、不占真实仓预算。
   * ⚠ 「sha 之后是否实质改过」用**提交号**比对会**自指回归**（回填 sha 本身要再提交 ⇒ 永远「晚于」）。
   */
  const checkDrillEvidence = (
    mechanism: string,
    rel: string,
    ldObj: Record<string, unknown>,
    o: CheckOptions,
    out: RegistryProblem[],
  ): void => {
    if (!isSha(ldObj.sha)) out.push({ code: "V8", mechanism, detail: `last_drill.sha 形状非法：${String(ldObj.sha)}` })
    if (!isDate(ldObj.at)) out.push({ code: "V8", mechanism, detail: `last_drill.at 形状非法：${String(ldObj.at)}` })
    if (ldObj.result !== "pass") {
      out.push({ code: "V8", mechanism, detail: `last_drill.result 非 pass：${String(ldObj.result)}` })
    }
    const nowHash = contentHash(JSON.parse(read(rel)))
    const recorded = ldObj.content_hash
    if (typeof recorded !== "string" || recorded.length !== 64) {
      out.push({ code: "V8", mechanism, detail: "last_drill 缺 content_hash（V8 的判据字段）" })
    } else if (recorded !== nowHash) {
      out.push({
        code: "V8",
        mechanism,
        detail: `清单在 last_drill（sha ${String(ldObj.sha).slice(0, 8)}）之后被实质改动过 ⇒ 须同批重跑 drill 并回填 last_drill`,
      })
    }
    // 可选：git 侧的历史比对（调用方注入时才有；未注入 ⇒ 不假装判过）
    if (o.readAt && isSha(ldObj.sha)) {
      const at = o.readAt(ldObj.sha as string, rel)
      if (at === null) {
        out.push({ code: "V8", mechanism, detail: `无法读取 ${ldObj.sha} 处的清单（该提交可能不含此文件）` })
      } else {
        const before = stripLastDrill(JSON.parse(at))
        const now = stripLastDrill(JSON.parse(read(rel)))
        if (JSON.stringify(before) !== JSON.stringify(now)) {
          out.push({
            code: "V8",
            mechanism,
            detail: `清单在 last_drill.sha（${String(ldObj.sha).slice(0, 8)}）之后被实质改动过 ⇒ 须同批重跑 drill 并回填 sha`,
          })
        }
      }
    }
  }

  const manifestFiles = listDir(root, ROLLBACK_DIR).filter((f) => f.endsWith(".json") && f !== "registry.json")
  const manifests = new Map<string, { rel: string; m: Manifest }>()
  for (const f of manifestFiles) {
    const rel = `${ROLLBACK_DIR}${f}`
    try {
      manifests.set(f.replace(/\.json$/, ""), { rel, m: parseManifest(read(rel)) })
    } catch (e: any) {
      problems.push({ code: "manifest_invalid", mechanism: f, detail: `清单解析失败：${e?.message ?? e}` })
    }
  }

  // ── M8：指针闭集（全部状态）───────────────────────────────────────────────
  const inDecisionClosure = (rel: string): boolean => {
    if (!rel.endsWith(".md")) return false
    if (rel.startsWith("docs/adr/")) return true
    if (rel.startsWith(".rddf/reviews/") && rel.endsWith("-verify.md")) return true
    return false
  }
  for (const e of reg.entries) {
    census[e.state] = (census[e.state] ?? 0) + 1
    if (!exists(e.adr_primary)) {
      problems.push({ code: "M8", mechanism: e.mechanism, detail: `adr_primary 不存在：${e.adr_primary}` })
    } else if (!inDecisionClosure(e.adr_primary)) {
      problems.push({
        code: "M8",
        mechanism: e.mechanism,
        detail: `adr_primary 不在决策记录闭集内（${DECISION_RECORD_ROOTS.join(" / ")}）：${e.adr_primary}`,
      })
    }
    // M5：豁免证据不得自证
    if (e.exempt_evidence && (e.exempt_evidence === e.adr_primary || e.exempt_evidence === REGISTRY_PATH)) {
      problems.push({ code: "M5", mechanism: e.mechanism, detail: "exempt_evidence 指向自身（自证不算证据）" })
    }
    // M7：债指针只属 `unmanifested`（全状态卫生 —— 其它状态挂着它 ⇒ 表态与状态不一致）
    if (e.pending_backlog && e.state !== "unmanifested") {
      problems.push({
        code: "M7",
        mechanism: e.mechanism,
        detail: `pending_backlog 只属 unmanifested（当前 state=${e.state}）`,
      })
    }
  }

  // ── M1：ADR 全集 == registry 覆盖集（只统计 docs/adr/ 的 adr_primary）────────
  const adrFiles = listDir(root, "docs/adr").filter((f) => f.endsWith(".md")).map((f) => `docs/adr/${f}`)
  const covered = new Set(reg.entries.filter((e) => e.adr_primary.startsWith("docs/adr/")).map((e) => e.adr_primary))
  for (const a of adrFiles) {
    if (!covered.has(a)) problems.push({ code: "M1", mechanism: a, detail: "ADR 未被 registry 覆盖（沉默 = 违规）" })
  }
  for (const c of covered) {
    if (!adrFiles.includes(c)) problems.push({ code: "M1", mechanism: c, detail: "registry 指向的 ADR 不存在" })
  }

  // ── M1（第二子句）：清单文件集合 == {active ∪ proving 条目的 manifest_ref}（去重）────
  //   组清单 ⇒ 多条机制指向同一份清单 ⇒ 集合比对按**去重后的引用集**；
  //   反向：每个 active/proving 条目必须有 manifest_ref 指向**存在的**清单文件。
  const referenced = new Set<string>()
  for (const e of reg.entries) {
    if (e.state !== "active" && e.state !== "proving") continue
    if (!e.manifest_ref) {
      problems.push({
        code: "M1",
        mechanism: e.mechanism,
        detail: `${e.state} 条目缺 manifest_ref（须指向存在的清单文件）`,
      })
      continue
    }
    if (!manifests.has(e.manifest_ref)) {
      problems.push({
        code: "M1",
        mechanism: e.mechanism,
        detail: `manifest_ref 指向不存在的清单：${e.manifest_ref}`,
      })
      continue
    }
    referenced.add(e.manifest_ref)
  }
  for (const name of manifests.keys()) {
    if (!referenced.has(name)) {
      problems.push({
        code: "M1",
        mechanism: name,
        detail: "清单文件存在但无 active/proving 条目指向它（孤儿清单）",
      })
    }
    // V15：清单的 mechanism == 文件名（组清单的 mechanism = 组名）
    const mm = manifests.get(name)!
    if (mm.m.mechanism !== name) {
      problems.push({
        code: "M1",
        mechanism: name,
        detail: `清单的 mechanism（${mm.m.mechanism}）!= 文件名（${name}）`,
      })
    }
  }

  // ── M2（集合相等 · 双向）：清单**声明**的决策记录集合 == 指向它的条目的 adr_primary 集 ──
  const declaredAdrs = (name: string): Set<string> => {
    const m = manifests.get(name)!.m
    return new Set([m.adr, ...(m.adr_related ?? [])].filter((x): x is string => typeof x === "string"))
  }
  for (const name of manifests.keys()) {
    const pointing = reg.entries.filter(
      (e) => e.manifest_ref === name && (e.state === "active" || e.state === "proving"),
    )
    if (pointing.length === 0) continue // 孤儿清单已由 M1 报
    const declared = declaredAdrs(name)
    const pointed = new Set(pointing.map((e) => e.adr_primary))
    for (const d of declared) {
      if (!pointed.has(d)) {
        problems.push({
          code: "M2",
          mechanism: name,
          detail: `清单声明的决策记录没有条目指向它：${d}`,
        })
      }
    }
    for (const p of pointed) {
      if (!declared.has(p)) {
        problems.push({
          code: "M2",
          mechanism: name,
          detail: `条目的 adr_primary 未被清单声明：${p}`,
        })
      }
    }
  }

  // ── 逐状态判据 ──────────────────────────────────────────────────────────
  for (const e of reg.entries) {
    const manifest = e.manifest_ref ? manifests.get(e.manifest_ref) : undefined
    switch (e.state) {
      case "proving": {
        // 过渡态：清单已写、机制已落地、**演练证据待回填**
        if (!manifest) {
          problems.push({
            code: "M2",
            mechanism: e.mechanism,
            detail: "proving 条目缺清单（manifest_ref 未指向存在的清单）",
          })
          break
        }
        // M2/M9：adr_primary ∈ 该清单**声明**的决策记录集合（∈ 关系；集合相等在清单级判）
        const declared = declaredAdrs(e.manifest_ref!)
        if (!declared.has(e.adr_primary)) {
          problems.push({
            code: "M2",
            mechanism: e.mechanism,
            detail: `清单未声明本机制的 adr_primary（${e.adr_primary}；清单声明：${[...declared].join(" / ") || "(无)"}）`,
          })
        }
        if (e.pending_backlog) {
          problems.push({ code: "M7", mechanism: e.mechanism, detail: "proving 已有清单 ⇒ 不得再挂债指针（债指针只属 unmanifested）" })
        }
        // 已落地 ⇒ watch 每条当前都存在
        if (!e.watch || e.watch.length === 0) {
          problems.push({ code: "M7", mechanism: e.mechanism, detail: "proving 缺 watch[]（机制在跑的锚点）" })
        } else {
          for (const w of e.watch) {
            if (!exists(w)) problems.push({ code: "M7", mechanism: e.mechanism, detail: `watch 路径不存在（机制已不在跑 ⇒ 重新定性）：${w}` })
          }
        }
        // 证据**可缺失**（这正是过渡态的含义）⇒ 但**一旦存在就必须新鲜**（V8 照判）
        const ld = (manifest.m as unknown as Record<string, unknown>).last_drill
        if (ld !== undefined) {
          checkDrillEvidence(e.mechanism, manifest.rel, ld as Record<string, unknown>, opts, problems)
        }
        break
      }
      case "active": {
        if (!manifest) {
          problems.push({
            code: "M2",
            mechanism: e.mechanism,
            detail: "active 条目缺清单（manifest_ref 未指向存在的清单）",
          })
          break
        }
        // M2：adr_primary ∈ 该清单**声明**的决策记录集合（组清单 ⇒ 逐条声明）
        const declared = declaredAdrs(e.manifest_ref!)
        if (!declared.has(e.adr_primary)) {
          problems.push({
            code: "M2",
            mechanism: e.mechanism,
            detail: `清单未声明本机制的 adr_primary（${e.adr_primary}；清单声明：${[...declared].join(" / ") || "(无)"}）`,
          })
        }
        // V8：证据形状 + 内容比对（active ⇒ 证据**必填**）
        const ld = (manifest.m as unknown as Record<string, unknown>).last_drill
        if (!ld || typeof ld !== "object") {
          problems.push({ code: "V8", mechanism: e.mechanism, detail: "清单缺 last_drill{sha,at,result}" })
          break
        }
        checkDrillEvidence(e.mechanism, manifest.rel, ld as Record<string, unknown>, opts, problems)
        break
      }
      case "unmanifested": {
        if (manifest) {
          problems.push({ code: "M7", mechanism: e.mechanism, detail: "unmanifested 条目不得有清单（写了就转 active / proving）" })
        }
        const want = `${PENDING_DIR}${e.mechanism}.md`
        if (e.pending_backlog !== want) {
          problems.push({ code: "M7", mechanism: e.mechanism, detail: `pending_backlog 必须是 ${want}（按机制命名），实际 ${String(e.pending_backlog)}` })
        } else if (!exists(want)) {
          problems.push({ code: "M7", mechanism: e.mechanism, detail: `债指针文件不存在：${want}` })
        }
        if (!e.watch || e.watch.length === 0) {
          problems.push({ code: "M7", mechanism: e.mechanism, detail: "unmanifested 缺 watch[]（机制在跑的锚点）" })
        } else {
          for (const w of e.watch) {
            if (!exists(w)) problems.push({ code: "M7", mechanism: e.mechanism, detail: `watch 路径不存在（机制已不在跑 ⇒ 重新定性）：${w}` })
          }
        }
        break
      }
      case "declared": {
        if (!e.watch || e.watch.length === 0) {
          problems.push({ code: "M4", mechanism: e.mechanism, detail: "declared 缺 watch[]（未来路径）" })
        } else {
          for (const w of e.watch) {
            if (exists(w)) {
              problems.push({ code: "M4", mechanism: e.mechanism, detail: `watch 路径已存在（实现已落地 ⇒ 必须转 active 或合法 exempt）：${w}` })
            }
          }
        }
        break
      }
      case "exempt": {
        if (manifest) {
          problems.push({ code: "M3", mechanism: e.mechanism, detail: "exempt 条目不得有清单" })
        }
        if (!e.exempt_class || !EXEMPT_CLASSES.includes(e.exempt_class as (typeof EXEMPT_CLASSES)[number])) {
          problems.push({
            code: "M3",
            mechanism: e.mechanism,
            detail: `exempt_class 非法：${String(e.exempt_class)}（闭集：${EXEMPT_CLASSES.join(" | ")}）`,
          })
        }
        if (!e.exempt_evidence) {
          problems.push({ code: "M3", mechanism: e.mechanism, detail: "exempt 缺 exempt_evidence（必须指向存在的文件）" })
        } else if (!exists(e.exempt_evidence)) {
          problems.push({ code: "M3", mechanism: e.mechanism, detail: `exempt_evidence 不存在：${e.exempt_evidence}` })
        }
        if (e.exempt_class === "not-implemented") {
          if (!e.watch || e.watch.length === 0) {
            problems.push({ code: "M3", mechanism: e.mechanism, detail: "not-implemented 缺 watch[]（未来路径）" })
          } else {
            for (const w of e.watch) {
              if (exists(w)) {
                problems.push({ code: "M3", mechanism: e.mechanism, detail: `not-implemented 的 watch 路径已存在（实现已落地）：${w}` })
              }
            }
          }
        }
        break
      }
      case "retired": {
        if (manifest) {
          problems.push({ code: "M6", mechanism: e.mechanism, detail: "retired 条目不得留清单（清单的 find 必然不匹配 ⇒ 恒红）" })
        }
        if (!isDate(e.retired_at)) {
          problems.push({ code: "M6", mechanism: e.mechanism, detail: `retired_at 形状非法：${String(e.retired_at)}` })
        }
        if (!e.retired_evidence) {
          problems.push({ code: "M6", mechanism: e.mechanism, detail: "retired 缺 retired_evidence" })
        } else if (!exists(e.retired_evidence)) {
          problems.push({ code: "M6", mechanism: e.mechanism, detail: `retired_evidence 不存在：${e.retired_evidence}` })
        }
        break
      }
    }
  }

  // ── M10 / V18：`proving` 债务结构化 + 评审周期 ──────────────────────────
  // ⚠ 判据面 = **形状 / 周期 / DAG / 证据存在**；**语义面**（评审是否真发生、依赖边是否真对应、
  //   `since` 是否伪造、手工 `proving→active` 的上游前置）⇒ **U14 人审**，机器不覆盖。
  {
    const m10 = (mechanism: string, detail: string) => problems.push({ code: "M10", mechanism, detail })
    const mechanismSet = new Set(reg.entries.map((e) => e.mechanism))
    const isPlainFile = (rel: string): boolean => {
      try {
        return statSync(abs(rel)).isFile()
      } catch {
        return false
      }
    }
    /** `evidence` 的形状判据（归一化相对路径的**普通文件**，且不得自证）。 */
    const evidenceProblem = (evidence: unknown, adrPrimary: string): string | null => {
      if (typeof evidence !== "string" || evidence.length === 0) return "evidence 必须是非空字符串"
      if (path.isAbsolute(evidence)) return `evidence 不得是绝对路径：${evidence}`
      if (evidence.split("/").some((seg) => seg === "..")) return `evidence 不得含 ".."：${evidence}`
      if (normRel(evidence) !== evidence) {
        return `evidence 必须是归一化相对路径（normRel(p)===p）：${evidence}`
      }
      const rootAbs = path.resolve(root)
      const resolved = path.resolve(root, evidence)
      if (resolved !== rootAbs && !resolved.startsWith(rootAbs + path.sep)) {
        return `evidence 不得解析出仓：${evidence}`
      }
      if (!isPlainFile(evidence)) return `evidence 必须指向存在的**普通文件**（目录不算）：${evidence}`
      if (normRel(evidence) === normRel(adrPrimary)) {
        return `evidence 不得指向自身 adr_primary（自证不算证据）：${evidence}`
      }
      if (normRel(evidence) === normRel(REGISTRY_PATH)) {
        return `evidence 不得指向 registry.json（自证不算证据）：${evidence}`
      }
      return null
    }

    // ① 非 `proving` 态**不得残留** `proving_debt`（表态与债务必须一致）
    for (const e of reg.entries) {
      if (e.proving_debt !== undefined && e.state !== "proving") {
        m10(e.mechanism, `非 proving 态残留 proving_debt（当前 state=${e.state}）⇒ 债务必须与状态一致`)
      }
    }
    // ② `proving` 条目**必挂** `proving_debt`
    for (const e of reg.entries) {
      if (e.state === "proving" && !e.proving_debt) {
        m10(e.mechanism, "proving 条目缺 proving_debt（M10：债务必填）")
      }
    }

    // ③ 逐条判别联合
    for (const e of reg.entries) {
      const debt = e.proving_debt as unknown as Record<string, unknown> | undefined
      if (!debt) continue
      for (const k of Object.keys(debt)) {
        if (!PROVING_DEBT_KEYS.has(k)) m10(e.mechanism, `proving_debt 含未知字段：${k}（键集闭集）`)
      }
      const kind = debt.kind
      if (typeof kind !== "string" || !(PROVING_DEBT_KINDS as readonly string[]).includes(kind)) {
        m10(e.mechanism, `proving_debt.kind 非法：${JSON.stringify(kind)}（闭集：${PROVING_DEBT_KINDS.join(" | ")}）`)
        continue // kind 非法 ⇒ 逐 kind 约束无从判（已报红）
      }
      if (typeof debt.review_epoch !== "number" || !Number.isInteger(debt.review_epoch) || debt.review_epoch < 1) {
        m10(e.mechanism, `proving_debt.review_epoch 必须是 ≥1 的整数（实际 ${JSON.stringify(debt.review_epoch)}）`)
      }
      const ccRaw = debt.close_conditions
      const cc: string[] =
        Array.isArray(ccRaw) && ccRaw.every((x) => typeof x === "string") ? (ccRaw as string[]) : []
      if (!Array.isArray(ccRaw) || ccRaw.length === 0 || cc.length !== ccRaw.length) {
        m10(e.mechanism, "proving_debt.close_conditions 必须是非空字符串数组")
      } else {
        const dup = cc.filter((x, i) => cc.indexOf(x) !== i)
        if (dup.length > 0) m10(e.mechanism, `proving_debt.close_conditions 重复：${[...new Set(dup)].join(", ")}`)
        // ⚠ 越界判定**按 kind 取子集**（不是全集）—— 否则 `upstream_consumer` 带
        //   `drill_pass` 会零报错通过（跨 kind 子集渗透 ⇒ 假绿）。
        const allowedCc = PROVING_CLOSE_CONDITIONS_BY_KIND[kind as ProvingDebtKind]
        const bad = cc.filter((x) => !allowedCc.includes(x))
        if (bad.length > 0) {
          m10(
            e.mechanism,
            `proving_debt.close_conditions 越界（kind=${kind}）：${bad.join(", ")}（允许集：${allowedCc.join(" | ")}）`,
          )
        }
      }
      const rrRaw = debt.retirement_requires
      const rr: string[] =
        Array.isArray(rrRaw) && rrRaw.every((x) => typeof x === "string" && x.length > 0) ? (rrRaw as string[]) : []
      if (rrRaw !== undefined) {
        if (!Array.isArray(rrRaw) || rr.length !== rrRaw.length) {
          m10(e.mechanism, "proving_debt.retirement_requires 必须是非空字符串组成的数组")
        } else {
          const dup = rr.filter((x, i) => rr.indexOf(x) !== i)
          if (dup.length > 0) m10(e.mechanism, `proving_debt.retirement_requires 重复：${[...new Set(dup)].join(", ")}`)
          for (const t of rr) {
            if (t === e.mechanism) m10(e.mechanism, `proving_debt.retirement_requires 自指：${t}`)
            else if (!mechanismSet.has(t)) m10(e.mechanism, `proving_debt.retirement_requires 指向不存在的机制：${t}`)
          }
        }
      }
      if (debt.evidence !== undefined) {
        const p = evidenceProblem(debt.evidence, e.adr_primary)
        if (p) m10(e.mechanism, `proving_debt.${p}`)
      }
      if (debt.since !== undefined && (typeof debt.since !== "string" || !isCalendarDate(debt.since))) {
        m10(e.mechanism, `proving_debt.since 必须是合法日历日期（YYYY-MM-DD；实际 ${JSON.stringify(debt.since)}）`)
      }
      // 逐 kind 的专属约束（判别联合）
      if (kind === "upstream_consumer") {
        if (rrRaw === undefined || rr.length === 0) m10(e.mechanism, "upstream_consumer 的 retirement_requires 必须非空")
        if (!cc.includes("upstream_retired")) {
          m10(e.mechanism, "upstream_consumer 的 close_conditions 必须含 upstream_retired")
        }
        if (debt.evidence === undefined) m10(e.mechanism, "upstream_consumer 缺 evidence")
        if (debt.since !== undefined) m10(e.mechanism, "upstream_consumer 不得带 since（since 只属 bootstrap）")
      } else if (kind === "interlocked") {
        if (rrRaw !== undefined) m10(e.mechanism, "interlocked 不得带 retirement_requires（无单向解）")
        if (cc.length !== 1 || cc[0] !== "adr_decision") {
          m10(e.mechanism, `interlocked 的 close_conditions 必须恰为 ["adr_decision"]（实际 ${JSON.stringify(ccRaw)}）`)
        }
        if (debt.evidence === undefined) m10(e.mechanism, "interlocked 缺 evidence")
        if (debt.since !== undefined) m10(e.mechanism, "interlocked 不得带 since（since 只属 bootstrap）")
      } else {
        // bootstrap
        if (rrRaw !== undefined) m10(e.mechanism, "bootstrap 不得带 retirement_requires")
        if (cc.length !== 1 || cc[0] !== "drill_pass") {
          m10(e.mechanism, `bootstrap 的 close_conditions 必须恰为 ["drill_pass"]（实际 ${JSON.stringify(ccRaw)}）`)
        }
        if (debt.since === undefined) m10(e.mechanism, "bootstrap 缺 since（首次挂债日期）")
      }
    }

    // ④ `retirement_requires` 跨条目必须成 **DAG**（成环 ⇒ 红）
    {
      const edges = new Map<string, string[]>()
      for (const e of reg.entries) {
        const debt = e.proving_debt as unknown as Record<string, unknown> | undefined
        const rrRaw = debt?.retirement_requires
        if (!Array.isArray(rrRaw)) continue
        const targets = (rrRaw as unknown[]).filter((t): t is string => typeof t === "string" && t !== e.mechanism)
        if (targets.length > 0) edges.set(e.mechanism, targets)
      }
      const mark = new Map<string, 0 | 1 | 2>() // 0=未访问 1=在栈 2=已完成
      const stack: string[] = []
      const visit = (n: string): string[] | null => {
        const s = mark.get(n) ?? 0
        if (s === 1) return [...stack.slice(stack.indexOf(n)), n]
        if (s === 2) return null
        mark.set(n, 1)
        stack.push(n)
        for (const t of edges.get(n) ?? []) {
          const cyc = visit(t)
          if (cyc) return cyc
        }
        stack.pop()
        mark.set(n, 2)
        return null
      }
      for (const n of edges.keys()) {
        const cyc = visit(n)
        if (cyc) {
          m10(n, `retirement_requires 跨条目成环（必须是 DAG）：${cyc.join(" → ")}`)
          break
        }
      }
    }

    // ⑤ 评审周期（真源 = `.rddf/reviews/rollback-proving-review.md`；registry 只是投影）
    {
      const hasDebt = reg.entries.some((e) => e.proving_debt !== undefined)
      const reviewExists = exists(PROVING_REVIEW_PATH)
      const topEpoch = reg.proving_review_epoch ?? 0
      let review: ProvingReview | null = null
      if (reviewExists) {
        try {
          review = parseProvingReview(read(PROVING_REVIEW_PATH))
        } catch (e: any) {
          problems.push({
            code: "M10",
            mechanism: PROVING_REVIEW_PATH,
            detail: `评审真源非法：${e?.message ?? e}`,
          })
        }
      }
      if (hasDebt && !reviewExists) {
        m10(
          PROVING_REVIEW_PATH,
          "存在 proving_debt ⇒ 评审真源必须存在（首次挂任一 proving_debt 必须同批建评审文件 + 写顶层投影）",
        )
      }
      if (!reviewExists && !hasDebt && topEpoch !== 0) {
        m10(REGISTRY_PATH, `顶层 proving_review_epoch=${topEpoch} 但评审真源不存在（投影无源）`)
      }
      if (!review) {
        if (hasDebt) m10(REGISTRY_PATH, "存在 proving_debt ⇒ 顶层 proving_review_epoch 必填（评审真源的投影）")
      } else {
        if (topEpoch !== review.epoch) {
          m10(
            REGISTRY_PATH,
            `顶层 proving_review_epoch（${topEpoch}）≠ 评审真源 epoch（${review.epoch}）⇒ 投影须精确相等`,
          )
        }
        for (const e of reg.entries) {
          const debt = e.proving_debt as unknown as Record<string, unknown> | undefined
          if (!debt) continue
          if (debt.review_epoch !== review.epoch) {
            m10(
              e.mechanism,
              `proving_debt.review_epoch（${String(debt.review_epoch)}）≠ 当期评审 epoch（${review.epoch}）⇒ 三方须精确相等`,
            )
          }
        }
        // 名单 ↔ 长期债**双向相等**且 kind 一致
        const longTerm = new Map<string, ProvingLongTermKind>()
        for (const e of reg.entries) {
          const kind = (e.proving_debt as unknown as Record<string, unknown> | undefined)?.kind
          if (kind === "upstream_consumer" || kind === "interlocked") longTerm.set(e.mechanism, kind)
        }
        for (const [m, kind] of longTerm) {
          const listed = review.members.get(m)
          if (!listed) m10(m, `长期债（${kind}）不在当期评审名单 ⇒ 名单须同步`)
          else if (listed !== kind) m10(m, `长期债 kind（${kind}）≠ 评审名单 kind（${listed}）⇒ 须一致`)
        }
        for (const [m, kind] of review.members) {
          const actual = longTerm.get(m)
          if (!actual) m10(m, `评审名单里的机制没有对应的长期债（名单 kind=${kind}）⇒ 名单须同步`)
          else if (actual !== kind) m10(m, `评审名单 kind（${kind}）≠ registry 长期债 kind（${actual}）`)
        }
        // `bootstrap`：不入名单 + `since` 不早于评审日期（同日允许）
        for (const e of reg.entries) {
          const debt = e.proving_debt as unknown as Record<string, unknown> | undefined
          if (!debt || debt.kind !== "bootstrap") continue
          if (review.members.has(e.mechanism)) {
            m10(e.mechanism, "bootstrap 不得进当期评审名单（只允许当期）")
          }
          const since = debt.since
          if (typeof since === "string" && isCalendarDate(since) && since < review.date) {
            m10(
              e.mechanism,
              `bootstrap 的 since（${since}）早于当期评审日期（${review.date}）⇒ 跨评审日的 bootstrap 须重新定性`,
            )
          }
        }
      }
    }
  }

  // ── M7 债文件集合 == unmanifested 集合（双向）──────────────────────────────
  const pendingFiles = listDir(root, PENDING_DIR).filter((f) => f.endsWith(".md"))
  const unmanifested = new Set(reg.entries.filter((e) => e.state === "unmanifested").map((e) => e.mechanism))
  for (const f of pendingFiles) {
    const m = f.replace(/\.md$/, "")
    if (!unmanifested.has(m)) {
      problems.push({ code: "M7", mechanism: m, detail: `债文件存在但无对应 unmanifested 条目：${PENDING_DIR}${f}` })
    }
  }
  for (const m of unmanifested) {
    if (!pendingFiles.includes(`${m}.md`)) {
      problems.push({ code: "M7", mechanism: m, detail: `unmanifested 条目缺债文件：${PENDING_DIR}${m}.md` })
    }
  }

  // ── M5：清单形态（防空壳）────────────────────────────────────────────────
  for (const [name, { m }] of manifests) {
    for (const [i, e] of (m.edits ?? []).entries()) {
      if (e.find === e.replace) {
        problems.push({ code: "M5", mechanism: name, detail: `edits[${i}] 的 find == replace（no-op 不算回滚）` })
      }
    }
    const cmds = m.verify?.commands ?? []
    const meaningful = cmds.some((c) => ["bun", "bash", "node", "python3"].includes(c[0] ?? ""))
    if (!meaningful) {
      problems.push({ code: "M5", mechanism: name, detail: "verify.commands 里没有可判据的验证命令（如 bun/bash/node）" })
    }
  }

  // ── V12（M5 的可执行形态 · 2026-12-27 第 9 轮收窄）：verify.commands 须**必含** DEFAULT_VERIFY
  //    且**每条** ∈ {DEFAULT_VERIFY} ∪ verify_allowlist（闭集白名单，缺省空）。
  //    ⚠ **旧口径**（`some(...) == DEFAULT_VERIFY || ∈ allowlist`）允许「清单只留一条收窄命令、
  //      把默认整包验证删掉」而仍绿 ⇒ 收窄（ADR 第 9 轮 M5 / V12）。
  //    ⚠ 口径与 M5 / rollback-manifests 的 V4 一致：**须显式声明**命令（缺省/空 ⇒ 不通过）。
  //    执行层 `verifyCommands()` 的 `?? DEFAULT_VERIFY` 是另一层行为，不作登记口径。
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

  // ── V12（allowlist 的 argv 形态约束 · ADR 第 9 轮）─────────────────────────
  // ⚠ 为什么在这里判（不在 `parseRegistry`）：部分约束需要**文件系统**（脚本文件是否存在）
  //   ⇒ `parseRegistry`（无 root）判不了 ⇒ 形态约束归 `checkRegistry`。
  // ⚠ 白名单是**补充**命令闭集（不替代 `DEFAULT_VERIFY`）⇒ 白名单自身也须形态合法，
  //   否则「往白名单里塞 `bash -c true`」就是一条现成的假验证通道。
  // ⚠ 粘连形（`-ctrue` / `--eval=…`）与 stdin 形（`-`）一并禁 —— 否则「禁内联执行」可被
  //   绕过（`bash -ctrue` 与 `bash -c true` 同义；`--eval=x` 与 `--eval x` 同义）。
  {
    const ALLOWED_ARGV0 = ["bun", "bash", "node", "python3"]
    /**
     * 禁「内联执行」的 token 形态（独立 / 单横线前缀粘连 / `--eval=` / stdin）。
     *
     * ⚠ **已知残留（如实登记，不宣称已封死）**：**短选项簇**（如 `-lc` = `-l` + `-c`）
     *   不被本规则拦（`bash -lc true <script>` 与 `bash -c true` 同义）。
     *   ⇒ 不在此用「单横线内任意位置含 c/e/p」的粗正则收口 —— 那会误伤带参数的合法短选项
     *   （如 `-r<module>`）；彻底封死需**按解释器维护允许 flag 的闭集**（另案）。
     *   ⇒ 残留的影响面受限：`DEFAULT_VERIFY` **必含** + drill **执行全部**命令且任一非 0 即 break
     *   ⇒ 白名单命令只可能**追加**一条信号，**不能替代**全量套件。
     */
    const isInlineExecFlag = (t: string): boolean =>
      t === "-" ||
      t === "--eval" ||
      t.startsWith("--eval=") ||
      ["-c", "-e", "-p"].some((f) => t === f || t.startsWith(f))
    const isRepoScriptFile = (p: string): boolean => {
      const n = normRel(p)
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
      // shell / 解释器：首个脚本操作数之前禁内联执行参数，且须含至少一个存在的脚本普通文件
      const operand = argv.findIndex((t, idx) => idx >= 1 && isRepoScriptFile(t))
      if (operand < 0) {
        bad("argv 须含至少一个存在的 tests/、scripts/ 普通文件（目录不算）")
        continue
      }
      const forbidden = argv.slice(1, operand).filter((t) => isInlineExecFlag(t))
      if (forbidden.length > 0) {
        bad(`首个脚本操作数之前禁 ${forbidden.join(" / ")}（禁内联执行）`)
      }
    }
  }

  // ── V10：文档登记 ────────────────────────────────────────────────────────
  const testsReadme = "tests/README.md"
  if (exists(testsReadme) && !read(testsReadme).includes("rollback-registry.test.ts")) {
    problems.push({ code: "V10", mechanism: "tests/README.md", detail: "覆盖表未登记新守卫（第四态）" })
  }
  const rbReadme = `${ROLLBACK_DIR}README.md`
  if (exists(rbReadme)) {
    const t = read(rbReadme)
    if (!t.includes("registry.json")) {
      problems.push({ code: "V10", mechanism: rbReadme, detail: "未指向 registry.json（清单表应改为派生/指向 registry，避免第三份手工清单）" })
    }
  }

  return { problems, census }
}
