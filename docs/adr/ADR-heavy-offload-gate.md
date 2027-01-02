# ADR-heavy-offload-gate —— 重任务外派门（耗 CPU/内存任务经 ECI 沙箱执行）

## 元数据

| 字段 | 值 |
|---|---|
| Status | **Accepted**（2027-01-02，生效范围 = P1 prompt-only；D3 工具层门控（P2）按 AC9 NO-GO + 用户签批不实施（`plugins/heavy-gate.ts` 不落盘）。首轮双审：oracle 2 轮 + critic `APPROVE_WITH_CONDITIONS` 无 BLOCKER，见「审稿报告」行） |
| Date | 2027-01-02 |
| Author | architect |
| Parent | `ADR-build-concurrency-budget`（本容器内并发预算；本 ADR 把负载**移出**容器，复用其纯判据）· `ADR-role-aware-permissions` D5（防事故，不防绕过）· `ADR-rollback-manifest-enforcement`（L2 登记）· `ADR-class-write-scope-alignment`（投影块由真源派生） |
| 关联 change | `openspec/changes/archive/2027-01-02-heavy-offload-gate/`（已立项并归档；P2 段 AC11–AC14 按用户签批 2027-01-02 = N/A，不在本次验收范围） |
| AC 映射 | **P1（已验收 PASS）**：V1↔AC1 · V2↔AC2 · V6↔AC3（+AC9 的实测对比侧 + §D3 的 P2 前置门结论）· V8↔AC4 · V9↔AC5 · V13↔AC6；AC7（W2 CLI/生命周期契约）无独立 V 条目 ⇒ 以归档 change 的 AC7 正文为对照准绳（基础退出码与失败语义见 §D1/§D7；签名优先与创建在途回捞见实测报告 §1.1）；AC8（L2 登记）⇒ §D8；AC10（收尾工件）⇒ §D8 + 主题文档（含本表「关联 change」/「AC 映射」回填 ⇒ 本批闭合）。**P2（AC11–AC14 按签批 N/A）**：V3↔AC11 · V4/V5↔AC12 · V7/V10↔AC13 · V11/V12↔AC14。 |
| 主题文档 | `docs/architecture/heavy-offload-gate.md` |
| 审稿报告 | `.rddf/reviews/ADR-heavy-offload-gate.md` |

## 背景与问题

**现场**（2027-01-02，本容器）：阿里云 ECI 实例（`my-eci-group-poc`，4C/16G，`nproc=4`、Mem 15G、可用 ~7G、Swap 0，常驻 ~10 个会话）。
耗 CPU/内存的动作（构建/编译、全量测试、训练、大目录打包）在本容器直接跑会吃满 4 核并与常驻会话/工具调用争抢。
已有 `ADR-build-concurrency-budget` 只在**本容器内限并发**（`-j` token / `build-gate`），**不能把负载移出**。

**已就绪的执行面**（用户目录 `~/my-docker-env/aliyun_sandbox.sh`，**外部脚本，本 ADR 不改其内部行为**）：

- `warm-cache --flash` 预建镜像缓存（Ready ~5m08s；`start`/`run` 自动用 `--ImageSnapshotId`）；
- `run --cpu N --mem G [--mount-nas] -- <cmd>`：起新 ECI → 后台执行 → 日志轮询 → 退出码透传 → 默认销毁；
- 实测：命中 Ready 缓存 创建→Running **~20s**（`SuccessfulHitImageCache`；**不含** NAS 挂载就绪/轮询/NAS I/O）；无缓存拉镜像 ~3m19s；
- `--mount-nas` 挂 4 个 NAS：`/workspace/project`、`/home/ubuntu`、`/workspace/main`、`/workspace/low`（与原容器同路径；`/home/ubuntu/.cache/ccache` 跨实例复用）；
- 费用：手动 Flash 缓存每实例挂 30GiB ESSD PL1 按量云盘；余额不足会 `ScheduleFailed: InsufficientBalance`。

**缺口**：没有规则、没有门控 —— 该用沙箱靠人提醒（本对话即由此开始）。⇒ 需要 (a) 可点数判据 + 调用形态写进 prompt；(b) 工具层门控把「没想起来」挡回；(c) 与 `build-gate` 的关系说清。

## 决策

### D1 单一真源 `lib/heavy-offload.ts`（纯函数）+ `scripts/eci-run.sh`（**生命周期监督器**）

