# ADR：模型降级分「免费收尾档」与「会话交接档」——当前模型硬不可用时先切免费模型收尾，再用 handoff 上下文派发新会话接手

## 元数据

| 字段 | 值 |
|---|---|
| Status | **Accepted**（2026-12-20；用户会话内口令「执行第 2 步」= 签批语义 —— 该步已明示为「ADR 仍 `Proposed`，签批 `Accepted`」。2026-12-14 审稿链：metis + oracle 2 轮 + critic 4 轮的全部 BLOCKER 已闭合并经复审验闭合；2026-12-20 D15 手动交接入口补录批：oracle 2 轮（第 2 轮 `治理面判定: BLOCK`：6 条 MUST 中 ③ 残余竞态，修复后经 critic 第 2 轮复核）+ critic 2 轮（终 `APPROVE_WITH_CONDITIONS` / 0 BLOCKER / `mergeable: yes`）；逐条处置见「审稿报告」行） |
| Date | 2026-12-14 |
| Author | architect（主会话） |
| Parent | `ADR-role-aware-permissions`（分角色写集门控 + D5 八项免宣称）、`ADR-role-session-identity`（身份解析与 session 分区）、`ADR-front-multi-backend`（同一 worktree 单写入者）、`ADR-host-control-state-evidence-isolation`（控制面写入与证据窗隔离）。⚠ **术语消歧**：本篇的「handoff」= **降级会话交接**（同一工作树的会话接力）；与 `ADR-backend-handoff-role-class` 的「handoff」= **能力类交接**（派发后端交回主会话）**同名不同构** |
| 关联 change | **两刀**：`model-fallback-free-tier`（**已归档** 2026-12-15 ⇒ `openspec/changes/archive/2026-12-15-model-fallback-free-tier/`）+ `model-fallback-handoff-tier`（**已归档** 2026-12-15 ⇒ `openspec/changes/archive/2026-12-15-model-fallback-handoff-tier/`）；**手动交接入口**（D15）：`model-fallback-manual-handoff`（**已归档** 2026-12-20 ⇒ `openspec/changes/archive/2026-12-20-model-fallback-manual-handoff/`） |
| AC 映射 | **V1**（链与档位）↔ `model-fallback-free-tier` 的 **AC2–AC10 + AC16**（规格 §2.1 A1–A14）；**V2–V6**（交接对象 / 事务与租约 / 收尾期冻结 / 失败路径 / 交接上限）↔ `model-fallback-handoff-tier` 的 **AC1–AC16**（规格 §2.2–§2.4）；**V7**（落地登记）↔ 两刀的登记项（free-tier 的 AC1 / AC15 + handoff-tier 的 AC18）；**V8**（回归）↔ 两刀共用；**V9–V12**（探针）↔ `model-fallback-handoff-tier` 的**探针门**章节；**V13–V17** ↔ `model-fallback-manual-handoff`；**V18**（全局 free 队列 2026-12-22 修订）↔ 用户确认的四项设计选择（本修订批，无独立 openspec change）。逐条口径以各 change 的 proposal 为准 |
| 工作规格 | `.rddf/reviews/model-fallback-handoff-spec.md`（落地登记清单 + 判据全表 + 载荷表 + 落点字段） |
| 审稿报告 | `.rddf/reviews/model-fallback-handoff-arch-review.md`（审查链、各轮 finding 与闭合证据、遗留清扫）；2026-12-16 治理/收口批：`.rddf/reviews/model-fallback-handoff-tier-governance-review.md`；2026-12-20 D15 手动交接入口批：`.rddf/reviews/model-fallback-manual-handoff-review.md`；2026-12-22 全局 free 队列修订批：`.rddf/reviews/model-fallback-handoff-tier-2026-12-22-review.md` |
| 修订 | **2026-12-20**：补录 **D15 手动交接入口**（`/handoff-save` → `/handoff-resume`）+ D12 ② 新增终态（手动 pending ⇒ 自动路径让位并释放收尾态）+ V13–V17；关联 change `openspec/changes/archive/2026-12-20-model-fallback-manual-handoff/`（2026-12-20 归档）。**无决策反转**（选项表 J 的落地）。**2026-12-20 签批**：用户口令「执行第 2 步」⇒ Status `Proposed → Accepted`（本行与 Status 行为签批记录，无决策内容变更）。**2026-12-22**：D1/D13 修订 —— `free` 从按 agent 对象改为**全局数组 + 全局持久化队列**（跨会话共享，硬不可用轮转至队尾；旧对象形态兼容合并去重 + 告警）；选项表 Q、V18。**签批依据**：用户 2026-12-22 会话内确认四项设计选择（全局 free 数组 / 持久化全局队列 / 仅硬不可用轮转 / 旧形态兼容）；本批**取代** D1「按 agent 对象」形态（**形状取代**，不反转「两段模型 + 按错误类选段」决策） |

## 背景与问题

`model-fallback` 是本仓唯一的模型降级机制：`plugins/model-fallback.ts` 挂在 `session.hook("retry")` 上，把「模型/服务不可用」类失败换到链上下一个候选（`lib/model-fallback-core.ts:310` `planRetry` → `plugins/model-fallback.ts:182` `switchModel`）。链是**一条线性候选序列**：链头 = 失败时正在用的模型，其余来自 `model-fallback.json` 的 `chains`（`lib/model-fallback-core.ts:102` `buildChain`）。

问题在于这条链**只有一种降级语义**：换了模型，任务在**同一个会话、同一份上下文**里继续。若当前模型因**付费额度耗尽**硬不可用，换到链上下一个付费候选只是把同一堵额度墙往后推；上下文还在增长，长任务会在降级后继续消耗付费额度，且没有「换个干净上下文重新开始」的机制。

用户诉求（2026-12-14）：

> 当前模型不可用时，在切换到备用模型**之前**，先切到 `model-fallback.json` 里配置的**独立 free 模型列表**，用它做两件事：① 对**当前在飞任务**做收尾；② 对**后续任务与可移交任务**生成 **handoff 上下文文件**，再**派发一个新会话**读该文件继续推进。**新会话接手后，原上下文停止工作。**

用户已拍板的五条：① 新会话用**付费链的下一个候选**；② handoff 内容 = **插件骨架 + 模型语义**；③ 触发 = **模型收尾后主动交接 + 空闲兜底**；④ **free 档对所有 agent 生效，交接只给主会话 build**；⑤ **新会话完全继承旧会话的治理面写权**，但 **free 收尾期不得做治理面动作**——治理任务必须作为**移交项**交给新会话执行。

关键事实（决定方案形状）：

