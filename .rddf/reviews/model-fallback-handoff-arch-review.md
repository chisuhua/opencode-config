# 审稿报告：ADR-model-fallback-handoff-tier（降级分档 + 会话交接）

> 产出者：architect（主会话）｜日期：2026-12-14｜对应 ADR：`docs/adr/ADR-model-fallback-handoff-tier.md`
> 配套工作规格：`.rddf/reviews/model-fallback-handoff-spec.md`
> 本报告**誊写**审查者输出（审查者一律只读，不写文件）。

## 1. 意图检查点处置记录（ADR-role-session-identity / build.md §oracle 调用前的意图检查点）

| 项 | 记录 |
|---|---|
| 意图是否已定 | **是**。用户口述诉求 + 5 条逐条拍板（新会话模型 / handoff 内容来源 / 交接触发时机 / 适用范围 / 治理面写权归属）⇒ 意图陈述可判定：要解决的问题 = 「付费额度墙 + 上下文不减 ⇒ 长任务死在降级后」；范围边界 = 不改上游、不做 plan 侧交接、解析期死 id 由 catalog 守卫兜、不判定「是否免费」。 |
| 意图只有用户知道的部分 | 治理面写权归属（oracle BLOCK B2）⇒ **已用 `question` 工具回用户裁决**，用户裁决：*新会话（付费模型）完全继承治理面写权；过渡期的免费模型不得做治理面动作，治理任务一律进移交清单*。 |
| 是否先调 metis | **是**（单独一轮，未与 oracle 同轮并行）。metis 六节输出为**材料**，其「隐藏意图」仅作参考、不作判定依据；它给出的 16 条实质问题全部回填。 |
| oracle 判定行 | 第 1 轮：`治理面判定: BLOCK`（6 条）；复审：`治理面判定: BLOCK`（新 2 条，原 6 条逐条确认闭合）。**oracle 未拒发**（判定行齐备）。 |
| critic 判定 | 第 1 轮：`REJECT` / `mergeable: no` / `scope_exceeded: true`（2 BLOCK + 15 SHOULD_FIX + 4 NITS）；复审：`REJECT`（2 BLOCK：B2 残留层级错误 + 本轮新增 diff 的 marker 契约互斥）。 |
| 自指审查 | 无（本次未改 `prompts/oracle.md` / `prompts/critic.md` / 审查配对本身）。 |

## 2. 审查链与轮次

| 轮次 | 审查者 | 范围 | 结论 |
|---|---|---|---|
| 1 | metis | gap 分析（设计骨架 S1–S9） | 16 条实质问题 → 全部回填；其中 3 条改了方向（D2 与链顺序自相矛盾、门控三条静默跳过、租约不转移） |
| 2 | oracle（治理面域） | ADR 第 1 轮 | **BLOCK** 6 条 → 全部回填并经复审确认闭合 |
| 3 | oracle（治理面域） | 复审（只验闭合 + 新增 diff） | 原 6 条**逐条闭合**；**新增 BLOCK 2 条** → 已回填 |
| 4 | critic（arch 档） | ADR 第 1 轮 | **REJECT**：BLOCK 2 条 + SHOULD_FIX 15 + NITS 4 → 全部回填 |
| 5 | critic（arch 档） | 复审（只验闭合 + 新增 diff） | **REJECT**：B1 已闭合；B2 仅闭合「配置关闭」一支 ⇒ 残留（冻结前提层级错误）+ **新增 BLOCK 1 条**（marker 契约互斥）→ 已回填 |
| 6 | critic（arch 档） | 第 3 轮（**经用户批准**越过 2 轮预算上限；只验闭合 + 新增 diff） | **REJECT**：BLOCKER 1 残留（收尾态标记在「交接不会发生」的路径上不释放 ⇒ 冻结可永久在位且无人接手）+ BLOCKER 2 残留（ADR D9 漏改「清 marker」）→ 已回填 |
| 7 | critic（arch 档） | 第 4 轮（**经用户再次批准**；只验闭合 + 新增 diff） | **APPROVE_WITH_CONDITIONS**（`mergeable: yes`，**无 BLOCKER**）：2 条 BLOCKER 残留**逐条确认闭合**；3 条 SHOULD_FIX + 5 条 NITS → 已回填 |

**已用轮次**：metis 1（至多 1）｜oracle 2（1 + 1 复审）｜critic 4（1 + 3 复审；第 3、4 轮**均经用户明确批准**）⇒ **审查链已闭合**：最后一轮结论 `APPROVE_WITH_CONDITIONS` / `mergeable: yes` / 无 BLOCKER。

