# ADR：构建并发的作业预算（本容器 CPU 占用收缩 + 工具层限流门）

## 元数据

| 字段 | 值 |
|---|---|
| Status | **Accepted**（2026-12-19；用户会话内口令「起 architect 起草 ADR，然后切 builder 实施」= 签批语义。审查链与逐条处置见「审稿报告」行；⚠ 本决策的**能力边界**见 D2 三条「不宣称」；⚠ V8 / V12 / V13 尚待新会话实跑取证） |
| Date | 2026-12-19 |
| Author | architect（主会话；用户口令「起 architect 起草 ADR，然后切 builder 实施」） |
| Parent | `ADR-role-aware-permissions` D5（**防事故，不防绕过**）；`ADR-commit-verification-gate` D6（失败语义 fail-closed + 可诊断）—— ⚠ 「只判不改写载荷」在该篇是**隐含**的（D5⑧ 管 commit 单独成段、D5⑩ 管判定对象可定位），本文是其**首个明文判据**（见 D5 末）；`ADR-class-write-scope-alignment`（投影块由真源**派生**，不手抄） |
| 关联 change | `backlog: build-concurrency-budget`（未立项 ⇒ 立项后回填指针与 AC 映射） |
| AC 映射 | 暂缺（change 未立项，按「必备四要素」①占位规则） |
| 审稿报告 | `.rddf/reviews/build-concurrency-budget-review.md`（metis / oracle ×2 / critic ×2 的逐条应答与闭合证据；被否前案的实测依据在 §0） |
| 沿革 | 两版被否的前案（slot 会话均分 / `loadavg` 信号）与其否决依据，见审稿报告 §0 —— **正文只保留现行决策**，不载修订史 |

## 背景与问题

**实测现场（2026-12-19，本宿主）**：`nproc = 4`、`sched_getaffinity = 0-3`、`cpuset.cpus = 0-3`、Mem 15G、**Swap 0**、`loadavg = 21.77 14.52 7.65`；同时 ≥2 棵构建树在跑 —— 一棵 `cmake --build build-test -j$(nproc)`（展开为 `-j4`），另一棵 **`ninja` 不带 `-j`**；单个 `cc1plus` RSS 约 1.5G；常驻 opencode 会话约 10 个。

五条结构性事实：

1. **没有并发准入**：每个会话在自己那一侧取满核，彼此不可见；**会话数是过载的乘数**。
2. **字面词表必漏**：裸 `ninja` 默认 `nproc+2`、裸 `make -j` **无限并行**、`cargo build` 默认全核 —— 这三类**不含数字**，按字面匹配为零命中。
3. **固定系数不 bound 总量**：每份改成 `nproc/2`，N 个会话仍是 `N × base/2`。**要限的其实是总和**，但无状态前提下限不住（见 D1 的「不宣称」）。
4. **内核限额路线本机不可用**：本进程在 k8s pod 的 cgroup **v1** 下，容器内可见 `cpu.cfs_quota_us = -1`、`memory.limit_in_bytes = ∞`；`systemctl --user` = **offline**、无 `user.slice` ⇒ `systemd-run --scope -p CPUQuota=` 走不通。**只能在发起侧限流。**
5. **`loadavg` 不是可归因信号（实测）**：本进程在 PID namespace 内（`/proc/1/comm = sh`），`/proc/loadavg` 第 4 列 total tasks = **807**，本命名空间可见 task 仅 **335**；`/proc/stat` 累计 idle 仅 **0.47%**（4 核 × 19.7 天），而本容器 `cpuacct.usage` 历史均值仅 **1.28 核** ⇒ **约 2.7 核是邻居**。⇒ 用 loadavg 会被邻居**永久钉在 `-j1`**。对照：`/sys/fs/cgroup/cpuacct/cpuacct.usage` 1s 采样实测 **3.87 核** = 我们此刻的构建 ⇒ 可归因。

**信号同域性（B6 要求核对）**：`base` 取 `nproc`（受 `cpuset.cpus = 0-3` 限定 = 4），`busy` 取**本容器** cgroup 占用 —— 两者同指这 4 个核 ⇒ 同域相减成立。邻居占用**不进入** `busy`（这是 D1「不宣称」第 3 条的来源，不是疏漏）。