1. **「模型不可用」有两类来源**：付费额度耗尽（换模型才有用）与瞬时抖动（原地退避即可，`lib/model-fallback-core.ts:333`）。只有前者值得触发有副作用的会话迁移。
2. **`switchPlan` 对所有可降级类走同一条链**（`lib/model-fallback-core.ts:349-385` → `nextAvailableIndex` `:271`，且**会绕回链首** `:278-280`）⇒ 「链顺序即语义」保不住「瞬时错误不进 free 段」⇒ 档位必须由**错误类**显式选择。
3. **额度耗尽的文案落三个不同的类**：`insufficient (quota|balance|credit)`（空格形态）命中 `SUBSCRIPTION_PATTERN`（`:199`）⇒ `model-unavailable`；`quota exceeded` 被 `RATE_LIMIT_PATTERN`（`:217`）截走 ⇒ `rate-limited`；`insufficient_quota`（下划线）**两条都不命中** ⇒ `rate-limited`。⇒ 本 ADR 的唯一起因（额度耗尽）在最常见的三种写法里只有一种能触发。
4. **免费档是链里最弱的一档**：本仓已记录免费档模型被上游下架（catalog 有 ≠ 可用）、工具调用丢键（`docs/model-fallback-usage.md` §2、§6.6）⇒ 让它独力产出可用的交接材料不可靠。
5. **catalog 存活守卫今天只扫 `chains`**：`scripts/model-catalog-check.ts:153` `collectChainRefs` 只读 `chains` ⇒ free 段**默认不被核验** ⇒ 死 id 在解析期硬失败（`ModelUnavailableError` 早于 retry 钩子，插件接不住，`:209-213`）⇒ 整条 agent 链路哑火。
6. **新建 session 不继承治理身份**：`lib/role-identity.ts:108` `resolveRole` 四步链里，新 session id 无分区、顶层镜像 sid 不匹配 ⇒ 落 `default` ⇒ `general` ⇒ 写集 `**`（放权）。
7. **门控有三条「静默跳过」判据**：`lib/role-policy.ts:624-630` `shouldGateSession` —— `parentID` 非空 / `pair.json` 有登记 / 分区带 `role_class` / `agent ≠ "build"` ⇒ 任一命中则**整个写集门控被跳过、一律放行**。
8. **主会话经角色切换后有分区**：`lib/role-lease.ts:80` `applyRoleSwitch` 写 `sessions[sid].current_role` ⇒ 旧会话角色可从其分区读到。
9. **角色租约会挡住新会话**：claim 键 = `workRoot|role`（`lib/role-lease.ts:313`），接管要求旧持有者**判活为假**（TTL 默认 30 分钟，`:277`）；而**释放**只改 `state`、保留 `claim_gen`（`:556-578`），且新占（case ④ `:523-539`）**不校验原持有者** ⇒ 「先释放让新会话重占」会被旧会话抢回（`gen+1`）⇒ 新会话占不上。
10. **投递 ≠ 已执行**：`ctx.session.prompt` 是**队列投递**（`delivery:"queue"`）⇒ 同步返回成功不代表新会话真的开工了。
11. **`.role.lock` 不能当交接锁**：`withLock` 是**同步** `fn: () => void`、10 s 硬超时、非重入（`lib/delegate-core.ts:1720-1749`），且 `acquireLease` 自取同一把锁（`lib/role-lease.ts:543`）、`role-gate` 每次写调用都过它 ⇒ 交接若持锁跨 `await`，**全仓写类调用会被拒**，连留痕（`appendLedger` 同锁）都写不进。
12. **`pair.json` 不能当墓碑**：`isRegisteredBackend` 只看 `sessionID in doc.pairs`、**不看 state**（`plugins/role-gate.ts:34-42`）⇒ 写进去 = 门控整体跳过 = **放行**。
13. **写门本身有八项免宣称**（`ADR-role-aware-permissions` D5）：① `shell` 写盘 ② shell 层 pattern 盲区 ③ `role.json` / `role-claims.json` 可被改写 ④ saved approval ⑤ 非 build agent 主会话不参与 ⑥ 执行点缺席 ⑦ Code Mode 的 `Bun.file` / `Bun.write` ⑧ `patch` 工具不在门控内 ⇒ 本 ADR 的单写入者手段**继承**这八项边界，不得只承认其中一项。
14. **治理面写权**：`architect` / `builder` / `general` 三角色带 `governance: true`（`lib/role-policy.ts:154,177,196`）⇒ 用户已裁决：新会话**完全继承**；但**过渡期的免费模型不得做治理面动作**，治理任务一律进移交清单。
15. **插件沙箱已实测可用的依赖只有 `fs` / `os` / `path`**（`plugins/model-fallback.ts:30-32`）⇒ git 事实取自 `ctx.vcs`（`packages/plugin/src/promise/vcs.ts:32` 有 `status` / `diff`），**不**假定 `child_process` 可用。
16. **`.gitignore` 逐项列 `.rddf/state/*`**（漏登记已致 e2e 巡检停摆一次）⇒ 新增状态目录必须同批登记，判据用 `git check-ignore` 而非文本包含。

## 决策

**降级链分为两段：`free` 段（免费模型，职责是「收尾 + 交接」）与既有付费段（职责是「继续干活」）。硬不可用时先落 free 段让当前在飞轮次收尾；收尾完成后生成 handoff 上下文文件并派发新会话接手；旧会话停工。**

### D1 `free` 是独立顶层段，**全局唯一队列**；段归属是**内部标记**

```json
{
  "chains": { "build": [ /* 既有付费候选 */ ] },
  "free":   [ { "providerID": "opencode", "id": "deepseek-v4.1-flash-free" } ],
  "policy": { /* 不变 */ },
  "notify": "log"
}
```

有效链 = `[当前模型] + free 队列（所有 agent 共享）+ chains[agent]`，由 `buildChain` 组装。**段归属由组链时的来源决定，不新增配置字段**（配置里写 `tier` 会让「free 与 paid 混排时谁先」变成隐式规则）。

**全局队列轮转与持久化（2026-12-22 修订）**：`free` 由按 agent 的对象改为**全局数组**（旧 `{ "<agent>": [...] }` 形态兼容：按首次出现顺序合并去重并记录告警）；所有 agent 共享**同一个**队列。某个 free 模型**硬不可用**（`model-unavailable`：额度耗尽 / 401·403·404 / 模型不存在）时，该模型移到队尾，下一个成为头部并在重建后的链上被选中（前提：未被冷却、且未被付费段去重）；队列顺序持久化到 `~/.local/share/opencode/model-fallback-free-queue.json`（`MODEL_FALLBACK_QUEUE` 可覆盖，测试隔离用），所有会话共享并跨 server 重启保留。`model-fallback.json` 的 `free` 顺序作为初始种子（新增成员按种子顺序追加队尾；从配置移除的成员丢弃并回写规范化队列文件，否则重加成员会复活历史位置）。**429 限流与 5xx 瞬时错误不调整队列**（维持原地退避 / 原链顺序推进）。队列重排触发的链重建**保留「当前模型已在 free 段」的段归属**（否则当前 free 模型的瞬时错误会被误导向付费段）；首次建链 / 用户 `/model` 切过仍按链首 `paid` 处理。写盘失败 ⇒ 本进程内存保持轮转后的顺序，直至下一次**轮转**写盘成功（无独立的重试写盘路径；该降级期间跨进程共享不可用；重启回磁盘旧顺序）。规范化回写失败只记日志，同样在下一次轮转写盘收敛；人工恢复口径 = 删除队列文件或手改 JSON 回到配置种子顺序。

**去重以付费段归属为准**：同一模型同时出现在两段时，**丢弃 free 段的副本**（否则 `buildChain` 保留首个 ⇒ 该模型在付费段扫描里不可达 ⇒ 付费段静默缩水）。`free` 段缺失 / 为空 ⇒ 有效链与今天**逐字一致**。

### D2 档位由错误类显式选择（不靠链顺序），并按**位置**区分

**选段**（下一次切到哪里去）：

- **硬不可用**（`model-unavailable`）⇒ 先试 **free 段**；free 段全不可用 ⇒ 落**付费段**。
- **瞬时**（5xx / 网络）与**普通限流**（429）⇒ **跳过 free 段**，原地退避 / 等待，仍失败直接落**付费段**。

**按位置**（已经在 free 段里）：瞬时 / 限流错误**优先在 free 段内换候选 / 延长退避**，**不回落付费段**（免费档本是最不稳的一档，一旦回落就退回「同一上下文继续烧付费」）。

**载荷 → 类的判定表必须钉住**（D2 的动机是「额度耗尽」，但三种常见写法落三个类，事实 3）：分类器须修正为 —— `quota exceeded` 从 `RATE_LIMIT_PATTERN` 移入 `SUBSCRIPTION_PATTERN`；`insufficient[ _-]?quota` / `insufficient[ _-]?credits` 一并收进额度类。三种写法（`insufficient_quota` / `quota exceeded` / `insufficient credits`）必须给出**同一**档位；`rate limit exceeded` 仍落 `rate-limited`。

实现面：`nextAvailableIndex` 增「候选段是否可选」入参 + **两态返回**（`segment-exhausted` / `chain-exhausted`，否则 free 段全在冷却中会被误判成「全链耗尽」而放弃）。⇒ **本决策改动了 core 的候选选择面**（原草案「不改动 `planRetry` 既有决策面」作废，回滚清单必须含 core 改动）。

### D3 free 段单独计数，不吃付费链预算

free 段的尝试**独立计数**（不占 `state.switches >= chain.length * 2` 的换链预算，`:363`）。冷却键仍是**模型级**（`:159`）⇒ 同一模型在 free 段失败会让它在付费段也被跳过（已知副作用，如实登记）。

### D4 handoff 上下文文件：JSON，插件骨架 + 模型语义

格式用 **JSON**（仓内既有惯例：`model-fallback.json` / `role.json` / `pair.json` 皆 JSON ⇒ 不引入第三种解析面）。落点：`<stateRoot>/.rddf/state/handoff/<旧 session id>.json`（**stateRoot**，与 `role.json` / `pair.json` 同根 ⇒ 新旧会话按同一 `canonicalRoot` 口径解析到同一处）。

