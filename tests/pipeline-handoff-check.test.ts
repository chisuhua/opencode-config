import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import {
  checkTrial,
  DEFAULT_MAX_BRIEF_BYTES,
  parseLedger,
  parseManifest,
  parseResult,
  REQUIRED_SECTIONS,
} from "../scripts/pipeline-handoff-check.ts"

// ── fixture 工具 ────────────────────────────────────────────────────────────
interface ResultSpec {
  nodeId?: string
  runId?: string
  goalKey?: string
  dispatchId?: string
  startedAt?: string
  completedAt?: string
  inputs?: { nodeId: string; manifestPath: string; version?: string }[]
  outputs?: string[]
  acceptance?: string[]
  decisions?: { id: string; text: string }[]
  assumptions?: string[]
  openQuestions?: string[]
  failures?: string[]
  carried?: { nodeId: string; decisionId: string }[]
  /** 故意省略的小节编号（1..9） */
  omitSections?: number[]
  /** 故意留空 §2（默认无 inputs 时写 `- (none)`） */
  emptyInput?: boolean
}

function resultBody(spec: ResultSpec): string {
  const omit = new Set(spec.omitSections ?? [])
  const out: string[] = []
  const sec = (no: number, title: string, lines: string[]) => {
    if (omit.has(no)) return
    out.push(`## ${no}. ${title}`)
    out.push(...lines)
    out.push("")
  }
  const idLines: string[] = []
  if (spec.nodeId) idLines.push(`- node_id: ${spec.nodeId}`)
  if (spec.runId) idLines.push(`- run_id: ${spec.runId}`)
  if (spec.goalKey) idLines.push(`- goal_key: ${spec.goalKey}`)
  if (spec.dispatchId) idLines.push(`- dispatch_id: ${spec.dispatchId}`)
  if (spec.startedAt) idLines.push(`- started_at: ${spec.startedAt}`)
  if (spec.completedAt) idLines.push(`- completed_at: ${spec.completedAt}`)
  sec(1, "标识", idLines)
  sec(
    2,
    "输入",
    spec.emptyInput
      ? []
      : spec.inputs && spec.inputs.length > 0
        ? spec.inputs.map((i) => `- ${i.nodeId} :: ${i.manifestPath}${i.version ? ` :: ${i.version}` : ""}`)
        : ["- (none)"],
  )
  sec(3, "输出", (spec.outputs ?? []).map((o) => `- ${o}`))
  sec(4, "验收", spec.acceptance ?? ["- 判据 :: PASS :: cmd exit=0"])
  sec(5, "决策", (spec.decisions ?? []).map((d) => `- ${d.id} :: ${d.text}`))
  sec(6, "假设", spec.assumptions ?? ["- 假设 X"])
  sec(7, "开放问题", spec.openQuestions ?? ["- 无"])
  sec(8, "失败与未覆盖", spec.failures ?? ["- 无"])
  sec(
    9,
    "下游契约",
    (spec.carried ?? []).map((c) => `- ${c.nodeId}/${c.decisionId} :: 已回指 :: 说明`),
  )
  return out.join("\n")
}

interface NodeSpec {
  result?: ResultSpec | null
  manifest?: string | null
  brief?: string | null
}

