/**
 * role-gate **插件接线层**测试（`plugins/role-gate.ts`）—— 重点：治理面写门留痕
 *（`.rddf/reviews/build-model-route-switch-ab.md` §6.5）。
 *
 * ## 为什么需要一个接线层测试
 *
 * `tests/role-policy.test.ts` 覆盖的是**纯逻辑**（注入 `governanceRoot` 的临时目录）。
 * 留痕是**接线层**行为：门控判定之后、抛错之前往 `ledger.jsonl` 追加一行。
 * 纯逻辑测试看不见它 —— 而「接线漏了 ⇒ 审计面静默为空」正是这类行为最常见的坏法。
 *
 * ## ⚠ 为什么这里用真实 `homedir()` 的**路径**而不是注入治理根
 *
 * `defaultGovernanceRoot()` 在插件里是写死的（插件没有注入缝）。本文件只把
 * `homedir()/.config/opencode/<这个名字>` 当**字符串**去判定（`GOVERNANCE_PATHS`
 * 是纯 glob 匹配）—— **不读也不写**那个目录里的任何文件；所有落盘
 * （`ledger.jsonl` / `role-claims.json`）都在 fixture 的 `repo/.rddf/state` 下。
 * ⇒ 不违反「测试禁读真实 HOME」的原意（该规则防的是**依赖用户真实配置内容**）。
 */
import { afterAll, describe, expect, mock, test } from "bun:test"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

// 宿主的 `@opencode/plugin` 是内建模块（本地装不上）⇒ 恒等替身；被测文件一字未改。
mock.module("@opencode/plugin", () => ({ Plugin: { define: (x: any) => x } }))

import { leaseKey } from "../lib/role-lease.ts"

const PLUGIN_PATH = path.resolve(import.meta.dir, "..", "plugins", "role-gate.ts")
const DIRS: string[] = []
const SID = "ses_rogate0000000000000000"

/** 真实治理根（只用于拼路径做字符串判定，不触碰文件）。 */
const GOV = path.join(process.env.HOME ?? "/home/ubuntu", ".config", "opencode")
const GOV_FILE = path.join(GOV, "prompts", "build.md")

interface Fx {
  repo: string
  state: string
  ledger: string
}

function makeFixture(opts: { role?: string; agent?: string } = {}): Fx {
  const root = mkdtempSync(path.join(tmpdir(), "rg-plugin-"))
  DIRS.push(root)
  const repo = path.join(root, "repo")
  const state = path.join(repo, ".rddf", "state")
  mkdirSync(state, { recursive: true })
  mkdirSync(path.join(repo, "src"), { recursive: true })
  writeFileSync(path.join(repo, "src", "foo.ts"), "export const x = 1\n")
  const role = opts.role ?? "builder"
  writeFileSync(
    path.join(state, "role.json"),
    JSON.stringify({
      current_role: role,
      updated_at: "2026-11-23T00:00:00.000Z",
      updated_by: "user",
      session_id: SID,
      sessions: { [SID]: { current_role: role } },
    }),
  )
  return { repo, state, ledger: path.join(state, "ledger.jsonl") }
}

interface HookEnv {
  hook: (e: any) => Promise<void>
}

/** 加载插件、跑 setup、取出注册的 hook（会话目录 = fixture 仓）。 */
async function loadHook(fx: Fx, agent = "build", extra: Record<string, unknown> = {}): Promise<HookEnv> {
  const mod = await import(PLUGIN_PATH)
  const plugin = mod.default as any
  let hook: ((e: any) => Promise<void>) | undefined
  await plugin.setup({
    tool: {
      hook: (_name: string, fn: (e: any) => Promise<void>) => {
        hook = fn
      },
    },
    session: { get: async () => ({ agent, location: { directory: fx.repo }, ...extra }) },
  })
  if (!hook) throw new Error("插件没有注册 hook")
  return { hook }
}

const writeEvent = (filePath: string, tool = "write"): any => ({ tool, input: { path: filePath }, sessionID: SID })

