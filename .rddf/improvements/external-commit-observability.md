---
状态: "✅ **已完成并归档**（2026-12-21 归档）"
优先级: P1
---
# improvement: external-commit-observability

> 5 段草稿（Why / What Changes / Acceptance / Capabilities / Impact）。planner 产出（**内置流程**：rdd-planner skill 的 canonical 前置 `.rddf/state/.arch-handoff.json` 不存在 ⇒ 走内置流程，同 `.rddf/state/.planner-handoff.json` 既有登记）。
> 决策依据：`docs/adr/ADR-commit-verification-gate.md` 的 **SU 2026-12-19（外部提交的可观测性）**（Accepted；已提交 `c2cfe0d`；审稿记录 `.rddf/reviews/adr-commit-gate-external-observability-review.md`）。**本 change 只实施已签批的 SU，不改任何决策**。
> 关联 ADR：`docs/adr/ADR-commit-verification-gate.md`（D1 / D2 / D3 / D5 / D9 / D10 + SU 2026-12-19 / V27–V30）。
> 相关实现（实施期读）：`lib/commit-gate.ts`（`noticeLedgerPath`）、`plugins/commit-observer.ts`（`COMMIT_REFLOG_ACTION`）、`lib/delegate-commit-attribution.ts`（`observationStorePath` / `readObservations`）、`.githooks/post-commit`、`scripts/commit-gate-doctor.ts`。
> **治理面提示**：实施另案将触 `lib/**` / `plugins/**` / `tests/config-guards.test.ts` 断言 / `docs/MULTI-AGENT-DESIGN.md` ⇒ 按治理面作用域表属治理面（oracle → critic 必审），请据此排审稿。
>
> **metis 结论（planner 侧 gap 分析，1 轮；材料非判据）**：已按 P0/P1 修订本稿 ——
> ①「只对声明仓运行」写进 W1 + AC1 负例；② grace / 单轮上限 / 退避 / 可注入时钟全部从尾注移入 W1/AC1（注入只用函数参数或测试 DI，**不得用 env/阈值**）；③ 读出口写成硬验收（post-commit 摘要尾部读取 < 500ms + doctor 显式模式 CLI 契约）；④ 账本行格式 / `kind` 字面量 / 去重键 / 共享写入入口钉死；⑤ AC 补齐退出前置条件、水位下界、pending 按 worktree 键控、退出码全表（含 1/2/3/未知/超时）；⑥ D9⑱ 行改写 + 陈旧计数串（MAD `十六项`/`十八项`、d9 guard 头部 `十七项`）+ 回滚清单 `delete[]`/`edits[]` 具名 + registry 条目具名；⑦ W10 归属统一（architect）+ AC7 钉住；⑧ hook 的 worktree root 不得用脚本位置 `$ROOT`；⑨ AC1① 口径改为「`kind=unobserved-commit` 恰一行」；⑩ 补轻量读取 spy、完整 sha 匹配、多动作负例（含 `rebase (finish)`）、禁升级文案/禁 commit message 入库。

## Why

commit-gate 挂在 `tool.execute.before`（opencode 的 shell 工具层）⇒ **非 opencode 触发的提交**（人类终端 / IDE / 其它 git 客户端）从不进入判定：**既无拦截，也无留痕**。

实测事故（2026-12-18/19）：`7d2930b update free model list` 在 `bun test tests/` 红（`tests/model-catalog.test.ts` §3/§3b 30 条失败）的状态下进了 HEAD。证据：reflog 有 `commit:` 条目（主工作树）、`commit-observations` 无该 sha、`.rddf/commit-gate.json` 未变、无生效 hook。该红**一周后才被调查撞见**；期间 opencode 的提交全被门禁拒（`bun test tests/` 红）直到 v2.115 修复。