## 3. 逐条 BLOCK 与闭合证据

| 轮 | BLOCK | 闭合动作 | 闭合状态 |
|---|---|---|---|
| oracle 1 | B1 宣称面收缩（只登记 `shell` 一项） | D10 改为继承父 ADR D5 **全部八项**免宣称并逐项点名；⑦⑧ 可绕墓碑如实登记 | ✅ 复审确认 |
| oracle 1 | B2 governance 角色「不放权」 | 按用户裁决：完整继承 + **D12 收尾期治理面冻结** + `governance_tasks` 移交段 | ✅ 复审确认 |
| oracle 1 | B3 交接不是事务（释放后旧会话抢回租约） | D8 改两阶段 + 补偿（claim 回指 + `holders` 同步）；禁用「释放后自行重占」 | ✅ 复审确认（顺序/原子性另见 oracle 复审 N1） |
| oracle 1 | B4 `.role.lock` 不能当交接锁 | D5 专用 marker 文件；明写不得持 `.role.lock` 跨 `await` | ✅ 复审确认 |
| oracle 1 | B5 墓碑无真源与读点 | D11 真源 = 独立 tombstone 文件；读点最前；禁 `pair.json`；覆盖角色写入口 | ✅ 复审确认（落地缝另见 critic B1） |
| oracle 1 | B6 档位闸门没钉载荷 | D2 载荷判定表 + 分类器修正（`quota exceeded` 移入额度类、`insufficient[ _-]?quota` 收编） | ✅ 复审确认（回滚等价性另见 critic S1） |
| oracle 复审 | N1 D8 跨文件写序未钉 | 写序固定 ① `role.json` 分区 → ② 改指 claims；跨文件非原子性声明；崩溃窗口 fail-closed；**重置 `heartbeat_at`** | ✅ 已回填（critic S6/S8 措辞同步订正） |
| oracle 复审 | N2 D12 宣称面超出执行面 | D12 与后果章收缩到 `edit`/`write` 面；点名 `shell`/`patch`/Code Mode 仍可绕开；落地缝二选一钉死 | ✅ 已回填 |
| critic 1 | B1 墓碑宣称面 vs 执行面：commit 路径无读点 | D11 落地缝扩 `WriteCheckInput`（会话身份 + `stateRoot`）⇒ 墓碑判定进 `decideWrite`/`evaluateWrite` 最前 ⇒ 覆盖**两个消费者**（写门 + `plugins/commit-gate.ts:208`）；commit-gate 调用点登记；宣称面补两个限定 | ✅ 复审确认闭合 |
| critic 1 | B2 D12 冻结 vs `handoff.enabled` | **critic 复审判定：仅闭合「配置关闭」一支** ⇒ 残留：5 条会话级「不交接」路径仍会留下冻结空窗 | 🔧 第 3 轮补：入口期 5 条路径已全部映射进预检 ②③④⑤⑥ ✅；但**第 3 轮判为仍未闭合** —— 预检只覆盖入口期，**补偿路径与「不再交接」终态不释放收尾态标记** ⇒ 冻结可永久在位 ⇒ 已补 D12 的**标记生命周期三终态** |
| critic 复审 | BLOCKER 2 marker 契约互斥（ADR「不删除」vs 规格「清 marker」） | 统一为「**释放持有者、文件保留、`attempts` + 1**」；并定义「幂等键 = marker 的 `holder` 字段」 | 🔧 **第 3 轮判为未闭合**：ADR **D9 漏改**（仍写「清 marker」）⇒ 第 3 轮已补改；规格 §4.4/C14/C15 ✅ |