describe("handoff：墓碑 + 收尾期治理面冻结（接线层）", () => {
  test("墓碑会话 edit/write 被拒（含已交接）", async () => {
    const fx = makeFixture({ role: "builder" })
    const dir = path.join(fx.state, "handoff-tombstone")
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      path.join(dir, `${SID}.json`),
      JSON.stringify({ schema: "handoff-tombstone-v1", sid: SID, handed_to: "ses_new", at: "2026-12-15T00:00:00.000Z" }),
    )
    const { hook } = await loadHook(fx)
    await expect(hook(writeEvent(path.join(fx.repo, "src", "foo.ts")))).rejects.toThrow(/已交接/)
  })

  test("free 收尾态：治理面写入被拒（移交），非治理面放行", async () => {
    const fx = makeFixture({ role: "builder" })
    const dir = path.join(fx.state, "free-phase")
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      path.join(dir, `${SID}.json`),
      JSON.stringify({ schema: "free-phase-v1", sid: SID, since: new Date().toISOString(), model: "opencode/free" }),
    )
    const { hook } = await loadHook(fx)
    await expect(hook(writeEvent(GOV_FILE))).rejects.toThrow(/移交/)
    await expect(hook(writeEvent(path.join(fx.repo, "src", "foo.ts")))).resolves.toBeUndefined()
  })

  test("free 收尾态：不可读标记 ⇒ fail-closed（治理面写入被拒）", async () => {
    const fx = makeFixture({ role: "builder" })
    const dir = path.join(fx.state, "free-phase")
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(dir, `${SID}.json`), "{ broken")
    const { hook } = await loadHook(fx)
    await expect(hook(writeEvent(GOV_FILE))).rejects.toThrow(/移交/)
  })

  test("D5 已知洞负例：free 收尾期 `patch` 工具改治理面路径 ⇒ 成功（不在 edit/write 门控面）", async () => {
    const fx = makeFixture({ role: "builder" })
    const dir = path.join(fx.state, "free-phase")
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      path.join(dir, `${SID}.json`),
      JSON.stringify({ schema: "free-phase-v1", sid: SID, since: new Date().toISOString(), model: "opencode/free" }),
    )
    const { hook } = await loadHook(fx)
    // ⚠ 断言的是「成功」（不是「被拒」）：patch 不在 WRITE_TOOLS ⇒ 门控不拦截（如实登记的已知洞）
    await expect(hook(writeEvent(GOV_FILE, "patch"))).resolves.toBeUndefined()
  })
})

/** `ledger.jsonl` 的行（不存在 ⇒ 空数组）。 */
function ledgerRows(fx: Fx): any[] {
  if (!existsSync(fx.ledger)) return []
  return readFileSync(fx.ledger, "utf8")
    .split("\n")
    .filter((l) => l.trim().length > 0)
    .map((l) => JSON.parse(l))
}

afterAll(() => {
  for (const dir of DIRS) {
    // chmod 用例可能把状态目录降到只读 ⇒ 先恢复再删（rm 需要目录写权限）
    try {
      chmodSync(path.join(dir, "repo", ".rddf", "state"), 0o700)
    } catch {}
    rmSync(dir, { recursive: true, force: true })
  }
})

