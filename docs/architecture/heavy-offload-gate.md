# heavy-offload gate 主题文档 —— 重任务外派到 ECI 沙箱

> 状态：**当前态快照**（P1 已落地并验收 PASS 2027-01-02；**P2 门控 `plugins/heavy-gate.ts` 按 AC9 量化门 NO-GO（eci-run 端到端 p50 39.5s > 本地 29.8s = 1.33×）+ 用户签批 2027-01-02 不实施** ⇒ 本期不建，最终态 = P1 prompt-only）｜Primary ADR：[`ADR-heavy-offload-gate`](../adr/ADR-heavy-offload-gate.md)
>
> 本文回答「**目标结构是什么样**」：对象、模块关系、判据面、不变量、边界。
> 「为什么这么定 / 代价是什么」在 ADR 的对应决策条与选项表，本文不复述。
> 代码真源（P1）：`lib/heavy-offload.ts`（解析/判定/投影渲染）· `lib/build-budget.ts`（仅增 `isNonCompilingTarget` 只读谓词）· `scripts/eci-run.sh`（生命周期监督器，索引 mode `100755`）· `AGENTS.md`（规则节 + `<!-- heavy-offload:projection -->` 投影块）· `prompts/build.md`（构建并发纪律段改写 + verifier 契约两处）· `tests/heavy-offload.test.ts`（语料 / 文案 / CLI 生命周期）+ `tests/config-guards.test.ts`（投影派生抽守卫 + `EXPECTED.lib`）。
> 代码真源（P2 **不建** —— AC9 量化门 NO-GO + 用户签批 2027-01-02；若将来另案改 ADR 门槛口径并重测达标再另开 change）：`plugins/heavy-gate.ts`（`execute.before` 门控）。

## 1. 意图与边界

本容器是阿里云 ECI 实例（4C/16G；`nproc=4`、Mem 15G、可用 ~7G、Swap 0；常驻 ~10 个会话）。
**耗 CPU/内存**的动作（构建/编译、全量测试、训练、打包大目录…）在本容器直接跑会挤占常驻会话与工具调用。

已有 `ADR-build-concurrency-budget` 只在**本容器内**限并发（`-j` 预算 token），把单会话并发压到 `floor(base/2)` 并在繁忙时降到 1 —— **不能把负载移出本容器**。

本主题把重任务**外派**到独立 ECI 实例：

- 沙箱能力（**已就绪**，用户目录 `~/my-docker-env/aliyun_sandbox.sh`，**外部脚本，不改其内部行为**）：
  - `warm-cache [--flash] [--size G]`：预建镜像缓存，`Ready` 后把 id 写入 `~/.local/state/aliyun-sandbox/imagecache.id`；
  - `run [--cpu N] [--mem G] [--mount-nas] -- <cmd>`：起实例 → 后台执行 → 日志轮询 → 退出码透传 → 默认销毁（默认 4C/8G）；
  - `--mount-nas`：4 个 NAS 挂载点（与原容器同路径，`/home/ubuntu/.cache/ccache` 跨实例复用）；
  - ⚠ 其 `cmd_run` 读**共享** `latest.id`（多会话并发会取错实例）；`--reuse`/`--keep` 未受控 ⇒ 本主题用 `eci-run.sh` 做隔离与监督（见 §2）。
- 实测基线：命中 Ready 镜像缓存时 创建→Running **~20s**（事件 `SuccessfulHitImageCache`；**不含** NAS 挂载就绪、CLI 轮询 3s 间隔与 NAS 小文件 I/O）；无缓存拉镜像 ~3m19s；新建 Flash 缓存 Ready ~5m08s（自动创建的缓存要 ~62 分钟）。

**本主题新增的是路由层**：让「该走沙箱」可判、可提示、可门控 —— 补上「知道沙箱存在但不会自动用它」的缺口。

## 2. 模块与数据流

