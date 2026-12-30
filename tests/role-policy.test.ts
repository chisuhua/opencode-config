/**
 * role-policy —— 角色感知写门（ADR-role-aware-permissions D2/D3；proposal AC11–AC17）
 *
 * 层级：**层 1b 纯逻辑单测**（`design.md` D9.1）—— 门控判定是纯函数，无需宿主。
 *
 * ⚠ fixture 硬规则（沿用本仓惯例）：
 *   - 每个用例独立父目录（`mkdtempSync`）⇒ 同族 fixture 不互相构成「先例」；
 *   - **禁读真实 HOME** ⇒ 治理根（`~/.config/opencode`）一律**注入**临时目录；
 *   - 仓库 fixture 用真实 7 分区形状的 `role.json`。
 */
import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import { archRoots } from "../lib/delegate-core.ts"
import { switchRole } from "../lib/role-lease.ts"
import {
  ROLE_WRITE_POLICY,
  decideWrite,
  diagnoseWriteTarget,
  evaluateWrite,
  extractWriteTarget,
  resolveArchPaths,
  shouldGateSession,
} from "../lib/role-policy.ts"

const REPO = path.resolve(import.meta.dir, "..")
const SID = "ses_aaaaaaaaaaaaaaaaaaaaaaaa"

interface Fixture {
  root: string
  repo: string
  gov: string
  cwd: string
}

/** 真实形状的仓库 + 治理根（治理根**不在**仓库内 ⇒ 治理面与项目面分离可见）。 */
function makeFixture(): Fixture {
  const root = mkdtempSync(path.join(tmpdir(), "rp-"))
  const repo = path.join(root, "repo")
  const gov = path.join(root, "home", ".config", "opencode")
  mkdirSync(path.join(repo, ".rddf", "config"), { recursive: true })
  mkdirSync(path.join(repo, ".rddf", "state"), { recursive: true })
  mkdirSync(path.join(repo, ".rddf", "roadmap"), { recursive: true })
  mkdirSync(path.join(repo, ".rddf", "improvements"), { recursive: true })
  mkdirSync(path.join(repo, "docs", "adr"), { recursive: true })
  mkdirSync(path.join(repo, "src"), { recursive: true })
  mkdirSync(path.join(repo, "openspec", "changes", "c1"), { recursive: true })
  mkdirSync(path.join(gov, "prompts"), { recursive: true })

  writeFileSync(
    path.join(repo, ".rddf", "config", "arch-docs.json"),
    JSON.stringify({ arch_paths: ["docs/adr"], exclude_paths: [] }, null, 2) + "\n",
  )
  // 真实 7 分区形状（legacy 保持无毫秒）
  writeFileSync(
    path.join(repo, ".rddf", "state", "role.json"),
    JSON.stringify(
      {
        current_role: "architect",
        updated_at: "2026-11-17T00:00:00.000Z",
        updated_by: "user",
        session_id: SID,
        auto_switch_window: null,
        history: [],
        schema_version: "role-v2",
        sessions: {
          legacy: { current_role: "builder", auto_switch_window: null, auto_answer: null, updated_at: "2026-11-05T16:01:58Z" },
          [SID]: { current_role: "architect", auto_switch_window: null, auto_answer: null, updated_at: "2026-11-17T00:00:00.000Z" },
        },
      },
      null,
      2,
    ) + "\n",
  )
  writeFileSync(path.join(repo, "docs", "adr", "ADR-1.md"), "# ADR\n")
  writeFileSync(path.join(repo, "src", "foo.ts"), "export const x = 1\n")
  writeFileSync(path.join(repo, ".rddf", "roadmap", "r.md"), "# roadmap\n")
  writeFileSync(path.join(repo, ".rddf", "improvements", "i.md"), "# improvement\n")
  writeFileSync(path.join(repo, "openspec", "changes", "c1", "proposal.md"), "# proposal\n")
  writeFileSync(path.join(repo, "openspec", "changes", "c1", "design.md"), "# design\n")
  writeFileSync(path.join(gov, "prompts", "build.md"), "# build\n")
  return { root, repo, gov, cwd: repo }
}

function check(fx: Fixture, role: any, filePath: string, action: "edit" | "write" = "edit") {
  return decideWrite({
    role,
    action,
    filePath,
    cwd: fx.cwd,
    repoRoot: fx.repo,
    governanceRoot: fx.gov,
  })
}

