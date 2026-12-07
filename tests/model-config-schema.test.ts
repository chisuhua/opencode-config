/**
 * 模型配置的结构守卫：agent 块只允许 schema 内键。
 *
 * 为什么需要：`opencode.jsonc` 的 agent 块里曾出现 `fallback_models`（oracle / critic），
 * 它**不是** opencode config schema 的字段（`AgentConfig` 无该键且
 * `additionalProperties: false`）⇒ 运行时零生效，却与真源 `model-fallback.json`
 * 各写一份互不一致的降级链。删掉后加本守卫，防止再次写入。
 *
 * 复现：`bun test tests/model-config-schema.test.ts`
 */
import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import path from "node:path"

const ROOT = path.join(import.meta.dir, "..")
// `opencode.jsonc` 是指向当前生效变体的符号链接（本仓惯例）
const config = JSON.parse(readFileSync(path.join(ROOT, "opencode.jsonc"), "utf8"))

describe("模型配置：agent 块不含 schema 外键", () => {
  for (const [id, agent] of Object.entries((config.agent ?? {}) as Record<string, Record<string, unknown>>)) {
    test(`${id}：不含 fallback_models（真源是 model-fallback.json）`, () => {
      expect(Object.prototype.hasOwnProperty.call(agent, "fallback_models")).toBe(false)
    })
  }

  test("降级链真源 model-fallback.json 存在且可解析", () => {
    const raw = readFileSync(path.join(ROOT, "model-fallback.json"), "utf8")
    expect(() => JSON.parse(raw)).not.toThrow()
  })
})