### 意图与判据的对应（显式声明，不默默选一种）

| 用户可能的真实痛点 | 直接对症的手段 | 本文是否覆盖 |
|---|---|---|
| 「**卡**」（交互 / 工具调用排队） | `nice -n 10` + 不占满核 | ✅ D7 第 2 条 + D1 的 `cap` |
| 「**过载**」 | 限制单会话 + 随本容器占用降速 | ✅ D1，但**边界见 D2 不宣称** |
| 「**OOM-killer**」（Swap 0） | per-process / per-cgroup 内存限额 | ❌ **不覆盖**（D9）；本文只降 CPU 并发度，**不得**宣称防爆内存 |

## 决策

### D1 单一真源：`lib/build-budget.ts`（纯函数）+ `scripts/build-budget.sh`（薄 CLI）

**一份实现**（B 侧要求，防公式两处漂移）：判定与采样全在 `lib/build-budget.ts`，导出 `computeJobs(inputs)` / `parseBuildRequests(command)` / `renderBuildBudgetProjectionBlock()`；`scripts/build-budget.sh` 只是 `bun lib/build-budget.ts --query` 的转发（**保留 `100755`**，与 `scripts/*.sh` 既有惯例一致）；插件 **import 同一模块**，不 spawn。

stdout 只输出一个整数（可嵌入 `-j"$(…)"`），诊断走 stderr（`--explain` 打印分量）。

```
base  = RDDF_BUILD_BASE ?? nproc                    # coreutils nproc 已尊重 affinity ⇒ 不另测
cap   = RDDF_BUILD_CAP ?? max(1, floor(base / 2))   # 单会话上限 = 用户诉求的「一半」
busy  = 本容器 cgroup 在采样窗口（默认 200ms）内的核占用：
          cgroup v1 → /sys/fs/cgroup/cpuacct/cpuacct.usage（ns）
          cgroup v2 → /sys/fs/cgroup/cpu.stat 的 usage_usec（µs）
          读不到 → busy = 0（当作空闲，fail-open 到 cap）
free  = max(0, base − ceil(busy))
jobs  = min(cap, max(1, floor(free)))               # 恒 ≥ 1：永不把构建锁死
```

**取整表**：base=1 ⇒ cap=1；2 ⇒ 1；3 ⇒ 1；4 ⇒ 2；8 ⇒ 4。⚠ 用 `floor` 不用 `ceil`：3 核机上 `ceil` = 2 已**超过**一半，与用户原话冲突。

**峰值推导（写死，供 V2 断言）**：`busy=0` 时 `jobs = cap`，故 **m 个会话在同一瞬间起步 ⇒ Σ = m × cap**（base=4：m=2 ⇒ 4、m=3 ⇒ 6、m=10 ⇒ 20）。收缩后（`ceil(busy) ≥ base − 1`）每份降到 1 ⇒ **Σ = m**。⇒ **`Σ ≤ base` 只在 m ≤ 2（base=4 时）成立**。

### D2 三条「不宣称」（宣称与实现必须同宽，oracle B1/B6 的正面处置）

1. **不是预留 / 不 bound 总量**：无状态 ⇒ 起步瞬间无从知晓彼此。本文**只**承诺「单会话 ≤ `cap`」+「本容器占用逼近 `base` 时新构建降到 1」。⚠ **禁止**在任何文档、错误文案、CHANGELOG 里写「总量恒 ≤ 核数」「不会过载」。
2. **收缩后总 worker 数 = m**（`ceil(busy) ≥ base − 1` 时每份已是最小值 1）⇒ 仍随会话数线性增长；**起步瞬间**则是 `Σ = m × cap`（见 D1 峰值推导，base=4、m=10 ⇒ 20），两个数字分属两个时刻，不冲突。这是**声明的**残留风险，不是 bug；真要 bound 总和 = D9 的预留/排队，越出本 ADR 边界。
3. **对邻居无感**：`busy` 只含本容器。邻居吃满宿主时我们仍起 `cap` 个 job。有意取舍 —— 宁可少管一点宿主压力，也不拿不可归因的信号把自己饿死。

