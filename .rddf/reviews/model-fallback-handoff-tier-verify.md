# 验收报告：model-fallback-handoff-tier（第二刀）

> 验收者：verifier（主会话）｜日期：2026-12-15｜轮次：**1 / 3**
> 判据来源（按 `prompts/build.md` §verifier 产出契约 的优先级）：
> ① 用户本次未额外给验收条件 ⇒ ② `openspec/changes/model-fallback-handoff-tier/proposal.md` 的「验收标准」段（**AC1–AC18 + 探针门，唯一真源**）
> ③ 变更自身声明（commit `305df3d` / `576df68` / `00e8e01`）④ ADR 的 Verification 摘要（V1–V12 分组）。
> 判定结论：**pass**（第 1 轮）。遗留项见 §5（均不在 AC 表内或已登记，不阻断归档）。

## 1. 门禁（早失败早停，全部通过）

| 步骤 | 命令 | 结果 |
|---|---|---|
| 分流探测 | `rddf rdd-verify --dry-run` | **No eligible changes**（`tasks_done != tasks_total`：tasks.md 含 3 条显式「遗留（不在本 change）」未勾项）⇒ 按契约走**本地验收** |
| 静态 / 单测 / 集成 | `bun test tests/` | **1803 pass / 1 skip / 0 fail**（57 files，93.14s；skip = 活体宿主不可达，既有） |
| 本 change 专项 | `bun test tests/role-policy-handoff.test.ts tests/handoff-core.test.ts tests/model-fallback-plugin.test.ts tests/role-gate-plugin.test.ts tests/commit-gate-plugin.test.ts` | **92 pass / 0 fail**（402 expects） |
| 上游语义锚点 | `bash scripts/check-upstream-anchors.sh` | **31/31 OK** |
| catalog 存活守卫 | `bun scripts/model-catalog-check.ts --mode verified` | **PASS**（58 引用 / 0 未核验） |
| 回滚登记 | `bun test tests/rollback-registry.test.ts tests/rollback-manifests.test.ts` | **69 pass / 0 fail** |
| 回滚演练（隔离副本） | `bun scripts/rollback-drill.ts .rddf/rollback/model-fallback.json --json` | **PASS**（当前 HEAD `00e8e01`；回滚后 `bun test tests/` exit 0） |
| 回滚 dry-run | `bun scripts/rollback-drill.ts .rddf/rollback/model-fallback.json --dry-run` | **DRY-RUN OK** |
| 工作树 | `git status --porcelain` | 仅 `M opencode.jsonc.opencode-go`（**非本 change** 改动，见 §5） |

⚠ **本地验收额外门（`iteration.json` 的 `tasks_done == tasks_total`）不适用**：本仓没有 `.rddf/state/iteration.json`（非 rdd-workflow builder 状态机仓）⇒ 以 `openspec/changes/model-fallback-handoff-tier/tasks.md` 代替：**16/16 在范围内任务（T1–T16）已勾选**；3 条未勾选的是显式列在「遗留（不在本 change）」下的 architect / 探针项（§5）。

## 2. AC 逐条判定（每条都有工具证据）

