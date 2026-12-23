---
状态: "✅ **已完成并归档**（2026-12-23 归档） · 原记录：已立项（rdd-builder P0 approved）"
优先级: P1
revision_count: 0
---

# front-user-interface-boundary — front 的用户界面边界（只持用户级契约；工程编排与业务知识归后端）

> 5 段草稿（Why / What Changes / Acceptance / Capabilities / Impact）。planner 产出（**内置流程**：增强层已装但 `rdd-planner` 前置 #1 `.arch-handoff.json` 缺失；`add-improve` HARD-GATE 要求 `**主题**` 匹配 `.rddf/roadmap/` 的 `主题:` 行，本仓无该行 ⇒ gate 不可满足）。
> 决策依据：`docs/adr/ADR-front-user-interface-boundary.md`（**Accepted**，2026-12-23 用户签批；原则 ADR；审稿 `.rddf/reviews/adr-front-user-interface-boundary-review.md`）
> 关联 change：`backlog: front-user-interface-boundary`

## metis 结论（2026-12-23，planner 侧固定审稿人；1 轮）

> 载体：planner 写集不含 `.rddf/reviews/` ⇒ 结论落本文件头部。
- 关键隐藏意图：本批是**原则 ADR 的目标态契约 + 可判守卫**，**过渡期不切 front、不删旧路径、不改旧 ADR 正文**；V01/V09 只能作用于新增/规格面 + 现有耦合允许清单快照（只减不增），否则与过渡期声明/D3.6 登记面/D4.2 §4.1 保留冲突。
- 采纳（已并入补充判据）：过渡期声明回正 + V01/V09 作用域限定；本批范围与不做/另案写清；被引用但未定义产物（规格文档/校验器/网关/mock/接入最小清单）逐一定名落路径；受限 planning profile 定义 + `kindOfAgent` 隐患 + 建议独立小批；D2/D3/D5/D7 的 fidelity 细节进 AC；V06/V10 人工留档化；回滚/registry 与既有清单锚点刷新；精确治理面清单（按 governance-paths.json）；依赖顺序 + handoff 登记（已完成）。
- 未采纳/另案（登记）：把 plan 白名单独立小批（建议，交 builder 裁量）；V07 真 build adapter 部分延至 switch 批（用 build-side test double + mock 先验）。

## Why

`front` 是面向用户的助手接口，但此前 ADR 链（`ADR-front-multi-backend` → `ADR-front-engineering-pipeline-handoff` 含 D6–D9 → `ADR-front-pipeline-orchestration`）把 **build 内部协议与编排知识上移到了 front**：`RESULT`/`manifest`/`input_refs`/决策 ID/`result_sha256`/可消费排除项、`run_id`/节点/`supersedes`/`pipeline_check`、`role_class`/单槽/worktree、汇报回指 `node_id/decision_id/version`。

后果：用户接口随 build 内部变动而不稳定；无法接入非 build agent；工程/业务知识错位（应归 build 自生）。要解决的问题：定 front 与**任意后端**的稳定用户级边界，把 build 内部协议与编排下沉回 build 侧；同时按用户口径保留 front 的**通用任务控制**（status/suspend/cancel）与**只读知识能力**（explore/oracle/metis/critic + 可 delegate plan session）。

## What Changes

