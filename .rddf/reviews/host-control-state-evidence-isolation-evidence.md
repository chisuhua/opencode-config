# host-control-state-evidence-isolation — Task 4 证据分层与残余处置记录

状态：**部分落地 / 风险收敛（W2/W3 保持开放；不宣称闭合）**  
日期：2026-12-31  
依据：`docs/adr/ADR-host-control-state-evidence-isolation.md`（Accepted 2026-12-13）、`openspec/changes/host-control-state-evidence-isolation/proposal.md`、`tasks.md`  
决策：用户确认 **R1**（补齐原 AC 后归档；不缩减 AC）。决策人/责任人：**chisuhua**（2026-12-31，本会话确认）。#4/#6 退场门禁：**切 cutover 前且同一 stateRoot/tripwire 域内全主机升级前旧版清零**。

## 1) 验收矩阵（按 CI 可自动化 / 运维门禁 / 文档记录 分层）

| AC | ADR V | 分层 | 当前证据 | 状态/缺口 |
|---|---|---|---|---|
| AC1 | V1 实例戳污染「阶段×布局」矩阵 | CI 可自动化（单测/夹具） | **V1 六格已逐格覆盖**（`tests/instance-stamp-isolation.test.ts`，14 pass）：切换期·标准布局（落点断言 + 写入集合 ∩ status=∅ + 新位置确有写）、扩展期（旧位置确有写 + 新位置无写）、fallback 可见布局（`instance_stamp_degraded` + 继续写旧 + 污染未消除）、混合版本（旧版看不到新戳 characterization + 扩展期实例看得到切换期戳）、非 git 目录（落点可解析 + 戳确实存在 + 判活可用）、symlink 布局（realpath/物理目录归一 + 经别名 status 不见戳）。另 `tests/delegate-core.test.ts` 189 pass（实例戳隔离 13+AC4/AC5/V3⑦）、`tests/delegate-async.test.ts` 164 pass。 | **已覆盖（V1 六格）**。仍缺：「全树内容哈希 / 底层写接口写日志」级的写入集合取证（现用 git status 差集 + 落点断言，ADR 允许「辅助 + 落点断言」组合）。 |
| AC2 | V2 防 beforeSet 空判（4 前置态） | CI 可自动化 | `tests/instance-stamp-isolation.test.ts`：旧戳四前置态（不存在/未跟踪已存在/已跟踪干净/已跟踪脏）逐态断言「旧目录无新增文件 + 既有内容与 mtime 不变 + 新戳确实生成 + 未引入新的可见戳路径」。零交付链：切��期同链 `artifacts=0 / no_work_evidence=true`；扩展期同链 `artifacts>0`（**判别力证明**：同一夹具能区分污染与否）。 | **已覆盖**。链路的证据采集函数（`changedSince` / `attributeChanges` / `summarizeDelivery` / `outOfScopeFiles`）与真实 delegate 一致，但**未穿真实工具调用**（组件级镜像，非端到端工具调用）。 |
| AC3 | V3 判别力与功能不退化 | CI 可自动化 | `tests/delegate-core.test.ts`：V3②③⑤ 去重/多实例；V3④ extension 读者看到 cutover 写者；V3⑦ 真实 submodule（`canonicalRoot` stateRoot=superproject，戳落 superproject domain）。`tests/instance-stamp-isolation.test.ts`：V3① 未提交/已提交两例（已提交例带**本后端提交观测** ⇒ 进 A ⇒ 进 `out_of_scope_files`）；V3⑥ 跨 host 残戳（只删自身 `(host,pid)`、他机戳保留、判活保守）+ **退出接线子进程集成证据**（子进程退出后本进程戳被删）。 | **已覆盖（V3①-⑦）**。⚠ 口径说明：异步证据面另有既存的 `.rddf/state/**` 通用过滤（`lib/delegate-async.ts`，2026-12-26 引入，非实例戳专用黑名单）⇒ 标准布局下污染表现为「git status 可见 / e2e 脏检查」，而非直接抬高 A；V3① 断言的是**归因层无实例戳专用过滤**。 |
| AC4 | V4 role.json 传播口径 | CI 可自动化（hermetic git 配置夹具） | `tests/delegate-core.test.ts` +2（V4）：① 本地 exclude 不传播（clone 后 role.json 不被 ignore、status 可见）② 版本化 .gitignore 传播（check-ignore 命中 .gitignore）③ `git add -f` 后修改仍 `M` ④ 反向布局（worktree→主仓 stateRoot）写 role.json 使主仓 status 变脏（characterization，未隔离）。hermetic env 隔离全局/系统 git config。 | **已覆盖（V4①-④）**。 |
| AC5 | V5 .tmp-* 残余如实 | CI 可自动化（注入 rename 失败） | 代码面：`writeRoleSession` / `writePairs` / `registerSession` pair.json 写入均传 `cleanupOnError: true`；`writeJsonAtomic` 注释已修正为如实口径。测试：`tests/delegate-core.test.ts` +5（rename-failure 注入 + **清理失败被吞**（只读目录 + 预置 tmp ⇒ rename EACCES、rm EACCES ⇒ 原始错误不被掩盖、残如实残留且 Git 可见）+ `role-lease.ts` 的 `acquireLease` / `switchRole` 路径单独断言无残留）+ 默认无-cleanup 路径残留如实可见。 | **已覆盖**（残余如实登记：崩溃/SIGKILL 窗口与清理失败仍可残留）。 |
| AC6 | V6 beforeSet 漏报登记 | CI 可自动化（characterization，不计入“污染已闭合”证据） | `tests/delegate-commit-attribution.test.ts` +2（V6 characterization）：前置脏（已跟踪脏未提交 / 未跟踪修改后提交）在窗口内被真实修改仍被 A/U 吞掉（路径级漏报）。 | **已登记（characterization）**；不计入闭合证据。 |
| AC7 | D1/D2/D7 关键属性 | CI 可自动化 + 文档记录 | D1 单一真源 `absoluteGitCommonDir(stateRoot)` 已复用；非 git 回旧路径；可见布局 degraded；phase 默认 extension/可构造 cutover/可回退；D7 文件名含 host、只删自身 (host,pid)、exit hook 接线（含**子进程集成证据**）。`.gitignore` 已登记 `instance-stamp-phase`。真实 submodule 夹具已落（V3⑦）。symlink 布局已按 realpath/物理目录归一断言。 | **已覆盖**（含反向证据面：linked worktree 下主仓与该后端 workRoot 的 `git status` 都看不到戳）。旧位置存量戳的人工清理规程见 §5。 |
| AC8 | 健康状态消费面 | CI 可自动化 | `ensureInstanceStamp` 返回 `instance_stamp_degraded`；`console.warn` 诊断日志；测试断言两者。 | **通过（代码+单测）**。注意：生产调用点当前丢弃返回值（`lib/delegate-async.ts`），外部可观测主要靠日志；异常被吞时 health 不代表“写戳成功”。不进 front 文案。 |
| AC9 | 8 项 ③ 类开放残余逐项处置 | 文档记录 + **用户逐项显式决定** | 见 §2（用户已逐项决定）。 | **已记录用户决定（有条件接受）**；残余仍开放，不等于闭合。 |
| AC10 | 同批义务 | 文档记录 / CI（registry 规则） | host-write-inventory 保持开放；ADR-front-stop-ownership/commit-verification-gate/canonical-root 指针已存在；front-stop-ownership 清理锚点已修正；CHANGELOG v2.130 已加。 | **部分**。registry 条目**已存在**（见 §3），但仍为 `exempt/not-implemented` 且 watch 指向不存在路径；需按 M3/M9/M10 原地迁移。 |
| AC11 | 分层列验收证据 | 文档记录 | 本文件。 | **已建立（随收口更新）**。 |

