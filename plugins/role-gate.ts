/**
 * role-gate —— **角色感知写门**的宿主接线（ADR-role-aware-permissions D2 / D3）
 *
 * 纯逻辑在 `../lib/role-policy.ts`（角色→写根的**单一真源**）+ `../lib/role-identity.ts`
 * （身份解析的**单一落点**）—— 本文件**只做接线**：取会话 → 取角色 → 判定 → 拒绝时抛错。
 *
 * 门控面（ADR D2）：`edit` / `write` 两个工具；`shell` 写盘**不在**门控内（D5① 免宣称）。
 *
 * ⚠ **执行点缺席**（D5⑥）：插件未激活 / `--standalone` / 改插件后未 `service restart` ⇒
 *   本门控**不生效**（D6 租约另有两个不随插件消失的执行点）。
 */
import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"

import { Plugin } from "@opencode/plugin"

import { appendLedger, canonicalRoot, redactAndTruncate } from "../lib/delegate-core.ts"
import { expireFreePhaseIfStale, isFreePhaseFrozen } from "../lib/handoff.ts"
import { DEFAULT_HANDOFF_CONFIG, parseConfig } from "../lib/model-fallback-core.ts"
import { readSessionPartition, resolveRole } from "../lib/role-identity.ts"
import { checkLeaseForWrite } from "../lib/role-lease.ts"
import { defaultGovernanceRoot, diagnoseWriteTarget, evaluateWrite, extractWriteTarget } from "../lib/role-policy.ts"

const WRITE_TOOLS = new Set(["edit", "write"])

/**
 * 治理面清单**降级告警**的去重记忆（同一告警只报一次）。
 *
 * ⚠ 清单**每次判定都重读**（不缓存 ⇒ 配置改完下一次写调用即生效）⇒ 不去重会每次写调用刷一行。
 * ⚠ 这是**告警去重**，不是清单缓存 —— 生效清单永远是当次读到的结果。
 */
let lastGovernanceWarning = ""

/** 收尾态冻结超时（与 model-fallback 插件同一配置来源；读不到 ⇒ 默认值）。 */
function handoffFreezeTimeoutMs(): number {
  const file = process.env.MODEL_FALLBACK_CONFIG || path.join(homedir(), ".config", "opencode", "model-fallback.json")
  try {
    return parseConfig(JSON.parse(readFileSync(file, "utf8"))).handoff.freezeTimeoutMs
  } catch {
    return DEFAULT_HANDOFF_CONFIG.freezeTimeoutMs
  }
}

/** 该会话是否在 `pair.json` 里登记过（派发面登记的权威标记；文件缺失/损坏 ⇒ false）。 */
function isRegisteredBackend(stateRoot: string, sessionID: string): boolean {
  try {
    const raw = readFileSync(path.join(stateRoot, ".rddf", "state", "pair.json"), "utf8")
    const doc = JSON.parse(raw) as { pairs?: Record<string, unknown> }
    return !!(doc?.pairs && typeof doc.pairs === "object" && sessionID in doc.pairs)
  } catch {
    return false
  }
}

