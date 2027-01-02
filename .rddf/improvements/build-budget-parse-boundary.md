---
状态: 待审查
优先级: P1
---
# improvement: build-budget-parse-boundary —— 构建并发判据的解析边界补齐（双横线等号旗标 + 短选项簇 + 裸 shell 展开符）

> 5 段草稿（Why / What Changes / Acceptance / Capabilities / Impact）。planner 产出（2026-01-02）。
> 来源：change `heavy-offload-gate`（已归档 `openspec/changes/archive/2027-01-02-heavy-offload-gate/`）的 proposal `## Out of Scope`「P1 遗留 backlog」4 条中的 2 条 —— ①「`scanJobFlags` 的 `--jobs=8`/`--parallel=8` 等号形态取不到 flag」；③「`hasShellSyntax` 未覆盖裸 `~`/`{a,b}`」。另 2 条：一条**已正式作废**（见 §未决）、一条已独立为 `heavy-offload-changelog-create-inflight`（该稿带 L2 义务，不与本稿混批）。
> 关联 change：**未立项**（本稿是 improvement 草稿；`openspec/changes/<name>/` 由 rdd-builder P0 创建，不在本稿范围）。
> 归属：**builder**（实现 + 语料表 + 判别力用例）；治理面：`lib/**` + `tests/**` 的断言增删 ⇒ 按治理面作用域表须 **oracle → critic** 审。
> L2 关系：**本批零清单锚点影响** —— 预期改动路径（`lib/build-budget.ts` / `lib/heavy-offload.ts` / `tests/build-budget.test.ts` / `tests/heavy-offload.test.ts`）**均不在**任何回滚清单的 `edits[].find` 命中路径上 ⇒ 清单内容哈希不变 ⇒ **无需重切锚点、无需重 drill**。⚠ 唯一例外见 §范围 的硬约束（`lib/build-budget.ts` 的 **import 块**被 `commit-gate.json` 锚定）。
> planner 审查：metis 1 轮（2026-01-02，与 `heavy-offload-changelog-create-inflight` 批量合并为 1 轮）。采纳/不采纳见 §metis 结论。
> 产品侧 `add-improve` 门禁：**本仓无 `.rddf/roadmap.md` ⇒ `**主题**:` 的 Theme 列不可满足** ⇒ 该门禁对本仓**结构上不可过**（既有 61 份稿同样如此，含 `heavy-offload-gate.md`）⇒ 按工件归属规则第 3 条走**内置流程**（5 段草稿形态与本仓既有稿一致）；门禁其余各项（`## 架构依据` / `## 范围` / `## 关键场景` / `## Acceptance`≥3 / YAML frontmatter）**已满足**。

## 架构依据

`lib/build-budget.ts` 与 `lib/heavy-offload.ts` 是本仓「构建并发」与「重任务外派」两条判据链的**唯一真源**（`plugins/build-gate.ts` 的门控、`lib/heavy-offload.ts` 的投影块与文案都由它们派生）。两条链都靠**纯函数解析 argv** 得出结论 ⇒ 解析器的边界形态直接决定「拦」还是「放行」；漏判不是「文案不准」，而是**该拦的构建直接压在本容器 4C/16G 上**。

planner 已把三处漏判**定位到单行根因**（复现命令与输出见 §Acceptance 的证据行；基线 = 本仓 `openspec/heavy-offload-gate` @ `29fc484`）：

1. **双横线等号形态被静默丢弃**（`lib/build-budget.ts:288`）：

   ```ts
   flag = v.startsWith("-j") ? "-j" : v.split(/[=-]/)[0]!
   ```

   对 `--jobs=8` / `--parallel=8`：`startsWith("-j")` 为假（第二字符是 `-` 不是 `j`）⇒ 落到 `v.split(/[=-]/)[0]` ⇒ **`"--jobs=8".split(/[=-]/)[0] === ""`**（前导 `-` 先被切掉，首元素是空串）⇒ `flag = ""` ⇒ `if (!flag) continue` ⇒ **该旗标被静默丢弃** ⇒ `explicit` 保持 `null`。

   后果链：`judgeRequest`（`lib/build-budget.ts:398`）的显式值分支判据是 `typeof req.explicit === "number"`（`null` 的 `typeof` 是 `"object"`）⇒ **跳过**该分支 ⇒ `make` / `gmake` 落到「裸 make = 串行」放行分支（`:402`）⇒ **放行**。实测同一旗标的两种写法判定相反：`make --jobs 8`（空格形态 ⇒ `explicit=8`）**拒**，`make --jobs=8`（等号形态 ⇒ `explicit=null`）**放行**。

