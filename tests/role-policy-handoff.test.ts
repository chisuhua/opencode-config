/**
 * role-policy-handoff —— 第二刀（ADR-model-fallback-handoff-tier）的写门手术：
 * 墓碑读点（D11 / AC11）+ 收尾期治理面冻结（D12 / AC15，落地缝 (a)）。
 *
 * fixture 硬规则同 `tests/role-policy.test.ts`：每例独立临时目录；治理根注入；禁读真实 HOME。
 */
import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import { decideWrite, evaluateWrite } from "../lib/role-policy.ts"

const OLD_SID = "ses_old_handoff_aaaaaaaaaaaa"
const NEW_SID = "ses_new_handoff_bbbbbbbbbbbb"

interface Fixture {
  root: string
  repo: string
  gov: string
}

function makeFixture(): Fixture {
  const root = mkdtempSync(path.join(tmpdir(), "rph-"))
  const repo = path.join(root, "repo")
  const gov = path.join(root, "home", ".config", "opencode")
  mkdirSync(path.join(repo, ".rddf", "state"), { recursive: true })
  mkdirSync(path.join(repo, ".rddf", "config"), { recursive: true })
  mkdirSync(path.join(repo, "docs", "adr"), { recursive: true })
  mkdirSync(path.join(repo, "src"), { recursive: true })
  mkdirSync(path.join(gov, "prompts"), { recursive: true })
  writeFileSync(
    path.join(repo, ".rddf", "config", "arch-docs.json"),
    JSON.stringify({ arch_paths: ["docs/adr"], exclude_paths: [] }) + "\n",
  )
  writeFileSync(path.join(repo, "src", "a.ts"), "export const a = 1\n")
  writeFileSync(path.join(gov, "prompts", "build.md"), "# build\n")
  return { root, repo, gov }
}

function writeTombstone(repo: string, sid: string): void {
  const dir = path.join(repo, ".rddf", "state", "handoff-tombstone")
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    path.join(dir, `${sid}.json`),
    JSON.stringify({ schema: "handoff-tombstone-v1", sid, handed_to: NEW_SID, at: "2026-12-15T00:00:00.000Z" }) + "\n",
  )
}

describe("T1 墓碑读点（D11 / AC11）", () => {
  test("墓碑会话 edit / write 被拒，理由含「已交接」", () => {
    const fx = makeFixture()
    writeTombstone(fx.repo, OLD_SID)
    for (const action of ["edit", "write"] as const) {
      const r = decideWrite({
        role: "builder",
        action,
        filePath: "src/a.ts",
        cwd: fx.repo,
        repoRoot: fx.repo,
        governanceRoot: fx.gov,
        sessionID: OLD_SID,
        stateRoot: fx.repo,
      })
      expect(r.allowed).toBe(false)
      expect(r.message).toContain("已交接")
    }
  })

  test("未交接的会话（无墓碑）照常放行", () => {
    const fx = makeFixture()
    writeTombstone(fx.repo, OLD_SID)
    const r = decideWrite({
      role: "builder",
      action: "edit",
      filePath: "src/a.ts",
      cwd: fx.repo,
      repoRoot: fx.repo,
      governanceRoot: fx.gov,
      sessionID: NEW_SID,
      stateRoot: fx.repo,
    })
    expect(r.allowed).toBe(true)
  })

  test("墓碑读根 = stateRoot（读错根不得生效 ⇒ 防 fail-open）", () => {
    const fx = makeFixture()
    writeTombstone(fx.repo, OLD_SID)
    const other = mkdtempSync(path.join(tmpdir(), "rph-other-"))
    const r = decideWrite({
      role: "builder",
      action: "edit",
      filePath: "src/a.ts",
      cwd: fx.repo,
      repoRoot: fx.repo,
      governanceRoot: fx.gov,
      sessionID: OLD_SID,
      stateRoot: other,
    })
    expect(r.allowed).toBe(true)
  })

  test("evaluateWrite（门控生效的 build 主会话）同样命中墓碑", () => {
    const fx = makeFixture()
    writeTombstone(fx.repo, OLD_SID)
    const r = evaluateWrite({
      role: "builder",
      action: "edit",
      filePath: "src/a.ts",
      cwd: fx.repo,
      repoRoot: fx.repo,
      governanceRoot: fx.gov,
      sessionID: OLD_SID,
      stateRoot: fx.repo,
      agent: "build",
      parentID: null,
      registeredBackend: false,
      partitionRoleClass: null,
    })
    expect(r.gated).toBe(true)
    expect(r.allowed).toBe(false)
    expect(r.message).toContain("已交接")
  })
})

describe("T2 收尾期治理面冻结（D12 / AC15，落地缝 (a)）", () => {
  const govTarget = (fx: Fixture) => path.join(fx.gov, "prompts", "build.md")

  test("freePhase=true：治理面路径被拒（理由含「移交」），非治理面放行", () => {
    const fx = makeFixture()
    const denied = decideWrite({
      role: "builder",
      action: "edit",
      filePath: govTarget(fx),
      cwd: fx.repo,
      repoRoot: fx.repo,
      governanceRoot: fx.gov,
      freePhase: true,
    })
    expect(denied.allowed).toBe(false)
    expect(denied.message).toContain("移交")
    const allowed = decideWrite({
      role: "builder",
      action: "edit",
      filePath: "src/a.ts",
      cwd: fx.repo,
      repoRoot: fx.repo,
      governanceRoot: fx.gov,
      freePhase: true,
    })
    expect(allowed.allowed).toBe(true)
  })

  test("freePhase=false / 缺省：治理面照常按角色判（builder 放行）", () => {
    const fx = makeFixture()
    for (const freePhase of [false, undefined]) {
      const r = decideWrite({
        role: "builder",
        action: "write",
        filePath: govTarget(fx),
        cwd: fx.repo,
        repoRoot: fx.repo,
        governanceRoot: fx.gov,
        ...(freePhase === undefined ? {} : { freePhase }),
      })
      expect(r.allowed).toBe(true)
    }
  })

  test("no-role 在 freePhase 下仍按 denyAll 拒（冻结不改变 denyAll 优先）", () => {
    const fx = makeFixture()
    const r = decideWrite({
      role: "no-role",
      action: "edit",
      filePath: govTarget(fx),
      cwd: fx.repo,
      repoRoot: fx.repo,
      governanceRoot: fx.gov,
      freePhase: true,
    })
    expect(r.allowed).toBe(false)
    expect(r.message).toContain("no-role")
  })
})