### D3 不写盘（连带简化）

零状态文件 ⇒ 无需：slot 目录、`flock`、TTL、`--release`、`.gitignore` 追加、`host-write-inventory.md` 登记行、跨仓可见性处理；插件 `setup()` 亦不写盘（仓内既有约束）。**唯一的观测代价**：命中构建入口时插件多等一个采样窗口（≤200ms）。

### D4 环境变量与校验（逐变量拆开，不留「小数」这类自相矛盾）

| 变量 | 语义 | 合法值 | 无效值处置 |
|---|---|---|---|
| `RDDF_BUILD_BASE` | 覆盖 `base` | **正整数** | 回落默认 + stderr 一行 |
| `RDDF_BUILD_CAP` | 覆盖 `cap`（**唯一的单会话上限调节口**） | **正整数** | 同上 |
| `RDDF_BUILD_BUSY` | 注入 `busy`（测试用，跳过采样） | **单个非负浮点** | 同上 |
| `RDDF_BUILD_SAMPLE_MS` | 采样窗口 | **正整数** | 同上 |

⚠ 不再有 `budget_total` / `RDDF_BUILD_BUDGET` / 「双值 LOAD 格式」—— oracle B1/B2 指出：双轨阈值使 `(jobs, budget_total]` 整段未定义（`-j3` / `-j4` 两不命中），`RDDF_BUILD_BUDGET` 被同时当作「总预算」和「抬高 cap 的开关」引用。单轴化后判据唯一：**显式值 > `jobs` ⇒ 拒**。

⚠ **这些变量只有宿主进程能看到** ⇒ agent 在 shell 里 `export` 或写 `RDDF_BUILD_CAP=8 make -j8` 前缀**对门控无效**（插件在宿主进程内算 `jobs`）。⇒ 调节属**用户侧动作**（设宿主 env + 重启服务），见 D6。

### D5 工具层门控：`lib/build-budget.ts`（纯判定）+ `plugins/build-gate.ts`（接线）

挂 `ctx.tool.hook("execute.before")`，**只判 `event.tool === "shell"`**、读 `input.command`（对齐 `plugins/commit-gate.ts:135-143`）。

**解析管线（B4：否则 `nice -n 10 ninja` —— D7 亲自教的形态 —— 直接绕过）**：

1. `stripHeredocs`（**已导出** `lib/commit-gate.ts:293`）剥 heredoc 正文，`tokenizeCommand`（**已导出** `:407`）做引号感知分词，命令替换形态判定复用 `containsCommandSubstitution`（`:571`）；
2. 按引号外 `;` / `&&` / `||` / `|` / `&` / 换行**分段** —— ⚠ 切分逻辑当前**内联**在 `detectCommitInvocation:971-981`、`COMPOUND_TOKENS` / `INTERPRETER_WRAPPERS` **未导出** ⇒ 必须**先提取为导出件再复用**（不得复制第二份分词器；提取须零行为变更，回归判据 = V15）；
3. 逐段剥前缀：`VAR=val` 赋值、`nice` / `ionice` / `time` / `env` 包装层；
4. **任一段**命中构建入口 ⇒ 按下方判定表处理；
5. 解释器内层（`bash -c '…'`）与 `--wrap` 类动态执行 ⇒ 登记为盲区（D7 免宣称）。

**判定表**（入口集合：`cmake --build` / `make` / `gmake` / `ninja` / `cargo build|test` / `ctest`；**per-tool 默认并行度不同，不写「未限流即拒」一句通吃**）：

