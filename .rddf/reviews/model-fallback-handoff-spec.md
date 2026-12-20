# 工作规格：model-fallback handoff 档（ADR-model-fallback-handoff-tier 配套）

> 配套 ADR：`docs/adr/ADR-model-fallback-handoff-tier.md`（Status: Draft）。
> 本文件承载**可枚举清单与判据全表**（ADR 正文只留决策与摘要判据）。
> 落点理由：ADR 的「正文三层分离」——推导、逐文件裁决表、可枚举改动清单不进 ADR 正文。

## 1. 落地必须同批完成的仓内登记（缺一条即红或静默失效）

| # | 登记项 | 落点 | 不做的后果 |
|---|--------|------|------------|
| 1 | `free` 段进 catalog 存活守卫 | `scripts/model-catalog-check.ts` 的 `collectChainRefs` 增读 `free`；`refs_digest` 重算；`tests/model-catalog.test.ts` 增**判别力负例**（从已核验清单删掉一条 free id ⇒ 必须报红） | free 段死 id **不被核验** ⇒ 解析期硬失败（`ModelUnavailableError` 早于 retry 钩子）⇒ 整条 agent 链路哑火 |
| 2 | 新 ADR 进回滚登记表 | `.rddf/rollback/registry.json` 增条目，**`adr_primary` = 本 ADR**（M1 的覆盖集只统计 `adr_primary`）；该条目须有 `manifest_ref` 指向清单；⚠ **清单声明集（`adr` ∪ `adr_related`）与指向它的条目 `adr_primary` 集须双向相等** ⇒ 若指向既有 `model-fallback` 清单，则必须在该清单加 `adr_related: ["docs/adr/ADR-model-fallback-handoff-tier.md"]` | `tests/rollback-registry.test.ts` 的 **M1「ADR 未被覆盖」** 判红；或 **M2「声明集 ⇄ 指向集双向相等」** 判红 |
| 3 | 新文件进回滚清单 | `.rddf/rollback/model-fallback.json` 的 `delete[]` / `edits[]`（含 `adr_related` 增项 + **分类器行**：D2 把 `quota exceeded` 从 `RATE_LIMIT_PATTERN` 移入 `SUBSCRIPTION_PATTERN` ⇒ 该行必须进 `edits[]`，否则回滚后行为不等价）；⚠ **改既有清单内容属实质改动** ⇒ 须撤 `last_drill`、条目退 `proving`、重跑隔离副本演练（V8）后才可回填 | 退役留孤儿文件 ⇒ 隔离副本演练必红；或 `last_drill` 假绿；或回滚后 `quota exceeded` 的分类与今天不一致 |
| 4 | 新增 `lib/*.ts` 进文件集合守卫 | `tests/config-guards.test.ts:1672` 的 `EXPECTED.lib` | 新增文件闸门判红 |
| 5 | 新文件进 e2e 巡检映射 | `scripts/e2e-runtime.sh:161` `map_cases`（默认分支 `*) : ;;` ⇒ 未映射即**静默无巡检**） | 改动不产生任何巡检覆盖 |
| 6 | 状态目录进 `.gitignore` | `.gitignore` 增 `.rddf/state/handoff/`、`.rddf/state/handoff-tombstone/`、`.rddf/state/free-phase/`、**`.rddf/state/handoff-marker/`**；判据用 `git check-ignore -q <实际写入路径>` 的**实际结果**（不是文本包含） | 工作树被判「脏」⇒ e2e 巡检停摆（本仓已有一次实测教训） |
| 7 | 控制面写入面登记 | `docs/architecture/host-write-inventory.md` 增**四行**（`.rddf/state/handoff/`、`.rddf/state/handoff-tombstone/`、`.rddf/state/free-phase/`、`.rddf/state/handoff-marker/`）；并按 `ADR-host-control-state-evidence-isolation` 判定 W 级（落在证据窗内 ⇒ 与 W3 同类） | 控制面写入不在盘点面 ⇒ 证据窗污染无判据（漏一目录即漏一项） |
| 8 | 使用者手册同步 | `docs/model-fallback-usage.md`（`docs/` 顶层文件集合受 `tests/config-guards.test.ts` 约束 ⇒ 若新增文件须登记） | 用户看到的仍是旧语义 |
| 9 | 新增分区写入函数 | 新函数（只写 `current_role` + 交接元数据；**不**写 `role_class`、**不**写顶层镜像）；**不得复用** `lib/delegate-core.ts:1797` `writeRoleSession`（它恒写 `builder` + `role_class`）。**三条硬约束**（身份 ADR 的写入口纪律）：① **读-改-写**（保留其它会话分区，**不得整对象覆盖** —— `writeRoleSession` 的既有写法正是整对象覆盖）② **`tmp + rename` 原子写** ③ **在 `.role.lock` 内** | 复用现成 API ⇒ 命中 D7 禁则 ③ ⇒ 门控整体跳过 ⇒ 放权；整对象覆盖 ⇒ 抹掉其它会话分区 |
| 10 | 若改 `prompts/build.md` | 该文件被 5 份回滚清单 pin ⇒ 刷 `find` 锚点 + 撤 `last_drill` + 退 `proving` + 重跑隔离副本演练 | 清单失配 ⇒ 演练必红；或 `last_drill` 假绿 |
| 11 | 分类器注释同批改 | `lib/model-fallback-core.ts:196-197` 的注释现印「quota 系词条的归属以本条为准 / `RATE_LIMIT_PATTERN` **只认** `quota exceeded` / 两边不要互相添加对方的词根」，而 `:217` 实际含 `quota exceeded` ⇒ 移词后该注释**反向失真** ⇒ 与 D2 的分类器改动同批改写 | 代码注释在教错误规则（后续维护者会照注释改回去） |
| 12 | `free` 段的解析与组链边界 | ① `lib/model-fallback-core.ts:116` `parseConfig` **必须显式解析 `free` 段**（`FallbackConfig` 增 `free` 字段）—— 未知键**静默忽略** ⇒ 不显式解析则 free 段**静默不生效**；② `buildChain` 必须同时产出**段边界**（如 `freeEnd`）—— D1「去重以付费段归属为准」会移动 free 段边界 ⇒ 无边界则 D2 的「按位置」规则在 dedup 后不可判 | free 段配了不生效（无提示）；D2 的位置规则不可判 |
| 13 | commit 路径的墓碑读点 | `lib/role-policy.ts` 的 `WriteCheckInput` 增**会话身份**与 **`stateRoot`** 字段（今天只有 `governanceRoot` ⇒ 墓碑读点会读错根 ⇒ **fail-open**）；`decideWrite` / `evaluateWrite` 最前加墓碑读点；**`plugins/commit-gate.ts:208` 的调用点必须同批补传会话身份与 stateRoot**（它已有 `sessionID` 上下文，`:202` 在用；stateRoot 用它自己在 `:173` 按 `sessionCwd` 算出的那个，**不是** workRoot） | 墓碑只覆盖写门 ⇒ 旧会话交接后仍可 `git commit`（commit 的直调主路径**不属**父 ADR 的八项免宣称）；或读错根 ⇒ 墓碑读不到 ⇒ fail-open |