- `lib/heavy-offload.ts` 导出 `parseHeavyRequests(command)`、`evaluateHeavyCommand(command, ctx: { cwd: string; readGenerator: (cachePath: string) => string | null })`、`renderHeavyOffloadProjectionBlock()`。纯函数（**不 import fs**、不写盘、不采样）。
- 复用既有件、不造第二份分词器：`lib/commit-gate.ts` 的 `stripHeredocs` / `tokenizeCommand` / `splitCommandSegments` / `INTERPRETER_WRAPPERS`（均已导出）；**高置信重并行**判定复用 `lib/build-budget.ts::judgeRequest(req, { jobs: 1, cwd: ctx.cwd, readGenerator: ctx.readGenerator })`（`allow ⇒ 串行/轻型；block ⇒ 重并行`；`readGenerator` 由插件注入 —— 同 `plugins/build-gate.ts:21-25` 的 fs 读取实现）。`lib/build-budget.ts` 只增**只读纯谓词**导出 `isNonCompilingTarget(target: string): boolean`（零行为变更，回归 = `tests/build-budget.test.ts` 全绿；**不导出可变 `Set`**）。
- `parseHeavyRequests` 管线（**不复制私有 `scanJobFlags`**，语料见 V1/V2）：
  ① 用已导出 `stripHeredocs`/`tokenizeCommand`/`splitCommandSegments` 取原始段与段号，**自有的 query 集合**判放行（允许 `ninja -n`、`--show-only=json-v1`、`cargo test -- --list`；**不**把 `make -p` 当 query；命中即跳过该段）；
  ② 对非 query 段做**纯 token 规范化**：剥 `command`/`exec` 包装前缀；把 cargo 子命令归位（移走 `+<toolchain>` / `--manifest-path <p>` 等不影响 job 旗标的错位参数，**`-j`/`--jobs`/`--parallel` 原样保留**）；去掉会被旧 query 误滤的 `-p`/`--print-data-base`；
  ③ 规范化 token 逐个 shell 安全 quoting 拼成**单段合成命令串** → `parseBuildRequests(syntheticCmd)` 复用其 `scanJobFlags`/`target`/`buildDir`；返回的 `segment` 改回**原命令非空段序号** ⇒ 交给 `judgeRequest`。
- `scripts/eci-run.sh`（`100755`）**不是**纯 `exec` 转发，而是生命周期监督器（因为 `aliyun_sandbox.sh` 的 `cmd_run` 读共享 `latest.id`，多会话会互相取错实例）：
  - 每次调用 `SANDBOX_STATE_DIR=$(mktemp -d)` 隔离状态（脚本原生支持该变量）；从共享 `~/.local/state/aliyun-sandbox/imagecache.id` 读出缓存 id 并**显式** `--image-snapshot-id`（否则隔离后掉进 `AutoMatchImageCache`）；退出时清理临时目录；
  - v1 解析参数时**拒绝** `--reuse` / `--keep` / `start`（不支持复用/常驻）；
  - `RDDF_HEAVY_CPU` / `RDDF_HEAVY_MEM` 正整数校验（默认 4 / 8），bash 数组 + 引号拼装；设硬 wall-clock 超时（`RDDF_HEAVY_TIMEOUT`，默认 3600s）+ `INT/TERM/EXIT` trap，异常退出按隔离状态里的实例 id 调 `stop` 清理；
  - **退出码约定**：0–123 业务命令退出码透传；**124 = 超时**（stderr 首行 `heavy-run: timeout`）；**125 = 基建错误**（sandbox 脚本 / CLI / 凭据缺、创建失败、缓存失效；首行 `heavy-run: infra-error ...`）；**126 = 清理失败**（首行 `heavy-run: cleanup-error`，其后打出未确认删除的 `ContainerGroupId`，不静默洗成普通结果）；业务输出不透传为该首行（由 wrapper 控制退出时保证）；下游打印 `✅ 命令退出码：N`（N≠0）时追加一行 stderr 说明「远端命令非零退出，非脚本成功提示」；
  - 缺依赖（沙箱脚本 / CLI / 凭据）⇒ 非零退出 + stderr，**绝不回落本地执行**。
- **sanctioned 调用形态（token，绝对路径）**：
  `$HOME/.config/opencode/scripts/eci-run.sh --mount-nas --workdir <cwd> -- <cmd argv...>`
  （优先 argv 直传 → 下游逐参数 `printf '%q'` 免双层引号；含管道/重定向/多段 shell 语法时用 `-- bash -lc '<cmd>'` 或拆成单次构建调用，呼应「换目录用 shell 的 `workdir` 参数」）。

