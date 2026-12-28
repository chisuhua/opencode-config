/**
 * `plugins/delegate.ts` 的**加载级接线测试**（A0：回滚后插件不可加载）。
 *
 * 既有测试只读插件源码做正则断言（`tests/delegate-tool.test.ts`），从不真正加载
 * 插件模块 ⇒ 回滚清单漏掉 import 块时 `bun test` 仍全绿，但宿主加载插件会抛
 * `ReferenceError: dispatchToolDefinition is not defined`。
 *
 * 本文件用动态 import 真正执行 `plugins/delegate.ts` 的 `setup()`：该插件在当前
 * D3 注册面与回滚后 legacy 注册面都应能加载并注册 5 个工具。
 */
import { describe, expect, mock, test } from "bun:test"
import path from "node:path"

// 宿主的 `@opencode/plugin` 是内建模块（本地装不上）⇒ 恒等替身（同 model-fallback-plugin.test.ts）。
mock.module("@opencode/plugin", () => ({ Plugin: { define: (x: any) => x } }))

const PLUGIN_PATH = path.resolve(import.meta.dir, "..", "plugins", "delegate.ts")

describe("delegate 插件加载级接线（A0）", () => {
  test("setup 可加载且注册 5 个工具（动态 import，不靠源码正则）", async () => {
    const mod = await import(PLUGIN_PATH)
    const plugin = mod.default
    const added: any[] = []
    const ctx = {
      tool: {
        transform: async (cb: (editor: any) => void) => {
          cb({ add: (def: any) => added.push(def) })
        },
      },
    }
    await plugin.setup(ctx)
    expect(added.map((d) => d?.name).sort()).toEqual(["cancel", "delegate", "dispatch", "sessions", "suspend"])
  })
})
