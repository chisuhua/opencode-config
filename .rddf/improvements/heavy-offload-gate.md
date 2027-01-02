---
状态: "✅ 已完成并归档（2027-01-02）· P1 落地并验收 PASS（AC1–AC10）· P2 = NO-GO（AC9 量化门 + 用户签批 2027-01-02 ⇒ 不落 plugins/heavy-gate.ts）· change 已归档至 openspec/changes/archive/2027-01-02-heavy-offload-gate/"
优先级: P1
revision_count: 0
---

# improvement: heavy-offload-gate — 重任务外派门（耗 CPU/内存任务经 ECI 沙箱执行）

> 5 段草稿（Why / What Changes / Acceptance / Capabilities / Impact）。planner 产出（**内置流程**：`.rddf/state/.arch-handoff.json` 已就位（2027-01-02，adr_count=29），但本仓无 `.rddf/roadmap.md` 的 `主题` 列 ⇒ `add-improve` HARD-GATE（`**主题**` 匹配 roadmap Theme 列）不可满足 ⇒ 按工件归属规则第 3 条走内置流程，同既有登记）。
> 决策依据：`docs/adr/ADR-heavy-offload-gate.md`（**Proposed**，2027-01-02；双审：oracle 2 轮 + critic `APPROVE_WITH_CONDITIONS` 无 BLOCKER；审稿记录 `.rddf/reviews/ADR-heavy-offload-gate.md`）
> 主题文档：`docs/architecture/heavy-offload-gate.md` ｜ 关联 change：`openspec/changes/archive/2027-01-02-heavy-offload-gate/`（已归档）
> 归属：**builder**（实现 + 测试 + 回滚清单/drill + registry 条目）；proposal 由 **rdd-builder P0** 创建（planner 不手写 `openspec/changes/**`）。
> 治理面：`AGENTS.md` · `prompts/build.md` · `plugins/heavy-gate.ts` · `lib/**` · `tests/config-guards.test.ts` 断言增删 ⇒ **oracle → critic 必审**（治理面作用域表）。

## metis 结论（2027-01-02，planner 侧固定审稿人，1 轮；材料非判据）

已采纳并落进本文：① 拆 AC8 为逐 V 项 checkbox，把拒例（`ctx.cwd="/tmp/x"` + `make -C /home/ubuntu/b -j8` **拒**）从 AC2 移到 AC1；② 钉死 `eci-run.sh` CLI 契约（W2）与三个导出函数的返回类型（W1）；③ 补 P2 前置量化门 + P1 实测落点（AC9）；④ 补 W2 契约 AC（AC7）、W4 文案断言 AC（AC6）、收尾工件 AC（AC10）、L2 登记 AC（AC8）、`RDDF_HEAVY_GATE=off` + `HEAVY_LOCAL` 精确语法（AC2）；⑤ 边界补语料（业务退出码 124/125/126 无 stderr 签名 ⇒ 透传；`SIGKILL`/宿主崩溃留孤儿=声明残留；多 `-C` 取最后一个；`cmake --build --parallel=8` / `-- -j8`；`HEAVY_LOCAL=1 nice ninja`）；⑥ W1 加防膨胀条文（规范化只允许白名单变换，不新增启发式分支；特例全部钉语料表）；⑦ P1 批**禁止创建** `plugins/heavy-gate.ts`（即使空文件 —— 落盘即被宿主加载）；⑧ Why 补 traceability（用户原话「按这个改 aliyun_sandbox.sh」→ ADR 选项⑦ 改为外部包装 `eci-run.sh`，不改外部脚本内部）。
未采纳（记「另案/不做」）：把训练/打包/全量测试 runner 纳入硬门；新增独立 doctor 模块；`HEAVY_LOCAL='1'` 引号形态（只认 unquoted 字面）。

## Why

