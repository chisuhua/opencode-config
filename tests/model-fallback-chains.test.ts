/**
 * `model-fallback.json` 的**结构守卫**。
 *
 * ⚠ 顺序语义（2026-12-04 决策）：`chains.<agent>` 的**数组顺序就是实际尝试顺序**，
 *   唯一真源 = `model-fallback.json`。**本守卫不对顺序 / 成员做策略断言** ——
 *   tier 高低、免费档位置、文档镜像都会随运行观测变化；写进守卫只会把
 *   「换模型」变成「改判据」（v2.98 的 tier 守卫已按此退休）。
 *
 * 只钉**结构不变量**（破坏它们会让链无法组装或浪费切换预算）：
 *   - 每条链非空
 *   - 候选不重复（重复 ⇒ 链推进会浪费一次切换预算）
 *   - 候选都带 providerID / id
 */
import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import path from "node:path"

const ROOT = path.resolve(import.meta.dir, "..")
const CONF = JSON.parse(readFileSync(path.join(ROOT, "model-fallback.json"), "utf8"))
type Model = { providerID: string; id: string }

function chains(): Array<[string, Model[]]> {
  return Object.entries(CONF.chains as Record<string, Model[]>).map(([agent, chain]) => [agent, chain])
}

describe("model-fallback.json：链结构不变量（顺序即真源，不做策略断言）", () => {
  test("chains 非空，且每条链非空", () => {
    const entries = chains()
    expect(entries.length, "chains 为空 ⇒ 降级链全缺").toBeGreaterThan(0)
    const empty = entries.filter(([, chain]) => chain.length === 0).map(([agent]) => agent)
    expect(empty, `这些 agent 的链为空：${empty.join(", ")}`).toEqual([])
  })

  test("每条链：候选不重复（重复 ⇒ 链推进会浪费一次切换预算）", () => {
    for (const [agent, chain] of chains()) {
      const keys = chain.map((m) => `${m.providerID}/${m.id}`)
      expect(new Set(keys).size, `${agent} 链内有重复候选`).toBe(keys.length)
    }
  })

  test("每条链：候选都带 provider 与 id（缺一 ⇒ 链无法组装）", () => {
    for (const [agent, chain] of chains()) {
      for (const model of chain) {
        expect(model.providerID.length, `${agent} 链有候选缺 providerID`).toBeGreaterThan(0)
        expect(model.id.length, `${agent} 链有候选缺 id`).toBeGreaterThan(0)
      }
    }
  })
})
