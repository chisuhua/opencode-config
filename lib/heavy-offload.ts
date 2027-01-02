/**
 * 重任务外派门（heavy-offload gate）的**单一真源**（ADR-heavy-offload-gate D1/D2）。
 *
 * 纯函数模块：**不 import fs、不写盘、不采样**。生成器注入 `readGenerator`（fs 读取
 * 由调用方提供，口径同 `plugins/build-gate.ts`）。
 *
 * 三处消费者共用本模块，禁止第二份实现：
 *   - `plugins/heavy-gate.ts`：工具层门控（execute.before）；
 *   - `AGENTS.md` 的机读投影块（由 `renderHeavyOffloadProjectionBlock()` 派生，守卫逐字比对）；
 *   - `tests/heavy-offload.test.ts`：语料表驱动。
 */
import path from "node:path"

import {
  type Token,
  isVarAssignment,
  splitCommandSegments,
  stripHeredocs,
  tokenizeCommand,
} from "./commit-gate"
import {
  type BuildRequest,
  isNonCompilingTarget,
  judgeRequest,
  parseBuildRequests,
} from "./build-budget"

/** NAS 可见前缀 = `aliyun_sandbox.sh --mount-nas` 的 4 个挂载点（ADR D2）。 */
export const NAS_PREFIXES = ["/workspace/project", "/home/ubuntu", "/workspace/main", "/workspace/low"] as const

/** 构建入口集合（与 build-budget 的六类一致；不含测试 runner）。label 亦投影块的单一来源。 */
const ENTRY_LABELS: Record<string, string> = {
  cmake: "cmake --build",
  make: "make",
  gmake: "gmake",
  ninja: "ninja",
  cargo: "cargo build|test",
  ctest: "ctest",
}
const HEAVY_ENTRIES = new Set(Object.keys(ENTRY_LABELS))

/** 包装层：`command` / `exec` 是 build-budget 没剥的（本模块归一化时剥）。 */
const WRAPPER_WORDS = new Set(["nice", "ionice", "time", "env", "nohup", "timeout", "stdbuf", "command", "exec"])
/** 逐包装层的**取值旗标**（其后一个 token 是值，不是命令词/目标准备）。 */
const WRAPPER_VALUE_OPTIONS: Record<string, ReadonlySet<string>> = {
  nice: new Set(["-n"]),
  ionice: new Set(["-c", "-n", "-p", "-d"]),
  timeout: new Set(["-k", "--kill-after", "-s", "--signal"]),
  stdbuf: new Set(["-i", "-o", "-e"]),
}

/** 自有 query 旗标集合（**不**把 `make -p` 当 query；允许 `ninja -n`）。 */
const HEAVY_QUERY_FLAGS: Record<string, string[]> = {
  ninja: ["-n", "--version", "-V", "-t", "--help", "-h"],
  make: ["-n", "--dry-run", "--just-print", "--question", "--version", "--help", "-h"],
  gmake: ["-n", "--dry-run", "--just-print", "--question", "--version", "--help", "-h"],
  ctest: ["-N", "--show-only", "--version", "--help", "-h"],
  cargo: ["--version", "-V", "--help", "-h"],
  cmake: ["--version", "-E", "--help", "-h"],
}

export type WorkDirHint =
  | { kind: "dir"; dir: string }
  | { kind: "unparseable" }
  | { kind: "none" }

export type HeavyRequest = BuildRequest & {
  /** 同段前缀里出现 unquoted 字面 `HEAVY_LOCAL=1`（含 `env HEAVY_LOCAL=1`） */
  heavyLocal: boolean
  /** `--target=help` 等号形态（`parseBuildRequests` 只认 `--target <t>`） */
  nonCompiling: boolean
  /** make/gmake/ninja 的 `-C <dir>` / ctest 的 `--test-dir` 解析结果 */
  workDirHint: WorkDirHint
  /** 原段 argv（含命令词；token 值，不含引号） */
  argv: string[]
  /** 原命令的非空段总数（1 ⇒ 简单单段命令行） */
  totalSegments: number
}

export type HeavyContext = {
  cwd: string
  readGenerator: (cachePath: string) => string | null
}

export type HeavyEvaluation = {
  block: string | null
  requests: HeavyRequest[]
}

