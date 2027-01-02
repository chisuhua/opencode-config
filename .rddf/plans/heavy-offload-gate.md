# heavy-offload-gate Implementation Plan

> **For agentic workers:** Implement this plan task-by-task, following the TDD 5-step structure below. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 落成「重任务外派门」P1（`lib/heavy-offload.ts` 真源 + `scripts/eci-run.sh` 监督器 + `AGENTS.md`/`prompts/build.md` 投影与文案 + 测试 + L2 登记），P2（`plugins/heavy-gate.ts`）只在 P1 实测达标并经用户签批后做。

**Architecture:** 单一真源纯函数 `lib/heavy-offload.ts`（复用 `lib/commit-gate.ts` 分词件与 `lib/build-budget.ts::judgeRequest(jobs=1)` 判「重并行」，`readGenerator` 由插件注入）；`scripts/eci-run.sh` 以隔离 `SANDBOX_STATE_DIR` 包住 `~/my-docker-env/aliyun_sandbox.sh run` 做生命周期监督；prompt 侧投影块由渲染器派生、config-guards 逐字比对；P2 插件只 `execute.before` 判/抛（不改写）。

**Tech Stack:** TypeScript（bun test）、bash、aliyun CLI（外部 sandbox 脚本，不改）

---

## File Structure

### Production Code

| File | Responsibility |
|---|---|
| `lib/build-budget.ts` | 增导出 `isNonCompilingTarget(target: string): boolean`（只读纯谓词，零行为变更） |
| `lib/heavy-offload.ts` | 新：`parseHeavyRequests` / `evaluateHeavyCommand` / `renderHeavyOffloadProjectionBlock` / `shellQuote`（纯函数，不 import fs） |
| `scripts/eci-run.sh` | 新（100755）：生命周期监督器（隔离状态、显式缓存、超时 trap、退出码 124/125/126） |
| `AGENTS.md` | 新节「重任务走 ECI 沙箱」+ 机读投影块 `<!-- heavy-offload:projection … -->` |
| `prompts/build.md` | 「构建并发纪律」段改写 + §verifier 契约两处（第五类 bullet 只加 `heavy-gate:`；124/125/126 单列 `blocked` 不做基线对照） |
| `docs/CHANGELOG.md` | 一条版本记录（事实性） |
| `.rddf/rollback/registry.json` | 新条目 `heavy-offload-gate`（`state=declared`，`watch[]` 仅 P1 路径）——**与 ADR 同一原子 commit** |
| `.rddf/rollback/heavy-offload-gate.json` | P1 清单（delete/edits/verify.commits）→ `proving` → drill → `active` |
| `.rddf/rollback/pending/build-concurrency-budget.md` | 债注记同批更新（prompts/build.md 段被改写） |
| `plugins/heavy-gate.ts` | **P2 才创建**（P1 批禁止创建，即使空文件） |
| `tests/heavy-gate-plugin.test.ts` | P2 测试（接线 / 双顺序 / 不改写 / fail-open / 活体） |

### Tests

| File | Responsibility |
|---|---|
| `tests/heavy-offload.test.ts` | 新：V1/V2 语料 + round-trip + `readGenerator` 内存注入 + eci-run.sh CLI 契约测试 + prompt/AGENTS 文案断言 |
| `tests/config-guards.test.ts` | 投影派生守卫 + `EXPECTED.lib` 增 `"heavy-offload.ts"` + `git ls-files -s scripts/eci-run.sh` 100755（仿 V14） |

---

### Task 1: `isNonCompilingTarget` 只读谓词导出

**Files:**
- Modify: `lib/build-budget.ts`
- Test: `tests/heavy-offload.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// tests/heavy-offload.test.ts
import { describe, expect, test } from "bun:test"
import { isNonCompilingTarget } from "../lib/build-budget.ts"

describe("isNonCompilingTarget", () => {
  test("help / graphviz ⇒ true；其它 ⇒ false", () => {
    expect(isNonCompilingTarget("help")).toBe(true)
    expect(isNonCompilingTarget("graphviz")).toBe(true)
    expect(isNonCompilingTarget("all")).toBe(false)
    expect(isNonCompilingTarget("")).toBe(false)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/heavy-offload.test.ts`
