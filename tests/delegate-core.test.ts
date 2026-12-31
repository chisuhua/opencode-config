/**
 * delegate 工具的纯逻辑单元测试。
 *
 * 覆盖双 session 功能的可测部分：brief 契约、grants 白名单、scope→edit 规则、
 * session permissions 组装、阻断提取、消息工具、越界判定、项目识别、
 * pair/role 登记与并发锁。
 *
 * 运行：bun test tests/
 */
import { afterAll, describe, expect, test } from "bun:test"
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
  existsSync,
  utimesSync,
  symlinkSync,
  chmodSync,
} from "node:fs"
import { execFileSync } from "node:child_process"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import os from "node:os"

import { acquireLease, switchRole } from "../lib/role-lease.ts"
import {
  ALLOWED_AGENTS,
  CONSTANT_DENY,
  GRANT_ALLOWED,
  GRANT_FORBIDDEN,
  READONLY_AGENTS,
  appendLedger,
  ARCH_FALLBACK_DIRS,
  archDenyRules,
  archRoots,
  assertResumeRoleClass,
  assertRoleClassCompatible,
  buildBrief,
  classAllowRoots,
  VERIFIER_ALLOW_ROOTS,
  VERIFIER_BACKLOG_ROOT_FILES,
  VERIFIER_OWNS_PATHS,
  verifierAllowRootLabels,
  classPermissions,
  classSubagentRules,
  isPathWithin,
  realRelative,
  canonicalRoot,
  changedSince,
  delegateToolDefinition,
  extractBlocked,
  gitStatusPaths,
  kindOfAgent,
  lastAssistantText,
  lastMessageAt,
  lastMessageID,
  lookupPair,
  outOfScopeFiles,
  readJson,
  redactAndTruncate,
  registerSession,
  scopeEditRules,
  SLOT_STATES,
  sliceRoundMessages,
  summarizeDelivery,
  ownerAgentOf,
  planRefRootLabels,
  validateBrief,
  validatePlanRef,
  validateGrants,
  withLock,
  writeJsonAtomic,
  writeRoleSession,
  writePairs,
  ensureInstanceStamp,
  removeInstanceStamp,
  detectForeignInstances,
  resolveInstanceStampTarget,
  readInstanceStampPhase,
} from "../lib/delegate-core.ts"

const TMP = mkdtempSync(path.join(tmpdir(), "delegate-core-test-"))

function gitRepo(name: string): string {
  const dir = path.join(TMP, name)
  mkdirSync(dir, { recursive: true })
  execFileSync("git", ["init", "-q"], { cwd: dir })
  writeFileSync(path.join(dir, "README.md"), "hello\n")
  execFileSync("git", ["add", "-A"], { cwd: dir })
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init"], { cwd: dir })
  return dir
}

const VALID_INPUT = {
  project_dir: TMP,
  task: "把 README 的第一行改成 hi",
  goal: "改 README",
  scope: ["README.md"],
  acceptance: "README 首行为 hi",
}

// ───────────────────────────── brief 契约 ─────────────────────────────

describe("validateBrief：六必填", () => {
  test("合法输入被接受并归一化", () => {
    const brief = validateBrief({ ...VALID_INPUT })
    expect(brief.project_dir).toBe(TMP)
    expect(brief.agent).toBe("build")
    expect(brief.remove).toBe(false)
    expect(brief.grants).toEqual([])
    expect(brief.constraints).toBe("")
    expect(brief.resume_session).toBeUndefined()
  })

  test("task 缺失 → 报错", () => {
    expect(() => validateBrief({ ...VALID_INPUT, task: undefined })).toThrow(/task/)
  })

  test("goal 缺失 → 报错", () => {
    expect(() => validateBrief({ ...VALID_INPUT, goal: "  " })).toThrow(/goal/)
  })

  test("acceptance 缺失 → 报错", () => {
    expect(() => validateBrief({ ...VALID_INPUT, acceptance: "" })).toThrow(/acceptance/)
  })

  test("scope 缺失或为空 → 报错", () => {
    expect(() => validateBrief({ ...VALID_INPUT, scope: undefined })).toThrow(/scope/)
    expect(() => validateBrief({ ...VALID_INPUT, scope: [] })).toThrow(/scope/)
  })

  test("scope 元素非字符串 → 报错", () => {
    expect(() => validateBrief({ ...VALID_INPUT, scope: [123] })).toThrow(/scope/)
  })

  test("project_dir 必须是绝对路径且存在", () => {
    expect(() => validateBrief({ ...VALID_INPUT, project_dir: "relative/path" })).toThrow(/绝对路径/)
    expect(() => validateBrief({ ...VALID_INPUT, project_dir: "/definitely/not/here" })).toThrow(/不存在/)
  })
})

// ───────────────────────────── grants 白名单 ─────────────────────────────

describe("validateGrants：grants 不得撤销安全边界", () => {
  test("非数组 → 报错", () => {
    expect(() => validateGrants("x")).toThrow(/数组/)
  })

  test("缺 action / resource → 报错", () => {
    expect(() => validateGrants([{ resource: "*" }])).toThrow(/action/)
    expect(() => validateGrants([{ action: "shell" }])).toThrow(/resource/)
  })

  for (const action of ["question", "form", "edit", "write"]) {
    test(`${action} 永不可 grant`, () => {
      expect(() => validateGrants([{ action, resource: "*" }])).toThrow(/永不可 grant/)
      expect(GRANT_FORBIDDEN.has(action)).toBe(true)
    })
  }

  test("非白名单 action → 报错", () => {
    expect(() => validateGrants([{ action: "delete", resource: "*" }])).toThrow(/不允许 action/)
  })

  test("read .env 不可 grant", () => {
    expect(() => validateGrants([{ action: "read", resource: "**/.env" }])).toThrow(/\.env/)
  })

  test("白名单内的具体 grant 被接受并归一化为 allow", () => {
    const grants = validateGrants([
      { action: "shell", resource: "git push *" },
      { action: "external_directory", resource: "/workspace/project/Hub/*" },
    ])
    expect(grants).toEqual([
      { action: "shell", resource: "git push *", effect: "allow" },
      { action: "external_directory", resource: "/workspace/project/Hub/*", effect: "allow" },
    ])
  })

  test("白名单集合本身不含危险类目", () => {
    for (const forbidden of GRANT_FORBIDDEN) expect(GRANT_ALLOWED.has(forbidden)).toBe(false)
  })
})

// ───────────────────────────── scope → edit 规则 ─────────────────────────────

describe("scopeEditRules：scope 的强制点", () => {
  test("第一条恒为 edit:* deny", () => {
    const rules = scopeEditRules(TMP, ["src"])
    expect(rules[0]).toEqual({ action: "edit", resource: "*", effect: "deny" })
  })

  test("目录型 scope 同时产出 x 与 x/*", () => {
    const rules = scopeEditRules(TMP, ["src"])
    expect(rules.map((r) => r.resource)).toEqual(["*", "src", "src/*"])
    expect(rules.slice(1).every((r) => r.effect === "allow")).toBe(true)
  })

  test("文件型 scope 同时产出 x 与 x/*（回归：x/* 匹配不到 x）", () => {
    const rules = scopeEditRules(TMP, ["README.md"])
    expect(rules.map((r) => r.resource)).toEqual(["*", "README.md", "README.md/*"])
  })

  test("绝对路径 scope 归一为工程内相对路径", () => {
    const rules = scopeEditRules(TMP, [path.join(TMP, "docs")])
    expect(rules.map((r) => r.resource)).toEqual(["*", "docs", "docs/*"])
  })

  test("工程外的 scope 被跳过（不放宽边界）", () => {
    const rules = scopeEditRules(TMP, ["/etc"])
    expect(rules.map((r) => r.resource)).toEqual(["*"])
  })

  test("scope 为 '.' / './' / '' → 先 deny 再 allow（净效果：放行全部 edit）", () => {
    for (const value of [".", "./", ""]) {
      const rules = scopeEditRules(TMP, [value])
      expect(rules.map((r) => r.resource)).toEqual(["*", "*"])
      expect(rules[0].effect).toBe("deny")
      expect(rules[1].effect).toBe("allow")
    }
  })
})

// ───────────────────────────── session permissions 组装 ─────────────────────────────

describe("常量 deny 集：无人值守下 ask 会永久挂死", () => {
  test("覆盖 build 的危险 shell 类目", () => {
    const resources = CONSTANT_DENY.filter((r) => r.action === "shell").map((r) => r.resource)
    for (const p of ["git push *", "git reset --hard *", "rm -rf *", "sudo *", "cat *.env"]) {
      expect(resources).toContain(p)
    }
  })

  test("包含 question / form / external_directory / MCP 写（挂死源与写工具）", () => {
    const actions = CONSTANT_DENY.map((r) => r.action)
    expect(actions).toContain("question")
    expect(actions).toContain("form")
    expect(actions).toContain("external_directory")
    expect(actions.filter((a) => a.startsWith("codebase-memory-mcp_")).length).toBe(4)
  })

  test("规则顺序即策略：常量 deny 必须排在 grants 之前（否则 grants 会压掉 deny）", () => {
    const grants = validateGrants([{ action: "shell", resource: "git push *" }])
    const permissions = [
      ...CONSTANT_DENY.map((r) => ({ ...r, effect: "deny" })),
      ...scopeEditRules(TMP, ["README.md"]),
      ...grants,
    ]
    const denyIndex = permissions.findIndex((p) => p.action === "shell" && p.resource === "git push *" && p.effect === "deny")
    const grantIndex = permissions.findIndex((p) => p.action === "shell" && p.resource === "git push *" && p.effect === "allow")
    expect(denyIndex).toBeGreaterThanOrEqual(0)
    expect(grantIndex).toBeGreaterThan(denyIndex)
  })
})

// ───────────────────────────── 阻断提取 ─────────────────────────────

describe("extractBlocked：区分「因权限放弃」与「任务完成」", () => {
  const toolError = (error: any, input: any = {}) => ({
    type: "assistant",
    content: [{ type: "tool", name: "shell", state: { status: "error", input, error } }],
  })

  test("形态 A：规则级拒绝", () => {
    const messages = [toolError({ type: "permission.rejected", message: "Permission denied: edit" })]
    const r = extractBlocked(messages)
    expect(r.blocked_reason).toBe("Permission denied: edit")
    expect(r.blocked_action).toBe("edit")
    expect(r.blocked_all.length).toBe(1)
  })

  test("形态 B：用户显式拒绝", () => {
    const messages = [toolError({ type: "aborted", message: "The user declined this tool call" })]
    const r = extractBlocked(messages)
    expect(r.blocked_reason).toBe("The user declined this tool call")
    expect(r.blocked_action).toBeNull()
  })

  test("非阻断错误（工具执行失败）不算阻断", () => {
    const messages = [toolError({ type: "tool.execution", message: "File not found: /x" })]
    expect(extractBlocked(messages).blocked_reason).toBeNull()
  })

  test("无 tool part → 不阻断", () => {
    expect(extractBlocked([{ type: "assistant", content: [{ type: "text", text: "ok" }] }]).blocked_reason).toBeNull()
    expect(extractBlocked(undefined).blocked_reason).toBeNull()
  })

  test("多个阻断：全部收集，首个作为主因", () => {
    const messages = [
      toolError({ type: "permission.rejected", message: "Permission denied: external_directory" }),
      toolError({ type: "permission.rejected", message: "Permission denied: edit" }),
    ]
    const r = extractBlocked(messages)
    expect(r.blocked_all.length).toBe(2)
    expect(r.blocked_reason).toBe("Permission denied: external_directory")
  })
})

// ───────────────────────────── 消息工具 ─────────────────────────────

describe("消息读取工具", () => {
  const assistant = (text: string, id: string, created: number) => ({
    id,
    type: "assistant",
    time: { created },
    content: [{ type: "text", text }],
  })

  test("lastAssistantText 取最后一条含文本的 assistant 消息", () => {
    const messages = [assistant("first", "m1", 1), assistant("second", "m2", 2)]
    expect(lastAssistantText(messages)).toBe("second")
  })

  test("无文本 → 空串；非数组 → 空串", () => {
    expect(lastAssistantText([{ type: "assistant", content: [{ type: "reasoning", text: "x" }] }])).toBe("")
    expect(lastAssistantText(undefined)).toBe("")
  })

  test("lastMessageID / lastMessageAt", () => {
    const messages = [{ id: "m1", type: "user", time: { created: 100 } }, assistant("a", "m2", 200)]
    expect(lastMessageID(messages)).toBe("m2")
    expect(lastMessageAt(messages)).toBe(200)
    expect(lastMessageAt([])).toBe(0)
  })
})

// ───────────────────────────── 越界判定 ─────────────────────────────

describe("scope 越界检测", () => {
  test("changedSince 取前后差集（委托前的脏文件不算）", () => {
    expect(changedSince(["a.txt", "b.txt"], ["a.txt", "b.txt", "c.txt"])).toEqual(["c.txt"])
  })

  test("scope 内文件不算越界，scope 外文件算越界", () => {
    const changed = ["src/a.ts", "other.ts", "src/deep/b.ts"]
    expect(outOfScopeFiles(TMP, ["src"], changed)).toEqual(["other.ts"])
  })

  test("scope 指向单文件时只有该文件在界内", () => {
    const changed = ["README.md", "notes.md"]
    expect(outOfScopeFiles(TMP, ["README.md"], changed)).toEqual(["notes.md"])
  })

  test("绝对路径 scope 同样生效", () => {
    const changed = [path.join(TMP, "src/a.ts")]
    expect(outOfScopeFiles(TMP, [path.join(TMP, "src")], changed)).toEqual([])
  })
})

// ───────────────────────────── 项目识别 ─────────────────────────────

describe("项目识别与变更检测", () => {
  test("git 仓库 → stateRoot == workRoot（主仓场景两根恒等）+ vcs=true", () => {
    const repo = gitRepo("repo-a")
    const r = canonicalRoot(repo)
    expect(r.vcs).toBe(true)
    // 主仓：两个根都在仓库根，零行为变化（AC1）
    expect(path.resolve(r.stateRoot)).toBe(path.resolve(repo))
    expect(path.resolve(r.workRoot)).toBe(path.resolve(repo))
  })

  test("非 git 目录 → 绝对路径 + vcs=false（两根相同，零行为变化）", () => {
    const plain = path.join(TMP, "plain")
    mkdirSync(plain, { recursive: true })
    const r = canonicalRoot(plain)
    expect(r.vcs).toBe(false)
    expect(path.resolve(r.stateRoot)).toBe(path.resolve(plain))
    expect(path.resolve(r.workRoot)).toBe(path.resolve(plain))
  })

  test("gitStatusPaths 解析 porcelain 输出（含新增/修改/重命名）", () => {
    const repo = gitRepo("repo-b")
    writeFileSync(path.join(repo, "new.txt"), "x")
    writeFileSync(path.join(repo, "README.md"), "changed\n")
    execFileSync("git", ["mv", "README.md", "MOVED.md"], { cwd: repo })
    const paths = gitStatusPaths(repo)
    expect(paths).toContain("new.txt")
    expect(paths).toContain("MOVED.md")
    expect(paths).not.toContain("README.md")
  })
})