## 2) 8 项 ③ 类开放残余 — 用户逐项决定（2026-12-31，chisuhua）

> 批准/接受残余 ≠ 闭合。W2/W3 保持开放；不得宣称宿主控制面证据隔离闭合。

| # | 用户决定 | 条件 / 触发器 / 后续动作 | 责任人 | 退场/门禁 |
|---|---|---|---|---|
| 1 | 有条件接受 | 补 AC4/V4①-④（尤其④断言“当前仍会污染主仓 A”；①本地 exclude 不传播；③ `git add -f` 后修改仍 `M`）。另案隔离/迁 role.json 写面（动 D3 需修 ADR）。触发器：role.json 进入 `out_of_scope_files`/A 即立项。 | chisuhua | 触发即立项 |
| 2 | 有条件接受 | 补 AC5/V5（cleanup 成功/清理失败被吞/未清理写者）；修注释；明确 `registerSession` direct pair write 是否补 cleanup。残余=崩溃/SIGKILL/清理失败窗口，不宣称归零。 | chisuhua | - |
| 3 | 有条件接受 | 补 AC6/V6 characterization；写明“路径级过滤漏报非内容未变证明”。消费警戒：`statusBefore` 非空时不得单独凭 `no_work_evidence` 追责/重派。后续内容指纹另案。 | chisuhua | - |
| 4 | 有条件接受 | cutover 前清零同 stateRoot 全主机升级前旧版；V1/V3④通过；切/回退在证据窗外。处理 `instance-stamp-phase` 可见性（已加 gitignore 缓解；迁位需修 ADR）。默认 extension 仍有污染。 | chisuhua | 切 cutover 前且同一 stateRoot/tripwire 域内全主机升级前旧版清零 |
| 5 | 有条件接受 | doctor/runbook 消费 `instance_stamp_degraded=1`；披露启发式（未 realpath/未单核反向 workRoot）并补盲测；不把 degraded=false 当“写戳成功”。 | chisuhua | - |
| 6 | 有条件接受 | 写侧限时接受；读侧切 cutover 硬前置=同域升级前进程全退场（host+PID+版本+时间记录）；若允许混跑须拆分 6-读/6-写子决定并写值守范围。 | chisuhua | 切 cutover 前且同一 stateRoot/tripwire 域内全主机升级前旧版清零 |
| 7 | 有条件接受 | 不自动迁移/不自动删旧存量；runbook 分新位置/旧未跟踪/旧已跟踪三类；删跨 host 前远端核活；front-stop-ownership 锚点已修正。 | chisuhua | - |
| 8 | 有条件接受 | 按写入路径接受（非整文件）；加 `git ls-files` 只读监测；保持 ignore 为缓解不当闭合；后续落点/守卫另案触发器写明。 | chisuhua | 触发即立项 |