2. **短选项簇不被识别**（同一函数）：`-kj8` / `-sj8` 这类**整 token**既不匹配 `/^-j(\S*)$/`，也不在 `JOB_FLAGS_WITH_VALUE` ⇒ 被丢弃 ⇒ `explicit=null` ⇒ `make` 放行 ⇒ 实测 `make -kj8` **不拦**（`-j8` 拦）。

3. **裸 shell 展开符不被识别**（`lib/heavy-offload.ts::hasShellSyntax`）：覆盖 `> < \` $ * ? [` 与引号内展开，但**不覆盖裸 `~` 与 `{`/`}`**。仓内契约已写明 argv 直传 = **字面 argv**（`lib/heavy-offload.ts:278-279`：「`-- make -j8` 会把 `>` / `$(nproc)` 当**字面 argv**」，故含 shell 语义必须 `-- bash -lc '<整串>'` 让远端 shell 解释）⇒ `make -j8 ~/{a,b}` 被判「无 shell 语法」⇒ 走 argv 直传 ⇒ 远端**不展开** `~` 与 `{a,b}` ⇒ 交给远端的命令与用户原意不等价（静默失真，不报错）。

三处同属「**门控判据的解析边界漏判**」族：形态没被识别 ⇒ 该拦的放行 / 该换形态的不换。①② 同在 `scanJobFlags`（同一处提取逻辑的两个面），③ 在 `hasShellSyntax`；三者共用同一套**分词器与判别力范式**（语料表 + 变异必红），故同批修。

## 范围

- **In Scope**
  - `lib/build-budget.ts::scanJobFlags`：双横线等号形态（`--jobs=<n>` / `--parallel=<n>`）的旗标提取（当前产出空串 ⇒ 静默丢弃）；短选项簇（`-kj8` / `-sj8` 等 `-<字母><值>` 形态中含并发旗标者）的识别。**只改旗标/数值的提取，不改 `judgeRequest` 的判定阈值与策略**（并发预算、`nproc+2` 默认规则、generator 感知、`-l` 自限放行一律不动）。
  - `lib/heavy-offload.ts::hasShellSyntax`：裸 `~` 与 `{`/`}` 的识别（未引号且未转义者）。
  - `tests/build-budget.test.ts`：①② 的语料 + 判别力用例；`tests/heavy-offload.test.ts`：③ 的语料 + 判别力用例。
- **硬约束（违反即本批范围扩大）**
  - ⚠ **不得改 `lib/build-budget.ts` 的 import 块**（文件头部 `import { type Token, containsCommandSubstitution, … } from "./commit-gate"`）—— 该块被 `.rddf/rollback/commit-gate.json` 的 `edits[50]` **逐字锚定**（180 字符）⇒ 改动它 ⇒ 该清单不可执行 + 守卫红 ⇒ 必须走 L2（重切 `find` + 重 drill + 回填 `last_drill`）。⇒ **修法必须函数体内自足**（不得新增 import）。机判：`git diff` 的 import 块为空 **且** `planDrill(commit-gate.json)` 对当前树无 `find_count`。
  - ⚠ 若实现须碰任何清单 `find` 命中路径（`prompts/build.md` / `AGENTS.md` / `tests/config-guards.test.ts` / `docs/architecture/README.md` / `docs/CHANGELOG.md` / `.rddf/rollback/pending/**`）⇒ **本批范围扩大**，须同批重切 `find` + 重跑隔离副本 drill + 回填 `last_drill`，并**回 planner 重新评估**。