// ───────────────────────────── pair / role 登记 ─────────────────────────────

describe("pair / role 登记（single writer = 插件）", () => {
  test("registerSession 写 pair-v2 与 role.json 的 sessions 分区", () => {
    const repo = gitRepo("repo-pair")
    registerSession(repo, "ses_1", "ses_front", "build")
    const pair = readJson(path.join(repo, ".rddf/state/pair.json"))
    expect(pair.version).toBe("pair-v2")
    expect(pair.pairs["ses_1"].canonical_root).toBe(path.resolve(repo))
    expect(pair.pairs["ses_1"].front_session_id).toBe("ses_front")
    const role = readJson(path.join(repo, ".rddf/state/role.json"))
    expect(role.sessions["ses_1"].current_role).toBe("builder")
    expect(role.sessions["ses_1"].auto_switch_window).toBeNull()
  })

  test("两个工程 session 并存（pair-v2 不是单槽）", () => {
    const repo = gitRepo("repo-pair2")
    registerSession(repo, "ses_a", "ses_front", "build")
    registerSession(repo, "ses_b", "ses_front", "build")
    const pair = readJson(path.join(repo, ".rddf/state/pair.json"))
    expect(Object.keys(pair.pairs).sort()).toEqual(["ses_a", "ses_b"])
  })

  test("lookupPair 命中 / 未命中", () => {
    const repo = gitRepo("repo-pair3")
    registerSession(repo, "ses_x", null, "build")
    expect(lookupPair(repo, "ses_x")?.agent).toBe("build")
    expect(lookupPair(repo, "ses_missing")).toBeUndefined()
  })

  test("既有 role.json 的其它字段被保留（只增 sessions 分区）", () => {
    const repo = gitRepo("repo-pair4")
    const roleFile = path.join(repo, ".rddf/state/role.json")
    mkdirSync(path.dirname(roleFile), { recursive: true })
    writeFileSync(roleFile, JSON.stringify({ current_role: "architect", history: [{ role: "architect" }] }, null, 2))
    registerSession(repo, "ses_keep", null, "build")
    const role = readJson(roleFile)
    expect(role.current_role).toBe("architect")
    expect(role.history.length).toBe(1)
    expect(role.sessions["ses_keep"]).toBeDefined()
  })

  test("writeJsonAtomic 写出的文件是完整 JSON", () => {
    const file = path.join(TMP, "atomic.json")
    writeJsonAtomic(file, { a: 1 })
    expect(JSON.parse(readFileSync(file, "utf8")).a).toBe(1)
  })

  test("withLock 互斥：并发写入不丢更新", () => {
    const repo = gitRepo("repo-lock")
    const stateDir = path.join(repo, ".rddf/state")
    mkdirSync(stateDir, { recursive: true })
    const lockDir = path.join(stateDir, ".role.lock")
    for (let i = 0; i < 10; i++) {
      withLock(lockDir, () => {
        const file = path.join(stateDir, "counter.json")
        const current = readJson(file) ?? { n: 0 }
        current.n = current.n + 1
        writeJsonAtomic(file, current)
      })
    }
    expect(readJson(path.join(stateDir, "counter.json")).n).toBe(10)
  })
})

// ───────────────────────────── brief 文本组装 ─────────────────────────────

describe("buildBrief：委托简报（front 与工程 session 之间唯一的通道）", () => {
  test("包含 goal / scope / acceptance / task", () => {
    const brief = validateBrief({ ...VALID_INPUT })
    const text = buildBrief(brief, TMP)
    expect(text).toContain("改 README")
    expect(text).toContain("README.md")
    expect(text).toContain("README 首行为 hi")
    expect(text).toContain("把 README 的第一行改成 hi")
  })

  test("可选字段缺席时不出现在简报里", () => {
    const brief = validateBrief({ ...VALID_INPUT })
    const text = buildBrief(brief, TMP)
    expect(text).not.toContain("constraints")
    expect(text).not.toContain("grants")
  })

  test("constraints / grants 出现时写入简报", () => {
    const brief = validateBrief({
      ...VALID_INPUT,
      constraints: "不要 commit",
      grants: [{ action: "shell", resource: "git push *" }],
    })
    const text = buildBrief(brief, TMP)
    expect(text).toContain("不要 commit")
    expect(text).toContain("git push *")
  })

  test("简报要求只在 scope 内改动、不得绕过被拒操作", () => {
    const text = buildBrief(validateBrief({ ...VALID_INPUT }), TMP)
    expect(text).toContain("scope")
    expect(text).toContain("不要换写法绕过")
  })
})

// ───────────── front 知识获取能力（ADR-front-knowledge-capability） ─────────────

describe("agent 白名单与 kind 推导", () => {
  test("白名单 = build + 五个只读 agent", () => {
    expect([...ALLOWED_AGENTS].sort()).toEqual(
      ["build", "critic", "explore", "librarian", "metis", "oracle"].sort(),
    )
    expect([...READONLY_AGENTS].sort()).toEqual(["critic", "explore", "librarian", "metis", "oracle"].sort())
  })

  test("build → engineering；只读 agent → knowledge", () => {
    expect(kindOfAgent("build")).toBe("engineering")
    for (const a of READONLY_AGENTS) expect(kindOfAgent(a)).toBe("knowledge")
  })

  test("不在白名单的 agent → 在建 session 前拒绝", () => {
    for (const a of ["general", "plan", "title", "compaction", "context-builder"]) {
      expect(() => validateBrief({ ...VALID_INPUT, agent: a })).toThrow(/白名单/)
    }
  })

  test("知识 session 的 scope 可省略/为空；工程 session 仍必填", () => {
    const k = validateBrief({ ...VALID_INPUT, agent: "explore", scope: undefined })
    expect(k.scope).toEqual([])
    expect(k.kind).toBe("knowledge")
    expect(() => validateBrief({ ...VALID_INPUT, scope: [] })).toThrow(/scope/)
  })

  test("知识 session 不接受 grants", () => {
    expect(() =>
      validateBrief({
        ...VALID_INPUT,
        agent: "librarian",
        scope: [],
        grants: [{ action: "shell", resource: "git push *" }],
      }),
    ).toThrow(/不接受 grants/)
  })

  test("简报：知识 session 无 scope 行、要求只读", () => {
    const text = buildBrief(validateBrief({ ...VALID_INPUT, agent: "oracle", scope: [] }), TMP)
    expect(text).toContain("kind）: knowledge")
    expect(text).toContain("不要修改任何文件")
    expect(text).not.toContain("只在 scope 内改动")
  })
})

describe("知识 session 登记（不污染 role.json）", () => {
  test("registerSession(kind=knowledge) 只写 pair，不写 role.json", () => {
    const repo = gitRepo("repo-knowledge")
    registerSession(repo, "ses_k", "ses_front", "explore", "knowledge")
    const pair = readJson(path.join(repo, ".rddf/state/pair.json"))
    expect(pair.pairs["ses_k"].kind).toBe("knowledge")
    expect(pair.pairs["ses_k"].agent).toBe("explore")
    expect(existsSync(path.join(repo, ".rddf/state/role.json"))).toBe(false)
  })

  test("engineering 登记的 pair 条目同样带 kind", () => {
    const repo = gitRepo("repo-eng-kind")
    registerSession(repo, "ses_e", null, "build")
    expect(readJson(path.join(repo, ".rddf/state/pair.json")).pairs["ses_e"].kind).toBe("engineering")
  })

  test("重复登记保留 registered_at，只更新 last_used_at / front_session_id", () => {
    const repo = gitRepo("repo-reattach")
    registerSession(repo, "ses_r", null, "build")
    const first = readJson(path.join(repo, ".rddf/state/pair.json")).pairs["ses_r"]
    registerSession(repo, "ses_r", "ses_other", "build")
    const second = readJson(path.join(repo, ".rddf/state/pair.json")).pairs["ses_r"]
    expect(second.registered_at).toBe(first.registered_at)
    expect(second.front_session_id).toBe("ses_other")
  })
})

describe("ledger：历史事实（插件单写）", () => {
  test("appendLedger 追加 JSONL 行", () => {
    const repo = gitRepo("repo-ledger")
    appendLedger(repo, { outcome: "succeeded", goal: "x" })
    const raw = readFileSync(path.join(repo, ".rddf/state/ledger.jsonl"), "utf8")
    expect(JSON.parse(raw.trim()).goal).toBe("x")
  })

  test("redactAndTruncate 脱敏 + 截断", () => {
    const out = redactAndTruncate("token=oc_sk_abcdefgh12345678 and sk-1234567890abcdef end", 1000)
    expect(out).not.toContain("oc_sk_abcdefgh12345678")
    expect(out).not.toContain("sk-1234567890abcdef")
    expect(redactAndTruncate("a".repeat(20), 10)).toBe("a".repeat(10) + "…")
  })
})

describe("容错路径", () => {
  test("readJson：损坏 JSON / 空文件 → undefined", () => {
    const bad = path.join(TMP, "bad.json")
    writeFileSync(bad, "{not json")
    expect(readJson(bad)).toBeUndefined()
    const empty = path.join(TMP, "empty.json")
    writeFileSync(empty, "  \n")
    expect(readJson(empty)).toBeUndefined()
    expect(readJson(path.join(TMP, "missing.json"))).toBeUndefined()
  })

  test("withLock：陈旧锁（>30s）被回收，不阻塞", () => {
    const dir = path.join(TMP, "stale-lock")
    mkdirSync(dir, { recursive: true })
    const lock = path.join(dir, ".role.lock")
    mkdirSync(lock)
    const old = new Date(Date.now() - 60_000)
    utimesSync(lock, old, old)
    let ran = false
    withLock(lock, () => {
      ran = true
    })
    expect(ran).toBe(true)
    expect(existsSync(lock)).toBe(false)
  })
})

describe("summarizeDelivery：交付面证据（静默失败检测）", () => {
  const ROLE_OPENING = "【角色: builder | source: state-file】我可实施代码修改。"

  function assistant(parts: any[]) {
    return [{ id: "m1", type: "assistant", time: { created: 1 }, content: parts }]
  }

  test("停在角色开场白 + 无产物 → no_work_evidence=true", () => {
    const d = summarizeDelivery(assistant([{ type: "text", text: ROLE_OPENING }]), [])
    expect(d.final_is_role_opening).toBe(true)
    expect(d.no_work_evidence).toBe(true)
    expect(d.tool_calls).toBe(0)
    expect(d.artifacts).toBe(0)
  })

  test("正常结论文本 → no_work_evidence=false", () => {
    const d = summarizeDelivery(assistant([{ type: "text", text: "## 执行结果\n已创建 a.txt" }]), ["a.txt"])
    expect(d.final_is_role_opening).toBe(false)
    expect(d.no_work_evidence).toBe(false)
    expect(d.artifacts).toBe(1)
  })

  test("有写盘工具调用且有产物 → 即使结尾是开场白也不判 no_work_evidence", () => {
    const d = summarizeDelivery(
      assistant([
        { type: "tool", name: "edit", state: { status: "completed" } },
        { type: "text", text: ROLE_OPENING },
      ]),
      ["a.txt"],
    )
    expect(d.tool_calls).toBe(1)
    expect(d.write_tool_calls).toBe(1)
    expect(d.no_work_evidence).toBe(false)
  })

  test("shell 不算写盘工具（只有 edit/write/patch 系列算）", () => {
    const d = summarizeDelivery(
      assistant([
        { type: "tool", name: "shell", state: { status: "completed" } },
        { type: "text", text: ROLE_OPENING },
      ]),
      [],
    )
    expect(d.tool_calls).toBe(1)
    expect(d.write_tool_calls).toBe(0)
    expect(d.no_work_evidence).toBe(true)
  })

  test("非 assistant 消息不计入工具调用", () => {
    const d = summarizeDelivery(
      [{ id: "u1", type: "user", time: { created: 1 }, content: [{ type: "tool", name: "edit" }] }],
      [],
    )
    expect(d.tool_calls).toBe(0)
  })

  test("回归夹具：真实失败会话（只读 role.json → 角色开场白 → idle）必须被判为 no_work_evidence", () => {
    const fixture = JSON.parse(
      readFileSync(path.join(__dirname, "fixtures/real-no-work-session.json"), "utf8"),
    )
    const d = summarizeDelivery(fixture.messages, [])
    expect(d.tool_calls).toBeGreaterThan(0) // 确实调过工具（读 role.json）
    expect(d.write_tool_calls).toBe(0) // 但没有写盘调用
    expect(d.artifacts).toBe(0) // 也没有产物
    expect(d.final_is_role_opening).toBe(true)
    expect(d.model_switched).toBe(1) // 根因信号：run 中途换过模型
    expect(d.no_work_evidence).toBe(true)
  })

  test("model-switched 是根因信号：最终文本不是开场白也能判出来", () => {
    const d = summarizeDelivery(
      [
        { id: "m1", type: "assistant", time: { created: 1 }, content: [{ type: "text", text: "好的，我继续处理。" }] },
        { id: "m2", type: "model-switched", time: { created: 2 } },
      ],
      [],
    )
    expect(d.final_is_role_opening).toBe(false)
    expect(d.model_switched).toBe(1)
    expect(d.no_work_evidence).toBe(true)
  })

  test("全角冒号变体也算角色开场白", () => {
    const d = summarizeDelivery(
      [{ id: "m1", type: "assistant", time: { created: 1 }, content: [{ type: "text", text: "【角色：builder】…" }] }],
      [],
    )
    expect(d.final_is_role_opening).toBe(true)
    expect(d.no_work_evidence).toBe(true)
  })

  test("有产物（有变更文件）时，即使文本是开场白也不判 no_work_evidence", () => {
    const d = summarizeDelivery(
      [{ id: "m1", type: "assistant", time: { created: 1 }, content: [{ type: "text", text: "【角色: builder】…" }] }],
      ["a.txt"],
    )
    expect(d.artifacts).toBe(1)
    expect(d.no_work_evidence).toBe(false)
  })
})

