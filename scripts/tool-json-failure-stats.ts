#!/usr/bin/env bun
/**
 * tool-json-failure-stats —— 只读统计「工具调用参数载荷失效」的按天失败率。
 *
 * 背景：Provider 偶发把流式 tool-call 的参数发坏（截断 / 整段缺失）。
 *   - **参数不是合法 JSON** ⇒ 宿主报 `tool.input-json`（旧宿主文案「工具输入无法解析为 JSON」）。
 *   - **参数载荷整段缺失** ⇒ 宿主把空串归一为 `{}` ⇒ 工具**带着空参数被执行**，
 *     表现为 `role-gate[contract]` / `commit-gate` / 宿主 schema 校验三类拒绝
 *     （2026-12-03 现场事故：Provider 发出的工具调用没有参数载荷）。
 *   - 参数被输出上限截断 ⇒ `tool.input-incomplete`。
 *
 * ⚠ **数据源（2026-12-03 修）**：宿主自 **2026-11-25** 起不再把 tool part 内嵌进
 *   `session_message.data.content`，改写入 `session_part` 表 ⇒ 只读内嵌字段的旧口径
 *   **自 11-25 起统计到 0 条**（监控静默失明）。本脚本改为**以 `session_part` 为主源**，
 *   并**兼容**旧的内嵌字段（11-24 之前；实测两种布局**不重叠** ⇒ 去重只是防御性）。
 *
 * 只读：以 `readonly` 打开会话库，不写任何文件。
 *
 * 用法：
 *   bun scripts/tool-json-failure-stats.ts                  # 最近 7 个自然日
 *   bun scripts/tool-json-failure-stats.ts --days 14
 *   bun scripts/tool-json-failure-stats.ts --since 2026-11-19
 *   bun scripts/tool-json-failure-stats.ts --json
 *   bun scripts/tool-json-failure-stats.ts --db /path/to/opencode.db
 *   bun scripts/tool-json-failure-stats.ts --model minimax-cn-openai/MiniMax-M3.1-Flash
 *   bun scripts/tool-json-failure-stats.ts --agent build
 *   bun scripts/tool-json-failure-stats.ts --judge --model <providerID/modelID> [--agent build] --days 5
 *
 * `--judge`：按 A/B 判据（`docs/CHANGELOG.md` v2.60 / `.rddf/reviews/build-model-route-switch-ab.md` §2）
 * 逐项 PASS/FAIL，**exit 0 = 通过**、**exit 1 = 未达判据**（参数/环境错误仍为 2）。判据只对该
 * `--model` 桶（可再按 `--agent` 收窄）计算 —— 别的 provider 的失败不得计入 A/B。
 * ⚠ **判据口径仍是 `input-json`**（历史 A/B 的定义，不擅自改）；`empty-args` **只报告不判定**
 *   （它是 2026-12-03 才发现的形态，另立判据时再纳入）。
 *
 * 指标：
 *   calls       工具调用总数（tool part）
 *   input-json  `state.error.type === "tool.input-json"`（provider 返回的参数不是合法 JSON）
 *   empty-args  `state.input` 是**空对象** `{}` **且该调用被拒**（参数载荷整段缺失 ⇒ 工具带着空参数被执行；
 *               合法无参调用成功 ⇒ 不计入）
 *   rate        input-json / calls
 *   incomplete  `state.error.type === "tool.input-incomplete"`（被输出 token 上限截断）
 */
import { Database } from "bun:sqlite"
import { existsSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"

const argv = process.argv.slice(2)
const flag = (name: string): string | undefined => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 ? argv[i + 1] : undefined
}
const has = (name: string): boolean => argv.includes(`--${name}`)

const dbPath = flag("db") ?? process.env.OPENCODE_DB ?? path.join(homedir(), ".local/share/opencode/opencode.db")
if (!existsSync(dbPath)) {
  console.error(`tool-json-failure-stats: 会话库不存在: ${dbPath}（用 --db 指定）`)
  process.exit(2)
}