## 3) Registry（已迁移 · 2026-12-31）

- **事实纠正**：草案前文“无条目”是错的 —— 条目**一直存在**（`exempt` / `not-implemented`，watch 指向三个当时不存在的路径）。
- **迁移（已完成）**：条目**原地迁移**（不新建重复条目）——
  - `state`: `exempt(not-implemented)` → **`proving`**（实现落地 ⇒ `not-implemented` 前提失效，M3 会红）
  - `manifest_ref`: **`delegate-slot-kernel`（组清单）** —— 用户 2026-12-31 决策「并入组清单」
  - `watch[]`: `lib/delegate-core.ts` / `tests/delegate-core.test.ts` / `tests/instance-stamp-isolation.test.ts`（**当前都存在** ⇒ M9 绿）
  - `proving_debt`: `upstream_consumer`（`review_epoch: 1`、`close_conditions: [upstream_retired, adr_decision]`、`retirement_requires: [build-side-orchestration]`、`evidence` = 本文件）⇒ 评审名单 `.rddf/reviews/rollback-proving-review.md` 同步登记
  - 组清单同批：`adr_related[]` 增本 ADR（M2 双向集合相等）、`delete[]` 增 `tests/instance-stamp-isolation.test.ts`、**`edits[]` 增 58 条**（把 `lib/delegate-core.ts` / `tests/delegate-core.test.ts` / `tests/delegate-commit-attribution.test.ts` / `.gitignore` 逐块回退到本机制落地前的形态）
