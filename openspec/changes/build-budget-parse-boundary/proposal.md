# build-budget-parse-boundary

**ac_sharing**: full
**source_improvement**: build-budget-parse-boundary
**siblings**: []

## Why

`lib/build-budget.ts` 与 `lib/heavy-offload.ts` 是本仓「构建并发」与「重任务外派」两条判据链的**唯一真源**（`plugins/build-gate.ts` 的门控、重任务外派链的投影块与文案都由它们派生）。两条链都靠**纯函数解析 argv** 得出结论 ⇒ 解析器的边界形态直接决定「拦」还是「放行」；漏判不是「文案不准」，而是**该拦的构建直接压在本容器 4C/16G 上**（Swap 0、常驻 ~10 会话）。

已定位到**三处漏判**，根因均为**单行**：

1. **双横线等号形态被静默丢弃**（`lib/build-budget.ts:288`）：`flag = v.startsWith("-j") ? "-j" : v.split(/[=-]/)[0]!` —— 对 `--jobs=8` / `--parallel=8`，`startsWith("-j")` 为假（第二字符是 `-` 不是 `j`）⇒ 落到 `v.split(/[=-]/)[0]` ⇒ **`"--jobs=8".split(/[=-]/)[0] === ""`**（前导 `-` 先被切掉，首元素为空串）⇒ `flag = ""` ⇒ `if (!flag) continue` ⇒ **该旗标被丢弃** ⇒ `explicit` 保持 `null`。
   后果链：`judgeRequest`（`lib/build-budget.ts:398`）的显式值分支判据是 `typeof req.explicit === "number"`（`null` 的 `typeof` 是 `"object"`）⇒ **跳过**该分支 ⇒ `make` / `gmake` 落到「裸 make = 串行」放行分支（`:402`）⇒ **放行**。实测同一旗标的两种写法判定相反：`make --jobs 8`（空格形态）**拒**、`make --jobs=8`（等号形态）**放行**。
2. **短选项簇不被识别**（同一函数）：`-kj8` / `-sj8` 这类整 token 既不匹配 `/^-j(\S*)$/`、也不在 `JOB_FLAGS_WITH_VALUE` ⇒ 被丢弃 ⇒ `explicit=null` ⇒ `make` 放行 ⇒ 实测 `make -kj8` **不拦**（而 `make -j8` 拦）。
3. **裸 shell 展开符不被识别**（`lib/heavy-offload.ts::hasShellSyntax`）：覆盖 `> < \` $ * ? [` 与引号内展开，但**不覆盖裸 `~` 与 `{`/`}`**。仓内契约已写明 argv 直传 = **字面 argv**（`lib/heavy-offload.ts:278-279`：「`-- make -j8` 会把 `>` / `$(nproc)` 当**字面 argv**」，故含 shell 语义必须 `-- bash -lc '<整串>'` 让远端 shell 解释）⇒ `make -j8 ~/{a,b}` 被判「无 shell 语法」⇒ 走 argv 直传 ⇒ 远端**不展开** `~` 与 `{a,b}` ⇒ 交给远端的命令与用户原意不等价（**静默**失真，不报错）。

## What Changes

**In Scope**:

- **W1 `lib/build-budget.ts::scanJobFlags` · 旗标名提取**：修掉「`split(/[=-]/)[0]` 在前导 `-` 上产出空串」这一根因（旗标名提取**不得依赖 `split[0]`**）。修法须**函数体内自足**（见「硬约束」）。
  - 覆盖形态：`-j8` / `-j 8` / `--jobs 8` / `--jobs=8` / `--parallel 8` / `--parallel=8` 一律解析出显式值。
  - **无值**形态（`--jobs` / `--parallel` 单独出现、`--jobs=` 空值）仍判 `unbounded`；`-l <n>` 仍自限放行；`-j0` 仍 `unbounded`；值是变量/命令替换/非整数仍 `indeterminate`；重复旗标**末位覆盖**语义不变。
- **W2 `lib/build-budget.ts::scanJobFlags` · 短选项簇**：识别 `-<字母><值>` 形态中**含并发旗标**者（`-kj8` / `-sj8` / …）⇒ 解析出显式值 8（取值语义与 `-j8` 一致）。
- **W3 `lib/heavy-offload.ts::hasShellSyntax` · 裸展开符**：识别**未引号且未转义**的 `~` 与 `{`/`}` ⇒ 触发 `bash -lc` 形态；**引号内 / 转义 / 非词首 / 单元素花括号**形态**不**触发（字面量不是 shell 语义）。
- **W4 语料表与判别力用例**：`tests/build-budget.test.ts`（W1+W2）与 `tests/heavy-offload.test.ts`（W3）各补形态语料 + **变异必红**用例。

**硬约束（违反即本 change 范围扩大）**:

- ⚠ **不得改 `lib/build-budget.ts` 的 import 块**（文件头部 `import { type Token, containsCommandSubstitution, … } from "./commit-gate"`）—— 该块被 `.rddf/rollback/commit-gate.json` 的 `edits[50]` **逐字锚定**（180 字符）⇒ 改动它 ⇒ 该清单不可执行 + 守卫红 ⇒ 必须走 L2（重切 `find` + 重 drill + 回填 `last_drill`）⇒ **修法必须函数体内自足（不得新增 import）**。机判：`git diff` 的 import 块为空 **且** `planDrill(commit-gate.json)` 对当前树无 `find_count`。
- ⚠ 若实现须碰任何清单 `find` 命中路径（`prompts/build.md` / `AGENTS.md` / `tests/config-guards.test.ts` / `docs/architecture/README.md` / `docs/CHANGELOG.md` / `.rddf/rollback/pending/**`）⇒ **范围扩大**，须同批重切 `find` + 重跑隔离副本 drill + 回填 `last_drill`，并**回 planner 重新评估**。

**关键场景**:

- GIVEN 预算 `jobs = 4` WHEN 执行 `make --jobs=8` THEN 门控**拒**，诊断指明显式值与预算的比较；与 `make --jobs 8` 的判定**逐字相同**（同预算下同拒；预算调到 8 时同放行）。
- GIVEN `make -kj8` / `make -sj8` WHEN 解析 THEN 显式值 = 8 ⇒ **拒**（与 `make -j8` 同判）。
- GIVEN `--jobs` / `--parallel` **无值**、或 `--jobs=`（空值） WHEN 解析 THEN 仍判 `unbounded`。
- GIVEN `--jobs=+8` / `--jobs=8.0` / `--jobs=$N` WHEN 解析 THEN 判 `indeterminate`（拒）。
- GIVEN 重复旗标 WHEN 解析 THEN 末位覆盖语义不变（`-j8 --jobs=2` ⇒ 放行；`-j2 --jobs=8` ⇒ 拒）。
- GIVEN `make -- --jobs=8`（`--` 之后） WHEN 解析 THEN 不当作并发旗标（既有语义不变）。
- GIVEN 既有 query 语料（`ninja -n` / `make -p` / `cmake --build d --target help` / `cargo test -- --list`） WHEN 解析 THEN 判定不变。
- GIVEN 命令含裸 `~` 或 `{a,b}`（如 `make -j8 ~/{a,b}`） WHEN 判定调用形态 THEN 走 `-- bash -lc '<整串>'`，**不**走 argv 直传。
- GIVEN 双引号内 `~`、转义 `\~`、单元素 `{a}`、非词首 `foo~bar`、单引号内 `~/{a,b}` WHEN 判定 THEN 仍走 argv 直传（**不误伤**）。

**Out of Scope**:

- **不改 `judgeRequest` 的判定阈值与策略**（并发预算、`nproc+2` 默认规则、generator 感知、`-l` 自限放行一律不动）。
- **不改 P1 已落地的 heavy-offload 判定表**（`parseHeavyRequests` / `evaluateHeavyCommand` / 投影渲染）与 V1/V2 语料表（AC1–AC10 已 PASS，见 `openspec/changes/archive/2027-01-02-heavy-offload-gate/`）。
- **不碰 `plugins/build-gate.ts`**；**不建 `plugins/heavy-gate.ts`**（P2 仍 NO-GO，见 `docs/adr/ADR-heavy-offload-gate.md` 的 Status 行）。
- **不改 `docs/architecture/heavy-offload-gate.md`** 的蓝图段（`plugins/heavy-gate.ts` 接线标注）—— 属 P2 文档债。
- **不做 P2**。
- **已正式作废的 backlog 条目**：「125 出路两处缺 `HEAVY_LOCAL=1` 段前缀」—— 前提是 **P2 工具层门控存在**（回落本地需绕过门控）；P2 已按 AC9 量化门 **NO-GO** + 用户签批不实施 ⇒ **无门控可绕过 ⇒ 前提消失** ⇒ 不再跟踪，**不改** `AGENTS.md` / `prompts/build.md` 的 125 出路文案。
- **另案**：CHANGELOG v2.132 未提「创建在途按创建名回捞」⇒ 已独立为 `heavy-offload-changelog-create-inflight`（带 L2 锚点重切 + 隔离副本 drill ⇒ 不与本 change 混批）。

## Capabilities

- **MUST**：构建并发门控对**旗标书写形态**不再敏感（`-j8` / `-j 8` / `--jobs 8` / `--jobs=8` / `--parallel=8` / `-kj8` 等价）；沙箱调用形态选择覆盖裸 `~` 与花括号展开；新增形态语料**变异必红**。
- **MUST NOT**：不改 `judgeRequest` 的阈值与策略；不改 `lib/build-budget.ts` 的 import 块（清单锚点）；不新增 import；不碰任何清单 `find` 命中路径（除非按「硬约束」升级范围）；不建 P2；不改 125 出路文案。

## Impact

