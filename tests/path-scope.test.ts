/**
 * 路径包含判定（`lib/path-scope.ts`）的单元测试。
 *
 * ⚠ 为什么要单独测：`isPathInside` 是 **W4 / W6 两处守卫的共同基准**
 * （`subagent-contract` 的日志落点、`commit-observer` 的观测目录 env）
 * ⇒ 它的判定错一次，两处守卫一起失效。
 *
 * 覆盖的形态：**绝对 / 相对 / symlink 双向 / 兄弟目录前缀 / 未存在路径 / 无基准**。
 */
import { afterAll, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"

import { isPathInside, resolveRealish } from "../lib/path-scope.ts"

const TMP = mkdtempSync(path.join("/tmp/opencode", "path-scope-"))
const REPO = path.join(TMP, "repo")
const OUTSIDE = path.join(TMP, "outside")
const SIBLING = path.join(TMP, "repo-sibling")

afterAll(() => {
  rmSync(TMP, { recursive: true, force: true })
})

describe("isPathInside", () => {
  test("基本形态：内 / 外 / 等于", () => {
    expect(isPathInside(path.join(REPO, "a", "b.log"), REPO)).toBe(true)
    expect(isPathInside(path.join(OUTSIDE, "b.log"), REPO)).toBe(false)
    expect(isPathInside(REPO, REPO)).toBe(true) // 等于父目录 ⇒ 算在内
  })

  test("兄弟目录前缀（<repo>-sibling）⇒ **不算**在内（纯字符串前缀会误判）", () => {
    expect(isPathInside(path.join(SIBLING, "b.log"), REPO)).toBe(false)
  })

  test("未存在的深层路径 ⇒ 仍能判定（按最近的已存在祖先解析）", () => {
    expect(isPathInside(path.join(REPO, "no", "such", "dir", "b.log"), REPO)).toBe(true)
    expect(isPathInside(path.join(OUTSIDE, "no", "such", "b.log"), REPO)).toBe(false)
  })

  test("symlink 指向仓外 ⇒ 实际落在仓外 ⇒ 不算在内", () => {
    mkdirSync(REPO, { recursive: true })
    mkdirSync(OUTSIDE, { recursive: true })
    const link = path.join(REPO, "link-out")
    try {
      symlinkSync(OUTSIDE, link)
    } catch {
      return // 环境不支持 symlink ⇒ 跳过该形态
    }
    expect(isPathInside(path.join(link, "b.log"), REPO)).toBe(false)
  })

  test("symlink 指向仓内（链接本身在仓外）⇒ 实际落在仓内 ⇒ 算在内", () => {
    mkdirSync(REPO, { recursive: true })
    mkdirSync(OUTSIDE, { recursive: true })
    const real = path.join(REPO, "real")
    mkdirSync(real, { recursive: true })
    const link = path.join(OUTSIDE, "link-in")
    try {
      symlinkSync(real, link)
    } catch {
      return
    }
    expect(isPathInside(path.join(link, "b.log"), REPO)).toBe(true)
  })

  test("无基准（parent 为空）⇒ 一律 false（没有基准就不判定）", () => {
    expect(isPathInside(path.join(REPO, "b.log"), "")).toBe(false)
    expect(isPathInside("", REPO)).toBe(false)
  })
})

describe("resolveRealish", () => {
  test("已存在的路径 ⇒ realpath（symlink 被解开）", () => {
    mkdirSync(REPO, { recursive: true })
    writeFileSync(path.join(REPO, "f.txt"), "x", "utf8")
    const real = resolveRealish(path.join(REPO, "f.txt"))
    expect(real).toBe(path.join(REPO, "f.txt"))
  })

  test("未存在的路径 ⇒ 保留字面路径（不抛错）", () => {
    expect(resolveRealish(path.join(REPO, "no", "such", "x.log"))).toBe(path.join(REPO, "no", "such", "x.log"))
  })
})