- **机验**：`bun scripts/rollback-registry.ts` → **PASS**（census: declared=0 unmanifested=1 proving=10 active=15 retired=0 exempt=3）；`planDrill` → **0 个新 problem**（仅存 4 条**既有** `retire_order_blocked` 债，与 HEAD 清单同数），且本机制的 4 个文件**应用后内容 == `HEAD`**（= 落地前形态）✓
- ⚠ **为何停在 `proving`（不是 `active`）**：该组清单自 `build-side-orchestration` 落地起**结构性不可 drill**（`delete[]` 删 `lib/delegate-async.ts` ⇒ 依赖它的用例必红）⇒ 与同组四条同形挂债；转 `active` 须先另案裁定该互锁（组清单合并 / D3 载体移出被删文件 / 接受「组清单须与 build-side-orchestration 同批回滚」）。
- ⚠ **耦合代价**：同清单 ⇒ 一次 drill 同时回退「G1 退役」与「本机制」⇒ **单独回退本机制需另案拆分**。

## 4) 代码/测试证据（本轮）

- 代码：`lib/delegate-core.ts`（实例戳解析/phase/读写/删除/exit hook；writeRoleSession/writePairs/registerSession cleanupOnError；tmp 注释修正）
- 文档/治理：`.gitignore`（登记 `instance-stamp-phase`）；`docs/adr/ADR-front-stop-ownership.md`（清理锚点修正）；`docs/architecture/host-write-inventory.md`（W2/W3 “部分落地/仍开放”）；`docs/CHANGELOG.md` v2.130
- 测试：`tests/delegate-core.test.ts` — **189 pass**（实例戳隔离 13 + AC4/V4 +2 + AC5 +5 + V3⑦ +1）；`tests/instance-stamp-isolation.test.ts` — **14 pass**（V1 六格 + V2 四前置态/零交付链 + V3①⑥ + 退出接线）；`tests/delegate-commit-attribution.test.ts` — **21 pass**（含 V6 +2）；`tests/delegate-async.test.ts` — **164 pass**
- 变更记录：`openspec/changes/host-control-state-evidence-isolation/tasks.md`

## 5) 运维 runbook（对应用户接受条件 #4 / #5 / #7 / #3 / #8；责任人：chisuhua）

> ⚠ 本 runbook **不**宣称闭合：8 项残余仍是开放残余，本节只是「接受条件如何落地」的操作口径。

### 5.1 切 `cutover` 的退场清单（#4 / #6 的共同门禁）

切 `cutover` = 把 `<stateRoot>/.rddf/state/instance-stamp-phase` 写成 `cutover`（回退 = 写回 `extension`，**无迁移、可逆**）。

- [ ] **同一 `stateRoot` / tripwire 域内（跨全部共享该 `stateRoot` 的主机）升级前旧版进程已全部退出并重启为新版本**。
      核验单须含：host、PID、启动版本、核验时间、操作人。⚠ 旧二进制**没有**新代码可自我拦截或双读 ⇒ 只能由运维核验；
      ⚠ **不得**只看旧目录里有没有 `.instance-*`（跨 host 戳在判活里恒为存活）。
- [ ] V1（阶段 × 布局）与 V3④ 的对应格已通过（`bun test tests/instance-stamp-isolation.test.ts`）。
- [ ] 写入 / 回退动作在**所有活跃 delegate 证据窗外**执行。
- [ ] 具名退场 owner + 明确截止日期（发布节点），不留「以后」。
- [ ] 切换后按 §5.2 巡检确认 `instance_stamp_degraded=1` 未出现。

### 5.2 降级信号巡检（#5）

- 信号：`ensureInstanceStamp` 返回 `instance_stamp_degraded=true` + `console.warn` 行
  `[delegate-core] instance_stamp_degraded=1 reason=visible-layout stateRoot=… writeDir=…`。