```
  agent 的 shell 命令
        │
        ▼
  plugins/heavy-gate.ts ──(execute.before)──► lib/heavy-offload.ts（纯函数）
   · 只判、不改写 event.input.command        · parseHeavyRequests / evaluateHeavyCommand
   · 命中 ⇒ throw（首行 `heavy-gate:`）       · 复用 build-budget 的 judgeRequest(jobs=1)
   · 传 input.workdir || process.cwd()           与实际 build-budget 守卫无关
        │                                              │ 渲染
        │                                              ▼
        │                        AGENTS.md 机读投影块（规则节 + token 模板 + 豁免 + NAS 前缀）
        ▼
   agent 按诊断文案改写命令 ⇒ scripts/eci-run.sh（生命周期监督器，**不是**一行 exec）
                                        │  · 隔离 SANDBOX_STATE_DIR=$(mktemp -d)
                                        │  · 显式 --image-snapshot-id（读共享 imagecache.id）
                                        │  · 硬超时 + INT/TERM/EXIT trap + 退出码 124/125/126
                                        │  · 拒绝 --reuse/--keep/start
                                        ▼
                        ~/my-docker-env/aliyun_sandbox.sh run
                                        │
                                        ▼
                        新 ECI 实例（独立 CPU/内存）→ 结果落 NAS → 销毁
```

| 构件 | 职责 | 不负责 |
|---|---|---|
| `lib/heavy-offload.ts` | 解析 / 判定 / 投影渲染（**纯函数**） | 不写盘、不调 CLI、不采样 |
| `lib/build-budget.ts` | 仅新增 `isNonCompilingTarget()` 只读谓词导出（零行为变更） | 不改既有判定 |
| `scripts/eci-run.sh` | **生命周期监督器**：隔离状态、显式缓存、超时 trap、退出码映射、`RDDF_HEAVY_CPU/MEM` 校验 | 不判定、不改写命令 |
| `plugins/heavy-gate.ts` | `execute.before` 接线；注入 `cwd` 与 `readGenerator`；抛错；fail-open | 不修改 `event.input` |
| `AGENTS.md` 规则节 + 投影块 | 所有 agent 的判据与调用形态（机读） | 不含公式/实现 |
| `prompts/build.md` | 改写「构建并发纪律」段；verifier 契约**两处**：第五类 bullet 只加 `heavy-gate:`，基建退出 124/125/126 单独归类（blocked、不做基线对照） | 不复述判据 |
| `tests/` | 语料表 / 投影派生守卫 / 接线 / 共存 / 沙箱矩阵 | — |

## 3. 判据面（策略 A：只拦高置信重并行形态）

### 3.1 硬判据（门控，静态可判）

入口集合 = build-budget 的六类构建入口（`cmake --build` / `make` / `gmake` / `ninja` / `cargo build|test` / `ctest`）。
**NAS 可见前缀** = `--mount-nas` 的 4 个挂载点（`/workspace/project`、`/home/ubuntu`、`/workspace/main`、`/workspace/low`）。目标路径 `p = path.resolve(ctx.cwd, targetDir)`（cmake→`buildDir`；`make`/`gmake`/`ninja` 取 `-C <dir>`；`ctest` 取 `--test-dir`；否则 `ctx.cwd`；解析不出 ⇒ 保守放行本地）；命中 = `p === root || p.startsWith(root + "/")`（不用裸 `startsWith`）。
「高置信重并行」= `lib/build-budget.ts::judgeRequest(req, { jobs: 1, cwd, readGenerator })` 判 fail（裸 `ninja`、裸 `cargo build|test`、无界 `-j`、`-jN (N>1)`、Ninja generator 的 `cmake --build`）；`allow` = 串行/轻型（`-j1`、裸 `make`、裸 `ctest`、无 `-j` 的 Makefiles cmake…）。`readGenerator: (cachePath: string) => string | null` 由插件注入（库内不 import fs）。