本容器是阿里云 ECI 实例（4C/16G，可用内存 ~7G，常驻 ~10 个会话）。耗 CPU/内存的动作（构建/编译、全量测试、训练、打包大目录）在本容器直接跑会吃满 4 核并与常驻会话/工具调用争抢。已有 `ADR-build-concurrency-budget` 只在**本容器内限并发**（`-j` token / `build-gate`），**不能把负载移出容器**。
用户目录已有沙箱脚本 `~/my-docker-env/aliyun_sandbox.sh`（`warm-cache` 预建 Flash 镜像缓存、`run` 起新 ECI 实例执行并销毁；实测命中 Ready 缓存 创建→Running ~20s；无缓存拉镜像 ~3m19s），但**无规则、无门控** —— 靠人提醒才用。
**缺口**：(a) 无可点数判据 + 调用形态进 prompt；(b) 无工具层门控；(c) 与 `build-gate` 共存关系未定。**traceability**：用户原话「按这个改 aliyun_sandbox.sh」→ ADR 选项⑦ 否决直接改外部脚本（范围边界），改为外部包装 `eci-run.sh`（隔离状态 + 生命周期监督），原诉求由该路径满足。

## What Changes

- **W1 单一真源 `lib/heavy-offload.ts`（纯函数，不 import fs / 不写盘 / 不采样）**：
  - 导出：`parseHeavyRequests(command: string): BuildRequest[]`（元素复用 `lib/build-budget.ts` 的 `BuildRequest`，`segment` 为**原命令非空段序号**）· `evaluateHeavyCommand(command, ctx: { cwd: string; readGenerator: (cachePath: string) => string | null }): { block: string | null; requests: BuildRequest[] }`（`block` 首行 `heavy-gate:` 或 null）· `renderHeavyOffloadProjectionBlock(): string`；
  - 复用已导出分词件（`lib/commit-gate.ts`: `stripHeredocs`/`tokenizeCommand`/`splitCommandSegments`/`INTERPRETER_WRAPPERS`）；重并行判定复用 `lib/build-budget.ts::judgeRequest(req, { jobs: 1, cwd, readGenerator })`；`lib/build-budget.ts` 仅增**只读纯谓词**导出 `isNonCompilingTarget(target: string): boolean`（零行为变更；不导出可变 `Set`）；
  - `parseHeavyRequests` 管线：已导出分词/切段 → 自有 query 集合判放行（允许 `ninja -n`、`--show-only=json-v1`、`cargo test -- --list`；**不**把 `make -p` 当 query）→ **纯 token 规范化（白名单变换，禁新增启发式分支）**：剥 `command`/`exec`；cargo 子命令归位并移走 `+<toolchain>`/`--manifest-path <p>` 等错位参数，**`-j`/`--jobs`/`--parallel` 原样保留**；去掉会被旧 query 误滤的 `-p`/`--print-data-base` → shell quoting 拼**单段合成串**喂 `parseBuildRequests(syntheticCmd)` 复用其 `scanJobFlags`/`target`/`buildDir` → `segment` 改回原段号；
  - 判据（策略 A）：重并行（`judgeRequest(jobs=1)` fail）**且**目标路径 ∈ NAS 可见前缀（`p = path.resolve(ctx.cwd, targetDir)`；`targetDir`：cmake→`buildDir`；`make`/`gmake`/`ninja`→`-C` 目录（多个取**最后一个**）；`ctest`→`--test-dir`；否则 `ctx.cwd`；解析不出 ⇒ 保守放行本地；命中 `p === root || p.startsWith(root + "/")`）⇒ 拒；串行/轻型、非 NAS 路径、query/`isNonCompilingTarget`、**同段前缀** `HEAVY_LOCAL=1`（unquoted 字面，含 `env HEAVY_LOCAL=1`；值恰 `1`；`HEAVY_LOCAL='1'` / `HEAVY_LOCAL=0` / 子段中出现均不认）、段首 `eci-run.sh` ⇒ 放行。
  - 语料钉在测试（W5）：特例清单**不得**在实现里散落成 if（未覆盖语料 ⇒ 显式跳过 + 补语料）。