### D2 硬判据（策略 A：只拦**高置信重并行**形态；按 NAS 可见域约束）

入口集合 = build-budget 的六类构建入口（`cmake --build` / `make` / `gmake` / `ninja` / `cargo build|test` / `ctest`）。
**NAS 可见前缀** = `--mount-nas` 的 4 个挂载点（`/workspace/project`、`/home/ubuntu`、`/workspace/main`、`/workspace/low`）。目标路径**纯词法**判定：`p = path.resolve(ctx.cwd, targetDir)` —— `targetDir`：cmake 取 `buildDir`；`make`/`gmake`/`ninja` 取 `-C <dir>` 目录（若有）；`ctest` 取 `--test-dir <dir>` 目录（若有）；否则 `ctx.cwd`。若 `-C`/`--test-dir` 形态**解析不出** ⇒ 保守放行本地、不硬拦（**不与「取其目录」并存**：解析得出就按该目录判，解析不出才放行）。命中 = `p === root || p.startsWith(root + "/")`（**不用裸 `startsWith`**，防 `/home/ubuntu2` / `..` 误判）。`ctx.cwd` 由插件传 `input.workdir || process.cwd()`。

| 形态 | 判定 |
|---|---|
| 段首 `eci-run.sh` | 放行（已走沙箱） |
| 串行/轻型（`judgeRequest(jobs=1).allow`：`-j1`、裸 `make`、裸 `ctest`、**无 `-j` 的 Makefiles generator `cmake --build`** …） | 放行（留本地，继续受 build-budget 约束） |
| 高置信重并行（`judgeRequest(jobs=1)` 判 fail：裸 `ninja`、裸 `cargo build\|test`、无界 `-j`、`-jN (N>1)`、Ninja generator 的 `cmake --build`）**且** 目标路径 ∈ NAS 可见前缀 | **拒**（`heavy-gate:` 文案） |
| 同上但目标路径不在 NAS 可见域 | 放行（沙箱不可见 ⇒ 留本地） |
| query 旗标 / non-compiling 目标（`isNonCompilingTarget`，含 `--target=help` 等号形态） | 放行 |
| **同一段**前缀 `HEAVY_LOCAL=1`（含 `env HEAVY_LOCAL=1`；值恰为 `1` 才生效） | 放行（**有界兜底**：仅远端基建失败 / 已确认非 NAS 路径时用；带 `-j` 仍受 build-budget 约束，需 `nice -n 10` + build token / `-j1`） |
| 解释器内层 `bash -lc '…'` / 脚本文件内 / 人类终端 | **盲区**（不拦，免宣称） |

反例语料（必须进 V1/V2）：`HEAVY_LOCAL=1 true && ninja`（拒）、`echo HEAVY_LOCAL=1 && ninja`（拒）、`make -j8 HEAVY_LOCAL=1`（拒）、`HEAVY_LOCAL=0 make -j8`（拒）、`make -p -j8`（拒）、`ninja -n`（放行）、`--target=help`（放行）、`ctest --show-only=json-v1`（放行）、`cargo --manifest-path p build`（拒）、`cargo +nightly test`（拒）、`command make -j8` / `exec ninja`（拒）。

### D3 工具层门控 `plugins/heavy-gate.ts`