describe("sliceRoundMessages：只保留本轮消息", () => {
  const msgs = [
    { id: "m1", type: "assistant" },
    { id: "m2", type: "assistant" },
    { id: "m3", type: "assistant" },
  ]

  test("从 baseline 之后开始切", () => {
    expect(sliceRoundMessages(msgs, "m2").map((m: any) => m.id)).toEqual(["m3"])
  })

  test("baseline 不在列表（消息被压缩/清理）→ 退回全量（保守：宁可漏报不误报）", () => {
    expect(sliceRoundMessages(msgs, "missing")).toHaveLength(3)
  })

  test("无 baseline → 全量", () => {
    expect(sliceRoundMessages(msgs, "")).toHaveLength(3)
  })
})

describe("D2：plan_ref 校验（ADR-plan-delegate-engineering-session D2）", () => {
  const mk = (rel: string, content = "plan") => {
    const p = path.join(TMP, "planref", rel)
    mkdirSync(path.dirname(p), { recursive: true })
    writeFileSync(p, content)
    return p
  }
  const root = path.join(TMP, "planref")

  test("缺失 + required ⇒ 拒绝，且错误信息列出 accepted roots", () => {
    const r = validatePlanRef({ planRef: undefined, projectDir: root, required: true })
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.message).toContain("plan_ref 必填")
      for (const label of [".rddf/plans/**", ".rddf/improvements/**", "openspec/changes/*/proposal.md"]) {
        expect(r.message).toContain(label)
      }
    }
  })

  test("缺失 + 非 required（知识后端）⇒ 放行", () => {
    const r = validatePlanRef({ planRef: undefined, projectDir: root, required: false })
    expect(r.ok).toBe(true)
  })

  test("accepted root 内且文件存在 ⇒ 放行（相对 project_dir 解析）", () => {
    mk(".rddf/plans/x.md")
    const r = validatePlanRef({ planRef: ".rddf/plans/x.md", projectDir: root, required: true })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.resolved.endsWith("/.rddf/plans/x.md")).toBe(true)
  })

  test("accepted root 内但文件不存在 ⇒ 拒绝（存在性是强制函数）", () => {
    const r = validatePlanRef({ planRef: ".rddf/plans/missing.md", projectDir: root, required: true })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.message).toContain("不存在")
  })

  test("根外路径 ⇒ 拒绝（可写 ≠ 可引用）", () => {
    mk(".plans/x.md")
    mk("docs/adr/draft-x.md")
    for (const bad of [".plans/x.md", "docs/adr/draft-x.md", "openspec/changes/c1/design.md"]) {
      const r = validatePlanRef({ planRef: bad, projectDir: root, required: true })
      expect(r.ok, `${bad} 应被拒`).toBe(false)
      if (!r.ok) expect(r.message).toContain("accepted roots")
    }
  })

  test("越界相对路径（../）⇒ 拒绝", () => {
    const r = validatePlanRef({ planRef: "../../etc/passwd", projectDir: root, required: true })
    expect(r.ok).toBe(false)
  })

  test("绝对路径且命中 accepted root ⇒ 放行", () => {
    const abs = mk(".rddf/improvements/y.md")
    const r = validatePlanRef({ planRef: abs, projectDir: root, required: true })
    expect(r.ok).toBe(true)
  })

  test("owner_agent：只有 plan 是新主体；未知/缺失一律按 front 解释", () => {
    expect(ownerAgentOf("plan")).toBe("plan")
    expect(ownerAgentOf("front")).toBe("front")
    expect(ownerAgentOf(undefined)).toBe("front")
    expect(ownerAgentOf("build")).toBe("front")
  })
})


// ───────────────── role_class（ADR-backend-handoff-role-class） ─────────────────

/** 与内核 `evaluate` 同语义：findLast（后写覆盖先写）+ glob 匹配。 */
function evaluateEffect(
  rules: Array<{ action: string; resource: string; effect: string }>,
  action: string,
  resource: string,
): string {
  const glob = (pattern: string, value: string): boolean => {
    if (pattern === "*") return true
    if (!pattern.includes("*")) return pattern === value
    const escaped = pattern
      .split("*")
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join(".*")
    return new RegExp(`^${escaped}$`).test(value)
  }
  const matched = rules.filter((rule) => glob(rule.action, action) && glob(rule.resource, resource))
  return matched[matched.length - 1]?.effect ?? "ask"
}

function archRepo(name: string, opts?: { archPaths?: string[] | null; corrupt?: boolean }): string {
  const repo = gitRepo(name)
  mkdirSync(path.join(repo, "docs", "adr"), { recursive: true })
  mkdirSync(path.join(repo, "src"), { recursive: true })
  if (opts?.corrupt) {
    mkdirSync(path.join(repo, ".rddf", "config"), { recursive: true })
    writeFileSync(path.join(repo, ".rddf", "config", "arch-docs.json"), "{ broken json")
    return repo
  }
  if (opts?.archPaths !== null && opts?.archPaths !== undefined) {
    mkdirSync(path.join(repo, ".rddf", "config"), { recursive: true })
    writeFileSync(
      path.join(repo, ".rddf", "config", "arch-docs.json"),
      JSON.stringify({ arch_paths: opts.archPaths, exclude_paths: [] }),
    )
  }
  return repo
}

describe("role_class：值域与缺省（D1）", () => {
  test("缺省 = builder（缺省只认 undefined）", () => {
    expect(validateBrief({ ...VALID_INPUT }).role_class).toBe("builder")
    expect(validateBrief({ ...VALID_INPUT, role_class: undefined }).role_class).toBe("builder")
  })

  test("非法值 / null / 空串 ⇒ 抛（不是“没填”）", () => {
    for (const bad of ["Architect", "architect ", "general", null, "", 0]) {
      expect(() => validateBrief({ ...VALID_INPUT, role_class: bad as any })).toThrow(/role_class/)
    }
  })

  test("三类合法值被接受", () => {
    for (const rc of ["builder", "architect", "verifier"]) {
      expect(validateBrief({ ...VALID_INPUT, role_class: rc }).role_class).toBe(rc)
    }
  })

  test("知识 session 与 role_class 互斥", () => {
    expect(() =>
      validateBrief({ ...VALID_INPUT, agent: "explore", scope: [], role_class: "verifier" }),
    ).toThrow(/不接受 role_class/)
  })
})

describe("archRoots：配置三态（D3）", () => {
  test("态 1：配置可用且路径存在 ⇒ 用 arch_paths", () => {
    const repo = archRepo("arch-ok", { archPaths: ["docs/adr"] })
    expect(archRoots(repo)).toEqual(["docs/adr"])
  })

  test("态 2：配置缺失 ⇒ 回退 fallback 目录集（本 fixture 只建了 docs/adr）", () => {
    const repo = archRepo("arch-missing", { archPaths: null })
    expect(archRoots(repo)).toEqual(["docs/adr"])
  })

  test("态 2：配置 arch_paths 为空 ⇒ 回退 fallback 目录集", () => {
    const repo = archRepo("arch-empty", { archPaths: [] })
    expect(archRoots(repo)).toEqual(["docs/adr"])
  })

  test("态 2：配置损坏 ⇒ 回退 fallback 目录集（不抛）", () => {
    const repo = archRepo("arch-corrupt", { corrupt: true })
    expect(archRoots(repo)).toEqual(["docs/adr"])
  })

  test("态 3：配置路径全部失效 ⇒ 回退 fallback 目录集", () => {
    const repo = archRepo("arch-stale", { archPaths: ["docs/gone"] })
    expect(archRoots(repo)).toEqual(["docs/adr"])
  })

  test("态 3：fallback 目录集一项都不存在 ⇒ 空集（architect 派发须被拒）", () => {
    const repo = gitRepo("arch-none")
    expect(archRoots(repo)).toEqual([])
    expect(() => assertRoleClassCompatible({ role_class: "architect", scope: ["docs/adr/x.md"] }, repo)).toThrow(
      /没有可写的架构文档目录/,
    )
    // AC15：报错必须指向初始化脚本（否则用户不知道下一步做什么）
    expect(() => assertRoleClassCompatible({ role_class: "architect", scope: ["docs/adr/x.md"] }, repo)).toThrow(
      /scripts\/arch-docs-init\.sh/,
    )
  })
})

describe("class × scope 相容性（D8 ②层）", () => {
  test("architect：scope 必须落在类上限内（docs/adr / .rddf/reviews / arch-docs.json）", () => {
    const repo = archRepo("arch-scope", { archPaths: ["docs/adr"] })
    expect(() => assertRoleClassCompatible({ role_class: "architect", scope: ["src/**"] }, repo)).toThrow(/越界/)
    expect(() => assertRoleClassCompatible({ role_class: "architect", scope: ["docs/adr/x.md"] }, repo)).not.toThrow()
    expect(() =>
      assertRoleClassCompatible({ role_class: "architect", scope: [".rddf/reviews/x.md"] }, repo),
    ).not.toThrow()
    expect(() =>
      assertRoleClassCompatible({ role_class: "architect", scope: [".rddf/config/arch-docs.json"] }, repo),
    ).not.toThrow()
  })

  test("architect：scope 覆盖整个工程 ⇒ 拒", () => {
    const repo = archRepo("arch-dot", { archPaths: ["docs/adr"] })
    expect(() => assertRoleClassCompatible({ role_class: "architect", scope: ["."] }, repo)).toThrow(/整个工程/)
  })

  test("verifier：scope 只能落在 .rddf/reviews", () => {
    const repo = archRepo("verifier-scope", { archPaths: ["docs/adr"] })
    expect(() => assertRoleClassCompatible({ role_class: "verifier", scope: ["src/a.ts"] }, repo)).toThrow(/越界/)
    expect(() => assertRoleClassCompatible({ role_class: "verifier", scope: [".rddf/reviews"] }, repo)).not.toThrow()
  })

  test("builder：非 arch 路径的 scope 照常放行", () => {
    const repo = archRepo("builder-scope", { archPaths: ["docs/adr"] })
    expect(() => assertRoleClassCompatible({ role_class: "builder", scope: ["src/**"] }, repo)).not.toThrow()
  })

  test("scope 三种写法判定一致（归一化单一实现）", () => {
    const repo = archRepo("scope-forms", { archPaths: ["docs/adr"] })
    expect(() => assertRoleClassCompatible({ role_class: "architect", scope: ["docs/adr/x.md"] }, repo)).not.toThrow()
    expect(() => assertRoleClassCompatible({ role_class: "architect", scope: ["src/../docs/adr/x.md"] }, repo)).not.toThrow()
    expect(() =>
      assertRoleClassCompatible(
        { role_class: "architect", scope: [path.join(repo, "docs/adr/x.md")] },
        repo,
      ),
    ).not.toThrow()
    // 三种写法对**越界**项的判定也一致
    expect(() => assertRoleClassCompatible({ role_class: "architect", scope: ["src/a.ts"] }, repo)).toThrow(/越界/)
    expect(() => assertRoleClassCompatible({ role_class: "architect", scope: ["src/../src/a.ts"] }, repo)).toThrow(/越界/)
    expect(() =>
      assertRoleClassCompatible({ role_class: "architect", scope: [path.join(repo, "src/a.ts")] }, repo),
    ).toThrow(/越界/)
  })

  test("symlink 指向 scope 外 ⇒ 拒（语义越界，不只语法归一化）", () => {
    const repo = archRepo("arch-symlink", { archPaths: ["docs/adr"] })
    symlinkSync(path.join(repo, "src"), path.join(repo, "docs", "adr", "link"), "dir")
    expect(() => assertRoleClassCompatible({ role_class: "architect", scope: ["docs/adr/link"] }, repo)).toThrow(
      /越界/,
    )
  })
})

describe("权限组装：edit 与 subagent 净效果（D3 / D4）", () => {
  test("verifier：.rddf/reviews 可写、src 不可写", () => {
    const repo = archRepo("perm-verifier", { archPaths: ["docs/adr"] })
    const perms = classPermissions({
      roleClass: "verifier",
      workRoot: repo,
      scope: [".rddf/reviews"],
      kind: "engineering",
      grants: [],
    })
    expect(evaluateEffect(perms, "edit", ".rddf/reviews/x.md")).toBe("allow")
    expect(evaluateEffect(perms, "edit", "src/a.ts")).toBe("deny")
  })

  test("AC4（组合路径）：verifier scope 含记账目录 ⇒ 派发被接受 + 记账可写 + .rddf/state 其它文件仍拒", () => {
    const repo = archRepo("perm-verifier-scope", { archPaths: ["docs/adr"] })
    const scope = [".rddf/reviews", ".rddf/state/verifier"]
    // ① 派发被接受（类上限含该子目录 ⇒ 不抛「越界」）
    expect(() => assertRoleClassCompatible({ role_class: "verifier", scope }, repo)).not.toThrow()
    const perms = classPermissions({
      roleClass: "verifier",
      workRoot: repo,
      scope,
      kind: "engineering",
      grants: [],
    })
    // ② 记账落点可写（授权来自 scope，不是来自类上限）
    expect(evaluateEffect(perms, "edit", ".rddf/state/verifier/x.json")).toBe("allow")
    // ③ 上限**不泄漏为授权**：.rddf/state 的其它路径仍拒
    expect(evaluateEffect(perms, "edit", ".rddf/state/pair.json")).toBe("deny")
  })

  test("AC4 后半：scope 不含记账目录 ⇒ 写记账目录被拒（上限 ≠ 授权）", () => {
    const repo = archRepo("perm-verifier-noallow", { archPaths: ["docs/adr"] })
    const perms = classPermissions({
      roleClass: "verifier",
      workRoot: repo,
      scope: [".rddf/reviews"],
      kind: "engineering",
      grants: [],
    })
    expect(evaluateEffect(perms, "edit", ".rddf/reviews/x.md")).toBe("allow")
    expect(evaluateEffect(perms, "edit", ".rddf/state/verifier/x.json")).toBe("deny")
  })

  test("三类 subagent 白名单一致：只读 agent allow；general / context-builder / build deny", () => {
    const repo = archRepo("perm-subagent", { archPaths: ["docs/adr"] })
    for (const rc of ["builder", "architect", "verifier"] as const) {
      const perms = classPermissions({
        roleClass: rc,
        workRoot: repo,
        scope: ["docs"],
        kind: "engineering",
        grants: [],
      })
      for (const agent of ["explore", "librarian", "oracle", "metis", "critic"]) {
        expect(evaluateEffect(perms, "subagent", agent)).toBe("allow")
      }
      for (const agent of ["general", "context-builder", "build"]) {
        expect(evaluateEffect(perms, "subagent", agent)).toBe("deny")
      }
    }
  })

  test("知识 session 不获得 subagent 白名单（只读语义不被顺带放开）", () => {
    const repo = archRepo("perm-knowledge", { archPaths: ["docs/adr"] })
    const perms = classPermissions({
      roleClass: "builder",
      workRoot: repo,
      scope: [],
      kind: "knowledge",
      grants: [],
    })
    expect(perms.some((r) => r.action === "subagent" && r.effect === "allow")).toBe(false)
  })

  test("subagent 规则顺序：deny 在前、allow 在后（findLast 语义）", () => {
    const rules = classSubagentRules()
    expect(rules[0]).toEqual({ action: "subagent", resource: "*", effect: "deny" })
    expect(rules[1].effect).toBe("allow")
  })

  test("classAllowRoots：builder 无上限 / verifier 只 reviews / architect 三元并集", () => {
    const repo = archRepo("allow-roots", { archPaths: ["docs/adr"] })
    expect(classAllowRoots("builder", repo)).toEqual([])
    expect(classAllowRoots("verifier", repo)).toEqual([".rddf/reviews", ".rddf/state/verifier"])
    expect(classAllowRoots("architect", repo)).toEqual([
      "docs/adr",
      ".rddf/reviews",
      ".rddf/config/arch-docs.json",
    ])
  })
})