- **D1 分层职责**：front 只持用户级契约；backend 持领域/工程编排、内部协议、业务知识、adapter。
- **D2 用户级结果信封**（front↔任意 backend 唯一汇报契约）：`schema_version` 必备；`user_outcome`（completed/partial/needs_user_decision/failed）、`terminal`、`summary`、`decisions[]`（三类+依据/风险/动作/可逆性/纠正入口/来源摘要）、`open_questions[]`/`risks[]`、`needs_user_decision[]`（`public_correlation_id`/选项代价/授权范围/`expires_at`；答复仅用户直接消息正文；过期/重复/终态/已取消拒绝）、`verification`、`provenance`、`observed_at`/`as_of`；**信封是数据不是授权**。
- **D3 通用任务控制协议**（与信封分开）：提交返回 `accepted`（即带 opaque `task_handle`）或 `rejected`（容量不可受理、无 handle、不排队）；状态枚举；控制结果枚举；幂等/句柄归属失效/能力协商/陈旧；**adapter 在 backend 侧**、front 侧插件做协议网关且**仍持登记/审计职责**（pair/ledger 单写者、锁不变）；既有 `delegate`=submit+wait、`dispatch`=submit 映射。
- **D4 front 保留能力**：通用任务控制（用户可见三动作）；只读知识 explore/oracle/metis/critic/**librarian** + **可 delegate plan session**（受限：brief 不得含 `plan_ref`/派发 build 授权）；用途不变式；对 `ADR-front-knowledge-capability` D4 白名单部分取代。
- **D5 下沉 + strangler**：阻断依赖 = build 侧编排 ADR；迁移顺序 build adapter 功能对等→双协议 contract test→front 切换→逐份取代；**跨 adapter 工作树级互斥**（共享 worktree lease）；**不裁定 build 内部编排形态**（build↔build vs 角色 subagent 同构结果）。
- **D6 受影响 ADR 影响矩阵**（逐项含落点）；**D7** 不引入通用 opaque payload（仅纯传输 token，数值化上限）；**D8** 明确不做（通用工作流引擎/DAG/持久 run 状态机/任意并行聚合/其它 adapter/改 grants·auto_switch_window·commit 门/不可逆动作授权）；**D9** 回滚口径。
- 载体：实现批（checker/工具/测试/协议网关）+ 治理面（`prompts/front.md`、`opencode.jsonc`、`docs/front-delegate-architecture.md`、`lib/delegate-core.ts` ALLOWED_AGENTS、守卫测试 — 由 architect 写或授权）。

## Acceptance

- [ ] V01 front **依赖面**（**本批判据只作用于新增/规格面；现有耦合用「允许清单快照 + 只减不增」棘轮，闭集词表 + import 边界**）：新增/规格面不依赖 build 内部协议（RESULT/manifest/input_refs/decision_id/result_sha256/supersedes/run_id/role_class、工程 brief、状态扫描等）；pair/ledger 登记面属宿主审计面、非 build 业务依赖（D3.6 保留）
- [ ] V02 信封含 `schema_version` + 必需字段（user_outcome/terminal/summary/verification/provenance/observed_at/decisions/open_questions/risks/needs_user_decision）；缺字段/枚举冲突 fail-closed 表 + 用例；未知字段忽略
- [ ] V03 D3 控制协议：submit 返回 accepted（即带 handle）或 rejected（容量不可受理、无 handle、不排队）；状态/控制枚举；幂等/句柄归属失效/能力协商/终态后重复控制；**槽占满二次 submit ⇒ rejected** 用例
- [ ] V04 front 通用任务控制=用户可见能力、语义后端无关；过渡期按旧 ADR 呈现
- [ ] V05 front 可调 explore/oracle/metis/critic + librarian + delegate plan；用途不变式；白名单部分取代落点（`lib/delegate-core.ts` ALLOWED_AGENTS、`opencode.jsonc`、`prompts/front.md`、knowledge-capability 断言）同步断言
- [ ] V06（交接条件；机判：ADR 文件存在 + Status Accepted + 含 D5 最小承接项标题；留档路径 `.rddf/reviews/` 或交接记录，签署人 architect）build 侧编排 ADR 存在且覆盖 D5 最小承接项（用户任务编译/执行通道、run/DAG 所有权、单槽/worktree/role_class、跨 adapter 工作树级互斥、停机/取消、交付证据→信封映射、登记/审计面归属）
- [ ] V07 **双后端 behavior test**（真 build adapter 尚不存在时用 **build-side test double + 非 build mock**，声明于 tasks；真 adapter 部分延至 switch 批）：跑同一 front，覆盖 不支持 suspend / 部分 cancel（映射控制结果枚举）/ 状态陈旧 / unverified 完成 / 授权答复过期 / 恶意扩展字段（含指令注入）；front 仅按协议字段（state/control result/capabilities）分支，不按 backend 名/kind/旧 reason 字符串特判
- [ ] V08 D6 影响矩阵逐条登记落点（含补齐项），无静默遗留
- [ ] V09 授权/汇报去 build 耦合（task_handle + 用户级决策摘要；不再 node_id/decision_id/version、role_class、dispatch_id、goal_key）
- [ ] V10（人工抽检，不进 CI）无 build 内部知识泄漏进 front prompt/能力设计
- [ ] V11 信封不含通用 opaque payload；仅纯传输 token（版本/≤256B/截断 64）；私有产物留后端
- [ ] V12 回归：四分类路由 + 结果真实性/新鲜度/unknown/unsupported 用户呈现一致；`front→plan→build` 边界测试（brief 无 plan_ref/禁止派 build）
- [ ] V13 授权答复闭环：`public_correlation_id` 唯一性、过期/重复/终态/已取消 ⇒ 拒绝；答复不构成宽授权
- [ ] V14 端到端往返用例：请求→submit(handle)→阶段汇报→needs_user_decision→答复→终态信封→一致呈现；含「信封内恶意授权文本不生效」反向用例
- [ ] 治理面 AC：列触碰治理面文件 + 写者 + oracle→critic 审稿留档 + 守卫更新
- [ ] 回滚面 / registry：新增 rollback 清单/条目 + 补登记新 ADR（否则 M1 红）；受影响 ADR 的修订/取代清单逐条登记
- [ ] 负向回归：过渡期旧 ADR 仍行为真源；不重开 multi-backend/stop-*/commit 验证门；不做不可逆授权
- [ ] 过渡期声明：切换点 = build 侧编排 ADR 签批 **且** adapter 功能对等 + 双协议 contract test 通过；本批不授权移除/绕过旧路径；同步修 V01/V09 作用域
- [ ] 本批范围/不做/另案（明确）：不做「实现 build adapter / 切 front / 改旧 ADR 正文 / 改 ledger·pair schema / 裁定 build 编排 / 其它 adapter」；载体逐个落路径（规格文档[唯一权威命名处] / 校验器 / 协议网关[无状态 validate+透传] / mock / 测试）
- [ ] D3.7 全映射表 AC：`succeeded∧verified→completed/verified`；`unverified/no_work_evidence→partial/unverified`（继承 delivery-evidence 呈现措辞义务）；`unknown→verification=unknown`；`failed→failed`；`busy→submit rejected(no handle)`
- [ ] D3.6 登记/审计回归：pair/ledger 单写者、`.role.lock` 不变、网关透传并存
- [ ] D2 细节 AC：verification/provenance 枚举；`host_observed` 仅 host/插件写、backend 自报无效（降级/拒绝行为）；observed_at/as_of 缺失·非法⇒失效呈现不得静默当有效；未知字段忽略不参与逻辑；`schema_version` 变更须升；`decisions[]` 结论/实际动作；`needs_user_decision[]` 问题与 `public_correlation_id` 唯一性范围 `(front_session_id, task_handle, public_correlation_id)`
- [ ] V02 枚举冲突成对用例：terminal×user_outcome（如 terminal=true ∧ needs_user_decision 非空）、verification×user_outcome、缺数组 vs 空数组
- [ ] D7 token 负向：不含用户可见正文/内部 artifact/授权/安全判定；adapter 签发+校验；>256B 拒绝；日志/展示截断 64 断言
- [ ] D4.2 用途不变式五具体项（不得 join gate/重试/调度/角色选择/授权）+ §4.1 过渡期保留、目标态由 D3 status 取代；librarian 旧绝对路径残留按原样披露、不新增
- [ ] D4.3 受限 planning profile：agent id/kind（含 `kindOfAgent` 现为 knowledge 的隐患）/scope·grants/权限面/禁止 delegate build 的结构性强制（权限层 deny）/resume·ledger 语义；对抗用例（自然语言 brief 要求「顺便派 build」）；建议把 plan 白名单独立小批（登记牵连：`lib/delegate-core.ts:450 kindOfAgent`、`tests/delegate-core.test.ts:482,495`、`tests/config-guards.test.ts`、`.rddf/rollback/delegate-knowledge-delivery.json` 锚点）
- [ ] D6 矩阵落点唯一载体（如 new change design.md 引用 ADR D6）+ 有人核对；V08 落点化
- [ ] 回滚/registry 可执行：本 ADR 未实现机制时以 `declared`/合法豁免登记（消除 M1 红）；本批落机制代码则建 manifest 走 drill PASS 回填；枚举并刷新被改动的既有 rollback 清单锚点（`prompts/front.md`、`lib/delegate-core.ts`、`opencode.jsonc`、`docs/front-delegate-architecture.md` 对应清单）；新增文件同批进 `tests/config-guards.test.ts` 新增文件闸门与清单 `delete[]`
- [ ] 治理面精确清单（按 `.rddf/config/governance-paths.json`）：`prompts/front.md`、`opencode.jsonc`、新增 `scripts/*` 时 `scripts/`、`tests/config-guards.test.ts` 等 + 写者 + oracle→critic 留档；`lib/delegate-core.ts`、`docs/front-delegate-architecture.md` 标为机制面/消费文档而非治理面
- [ ] V10 人工留档化：证据文件路径 + 检查清单 + 签署人（抽检记录 + 棘轮守卫）
- [ ] 依赖/顺序：与 pending 三 changes（handoff-revision-2 / delegated-decision-authority / pipeline-orchestration）共享写集关系/顺序写明；本 improvement 已在 `.planner-handoff.json` 登记
- [ ] 协议未定处最小期望：幂等键/作用域、`as_of` 必填性、陈旧阈值缺失⇒unknown、partial cancel 控件结果、答复匹配规则、handle 归属失效（本批最小规范或显式延至 build 编排 ADR）
- [ ] AC 分类标注：每条注明「CI 可判 / 人工留档 / 延至 switch 批」；去掉开放「等」枚举