## 2. 判据全表

### 2.1 链与档位

| # | 判据 | 形式 |
|---|------|------|
| A1 | `free` 段缺失 / 为空 / 该 agent 未配置 ⇒ 组装出的有效链与改动前**逐字相等** | 快照对比（`buildChain` 输出） |
| A2 | 有效链 = `[当前模型] + free[agent] + chains[agent]`，free 段全部排在付费段之前 | 断言顺序 |
| A3 | 同一模型同时出现在两段 ⇒ 只出现一次，**且归属为付费段** | 正向：付费段扫描能选中 `chains[agent]` 的每个 id |
| A4 | 硬不可用 ⇒ 第一次切换落到 `free[agent]` 首个候选；free 全挂 ⇒ 落到付费段首个候选 | 固定错误序列 + action 断言 |
| A5 | 瞬时 / 普通 429 ⇒ **不**落 free 段 | action 断言 |
| A6 | **已在 free 段内** + 连续瞬时 ⇒ action 序列**不出现**切到付费段 | action 序列断言（按位置规则） |
| A7 | free 段唯一候选处于冷却中 ⇒ action = 切付费段首候选（**不是** give-up） | 冷却表预置 + action 断言（两态返回） |
| A8 | free 段单独计数：付费链仍能走完，`give-up` 时刻与今天一致 | 固定错误序列 + action 序列全等 |
| A9 | `chains ∪ free` 任一非空 ⇒ 该 agent 有候选（修 `plugins/model-fallback.ts:129` 的 early return 语义） | 单测 |
| A10 | 载荷表见 §3 | 表驱动单测 |
| A11 | 组链结果**携带段标记**（与链等长的 `tiers`）⇒ dedup 后仍能判「当前模型**在链上的位置**是否属 free 段」 | 结构断言 |
| A12 | **已在 free 段内** + 瞬时/429 + free 段候选**全在冷却中** ⇒ 动作为**原地延长退避**（不回落付费段、不换模型）；退避用尽 ⇒ give-up（把错误交回用户），**不**回落付费段 | 动作序列断言（与 A6/A7 不冲突：A7 只针对硬不可用） |
| A13 | 回滚等价性：撤销 free 段**且同批撤销分类器改动**后 ⇒ `quota exceeded` 的分类回到 `rate-limited`、退避重试次数与今天一致 | 回滚演练断言 |
| A14 | **「在 free 档内」的定义订正（2026-12-15 verifier 验收 finding）**：判据 = **当前模型在链上的位置 ∈ free 段**（`tiers[index] === "free"`），**不是**「当前模型是免费模型」。链首（主模型）tier **恒 `paid`** ⇒ 主模型本身是免费模型的 agent（`explore` / `librarian` / `title` / `context-builder`）**开局不算在 free 档内** ⇒ 瞬时/限流错误照常落付费段（**不** give-up）；只有经硬不可用降级进入 free 段的会话才受位置规则约束 | 结构断言 + 动作断言（A6/A12 的用例须**先经硬不可用切进 free 段**再测，不得靠「head 是免费模型」模拟） |

