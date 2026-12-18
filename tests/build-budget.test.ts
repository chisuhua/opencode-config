/**
 * 构建作业预算的边界表与语料表（ADR-build-concurrency-budget V1–V3 / V6 / V7 / V11）。
 *
 * ⚠ 判定口径全部来自 `lib/build-budget.ts`（单一真源）；本文件**不复述公式**，
 *   只把 ADR 的表钉成断言 —— 期望值改这里没用，改公式才会变红（这正是目的）。
 */
import { describe, expect, test } from "bun:test"

import {
  computeCap,
  computeJobs,
  evaluateBuildCommand,
  getBudget,
  parseBuildRequests,
  parseNonNegativeNumber,
  parsePositiveInt,
  SANCTIONED_J_TOKEN,
  type FsDeps,
  type JudgeContext,
} from "../lib/build-budget"

// ── V1 取整与收缩表（直接打纯函数，逐行对应 ADR D1） ──

describe("V1 computeJobs 取整与收缩表", () => {
  const table: Array<[number, number, number]> = [
    [4, 0, 2],
    [4, 1.9, 2],
    [4, 2.1, 1],
    [4, 4, 1],
    [4, 14, 1],
    [8, 0, 4],
    [1, 0, 1],
    [3, 0, 1],
  ]
  for (const [base, busy, want] of table) {
    test(`base=${base} busy=${busy} ⇒ ${want}`, () => {
      expect(computeJobs(base, busy)).toBe(want)
    })
  }
})

describe("取整表（cap = max(1, floor(base/2))，用 floor 不用 ceil）", () => {
  for (const [base, cap] of [
    [1, 1],
    [2, 1],
    [3, 1],
    [4, 2],
    [8, 4],
  ] as const) {
    test(`base=${base} ⇒ cap=${cap}`, () => expect(computeCap(base)).toBe(cap))
  }
})

// ── V2 起步峰值是**声明值**，不是预留（防将来被误改成语义相反的「硬保证」） ──

describe("V2 同瞬间起步：Σ = m × cap（D1 峰值推导）", async () => {
  const deps: FsDeps = {
    read: () => null,
    now: () => 0,
    sleep: async () => {},
    countCpus: () => 4,
    usageNs: () => null,
  }
  const env = { RDDF_BUILD_BUSY: "0" }
  const a = await getBudget(env, deps)
  const b = await getBudget(env, deps)
  const c = await getBudget(env, deps)
  test("base=4、busy=0 时三次调用各得 2（合计 6 > 核数 —— ADR 已声明的边界）", () => {
    expect([a.jobs, b.jobs, c.jobs]).toEqual([2, 2, 2])
    expect(a.jobs + b.jobs + c.jobs).toBe(6)
  })
})

// ── V3 无效 env 不锁死（回落默认 + stderr 警告，输出恒 ≥1） ──

describe("V3 无效 env 回落", async () => {
  const deps: FsDeps = {
    read: () => null,
    now: () => 0,
    sleep: async () => {},
    countCpus: () => 4,
    usageNs: () => null,
  }
  const bad = ["", "abc", "-3", "1.5", "1.9 2.0", "0"]
  for (const v of bad) {
    test(`RDDF_BUILD_BASE="${v}" ⇒ 回落探测值、jobs ≥ 1`, async () => {
      const b = await getBudget({ RDDF_BUILD_BASE: v, RDDF_BUILD_BUSY: "0" }, deps)
      expect(b.base).toBe(4)
      expect(b.jobs).toBeGreaterThanOrEqual(1)
      if (v.trim() !== "") expect(b.warnings.join("\n")).toContain("RDDF_BUILD_BASE")
    })
  }
  test("BUSY 多值非法 ⇒ 忽略注入、走采样（采样失败则 busy=0）", async () => {
    const b = await getBudget({ RDDF_BUILD_BUSY: "1.9 2.0" }, deps)
    expect(b.signal).toBe("fallback-zero")
    expect(b.jobs).toBe(2)
  })
  test("SAMPLE_MS=0 非法 ⇒ 回落默认窗口，不抛", async () => {
    const b = await getBudget({ RDDF_BUILD_SAMPLE_MS: "0", RDDF_BUILD_BUSY: "0" }, deps)
    expect(b.jobs).toBe(2)
  })
  test("解析器本身", () => {
    expect(parsePositiveInt("4")).toBe(4)
    expect(parsePositiveInt("0")).toBeNull()
    expect(parsePositiveInt("-2")).toBeNull()
    expect(parsePositiveInt("1.5")).toBeNull()
    expect(parseNonNegativeNumber("2.1")).toBe(2.1)
    expect(parseNonNegativeNumber("-1")).toBeNull()
  })
})

// ── V4/V5 采样读不到 cgroup ⇒ fail-open 到 cap（不锁死） ──

describe("D8 采样降级", async () => {
  test("cgroup 不可读 ⇒ busy=0 ⇒ jobs=cap", async () => {
    const b = await getBudget({}, { read: () => null, now: () => 0, sleep: async () => {}, countCpus: () => 8, usageNs: () => null })
    expect(b.jobs).toBe(4)
  })
  test("cpuacct v1 可用 ⇒ 按核占用收缩", async () => {
    const seq = [0, 800_000_000] // 0.2 秒内烧掉 0.8 核·秒 = 4 核满载
    let i = 0
    const times = [0, 0.2]
    let t = 0
    const deps: FsDeps = {
      read: () => null,
      now: () => times[t++] ?? 0.2,
      sleep: async () => {},
      countCpus: () => 4,
      usageNs: () => ({ ns: seq[i++] ?? 800_000_000, signal: "cpuacct-v1" }),
    }
    const b = await getBudget({}, deps)
    expect(b.busy).toBeCloseTo(4, 1)
    expect(b.jobs).toBe(1)
  })
})

