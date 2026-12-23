#!/usr/bin/env bun
/**
 * front 依赖面棘轮检查（ADR-front-user-interface-boundary D4 / V01）
 *
 * - 闭集词表 + 允许清单快照（只减不增）：新增 build 内部协议 token 超过基线 ⇒ violation；
 * - import 边界：`lib/front-*.ts` 不得 import build 内部协议模块。
 *
 * 无状态、只读文件；不 spawn 子进程、不写盘。
 * 用法：`bun scripts/front-contract-check.ts [root]`
 */
import { existsSync, readFileSync, readdirSync } from "node:fs"
import path from "node:path"

export const FORBIDDEN_BUILD_TOKENS = [
  "result.md",
  "manifest.md",
  "input_refs",
  "decision_id",
  "result_sha256",
  "supersedes",
  "run_id",
  "role_class",
  "worktree",
  "pipeline_check",
  "brief-received",
  "single-slot",
] as const

export const SURFACE_FILES = ["prompts/front.md", "docs/front-user-interface-contract.md"] as const

export const FORBIDDEN_IMPORT_MODULES = [
  "delegate-core",
  "delegate-async",
  "pipeline-handoff-check",
  "plugins/delegate",
] as const

export const ALLOWLIST_REL = "tests/fixtures/front-boundary-allowlist.json"

export interface SurfaceViolation {
  code: string
  file: string
  detail: string
}

export interface Allowlist {
  baseline: Record<string, Record<string, number>>
}

export function loadAllowlist(root: string): Allowlist {
  const p = path.join(root, ALLOWLIST_REL)
  if (!existsSync(p)) return { baseline: {} }
  try {
    const parsed = JSON.parse(readFileSync(p, "utf8"))
    return { baseline: parsed && typeof parsed === "object" ? (parsed.baseline ?? {}) : {} }
  } catch {
    return { baseline: {} }
  }
}

export function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0
  return haystack.split(needle).length - 1
}

export function checkFrontDependencySurface(root: string): { violations: SurfaceViolation[] } {
  const violations: SurfaceViolation[] = []
  const { baseline } = loadAllowlist(root)

  for (const rel of SURFACE_FILES) {
    const p = path.join(root, rel)
    if (!existsSync(p)) continue
    const text = readFileSync(p, "utf8").toLowerCase()
    for (const token of FORBIDDEN_BUILD_TOKENS) {
      const count = countOccurrences(text, token.toLowerCase())
      const allowed = baseline[rel]?.[token] ?? 0
      if (count > allowed) {
        violations.push({
          code: "new_build_dependency",
          file: rel,
          detail: `${token}: ${count} > baseline ${allowed}（只减不增；新增 build 内部协议依赖不许）`,
        })
      }
    }
  }

  // import boundary: lib/front-*.ts must not import build-internal protocol modules
  const libDir = path.join(root, "lib")
  if (existsSync(libDir)) {
    for (const f of readdirSync(libDir)) {
      if (!f.startsWith("front-") || !f.endsWith(".ts")) continue
      const text = readFileSync(path.join(libDir, f), "utf8")
      for (const line of text.split("\n")) {
        const m = /(?:from\s+|import\s*\(\s*)["']([^"']+)["']/.exec(line)
        if (!m) continue
        const spec = m[1]
        for (const bad of FORBIDDEN_IMPORT_MODULES) {
          if (spec.includes(bad)) {
            violations.push({
              code: "forbidden_import",
              file: `lib/${f}`,
              detail: `import "${spec}" 命中 build 内部协议模块 "${bad}"`,
            })
          }
        }
      }
    }
  }

  return { violations }
}

if (import.meta.main) {
  const root = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd()
  const { violations } = checkFrontDependencySurface(root)
  if (violations.length === 0) {
    console.log("front dependency surface: OK (0 violations)")
    process.exit(0)
  }
  for (const v of violations) console.log(`[${v.code}] ${v.file}: ${v.detail}`)
  process.exit(1)
}