/** POSIX 单引号转义（`'` → `'\''`）。 */
export function shellQuote(s: string): string {
  if (s.length === 0) return "''"
  return `'${s.replace(/'/g, `'\\''`)}'`
}

/** 仅在必要（含 shell 元字符 / 空白 / 空串）时加引号 —— 给合成串用（命令词保持裸词）。 */
function shellWord(s: string): string {
  return /^[A-Za-z0-9_@%+=:,./-]+$/.test(s) ? s : shellQuote(s)
}

/** 剥段首前缀（赋值 / 包装层）；同时记录同段 `HEAVY_LOCAL=1`。 */
function stripLeadingPrefix(tokens: Token[]): { start: number; heavyLocal: boolean } {
  let i = 0
  let heavyLocal = false
  while (i < tokens.length) {
    const t = tokens[i]!
    if (isVarAssignment(t)) {
      // 只有 unquoted 字面 `HEAVY_LOCAL=1` 才豁免（`HEAVY_LOCAL='1'` / `=0` 不算）
      if (!t.quoted && t.value === "HEAVY_LOCAL=1") heavyLocal = true
      i++
      continue
    }
    const w = path.basename(t.value)
    if (!t.leadingQuote && WRAPPER_WORDS.has(w)) {
      i++
      while (i < tokens.length && /^-/.test(tokens[i]!.value)) {
        const flag = tokens[i]!.value
        i++
        // `nice -n 5` / `ionice -c 3` / `timeout -k 5 30` / `timeout -s KILL 30` 的值属于包装层
        const valueFlags = WRAPPER_VALUE_OPTIONS[w]
        if (valueFlags?.has(flag) && i < tokens.length) i++
      }
      if (w === "timeout" && i < tokens.length && /^\d+[smhd]?$/.test(tokens[i]!.value)) i++
      continue
    }
    break
  }
  return { start: i, heavyLocal }
}

function isQueryInvocation(tool: string, argv: Token[]): boolean {
  if (tool === "cargo") {
    const dd = argv.findIndex((t) => !t.quoted && t.value === "--")
    if (dd >= 0 && argv.slice(dd + 1).some((t) => !t.quoted && t.value === "--list")) return true
  }
  const flags = HEAVY_QUERY_FLAGS[tool] ?? []
  return argv.some((t) => {
    if (t.quoted && !t.value.startsWith("-")) return false
    const v = t.value
    if (flags.includes(v)) return true
    if (v.startsWith("--") && v.includes("=")) {
      const name = v.slice(0, v.indexOf("="))
      if (flags.includes(name)) return true
    }
    return false
  })
}

/**
 * `--target` **全部**为非编译目标才豁免（只属 `cmake --build`）。
 * ⚠ 不能「任一 target 是 help 就整段豁免」：`--target help --target app` 里仍有 app 的重编译。
 */
function computeNonCompiling(tool: string, argv: Token[]): boolean {
  if (tool !== "cmake") return false
  const targets: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i]!.value
    if (v === "--target") {
      const nxt = argv[i + 1]?.value
      if (nxt !== undefined) targets.push(nxt)
    } else if (v.startsWith("--target=")) {
      targets.push(v.slice("--target=".length))
    }
  }
  return targets.length > 0 && targets.every((t) => isNonCompilingTarget(t))
}

function computeWorkDirHint(tool: string, argv: Token[]): WorkDirHint {
  if (tool === "make" || tool === "gmake" || tool === "ninja") {
    let found: string | null = null
    for (let i = 0; i < argv.length; i++) {
      const v = argv[i]!.value
      if (v === "-C") {
        const nxt = argv[i + 1]?.value
        if (nxt === undefined) return { kind: "unparseable" }
        found = nxt
      } else if (v.startsWith("-C") && v.length > 2) {
        // 粘连形态首版不解析 ⇒ 保守放行本地
        return { kind: "unparseable" }
      }
    }
    return found === null ? { kind: "none" } : { kind: "dir", dir: found }
  }
  if (tool === "ctest") {
    for (let i = 0; i < argv.length; i++) {
      const v = argv[i]!.value
      if (v === "--test-dir") {
        const nxt = argv[i + 1]?.value
        if (nxt === undefined) return { kind: "unparseable" }
        return { kind: "dir", dir: nxt }
      }
      if (v.startsWith("--test-dir=")) return { kind: "dir", dir: v.slice("--test-dir=".length) }
    }
    return { kind: "none" }
  }
  return { kind: "none" }
}

/** 纯 token 规范化（白名单变换）：剥 `command`/`exec`，归位 cargo 错位参数，去 `-p`。 */
function normalizeTokens(tool: string, head: Token, argv: Token[]): Token[] {
  const out: Token[] = [head]
  if (tool === "cargo") {
    for (let i = 0; i < argv.length; i++) {
      const v = argv[i]!.value
      if (v.startsWith("+")) continue // +<toolchain>
      if (v === "--manifest-path") {
        i++ // 丢弃值
        continue
      }
      if (v.startsWith("--manifest-path=")) continue
      out.push(argv[i]!)
    }
    return out
  }
  if (tool === "make" || tool === "gmake") {
    for (const t of argv) {
      if (t.value === "-p" || t.value === "--print-data-base") continue
      out.push(t)
    }
    return out
  }
  for (const t of argv) out.push(t)
  return out
}

/**
 * 解析命令中的构建入口（返回 HeavyRequest[]）。
 * 管线：已导出分词/切段 → 自有 query 集合判放行 → 纯 token 规范化 → 合成串喂
 * `parseBuildRequests` 复用其 `scanJobFlags`/`target`/`buildDir` → `segment` 改回原段号。
 */
export function parseHeavyRequests(command: string): HeavyRequest[] {
  if (!command || command.trim() === "") return []
  const tokens = tokenizeCommand(stripHeredocs(command))
  if (tokens.length === 0) return []
  const { segments } = splitCommandSegments(tokens)
  const nonEmpty = segments.filter((s) => s.length > 0)
  const totalSegments = nonEmpty.length
  const out: HeavyRequest[] = []

  nonEmpty.forEach((seg, idx) => {
    const segNo = idx + 1
    const { start, heavyLocal } = stripLeadingPrefix(seg)
    const head = seg[start]
    if (!head) return
    const word = path.basename(head.value)
    if (!HEAVY_ENTRIES.has(word)) return
    const argvTokens = seg.slice(start + 1)
    if (isQueryInvocation(word, argvTokens)) return

    const normalized = normalizeTokens(word, head, argvTokens)
    const synthetic = normalized.map((t) => shellWord(t.value)).join(" ")
    const reqs = parseBuildRequests(synthetic)
    if (reqs.length === 0) return
    const argv = [head.value, ...argvTokens.map((t) => t.value)]
    const workDirHint = computeWorkDirHint(word, argvTokens)
    const nonCompiling = computeNonCompiling(word, argvTokens)
    for (const r of reqs) {
      out.push({
        ...r,
        segment: segNo,
        heavyLocal,
        nonCompiling,
        workDirHint,
        argv,
        totalSegments,
      })
    }
  })
  return out
}

function isInNas(p: string): boolean {
  return NAS_PREFIXES.some((root) => p === root || p.startsWith(root + "/"))
}

/**
 * 命令串是否含**单段内** shell 语义（重定向 / 命令替换 / 变量展开 / 通配）。
 * 有 ⇒ **不能**用 argv 直传形态（`-- make -j8` 会把 `>` / `$(nproc)` 当**字面 argv**），
 * 必须 `-- bash -lc '<整串>'` 让远端 shell 解释（`commit-gate` 的分词器会把重定向剥掉
 * ⇒ 只看 token 发现不了，必须扫原文；单引号内一律是字面量）。
 */
function hasShellSyntax(command: string): boolean {
  let quote: '"' | "'" | null = null
  const expansionStart = (c: string | undefined) => c !== undefined && /[{(A-Za-z0-9_@*#?$!-]/.test(c)
  for (let i = 0; i < command.length; i++) {
    const ch = command[i]!
    if (quote === "'") {
      if (ch === "'") quote = null
      continue
    }
    if (ch === "\\") {
      i++
      continue
    }
    if (quote === '"') {
      if (ch === '"') {
        quote = null
        continue
      }
      if (ch === "`") return true
      if (ch === "$" && expansionStart(command[i + 1])) return true
      continue
    }
    if (ch === "'" || ch === '"') {
      quote = ch
      continue
    }
    if (ch === ">" || ch === "<" || ch === "`") return true
    if (ch === "$" && expansionStart(command[i + 1])) return true
    if (ch === "*" || ch === "?" || ch === "[") return true
  }
  return false
}