| AC | 判定 | 证据（工具调用 → 事实） |
|---|---|---|
| AC1 三条门控禁则 | ✅ | ① 新分区不带 `role_class`：`tests/handoff-core.test.ts:60`（`not.toHaveProperty("role_class")`）+ `:361-363`（成功路径断言无 `role_class` / `auto_switch_window` / `auto_answer`）；② 不在 `pair.json`：`lib/handoff.ts:724`（`pairContainsSession` ⇒ abort）+ `tests/handoff-core.test.ts:580`（新 sid 在 pair.json ⇒ 不 prompt、记孤儿）；③ `parentID` 为空：`lib/handoff.ts:717`（`created?.parentID != null` ⇒ abort）+ `tests/handoff-core.test.ts:523`（parent 变体不交接、不 interrupt） |
| AC2 门控真生效（含负对照） | ✅ | 一次性取证 `/tmp/opencode/verify-ac2-ac13.ts`：`AC2 positive gated= true skipped= false \| negative partitionRoleClass=builder gated= false`；另 `tests/role-policy.test.ts:302-340`（`parentID=null ⇒ gated=true`；`partitionRoleClass` ⇒ `shouldGateSession=false`） |
| AC3 角色继承三分支 | ✅ | `tests/handoff-core.test.ts:80`（新 sid `resolveRole` ⇒ `architect` / source=partition）+ `:361`（成功路径分区 = 继承角色）；`tests/model-fallback-plugin.test.ts:409`（旧角色读不到 / `no-role` ⇒ 不冻结；显式 `general` ⇒ 照常冻结）；代码 `plugins/model-fallback.ts:200-217`（预检 ③ + 租约归属断言 ④） |
| AC4 新分区不含窗口三键 / `role_class` | ✅ | `tests/handoff-core.test.ts:60-72`（保留他分区；新分区仅 `current_role`；无三键；顶层镜像不变）+ `lib/delegate-core.ts` 的 `writeSessionRolePartitionLocked` 只写 `current_role` + `handoff_*` 元数据 |
| AC5 location 完整相等 | ✅ | `lib/handoff.ts:718-720`（`sameValue(created.location, opts.location)` 不等 ⇒ violates）；`tests/handoff-core.test.ts:523-533`（location 变体不交接、不 prompt、不 interrupt） |
| AC6 permissions 相等（双 undefined 两态） | ✅ | `lib/handoff.ts:721-722`；`tests/handoff-core.test.ts:630`（双 undefined 与相等数组两态 ⇒ handed-off）+ `:523`（不等 ⇒ 不交接） |
| AC7 目标模型 = 付费段候选（跳过冷却） | ✅ | `lib/model-fallback-core.ts::pickPaidCandidate`（排除 free 候选集 / 跳过冷却 / 链头不作为目标 / 付费归属优先）；`tests/model-fallback-core.test.ts:666-699` 四例；`tests/model-fallback-plugin.test.ts:347`（新会话 `switchModel` → paid-provider/paid-model） |
| AC8 两阶段 + 补偿（两侧不死） | ✅ | `tests/handoff-core.test.ts:331`（成功：新会话 `checkLeaseForWrite` ok=true、旧会话 ok=false、`claim_gen=2`、`heartbeat_at=NOW`）；`:380`（prompt 失败 ⇒ claim 回指旧 sid、`holders[旧]` 同步、旧 ok=true / 新 ok=false、旧会话 decideWrite 恢复可写）；`:421`（确认超时 ⇒ 补偿） |
| AC9 写序 + 崩溃窗口 + 反序判红 | ✅ | `lib/handoff.ts:635-638`（`writeOrder` 非固定值 ⇒ 返回 failed 且不写）；`:777-790`（单锁区内 ① 分区 → ② claims）；`tests/handoff-core.test.ts:447`（反序 ⇒ 无任何写入、claim 仍旧 sid）；`:460`（① 写前崩溃 ⇒ 新 sid 无分区字段、无租约、旧 ok=true、收尾态释放）；`:481`（① 写后 ② 前 ⇒ 新 sid 有角色无租约⇒写不了、旧 ok=true） |
| AC10 租约归属断言 | ✅ | `lib/handoff.ts:766-773`（提交前断言 `active` + `session_id === fromSession`）；`tests/handoff-core.test.ts:500-521`（他人持有 ⇒ aborted lease-check、身份不变指、不 interrupt/switchModel、收尾态释放） |
| AC11 墓碑双消费者 + 生产调用点 + pair 负例 | ✅ | ① `tests/role-policy-handoff.test.ts:51`（墓碑会话 edit/write 拒、含「已交接」）、`:70`（无墓碑放行）、`:86`（读根=stateRoot，读错根不生效）、`:103`（`evaluateWrite` 同样命中）；② `tests/commit-gate-plugin.test.ts:114`（墓碑会话 `git commit` 被拒）；③ `:238` 静态断言（除定义模块外 lib+plugins 恰两处调用点且都传 `sessionID`/`stateRoot`；`grep` 确认 `plugins/role-gate.ts:141` 与 `plugins/commit-gate.ts:208`）；④ `:187`（pair.json 登记不是墓碑：decideWrite 放行；墓碑文件存在才拒） |
| AC12 墓碑覆盖角色写入口 | ✅ | `lib/role-lease.ts:121-124`（switchRole 直读墓碑）、`:245-247`（mutatePartition ⇒ grantWindow/clearWindow）；`tests/role-policy-handoff.test.ts:258`（三入口均抛「已交接」且 role.json 未变；未交接会话照常可切） |
| AC13 幂等与上限 | ✅ | ① 二次请求被拒不产生第二新会话：`tests/handoff-core.test.ts:544`；② 并发 / 跨进程（盘级 marker）：`:597`（并发第二个请求 aborted stage=marker，create 仅 1 次）；③ marker 长持期并发写 1s 内返回不抛：`/tmp/opencode/verify-ac2-ac13.ts` 实测 `elapsed_ms=1 threw=""`（`lib/handoff.ts` 的 marker 读写不取 `.role.lock`，withLock 仅在同步提交/补偿区）；④ 深度/频率/attempts 上限：`lib/handoff.ts:436-451` + `tests/handoff-core.test.ts:205/213/233/554`；⑤ `handoff_depth` 跨会话可读：`lib/handoff.ts:184`（`readHandoffDepthFor` 扫 `to_session` 反查）+ `:643`（`oldDepth+1`）+ `:554`（前任 depth=2 ⇒ 本刀超限 abort）；⑥ 尝试次数 2：`:213/433` |
| AC14 失败路径无残留 | ✅ | `tests/handoff-core.test.ts:523`（create 失败 / D7 违例：不 interrupt、不墓碑、不 prompt）；`:380`/`:421`（投递/确认失败走补偿）；日志：`lib/handoff.ts:684/700/707/713/733/745/813`（各失败分支 `log(...)` 一行可追溯，插件传入 `log`）；`interrupt` 仅在成功终态 `:865` |
| AC15 收尾期冻结 | ✅ | ① 预检 6 项任一不过不冻结：`tests/handoff-core.test.ts:166`（6 键逐项负例）+ `tests/model-fallback-plugin.test.ts:310`（`enabled=false`）/`:321`（租约非本会话）⇒ 无标记、不建会话；② 治理面拒 / 非治理面放行：`tests/role-policy-handoff.test.ts:129`、`tests/role-gate-plugin.test.ts:101`；③ `patch` 负例成功：`tests/role-gate-plugin.test.ts:123`（resolves）；④ 标记不可读 fail-closed：`tests/role-gate-plugin.test.ts:114` + `tests/handoff-core.test.ts:179`；⑤ `governance_tasks` 必须存在：`tests/handoff-core.test.ts:95/121`；⑥ 落地缝 (a) 显式选定：`lib/role-policy.ts:598`（`denyAll` 之后、`gov.hit` 分支之前，复用 `gov.hit`）+ `tests/handoff-core.test.ts:696` |
| AC16 冻结四终态 | ✅ | ① 交接成立 ⇒ 删标记：`tests/handoff-core.test.ts:331`（steps 含 `tombstone` → `remove-free-phase`；先墓碑后删标记）+ `tests/model-fallback-plugin.test.ts:347`；② 确定不会发生 ⇒ 删：补偿 `:380/421`、precheck 复检不过 `tests/model-fallback-plugin.test.ts:427`、尝试次数用尽 `tests/handoff-core.test.ts:656`（在途持有不删，同测断言）、崩溃窗口 `:460`（收尾态释放）；③ 冻结超时 ⇒ 删：`:187` + 插件 `:365`（不论是否有在途尝试）；④ 离开 free 段 ⇒ 删：`:196` + 插件 `:437` |
| AC17 状态目录登记 | ✅ | `.gitignore:62-68` 四目录；`tests/handoff-core.test.ts:638`；实测 `git check-ignore -q` 四条均为 `IGNORED`（shell 实跑）；`git status --porcelain` 无这四个目录的未跟踪残留 |
| AC18 回滚闭环 + 巡检映射 | ✅ | 清单 `delete[]` 含 `lib/handoff.ts` / `tests/handoff-core.test.ts` / `tests/role-policy-handoff.test.ts`；`retire[]` 含 `model-fallback` / `model-fallback-handoff-tier`；`last_drill.sha=305df3d`、`content_hash=99bf011c…`；registry 三相关条目（`model-fallback` / `model-fallback-handoff-tier` / `governance-paths-config`）均为 `active`；**隔离副本演练 PASS（当前 HEAD 00e8e01）**；`tests/rollback-registry.test.ts` + `rollback-manifests.test.ts` 69 pass；`tests/handoff-core.test.ts:646`（`lib/handoff.ts` ⊆ `map_cases` 键集）；`scripts/e2e-runtime.sh:167` 实际含 `lib/handoff.ts`；`tests/config-guards.test.ts:1713` 含 `"handoff.ts"`；`host-write-inventory` W7–W10 四行（`:60-63`）；手册 `docs/model-fallback-usage.md:260-265` |