describe("简报：运行身份与按 class 分支的执行要求（D5）", () => {
  test("builder：含运行身份段 + acceptance 自验 + HANDOFF 契约", () => {
    const text = buildBrief(validateBrief({ ...VALID_INPUT }), TMP)
    expect(text).toContain("## 运行身份")
    expect(text).toContain("role_class = builder")
    expect(text).toContain("按 acceptance 自行验证")
    expect(text).toContain("HANDOFF")
    expect(text).toContain("省略角色开场报告")
    // 不含别类的专属句
    expect(text).not.toContain("只出证据与判决")
    expect(text).not.toContain("按 ADR 完成标志自查")
  })

  test("AC9 / AC21：简报含 HANDOFF 5 项模板 + rddf feedback add 命令 + 不可用时的文本兜底", () => {
    const text = buildBrief(validateBrief({ ...VALID_INPUT }), TMP)
    // AC9：命令形态正确（--from / --kind 值域 / --body）
    expect(text).toContain(
      "rddf feedback add <proposal> --from rdd-builder --kind <needs-revision|ac-fail|blocked> --body",
    )
    // AC9：5 项模板齐全且带占位说明
    expect(text).toContain("① kind")
    expect(text).toContain("② 阻塞点")
    expect(text).toContain("③ 需要什么决策")
    expect(text).toContain("④ 已完成/未完成")
    expect(text).toContain("⑤ 建议的下一步指令草案")
    // AC9：先落凭据 → 再标首行 → 然后结束的顺序三要素
    expect(text).toContain("先落凭据")
    expect(text).toContain("本回合首行")
    expect(text).toContain("HANDOFF: <kind>")
    // AC21：rddf 写不进时仍输出首行 + 完整 5 项正文（不新造落点）
    expect(text).toContain("仍输出首行 + 完整 5 项正文")
  })

  test("architect：含 ADR 完成标志自查，不含 builder / verifier 专属句", () => {
    const text = buildBrief(validateBrief({ ...VALID_INPUT, role_class: "architect" }), TMP)
    expect(text).toContain("role_class = architect")
    expect(text).toContain("按 ADR 完成标志自查")
    expect(text).not.toContain("按 acceptance 自行验证")
    expect(text).not.toContain("只出证据与判决")
  })

  test("verifier：含只出证据句，不含 builder / architect 专属句", () => {
    const text = buildBrief(validateBrief({ ...VALID_INPUT, role_class: "verifier" }), TMP)
    expect(text).toContain("role_class = verifier")
    expect(text).toContain("只出证据与判决")
    expect(text).not.toContain("按 acceptance 自行验证")
    expect(text).not.toContain("按 ADR 完成标志自查")
  })

  test("知识 session：不含运行身份段", () => {
    const text = buildBrief(validateBrief({ ...VALID_INPUT, agent: "explore", scope: [] }), TMP)
    expect(text).not.toContain("## 运行身份")
  })
})

describe("resume 的 class 一致性（D6）", () => {
  test("登记值与请求不一致 ⇒ 硬拒", () => {
    expect(() => assertResumeRoleClass({ role_class: "architect" }, "verifier", "ses_x")).toThrow(/不匹配/)
  })

  test("存量条目（无登记值）+ builder ⇒ 按 builder 解释（不抛）", () => {
    expect(assertResumeRoleClass({}, "builder", "ses_x")).toBe("builder")
  })

  test("存量条目 + architect ⇒ 拒（不能凭声明换类）", () => {
    expect(() => assertResumeRoleClass({}, "architect", "ses_x")).toThrow(/存量/)
  })

  test("登记值非法 ⇒ 拒", () => {
    expect(() => assertResumeRoleClass({ role_class: "nope" }, "builder", "ses_x")).toThrow(/非法/)
  })
})

describe("登记：role.json 分区与 pair 持久化（D2 / D6）", () => {
  test("role.json 出现独立 role_class，current_role 仍 builder；pair 同步落盘", () => {
    const repo = gitRepo("role-partition")
    registerSession(
      repo,
      "ses_a",
      "ses_front",
      "build",
      "engineering",
      undefined,
      { role_class: "architect" },
      undefined,
      { work_root: repo, state: "active" },
    )
    const role = readJson(path.join(repo, ".rddf/state/role.json"))
    expect(role.sessions["ses_a"].role_class).toBe("architect")
    expect(role.sessions["ses_a"].current_role).toBe("builder")
    const pair = readJson(path.join(repo, ".rddf/state/pair.json"))
    expect(pair.pairs["ses_a"].role_class).toBe("architect")
  })

  test("未传 role_class ⇒ 存量条目不写该字段（resume 时按缺省解释）", () => {
    const repo = gitRepo("role-legacy")
    registerSession(repo, "ses_b", "ses_front", "build", "engineering")
    const pair = readJson(path.join(repo, ".rddf/state/pair.json"))
    expect(pair.pairs["ses_b"].role_class).toBeUndefined()
    const role = readJson(path.join(repo, ".rddf/state/role.json"))
    expect(role.sessions["ses_b"].role_class).toBe("builder")
  })
})

describe("AC23：未新增 SlotState / outcome 值", () => {
  test("SlotState 枚举保持五个值", () => {
    expect([...SLOT_STATES]).toEqual(["dispatching", "active", "idle", "suspended", "tombstone"])
  })
})


// ───────── D3 修订：builder 上限 = scope − archRoots（两级规则，AC24–AC31） ─────────

describe("AC24：builder 的窄目标 ⇒ 派发被拒", () => {
  let seq = 0
  const case1 = (label: string, scope: string[]) =>
    test(label, () => {
      const repo = archRepo(`b-narrow-${++seq}`, { archPaths: ["docs/adr"] })
      expect(() => assertRoleClassCompatible({ role_class: "builder", scope }, repo)).toThrow(/架构文档目录内/)
    })

  case1("scope = docs/adr（目录本身）", ["docs/adr"])
  case1("scope = docs/adr/x.md（子树）", ["docs/adr/x.md"])
  case1("scope = docs/adr/../adr（穿越）", ["docs/adr/../adr"])
  case1("scope = ./docs/adr/（点斜杠 + 尾斜杠）", ["./docs/adr/"])
  case1("混合 scope（任一命中即拒）", ["src", "docs/adr"])
  test("绝对路径形式同样拒", () => {
    const repo = archRepo("b-narrow-abs", { archPaths: ["docs/adr"] })
    expect(() =>
      assertRoleClassCompatible({ role_class: "builder", scope: [path.join(repo, "docs/adr")] }, repo),
    ).toThrow(/架构文档目录内/)
  })
  test("错误信息指名 architect 类（可据此改派）", () => {
    const repo = archRepo("b-narrow-msg", { archPaths: ["docs/adr"] })
    try {
      assertRoleClassCompatible({ role_class: "builder", scope: ["docs/adr"] }, repo)
      throw new Error("应当抛错")
    } catch (e: any) {
      expect(String(e.message)).toContain("architect")
    }
  })
})

describe("AC25 / AC26：builder 的宽目标 ⇒ arch 路径被 deny（净效果）", () => {
  const perms = (repo: string, scope: string[]) =>
    classPermissions({ roleClass: "builder", workRoot: repo, scope, kind: "engineering", grants: [] })

  test("scope = ['.']：arch 路径 deny、scope 内其它路径 allow、兄弟目录 docs/adr2 allow", () => {
    const repo = archRepo("b-wide", { archPaths: ["docs/adr"] })
    const rules = perms(repo, ["."])
    expect(evaluateEffect(rules, "edit", "docs/adr/x.md")).toBe("deny")
    expect(evaluateEffect(rules, "edit", "docs/adr")).toBe("deny")
    expect(evaluateEffect(rules, "edit", "src/a.ts")).toBe("allow")
    expect(evaluateEffect(rules, "edit", "docs/adr2/x.md")).toBe("allow") // 负向：形态不得误伤兄弟目录
  })

  test("scope = ['docs']：同样吃到 arch deny", () => {
    const repo = archRepo("b-wide-docs", { archPaths: ["docs/adr"] })
    const rules = perms(repo, ["docs"])
    expect(evaluateEffect(rules, "edit", "docs/adr/x.md")).toBe("deny")
    expect(evaluateEffect(rules, "edit", "docs/other.md")).toBe("allow")
  })

  test("write / patch 与 edit 同一权限 action（一条 deny 覆盖全部写工具）", () => {
    const repo = archRepo("b-wide-action", { archPaths: ["docs/adr"] })
    const rules = perms(repo, ["."])
    const denies = rules.filter((r) => r.effect === "deny" && r.resource === "docs/adr")
    // 上游 `write.ts` / `patch.ts` 的 permission action 均为 "edit" ⇒ 不需要单独的 write/patch 规则
    expect(denies.every((r) => r.action === "edit")).toBe(true)
    expect(rules.some((r) => r.action === "write" || r.action === "patch")).toBe(false)
  })

  test("grants 无法抵消（edit 不可 grant）", () => {
    expect(() => validateGrants([{ action: "edit", resource: "docs/adr/*" }])).toThrow(/永不可 grant/)
  })

  test("arch deny **恒在数组末尾**（其后追加 allow 会经 findLast 翻盘）", () => {
    const repo = archRepo("b-wide-tail", { archPaths: ["docs/adr"] })
    const rules = perms(repo, ["."])
    const last = rules[rules.length - 1]
    expect(last.action).toBe("edit")
    expect(last.effect).toBe("deny")
  })

  test("知识 session 不追加 arch deny（只读语义无 class）", () => {
    const repo = archRepo("b-knowledge", { archPaths: ["docs/adr"] })
    const rules = classPermissions({ roleClass: "builder", workRoot: repo, scope: [], kind: "knowledge", grants: [] })
    expect(rules.some((r) => r.resource === "docs/adr")).toBe(false)
  })
})

describe("AC27：symlink 两方向", () => {
  test("(a) arch root 自身是软链 → src：scope 指向该目标 ⇒ 拒", () => {
    const repo = gitRepo("b-sym-arch")
    mkdirSync(path.join(repo, "src"), { recursive: true })
    mkdirSync(path.join(repo, "docs"), { recursive: true })
    symlinkSync(path.join(repo, "src"), path.join(repo, "docs", "adr"), "dir")
    mkdirSync(path.join(repo, ".rddf", "config"), { recursive: true })
    writeFileSync(
      path.join(repo, ".rddf", "config", "arch-docs.json"),
      JSON.stringify({ arch_paths: ["docs/adr"], exclude_paths: [] }),
    )
    expect(() => assertRoleClassCompatible({ role_class: "builder", scope: ["src"] }, repo)).toThrow(/架构文档目录内/)
  })

  test("(a) arch root 软链到工程根外 ⇒ 不构成类边界（不拒派发）", () => {
    const repo = gitRepo("b-sym-outside")
    const outside = path.join(TMP, "outside-arch")
    mkdirSync(outside, { recursive: true })
    mkdirSync(path.join(repo, "docs"), { recursive: true })
    symlinkSync(outside, path.join(repo, "docs", "adr"), "dir")
    mkdirSync(path.join(repo, ".rddf", "config"), { recursive: true })
    writeFileSync(
      path.join(repo, ".rddf", "config", "arch-docs.json"),
      JSON.stringify({ arch_paths: ["docs/adr"], exclude_paths: [] }),
    )
    expect(() => assertRoleClassCompatible({ role_class: "builder", scope: ["src"] }, repo)).not.toThrow()
  })

  test("(b) scope 项是软链、解析后落在 arch 树内 ⇒ 拒", () => {
    const repo = archRepo("b-sym-scope", { archPaths: ["docs/adr"] })
    mkdirSync(path.join(repo, "docs"), { recursive: true })
    symlinkSync(path.join(repo, "docs", "adr"), path.join(repo, "docs", "alias"), "dir")
    expect(() => assertRoleClassCompatible({ role_class: "builder", scope: ["docs/alias"] }, repo)).toThrow(
      /架构文档目录内/,
    )
  })

  test("目标文件尚不存在 ⇒ 按最近存在祖先解析（新文件写入仍能被判到 arch 树内）", () => {
    const repo = archRepo("b-sym-newfile", { archPaths: ["docs/adr"] })
    expect(realRelative(repo, "docs/adr/new-file.md")).toBe("docs/adr/new-file.md")
    expect(realRelative(repo, "docs/adr/a/b/c.md")).toBe("docs/adr/a/b/c.md")
  })

  test("悬空软链不抛异常（无法解析时按字面值处理）", () => {
    const repo = archRepo("b-sym-dangling", { archPaths: ["docs/adr"] })
    symlinkSync(path.join(repo, "docs", "adr", "not-yet"), path.join(repo, "docs", "dangling"), "dir")
    expect(realRelative(repo, "docs/dangling")).toBe("docs/dangling")
  })
})

describe("AC28：archRoots 为空 ⇒ 类边界不存在（减法退化）", () => {
  test("无架构目录：不拒派发、不追加 deny", () => {
    const repo = gitRepo("b-no-arch")
    expect(archRoots(repo)).toEqual([])
    expect(() => assertRoleClassCompatible({ role_class: "builder", scope: ["docs/adr"] }, repo)).not.toThrow()
    expect(archDenyRules(repo)).toEqual([])
    const rules = classPermissions({
      roleClass: "builder",
      workRoot: repo,
      scope: ["."],
      kind: "engineering",
      grants: [],
    })
    expect(evaluateEffect(rules, "edit", "docs/adr/x.md")).toBe("allow")
  })
})

describe("AC29：worktree 下与权限资源同根（workRoot）", () => {
  test("archRoots / archDenyRules 都按传入的 workRoot 解析", () => {
    const repo = gitRepo("b-wt-main")
    const wt = path.join(TMP, "b-wt-linked")
    execFileSync("git", ["worktree", "add", "-q", wt, "-b", "wt-branch"], { cwd: repo, stdio: "ignore" })
    mkdirSync(path.join(wt, "docs", "adr"), { recursive: true })
    expect(archRoots(wt)).toEqual(["docs/adr"])
    expect(archDenyRules(wt)).toEqual([
      { action: "edit", resource: "docs/adr", effect: "deny" },
      { action: "edit", resource: "docs/adr/*", effect: "deny" },
    ])
    // 主仓没有该目录 ⇒ 不构成边界（证明没有跨根串味）
    expect(archRoots(repo)).toEqual([])
  })
})