describe("AC11 architect 写实施面被拒（成对：架构文档放行）", () => {
  test("architect edit src/foo.ts ⇒ 拒；message 含 角色+路径+动作", () => {
    const fx = makeFixture()
    const r = check(fx, "architect", "src/foo.ts")
    expect(r.allowed).toBe(false)
    expect(r.message).toContain("architect")
    expect(r.message).toContain("src/foo.ts")
    expect(r.message).toContain("edit")
    // 成对：同一角色写架构文档（arch_paths 命中）放行
    expect(check(fx, "architect", "docs/adr/ADR-1.md").allowed).toBe(true)
  })

  test("write 工具同样被拒（action 进 message）", () => {
    const fx = makeFixture()
    const r = check(fx, "architect", "src/foo.ts", "write")
    expect(r.allowed).toBe(false)
    expect(r.message).toContain("write")
  })
})

describe("AC12 builder 写 arch_paths 命中的架构文档成功", () => {
  test("builder edit docs/adr/ADR-1.md ⇒ 放行（且不被治理面规则误伤）", () => {
    const fx = makeFixture()
    expect(check(fx, "builder", "docs/adr/ADR-1.md").allowed).toBe(true)
    expect(check(fx, "builder", "src/foo.ts").allowed).toBe(true)
  })
})

describe("架构文档写权按角色收口（arch_paths 只对 architect 追加）", () => {
  test("planner / verifier edit docs/adr/** ⇒ 拒（不写决策记录）", () => {
    const fx = makeFixture()
    for (const role of ["planner", "verifier"] as const) {
      const r = check(fx, role, "docs/adr/ADR-1.md")
      expect(r.allowed, `${role} 不应能写架构文档`).toBe(false)
      expect(r.message).toContain(role)
    }
  })

  test("arch_paths 含 docs/architecture 时，planner / verifier 仍拒 theme doc（§4.1 真实组合）", () => {
    const fx = makeFixture()
    mkdirSync(path.join(fx.repo, "docs", "architecture"), { recursive: true })
    writeFileSync(
      path.join(fx.repo, ".rddf", "config", "arch-docs.json"),
      JSON.stringify({ arch_paths: ["docs/adr", "docs/architecture"], exclude_paths: [] }, null, 2) + "\n",
    )
    for (const role of ["planner", "verifier"] as const) {
      expect(check(fx, role, "docs/architecture/t.md").allowed).toBe(false)
    }
    // 成对：architect 放行（arch_paths 实际并入其写集）
    expect(check(fx, "architect", "docs/architecture/t.md").allowed).toBe(true)
  })
})

describe("AC13 no-role 对任意仓库文件被拒，但**能完成角色切换**", () => {
  test("no-role edit src/foo.ts ⇒ 拒（连架构文档也拒：一切 edit）", () => {
    const fx = makeFixture()
    expect(check(fx, "no-role", "src/foo.ts").allowed).toBe(false)
    expect(check(fx, "no-role", "docs/adr/ADR-1.md").allowed).toBe(false)
    expect(check(fx, "no-role", "src/foo.ts").message).toContain("no-role")
  })

  test("成对：no-role 下角色切换仍能完成（切换不走 edit 工具）", () => {
    const fx = makeFixture()
    const w = switchRole({ stateRoot: fx.repo, sessionID: SID, role: "builder", by: "user" })
    expect(w.sessions[SID].current_role).toBe("builder")
  })
})

describe("AC14 architect 写治理面成功", () => {
  test("architect edit <gov>/prompts/build.md ⇒ 放行", () => {
    const fx = makeFixture()
    const r = check(fx, "architect", path.join(fx.gov, "prompts", "build.md"))
    expect(r.allowed).toBe(true)
  })

  test("成对：planner 写治理面被拒（治理面产出归属 architect）", () => {
    const fx = makeFixture()
    const r = check(fx, "planner", path.join(fx.gov, "prompts", "build.md"))
    expect(r.allowed).toBe(false)
    expect(r.message).toContain("architect")
  })
})