**探针门复核**：`.rddf/reviews/handoff-probe.md`：P1 idle 触发 ✅ / P2 首条 assistant 可观测 ✅ / P4 tool.transform + ctx.vcs ✅；P3 prompt 钩子存在且触发，但「抛错拦截入站」**未验** ⇒ 记录已收窄宣称面（「尽力拒答」）；未触发终止 token。残余（create 返回形状 / 跨实例可观测）见 §5。

## 3. 遗留清扫复核（build 自查项，verifier 确认）

- 本次改动文件（`.ts` / `.sh`）grep `TODO|FIXME|XXX|debugger|console.log(|.skip(|.only(|test.todo`：**零命中**（shell 实测）。
- 注释掉的代码 / 临时 fallback：未见（`lib/handoff.ts` 的已知洞与边界均有注释说明，非临时代码）。
- `.rddf/state` 下无 `.tmp-*` 残留（`find` 实测）。
- `git status --porcelain`：仅 `M opencode.jsonc.opencode-go`（**非本 change** 改动，见 §5）。
- 新增测试文件无 `.skip` / `.only`；全量套件 1803 pass / 1 skip（既有活体 skip）/ 0 fail。

## 4. 失败项

无（AC1–AC18 全过，探针门无终止 token）。

## 5. 遗留 / 不阻断归档（如实登记）