⇒ 缺口不是「拦」（工具层之外本就不在 D5 的判定面），而是**那一面之后无人看守**：外部提交零拦截也零留痕。SU 2026-12-19 已定：只补**可观测性**（advisory 留痕，零阻断），不做 pre-commit 硬门（决策反转，另案签批）。

## What Changes

| # | 变更 | 落点 |
|---|---|---|
| W1 | **外部提交检测（未观测提交）** —— **只对声明了 `<workRoot>/.rddf/commit-gate.json` 的仓**运行（未声明 / 非 git / unborn / detached / 无 reflog ⇒ 静默跳过、零留痕零 pending 零基线）。对**当前 worktree** 的 HEAD reflog（产生提交的 commit 类动作，W3）× `commit-observations`（canonical `workRoot` 桶，W2）差分 ⇒ 追加通知行到账本（`<git-common-dir>/info/commit-gate-notices.jsonl`，`noticeLedgerPath` 既有落点；**不写工作树**）。**行格式**：新行 = 单行 JSON（`kind` / 完整 40 位 `sha` / `at` / `worktree`（canonical workRoot）/ `reason`）；`kind` 字面量：`unobserved-commit`、`head-subset-red`、`head-subset-undetermined`、`baseline`、`watermark`（实现可微调但须单一常量 + 同批回填）；旧自由文本行 / 坏行由解析器忽略（不抛错）；`(kind, sha)` 去重；**不得**写 commit message 或大段输出。写入 / 读取走**共享 lib 入口**（不得在 hook / bash 里拼路径或 import 插件入口）。含：**首跑基线行**（不回溯）；per-worktree **水位行**（只能推进到「已过 grace **且已完成判定**（含观测命中）」的条目；上限退出停在最后已判条目；损坏 / 缺失 / 指向不在 reflog 的 sha ⇒ 不得当已扫 ⇒ 退化为从基线重扫）；**grace（> `COMMIT_TAIL_WINDOW_MS`=2000ms，3–5s 常量）+ 尾部自排空**；**退出前置条件**（水位后无任何未判条目（含 grace 内）才可清 pending 放锁；否则单轮上限内补等剩余 grace；撞上限不得静默清标记退出 ⇒ 保留 pending + 有上限的延迟自触发（退避 / 上限常量））；**pending 按 worktree 键控**（文件名或内容含 canonical `workRoot`；worker 排空所有带 pending 的 worktree；清除前再现则继续排空）；单飞；**时钟 / 常量注入只用函数参数或测试 DI，不得用 env / 阈值** | 新 lib 模块 + CLI |
| W2 | **轻量观测读取**：`readObservedShas(workRoot)`（或 `checkReachable=false` 可选参，**默认行为逐字不变**）—— 检测侧**禁止**用 `readObservations` 默认实现（每行 `gitCommitReachable` spawn） | `lib/delegate-commit-attribution.ts` |
| W3 | **共享动作过滤**：从 `COMMIT_REFLOG_ACTION` 抽 `isCommitCreatingReflogEntry`（排除 `rebase (start): checkout <base>` / `rebase (finish)` 等不新建提交的纯移动条目，无第二套正则）；符号名以实现批落地为准，改名同批回填 ADR SU 段 | `plugins/commit-observer.ts` |
| W4 | **HEAD 离线子集红**：`scripts/commit-gate-doctor.ts` 加**新子模式**（如 `--head-subset`；**默认在场性模式 0/1/2 不变**）：两条命令（单一实现常量）—— ① `bun scripts/model-catalog-check.ts --mode verified`；② `bash scripts/check-upstream-anchors.sh --require-src`。**被测对象 = 被提交 sha 的 tree**（不读工作树；物化优先 `git archive <sha> \| tar -x -C <tmp>` + `trap` 清理；在**物化树内**跑其**自身**脚本（`model-catalog-check.ts` 的 ROOT 依赖脚本位置）；显式清 `GIT_DIR`/`GIT_WORK_TREE`/`GIT_INDEX_FILE`/`GIT_COMMON_DIR` **以及** `MODEL_FALLBACK_CONF`/`OPENCODE_CONF`/`MODEL_CATALOG_VERIFIED`）；退出码逐码映射：`model-catalog-check` 0 绿 / 1 红 / 2 红 / 3 undetermined / 其它非 0 或信号 undetermined；anchors 0(PASS) 绿 / 2 红 / 3 undetermined / 其它或超时 undetermined；**绿不写行**，红/不可判定写一行（同 `(kind, sha, check)` 至多一行）；超时按 undetermined | `scripts/commit-gate-doctor.ts` + 新 lib |
| W5 | **`.githooks/post-commit` 后台接线**：nohup 后台；**不得**位于 `[[ -x "$SCRIPT" ]] || exit 0`（e2e-runtime 可执行检查）之后；**用 git 解析当前 worktree root**（`canonicalRoot` / `show-toplevel`）——**不得**用脚本位置的 `$ROOT`（linked worktree 时它指主仓）；声明检查在写 pending **之前**（未声明仓不写 pending）；同步段零 sleep、不跑验证、恒 exit 0、只落 pending 标记 + 打印账本尾部摘要（< 500ms，尾部读取不整份 `JSON.parse`；账本不存在则静默跳过且**不创建**账本/目录）；后台判**提交时捕获的 sha** | `.githooks/post-commit` |
| W6 | **读出口**：`scripts/commit-gate-doctor.ts` 加显式模式（如 `--read-notices`）读账本（可机读输出 + 约定退出码）；连同 W5 的同步摘要（SU 明定为「必要组成」） | `scripts/commit-gate-doctor.ts` / hook |
| W7 | **D9⑲ 四面登记**：ADR D9 表新增 ⑲ 行（标题 = `外部提交（非 opencode 触发）不在门禁内`；内容含「缓解 = 未观测提交 + HEAD 离线子集红（SU 2026-12-19）」）+ `tests/commit-gate-d9-registration.test.ts` JSDoc 行 + `docs/MULTI-AGENT-DESIGN.md` §2.8.8 行 + **本 change 的 `proposal.md` 的 `## D9 免宣称项登记（AC 面）` 小节**；守卫计数 18→19、探针 id ⑲→⑳；**D9⑱ 行改写**（旧「三类情形 / doctor 不读账本」→ 第 4/5 类 + doctor 读账本；改前它是回滚清单锚点，须同批重算）；陈旧计数串同步（MAD `:493` 十八项 / `:497` 十六项 / `:499` `①…⑯`、d9 guard 头 `:2` 十七项）；`tests/config-guards.test.ts` 的「新增文件闸门」EXPECTED.lib 行 + 新测试文件登记 | ADR / MAD / tests / proposal |
| W8 | **回滚面同批**：`.rddf/rollback/commit-gate.json` 锚点重算（Status 行回填 SU 2026-12-19 标记、D9 标题「十八项→十九项」、标识行、V10 行、D9⑲ 行与 D9⑱ 改写的 `find`/`replace`、MAD 行）+ **新文件进 `delete[]`**（新 lib 模块、CLI、新测试）+ 被改既有文件的 `edits[]`（`.githooks/post-commit`、`scripts/commit-gate-doctor.ts`、`plugins/commit-observer.ts`、`lib/delegate-commit-attribution.ts`、`tests/config-guards.test.ts` 的 EXPECTED.lib 行、d9 guard 计数/探针/新行、MAD 索引行）；受影响的 registry 条目具名：**`commit-gate`**（manifest `commit-gate.json`）与 **`delegate-commit-attribution`**（同 G2 组 manifest `delegate-knowledge-delivery`：该组 `front-knowledge-capability` / `delegate-delivery-evidence` / `delegate-commit-attribution` 同清单）按 D5 退 `proving` → 隔离副本 drill → 回填 `last_drill` + `active` | `.rddf/rollback/*` |
| W9 | **测试**：V27–V30 对应夹具 + 回归（见 Acceptance） | `tests/**` |
| W10 | **AC 映射 / 关联 change 回填**：ADR 的 AC 映射行与关联 change 指针回填 V27–V30 → 本 change AC、change 路径（**architect** 写 —— arch_paths；builder 主会话代写须用户口令授权）；AC7 钉住 | `docs/adr/ADR-commit-verification-gate.md` |

