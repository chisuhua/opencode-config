# heavy-offload-gate — 验收报告（verifier · 第 1 轮）

- 日期：2027-01-02
- 验收对象：分支 `openspec/heavy-offload-gate`，worktree `.rddf/wt/heavy-offload-gate`，HEAD = `25ffc4d`（相对基线 `96cb19f5` 共 4 提交：`8a25472` → `08fe2ec` → `615df45` → `25ffc4d`）
- 验收范围：**P1**（AC1–AC10）；**P2（AC11+）按 AC9 NO-GO 签批不做**
- 角色：`verifier`（source=user；`scripts/role-switch.sh verifier --by user --session …`）
- **已用轮次：第 1 轮 / 上限 3**
- 落点：主仓 `.rddf/reviews/heavy-offload-gate-verify.md`（verifier 写集 = `.rddf/reviews` / `.rddf/state/verifier`；worktree 内 `.rddf/reviews/` 不在 verifier 写集 ⇒ 由 builder 誊入分支提交）

## 1 · 判据来源（优先级）

1. 用户本次明确条件：**用户已签批 AC9 结论 = P2 NO-GO**（「接受 NO-GO，维持 P1 prompt-only」；落 `.rddf/reviews/heavy-offload-gate-measure.md` §6，commit `25ffc4d`）—— 即 P2 不入本次验收。
2. `openspec/changes/heavy-offload-gate/proposal.md` 的 `## Acceptance`（AC1–AC10 = P1；AC11+ = P2）。
3. 变更自声明：4 个提交的改动 + 清单/registry 的 `active` 态。
4. `docs/adr/ADR-heavy-offload-gate.md` 的 Verification `[P1]` 条目（V1/V2/V6/V8/V9/V13）。

**skill 分流**：`rddf rdd-verify --dry-run` → `No eligible changes to verify (empty queue)` · `no change has all tasks checked (… heavy-offload-gate …)` ⇒ 未命中 skill 路径（`## Acceptance` 标题 + P3 门未触发）⇒ 走**本地验收 1–5 步**。
注：`.rddf/state/iteration.json` 在本仓不存在（本仓形态无该文件），本地验收的 `tasks_done == tasks_total` 门改用 `rddf rdd-verify` 的同口径判据（tasks.md 勾选数）评估 —— 见 §4。

## 2 · 逐条 AC 判定（每条带工具证据）