function makeTrial(nodes: Record<string, NodeSpec>): string {
  const base = path.join(mkdtempSync(path.join(tmpdir(), "handoff-trial-")), "trial")
  mkdirSync(base, { recursive: true })
  for (const [id, spec] of Object.entries(nodes)) {
    const dir = path.join(base, id)
    mkdirSync(dir, { recursive: true })
    // 默认 run_id / dispatch_id / input version（需要缺值负例时显式传 ""）
    const rawResult: ResultSpec = { ...(spec.result ?? { nodeId: id }) }
    if (!("runId" in rawResult)) rawResult.runId = "trial-001"
    if (!("dispatchId" in rawResult)) rawResult.dispatchId = `dsp-${id}`
    if (rawResult.inputs) {
      rawResult.inputs = rawResult.inputs.map((i) => ({ ...i, version: i.version ?? "v1" }))
    }
    if (spec.result !== null) {
      writeFileSync(path.join(dir, "RESULT.md"), resultBody(rawResult))
    }
    if (spec.manifest !== null) {
      const m =
        spec.manifest ??
        [
          "# MANIFEST",
          `- node_id: ${id}`,
          `- run_id: trial-001`,
          `- dispatch_id: ${rawResult.dispatchId ?? ""}`,
          "- result_path: RESULT.md",
          "- version: v1",
          `- decision_ids: ${(rawResult.decisions ?? []).map((d) => d.id).join(", ")}`,
          "",
        ].join("\n")
      writeFileSync(path.join(dir, "manifest.md"), m)
    }
    const inputs = rawResult.inputs ?? []
    if (spec.brief === undefined) {
      if (inputs.length > 0) {
        writeFileSync(
          path.join(dir, "brief-received.md"),
          `请消费上游交付物：${inputs.map((i) => i.manifestPath).join("、")}\n需要回指上游的全部决策 ID。\n`,
        )
      }
    } else if (spec.brief !== null) {
      writeFileSync(path.join(dir, "brief-received.md"), spec.brief)
    }
  }
  return base
}

function codesOf(violations: { code: string; severity: string }[]): string[] {
  return violations.filter((v) => v.severity === "blocking").map((v) => v.code)
}

// ── 解析层 ──────────────────────────────────────────────────────────────────
describe("parseResult", () => {
  test("解析固定小节与关键字段", () => {
    const r = parseResult(
      resultBody({
        nodeId: "A",
        runId: "trial-001",
        goalKey: "feature-x",
        dispatchId: "dsp-A",
        startedAt: "2026-12-21T10:00:00Z",
        completedAt: "2026-12-21T10:30:00Z",
        inputs: [{ nodeId: "A0", manifestPath: "A0/manifest.md", version: "v1" }],
        outputs: ["src/x.ts"],
        decisions: [{ id: "D1", text: "选 A 方案" }],
        carried: [{ nodeId: "A0", decisionId: "D7" }],
      }),
    )
    expect(r.nodeId).toBe("A")
    expect(r.runId).toBe("trial-001")
    expect(r.dispatchId).toBe("dsp-A")
    expect(r.completedAt).toBe("2026-12-21T10:30:00Z")
    expect(r.inputs).toEqual([{ nodeId: "A0", manifestPath: "A0/manifest.md", version: "v1" }])
    expect(r.decisions.map((d) => d.id)).toEqual(["D1"])
    expect(r.carried).toEqual([{ nodeId: "A0", decisionId: "D7" }])
    expect(r.sectionTitles.length).toBe(REQUIRED_SECTIONS.length)
  })

  test("围栏代码块内的假小节标题不计入小节", () => {
    const text = resultBody({ nodeId: "A" }) + "\n```md\n## 99. 假小节\n- D9 :: 假决策\n```\n"
    const r = parseResult(text)
    expect(r.sectionTitles).not.toContain("假小节")
    expect(r.decisions.map((d) => d.id)).not.toContain("D9")
  })
})

describe("parseManifest", () => {
  test("解析 node_id / result_path / decision_ids", () => {
    const m = parseManifest(
      ["# MANIFEST", "- node_id: A", "- result_path: RESULT.md", "- decision_ids: D1, D2", ""].join("\n"),
    )
    expect(m.nodeId).toBe("A")
    expect(m.resultPath).toBe("RESULT.md")
    expect(m.decisionIds).toEqual(["D1", "D2"])
  })
})