- **Out of Scope**
  - 不改 `judgeRequest` 的判定阈值与策略；不改 P1 已落地的 heavy-offload 判定表（`parseHeavyRequests` / `evaluateHeavyCommand` / 投影渲染）与 V1/V2 语料表（AC1–AC10 已 PASS）。
  - 不碰 `plugins/build-gate.ts`；不建 `plugins/heavy-gate.ts`（P2 仍 NO-GO）。
  - 不改 `docs/architecture/heavy-offload-gate.md` 的蓝图段（`plugins/heavy-gate.ts` 接线标注）—— 属 P2 文档债，与本稿无关。
  - 不做 P2。

## 关键场景

- GIVEN 预算 `jobs = 4` WHEN 执行 `make --jobs=8` THEN 门控**拒**，诊断指明显式值与预算的比较；与 `make --jobs 8` 的判定**逐字相同**（同预算下同拒；预算调到 8 时同放行）。
- GIVEN `make -kj8` / `make -sj8` WHEN 解析 THEN 显式值 = 8 ⇒ **拒**（与 `make -j8` 同判）。
- GIVEN `--jobs` / `--parallel` **无值**、或 `--jobs=`（空值） WHEN 解析 THEN 仍判 `unbounded`（不得当成 8，也不得当成缺省）。
- GIVEN `--jobs=+8` / `--jobs=8.0` / `--jobs=$N` WHEN 解析 THEN 判 `indeterminate`（拒）。
- GIVEN 重复旗标 WHEN 解析 THEN 末位覆盖语义不变（`-j8 --jobs=2` ⇒ 放行；`-j2 --jobs=8` ⇒ 拒）。
- GIVEN `make -- --jobs=8`（`--` 之后） WHEN 解析 THEN 不当作并发旗标（既有语义不变）。
- GIVEN 既有 query 语料（`ninja -n` / `make -p` / `cmake --build d --target help` / `cargo test -- --list`） WHEN 解析 THEN 判定不变。
- GIVEN 命令含裸 `~` 或 `{a,b}`（如 `make -j8 ~/{a,b}`） WHEN 判定调用形态 THEN 走 `-- bash -lc '<整串>'`，**不**走 argv 直传。
- GIVEN 双引号内 `~`、转义 `\~`、单元素 `{a}`、非词首 `foo~bar`、单引号内 `~/{a,b}` WHEN 判定 THEN 仍走 argv 直传（**不误伤**：这些不是 shell 展开语义）。

## Why

- 漏拦的代价不对称：`make --jobs=8` 被放行 ⇒ 8 路并行直接压在本容器（4C/16G、Swap 0、常驻 ~10 会话）⇒ 与常驻会话争抢 ⇒ 工具调用变慢、其它会话超时；而「多拦一次」的代价只是多走一次外派 ⇒ 解析边界应**偏保守**（宁可 `indeterminate` / 拒，不可放行）。
- 形态不一致会自我腐蚀判据的可信度：同一旗标「空格写法拒、等号写法放行」⇒ 语料表与诊断都失去参照 ⇒ 人和 agent 都会误以为门控是随机的 ⇒ 治理面（`prompts/build.md` 的规则节）赖以成立的「判据可点数」前提被破坏。
- 裸展开符丢失是**静默**的：命令不报错、退出码正常，只是构建了错误的东西（`~` 不展开 ⇒ 路径错；`{a,b}` 不展开 ⇒ 只建了字面量目录）⇒ 比报错更难发现。
- 与本仓既有纪律一致：本仓对「判据漏判」一贯按「可证伪 + 变异必红」处理（语料表驱动），本稿延续该范式。

## What Changes