1. **critic SHOULD_FIX 残余（已入 change 的 `design.md` §3 与 `tasks.md` 遗留）**：
   - #1 `default-general` 继承语义的 ADR/规格二义 ⇒ 归 architect 澄清（当前实现：仅显式登记 general 可继承，无任何记录 ⇒ 视作「读不到」⇒ 不交接；与 AC3「读不到 ⇒ 不交接」一致）。
   - #3 ADR D10 停工第①条（prompt 拒答）未实现，ADR 正文仍写硬要求而探针 P3 未验 ⇒ 归 architect 改宣称面（实现现状 = 写面被拒 + 租约围栏 + interrupt）。
   - #4 `ctx.session.create` 返回对象的 `parentID`/`location`/`permissions` 形状未经探针实测（V13）⇒ 现实现 fail-closed（形状不符 ⇒ abort 不启动）；未在活宿主端到端实跑过（单测用假 ctx 覆盖）。
   - NITS 5 条见 `design.md` §3（非法 sid 的 isTombstoned 姿态 / role-gate 配置路径重复 / readHandoffDepthFor O(n) / writeOrder 为测试注入缝 / 进程级内存态由盘级 marker 兜底）。
2. **`opencode.jsonc.opencode-go` 的非本 change 改动**（新增模型条目 `DeepSeek-V4.1-Flash-1214`）在工作树未提交 —— 非本 change 作者所改，已多次登记，留给用户处置。
3. **`openspec/changes/model-fallback-handoff-tier/tasks.md` 的 3 条未勾项** = 显式「遗留（不在本 change）」：`backlog: free-tier-stickiness-bound`（architect）、critic #1/#3（architect）、critic #4（探针 V13）。
4. **registry `last_drill.sha` 仍为 `305df3d`**（清单内容未再变；本轮 verifier 在 HEAD `00e8e01` 重跑隔离副本演练 PASS，证明当前树仍可回滚；`content_hash` 仍一致）。
5. **真机端到端链未跑**（付费额度耗尽 → 切 free → `handoff_dispatch` 全链）：单测以假 ctx 覆盖；活宿主 `ctx.session.create` 形状 / 跨 server `session.context` 可观测性仍属探针残留（见 #1 #4）。
6. `prompts/build.md` 未改（Out of Scope）；e2e 巡检的 `test_role_gate_runtime` 环境性 `EACCES` 既有问题，另行登记。

## 6. 已用轮次与结论

- 轮次：**1 / 3**（`RDDF_VERIFIER_MAX_LOOPS=3`）。
- **结论：verdict = `pass`** ⇒ 可进入 `openspec archive model-fallback-handoff-tier`（由 builder 执行）。
