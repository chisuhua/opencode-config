/**
 * subagent 输入契约的**宿主接线**（纯逻辑在 ../lib/subagent-contract-core.ts）。
 *
 * 三个时点，三层防护：
 *
 *   L3  session.hook("context")      —— 每个模型请求前，把契约写进 subagent 工具描述
 *                                       （父模型在生成 prompt 之前就能看到判据；
 *                                         opencode 自己就用同一手法注入 "Available subagents:"）
 *   L1  tool.hook("execute.before")  —— 父模型刚采样出 tool call、执行之前拦截
 *                                       （不合规 → 抛错 → 内部包成 Tool.Error → 模型看到原因 → 同回合重试；
 *                                         合规 → 放行，不改写 input）
 *   L2  session.hook("prompt")       —— 子会话消息落库前兜底（覆盖 command / 插件等其他写入路径）
 *
 * 强度由 ~/.config/opencode/subagent-contract.json 决定，默认 **warn**（只记录不拦）：
 *   { "mode": "warn" | "enforce" | "off", "agents": { "critic": { "mode": "enforce" } } }
 * 配置**每次调用都重读**（文件很小）→ 改配置即时生效，不需要重启或重载插件。
 *
 * 沙箱约束（与 plugins/model-fallback.ts 头注释一致）：
 *   宿主只提供 `effect` 与 `@opencode/plugin` 两个外部包；node 内置模块可用；
 *   相对路径 import ../lib/*.ts 可用。
 */
import { appendFileSync, mkdirSync, readFileSync } from "node:fs"

import { canonicalRoot } from "../lib/delegate-core.ts"
import { type LogBasis, resolveLogPath } from "../lib/subagent-contract-core.ts"
import { isGitVisiblePath } from "../lib/path-scope.ts"
import { homedir } from "node:os"
import path from "node:path"

import { Plugin } from "@opencode/plugin"

import {
  type CompliantState,
  type ContractConfig,
  applyContextInjection,
  gate,
  pruneState,
} from "../lib/subagent-contract-core.ts"

const CONFIG_PATH = path.join(homedir(), ".config", "opencode", "subagent-contract.json")
const DEFAULT_LOG = path.join(homedir(), ".local", "share", "opencode", "subagent-contract.log")

/** 跨调用状态：父会话 + agent → 上一次调用的复审模式 + 时间戳（进程内内存，重启即失效）。 */
const state: CompliantState = new Map()

/** 状态清理节流：每 N 次调用清一次过期项，避免长驻 server 下 Map 无限增长 */
let callsSincePrune = 0
const PRUNE_EVERY = 50

/**
 * L3 注入的一次性标记。
 *
 * 注入发生在**每个模型请求前**（session.hook("context")），逐次记日志会淹没日志文件；
 * 但完全不记 ⇒ 线上无法判断"契约到底有没有注入进工具描述"（工具描述不进日志、不进 DB，
 * 服务端也没有 tool 列表接口）⇒ 每进程只记第一条，既可观测又不刷屏。
 */
let l3InjectedLogged = false

function loadConfig(): ContractConfig {
  try {
    return JSON.parse(readFileSync(CONFIG_PATH, "utf8")) as ContractConfig
  } catch {
    return {}
  }
}

/**
 * 写一行违规日志。
 *
 * ⚠ **W4 守卫**：配置落点 `config.log` 若落在**当前会话的 canonical `workRoot`** 内 ⇒ 该文件会进入
 * `delegate` 的交付证据面 ⇒ 被算成「后端的产出」（假越界 + `artifacts` 抬高）⇒ 改用默认的**仓外**落点，
 * 并在记录里标注改写来源与原因（**保留证据，不丢记录**）。判定逻辑在
 * `lib/subagent-contract-core.ts::resolveLogPath`（纯函数，可单测）。
 */