1. **`lib/build-budget.ts::scanJobFlags` · 双横线等号形态**：修掉「`split(/[=-]/)[0]` 在前导 `-` 上产出空串」这一根因（旗标名提取不得依赖 `split[0]`；`-j` 紧邻/分离两形态与 `--jobs`/`--parallel` 的空格/等号四形态一律解析出显式值）。**修法须函数体内自足**（不得新增 import ⇒ 见 §范围 硬约束）。
2. **`lib/build-budget.ts::scanJobFlags` · 短选项簇**：识别 `-<字母><值>` 形态中**含并发旗标**者（`-kj8` / `-sj8` / …）⇒ 解析出显式值 8。取值语义与 `-j8` 一致（末位覆盖、无值 ⇒ unbounded）。
3. **`lib/heavy-offload.ts::hasShellSyntax` · 裸展开符**：识别**未引号且未转义**的 `~` 与 `{`/`}` ⇒ 触发 `bash -lc` 形态；**引号内 / 转义 / 非词首**形态**不**触发（避免把字面量当 shell 语义）。
4. **语料表与判别力用例**：`tests/build-budget.test.ts` + `tests/heavy-offload.test.ts` 各补形态语料 + 变异必红用例（AC1–AC4）。
5. **零清单影响**：不动任何清单 `find` 命中路径（含 `lib/build-budget.ts` 的 import 块）⇒ 清单内容哈希不变 ⇒ 无 drill 义务（AC5）。

## Acceptance

- **AC1 · 双横线等号形态解析出显式值**：`parseBuildRequests("make --jobs=8")` / `("gmake --parallel=8")` / `("cmake --build d --parallel=8")` 的 `explicit` 均为 `8`（**当前分别为 `null` / `null` / `null`** —— 证据见下）。
  **红证据**：把旗标名提取改回 `v.split(/[=-]/)[0]` ⇒ 该用例红（实测变异）。
- **AC2 · 同一旗标两种写法判定一致**：在同一预算下，`evaluateBuildCommand("make --jobs=8")` 与 `("make --jobs 8")` 的**判定与诊断文本逐字相同**（预算 4 ⇒ 都拒；预算 8 ⇒ 都放行）。
  **红证据**：只让解析器认等号形态、但判定分支仍跳过 `null` ⇒ 两者判定不一致 ⇒ 该用例红。
- **AC3 · 短选项簇被识别**：`parseBuildRequests("make -kj8")` / `("make -sj8")` 的 `explicit` 为 `8`，且 `evaluateBuildCommand("make -kj8", {jobs:4})` **拒**（与 `make -j8` 同判）。
  **红证据**：去掉短选项簇识别 ⇒ 该用例红。
- **AC4 · 不误伤既有形态**：`--jobs` / `--parallel` 无值 ⇒ `unbounded`；`--jobs=`（空值）⇒ `unbounded`；`--jobs=+8` / `--jobs=8.0` / `--jobs=$N` ⇒ `indeterminate`；重复旗标末位覆盖不变（`-j8 --jobs=2` 放行 / `-j2 --jobs=8` 拒）；`make -- --jobs=8` 不当作旗标；既有 query 语料判定不变。
  **红证据**：把无值形态当 8 ⇒ 该用例红。
- **AC5 · `hasShellSyntax` 四格 + 不误伤**：裸 `~/{a,b}` ⇒ 调用形态为 `-- bash -lc '<整串>'`；**双引号内 `~`、转义 `\~`、单元素 `{a}`、非词首 `foo~bar`、单引号内 `~/{a,b}`** ⇒ 仍走 argv 直传。断言一律走 **`evaluateHeavyCommand` 的输出文案**（`hasShellSyntax` 是模块私有、未导出 ⇒ 不得直接测它）。
  **红证据**：移除 `~`/`{` 检测 ⇒ 该用例红（变异）；把引号内的 `~` 也当 shell 语义 ⇒ 「不误伤」那半红。
- **AC6 · 零回归 + 零清单影响 + 不改 import 块**：`bun test tests/build-budget.test.ts` + `bun test tests/heavy-offload.test.ts` 全绿且**相对改动前既有用例集零减少**；`bun test tests/rollback-manifests.test.ts tests/rollback-registry.test.ts` 全绿；**`git diff` 的 `lib/build-budget.ts` import 块为空**；`planDrill(commit-gate.json)` 对当前树**无 `find_count`**；`.rddf/rollback/heavy-offload-gate.json` 与 `commit-gate.json` 的内容哈希**不变** ⇒ `last_drill` 无需重跑（V8 仍绿）。
- **AC7 · 治理面审稿**：`lib/**` + `tests/**` 的断言增删 ⇒ 按治理面作用域表走 **oracle → critic** 必审；审稿记录落 `.rddf/reviews/`。