- `ctx.tool.hook("execute.before")`；只判 `event.tool === "shell"`，读 `input.command` 与 `input.workdir || process.cwd()`；向 `evaluateHeavyCommand` 注入 `cwd` 与 `readGenerator`（fs 读 `CMakeCache.txt`，同 build-gate 口径）；**只判不改写**（同 build-budget V10 / INV1）。
- 命中 ⇒ `throw new Error(block)`，文案**首行以字面 `heavy-gate:` 开头**（`startsWith("heavy-gate:")`，对齐 `tests/build-gate-plugin.test.ts:64`）。
- 文案自包含：违规段号 + 工具名 + **可照抄的 eci-run 命令** + 「沙箱内 `-j$(nproc)` 起，重 C++ 模板/链接按内存下调」+ 本地兜底（`HEAVY_LOCAL=1` + build token / `-j1` + `nice -n 10`）+ 盲区声明。文案生成规则：`<cwd>` 与 `<原 argv>` 每个元素经纯函数 `shellQuote`（单引号包裹、内部 `'` 转义）输出；**单段简单命令** → `--workdir <q(cwd)> -- <q(argv)...>`；**含复合 shell 操作符** → `-- bash -lc <shellQuote(完整原始命令串)>`（整串转义，不截段、**不用 `BuildRequest.raw`**）或提示拆单次 `workdir` 调用。
- 模块自身异常（hook 内调用抛错）⇒ **fail-open** + stderr 一行；**模块 import/语法失败** = 插件整体未加载（继承免宣称，交 V12 活体判据；不可 try/catch，V5 不覆盖它）。
- 宿主 env `RDDF_HEAVY_GATE=off` ⇒ 跳过（用户侧；agent 的 shell export 无效）。
- **与 `build-gate` 共存（不改 `plugins/build-gate.ts`）**：两 hook 都在 `execute.before`。`prompts/build.md` 改写（D4）规定：本意外派却先撞 `build-gate:` ⇒ **不要**先插 budget token 本地重跑，直接改用 `eci-run.sh`；单测对「heavy 先 / build 先」**两种 hook 顺序**都断言能收敛到合法命令（不靠一次实测）。
- **P2 前置门**：P1 必须先实测（同代表性构建）「本地 budget 构建」vs「`eci-run.sh` 端到端 p50/p95」、成功率、孤儿实例数；不达标**不启用** throw 门（只留 prompt 规则）。**实测结论（2027-01-02，`.rddf/reviews/heavy-offload-gate-measure.md`）：eci-run 端到端 p50 39.5s > 本地 p50 29.8s（1.33×）⇒ 量化门 NO-GO；用户签批接受 NO-GO、维持 P1 prompt-only ⇒ 本期不落 P2（`plugins/heavy-gate.ts` 不落盘）。**

### D4 提示侧：投影块 + `build.md` 改写

- **`AGENTS.md`** 新增一节「重任务走 ECI 沙箱」（所有 agent 注入面）+ 机读投影块 `<!-- heavy-offload:projection … -->`（`eci-run.sh` 绝对路径、token 模板、`HEAVY_LOCAL=1`、入口清单、NAS 前缀列表），由 `renderHeavyOffloadProjectionBlock()` 派生、`tests/config-guards.test.ts` 逐字比对（「纯函数 + 内存突变」范式）。
  规则节必须写明：本规则只改变**已获准执行任务**的运行位置，**不新增/不授予只读角色构建权限**；**`--mount-nas` 以 RW 挂 4 个 NAS（含 `/home/ubuntu` 凭据与工作区）⇒ 不是 ADR-0006 意义上的隔离沙箱，仅限可信项目构建，不得用于评测/不可信代码隔离**。
- **`prompts/build.md` 改写「构建并发纪律」段**（原「禁止 `-j$(nproc)`」段）：① build token / 禁止 `-j$(nproc)` **只约束本容器本地构建**；`eci-run.sh` 是受 sanction 的外派入口，**不是** `bash -c` 绕过；② 外派意图先撞 `build-gate:` 的出路（见 D3）；③ 沙箱内 `-j$(nproc)` 起，重 C++ 模板/链接按远端内存下调；④ 规模判据（任务类型举例，见 D5）。
- **`prompts/build.md` §verifier 产出契约（P1 同批，两处分开写）**：
  - 「工具层拒判是第五类（Tool.Error，无退出码）」bullet **只加 `heavy-gate:`**：动作 = 按文案改走 `eci-run.sh` 外派重跑；不属命令失败、禁止 `ac-fail`；这次改写重跑不算改实现、不消耗实现修复轮次；
  - **环境/基建不可用分类处另加一条（不塞进第五类 bullet）**：命令调用了 `eci-run.sh` 且以其包装器保留码 **124/125/126** 退出并带对应 stderr 签名时 ⇒ 直接判 `blocked`、**禁止 `ac-fail`**、**不做本地/远端基线对照**（避免为外派基建故障再起沙箱/再撞 `heavy-gate`）。

### D5 范围与非目标（v1 诚实边界）

- **v1 硬门只覆盖六类构建入口的高置信重并行形态**（D2）。训练 / 大目录打包 / 全量测试 runner（`bun test` / `pytest`）**不进硬门** ⇒ 只进 prompt 判据 + 复盘指标（P1 记录外派/本地比例）。
- **prompt 规模判据**（不可静态判，只写规则）：走沙箱 —— 预计 >60s / ≥2 核持续 / >2 GiB 内存 / 全量测试 / 训练 / 打包已知大目录（**不写 `du -sh` 门槛**，别让 agent 先递归 `du` NAS）。留本地白名单：`grep`/读文件、`git` 操作、单文件 lint、单测（<10s）、交互 TTY、依赖本容器本地盘/状态（opencode 自身、`/tmp` 中间件）。
- **不防绕过**（`ADR-role-aware-permissions` D5）：`bash -lc` 内层、脚本文件里、人类终端、IDE、`command`/`exec` 之外的动态形态（`xargs` 等）均不拦；无 GPU（本容器与沙箱都无 GPU）；不自动改写命令；不做排队/预留/跨会话调度。
- 共享 NAS：**同一构建目录不要两个沙箱并行写**；v1 无 `--reuse`。镜像 tag 重推后需重建缓存（匹配按仓库+版本）。