### 2.2 交接对象与门控

| # | 判据 | 形式 |
|---|------|------|
| B1 | 新会话分区**不带** `role_class` | `readSessionPartition(newID).roleClass === undefined` |
| B2 | 新会话**不在** `pair.json` | `!(newID in pairs)` |
| B3 | 新会话 `parentID` 为空 | `session.parentID == null` |
| B4 | `evaluateWrite(新会话上下文)` ⇒ `gated === true` 且 `skipped === false` | **负对照**：把 `partitionRoleClass` 置 `"builder"` ⇒ `gated === false`（判别力自证） |
| B5 | 新 sid 分区 `current_role` == 旧会话角色（含 `governance` 维度） | 断言 + `resolveRole(newID)` |
| B6 | 旧角色读不到 / 为 `no-role` ⇒ **不交接**；为 `general` ⇒ 照常交接 | 三分支 |
| B7 | 新分区**不含** `auto_switch_window` / `auto_answer` / `role_class` | 键集断言 |
| B8 | 新会话 `location` 与旧会话**完整相等**（不止 `directory`）；不等 ⇒ 不交接 | 断言 |
| B9 | 新会话 `permissions` == 旧会话（含双 `undefined` 两态） | 断言 |
| B10 | 新会话被 `switchModel` 到**付费段**候选 | 断言不属于 free 段候选集 |
| B11 | 非主会话 `build`（后端 / 子代理）⇒ 不产生 handoff 文件、不产生新会话 | 负例 |
| B12 | `pair.json` 不可读 ⇒ 不交接（fail-closed） | 负例（模拟读失败） |

