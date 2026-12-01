/**
 * `scripts/check-upstream-anchors.sh` 的**退出码语义**守卫（AC-D2 的机判面）。
 *
 * ## 为什么要有这个用例
 *
 * `--require-src` 的意义是「**缺上游源码 ⇒ 不算一致**」（退出码 3）。
 * 若没有用例触达它，它就只是**一条手工纪律** —— 与本仓「沉默 = 违规」的立场不符：
 * 没人跑、没人知道它坏了 ⇒ 跨仓登记面会静默退化成「缺仓即一致」。
 *
 * ⚠ **默认口径不能改**：不带 `--require-src` 时缺仓 ⇒ **SKIP 退 0**
 *   （CI 环境通常没有上游源码；改成退 3 会让门禁恒红）。
 *   ⇒ 本守卫同时钉住**两个**口径，防止有人「顺手」把默认改成 3。
 */
import { describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import path from "node:path"

const ROOT = path.resolve(import.meta.dir, "..")
const SCRIPT = path.join(ROOT, "scripts", "check-upstream-anchors.sh")

function run(args: string[]): { code: number; out: string } {
  try {
    const out = execFileSync("bash", [SCRIPT, ...args], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
    return { code: 0, out }
  } catch (e: any) {
    return { code: typeof e?.status === "number" ? e.status : -1, out: String(e?.stdout ?? "") + String(e?.stderr ?? "") }
  }
}

describe("check-upstream-anchors.sh 退出码语义", () => {
  test("缺上游源码 + --require-src ⇒ rc=3（ENV，缺仓不算一致）", () => {
    const { code, out } = run(["--src", "/nonexistent-upstream-src", "--require-src"])
    expect(code).toBe(3)
    expect(out).toContain("ENV")
  })

  test("缺上游源码（默认口径）⇒ rc=0（SKIP，CI 无上游源码 ⇒ 门禁不恒红）", () => {
    const { code } = run(["--src", "/nonexistent-upstream-src"])
    expect(code).toBe(0)
  })

  test("未知参数 ⇒ rc=1（用法错误）", () => {
    expect(run(["--nope"]).code).toBe(1)
  })
})