## Capabilities

### MUST / MUST NOT

- **MUST**：front 只持用户级契约；两协议面分列；信封含 `schema_version` + 信任/证据字段；`accepted/rejected` 提交语义；adapter 在 backend 侧而登记/审计仍在 front 插件；strangler 迁移。
- **MUST NOT**：不把 build 内部协议/编排/角色/槽位留在 front 契约；不引入通用 opaque payload；不做通用工作流引擎/DAG/持久 run 状态机/任意并行聚合；不改 grants/auto_switch_window/commit 门；不做不可逆授权；不裁定 build 内部编排形态。

## Impact

- **正面**：用户接口稳定、后端可替换、业务知识归 build 侧、非 build agent 可用同两协议接入。
- **负面/代价**：多份 Accepted ADR 需修订/取代（迁移面大）；两协议 schema 需规格化版本化；build 需实现 adapter（功能对等 + 证据→信封映射）。
- **风险**：迁移期双轨不一致窗口；信封字段过窄/过宽；front 只读知识/plan 服务与 backend 自持知识边界需持续守；opaque token 放松会变旁路。
- **依赖/前置**：build 侧编排 ADR（新）为阻断迁移承接；治理面文件须 architect 批；rollback registry 补新 ADR（否则基线 M1 红）。与 pending 三 changes（handoff-revision-2 / delegated-decision-authority / pipeline-orchestration）共享写集，建议串行/明确 rebase。

## 未决 / 另案 / 不做

- **另案**：旧 ADR 正文修订/取代（D6 逐条）；build 侧编排 ADR；目标态登记面是否迁移；plan 白名单独立小批（metis 建议）。
- **本批不做**：实现 build adapter / 切 front / 改 ledger·pair schema / 裁定 build 内部编排形态 / 其它 adapter / 通用工作流引擎·DAG·持久 run 状态机 / 改 grants·auto_switch_window·commit 验证门 / 不可逆动作授权。
- **本 ADR 不裁定**：build 内部编排形态（build↔build vs 角色 subagent），只要求对 front 双协议面同构。

## Feedback