function log(config: ContractConfig, record: Record<string, unknown>, basis?: LogBasis): void {
  try {
    const decision = resolveLogPath(config, basis, DEFAULT_LOG)
    mkdirSync(path.dirname(decision.file), { recursive: true })
    appendFileSync(
      decision.file,
      JSON.stringify({
        at: new Date().toISOString(),
        ...(decision.redirected
          ? { log_redirected_from: decision.configured, log_redirected_reason: decision.reason }
          : {}),
        ...record,
      }) + "\n",
    )
  } catch {
    /* 日志失败不得影响主流程 */
  }
}

/**
 * 当前会话的**判定基准**（canonical `workRoot` + **Git 可见性**判定）。
 *
 * ⚠ 可见性判定是**注入的 git 事实**（`lib/path-scope.ts::isGitVisiblePath`）⇒
 * 「被 git ignore 的路径」**不算**污染（实测依据：e2e 的隔离日志在 `<repo>/.tmp-sc/`（被 ignore）⇒
 * 按「路径包含」判定会误改写并打断 e2e）。
 */
async function sessionLogBasis(ctx: any, sessionID: unknown): Promise<LogBasis | undefined> {
  const workRoot = await sessionWorkRoot(ctx, sessionID)
  if (!workRoot) return undefined
  return { workRoot, isVisible: (abs: string) => isGitVisiblePath(workRoot, abs) }
}

/** 当前会话的 canonical `workRoot`（判「日志落点是否在仓内」的基准）。 */
async function sessionWorkRoot(ctx: any, sessionID: unknown): Promise<string | undefined> {
  if (typeof sessionID !== "string" || sessionID.length === 0) return undefined
  try {
    const s = await ctx.session.get({ sessionID })
    const dir = (s as any)?.location?.directory ?? (s as any)?.directory
    if (typeof dir !== "string" || dir.length === 0) return undefined
    return canonicalRoot(dir).workRoot
  } catch {
    return undefined
  }
}