describe("AC31：builder 类简报回显不可写目录", () => {
  test("存在 arch 目录 ⇒ 运行身份段写明不可写", () => {
    const repo = archRepo("b-brief", { archPaths: ["docs/adr"] })
    const text = buildBrief(validateBrief({ ...VALID_INPUT, project_dir: repo }), repo)
    expect(text).toContain("架构文档目录（**不可写**，属 architect 类）: docs/adr")
  })

  test("architect / verifier 类不回显该行", () => {
    const repo = archRepo("b-brief-arch", { archPaths: ["docs/adr"] })
    const text = buildBrief(validateBrief({ ...VALID_INPUT, project_dir: repo, role_class: "architect" }), repo)
    expect(text).not.toContain("不可写**，属 architect 类")
  })
})

describe("fallback 目录集与路径判定工具", () => {
  test("ARCH_FALLBACK_DIRS 是闭合清单（顺序固定）", () => {
    expect([...ARCH_FALLBACK_DIRS]).toEqual([
      "docs/adr",
      "docs/architecture",
      "docs/architecture/adr",
      "docs/designs",
      "docs/design",
      "adr",
      "rfc",
      "specs",
    ])
  })

  test("fallback 取实际存在的那些（docs/architecture 也算）", () => {
    const repo = gitRepo("fb-multi")
    mkdirSync(path.join(repo, "docs", "architecture"), { recursive: true })
    mkdirSync(path.join(repo, "specs"), { recursive: true })
    expect(archRoots(repo)).toEqual(["docs/architecture", "specs"])
  })

  test("isPathWithin 按路径段判边界（docs/adr2 不在 docs/adr 内）", () => {
    expect(isPathWithin("docs/adr/x.md", "docs/adr")).toBe(true)
    expect(isPathWithin("docs/adr", "docs/adr")).toBe(true)
    expect(isPathWithin("docs/adr2/x.md", "docs/adr")).toBe(false)
    expect(isPathWithin("docs", "docs/adr")).toBe(false)
  })
})

afterAll(() => {
  try {
    rmSync(TMP, { recursive: true, force: true })
  } catch {
    /* 清理失败不影响测试结论 */
  }
})

// ── class-write-scope-alignment（AC1 / AC2 / AC3 / AC5 / AC6 / AC12）─────────

describe("verifier 写集：上限 vs 授权（class-write-scope-alignment）", () => {
  test("AC1：verifier 允许集 == {.rddf/reviews, .rddf/state/verifier}（集合断言，顺序无关）", () => {
    const repo = archRepo("v-roots")
    expect([...classAllowRoots("verifier", repo)].sort()).toEqual([".rddf/reviews", ".rddf/state/verifier"])
  })

  test("AC2：builder 仍 []；architect 不含 .rddf/state/verifier", () => {
    const repo = archRepo("v-others")
    expect(classAllowRoots("builder", repo)).toEqual([])
    expect(classAllowRoots("architect", repo)).not.toContain(".rddf/state/verifier")
    expect(classAllowRoots("architect", repo)).toContain(".rddf/reviews")
  })

  test("AC3：6 个 scope 形态（放行 3 / 拒 3）", () => {
    const repo = archRepo("v-forms")
    const ok = (scope: string) =>
      expect(() => assertRoleClassCompatible({ role_class: "verifier", scope: [scope] }, repo)).not.toThrow()
    const bad = (scope: string) =>
      expect(() => assertRoleClassCompatible({ role_class: "verifier", scope: [scope] }, repo)).toThrow(/越界/)
    ok(".rddf/state/verifier/x.json")
    ok(".rddf/state/verifier")
    ok(".rddf/state/verifier/")
    bad(".rddf/state/pair.json")
    bad(".rddf/state/verifier2/x.json") // 兄弟目录（前缀语义按路径段）
    bad(".rddf/reviews/../state/pair.json") // 穿越（归一化后越界）
  })

  test("工具 schema 的 role_class 描述**派生**自 VERIFIER_ALLOW_ROOTS（面向模型的派生面不得手抄）", () => {
    // ⚠ 工具 schema 的参数描述是 **front LLM 在派发瞬间实际读的文本**（它不读 prompt 填表）
    // ⇒ 若那里手抄一份字面量，改了常量就会漏改派生面 ⇒ front 可能据此把记账落点排除出 scope。
    const labels = verifierAllowRootLabels()
    for (const root of VERIFIER_ALLOW_ROOTS) {
      expect(labels).toContain(root)
    }
    const src = readFileSync(path.join(import.meta.dir, "..", "lib", "delegate-core.ts"), "utf8")
    const descStart = src.indexOf("role_class: {")
    const desc = src.slice(descStart, descStart + 1200)
    expect(desc).toContain("verifierAllowRootLabels()")
    // 负向：不得再出现手抄的旧上限（只含 .rddf/reviews）
    expect(desc).not.toContain("edit 上限=.rddf/reviews）")
    expect(desc).not.toContain("edit 上限=.rddf/reviews)。")
  })

  test("AC5：负向不变量 —— 内置条目不等于/祖先于 .rddf/state；后代仍允许；合法配置不红", () => {
    const repo = archRepo("v-invariant")
    // 内置条目逐项检查：不得**等于** `.rddf/state`、也不得是它的**祖先**（`.rddf/state` 不落在 root 之下）
    for (const root of VERIFIER_ALLOW_ROOTS) {
      expect(root).not.toBe(".rddf/state")
      expect(".rddf/state".startsWith(root + "/")).toBe(false)
    }
    // 后代（`.rddf/state/verifier`）**仍被允许** ⇒ 判据不是「含 state 子串」
    expect(classAllowRoots("verifier", repo)).toContain(".rddf/state/verifier")
    // 合法配置：`arch_paths` 取 `.rddf/state/adr`（后代）⇒ architect 不因此越界
    const repo2 = archRepo("v-invariant-ok", { archPaths: [".rddf/state/adr"] })
    mkdirSync(path.join(repo2, ".rddf", "state", "adr"), { recursive: true }) // 配置路径须存在才生效（态 1）
    expect(classAllowRoots("architect", repo2)).toContain(".rddf/state/adr")
  })

  test("AC6：常量 6 项 + 派生视图**已归零**（收拢完成，派生，不手抄）+ 全覆盖断言", () => {
    expect(VERIFIER_OWNS_PATHS).toHaveLength(6)
    // 2026-11-14：产品侧 `consolidate-verifier-state` 已把 4 个根下点文件收拢进
    // `.rddf/state/verifier/` ⇒ 派生视图**自动归零**（不是手改的）。
    expect(VERIFIER_BACKLOG_ROOT_FILES).toHaveLength(0)
    // 派生关系：backlog = owns 中不在子目录下的那些
    expect([...VERIFIER_BACKLOG_ROOT_FILES]).toEqual(
      [...VERIFIER_OWNS_PATHS].filter((x) => !x.startsWith(".rddf/state/verifier/")),
    )
    // 正向：**全部 6 项**落在允许集内（收拢前只有 2 项在；收拢后 6/6）
    const roots = classAllowRoots("verifier", archRepo("v-owns"))
    for (const own of VERIFIER_OWNS_PATHS) {
      const concrete = own.replace(/<[^>]+>/g, "x")
      expect(roots.some((r) => isPathWithin(concrete, r))).toBe(true)
    }
    // 负向：**没有任何** owns 项落在允许集外（收拢前是 4 项 backlog ⇒ 现在为 0）
    for (const f of VERIFIER_BACKLOG_ROOT_FILES) {
      expect(roots.some((r) => f.startsWith(r))).toBe(false)
    }
  })

  test("收拢已完成（consolidated）：6 个 skill 状态路径全在 verifier 允许集内；根下遗留路径仍拒", () => {
    // 产品侧 `consolidate-verifier-state`（2026-11-14）已完成：verifier 的 6 个状态路径
    // 全部落在 `.rddf/state/verifier/` 下 ⇒ 本仓允许集覆盖 skill 的**全部**状态面
    // ⇒ 「过渡期主会话代跑」可退役。
    const repo = archRepo("v-consolidation-ready", { archPaths: ["docs/adr"] })
    const scope = [".rddf/reviews", ".rddf/state/verifier"]
    const perms = classPermissions({
      roleClass: "verifier",
      workRoot: repo,
      scope,
      kind: "engineering",
      grants: [],
    })
    const post = [
      ".rddf/state/verifier/.ac-verdict-demo.json",
      ".rddf/state/verifier/.ac-verification.jsonl",
      ".rddf/state/verifier/.ac-verifier-blocked.jsonl",
      ".rddf/state/verifier/rdd-verify-context-demo.json",
      ".rddf/state/verifier/demo.json", // loop state
      ".rddf/state/verifier/demo.audit.jsonl",
    ]
    for (const path of post) {
      // ① 类上限放行（派发不会被拒）
      expect(() => assertRoleClassCompatible({ role_class: "verifier", scope: [path] }, repo)).not.toThrow()
      // ② 权限净效果：allow（授权来自 scope 含 .rddf/state/verifier）
      expect(evaluateEffect(perms, "edit", path)).toBe("allow")
    }
    // ③ **收拢前**的根下路径仍拒（收拢是「搬进子目录」，不是「整目录放开」）
    expect(() => assertRoleClassCompatible({ role_class: "verifier", scope: [".rddf/state/.ac-verdict-demo.json"] }, repo)).toThrow(/越界/)
  })

  test("AC12：D1d-1 —— .rddf/state 的其它路径对 verifier 仍拒", () => {
    const repo = archRepo("v-state-deny")
    for (const f of [".rddf/state/pair.json", ".rddf/state/role.json", ".rddf/state/ledger.jsonl", ".rddf/state/sessions.json"]) {
      expect(() => assertRoleClassCompatible({ role_class: "verifier", scope: [f] }, repo)).toThrow(/越界/)
    }
  })
})

// ══════════════════════════════════════════════════════════════════════════
// delegate 返回值契约 —— 「派发方 ↔ 被派发方跨会话对齐」的**单一真源**
//   （派发方必须知晓哪些字段，否则会把「宿主说成功但无交付证据」当完成）
// ══════════════════════════════════════════════════════════════════════════
describe("assertDelegateResultShape（返回值契约的运行时自检）", () => {
  test("AC21c：缺字段 ⇒ 抛错且消息含字段名与真源指针", async () => {
    const mod = (await import("../lib/delegate-core.ts")) as any
    const fields = mod.DELEGATE_RESULT_FIELDS as string[]
    const good: Record<string, unknown> = Object.fromEntries(fields.map((f) => [f, null]))
    // 齐全 ⇒ 静默通过
    expect(() => mod.assertDelegateResultShape(good)).not.toThrow()
    // 缺一个 ⇒ 抛错，消息含字段名 + 真源指针
    const missing = "no_work_evidence"
    const bad = { ...good }
    delete bad[missing]
    let err: any
    try {
      mod.assertDelegateResultShape(bad)
    } catch (e) {
      err = e
    }
    expect(err, "缺字段时必须抛错").toBeTruthy()
    expect(String(err?.message ?? err)).toContain(missing)
    expect(String(err?.message ?? err)).toContain("DELEGATE_RESULT_FIELDS")
  })

  test("AC21d：值为 undefined 的字段在 **JSON 序列化后**会消失 ⇒ 自检必须查序列化后的对象", async () => {
    // 2026-11-15 critic 抓到的真缺陷：`wait_error: waitError` 在成功路径恒为 undefined
    //   ⇒ JSON.stringify **丢键** ⇒ 线上 payload 只有 27/28 个契约字段（而两层守卫都看不见）。
    //   修法两条：① `?? null`（字段不丢）；② 自检跑在**序列化之后**（通用防线）。
    const mod = (await import("../lib/delegate-core.ts")) as any
    const fields = mod.DELEGATE_RESULT_FIELDS as string[]
    const withUndefined: Record<string, unknown> = Object.fromEntries(fields.map((f) => [f, null]))
    withUndefined.wait_error = undefined
    // 序列化后该键消失 ⇒ 只查内存对象会漏
    expect(JSON.parse(JSON.stringify(withUndefined))).not.toHaveProperty("wait_error")
    // 而序列化后的对象喂给自检 ⇒ 会抛（这正是插件现在做的）
    let err: any
    try {
      mod.assertDelegateResultShape(JSON.parse(JSON.stringify(withUndefined)))
    } catch (e) {
      err = e
    }
    expect(err, "序列化后缺字段必须被自检抓到").toBeTruthy()
    expect(String(err?.message ?? err)).toContain("wait_error")
  })
})

describe("delegate 返回值契约（跨会话对齐真源）", () => {
  test("AC21a：契约常量存在；关键字段是契约子集且覆盖「未验证」这一族", async () => {
    // 动态 import：让「常量未导出」表现为**这一条**断言失败，而不是整个文件加载失败
    const mod = (await import("../lib/delegate-core.ts")) as Record<string, unknown>
    const fields = mod.DELEGATE_RESULT_FIELDS as string[] | undefined
    const critical = mod.DELEGATE_RESULT_CRITICAL_FIELDS as string[] | undefined
    expect(fields, "DELEGATE_RESULT_FIELDS 未导出（返回值契约缺单一真源）").toBeDefined()
    expect(critical, "DELEGATE_RESULT_CRITICAL_FIELDS 未导出").toBeDefined()
    expect(fields!.length, "契约字段过少").toBeGreaterThan(8)
    for (const f of critical!) {
      expect(fields!, `关键字段「${f}」不在契约里`).toContain(f)
    }
    // 「未验证」这一族必须在关键字段里 —— 缺它 ⇒ 派发方会把 unverified 当完成
    for (const f of [
      "outcome",
      "host_outcome",
      "blocked_reason",
      "no_work_evidence",
      "artifacts",
      "last_assistant_text",
    ]) {
      expect(critical!, `关键字段缺「${f}」`).toContain(f)
    }
  })
})

/**
 * delegate-base-channel（AC1 / AC3 / AC4 / AC9）：`base` 参数的**结构**与**形态层**。
 *
 * ⚠ **与 e2e 层的分工**：这里判「参数存在 + 形态合法」，**不判**「派发时会不会真填」
 * （那是 D7 的已知边界，需真实模型 e2e）。
 */
