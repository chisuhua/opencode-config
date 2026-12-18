/**
 * build-gate —— **构建并发预算的宿主接线**（`docs/adr/ADR-build-concurrency-budget.md`）
 *
 * 纯逻辑全在 `../lib/build-budget.ts`（采样 / 公式 / 命令解析 / 判定表）。本文件**只做接线**：
 * 取命令 → 解析构建入口 → 取预算 → 判定 → 拒时抛 `build-gate:` 前缀的可行动诊断。
 *
 * ⚠ **门禁面**：只覆盖 **shell 工具**里的构建入口调用（`cmake --build` / `make` / `gmake` / `ninja` /
 *   `cargo build|test` / `ctest`）。
 * ⚠ **免宣称（D8 / D9，防事故不防绕过）**：
 *   - 插件缺席 / 未热加载成功 ⇒ 门禁**静默不存在**（本仓实测代价 ≈ 1 小时）；
 *   - `bash -c '…'` 内层、`MAKEFLAGS=-j8`、`CMAKE_BUILD_PARALLEL_LEVEL` 等间接形态已登记为**盲区**；
 *   - 人类终端、CI、非 opencode 触发的构建**不进门禁**（但它们的 CPU 占用会进本容器的 `busy`）。
 * ⚠ 本插件**从不修改** `event.input.command`（只判原样载荷，ADR V10）。
 */
import { readFileSync } from "node:fs"

import { Plugin } from "@opencode/plugin"

import { evaluateBuildCommand, getBudget, parseBuildRequests } from "../lib/build-budget.ts"

const readGenerator = (cachePath: string): string | null => {
  try {
    const raw = readFileSync(cachePath, "utf8")
    const m = raw.match(/^CMAKE_GENERATOR:(?:INTERNAL)?=(.*)$/m)
    return m ? m[1]!.trim() : null
  } catch {
    return null
  }
}

export default Plugin.define({
  id: "build-gate",
  async setup(ctx) {
    await ctx.tool.hook("execute.before", async (event: any) => {
      if (event?.tool !== "shell") return
      const input = event?.input ?? {}
      const command = typeof input.command === "string" ? input.command : ""
      if (!command) return

      // 先做便宜的解析：无构建入口 ⇒ 直接返回（不采样、不多等 200ms）
      const requests = parseBuildRequests(command)
      if (requests.length === 0) return

      let jobs = 1
      const cwd = typeof input.workdir === "string" && input.workdir ? input.workdir : process.cwd()
      let verdict
      try {
        // 有入口才取预算（采样窗口默认 200ms）
        const budget = await getBudget()
        jobs = budget.jobs
        verdict = evaluateBuildCommand(command, { jobs, cwd, readGenerator })
      } catch (e) {
        // ⚠ 本模块自身异常（非「命令超限」）⇒ fail-**open**：
        //   把全宿主的构建无差别硬拒，代价远大于漏限一次（`-j1` 在任何预算下都被放行，见 D8 第 3 行）。
        process.stderr.write(`build-gate: 内部错误，本轮跳过限流（${(e as Error)?.message ?? e}）\n`)
        return
      }

      if (verdict.block) throw new Error(verdict.block)
    })
  },
})
