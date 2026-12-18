# 审稿记录 — ADR-build-concurrency-budget

> 批次：2026-12-19（新 ADR 首审）
> 产物：`docs/adr/ADR-build-concurrency-budget.md`
> 规定的实施面含 `prompts/build.md` / `lib/**` / `plugins/**` ⇒ 按 §审查配对 属**治理面/机制面**通道 ⇒ **oracle → critic** 双审（顺序不可颠倒）；ADR 本体按 `arch` 档审。
> **审查者预算台账**：metis 1 轮（意图检查点，不占改善预算）｜oracle **2 轮**（1 审 + 1 复审 = 上限）｜critic **2 轮**（1 审 + 1 复审 = 上限）。**均未越界**。

## 0. 被否掉的前案（正文不载修订史，集中在此）

| 前案 | 否决依据（实测，非理念） |
|---|---|
| **Rev 0：`.rddf/state/build-slots/` 会话均分 + `clamp(1, floor(budget/m), cap)`** | ① 公式不 bound 总量：base=4 时 m=1→2、m=2→2、m=3→1 ⇒ **Σ=5 > 4**；m=10 ⇒ Σ=10。② `-j$(脚本)` 的**命令替换先于构建执行** ⇒ 记账进程的 pid 在构建启动前就退出，探活恒假；而 TTL(1800s) 短于 4 核全量 C++ 构建（30min+）。③ `stateRoot` 是**每仓一份**，本现场正是多仓并发（`/workspace/project/CppTLM` 与本仓同时在跑）⇒ 账本互相看不见，保护为零，还会在别人工作树造未跟踪文件。 |
| **Rev 1：`busy = max(loadavg1, loadavg5)`** | 容器内 `/proc/loadavg` 是**宿主全局**量：实测第 4 列 total tasks = **807**，而本 PID namespace 可见 task 仅 **335**（`/proc/1/comm = sh`）；`/proc/stat` 累计 idle **0.47%**（4 核 × 19.7 天），而本容器 `cpuacct.usage` 历史均值仅 **1.28 核** ⇒ 约 **2.7 核是邻居**。用它会被无关租户永久钉在 `-j1`。改用 `/sys/fs/cgroup/cpuacct/cpuacct.usage`（实测 1s 采样 = **3.87 核**，正是我们此刻的构建）。 |
| **Rev 1 的 `budget_total` / `RDDF_BUILD_BUDGET` 双轨阈值** | oracle B1：使 `(jobs, budget_total]` 整段未定义（`-j3` / `-j4` 两不命中），且同一变量被同时当作「总预算」与「抬高 cap 的开关」引用。⇒ 单轴化：**显式值 > `jobs` ⇒ 拒**；调节口只剩 `RDDF_BUILD_CAP`。 |

## 1. metis（意图检查点，1 轮，先于 oracle）

**检查点处置**：意图由用户原话给出（「多个会话都发起 `-j$(nproc)` 会造成机器过载」+「改成一半」），不存在 ≥2 种合理解读的**隐藏意图** ⇒ 未用 `question` 追问；歧义 / slop / 边界未枚举 ⇒ **单独**调 metis（不与 oracle 同轮并行），其六节输出作为**材料**进 oracle 输入，未当结论引用。

采纳（改变了设计）：

| finding | 处置 |
|---|---|
| slot 生命周期（命令替换先退）/ stateRoot 每仓一份 / Σ 不 bound | **整块删除 slot 子系统**（见 §0 Rev 0） |
| 「一半」口径歧义（ceil vs floor） | 钉 `cap = max(1, floor(base/2))` + 取整表（1/2/3/8 核）写进 D1 与 V1 |
| 相对路径 `scripts/build-budget.sh` 在别的项目 cwd 下不存在 | 强制绝对路径；后续演化为 D5/V7 的「逐字同一串」判据（critic NB1 同源） |
| per-tool 默认并行度不同（裸 `make`=1 安全、裸 `ninja`=nproc+2 危险） | 判定表按工具拆行，不写「未限流即拒」一句通吃 |
| `MemAvailable/1.5GB` 魔数不防 OOM、cgroup/affinity 探测是死代码 | 删内存帽与冗余探测；OOM 明确列为**不覆盖**（意图表 + D9） |
| 公式两处实现（bash + TS）= 第二真源 | 单一实现落 `lib/build-budget.ts`，脚本是薄 CLI，插件 import 同模块 |
| prompt 复述公式 = 第二真源（build.md 已 894 行） | D7 只写三句 + 机读投影块，公式不入 prompt |
| 应分期、把裁剪选择写进 ADR | D10 的 P1 / P2 表 + P2 推迟条件（tripwire = V15） |
| env 命名应随仓内 `RDDF_*` 惯例 | 全部改 `RDDF_BUILD_*` |
| 拒绝文案重建复合命令是新的 bug 面 | 文案只给「违规段序号 + token 片段 + 绝对路径」 |