// ── 检查层 ──────────────────────────────────────────────────────────────────
describe("checkTrial", () => {
  test("正例：完整的 A→B 交接无阻断", () => {
    const dir = makeTrial({
      A: {
        result: {
          nodeId: "A",
          startedAt: "2026-12-21T10:00:00Z",
          completedAt: "2026-12-21T10:30:00Z",
          decisions: [{ id: "D1", text: "选 A 方案" }],
        },
      },
      B: {
        result: {
          nodeId: "B",
          startedAt: "2026-12-21T10:40:00Z",
          completedAt: "2026-12-21T11:00:00Z",
          inputs: [{ nodeId: "A", manifestPath: "A/manifest.md", version: "v1" }],
          carried: [{ nodeId: "A", decisionId: "D1" }],
        },
      },
    })
    const r = checkTrial(dir)
    expect(codesOf(r.violations)).toEqual([])
    expect(r.edges).toEqual([{ from: "A", to: "B" }])
  })

  test("缺固定小节 ⇒ result_sections_missing", () => {
    const dir = makeTrial({ A: { result: { nodeId: "A", omitSections: [7] } } })
    const r = checkTrial(dir)
    expect(codesOf(r.violations)).toContain("result_sections_missing")
  })

  test("缺 RESULT.md ⇒ result_missing", () => {
    const dir = makeTrial({ A: { result: null } })
    const r = checkTrial(dir)
    expect(codesOf(r.violations)).toContain("result_missing")
  })

  test("终端节点缺 manifest.md ⇒ 不报（没有下游就不需要小索引）", () => {
    const dir = makeTrial({ A: { result: { nodeId: "A" }, manifest: null } })
    const r = checkTrial(dir)
    expect(codesOf(r.violations)).not.toContain("manifest_missing")
  })

  test("被下游引用的上游缺 manifest.md ⇒ manifest_missing", () => {
    const dir = makeTrial({
      A: { result: { nodeId: "A", completedAt: "2026-12-21T10:30:00Z" }, manifest: null },
      B: {
        result: {
          nodeId: "B",
          startedAt: "2026-12-21T10:40:00Z",
          inputs: [{ nodeId: "A", manifestPath: "A/manifest.md" }],
        },
      },
    })
    const r = checkTrial(dir)
    expect(codesOf(r.violations)).toContain("manifest_missing")
  })

  test("下游未回指上游决策 ⇒ decision_not_carried", () => {
    const dir = makeTrial({
      A: {
        result: {
          nodeId: "A",
          completedAt: "2026-12-21T10:30:00Z",
          decisions: [{ id: "D1", text: "x" }],
        },
      },
      B: {
        result: {
          nodeId: "B",
          startedAt: "2026-12-21T10:40:00Z",
          inputs: [{ nodeId: "A", manifestPath: "A/manifest.md" }],
          carried: [],
        },
      },
    })
    const r = checkTrial(dir)
    expect(codesOf(r.violations)).toContain("decision_not_carried")
  })

  test("下游回指不存在的决策 ⇒ carry_unknown_decision", () => {
    const dir = makeTrial({
      A: {
        result: {
          nodeId: "A",
          completedAt: "2026-12-21T10:30:00Z",
          decisions: [{ id: "D1", text: "x" }],
        },
      },
      B: {
        result: {
          nodeId: "B",
          startedAt: "2026-12-21T10:40:00Z",
          inputs: [{ nodeId: "A", manifestPath: "A/manifest.md" }],
          carried: [{ nodeId: "A", decisionId: "D9" }],
        },
      },
    })
    const r = checkTrial(dir)
    expect(codesOf(r.violations)).toContain("carry_unknown_decision")
  })

  test("简报搬运上游**内容正文** ⇒ handoff_content_copied（内容级确证）", () => {
    const dir = makeTrial({
      A: {
        result: {
          nodeId: "A",
          completedAt: "2026-12-21T10:30:00Z",
          decisions: [{ id: "D1", text: "行数按换行符切分，末尾空行计 1 行" }],
        },
      },
      B: {
        result: {
          nodeId: "B",
          startedAt: "2026-12-21T10:40:00Z",
          inputs: [{ nodeId: "A", manifestPath: "A/manifest.md" }],
        },
        brief: "上游原文：行数按换行符切分，末尾空行计 1 行\n",
      },
    })
    const r = checkTrial(dir)
    expect(codesOf(r.violations)).toContain("handoff_content_copied")
  })

  test("下游简报含**自己的** RESULT 骨架标题（与上游同名）⇒ 不判搬运（合法形态）", () => {
    const dir = makeTrial({
      A: {
        result: {
          nodeId: "A",
          completedAt: "2026-12-21T10:30:00Z",
          decisions: [{ id: "D1", text: "行数按换行符切分，末尾空行计 1 行" }],
        },
      },
      B: {
        result: {
          nodeId: "B",
          startedAt: "2026-12-21T10:40:00Z",
          inputs: [{ nodeId: "A", manifestPath: "A/manifest.md" }],
        },
        // 下游简报里带自己的 RESULT 骨架（小节标题与上游同名）⇒ 不得误判
        brief: "消费 A/manifest.md\n产出骨架：\n## 5. 决策\n- D1 :: <结论>\n",
      },
    })
    const r = checkTrial(dir)
    expect(codesOf(r.violations)).not.toContain("handoff_content_copied")
  })

  test("简报缺 manifest 指针 ⇒ handoff_pointer_missing", () => {
    const dir = makeTrial({
      A: { result: { nodeId: "A", completedAt: "2026-12-21T10:30:00Z" } },
      B: {
        result: {
          nodeId: "B",
          startedAt: "2026-12-21T10:40:00Z",
          inputs: [{ nodeId: "A", manifestPath: "A/manifest.md" }],
        },
        brief: "请参考上游结论。\n",
      },
    })
    const r = checkTrial(dir)
    expect(codesOf(r.violations)).toContain("handoff_pointer_missing")
  })

  test("简报超字节上限 ⇒ handoff_brief_too_large", () => {
    const dir = makeTrial({
      A: { result: { nodeId: "A", completedAt: "2026-12-21T10:30:00Z" } },
      B: {
        result: {
          nodeId: "B",
          startedAt: "2026-12-21T10:40:00Z",
          inputs: [{ nodeId: "A", manifestPath: "A/manifest.md" }],
        },
        brief: `A/manifest.md\n${"x".repeat(DEFAULT_MAX_BRIEF_BYTES + 10)}\n`,
      },
    })
    const r = checkTrial(dir)
    expect(codesOf(r.violations)).toContain("handoff_brief_too_large")
  })

  test("上游节点不存在 ⇒ upstream_missing", () => {
    const dir = makeTrial({
      B: {
        result: {
          nodeId: "B",
          startedAt: "2026-12-21T10:40:00Z",
          inputs: [{ nodeId: "GHOST", manifestPath: "GHOST/manifest.md" }],
        },
      },
    })
    const r = checkTrial(dir)
    expect(codesOf(r.violations)).toContain("upstream_missing")
  })

  test("上游未终结就派下游 ⇒ order_violation", () => {
    const dir = makeTrial({
      A: { result: { nodeId: "A", completedAt: "2026-12-21T12:00:00Z" } },
      B: {
        result: {
          nodeId: "B",
          startedAt: "2026-12-21T10:00:00Z",
          inputs: [{ nodeId: "A", manifestPath: "A/manifest.md" }],
        },
      },
    })
    const r = checkTrial(dir)
    expect(codesOf(r.violations)).toContain("order_violation")
  })

  test("下游缺 started_at ⇒ downstream_started_at_missing", () => {
    const dir = makeTrial({
      A: { result: { nodeId: "A", completedAt: "2026-12-21T10:30:00Z" } },
      B: {
        result: {
          nodeId: "B",
          inputs: [{ nodeId: "A", manifestPath: "A/manifest.md" }],
        },
      },
    })
    const r = checkTrial(dir)
    expect(codesOf(r.violations)).toContain("downstream_started_at_missing")
  })

  test("时间戳为后端自述 ⇒ 产出 info 标注", () => {
    const dir = makeTrial({
      A: { result: { nodeId: "A", completedAt: "2026-12-21T10:30:00Z" } },
    })
    const r = checkTrial(dir)
    expect(r.violations.some((v) => v.code === "evidence_self_reported" && v.severity === "info")).toBe(true)
  })

  test("trial 目录为空 ⇒ trial_empty", () => {
    const base = path.join(mkdtempSync(path.join(tmpdir(), "handoff-empty-")), "trial")
    mkdirSync(base, { recursive: true })
    const r = checkTrial(base)
    expect(codesOf(r.violations)).toContain("trial_empty")
  })
})