### 2.3 事务、租约与墓碑

| # | 判据 | 形式 |
|---|------|------|
| C1 | 交接后新会话**第一次写必须成功**（claim 直接改指，不靠 TTL 过期） | `checkLeaseForWrite(newID)` ⇒ ok |
| C2 | **投递未确认** ⇒ 锁内 claim 回指旧 sid ⇒ 旧会话 `checkLeaseForWrite` ⇒ `ok === true`；新会话被围栏且从未被 prompt | 负例（模拟投递后无 assistant 消息） |
| C3 | 交接后旧会话 `edit` / `write` 被拒，读类不被拒 | 墓碑命中判定 |
| C4 | 旧 sid 若出现在 `pair.json` ⇒ 判据**判红**（禁止用 pair.json 做墓碑） | 负例 |
| C5 | 旧会话执行 `switchRole` / `grantWindow` ⇒ **被拒** | 墓碑读点覆盖角色写入口 |
| C6 | 同一旧会话第二次交接请求被拒且不产生第二个新会话 | 幂等 |
| C7 | **跨进程**（第二个 server 实例）同样只产生一个新会话 | marker 是盘级（非模块级 `Map`） |
| C8 | 交接 marker 长持期间并发写调用 1 s 内返回且**不抛** | 不得持 `.role.lock`（`withLock` 同步 + 10 s + 与 `acquireLease` 同锁） |
| C9 | handoff 文件写失败 / `create` 失败 ⇒ 旧会话 `interrupt` **未被调用**、无残留新会话、日志有一行可追溯 | 负例 + 日志断言 |
| C10 | 谱系深度超上限 / 超频率上限 ⇒ 不交接、只落付费段、记告警 | `handoff_depth` 写在文件里，新会话读得回 |
| C11 | `handoff_depth` 跨会话可判（新会话首次降级时读回并 +1） | 跨会话用例 |
| C12 | **崩溃窗口**：模拟「写 `role.json` 分区」与「改指 `role-claims.json`」之间崩溃 ⇒ 新 sid `checkLeaseForWrite` ⇒ `ok === false`；**新 sid 的角色分区字段缺失**（继承角色**未被写入**）—— ⚠ **不得**写成 `resolveRole(newSid) !== "general"`（旧角色为 `general` 时**不可满足**），也**不得**只比较 `resolveRole` 的结果（旧角色 == 全局缺省角色时**恒不触发**）；旧会话 `ok === true` | 注入抛错 / 顺序反转 |
| C13 | **反序负例**：写序 ②→①（claims 先、分区后）必须判红 | 负例 |
| C14 | **确认超时**：T（`handoff.confirmTimeoutMs`，缺省 120 s）内无 assistant 消息 ⇒ 触发补偿（claim 回指旧 sid + `holders` 同步 + **释放 marker 的持有者**（marker 文件**保留**、`attempts` + 1））；第二次仍失败 ⇒ 拒绝第三次 | 负例 + 计数 |
| C15 | 补偿后**无死锁**：旧会话可再次发起交接（marker 的持有者已释放 ⇒ 幂等键空闲；marker 文件**仍在**、计数未清），且尝试次数上限 2 生效 | 负例 |
| C16 | 提交锁区内**不得**调用会自取 `.role.lock` 的非 `*Locked` 变体（`acquireLease` / `releaseLease` / `switchRole`） | 静态断言 |
| C17 | **租约归属断言**：提交前 `claims[workRoot|role].session_id === 旧 sid` 且 `state === "active"` ⇒ 持有者不符 ⇒ **不交接**（不得改指他人租约） | 负例（构造他人持有的角色键） |
| C18 | **commit 路径的墓碑**：墓碑会话执行 `git commit` ⇒ **被拒**且理由可解释 | 负例（走 `plugins/commit-gate.ts` 的实际拦截点） |
| C20 | **补偿后**：旧会话 `edit`/`write` 恢复可写 **且** 收尾态标记**被删除**（治理面恢复可写）；marker **文件仍存在**且 `attempts == 1`；第二次补偿后 `attempts == 2` 且第三次被拒 | 负例 + 计数 |
| C21 | **D8 崩溃窗口**（写序 ① 已成、② 未成）⇒ 收尾态标记**有释放点**：经 ② 或 ③（冻结超时，**不论是否有在途尝试**）被删除 ⇒ 治理面恢复可写 | 负例（注入崩溃 + 超时推进） |
| C19 | **生产代码**中 `decideWrite` / `evaluateWrite` 的调用点**恰为两处**（`plugins/role-gate.ts:126` 与 `plugins/commit-gate.ts:208`）且**都传了会话身份** ⇒ 断言「生产调用点里无会话身份的数为 0」 | 静态断言（限 `lib/` + `plugins/`；⚠ 仓内另有 8 处**测试**调用，不纳入该断言） |