不采纳 / 部分采纳：

- 「按当前负载而非会话数收缩」→ 采纳为方向，但**信号**换成 cpuacct（metis 未预见 loadavg 不可归因，由我自测否掉）。
- 「首批只收实测在跑的入口」→ 采纳（`xargs -P` 移出范围，D9）；但保留 `cargo` / `ctest`，因其**默认并行度**正是危险源，不收反而是漏洞。

## 2. oracle 第 1 轮 — `治理面判定: BLOCK`（7 BLOCKER）

| # | finding（摘要） | 处置 |
|---|---|---|
| B1 | 门控阈值 `budget_total` 与 `jobs`/`cap` 断裂：`(jobs, budget_total]` 未定义，`-j4` 可占满 4 核；`RDDF_BUILD_BUDGET` 语义两处打架 | **闭合**：删双轨，判据唯一「显式值 > `jobs` ⇒ 拒」，调节口改 `RDDF_BUILD_CAP` 并写进 D1 的 `cap` 公式 |
| B2 | 公式与 V1 算术冲突（`(4,2)` 处：公式给 2、V1 写 1）；env 校验「小数一律回落」与 load 本身是小数矛盾；双值格式三处写法不一 | **闭合**：改 `ceil(busy)` 使 V1 逐行可复算；D4 按变量拆合法值；`RDDF_BUILD_LOAD` 删除，改 `RDDF_BUILD_BUSY` 单值 |
| B3 | `cmake --build` 无 `-j` 在 Makefile generator 项目上纯误伤，且把安全串行逼成 `-j2`（Swap 0 机器反抬内存峰值）；`ctest` 漏管；入口计数错 | **闭合**（并**反转**我原来的 fail-closed 选择）：generator 感知 + 无 cache ⇒ 放行；`ctest` 入集合；V11 三条夹具 |
| B4 | D5 只覆盖裸 argv ⇒ D6 自己教的 `nice -n 10 ninja` 直接绕过；未定义段切分与包装剥离；仓内已有分词设施未复用 | **闭合**：新增五步解析管线（stripHeredocs → 分词 → 分段 → 剥 `VAR=val` 与 nice/ionice/time/env → 任一段命中即判），点名复用 `lib/commit-gate.ts` 且**禁止复制第二份** |
| B5 | 与 §verifier 产出契约未接线：Tool.Error 不属四类环境信号 ⇒ 会被误判 `ac-fail` 白烧 3 轮；`RDDF_BUILD_*` 宿主 env 在 agent 侧**不可达**，逃生口是假的 | **闭合**：新增 D6 整节（`build-gate:` 前缀 ⇒ `blocked`、禁 `ac-fail`；替换 token 重跑不算改实现；`-j1` 是唯一带内降级）；D4⚠ 明写调节口属用户侧 |
| B6 | 「稳态不随会话数线性增长」数学上不成立（m > base 时每份 1 ⇒ Σ=m）；loadavg 与 affinity 域错配 | **闭合**：删该硬宣称，改为 D2 三条「**不宣称**」（不是预留 / Σ 不 bound / 对邻居无感）+ D1 峰值推导由 V2 固化成断言；域错配按 §0 Rev 1 换信号解决 |
| B7 | V2/V4/V9/V10 不可机判或自相矛盾（V10 引不存在的 ledger；V9 两个落点文件冲突；V4 未定义差分） | **闭合**：V10 改单测断言不改 `event.input`；V9 统一「投影归 config-guards、语料归独立文件」；V2 拆机械断言 + 观测项（标注非闸门）；V4 改「同 cwd 前后 `git status --porcelain -z` 逐字节相等」 |
| M1 | 选项表漏评「宿主级 `flock` 计数信号量 + 持锁 wrapper」—— 该方案能拿到 `Σ ≤ B` 硬保证，Rev 0 的缺陷其实**可修** | **采纳**：新增选项 ③ 行，否决理由 = 越出本 ADR 自设的「零状态文件 / 不排队」两条硬边界，要它须先推翻 D2/D3 ⇒ 另立 ADR。**交用户知情**（已当面说明：若底线是总量绝不许超核数，需改走 ③） |
| M2 | 投影块应有同构先例可抄（真源→渲染器→投影→守卫），且「在场性」体检宜复用 doctor | **采纳**：常量 + `renderBuildBudgetProjectionBlock()` 单点导出、守卫 import 派生；判别力用纯函数 + 内存突变；V13 复用 doctor 的 `/api/plugin` + `active` 口径 |
| M3 | 旗标闭集不全（`--jobs 4` / `-j 4` / `make -j1 -j8` 末位覆盖 / `MAKEFLAGS` / `--` 后原生参数） | **采纳**：判定表补行 + 末位覆盖规则入 V6；`MAKEFLAGS` / `CMAKE_BUILD_PARALLEL_LEVEL` / 解释器内层登记为盲区（D9 免宣称） |
| N1 / N2 | macOS `sysctl` 分支不可测应删；`$HOME` 展开与可执行位 | **采纳**：删 macOS 分支（D8）；保留 `100755` 并加 V14 守卫 |