// ── ledger 独立取证 ─────────────────────────────────────────────────────────
describe("parseLedger", () => {
  test("解析派发行与终态行", () => {
    const idx = parseLedger(
      [
        JSON.stringify({
          recorded_at: "2026-12-21T10:00:00Z",
          event: "dispatched",
          backend_session_id: "ses_b",
          goal: "消费 A/manifest.md",
          goal_key: { repo: "demo", intent: "task-b" },
        }),
        JSON.stringify({
          recorded_at: "2026-12-21T10:30:00Z",
          outcome: "succeeded",
          backend_session_id: "ses_a",
          goal_key: { repo: "demo", intent: "task-a" },
        }),
      ].join("\n"),
    )
    expect(idx.dispatch.get("ses_b")?.goal).toBe("消费 A/manifest.md")
    expect(idx.terminal.get("ses_a")?.recorded_at).toBe("2026-12-21T10:30:00Z")
    expect(idx.rows.length).toBe(2)
  })

  test("坏行被跳过（ledger 末行可能半写）", () => {
    const idx = parseLedger(`{"recorded_at":"x","event":"dispatched","backend_session_id":"ses_b"}\n{half`)
    expect(idx.rows.length).toBe(1)
  })
})

describe("checkTrial + ledger（独立取证）", () => {
  function ledgerText(rows: unknown[]): string {
    return rows.map((r) => JSON.stringify(r)).join("\n")
  }
  const srcRow = (dispatchId: string, extra: Record<string, unknown> = {}) => ({
    recorded_at: "2026-12-21T10:00:00Z",
    dispatched_at: "2026-12-21T10:00:00Z",
    outcome: "succeeded",
    settled: true,
    completed_at: "2026-12-21T10:30:00Z",
    backend_session_id: `ses_${dispatchId}`,
    dispatch_id: dispatchId,
    goal: "goal",
    ...extra,
  })

  test("ledger 独立判定：下游派发晚于上游完成 ⇒ 无 order 违例、无 association 违例", () => {
    const dir = makeTrial({
      A: {
        result: {
          nodeId: "A",
          goalKey: "task-a",
          startedAt: "2026-12-21T10:00:00Z",
          completedAt: "2026-12-21T10:30:00Z",
          decisions: [{ id: "D1", text: "x" }],
        },
      },
      B: {
        result: {
          nodeId: "B",
          goalKey: "task-b",
          startedAt: "2026-12-21T10:40:00Z",
          inputs: [{ nodeId: "A", manifestPath: "A/manifest.md" }],
          carried: [{ nodeId: "A", decisionId: "D1" }],
        },
      },
    })
    const r = checkTrial(dir, {
      ledgerText: ledgerText([
        srcRow("dsp-A", { goal: "A goal" }),
        srcRow("dsp-B", {
          dispatched_at: "2026-12-21T10:35:00Z",
          completed_at: "2026-12-21T10:40:00Z",
          goal: "消费 A/manifest.md；回指 A/D1",
        }),
      ]),
    })
    expect(codesOf(r.violations)).toEqual([])
    expect(r.violations.some((v) => v.code === "handoff_shape_self_reported")).toBe(false)
    expect(r.violations.some((v) => v.code === "ledger_order_unavailable")).toBe(false)
  })

  test("ledger 独立判定：下游派发早于上游完成 ⇒ ledger_order_violation", () => {
    const dir = makeTrial({
      A: {
        result: {
          nodeId: "A",
          goalKey: "task-a",
          completedAt: "2026-12-21T10:30:00Z",
          decisions: [{ id: "D1", text: "x" }],
        },
      },
      B: {
        result: {
          nodeId: "B",
          goalKey: "task-b",
          startedAt: "2026-12-21T10:40:00Z",
          inputs: [{ nodeId: "A", manifestPath: "A/manifest.md" }],
          carried: [{ nodeId: "A", decisionId: "D1" }],
        },
      },
    })
    const r = checkTrial(dir, {
      ledgerText: ledgerText([
        srcRow("dsp-A", { goal: "A goal" }),
        srcRow("dsp-B", {
          dispatched_at: "2026-12-21T10:10:00Z",
          goal: "消费 A/manifest.md",
        }),
      ]),
    })
    expect(codesOf(r.violations)).toContain("ledger_order_violation")
  })

  test("ledger 的实际派发 goal 里搬运上游内容 ⇒ handoff_content_copied（以 ledger 为准）", () => {
    const dir = makeTrial({
      A: {
        result: {
          nodeId: "A",
          goalKey: "task-a",
          completedAt: "2026-12-21T10:30:00Z",
          decisions: [{ id: "D1", text: "行数按换行符切分，末尾空行计 1 行" }],
        },
      },
      B: {
        result: {
          nodeId: "B",
          goalKey: "task-b",
          startedAt: "2026-12-21T10:40:00Z",
          inputs: [{ nodeId: "A", manifestPath: "A/manifest.md" }],
          carried: [{ nodeId: "A", decisionId: "D1" }],
        },
        // 自述副本干净，但 ledger 记录的派发内容带上游正文
        brief: "干净副本：消费 A/manifest.md\n需要回指上游的全部决策 ID。\n",
      },
    })
    const r = checkTrial(dir, {
      ledgerText: ledgerText([
        srcRow("dsp-A", { goal: "A goal" }),
        srcRow("dsp-B", {
          goal: "上游全文：行数按换行符切分，末尾空行计 1 行；A/manifest.md",
        }),
      ]),
    })
    const v = r.violations.find((x) => x.code === "handoff_content_copied")
    expect(v).toBeDefined()
    expect(v!.detail).toContain("ledger")
  })

  test("完整简报搬运（ledger goal 干净时仍受检）⇒ handoff_content_copied", () => {
    const dir = makeTrial({
      A: {
        result: {
          nodeId: "A",
          completedAt: "2026-12-21T10:30:00Z",
          decisions: [{ id: "D1", text: "行数按换行符切分，末尾空行计 1 行" }],
        },
      },
      B: {
        result: {
          nodeId: "B",
          startedAt: "2026-12-21T10:40:00Z",
          inputs: [{ nodeId: "A", manifestPath: "A/manifest.md" }],
          carried: [{ nodeId: "A", decisionId: "D1" }],
        },
        brief: "消费 A/manifest.md\n任务全文：行数按换行符切分，末尾空行计 1 行\n",
      },
    })
    const r = checkTrial(dir, {
      ledgerText: ledgerText([
        srcRow("dsp-A", { goal: "A goal" }),
        srcRow("dsp-B", { goal: "消费 A/manifest.md；回指 A 的全部决策 ID" }),
      ]),
    })
    const v = r.violations.find((x) => x.code === "handoff_content_copied")
    expect(v).toBeDefined()
    expect(v!.detail).toContain("self-report")
  })

  test("goal 只含指针、不字面枚举决策 ID ⇒ 不阻断（trial B 形态）", () => {
    const dir = makeTrial({
      A: {
        result: {
          nodeId: "A",
          completedAt: "2026-12-21T10:30:00Z",
          decisions: [{ id: "D1", text: "x" }],
        },
      },
      B: {
        result: {
          nodeId: "B",
          startedAt: "2026-12-21T10:40:00Z",
          inputs: [{ nodeId: "A", manifestPath: "A/manifest.md" }],
          carried: [{ nodeId: "A", decisionId: "D1" }],
        },
      },
    })
    const r = checkTrial(dir, {
      ledgerText: ledgerText([
        srcRow("dsp-A", { goal: "A goal" }),
        srcRow("dsp-B", {
          dispatched_at: "2026-12-21T10:35:00Z",
          goal: "消费 A/manifest.md（v1）；回指 A 的全部决策 ID",
        }),
      ]),
    })
    expect(codesOf(r.violations)).toEqual([])
  })

  test("无 ledger ⇒ 交接形态由自述副本判定（标 info）", () => {
    const dir = makeTrial({
      A: { result: { nodeId: "A", completedAt: "2026-12-21T10:30:00Z" } },
      B: {
        result: {
          nodeId: "B",
          startedAt: "2026-12-21T10:40:00Z",
          inputs: [{ nodeId: "A", manifestPath: "A/manifest.md" }],
        },
      },
    })
    const r = checkTrial(dir)
    expect(r.violations.some((v) => v.code === "handoff_shape_self_reported" && v.severity === "info")).toBe(true)
  })

  test("ledger 缺 dispatch_id ⇒ ledger_association_missing；重复 ⇒ ambiguous", () => {
    const dir = makeTrial({
      A: { result: { nodeId: "A", completedAt: "2026-12-21T10:30:00Z" } },
    })
    const missing = checkTrial(dir, {
      ledgerText: ledgerText([{ recorded_at: "2026-12-21T10:30:00Z", outcome: "succeeded", backend_session_id: "ses_x" }]),
    })
    expect(codesOf(missing.violations)).toContain("ledger_association_missing")
    const duplicate = checkTrial(dir, {
      ledgerText: ledgerText([srcRow("dsp-A"), srcRow("dsp-A")]),
    })
    expect(codesOf(duplicate.violations)).toContain("ledger_association_ambiguous")
  })

  test("上游未 settled / outcome 非 succeeded ⇒ upstream_not_consumable", () => {
    const dir = makeTrial({
      A: { result: { nodeId: "A", completedAt: "2026-12-21T10:30:00Z" } },
      B: {
        result: {
          nodeId: "B",
          startedAt: "2026-12-21T10:40:00Z",
          inputs: [{ nodeId: "A", manifestPath: "A/manifest.md" }],
        },
      },
    })
    const r = checkTrial(dir, {
      ledgerText: ledgerText([
        srcRow("dsp-A", { outcome: "unverified", completed_at: "2026-12-21T10:30:00Z" }),
        srcRow("dsp-B", { dispatched_at: "2026-12-21T11:00:00Z", goal: "消费 A/manifest.md" }),
      ]),
    })
    expect(codesOf(r.violations)).toContain("upstream_not_consumable")
  })

  test("有 ledger 也必须有完整 brief-received.md（ledger 不替代它）", () => {
    const dir = makeTrial({
      A: { result: { nodeId: "A", completedAt: "2026-12-21T10:30:00Z" } },
      B: {
        result: {
          nodeId: "B",
          startedAt: "2026-12-21T10:40:00Z",
          inputs: [{ nodeId: "A", manifestPath: "A/manifest.md" }],
        },
        brief: null,
      },
    })
    const r = checkTrial(dir, {
      ledgerText: ledgerText([
        srcRow("dsp-A", { goal: "A goal" }),
        srcRow("dsp-B", { goal: "消费 A/manifest.md；回指全部决策 ID" }),
      ]),
    })
    expect(codesOf(r.violations)).toContain("brief_missing")
  })
})