- **W2 `scripts/eci-run.sh`（`100755`，生命周期监督器）**：
  - **CLI 契约**：接受 `--mount-nas`、`--workdir <dir>`（可省，缺省不设）、`--cpu <N>`、`--mem <G>`（正整数，缺省取 `RDDF_HEAVY_CPU`/`RDDF_HEAVY_MEM` 默认 4/8）、`--` 后为命令 argv；**拒绝** `--reuse`/`--keep`/`start`/未知 flag ⇒ 退出 125 + stderr；env 非法值（`0`/`abc`/负数）⇒ 退出 125；`--workdir` 相对路径按 `path.resolve(process.cwd(), …)` 归一，`~` 不展开（不匹配 NAS 前缀 ⇒ 本地放行）；
  - 每次调用 `SANDBOX_STATE_DIR=$(mktemp -d)` 隔离状态；从共享 `~/.local/state/aliyun-sandbox/imagecache.id` 读缓存 id 并**显式** `--image-snapshot-id`（**不写**共享 `latest.id`）；退出清理临时目录；
  - 硬 wall-clock 超时（`RDDF_HEAVY_TIMEOUT`，默认 3600s）+ `INT/TERM/EXIT` trap；异常退出按隔离状态实例 id 调 `stop` 清理；`SIGKILL`/宿主崩溃 ⇒ 声明残留（可能留孤儿，需人工 `stop`）；
  - **退出码 + stderr 首行签名**：0–123 业务透传；124 `heavy-run: timeout`；125 `heavy-run: infra-error …`（缺 sandbox 脚本/CLI/凭据、创建失败、`imagecache.id` 失效）；126 `heavy-run: cleanup-error` + 打出未确认删除的 `ContainerGroupId`；**业务命令自己退出 124/125/126 且无 `heavy-run:` 首行签名 ⇒ 按透传处理（签名优先）**；下游打印非零 `✅ 命令退出码：N` 时追加一行 stderr 说明；缺依赖**绝不回落本地执行**。
- **W3 `plugins/heavy-gate.ts`（`execute.before` 门控；P2 才创建 —— P1 批禁止创建该文件，即使空文件）**：
  - 只判 `event.tool === "shell"`；读 `input.command` 与 `input.workdir || process.cwd()`；注入 `cwd`（相对 workdir 先 `path.resolve(process.cwd(), …)`）+ `readGenerator`（fs 读 `CMakeCache.txt`，同 build-gate 口径）；**只判不改写**；空命令/分词异常显式放行；
  - 命中 ⇒ `throw new Error(block)`，首行 `heavy-gate:`；文案自包含：段号 + 工具名 + 可照抄 eci-run 命令（`<cwd>`/`<原 argv>` 逐元素 `shellQuote`；复合 shell 语法用 `-- bash -lc <shellQuote(完整原串)>` 或提示拆单次 `workdir` 调用）+ 「沙箱内 `-j$(nproc)` 起、重 C++ 模板/链接按远端内存下调」+ 本地兜底（`HEAVY_LOCAL=1` + build token / `-j1` + `nice -n 10`）+ 盲区声明；
  - hook 内调用异常 ⇒ fail-open + stderr 一行；import 失败 = 插件未加载（免宣称）；`RDDF_HEAVY_GATE=off` ⇒ 跳过；与 build-gate 共存（不改 `plugins/build-gate.ts`）；hook 顺序（heavy→build / build→heavy）双用例收敛。