**取证受限声明**：oracle 本机核对 `/proc/loadavg` 与 cgroup 时被权限层拒（`opencode.jsonc` 的 `"* /*": "deny"`），其 B6 关于容器 load 的结论当时基于通用语义。§0 Rev 1 的五个实测数字由主会话补做，方向与 oracle 的怀疑一致（它要求「实施前实测」，已执行并据此换掉信号）。

## 2.5 oracle 复审（第 2 轮，只验闭合）— `治理面判定: BLOCK`（3 处局部断缝）

| # | 断缝 | 处置 |
|---|---|---|
| NB1 | D5 的精确放行 token 写成相对 `scripts/build-budget.sh`，与 D7 强制绝对路径矛盾 ⇒ agent 照处方改完仍落「不可判定 ⇒ 拒」死循环 | **闭合**：D5 改成与 D7 逐字一致的 `-j"$($HOME/.config/opencode/scripts/build-budget.sh)"` 并加「必须逐字一致」警示；V7 钉同一串 |
| B5 未闭 | D6 认 `build-gate:` 前缀，但生产侧（D5 文案契约 / D8 降级文案）未保证产出该前缀 ⇒ 消费规则空转 | **闭合**：D5 文案契约补「首行以字面 `build-gate:` 开头」；D8 示例文案带前缀；V6 / V8 / V12 断言前缀在场 |
| B3 未闭 | 新增 generator 感知未给 `--target help` 留口，与 V7 放行语料判定相反 | **闭合**：D5 第 2 行补「不触发编译的目标 ⇒ 放行，不读 cache」；V11 扩为四条；V6 标注「非 help 目标」 |

**未跑第 3 轮的理由**：治理面预算 = oracle 1 审 + 1 复审（BLOCKER 仅允许 1 次复审）。复审已给出**逐字修法**，本稿按原文照抄；critic 第 1 轮在判定性提问①中确认这种闭合方式**可接受、不构成未闭合项**。

## 3. critic 第 1 轮 — REJECT / mergeable: no（1 BLOCKER）

- **BLOCKER**：`:210`（V7）与 `:101`（D5 判定表第 2 行）相反 —— V7 断言 `cmake --build d --target help` 放行并自称「验 D5 的 help 例外」，而 D5 全文**不存在**该例外（我上一轮修订时漏落地，V6/V7 已预设它存在）。属 arch BLOCKER ③（同一决策自相矛盾致实施二义）兼 ④（把未决写成已决）。
  **处置**：D5 第 2 行补入例外决策句（先行于 generator 判定）；V6 加「非 help 目标」；V7 加「须在 Ninja cache 夹具上测」；V11 三条扩四条。