结构：`schema` / `from_session` / `to_session` / `agent` / `role` / `handoff_model` / `handoff_depth` / `generated_at` / `git`（基线 + 状态，取自 `ctx.vcs`）/ `context`（最近用户请求、工具调用轨迹，**截断 + 脱敏**）/ `summary`（模型给的语义段）/ `tasks`（剩余任务）/ `governance_tasks`（**治理面移交项**，见 D13）。

内容分工：**插件写机械骨架**（恒可得，不依赖模型能力）；**free 模型只补 `summary` / `tasks` / `governance_tasks`**。模型没给出 ⇒ 文件仍是一份可用的交接材料（缺字段不崩）。⚠ **只有 `to_session` 在 `create` 之后才有** ⇒ 文件分两次写：先写骨架（`create` 前，含 `handoff_depth = 前任深度 + 1`），再回填 `to_session`（`create` 后）。

### D5 触发：模型主动为主 + 空闲兜底；专用 marker 锁

切到 free 段后，插件向该会话注入一次指令，要求模型在收尾完成后调用插件提供的 `handoff_dispatch` 工具（工具参数即模型的语义摘要）。**兜底**：模型未调用时，`experimental.idle` 钩子在会话即将空闲时由插件兜底生成骨架并派发。

幂等与上限：① **专用 marker 文件**（`<stateRoot>/.rddf/state/handoff-marker/<旧 sid>.json`：持有者 sid + 起始时刻 + TTL + **`attempts`（交接尝试次数）+ 频率窗口**，语义同 `role-claims.json`）—— **不得使用 `.role.lock`**（事实 11：持锁跨 `await` 会让全仓写调用被拒）；交接**不得持有 `.role.lock` 跨 `await`**；且**提交锁区内不得调用会自取 `.role.lock` 的导出函数**（`switchRole` / `acquireLease` / `releaseLease` —— `withLock` 非重入 ⇒ 嵌套取锁自锁）⇒ 锁内只用 `*Locked` 变体或直接读写文件。
② **同一旧会话只允许产生一个新会话**；但**交接尝试次数上限 2** —— 补偿失败后允许**再试一次**（第三次起拒绝）。⚠ **补偿时 marker 文件不删除，只重置持有者与 TTL 字段** ⇒ `attempts` **不归零、+ 1**；频率窗口保留（否则**删除** marker 文件会把计数清零 ⇒ 上限退化为无限重试）。
③ **交接谱系深度上限**（`handoff_depth ≤ 2`）+ 每 `workRoot` 单位时间上限 ⇒ 防「交接自我繁殖」；超限 ⇒ 只落付费段、不交接、记告警。谱系深度写在 handoff 文件里（`handoff_depth = old + 1`），**新会话首次降级时读回** ⇒ 跨会话可判。

### D6 新会话的构造

| 维度 | 取值 | 依据 |
|---|---|---|
| 位置 | **完整 location ref** 与旧会话相同 | 只传 `directory` 在远程/沙箱 workspace 场景可能把新会话建到本机默认 workspace ⇒ **location 不一致 ⇒ 不交接** |
| agent | `build` | 与旧会话同；且 `agent ≠ "build"` 会让写集门控整体跳过（事实 7） |
| 模型 | **付费段下一候选**（用户已定） | 交接的意义是回到健康付费模型 + 干净上下文；**必须属于付费段**，不得取 free 段候选 |
| 权限 | `new.permissions === old.permissions`（含**双 undefined**） | 「尽量继承」不可判 ⇒ 只有相等 / 双 undefined 两态可判 |
| 治理身份 | 读旧 sid 分区的 `current_role`（事实 8），**完整继承**（含 `governance` 维度，用户裁决 ⑤） | 否则新会话落 `general` ⇒ 写集 `**` ⇒ 相对受限旧会话就是放权 |
| 分区内容 | **只写 `current_role` + 必要字段**；**不复制** `auto_switch_window` / `auto_answer` / `role_class` | 整份复制会把自动切角色窗口（`used` / `max_rounds`）一并继承 ⇒ 新会话可无人值守自切角色 |

### D7 新会话的**三条门控禁则**（硬要求）

新会话必须同时满足：① **不设** `parentID`；② **不进** `pair.json`；③ 分区**不带** `role_class`。任一命中 ⇒ `shouldGateSession` 返回 false ⇒ 整个写集门控被跳过 ⇒ 角色继承形同虚设（事实 7）。⇒ 三条各有独立判据，且**必须断言门控真的生效**（`evaluateWrite(...).gated === true`），不能只断言角色值正确。

**必须新增分区写入函数**：现有 `writeRoleSession`（`lib/delegate-core.ts:1797-1821`）恒写 `current_role:"builder"` + 写 `role_class` + 只收 `agent === "build"` ⇒ **与 D7 禁则 ③ 直接冲突，不得复用**；新函数只写 `current_role`（+ 交接元数据），不写顶层镜像。**且必须满足身份 ADR 的写入口约束**：**读-改-写**（保留其它会话分区，**不得整对象覆盖** —— `writeRoleSession` 的既有写法是整对象覆盖，不可照抄）+ **`tmp + rename` 原子写** + **在 `.role.lock` 内**。⚠ 把该写入口登记进 `ADR-role-session-identity` D2 的写入口表 = 改动**已签批 ADR** ⇒ **超出本 change 范围 ⇒ 记 backlog**，不在本 ADR 内动该表。

角色解析带 `warning`（角色文件损坏 / 非法角色值 ⇒ 保守 `no-role`；`no-session-id` 在插件内不可达）⇒ **不交接**；旧角色为 `no-role` ⇒ 不交接（本就无写面，且 `no-role` 是租约豁免角色，交接语义不成立）。旧角色为 `general` ⇒ **照常交接**（用户裁决 ⑤：完全继承）—— ⚠ 但**仍受租约归属断言约束**（D12 预检 ④ / D10 提交前断言），非无条件可交接。

**书面裁定（2026-12-16，口径澄清）**：交接资格按 `resolveRole` **解析出的角色**（`role`）分支，**不按来源**（`source`）分支 —— `source: "default"` 兜底出的 `general` 与显式登记的 `general` 同权，视为可继承的 `general`（仍须持本会话 `active` 的 `general` 租约，无租约 / 纯读会话不交接）；只有 `resolved.warning` 非空才是「读不到」⇒ 不交接。与 `plugins/role-gate.ts` 按 `resolveRole` 的 `role` 判权保持同一角色口径；差异仅在 `warning=no-session-id`（写门仍用解析出的 `general`，交接侧拒绝，fail-closed；该分支在插件内不可达）。本裁定不改变 D7 其余门控禁则与租约约束。

### D8 交接是两阶段 + 补偿（不是「单一临界区事务」）

`withLock` 是同步且非重入（事实 11）⇒ **不能**把 `await create` 放进临界区。改为：

1. **准备**：`create` 新会话（**不带 prompt、不带租约、不带角色分区**）⇒ 拿到新 sid。
2. **提交**（**单个锁区内、纯同步**），**写序固定**：
   - ① 写 `role.json` 的新 sid 分区（**只写 `current_role`**，D6/D7）；
   - ② 把 `claims[workRoot|role]` **改指新 sid**：`session_id = 新 sid`、`claim_gen + 1`、`state:"active"`、**`heartbeat_at = now`（必须重置** —— 否则新租约在 TTL 边缘被判死 ⇒ 旧会话走 case ④ 接管，与「新会话第一次写必成功」矛盾）、`holders[新 sid]`。

   ⇒ 旧会话立即被围栏（`claim_gen` 不匹配即拒，`lib/role-lease.ts:713-720`）。**提交前必须断言** `claims[workRoot|role].session_id === 旧 sid` 且 `state === "active"` ⇒ **持有者不符 ⇒ 不交接**（否则改指会静默抢走他人租约并把对方围栏）。

   ⚠ **`.role.lock` 只序列化并发，不提供 `role.json` 与 `role-claims.json` 的跨文件原子性** ⇒ 顺序的意义是让崩溃窗口 **fail-closed**：**只写成 ①** ⇒ 新 sid 有角色、无租约（写不了：case ④ 判活旧持有者存活 ⇒ 拒）⇒ 旧会话仍持租约照常收尾；**绝不允许只写成 ②**（⇒ 持租约 + 无分区 ⇒ `resolveRole` 落到**全局缺省**（可能是 `general` / `architect` / `builder`）⇒ **旧会话的继承角色未被写入** ⇒ 实际生效角色**可能宽于**旧会话（`general` 时为 `**` + governance）⇒ 旧会话已被围栏 ⇒ 放权会话独占写面）。⚠ 判据**不得**写成「`resolveRole(newSid) !== "general"`」—— 旧角色为 `general` 时该条件**不可满足**；正确判据对象是「**新 sid 的角色分区字段缺失**（继承角色**未被写入**）」⇒ 断言新 sid 的分区**没有** `current_role`（而不是比较 `resolveRole` 的结果 —— 后者在「旧角色 == 全局缺省角色」时恒不触发）。⇒ 判据见规格 §2.3 C12–C13。