describe("治理面写门留痕：拒绝与放行都落一行 ledger", () => {
  test("拒绝：planner 写治理面 ⇒ 抛错 + ledger 一行 deny（含 role/agent/action/path/reason）", async () => {
    const fx = makeFixture({ role: "planner" })
    const { hook } = await loadHook(fx)
    await expect(hook(writeEvent(GOV_FILE))).rejects.toThrow(/治理面/)

    const rows = ledgerRows(fx)
    expect(rows.length).toBe(1)
    expect(rows[0].event).toBe("role_gate_write")
    expect(rows[0].decision).toBe("deny")
    expect(rows[0].role).toBe("planner")
    expect(rows[0].agent).toBe("build")
    expect(rows[0].action).toBe("write")
    expect(rows[0].session_id).toBe(SID)
    expect(rows[0].path).toBe("prompts/build.md")
    expect(rows[0].reason).toContain("治理面")
    expect(typeof rows[0].at).toBe("string")
  })

  test("放行：architect 写治理面 ⇒ 不抛 + ledger 一行 allow（无 reason），且租约已占", async () => {
    const fx = makeFixture({ role: "architect" })
    const { hook } = await loadHook(fx)
    await expect(hook(writeEvent(GOV_FILE, "edit"))).resolves.toBeUndefined()

    const rows = ledgerRows(fx)
    expect(rows.length).toBe(1)
    expect(rows[0].decision).toBe("allow")
    expect(rows[0].role).toBe("architect")
    expect(rows[0].action).toBe("edit")
    expect(rows[0].reason).toBeUndefined()
    // 放行路径确实走完了租约围栏（同一事务里写了 claims）
    expect(existsSync(path.join(fx.state, "role-claims.json"))).toBe(true)
  })

  test("放行面不止 architect：builder 写治理面同样留痕（`governance: true` 的角色都要可审计）", async () => {
    const fx = makeFixture({ role: "builder" })
    const { hook } = await loadHook(fx)
    await expect(hook(writeEvent(GOV_FILE))).resolves.toBeUndefined()
    const rows = ledgerRows(fx)
    expect(rows.length).toBe(1)
    expect(rows[0].role).toBe("builder")
    expect(rows[0].decision).toBe("allow")
  })

  test("非治理面：仓库内放行 / 拒绝都**不**留痕（只记治理面）", async () => {
    const ok = makeFixture({ role: "builder" })
    const h1 = await loadHook(ok)
    await expect(h1.hook(writeEvent(path.join(ok.repo, "src", "foo.ts")))).resolves.toBeUndefined()
    expect(existsSync(ok.ledger)).toBe(false)

    const denied = makeFixture({ role: "architect" })
    const h2 = await loadHook(denied)
    await expect(h2.hook(writeEvent(path.join(denied.repo, "src", "foo.ts")))).rejects.toThrow(/architect/)
    expect(existsSync(denied.ledger)).toBe(false)
  })

  test("append 语义：两次治理面写入 ⇒ 两行（JSONL 不覆盖）", async () => {
    const fx = makeFixture({ role: "planner" })
    const { hook } = await loadHook(fx)
    await expect(hook(writeEvent(GOV_FILE))).rejects.toThrow(/治理面/)
    await expect(hook(writeEvent(GOV_FILE))).rejects.toThrow(/治理面/)
    const rows = ledgerRows(fx)
    expect(rows.length).toBe(2)
    expect(rows.every((r) => r.event === "role_gate_write" && r.decision === "deny")).toBe(true)
  })

  test("留痕失败不影响判定：状态目录只读 ⇒ 仍按治理面规则抛错（不因留痕崩）", async () => {
    if ((process.getuid?.() ?? 0) === 0) return // root 绕过文件权限 ⇒ 该用例在 root 下无意义
    const fx = makeFixture({ role: "planner" })
    const { hook } = await loadHook(fx)
    chmodSync(fx.state, 0o500) // 写不进 .role.lock / ledger.jsonl
    try {
      await expect(hook(writeEvent(GOV_FILE))).rejects.toThrow(/治理面/)
    } finally {
      chmodSync(fx.state, 0o700)
    }
  })

  test("门控跳过的会话（被派发后端）不留痕：gate 不生效 ⇒ 放行且**没有** ledger 行", async () => {
    const fx = makeFixture({ role: "planner" })
    // parentID 非空 ⇒ 被派发后端 ⇒ 门控不生效（ADR D3；后端另走 scope 规则）
    const { hook } = await loadHook(fx, "build", { parentID: "ses_parent" })
    await expect(hook(writeEvent(GOV_FILE))).resolves.toBeUndefined()
    expect(existsSync(fx.ledger)).toBe(false)
  })

  test("治理面清单本体（ADR-governance-paths-ownership V4）：architect 放行 + 留痕；planner 被拒", async () => {
    // ⚠ 清单本体是**自纳入**的治理面（ADR D2.2）⇒ 其变更既进写门留痕，也进治理面必审通道。
    const cfgFile = path.join(GOV, ".rddf", "config", "governance-paths.json")

    const ok = makeFixture({ role: "architect" })
    const h1 = await loadHook(ok)
    await expect(h1.hook(writeEvent(cfgFile, "edit"))).resolves.toBeUndefined()
    const okRows = ledgerRows(ok)
    expect(okRows.length, "architect 写清单本体应留一行痕").toBe(1)
    expect(okRows[0].event).toBe("role_gate_write")
    expect(okRows[0].decision).toBe("allow")
    expect(okRows[0].path, "留痕的路径相对治理根").toBe(".rddf/config/governance-paths.json")

    const no = makeFixture({ role: "planner" })
    const h2 = await loadHook(no)
    await expect(h2.hook(writeEvent(cfgFile, "edit"))).rejects.toThrow(/治理面/)
    const noRows = ledgerRows(no)
    expect(noRows.length).toBe(1)
    expect(noRows[0].decision).toBe("deny")
    expect(noRows[0].path).toBe(".rddf/config/governance-paths.json")
  })

  test("租约拒绝分支也留痕：角色判定放行、但租约被他人持有 ⇒ ledger 记 deny（reason 含租约）", async () => {
    const fx = makeFixture({ role: "architect" })
    const now = new Date().toISOString()
    writeFileSync(
      path.join(fx.state, "role-claims.json"),
      JSON.stringify({
        schema_version: "role-claims-v1",
        claims: {
          [leaseKey(fx.repo, "architect")]: {
            work_root: fx.repo,
            role: "architect",
            session_id: "ses_other",
            kind: "main",
            claim_gen: 7,
            state: "active",
            acquired_at: now,
            heartbeat_at: now, // 新鲜心跳 ⇒ 持有者存活 ⇒ 不接管（ADR D6 判活）
          },
        },
        holders: { ses_other: { work_root: fx.repo, role: "architect", claim_gen: 7 } },
      }),
    )
    const { hook } = await loadHook(fx)
    await expect(hook(writeEvent(GOV_FILE))).rejects.toThrow(/租约/)

    const rows = ledgerRows(fx)
    expect(rows.length).toBe(1)
    expect(rows[0].decision).toBe("deny")
    expect(rows[0].role).toBe("architect")
    expect(rows[0].reason).toContain("租约")
  })
})