- 巡检动作（二选一）：① 巡检服务日志中的该行；② doctor 主动调 `resolveInstanceStampTarget(stateRoot)` 报告当前仓落点。
- ⚠ **口径边界**：`isVisibleStampLayout` 是**启发式**（词法 `path.resolve`，**未** realpath；且未单独核验共享 `stateRoot` 的主仓面）
  ⇒ `degraded=false` **不证明**所有 symlink 别名 / 反向 workRoot 均不可见。
- ⚠ `instance_stamp_degraded` 只表示**布局降级**，**不表示**「戳写入成功」（写目录不可写等异常被吞时 health 不变）。

### 5.3 人工清理规程（#7；旧存量戳**不自动迁移、不自动删除**）

| 类别 | 位置 | 处置 | 注意 |
|---|---|---|---|
| 新位置残戳 | `<common-dir(stateRoot)>/info/rddf-instance-stamps/` | 标准布局下删除本身 Git 不可见 | 删**跨 host** 戳前必须先从远端主机确认进程已终止（误删活实例戳 ⇒ 直接拆掉 tripwire） |
| 旧位置未跟踪戳 | `<stateRoot>/.rddf/state/.instance-*` | 窗外删除 ⇒ 从 `git status` 消失 | 避开并发 `ensureInstanceStamp` 重建 |
| 旧位置已跟踪戳 | 同上 | **优先保留不动**（切 `cutover` 后不再写它；干净已跟踪文件不进 `git status`；死 pid 不判活） | 确需清除（长期 `foreign=true`）⇒ 维护窗、证据窗外做**正式移除跟踪的提交**；`rm` / `git rm --cached` 都留可见痕迹 ⇒ **不得**宣称「删了就无痕」 |

⚠ 代码精确行为：`removeInstanceStamp` 在 `cutover` 下跳过 legacy；但在 `extension` / `degraded` 下 `target.writeDir === legacyDir`
⇒ 退出钩子仍会删**本进程自己当前写的 legacy 戳**（这与「不自动删历史存量 / 他机戳」不矛盾）。

### 5.4 消费警戒（#3：`beforeSet` 路径级漏报）

- 当 `statusBefore` 非空（尤其含后端可能触碰的**已跟踪**文件）时，`artifacts=0` / `no_work_evidence=true`
  **不得**作为「后端零交付」的充分判据单独用于追责 / 强杀 / 重派。
- 这是**路径级过滤造成的真实交付漏报**，不是「内容未变」的证明。

### 5.5 只读监测（#8）

```bash
git ls-files -- .rddf/state/pair.json .rddf/state/ledger.jsonl .rddf/state/role-claims.json
```

非空 ⇒ 「③ 已跟踪暴露已激活」（`.gitignore` 对已跟踪文件无效）⇒ 提示人工处置。
⚠ 这是**监测**，不是闭合证明；⚠ 版本化 `.gitignore` 仍是缓解，**不**加消费侧路径黑名单（会吞掉后端对同路径的真实修改）。

## 6) 运行时验证观测（真实委托 · 2026-12-31 · 一次真实模型调用 + scratch 仓）

> **性质**：按本仓既有纪律（`docs/front-delegate-testing.md` §7/§8）——宿主行为（真实 session / 真实进程）**不在单测里假装能测**
> ⇒ 真实环境跑一次并记录。**用户批准**：一次真实模型调用 + 一个 scratch 仓（2026-12-31）。

### 6.1 观测设置

```bash
# scratch 仓（干净基线）
mkdir -p /tmp/opencode/verify-scratch && git init -q && git commit -qm "init scratch"
# 真实委托（front → dispatch → suspend），后台 session 隔离
opencode run --session ses_verify_stamp_001 --agent front \
  "用 dispatch 派一个工程任务到 /tmp/opencode/verify-scratch（任务：先 sleep 45 秒，再新建 smoke.txt），
   派发成功后立刻用 suspend 挂起它；把 dispatch 与 suspend 的原始返回 JSON 原样贴出来"
```