### 证据（可复核：命令 + 输出 + 基线）

- **基线**：本仓 `openspec/heavy-offload-gate` @ `29fc484`（`lib/build-budget.ts` 与 `lib/heavy-offload.ts` 均未改动）。
- **复现命令**（在仓库根执行）：

  ```bash
  bun -e 'const {parseBuildRequests,evaluateBuildCommand}=await import("./lib/build-budget.ts");
  const ctx={jobs:4,readGenerator:()=>null,cwd:"/home/ubuntu/proj"};
  for (const c of ["make --jobs=8","make --jobs 8","make -j8","make -kj8","make -sj8","ninja --parallel=8","cmake --build d --parallel=8"])
    console.log(c, "explicit=", parseBuildRequests(c)[0]?.explicit, "block=", !!evaluateBuildCommand(c,ctx).block)'
  ```

- **实测输出**（基线 `29fc484`）：

  ```
  make --jobs=8                  explicit= null   block= false
  make --jobs 8                   explicit= 8      block= true
  make -j8                        explicit= 8      block= true
  make -kj8                       explicit= null   block= false
  make -sj8                       explicit= null   block= false
  ninja --parallel=8              explicit= null   block= true    ← 靠「裸 ninja 默认 nproc+2」兜住，非读到显式值
  cmake --build d --parallel=8    explicit= null   block= false   ← 无 cache ⇒ generator 未知 ⇒ 放行
  ```

- **单行根因的可判定证据**：`bun -e 'console.log(JSON.stringify("--jobs=8".split(/[=-]/)[0]))'` ⇒ `""`；而 `"-j8".split(/[=-]/)[0]` 亦为 `""`（但 `-j8` 走 `startsWith("-j")` 真分支 ⇒ 不受影响）⇒ 根因落在 `lib/build-budget.ts:288` 的旗标名提取。
- **交叉验证（排除「导入到别的文件」这一假象）**：把 `lib/build-budget.ts` 逐字节复制为 `lib/bb-copy.ts`，**两个模块名分别导入**并跑同一组命令 ⇒ 输出一致 ⇒ 上述行为是**行为事实**，非导入/缓存假象。
- **三点插桩（判据落点）**：在 `scanJobFlags` 内插桩（token → `m` → `flag`）可见：`m` 命中（`["--jobs=8","8"]`）但 `flag` 为空 ⇒ 该 token 在 `if (!flag) continue` 处被丢弃 ⇒ 与上表一致。

## Capabilities

- 构建并发门控对**旗标书写形态**不再敏感：`-j8` / `-j 8` / `--jobs 8` / `--jobs=8` / `--parallel=8` / `-kj8` 等价 ⇒ 判据不再依赖写法。
- 沙箱调用形态选择覆盖裸 `~` 与花括号展开 ⇒ 交给远端的命令与用户原意等价。
- 新增「双横线等号 + 短选项簇 + 裸展开符」的可证伪语料（变异必红）⇒ 该判据面后续不会被静默改坏。

## Impact

- **行为变更**：门控**更严**（`make --jobs=8` / `make -kj8` 由放行变拒）；含裸 `~`/`{a,b}` 的命令由 argv 直传改 `bash -lc`。
- **风险**：更严 ⇒ 出现「以前能跑、现在被拦」的命令（正是意图）；`bash -lc` 形态对含引号的命令更重（整串转义）—— 但仅在确有 shell 语义时才切换。
- **零 API / 零投影变更**：不改导出签名、不改投影块 ⇒ `tests/config-guards.test.ts` 的投影守卫无须动 ⇒ 清单零影响、无需 drill。
- **可回滚**：改动集中在两个纯函数 + 两个测试文件 ⇒ 回滚 = 撤该批提交（无清单条目、无 `last_drill` 失效）。