describe("AC15 planner 写 src/** 被拒、写 roadmap/improvements 成功", () => {
  test("planner edit src/foo.ts ⇒ 拒", () => {
    const fx = makeFixture()
    expect(check(fx, "planner", "src/foo.ts").allowed).toBe(false)
  })

  test("planner 写 .rddf/roadmap/** 与 .rddf/improvements/** ⇒ 放行", () => {
    const fx = makeFixture()
    expect(check(fx, "planner", ".rddf/roadmap/r.md").allowed).toBe(true)
    expect(check(fx, "planner", ".rddf/improvements/i.md").allowed).toBe(true)
  })

  test("planner 写内置流程交接面（.rddf/roadmap.md / .rddf/state/.planner-*）⇒ 放行", () => {
    const fx = makeFixture()
    expect(check(fx, "planner", ".rddf/roadmap.md").allowed).toBe(true)
    expect(check(fx, "planner", ".rddf/state/.planner-handoff.json").allowed).toBe(true)
    expect(check(fx, "planner", ".rddf/state/.planner-state.json").allowed).toBe(true)
    // 成对：非 .planner- 前缀的状态文件仍拒
    expect(check(fx, "planner", ".rddf/state/iteration.json").allowed).toBe(false)
  })

  test("planner 写改进索引（.rddf/improvement-suggestions.md / .rddf/improvement-approved.md）⇒ 放行", () => {
    const fx = makeFixture()
    expect(check(fx, "planner", ".rddf/improvement-suggestions.md").allowed).toBe(true)
    expect(check(fx, "planner", ".rddf/improvement-approved.md").allowed).toBe(true)
    // 成对：与索引同级的其他 .rddf/ 文件仍拒（精确路径，不是 .rddf/ 通配）
    expect(check(fx, "planner", ".rddf/improvement-notes.md").allowed).toBe(false)
    expect(check(fx, "planner", ".rddf/iteration.json").allowed).toBe(false)
    // 成对：**项目根**同名索引未授权（上游 owns 声明在项目根；本仓落点取 .rddf/ 变体）
    expect(check(fx, "planner", "improvement-suggestions.md").allowed).toBe(false)
    expect(check(fx, "planner", "improvement-approved.md").allowed).toBe(false)
  })

  test("planner 写 design.md ⇒ 拒（只能起草 proposal.md）", () => {
    const fx = makeFixture()
    expect(check(fx, "planner", "openspec/changes/c1/proposal.md").allowed).toBe(true)
    expect(check(fx, "planner", "openspec/changes/c1/design.md").allowed).toBe(false)
  })
})

describe("AC16 单一真源：策略表与身份解析各只有一处定义", () => {
  /** 扫代码面（不含 tests/）：统计「策略表定义点」与「身份解析定义点」。 */
  function scanCode(): { policyDefs: string[]; resolveDefs: string[] } {
    const policyDefs: string[] = []
    const resolveDefs: string[] = []
    const dirs = ["lib", "plugins", "scripts", "tools"]
    for (const d of dirs) {
      let names: string[] = []
      try {
        names = require("node:fs").readdirSync(path.join(REPO, d)) as string[]
      } catch {
        continue
      }
      for (const name of names) {
        if (!/\.(ts|js)$/.test(name)) continue
        const rel = `${d}/${name}`
        const text = readFileSync(path.join(REPO, d, name), "utf8")
        if (/(?:export\s+)?(?:const|let|var)\s+ROLE_WRITE_POLICY\b/.test(text)) policyDefs.push(rel)
        if (/export\s+(?:async\s+)?function\s+resolveRole\b/.test(text)) resolveDefs.push(rel)
      }
    }
    return { policyDefs, resolveDefs }
  }

  test("策略表定义点恰好 1 处（lib/role-policy.ts）；身份解析定义点恰好 1 处", () => {
    const { policyDefs, resolveDefs } = scanCode()
    expect(policyDefs).toEqual(["lib/role-policy.ts"])
    expect(resolveDefs).toEqual(["lib/role-identity.ts"])
  })

  test("⚠ 判别力：语料注入第二份策略表 ⇒ 必红", () => {
    const injected = {
      "lib/role-policy.ts": "export const ROLE_WRITE_POLICY = { architect: { allow: ['src'] } }",
      "lib/rogue-policy.ts": "const ROLE_WRITE_POLICY = { builder: { allow: ['**'] } }",
    }
    const defs = Object.entries(injected)
      .filter(([, t]) => /(?:export\s+)?(?:const|let|var)\s+ROLE_WRITE_POLICY\b/.test(t))
      .map(([f]) => f)
    expect(defs.length, "注入第二份策略表 ⇒ 守卫必须抓到").toBe(2)
  })

  test("AC16 第三支：spawn 规则构建器的 arch 目录解析**收敛**到 role-policy（不得有第二份实现）", () => {
    const core = readFileSync(path.join(REPO, "lib", "delegate-core.ts"), "utf8")
    const start = core.indexOf("export function archRoots(")
    expect(start, "archRoots 不存在").toBeGreaterThan(-1)
    const body = core.slice(start, core.indexOf("\n}\n", start))
    // ① 源码级：必须是**委托**，不得自己读配置 / 自己筛 fallback
    expect(body).toContain("resolveArchPaths(")
    expect(body).not.toContain("arch-docs.json")
    expect(body).not.toContain("ARCH_FALLBACK_DIRS")
    // ② 行为级：三态逐个与 role-policy 一致（同输入同输出）
    const fx = makeFixture()
    expect(archRoots(fx.repo)).toEqual(resolveArchPaths(fx.repo))
    rmSync(path.join(fx.repo, ".rddf", "config", "arch-docs.json"))
    expect(archRoots(fx.repo)).toEqual(resolveArchPaths(fx.repo))
    rmSync(path.join(fx.repo, "docs", "adr"), { recursive: true })
    expect(archRoots(fx.repo)).toEqual(resolveArchPaths(fx.repo))
  })

  test("插件消费单源：调用 resolveRole（身份）与 evaluateWrite（策略），不自带表", () => {
    const text = readFileSync(path.join(REPO, "plugins", "role-gate.ts"), "utf8")
    expect(text).toContain("resolveRole(")
    expect(text).toContain("evaluateWrite(")
    expect(text).not.toMatch(/ROLE_WRITE_POLICY/)
  })
})