### 6.2 实测结果（**真实进程**，非模拟）

| 观测项 | 实测值 | 判读 |
|---|---|---|
| `dispatch` 返回 | `{"result":"accepted","task_handle":"v1_QvOHgQ3EZF9HBZ6L4VvC3FBu"}` | 异步派发面真实可用 |
| `suspend` 返回 | `{"action":"suspend","result":"succeeded"}` | 挂起成功（真在跑时被打断） |
| `sessions` 状态 | `suspended`（观测于 2026-12-31T14:15:54Z） | 槽位态正确 |
| **实例戳**（宿主在 `suspend` 时写） | `<scratch>/.rddf/state/.instance-my-eci-group-poc-2846700-1798726549417.json`；内容 `{"pid":2846700,"host":"my-eci-group-poc","started_at":"2026-12-31T14:15:49.417Z"}` | ✅ **落点/文件名(host+pid)/内容三字段与实现一致**；**写在 legacy 路径 ⇒ phase=extension（默认）** ✓ |
| 新位置落点 | `<scratch>/.git/info/rddf-instance-stamps/` **不存在** | 默认 phase=extension ⇒ 不写新位置 ✓（cutover 未启用） |
| **Git 可见性** | `git status --porcelain` ⇒ `?? .rddf/` | ✅ **扩展期残余在真实运行下如实存在**（旧位置写是 Git 可见的）⇒ 与用户接受的残余 #4 一致 |
| 判活 / 去重 / 槽位 | `pair.json`：`state=suspended`、`claim_gen=3`；`suspend` 成功 | ✅ `(host,pid)` 判活与去重在**真实进程**下工作正常 |

### 6.3 **结构性不可达**的部分（如实登记，非本次配置问题）

**观测不到** `A` / `U` / `out_of_scope_files` / `artifacts` / `no_work_evidence` 的真实取值，原因在**现行架构**：

| 面 | 交付证据是否暴露 | 实例戳是否写入 |
|---|---|---|
| **异步控制面**（`dispatch` / `sessions` / `suspend` / `cancel`） | ❌ 返回是紧凑控制结果（`controlShapeOrUnknown(r, "suspend")`）⇒ **不含交付证据** | ✅ **写入**（`ensureInstanceStamp` 唯一调用点 = suspend / cancel） |
| **同步 `delegate`** | ✅ 返回值含 `changed_files` / `changed_files_unattributed` / `out_of_scope_files` / `artifacts` / `no_work_evidence`（`DELEGATE_RESULT_FIELDS`） | ❌ 不写（同步面不调 `ensureInstanceStamp`） |
| D13.2 的 `delivery_evidence` 信封面 | ❌ **未接工具面**（`submitAndWaitBuildTask` 无调用者；`front-switch-readiness.md:41` 记「未接工具面」⇒ 属 Phase B / G-1） | — |

⇒ **戳写入面与证据暴露面在现行架构里不相交** ⇒ ADR 的 V1/V2「**穿过真实 delegate** 断言 A / U / `out_of_scope_files`」
**在现行架构下无法在运行时闭合**（不是本次实现缺陷，而是**判据可达性**的事实）⇒
**闭合路径 = Phase B 把 D13.2 的 `delivery_evidence` 接上工具面**（G-1）⇒ 届时异步 submit+wait 面同时暴露证据与（若同窗）戳不污染。
⇒ 故本 change 的 V1/V2 证据维持「**组件级镜像（与真实 delegate 同函数、同过滤口径）+ 本次真实观测（戳面）**」，
**不宣称**已完成真实链的 A/U 断言。

### 6.4 与 ADR D5 矩阵的对应

- 本次真实观测落在 **③ 类残余的「扩展期旧位置 Git 可见写」**格 ⇒ **残余如实存在**（可观测）✓。
- 同步主链的「② 时序证明不进入窗口」格 ⇒ 需**同步 `delegate` 路径**的一次真实委托才能观测（本次未做，属另一次模型调用）。

### 6.5 同步 `delegate` 路径的真实委托（2026-12-31 · 第二次真实调用，用户批准）