### 2.4 收尾期治理面冻结

| # | 判据 | 形式 |
|---|------|------|
| D1 | free 收尾态：治理面路径写入**被拒**、非治理面路径**放行** | 正负一对 |
| D2 | handoff 文件的 `governance_tasks` 段**必须存在**（数组，可为空） | 键存在性 |
| D3 | 交接完成 / 离开 free 段 ⇒ 收尾态标记清除 | 标记文件消失 |
| D4 | 拒绝理由可解释（文案含「移交」指引） | 文案断言 |
| D5 | **宣称面负例**：free 收尾期用 `patch` 改治理面路径 ⇒ **成功** ⇒ 断言「成功且记入已知洞」，**不得**断言「被拒」 | 负例 |
| D6 | 收尾态标记损坏 / 不可读 ⇒ 治理面写入被拒（fail-closed） | 负例 |
| D7 | 清除顺序：**先写墓碑、后删标记** | 顺序断言（中间窗口两侧皆不生效） |
| D8 | 落地缝二选一**必须显式选定**：**(a)** `WriteCheckInput` 增 `freePhase` 标志、判定点插在 `denyAll`（`lib/role-policy.ts:580`）与治理面分支（`:583`）之间；**(b)** 插件后置用 `result.governance.hit`（`plugins/role-gate.ts:157`） | 判据断言「用了哪条缝」；**不得自建治理面路径判定**（`isMechanismPath` 是闭包、未导出） |
| D9 | **冻结的成立条件 = 会话级预检**：预检项 ① `handoff.enabled` ② `pair.json` 可读 ③ 角色可继承且非 `no-role` ④ 租约持有者是本会话且 active ⑤ 深度/频率/尝试次数未超限 ⑥ build 主会话；**预检任一不过 ⇒ 不冻结**（治理面写入**不被拒**） | 负例（逐项构造不过条件） |
| D10 | **标记生命周期四终态**（动作统一 = 删除标记文件）：① 交接成立 ⇒ 删除；② **交接确定不会发生**（补偿失败 / **D8 崩溃窗口** / 租约归属不符 / 三禁则不满足 / 尝试次数用尽 / 不触发 / **存在待接管的手动材料 ⇒ 自动路径让位**（D15））⇒ 删除（治理面恢复可写）；③ **冻结超时**（自标记写入起超 `handoff.freezeTimeoutMs`，**不论是否有在途尝试**）⇒ 删除；④ 离开 free 段 ⇒ 删除 | 正负各一组（**每条路径构造一次**，含崩溃窗口） |
| D11 | 冻结期内治理面写入被拒、**冻结期结束后（释放/超时）恢复可写** | 时序断言（释放前拒、释放后放行） |

### 2.5 落地登记与回归

| # | 判据 | 形式 |
|---|------|------|
| E1 | §1 的 10 条登记逐条 | 守卫测试 |
| E2 | `bun test tests/` 全绿 | **回归口径**（非本功能判据） |
| E3 | `scripts/check-upstream-anchors.sh` 全绿 | 回归口径 |