## Acceptance

- [ ] **AC1（↔ V28）外部提交检测（未观测提交）**：
  - 正例：声明仓构造一次绕过工具层的提交（无 observation）⇒ 账本 **`kind=unobserved-commit` 恰一行**（完整 sha / 时间 / worktree / 原因）；`git status --porcelain` 前后一致；HEAD / index 不变；无新文件落工作树。
  - 声明仓 scope 负例：未声明 `.rddf/commit-gate.json`（或声明未 tracked）的仓 / 非 git / bare / unborn / detached / 无 reflog ⇒ 零通知、零 pending、零基线。
  - 负例时序：observation 在 grace 窗口内迟到 ⇒ 不误报；**grace 用 reflog 条目本地时间戳**，`GIT_COMMITTER_DATE` 伪造 `%ct` 不翻转判定。
  - 首跑不洪水 + 水位：预置 N 条历史 reflog ⇒ 首跑只写一行基线、历史条目零逐条通知；进度行推进后不再重扫基线；**水位行损坏 / 缺失 / 指向已不在 reflog 的 sha ⇒ 不得当已扫（退化为从基线重扫）**；基线行损坏同口径；重跑幂等（`(kind, sha)` 去重）。
  - 尾部提交 + 单飞交接：**单发外部提交后无后续提交** ⇒ 当轮后台排空把它落账；**C1 起 worker、C2 在 grace / 检查窗口内落地且无 C3** ⇒ 水位不得越过 C2、C2 最终必落账（Decision 2 快速返回 + C2 在初始 grace 等待期内落地 ⇒ 必须补等剩余 grace，不得清标记走人）；**最终扫描与放锁之间落地的提交有接管者**（按 worktree 键控的 pending / 有上限等待）；**退出前置条件**（水位后无未判条目（含 grace 内）才可清 pending 放锁；撞单轮上限保留 pending + 有上限延迟自触发）；pending 清除前再现 ⇒ 继续排空；worker 排空所有带 pending 的 worktree。
  - 常量 / 注入：grace（> 2000ms）、单轮批量 / 时长上限、延迟自触发退避 / 上限为**实现常量**；时钟注入走函数参数 / 测试 DI，**不得**用 env / 阈值开关。
  - 零阻断 + 接线：检测脚本缺失 / 抛错 / 账本不可写 / 账本是目录 ⇒ `post-commit` 仍 exit 0、`git commit` 退出码不受影响；同步段不调验证子进程且预算 < 500ms；**`e2e-runtime.sh` 缺失 / 不可执行时检测仍执行**；hook 用 git 解析当前 worktree root（**不得**用脚本位置 `$ROOT`）。
  - 读出口：`post-commit` 同步摘要实际打印账本最新一条 / 总行数（尾部读取、不整份 `JSON.parse`、< 500ms、账本不存在时不创建）；`commit-gate-doctor --read-notices` 有可机读输出 + 约定退出码（至少一条可点亮用法证据）。
  - worktree：linked worktree 共享账本、观测桶按该 worktree 的 `workRoot` 哈希（复用 resolver）；基线 / 水位 / pending 行带 worktree 标识。
  - 谓词 / 文案：按**完整 sha 匹配**（同前缀不同 sha 不得互相压制）；`rebase (start): checkout <base>` / `rebase (finish)` 等纯移动条目**不**算未观测提交；账本 / 摘要 / doctor 输出只用「未观测 / 疑似」，**grep 断言不得出现「已绕过 / 未验证 / 违规」**；通知不含 commit message / 大段输出。
  - 轻量读取：spy / 计数断言 `readObservedShas`（或 `checkReachable=false`）**不逐行 spawn git**；`readObservations` 默认行为逐字不变（既有用例回归）。
  - 变红：全量朴素扫描 / 水位推进到 HEAD 吞掉 grace 内条目 / 无宽限或用 `%ct` / 检测接阻断 / 剪掉纯移动过滤。
