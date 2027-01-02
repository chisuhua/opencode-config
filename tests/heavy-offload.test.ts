/**
 * heavy-offload-gate 的**语料表驱动**测试（ADR-heavy-offload-gate V1/V2/…）。
 *
 * 单一真源 = `lib/heavy-offload.ts`（纯函数）。`readGenerator` 用内存注入，不真读盘。
 */
import { afterAll, describe, expect, test } from "bun:test"
import { spawn, spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import { isNonCompilingTarget } from "../lib/build-budget.ts"
import {
  evaluateHeavyCommand,
  parseHeavyRequests,
  renderHeavyOffloadProjectionBlock,
  shellQuote,
  type HeavyContext,
} from "../lib/heavy-offload.ts"
import { tokenizeCommand } from "../lib/commit-gate.ts"

const ctx = (cwd = "/home/ubuntu/proj", gen: string | null = null): HeavyContext => ({
  cwd,
  readGenerator: (_p: string) => gen,
})
const NINJA = "CMAKE_GENERATOR:INTERNAL=Ninja"
const MAKEFILES = "CMAKE_GENERATOR:INTERNAL=Unix Makefiles"

describe("isNonCompilingTarget（只读谓词）", () => {
  test("help / graphviz ⇒ true；其它 ⇒ false", () => {
    expect(isNonCompilingTarget("help")).toBe(true)
    expect(isNonCompilingTarget("graphviz")).toBe(true)
    expect(isNonCompilingTarget("all")).toBe(false)
    expect(isNonCompilingTarget("")).toBe(false)
  })
})

describe("parseHeavyRequests（解析管线）", () => {
  test("基本入口识别", () => {
    expect(parseHeavyRequests("ninja").map((r) => r.tool)).toEqual(["ninja"])
    expect(parseHeavyRequests("echo make")).toEqual([])
    expect(parseHeavyRequests("git log --grep ninja")).toEqual([])
    expect(parseHeavyRequests("")).toEqual([])
  })

  test("多段取原段号 / 包装前缀", () => {
    expect(parseHeavyRequests("cd x && make -j8")[0]!.segment).toBe(2)
    expect(parseHeavyRequests("nice -n 10 ninja").map((r) => r.tool)).toEqual(["ninja"])
    expect(parseHeavyRequests("command make -j8").map((r) => r.tool)).toEqual(["make"])
    expect(parseHeavyRequests("exec ninja").map((r) => r.tool)).toEqual(["ninja"])
  })

  test("cargo 子命令归位（--manifest-path / +toolchain）", () => {
    expect(parseHeavyRequests("cargo --manifest-path p build").map((r) => r.tool)).toEqual(["cargo"])
    expect(parseHeavyRequests("cargo +nightly test").map((r) => r.tool)).toEqual(["cargo"])
  })

  test("自有 query 集合（放行语义 ⇒ 不产出 request）", () => {
    expect(parseHeavyRequests("make -n")).toEqual([])
    expect(parseHeavyRequests("ninja -n")).toEqual([])
    expect(parseHeavyRequests("ninja --version")).toEqual([])
    expect(parseHeavyRequests("ninja -t targets")).toEqual([])
    expect(parseHeavyRequests("ctest -N")).toEqual([])
    expect(parseHeavyRequests("ctest --show-only=json-v1")).toEqual([])
    expect(parseHeavyRequests("cargo test -- --list")).toEqual([])
    expect(parseHeavyRequests("make --version")).toEqual([])
  })

  test("make -p 不当 query（仍解析出 explicit=8）", () => {
    const r = parseHeavyRequests("make -p -j8")
    expect(r.length).toBe(1)
    expect(r[0]!.explicit).toBe(8)
  })
})

describe("V1 拒判语料（block 首行 startsWith heavy-gate:）", () => {
  const blocks: Array<[string, HeavyContext]> = [
    ["ninja", ctx()],
    ["make -j8", ctx()],
    ["gmake -j8", ctx()],
    ["cargo build", ctx()],
    ["cargo test", ctx()],
    ["ctest -j8", ctx()],
    ["nice -n 10 ninja", ctx()],
    ["make -p -j8", ctx()],
    ["cargo --manifest-path p build", ctx()],
    ["cargo +nightly test", ctx()],
    ["command make -j8", ctx()],
    ["exec ninja", ctx()],
    ["HEAVY_LOCAL=1 true && ninja", ctx()],
    ["echo HEAVY_LOCAL=1 && ninja", ctx()],
    ["make -j8 HEAVY_LOCAL=1", ctx()],
    ["HEAVY_LOCAL=0 make -j8", ctx()],
    ["HEAVY_LOCAL='1' make -j8", ctx()],
    ["make -C /home/ubuntu/b -j8", ctx("/tmp/x")],
    ["cmake --build build", ctx("/home/ubuntu/proj", NINJA)],
    // N2：timeout 的取值旗标（-k / -s）之后才是时长与命令词
    ["timeout -k 5 30 ninja", ctx()],
    ["timeout -s KILL 30 make -j8", ctx()],
    // N2：多 --target 时只有**全部**非编译才豁免（help + app ⇒ 仍拒）
    ["cmake --build b --target help --target app", ctx("/home/ubuntu/proj", NINJA)],
    // 规范化**不**吃 `-j`/`--jobs`/`--parallel`（ADR D1 ② invariant）：`--` 之后的 `-j8` 仍被解析
    ["cargo test -- -j8", ctx()],
    ["cmake --build d --parallel=8", ctx("/home/ubuntu/proj", NINJA)],
  ]
  for (const [cmd, c] of blocks) {
    test(cmd, () => {
      const r = evaluateHeavyCommand(cmd, c)
      expect(r.block).not.toBeNull()
      expect(r.block!.startsWith("heavy-gate:")).toBe(true)
    })
  }
})

describe("V2 放行语料（block === null）", () => {
  const allows: Array<[string, HeavyContext]> = [
    ["make", ctx()],
    ["ctest", ctx()],
    ["make -j1", ctx()],
    ["ctest -j1", ctx()],
    ["cmake --build d", ctx("/home/ubuntu/proj", null)],
    ["cmake --build d", ctx("/home/ubuntu/proj", MAKEFILES)],
    ["cmake --build d --target help", ctx("/home/ubuntu/proj", NINJA)],
    ["cmake --build d --target=help", ctx("/home/ubuntu/proj", NINJA)],
    ["cmake --build d --target help --target graphviz", ctx("/home/ubuntu/proj", NINJA)],
    ["make --version", ctx()],
    ["ninja --version", ctx()],
    ["ninja -n", ctx()],
    ["ninja -t targets", ctx()],
    ["ctest -N", ctx()],
    ["ctest --show-only=json-v1", ctx()],
    ["make -n", ctx()],
    ["cargo test -- --list", ctx()],
    ['echo "make"', ctx()],
    ["git log --grep ninja", ctx()],
    ["grep -r ninja .", ctx()],
    ["bun test", ctx()],
    ["eci-run.sh --mount-nas -- make", ctx()],
    ["eci-run.sh --mount-nas --workdir /home/ubuntu/proj -- make -j8", ctx()],
    ["HEAVY_LOCAL=1 make -j8", ctx()],
    ["HEAVY_LOCAL=1 nice ninja", ctx()],
    ["env HEAVY_LOCAL=1 ninja", ctx()],
    ["ninja", ctx("/tmp/x")],
    ["make -C /tmp/x -j8", ctx("/home/ubuntu")],
  ]
  for (const [cmd, c] of allows) {
    test(cmd, () => {
      expect(evaluateHeavyCommand(cmd, c).block).toBeNull()
    })
  }
})

describe("诊断串 round-trip", () => {
  test("照抄行 `--` 之后的 token 值 == 原 argv（覆盖空格 / ' / $）", () => {
    expect(shellQuote("a b")).toBe("'a b'")
    const cmd = "make -j8 'a b' 'x'\"'\"'y' '$HOME'"
    const r = evaluateHeavyCommand(cmd, ctx())
    expect(r.block).not.toBeNull()
    const line = r.block!.split("\n").find((l) => l.includes("照抄："))!
    const rest = line.slice(line.indexOf("照抄：") + 3)
    const toks = tokenizeCommand(rest)
    const dd = toks.findIndex((t) => t.value === "--")
    expect(dd).toBeGreaterThanOrEqual(0)
    expect(toks.slice(dd + 1).map((t) => t.value)).toEqual(["make", "-j8", "a b", "x'y", "$HOME"])
  })
})

describe("投影块渲染", () => {
  test("派生块含必要字段", () => {
    const b = renderHeavyOffloadProjectionBlock()
    expect(b).toContain("<!-- heavy-offload:projection")
    expect(b).toContain("scripts/eci-run.sh")
    expect(b).toContain("HEAVY_LOCAL=1")
    expect(b).toContain("/workspace/project")
    expect(b).toContain("cargo build|test")
  })
})

// ───────────────────────────────────────────────────────────────────────────
// AC6 · W4 文案断言（prompts/build.md 段改写 + 两处 verifier 契约 + AGENTS.md 节）
// ───────────────────────────────────────────────────────────────────────────
describe("W4 文案断言（AC6）", () => {
  const REPO = path.join(import.meta.dir, "..")
  const buildMd = readFileSync(path.join(REPO, "prompts", "build.md"), "utf8")
  const agentsMd = readFileSync(path.join(REPO, "AGENTS.md"), "utf8")

  test("第五类 Tool.Error bullet 含 heavy-gate: 且仍含既有 build-gate:", () => {
    const line = buildMd.split("\n").find((l) => l.includes("工具层拒判是第五类"))
    expect(line).toBeDefined()
    expect(line!).toContain("heavy-gate:")
    expect(line!).toContain("build-gate:")
  })

  test("eci-run 124/125/126 + stderr 签名 ⇒ 直接 blocked、禁止 ac-fail、不做基线对照", () => {
    const line = buildMd.split("\n").find((l) => l.includes("eci-run.sh 包装器基建退出码"))!
    expect(line).toBeDefined()
    for (const s of ["124", "125", "126", "heavy-run: timeout", "heavy-run: infra-error", "heavy-run: cleanup-error"]) {
      expect(line, `缺 ${s}`).toContain(s)
    }
    expect(line).toContain("blocked")
    expect(line).toContain("禁止")
    expect(line).toContain("ac-fail")
    expect(line).toContain("不做本地/远端基线对照")
  })

  test("「环境信号只有四类」措辞与新增条款一致（eci-run 单列，不塞进四类）", () => {
    expect(buildMd).toContain("环境信号只有四类")
    const line = buildMd.split("\n").find((l) => l.includes("eci-run.sh 包装器基建退出码"))!
    expect(line).toContain("非环境信号四类，单列")
  })

  test("「构建并发纪律」段：build token 仅本地 / eci-run sanctioned / 先撞 build-gate 直接改 eci-run / 沙箱内 -j$(nproc)+内存下调", () => {
    const start = buildMd.indexOf("### 构建并发纪律")
    const end = buildMd.indexOf("\n## ", start + 1)
    expect(start).toBeGreaterThan(0)
    const sec = buildMd.slice(start, end === -1 ? undefined : end)
    expect(sec).toContain("只约束本容器本地构建")
    expect(sec).toContain("eci-run.sh")
    expect(sec).toContain("sanction")
    expect(sec).toContain("先撞 `build-gate:`")
    expect(sec).toContain("-j$(nproc)")
    expect(sec).toContain("内存下调")
  })

  test("AGENTS.md 节关键句 + 投影块含规模判据与 NAS 前缀列表", () => {
    expect(agentsMd).toContain("重任务走 ECI 沙箱")
    expect(agentsMd).toContain("不授予只读角色构建权限")
    expect(agentsMd).toContain("非隔离沙箱")
    expect(agentsMd).toContain("留本地白名单")
    const block = renderHeavyOffloadProjectionBlock()
    expect(block).toContain("scale: >60s")
    expect(block).toContain("nas-prefixes: /workspace/project, /home/ubuntu, /workspace/main, /workspace/low")
    expect(agentsMd).toContain(block)
    // B4：P1 prompt-only 声明 + 投影块不得注入 P2 才有的门控开关
    expect(agentsMd).toContain("当前为 P1 prompt-only")
    expect(block).not.toContain("gate-env")
    expect(block).not.toContain("RDDF_HEAVY_GATE")
    // B2：先判可达性（NAS 前置）+ 留本地优先
    expect(agentsMd).toContain("先判可达性")
    // N3：同一 NAS 构建目录同一时刻只跑一个沙箱
    expect(agentsMd).toContain("同一 NAS 构建目录同一时刻只跑一个沙箱")
  })

  test("B2/N3/B4：prompts/build.md 前置条件 / 复合 shell 形态 / 125 出路 / P1 prompt-only", () => {
    const start = buildMd.indexOf("### 构建并发纪律")
    const end = buildMd.indexOf("\n## ", start + 1)
    const sec = buildMd.slice(start, end === -1 ? undefined : end)
    expect(sec).toContain("外派前先判可达性")
    expect(sec).toContain("留本地**（即使预计 >60s）")
    expect(sec).toContain("当前为 P1 prompt-only")
    expect(sec).toContain("复合 shell 语法")
    expect(sec).toContain("bash -lc '<整串命令>'")
    expect(sec).toContain("外派通道不可用")
    // verifier bullet：精确签名 + eci-run-note 不属于签名
    const line = buildMd.split("\n").find((l) => l.includes("eci-run.sh 包装器基建退出码"))!
    expect(line).toContain("eci-run-note:")
    expect(line).toContain("stderr 首行")
  })
})

describe("诊断文案的 --workdir / 复合命令形态（B2 / N2）", () => {
  test("多段命令 ⇒ 照抄行带 --workdir <cwd> -- bash -lc '<整串>'", () => {
    const r = evaluateHeavyCommand("echo x && make -j8", ctx("/home/ubuntu/proj"))
    expect(r.block).not.toBeNull()
    const line = r.block!.split("\n").find((l) => l.includes("照抄："))!
    expect(line).toContain("--workdir '/home/ubuntu/proj' -- bash -lc")
    expect(line).toContain("echo x && make -j8")
  })

  test("单段含重定向 / 命令替换 ⇒ 走 bash -lc 形态（不把 `>` / `$(nproc)` 当字面 argv）", () => {
    for (const cmd of ["make -j8 > /tmp/x.log", "make -j8 2>&1", "make -j$(nproc)", "ninja > out.log 2>&1", 'make -j8 "$HOME"']) {
      const r = evaluateHeavyCommand(cmd, ctx("/home/ubuntu/proj"))
      expect(r.block, cmd).not.toBeNull()
      const line = r.block!.split("\n").find((l) => l.includes("照抄："))!
      expect(line, cmd).toContain("--workdir '/home/ubuntu/proj' -- bash -lc")
      expect(line, cmd).not.toContain("-- 'make'")
    }
  })

  test("单引号里的 `$` / `>` 是字面量 ⇒ 仍走 argv 直传形态", () => {
    const r = evaluateHeavyCommand("make -j8 '$HOME' '>x'", ctx("/home/ubuntu/proj"))
    expect(r.block).not.toBeNull()
    const line = r.block!.split("\n").find((l) => l.includes("照抄："))!
    expect(line).toContain("-- 'make' '-j8' '$HOME' '>x'")
  })

  test("cwd 非 NAS 但 -C 指向 NAS ⇒ 照抄行 --workdir 用解析出的 NAS 目标目录（不是 /tmp/x）", () => {
    const r = evaluateHeavyCommand("make -C /home/ubuntu/b -j8", ctx("/tmp/x"))
    expect(r.block).not.toBeNull()
    const line = r.block!.split("\n").find((l) => l.includes("照抄："))!
    expect(line).toContain("--workdir '/home/ubuntu/b'")
    expect(line).not.toContain("'/tmp/x'")
  })
})

// ───────────────────────────────────────────────────────────────────────────
// AC7 · W2 `scripts/eci-run.sh` CLI/生命周期契约（fake sandbox，不触真实 ECI）
// ───────────────────────────────────────────────────────────────────────────
const ECI_RUN = path.join(import.meta.dir, "..", "scripts", "eci-run.sh")

const FAKE_SANDBOX = `#!/usr/bin/env bash
set -uo pipefail
state="\${SANDBOX_STATE_DIR:?}"
trace="\${FAKE_TRACE:-/dev/null}"
cmd="$1"; shift
echo "$cmd $*" >> "$trace"
case "$cmd" in
  start)
    out=""
    while [[ $# -gt 0 ]]; do
      case "$1" in
        --out) out="$2"; shift 2 ;;
        *) shift ;;
      esac
    done
    if [[ "\${FAKE_START_FAIL:-0}" == "1" ]]; then echo "fake: create failed" >&2; exit 1; fi
    id="\${FAKE_ID:-eci-fake-1}"
    printf '%s\\n' "$id" > "$out"
    printf '%s\\n' "$id" > "$state/live"
    echo "fake started $id"
    ;;
  run)
    while [[ $# -gt 0 && "$1" != "--" ]]; do shift; done
    shift
    echo "fake-run: $*"
    name="\${FAKE_NAME:-eci-sandbox-fake-1}"
    echo "▶ 创建 ECI：name=$name cpu=4 mem=8G"
    if [[ "\${FAKE_RUN_FAIL:-0}" == "1" ]]; then echo "fake: create failed" >&2; exit 1; fi
    id="\${FAKE_ID:-eci-fake-1}"
    if [[ -n "\${FAKE_RUN_CREATE_DELAY:-}" ]]; then
      # 模拟「创建 API 在途」：服务端稍后才建成（后台壳写 live），本地脚本此处被杀（latest.id 未写）
      ( sleep "$FAKE_RUN_CREATE_DELAY"; printf '%s\\t%s\\t%s\\n' "$id" "$name" Running > "$state/live" ) &
      sleep 60
    fi
    printf '%s\\n' "$id" > "$state/latest.id"
    printf '%s\\t%s\\t%s\\n' "$id" "$name" Running > "$state/live"
    if [[ "\${FAKE_RUN_FAKE_ANCHOR:-0}" == "1" ]]; then echo "✅ 命令退出码：0"; fi
    if [[ -n "\${FAKE_RUN_SLEEP:-}" ]]; then sleep "$FAKE_RUN_SLEEP"; fi
    rc="\${FAKE_RUN_RC:-0}"
    echo "✅ 命令退出码：$rc"
    exit "$rc"
    ;;
  stop)
    if [[ "\${FAKE_STOP_FAIL:-0}" != "1" ]]; then rm -f "$state/live"; fi
    ;;
  list)
    if [[ "\${FAKE_LIST_FAIL:-0}" == "1" ]]; then exit 1; fi
    if [[ -f "$state/live" ]]; then cat "$state/live"; fi
    ;;
  *) echo "fake: unknown subcommand $cmd" >&2; exit 1 ;;
esac
`

const eciDirs: string[] = []
afterAll(() => {
  for (const d of eciDirs) rmSync(d, { recursive: true, force: true })
})

type EciEnv = { dir: string; sandbox: string; stateRoot: string; trace: string; tmp: string }

function setupEciEnv(): EciEnv {
  const dir = mkdtempSync(path.join(tmpdir(), "eci-run-test-"))
  eciDirs.push(dir)
  const sandbox = path.join(dir, "fake-sandbox.sh")
  writeFileSync(sandbox, FAKE_SANDBOX)
  chmodSync(sandbox, 0o755)
  const stateRoot = path.join(dir, "state")
  mkdirSync(stateRoot, { recursive: true })
  writeFileSync(path.join(stateRoot, "imagecache.id"), "imc-fake\n")
  writeFileSync(path.join(stateRoot, "latest.id"), "shared-latest-should-not-change\n")
  const trace = path.join(dir, "trace")
  writeFileSync(trace, "")
  const tmp = path.join(dir, "tmp")
  mkdirSync(tmp, { recursive: true })
  return { dir, sandbox, stateRoot, trace, tmp }
}

function eciEnv(e: EciEnv, extra: Record<string, string> = {}): Record<string, string> {
  const base: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) base[k] = v
  // 父进程可能带 RDDF_HEAVY_* / FAKE_*（宿主或别处设置）⇒ 逐条清掉，只留测试显式注入
  for (const k of Object.keys(base)) {
    if (k.startsWith("RDDF_HEAVY_") || k.startsWith("FAKE_")) delete base[k]
  }
  return {
    ...base,
    TMPDIR: e.tmp,
    ECI_RUN_STATE_ROOT: e.stateRoot,
    ALIYUN_SANDBOX_SH: e.sandbox,
    FAKE_TRACE: e.trace,
    ...extra,
  }
}