- **SHOULD_FIX①** 元数据混修订史 / 轮次计数 → Status 缩为一行、沿革改指针（即本文件 §0）。**SHOULD_FIX②** D2② 缺时刻限定 → 补「**收缩后**（非起步瞬间）」。 **SHOULD_FIX③** D6 两条顺序使字面流程相反 → 改为「先重试，后交回（顺序即语义，勿倒读）」，`blocked` 置于「替换后仍失败」之后。
- **NIT①** 无回滚句 → `后果 / 代价` 增「止血路径（回滚）」条目。**NIT②** `ADR-commit-verification-gate` **D5⑧ 引用编号与所引内容不对位**（D5⑧ 实为「commit 必须单独成段」）→ 改正 D5 末段与 Parent 行：改引 **D6**，并声明「只判不改写载荷」在该篇是隐含的、本文是**首个明文判据**（由 V10 证伪）。
- critic 已代做的核对（本轮不重复）：D1 公式对 V1 八行 / 取整表五行 / 峰值推导 m=2⇒4、3⇒6、10⇒20 逐行复算通过；`-j1` 恒放行与 `jobs ≥ 1` 自洽；与四个既有 ADR/契约无冲突（选项③的取舍、D6 前缀是「登记在案的契约扩展」而非第二套标准、D3 零写盘与 `ADR-host-control-state-evidence-isolation` 动机同源）。

## 4. critic 复审（第 2 轮）— `APPROVE_WITH_CONDITIONS` / `mergeable: yes` / **0 BLOCKER**

**第 1 轮 BLOCKER 判定闭合**：help 例外现同时落位于 D5 判定表第 2 行（含「先行于 generator 判定」的次序与理由）、V6（「非 help 目标」）、V7（Ninja cache 夹具放行），四处无相反判定。本轮新增 diff（D6 调序 / 元数据删史 / 回滚条目）未引入新 BLOCKER。

| # | finding | 处置 |
|---|---|---|
| SHOULD_FIX① | 回滚条目自相缺口：「单独 `git revert` 提取 commit」与「lib/script 可留」不相容 —— `parseBuildRequests` 依赖提取出的段切分导出件、门控 import 同一模块 ⇒ 悬空 import 连纯查询也坏 | **已修**：改为「⚠ **回退单位不是单 commit** —— 须 `{#7 提取, #1 解析依赖, #6 门控}` 同批 revert；纯查询面在无引用方时才可单独留存」 |
| SHOULD_FIX② | `:64`（D2②）**上轮声称已闭、产物未落** —— 我实际把限定词写进了 `:59` 峰值行 | **已修**：`:64` 补「收缩后（`ceil(busy) ≥ base − 1`）」并显式对照「起步瞬间 `Σ = m × cap`」，两个数字标注分属两个时刻；顺带把该行错指的 `D7` 改 `D9` |
| NIT① | `:217`（V11）声称扩为四条、实读仍三条 —— **闭合摘要与产物不符** | **已修**：V11 补第四条「`Ninja` cache + `--target help` ⇒ 放行」 |
| NIT② | 回滚条目未点名**机读投影块** | **已修**：与 SHOULD_FIX① 同批写明「含机读投影块」，并点出漏还原的后果（V9 守卫对着残留副本） |

**critic 明确记为「推断、未验证」并移交后续的两件事**：① V8 / V12 / V13 须**新会话**实跑取原文证据（插件热加载生效时机）⇒ 交 builder 实施 + verifier 取证；② 本判据面无需第 3 轮 oracle（唯一 BLOCKER 属判定表与语料的**同向对齐**，未新增决策内容，落在 oracle 复审已给修法的同量级内）。

**6. 实施证据（2026-12-19，builder 批；ADR 只勾有证据的项）** — 位置在第 5 节之前，编号沿用计划，不新增小节标题：


