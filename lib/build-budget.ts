/**
 * 构建作业预算 —— **单一真源**（ADR-build-concurrency-budget D1）。
 *
 * 三处消费者共用本文件，**禁止第二份实现**：
 *   - `scripts/build-budget.sh`：薄转发 CLI（agent 侧 `-j"$(…)"` 的取值入口）；
 *   - `plugins/build-gate.ts`：工具层门控（import `evaluateBuildCommand`）；
 *   - `tests/build-budget.test.ts`：边界表 / 语料表（import 纯函数）。
 *
 * ⚠ 本模块**不写盘**（D3 零状态）：唯一的观测代价是命中构建入口时多等一个采样窗口。
 */
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"

import {
  type Token,
  containsCommandSubstitution,
  INTERPRETER_WRAPPERS,
  isVarAssignment,
  splitCommandSegments,
  stripHeredocs,
  tokenizeCommand,
} from "./commit-gate"

// ───────────────────────────── 真源常量（投影块与守卫都从这里派生） ─────────────────────────────

export const BUDGET_SCRIPT_ABS = "$HOME/.config/opencode/scripts/build-budget.sh"
/** D5 / D7 必须**逐字一致**的精确放行 token（NB1 闭合项）。 */
export const SANCTIONED_J_TOKEN = `-j"$(${BUDGET_SCRIPT_ABS})"`
export const GATE_PREFIX = "build-gate:"
export const DEFAULT_SAMPLE_MS = 200
/** 逐变量校验规则（D4 表）：投影块与守卫同源。 */
export const BUDGET_ENV_SPECS = [
  { name: "RDDF_BUILD_BASE", kind: "正整数", desc: "覆盖 base（核数）" },
  { name: "RDDF_BUILD_CAP", kind: "正整数", desc: "覆盖 cap（单会话上限，唯一调节口）" },
  { name: "RDDF_BUILD_BUSY", kind: "非负浮点", desc: "注入 busy（跳过采样，测试用）" },
  { name: "RDDF_BUILD_SAMPLE_MS", kind: "正整数", desc: "采样窗口" },
] as const

// ───────────────────────────── 输入解析 ─────────────────────────────

export function parsePositiveInt(raw: string | undefined): number | null {
  if (raw === undefined) return null
  const s = raw.trim()
  if (!/^\d+$/.test(s)) return null
  const n = Number(s)
  return Number.isSafeInteger(n) && n >= 1 ? n : null
}