| AC | 判定 | 证据（本轮实跑 / 实读） |
|---|---|---|
| **AC1 · V1 拒判语料** | **PASS** | `bun test tests/heavy-offload.test.ts -t "V1"` → **24 pass / 0 fail**；脚本比对：AC1 反引号里 24 条命令与 `tests/heavy-offload.test.ts` V1 `blocks` 数组 24 条**逐条一致**（含 `make -j8 HEAVY_LOCAL=1`、`timeout -k 5 30 ninja`、`timeout -s KILL 30 make -j8`、`cmake --build b --target help --target app`、`cargo test -- -j8`、`cmake --build d --parallel=8`） |
| **AC2 · V2 放行语料** | **PASS** | `-t "V2"` → **28 pass / 0 fail**；V2 `allows` 数组 28 条覆盖 AC2 所有条目（含 `cmake --build d --target help --target graphviz`、`eci-run.sh --mount-nas --workdir … -- make -j8`、`HEAVY_LOCAL=1` 三形态、`ctx.cwd="/tmp/x"` 等）；round-trip 用例在（「照抄行 `--` 之后的 token 值 == 原 argv（覆盖空格 / ' / $）」） |
| **AC3 · V6 真实沙箱矩阵** | **PASS** | builder 原矩阵 `8/8 PASS`（`/tmp/opencode/eci-test/matrix-out/01..08` 原始输出在场，本轮抽读 `01/03/04/06/07/08` 一致）。**verifier 本轮独立实跑**（真实 ECI）：① smoke：`eci-run.sh --cpu 2 --mem 4 --mount-nas --workdir /home/ubuntu/.config/opencode -- bash -lc 'pwd; echo live-smoke-ok; exit 7'` ⇒ `RC=7`、stdout `pwd=/home/ubuntu/.config/opencode` + `live-smoke-ok`、stderr 首行 `eci-run-note: 远端命令非零退出（exit=7），非脚本成功提示`（35.5s 端到端）；② `RDDF_HEAVY_TIMEOUT=6` + `sleep 90` ⇒ `RC=124`、stderr 首行 `heavy-run: timeout`；③ `RDDF_HEAVY_TIMEOUT=1` + `sleep 90` ⇒ `RC=124`、首行 `heavy-run: timeout`；④ 每次之后 `aliyun eci DescribeContainerGroups --RegionId cn-shanghai --Limit 20` → **仅剩 `my-eci-group-poc`**（无 `eci-sandbox-*` 残）；⑤ 缺脚本：`ALIYUN_SANDBOX_SH=/nope/none.sh eci-run.sh -- echo hi` ⇒ `RC=125`、stderr `heavy-run: infra-error 缺少沙箱脚本：/nope/none.sh（不回落本地执行）`。⚠ 创建在途窗口实测未能命中（warm cache 下创建 <1s，而最小超时 1s）⇒ 该路径由 fake-sandbox 单测覆盖（见 AC7） |
| **AC4 · V8 投影守卫** | **PASS** | `bun test tests/config-guards.test.ts` 全绿（与其余 3 件合计 379 pass / 0 fail）；其中「V8 投影块 == 真源渲染（逐字 + 唯一）」+「V8 判别力：漂移 ⇒ 必红（内存突变，不落盘；3 个漂移态）」在场 |
| **AC5 · V9 真源在场** | **PASS** | `git ls-files -s scripts/eci-run.sh` → `100755 43306522… 0 scripts/eci-run.sh`；`tests/config-guards.test.ts` 的 V9（三函数导出 + `isNonCompilingTarget` 导出 + 索引 mode）全绿；`bun test tests/build-budget.test.ts` 75 pass（零行为回归） |
| **AC6 · W4 文案断言** | **PASS** | `tests/heavy-offload.test.ts` 4 条文案用例全绿（第五类 bullet 含 `heavy-gate:` 且仍含 `build-gate:`；`eci-run.sh` 124/125/126 + 签名 ⇒ blocked、禁止 ac-fail、不做基线对照；「环境信号只有四类」一致；「构建并发纪律」段 4 项）。另手工 grep 复核 `prompts/build.md` 348–349 行、`AGENTS.md`：`不授予只读角色构建权限` / `非隔离沙箱` / `仅用于可信项目构建` / `留本地白名单` / 投影块 `scale:` 与 `nas-prefixes: 4 前缀` 各 1 处 |
| **AC7 · W2 CLI/生命周期契约** | **PASS** | `bun test tests/heavy-offload.test.ts` → **93 pass / 0 fail**（271 expect）。逐项在场：拒 `--reuse/--keep/start/--bogus` ⇒ 125；CPU/MEM 非法 ⇒ 125；`RDDF_HEAVY_TIMEOUT` ⇒ 124 + `heavy-run: timeout`；stop 失败 ⇒ 126 首行 `cleanup-error` + `ContainerGroupId`；业务非零追加 `eci-run-note:`；共享状态目录内容/mtime 不变；业务自退 124/125/126 透传（无 `heavy-run:` 签名）；SIGTERM 立即（<4s）；`list` 失败 ⇒ 126；伪锚定行仍 124；「超时落在创建在途 ⇒ 按创建名回捞并 stop」与「回捞 + list 失败 ⇒ 126 带创建名」 |
| **AC8 · L2 登记** | **PASS** | `HEAD:.rddf/rollback/registry.json`：`heavy-offload-gate` = **`state: active`**、`manifest_ref: heavy-offload-gate`、`watch[]` 3 条（均存在）、无 `proving_debt`；清单 `.rddf/rollback/heavy-offload-gate.json`：`delete`×5、`edits`×13、`retire: ["heavy-offload-gate"]`、`last_drill{sha=08fe2ec…, at=2027-01-02, result=pass, content_hash=2984edfe…}`；`bun test tests/rollback-registry.test.ts tests/rollback-manifests.test.ts` → **114 pass / 0 fail** |
| **AC9 · P1 实测 + 量化门 + 签批** | **PASS** | 报告 `.rddf/reviews/heavy-offload-gate-measure.md` 在场：V6 矩阵 8/8、AC9 对比（N=5 each：本地 p50 29.8s vs eci-run 端到端 p50 39.5s = 1.33×；成功率 100%；孤儿 0）⇒ P2 门槛（合取）未过 ⇒ NO-GO；§6「用户签批（2027-01-02，接受 NO-GO，维持 P1 prompt-only）」+ commit `25ffc4d`；且**无** `plugins/heavy-gate.ts`（`ls plugins | grep heavy` 空） |
| **AC10 · 收尾工件** | **PASS（builder 侧）/ carryover 未闭** | 主题文档 `docs/architecture/heavy-offload-gate.md` 状态 = 当前态快照 + 代码真源行；`docs/architecture/README.md` 索引行；`docs/CHANGELOG.md` v2.132 条目；`.rddf/rollback/pending/build-concurrency-budget.md` 同步注记；`isNonCompilingTarget` 零行为保留项（ADR 行在场）。⚠ **ADR 元数据「关联 change」仍 `backlog: heavy-offload-gate` + 「AC 映射 暂缺」**（AC10 自己写明由 architect 写、builder 记 carryover）⇒ 本条**按 AC 文本已满足**（carryover 已登记 tasks Task 10 / CHANGELOG「未做」），但**未闭合**，路由 architect |