- **触及**：`lib/build-budget.ts`（`scanJobFlags` 旗标提取 + 短选项簇）· `lib/heavy-offload.ts`（`hasShellSyntax`）· `tests/build-budget.test.ts` · `tests/heavy-offload.test.ts`。
- **行为变更**：门控**更严**（`make --jobs=8` / `make -kj8` 由放行变拒）；含裸 `~`/`{a,b}` 的命令由 argv 直传改 `bash -lc`。
- **风险**：更严 ⇒ 出现「以前能跑、现在被拦」的命令（正是意图）；`bash -lc` 形态对含引号的命令更重（整串转义）—— 仅在确有 shell 语义时才切换。
- **零 API / 零投影变更**：不改导出签名、不改投影块 ⇒ `tests/config-guards.test.ts` 的投影守卫无须动 ⇒ **清单零影响、无需 drill**。
- **审查**：治理面（`lib/**` + `tests/**` 的断言增删）⇒ **oracle → critic 必审**。
- **L2**：零（本 change 不改任何清单 `find` 命中路径 ⇒ `last_drill` 内容哈希不变 ⇒ V8 仍绿）。

## Acceptance

- **AC1 · 双横线等号形态解析出显式值**：`parseBuildRequests("make --jobs=8")` / `("gmake --parallel=8")` / `("cmake --build d --parallel=8")` 的 `explicit` 均为 `8`（**当前分别为 `null` / `null` / `null`**）。
  **红证据**：把旗标名提取改回 `v.split(/[=-]/)[0]` ⇒ 该用例红（实测变异）。
- **AC2 · 同一旗标两种写法判定一致**：在同一预算下，`evaluateBuildCommand("make --jobs=8")` 与 `("make --jobs 8")` 的**判定与诊断文本逐字相同**（预算 4 ⇒ 都拒；预算 8 ⇒ 都放行）。
  **红证据**：只让解析器认等号形态、但判定分支仍跳过 `null` ⇒ 两者判定不一致 ⇒ 该用例红。
- **AC3 · 短选项簇被识别**：`parseBuildRequests("make -kj8")` / `("make -sj8")` 的 `explicit` 为 `8`，且 `evaluateBuildCommand("make -kj8", {jobs:4})` **拒**（与 `make -j8` 同判）。
  **红证据**：去掉短选项簇识别 ⇒ 该用例红。
- **AC4 · 不误伤既有形态**：`--jobs` / `--parallel` 无值 ⇒ `unbounded`；`--jobs=`（空值）⇒ `unbounded`；`--jobs=+8` / `--jobs=8.0` / `--jobs=$N` ⇒ `indeterminate`；重复旗标末位覆盖不变（`-j8 --jobs=2` 放行 / `-j2 --jobs=8` 拒）；`make -- --jobs=8` 不当作旗标；既有 query 语料判定不变。
  **红证据**：把无值形态当 8 ⇒ 该用例红。
- **AC5 · `hasShellSyntax` 四格 + 不误伤**：裸 `~/{a,b}` ⇒ 调用形态为 `-- bash -lc '<整串>'`；**双引号内 `~`、转义 `\~`、单元素 `{a}`、非词首 `foo~bar`、单引号内 `~/{a,b}`** ⇒ 仍走 argv 直传。断言一律走 **`evaluateHeavyCommand` 的输出文案**（`hasShellSyntax` 是模块私有、未导出 ⇒ 不得直接测它）。
  **红证据**：移除 `~`/`{` 检测 ⇒ 该用例红；把引号内的 `~` 也当 shell 语义 ⇒ 「不误伤」那半红。
- **AC6 · 零回归 + 零清单影响 + 不改 import 块**：`bun test tests/build-budget.test.ts` + `bun test tests/heavy-offload.test.ts` 全绿且**相对改动前既有用例集零减少**；`bun test tests/rollback-manifests.test.ts tests/rollback-registry.test.ts` 全绿；**`git diff` 的 `lib/build-budget.ts` import 块为空**；`planDrill(commit-gate.json)` 对当前树**无 `find_count`**；两份清单的内容哈希**不变** ⇒ `last_drill` 无需重跑（V8 仍绿）。
- **AC7 · 治理面审稿**：`lib/**` + `tests/**` 的断言增删 ⇒ 走 **oracle → critic** 必审；审稿记录落 `.rddf/reviews/`。

### 证据（可复核：命令 + 输出 + 基线）

- **基线**：本仓 `openspec/heavy-offload-gate` @ `29fc484`（`lib/build-budget.ts` / `lib/heavy-offload.ts` 均未改动）。
- **复现命令**（仓库根执行）：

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
- **交叉验证（排除「导入到别的文件」这一假象）**：把 `lib/build-budget.ts` 逐字节复制为 `lib/bb-copy.ts`，**两个模块名分别导入**并跑同一组命令 ⇒ 输出一致 ⇒ 上述行为是**行为事实**。