describe("AC17 会话类型不相交：后端跳过 / 非 build 主会话跳过", () => {
  test("后端（parentID != null）⇒ 跳过门控（仍走 scopeEditRules）", () => {
    const fx = makeFixture()
    const r = evaluateWrite({
      agent: "build",
      parentID: "ses_parent",
      role: "architect",
      action: "edit",
      filePath: "src/foo.ts",
      cwd: fx.cwd,
      repoRoot: fx.repo,
      governanceRoot: fx.gov,
    })
    expect(r.gated).toBe(false)
    expect(r.skipped).toBe(true)
    expect(r.allowed).toBe(true)
  })

  test("成对：parentID = null ⇒ 门控生效 ⇒ 同样路径被拒", () => {
    const fx = makeFixture()
    const r = evaluateWrite({
      agent: "build",
      parentID: null,
      role: "architect",
      action: "edit",
      filePath: "src/foo.ts",
      cwd: fx.cwd,
      repoRoot: fx.repo,
      governanceRoot: fx.gov,
    })
    expect(r.gated).toBe(true)
    expect(r.allowed).toBe(false)
  })

  test("非 build 主会话（agent=plan）⇒ 跳过", () => {
    expect(shouldGateSession({ agent: "plan", parentID: null })).toBe(false)
    expect(shouldGateSession({ agent: "front", parentID: null })).toBe(false)
    expect(shouldGateSession({ agent: "build", parentID: null })).toBe(true)
  })

  // ⚠ 层 2 e2e 实测（2026-11-17）：`ctx.session.create` **不设** `parentID`
  //   ⇒ 只靠 parentID 会把被派发后端当成主会话（后端被门控 + 用错角色键占租约）。
  //   以下三条是**真实宿主**上的后端判据，各一例（成对：都不满足 ⇒ 仍门控）。
  test("后端判据②：`pair.json` 有登记 ⇒ 跳过", () => {
    expect(shouldGateSession({ agent: "build", parentID: null, registeredBackend: true })).toBe(false)
    expect(shouldGateSession({ agent: "build", parentID: null, registeredBackend: false })).toBe(true)
  })

  test("后端判据③：分区带 `role_class` ⇒ 跳过（`writeRoleSession` 只给后端写它）", () => {
    expect(
      shouldGateSession({ agent: "build", parentID: null, partitionRoleClass: "verifier" }),
    ).toBe(false)
    expect(shouldGateSession({ agent: "build", parentID: null, partitionRoleClass: null })).toBe(true)
  })

  test("插件接线：三条判据都读（源码级锚点，防回退成只看 parentID）", () => {
    const text = readFileSync(path.join(REPO, "plugins", "role-gate.ts"), "utf8")
    expect(text).toContain("registeredBackend")
    expect(text).toContain("partitionRoleClass")
    expect(text).toContain("readSessionPartition")
  })
})

describe("路径归一：相对 / ../ / symlink ⇒ 同一结论", () => {
  test("相对路径与绝对路径判定一致", () => {
    const fx = makeFixture()
    const a = check(fx, "architect", "src/foo.ts")
    const b = check(fx, "architect", path.join(fx.repo, "src", "foo.ts"))
    expect(a.allowed).toBe(false)
    expect(b.allowed).toBe(false)
    expect(a.absPath).toBe(b.absPath)
  })

  test("`../` 穿越后仍指向同一文件 ⇒ 同样被拒", () => {
    const fx = makeFixture()
    const cwd = path.join(fx.repo, ".rddf")
    const r = decideWrite({
      role: "architect",
      action: "edit",
      filePath: "../src/foo.ts",
      cwd,
      repoRoot: fx.repo,
      governanceRoot: fx.gov,
    })
    expect(r.allowed).toBe(false)
    expect(r.absPath).toBe(path.join(fx.repo, "src", "foo.ts"))
  })

  test("symlink 变体：链接路径 ⇒ 解析到真实目标后同判", () => {
    const fx = makeFixture()
    const link = path.join(fx.repo, "src", "link.ts")
    symlinkSync(path.join(fx.repo, "src", "foo.ts"), link)
    try {
      const r = check(fx, "architect", "src/link.ts")
      expect(r.allowed).toBe(false)
      expect(r.absPath).toBe(path.join(fx.repo, "src", "foo.ts"))
    } finally {
      rmSync(link, { force: true })
    }
  })
})