export default Plugin.define({
  id: "role-gate",
  async setup(ctx) {
    await ctx.tool.hook("execute.before", async (event: any) => {
      const tool = event?.tool
      if (typeof tool !== "string" || !WRITE_TOOLS.has(tool)) return

      const rawInput = event?.input
      const input = rawInput ?? {}
      // ⚠ 宿主字段名是 `path`（层 2 e2e 实测）—— ⚠️ 该实测**只对 `path` 形态成立**：
      //   宿主的 `edit`/`write` input schema 是 `additionalProperties: false`，而核心插件
      //   `tool-input-repair` 挂在**同一个** `execute.before`、注册更早，会**删掉未声明的键**
      //   ⇒ 形如 `file_path` / `filePath` / `file` 的别名键**在到达本门控前已消失**
      //   （现场数据 2026-11-30：3 仓 6 会话）。⇒ 取不到 ⇒ **fail-closed**（不得静默放行），
      //   且**不得**把原因归为「工具契约变更」（真因见下）。
      const filePath = extractWriteTarget(input)
      if (!filePath) {
        // ⚠ **只报形状，不报值**（值是文件内容）⇒ 键名也要消毒（键名由模型控制）。
        //   ⚠ 诊断用**原始** input（不取归一后的 `{}`）⇒ `kind` 忠实反映真实形态
        //   （`null` / `undefined` 不会被 `?? {}` 抹成 `object`）。
        const d = diagnoseWriteTarget(rawInput, tool === "edit" ? "edit" : "write")
        const intent = d.intentKeys.length > 0 ? `有写意图键 [${d.intentKeys.map((k) => `\`${k}\``).join(", ")}] 但无路径键` : "无路径键、也无写意图键"
        const pathState = d.pathKey.present
          ? `存在（值类型 ${d.pathKey.valueKind}，非空=${d.pathKey.nonEmpty}）`
          : "不存在"
        // ⚠ **两种形状分开判读**（顶层键为空 ≠ 有键但无路径键）：前者说明**参数载荷没到达工具**，
        //   后者才是「路径键没解析出来」。混成一句话会把排查引向错误方向（2026-12-03 现场事故：
        //   Provider 发出的工具调用**没有参数载荷**，宿主把空串归一为 `{}` ⇒ 门控看到的顶层键 = []）。
        const shape =
          d.keys.length === 0
            ? "  · 判读（**顶层键为空** ⇒ 参数载荷没到达工具；下列成因**不足以**区分，但调用方知道）：\n" +
              "      ① Provider 发出的工具调用**没有参数载荷**（宿主把空串归一为 `{}`）⇒ **与本门控无关**：换模型或重试即可（同一轮里其它调用可能正常）；\n" +
              "      ② 宿主 tool-input-repair 按 additionalProperties=false 删掉了**全部**未声明键（edit/write 只声明 path）。\n"
            : "  · 判读（**有键但无路径键**；下列成因**不足以**区分，但调用方知道）：\n" +
              "      ① 宿主 tool-input-repair 按 additionalProperties=false 删除了未声明的路径别名键（edit/write 只声明 path）；\n" +
              "      ② Provider 发出的参数载荷不完整（只带了部分键）；\n" +
              "      ③ 本调用本就缺 schema 必填的 path，宿主也会拒，与门控无关。\n"
        throw new Error(
          `role-gate[contract]: 无法从 ${tool} 的参数解析目标路径 ⇒ 拒绝写类调用（fail-closed）\n` +
            `  · input 类型 = ${d.kind}；顶层键 = [${d.keys.map((k) => `\`${k}\``).join(", ")}]；写意图 = ${intent}\n` +
            `  · path 键 = ${pathState}\n` +
            shape +
            `      事后取证：该 tool part 的 state.input 只保留**到达门控时**的形状（宿主 tool-input-repair 在本门控之前执行 ⇒ 更早的原始键不可见）。\n` +
            `  · 下一步：用 path 提供目标路径后重试（反复出现同一形状 ⇒ 换模型：该模型可能发出无参数的工具调用）`,
        )
      }

      // ⚠ 身份不可判定 ⇒ **fail-closed**（`design.md` D9.2 的 seam 契约），不得静默放行
      const sessionID = typeof event?.sessionID === "string" ? event.sessionID : ""
      if (!sessionID) {
        throw new Error("role-gate: 无 sessionID ⇒ 身份不可判定 ⇒ 拒绝写类调用（fail-closed）")
      }
      let session: any
      try {
        session = await ctx.session.get({ sessionID })
      } catch (e: any) {
        throw new Error(`role-gate: 取会话失败（${e?.message ?? e}）⇒ 身份不可判定 ⇒ 拒绝写类调用（fail-closed）`)
      }
      const agent = typeof session?.agent === "string" ? session.agent : ""
      if (!agent) {
        throw new Error("role-gate: 会话 agent 缺失 ⇒ 身份不可判定 ⇒ 拒绝写类调用（fail-closed）")
      }

      // 身份解析的**单一落点**（AC16）：门控与租约都从这里取角色
      // ⚠ **不用 `process.cwd()`**（critic BLOCKER B4）：一个插件进程只有一个 cwd，而同进程可能服务
      //   多个 location（多仓 / worktree）⇒ 用进程 cwd 会把 `repoRoot` 取成**另一个仓**的根，
      //   目标文件落进「④ 仓库外 ⇒ 不限制」分支 ⇒ 门控整条 **fail-open**。
      //   会话自己的目录在 `session.location.directory`（与 `lib/delegate-async.ts` 同源取法）。
      const loc = (session as any)?.location?.directory
      const cwd = typeof loc === "string" && loc.length > 0 ? loc : process.cwd()
      const { stateRoot, workRoot } = canonicalRoot(cwd)
      const resolved = resolveRole({
        stateRoot,
        // ⚠ `globalRoot` 是**仓根**语义（`resolveRole` 内部拼 `.rddf/state/role.json`）
        //   ⇒ 传 `~/.rddf/state` 会查成 `~/.rddf/state/.rddf/state/role.json` ⇒ 全局步恒空 ⇒ 恒落 general。
        globalRoot: homedir(),
        sessionID,
        agent,
      })

      // 后端识别（AC17）：`parentID` 不可靠（`ctx.session.create` 不设）⇒ 补两条登记面判据
      const partition = readSessionPartition(stateRoot, sessionID)
      // 收尾期冻结（D12）：先做超时终态（删除过期标记），再读「文件存在即冻结」（损坏 ⇒ fail-closed）
      expireFreePhaseIfStale(stateRoot, sessionID, handoffFreezeTimeoutMs())
      const freePhase = isFreePhaseFrozen(stateRoot, sessionID)
      const result = evaluateWrite({
        agent,
        parentID: session?.parentID ?? null,
        registeredBackend: isRegisteredBackend(stateRoot, sessionID),
        partitionRoleClass: partition?.roleClass ?? null,
        role: resolved.role,
        action: tool === "edit" ? "edit" : "write",
        filePath,
        cwd,
        repoRoot: workRoot,
        sessionID,
        stateRoot,
        freePhase,
      })

      // ⚠ **治理面清单降级告警**（ADR-governance-paths-ownership D2.4）：配置缺失 / 损坏 / 缺核心集
      //   ⇒ 运行期回退**内置默认清单**（**不是全拒** ⇒ 修复通道保持开放）。
      //   告警必须**可见**：否则「配置坏了」就退化成一次静默的覆盖面收缩。
      if (result.governanceWarning) {
        if (result.governanceWarning !== lastGovernanceWarning) {
          lastGovernanceWarning = result.governanceWarning
          console.error(`role-gate: ${result.governanceWarning}`)
        }
      } else {
        // ⚠ **恢复即复位**：配置修好后必须清零去重记忆 ⇒「坏 → 修 → 同款再坏」**仍会**告警
        //   （oracle finding①：否则第二次坏永久静默 —— 那正是「配置坏了无人察觉」的唯一可达路径）。
        lastGovernanceWarning = ""
      }

      // 治理面留痕（review §6.5）：治理面写入的**放行与拒绝都记一行**（审计 / 事后取证 ——
      // 此前门控只有 throw，谁在什么角色下改过治理面没有落盘痕迹）。
      // ⚠ 留痕失败**只告警、不影响判定**：审计面不得成为新的失败点。
      // ⚠ 只记**门控生效**的会话（`gated`）：后端 / 非 build 主会话不归本门控判（D3）。
      const logGate = (decision: "allow" | "deny", reason?: string): void => {
        if (!result.gated || !result.governance.hit) return
        try {
          appendLedger(stateRoot, {
            event: "role_gate_write",
            decision,
            role: resolved.role,
            agent,
            action: tool,
            session_id: sessionID,
            path: result.governance.relPath,
            ...(reason ? { reason: redactAndTruncate(reason, 400) } : {}),
            at: new Date().toISOString(),
          })
        } catch (e: any) {
          console.error(`role-gate: 留痕写入失败（不影响判定）: ${e?.message ?? e}`)
        }
      }

      if (!result.allowed) {
        logGate("deny", result.message)
        throw new Error(result.message ?? "role-gate: 拒绝")
      }

      // ⚠ **门控跳过的会话**（被派发后端 / 非 build 主会话）**不参与租约校验**：
      //   D6 规定「后端的工作角色 = 它的 `role_class`」，而后端租约由**派发临界区**
      //   （`claimSlot`）按 `role_class` 占用；若这里再用**身份链解析出的角色**去查/占租约，
      //   会给后端占一条**错的**角色键（层 2 实测：role_class=verifier 的后端占出了 `builder` 键
      //   ⇒ 主会话之后想用 builder 就假冲突）。⇒ 只对 `gated === true` 的会话校验租约。
      if (!result.gated) return

      // ② 角色租约围栏（**每次**写类工具调用都校验 —— ADR D6 执行点③）：
      //    持有者 + `claim_gen` 都要对得上；被接管 ⇒ 拒绝（模型只能读 + 报告）。
      //    ⚠ **不传 hostProbe**：当前**全仓**没有任何生产调用点传它（`ctx.session.get`
      //    对已死会话仍返回记录 ⇒ 探针恒真 ⇒ 死会话永远挡不住写类工具）；
      //    ⇒ 判活落 `heartbeat_at` TTL 兜底（由租约侧在每次写调用时续心跳维持有效）。
      const lease = checkLeaseForWrite({
        stateRoot,
        workRoot,
        role: resolved.role,
        sessionID,
        warnSink: (m: string) => console.error(m),
      })
      if (!lease.ok) {
        logGate("deny", lease.message)
        throw new Error(lease.message ?? "role-gate: 租约校验失败")
      }
      logGate("allow")
    })
  },
})