| 形态 | 判定 |
|---|---|
| 段首 `eci-run.sh` | 放行（已外派） |
| 串行/轻型（judgeRequest allow） | 放行（留本地，仍受 build-budget 约束） |
| 重并行 且 路径 ∈ NAS 可见前缀 | **拒**（`heavy-gate:` 文案） |
| 重并行 但 路径不在 NAS 可见域 | 放行（沙箱不可见 ⇒ 留本地） |
| query 旗标（自有集合：允许 `ninja -n`、`--show-only=json-v1`、`cargo test -- --list`；**不**把 `make -p` 当 query）/ `isNonCompilingTarget`（含 `--target=help`） | 放行 |
| **同一段**前缀 `HEAVY_LOCAL=1`（含 `env HEAVY_LOCAL=1`，值恰为 `1`） | 放行（有界兜底：远端基建失败 / 非 NAS 路径；带 `-j` 仍需 build token 或 `-j1` + `nice -n 10`） |
| 解释器内层 `bash -lc '…'` / 脚本文件内 / 人类终端 | **盲区**（不拦，免宣称） |

`parseHeavyRequests` 管线：原始段（已导出分词/切段）→ 自有 query 集合判放行 → 纯 token 规范化（剥 `command`/`exec`；cargo 子命令归位，**`-j` 旗标原样保留**；去掉会被旧 query 误滤的 `-p`）→ shell quoting 拼单段合成串 → `parseBuildRequests(syntheticCmd)` 复用 `scanJobFlags`/`target`/`buildDir` → `segment` 改回原段号 → `judgeRequest`。反例语料进测试（见 ADR V1/V2）。

### 3.2 规模判据（只进 prompt，不可静态判）

- **走沙箱**：预计 > 60s，或 ≥ 2 核持续，或 > 2 GiB 内存，或全量测试 / 训练 / 打包已知大目录。
- **留本地白名单**：`grep`/读文件、`git` 操作、单文件 lint、单测（<10s）、交互 TTY、依赖本容器本地盘/状态（opencode 自身、`/tmp` 中间件）。
- **不在硬门控**：`bun test` / `pytest` 等 runner（高频、常很快）—— v1 已知残留，P1 记复盘指标。

### 3.3 调用形态（sanctioned token）

```
$HOME/.config/opencode/scripts/eci-run.sh --mount-nas --workdir <cwd> -- <cmd argv...>
# 含管道/重定向/多段 shell 语法时： -- bash -lc '<cmd>'（或拆成单次构建调用）
```

**退出码**：0–123 业务透传 · 124 超时（stderr 首行 `heavy-run: timeout`）· 125 基建错误（首行 `heavy-run: infra-error …`）· 126 清理失败（首行 `heavy-run: cleanup-error`，打出未确认删除的 `ContainerGroupId`）。

## 4. 不变量（结构缝）

- **INV1 只判不改写**：门控不得修改 `event.input.command`（同 `ADR-build-concurrency-budget` V10）。
- **INV2 单一真源**：解析 / 判定 / 投影渲染只在 `lib/heavy-offload.ts`；不复制分词器（用 `commit-gate` 的导出件）也不复制并发词表（用 `build-budget` 的 `judgeRequest`）。
- **INV3 失败语义**：门控 hook 内异常 ⇒ **fail-open** + stderr 一行（import 失败 = 插件未加载，免宣称）；`eci-run.sh` 缺依赖 ⇒ 非零退出 + stderr，**绝不回落本地执行**。
- **INV4 门控零写盘**；每次调用隔离 `SANDBOX_STATE_DIR`；共享面只读 `imagecache.id`（不写共享 `latest.id`）。
- **INV5 带内豁免有界**：`HEAVY_LOCAL=1` 只认同段前缀、值恰 `1`（含 `env` 形态）；文案把它定位为「远端基建失败 / 已确认非 NAS 路径」的兜底；总开关 `RDDF_HEAVY_GATE=off` 属宿主 env。
- **INV6 盲区如实声明**：不得宣称覆盖 `bash -lc` 内层 / 脚本内 / 人类终端 / `xargs` 类动态形态。
- **INV7 投影派生**：`AGENTS.md` 的机读投影块由 `renderHeavyOffloadProjectionBlock()` 派生，`tests/config-guards.test.ts` 逐字比对。
- **INV8 信任边界**：`--mount-nas` 以 RW 挂全部 4 个 NAS（含 `/home/ubuntu` 凭据与工作区）⇒ **不是隔离沙箱**（非 `ADR-0006` 意义），只用于可信项目构建，不得用于评测/不可信代码隔离。