3. `switchModel` → 4. `prompt`（队列投递）。
5. **确认**：新会话出现第一条 assistant 消息（或 `outcome` 成功）⇒ 交接成立。**确认窗口有上界 T**（配置项 `handoff.confirmTimeoutMs`，缺省 120 s）⇒ 超时未确认 ⇒ 走补偿。
6. **终态**：写墓碑 + 停旧会话（**先写墓碑、后删收尾态标记** —— 中间窗口两侧皆不生效属 fail-closed 方向）。

**补偿**：(2) 之后任一步失败或确认超时 ⇒ 锁内把 claim **回指旧 sid** 且 `claim_gen` 再 + 1，**并同步 `holders[旧 sid].claim_gen = 新 gen`**（否则围栏优先分支 `lib/role-lease.ts:713-720` 仍拒 ⇒ 「旧会话恢复可写」为假）⇒ **写面不会对两侧都关**（旧会话恢复可写、新会话被围栏且从未被 prompt ⇒ 永不启动）；**并同批重置 D5 marker 的持有者字段、`attempts` + 1**（marker 文件不删除、计数不归零）**+ 释放收尾态标记**（D12 的生命周期②）⇒ 否则旧会话会卡在「既不能重试交接、也不能做治理面收口」的死锁态（D5② 已给尝试次数上限 2）。

⚠ 不得用「释放旧租约 → 让新会话**自行**重占」（事实 9：case ④ 不校验原持有者 ⇒ 旧会话会抢回 `gen+1`）。允许的等价形态：**锁内** `releaseLeaseLocked` + `acquireLeaseLocked`（后者会重置 `heartbeat_at`，`lib/role-lease.ts:523-539`）—— 但仍须遵守上述写序与「不得让新会话自行重占」。

**残留处置**：`create` 成功但提交前崩溃 ⇒ 新 sid 无分区、无租约、从未 prompt ⇒ **保留但不启动 + 记一行日志**（取证优先；孤儿会话由 `session.list` 可见，登记为已知残留）。`create` 成功但新会话不满足 D7 三禁则（宿主若给新会话带上 `parentID` 等）⇒ 同样**保留但不 prompt + 记一行日志**，不删除（保留取证）。

### D9 投递确认：未确认 ⇒ 补偿，不制造「两侧皆死」

`prompt` 是队列投递（事实 10）⇒ 同步返回成功 ≠ 新会话已开工。⇒ 交接的「成功」判据 = **新会话出现第一条 assistant 消息**（或 `outcome` 成功）。

**确认窗口有上界 T**（`handoff.confirmTimeoutMs`，缺省 120 s）：窗口内旧会话已被围栏（claim 已改指）⇒ T 内未确认 ⇒ 走 D8 补偿（claim 回指旧 sid + **释放 marker 的持有者**（marker 文件保留、`attempts` + 1）**并释放收尾态标记**）⇒ 旧会话恢复可写、治理面恢复可写、新会话从未启动 ⇒ **不会出现「旧会话已停 + 新会话没开工」的两侧皆死**，也不会让写面在不确定时间内对两侧都关。

### D10 「停工」的可判定义 + 交接前置条件

停工 = ① 旧会话**不再接受新 prompt**（插件侧拒答并指向新会话）；② 旧会话 `edit` / `write` 被拒（墓碑）。

**宣称面**：本 ADR 的单写入者手段**继承 `ADR-role-aware-permissions` D5 的全部八项免宣称**（① `shell` 写盘 ② shell 层 pattern 盲区 ③ `role.json` / `role-claims.json` 可被改写 ④ saved approval ⑤ 非 build agent 主会话不参与 ⑥ 执行点缺席 ⑦ Code Mode 的 `Bun.file` / `Bun.write` ⑧ `patch` 工具不在门控内）⇒ **不得只承认 `shell` 一项**（否则下游会误读为「其余七项是本 ADR 新引入的」或「只有 shell 有问题」）。特别地，⑧ `patch` 与 ⑦ Code Mode **都能绕过墓碑** ⇒ 「单写入者」在这两面**仍有洞**，如实登记。⚠ **commit 的直调主路径不属八项免宣称**（父 ADR `:43`：禁 `git commit` 由**工具层验证门**覆盖）⇒ 墓碑**必须覆盖 commit 路径**（见 D11 的两个消费者）⇒ 否则旧会话交接后仍可 `git commit`。⚠ 两个限定：**①** 只覆盖 commit-gate 的门禁面（**shell 工具的 `git commit`**，且**仓声明存在**时；未声明 ⇒ 放行，`plugins/commit-gate.ts:184-188`）；**②** `git -c … commit` / `GIT_AUTHOR_NAME=x git commit` 等形态仍属父 ADR **D5②** 的 shell pattern 盲区 ⇒ **不覆盖**。

**交接前置条件（可判）**：提交前必须断言 `claims[workRoot|role].session_id === 旧 sid` 且 `state === "active"` ⇒ **持有者不符 ⇒ 不交接**（否则改指会静默抢走他人租约并把对方围栏）；**跨角色并发沿用父 ADR 口径**（`ADR-role-aware-permissions:111` 允许主 architect + 后端 verifier 并行，租约键按角色分）⇒ **不在此处收紧**（否则只要有一个后端在跑就永不交接 ⇒ 机制静默关闭）。

### D11 墓碑的真源、读点与落地缝

- **真源**：`<stateRoot>/.rddf/state/handoff-tombstone/<旧 sid>.json`（`{schema, sid, handed_to, at}`）——**独立于 handoff 材料文件**（材料可按 TTL 清理，墓碑必须在旧会话仍可能写时存活）。
- **落地缝（必须钉，防复刻第二套判定）**：墓碑判定需要**会话身份**，而 `WriteCheckInput`（`lib/role-policy.ts:483-500`）**今天没有会话字段** ⇒ 落地**必须**扩 `WriteCheckInput` 增会话身份（`sessionID` + 墓碑读点），并把墓碑判定放进 `decideWrite` / `evaluateWrite` **最前**（先于 `denyAll` 与治理面判定）⇒ **两个消费者同时覆盖**：① 写门 `plugins/role-gate.ts:126`；② **commit 路径 `plugins/commit-gate.ts:208`**（`git commit` 的实际拦截点）⇒ **commit-gate 的调用点必须同批补传会话身份**（它已有 `sessionID` 上下文，`:202` 在用）。⚠ 若判定只留在 role-gate 插件侧 ⇒ commit 路径无墓碑 ⇒ 旧会话交接后仍可 `git commit` ⇒ 与 D10 的宣称面矛盾。
- **墓碑读点的根来源（必须钉，防读错根 ⇒ fail-open）**：`WriteCheckInput` 今天只有 `governanceRoot`、**没有 `stateRoot`** ⇒ 必须**新增 `stateRoot` 字段**并由两个调用点**显式注入**（与 D4 的 stateRoot 口径一致：`plugins/role-gate.ts` 用 `canonicalRoot(cwd)` 的 stateRoot；`plugins/commit-gate.ts` 用它**自己**在 `:173` 按 `sessionCwd` 算出的 stateRoot，**不是** workRoot）⇒ 否则跨仓 / worktree 场景会读错根 ⇒ **读不到墓碑 ⇒ fail-open**（方向与 D12 的 fail-closed 相反）。
- **第二个读点（不经 `decideWrite`）**：`switchRole` / `grantWindow` / `clearWindow`（`lib/role-lease.ts:119,182,208`）会写 `role.json` 分区（`switchRole` 与 `clearWindow` 的 `toNoRole` 还会落租约）⇒ 旧会话靠 role-switch 即可绕过围栏 ⇒ **这三个入口必须直接读墓碑**（命中 ⇒ 拒绝切角色 / 授权窗口），**不得**依赖 `decideWrite`（它们不经过它）。
- **禁止**用 `pair.json` 实现墓碑（事实 12：写进去 = 门控整体跳过 = 放行）⇒ 负向判据「旧 sid 若出现在 `pair.json` ⇒ 必须判红」。