- **W4 提示侧**：`AGENTS.md` 新增「重任务走 ECI 沙箱」节 + 机读投影块 `<!-- heavy-offload:projection … -->`（`eci-run.sh` 绝对路径、token 模板、`HEAVY_LOCAL=1`、入口清单、NAS 前缀列表、规模判据）；写明「只改变已获准执行任务的运行位置、不授予只读角色构建权限」「`--mount-nas` RW 4 NAS 非隔离沙箱、仅可信项目构建」。`prompts/build.md`：改写「构建并发纪律」段（build token 仅本地 / `eci-run.sh` sanctioned / 先撞 `build-gate:` 直接改 eci-run / 沙箱内 `-j$(nproc)`+内存下调 / 规模判据举例）；§verifier 产出契约两处（第五类 Tool.Error bullet **加** `heavy-gate:`（不删既有 `build-gate:`）；**环境/基建不可用分类处单列**：`eci-run.sh` 124/125/126 + stderr 首行签名 ⇒ `blocked`、禁止 `ac-fail`、不做基线对照；并同步「环境信号只有四类」的措辞）。
- **W5 测试/守卫**：`tests/heavy-offload.test.ts`（V1/V2 + round-trip + `readGenerator` 内存注入）；`tests/config-guards.test.ts` 投影守卫 + `EXPECTED.lib` 增 `heavy-offload.ts`；P2 `tests/heavy-gate-plugin.test.ts`。
- **W6 L2 登记 + 实测**：ADR 保持未提交 Draft，builder 实现批首步把 `.rddf/rollback/registry.json` 的 `heavy-offload-gate` 条目（`state=declared`，`watch[]` **只列 P1 路径**：`lib/heavy-offload.ts`、`scripts/eci-run.sh`、`tests/heavy-offload.test.ts`）与 ADR 放进**同一原子 commit**；P1 落地同批写清单 `.rddf/rollback/heavy-offload-gate.json` + `manifest_ref`/`proving_debt`（M10 bootstrap）→ `declared → proving` → 隔离副本 drill → `active`；P1 实测（AC9）落盘报告。

## 关键场景

- **GIVEN** agent 在 NAS 可见路径（如 `/workspace/project/X`）执行 `ninja` 或 `make -j8`，**WHEN** shell 工具门控判定为高置信重并行，**THEN** 被拒且诊断首行 `heavy-gate:`、给出可照抄的 `eci-run.sh --mount-nas --workdir <cwd> -- <cmd argv>`。
- **GIVEN** 同一命令改用 `eci-run.sh … -- make -j$(nproc)`，**WHEN** 两门（heavy-gate / build-gate）判定，**THEN** 均放行（段首 `eci-run.sh` ∩ 内层引号 token）。
- **GIVEN** 串行/轻型形态（裸 `make`、`-j1`、非 NAS 路径 `/tmp` 的 `ninja`、`make --version`、`--target=help`），**WHEN** 门控判定，**THEN** 放行留本地（继续受 build-budget 约束）。
- **GIVEN** 远端基建失败（缺凭据/缺脚本/`imagecache.id` 失效/超时），**WHEN** `eci-run.sh` 退出 124/125/126，**THEN** 不回落本地执行、stderr 首行签名 `heavy-run: …`；verifier 归 `blocked` 且不做基线对照。
- **GIVEN** 调用完成，**WHEN** `eci-run.sh` 正常/异常结束，**THEN** 隔离状态目录清理、实例被 stop（不写共享 `latest.id`；`SIGKILL`/宿主崩溃除外=声明残留）。

## Acceptance

**P1（本 change 主体）**