| 判据 | 证据 |
|---|---|
| V1 取整与收缩表 | `tests/build-budget.test.ts`「V1 computeJobs 取整与收缩表」8 行全绿 |
| V2 起步峰值 | 同文件「V2 同瞬间起步：Σ = m × cap」断言 `[2,2,2]` 且 Σ=6；现网负载下的实测另见下（观测项） |
| V3 无效 env | 同文件「V3 无效 env 回落」6 例（含 `BUSY="1.9 2.0"` 多值、`SAMPLE_MS=0`） |
| V4 无状态 | 本仓连跑两次脚本：`git status --porcelain` 计数 **17 → 17**；`build-slots` 相关新增 0 |
| V5 跨仓一致 | 本仓 / `/workspace/project/CppTLM` / `/tmp/opencode/nogit` 三处调用同一绝对路径，`RDDF_BUILD_BUSY=0` ⇒ 均输出 `2` |
| V6 / V7 语料 | 19 条拒判 + 19 条放行全绿（含 `nice -n 10 ninja`、`ionice -c 3 make -j8`、`env X=1 cmake --build … -j8`、`cd build && ninja` 多段、`make -j1 -j8` 末位覆盖；负向集含 `echo "make -j4"` / `git log --grep ninja` / `bun test` / `make -n`） |
| **V8 门控真实生效** | 活体现场：本会话发 `ninja -C /tmp/opencode/no-such-build-dir` ⇒ 工具层返回 `build-gate: 第 1 段 \`ninja\` 被拒 —— 裸 \`ninja\` 默认 nproc+2 … 当前作业预算 jobs = 2`（命令**未执行**）；改写处方 token 后同一条命令**放行**，ninja 自己报 `chdir … No such file or directory` |
| V9 判别力 | `tests/config-guards.test.ts`「构建并发预算」块：投影逐字派生 + 4 类内存突变（脚本路径 / env 名 / entries / 相对路径 token）+ 重复副本，全绿 |
| V10 不改写载荷 | 单测断言 `event.input.command` 逐字不变；V8 的现场第二次调用亦证明命令原样到达 shell |
| V11 generator 四条 | `Unix Makefiles` 放 / `Ninja` 拒 / 无 cache 放 / `Ninja + --target help` 放，四条实跑绿 |
| V13 活体在场性 | `opencode api get /api/plugin` ⇒ `local` 条目 `plugins/build-gate.ts` `state.status = **active**`（7 个本地插件全 active） |
| V15 commit-gate 零行为回归 | `bun test tests/commit-gate*.test.ts` ⇒ **257 pass / 0 fail**（提取 `splitCommandSegments` + 导出三件未改判定） |
| **未勾：V12** | 只完成一半：常规拒判的前缀在场已由 V6/V8 证得；「预算不可用」降级分支的实跑 + `verifier` 把它归 `blocked` 不产 `ac-fail` 尚无端到端用例 ⇒ 留 verifier 批 |
| **未勾：V14** | 真源三导出 + 文件系统可执行位已由守卫证；`git ls-files -s = 100755` 本批**人工核验**（`git add` 后实测 100755）。不做成机器守卫的原因：登记真实仓 git 调用需改 `REAL_REPO_GUARDS`，而该数组被 `role-class-write-set.json` edits[124] 整块逐字锚定 ⇒ 会触发回滚清单漂移（已登记进债指针，待 architect 定性） |
| 全量 | `bun test tests/` ⇒ **1889 pass / 7 fail / 1 skip**；7 条红**全部**属另一会话在途改动（`opencode.jsonc.opencode-go` 换 agent 模型 + `model-fallback.json` +60 行）引发的模型清单族（`tests/model-catalog.test.ts` §3 / §3b），与本批无交集 |


| 完成标志（5 条） | 状态 |
|---|---|
| ① 四要素齐（元数据 / 选项表 ≥3 行含结论+理由 / 独立后果 代价章 / Verification 前瞻判据） | ✅ 选项表 7 行；AC 映射按「change 未立项可暂缺」规则留空，回填义务已写在元数据 |
| ② oracle + critic 双审、BLOCKER 全闭并经 1 次复审确认 | ✅ oracle 2 轮（10 BLOCKER 累计全闭）、critic 2 轮（0 BLOCKER / mergeable: yes）；预算 metis 1 / oracle 2 / critic 2 **恰好用满未越界** |
| ③ Status 由 Draft 转已决 | ✅ Accepted（2026-12-19） |
| ④ 关联 change 已落库或登记 | ✅ `backlog: build-concurrency-budget`（architect 不建 openspec change；立项与 AC 编号由 planner/builder 阶段补，之后回填指针与 AC 映射 = 跨角色收口） |
| ⑤ 审稿报告落 `.rddf/reviews/` 且 ADR 写指针 | ✅ 本文件；ADR 元数据「审稿报告」行已指向此处 |

**遗留（不静默）**：

1. **本 ADR 的实施 = 下一个动作**，由 builder 角色承担；P1 / P2 分期与 P2 的 tripwire 见 D10。
2. **V8 / V12 / V13 的实跑证据**目前为 0（前瞻判据本就不该在 ADR 里勾）⇒ 由 verifier 在实施后取证。
3. **总量 bound 的诉求未满足**（D2 三条「不宣称」）：若用户底线是「`Σ` 绝不超过核数」，须推翻 D2/D3 改走选项 ③（宿主级 `flock` 计数信号量 + 持锁 wrapper），另立 ADR。已在对话中向用户点明，未默认替其选择。
4. **本批未提交 git**（新文件 `docs/adr/ADR-build-concurrency-budget.md` + 本报告均 untracked）⇒ 提交属 builder 侧动作，走 commit 验证门。