### D12 free 收尾期的治理面冻结（用户裁决 ⑤ 的执行形态）

用户在 free 收尾期**不得做治理面动作**；治理任务必须作为**移交项**交给新会话执行。执行形态：

- **冻结的成立条件（会话级可判）**：冻结**只在该会话已判定「本次将发生交接」时**生效 ⇒ **进入 free 档之前**先做一次**交接可行性预检**：① `handoff.enabled` 为真；② `pair.json` 可读；③ 旧会话角色可继承且非 `no-role`；④ 该角色键的租约持有者是本会话且 `state === "active"`；⑤ 谱系深度 / 频率 / 尝试次数均未超限；⑥ 该会话是 build 主会话（非后端）。**预检全过** ⇒ 进 free 档 + **冻结生效**（治理面动作必须移交）⇒ 收尾后必定尝试交接。**预检任一不过** ⇒ **不冻结**（治理面照常可做、治理任务在本会话完成）⇒ 「治理任务既不能做、也没人接」的空窗不出现。
  ⚠ **不是全局开关**：全局 `handoff.enabled` 只是预检的第 ① 项 ⇒ 交接因**任何会话级原因**不成立（`pair.json` 不可读 / 角色不可继承 / 租约非我持有 / 超上限 / 非 build 主会话）时，**冻结同样不生效** ⇒ **成立看预检、解除看 D12 的生命周期**（不是全程同生共死：失败路径上冻结是在「交接确定失败」时才解除）。
- **冻结机制**：切到 free 档时给会话打**收尾态标记** `<stateRoot>/.rddf/state/free-phase/<旧 sid>.json` ⇒ **写门（仅 `edit` / `write`，`plugins/role-gate.ts:23` 的 `WRITE_TOOLS`）在治理面路径上拒绝该会话的写类调用**（理由：治理任务请移交）；**非治理面路径照常放行**（收尾工作照做）。
- **宣称面（不得夸大）**：冻结**只在 `edit` / `write` 面生效** ⇒ `shell` 重定向（D10①）、`patch` 工具（D10⑧）、Code Mode 的 `Bun.file` / `Bun.write`（D10⑦）**仍可绕开冻结**；非门控会话（D10⑤：后端 / 非 build 主会话）本就不受冻结算 ⇒ 一并**如实登记为洞**，不得写成「结构性挡住」。
- **落地缝（必须钉，防复刻第二套判定）**：治理面路径判定**没有导出谓词**（`isMechanismPath` 是 `decideWrite` 内的闭包，`lib/role-policy.ts:560`；`matchesAny` 未导出 `:601`；`governance.hit` 只是结果字段 `:511`）⇒ 落地**必须**走既有判定点之一：**(a)** 在 `WriteCheckInput` 增 `freePhase` 标志，判定点插在 `denyAll`（`:580`）与治理面分支（`:583`）之间；**(b)** 插件后置用 `result.governance.hit`（`plugins/role-gate.ts:157` 已有同源用法）。**不得自建治理面路径判定**。
- **失败姿态**：收尾态标记**损坏 / 不可读 ⇒ fail-closed**（拒绝治理面写入；同 `readClaims.corrupt ⇒ 保守拒绝` 的既有立场，`lib/role-lease.ts:687-692`）。
- **清除顺序**：**先写墓碑、后删标记**（中间窗口两侧皆不生效属 fail-closed 方向）。
- **标记的生命周期（必须规定，否则「冻结 ⇔ 将发生交接」只是入口期预测）**：冻结期 = **从进入 free 档，到「交接确定成立」或「确定不会发生」**。**四种终态的动作统一为「删除标记文件」**（= 释放冻结；写门读逻辑保持「文件存在即冻结」，**不引入「已释放」态** ⇒ 释放动作无二义）：① **交接成立**（墓碑写入）⇒ 删除（旧会话已被墓碑取代）；② **交接确定不会发生** —— D8 补偿失败、**D8 崩溃窗口**（写序 ① 已成、② 未成 ⇒ 新 sid 无租约、从未 prompt、旧会话仍持租约照常收尾）、提交前租约归属断言不通过（D10）、D7 三禁则不满足（保留但不 prompt）、尝试次数用尽（D5②）、**存在待接管的手动材料 ⇒ 自动路径让位**（D15；含 `commitHandoffOwnership` 锁内复检命中）、或模型主动触发与 idle 兜底**都不触发**交接 ⇒ 删除（治理面恢复可写 ⇒ 治理任务留在本会话做 ⇒ 无孤儿）；③ **冻结超时**（自标记写入起超过 `handoff.freezeTimeoutMs`，缺省与 `confirmTimeoutMs` 同量级，**无论是否有在途交接尝试** ⇒ 崩溃窗口亦由此兜住）⇒ 删除（否则会话长期停在 free 档 ⇒ 治理面**永久冻结且无人接手**）；④ **会话离开 free 段**（用户 `/model` 切回 / 链推进到付费段）⇒ 删除（收尾期结束 ⇒ 治理任务回到本会话常态处理）。⚠ **② 的枚举是穷举** —— 新增任何「交接不会发生」的路径，必须同批补进 ② 与规格 §4.3（否则会出现无释放点的冻结）。
- **移交**：handoff 文件必须有 `governance_tasks` 段（数组，可为空但**必须存在**）⇒ 治理任务只经此路径进入新会话。

### D13 适用范围与已知 fail-closed 缺口

- **free 段对所有 agent 生效**（用户已定）：任何 agent 的当前模型硬不可用时先落**全局 free 队列头部**；`free` 未配 ⇒ 无 free 段，行为与今天一致。⚠ 「某 agent 是否配置了候选」已按 **`free ∪ chains` 任一非空**判定（`plugins/model-fallback.ts` retry 钩子）⇒ 只配 free 段的 agent 不会被整段跳过；否则 free 段被静默丢弃。队列轮转与持久化见 D1 的 2026-12-22 修订。
- **交接只给主会话 `build`**（用户已定）：判定复用既有信号（`pair.json` 登记 + `role.json` 分区 `role_class` + `parentID`，与 `plugins/role-gate.ts:124` 同源）⇒ 被派发后端与子代理不产生交接，但照常享受 free 段降级。
- **plan 侧会话不交接**（已知边界）。
- **`pair.json` 不可读 ⇒ fail-closed（不交接）**：`isRegisteredBackend` 读失败返回 false（`plugins/role-gate.ts:34-42`）⇒ 一个 `pair.json` 丢失的后端会被误当主会话而发起交接。
- **free 档在非交接会话上的停留上界未定**（`backlog: free-tier-stickiness-bound`，2026-12-15 第一刀归档时登记）：`plan` / `front` / 被派发后端 / 子代理**享受 free 档但不交接** ⇒ 成功切到免费档后会一直停在最弱模型（降级是**会话级粘滞**的）。本 ADR **不**定这个上界 —— 它属另一条决策（何时离开 free 档回到付费链），需另立 ADR。

### D14 落地必须同批完成的仓内登记（缺一条即红或静默失效）

清单见工作规格 `.rddf/reviews/model-fallback-handoff-spec.md` §1（**十三条**）：catalog 守卫 collector + `refs_digest` + 判别力负例；rollback registry 条目（`adr_primary` = 本 ADR）+ 清单 `adr_related` + **双向相等** + **分类器行进 `edits[]`**；撤 `last_drill` / 退 `proving` / 重跑演练；`tests/config-guards.test.ts` 的 `EXPECTED` 文件集合；`scripts/e2e-runtime.sh` 的 `map_cases`；`.gitignore` 登记**四个**状态目录（handoff / handoff-tombstone / free-phase / handoff-marker）+ `git check-ignore` 机判；`host-write-inventory` 登记**四行** + 按 `ADR-host-control-state-evidence-isolation` 判 W 级；`docs/model-fallback-usage.md` 同步；**新增分区写入函数**（读-改-写 + `tmp+rename` + 锁内；不得复用 `writeRoleSession`）；**分类器注释同批改写**；**`parseConfig` 必须解析 `free` 段 + 组链必须产出段边界**；**`plugins/commit-gate.ts` 的调用点必须补传会话身份**（墓碑要覆盖 commit 路径）；改 `prompts/build.md` 时的 5 份回滚清单锚点刷新 + 撤 `last_drill` + 退 `proving` + 重跑隔离副本演练。