function runEci(e: EciEnv, args: string[], extra: Record<string, string> = {}) {
  const r = spawnSync("bash", [ECI_RUN, ...args], {
    encoding: "utf8",
    timeout: 20_000,
    env: eciEnv(e, extra),
  })
  return {
    status: r.status,
    stdout: r.stdout ?? "",
    stderr: r.stderr ?? "",
    trace: readFileSync(e.trace, "utf8"),
  }
}

describe("eci-run.sh CLI/生命周期契约（AC7，fake sandbox）", () => {
  for (const bad of ["--reuse", "--keep", "start", "--bogus"]) {
    test(`拒绝 ${bad} ⇒ 125 + heavy-run: infra-error 首行（不触 sandbox）`, () => {
      const e = setupEciEnv()
      const r = runEci(e, [bad, "--", "echo", "hi"])
      expect(r.status).toBe(125)
      expect(r.stderr.split("\n")[0]).toContain("heavy-run: infra-error")
      expect(r.trace).not.toContain("run ")
    })
  }

  test("RDDF_HEAVY_CPU / RDDF_HEAVY_MEM 非法值（0 / abc / -1）⇒ 125", () => {
    for (const key of ["RDDF_HEAVY_CPU", "RDDF_HEAVY_MEM"]) {
      for (const v of ["0", "abc", "-1"]) {
        const e = setupEciEnv()
        const r = runEci(e, ["--", "echo", "hi"], { [key]: v })
        expect(r.status, `${key}=${v}`).toBe(125)
        expect(r.stderr.split("\n")[0]).toContain("heavy-run: infra-error")
      }
    }
  })

  test("缺沙箱脚本 ⇒ 125 且本地哨兵未执行", () => {
    const e = setupEciEnv()
    const sentinel = path.join(e.dir, "local-sentinel")
    const r = runEci(e, ["--", "touch", sentinel], { ALIYUN_SANDBOX_SH: path.join(e.dir, "nope.sh") })
    expect(r.status).toBe(125)
    expect(r.stderr.split("\n")[0]).toContain("heavy-run: infra-error")
    expect(existsSync(sentinel)).toBe(false)
  })

  test("imagecache.id 缺失 ⇒ 125 + warm-cache --flash 恢复指引", () => {
    const e = setupEciEnv()
    rmSync(path.join(e.stateRoot, "imagecache.id"))
    const r = runEci(e, ["--", "echo", "hi"])
    expect(r.status).toBe(125)
    expect(r.stderr.split("\n")[0]).toContain("heavy-run: infra-error")
    expect(r.stderr).toContain("warm-cache --flash")
  })

  test("run 自身失败（无业务退出码行）⇒ 125 + heavy-run: infra-error 首行 + 恢复指引", () => {
    const e = setupEciEnv()
    const r = runEci(e, ["--", "echo", "hi"], { FAKE_RUN_FAIL: "1" })
    expect(r.status).toBe(125)
    expect(r.stderr.split("\n")[0]).toContain("heavy-run: infra-error")
    expect(r.stdout).toContain("fake: create failed")
    expect(r.stderr).toContain("warm-cache --flash")
  })

  test("单次 run（不先 start/--reuse）+ 显式 --image-snapshot-id + --mount-nas/--workdir 透传 + stop 用隔离 latest.id", () => {
    const e = setupEciEnv()
    const r = runEci(e, ["--mount-nas", "--workdir", "/home/ubuntu/proj", "--", "echo", "hi"])
    expect(r.status).toBe(0)
    // 只调一次 run（`start` + `run --reuse` 会因新建实例 Status=Scheduling 而再建一个 ⇒ 泄漏）
    expect(r.trace).not.toMatch(/^start /m)
    expect(r.trace).not.toContain("--reuse")
    expect(r.trace).toMatch(/run .*--keep/)
    expect(r.trace).toMatch(/run .*--image-snapshot-id imc-fake/)
    expect(r.trace).toMatch(/run .*--mount-nas/)
    expect(r.trace).toMatch(/run .*--workdir \/home\/ubuntu\/proj/)
    expect(r.trace).toContain("stop eci-fake-1")
  })

  test("退出码 42 透传 + 下游非零「✅ 命令退出码：N」追加 stderr 说明", () => {
    const e = setupEciEnv()
    const r = runEci(e, ["--", "echo", "hi"], { FAKE_RUN_RC: "42" })
    expect(r.status).toBe(42)
    expect(r.stdout).toContain("✅ 命令退出码：42")
    expect(r.stderr).toContain("eci-run-note: 远端命令非零退出（exit=42），非脚本成功提示")
    expect(r.stderr.split("\n")[0].startsWith("heavy-run:")).toBe(false)
  })

  for (const rc of [124, 125, 126]) {
    test(`业务命令自退 ${rc}（无 heavy-run 签名）⇒ 按透传处理（不追加 heavy-run 签名）`, () => {
      const e = setupEciEnv()
      const r = runEci(e, ["--", "echo", "hi"], { FAKE_RUN_RC: String(rc) })
      expect(r.status).toBe(rc)
      expect(r.stderr).not.toContain("heavy-run: timeout")
      expect(r.stderr).not.toContain("heavy-run: infra-error")
      expect(r.stderr).not.toContain("heavy-run: cleanup-error")
      // 首行不是任何 heavy-run 签名（是 eci-run-note: 或空）⇒ verifier 按业务透传处理
      expect(r.stderr.split("\n")[0].startsWith("heavy-run:")).toBe(false)
    })
  }

  test("RDDF_HEAVY_TIMEOUT 生效 ⇒ 124 + stderr 首行 heavy-run: timeout + stop 被调用", () => {
    const e = setupEciEnv()
    const r = runEci(e, ["--", "sleep", "60"], { FAKE_RUN_SLEEP: "5", RDDF_HEAVY_TIMEOUT: "1" })
    expect(r.status).toBe(124)
    expect(r.stderr.split("\n")[0]).toBe("heavy-run: timeout")
    expect(r.trace).toContain("stop eci-fake-1")
    expect(r.trace).toContain("list")
  })

  test("SIGTERM 立即生效（不等长命令结束）⇒ 124 + 首行 heavy-run: timeout + stop", async () => {
    const e = setupEciEnv()
    const proc = spawn("bash", [ECI_RUN, "--", "sleep", "60"], {
      env: eciEnv(e, { FAKE_RUN_SLEEP: "10" }),
      stdio: ["ignore", "pipe", "pipe"],
    })
    let stdout = ""
    let stderr = ""
    proc.stdout!.on("data", (b) => (stdout += String(b)))
    proc.stderr!.on("data", (b) => (stderr += String(b)))
    const exited = new Promise<number>((resolve) => proc.on("close", (code) => resolve(code ?? -1)))
    // 等 fake run 起来（trace 出现 run 行）
    const traceFile = e.trace
    for (let i = 0; i < 100; i++) {
      if (readFileSync(traceFile, "utf8").includes("run ")) break
      await new Promise((r) => setTimeout(r, 50))
    }
    expect(readFileSync(traceFile, "utf8")).toContain("run ")
    const t0 = Date.now()
    proc.kill("SIGTERM")
    const code = await exited
    const elapsed = Date.now() - t0
    expect(code).toBe(124)
    expect(stderr.split("\n")[0]).toBe("heavy-run: timeout")
    expect(elapsed).toBeLessThan(4000)
    expect(readFileSync(traceFile, "utf8")).toContain("stop eci-fake-1")
  }, 30_000)

  test("stop 未确认删除（轮询确认仍见 id）⇒ 126 + stderr 首行 heavy-run: cleanup-error + ContainerGroupId", () => {
    const e = setupEciEnv()
    const r = runEci(e, ["--", "echo", "hi"], { FAKE_STOP_FAIL: "1" })
    expect(r.status).toBe(126)
    expect(r.stderr.split("\n")[0]).toBe("heavy-run: cleanup-error 未确认删除的 ContainerGroupId=eci-fake-1")
  })

  test("业务非零 + 清理失败 ⇒ 126 且 stderr 首行 cleanup-error（签名与退出码配对，不被业务 note 抢占首行）", () => {
    const e = setupEciEnv()
    const r = runEci(e, ["--", "echo", "hi"], { FAKE_RUN_RC: "42", FAKE_STOP_FAIL: "1" })
    expect(r.status).toBe(126)
    expect(r.stderr.split("\n")[0]).toBe("heavy-run: cleanup-error 未确认删除的 ContainerGroupId=eci-fake-1")
    expect(r.stderr).toContain("eci-run-note: 远端命令非零退出（exit=42）")
  })

  test("list 自身失败（未能确认删除）⇒ 不得洗成成功（126 cleanup-error）", () => {
    const e = setupEciEnv()
    const r = runEci(e, ["--", "echo", "hi"], { FAKE_LIST_FAIL: "1" })
    expect(r.status).toBe(126)
    expect(r.stderr.split("\n")[0]).toContain("heavy-run: cleanup-error")
  })

  test("业务日志里出现伪锚定行 `✅ 命令退出码：0` 时，超时仍按 124（biz_rc 必须与 rc 一致才采信）", () => {
    const e = setupEciEnv()
    const r = runEci(e, ["--", "sleep", "60"], {
      FAKE_RUN_FAKE_ANCHOR: "1",
      FAKE_RUN_SLEEP: "10",
      RDDF_HEAVY_TIMEOUT: "1",
    })
    expect(r.status).toBe(124)
    expect(r.stderr.split("\n")[0]).toBe("heavy-run: timeout")
  })

  test("SIGTERM + 清理失败 ⇒ 126 且 stderr 首行 cleanup-error（不是 timeout 与 126 错配）", async () => {
    const e = setupEciEnv()
    const proc = spawn("bash", [ECI_RUN, "--", "sleep", "60"], {
      env: eciEnv(e, { FAKE_RUN_SLEEP: "10", FAKE_STOP_FAIL: "1" }),
      stdio: ["ignore", "pipe", "pipe"],
    })
    let stderr = ""
    proc.stderr!.on("data", (b) => (stderr += String(b)))
    const exited = new Promise<number>((resolve) => proc.on("close", (code) => resolve(code ?? -1)))
    for (let i = 0; i < 100; i++) {
      if (readFileSync(e.trace, "utf8").includes("run ")) break
      await new Promise((r) => setTimeout(r, 50))
    }
    expect(readFileSync(e.trace, "utf8")).toContain("run ")
    proc.kill("SIGTERM")
    const code = await exited
    expect(code).toBe(126)
    expect(stderr.split("\n")[0]).toContain("heavy-run: cleanup-error")
  }, 30_000)

  test("超时落在「创建在途」（latest.id 未写）⇒ 按创建名回捞并 stop（不静默泄漏实例）", () => {
    const e = setupEciEnv()
    const r = runEci(e, ["--", "sleep", "60"], {
      FAKE_RUN_CREATE_DELAY: "0.3",
      RDDF_HEAVY_TIMEOUT: "1",
    })
    expect(r.status).toBe(124)
    expect(r.stderr.split("\n")[0]).toBe("heavy-run: timeout")
    // 回捞走了 `list`（按 name 匹配）并 stop 了该实例
    expect(r.trace).toMatch(/^list/m)
    expect(r.trace).toContain("stop eci-fake-1")
    // 隔离目录已删（未确认残留不会留临时目录）
    expect(existsSync(path.join(e.tmp, "eci-run"))).toBe(false)
  }, 30_000)

  test("创建在途被打断且 list 始终失败 ⇒ 126 cleanup-error（带创建名，不得洗成干净超时）", () => {
    const e = setupEciEnv()
    const r = runEci(e, ["--", "sleep", "60"], {
      FAKE_RUN_CREATE_DELAY: "0.3",
      RDDF_HEAVY_TIMEOUT: "1",
      FAKE_LIST_FAIL: "1",
    })
    expect(r.status).toBe(126)
    expect(r.stderr.split("\n")[0]).toContain("heavy-run: cleanup-error")
    expect(r.stderr.split("\n")[0]).toContain("创建名=eci-sandbox-fake-1")
  }, 30_000)

  test("共享状态目录（imagecache.id / latest.id）内容与 mtime 不变（隔离有效）", () => {
    const e = setupEciEnv()
    const sharedLatest = path.join(e.stateRoot, "latest.id")
    const sharedImage = path.join(e.stateRoot, "imagecache.id")
    const before = {
      latest: readFileSync(sharedLatest, "utf8"),
      latestMtime: statSync(sharedLatest).mtimeMs,
      image: readFileSync(sharedImage, "utf8"),
      imageMtime: statSync(sharedImage).mtimeMs,
    }
    const r = runEci(e, ["--", "echo", "hi"], { FAKE_ID: "eci-fake-9" })
    expect(r.status).toBe(0)
    expect(readFileSync(sharedLatest, "utf8")).toBe(before.latest)
    expect(statSync(sharedLatest).mtimeMs).toBe(before.latestMtime)
    expect(readFileSync(sharedImage, "utf8")).toBe(before.image)
    expect(statSync(sharedImage).mtimeMs).toBe(before.imageMtime)
    expect(r.trace).toContain("stop eci-fake-9")
  })
})