- [ ] **AC2（↔ V29）HEAD 离线子集红**：
  - 正例：HEAD 提交引用未核验模型 / 摘要不符 ⇒ 通知含 sha + 子集项 + 退出码；**同仓工作树修绿而 HEAD 仍红 ⇒ 仍判红**（证明读的是 HEAD tree）；HEAD 绿而工作树脏 ⇒ 不判红；**绿不写账本行**。
  - 退出码全表：`model-catalog-check --mode verified` 0 绿 / 1 红 / 2 红 / 3 `undetermined` / 其它非 0 或信号 `undetermined`；`check-upstream-anchors.sh --require-src` 0(PASS) 绿 / 2 红 / 3 `undetermined` / 其它或超时 `undetermined`；不可判定 ≠ 绿。命令清单以**单一实现常量**为准；默认在场性模式（0/1/2）回归不变。
  - 执行细节：物化后**在物化树内**跑其自身脚本；清 `GIT_*` 与 `MODEL_FALLBACK_CONF` / `OPENCODE_CONF` / `MODEL_CATALOG_VERIFIED`；`git archive` + `trap` 清理、无 `.git/worktrees/` 残留；unborn / 非 git / bare / detached 静默跳过。
  - 幂等：同一 `(kind, sha, check)` 至多一行；重跑幂等。
  - 单飞：重叠触发不堆后台进程；后台判**提交时捕获的 sha**（醒来 HEAD 已变 ⇒ 仍判原 sha）。
  - 变红：读工作树而非 HEAD tree / SKIP 当绿 / 未知退出码当绿。