### D15 手动交接入口（`/handoff-save` → `/handoff-resume`）

选项表 **J**（「保留为兜底入口」）的落地，与自动收尾解绑：**语义材料由仍可用的付费会话产出**，不依赖 free 档。

| 入口 | 落点 | 做什么 / 不做什么 |
|---|---|---|
| `/handoff-save`（`handoff_save`） | `commands/handoff-save.md` + `plugins/model-fallback.ts` + `lib/handoff.ts::saveManualHandoff` | 旧会话**当前模型仍可用**时写材料（`origin:"manual"` + `work_root`；JSON 真源 + 同名 `.md` 简报）⇒ **零副作用**：不切模型、不建会话、不动租约、不写墓碑、不动收尾态。`discard:true`（`--discard`）撤销 pending 材料 |
| `/handoff-resume`（`handoff_resume`） | `commands/handoff-resume.md` + `plugins/model-fallback.ts` + `lib/handoff.ts::resumeHandoff` | 在用户新开的会话里接管：**复用 D8 的提交段**（`commitHandoffOwnership`，写序 ①分区 → ②claims 改指）→ **复用 D11 的墓碑**（`writeTombstone`）→ 回填 `to_session` → 删收尾态。`--dry-run` 只预览；`semantic_only` / `.md` 路径只读零写 |

- **手动优先**：该旧会话存在 pending manual 材料 ⇒ 自动路径让位（`aborted` stage `manual-pending`，零写；插件侧不冻结、不注入收尾指令；已冻结 ⇒ 释放收尾态，归 D12 ②）。自动侧与 `saveManualHandoff` **共用 `.role.lock` 互斥**：「复检 pending manual + 取幂等 marker + 写骨架」在一个锁内纯同步段；`backfillToSession` 与 `commitHandoffOwnership` 各自锁内再复检（`create` 期间 marker TTL 过期被 `/handoff-save` 覆盖、`--discard` 竞态均在写前拒）。
- **预检对齐（「存得上就接得了」）**：保存（`.role.lock` 内）要求 `role.json` 未损坏、无墓碑、自动交接不在途（`isHandoffInFlight`）、旧会话仍持该角色 `active` 租约；接管要求材料 schema 合法且 `origin==="manual"`、未交接给别的会话、`work_root` 与本会话 `workRoot` 相同、旧会话仍持该角色 `active` 租约且无墓碑、目标是全新会话（无其它角色、不是派发后端 `role_class`）、`role.json` / `pair.json` 可读（fail-closed）。
- **写入口 / 门控**：分区写入复用 `writeSessionRolePartitionLocked`（读-改-写 + 原子写 + `.role.lock` 内；D7）；工具权限 = **`ask`**（`opencode.jsonc` 的 build permission）；材料文件路径白名单 = `<stateRoot>/.rddf/state/handoff/` 内 `.json`/`.md`（拒符号链接）。
- **取舍**：手动路径**不读** `handoff.enabled`（显式调用即用户授权，独立逃生口）；**不受** `handoff_depth ≤ 2` 约束（深度照实记录，「一个旧会话只交接一次」由墓碑保证）；`origin` 缺失的存量材料按 `auto`（不被手动接管）；`resumeHandoff` 预检-提交窗口以锁内 `requireManualPending` 复检收口（材料被 `--discard` ⇒ 不提交）。
- **可重入**：同一目标会话重复接管 ⇒ `already-resumed`；提交成功而终态未写完 ⇒ 重跑补齐（判据 = 租约指向本会话 ∧（材料已回填本会话 ‖ 分区 `handoff_from` 记着该旧会话），防误墓碑无关旧会话）。
- **落地登记**：`docs/model-fallback-usage.md` §4/§7、`docs/architecture/host-write-inventory.md` W7–W10、回滚清单 `.rddf/rollback/model-fallback.json` 重锚（`delete[]` 增两个 command 文件）；改动清单实质变化 ⇒ `model-fallback` / `model-fallback-handoff-tier` 条目退 `proving`，隔离副本演练 PASS 后回填 `last_drill` 并转回 `active`。**2026-12-22**：`commands/handoff-save.md` / `commands/handoff-resume.md` 删除 frontmatter `agent: build`（命令不再强制切 build agent 的配置模型，保持当前会话模型）；非 build 会话由 `handoff_save` / `handoff_resume` 工具自身拒绝（仅 build 主会话保存 / 接管；`semantic_only` 只读路径照常）⇒ 权限边界不靠 frontmatter 维持。

## 选项对比表

| 方案 | 结论 | 理由 |
|---|---|---|
| **A. 独立 `free` 段 + 按错误类选段 + 插件骨架/模型语义 handoff + 两阶段提交与补偿 + 墓碑 + 收尾期治理面冻结（本决策）** | **采纳** | 档位语义无歧义；交接材料有确定性底座；单写入者有结构性执行手段且宣称面与父 ADR 对齐；门控三禁堵死假绿 |
| B. 给 `chains` 条目加 `tier` 标签 | 否 | free 与 paid 混排时「谁先」成隐式规则，与用户「free 恒在前」冲突 |
| C. 只靠链顺序表达档位（不改 core） | 否 | `nextAvailableIndex` 会绕回链首 ⇒ 「顺序」保证不了「瞬时错误不进 free」；且「进入 free 段」带三条副作用（注入指令 / 生成 handoff / 派发会话），不能用顺序隐式触发 |
| D. free 档也由模型独力写 handoff | 否 | 免费档工具调用不稳 ⇒ 材料可能残缺 ⇒ 交接静默失败 |
| E. 切到 free 后**立即**自动交接（不等收尾） | 否 | 与「先做在飞任务收尾」相悖；在飞轮次被腰斩，副作用状态不明 |
| F. 交接后**删除**旧会话 | 否 | 丢历史 = 丢证据 |
| G. 新会话落 `general` 再由政策收紧 | 否 | `general.allow=["**"]` + `governance:true` ⇒ 把放权变成「以后配置好就没事」的赌注 |
| H. 交接复用既有 `dispatch` 派发面 | 否（本次） | `dispatch` 语义是「派发受限后端」（scope / role_class / 槽位），与「同权主会话接手同一工作」不同构 |
| I. 瞬时错误也走 free 段 | 否 | 瞬时抖动不值得迁移会话；偶发 5xx 会造成会话 churn（但**已在 free 段内**时不回落，见 D2 按位置规则） |
| J. 交接只由用户手动 `/handoff` 触发 | 否（不单独采用） | 无人值守场景连续性全无；保留为兜底入口 |
| K. handoff 文件用 YAML + MD | 否 | 仓内状态文件皆 JSON ⇒ 第三种格式只增解析面且无判据支撑 |
| L. handoff 文件落仓外 | 否（本次） | 落仓外可省 `.gitignore` / 证据窗两处登记，但与 worktree 隔离口径不一致（stateRoot 在主仓、目录在 worktree）⇒ 反而更绕 |
| M. 用 `pair.json` 的 `state:"tombstone"` 实现墓碑 | 否 | `isRegisteredBackend` 只看 key 不看 state ⇒ 写进去 = 关掉门控 = 放行（与意图相反） |
| N. 用 `.role.lock` 做交接锁 | 否 | 同步 + 10 s + 非重入 + 与 `acquireLease` 同锁 ⇒ 交接期间全仓写拒 |
| O. 「释放旧租约 → 新会话自行重占」 | 否 | case ④ 不校验原持有者 ⇒ 旧会话抢回 `gen+1` ⇒ 新会话首次写失败 |
| P. 不做交接，只做 free 段降级 | 否 | 放弃用户诉求的核心：上下文压缩 + 回到健康付费模型 |
| Q. free 队列按 agent 分开 / 仅进程内不持久化 / 队列落 `stateRoot` | 否（2026-12-22） | 与用户已定「所有 agent 统一全局 free 列表与全局唯一队列」冲突；仅内存不持久化 ⇒ 跨 server 重启丢失优先级、无法跨会话共享；落 `stateRoot` 是仓/工作树级而非全局单点，与「所有会话共享」不同构。**采纳**：全局数组 + 仓外持久化队列（见 D1 的 2026-12-22 修订） |

