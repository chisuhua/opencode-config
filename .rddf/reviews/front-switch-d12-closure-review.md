# 审稿记录：D12 收口（AC 逐条证据 / readiness §8）

- **日期**：2026-12-27
- **角色**：architect（`role.json` session 分区 `architect`）
- **产物**：`.rddf/reviews/front-switch-readiness.md` §8（D12 收口 AC 逐条证据与未达标清单）+ §2 F-5 / §4.4 / §4.5 / §5 的过期标注与同步
- **审查域 / profile**：`arch`（readiness 证据稿；`.rddf/reviews/` 属架构审稿留档面）
- **审查链**：oracle 首审 **REJECT** → 按诚实三态重写 §8 → oracle 窄复审 **判定: APPROVE**（仅批准证据稿如实，**不**批准 AC/V 勾选或 D12 readiness 通过）→ **critic 第 4 轮（用户已批准）待用户对 §8.4 裁决后执行**
- **oracle 会话**：`ses_d484b0a9effeG3pnPrD3LIJdWv`（首审 + 窄复审）

## oracle 首审（REJECT）主要 finding 与处置（已闭合，窄复审确认）

| # | finding 摘要 | 处置 |
|---|---|---|
| 1 | §8 过度声称：AC-1..AC-10 多数写「有证据」与顶部「不宣称 readiness」自相矛盾 | §8.2 改**三态**（有证据 / 证据不足 / 未达标）；头行 + 更新注记改为「现行状态不满足 D12 切换门槛；本轮不请求 readiness 达标签批」 |
| 2 | AC-6 顺序不成立 + 引错签批 commit（`5841496` 非 2026-12-24 签批提交；`f1efb58` 切面早于完整 AC-1/AC-9；`5f04c6b` 只 4 篇 ≠ D10 全矩阵） | AC-6 判「未达标（顺序偏离）+ 待用户裁定」；纠正 commit 引用；区分 Task 7（4 篇）与 D10 全矩阵 |
| 3 | AC-7：单清单回滚不恢复 `prompts/front.md`/`prompts/plan.md`（回滚后 prompt/runtime 错位）、还原能发现该错位的守卫；「活跃写入者未排空不得回滚」无测试/机制 | AC-7 判「未证实达标，暂不勾」并登记缺口（引 rollback README `:182`、`build-side-orchestration.json:20-240/207-209/227-234/242-249`） |
| 4 | AC-1 还有：同步 `delegate` 未接 D2 信封（B2 保留）；取消分支 D2 映射与 D6 冲突（`partial/unknown` vs `failed/unknown`）；`unverified` 询问义务未在信封闭环；`validateProvenanceWrite` 零调用点 | AC-1 判「未达标（需口径裁定）」并逐条登记；正面（provenance 硬编码 `backend_self_report`）如实写入 |
| 5 | V02/V04/V20/V21 把「异步 4 工具」写成全 front 字面：`prompts/front.md` 仍教同步面选 `role_class`（棘轮允许 5 次）、`delegate` 仍暴露 `role_class`/无 `idempotency_key`、`mapRoleClassFailure` 未接线 | §8.3 V 表改「已证范围 / 未证或未满足子项」两栏；B2 保留是否构成对 AC/V 的正式收窄 → 列为用户裁决项（不默认豁免） |
| 6 | AC-5 / AC-3 代理与恒真用例（`claimSlot` 代「旧 dispatch」、未执行 rollback、`mapStopControlResult` 常量 + 未调 cancel、`interrupted` 传答案）；AC-2 的「AC1–AC12」指代失准、缺三入口；V23 持久化缺评估 §10 最小判别集；V26 缺并发/force 负向/上游残留登记；V27 缺 resume 零工作/超时上界/字段校验引用 | §8.2 / §8.3 逐条按「证据不足（暂不勾）」+ 缺口细节登记；§8.4 B 清单 |
| 7 | 漏登 V25/AC-10 的 G1/G2 7 条 `proving` 无新 `last_drill` + G1 互锁①待裁；AC-9 范围写窄（缺 build↔build 同构、D9:114 真实 adapter 六类 V07 场景；`front-boundary-guard` 是 test double） | §8.4 补登；AC-9 范围写全；AC-4 注明 test double 边界 |
| 8 | V24 逐项追溯字段不齐（缺实现函数/commit/正负向）；基线写「工作树 = 5f04c6b」忽略未提交已跟踪文件 | §8.1 改「HEAD `5f04c6b` + 未提交已跟踪文件（`model-fallback.json`、`task-4-idempotency-persistence-decision.md`）」；V24 行如实写链条不全 |
| 9 | 旧标签/过期行：§4.4 `:134-136`/`:151`、§4.5 cancel 语义变化行、F-5 commit 列与 `b51ad31` | F-5 commit 改为 `d620369` / `f1efb58`；旧行加「⚠ 已过期」改写；`b51ad31` 删除 |

## oracle 窄复审结论

`判定: APPROVE` —— 上一轮 REJECT 的 finding 已闭合（§8 三态表 / §8.4 清单 / 5 条裁决项如实）；APPROVE **仅批准证据稿如实**，**不批准任何 AC/V 勾选或 D12 readiness 通过**。

窄复审的 4 条可选清理已顺手并入：AC-9 单列为 §8.4 C 类；删 `b51ad31`；旧标签收窄为「Task 7（D13.1/D13.2 4 篇）」并把审稿顺序对齐为「用户 §8.4 裁决 →（必要时真源修订）→ oracle 窄复审 → critic 第 4 轮 → 用户签批」；改正 V27 交叉编号为 ①③④⑤ 并补 oracle 窄复审步骤。

## 当前状态（不夸大）

- **D12 收口未完成**：§8 证据稿不满足 D12 切换门槛 —— **不请求「D12 readiness 达标签批」**。
- 待用户对 §8.4 的 5 条裁决：① B2 是否构成对 AC-1 / V02 / V04 / V20 / V21 全 front 字面的正式收窄；② `f1efb58` 顺序偏离是追认还是纠偏；③ D12 本轮收口的定义与 AC-9 是否移出切换门槛；④ `pipeline_check` 无旧行为可对等 ⇒ N/A / 另案 / 继续阻塞；⑤ V25/AC-10 的 G1/G2 `proving` 例外是否接受。
- 用户裁决后：若涉收窄口径或调门槛 ⇒ 先由有写权角色改 ADR / `openspec` 真源 → oracle 窄复审 → **critic 第 4 轮（用户已批准）** → 用户签批。
- 实现/补测/回滚缺口与状态同步（proposal AC、tasks.md、`task-handle-mapping-persistence` AC、`design.md:14`）→ 另交 builder / planner（§8.5）。