## 5. 与既有机制的关系

| 既有 | 关系 |
|---|---|
| `ADR-build-concurrency-budget`（`build-gate`） | 管**本容器内**并发（`-j` token）。本门**复用**其 `judgeRequest(jobs=1)` 判「重并行」。`eci-run.sh … -- bash -lc 'cmake --build'` 段首是 `eci-run.sh`（内层在引号 token 里）⇒ 两门都不拦，不要求 token；沙箱内 `-j$(nproc)`（沙箱自己的核，重 C++ 模板/链接按远端内存下调，单 `cc1plus` ~1.5G）。**共存不改 build-gate**：`prompts/build.md` 改写规定「本意外派却先撞 `build-gate:` ⇒ 直接改用 `eci-run.sh`，不先补 token 本地重跑」；hook 顺序共存测试属 P2（V7），**P2 未落地（NO-GO）⇒ 本期不适用** |
| `ADR-commit-verification-gate` | 无交互：`git` 操作在留本地白名单；门控入口集合不含 git |
| `ADR-rollback-manifest-enforcement` | 新 ADR ⇒ registry 需 `heavy-offload-gate` 条目（`declared`，`watch[]` **只列 P1 路径**；ADR 保持未提交 Draft，直到 builder 实现批首步把 registry 条目与 ADR 放进**同一原子 commit**）；P1 落地 → 清单 + `proving`（M10 bootstrap `proving_debt`）→ drill → `active`；P2 再加 `plugins/heavy-gate.ts` 到 `watch[]` 并退 `proving` 重 drill |
| 沙箱脚本 `aliyun_sandbox.sh` | 外派执行面（外部脚本，不改）；`eci-run.sh` 用它的 `SANDBOX_STATE_DIR` 做隔离 |
| 状态文件 | `imagecache.id`（只读，`eci-run.sh` 显式转 `--image-snapshot-id`）；`latest.id` **不**被 `eci-run.sh` 使用（隔离目录内的私有 latest） |

## 6. 边界与非目标

- **不防绕过**（同 `ADR-role-aware-permissions` D5）：`bash -lc` 内层、脚本文件里、人类终端、IDE、`xargs` 类不拦。
- 不静态判规模（规模判据只进 prompt）；不纳入测试 runner 为硬门控（v1 已知残留 + 复盘指标）。
- 无 GPU（本容器与沙箱均无 GPU）。
- 不做排队 / 预留 / 跨会话调度；不自动改写命令；v1 不支持 `--reuse`/`--keep`/`start`。
- 共享 NAS：**同一构建目录不要两个沙箱并行写**；4 个 NAS 路径与原容器同路径（RW）。
- 费用：手动 Flash 缓存每实例挂 30GiB ESSD PL1 按量云盘（随实例释放停止计费）+ 少量快照存储费；余额不足 `ScheduleFailed: InsufficientBalance`。镜像 tag 重推后需重建缓存（匹配按仓库+版本）。
- **信任边界**：非隔离沙箱（见 INV8），仅可信项目构建。
- **P2 量化前置门**：P1 先实测同代表性构建 本地 budget vs eci-run 端到端 p50/p95、成功率、孤儿实例数；未达标不启用 throw 门（只留 prompt 规则）。**实测结论（2027-01-02）**：p50 39.5s vs 29.8s = 1.33× ⇒ NO-GO + 用户签批 ⇒ 只留 prompt 规则。