## 后果 / 代价

**正面**

- 付费额度耗尽时不再「换一个付费模型接着烧」：先在免费档完成收尾，把剩余工作以小上下文交给健康模型的新会话。
- 交接材料有确定性底座（骨架恒可得），不因免费模型能力差而静默失败。
- 单写入者有结构性执行手段（墓碑 + claim 直接改指），且宣称面与父 ADR 的八项免宣称对齐（不 overclaim）。
- 治理面动作在 **`edit` / `write` 面**被挡在 free 收尾期之外，并经 `governance_tasks` 进入移交清单（`shell` / `patch` / Code Mode 仍可绕开 ⇒ 见「已知边界」）。⚠ **只在交接可行性预检全过时才冻结**（D12）⇒ 预检不过 ⇒ 治理面照常可做、治理任务留在本会话做 ⇒ 无「既不能做、也没人接」的空窗。

**负面**

- 链长度增加 ⇒ 换链预算变大（可接受，free 段单独计数）。
- core 的候选选择面被改（新增「按错误类选段」+ 两态返回）⇒ 回滚清单必须覆盖 core 改动。
- 交接是**有副作用的自动化**（建会话、切模型、动身份分区与租约）⇒ 由 D2 错误类闸门 + D5 幂等/谱系上限 + D7 fail-closed + D8/D9 补偿 四道闸门约束。
- 插件无法把 TUI 导航到新 session ⇒ 靠日志 / 会话消息告知新 sid。
- free 段与付费段共享模型级冷却键 ⇒ free 段失败会缩小付费段可用候选（D3）。
- 收尾期冻结使**治理任务在收尾期无法推进**（必须等新会话）——这是用户明确要求的后果，不是缺陷。

**风险**

- `experimental.idle` 钩子在本机 v2.4.1 的运行时可用性**未实测**（源码可证存在）⇒ 兜底路径需探针确认。
- 新会话的角色登记是**新机制**（现有 `writeRoleSession` 与 D7 禁则冲突，不得复用）⇒ 登记失败 ⇒ 不交接。
- 免费档模型是上游最不稳定的一档 ⇒ 需与付费链同样的定期实跑复测（`scripts/probe-models.sh`），且必须进 catalog 守卫。
- 停旧会话只在**轮次结束后**执行，不在工具执行中自中断（自中断语义未验）。
- 后台 shell 不随会话停止 ⇒ 「停工」≠「副作用停止」。
- **冻结期内的治理任务无法推进**（用户裁决⑤ 的直接代价，不是缺陷）⇒ 冻结期有**上界**（`handoff.freezeTimeoutMs`）且在「交接确定不会发生」的所有路径上**立即释放**（D12 的四种终态）⇒ 不会永久冻结、不会留下无人接手的治理任务。
- **分类器修正的误触发面**：`quota exceeded` 常见于**按分钟速率配额**（可退避重试的瞬时限流）⇒ 移入硬失败类会**跳过退避重试**并直接切免费模型 + 派发新会话（有副作用的动作）。备选「只用明确订阅词（`insufficient quota` / `subscription quota`）触发 free 段」**本次不采纳** —— 理由：文案形态不可靠（三种写法只命中一种，事实 3），而漏判的代价（继续在付费模型上撞墙）高于误判的代价；⇒ 取舍：**宁可误触发进 free 段，不可漏触发**。误触发时的兜底 = free 段是免费档 + 交接有四道闸门。
- **交接「成立」判据的可观测性未实测**：D9 把交接成立定义为「新会话出现第一条 assistant 消息（或 `outcome` 成功）」，但插件侧**如何观测**到该消息未钉（`ctx.session.get`？消息事件？）⇒ 若不可观测 ⇒ 每次交接都在 120 s 后补偿 ⇒ 功能整体静默失败。同类缺口：`session.prompt` 钩子抛错是否真能挡住入站 prompt（D10 停工第①条）。⚠ `ADR-front-multi-backend` D11.3 已记录「进程内 execution 表 ⇒ 跨 server 实例不可靠」的同类前车之鉴 ⇒ 这两条与 `experimental.idle` 一并登记为**探针缺口**（V9–V11），不可观测者必须改判据或改写宣称面。
- **全局队列的「同频」副作用（2026-12-22 修订的代价）**：一个 free 模型硬不可用会重排所有会话的优先级 ⇒ 多会话可能同刻落到同一新头部（herd）；这是「全局唯一队列」（用户已定）的直接代价，不做按 agent 隔离。
- **队列持久化的写面与降级**：写盘走 `${queuePath}.lock` 锁目录 + `.tmp-<pid>-<ts>` 原子写临时文件，再 rename；写盘失败 ⇒ 本进程内存保持轮转顺序（dirty），直至下一次轮转写盘成功收敛 —— 该期间跨进程共享失效，重启会回到磁盘旧顺序。该写面按 W 级只登记未闭合（`host-write-inventory` W11）。
- **分类器误判的全局持久爆炸半径（2026-12-22 修订）**：`quota exceeded` 若实为按分钟速率配额而被判 `model-unavailable` ⇒ 该 free 模型被**移到全局队尾并持久化** ⇒ 所有 agent / 所有会话 / 跨重启都优先别的模型（不再只是本会话跳过退避）；**无自动回迁机制**（种子顺序只决定新增成员的入队位置；已存在成员的优先级只能靠删队列文件 / 手改 JSON 恢复）；若该模型同时是某些 agent 的默认模型（如 `deepseek-v4.1-flash-free`），会连带降级这些 agent 的默认模型。人工恢复路径 = 删除 `~/.local/share/opencode/model-fallback-free-queue.json`（回到配置种子顺序）。

**已知边界（如实登记，本次不修）**

- 解析期模型/变体不可用接不住 ⇒ free 段死 id 靠 catalog 守卫兜（D14①）。
- **写门八项免宣称全部继承**（D10）⇒ 单写入者在 `shell` / `patch` / Code Mode / `role.json` 改写 / saved approval 五面**仍有洞**。
- **收尾期的治理面冻结同样只在 `edit` / `write` 面生效**（D12）⇒ `shell` / `patch` / Code Mode 可在 free 收尾期改治理面 ⇒ 「治理任务只经移交执行」是**约定 + 部分强制**，不是强隔离。
- plan 侧会话不交接 ⇒ 计划阶段额度耗尽无接力。
- `summary` / `tasks` / `governance_tasks` 由免费模型产出 ⇒ 质量不可保证 ⇒ 判据只保证「缺字段不崩 + 骨架可用」。
- free 段「是不是免费」机制**不判定**（无价格元数据）⇒ 由配置语义保证，写在手册里。
- handoff 文件与墓碑**无自动归档**（只加可配置的保留上限）。
- 新会话被删或首轮失败 ⇒ 需人工/命令撤墓碑才能让旧会话恢复可写。
- **交接付费目标的额度亲和性未判定**（`backlog: handoff-paid-target-quota-affinity`，2026-12-16 登记）：`pickPaidCandidate` 只按付费段顺序 + 冷却选下一候选，无额度元数据 ⇒ 目标可能落在同一额度池或已耗尽模型（死 id 已由 catalog 守卫兜）。本 ADR 不定该判据 —— **另立 change 由 planner 立项**（含 live probe 与架构取舍）。
- **`notify: "log"` 与 D5 收尾指令注入的关系（2026-12-16 裁定）**：`notify` 只管**切档通知**（`synthetic` 才发切档消息）；切到 free 档时 D5 要求的**收尾指令注入**属交接机制本身，无论 `notify` 取值都会发一次（每会话一次）。**本裁定收窄 `notify` 在交接路径上的语义**：`docs/model-fallback-usage.md` §`notify` 表的「`"log"` ⇒ 会话里能看到的只有 TUI 模型指示器的变化」不适用于 D5 收尾指令注入（`handoff.enabled=true` 且预检全过时仍会注入一条 synthetic 收尾指令）。**被否掉的备选**：用 `notify: "log"` 抑制注入 — 模型收不到 `handoff_dispatch` 指令 ⇒ 交接退化为纯 `experimental.idle` 骨架兜底 / 静默失效。二者是两条不同消息，不把它登记为缺陷／不改行为。