| 形态 | 默认并行度 | 判定 |
|---|---|---|
| 裸 `make` / 裸 `ctest` | 1（串行） | **放行** |
| `cmake --build <d>` 无 `-j` | 依 generator | **generator 感知**：读 `<d>/CMakeCache.txt` 的 `CMAKE_GENERATOR:INTERNAL` ⇒ `Ninja` 系**拒**；`Unix Makefiles` **放行**；**cache 不存在 ⇒ 放行**（此时 `cmake --build` 自己就失败，不构成过载风险）。⚠ **例外（先行于 generator 判定）**：带 `--target help` / `--target graphviz` 等**不触发编译**的目标 ⇒ **放行**，不读 cache —— 否则 V6 / V7 的语料会与本行判定相反。不做感知 = 在纯 Makefile 项目上**纯误伤**，且会把安全串行逼成 `-j2`（Swap 0 机器上反而抬高峰值内存） |
| 裸 `ninja` | `nproc+2` | **拒** |
| 裸 `make -j`（无参）/ `-j0` / `-j-1` / `--parallel`（无值） | 无限 / 自动 / 全核 | **拒** |
| `cargo build` / `cargo test` 无 `-j` | 全核 | **拒** |
| 显式值 > 当前 `jobs`（含 `-j$(nproc)`、`-j8`、`--parallel 8`、`ctest -j8`、`make --jobs 4`、`-j 4`） | — | **拒**，文案给出**当前 `jobs` 数值** |
| **最后一个**显式值 ≤ `jobs`（含 `-j1`、精确形态 `-j"$($HOME/.config/opencode/scripts/build-budget.sh)"` —— ⚠ **必须与 D7 第 1 条逐字一致**，写成相对路径会让 agent 照处方改完仍落进下一行「不可判定 ⇒ 拒」形成死循环） | — | **放行**。⚠ 多个 `-j` 时按工具语义取**末位覆盖**（GNU make `-j1 -j8` ⇒ 判 8），不得「见 `-j1` 就放」 |
| `-j$J` / `-j$(( … ))` 值不可静态判定 | — | **拒**（fail-closed），文案给可照抄 token |

诊断文案 = **违规段序号 + 需替换的 token 片段 + 脚本绝对路径**，且**首行以字面 `build-gate:` 开头**（这是 D6 机读分类的**键**，生产侧必须保证，否则消费侧规则空转）；⚠ 不重建整条命令（复合 / 管道 / 引号的重建本身是新 bug 面）。**档位 = throw（拒），不是 `ask`**（`ask` 在非交互 = 硬拒且无诊断）。

**只判、不改写载荷**：沿用 `plugins/commit-gate.ts:135-150` 的实际形态（`execute.before` 只 throw、从不写回 `event.input`）。⚠ 该纪律在 `ADR-commit-verification-gate` 中是**隐含**的（其 D5⑧ 讲「commit 必须单独成段」、D5⑩ 讲「判定对象可定位」）⇒ **本 ADR 是把它写成明文判据的第一处**（V10 负责证伪）。

### D6 与 verifier 取证契约的接线（B5：不接就会白烧 3 轮重试额度）

`execute.before` throw 产生的是**无退出码、无测试输出**的 Tool.Error ⇒ **不属于** §verifier 产出契约的四类环境信号。故同步登记两条（改 `prompts/build.md`）：

- **先重试，后交回**（顺序即语义，勿倒读）：撞到带 `build-gate:` 前缀的拒判 ⇒ verifier **先按文案替换 `-j` token 重跑**；脚本 / 模块不可用 ⇒ 直接改 `-j1` 重跑。替换 `-j` token **不算「改实现」**，角色边界不受污染。
- **仅当替换后仍失败** ⇒ 归类为「取证不可用（`blocked`）」，**禁止判 `ac-fail`**（否则会被路由回 builder 修 AC，白烧 3 轮重试额度）。

⚠ 逃生口不是 agent 侧的（D4⚠）：`RDDF_BUILD_*` 需**用户**设宿主 env 并重启。因此 **`-j1` 必须永远被放行** —— 它是唯一的带内降级，写进 V6。

### D7 调用侧纪律（`prompts/build.md` 新增节，**只写三句，不复述公式**）

1. 禁止写死并发（`-j8` / `-j$(nproc)` / `--parallel $(nproc)`）；统一 `-j"$($HOME/.config/opencode/scripts/build-budget.sh)"` —— **必须绝对路径**（相对 `scripts/…` 在别的项目 cwd 下不存在，而本机制的主战场正是别的仓）。
2. 前置 `nice -n 10`（治「卡」；与预算治「过载」是两轴，互不替代）。
3. 被门控拒 ⇒ 照抄文案里的 token 片段，**不要换写法绕过**。