describe("C4 墓碑独立于 pair.json（禁止用 pair.json 做墓碑）", () => {
  test("pair.json 登记不是墓碑（decideWrite 仍放行）；墓碑文件存在时 decideWrite 仍拒绝", () => {
    const fx = makeFixture()
    mkdirSync(path.join(fx.repo, ".rddf", "state"), { recursive: true })
    writeFileSync(
      path.join(fx.repo, ".rddf", "state", "pair.json"),
      JSON.stringify({ pairs: { [OLD_SID]: { state: "active" } } }),
    )
    const base = {
      role: "builder" as const,
      action: "edit" as const,
      filePath: "src/a.ts",
      cwd: fx.repo,
      repoRoot: fx.repo,
      governanceRoot: fx.gov,
      sessionID: OLD_SID,
      stateRoot: fx.repo,
    }
    // pair.json 里出现 old sid ⇒ 不是墓碑 ⇒ decideWrite 仍放行（写面门控由此可判 red：若用 pair.json 做墓碑会 skip 门控）
    expect(decideWrite(base).allowed).toBe(true)
    writeTombstone(fx.repo, OLD_SID)
    expect(decideWrite(base).allowed).toBe(false)
  })
})

describe("T3 生产调用点（C19）：恰两处且都传会话身份 + stateRoot", () => {
  function stripComments(src: string): string {
    return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
  }

  function collectCalls(file: string, src: string): Array<{ name: string; args: string }> {
    const out: Array<{ name: string; args: string }> = []
    const clean = stripComments(src)
    const re = /\b(decideWrite|evaluateWrite)\s*\(/g
    let m: RegExpExecArray | null
    while ((m = re.exec(clean))) {
      const before = clean.slice(Math.max(0, m.index - 40), m.index)
      if (/function\s+$/.test(before)) continue
      let depth = 0
      let i = m.index + m[0].length - 1
      for (; i < clean.length; i++) {
        if (clean[i] === "(") depth++
        else if (clean[i] === ")") {
          depth--
          if (depth === 0) break
        }
      }
      out.push({ name: m[1]!, args: clean.slice(m.index + m[0].length, i) })
    }
    return out
  }

  test("lib/ + plugins/ 中除定义模块外恰两处调用点，且都显式传 sessionID 与 stateRoot", () => {
    const root = path.resolve(import.meta.dir, "..")
    const hits: Array<{ file: string; name: string; args: string }> = []
    for (const dir of ["lib", "plugins"]) {
      for (const f of readdirSync(path.join(root, dir)).filter((n) => n.endsWith(".ts"))) {
        const rel = `${dir}/${f}`
        if (rel === "lib/role-policy.ts") continue
        const src = readFileSync(path.join(root, rel), "utf8")
        for (const call of collectCalls(rel, src)) hits.push({ file: rel, ...call })
      }
    }
    expect(hits.map((h) => h.file).sort()).toEqual(["plugins/commit-gate.ts", "plugins/role-gate.ts"])
    for (const hit of hits) {
      expect(hit.args, `${hit.file} 的 ${hit.name} 调用缺 sessionID`).toContain("sessionID")
      expect(hit.args, `${hit.file} 的 ${hit.name} 调用缺 stateRoot`).toContain("stateRoot")
    }
  })
})

describe("AC12 墓碑覆盖角色写入口（switchRole / grantWindow / clearWindow）", () => {
  test("墓碑会话切角色 / 授权窗口 / 清窗口 ⇒ 被拒且不写 role.json", async () => {
    const { writeTombstone } = await import("../lib/handoff.ts")
    const { switchRole, grantWindow, clearWindow } = await import("../lib/role-lease.ts")
    const fx = makeFixture()
    const roleFile = path.join(fx.repo, ".rddf", "state", "role.json")
    writeFileSync(roleFile, JSON.stringify({ current_role: "builder", sessions: {} }, null, 2) + "\n")
    writeTombstone(fx.repo, {
      schema: "handoff-tombstone-v1",
      sid: OLD_SID,
      handed_to: NEW_SID,
      at: "2026-12-15T00:00:00.000Z",
    })
    const before = readFileSync(roleFile, "utf8")
    expect(() => switchRole({ stateRoot: fx.repo, sessionID: OLD_SID, role: "builder", by: "user" })).toThrow(/已交接/)
    expect(() => grantWindow({ stateRoot: fx.repo, sessionID: OLD_SID, roles: ["builder", "verifier"], maxRounds: 2 })).toThrow(/已交接/)
    expect(() => clearWindow({ stateRoot: fx.repo, sessionID: OLD_SID })).toThrow(/已交接/)
    expect(readFileSync(roleFile, "utf8")).toBe(before)
    // 成对：未交接的会话照常可切
    expect(() => switchRole({ stateRoot: fx.repo, sessionID: NEW_SID, role: "builder", by: "user" })).not.toThrow()
  })
})