### 2.6 只能靠探针 / prompt 判据（进不了 CI，须如实登记成功率）

| # | 判据 | 形式 |
|---|------|------|
| F1 | `experimental.idle` 钩子在本机 v2.4.1 运行时**是否触发** | 探针；不可用 ⇒ 如实记录「只剩模型主动触发路径」 |
| F2 | free 模型产出 `summary` / `tasks` / `governance_tasks` 的**成功率**（N 次探针、K 次非空；失败形态登记） | 判据是「缺字段不崩 + 骨架可用」，**不是**「有内容」 |
| F3 | free 模型在多轮工具形态下能否发出**带参数**的 `handoff_dispatch` | 探针（仓内已有「无参数载荷」现场记录） |
| F4 | 新会话是否**先读 handoff 再动手** | 行为观察 |
| F5 | 停旧会话只在轮次结束后执行（**不**在工具执行中自中断） | 设计依赖；自中断安全性列为观察项，不作依赖 |
| F6 | **交接成立判据的可观测性**：插件侧能否观测到新会话的**第一条 assistant 消息**（`ctx.session.get`？消息事件？）—— ⚠ 跨 server 实例是否可靠（`ADR-front-multi-backend` D11.3 已有同类前车之鉴） | 探针；不可观测 ⇒ 必须改判据或改写宣称面，否则每次交接都在超时后补偿 |
| F7 | `session.prompt` 钩子抛错是否真能挡住**入站 prompt**（D10 停工第①条） | 探针 |

### 2.7 手动交接入口（D15）

| # | 判据 | 形式 |
|---|------|------|
| M1 | **保存零副作用**：`/handoff-save` 写 manual 材料（JSON + `.md`）且不切模型 / 不建会话 / 不动租约 / 不写墓碑 / 不动收尾态；预检不过（无租约 / 在途 marker / 墓碑 / `role.json` 损坏）⇒ 拒且零写 | 单测 + 零副作用断言 |
| M2 | **接管成立**：分区继承角色（+ `handoff_from` / `handoff_depth`）+ 租约改指 + 墓碑 + 回填 `to_session` + 删收尾态；重复接管 ⇒ `already-resumed`；终态未写完可重跑补齐；无关旧会话不被误墓碑 | 单测（含恢复分支负例） |
| M3 | **接管预检零写**：材料缺失 / 非 manual / 已交接他人 / `work_root` 不符 / 目标带 `role_class` 或其它角色 / 租约归属不符 / 墓碑存在 ⇒ 拒且零写 | 负例表 |
| M4 | **手动优先**：pending manual ⇒ 自动路径让位（`stage=manual-pending`，不冻结 / 不注入 / 释放已有收尾态）；自动侧与 `saveManualHandoff` 共用 `.role.lock`（复检 + 取 marker + 写骨架同锁）；`backfillToSession` 与 `commitHandoffOwnership` 锁内复检（`create` 期间 TTL 过期覆盖 / `--discard` 竞态 ⇒ 拒提交或让位补偿） | 单测 + 竞态用例 |
| M5 | **权限与路径白名单**：`handoff_save` / `handoff_resume` = `ask`；材料路径仅 `<stateRoot>/.rddf/state/handoff/` 内 `.json`/`.md`（拒 symlink）；`semantic_only` / `.md` 零写；`pair.json` / `role.json` / claims 损坏 fail-closed | 单测 + 配置守卫 |
| M6 | **登记面**：ADR D15 / D12② + 本文 §4.3 / §4.5 + usage doc / host-write-inventory / CHANGELOG + 回滚清单重锚 + registry 退 `proving` → drill → 回填 | 守卫测试 + 演练 |

## 3. 载荷 → 类的判定表（D2 的动机钉子）

分类器须修正为：`quota exceeded` 从 `RATE_LIMIT_PATTERN` 移入 `SUBSCRIPTION_PATTERN`；`insufficient[ _-]?quota` / `insufficient[ _-]?credits` 一并收进额度类。