⚠ 复述公式 = 第二真源（`build.md` 已 894 行、被大量锚点守卫）。prompt 侧只放**机读投影块**（脚本绝对路径 + 4 个 env 名 + 精确 `-j` token + 合法值），由 `lib/build-budget.ts` 的渲染器派生、守卫 import 派生值逐字比对（抄 `config-guards.test.ts` 的**纯函数 + 内存突变**范式，**不手抄字符串**、**不落盘改活文档**）。

### D8 失败语义（逐条，不留未定义分支）

| 情形 | 行为 |
|---|---|
| cgroup v1/v2 皆读不到（非 Linux / 精简容器 / macOS） | `busy = 0`（当作空闲）⇒ 仍受 `cap` 约束。**不做 macOS `sysctl` 解析分支**（本机永不执行 = 不可测代码）；平台声明见 D9 |
| `nproc` 不可用 | `RDDF_BUILD_BASE` ?? `getconf _NPROCESSORS_ONLN` ?? **1**（fail-closed 到 1） |
| 门控 import / 脚本 / bun 不可用 | **仍放行 `-j1`**；其余带 `-j` 或缺 `-j` 的构建入口 ⇒ 拒，文案首行 `build-gate: 预算不可用，请用 -j1` |
| 插件加载失败 / 未重启 ⇒ 门控静默缺席 | ⚠ 免宣称。验收**不以「文件存在」为准**：复用 `lib/commit-gate-doctor.ts` 的 `/api/plugin` + `active` 判定形态补一条活体断言（V13） |
| 采样窗口内被 SIGINT / 宿主超时 | 视为 `busy = 0` 降级，不阻塞调用 |

### D9 范围与非目标（显式排除，不留 stub）

- **平台**：首版只在 **Linux 单宿主 / 单用户容器**实测有效；其它平台的行为 = D8 的降级列，不做未经实测的分支。
- **OOM / 内存限额**（`ulimit` / cgroup `MemoryMax` / `ionice`）：本机无授权，另案。
- **内核级 CPU 隔离**（cgroup v2 slice、systemd 用户域、root 改系统级）：背景 4 实测不可用。
- **预留 / 排队 / 公平调度 / 跨宿主聚合**：越出「零状态文件」边界，见选项表 ③。
- **`xargs -P` 等非构建并行**：误报换覆盖率不划算，不收。
- **解释器内层命令**（`bash -c`）、`MAKEFLAGS=-j8` / `CMAKE_BUILD_PARALLEL_LEVEL=8` 间接环境变量：登记为**盲区**（防事故，不防绕过）。

### D10 落点与分期（给 builder 的可裁剪清单）

| # | 落点 | 动作 | 期 |
|---|---|---|---|
| 1 | `lib/build-budget.ts` | 新增：`computeJobs` / `parseBuildRequests` / `renderBuildBudgetProjectionBlock` + cgroup 采样薄 I/O | **P1** |
| 2 | `scripts/build-budget.sh` | 新增（`100755`，薄转发到 1） | **P1** |
| 3 | `prompts/build.md` | 新增「构建并发纪律」三句（D7）+ 机读投影块；并在 §verifier 产出契约登记 D6 两条 | **P1** |
| 4 | `tests/build-budget.test.ts` | 新增（V1–V3 / V6–V7 / V11 语料表驱动） | P1 起，P2 扩 |
| 5 | `tests/config-guards.test.ts` | 新增守卫（V9 投影派生 + V14 导出在场与可执行位） | **P1** |
| 6 | `plugins/build-gate.ts` | 新增（`execute.before` 接线，import 1 的同一模块） | **P2** |
| 7 | `lib/commit-gate.ts` | **提取并导出**段切分与 `COMPOUND_TOKENS` / `INTERPRETER_WRAPPERS`（⚠ 零行为变更，回归见 V15） | **P2** |
| 8 | doctor 形态活体断言 | 复用 `lib/commit-gate-doctor.ts` 的 `/api/plugin` + `active` 口径判 `build-gate` 在场（V13） | **P2** |
| 9 | `docs/CHANGELOG.md` | 一条版本记录（事实性） | 收尾 |