**回滚口径**

- 删掉 `free` 段 ⇒ 有效链与今天一致（D1 缺省即开关），无需数据迁移。
- **队列文件残留（2026-12-22 修订）**：机制退役 / 回滚后 `~/.local/share/opencode/model-fallback-free-queue.json`（及 `.lock` 目录、`.tmp-*` 临时文件）会留在盘上；若之后重新启用而配置种子未变，旧文件顺序会被读回（头部不一定是配置首项）⇒ 退役时手工删除该文件（或其不被任何代码引用即无副作用；删掉 `free` 段本身已足以让队列失效，因为无 free 段即无队列消费方）。恢复人工口径：删除队列文件即回到配置种子顺序。
- 关闭交接（配置项 `handoff.enabled`，**缺省 false**）⇒ D12 的**交接可行性预检**第 ① 项不过 ⇒ **不冻结**（治理面照常可写、治理任务留在本会话做）、**不派发新会话**；free 段降级**仍生效**（收尾在免费模型上做完）⇒ 承诺的是「**无跨会话残留 + 不冻结**」，**不是零变化**（free 段仍会换模型 ⇒ 链与额度面有变化）；墓碑 / 角色分区 / 租约均无跨会话残留。
- 关闭 free 段 + 关闭交接 ⇒ 回到今天的行为面；⚠ **分类器改动必须与 free 段同批撤销**（`quota exceeded` 从 `RATE_LIMIT_PATTERN` 移入 `SUBSCRIPTION_PATTERN` 是**独立于 free 段**的行为变更：不撤销则 `quota exceeded` 从「限流 ⇒ 退避重试」变成「硬失败 ⇒ 立即换链」）⇒ 「行为等价」只在**两者同批撤销**时成立。

## Verification（可勾选验收判据）

全表见工作规格 `.rddf/reviews/model-fallback-handoff-spec.md` §2（逐条可执行形态 + 判别力负例）；此处为分组摘要。

**结构性（单测 / 仓内守卫，进提交门）**

- [ ] V1 **链与档位**（§2.1 A1–A13）：`free` 段缺失 ⇒ 链**逐字不变**；free 段全在付费段之前；去重以**付费段**归属为准；硬不可用先落 free；瞬时 / 普通 429 **跳过** free；**已在 free 段内不回落**付费段（候选全冷却 ⇒ 原地延长退避）；段耗尽 ≠ 全链耗尽；三条额度写法**同一档位**；组链**携带段边界**；回滚时分类器**同批撤销** ⇒ 行为等价
- [ ] V2 **交接对象与门控**（§2.2 B1–B12）：三条门控禁则 + `evaluateWrite(...).gated === true`（含负对照）；角色继承（解析带 `warning` / `no-role` ⇒ 不交接，`general`（含 `default` 兜底出的 `general`，按解析出的角色而非来源分支）⇒ 照常）；新分区不含窗口三键；`location` 完整相等；`permissions` 相等；目标模型属付费段；非主会话不交接；`pair.json` 不可读 ⇒ 不交接
- [ ] V3 **事务与租约**（§2.3 C1–C20）：新会话**第一次写必成功**；未确认 ⇒ claim 回指旧 sid + `holders` 同步（两侧可写）；**反序写序判红**；崩溃窗口新 sid 既无租约、**其角色分区也没有 `current_role`**（继承角色未被写入；⚠ 判据对象是**分区字段缺失**，**不是** `resolveRole` 的比较 —— 后者在旧角色 == 全局缺省时恒不触发）；确认超时触发补偿；尝试上限 2；**租约持有者不符 ⇒ 不交接**；旧 sid 进 `pair.json` 判红；`switchRole` / `grantWindow` 被拒；**墓碑会话 `git commit` 被拒** + 全部 `decideWrite` 调用点传会话身份；跨进程幂等；marker 不得持 `.role.lock`
- [ ] V4 **收尾期冻结**（§2.4 D1–D11）：治理面路径在 `edit` / `write` 面被拒、非治理面放行；**`patch` 面成功**（已知洞的负例）；标记不可读 ⇒ fail-closed；**先写墓碑后删标记**；`governance_tasks` 必须存在；**交接可行性预检任一不过 ⇒ 不冻结**（含 `handoff.enabled=false`）；落地缝二选一**显式选定**
- [ ] V5 **失败路径**（§2.3 C9）：写文件失败 / `create` 失败 ⇒ 旧会话未被 interrupt、无残留新会话、日志可追溯；孤儿会话保留但**不启动**
- [ ] V6 **交接上限**（§2.3 C10–C11）：谱系深度 / 频率上限 ⇒ 不交接、只落付费段、记告警；`handoff_depth` 跨会话可读
- [ ] V7 **落地登记**（§1 **十三条**逐条）：catalog 守卫判别力负例 + 回滚登记**双向相等** + 分类器行进 `edits[]` + 撤 `last_drill` / 退 `proving` / 重跑演练 + 文件集合闸门 + 巡检映射 + `.gitignore` **四个**目录 + `git check-ignore` + host-write-inventory **四行** + 手册 + 分区写入函数（三条硬约束）+ 分类器注释 + `parseConfig` 解析 `free` + 组链段边界 + **commit-gate 调用点补传会话身份**
- [ ] V8 **回归**：`bun test tests/` 全绿（**回归口径**，非本功能判据）

**只能靠探针 / prompt 判据（进不了 CI，须如实登记成功率）**

- [ ] V9 `experimental.idle` 钩子在本机 v2.4.1 运行时**是否触发**
- [ ] V10 free 模型产出 `summary` / `tasks` / `governance_tasks` 的**成功率**（N 次探针、K 次非空；判据是「缺字段不崩 + 骨架可用」）
- [ ] V11 free 模型在多轮工具形态下能否发出**带参数**的 `handoff_dispatch`
- [ ] V12 新会话是否**先读 handoff 再动手**（行为观察）

**手动交接入口（D15）**

- [ ] V13 **保存零副作用**（§2.7 M1）：`/handoff-save` 写 manual 材料（JSON + `.md`）+ 不切模型 / 不建会话 / 不动租约 / 不写墓碑 / 不动收尾态；预检不过零写（无租约 / 在途 marker / 墓碑 / `role.json` 损坏）
- [ ] V14 **接管**（§2.7 M2–M3）：分区继承角色 + 租约改指 + 墓碑 + 回填 + 删收尾态；重复接管 ⇒ `already-resumed`；终态未写完可重跑补齐；无关旧会话不被误墓碑；预检不过零写
- [ ] V15 **手动优先**（§2.7 M4）：pending manual ⇒ 自动路径让位（`stage=manual-pending`，不冻结 / 不注入 / 释放已有收尾态）；自动侧锁内互斥（复检 + marker + 骨架写）+ `backfillToSession` / `commitHandoffOwnership` 锁内复检（含 `create` 期间 TTL 过期覆盖与 `--discard` 竞态 ⇒ 拒提交）
- [ ] V16 **权限与 fail-closed**（§2.7 M5）：`handoff_save` / `handoff_resume` = `ask`；`pair.json` / `role.json` / claims 损坏或 `work_root` 不符 ⇒ 拒；目标会话须全新且非派发后端；材料路径白名单仅 handoff 目录内 `.json`/`.md` 且拒符号链接；`semantic_only` / `.md` 零写
- [ ] V17 **落地登记**（§2.7 M6）：usage doc / host-write-inventory / CHANGELOG 同步；回滚清单重锚 + 两条目退 `proving` → 演练 → 回填 `last_drill` + `active`

**全局 free 队列（2026-12-22 修订；D1 / D13）**

- [ ] V18 **全局 free 队列**：`free` 为全局数组（旧 `{agent:[...]}` 形态兼容合并去重 + 告警）；硬不可用（`model-unavailable`）且失败模型在队列 ⇒ 移到队尾 + 持久化到 `~/.local/share/opencode/model-fallback-free-queue.json`（`MODEL_FALLBACK_QUEUE` 可覆盖），新头部入选（未被冷却且未被付费段去重）；429 / 5xx 不调整队列；跨会话共享 + 重启恢复；配置移除成员回写规范化（重加追加队尾）；写盘失败内存 dirty 保序（下一次轮转写盘收敛）；队列重排重建保留「当前模型已在 free 段」的段归属（不破坏 V1 链首 paid 不变式）