- [ ] **AC1 · V1 拒判语料** `bun test tests/heavy-offload.test.ts`：裸 `ninja`、`make -j8`、`gmake -j8`、`cmake --build build`（Ninja cache 夹具）、`cargo build`、`cargo test`、`ctest -j8`、`nice -n 10 ninja`、`make -p -j8`、`cargo --manifest-path p build`、`cargo +nightly test`、`command make -j8`、`exec ninja`、`HEAVY_LOCAL=1 true && ninja`、`echo HEAVY_LOCAL=1 && ninja`、`make -j8 HEAVY_LOCAL=1`、`HEAVY_LOCAL=0 make -j8`、`HEAVY_LOCAL='1' make -j8`、`ctx.cwd="/tmp/x"` + `make -C /home/ubuntu/b -j8`（目标在 NAS ⇒ 拒）逐条 `evaluateHeavyCommand(...).block` 非 null 且 `startsWith("heavy-gate:")`。
- [ ] **AC2 · V2 放行语料** 裸 `make`、裸 `ctest`、`make -j1`、`ctest -j1`、`cmake --build d`（Unix Makefiles / 无 cache）、`cmake --build d --target help`、`cmake --build d --target=help`（**Ninja cache 夹具**，`readGenerator` 内存注入）、`--parallel=8` / `-- -j8` 语料、`make --version`、`ninja --version`、`ninja -n`、`ninja -t targets`、`ctest -N`、`ctest --show-only=json-v1`、`make -n`、`cargo test -- --list`、`echo "make"`、`git log --grep ninja`、`grep -r ninja .`、`bun test`、`eci-run.sh --mount-nas -- make`、`eci-run.sh --mount-nas --workdir <cwd> -- make -j8`、`HEAVY_LOCAL=1 make -j8`、`HEAVY_LOCAL=1 nice ninja`、`env HEAVY_LOCAL=1 ninja`、`ctx.cwd="/tmp/x"` 的 `ninja`、`ctx.cwd="/home/ubuntu"` + `make -C /tmp/x -j8` → `block === null`；另加诊断串 round-trip（`tokenizeCommand` 后 `--` 之后 token 值 == 原 argv，覆盖空格/`'`/`$`）。
- [ ] **AC3 · V6 真实沙箱矩阵** `eci-run.sh --cpu 2 --mem 4`：① `--mount-nas --workdir` 下 `pwd` 与仓内哨兵可读、远端写产物本地可见；② `cmake/ninja/make/ctest` 在沙箱存在；③ 含空格/单引号/`$` 的 argv 原样传递；④ 退出码 42 透传；⑤ 两个并发 `eci-run.sh` 拿不同实例 id、互不停止对方；⑥ SIGTERM / 超时（124）后无残留（轮询 `DescribeContainerGroups` 确认删除），且 stderr 首行 `heavy-run: timeout`；⑦ 缺凭据/缺脚本 ⇒ 退出 125 且本地哨兵命令未执行；⑧ `imagecache.id` 失效 ⇒ 退出 125 + 文案含恢复指引。
- [ ] **AC4 · V8 投影守卫**：`tests/config-guards.test.ts` 的投影派生用例（纯函数 + 内存突变，不落盘改活文档）；改漂 `renderHeavyOffloadProjectionBlock()` 输出 ⇒ `bun test tests/config-guards.test.ts` 红、还原 ⇒ 绿。
- [ ] **AC5 · V9 真源在场**：`git ls-files -s scripts/eci-run.sh` = `100755`；`lib/heavy-offload.ts` 导出三个函数（返回类型见 W1）；`lib/build-budget.ts` 导出 `isNonCompilingTarget`；`bun test tests/build-budget.test.ts` 全绿（零行为回归）。
- [ ] **AC6 · W4 文案断言**：`prompts/build.md` 第五类 Tool.Error bullet 含 `heavy-gate:` 且仍含既有 `build-gate:`；另有「`eci-run.sh` 124/125/126 + stderr 签名 ⇒ 直接 `blocked`、禁止 `ac-fail`、不做基线对照」；「环境信号只有四类」措辞与新增条款一致。「构建并发纪律」段含：build token 仅本地 / `eci-run.sh` sanctioned / 先撞 `build-gate:` 直接改 eci-run / 沙箱内 `-j$(nproc)`+内存下调。`AGENTS.md` 节含：「不授予只读角色构建权限」「非隔离沙箱/仅可信项目构建」「留本地白名单」；机读投影块含规模判据与 NAS 前缀列表。
- [ ] **AC7 · W2 CLI/生命周期契约**：拒绝 `--reuse`/`--keep`/`start`/未知 flag（退出 125 + stderr）；`RDDF_HEAVY_CPU/MEM` 非法值（`0`/`abc`/负数）⇒ 125；`RDDF_HEAVY_TIMEOUT` 生效（缩为 1s 验 124）；126 stderr 首行 `heavy-run: cleanup-error` + 打出 `ContainerGroupId` 形态（可注入 mock `stop` 失败）；下游非零 `✅ 命令退出码：N` 后追加 stderr 说明；单次调用前后**共享状态目录**（`~/.local/state/aliyun-sandbox/` 的 `latest.id` 内容/mtime）不变（隔离有效、不写共享 `latest.id`）；业务命令自退 124/125/126 而无 `heavy-run:` 签名 ⇒ 按透传（签名优先）。
- [ ] **AC8 · L2 登记**：`.rddf/rollback/registry.json` 有 `heavy-offload-gate` 条目（实现前 `declared` + `watch[]` 只列 P1 路径，与 ADR 同原子 commit）；P1 落地后 `proving`/`active` + 清单 `.rddf/rollback/heavy-offload-gate.json` 一致；`tests/rollback-registry.test.ts` 的 M1 不再因本条目红。
- [ ] **AC9 · P1 实测 + P2 前置量化门 + 复盘指标**：落盘实测报告 `.rddf/reviews/heavy-offload-gate-measure.md`（builder 写）—— 同代表性构建「本地 budget vs `eci-run.sh` 端到端」p50/p95（N≥5）、成功率、孤儿实例数、**外派/本地比例**（只记录不设阈值）；**P2 go/no-go 门槛**：eci-run 端到端 p50 ≤ 本地 baseline p50 ∧ 成功率 ≥ 90%（N≥5）∧ 孤儿 = 0 ⇒ 才可落盘 `plugins/heavy-gate.ts`（P2）；未达标 ⇒ 只留 P1 prompt 规则；**go/no-go 结论由用户签批**。
- [ ] **AC10 · 收尾工件**：主题文档 `docs/architecture/heavy-offload-gate.md` 状态改「当前态快照」+ 回填代码真源行；ADR 元数据 `关联 change`：`backlog:` → 真实 change 指针 + `AC 映射` 回填（**architect 写**，不在 planner/builder 写集 ⇒ builder 记 carryover 交回）；`.rddf/rollback/pending/build-concurrency-budget.md` 债注记同批更新；`docs/CHANGELOG.md` 一条；`isNonCompilingTarget` 若保留登记为「零行为保留项」。