**分期是决策**：P1 单独可交付（脚本 + 纪律 + 守卫 = 让预算可查、可测、可复用）；P2 才给门控上牙。**P2 推迟的条件** = 第 7 点的提取被证明会扰动 commit-gate 既有判定（V15 变红且无法零变更提取）⇒ 那属 `plan_drift`，停下交回主会话，**不得**改为在 `build-gate.ts` 里复制一份分词器。

⚠ **插件不需在 `opencode.jsonc` 注册**（`plugins/` 由宿主自动发现），但**必须 `git add`**（既有 `tests/plugins-tracked.test.ts` 会拦）；生效时机按「源码构建版 ⇒ 下一次工具调用即生效」对待，故 V8 必须在**新会话**复测。

## 选项对比表

| 方案 | 结论 | 理由 |
|---|---|---|
| ① `-j$(nproc)` 换成写死的 `$(($(nproc)/2))` | **否** | 不 bound 总量；32 核 CI 白扔一半；**覆盖面为零**（裸 `ninja` / 裸 `make -j` 没有数字可改） |
| ② 只在 `opencode.jsonc` 加 glob `deny` | **否** | 匹配**字面串**：挡不住 `-j$J` / `$(( ))` / 无数字的默认全核；且 deny 无诊断 |
| ③ 宿主级 `flock` 计数信号量 + 持锁 wrapper（`$XDG_RUNTIME_DIR`） | **否（越界，非能力否决）** | 确实能拿到 `Σ ≤ B` 硬保证且锁生命周期由内核回收 —— oracle 已确认 Rev 0 的三条缺陷**可修**。**但它直接违反本 ADR 自设的两条硬边界**（零状态文件、不做预留/排队），并引入常驻 wrapper 父进程与令牌耗尽时的阻塞策略成本。要它就得先推翻 D2/D3 ⇒ 另立 ADR |
| ④ 本方案：无状态 + 本容器占用收缩 + 门控 | **采纳** | 覆盖无数字形态、单会话有硬上限、信号可归因、零写盘；**代价明码写在 D2 三条「不宣称」** |
| ⑤ cgroup / `systemd-run --scope -p CPUQuota=` | **否（本机不可用）** | 实测 `systemctl --user` offline、无 `user.slice`、容器内看不到 pod 配额 ⇒ 需 root，属 D9 |
| ⑥ 全局串行锁（同时只 1 棵构建） | **否** | 4 核 `-j1` 利用率 25%，长构建饿死其它会话 |
| ⑦ 只加 prompt 规则、不做机制层 | **部分采纳** | 规则是必要条件（D7），但纯散文是开集、本仓已复发过「散文判据可漂」；机制 + 派生守卫才钉得住 |

## 后果 / 代价

**正面**

- 单会话**有硬上限**（`cap = floor(base/2)`），且本容器占用逼近 `base` 时新构建自动降到 `-j1`，无需任何跨会话协商。
- 覆盖「没有数字」的入口（裸 `ninja` / 裸 `make -j`）—— 现网实际在跑、字面规则永远拦不到的那一类。
- 零状态文件 ⇒ 无泄漏 / 无 TTL / 无锁争用 / 无脏树副作用 / 无跨仓分叉；本容器内人类终端跑的 `make` 也计入 `busy`。
- 公式、判定表、投影块同源于 `lib/build-budget.ts` ⇒ 单一真源，改策略不动提示词。

**负面**