### D6 状态、费用与信任边界

- 每次调用隔离 `SANDBOX_STATE_DIR`；共享面仅**只读** `~/.local/state/aliyun-sandbox/imagecache.id`（不复用/不写 `latest.id`）；门控零写盘。
- 费用：手动 Flash 缓存每实例挂 30GiB ESSD PL1 按量盘（随实例释放停止计费）+ 少量快照存储费；余额不足 `InsufficientBalance`。
- **信任边界**：`--mount-nas` RW 挂 4 个 NAS（含 `/home/ubuntu` 凭据/工作区）⇒ 本通道**不是**隔离沙箱（不是 `ADR-0006` 的评分器不可达边界），仅用于可信项目构建。

### D7 失败语义

| 情形 | 行为 |
|---|---|
| `eci-run.sh` 缺 sandbox 脚本 / CLI / 凭据 | 非零退出（125）+ stderr，**不回落本地** |
| 沙箱创建失败 / 余额不足 / `imagecache.id` 失效 | 退出 125 + `heavy-run: infra-error ...`（文案含恢复指引：`warm-cache --flash`） |
| 业务命令非零 / 超时 | 退出码透传 / 124；trap 负责清理 |
| 清理失败（`DeleteContainerGroup` 未确认） | 退出 126 + stderr 打出未确认删除的 `ContainerGroupId`（`cmd_stop` 只发一次请求不轮询 ⇒ 确认须另应轮询 `DescribeContainerGroups`） |
| 门控模块自身异常（hook 内） | fail-open + stderr 一行 |
| 插件未加载 / import 失败 | 免宣称；V12 活体判据（`/api/plugin` 的 `active`；⚠ 旧 generation 仍可能报 `active`，故 V12 不等价于「生效」⇒ 另须 V3 实跑拒判） |
| `RDDF_HEAVY_GATE=off`（宿主 env） | 门控跳过（用户侧） |

### D8 落点、分期与 L2 登记

- **P1**：`lib/heavy-offload.ts`；`lib/build-budget.ts`（仅增 `isNonCompilingTarget` 导出）；`scripts/eci-run.sh`；`AGENTS.md` 节 + 投影块；`prompts/build.md` 段改写 + verifier 契约 bullet；`tests/heavy-offload.test.ts`；`tests/config-guards.test.ts`（投影守卫 + `EXPECTED.lib` 增 `heavy-offload.ts`）；`docs/CHANGELOG.md` 一条；**P1 实测矩阵（V6）+ 与本地对比测量**。
- **P2**：`plugins/heavy-gate.ts`（落盘即被宿主加载 ⇒ 须 `git add` 同批，`tests/plugins-tracked.test.ts` 会拦）+ `tests/heavy-gate-plugin.test.ts`（V3/V4/V5/V7/V10/V12）+ doctor 活体断言。
- **范围含 `.rddf/rollback/**` 与 `lib/build-budget.ts`**（L2 登记，`ADR-rollback-manifest-enforcement`）：
  - **ADR 保持未提交 Draft**，直到 builder 在实现批首步把 `declared` registry 条目与**本 ADR 放进同一个原子 commit** 落库（architect 写集不含 `.rddf/rollback` ⇒ 尝试 edit 被 role-gate 拒；**不存在**「ADR 已落库但 registry 后补」的提交态）。`declared` 条目：`mechanism=heavy-offload-gate`、`adr_primary=docs/adr/ADR-heavy-offload-gate.md`、`state=declared`、**`watch[]` 只列 P1 同批落地路径**（`lib/heavy-offload.ts`、`scripts/eci-run.sh`、`tests/heavy-offload.test.ts` —— 不含 P2 `plugins/heavy-gate.ts`，否则 `declared` 的 M4 / `proving` 的 M7 必红）、`notes` 记本 ADR 与后续迁移。
  - P1 落地同批：写清单 `.rddf/rollback/heavy-offload-gate.json` + registry 填 `manifest_ref` 与 `proving_debt`（M10 bootstrap 形状）→ `declared → proving`（此时初始 `watch` 全部存在）→ 隔离副本 drill → 回填 `last_drill` → `active`。
  - P2 获 P1 测量放行后：同批把 `plugins/heavy-gate.ts` 与 P2 专属测试加入 `watch[]` / 清单的 `delete[]`/`edits[]`，撤 `last_drill` 退 `proving` → drill → `active`；P2 永不落地则 P1 的 `active` 条目自然完备。⚠ `proving_debt.kind` 按 M10 定性：`bootstrap` 仅当期（`since` ≥ 当期评审日）⇒ 跨评审周期须改挂长期债并按当期评审名单登记。
  - ⚠ `prompts/build.md` 段改写会影响 `.rddf/rollback/pending/build-concurrency-budget.md` 的债注记（同批更新，不新增清单）。