| 载荷 | 现状分类 | 修正后 | 档位 |
|------|----------|--------|------|
| `429 + "insufficient_quota"` | `rate-limited`（两条都不命中） | `model-unavailable` | free 段 |
| `429 + "quota exceeded"` | `rate-limited`（被 `RATE_LIMIT_PATTERN` 截走） | `model-unavailable` | free 段 |
| `429 + "insufficient credits"` | `model-unavailable` | 不变 | free 段 |
| `429 + "rate limit exceeded"` | `rate-limited` | 不变 | **付费段**（跳过 free） |
| `403 + "subscription quota insufficient"` | `model-unavailable` | 不变 | free 段 |
| `5xx` / 网络类 | `transient` | 不变 | 付费段（已在 free 段内则不回落） |

三条额度写法必须给出**同一**档位（表驱动单测）。

## 4. 落点与字段定义

### 4.1 handoff 材料（`<stateRoot>/.rddf/state/handoff/<旧 sid>.json`）

```jsonc
{
  "schema": "handoff-v1",
  "origin": "auto",                   // "auto" = free 收尾自动交接（缺省）；"manual" = /handoff-save 手动保存
  "from_session": "ses_...",
  "to_session": "ses_...",          // create 之后回填（手动接管时由 resume 回填）
  "work_root": "/abs/worktree",       // 仅手动材料记（接管须同一 workRoot，否则租约键对不上）
  "agent": "build",
  "role": "builder",                  // 旧会话生效角色（含 governance 维度）
  "handoff_model": "provider/id",     // 付费段下一候选
  "handoff_depth": 1,                 // old + 1；新会话首次降级时读回
  "generated_at": "2026-12-14T00:00:00.000Z",
  "git": { "base": "<sha>", "status": [ /* ctx.vcs 的 FileStatus[]（截断） */ ] },
  "context": { "recent_requests": [], "tool_calls": [] },  // 截断 + redactAndTruncate
  "summary": "",                      // 模型给的语义段（可空）
  "tasks": [],                        // 剩余任务（可空数组）
  "governance_tasks": []              // 治理面移交项（键必须存在）
}
```

**两次写**：先写骨架（`create` 前，**含 `handoff_depth`** = 前任深度 + 1）⇒ `create` 后**只回填 `to_session`**。

### 4.2 墓碑（`<stateRoot>/.rddf/state/handoff-tombstone/<旧 sid>.json`）

```jsonc
{ "schema": "handoff-tombstone-v1", "sid": "ses_...", "handed_to": "ses_...", "at": "..." }
```

- 独立于材料文件（材料可按 TTL 清理，墓碑必须在旧会话仍可能写时存活）。
- **落地缝（必须钉）**：墓碑判定需要**会话身份**，而 `WriteCheckInput`（`lib/role-policy.ts:483-500`）**今天没有会话字段** ⇒ 必须扩 `WriteCheckInput` 增会话身份，并把墓碑判定放进 `decideWrite` / `evaluateWrite` **最前**（先于 `denyAll` 与治理面判定）⇒ **两个消费者同时覆盖**：写门 `plugins/role-gate.ts:126` + **commit 路径 `plugins/commit-gate.ts:208`**（`git commit` 的实际拦截点）⇒ commit-gate 调用点必须同批补传会话身份。
- **第二个读点（不经 `decideWrite`）**：`switchRole` / `grantWindow` / `clearWindow`（`lib/role-lease.ts:119,182,208`）**必须直接读墓碑**（命中 ⇒ 拒绝切角色 / 授权窗口）。
- **禁止**落在 `pair.json`（`isRegisteredBackend` 只看 key 不看 state ⇒ 写进去 = 门控整体跳过 = 放行）。

### 4.3 free 收尾态标记（`<stateRoot>/.rddf/state/free-phase/<旧 sid>.json`）

```jsonc
{ "schema": "free-phase-v1", "sid": "ses_...", "since": "...", "model": "provider/id" }
```