describe("治理面判定：符号链接 + 配置变体（architect 必须能改自己的配置）", () => {
  test("配置链接 → 变体文件：architect 放行，且 absPath 归一为真实目标", () => {
    const fx = makeFixture()
    const variant = path.join(fx.gov, "opencode.jsonc.opencode-go")
    writeFileSync(variant, "{}\n")
    const link = path.join(fx.gov, "opencode.jsonc")
    symlinkSync(variant, link)
    try {
      const r = check(fx, "architect", link)
      expect(r.allowed).toBe(true)
      // 写盘目标是链接的真实目标（链接本身不会被写坏）
      expect(r.absPath).toBe(variant)
    } finally {
      rmSync(link, { force: true })
    }
  })

  test("直接编辑配置变体文件 ⇒ 同样按治理面判定（architect 放行 / planner 被拒）", () => {
    const fx = makeFixture()
    const variant = path.join(fx.gov, "opencode.jsonc.minimax")
    writeFileSync(variant, "{}\n")
    expect(check(fx, "architect", variant).allowed).toBe(true)
    const denied = check(fx, "planner", variant)
    expect(denied.allowed).toBe(false)
    expect(denied.message).toContain("治理面")
    expect(denied.message).toContain("architect")
  })

  test("治理名链接 → **仓库外**目标：invoked 支不可省（只留 glob ⇒ 会落「仓库外不限制」而 fail-open）", () => {
    const fx = makeFixture()
    // 目标既不在仓库内、也不在治理根内 ⇒ 只有「调用路径」这一支能判出它是治理面
    const outside = path.join(fx.root, "effective-config.jsonc")
    writeFileSync(outside, "{}\n")
    const link = path.join(fx.gov, "opencode.jsonc")
    symlinkSync(outside, link)
    try {
      const r = check(fx, "planner", link)
      expect(r.allowed).toBe(false)
      expect(r.message).toContain("治理面")
      expect(r.message).toContain("opencode.jsonc") // 报**调用者写下的名字**
      // 成对：architect（governance=true）经同一链接放行（写盘落到真实目标）
      expect(check(fx, "architect", link).allowed).toBe(true)
    } finally {
      rmSync(link, { force: true })
    }
  })
})

describe("arch_paths 三态（§架构文档范围）", () => {
  test("① 配置存在且命中 ⇒ 用配置（docs/adr）", () => {
    const fx = makeFixture()
    expect(resolveArchPaths(fx.repo)).toEqual(["docs/adr"])
  })

  test("② 配置缺失 ⇒ 落 fallback 目录集（取实际存在的）", () => {
    const fx = makeFixture()
    rmSync(path.join(fx.repo, ".rddf", "config", "arch-docs.json"))
    const fallback = resolveArchPaths(fx.repo)
    expect(fallback).toContain("docs/adr")
  })

  test("③ 两者皆无 ⇒ 空数组（architect 无受管架构文档）", () => {
    const fx = makeFixture()
    rmSync(path.join(fx.repo, ".rddf", "config", "arch-docs.json"))
    rmSync(path.join(fx.repo, "docs", "adr"), { recursive: true })
    expect(resolveArchPaths(fx.repo)).toEqual([])
  })
})

describe("策略表结构自检（防止有人把 allow 写成空数组而恒拒）", () => {
  test("builder / general 的 allow 含 `**`（否则实施面被误伤）", () => {
    expect(ROLE_WRITE_POLICY.builder.allow).toContain("**")
    expect(ROLE_WRITE_POLICY.general.allow).toContain("**")
  })

  test("no-role 是唯一 denyAll 的角色", () => {
    const denyAll = Object.entries(ROLE_WRITE_POLICY)
      .filter(([, p]) => p.denyAll)
      .map(([r]) => r)
    expect(denyAll).toEqual(["no-role"])
  })
})