- 可能牵动 `tests/rollback-manifests.test.ts` 的 `find_count` pin（build-budget 先例）⇒ 实测调整，不预设。

## 选项对比表

| 方案 | 结论 | 理由 |
|---|---|---|
| ① 只写 prompt 规则，不做门控 | **部分采纳** | 规模判据不可静态判必须靠它；纯散文会漂（build-budget 选项⑦先例）；高置信重并行仍上门 |
| ② `opencode.jsonc` shell glob deny（`*make*`） | **否** | 字面串匹配误伤（`echo make` / `grep make`）+ 无诊断 |
| ③ 门控只 warn 不 block | **否** | warn 会被忽略；`ask` 在非交互 = 硬拒且无诊断 |
| ④ 门控 throw + 照抄 `eci-run.sh` token（D1–D3） | **采纳** | 对齐 build-gate；诊断自包含；有界兜底 `HEAVY_LOCAL=1`；单一真源 + 投影派生守卫 |
| ⑤ 门控自动把命令改写为 `eci-run.sh …` | **否** | 违反「只判不改写载荷」（build-budget V10）；复合/管道改写是新 bug 面 |
| ⑥ 合并进 build-gate 一个插件 | **本期否** | 边界「不改 `plugins/build-gate.ts`」；若放宽，单个协调 hook 内先判外派、再判本地预算在结构上更优（留给下一裁决） |
| ⑦ 改 `~/my-docker-env/aliyun_sandbox.sh::cmd_run` 修 id 捕获 | **本期否** | 范围边界 = 外部脚本不动；改法更干净（`--out` 已存在）但由 `eci-run.sh` 隔离状态 + 监督器替代（代价：wrapper 较重） |
| ⑧ 缺依赖/远端失败时回落本地执行 | **否** | 静默改执行位置（隔离语义/产物落点不同）⇒ 保非零退出；本地兜底走显式 `HEAVY_LOCAL=1` |
| ⑨ 取消 `HEAVY_LOCAL=1`，只留宿主侧开关 | **否** | 远端余额/凭据/工具链缺失时需带内逃生口（同 build-budget 保留 `-j1`）；正确解是精确解析 + 缩小推荐场景 + 有界并发 |
| ⑩ 把 `pytest`/`bun test` 全量无差别纳入硬门 | **否** | 误伤面大；折中 = v1 只做构建入口（D5 已知残留 + 复盘指标） |

## 后果 / 代价

**正面**
- 高置信重并行构建默认移出 4C/16G 容器（沙箱独立规格）；命中 Flash 缓存 ~20s 到 Running、用完销毁；
- 判据可点数、诊断自包含；投影块 + 守卫防漂；单一真源 + 语料表测试；
- 门控零状态；`eci-run.sh` 生命周期有 trap/超时/机读退出码 ⇒ 不留下静默孤儿实例。

**负面**
- 只拦重并行形态 ⇒ 串行小构建仍本地（符合 D5 白名单，但也意味着「>60s 的串行构建」只能靠 prompt 判据兜）；
- 每实例挂 30GiB ESSD PL1 按量盘（手动缓存）有成本；余额不足 `InsufficientBalance`；
- 沙箱端到端成本含 NAS 就绪与轮询 ⇒ 具体阈值以 P1 实测为准（见下风险表）；
- 共享 NAS 并发需人工纪律（同一构建目录一次一个沙箱）；
- `eci-run.sh` 比「一行 exec」重（隔离状态 + trap + 退出码映射）。

**风险**