- 切到 free 档时写。
- **生命周期 = 交接尝试的结局**（必须规定，否则「冻结 ⇔ 将发生交接」只是入口期预测）。**四种终态的动作统一为「删除标记文件」**（写门读逻辑保持「文件存在即冻结」，**不引入「已释放」态** ⇒ 释放动作无二义）：① 交接成立（墓碑写入）⇒ 删除；② **交接确定不会发生**（补偿失败 / **D8 崩溃窗口**（写序 ① 已成、② 未成）/ 租约归属断言不通过 / D7 三禁则不满足 / 尝试次数用尽 / 模型与 idle 兜底都不触发 / **存在待接管的手动材料 ⇒ 自动路径让位**（D15；含锁内复检命中））⇒ 删除（治理面恢复可写 ⇒ 治理任务留在本会话做 ⇒ 无孤儿）；③ **冻结超时**（自标记写入起超过 `handoff.freezeTimeoutMs`，**无论是否有在途交接尝试**）⇒ 删除（否则会话长期停在 free 档 ⇒ 治理面永久冻结且无人接手）；④ **会话离开 free 段**（`/model` 切回 / 链推进到付费段）⇒ 删除。⚠ **② 的枚举是穷举** —— 新增任何「交接不会发生」的路径必须同批补进本条与 ADR D12②。
- 写门读它：命中 ⇒ **治理面路径**的写类调用被拒（非治理面路径照常放行）。
- 治理面路径判定复用既有实现（`decideWrite` 的治理面判定 + 治理根清单），**不另立第二套**。

### 4.4 交接 marker（盘级幂等锁）

- 落点：`<stateRoot>/.rddf/state/handoff-marker/<旧 sid>.json`（**须同批进 `.gitignore`**，见 §1 #6 —— 本仓 `.gitignore` 是**逐项列** `.rddf/state/*`）。
- 内容：`{ holder, since, ttl, attempts, window }` —— 持有者 sid + 起始时刻 + TTL（语义同 `role-claims.json`）+ **`attempts`（交接尝试次数）+ `window`（频率窗口）**。
- **补偿时 marker 文件不删除**：只**重置 `holder` / `since` / `ttl`**；`attempts` **不归零、+ 1**，`window` 保留 ⇒ 否则**删除** marker 文件会把计数清零 ⇒ 尝试次数上限退化为无限重试。
- 交接**不得持有 `.role.lock` 跨 `await`**（`withLock` 是同步 10 s 硬超时、非重入，且与 `acquireLease` 同锁 ⇒ 交接期间全仓写调用被拒、连留痕都写不进）。
- 提交锁区内**不得调用会自取 `.role.lock` 的导出函数**（`switchRole` / `acquireLease` / `releaseLease` —— `withLock` 非重入 ⇒ 嵌套取锁自锁）⇒ 锁内只用 `*Locked` 变体或直接读写文件。
- 补偿时**释放持有者**（= 释放幂等键）**但保留 marker 文件**：`holder` / `since` / `ttl` 重置，`attempts` + 1（**上限 2**）、`window` 保留。⚠ **禁止删除 marker 文件** —— 删除会把 `attempts` 归零 ⇒ 尝试次数上限退化为无限重试。

### 4.5 手动交接材料与 `.md` 简报（D15）

- 落点与 §4.1 同一（`<stateRoot>/.rddf/state/handoff/<旧 sid>.json`）；`origin: "manual"` + `work_root`。人读简报 `<旧 sid>.md` 为附带件，**不参与任何判定**（真源恒为 JSON）。
- 接管只认 `origin === "manual"` ∧ `to_session == null`（`isManualPendingMaterial`）；存量无 `origin` 材料按 `auto`、不被手动接管。
- 手动材料**不写** marker、不落收尾态；「一个旧会话只交接一次」由墓碑保证（手动路径不受 `handoff_depth ≤ 2` 约束，深度照实记录）。