- [ ] **AC3（↔ V30）advisory 形态锁**：`.githooks/pre-commit` 不得引入 commit-gate 阻断；`.githooks/post-commit` 全路径 exit 0；检测结果不接任何拒绝 / 失败分支；无运行时关闭 / 抑制开关（env / 阈值 / sha 白名单）；不改 `core.hooksPath` / `install-git-hooks.sh` 的「永不阻断」语义 / 不在 `opencode.jsonc` 加权限档位 / 不消费检测结果为拒绝。变红：新增 pre-commit 阻断 / post-commit 非零退出 / 结果被消费为拒绝 / 加抑制开关。
- [ ] **AC4（↔ V27）D9⑲ 四面登记 + 回滚面**：四面齐备（ADR D9 表 ⑲ 行（含缓解 = 未观测提交 + HEAD 离线子集红）+ 测试 JSDoc + MAD §2.8.8 + proposal 的 `## D9 免宣称项登记（AC 面）`）、标题保真；计数 19；D9⑱ 行改写 + 陈旧计数串同步（MAD `十六项` / `十八项`、d9 guard 头 `十七项`）；`.rddf/rollback/commit-gate.json` 的 `delete[]` / `edits[]` 同批（含新文件、被改文件、EXPECTED.lib 行、D9 行/计数回退）+ registry 具名条目（`commit-gate` + G2 组 `delegate-knowledge-delivery` 的 `delegate-commit-attribution` 等）退 proving → 隔离副本 drill（回滚后 `bun test` exit 0、无残留）→ 回填 `active`；新落点不得落工作树（沿用 V26⑥ 真实 `git status` 判法）。变红：缺一面 / 计数不符 / 清单未同步 / 新落点可见于 `git status`。
- [ ] **AC5（回归）**：`bun test tests/` 全绿 + `bash scripts/check-upstream-anchors.sh` 全中；既有 commit-gate / observer / delegate 用例集不减且全绿；doctor 默认模式回归。
- [ ] **AC6（proposal 必含）**：本 change 的 proposal（`openspec/changes/<name>/proposal.md`，由 rdd-builder P0 生成，`<name>` = 本 improvement 名）须含 `## D9 免宣称项登记（AC 面）` 小节且 D9⑲ 行标题与 ADR D9 表 ⑲ 行逐字匹配（守卫的标题保真比对）；AC ↔ V27–V30 映射齐全。
- [ ] **AC7（↔ W10）AC 映射 / 关联 change 回填**：ADR 的 AC 映射行与关联 change 指针回填 V27–V30 → 本 change AC、change 路径（**architect** 写）；V27–V30 checkbox 的勾选归属：最终验收批（verifier 证据 + architect 勾），本 change 内不预先勾。