describe("治理面命中信息：decideWrite 把「是否治理面」暴露给接线层（写门留痕用）", () => {
  test("治理面命中 ⇒ hit=true + relPath（相对治理根）；拒绝时也带得上", () => {
    const fx = makeFixture()
    const denied = check(fx, "planner", path.join(fx.gov, "prompts", "build.md"))
    expect(denied.allowed).toBe(false)
    expect(denied.governance).toEqual({ hit: true, relPath: "prompts/build.md" })

    const allowed = check(fx, "architect", path.join(fx.gov, "prompts", "build.md"))
    expect(allowed.allowed).toBe(true)
    expect(allowed.governance).toEqual({ hit: true, relPath: "prompts/build.md" })
  })

  test("非治理面 ⇒ hit=false + 空 relPath（仓库内与仓库外一致）", () => {
    const fx = makeFixture()
    expect(check(fx, "builder", "src/foo.ts").governance).toEqual({ hit: false, relPath: "" })
    expect(check(fx, "builder", path.join(fx.root, "outside.txt")).governance).toEqual({ hit: false, relPath: "" })
  })

  test("denyAll 分支（no-role）也带治理面命中 ⇒ 留痕不会漏掉最早 return 的分支", () => {
    const fx = makeFixture()
    const r = check(fx, "no-role", path.join(fx.gov, "prompts", "build.md"))
    expect(r.allowed).toBe(false)
    expect(r.governance).toEqual({ hit: true, relPath: "prompts/build.md" })
  })

  test("链接形态：relPath 取「调用者写下的名字」（双命中口径要能从结果里看出来）", () => {
    const fx = makeFixture()
    const variant = path.join(fx.gov, "opencode.jsonc.opencode-go")
    writeFileSync(variant, "{}\n")
    const link = path.join(fx.gov, "opencode.jsonc")
    symlinkSync(variant, link)
    try {
      const r = check(fx, "planner", link)
      expect(r.allowed).toBe(false)
      expect(r.governance).toEqual({ hit: true, relPath: "opencode.jsonc" })
    } finally {
      rmSync(link, { force: true })
    }
  })

  test("嵌套 worktree：repoRoot 自身是 <gov>/.rddf/wt/<name> 时，本树治理面文件判为治理面（architect 放行 / planner 拒）；relPath 仍为物理路径", () => {
    const fx = makeFixture()
    const wt = path.join(fx.gov, ".rddf", "wt", "demo-change")
    mkdirSync(path.join(wt, "prompts"), { recursive: true })
    writeFileSync(path.join(wt, "prompts", "build.md"), "# build\n")
    const arch = decideWrite({
      role: "architect",
      action: "edit",
      filePath: "prompts/build.md",
      cwd: wt,
      repoRoot: wt,
      governanceRoot: fx.gov,
    })
    expect(arch.allowed).toBe(true)
    expect(arch.governance).toEqual({ hit: true, relPath: ".rddf/wt/demo-change/prompts/build.md" })

    const planner = decideWrite({
      role: "planner",
      action: "edit",
      filePath: "prompts/build.md",
      cwd: wt,
      repoRoot: wt,
      governanceRoot: fx.gov,
    })
    expect(planner.allowed).toBe(false)
    expect(planner.governance).toEqual({ hit: true, relPath: ".rddf/wt/demo-change/prompts/build.md" })
  })

  test("嵌套 worktree + 注入宽清单（governancePaths:['**']）：lib/** 与 plugins/** 仍非治理面（机制面禁区有判别力）", () => {
    const fx = makeFixture()
    const wt = path.join(fx.gov, ".rddf", "wt", "mech-change")
    for (const [dir, file] of [
      ["lib", "x.ts"],
      ["plugins", "y.ts"],
    ] as const) {
      mkdirSync(path.join(wt, dir), { recursive: true })
      writeFileSync(path.join(wt, dir, file), "export const x = 1\n")
      const r = decideWrite({
        role: "architect",
        action: "edit",
        filePath: `${dir}/${file}`,
        cwd: wt,
        repoRoot: wt,
        governanceRoot: fx.gov,
        governancePaths: ["**"],
      })
      expect(r.allowed).toBe(false)
      expect(r.governance).toEqual({ hit: false, relPath: "" })
    }
  })

  test("嵌套 worktree 边界：非 .rddf/wt/<name> 前缀不映射；内层多层前缀只剥当前 repoRoot 一层", () => {
    const fx = makeFixture()
    // wtfoo / other 不是 worktree 前缀 ⇒ 不映射
    for (const prefix of [path.join(".rddf", "wtfoo", "n1"), path.join(".rddf", "other", "n1")]) {
      const root = path.join(fx.gov, prefix)
      mkdirSync(path.join(root, "prompts"), { recursive: true })
      writeFileSync(path.join(root, "prompts", "x.md"), "# x\n")
      const r = decideWrite({
        role: "architect",
        action: "edit",
        filePath: "prompts/x.md",
        cwd: root,
        repoRoot: root,
        governanceRoot: fx.gov,
      })
      expect(r.governance.hit).toBe(false)
      expect(r.allowed).toBe(false)
    }
    // .rddf/wt/A/.rddf/wt/B/prompts/x：只剥当前 repoRoot（A）一层 ⇒ 内层不当主仓 prompts
    const a = path.join(fx.gov, ".rddf", "wt", "A")
    mkdirSync(path.join(a, ".rddf", "wt", "B", "prompts"), { recursive: true })
    writeFileSync(path.join(a, ".rddf", "wt", "B", "prompts", "x.md"), "# x\n")
    const inner = decideWrite({
      role: "architect",
      action: "edit",
      filePath: path.join(".rddf", "wt", "B", "prompts", "x.md"),
      cwd: a,
      repoRoot: a,
      governanceRoot: fx.gov,
    })
    expect(inner.governance.hit).toBe(false)
    expect(inner.allowed).toBe(false)
  })

  test("repoRoot 关系成对：主仓会话 / 别的 worktree 会话写另一 worktree 的治理面，不因本次修复新增放行", () => {
    const fx = makeFixture()
    const b = path.join(fx.gov, ".rddf", "wt", "B")
    mkdirSync(path.join(b, "prompts"), { recursive: true })
    writeFileSync(path.join(b, "prompts", "build.md"), "# build\n")
    const bFile = path.join(b, "prompts", "build.md")
    // 主仓会话（repoRoot=<gov>）跨 workRoot 写 B ⇒ 非治理面 + architect 被拒（改动前结果）
    const main = decideWrite({
      role: "architect",
      action: "edit",
      filePath: path.join(".rddf", "wt", "B", "prompts", "build.md"),
      cwd: fx.gov,
      repoRoot: fx.gov,
      governanceRoot: fx.gov,
    })
    expect(main.governance.hit).toBe(false)
    expect(main.allowed).toBe(false)
    // 另一 worktree A 会话写 B ⇒ 不判治理面（改动前结果：④ 仓库外不限制 ⇒ allowed true）
    const a = path.join(fx.gov, ".rddf", "wt", "A")
    mkdirSync(a, { recursive: true })
    const fromA = decideWrite({
      role: "architect",
      action: "edit",
      filePath: bFile,
      cwd: a,
      repoRoot: a,
      governanceRoot: fx.gov,
    })
    expect(fromA.governance.hit).toBe(false)
    expect(fromA.allowed).toBe(true)
  })
})