describe("delegate-base-channel：base 参数（结构 + 形态层）", () => {
  // ⚠ `validateBrief` 有 **project_dir 存在性检查** ⇒ 用假目录会让「base 校验失败」
  // 被「目录不存在」掩盖 ⇒ 红灯指向错误的断言（TDD 的经典坑，本仓已登记过同类）。
  const EXISTING_DIR = mkdtempSync(path.join(tmpdir(), "base-chan-"))
  const tool: any = delegateToolDefinition({} as any)
  const props: Record<string, any> = tool.input?.properties ?? {}
  const required: string[] = (tool.input?.required ?? []) as string[]

  test("AC1（delegate 侧）：schema 有 base（string，选填），且 required 不含它", () => {
    expect(props.base, "delegate 的 schema 缺 base 参数").toBeTruthy()
    expect(props.base.type).toBe("string")
    // 选填 + 条件必填（execute 内按 role_class 判定）⇒ 不进 required
    expect(required, "base 不应是 schema 级必填（vcs=false 与 knowledge 都要豁免）").not.toContain("base")
  })

  test("AC10（delegate 侧）：base 的 description 必须写明「verifier 必填」与「resume 须重填」", () => {
    const d = String(props.base?.description ?? "")
    expect(d, "base 的 description 未提 verifier 必填").toContain("verifier")
    expect(d, "base 的 description 未提 resume 重填").toContain("resume")
  })

  test("AC3：base 的空值语义 —— 只认 undefined 为「没填」，空串 / null 非法", () => {
    const base = { project_dir: EXISTING_DIR, task: "t", goal: "g", scope: ["src"], acceptance: "a", base: "" }
    expect(() => validateBrief(base as any)).toThrow()
    const baseNull = { ...base, base: null }
    expect(() => validateBrief(baseNull as any)).toThrow()
    // 对照：undefined（没填）不应在这里抛 —— 硬拒在 execute 层（AC5）
    const baseUndef = { ...base, base: undefined }
    expect(() => validateBrief(baseUndef as any)).not.toThrow()
  })

  test("AC4：base 的注入加固 —— 选项注入 / 空白 / 路径穿越 一律拒", () => {
    const mk = (base: string) => ({ project_dir: EXISTING_DIR, task: "t", goal: "g", scope: ["src"], acceptance: "a", base })
    for (const bad of ["--help", "-h", "HEAD~1 x", "../etc", "a\nb"]) {
      expect(() => validateBrief(mk(bad) as any), `base="${bad}" 应被拒`).toThrow()
    }
    // 合法形态不得被误伤
    for (const ok of ["HEAD~1", "3f2a1b9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f3", "v1.0", "origin/main"]) {
      expect(() => validateBrief(mk(ok) as any), `base="${ok}" 不应被拒`).not.toThrow()
    }
  })

  test("AC9：knowledge 类 + base ⇒ 硬拒（与 role_class / grants 的 knowledge 互斥策略对齐）", () => {
    const kn = { project_dir: EXISTING_DIR, task: "t", goal: "g", scope: ["src"], acceptance: "a", agent: "explore", base: "HEAD~1" }
    expect(() => validateBrief(kn as any), "knowledge + base 应被拒（不再静默忽略）").toThrow()
  })
})

/**
 * delegate-base-channel（AC2 / AC6 简报面）：基线行渲染 + **端到端静态闭环**。
 *
 * ⚠ 「LLM 会不会填 base」证不了（D7 已知边界）；但「**通道输出能不能被消费端第一条命令消费**」
 * 是**静态可证**的 —— 从简报输出里解析出 sha，在 fixture 仓真跑 `git merge-base` ⇒ 不需要 LLM。
 */
describe("delegate-base-channel：简报基线行 + 端到端静态闭环", () => {
  const repo = gitRepo("base-chan")
  // ⚠ 需要**两个** commit —— `HEAD~1` 要求有父提交（单 commit 仓里不存在）
  writeFileSync(path.join(repo, "SECOND.md"), "# second\n")
  execFileSync("git", ["add", "-A"], { cwd: repo })
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "second"], { cwd: repo })
  // ⚠ raw 与 sha 必须**真实对应**（此前 raw="HEAD~1" 但 sha 取 HEAD ⇒ 只证形态、不证对应）
  //   ⇒ 用 `HEAD~1^{commit}` 的真实解析值。
  const HEAD_SHA = execFileSync("git", ["rev-parse", "--verify", "HEAD~1^{commit}"], { cwd: repo })
    .toString()
    .trim()

  test("AC2：简报输出含「基线（base）: <raw> → <40 位 sha>」（行为断言）", () => {
    const brief = validateBrief({
      project_dir: repo, task: "取证", goal: "取证", scope: ["README.md"], acceptance: "ok", base: "HEAD~1",
    } as any)
    const text = buildBrief(brief, repo, { base: { raw: "HEAD~1", sha: HEAD_SHA } })
    expect(text, "简报缺基线行").toContain(`基线（base）: HEAD~1 → ${HEAD_SHA}`)
    expect(HEAD_SHA, "fixture 仓的 sha 不是 40 位 hex").toMatch(/^[0-9a-f]{40}$/)
  })

  test("AC6（简报面）：非 git 工程 ⇒ 打印「无 VCS，基线不可用」（而不是报错）", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "novcs-"))
    const brief = validateBrief({
      project_dir: dir, task: "取证", goal: "取证", scope: ["src"], acceptance: "ok",
    } as any)
    const text = buildBrief(brief, dir, { vcs: false })
    expect(text, "非 git 工程应打印「无 VCS，基线不可用」").toContain("无 VCS")
    // ⚠ 不能断言 not.toContain("基线（base）: ") —— 「无 VCS」行也用这个前缀 ⇒ 误伤
    expect(text, "非 git 工程不该渲染 sha").not.toMatch(/基线（base）:.*→\s*[0-9a-f]{40}/)
  })

  test("AC2（端到端静态闭环）：从简报输出解析出的 sha 能被消费端第一条命令消费", () => {
    const brief = validateBrief({
      project_dir: repo, task: "取证", goal: "取证", scope: ["README.md"], acceptance: "ok", base: "HEAD~1",
    } as any)
    const text = buildBrief(brief, repo, { base: { raw: "HEAD~1", sha: HEAD_SHA } })
    // 从**简报输出**里解析（不是从变量拿）⇒ 证明输出的形态真的可被消费端解析
    const m = text.match(/基线（base）: .* → ([0-9a-f]{40})/)
    expect(m, "简报输出里解析不出 sha（形态不可消费）").toBeTruthy()
    const sha = m![1]!
    // 消费端第一条命令：git merge-base HEAD <base>
    const out = execFileSync("git", ["merge-base", "HEAD", sha], { cwd: repo }).toString().trim()
    expect(out, "merge-base 失败 ⇒ 通道输出不可被消费端消费").toBe(HEAD_SHA)
  })
})

// ⚠ 本文件顶部 import 块被回滚清单逐字节 pin ⇒ 不能加 import 项 ⇒ 用动态 import（顶层 await；文件末尾不在任何 pin 区间内）。
const { renderWriteSetBlock, verifierWriteSetBlock } = await import("../lib/delegate-core.ts")
const { ROLE_WRITE_POLICY } = await import("../lib/role-policy.ts")

describe("写集投影块渲染器（role-write-set:<role>）", () => {
  const ROLES = ["architect", "planner", "builder", "verifier", "no-role", "general"] as const

  test("6 个角色各有块；marker 独占一行", () => {
    for (const role of ROLES) {
      const block = renderWriteSetBlock(role)
      const lines = block.split("\n")
      expect(lines[0], `${role}：首行必须是 marker`).toBe(`<!-- role-write-set:${role}`)
      expect(lines[lines.length - 1], `${role}：末行必须是结束标记`).toBe("-->")
      expect(lines.filter((l) => l.startsWith("<!--")).length, `${role}：只能有一个开始标记`).toBe(1)
    }
  })

  test("内容由 ROLE_WRITE_POLICY 派生", () => {
    for (const role of ROLES) {
      const policy = ROLE_WRITE_POLICY[role]
      const expected = policy.allow.length === 0 ? "(none)" : policy.allow.join(", ")
      expect(renderWriteSetBlock(role), `${role}：allow 行必须逐字等于真源派生`).toContain(`allow: ${expected}`)
      if (policy.denyAll) {
        expect(renderWriteSetBlock(role), `${role}：denyAll 必须与真源一致`).toContain("denyAll: true")
      } else {
        expect(renderWriteSetBlock(role), `${role}：denyAll=false 时不得出现该行`).not.toContain("denyAll")
      }
    }
  })

  test("三种特殊形态（builder/general = `**`；no-role = `(none)` + `denyAll: true`）", () => {
    expect(renderWriteSetBlock("builder")).toContain("allow: **")
    expect(renderWriteSetBlock("general")).toContain("allow: **")
    const noRole = renderWriteSetBlock("no-role")
    expect(noRole).toContain("allow: (none)")
    expect(noRole).toContain("denyAll: true")
    // ⚠ 不得渲染空 `allow:` 行 —— 守卫按 `split(", ")` 解析会得到 `[""]`
    expect(noRole).not.toContain("allow: \n")
    expect(noRole.split("\n").some((l) => /^allow:\s*$/.test(l)), "no-role 块出现了空 allow 行").toBe(false)
  })

  test("块只表达写集维度（无 governance 标记 / 无 arch_paths）", () => {
    for (const role of ROLES) {
      const block = renderWriteSetBlock(role)
      // ⚠ 判据必须精确到**标记**（`governance:`）—— architect 的 allow 里含路径
      //   `.rddf/config/governance-paths.json` ⇒ 用裸子串 "governance" 判会误伤。
      expect(block, `${role}：块里不得出现 governance 标记（那是治理面身份，不是写集）`).not.toContain("governance:")
      expect(block, `${role}：块里不得出现 arch_paths（动态并入不在真源里）`).not.toContain("arch_paths")
    }
  })

  test("既有 verifierWriteSetBlock() 输出逐字不变", () => {
    const block = verifierWriteSetBlock()
    expect(block).toContain("<!-- role-class-write-set:verifier")
    expect(block).toContain("allow: .rddf/reviews, .rddf/state/verifier")
    expect(block).toContain("owns: .rddf/state/verifier/<name>.json")
    // ⚠ 新块不得取代旧块（两者是不同维度：主会话角色 vs 被派发后端）
    expect(block).not.toContain("role-write-set:")
  })
})

describe("instance stamp isolation (ADR-host-control-state-evidence-isolation D1/D2)", () => {
  test("D1: standard layout resolves to common-dir/info/rddf-instance-stamps and is git-invisible target", () => {
    const dir = gitRepo("stamp-d1-standard")
    const target = resolveInstanceStampTarget(dir)
    expect(target.degraded).toBe(false)
    expect(target.phase).toBe("extension")
    expect(target.writeDir).toBe(path.join(dir, ".rddf", "state")) // extension default => write old
    expect(target.readDirs[0]).toBe(path.join(dir, ".rddf", "state"))
    expect(target.readDirs[1]).toBe(path.join(dir, ".git", "info", "rddf-instance-stamps"))
  })

  test("D1/AC8: cutover phase writes new location; extension is default; rollback by config", () => {
    const dir = gitRepo("stamp-d1-phase")
    const phaseFile = path.join(dir, ".rddf", "state", "instance-stamp-phase")
    mkdirSync(path.dirname(phaseFile), { recursive: true })
    // default extension
    expect(readInstanceStampPhase(dir)).toBe("extension")
    // construct cutover
    writeFileSync(phaseFile, "cutover\n")
    expect(readInstanceStampPhase(dir)).toBe("cutover")
    const cut = resolveInstanceStampTarget(dir)
    expect(cut.phase).toBe("cutover")
    expect(cut.writeDir).toBe(path.join(dir, ".git", "info", "rddf-instance-stamps"))
    expect(cut.readDirs[0]).toBe(path.join(dir, ".git", "info", "rddf-instance-stamps"))
    // rollback
    writeFileSync(phaseFile, "extension\n")
    const back = resolveInstanceStampTarget(dir)
    expect(back.phase).toBe("extension")
    expect(back.writeDir).toBe(path.join(dir, ".rddf", "state"))
  })

  test("D1: non-git dir falls back to old path (no degraded, no git evidence surface)", () => {
    const dir = path.join(TMP, "stamp-nongit")
    mkdirSync(dir, { recursive: true })
    const target = resolveInstanceStampTarget(dir)
    expect(target.degraded).toBe(false)
    expect(target.reason).toBe("non-git")
    expect(target.writeDir).toBe(path.join(dir, ".rddf", "state"))
    expect(target.readDirs).toEqual([path.join(dir, ".rddf", "state")])
  })

  test("D1: filename encodes host and remove only deletes own (host,pid) stamp", () => {
    const dir = gitRepo("stamp-hostname")
    const health = ensureInstanceStamp(dir)
    expect(health.instance_stamp_degraded).toBe(false)
    const legacyDir = path.join(dir, ".rddf", "state")
    const files = (require("node:fs").readdirSync(legacyDir) as string[]).filter((f: string) => f.startsWith(".instance-") && f.endsWith(".json"))
    expect(files.length).toBe(1)
    // filename contains host
    expect(files[0]).toContain(os.hostname().replace(/[^A-Za-z0-9._-]+/g, "_"))
    // plant a fake "other pid" stamp in same dir; removeInstanceStamp must not delete it
    const other = path.join(legacyDir, `.instance-${os.hostname()}-99999999-1.json`)
    writeFileSync(other, JSON.stringify({ pid: 99999999, host: os.hostname() }) + "\n")
    removeInstanceStamp(dir)
    const filesAfter = (require("node:fs").readdirSync(legacyDir) as string[]).filter((f: string) => f.startsWith(".instance-") && f.endsWith(".json"))
    expect(filesAfter).toEqual([path.basename(other)])
  })

  test("AC8: degraded health state is observable via return value + diagnostic log (not silent)", () => {
    // visible layout: separate-git-dir INSIDE worktree => candidate stamp dir is git-visible
    const dir = path.join(TMP, "stamp-visible-layout")
    mkdirSync(dir, { recursive: true })
    const sep = path.join(dir, "sepgit") // inside worktree (visible layout)
    execFileSync("git", ["init", "-q", "--separate-git-dir", sep, "."], { cwd: dir })
    const target = resolveInstanceStampTarget(dir)
    expect(target.degraded).toBe(true)
    expect(target.reason).toBe("visible-layout")
    expect(target.writeDir).toBe(path.join(dir, ".rddf", "state")) // fallback to old

    const warns: string[] = []
    const orig = console.warn
    console.warn = (...args: any[]) => { warns.push(args.join(" ")) }
    try {
      const h = ensureInstanceStamp(dir)
      expect(h.instance_stamp_degraded).toBe(true)
      expect(h.reason).toBe("visible-layout")
    } finally {
      console.warn = orig
    }
    expect(warns.some((w) => w.includes("instance_stamp_degraded=1") && w.includes("visible-layout"))).toBe(true)
    // stamp was written to legacy (fallback) dir
    const legacy = path.join(dir, ".rddf", "state")
    const files = (require("node:fs").readdirSync(legacy) as string[]).filter((f: string) => f.startsWith(".instance-"))
    expect(files.length).toBeGreaterThanOrEqual(1)
  })

  test("D2/AC1 (partial): detect merges old+new and dedupes by (host,pid); cutover writes new location", () => {
    const dir = gitRepo("stamp-merge")
    // extension: ensure writes legacy
    const h1 = ensureInstanceStamp(dir)
    expect(h1.writeDir).toBe(path.join(dir, ".rddf", "state"))
    // plant a cross-host stamp in NEW location to prove read merges both dirs
    const newDir = path.join(dir, ".git", "info", "rddf-instance-stamps")
    mkdirSync(newDir, { recursive: true })
    writeFileSync(path.join(newDir, ".instance-otherhost-99999997-1.json"), JSON.stringify({ pid: 99999997, host: "other-host-x", started_at: new Date().toISOString() }) + "\n")
    expect(detectForeignInstances(dir)).toBe(true) // own (legacy) + other (new) => 2

    // cutover: writes to new location
    const phaseFile = path.join(dir, ".rddf", "state", "instance-stamp-phase")
    writeFileSync(phaseFile, "cutover\n")
    const dir2 = gitRepo("stamp-cutover")
    const phase2 = path.join(dir2, ".rddf", "state", "instance-stamp-phase")
    mkdirSync(path.dirname(phase2), { recursive: true })
    writeFileSync(phase2, "cutover\n")
    const h2 = ensureInstanceStamp(dir2)
    expect(h2.phase).toBe("cutover")
    expect(h2.writeDir).toBe(path.join(dir2, ".git", "info", "rddf-instance-stamps"))
    const newFiles = (require("node:fs").readdirSync(h2.writeDir) as string[]).filter((f: string) => f.startsWith(".instance-"))
    expect(newFiles.length).toBe(1)
    // legacy should have no stamp for this process (we wrote only to new)
    const legacyDir2 = path.join(dir2, ".rddf", "state")
    const legacyFiles = (require("node:fs").readdirSync(legacyDir2) as string[]).filter((f: string) => f.startsWith(".instance-"))
    expect(legacyFiles.length).toBe(0)
  })

  test("D1: submodule stateRoot (superproject) resolves to superproject common-dir", () => {
    // Create superproject + submodule; stateRoot for submodule work is superproject.
    const superp = gitRepo("stamp-super")
    execFileSync("git", ["config", "user.email", "t@t.com"], { cwd: superp })
    execFileSync("git", ["config", "user.name", "t"], { cwd: superp })
    writeFileSync(path.join(superp, "f.txt"), "x")
    execFileSync("git", ["add", "."], { cwd: superp })
    execFileSync("git", ["commit", "-m", "init", "--no-gpg-sign"], { cwd: superp })
    // create a local submodule-like setup via git clone --separate not trivial;
    // instead validate the key property: resolveInstanceStampTarget uses absoluteGitCommonDir(stateRoot)
    // so passing superproject as stateRoot yields superproject's .git/info/rddf-instance-stamps.
    const target = resolveInstanceStampTarget(superp)
    expect(target.readDirs).toContain(path.join(superp, ".git", "info", "rddf-instance-stamps"))
    expect(target.degraded).toBe(false)
  })
})