/**
 * 契约类拒绝的**可行动诊断**（`role-gate[contract]:`）——
 * 对应 improvement `role-gate-edit-tool-contract-drift`（A 组）。
 *
 * ⚠ 本组用例的核心是 **AC-A1 判定矩阵不变式**：门控的 allow/deny **逐项**与「改动前快照」一致
 *   ⇒ 证明这次改动**只改诊断、不改判定**（放宽判定 = 破坏 fail-closed 边界）。
 *
 * ⚠⚠ **矩阵里的 input 一律是「到达门控时」的形状（= 宿主 `tool-input-repair` 之后）**：
 *   宿主 schema 是 `additionalProperties: false` ⇒ repair 会**删掉未声明的键**
 *   ⇒ 模型送 `file_path` 时，门控实际看到的是 **`{oldString, newString}`（无路径键）**。
 *   ⚠ 因此**「别名键」不是 hook 级的判别性用例**（删键后与「模型压根没给路径键」形状相同）；
 *   判别性的事实是**单元级**的：`extractWriteTarget({file_path})` **接受**该键
 *   （见 `tests/role-policy.test.ts`）⇒ 问题不在我们的键词表，在**上游删键**。
 *   ⚠ `{file}` / `{filepath}` / `{}` / 字符串化 属「门控先天不收」，**不具判别力**，单独成组。
 */