describe("闭环判据（ADR D1）", () => {
  test("run_id 缺失/漂移 ⇒ run_id_missing_or_mismatch", () => {
    const dir = makeTrial({
      A: { result: { nodeId: "A", completedAt: "2026-12-21T10:30:00Z" } },
      B: { result: { nodeId: "B", runId: "trial-002", startedAt: "2026-12-21T10:40:00Z" } },
    })
    expect(codesOf(checkTrial(dir).violations)).toContain("run_id_missing_or_mismatch")
  })

  test("§2 为空（非 - (none)）⇒ input_ref_malformed", () => {
    const dir = makeTrial({ B: { result: { nodeId: "B", emptyInput: true } } })
    expect(codesOf(checkTrial(dir).violations)).toContain("input_ref_malformed")
  })

  test("简报指针集合与 input_refs 不一致 ⇒ input_ref_pointer_mismatch", () => {
    const dir = makeTrial({
      A: { result: { nodeId: "A", completedAt: "2026-12-21T10:30:00Z" } },
      B: {
        result: {
          nodeId: "B",
          startedAt: "2026-12-21T10:40:00Z",
          inputs: [{ nodeId: "A", manifestPath: "A/manifest.md" }],
        },
        brief: "消费 A/manifest.md 与 EXTRA/manifest.md\n",
      },
    })
    expect(codesOf(checkTrial(dir).violations)).toContain("input_ref_pointer_mismatch")
  })

  test("manifestPath 未解析到上游 manifest ⇒ input_ref_path_mismatch", () => {
    const dir = makeTrial({
      A: { result: { nodeId: "A", completedAt: "2026-12-21T10:30:00Z" } },
      B: {
        result: {
          nodeId: "B",
          startedAt: "2026-12-21T10:40:00Z",
          inputs: [{ nodeId: "A", manifestPath: "WRONG/manifest.md" }],
        },
      },
    })
    expect(codesOf(checkTrial(dir).violations)).toContain("input_ref_path_mismatch")
  })

  test("input_refs.version 与上游 manifest.version 不一致 ⇒ input_ref_version_mismatch", () => {
    const dir = makeTrial({
      A: { result: { nodeId: "A", completedAt: "2026-12-21T10:30:00Z" } },
      B: {
        result: {
          nodeId: "B",
          startedAt: "2026-12-21T10:40:00Z",
          inputs: [{ nodeId: "A", manifestPath: "A/manifest.md", version: "v2" }],
        },
      },
    })
    expect(codesOf(checkTrial(dir).violations)).toContain("input_ref_version_mismatch")
  })

  test("依赖图成环 ⇒ dep_cycle", () => {
    const dir = makeTrial({
      A: {
        result: {
          nodeId: "A",
          inputs: [{ nodeId: "B", manifestPath: "B/manifest.md" }],
        },
      },
      B: {
        result: {
          nodeId: "B",
          inputs: [{ nodeId: "A", manifestPath: "A/manifest.md" }],
        },
      },
    })
    expect(codesOf(checkTrial(dir).violations)).toContain("dep_cycle")
  })

  test("manifest.decision_ids 与 RESULT §5 不一致 ⇒ manifest_decision_ids_mismatch", () => {
    const dir = makeTrial({
      A: {
        result: { nodeId: "A", decisions: [{ id: "D1", text: "x" }] },
        manifest: ["# MANIFEST", "- node_id: A", "- run_id: trial-001", "- version: v1", "- decision_ids: D9", ""].join(
          "\n",
        ),
      },
    })
    expect(codesOf(checkTrial(dir).violations)).toContain("manifest_decision_ids_mismatch")
  })
})