**失败项**：AC 级 **0 项失败**。

## 3 · 验收顺序执行记录（1→5）

1. **编译 / 静态检查**：`bash -n scripts/eci-run.sh` → syntax OK；`git ls-files -s scripts/eci-run.sh` → 100755。⚠ 本仓无 `tsconfig.json` / 无 `tsc`（本地/全局皆无），也无 lint 配置 ⇒ 类型检查面靠 `bun test` 转译加载 + 守卫测试（已跑）。
2. **单元测试**：`tests/heavy-offload.test.ts` 93 pass；`config-guards` + `build-budget` + `rollback-registry` + `rollback-manifests` 合计 **379 pass / 0 fail**；全量 `bun test tests/` → **2281 pass / 1 skip / 0 fail**（67 文件；skip = 宿主活体环境相关既有用例，不属本 change）。
3. **集成 / 端到端**：见 AC3 —— 本轮独立实跑 3 次真实 ECI（smoke / timeout 6s / timeout 1s）+ 1 次 125 缺脚本 + 3 次 `DescribeContainerGroups` 孤儿检查（均无残留）；**未**跑完整 8 项矩阵（builder 已跑且原始输出在场，本轮以抽读 + 独立 live 复跑补证）。
4. **边界与错误路径**：124 / 125 / 126 三条签名路径（单测 + live 124/125）；`list` 失败 → 126；伪锚定行 → 124；创建在途回捞（单测 2 例）；SIGTERM 立即生效；业务自退 124/125/126 透传；非法 CPU/MEM/未知 flag → 125。
5. **遗留清扫复核**：
   - `grep -nE 'TODO|FIXME|XXX|HACK|debugger|console\.log|\.only\(|\.skip'` 扫 22 个变更文件 → 命中仅：既有 CHANGELOG 文本（讲 TODO 词）、`prompts/build.md` 既有规则文本、`eci-run.sh` 的 `mktemp …XXXXXX` / `on_exit()` 误匹配 —— **无本次遗留**。
   - **无** `plugins/heavy-gate.ts`（P1 禁建项，符合）；`tests/heavy-offload.test.ts` 无 skip/only；全量 skip=1 为既有环境相关用例。
   - `tasks.md`：Task 1–8、10 已勾，**Task 9（P2）未勾**；`git status --short` 干净（worktree 无未提交改动；本报告落主仓）。

## 4 · change 级完成门（未闭）与路由

- `rddf rdd-verify --dry-run`：`no change has all tasks checked (… heavy-offload-gate …)`（Task 9 = P2 条件未触发且已签批 NO-GO）。
- 本地验收的「任务没做完不判通过」门 ⇒ **change 整体不得判「完成可归档」**（虽然 P1 AC 全过、改动已落 4 个提交）。
- **分类**：`proposal_drift` 型（范围口径未随 AC9 NO-GO 收口），**不是** `implementation_gap`（实现无误）。
- **路由**：
  - → **planner**：改 `openspec/changes/heavy-offload-gate/{proposal.md,tasks.md}` 的范围登记 —— Task 9 / P2 AC 标 `N/A（AC9 NO-GO，2027-01-02 用户签批）` 或把 P2 拆出另开 change；之后 change 才满足归档门。
  - → **architect**：ADR 元数据「关联 change / AC 映射」回填（AC10 carryover）+ ADR V13 分期修正；把 AC9 NO-GO 签批结论写进 ADR。
  - → **用户**：`git push`（分支 `openspec/heavy-offload-gate`；另需把本报告誊入分支后提交）。
  - → **backlog**（已记文未做）：`scanJobFlags` 的 `--jobs=8/--parallel=8` 等号形态缺口（`build-budget` 既有）；125 出路两处缺 `HEAVY_LOCAL=1` 前缀（待 P2）；`hasShellSyntax` 未覆盖裸 `~` / `{a,b}`；CHANGELOG 条目未提「创建在途回捞」。

## 5 · 结论

**P1 验收：AC1–AC9 全 PASS；AC10 PASS（builder 侧）+ architect carryover 未闭 ⇒ AC 级通过（0 失败）。**
**change 完成门：未闭（Task 9 / P2 未勾，已签批 NO-GO 所致）⇒ 不判「change 完成」，路由 planner 收口范围后再归档。**
证据均为本轮工具调用（测试实跑 / live ECI 实跑 / 文件实读），非按 AC 文本推断。