| critic 第 3 轮 | BLOCKER 1 残留：收尾态标记在「交接不会发生」的路径上不释放 | D12 增**标记的生命周期三终态**：① 交接成立（墓碑写入）⇒ 删除；② **交接确定不会发生**（补偿失败 / 租约归属断言不通过 / D7 三禁则不满足 / 尝试次数用尽 / 不触发）⇒ **释放**（治理面恢复可写 ⇒ 治理任务留在本会话做）；③ **冻结超时**（未发生交接尝试且超 `handoff.freezeTimeoutMs`）⇒ 释放；后果章同步登记「冻结期内治理任务无法推进」这一代价与上界；规格 §4.3 + §2.4 D10/D11 + §2.3 C20 | 🔧 已回填 |
| critic 第 3 轮 | BLOCKER 2 残留：ADR D9 仍写「清 marker」 | D9 改为「**释放 marker 的持有者**（marker 文件保留、`attempts` + 1）**并释放收尾态标记**」；ADR 全文已无「清 marker」表述 | 🔧 已回填 |
| critic 第 3 轮 | SHOULD_FIX 4 条 | ① 「`attempts` 必须保留」vs「+ 1」统一为「**不归零、+ 1**」② C12 判据对象改为「**新 sid 的角色分区字段缺失**」（原「`resolveRole` 结果不等于旧角色」在旧角色 == 全局缺省时恒不触发）③ 后果章补「仅预检全过才冻结」④ 审稿报告的闭合描述更正（本表） | 🔧 已回填 |
| critic 第 3 轮 | NITS 2 条 | ① 规格 §2.4 的 D9/D8 行序倒置 ⇒ 已换序 ② 「旧角色为 `general` ⇒ 照常交接」补「**仍受租约归属断言约束**」 | 🔧 已回填 |

| critic 第 4 轮 | SHOULD_FIX 3 条 | ① V3 摘要的崩溃窗口判据与 D8/C12 互斥 ⇒ 同步为「**其角色分区也没有 `current_role`**（继承角色未被写入；判据对象是**分区字段缺失**，不是 `resolveRole` 的比较）」② **D12②③ 未覆盖 D8 崩溃窗口 ⇒ 冻结无释放点** ⇒ ② 补入「D8 崩溃窗口（写序 ① 已成、② 未成）」且声明**② 的枚举是穷举**；③ 的条件改为「自标记写入起超 `handoff.freezeTimeoutMs`，**无论是否有在途交接尝试**」⇒ 崩溃窗口亦被兜住；③ **「释放标记」无实现落点**（schema 无「已释放」态、写门「命中即拒」）⇒ **四种终态的动作统一为「删除标记文件」**，写门读逻辑保持「文件存在即冻结」；规格 §2.3 增 C21（崩溃窗口的释放点） | 🔧 已回填 |
| critic 第 4 轮 | NITS 5 条 | ① 「三种终态」计数 → 统一为**四种终态** ② D7 交叉引用改为「D12 预检 ④ / D10 提交前断言」③ 规格 §2.4 行序（D8 → D9 → D10 → D11）④ ADR V3/V4 判据范围覆盖新增（C1–C20 / D1–D11）⑤ 「冻结与交接是同一判定的两面」→ 改为「**成立看预检、解除看 D12 的生命周期**」 | 🔧 已回填 |

## 4. SHOULD_FIX / NITS 处置

全部 15 条 SHOULD_FIX + 3 条 NITS 已处置（critic 第 1 轮）：回滚口径点名「分类器改动必须与 free 段同批撤销」（S1）｜后果章登记误触发面与被否备选（S2）｜交接前置条件改为可判的租约归属断言（S3）｜尝试次数与频率限额的落点钉在 marker 且**补偿不删文件**（S4）｜D11 补第二个读点（S5）｜`heartbeat_at` / 补偿结论 / `holders` 同步三处措辞订正（S6–S8）｜`parseConfig` 解析 `free` 段 + 组链产出段边界（S9）｜A6/A7 冲突用 A12 钉死（S10）｜「继承失效」改为条件化表述（S11）｜可观测性登记为探针缺口（S12）｜`host-write-inventory` 改四行（S13）｜分区写入口三条硬约束（S14）｜`handoff_depth` 措辞（S15）｜术语消歧（N1）｜锚点 1672（N3）｜`grantWindow`/`clearWindow` 措辞精确化（critic 复审 N2）｜「无副作用」限定为「无跨会话残留 + 不冻结」（critic 复审 N3）。

## 5. 遗留（backlog，不在本 change 范围）

| 项 | 为什么不在本 change | 建议落点 |
|---|---|---|
| 把本 ADR 的**分区写入函数**登记进 `ADR-role-session-identity` D2 的「写入口与字段所有权」表 | 该表属**已签批 ADR** ⇒ 改动需取代流程 | 另立 change（architect 决策）；本 ADR 已在 D7 写明该函数的三条硬约束 |
| `experimental.idle` 钩子在本机 v2.4.1 的运行时可用性 | 只能靠探针 | 实施期探针（规格 §2.6 F1） |
| 新会话首条 assistant 消息在插件侧的**可观测性**（含跨 server 实例） | 同上（`ADR-front-multi-backend` D11.3 同类前车之鉴） | 实施期探针（规格 §2.6 F6） |
| `session.prompt` 钩子抛错能否挡住入站 prompt | 同上 | 实施期探针（规格 §2.6 F7） |
| free 模型产出三段摘要的**成功率** | 免费档能力上限 | 实施期探针（规格 §2.6 F2–F3） |
| plan 侧会话不交接 | 用户已定范围（只给主会话 build） | 另立 change |