## Capabilities

- MUST: 外部提交（未观测提交）在 advisory 账本留一行（去重、可解析），**零阻断**；只对声明仓运行。
- MUST: HEAD 离线子集红/不可判定写同一账本一行；不可判定 ≠ 绿；被测对象是 HEAD tree 而非工作树。
- MUST: 落点走 `<git-common-dir>/info/`（不写工作树，复用 `noticeLedgerPath` / 既有 append 路径，共享 lib 入口）；有**读出口**（post-commit 摘要 + doctor 模式）。
- MUST: grace / 上限 / 退避为常量、时钟走函数参数或测试 DI（不得 env/阈值）；水位推进下界与退出前置条件按 W1。
- MUST: D9⑲ 四面登记 + 回滚清单 `delete[]`/`edits[]` + registry 退 proving → drill → active 同批。
- MUST NOT: 新增 `.githooks/pre-commit` 阻断 / 改 `post-commit` exit 0 / 加运行时关闭或抑制开关 / 把结果消费为拒绝。
- MUST NOT: 改 D2 三判据 / D3 / D5 / D10 / `commit-observer` 的观测口径与落点；不得复制第二套路径、sha1 分桶、观测口径、动作正则或命令清单；**不得**用「已绕过 / 未验证 / 违规」升级文案。
- MUST NOT: 在 hook 同步段 sleep / 跑验证命令（不挤占 `COMMIT_TAIL_WINDOW_MS = 2000`）。

## Impact

| 面 | 影响 |
|---|---|
| `lib/**`（新检测模块 / 轻量观测读取 / 共享动作过滤） | 治理面 ⇒ oracle → critic 必审 |
| `plugins/commit-observer.ts` | 抽共享导出（`isCommitCreatingReflogEntry`），观测口径不变 |
| `scripts/commit-gate-doctor.ts` + CLI | 新模式：读账本 / HEAD 离线子集红（默认在场性模式不变） |
| `.githooks/post-commit` | 后台接线（不得在 e2e-runtime 检查之后；恒 exit 0；worktree root 用 git 解析） |
| `tests/**` | 新夹具 + `commit-gate-d9-registration.test.ts` 计数 18→19、探针 ⑲→⑳ + config-guards EXPECTED.lib 行 |
| `docs/adr/ADR-commit-verification-gate.md` | D9 表 ⑲ 行 + D9⑱ 改写 + 计数表述 + Status 行 SU 标记回填（arch 面；builder 主会话可编辑 ADR 文字） |
| `docs/MULTI-AGENT-DESIGN.md` | §2.8.8 索引 ⑲ 行 + 陈旧计数串同步 |
| `.rddf/rollback/commit-gate.json` + `registry.json`（+ G2 组 `delegate-knowledge-delivery.json`） | 锚点重算 / delete / edits + proving → drill → active |

**⚠ 已知残留（另案，backlog：`docs-test-authoring-helper-list`）**：`docs/test-authoring.md:247` 的 helper 清单未含 `indexModeInRepo`（既有漂移，与本 change 无关）。