Expected: FAIL — `isNonCompilingTarget` is not exported.

- [ ] **Step 3: Write minimal implementation**

在 `lib/build-budget.ts` 的 `NON_COMPILING_TARGETS` 定义下方加（**不导出 Set**）：

```ts
export function isNonCompilingTarget(target: string): boolean {
  return NON_COMPILING_TARGETS.has(target)
}
```

（可把 `judgeRequest` 内 `NON_COMPILING_TARGETS.has(req.target)` 改为调用该谓词——零行为变更，可选。）

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/heavy-offload.test.ts && bun test tests/build-budget.test.ts`
Expected: PASS，且 build-budget 既有用例全绿（零行为回归）。

- [ ] **Step 5: Defer commit**

不逐任务 commit；archive 阶段统一提交（或按仓约定由 commit-gate 放行后提交）。

---

### Task 2: `parseHeavyRequests`（解析管线 + 语料）

**Files:**
- Create: `lib/heavy-offload.ts`
- Test: `tests/heavy-offload.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { parseHeavyRequests } from "../lib/heavy-offload.ts"

describe("parseHeavyRequests", () => {
  test("基本入口识别", () => {
    expect(parseHeavyRequests("ninja").map((r) => r.tool)).toEqual(["ninja"])
    expect(parseHeavyRequests("echo make")).toEqual([])
    expect(parseHeavyRequests("git log --grep ninja")).toEqual([])
  })
  test("多段取原段号 / 包装前缀", () => {
    expect(parseHeavyRequests("cd x && make -j8")[0].segment).toBe(2)
    expect(parseHeavyRequests("nice -n 10 ninja").map((r) => r.tool)).toEqual(["ninja"])
    expect(parseHeavyRequests("command make -j8").map((r) => r.tool)).toEqual(["make"])
    expect(parseHeavyRequests("exec ninja").map((r) => r.tool)).toEqual(["ninja"])
  })
  test("cargo 子命令归位（--manifest-path / +toolchain）", () => {
    expect(parseHeavyRequests("cargo --manifest-path p build")[0].tool).toBe("cargo")
    expect(parseHeavyRequests("cargo +nightly test")[0].tool).toBe("cargo")
  })
  test("自有 query 集合", () => {
    expect(parseHeavyRequests("make -n")).toEqual([])
    expect(parseHeavyRequests("ninja -n")).toEqual([])
    expect(parseHeavyRequests("ninja --version")).toEqual([])
    expect(parseHeavyRequests("ctest --show-only=json-v1")).toEqual([])
    expect(parseHeavyRequests("cargo test -- --list")).toEqual([])
    expect(parseHeavyRequests("make --version")).toEqual([])
  })
  test("make -p 不当 query（仍解析出 explicit=8）", () => {
    const r = parseHeavyRequests("make -p -j8")
    expect(r.length).toBe(1)
    expect(r[0].explicit).toBe(8)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/heavy-offload.test.ts`
Expected: FAIL — module `lib/heavy-offload.ts` 不存在。

- [ ] **Step 3: Write minimal implementation**

`lib/heavy-offload.ts`（只 import 已导出件，不 import fs）：

```ts
import { tokenizeCommand, stripHeredocs, splitCommandSegments, type Token } from "./commit-gate.ts"
import { parseBuildRequests, type BuildRequest } from "./build-budget.ts"
import path from "node:path"

export type HeavyRequest = BuildRequest

const HEAVY_QUERY_FLAGS: Record<string, string[]> = {
  ninja: ["-n", "--version", "-V", "-t", "--help", "-h"],
  make: ["-n", "--dry-run", "--just-print", "--question", "--version", "--help", "-h"],
  gmake: ["-n", "--dry-run", "--just-print", "--question", "--version", "--help", "-h"],
  ctest: ["-N", "--show-only", "--version", "--help", "-h"],
  cargo: ["--version", "-V", "--help", "-h"],
  cmake: ["--version", "-E", "--help", "-h"],
}
```

实现 `parseHeavyRequests(command)`：
1. `stripHeredocs(command)` → `tokenizeCommand` → `splitCommandSegments` 拿 `segments[]`（记录**非空段**原序号 1-based）。
2. 每段：若段首（剥掉 `command`/`exec`/变量赋值/`nice`… 等前缀后）的 `path.basename(word)` 不在 `{cmake,make,gmake,ninja,cargo,ctest}` ⇒ 跳过。
3. 自有 query 判定（含 `--x=y` 形态的前缀匹配；`cargo test -- --list` 检测 `--list`）；命中 ⇒ 跳过该段。
4. 纯 token 规范化（白名单变换，禁止新增启发式分支）：
   - 剥 `command` / `exec` 包装（若存在）；
   - cargo：把 `+<toolchain>` 和 `--manifest-path <p>`（含 `=` 形态）从合成串里移到子命令之后（或删除等值），**所有 `-j`/`--jobs`/`--parallel` token 原样保留**；
   - 删除 token 值恰为 `-p`/`--print-data-base` 的项（避免旧 query 过滤）；
   - 其余 token 用 `shellQuote`（Task 3 同时实现，本任务可先简单单引号）拼成**单段合成串**；
5. `parseBuildRequests(synthetic)` → 把每个 request 的 `segment` 改回**原非空段序号**，`raw` 保留原段原文（`seg.map(t=>t.value).join(" ")` 或原 token 序列，供文案/测试用）。
6. 注意：`--target=help` 等号形态不靠 `parseBuildRequests` 的 `target` 字段（它只认 `--target <t>`）——在 request 上**额外查原段 token**（见 Task 3）。

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/heavy-offload.test.ts`
Expected: 本任务测试全绿（`make -p -j8` 得 `explicit=8`）。

- [ ] **Step 5: Defer commit**

---

### Task 3: `evaluateHeavyCommand`（策略 A 判定表 + 诊断 + shellQuote round-trip）

**Files:**
- Modify: `lib/heavy-offload.ts`
- Test: `tests/heavy-offload.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { evaluateHeavyCommand, shellQuote } from "../lib/heavy-offload.ts"

const ctx = (cwd = "/home/ubuntu/proj", gen: string | null = null) => ({
  cwd,
  readGenerator: (_p: string) => gen,
})
const ninjaGen = (g = "CMAKE_GENERATOR:INTERNAL=Ninja") => ctx("/home/ubuntu/proj", g)

describe("V1 拒判语料（block startsWith heavy-gate:）", () => {
  const blocks: Array<[string, string?]> = [
    ["ninja"], ["make -j8"], ["gmake -j8"], ["cargo build"], ["cargo test"], ["ctest -j8"],
    ["nice -n 10 ninja"], ["make -p -j8"], ["cargo --manifest-path p build"],
    ["cargo +nightly test"], ["command make -j8"], ["exec ninja"],
    ["HEAVY_LOCAL=1 true && ninja"], ["echo HEAVY_LOCAL=1 && ninja"],
    ["make -j8 HEAVY_LOCAL=1"], ["HEAVY_LOCAL=0 make -j8"], ["HEAVY_LOCAL='1' make -j8"],
    ["make -C /home/ubuntu/b -j8", "/tmp/x"], // 目标在 NAS（cwd 在 /tmp）
    ["cmake --build build"], // ninjaGen 注入
  ]
  for (const [cmd, cwd] of blocks) {
    test(cmd, () => {
      const c = cwd === "/tmp/x" ? ctx("/tmp/x") : cmd.startsWith("cmake") ? ninjaGen() : ctx()
      const r = evaluateHeavyCommand(cmd, c)
      expect(r.block).not.toBeNull()
      expect(r.block!.startsWith("heavy-gate:")).toBe(true)
    })
  }
})

describe("V2 放行语料（block === null）", () => {
  const allows: Array<[string, ReturnType<typeof ctx>]> = [
    ["make", ctx()], ["ctest", ctx()], ["make -j1", ctx()], ["ctest -j1", ctx()],
    ["cmake --build d", ctx("/home/ubuntu/proj", null)], // 无 cache ⇒ 放行
    ["cmake --build d", ctx("/home/ubuntu/proj", "CMAKE_GENERATOR:INTERNAL=Unix Makefiles")],
    ["cmake --build d --target help", ninjaGen()],
    ["cmake --build d --target=help", ninjaGen()],
    ["make --version", ctx()], ["ninja --version", ctx()], ["ninja -n", ctx()],
    ["ninja -t targets", ctx()], ["ctest -N", ctx()], ["ctest --show-only=json-v1", ctx()],
    ["make -n", ctx()], ["cargo test -- --list", ctx()],
    ['echo "make"', ctx()], ["git log --grep ninja", ctx()], ["grep -r ninja .", ctx()],
    ["bun test", ctx()],
    ["eci-run.sh --mount-nas -- make", ctx()],
    ["eci-run.sh --mount-nas --workdir /home/ubuntu/proj -- make -j8", ctx()],
    ["HEAVY_LOCAL=1 make -j8", ctx()], ["HEAVY_LOCAL=1 nice ninja", ctx()],
    ["env HEAVY_LOCAL=1 ninja", ctx()],
    ["ninja", ctx("/tmp/x")],
    ["make -C /tmp/x -j8", ctx("/home/ubuntu")],
  ]
  for (const [cmd, c] of allows) test(cmd, () => expect(evaluateHeavyCommand(cmd, c).block).toBeNull())
})

test("argv round-trip：诊断串里 eci-run 命令的 -- 之后 token == 原 argv", () => {
  const argv = ["make", "a b", "x'y", "$HOME"]
  const cmd = argv.map(shellQuote).join(" ")
  // cmd = `make 'a b' 'x'\''y' '$HOME'` ⇒ 仍命中 make -j? 需要带 -j8 触发；例如：
  const bad = "make -j8 'a b' 'x'\"'\"'y' '$HOME'"
  const r = evaluateHeavyCommand(bad, ctx())
  expect(r.block).not.toBeNull()
  const line = r.block!.split("\n").find((l) => l.includes("照抄："))!
  const toks = tokenizeCommand(line.slice(line.indexOf("照抄：") + 3)).filter((t) => t.value !== "照抄：")
  const dd = toks.findIndex((t) => t.value === "--")
  expect(toks.slice(dd + 1).map((t) => t.value)).toEqual(["make", "-j8", "a b", "x'y", "$HOME"])
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/heavy-offload.test.ts`
Expected: FAIL — `evaluateHeavyCommand` 未导出。

- [ ] **Step 3: Write minimal implementation**

- `shellQuote(s: string): string`：`'` 包裹、内部 `'` → `'\''`。
- `evaluateHeavyCommand(command, ctx: { cwd: string; readGenerator: (cachePath: string) => string | null })`：
  1. `parseHeavyRequests(command)` 得 requests；空 ⇒ `{ block: null, requests: [] }`。
  2. 对每个 request：
     - 若段首为 `eci-run.sh`（或 `aliyun_sandbox.sh`）⇒ 已被 `parseHeavyRequests` 跳过（不属入口）。
     - 若**同段前缀**有 unquoted 字面 `HEAVY_LOCAL=1`（含 `env HEAVY_LOCAL=1`；值非 1 / 带引号 / 子段 ⇒ 不算）⇒ 跳过。
     - `--target=help` / `--target=graphviz`（等号形态）⇒ 跳过（`isNonCompilingTarget`）。
     - `judgeRequest(req, { jobs: 1, cwd: ctx.cwd, readGenerator: ctx.readGenerator })`；`allow` ⇒ 跳过。
     - 目标路径：`targetDir` = cmake→`req.buildDir`；`make/gmake/ninja`→最后一个 `-C <dir>`；`ctest`→`--test-dir`；否则 `null`；解析不出 ⇒ 保守放行。`p = path.resolve(ctx.cwd, targetDir ?? ".")`；NAS 命中 ⇔ 某 root ∈ `["/workspace/project","/home/ubuntu","/workspace/main","/workspace/low"]` 且 `p === root || p.startsWith(root + "/")`。非 NAS ⇒ 放行。
     - 命中 ⇒ 构造 `block`：首行 `heavy-gate: 第 N 段 \`<tool>\` 属高置信重并行构建…`；含 `  · 照抄：$HOME/.config/opencode/scripts/eci-run.sh --mount-nas --workdir <q(cwd)> -- <q(argv)...>`（单段简单命令；含复合 shell 操作符 ⇒ `  · 照抄：… -- bash -lc <shellQuote(完整原串)>` 或提示拆单次 `workdir` 调用）；含「沙箱内 -j$(nproc) 起、重 C++ 模板/链接按内存下调」「确需本地 ⇒ HEAVY_LOCAL=1 + build token / -j1 + nice -n 10」「盲区：bash -lc 内层 / 脚本内 / 人类终端」。
  3. 返回 `{ block: firstBlock ?? null, requests }`。

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/heavy-offload.test.ts`
Expected: PASS.

- [ ] **Step 5: Defer commit**

---

### Task 4: 投影渲染 + `AGENTS.md` 节 + config-guards 守卫

**Files:**
- Modify: `lib/heavy-offload.ts`（`renderHeavyOffloadProjectionBlock`）
- Modify: `AGENTS.md`（新节 + 投影块）
- Modify: `tests/config-guards.test.ts`（投影守卫；`EXPECTED.lib` 增 `"heavy-offload.ts"`）
- Test: `tests/heavy-offload.test.ts`（文案断言）

- [ ] **Step 1: Write the failing test**

```ts
import { renderHeavyOffloadProjectionBlock } from "../lib/heavy-offload.ts"

test("投影块派生", () => {
  const b = renderHeavyOffloadProjectionBlock()
  expect(b).toContain("<!-- heavy-offload:projection")
  expect(b).toContain("scripts/eci-run.sh")
  expect(b).toContain("HEAVY_LOCAL=1")
  expect(b).toContain("/workspace/project")
})
test("AGENTS.md 规则节关键句", () => {
  const md = readFileSync("AGENTS.md", "utf8")
  expect(md).toContain("重任务走 ECI 沙箱")
  expect(md).toContain("不授予只读角色")
  expect(md).toContain("非隔离沙箱")
  expect(md).toContain("留本地")
  expect(md).toContain(b_placeholder) // 占位：与 renderHeavyOffloadProjectionBlock() 逐字
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/heavy-offload.test.ts`
Expected: FAIL — `renderHeavyOffloadProjectionBlock` 未导出 / `AGENTS.md` 缺节。

- [ ] **Step 3: Write minimal implementation**

- `renderHeavyOffloadProjectionBlock()` 返回机读块（`<!-- heavy-offload:projection` 起行、`script: $HOME/.config/opencode/scripts/eci-run.sh`、`token: $HOME/.config/opencode/scripts/eci-run.sh --mount-nas --workdir <cwd> -- <cmd argv...>`、`bypass: HEAVY_LOCAL=1`、`entries: cmake --build, make, gmake, ninja, cargo build|test, ctest`、`nas-prefixes: /workspace/project, /home/ubuntu, /workspace/main, /workspace/low`、`gate-env: RDDF_HEAVY_GATE=off`）。
- `AGENTS.md` 新增节（所有 agent）：「重任务走 ECI 沙箱」+ 判据/调用形态/留本地白名单/「只改变已获准执行任务的运行位置、不授予只读角色构建权限」/「`--mount-nas` RW 4 NAS ⇒ 非隔离沙箱，仅可信项目构建」+ 投影块逐字贴入（由渲染器输出粘贴）。
- `tests/config-guards.test.ts`：仿「构建并发预算」describe 加 `heavy-offload` 守卫：读取 AGENTS.md 里的投影块、与 `renderHeavyOffloadProjectionBlock()` 逐字比对 + 内存突变判别力（改漂 `scripts/eci-run.sh` 路径 ⇒ violations > 0）；`EXPECTED.lib` 数组加 `"heavy-offload.ts"`；加 `git ls-files -s scripts/eci-run.sh` = 100755（Task 5 落地后生效）。

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/heavy-offload.test.ts tests/config-guards.test.ts`
Expected: PASS（`eci-run.sh` 的 100755 断言在 Task 5 完成前可暂时 pending——若必须，先跳过该子断言并在 Task 5 启用）。

- [ ] **Step 5: Defer commit**

---

### Task 5: `scripts/eci-run.sh`（生命周期监督器）

**Files:**
- Create: `scripts/eci-run.sh`（`chmod 100755`）
- Test: `tests/heavy-offload.test.ts`（CLI 契约用 fake sandbox 脚本）

- [ ] **Step 1: Write the failing test**

```ts
test("eci-run.sh: 未知 flag / --reuse / 缺 sandbox ⇒ 125，且不回落本地", () => {
  const r = spawnSync("bash", ["scripts/eci-run.sh", "--reuse", "--", "echo", "hi"], { encoding: "utf8" })
  expect(r.status).toBe(125)
  expect(r.stderr).toContain("heavy-run: infra-error")
})
test("eci-run.sh: 用 fake sandbox 验证 exit code 透传 + 隔离 SANDBOX_STATE_DIR", () => {
  // fixture: 临时目录写 fake sandbox 脚本，echo `nproc`；通过 ALIYUN_SANDBOX_SH 指向它
  // 断言：退出码透传（42）；调用期间 SANDBOX_STATE_DIR 非共享目录；调用后共享 latest.id 未变
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/heavy-offload.test.ts`
Expected: FAIL — 脚本不存在。

- [ ] **Step 3: Write minimal implementation**

`scripts/eci-run.sh`：
- 参数解析：`--mount-nas`、`--workdir <dir>`、`--cpu <N>`、`--mem <G>`、`--` 之后为命令 argv；拒绝 `--reuse`/`--keep`/`start`/未知 flag ⇒ stderr 首行 `heavy-run: infra-error …`，exit 125。
- `RDDF_HEAVY_CPU/MEM` 正整数校验（默认 4/8，非法 ⇒ 125）；`RDDF_HEAVY_TIMEOUT`（默认 3600）。
- `SANDBOX_STATE_DIR=$(mktemp -d)`；读共享 `~/.local/state/aliyun-sandbox/imagecache.id`（只读）得 `snap` → 传 `--image-snapshot-id "$snap"`；`trap cleanup EXIT INT TERM`（调 `ALIYUN_SANDBOX_SH run --out "$SANDBOX_STATE_DIR/latest.id"`；缺失 `snap` 或文件 ⇒ 125 + `heavy-run: infra-error`（含恢复指引 `warm-cache --flash`））。
- 超时：`timeout`（或 bash 后台 + wait loop）⇒ 124 + stderr 首行 `heavy-run: timeout`；异常退出按隔离目录 `latest.id` 调 `ALIYUN_SANDBOX_SH stop <id>`；stop 未确认 ⇒ 126 + stderr 首行 `heavy-run: cleanup-error` + id。
- 业务退出码 0–123 透传；业务输出里若出现下游 `✅ 命令退出码：N`（N≠0）由 wrapper 追加 stderr 说明。
- 缺 sandbox 脚本 / aliyun CLI / 凭据 ⇒ 125，**不回落本地**。
- 头部注释沿用 ADR 契约；`git ls-files -s` 须为 100755（`chmod +x` 后 `git add`）。

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/heavy-offload.test.ts`
Expected: PASS（fake sandbox 用例）。

- [ ] **Step 5: Defer commit**

---

### Task 6: `prompts/build.md` 改写（构建并发纪律段 + verifier 两处）

**Files:**
- Modify: `prompts/build.md`
- Test: `tests/heavy-offload.test.ts`（文案断言）

- [ ] **Step 1: Write the failing test**

```ts
test("prompts/build.md 构建并发纪律段改写", () => {
  const md = readFileSync("prompts/build.md", "utf8")
  expect(md).toContain("eci-run.sh")
  expect(md).toContain("只约束本容器本地构建")
  expect(md).toContain("先撞 `build-gate:`")
  expect(md).toContain("-j$(nproc)".length ? "内存" : "")
})
test("verifier 契约两处", () => {
  const md = readFileSync("prompts/build.md", "utf8")
  expect(md).toContain("heavy-gate:")
  const fifth = md.split("\n").find((l) => l.includes("工具层拒判是第五类"))!
  expect(fifth).toContain("heavy-gate:")
  expect(fifth).toContain("build-gate:")
  expect(md).toContain("heavy-run: timeout")
  expect(md).toContain("不做基线对照")
  expect(md).toContain("环境信号") // 措辞与「只有四类」同步
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/heavy-offload.test.ts`
Expected: FAIL（prompts/build.md 尚未改写）。

- [ ] **Step 3: Write minimal implementation**

- 改写「### 构建并发纪律（`ADR-build-concurrency-budget`）」段（保留投影块原样）：加「build token / 禁止 `-j$(nproc)` 只约束本容器本地构建；`eci-run.sh` 是受 sanction 的外派入口（不是 `bash -c` 绕过）；本意外派却先撞 `build-gate:` ⇒ 不先补 token 本地重跑，直接改用 `eci-run.sh`；沙箱内 `-j$(nproc)` 起、重 C++ 模板/链接按远端内存下调；规模判据（>60s / ≥2核 / >2GiB / 全量测试/训练/打包大目录）」。
- §verifier 产出契约：第五类 Tool.Error bullet 加 `heavy-gate:`（保留 `build-gate:` 原文）；环境/基建不可用分类处新增一条：`eci-run.sh` 保留码 124（`heavy-run: timeout`）/125（`heavy-run: infra-error …`）/126（`heavy-run: cleanup-error`）⇒ 直接 `blocked`、禁止 `ac-fail`、不做本地/远端基线对照；并同步「环境信号只有四类」措辞。

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/heavy-offload.test.ts tests/config-guards.test.ts`
Expected: PASS（注意既有 config-guards 是否锚定该段旧文案——按实况同步）。

- [ ] **Step 5: Defer commit**

---

### Task 7: L2 登记（registry declared + pending 债注记 + CHANGELOG）

**Files:**
- Modify: `.rddf/rollback/registry.json`
- Modify: `.rddf/rollback/pending/build-concurrency-budget.md`
- Modify: `docs/CHANGELOG.md`
- Create: `.rddf/rollback/heavy-offload-gate.json`（P1 清单）

- [ ] **Step 1: Write the failing test / 检查**

Run: `bun test tests/rollback-registry.test.ts`
Expected: FAIL — `[M1] docs/adr/ADR-heavy-offload-gate.md：ADR 未被 registry 覆盖`。

- [ ] **Step 2: Write minimal implementation**

- `.rddf/rollback/registry.json` 末尾加：

```json
{
  "mechanism": "heavy-offload-gate",
  "adr_primary": "docs/adr/ADR-heavy-offload-gate.md",
  "state": "declared",
  "watch": ["lib/heavy-offload.ts", "scripts/eci-run.sh", "tests/heavy-offload.test.ts"],
  "notes": "重任务外派门（ADR-heavy-offload-gate，2027-01-02）。P1 落地同批转 proving（manifest_ref=heavy-offload-gate，proving_debt bootstrap）→ drill → active；P2 落插件时加 watch 并退 proving。"
}
```

- **⚠ 与 ADR 同一原子 commit**（ADR 文件当前未提交；`git add` 时一起）。
- P1 落地后（Task 1–6 完成）再写清单 `.rddf/rollback/heavy-offload-gate.json`（delete: 新增 3 文件；edits: AGENTS.md / prompts/build.md / tests/config-guards.test.ts / registry.json）并转 `proving`（`manifest_ref` + `proving_debt` bootstrap）→ 隔离副本 drill → 回填 `last_drill` → `active`。
- `.rddf/rollback/pending/build-concurrency-budget.md`：更新「edits × 3」的说明（prompts/build.md 段已改写、verifier bullet 已加 `heavy-gate:`），不改清单状态。
- `docs/CHANGELOG.md`：一行事实记录。

- [ ] **Step 3: Run test to verify it passes**

Run: `bun test tests/rollback-registry.test.ts`
Expected: M1 消失（若 V8 等既有红仍在，记录但非本 change 引入）。

- [ ] **Step 4: Defer commit**

---

### Task 8: P1 实测（V6 沙箱矩阵 + AC9 量化门 + 报告）

**Files:**
- Create: `.rddf/reviews/heavy-offload-gate-measure.md`（实测报告）

- [ ] **Step 1: 执行 V6 矩阵**（`RDDF_HEAVY_CPU=2 RDDF_HEAVY_MEM=4` 或 `--cpu 2 --mem 4`）
  ① `--mount-nas --workdir` 下 `pwd` 与哨兵可读、远端写产物本地可见；② `cmake/ninja/make/ctest` 存在；③ 含空格/单引号/`$` 的 argv 原样传递；④ 退出码 42 透传；⑤ 并发两个 eci-run 拿不同 id；⑥ SIGTERM / 超时（124）后无残留（轮询 `DescribeContainerGroups`）；⑦ 缺凭据/缺脚本 ⇒ 125 且本地哨兵未执行；⑧ `imagecache.id` 失效 ⇒ 125 + 恢复指引。
- [ ] **Step 2: 写实测报告** `.rddf/reviews/heavy-offload-gate-measure.md`：本地 budget 构建 vs eci-run 端到端 p50/p95（N≥5）、成功率、孤儿数、外派/本地比例；给 P2 go/no-go 结论（门槛：p50 ≤ 本地 ∧ 成功率 ≥90% ∧ 孤儿=0）。
- [ ] **Step 3: 用户签批**（P2 是否落盘）。
- [ ] **Step 4: 若未达标**：停在 P1（不创建 `plugins/heavy-gate.ts`），记录结论。

---

### Task 9（P2 · 仅在 AC9 达标 + 用户签批后）: `plugins/heavy-gate.ts` + 接线测试

**Files:**
- Create: `plugins/heavy-gate.ts`
- Create: `tests/heavy-gate-plugin.test.ts`

- [ ] **Step 1: Write failing tests**（`tests/heavy-gate-plugin.test.ts`）：`execute.before` 只对 `shell` 生效；命中 ⇒ throw 首行 `heavy-gate:`；`event.input.command` 原文不变；hook 内异常 fail-open；hook 顺序（heavy→build / build→heavy）两例；`RDDF_HEAVY_GATE=off` 跳过；`input.workdir` 透传；doctor 活体 `active`。
- [ ] **Step 2: Run test → FAIL**（插件不存在）
- [ ] **Step 3: Write minimal implementation**（同 `build-gate` 形态：`ctx.tool.hook("execute.before")` → `evaluateHeavyCommand(input.command, { cwd: resolve(input.workdir||process.cwd()), readGenerator: fs 读 CMakeCache 同 build-gate 口径 })` → `throw new Error(block)`；模块异常 fail-open；`RDDF_HEAVY_GATE=off` 跳过）。
- [ ] **Step 4: Run tests → PASS**；`git add plugins/heavy-gate.ts`（`tests/plugins-tracked.test.ts`）。
- [ ] **Step 5: 更新 rollback 清单**（`watch[]` 加 `plugins/heavy-gate.ts` / `tests/heavy-gate-plugin.test.ts`；退 `proving`（bootstrap 仅当期 ⇒ 跨评审周期改挂长期债并登记评审名单）→ drill → `active`）；`tests/plugins-tracked.test.ts` 全绿。
- [ ] **Step 6: 回滚实测**：删插件+测试 ⇒ 相对基线用例集零减少、`bun test tests/` 全绿（V11）。

---

### Task 10（收尾）: 主题文档 / ADR 回填 / 收尾工件

- [ ] **Step 1: 主题文档** `docs/architecture/heavy-offload-gate.md` 状态改「当前态快照」+ 回填代码真源行（实施后）。
- [ ] **Step 2: ADR 元数据** `关联 change`（`backlog:` → 真实 change 指针）+ `AC 映射` 回填 — **architect 写**（builder 不在其写集 ⇒ 记 carryover 交回主会话/architect）。
- [ ] **Step 3: 跑全量** `bun test tests/` + `bash scripts/check-upstream-anchors.sh`；记录结果。
- [ ] **Step 4: `docs/CHANGELOG.md`** 已有条目（Task 7）；如需补一条实测事实。