| 风险 | 缓解 |
|---|---|
| 解析误伤/漏拦（`echo "make"`、`git log --grep ninja`、`make -p`、`--target=help`、`cargo --manifest-path`） | tokenizer + 段首判入口 + 语料表驱动单测（V1/V2 含反例） |
| 与 build-gate 两跳体验差 | `prompts/build.md` 改写（D4）+ 双顺序收敛测试（V7） |
| 插件加载失败 ⇒ 门禁静默消失 / 旧 generation 报 `active` | 免宣称 + V3 实跑拒判 + V12 活体判据（不单独作生效证据） |
| 投影块漂移 | `renderHeavyOffloadProjectionBlock()` 派生 + 守卫逐字比对（V8） |
| P2 门槛不过（远端并不快） | P1 实测（V6 + 对比）未达标 ⇒ 不启用 throw 门 |
| 新 ADR 破 M1 | ADR 保持未提交 Draft；builder 实现批首步把 `declared` registry 条目与 ADR 放进**同一原子 commit**（D8）；工作树瞬时红不进入任何提交 |
| `find_count` pin 牵动 | P1 验收先跑全量 tests，实测调整 |

**回滚（两层）**：
- **P2 门控单独关闭（V11 测这条）**：优先宿主 env `RDDF_HEAVY_GATE=off`；文件级 = 删 `plugins/heavy-gate.ts` + `tests/heavy-gate-plugin.test.ts`（及 P2 doctor 专属断言），**保留** P1 的 `AGENTS.md` 投影块、`prompts/build.md` 本地构建段与 P1 lib/script/测试（即回到「只留 prompt 规则」态）⇒ `bun test tests/` 全绿且相对改动前基线用例集零减少；`heavy-gate:` verifier 子句保留为无害条目（同批不撤）。⚠ 热加载是否立即生效须实测（同 build-gate V8 口径）。
- **全机制回滚**：删 `plugins/heavy-gate.ts`、`lib/heavy-offload.ts`、`scripts/eci-run.sh`、`tests/heavy-offload.test.ts`、`tests/heavy-gate-plugin.test.ts`；撤 `tests/config-guards.test.ts` 的投影守卫 describe 与 `EXPECTED.lib` 的 `"heavy-offload.ts"` 项（防 `gone` 红）；还原 `AGENTS.md` 节+投影、`prompts/build.md` 两处、`docs/CHANGELOG.md` 条目；`isNonCompilingTarget` 若保留 ⇒ 登记为「零行为保留项」，否则同步删并改 `lib/build-budget.ts` 与 V9 期望；最后按 L2 `retire[]` 退役 registry 条目并删清单。门控零写盘无需清理。

## Verification（可勾选验收判据，前瞻；[P1]/[P2] 为阶段标签）

**分期状态（2027-01-02）**：P1 条目已全部落地并验收 PASS（AC1–AC10；change `openspec/changes/archive/2027-01-02-heavy-offload-gate/`）；**P2 条目按 AC9 量化门 NO-GO + 用户签批 2027-01-02 不实施**（不属本次验收范围，保留作将来另案参考）⇒ 本 ADR 最终态 = P1 prompt-only。