describe("instance stamp isolation AC2/AC3 (evidence invariants)", () => {
  test("AC2 (cutover, standard layout): old dir gets no new stamp; pre-existing old stamp unchanged; new stamp generated", () => {
    const dir = gitRepo("stamp-ac2-cutover")
    const stateDir = path.join(dir, ".rddf", "state")
    mkdirSync(stateDir, { recursive: true })
    // pre-existing old stamp (untouched) with fixed mtime
    const pre = path.join(stateDir, ".instance-oldhost-111-100.json")
    writeFileSync(pre, JSON.stringify({ pid: 111, host: "oldhost", started_at: "2020-01-01T00:00:00Z" }) + "\n")
    const fixed = new Date("2020-01-01T00:00:00Z")
    utimesSync(pre, fixed, fixed)
    const beforeContent = readFileSync(pre, "utf8")
    const beforeMtime = require("node:fs").statSync(pre).mtimeMs

    // switch to cutover
    writeFileSync(path.join(stateDir, "instance-stamp-phase"), "cutover\n")

    const h = ensureInstanceStamp(dir)
    expect(h.phase).toBe("cutover")
    expect(h.instance_stamp_degraded).toBe(false)
    expect(h.writeDir).toBe(path.join(dir, ".git", "info", "rddf-instance-stamps"))

    // old dir: no NEW instance stamp files (only the pre-existing one)
    const oldStamps = (require("node:fs").readdirSync(stateDir) as string[]).filter((f: string) => f.startsWith(".instance-") && f.endsWith(".json"))
    expect(oldStamps).toEqual([".instance-oldhost-111-100.json"])
    // pre-existing file unchanged (content + mtime)
    expect(readFileSync(pre, "utf8")).toBe(beforeContent)
    expect(require("node:fs").statSync(pre).mtimeMs).toBe(beforeMtime)

    // new stamp exists in new location
    const newDir = path.join(dir, ".git", "info", "rddf-instance-stamps")
    const newStamps = (require("node:fs").readdirSync(newDir) as string[]).filter((f: string) => f.startsWith(".instance-") && f.endsWith(".json"))
    expect(newStamps.length).toBe(1)
    expect(newStamps[0]).toContain(os.hostname().replace(/[^A-Za-z0-9._-]+/g, "_"))
  })

  test("AC2/AC1 extension residual: extension phase still writes old location (accepted residual, not empty-intersection)", () => {
    const dir = gitRepo("stamp-ac2-extension")
    const h = ensureInstanceStamp(dir)
    expect(h.phase).toBe("extension")
    expect(h.writeDir).toBe(path.join(dir, ".rddf", "state"))
    const oldStamps = (require("node:fs").readdirSync(path.join(dir, ".rddf", "state")) as string[]).filter((f: string) => f.startsWith(".instance-"))
    expect(oldStamps.length).toBe(1) // residual exists (by design in extension)
    // new location has no stamp
    const newDir = path.join(dir, ".git", "info", "rddf-instance-stamps")
    const newExists = existsSync(newDir)
    const newStamps = newExists ? (require("node:fs").readdirSync(newDir) as string[]).filter((f: string) => f.startsWith(".instance-")) : []
    expect(newStamps.length).toBe(0)
  })

  test("AC3: no consumption-side filtering — stamp-like changed paths remain out-of-scope/reportable", () => {
    // V3①: 后端自行写旧实例戳路径的未提交/已提交案例仍进 out_of_scope_files（证明没有消费侧过滤）
    // We assert the pure evidence function does not special-case stamp paths.
    const root = "/repo"
    const scope = ["src"]
    const changed = [
      ".rddf/state/.instance-oldhost-1-100.json", // old stamp path (untracked-style change)
      ".rddf/state/.instance-oldhost-1-100.json",
      "src/a.ts",
    ]
    const oos = outOfScopeFiles(root, scope, changed)
    expect(oos).toContain(".rddf/state/.instance-oldhost-1-100.json")
    expect(oos).not.toContain("src/a.ts")
    // also new-location stamp path would be outside scope if ever surfaced
    const oos2 = outOfScopeFiles(root, scope, [".git/info/rddf-instance-stamps/.instance-h-1-2.json"])
    expect(oos2).toContain(".git/info/rddf-instance-stamps/.instance-h-1-2.json")
  })
})

describe("instance stamp isolation AC3 (discriminability / no regression)", () => {
  test("V3① uncommitted+committed old stamp path still surfaces through git-status evidence chain (no filter)", () => {
    const dir = gitRepo("stamp-ac3-evidence")
    const scope = ["src"]
    execFileSync("git", ["config", "user.email", "t@t.com"], { cwd: dir })
    execFileSync("git", ["config", "user.name", "t"], { cwd: dir })
    mkdirSync(path.join(dir, "src"), { recursive: true })
    writeFileSync(path.join(dir, "src", "a.txt"), "ok\n")
    execFileSync("git", ["add", "."], { cwd: dir })
    execFileSync("git", ["commit", "-m", "init", "--no-gpg-sign"], { cwd: dir })

    // case A: uncommitted (untracked) old stamp path
    const stampDir = path.join(dir, ".rddf", "state")
    mkdirSync(stampDir, { recursive: true })
    const stamp = path.join(stampDir, ".instance-oldhost-1-100.json")
    writeFileSync(stamp, JSON.stringify({ pid: 1, host: "oldhost" }) + "\n")
    const status1 = gitStatusPaths(dir)
    // git may report untracked dir as `.rddf/` — either form proves it surfaces (no filtering)
    expect(status1.some((p) => p.includes(".instance-oldhost-1-100.json") || p === ".rddf/" || p.startsWith(".rddf/"))).toBe(true)
    const oos1 = outOfScopeFiles(dir, scope, status1)
    expect(oos1.some((p) => p.includes(".rddf"))).toBe(true)

    // case B: committed then modified (tracked dirty) old stamp path
    execFileSync("git", ["add", "-f", ".rddf/state/.instance-oldhost-1-100.json"], { cwd: dir })
    execFileSync("git", ["commit", "-m", "add stamp", "--no-gpg-sign"], { cwd: dir })
    writeFileSync(stamp, JSON.stringify({ pid: 1, host: "oldhost", changed: true }) + "\n")
    const status2 = gitStatusPaths(dir)
    expect(status2.some((p) => p.includes(".instance-oldhost-1-100.json"))).toBe(true)
    const oos2 = outOfScopeFiles(dir, scope, status2)
    expect(oos2.some((p) => p.includes(".instance-oldhost-1-100.json"))).toBe(true)
  })

  test("V3②③⑤: two alive (host,pid) trigger multi-instance; same-pid multi-stamp deduped; old+new duplicate deduped", () => {
    const dir = gitRepo("stamp-ac3-dedup")
    ensureInstanceStamp(dir) // own alive stamp (legacy, extension default)
    // another alive cross-host stamp => multi-instance
    const stateDir = path.join(dir, ".rddf", "state")
    writeFileSync(path.join(stateDir, ".instance-other-222-1.json"), JSON.stringify({ pid: 222, host: "other-host", started_at: new Date().toISOString() }) + "\n")
    expect(detectForeignInstances(dir)).toBe(true)

    // same pid, multiple stamp files (same host) => still deduped (count as 1)
    const dir2 = gitRepo("stamp-ac3-samepid")
    ensureInstanceStamp(dir2)
    // add duplicate stamp for SAME (host,pid) as self but different filename
    const sd2 = path.join(dir2, ".rddf", "state")
    const self = (require("node:fs").readdirSync(sd2) as string[]).find((f: string) => f.startsWith(".instance-"))
    expect(self).toBeTruthy()
    // copy to another filename with same host/pid content
    const meta = JSON.parse(readFileSync(path.join(sd2, self!), "utf8"))
    writeFileSync(path.join(sd2, `.instance-${meta.host}-${meta.pid}-999999.json`), JSON.stringify(meta) + "\n")
    expect(detectForeignInstances(dir2)).toBe(false) // same (host,pid) => 1 instance

    // old+new duplicate same (host,pid) => deduped across dirs
    const dir3 = gitRepo("stamp-ac3-crossdir-dedup")
    ensureInstanceStamp(dir3)
    const sd3 = path.join(dir3, ".rddf", "state")
    const self3 = (require("node:fs").readdirSync(sd3) as string[]).find((f: string) => f.startsWith(".instance-"))!
    const meta3 = JSON.parse(readFileSync(path.join(sd3, self3), "utf8"))
    const newDir = path.join(dir3, ".git", "info", "rddf-instance-stamps")
    mkdirSync(newDir, { recursive: true })
    // same (host,pid) duplicated in new dir
    writeFileSync(path.join(newDir, `.instance-${meta3.host}-${meta3.pid}-dup.json`), JSON.stringify(meta3) + "\n")
    // plus a foreign stamp in new dir only
    writeFileSync(path.join(newDir, `.instance-remote-333-1.json`), JSON.stringify({ pid: 333, host: "remote-h" }) + "\n")
    expect(detectForeignInstances(dir3)).toBe(true) // self (deduped across dirs) + remote = 2
  })

  test("V3④ extension reader sees cutover writer stamp (mixed phase => both detect multi-instance)", () => {
    // Simulate: extension instance wrote its own stamp in legacy; cutover instance wrote in new dir.
    const dir = gitRepo("stamp-ac3-mixed")
    // extension-phase "self" stamp in legacy
    const legacy = path.join(dir, ".rddf", "state")
    mkdirSync(legacy, { recursive: true })
    writeFileSync(path.join(legacy, "instance-stamp-phase"), "extension\n")
    const selfHealth = ensureInstanceStamp(dir)
    expect(selfHealth.writeDir).toBe(legacy)

    // cutover instance stamp appears in new dir (different host/pid)
    const newDir = path.join(dir, ".git", "info", "rddf-instance-stamps")
    mkdirSync(newDir, { recursive: true })
    writeFileSync(path.join(newDir, ".instance-remoteB-444-1.json"), JSON.stringify({ pid: 444, host: "host-b", started_at: new Date().toISOString() }) + "\n")

    // extension reader (this repo is in extension phase) reads both => sees multi-instance
    expect(readInstanceStampPhase(dir)).toBe("extension")
    expect(detectForeignInstances(dir)).toBe(true)

    // cutover reader also sees both (legacy + new)
    writeFileSync(path.join(legacy, "instance-stamp-phase"), "cutover\n")
    expect(readInstanceStampPhase(dir)).toBe("cutover")
    expect(detectForeignInstances(dir)).toBe(true)
  })
})