function buildBlock(req: HeavyRequest, workdir: string, command: string): string {
  const eci = "$HOME/.config/opencode/scripts/eci-run.sh --mount-nas"
  // 单段**且无** shell 语义才用 argv 直传；否则必须 `bash -lc`（重定向不是段分隔符 ⇒
  // `make -j8 > log` 段数仍是 1，直传会把 `>` 当字面 argv）。
  const simple = req.totalSegments === 1 && !hasShellSyntax(command)
  // 两种形态都**必须带 `--workdir`**：多段 `bash -lc '<整串>'` 若不带，远端默认 cwd=/workspace
  // （4 个 NAS 挂在其子目录，不在根）⇒ 相对路径构建必败。
  const copy = simple
    ? `${eci} --workdir ${shellQuote(workdir)} -- ${req.argv.map((a) => shellQuote(a)).join(" ")}`
    : `${eci} --workdir ${shellQuote(workdir)} -- bash -lc ${shellQuote(command)}`
  return [
    `heavy-gate: 第 ${req.segment} 段 \`${req.tool}\` 属高置信重并行构建 —— 请改用 ECI 沙箱执行（本容器 4C/16G，勿直接跑）`,
    `  · 照抄：${copy}`,
    "  · 沙箱内并发写 -j$(nproc) 起；重 C++ 模板/链接按远端内存下调",
    "  · 仅远端基建失败 / 已确认非 NAS 路径时回本地：段前缀 HEAVY_LOCAL=1，并按 build-gate 文案补 build-budget token（或 -j1）+ nice -n 10",
    "  · 盲区：bash -lc 内层 / 脚本内 / 人类终端（防事故，不防绕过）",
  ].join("\n")
}