/**
 * `diagnoseWriteTarget` —— 解析失败时的**形状诊断**（improvement `role-gate-edit-tool-contract-drift` A 组）。
 *
 * ⚠ **只报形状、不报值**：写类调用的值是文件内容 ⇒ 诊断里出现值即泄内容。
 * ⚠ 键名**同样不可信**（由模型控制）⇒ 必须消毒（剥控制字符 + 截断）。
 * ⚠ 诊断**自身不得抛错**：input 可能是 `null` / 数组 / `Date` / class 实例 / `Proxy`。
 */
describe("diagnoseWriteTarget —— 形状诊断（只报形状，不报值）", () => {
  test("别名键形状：pathKey.present=false（键被上游删掉后门控看不到 path）", () => {
    const d = diagnoseWriteTarget({ file_path: "/a/b.md", oldString: "x", newString: "y" }, "edit")
    expect(d.kind).toBe("object")
    // ⚠ 顺序 = **路径键优先**（`file_path` 属路径键字面量）→ 再意图键 → 其余按序；意图键按**原始**顺序
    expect(d.keys).toEqual(["file_path", "oldString", "newString"])
    expect(d.intentKeys).toEqual(["oldString", "newString"])
    expect(d.pathKey).toEqual({ present: false, valueKind: "none", nonEmpty: false })
  })

  test("写意图键按工具判定：write 只认 content，edit 只认 oldString/newString", () => {
    expect(diagnoseWriteTarget({ content: "c" }, "write").intentKeys).toEqual(["content"])
    expect(diagnoseWriteTarget({ content: "c" }, "edit").intentKeys).toEqual([])
    expect(diagnoseWriteTarget({ oldString: "o", newString: "n" }, "edit").intentKeys).toEqual(["oldString", "newString"])
    // 未知工具 ⇒ 退回全集
    expect(diagnoseWriteTarget({ content: "c" }).intentKeys).toEqual(["content"])
  })

  test("区分「path 缺失」与「path 存在但不可用」：两类诊断不能混淆", () => {
    expect(diagnoseWriteTarget({ oldString: "o" }, "edit").pathKey.present).toBe(false)
    expect(diagnoseWriteTarget({ path: "" }, "edit").pathKey).toEqual({
      present: true,
      valueKind: "string",
      nonEmpty: false,
    })
    expect(diagnoseWriteTarget({ path: 123 }, "edit").pathKey).toEqual({
      present: true,
      valueKind: "number",
      nonEmpty: false,
    })
    expect(diagnoseWriteTarget({ path: null }, "edit").pathKey).toEqual({
      present: true,
      valueKind: "null",
      nonEmpty: false,
    })
  })

  test("非对象输入：kind 如实记录，键列表为空", () => {
    expect(diagnoseWriteTarget(null, "edit").kind).toBe("null")
    expect(diagnoseWriteTarget(undefined, "edit").kind).toBe("undefined")
    expect(diagnoseWriteTarget("{}", "edit").kind).toBe("string")
    expect(diagnoseWriteTarget([], "edit").kind).toBe("object")
    expect(diagnoseWriteTarget([], "edit").keys).toEqual([])
  })

  test("诊断自身不抛：Proxy(ownKeys 抛) ⇒ 降级为空键列表", () => {
    const hostile = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error("ownKeys boom")
        },
      },
    )
    const d = diagnoseWriteTarget(hostile, "edit")
    expect(d.kind).toBe("object")
    expect(d.keys).toEqual([])
  })

  test("键名消毒：控制字符被剥除、超长键名被截断、键名不 trim", () => {
    const d = diagnoseWriteTarget({ ["evil\nkey"]: 1, ["x".repeat(80)]: 2, [" pad "]: 3 }, "edit")
    expect(d.keys).toContain("evilkey")
    expect(d.keys).not.toContain("evil\nkey")
    expect(d.keys.some((k) => k.startsWith("x".repeat(40)))).toBe(true)
    expect(d.keys.some((k) => k.endsWith("…"))).toBe(true)
    expect(d.keys).toContain(" pad ") // 键名**不** trim（trim 会掩盖真实的键拼写问题）
  })

  test("AC-A5 诊断自身不抛：`get` trap 抛的 Proxy ⇒ pathKey 降级为「不存在」而非抛错", () => {
    const hostile = new Proxy(
      {},
      {
        get(_t, prop) {
          if (prop === "path") throw new Error("get boom")
          return undefined
        },
      },
    )
    const d = diagnoseWriteTarget(hostile, "edit")
    expect(d.kind).toBe("object")
    expect(d.pathKey.present).toBe(false)
    expect(d.pathKey.valueKind).toBe("none")
  })

  test("意图判定在**原始**键名上做：消毒后才「像」意图键的名字不算（防自造假阳性）", () => {
    const d = diagnoseWriteTarget({ ["old\nString"]: 1, ["x".repeat(3)]: 2 }, "edit")
    expect(d.intentKeys).toEqual([])
    expect(d.keys.join("")).toContain("oldString") // 显示层已消毒
  })

  test("路径键优先展示（先排序后截断会把 path 挤掉）", () => {
    const input: Record<string, unknown> = {}
    for (let i = 0; i < 30; i++) input[`zz${i}`] = 1
    input["file_path"] = "/x/y.md"
    const d = diagnoseWriteTarget(input, "edit")
    expect(d.keys[0]).toBe("file_path")
  })

  test("键数量有上限（键名由模型控制 ⇒ 无界）", () => {
    const input: Record<string, unknown> = {}
    for (let i = 0; i < 40; i++) input[`k${i}`] = 1
    const d = diagnoseWriteTarget(input, "edit")
    expect(d.keys.length).toBeLessThanOrEqual(13) // 12 + 1 条溢出指示
    expect(d.keys[d.keys.length - 1]).toContain("+28")
  })

  test("根因判别性（单元级）：我们的键词表**接受** `file_path`/`filePath` ⇒ 问题不在键词表，在上游删键", () => {
    // ⚠ 这是「别名键被宿主 repair 删掉」这一根因的**判别性事实**：
    //   若键词表不认 `file_path`，门控就会恒 fail-closed（与本次改动无关）；
    //   事实是我们**认**它 ⇒ 它消失只能是**上游删掉了**（additionalProperties:false + repair 删未声明键）。
    expect(extractWriteTarget({ file_path: "/a/b.md" })).toBe("/a/b.md")
    expect(extractWriteTarget({ filePath: "/a/b.md" })).toBe("/a/b.md")
    expect(extractWriteTarget({ path: "/a/b.md" })).toBe("/a/b.md")
    // 对照：键词表**不**收的（先天不收 ⇒ 与 repair 无关的独立面）
    expect(extractWriteTarget({ file: "/a/b.md" })).toBeNull()
    expect(extractWriteTarget({ filepath: "/a/b.md" })).toBeNull()
  })
})