export default Plugin.define({
  id: "subagent-contract",
  async setup(ctx) {
    // ── L3：把契约注入 subagent 工具描述（生成前可见） ──────────────────────────
    await ctx.session.hook("context", (event: any) => {
      const config = loadConfig()
      const injected = applyContextInjection(event?.tools?.subagent, config)
      if (injected && !l3InjectedLogged) {
        l3InjectedLogged = true
        log(config, { level: "info", gate: "L3", event: "injected", agent: "critic", mode: config.mode ?? "warn" })
      }
    })

    // ── L1：执行前拦截（父模型刚采样出的 tool call） ───────────────────────────
    await ctx.tool.hook("execute.before", (event: any) => {
      if (event?.tool !== "subagent") return
      const input = event.input ?? {}
      const agent = typeof input.agent === "string" ? input.agent : ""
      if (!agent) return

      const config = loadConfig()
      const result = gate(
        {
          agent,
          prompt: typeof input.prompt === "string" ? input.prompt : "",
          // 续接（传了 sessionID）只是补充说明，不要求完整字段集
          isResume: typeof input.sessionID === "string" && input.sessionID.length > 0,
          parentSessionID: typeof event.sessionID === "string" ? event.sessionID : undefined,
        },
        config,
        state,
      )

      // 状态清理（节流）：避免长驻 server 下 Map 无限增长
      if (++callsSincePrune >= PRUNE_EVERY) {
        callsSincePrune = 0
        pruneState(state)
      }

      if (!result.shouldLog) return

      // ⚠ W4：落点判定用**当前会话的 canonical workRoot + Git 可见性**（不是进程 cwd）。
      // ⚠⚠ **必须放在不阻塞的续段里**：拿会话目录要 `await ctx.session.get(...)` ⇒ 若在 `throw` 之前 await，
      //   **抛错就变成异步 rejection** ⇒ 宿主对 async hook 的抛错语义与同步 throw **不同**
      //   ⇒ 实测 e2e 的 SC-7 / SC-8「期望被拒」直接失效（门禁不再拦截）。
      // ⇒ **阻塞判定与抛出保持同步**（与本次改动前的语义逐字一致），日志写入另走续段。
      void (async () => {
        const basis = await sessionLogBasis(ctx, event?.sessionID)
        log(
          config,
          {
            // 豁免（复审轮）也记，但用不同 level：线上要能区分"放行因为豁免"与"放行因为合规"
            level: result.evaluation.exempted ? "exempted" : "violation",
            gate: "L1",
            mode: result.mode,
            agent,
            parentSessionID: event?.sessionID,
            isResume: typeof input.sessionID === "string" && input.sessionID.length > 0,
            exempted: result.evaluation.exempted,
            exemption: result.evaluation.exemption,
            violations: result.evaluation.violations,
            profileMissing: result.evaluation.profileMissing === true,
            // 档位缺失单独成事件，便于统计「档位声明率」（复审轮豁免也会命中）
            ...(result.evaluation.profileMissing ? { event: "profile_missing" } : {}),
          },
          basis,
        )
      })().catch(() => {
        /* 日志失败不得影响判定（与既有口径一致） */
      })

      if (result.blocked) throw new Error(result.message ?? "subagent input rejected")
    })

    // ── L2：落库前兜底（覆盖 command / 插件等其他写入路径） ─────────────────────
    // 注意：**本钩子不得抛错**。宿主契约（packages/core/src/plugin/hooks.ts）明确规定
    // 只有 tool.execute.before 允许失败（失败 → 受控 Tool.Error，调用在执行前被拒）；
    // session 域的钩子抛错会把流程打成 defect。因此 L2 只做**检测 + 记录**，
    // 硬拦截由 L1 负责；command(subagent:true) 这类不经 tool 的路径只能被检出、不能被拦。
    await ctx.session.hook("prompt", async (event: any) => {
      const text = event?.prompt?.text
      if (typeof text !== "string") return

      const session = await ctx.session.get({ sessionID: event.sessionID })
      if (!session?.parentID) return // 主会话的 user 消息不受契约约束

      const agent = session.agent
      if (!agent) return
      const config = loadConfig()

      // 续接判定：子会话已有 user 消息 → 本条是续接（不是首轮）
      // （prompt 钩子在落库前触发 → 已有消息数 = 首轮之后的条数）
      let isResume = false
      try {
        const history = await ctx.session.context({ sessionID: event.sessionID })
        isResume = history.some((m: any) => m.type === "user")
      } catch {
        isResume = false
      }

      const result = gate(
        {
          agent,
          prompt: text,
          isResume,
          parentSessionID: session.parentID,
          // 长度由 L1 负责；L2 只兜底"小节齐不齐"，避免续接轮被长度下限误伤
          checkLength: false,
        },
        config,
        state,
      )
      if (!result.shouldLog) return

      // ⚠ W4：同 L1 —— 用**当前会话的 canonical workRoot + Git 可见性**判落点
      const sessionDir = (session as any)?.location?.directory ?? (session as any)?.directory
      const workRoot =
        typeof sessionDir === "string" && sessionDir.length > 0 ? canonicalRoot(sessionDir).workRoot : undefined
      const basis: LogBasis | undefined = workRoot
        ? { workRoot, isVisible: (abs: string) => isGitVisiblePath(workRoot, abs) }
        : undefined
      log(config, {
        level: result.evaluation.exempted ? "exempted" : "violation",
        gate: "L2",
        mode: result.mode,
        enforceable: false, // session 域钩子不能失败 → 本路径只能检出，不能拦
        agent,
        parentSessionID: session.parentID,
        childSessionID: event.sessionID,
        exempted: result.evaluation.exempted,
        exemption: result.evaluation.exemption,
        violations: result.evaluation.violations,
        profileMissing: result.evaluation.profileMissing === true,
        ...(result.evaluation.profileMissing ? { event: "profile_missing" } : {}),
      }, basis)
    })
  },
})