export function parseNonNegativeNumber(raw: string | undefined): number | null {
  if (raw === undefined) return null
  const s = raw.trim()
  if (!/^\d+(\.\d+)?$/.test(s)) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

// ───────────────────────────── 纯函数核心（V1 逐行可复算） ─────────────────────────────

/** `cap = override ?? max(1, floor(base / 2))`（`floor` 而非 `ceil`，取整表见 ADR D1）。 */
export function computeCap(base: number, capOverride: number | null = null): number {
  if (capOverride != null && capOverride >= 1) return capOverride
  return Math.max(1, Math.floor(Math.max(1, base) / 2))
}

/**
 * `busy` = 本容器在采样窗口内的核占用；
 * `free = max(0, base − ceil(busy))`；`jobs = min(cap, max(1, floor(free)))` ⇒ **恒 ≥ 1**。
 */
export function computeJobs(base: number, busy: number, capOverride: number | null = null): number {
  const b = Math.max(1, Math.floor(base))
  const cap = computeCap(b, capOverride)
  const free = Math.max(0, b - Math.ceil(Math.max(0, busy)))
  return Math.min(cap, Math.max(1, Math.floor(free)))
}

export type BudgetInputs = {
  base: number
  busy: number
  capOverride: number | null
  /** busy 的来源，供 `--explain` 与诊断文案使用 */
  signal: "cpuacct-v1" | "cpuacct-v2" | "injected" | "fallback-zero"
  warnings: string[]
}

export function resolveBudget(inputs: BudgetInputs): { jobs: number; cap: number; base: number } {
  return { jobs: computeJobs(inputs.base, inputs.busy, inputs.capOverride), cap: computeCap(inputs.base, inputs.capOverride), base: Math.max(1, Math.floor(inputs.base)) }
}

// ───────────────────────────── 薄 I/O（可注入，便于 V1/V8 不造负载） ─────────────────────────────

export type FsDeps = {
  read: (p: string) => string | null
  now: () => number
  sleep: (ms: number) => Promise<void>
  countCpus: () => number
  usageNs: () => { ns: number; signal: "cpuacct-v1" | "cpuacct-v2" | "fallback-zero" } | null
}

export const defaultDeps: FsDeps = {
  read: (p) => {
    try {
      return readFileSync(p, "utf8")
    } catch {
      return null
    }
  },
  now: () => Number(process.hrtime.bigint()) / 1e9, // **秒**（与 sampleBusy 的 wallSec 同单位；曾用 µs 换算导致 busy 恒 0）
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  countCpus: () => {
    for (const cmd of [["nproc"], ["getconf", "_NPROCESSORS_ONLN"]] as const) {
      try {
        const out = execFileSync(cmd[0] as string, cmd.slice(1) as string[], { encoding: "utf8" }).trim()
        const n = parsePositiveInt(out)
        if (n) return n
      } catch {
        /* 下一个 */
      }
    }
    try {
      return Math.max(1, os.cpus().length)
    } catch {
      return 1
    }
  },
  usageNs: () => {
    // cgroup v2：cpu.stat 的 usage_usec
    const v2 = defaultDeps.read("/sys/fs/cgroup/cpu.stat")
    const m2 = v2?.match(/^usage_usec\s+(\d+)$/m)
    if (m2) return { ns: Number(m2[1]) * 1000, signal: "cpuacct-v2" as const }
    // cgroup v1：cpuacct.usage（ns）
    for (const p of ["/sys/fs/cgroup/cpuacct/cpuacct.usage", "/sys/fs/cgroup/cpu,cpuacct/cpuacct.usage"]) {
      const raw = defaultDeps.read(p)
      if (raw && /^\d+$/.test(raw.trim())) return { ns: Number(raw.trim()), signal: "cpuacct-v1" as const }
    }
    return null
  },
}

/** 采样本容器核占用；读不到 cgroup ⇒ 返回 null（调用方按 `busy = 0` fail-open，D8 第 1 行）。 */
export async function sampleBusy(deps: FsDeps, windowMs: number): Promise<{ busy: number; signal: BudgetInputs["signal"] } | null> {
  const a = deps.usageNs()
  if (!a) return null
  const t1 = deps.now()
  await deps.sleep(windowMs)
  const b = deps.usageNs()
  const t2 = deps.now()
  if (!b) return null
  const wallSec = t2 - t1
  if (!(wallSec > 0)) return null
  const cores = (b.ns - a.ns) / 1e9 / wallSec
  return { busy: Math.max(0, cores), signal: b.signal }
}

export type BudgetResolution = BudgetInputs & { jobs: number; cap: number }

export async function getBudget(env: Record<string, string | undefined> = process.env, deps: FsDeps = defaultDeps): Promise<BudgetResolution> {
  const warnings: string[] = []
  const baseOverride = parsePositiveInt(env.RDDF_BUILD_BASE)
  if (env.RDDF_BUILD_BASE !== undefined && env.RDDF_BUILD_BASE.trim() !== "" && baseOverride === null) {
    warnings.push(`RDDF_BUILD_BASE 非法（${JSON.stringify(env.RDDF_BUILD_BASE)}）⇒ 回落探测值`)
  }
  const capOverride = parsePositiveInt(env.RDDF_BUILD_CAP)
  if (env.RDDF_BUILD_CAP !== undefined && env.RDDF_BUILD_CAP.trim() !== "" && capOverride === null) {
    warnings.push(`RDDF_BUILD_CAP 非法 ⇒ 回落 max(1, floor(base/2))`)
  }
  const base = baseOverride ?? deps.countCpus()

  const busyOverride = parseNonNegativeNumber(env.RDDF_BUILD_BUSY)
  let busy: number
  let signal: BudgetInputs["signal"]
  if (env.RDDF_BUILD_BUSY !== undefined && busyOverride === null && env.RDDF_BUILD_BUSY.trim() !== "") {
    warnings.push(`RDDF_BUILD_BUSY 非法（应为单个非负浮点）⇒ 改用实测采样`)
  }
  if (busyOverride !== null) {
    busy = busyOverride
    signal = "injected"
  } else {
    const sampleMs = parsePositiveInt(env.RDDF_BUILD_SAMPLE_MS) ?? DEFAULT_SAMPLE_MS
    const s = await sampleBusy(deps, sampleMs)
    if (s) {
      busy = s.busy
      signal = s.signal
    } else {
      busy = 0
      signal = "fallback-zero"
      warnings.push("读不到本容器 cgroup 占用 ⇒ busy=0（fail-open 到 cap）")
    }
  }
  const r = resolveBudget({ base, busy, capOverride, signal, warnings })
  return { base, busy, capOverride, signal, warnings, jobs: r.jobs, cap: r.cap }
}

// ───────────────────────────── 命令解析（D5 管线：剥 heredoc → 分词 → 分段 → 剥包装层） ─────────────────────────────

const BUILD_ENTRIES = new Set(["cmake", "make", "gmake", "ninja", "cargo", "ctest"])
/** 包装层：`nice` / `ionice` / `time` / `env` / `nohup` / `timeout` —— 剥掉后才是真正的命令词。 */
const EXEC_WRAPPERS = new Set(["nice", "ionice", "time", "env", "nohup", "timeout", "stdbuf"])
/** `cmake --build --target <t>` 中**不触发编译**、可直接放行的目标（D5 第 2 行的例外）。 */
const NON_COMPILING_TARGETS = new Set(["help", "graphviz"])

/** 只读纯谓词（不导出可变 Set）：`cmake --build --target <t>` 的非编译目标判定。 */
export function isNonCompilingTarget(target: string): boolean {
  return NON_COMPILING_TARGETS.has(target)
}

export type ExplicitValue = number | "unbounded" | "indeterminate" | "sanctioned"

export type BuildRequest = {
  /** 段序号（1-based），供文案点名「第 N 段」 */
  segment: number
  tool: string
  /** 该段是否为 `cmake --build`（裸 `cmake` 是 configure，非重活） */
  isBuildInvocation: boolean
  /** 末位覆盖后的显式并发值；`null` = 未显式限流 */
  explicit: ExplicitValue | null
  hasBareJ: boolean
  target: string | null
  /** `cmake --build <dir>` 的目录（generator 感知要用） */
  buildDir: string | null
  raw: string
}

const stripQuotes = (s: string) => s.replace(/["']/g, "")
const SANCTIONED_STRIP = stripQuotes(SANCTIONED_J_TOKEN)

/** 把 `nice -n 10 env X=1 make -j4` 剥到命令词：返回被剥掉的 token 数。 */
function stripWrapperPrefix(tokens: Token[]): number {
  let i = 0
  let expectValueFor: string | null = null
  while (i < tokens.length) {
    const t = tokens[i]!
    if (expectValueFor) {
      // `nice -n 5` / `ionice -c 3` / `timeout 60s` 的**值**属于包装层
      expectValueFor = null
      i++
      continue
    }
    if (!t.quoted && isVarAssignment(t)) {
      i++ // VAR=val 前缀赋值（env X=1 …）
      continue
    }
    const word = path.basename(t.value)
    if (!t.leadingQuote && EXEC_WRAPPERS.has(word)) {
      i++
      // 跳过该包装层自己的选项：`-n 5` / `-c 3` / `-p` / 裸 `-5`
      while (i < tokens.length && /^-/.test(tokens[i]!.value)) {
        const flag = tokens[i]!.value
        i++
        if (flag === "-n" || flag === "-c" || flag === "-p" || flag === "-d") expectValueFor = flag
      }
      if (word === "timeout" && i < tokens.length && /^\d+[smhd]?$/.test(tokens[i]!.value)) i++ // `timeout 60s make`
      continue
    }
    break
  }
  return i
}

/** 解析一个 job/parallel 旗标的**值**（含无值、0、负数、命令替换、变量间接）。 */
function parseJobValue(next: string | undefined, hasInlineValue: boolean, inline: string | undefined): ExplicitValue {
  const raw = hasInlineValue ? inline : next
  if (raw === undefined || raw === "") return "unbounded" // `make -j` / `--parallel`（无值）= 无限 / 全核
  const norm = stripQuotes(raw)
  if (norm === SANCTIONED_STRIP || norm.includes("scripts/build-budget.sh")) return "sanctioned" // 走真源查询 ⇒ 天然 ≤ 预算
  if (containsCommandSubstitution(raw) || /^\$\{?[A-Za-z_]/.test(norm) || /^\(\(/.test(norm)) return "indeterminate"
  if (!/^-?\d+$/.test(raw)) return "indeterminate"
  const n = Number(raw)
  return n <= 0 ? "unbounded" : n // -j0（ninja/cargo 语义 = 自动/无限）与 -j-1 同判
}

const JOB_FLAGS_WITH_VALUE = new Set(["-j", "--jobs", "--parallel", "-l"])

/** 从一段 token 里抓**所有** job 旗标，按「末位覆盖」返回（GNU make 语义）。 */
function scanJobFlags(tokens: Token[]): { explicit: ExplicitValue | null; hasBareJ: boolean } {
  let explicit: ExplicitValue | null = null
  let hasBareJ = false
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!
    if (t.quoted && !t.value.startsWith("-")) continue
    let flag: string | null = null
    let inline: string | undefined
    let hasInline = false
    const v = t.value
    const m = v.match(/^-j(\S*)$/) || v.match(/^(?:--jobs|--parallel)[=-](.*)$/)
    if (m) {
      flag = v.startsWith("-j") ? "-j" : v.split(/[=-]/)[0]!
      inline = m[1]
      hasInline = true
    } else if (JOB_FLAGS_WITH_VALUE.has(v)) {
      flag = v
    }
    if (!flag) continue
    if (flag === "-l") continue // `make -l <load>` 是**自限负载**开关，安全，不标注为并行风险
    if (flag === "-j" && !hasInline) {
      // 区分 `-j 4`（下一个 token 是值）与裸 `-j`（无限）
      const nxt = tokens[i + 1]?.value
      if (nxt !== undefined && /^\d+$/.test(nxt) && !tokens[i + 1]!.quoted) {
        explicit = parseJobValue(nxt, false, undefined)
        i++
      } else {
        explicit = "unbounded"
        hasBareJ = true
      }
      continue
    }
    const val = hasInline ? parseJobValue(undefined, true, inline) : parseJobValue(tokens[i + 1]?.value, false, undefined)
    if (!hasInline && tokens[i + 1] !== undefined && !/^-/.test(tokens[i + 1]!.value)) i++
    explicit = val
    if (val === "unbounded") hasBareJ = true
  }
  return { explicit, hasBareJ }
}

/** 各工具的**查询 / 空跑**旗标：不触发编译 ⇒ 不构成过载风险，直接不算构建入口（V7 不得误伤）。 */
const QUERY_FLAGS: Record<string, string[]> = {
  ninja: ["--version", "-V", "-t", "--help", "-h"],
  make: ["--version", "--help", "-h", "-n", "--dry-run", "--just-print", "-p", "--print-data-base", "-q", "--question"],
  cargo: ["--version", "-V", "--help", "-h"],
  ctest: ["--version", "-N", "--show-only", "--help", "-h"],
  cmake: ["--version", "-E", "--help", "-h"],
}

function isQueryInvocation(word: string, argv: Token[]): boolean {
  const flags = QUERY_FLAGS[word] ?? []
  if (flags.length === 0) return false
  if (argv.some((a) => !a.quoted && flags.includes(a.value))) return true
  // 短选项簇：`make -nq` / `ninja -Vt`（逐字符判）
  return argv.some((a) => !a.quoted && /^-[A-Za-z]{2,}$/.test(a.value) && [...a.value.slice(1)].some((c) => flags.includes(`-${c}`)))
}

/** 解析整条命令，产出所有**构建入口**段（`echo "make -j4"` / `git log --grep ninja` 不会命中：段首必须是命令词）。 */
export function parseBuildRequests(command: string): BuildRequest[] {
  const tokens = tokenizeCommand(stripHeredocs(command))
  if (tokens.length === 0) return []
  const { segments } = splitCommandSegments(tokens)
  const out: BuildRequest[] = []
  const nonEmpty = segments.filter((s) => s.length > 0)
  nonEmpty.forEach((seg, idx) => {
    const start = stripWrapperPrefix(seg)
    const head = seg[start]
    if (!head || head.leadingQuote) return
    const word = path.basename(head.value)
    if (!BUILD_ENTRIES.has(word)) return
    if (INTERPRETER_WRAPPERS.has(word)) return // `xargs` 等虽在包装层集合里，但不属构建入口
    const args: Token[] = seg.slice(start + 1)
    const argv = args
    let isBuildInvocation = false
    let target: string | null = null
    let buildDir: string | null = null
    if (word === "cmake") {
      isBuildInvocation = argv.some((a) => a.value === "--build")
      const bi = argv.findIndex((a) => a.value === "--build")
      if (bi >= 0) buildDir = argv[bi + 1]?.value ?? null
      const ti = argv.findIndex((a) => a.value === "--target")
      if (ti >= 0) target = argv[ti + 1]?.value ?? null
    }
    if (word === "cargo") {
      const sub = argv.find((a) => !a.value.startsWith("-"))?.value
      isBuildInvocation = sub === "build" || sub === "test"
    }
    if (word === "make" || word === "gmake" || word === "ninja" || word === "ctest") isBuildInvocation = true
    if (!isBuildInvocation) return
    if (isQueryInvocation(word, argv)) return // `ninja --version` / `make -n` 等不触发编译
    const { explicit, hasBareJ } = scanJobFlags(argv.filter((a) => a.value !== "-C"))
    out.push({ segment: idx + 1, tool: word, isBuildInvocation, explicit, hasBareJ, target, buildDir, raw: seg.map((t) => t.value).join(" ") })
  })
  return out
}

// ───────────────────────────── 判定（D5 判定表） ─────────────────────────────

export type Verdict = { allow: true } | { allow: false; segment: number; tool: string; why: string }

export type JudgeContext = {
  jobs: number
  /** 读 `<dir>/CMakeCache.txt` 的 CMAKE_GENERATOR；无文件 ⇒ null */
  readGenerator: (dir: string) => string | null
  cwd: string
}

/** generator 感知（D5 第 2 行）：`Ninja` 系拒、其余放行、**读不到 cache ⇒ 放行**。 */
export function detectGeneratorRisk(dir: string | null, ctx: JudgeContext): "ninja" | "make" | "unknown-absent" {
  if (!dir) return "unknown-absent"
  const abs = path.isAbsolute(dir) ? dir : path.resolve(ctx.cwd || process.cwd(), dir)
  const g = ctx.readGenerator(path.join(abs, "CMakeCache.txt"))
  if (!g) return "unknown-absent"
  return /Ninja/i.test(g) ? "ninja" : "make"
}

export function judgeRequest(req: BuildRequest, ctx: JudgeContext): Verdict {
  const fail = (why: string): Verdict => ({ allow: false, segment: req.segment, tool: req.tool, why })
  // 1) 显式值
  if (req.explicit === "sanctioned") return { allow: true }
  if (req.explicit === "unbounded") return fail("并发无上限（`-j` 无值 / `-j0` / `--parallel` 无值）")
  if (req.explicit === "indeterminate") return fail("并发值不可静态判定（变量间接 / 算术展开）")
  if (typeof req.explicit === "number") {
    return req.explicit <= ctx.jobs ? { allow: true } : fail(`显式 -j${req.explicit} > 当前作业预算 ${ctx.jobs}`)
  }
  // 2) 未显式限流 —— per-tool 默认并行度不同
  if (req.tool === "make" || req.tool === "gmake") return req.hasBareJ ? fail("裸 `-j` = 无限并行") : { allow: true } // 裸 make = 串行
  if (req.tool === "ctest") return { allow: true } // 裸 ctest = 串行
  if (req.tool === "ninja") return fail("裸 `ninja` 默认 nproc+2")
  if (req.tool === "cargo") return fail("cargo 默认按核数并行")
  if (req.tool === "cmake") {
    if (req.target && isNonCompilingTarget(req.target)) return { allow: true } // help 例外（先行于 generator 判定）
    const g = detectGeneratorRisk(req.buildDir, ctx)
    if (g === "ninja") return fail("generator = Ninja ⇒ 默认 nproc+2")
    return { allow: true } // Unix Makefiles（串行）或 cache 不存在（构建自身即失败，无过载风险）
  }
  return { allow: true }
}

export function evaluateBuildCommand(
  command: string,
  ctx: JudgeContext,
): { block?: string; requests: BuildRequest[] } {
  const requests = parseBuildRequests(command)
  if (requests.length === 0) return { requests }
  for (const req of requests) {
    const v = judgeRequest(req, ctx)
    if (v.allow) continue
    const block = [
      `${GATE_PREFIX} 第 ${v.segment} 段 \`${v.tool}\` 被拒 —— ${v.why}`,
      `  · 当前作业预算 jobs = ${ctx.jobs}（口径：本容器 CPU 占用收缩，单会话上限 = floor(base/2)）`,
      `  · 把该段的并发写成（**逐字照抄**）：\`${SANCTIONED_J_TOKEN}\``,
      `  · 预算查询不可用时的降级：\`-j1\`（任何情况下都被放行）`,
      `  · ⚠ 不要换写法绕过（\`bash -c\` 内层 / \`MAKEFLAGS\` 等已被登记为盲区，但绕过会再次被拒且丢诊断）`,
    ].join("\n")
    return { block, requests }
  }
  return { requests }
}

// ───────────────────────────── 投影块（prompts/build.md 的机读副本由此**派生**） ─────────────────────────────

export function renderBuildBudgetProjectionBlock(): string {
  const env = BUDGET_ENV_SPECS.map((e) => `${e.name}=${e.kind}`).join(", ")
  return [
    "<!-- build-budget:projection",
    `script: ${BUDGET_SCRIPT_ABS}`,
    `token: ${SANCTIONED_J_TOKEN}`,
    `env: ${env}`,
    "entries: cmake --build, make, gmake, ninja, cargo build|test, ctest",
    "-->",
  ].join("\n")
}

// ───────────────────────────── CLI（scripts/build-budget.sh 的转发目标） ─────────────────────────────

export async function cliMain(argv: string[], deps: FsDeps = defaultDeps, env: Record<string, string | undefined> = process.env): Promise<number> {
  const explain = argv.includes("--explain")
  try {
    const b = await getBudget(env, deps)
    if (explain) {
      process.stderr.write(
        `build-budget: base=${b.base} busy=${b.busy.toFixed(2)}(${b.signal}) cap=${b.cap} jobs=${b.jobs}\n`,
      )
      for (const w of b.warnings) process.stderr.write(`build-budget: WARN ${w}\n`)
    }
    process.stdout.write(`${b.jobs}\n`)
    return 0
  } catch (e) {
    // D8：预算不可用 ⇒ 输出 1（最保守的带内降级），**不**输出空串把构建命令变成 `-j`
    process.stderr.write(`${GATE_PREFIX} 预算不可用（${(e as Error).message}）⇒ 请用 -j1\n`)
    process.stdout.write("1\n")
    return 0
  }
}

// bun 直接执行本文件时进 CLI（被 import 时不触发）
if (import.meta.main) process.exit(await cliMain(process.argv.slice(2)))