/** 策略 A 判定：只拦「高置信重并行」且目标路径 ∈ NAS 可见前缀（见 ADR D2）。 */
export function evaluateHeavyCommand(command: string, ctx: HeavyContext): HeavyEvaluation {
  const requests = parseHeavyRequests(command)
  let block: string | null = null
  for (const req of requests) {
    if (req.heavyLocal) continue
    if (req.nonCompiling) continue
    // target 置 null 再交 judgeRequest：其 `--target help` 豁免只认首个 target ⇒ 多 target
    // （`--target help --target app`）会漏判；本模块已用「**全部** target 非编译」的自有豁免
    // （`req.nonCompiling`，上面已 continue），这里不能让单个 help 再放行整段。
    const verdict = judgeRequest({ ...req, target: null }, { jobs: 1, cwd: ctx.cwd, readGenerator: ctx.readGenerator })
    if (verdict.allow) continue

    let targetDir: string | null = null
    if (req.tool === "cmake") targetDir = req.buildDir
    else if (req.workDirHint.kind === "unparseable") continue // 保守放行本地
    else if (req.workDirHint.kind === "dir") targetDir = req.workDirHint.dir

    const p = path.resolve(ctx.cwd, targetDir ?? ".")
    if (!isInNas(p)) continue
    // 照抄命令的 `--workdir`：cwd 在 NAS 内用它（相对路径目标仍可解），否则取**解析出的 NAS 目标目录**
    // （cwd 不在 NAS ⇒ 远端 `cd` 必败）。
    const workdir = isInNas(path.resolve(ctx.cwd)) ? ctx.cwd : p
    block = buildBlock(req, workdir, command)
    break
  }
  return { block, requests }
}

/** 机读投影块（`AGENTS.md` 里逐字贴入；`tests/config-guards.test.ts` 逐字比对）。 */
export function renderHeavyOffloadProjectionBlock(): string {
  return [
    "<!-- heavy-offload:projection",
    "script: $HOME/.config/opencode/scripts/eci-run.sh",
    "token: $HOME/.config/opencode/scripts/eci-run.sh --mount-nas --workdir <cwd> -- <cmd argv...>",
    "compound: 含 && / ; / 管道 / 重定向 ⇒ --workdir <cwd> -- bash -lc '<整串命令>'（单条 argv 才直接 -- <argv...>）",
    "bypass: HEAVY_LOCAL=1 (同段前缀；有界：仅远端基建失败 / 已确认非 NAS 路径 —— P1 无门控，仅 build token 生效)",
    `entries: ${Object.values(ENTRY_LABELS).join(", ")}`,
    "scale: >60s | >=2 cores sustained | >2 GiB mem | full test suite / training / large-dir archive",
    `nas-prefixes: ${NAS_PREFIXES.join(", ")}`,
    "resources: 默认 --cpu 4 --mem 8 / 超时 3600s（RDDF_HEAVY_CPU / RDDF_HEAVY_MEM / RDDF_HEAVY_TIMEOUT 可调）",
    "-->",
  ].join("\n")
}