const DAY_MS = 86_400_000
/** 本地时区的某天零点。 */
const startOfLocalDay = (d: Date): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const localDay = (ms: number): string => {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

const days = Number(flag("days") ?? 7)
const since = flag("since")
let cutoff: number
let windowLabel: string
if (since) {
  const t = Date.parse(`${since}T00:00:00`)
  if (!Number.isFinite(t)) {
    console.error(`tool-json-failure-stats: --since 需要 YYYY-MM-DD（收到 ${since}）`)
    process.exit(2)
  }
  cutoff = t
  windowLabel = `since ${since}`
} else {
  if (!Number.isFinite(days) || days <= 0) {
    console.error(`tool-json-failure-stats: --days 需要正整数（收到 ${flag("days")}）`)
    process.exit(2)
  }
  cutoff = startOfLocalDay(new Date()).getTime() - (days - 1) * DAY_MS
  windowLabel = `最近 ${days} 个自然日`
}

type Bucket = { calls: number; json: number; incomplete: number; empty: number }
const empty = (): Bucket => ({ calls: 0, json: 0, incomplete: 0, empty: 0 })

const byDay = new Map<string, Bucket>()
const byModel = new Map<string, Bucket>()
const byAgent = new Map<string, Bucket>()
const failures: Array<{ at: string; model: string; tool: string; error: string }> = []

// 范围收窄（`--judge` 必须给 `--model`：判据只对单一路径的桶成立）
const modelFilter = flag("model")
const agentFilter = flag("agent")
if (has("judge") && !modelFilter) {
  console.error("tool-json-failure-stats: --judge 需要 --model <providerID/modelID>（按单一路径的桶判定）")
  process.exit(2)
}

const db = new Database(dbPath, { readonly: true })

/** 一条 tool part 的计数字段（已从 part JSON 里抽出）。 */
type PartRow = {
  session_id: string
  call_id: string | null
  at: number
  tool: string
  errorType: string | null
  /** `state.input` 的紧凑 JSON 文本（`{}` = 空参数载荷）。 */
  input: string | null
  model: string
  agent: string
}

let partRows: PartRow[] = []
try {
  // ⚠ **主源 = `session_part`**（宿主 2026-11-25 起的布局；内嵌字段已为空 ⇒ 旧口径统计到 0）
  //   ⚠ **CROSS JOIN + INDEXED BY 是必须的**：`session_part` 没有独立的时间索引，
  //     默认计划会全表扫 `session_part`（10 万行 × json_extract ⇒ 几分钟）；
  //     强制「先按 `session_message.time_created`（有索引）筛消息、再按
  //     `session_part(session_id, message_id, ordinal)` 索引取 part」⇒ 秒级。
  partRows = db
    .query(
      `SELECT p.session_id AS session_id,
              p.call_id    AS call_id,
              p.time_created AS at,
              json_extract(p.data, '$.name')               AS tool,
              json_extract(p.data, '$.state.error.type')   AS errorType,
              json_extract(p.data, '$.state.input')        AS input,
              json_extract(m.data, '$.model.providerID')   AS prov,
              json_extract(m.data, '$.model.id')           AS mid,
              json_extract(m.data, '$.agent')              AS agent
         FROM session_message m
         CROSS JOIN session_part p INDEXED BY session_part_session_message_idx
              ON p.session_id = m.session_id AND p.message_id = m.id
        WHERE m.type = 'assistant' AND m.time_created >= ? AND p.type = 'tool'`,
    )
    .all(cutoff) as PartRow[]
} catch (e) {
  // ⚠ 兜底：库没有该索引（老库 / 第三方库）⇒ 去掉 INDEXED BY 再试一次（慢，但不出错）
  try {
    partRows = db
      .query(
        `SELECT p.session_id AS session_id,
                p.call_id    AS call_id,
                p.time_created AS at,
                json_extract(p.data, '$.name')               AS tool,
                json_extract(p.data, '$.state.error.type')   AS errorType,
                json_extract(p.data, '$.state.input')        AS input,
                json_extract(m.data, '$.model.providerID')   AS prov,
                json_extract(m.data, '$.model.id')           AS mid,
                json_extract(m.data, '$.agent')              AS agent
           FROM session_message m
           CROSS JOIN session_part p
                ON p.session_id = m.session_id AND p.message_id = m.id
          WHERE m.type = 'assistant' AND m.time_created >= ? AND p.type = 'tool'`,
      )
      .all(cutoff) as PartRow[]
  } catch (e2) {
    console.error(
      `tool-json-failure-stats: 读取 session_part 失败（库结构不匹配？）: ${e2 instanceof Error ? e2.message : String(e2)}`,
    )
    process.exit(2)
  }
}

/** 已计入的 part（按 `session_id:call_id` 去重）：旧内嵌字段与新表在迁移窗口内**同时**有数据。 */
const seen = new Set<string>()

/** 计入一条 tool part。 */
function countPart(at: number, model: string, agent: string, tool: string, errorType: string | null, input: string | null) {
  if (modelFilter !== undefined && model !== modelFilter) return
  if (agentFilter !== undefined && agent !== agentFilter) return
  const day = localDay(at)
  const dayBucket = byDay.get(day) ?? empty()
  const modelBucket = byModel.get(model) ?? empty()
  const agentBucket = byAgent.get(agent) ?? empty()
  byDay.set(day, dayBucket)
  byModel.set(model, modelBucket)
  byAgent.set(agent, agentBucket)
  dayBucket.calls++
  modelBucket.calls++
  agentBucket.calls++
  if (errorType === "tool.input-json") {
    dayBucket.json++
    modelBucket.json++
    agentBucket.json++
  } else if (errorType === "tool.input-incomplete") {
    dayBucket.incomplete++
    modelBucket.incomplete++
    agentBucket.incomplete++
  }
  // ⚠ **空参数载荷**：`state.input` 是空对象 **且该调用被拒** ⇒ 参数整段缺失（工具带着空参数被执行）。
  //   ⚠ 必须带 `errorType !== null` 条件：**合法的无参调用**（如 `list_projects({})`、`worktree_list()`）
  //   的 input 天然是 `{}` 且**成功** ⇒ 不计入（否则把「工具本来就无参」误报成失败）。
  if (input === "{}" && errorType !== null) {
    dayBucket.empty++
    modelBucket.empty++
    agentBucket.empty++
  }
  if (errorType === "tool.input-json" || errorType === "tool.input-incomplete" || (input === "{}" && errorType !== null)) {
    failures.push({
      at: new Date(at).toLocaleString("sv-SE"),
      model,
      tool,
      // ⚠ **空参数优先标注**：它与 error type 正交（宿主报的是门控/校验的错，不是 `tool.input-json`）
      error: input === "{}" ? "empty-args" : String(errorType),
    })
  }
}

for (const row of partRows) {
  const key = `${row.session_id}:${row.call_id ?? ""}`
  if (row.call_id) seen.add(key)
  const model = row.prov && row.mid ? `${row.prov}/${row.mid}` : "(unknown)"
  countPart(row.at, model, String(row.agent ?? "(unknown)"), String(row.tool ?? "?"), row.errorType, row.input)
}

// ⚠ **旧内嵌字段**（宿主 2026-11-25 之前）：宿主把 tool part 放在 `session_message.data.content` 里。
//   ⚠ **两种布局实测不重叠**（2026-12-03 全库只读核对：内嵌 tool part 172,801 条、session_part tool part 58,982 条，
//     **同时存在于两者的 call = 0** ⇒ 不存在双计；11-24 之前只有内嵌、11-24 起只有 session_part）⇒
//     下面的去重是**防御性**的（键不相等时不误合并），不是「修双计」。
let legacyRows: Array<{ session_id: string; time_created: number; data: string }> = []
try {
  legacyRows = db
    .query(
      `SELECT session_id, time_created, data
         FROM session_message
        WHERE type = 'assistant' AND time_created >= ?
          AND json_array_length(json_extract(data, '$.content')) > 0`,
    )
    .all(cutoff) as Array<{ session_id: string; time_created: number; data: string }>
} catch (e) {
  console.error(`tool-json-failure-stats: 读取旧内嵌字段失败（忽略）: ${e instanceof Error ? e.message : String(e)}`)
}
for (const row of legacyRows) {
  let msg: any
  try {
    msg = JSON.parse(row.data)
  } catch {
    continue
  }
  const model = msg?.model ? `${msg.model.providerID}/${msg.model.id}` : "(unknown)"
  const agent = String(msg?.agent ?? "(unknown)")
  for (const part of msg?.content ?? []) {
    if (part?.type !== "tool") continue
    // ⚠ 去重键 = **tool call id**：宿主把 tool part 的 `id` 字段直接写成 `call_…`
    //   （实测：`session_part.call_id` 列 == `json_extract(session_part.data,'$.id')` == 旧内嵌 part 的 `id`），
    //   故两路键相等；`callID` 字段在真实数据里**不存在**，保留为兜底（未来宿主若加字段也不会误判）。
    const id = String(part.callID ?? part.id ?? "")
    if (id && seen.has(`${row.session_id}:${id}`)) continue
    if (id) seen.add(`${row.session_id}:${id}`)
    const input =
      part?.state?.input === undefined || part?.state?.input === null
        ? null
        : JSON.stringify(part.state.input)
    countPart(
      row.time_created,
      model,
      agent,
      String(part.name ?? "?"),
      part?.state?.error?.type ? String(part.state.error.type) : null,
      input,
    )
  }
}
db.close()

const total = empty()
for (const b of byDay.values()) {
  total.calls += b.calls
  total.json += b.json
  total.incomplete += b.incomplete
  total.empty += b.empty
}
const rate = (b: Bucket): string => (b.calls === 0 ? "-" : `${((b.json / b.calls) * 100).toFixed(2)}%`)
const emptyRate = (b: Bucket): string => (b.calls === 0 ? "-" : `${((b.empty / b.calls) * 100).toFixed(2)}%`)

/**
 * `--judge` 的判据（`.rddf/reviews/build-model-route-switch-ab.md` §2）：
 *   C1 活跃日（calls ≥ 500）≥ 3 天    —— 防「单日凑量」；
 *   C2 单日熔断：任一日（calls ≥ 500）失败率 > 0.5% ⇒ FAIL；
 *   C3 窗口总量 ≥ 5,000 calls 且总率 < 0.2%（基线 1.07% 的 1/5）；
 *   C4 0 失败且 n ≥ 5,000 ⇒ **提前通过**（rule-of-three 95% 上界 3/n ≈ 0.06%）。
 * 结论 = C4 ∨ (C1 ∧ C2 ∧ C3)。C4 的 n 门槛取 5,000：判据原文把「0 失败」与
 * 「n≈5,000 时上界 0.06%」绑在一起，低样本的 0 失败不构成通过证据。
 */
const judged = has("judge")
let verdictPass = false
if (judged) {
  const minActiveDays = 3
  const dailyCallFloor = 500
  const dailyRateCeil = 0.005
  const totalCallFloor = 5_000
  const totalRateCeil = 0.002

  const dayRows = [...byDay].sort(([a], [b]) => a.localeCompare(b))
  const activeDays = dayRows.filter(([, b]) => b.calls >= dailyCallFloor)
  const breaches = dayRows.filter(([, b]) => b.calls >= dailyCallFloor && b.json / b.calls > dailyRateCeil)
  const totalRate = total.calls === 0 ? 0 : total.json / total.calls
  const early = total.json === 0 && total.calls >= totalCallFloor

  const criteria = [
    {
      id: "C1",
      ok: activeDays.length >= minActiveDays,
      detail: `活跃日（calls ≥ ${dailyCallFloor}）${activeDays.length} 天，需 ≥ ${minActiveDays}（${activeDays.map(([d, b]) => `${d}=${b.calls}`).join(" ") || "无"}）`,
    },
    {
      id: "C2",
      ok: breaches.length === 0,
      detail:
        breaches.length === 0
          ? `无单日 > ${(dailyRateCeil * 100).toFixed(1)}%（检查了 ${activeDays.length} 个活跃日）`
          : `单日熔断：${breaches.map(([d, b]) => `${d}=${rate(b)}(${b.json}/${b.calls})`).join(" ")}`,
    },
    {
      id: "C3",
      ok: total.calls >= totalCallFloor && totalRate < totalRateCeil,
      detail: `总量 ${total.calls} calls（需 ≥ ${totalCallFloor}）/ 总率 ${total.calls === 0 ? "-" : (totalRate * 100).toFixed(2) + "%"}（需 < ${(totalRateCeil * 100).toFixed(1)}%）`,
    },
    {
      id: "C4",
      ok: early,
      detail: early
        ? `0 失败且 n=${total.calls}（rule-of-three 95% 上界 ${((300 / total.calls) || 0).toFixed(2)}%）`
        : `0 失败提前通过需 n ≥ ${totalCallFloor}（当前 n=${total.calls}，input-json=${total.json}）`,
    },
  ]
  const c = (id: string) => criteria.find((x) => x.id === id)!
  verdictPass = c("C4").ok || (c("C1").ok && c("C2").ok && c("C3").ok)

  if (has("json")) {
    console.log(
      JSON.stringify(
        {
          db: dbPath,
          window: windowLabel,
          model: modelFilter,
          agent: agentFilter ?? null,
          total,
          rate: total.calls === 0 ? null : totalRate,
          byDay: Object.fromEntries(dayRows),
          criteria,
          verdict: verdictPass ? "pass" : "fail",
          early: early,
        },
        null,
        2,
      ),
    )
  } else {
    console.log(`判定范围: ${modelFilter}${agentFilter ? ` / agent=${agentFilter}` : ""}`)
    console.log(`窗口: ${windowLabel}`)
    console.log(
      `样本: ${total.calls} calls / input-json ${total.json} / incomplete ${total.incomplete} / empty-args ${total.empty}（empty-args 只报告不判定）\n`,
    )
    for (const x of criteria) console.log(`[${x.ok ? "PASS" : "FAIL"}] ${x.id} ${x.detail}`)
    console.log(`\n结论: ${verdictPass ? "PASS" : "FAIL"}${c("C4").ok ? "（C4 提前通过）" : ""}`)
  }
  process.exitCode = verdictPass ? 0 : 1
}

if (!judged && has("json")) {
  console.log(
    JSON.stringify(
      {
        db: dbPath,
        window: windowLabel,
        total,
        rate: total.calls === 0 ? null : total.json / total.calls,
        byDay: Object.fromEntries([...byDay].sort(([a], [b]) => a.localeCompare(b))),
        byModel: Object.fromEntries([...byModel].sort(([, a], [, b]) => b.calls - a.calls)),
        byAgent: Object.fromEntries([...byAgent].sort(([, a], [, b]) => b.calls - a.calls)),
        failures: failures.slice(-20).reverse(),
      },
      null,
      2,
    ),
  )
} else if (!judged) {
  console.log(`库: ${dbPath}`)
  console.log(`窗口: ${windowLabel}\n`)
  const head = ["日期", "calls", "input-json", "rate", "incomplete", "empty-args", "empty-rate"]
  const lines: string[][] = [...byDay]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, b]) => [
      day,
      String(b.calls),
      String(b.json),
      rate(b),
      String(b.incomplete),
      String(b.empty),
      emptyRate(b),
    ])
  lines.push([
    "合计",
    String(total.calls),
    String(total.json),
    rate(total),
    String(total.incomplete),
    String(total.empty),
    emptyRate(total),
  ])
  const widths = head.map((h, i) => Math.max(h.length, ...lines.map((l) => l[i].length)))
  const fmt = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i])).join("  ")
  console.log(fmt(head))
  console.log(widths.map((w) => "-".repeat(w)).join("  "))
  for (const l of lines) console.log(fmt(l))

  console.log("\n按模型：")
  for (const [model, b] of [...byModel].sort(([, a], [, b]) => b.calls - a.calls)) {
    console.log(
      `  ${model.padEnd(40)} calls=${String(b.calls).padEnd(7)} input-json=${String(b.json).padEnd(4)} rate=${rate(b)} empty-args=${String(b.empty).padEnd(4)} empty-rate=${emptyRate(b)}`,
    )
  }

  console.log("\n按 agent：")
  for (const [agent, b] of [...byAgent].sort(([, a], [, b]) => b.calls - a.calls)) {
    console.log(
      `  ${agent.padEnd(20)} calls=${String(b.calls).padEnd(7)} input-json=${String(b.json).padEnd(4)} rate=${rate(b)} empty-args=${String(b.empty).padEnd(4)} empty-rate=${emptyRate(b)}`,
    )
  }

  if (failures.length > 0) {
    console.log(`\n最近 ${Math.min(failures.length, 8)} 次失败：`)
    for (const f of failures.slice(-8).reverse()) console.log(`  ${f.at}  ${f.model}  ${f.tool}  (${f.error})`)
  }
}