describe("契约类拒绝：判定矩阵不变式 + 文案可行动", () => {
  /** 事件构造：可指定整个 `input`（矩阵用例需要非 `path` 键）。 */
  const event = (input: unknown, tool = "edit"): any => ({ tool, input, sessionID: SID })

  test("AC-A1 判定矩阵不变式：allow/deny 逐项与改动前快照一致", async () => {
    const fx = makeFixture({ role: "builder" })
    const { hook } = await loadHook(fx)
    const inRepo = path.join(fx.repo, "src", "foo.ts")

    // —— 允许面：键词表内的路径键（`path` / `filePath` / `file_path`）——
    //    ⚠ 别名键能被接受**恰恰是根因的一半**：宿主 repair 会先把它删掉。
    for (const key of ["path", "filePath", "file_path"]) {
      await expect(hook(event({ [key]: inRepo, oldString: "a", newString: "b" }))).resolves.toBeUndefined()
    }
    await expect(hook(event({ path: inRepo, file_path: inRepo, oldString: "a", newString: "b" }))).resolves.toBeUndefined()
    await expect(hook(event({ path: inRepo, content: "x" }, "write"))).resolves.toBeUndefined()

    // —— 拒绝面：**到达门控时无路径键**（= repair 删掉别名键后的真实形状）——
    await expect(hook(event({ oldString: "a", newString: "b" }))).rejects.toThrow(/role-gate\[contract\]/)
    await expect(hook(event({ oldString: "a", newString: "b", content: "c" }))).rejects.toThrow(/role-gate\[contract\]/)

    // —— 拒绝面：路径键存在但不可用 ——
    await expect(hook(event({ path: "", oldString: "a", newString: "b" }))).rejects.toThrow(/role-gate\[contract\]/)
    await expect(hook(event({ path: 123, oldString: "a", newString: "b" }))).rejects.toThrow(/role-gate\[contract\]/)

    // —— 拒绝面（不具判别性：门控先天不收）——
    await expect(hook(event({ file: "/x/y.md", oldString: "a", newString: "b" }))).rejects.toThrow(/role-gate\[contract\]/)
    await expect(hook(event({ filepath: "/x/y.md", oldString: "a", newString: "b" }))).rejects.toThrow(/role-gate\[contract\]/)
    await expect(hook(event({}))).rejects.toThrow(/role-gate\[contract\]/)
    await expect(hook(event(JSON.stringify({ path: inRepo, oldString: "a", newString: "b" })))).rejects.toThrow(
      /role-gate\[contract\]/,
    )
    await expect(hook(event(null))).rejects.toThrow(/role-gate\[contract\]/)
    await expect(hook(event([]))).rejects.toThrow(/role-gate\[contract\]/)
  })

  test("AC-A2 文案可行动：含 contract 前缀 / 键列表 / 指向 path 的下一步，且不再归因「工具契约变更」", async () => {
    const fx = makeFixture({ role: "builder" })
    const { hook } = await loadHook(fx)
    let message = ""
    try {
      // 到达门控时的真实形状（repair 已删掉别名键 ⇒ 只剩写意图键）
      await hook(event({ oldString: "a", newString: "b" }))
    } catch (e: any) {
      message = String(e?.message ?? e)
    }
    expect(message).toContain("role-gate[contract]:")
    expect(message).toContain("newString")
    expect(message).toContain("path")
    expect(message).toContain("顶层键")
    expect(message).toContain("下一步")
    expect(message).not.toContain("工具契约变更")
    expect(message).toContain("fail-closed")
  })

  test("AC-A3 不泄值：只出现键名，不出现 oldString/newString/content 的内容", async () => {
    const fx = makeFixture({ role: "builder" })
    const { hook } = await loadHook(fx)
    const secret = "SECRET-BODY-9f3c"
    let message = ""
    try {
      await hook(event({ oldString: secret, newString: secret, content: secret }))
    } catch (e: any) {
      message = String(e?.message ?? e)
    }
    expect(message).not.toContain(secret)
    expect(message).toContain("oldString")
  })

  test("AC-A3 键名消毒：控制字符被剥除、超长键名被截断（键名也由模型控制）", async () => {
    const fx = makeFixture({ role: "builder" })
    const { hook } = await loadHook(fx)
    let message = ""
    try {
      await hook(event({ ["evil\nkey"]: 1, ["x".repeat(80)]: 2, oldString: "a" }))
    } catch (e: any) {
      message = String(e?.message ?? e)
    }
    expect(message).not.toContain("evil\nkey")
    expect(message).toContain("evilkey")
    expect(message.length).toBeLessThan(2000)
  })

  // AC-A4（2026-12-03 现场事故补的判别力）：空参数载荷（input = {}）——
  // Provider 发出的工具调用没有参数载荷（宿主把空串归一为 {}）⇒ 工具带着空参数被执行。
  // 旧文案把这种形状归因成「宿主 repair 删了别名键」+「state.input 保留了 repair 之前的原始键」
  // ⇒ 两句都被现场数据证伪（state.input 实测就是 {}）⇒ 排查方被引向「工具契约 / 上游 bug」的错误方向。
  test("AC-A4 空参数载荷（input = {}）：诊断点明参数载荷没到达工具，不误归因", async () => {
    const fx = makeFixture({ role: "builder" })
    const { hook } = await loadHook(fx)
    let message = ""
    try {
      await hook(event({}, "write"))
    } catch (e: any) {
      message = String(e?.message ?? e)
    }
    expect(message).toContain("role-gate[contract]:")
    expect(message).toContain("顶层键为空")
    expect(message).toContain("参数载荷")
    expect(message).toContain("与本门控无关")
    expect(message).toContain("fail-closed")
    expect(message).not.toContain("保留了 repair 之前的原始键")
    expect(message).not.toContain("几乎必然是")
  })

  test("AC-A5 诊断自身不抛：null / 数组 / Proxy(ownKeys 抛) ⇒ 仍是 contract 错误", async () => {
    const fx = makeFixture({ role: "builder" })
    const { hook } = await loadHook(fx)
    const hostile = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error("ownKeys boom")
        },
      },
    )
    await expect(hook(event(null))).rejects.toThrow(/role-gate\[contract\]/)
    await expect(hook(event([]))).rejects.toThrow(/role-gate\[contract\]/)
    await expect(hook(event(hostile))).rejects.toThrow(/role-gate\[contract\]/)
  })

  test("AC-A6 无副作用：contract 分支不留痕（ledger 行数不变）且非写类工具不触发 contract 错误", async () => {
    const fx = makeFixture({ role: "builder" })
    const { hook } = await loadHook(fx)
    await expect(hook(event({ oldString: "a", newString: "b" }))).rejects.toThrow(/role-gate\[contract\]/)
    expect(ledgerRows(fx).length).toBe(0)
    // 门控面只含 edit / write ⇒ read / shell 不产生 contract 错误
    await expect(hook(event({ oldString: "a" }, "read"))).resolves.toBeUndefined()
    await expect(hook(event({ oldString: "a" }, "shell"))).resolves.toBeUndefined()
  })
})