- **单会话吞吐下降**：空闲时 `jobs` 由 4 降到 2，全量构建 wall-clock 约 1.5–2×。这是用户诉求（"一半"）的直接后果；嫌慢的调节口 = **用户**设 `RDDF_BUILD_CAP` + 重启（D4⚠，非 agent 自助）。
- **总量在 `m` 大时不 bound**（D2 第 1、2 条），且对邻居无感（第 3 条）—— 本 ADR 用「不宣称」换「零状态」，不是兼得。
- 门控有**误伤面**：不可判定即拒 ⇒ 偶发一次改写往返；插件每次命中构建入口多等 ≤200ms。
- **止血路径（回滚）**：门控是唯一带牙齿的部分 ⇒ 快速关闭 = 删除 `plugins/build-gate.ts`（`plugins/` 自动发现，移除即失效）+ 还原 `prompts/build.md` 的**纪律节（含机读投影块** —— 漏还原会留下 V9 守卫对着残留副本的半还原态）与 §verifier 两条登记；**无需**清理状态（D3 零写盘）。
- ⚠ **回退单位不是单 commit**：`lib/build-budget.ts` 的 `parseBuildRequests` 依赖 D10 #7 提取出的段切分导出件，而 #6 门控 import 同一模块 ⇒ **单独 revert 提取** 会造出悬空 import，连「纯查询」一并坏掉。⇒ 回退须 **{#7 提取, #1 解析依赖, #6 门控} 同批**；纯查询面（`computeJobs` + `scripts/build-budget.sh`）在无引用方时才可单独留存。

**风险**

| 风险 | 缓解 |
|---|---|
| 正则误伤字符串（`echo "make -j4"` / `git log --grep ninja` / `ninja --version`） | 分词 + 段首判入口（D5 管线）+ 正负语料表驱动单测（V6 / V7） |
| 插件加载失败 ⇒ 门禁静默消失（本仓实测代价 ≈ 1 小时） | 复用 doctor 的 `active` 活体断言（V13）+ 实跑拒判（V8） |
| `prompts/build.md` 只教 build agent，其它会话撞门无指导 | 文案**自包含**（绝对路径 + 可照抄 token + 当前 `jobs`），不假设读者读过 build.md（V7） |
| 门控把 verifier 取证判成 AC 失败 | D6 接线 + `blocked` 分类（V12 用一条 e2e 断言分类正确） |
| 本容器非构建进程（opencode 会话自身）抬高 `busy` | 实测历史均值 1.28 核 ⇒ 常态仍拿到 `cap`；`cap` 只在 `busy > base − cap` 时让位 |

## Verification（可勾选验收判据，前瞻）