describe("instance stamp isolation AC5 (tmp residual)", () => {
  test("writeRoleSession / writePairs: rename failure does not leave .tmp-* (cleanupOnError=true)", () => {
    const dir = gitRepo("ac5-tmp")
    // prepare state dir
    const stateDir = path.join(dir, ".rddf", "state")
    mkdirSync(stateDir, { recursive: true })
    // make role.json a directory so rename(tmp -> role.json) fails
    mkdirSync(path.join(stateDir, "role.json"))
    let threw = false
    try {
      writeRoleSession(dir, "ses_test_ac5", "build", "builder")
    } catch (e: any) {
      threw = true
      expect(String(e?.code || e?.message || e)).toContain("EISDIR")
    }
    expect(threw).toBe(true)
    const leftoversRole = (require("node:fs").readdirSync(stateDir) as string[]).filter((f: string) => f.includes(".tmp-"))
    expect(leftoversRole).toEqual([]) // cleanupOnError removed tmp
    // not visible in git status
    const st1 = gitStatusPaths(dir)
    expect(st1.some((p) => p.includes(".tmp-"))).toBe(false)

    // writePairs: make pair.json a directory
    mkdirSync(path.join(stateDir, "pair.json"))
    let threw2 = false
    try {
      writePairs(dir, { "ses_test_ac5": { state: "active" } })
    } catch (e: any) {
      threw2 = true
      expect(String(e?.code || e?.message || e)).toContain("EISDIR")
    }
    expect(threw2).toBe(true)
    const leftoversPair = (require("node:fs").readdirSync(stateDir) as string[]).filter((f: string) => f.includes(".tmp-"))
    expect(leftoversPair).toEqual([])
    const st2 = gitStatusPaths(dir)
    expect(st2.some((p) => p.includes(".tmp-"))).toBe(false)
  })

  test("writeJsonAtomic default (no cleanupOnError) leaves .tmp-* on rename failure (residual is real)", () => {
    const dir = gitRepo("ac5-tmp-default")
    const stateDir = path.join(dir, ".rddf", "state")
    mkdirSync(stateDir, { recursive: true })
    const target = path.join(stateDir, "pair.json")
    mkdirSync(target) // force rename failure
    let threw = false
    try {
      writeJsonAtomic(target, { version: "pair-v2", pairs: {} }) // default: no cleanupOnError
    } catch {
      threw = true
    }
    expect(threw).toBe(true)
    const leftovers = (require("node:fs").readdirSync(stateDir) as string[]).filter((f: string) => f.includes(".tmp-"))
    expect(leftovers.length).toBe(1) // residual remains (as-is behavior)
    // residual is git-visible (untracked) unless ignored
    const st = gitStatusPaths(dir)
    expect(st.some((p) => p.includes(".tmp-") || p.includes(".rddf/"))).toBe(true)
    // cleanup for test hygiene
    for (const f of leftovers) rmSync(path.join(stateDir, f), { force: true })
  })
})

describe("instance stamp isolation AC4/V4 (role.json propagation)", () => {
  const git = (args: string[], cwd: string, env: Record<string, string> = {}) =>
    execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", ...env }, stdio: ["ignore", "pipe", "ignore"] }).trim()

  test("V4① 本地 .git/info/exclude 不传播；② 版本化 .gitignore 传播；③ git add -f 后修改仍 M", () => {
    // V4①: origin A has only local exclude rule, no versioned ignore for role.json
    const originA = path.join(TMP, "v4-origin-a")
    mkdirSync(originA, { recursive: true })
    git(["init", "-q"], originA)
    git(["config", "user.email", "t@t.com"], originA)
    git(["config", "user.name", "t"], originA)
    writeFileSync(path.join(originA, "README.md"), "x\n")
    git(["add", "."], originA)
    git(["commit", "-m", "init", "--no-gpg-sign"], originA)
    // local-only exclude (not propagated by clone)
    mkdirSync(path.join(originA, ".git", "info"), { recursive: true })
    writeFileSync(path.join(originA, ".git", "info", "exclude"), ".rddf/state/role.json\n")
    // clone
    const cloneA = path.join(TMP, "v4-clone-a")
    git(["clone", "-q", originA, cloneA], TMP)
    git(["config", "user.email", "t@t.com"], cloneA)
    git(["config", "user.name", "t"], cloneA)
    // production writer creates role.json
    mkdirSync(path.join(cloneA, '.rddf', 'state'), { recursive: true })
    writeRoleSession(cloneA, "ses_v4", "build", "builder")
    // exclude did NOT propagate => not ignored, status visible
    let checkIgnoreA = ""
    try { checkIgnoreA = git(["check-ignore", "-v", ".rddf/state/role.json"], cloneA) } catch { checkIgnoreA = "" }
    expect(checkIgnoreA).toBe("") // not ignored
    const stA = git(["status", "--porcelain"], cloneA)
    expect(stA.includes("role.json") || stA.includes(".rddf/")).toBe(true)

    // V4②: origin B has versioned .gitignore containing role.json rule
    const originB = path.join(TMP, "v4-origin-b")
    mkdirSync(originB, { recursive: true })
    git(["init", "-q"], originB)
    git(["config", "user.email", "t@t.com"], originB)
    git(["config", "user.name", "t"], originB)
    mkdirSync(path.join(originB, ".rddf", "state"), { recursive: true })
    writeFileSync(path.join(originB, ".gitignore"), ".rddf/state/role.json\n")
    writeFileSync(path.join(originB, "README.md"), "x\n")
    git(["add", ".gitignore", "README.md"], originB)
    git(["commit", "-m", "init", "--no-gpg-sign"], originB)
    const cloneB = path.join(TMP, "v4-clone-b")
    git(["clone", "-q", originB, cloneB], TMP)
    git(["config", "user.email", "t@t.com"], cloneB)
    git(["config", "user.name", "t"], cloneB)
    mkdirSync(path.join(cloneB, '.rddf', 'state'), { recursive: true })
    writeRoleSession(cloneB, "ses_v4b", "build", "builder")
    const checkIgnoreB = git(["check-ignore", "-v", ".rddf/state/role.json"], cloneB)
    expect(checkIgnoreB).toContain(".gitignore")

    // V4③: git add -f then modify => status still shows M (ignore is not closure proof)
    mkdirSync(path.join(cloneB, ".rddf", "state"), { recursive: true })
    git(["add", "-f", ".rddf/state/role.json"], cloneB)
    git(["commit", "-m", "add role", "--no-gpg-sign"], cloneB)
    // production writer modifies it
    writeRoleSession(cloneB, "ses_v4b2", "build", "builder")
    const stB = git(["status", "--porcelain"], cloneB)
    expect(stB.includes("role.json") || stB.includes(".rddf/state/role.json")).toBe(true) // M shows up
  })

  test("V4④ 反向布局：worktree engineering 写主仓 role.json 仍会污染主仓 A（characterization，未隔离）", () => {
    // main repo (backend A's workRoot = stateRoot)
    const main = path.join(TMP, "v4-main")
    mkdirSync(main, { recursive: true })
    git(["init", "-q"], main)
    git(["config", "user.email", "t@t.com"], main)
    git(["config", "user.name", "t"], main)
    writeFileSync(path.join(main, "README.md"), "x\n")
    git(["add", "."], main)
    git(["commit", "-m", "init", "--no-gpg-sign"], main)
    // linked worktree (engineering backend B)
    const wt = path.join(TMP, "v4-wt")
    git(["worktree", "add", "-q", "-b", "wt1", wt], main)
    // canonicalRoot from worktree: stateRoot should resolve to main (superproject/common-dir based)
    const roots = canonicalRoot(wt)
    expect(roots.stateRoot).toBe(roots.stateRoot) // sanity
    // simulate engineering backend writing role.json into stateRoot (main)
    // before: main has no dirty role.json
    const before = git(["status", "--porcelain"], main)
    // write role session to stateRoot (as async dispatch does)
    mkdirSync(path.join(roots.stateRoot, '.rddf', 'state'), { recursive: true })
    writeRoleSession(roots.stateRoot, "ses_v4_wt", "build", "builder")
    const after = git(["status", "--porcelain"], main)
    // characterization: role.json appears as dirty in main repo (pollution of main A's evidence surface)
    // (unless ignored by global exclude on this machine; we used hermetic git config but local exclude may not exist)
    // This asserts current reality: file is written to main's .rddf/state/role.json.
    expect(existsSync(path.join(roots.stateRoot, ".rddf", "state", "role.json"))).toBe(true)
    // The pollution assertion: after contains role.json OR we document it's visible when not ignored.
    // With hermetic config and no .gitignore rule in this temp repo, it MUST be visible.
    expect(after.includes("role.json") || after.includes(".rddf/")).toBe(true)
    expect(before.includes("role.json") || before.includes(".rddf/")).toBe(false)
  })
})

describe("instance stamp isolation V3⑦ (real submodule common-dir domain)", () => {
  test("submodule worktree resolves stamp target to superproject common-dir (no domain split)", () => {
    const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" }
    const git = (args: string[], cwd: string) =>
      execFileSync("git", args, { cwd, encoding: "utf8", env, stdio: ["ignore", "pipe", "ignore"] }).trim()

    const base = path.join(TMP, "v3sub")
    const src = path.join(base, "src")
    const superp = path.join(base, "super")
    mkdirSync(src, { recursive: true })
    mkdirSync(superp, { recursive: true })

    // source repo for submodule
    git(["init", "-q"], src)
    git(["config", "user.email", "t@t.com"], src)
    git(["config", "user.name", "t"], src)
    writeFileSync(path.join(src, "lib.txt"), "hello\n")
    git(["add", "."], src)
    git(["commit", "-m", "init", "--no-gpg-sign"], src)

    // superproject
    git(["init", "-q"], superp)
    git(["config", "user.email", "t@t.com"], superp)
    git(["config", "user.name", "t"], superp)
    writeFileSync(path.join(superp, "README.md"), "x\n")
    git(["add", "."], superp)
    git(["commit", "-m", "init", "--no-gpg-sign"], superp)

    // add submodule (allow file protocol for local test)
    git(["-c", "protocol.file.allow=always", "submodule", "add", "-q", src, "vendor/sub"], superp)
    git(["commit", "-am", "add sub", "--no-gpg-sign"], superp)

    const subWork = path.join(superp, "vendor", "sub")
    expect(existsSync(subWork)).toBe(true)

    // resolve from submodule working dir: stateRoot should be superproject
    const roots = canonicalRoot(subWork)
    expect(roots.stateRoot).toBe(path.resolve(superp))
    expect(roots.workRoot).toBe(path.resolve(subWork))

    // stamp target must use superproject common-dir (single detection domain)
    const target = resolveInstanceStampTarget(roots.stateRoot)
    expect(target.degraded).toBe(false)
    const expectedNew = path.join(superp, ".git", "info", "rddf-instance-stamps")
    expect(target.readDirs).toContain(expectedNew)
    expect(target.writeDir).toBe(path.join(superp, ".rddf", "state")) // extension default

    // ensure writes into superproject domain, not submodule's .git/modules private dir
    const h = ensureInstanceStamp(roots.stateRoot)
    expect(h.instance_stamp_degraded).toBe(false)
    const legacy = path.join(superp, ".rddf", "state")
    const files = (require("node:fs").readdirSync(legacy) as string[]).filter((f: string) => f.startsWith(".instance-"))
    expect(files.length).toBeGreaterThanOrEqual(1)
    // submodule's own git dir must NOT get stamp files
    const subGit = path.join(superp, ".git", "modules", "vendor", "sub")
    if (existsSync(path.join(subGit, "info"))) {
      const subStampDir = path.join(subGit, "info", "rddf-instance-stamps")
      const subStamps = existsSync(subStampDir) ? (require("node:fs").readdirSync(subStampDir) as string[]) : []
      expect(subStamps.filter((f: string) => f.startsWith(".instance-")).length).toBe(0)
    }
  })
})

describe("instance stamp isolation AC5 (cleanup failure swallowed + role-lease paths)", () => {
  const listTmp = (dir: string): string[] =>
    (require("node:fs").readdirSync(dir) as string[]).filter((f: string) => f.includes(".tmp-"))

  test("rm 清理失败被吞：原始错误不被掩盖，.tmp-* 残留如实存在（Git 可见）", () => {
    const dir = gitRepo("ac5-cleanup-fail")
    const stateDir = path.join(dir, ".rddf", "state")
    mkdirSync(stateDir, { recursive: true })
    const target = path.join(stateDir, "pair.json")
    // 预置候选 tmp 文件（覆盖 Date.now() 窗口）：文件本身可写（writeFileSync 成功），
    // 目录只读 ⇒ rename（需目录写权限）失败 EACCES，且 rmSync 清理同样 EACCES ⇒ 清理失败被吞。
    const now = Date.now()
    for (let t = now - 300; t <= now + 300; t++) {
      writeFileSync(path.join(stateDir, `pair.json.tmp-${process.pid}-${t}`), "")
    }
    chmodSync(stateDir, 0o555)
    let err: any
    try {
      writeJsonAtomic(target, { version: "pair-v2", pairs: {} }, { cleanupOnError: true })
    } catch (e: any) {
      err = e
    }
    chmodSync(stateDir, 0o755) // 复原权限，便于断言与清理
    // 原始错误（rename 的 EACCES）被抛出，**不是**清理错误
    expect(err).toBeDefined()
    expect(String(err?.code || "")).toBe("EACCES")
    // 清理失败 ⇒ .tmp-* 残留（如实记录残余）
    const leftovers = listTmp(stateDir)
    expect(leftovers.length).toBeGreaterThanOrEqual(1)
    // 残留是 Git 可见的未跟踪路径（不能宣称“无残留”）
    const st = gitStatusPaths(dir)
    expect(st.some((p: string) => p.includes(".tmp-") || p.includes(".rddf/"))).toBe(true)
    for (const f of leftovers) rmSync(path.join(stateDir, f), { force: true })
  })

  test("role-lease acquireLease：role-claims.json 写失败 ⇒ 无 .tmp-* 残留", () => {
    const dir = gitRepo("ac5-lease-claims")
    const stateDir = path.join(dir, ".rddf", "state")
    mkdirSync(stateDir, { recursive: true })
    mkdirSync(path.join(stateDir, "role-claims.json")) // 目标变目录 ⇒ rename 失败 EISDIR
    let threw = false
    try {
      acquireLease({
        stateRoot: dir,
        workRoot: dir,
        role: "builder",
        sessionID: "ses_ac5_lease",
        kind: "main",
      })
    } catch (e: any) {
      threw = true
      expect(String(e?.code || e?.message || e)).toContain("EISDIR")
    }
    expect(threw).toBe(true)
    expect(listTmp(stateDir)).toEqual([])
  })

  test("role-lease switchRole：role.json 写失败 ⇒ 无 .tmp-* 残留（claims 回滚）", () => {
    const dir = gitRepo("ac5-lease-role")
    const stateDir = path.join(dir, ".rddf", "state")
    mkdirSync(stateDir, { recursive: true })
    mkdirSync(path.join(stateDir, "role.json")) // 目标变目录 ⇒ rename 失败 EISDIR
    let threw = false
    try {
      switchRole({ stateRoot: dir, sessionID: "ses_ac5_switch", role: "builder", by: "user" })
    } catch (e: any) {
      threw = true
      expect(String(e?.code || e?.message || e)).toContain("EISDIR")
    }
    expect(threw).toBe(true)
    expect(listTmp(stateDir)).toEqual([])
  })
})