## 6. 遗留清扫（本次范围内）

- TODO / 半截实现 / 注释掉的代码 / 临时调试日志 / 被 skip 的测试 / 未替换的 mock：**无**（本次产物是三份新文档：ADR + 工作规格 + 本报告，未产生实现代码）。
- 三份文档内部一致性：审查中逐轮修掉 6 处互斥/不可满足表述 —— ① marker「清/不删」契约（统一为「释放持有者、文件保留、`attempts` 不归零 +1」）② `handoff_depth` 两次写分工 ③ C12 的 `!== "general"` 不可满足判据（改为「分区字段缺失」）④ D9 的「清 marker」漏改 ⑤ V3 摘要与 D8/C12 的判据对象不一致 ⑥ D12 的「释放」无实现落点（统一为「删除标记文件」）。
- 未闭合的**不可判判据**：无。判据全表（规格 §2 六组）每条都有明确形式：快照对比 / 动作序列 / 负例 / 静态断言 / 计数断言；仅 4 条明确标注为**探针缺口**（规格 §2.6 F1–F3、F6–F7 中的实测项），须如实登记成功率而非假装覆盖。

## 7. 当前状态与下一步

- ADR Status = **Proposed**（审查链闭合：oracle 2 轮 + critic 4 轮，最后一轮 `APPROVE_WITH_CONDITIONS` / 无 BLOCKER / `mergeable: yes`；SHOULD_FIX 与 NITS 已全部回填）。**待用户签批 `Accepted`**。
- 关联 change：`backlog: model-fallback-handoff-tier`（architect 不创建 openspec change；立项后由 planner 回填 AC 编号与 AC 映射）。
- **ADR 完成的标志**核对：① 四要素齐（元数据 / 背景与问题 / 决策 D1–D14 / 选项对比表 16 行 / 后果·代价 / Verification V1–V12 分组）✅ ② oracle + critic 双审完成、BLOCKER 全闭合并经复审验闭合 ✅ ③ Status 已由 Draft 转 **Proposed** ✅ ④ 关联 change 已登记（`backlog:` 占位）✅ ⑤ 审稿报告已落 `.rddf/reviews/model-fallback-handoff-arch-review.md`，且 ADR 元数据已写该指针 ✅
- 下一步（交用户）：签批 ⇒ Status 转 `Accepted`；或退回继续修订。

## 9. 收口回填（2026-12-15，architect）

立项与第一刀落地后对本 ADR 做的**两处回填**（都属 §4 收口动作，**不改变任何决策内容**）：

| # | 回填 | 依据 | 为何不重跑审查 |
|---|---|---|---|
| 1 | 元数据「关联 change」由 `backlog: model-fallback-handoff-tier` 占位改为**两刀**（`model-fallback-free-tier` 已归档 + `model-fallback-handoff-tier` planned）；新增「AC 映射」行（V1–V12 分组 ↔ 两刀的 AC 编号） | ADR 完成标志第 4 条（关联 change 落库或登记）＋ 该行原文自述「立项后回填」 | 决策面（D1–D14 / 选项对比表 / 后果 / Verification 判据）**逐字未动**；回填的是原文承诺「暂缺」的元数据 |
| 2 | 「已知边界」增一条 **`backlog: free-tier-stickiness-bound`**（free 档在**非交接会话**上的停留上界未定 ⇒ 成功切到免费档后会一直停在最弱模型） | verifier 第 1 轮 finding 的连带登记（该边界属**另一条决策**，不在本 ADR 的决策面） | 这是**登记**（把未决问题如实写进「已知边界」），不是把它写成已决 —— 与「把未决写成已决」正好相反 |

**未改**：D2 的「**按位置**（已经在 free 段里）」原文**本就正确** —— verifier 抓到的回归根因是**工作规格**把它代理成「当前模型 ∈ freeKeys」；订正落在规格（§2.1 增 A14）与实现，**不在 ADR**（无需 oracle 复审）。

**Status 仍为 `Proposed`**：`Accepted` 需用户签批。⚠ 如实记录一处流程偏差：第一刀的实施与归档发生在 ADR 仍为 `Proposed` 时（由用户指示推进），签批尚未完成 —— 待用户签批后本 ADR 才满足完成标志第 3 条的全部语义。