- [x] **V1 取整与收缩表**（注入 `RDDF_BUILD_BASE` / `RDDF_BUILD_BUSY`）：(4,0)→2；(4,1.9)→2；(4,2.1)→1；(4,4)→1；(4,14)→1；(8,0)→4；(1,0)→1；(3,0)→1。逐行断言，**与 D1 公式同源推导**。
- [x] **V2 起步峰值是声明值**：`busy=0` 注入下连续 3 次查询各得 2 ⇒ **断言恰为 6**（固化 D1 峰值推导，防将来被误改成「预留」语义）；另在现网并发 ≥2 棵构建时采 `--explain` 序列**记录**（标注：**观测项，非闸门**）。
- [x] **V3 无效 env 不锁死**：`BASE=""` / `abc` / `-3` / `1.5`；`BUSY="1.9 2.0"`（多值）；`SAMPLE_MS=0` ⇒ 各自回落默认 + stderr 一行，**退出码 0、输出 ≥1**。
- [x] **V4 无状态（可判定口径）**：**同一 cwd** 下运行前后 `git status --porcelain -z` 输出**逐字节相等**（本仓现状已脏，只判差分）；且在**非本仓**目录运行后，该目录 `git ls-files --others --exclude-standard` 不因本机制新增条目。
- [x] **V5 跨仓一致**：本仓 / `/workspace/project/CppTLM` / 一个非 git 目录，同一绝对路径三次调用 ⇒ 输出仅由注入的 `busy` 决定，三者一致。
- [x] **V6 拒判语料**：裸 `ninja`、裸 `make -j`、`cmake --build d`（Ninja cache 夹具、非 help 目标）、`cargo build`、`cmake --build d --parallel`、`ninja -j0`、`cargo -j4 build`（flag 前置）、`make -j$J`、`make -j1 -j8`（末位覆盖 ⇒ 8）、`nice -n 10 ninja`（包装层必须被剥）⇒ 全部被拒；**每条断言首行含字面 `build-gate:`**（D5/D6 的分类键）；**`-j1` 在任何 `busy` 取值下均放行**。
- [x] **V7 放行语料（不得误伤）**：裸 `make`、裸 `ctest`、`cmake --build d`（Unix Makefiles cache / 无 cache）、`cmake --build d --target help`（**须在 Ninja cache 夹具上测**，验 D5 的 help 例外）、`make -C b -j1`、`ninja --version`、`echo "make -j4"`、`git log --grep ninja`、`bun test`、精确 token 形态 `-j"$($HOME/.config/opencode/scripts/build-budget.sh)"`（⚠ 与 D5 / D7 **逐字同一串**）⇒ 全部放行。
- [x] **V8 门控真实生效**：在**新会话**里发一条裸 `ninja`，取工具层被拒的**原文**证据（含首行 `build-gate:`），不以「文件存在 / 测试绿」替代。
- [x] **V9 守卫判别力**：投影块漂移（改漂绝对路径或 env 名）⇒ `bun test tests/config-guards.test.ts` 红、还原 ⇒ 绿，**用纯函数 + 内存突变实现**（不落盘改活文档、不触发宿主 watcher）；判定语料用例落独立文件 `tests/build-budget.test.ts`，避开 `tests/rollback-manifests.test.ts` 的 `find_count` pin 区。
- [x] **V10 不改写载荷**：单测断言门控**未修改** `event.input.command`（原文逐字不变）；⚠ 本机制无 ledger（D3 零写盘）⇒ 不得引用不存在的产物。
- [x] **V11 generator 感知（四条夹具，逐条实跑）**：`Unix Makefiles` 无 `-j` ⇒ 放行；`Ninja` 无 `-j` ⇒ 拒；无 `CMakeCache.txt` ⇒ 放行；**`Ninja` cache + `--target help` ⇒ 放行**（验 D5 第 2 行的 help 例外先行于 generator 判定）。
- [ ] **V12 verifier 分类接线**：构造一次 `build-gate` 拒判（含「预算不可用」降级分支各一次），断言两条：① 文案首行均为字面 `build-gate:`；② `prompts/build.md` 的 verifier 契约把它归 `blocked`（取证不可用），**不**产生 `ac-fail`。
- [x] **V13 活体在场性**：doctor 形态断言宿主 `/api/plugin` 里 `plugins/build-gate.ts` 状态为 `active`（复用 `lib/commit-gate-doctor.ts` 的判定口径），非 `active` ⇒ 红。
- [x] **V14 可执行位与真源在场**：`git ls-files -s scripts/build-budget.sh` = `100755`；`lib/build-budget.ts` 导出 `computeJobs` / `parseBuildRequests` / `renderBuildBudgetProjectionBlock` 三者（守卫 import 派生，不手抄）。
  **✅ 已验（2026-12-19，commit `c4a247d`）**：机器守卫已按字面落地 —— `tests/config-guards.test.ts` 的 V14 用例经 `tests/helpers/real-repo-git.ts::indexModeInRepo` 判 `git ls-files -s scripts/build-budget.sh` = `100755`（`REAL_REPO_GUARDS` 登记 budget=1）+ `lib/build-budget.ts` 三导出在场；全量 `bun test tests/` **1896 pass / 1 skip / 0 fail**、`bash scripts/check-upstream-anchors.sh` **31/31**。**变红**：隔离副本里 `git update-index --chmod=-x scripts/build-budget.sh`（索引 mode 变 100644）⇒ mode 用例红；删 `lib/build-budget.ts` 任一导出 ⇒ 真源用例红。
- [x] **V15 commit-gate 零行为回归**（第 7 点提取的前置门）：`bun test tests/commit-gate.test.ts` 与 `bun test tests/` **全绿且用例集不减**；段切分提取前后对同一批命令串的 `isCommit` / `block` / `detail` 逐条相等（表驱动对照，证明「提取」而非「改写」）。红 ⇒ 按 D10 判 `plan_drift` 停下，**不得**复制第二份分词器。