**P2（待 AC9 放行后）**

- [ ] **AC11 · V3 门控真实生效**：新会话（可复现：`OPENCODE_SESSION_ID` 不变、NAS 路径内）发裸 `ninja`，取工具层被拒原文 `startsWith("heavy-gate:")` + 含 eci-run 路径。
- [ ] **AC12 · V4/V5**：`tests/heavy-gate-plugin.test.ts` 断言 `event.input.command` 原文逐字不变；hook 内注入异常 ⇒ fail-open + stderr 一行（不覆盖 import 失败）。
- [ ] **AC13 · V7/V10**：`make -j8` 仍被 build-gate 拒；`eci-run.sh … bash -lc 'make -j$(nproc)'` 两门均放行；hook 顺序（heavy→build / build→heavy）两用例收敛；`bash -lc 'ninja'` / `/tmp` 下 `ninja` 不拦（盲区/非 NAS 声明）。
- [ ] **AC14 · P2 回滚 + 活体 + 入库**：删 `plugins/heavy-gate.ts` + `tests/heavy-gate-plugin.test.ts` ⇒ 相对改动前基线用例集零减少（按 `bun test tests/` 的通过用例计数对比基线）且全绿；doctor 活体断言落点（复用 `lib/commit-gate-doctor.ts` 口径，必要时同批登记测试）`heavy-gate` `active`（不作生效证据）；`plugins/heavy-gate.ts` 落盘即被宿主加载 ⇒ `git add` 同批（`tests/plugins-tracked.test.ts` 会拦）；`RDDF_HEAVY_GATE=off` 跳过门控；删插件后热加载是否立即生效实测记录。

## Capabilities