- [P1] **V1 拒判语料**（纯函数，逐条断言 `startsWith("heavy-gate:")`）：裸 `ninja`、`make -j8`、`gmake -j8`、`cmake --build build`（Ninja cache 夹具）、`cargo build`、`cargo test`、`ctest -j8`、`nice -n 10 ninja`、`make -p -j8`、`cargo --manifest-path p build`、`cargo +nightly test`、`command make -j8`、`exec ninja`、`HEAVY_LOCAL=1 true && ninja`、`echo HEAVY_LOCAL=1 && ninja`、`make -j8 HEAVY_LOCAL=1`、`HEAVY_LOCAL=0 make -j8`。
- [P1] **V2 放行语料（不得误伤）**：裸 `make`、裸 `ctest`、`make -j1`、`ctest -j1`、`cmake --build d`（Unix Makefiles cache / 无 cache）、`cmake --build d --target help`、`cmake --build d --target=help`（**这两条在 Ninja cache 夹具上断言**，`readGenerator` 内存注入返回 Ninja —— 不得经「无 cache 旁路」侥幸通过）、`make --version`、`ninja --version`、`ninja -n`、`ninja -t targets`、`ctest -N`、`ctest --show-only=json-v1`、`make -n`、`cargo test -- --list`、`echo "make"`、`git log --grep ninja`、`grep -r ninja .`、`bun test`、`eci-run.sh --mount-nas -- make`、`eci-run.sh --mount-nas --workdir <cwd> -- make -j8`（argv 直传 sanctioned 形态）、`HEAVY_LOCAL=1 make -j8`（带内兜底；但 `-j8` 仍被 build-gate 拒）、`env HEAVY_LOCAL=1 ninja`、`ctx.cwd="/tmp/x"` 的 `ninja`（非 NAS 路径）、`ctx.cwd="/home/ubuntu"` + `make -C /tmp/x -j8`（目标路径不在 NAS ⇒ 放行）、`ctx.cwd="/tmp/x"` + `make -C /home/ubuntu/b -j8`（目标路径在 NAS ⇒ 拒，钉死 `-C` 语义）。**另**：诊断串 round-trip 断言 —— 诊断文本过 `tokenizeCommand` 后 `--` 之后的 token 值序列 == 原 argv（覆盖空格、`'`、`$`），不落盘不执行；`readGenerator` 以内存注入提供 Ninja / Unix Makefiles / 无 cache 三种返回（不真读盘）。
- [P1] **V6 `eci-run.sh` 真实沙箱矩阵**（`--cpu 2 --mem 4` 等）：① `--mount-nas --workdir` 下 `pwd` 与仓内哨兵可读、远端写产物本地可见；② `cmake/ninja/make/ctest` 在沙箱存在；③ 含空格/单引号/`$` 的 argv 原样传递；④ 退出码（如 42）透传；⑤ 两个并发 `eci-run.sh` 拿不同实例 id、互不停止对方；⑥ 运行中 SIGTERM / 超时（124）后无残留实例（轮询 `DescribeContainerGroups` 确认删除，**不假设** `DeleteContainerGroup` 同步完成）；⑦ 缺凭据/缺脚本 ⇒ 非零退出（125）且本地哨兵命令未执行；⑧ `imagecache.id` 失效 ⇒ 退出 125 + 文案含恢复指引。**同批记录**「本地 budget 构建 vs eci-run 端到端（p50/p95）」对比数据（P2 前置门）。
- [P1] **V8 投影守卫判别力**：改漂渲染输出/投影块 ⇒ `bun test tests/config-guards.test.ts` 红、还原 ⇒ 绿（纯函数 + 内存突变）。
- [P1] **V9 真源在场与可执行位**：`git ls-files -s scripts/eci-run.sh` = `100755`；`lib/heavy-offload.ts` 导出 `parseHeavyRequests` / `evaluateHeavyCommand` / `renderHeavyOffloadProjectionBlock`；`lib/build-budget.ts` 导出 `isNonCompilingTarget`；`tests/build-budget.test.ts` 全绿（零行为回归）。
- [P1] **V13 verifier 契约接线**：`prompts/build.md` 的「工具层拒判是第五类（Tool.Error，无退出码）」bullet 只加 `heavy-gate:`（保留既有 `build-gate:`）；环境/基建不可用分类处另加一条：`eci-run.sh` 保留码 124/125/126 + stderr 首行签名 ⇒ 直接 `blocked`、禁止 `ac-fail` 且**不做基线对照**。
- [P2] **V3 门控真实生效**：新会话发裸 `ninja`（NAS 路径内），取工具层被拒**原文**（`startsWith("heavy-gate:")` + eci-run 路径）。
- [P2] **V4 不改写载荷**：`tests/heavy-gate-plugin.test.ts` 断言 `event.input.command` 原文逐字不变。
- [P2] **V5 fail-open（仅 hook 内）**：注入模块抛错 ⇒ 放行 + stderr 一行（**不**覆盖 import 失败 —— 那属 V12/V3）。
- [P2] **V7 两门共存与双顺序**：`make -j8` 仍被 build-gate 拒；`eci-run.sh … bash -lc 'make -j$(nproc)'` 两门均放行；hook 顺序（heavy→build / build→heavy）两用例断言能收敛到合法命令。
- [P2] **V10 盲区如实**：`bash -lc 'ninja'`、`/tmp` 下 `ninja` 不拦（盲区/非 NAS 声明，不算失败）。
- [P2] **V11 回滚（P2 门控单独关闭）**：删 `plugins/heavy-gate.ts` + `tests/heavy-gate-plugin.test.ts`（保留 P1 AGENTS 投影 / build.md 本地段 / lib / script / 测试）⇒ 相对**改动前基线**既有用例集零减少且 `bun test tests/` 全绿（全机制回滚步骤见 §回滚 第二层）。
- [P2] **V12 活体在场性**：doctor 形态断言宿主 `/api/plugin` 里 `heavy-gate` 状态 `active`（复用 commit-gate-doctor 口径；**不作为生效证据** —— 旧 generation 也会报 active）。