// ── V6 / V7 / V11 语料表（判定表逐条对齐） ──

function ctx(jobs = 2, generator: string | null = null, dir = "build"): JudgeContext {
  return {
    jobs,
    cwd: "/repo",
    readGenerator: (p) => (p === `/repo/${dir}/CMakeCache.txt` && generator ? `CMAKE_GENERATOR:INTERNAL=${generator}\n` : null),
  }
}

const REJECT: Array<[string, string]> = [
  ["ninja", "ninja"],
  ["make -j", "make"],
  ["cmake --build build", "cmake"],
  ["cargo build", "cargo"],
  ["cargo test", "cargo"],
  ["cmake --build build --parallel", "cmake"],
  ["ninja -j0", "ninja"],
  ["cargo -j4 build", "cargo"],
  ["make -j$J", "make"],
  ["make -j1 -j8", "make"],
  ["make -j8", "make"],
  ["ctest -j8", "ctest"],
  ["make --jobs 4", "make"],
  ["ninja -j 3", "ninja"],
  ["nice -n 10 ninja", "ninja"],
  ["ionice -c 3 make -j8", "make"],
  ["env X=1 cmake --build build -j8", "cmake"],
  ["cd build && ninja", "ninja"],
  ["cmake --build build -j1 && ctest -j8", "ctest"],
]

const ALLOW: string[] = [
  "make",
  "ctest",
  "make -j1",
  "make -C build -j1",
  `make ${SANCTIONED_J_TOKEN}`,
  `cmake --build build ${SANCTIONED_J_TOKEN}`,
  "cmake --build build --target help",
  "ninja --version",
  "ninja -t targets",
  "make -n",
  "make --dry-run -j8",
  "ctest -N",
  "cargo --version",
  "cmake --version",
  "echo \"make -j4\"",
  "git log --grep ninja",
  "bun test",
  "cmake -S . -B build",
  "make -l 4",
]

describe("V6 拒判语料（Ninja generator、jobs=2）", () => {
  for (const [cmd, tool] of REJECT) {
    test(`拒：${cmd}`, () => {
      const r = evaluateBuildCommand(cmd, ctx(2, "Ninja"))
      expect(r.block, cmd).toBeTruthy()
      expect(r.block!.startsWith("build-gate:"), cmd).toBe(true) // D6 机读分类键
      expect(r.block, cmd).toContain(tool)
      expect(r.block, cmd).toContain(`jobs = 2`)
      expect(r.block, cmd).toContain(SANCTIONED_J_TOKEN)
    })
  }
  test("`cmake --build build`（Ninja cache）⇒ 拒；无 cache ⇒ 放（V11）", () => {
    expect(evaluateBuildCommand("cmake --build build", ctx(2, "Ninja")).block).toBeTruthy()
    expect(evaluateBuildCommand("cmake --build build", ctx(2, null)).block).toBeUndefined()
  })
})

describe("V7 放行语料（不得误伤）", () => {
  for (const cmd of ALLOW) {
    test(`放：${cmd}`, () => {
      const r = evaluateBuildCommand(cmd, ctx(2, "Ninja"))
      expect(r.block, `${cmd} 被误伤：${r.block ?? ""}`).toBeUndefined()
    })
  }
})

describe("V11 generator 感知四条夹具", () => {
  test("Unix Makefiles 无 -j ⇒ 放行", () => {
    expect(evaluateBuildCommand("cmake --build build", ctx(2, "Unix Makefiles")).block).toBeUndefined()
  })
  test("Ninja 无 -j 非 help ⇒ 拒", () => {
    expect(evaluateBuildCommand("cmake --build build", ctx(2, "Ninja")).block).toBeTruthy()
  })
  test("无 CMakeCache.txt ⇒ 放行", () => {
    expect(evaluateBuildCommand("cmake --build other", ctx(2, null)).block).toBeUndefined()
  })
  test("Ninja cache + --target help ⇒ 放行（例外先行于 generator 判定）", () => {
    expect(evaluateBuildCommand("cmake --build build --target help", ctx(2, "Ninja")).block).toBeUndefined()
  })
})

describe("-j1 在任何 busy 取值下恒放行（V6 末句 / D8 带内降级）", () => {
  for (const jobs of [1, 2, 4, 8]) {
    test(`jobs=${jobs} ⇒ make -j1 / ninja -j1 / ctest -j1 放行`, () => {
      expect(evaluateBuildCommand("make -j1", ctx(jobs)).block).toBeUndefined()
      expect(evaluateBuildCommand("ninja -j1", ctx(jobs)).block).toBeUndefined()
      expect(evaluateBuildCommand("ctest -j1", ctx(jobs)).block).toBeUndefined()
    })
  }
})

describe("parseBuildRequests：只认段首命令词", () => {
  test("echo / git log / 引号内的 make 不算入口", () => {
    expect(parseBuildRequests('echo "make -j4"')).toEqual([])
    expect(parseBuildRequests("git log --grep ninja")).toEqual([])
  })
  test("多段各报一次段序号", () => {
    const rs = parseBuildRequests("ninja && make -j8")
    expect(rs.map((r) => r.segment)).toEqual([1, 2])
  })
  test("heredoc 正文不被当成命令", () => {
    const cmd = "cat <<'MSG'\nninja -j64\nMSG"
    expect(parseBuildRequests(cmd)).toEqual([])
  })
})