> **目标**：观测 ADR D5 矩阵的 **② 时序证明不进入窗口** 格，与 V2「零交付委托仍须 `artifacts = 0` / `no_work_evidence = true`」
> 在**真实 delegate** 下的取值（6.3 已证：异步控制面不暴露交付证据 ⇒ 只能在同步 `delegate` 返回值观测）。
> **设置**：新 scratch 仓 `/tmp/opencode/verify-sync`（干净基线 `3d7b5b17…`），
> `opencode run --session ses_verify_sync_001 --agent front` ⇒ 只用**同步 `delegate`** 派零交付任务
> （任务：「只回复一句话说明不做任何文件改动，不调用任何写工具，不创建/修改任何文件」，`scope=["."]`）。

**同步 `delegate` 原始返回（front 原样贴出）**：

| 字段 | 实测值 | 判读 |
|---|---|---|
| `changed_files`（A） | `[]` | ✅ 宿主登记写入未进交付证据面 |
| `changed_files_unattributed`（U） | `[]` | ✅ 无不可归因宿主噪声 |
| `out_of_scope_files` | `[]` | ✅ 无误判越界 |
| `artifacts` | `0` | ✅ V2 零交付条件① |
| `no_work_evidence` | `true` | ✅ V2 零交付条件②（停住信号 = `model_switched: 1`，见下） |
| `outcome` / `host_outcome` | `unverified` / `succeeded` | 与零交付判据一致 |
| `evidence_base` / `evidence_head` | `3d7b5b17…` / `3d7b5b17…` | 窗口内无提交 |
| `tool_calls` / `write_tool_calls` | `0` / `0` | 后端未写盘 |
| `final_is_role_opening` / `model_switched` | `false` / `1` | 停住信号来自 token-plan 重试/降级 ⇒ 命中 `summarizeDelivery` 的 `stoppedEarly` |

**独立旁证**：`<scratch>/.rddf/state/ledger.jsonl` 的 `settled` 行独立记录
`changed_files: []` / `out_of_scope_files: []` / `no_work_evidence: true` / `model_switched: 1` ⇒ 与返回值一致。

**② 时序证明（真实运行下成立）**：`git status --porcelain` 在 scratch 仓 ⇒ `?? .rddf/`
⇒ 宿主在窗口内写的 `pair.json` / `role.json` / `ledger.jsonl` **Git 可见**（W2/W3 残余如实存在），
**但三者均未进入 `changed_files` / `changed_files_unattributed` / `out_of_scope_files` / `artifacts`**
⇒ **「同步主链的登记在 `statusBefore` 之前、收尾在 `statusAfter` 之后 ⇒ 本轮不进 A」在真实委托下成立** ✓。

**再次印证 §6.3 的结构性结论**：`<scratch>/.rddf/state/.instance-*` **不存在** ⇒ 同步面**不写实例戳**
⇒ 「戳写入面（异步控制面）」与「证据暴露面（同步 `delegate`）」确实不相交。

### 6.6 §6 总口径

| ADR V | 真实委托观测 | 组件级镜像 | 结论 |
|---|---|---|---|
| V1（扩展期残余如实） | ✅ §6.2 真实 suspend 写戳、legacy 路径、Git 可见 | ✅ V1 六格 | **已观测（残余如实存在）**；切 `cutover` 须按 runbook §5.1 门禁 |
| V2（零交付 `artifacts=0` / `no_work_evidence=true`） | ✅ §6.5 同步 `delegate` 真实零交付 | ✅ V2 四前置态 + 扩展/切换判别力 | **已观测**；⚠ 真实链下的「**戳不污染 A/U**」仍受 §6.3 结构性不可达约束（两面不相交）⇒ 靠组件级镜像 + ② 时序证明共同覆盖，**不宣称**已在单一真实路径闭合 |
| V3（判别力与不退化） | ✅ 判活/去重/槽位在真实进程下正常 | ✅ V3①–⑦ | 已覆盖 |
