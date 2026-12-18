/**
 * build-gate **插件接线层**的测试（`plugins/build-gate.ts`）—— V10 / V6 的接线面。
 *
 * 为什么单测 `lib/build-budget.ts` 不够：本仓实测过「插件加载失败 ⇒ 门禁静默消失、几百个单测全绿」
 * （代价 ≈ 1 小时，见 `lib/commit-gate-doctor.ts` 的踩坑记录）。直接 import 插件文件 ⇒
 * 模块图里任何一个导出对不上，本文件在 import 阶段就炸，而不是等门禁静默失效。
 *
 * 覆盖：① hook 注册名 = `execute.before` 且非 shell 工具不拦；② 无构建入口 ⇒ **不采样**（零额外延迟）；
 * ③ 超限即 throw，文案首行 `build-gate:`（D6 机读分类键）；④ **从不修改** `event.input.command`（V10）。
 */
import { describe, expect, mock, test } from "bun:test"

// ⚠ 宿主的 `@opencode/plugin` 是宿主内建模块（本地装不上）⇒ 测试里替身，被测文件一字未改。
mock.module("@opencode/plugin", () => ({ Plugin: { define: (x: any) => x } }))

const PLUGIN_PATH = new URL("../plugins/build-gate.ts", import.meta.url).pathname

type Hook = (event: any) => Promise<void>

async function loadHook(): Promise<Hook> {
  const mod: any = await import(PLUGIN_PATH)
  const plugin = mod.default
  let hook: Hook | null = null
  await plugin.setup({
    tool: {
      hook: async (name: string, fn: Hook) => {
        expect(name).toBe("execute.before")
        hook = fn
      },
    },
  })
  if (!hook) throw new Error("build-gate 未注册 execute.before")
  return hook
}

describe("build-gate 接线层", () => {
  test("① 非 shell 工具直接返回", async () => {
    const hook = await loadHook()
    const event = { tool: "edit", input: { command: "ninja" } }
    await hook(event)
    expect(event.input.command).toBe("ninja")
  })

  test("② 无构建入口 ⇒ 不 throw、不采样", async () => {
    const hook = await loadHook()
    const event = { tool: "shell", input: { command: "bun test tests/ && git status" } }
    const t0 = Date.now()
    await hook(event)
    expect(Date.now() - t0).toBeLessThan(150) // 采样窗口是 200ms ⇒ 没采样
  })

  test("③④ 超限即 throw 且**不改写**载荷（V10）", async () => {
    const hook = await loadHook()
    const command = 'cmake --build build -j64 2>&1 | tail -5 && echo "done"'
    const original = command
    const event = { tool: "shell", input: { command, workdir: process.cwd() } }
    let message = ""
    try {
      await hook(event)
    } catch (e) {
      message = (e as Error).message
    }
    expect(message, "超限命令必须被拒").not.toBe("")
    expect(message.startsWith("build-gate:")).toBe(true) // D6 靠这个前缀把拒判归 `blocked`
    expect(message).toContain("第 1 段")
    expect(message).toContain("scripts/build-budget.sh")
    expect(event.input.command).toBe(original) // ⚠ 载荷原样：只判不改写
  })

  test("③ 带内降级 `-j1` 恒放行（D8 第 3 行）", async () => {
    const hook = await loadHook()
    const event = { tool: "shell", input: { command: "make -j1", workdir: process.cwd() } }
    await hook(event) // 不抛
    expect(event.input.command).toBe("make -j1")
  })
})