## 未决 / 另案 / 不做

- **已正式作废**：原 backlog 条目「125 出路两处缺 `HEAVY_LOCAL=1` 段前缀」——其前提是 **P2 工具层门控存在**（回落本地时需绕过门控）；P2 已按 AC9 量化门 **NO-GO** + 用户签批不实施 ⇒ **无门控可绕过 ⇒ 前提消失** ⇒ 不再跟踪，不在本稿改 `AGENTS.md` / `prompts/build.md` 的 125 出路文案。
- **另案**：原 backlog 条目「CHANGELOG 未提『创建在途按创建名回捞』」**不在本稿** ⇒ 已独立为 improvement `heavy-offload-changelog-create-inflight`（带 L2 锚点重切 + 隔离副本 drill ⇒ 不与本稿的无锚点修复混批）。
- **不做**：不改 `prompts/build.md` 的构建并发纪律段；不改 `docs/architecture/heavy-offload-gate.md`；不建 P2。
- **实现期约束（非待查项）**：本稿的根因已定位到单行（`lib/build-budget.ts:288`），不属「机制未查清」；但**修法不得新增 import**（import 块被 `commit-gate.json` 锚定）⇒ 若某修法必须新增 import ⇒ 范围扩大 ⇒ 须同批做 L2 并回 planner 重评。

## metis 结论（2026-01-02，planner 侧固定审稿人，1 轮；材料非判据）

**已采纳（据其意见修订本稿）**：
① **证据形态**：AC 不得以「已实测」当证据 ⇒ §Acceptance 的「证据（可复核：命令 + 输出 + 基线）」补齐命令、输出与基线 sha；「已实测 null/null/null」这类无出处断言删除。
② **硬约束机判化**：`lib/build-budget.ts` 的 import 块被 `commit-gate.json` `edits[50]` 逐字锚定 ⇒ 写进 §范围 硬约束 + AC6 的两条机判（`git diff` 该块为空、`planDrill(commit-gate.json)` 无 `find_count`）；修法须函数体内自足。
③ **AC 精简**：原 AC3「不误伤既有形态」与既有 V7 语料重复 ⇒ 并入 AC4；原 AC5「机制可查」是流程约束而非验收判据 ⇒ 降级为 §What Changes / §未决 的实现期约束（机制已查明，不再是未决项）。
④ **`hasShellSyntax` 判据可判化**：补四格边界（双引号内 `~`、转义 `\~`、单元素 `{a}`、非词首 `~`）+ 断言一律走 `evaluateHeavyCommand` 输出（该函数模块私有、未导出）。
⑤ **措辞修正**：「两处共用语料表」不成立（分属两个测试文件）⇒ 改为「共用分词器与判别力范式」。
⑥ **短选项簇**：metis 提出的候选靶 `-kj8` / `-sj8` 经实测**确为真洞** ⇒ 纳入 AC3（并保留其作为独立于等号形态的第二面）。

**未采纳（附理由）**：
⑦ metis 的 P0-1「按源码静态追踪，等号形态本应被拦 ⇒ 删该半支」⇒ **不采纳**：planner 的实测与三点插桩显示 `flag` 提取在**前导 `-`** 上产出空串（`"--jobs=8".split(/[=-]/)[0] === ""`），静态追踪漏了这一步；两个逐字节相同的模块副本分别导入亦复现同一行为 ⇒ 该半支**成立**且根因已定位到 `lib/build-budget.ts:288` ⇒ 保留并据此写 AC1/AC2。
⑧ metis 建议草稿 1 缩为仅 `hasShellSyntax`、或把 `-kj8` 硬塞同批 ⇒ **不采纳**：等号形态根因已查明且与短选项簇同属 `scanJobFlags` 的旗标提取面 ⇒ 同批修（改动面小、无锚点影响）；若实现批发现两者需要不同的提取策略，可只落地其一（AC 逐条可判 ⇒ 不阻塞其余条目）。