- **MUST**：仅高置信重并行（`judgeRequest(jobs=1)` fail）且目标路径 ∈ NAS 可见前缀时拒；`HEAVY_LOCAL=1` 只认同段 unquoted 前缀、值恰 `1`（含 `env` 形态）；门控只判不改写；`eci-run.sh` 缺依赖/未知 flag 不回落本地（125）；hook 内异常 fail-open。
- **MUST**：`eci-run.sh` 隔离 `SANDBOX_STATE_DIR`、显式 `--image-snapshot-id`、拒绝 `--reuse/--keep/start`、超时 trap、124/125/126 + stderr 签名（签名优先于业务退出码）。
- **MUST NOT**：不导出可变 `Set`；`heavy-offload.ts` 不 import fs；不复制 `scanJobFlags`/分词器/并发词表；不写共享 `latest.id`；不改 `aliyun_sandbox.sh` 内部；不改 `plugins/build-gate.ts`；不把训练/打包/全量测试 runner 纳入硬门控；不自动改写命令；不宣称覆盖 `bash -lc` 内层/脚本内/人类终端/`xargs`。
- **MUST NOT**：**P1 批禁止创建 `plugins/heavy-gate.ts`**（即使空文件）；规范化只允许白名单变换、不新增启发式分支（未覆盖语料 → 显式跳过 + 补语料）。

## Impact

- **触及（P1）**：`lib/heavy-offload.ts`（新）· `lib/build-budget.ts`（仅增 `isNonCompilingTarget`）· `scripts/eci-run.sh`（新，100755）· `AGENTS.md`（节+投影块）· `prompts/build.md`（段改写 + verifier 两处）· `tests/heavy-offload.test.ts`（新）· `tests/config-guards.test.ts`（守卫 + `EXPECTED.lib`）· `docs/CHANGELOG.md`（一条）· `.rddf/rollback/registry.json`（declared，同原子 commit）· `.rddf/rollback/heavy-offload-gate.json`（清单）· `.rddf/reviews/heavy-offload-gate-measure.md`（P1 实测报告）· `.rddf/rollback/pending/build-concurrency-budget.md`（债注记）。
- **触及（P2）**：`plugins/heavy-gate.ts`（新）· `tests/heavy-gate-plugin.test.ts`（新）· doctor 断言落点 · rollback 清单更新（加 watch/delete/edits + 退 `proving` 重 drill）。
- **审查**：治理面（`AGENTS.md`/`prompts/**`/`plugins/**`/`lib/**`/`tests/config-guards.test.ts` 断言增删）⇒ **oracle → critic 必审**。
- **风险**：解析误伤/漏拦（语料表）；与 build-gate 两跳（prompt 改写 + 双顺序用例）；插件加载失败/旧 generation（免宣称 + V3 实跑 + V12 活体）；`find_count` pin 牵动 `tests/rollback-manifests.test.ts`（P1 先跑全量 tests）；`prompts/build.md` 改写影响 pending 债注记（同批更新）；`--mount-nas` RW 4 NAS 非隔离沙箱（仅可信项目构建）。
- **回滚**：ADR §回滚两层（P2 单独关闭 / 全机制回滚含 `EXPECTED.lib`、守卫 describe、`isNonCompilingTarget` 定性）；门控零写盘；registry 按 L2 `retire[]` 退役并删清单。

## 未决 / 另案 / 不做

- **不做（v1 声明范围外）**：训练 / 大目录打包 / 全量测试 runner（`bun test`/`pytest`）不进硬门控 —— 只进 prompt 判据 + P1 复盘指标（已声明，非遗漏）。
- **不做**：改 `aliyun_sandbox.sh` 内部（范围边界，ADR 选项⑦）；改 `plugins/build-gate.ts`；自动改写命令；排队/预留/跨会话调度；GPU；`HEAVY_LOCAL='1'` 引号形态；新 doctor 模块。
- **声明残留**：`SIGKILL`/OOM/宿主崩溃时 trap 无效 ⇒ 可能留孤儿实例（需人工 `stop`）；probe 符号链接路径按纯词法判定可能误判（ADR 已声明）。
- **另案 / 待放行**：`plugins/heavy-gate.ts` 落盘（AC9 门槛 + 用户签批）。
- **oracle 第 3 轮未跑**：oracle 预算 2/2 用尽（1 轮 + 1 次闭合复审；U1–U5 已按最小文字修法闭合；第 3 轮需用户明确批准）—— 登记在审稿报告。
