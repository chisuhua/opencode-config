# front 用户级界面契约规格（唯一权威命名处）

> 依据：`docs/adr/ADR-front-user-interface-boundary.md`（Accepted，D2/D3）。
> 本文件是**唯一权威命名处**（ADR D2 注：ADR 枚举为原则级字段集）；实现校验器：`lib/front-contract.ts`。
> 变更须升 `schema_version`。**信封是数据，不是授权。**

## 1. 用户级结果信封（D2）

`schema_version` 必备，当前 = `1`（未知版本 fail-closed）。未知字段忽略（不参与逻辑）。

| 字段 | 类型 | 必需 | 说明 |
|---|---|---|---|
| `schema_version` | number | 是 | `1`；未知/更高 ⇒ fail-closed |
| `user_outcome` | enum | 是 | `completed` \| `partial` \| `needs_user_decision` \| `failed` |
| `terminal` | boolean | 是 | 是否终态（`false`=阶段汇报） |
| `summary` | string | 是 | 面向用户结论摘要 |
| `decisions` | array | 是 | 决策摘要项（类别/结论/依据/风险/实际动作/可逆性/纠正入口/来源摘要；不含 build 内部 ID） |
| `open_questions` | string[] | 是 | 未决 |
| `risks` | string[] | 是 | 风险 |
| `needs_user_decision` | array | 是 | 见下 |
| `verification` | enum | 是 | `verified` \| `unverified` \| `unknown` \| `not_applicable` |
| `provenance` | enum | 是 | `backend_self_report` \| `host_observed`（`host_observed` 仅 host/插件可写） |
| `observed_at` | RFC3339 | 是 | 观测时刻；缺失/非法 ⇒ 失效呈现（不得静默当有效） |
| `as_of` | RFC3339 | 否 | 数据截止时刻；存在则须合法 |

`needs_user_decision[]` 项：`public_correlation_id`（唯一性范围 `(front_session_id, task_handle, public_correlation_id)`）、`question`、选项与代价、请求授权动作/范围、`expires_at`（RFC3339，必需）。

**枚举冲突（fail-closed）**：
- `terminal=true` 且 `needs_user_decision` 非空 ⇒ 冲突；
- `user_outcome=needs_user_decision` 且 `needs_user_decision` 为空 ⇒ 冲突；
- `verification=not_applicable` 且 `user_outcome ∈ {completed, partial}` ⇒ 冲突。

**答复通道**：仅用户直接消息正文（`question` 工具返回不生效）；过期/重复/终态/已取消 ⇒ 拒绝且不执行；答复不构成宽授权。

## 2. 通用任务控制协议（D3）

- **提交结果**：`accepted`（立即带 opaque `task_handle`）| `rejected`（容量/不可受理，**无 handle、不排队**，带 `reason`）。
- **状态**：`accepted` | `running` | `suspended` | `terminal` | `unknown`。
- **控制**（`status` / `suspend` / `cancel`）结果：`accepted` | `succeeded` | `rejected` | `unsupported` | `unknown`
  （`partial` 仅聚合场景，沿用 `ADR-front-multi-backend` D5 worst-of，不在控制结果枚举内）。
- **`task_handle`**：opaque；由 backend adapter 签发；不含 build 概念/路径/内部 ID；`^[A-Za-z0-9_-]+$`，≤256 字节，日志/展示截断 64 字符。（禁用子串判定归实现：`lib/front-contract.ts` 的 `FORBIDDEN_HANDLE_TOKENS`；展示截断：`truncateTokenForDisplay`）
- 幂等、能力协商（`unsupported` 不得伪装成功）、终态后重复控制幂等、陈旧 ⇒ `unknown`。
- **幂等键/归属失效（本批最小规范）**：提交/控制的幂等作用域 = `(front_session_id, task_handle, idempotency_key?)`；同一键重复请求返回同一结果；`task_handle` 归属与失效由 backend adapter 定义并由 adapter 校验（过期/伪造/跨会话 ⇒ `unknown`/`rejected`，不崩溃）；未细化的编排内语义显式延至 build 编排 ADR。
- **`as_of`**：可选（缺省表示同 `observed_at`）；`observed_at` 必需；缺失/非法 ⇒ 失效呈现（不得静默当有效）。
- **陈旧**：`observed_at` 超过 adapter 阈值 ⇒ 状态 `unknown`（无阈值配置时同样报 `unknown`）；`partial cancel` 映射控制结果 `unknown`（不伪装成功）。
- **librarian 残留披露**：`librarian` 的绝对路径读取残留按 `ADR-front-knowledge-capability` 原样披露，本契约不新增。

## 3. 旧 → 新映射（D3.7）

| 旧 | 新 |
|---|---|
| `succeeded` + `verified` | `user_outcome=completed`, `verification=verified` |
| `unverified` / `no_work_evidence` | `user_outcome=partial`, `verification=unverified`（继承「不得当完成 / 不得断言没有产出」措辞义务） |
| `unknown` / 读失败 | `verification=unknown` |
| `failed` | `user_outcome=failed` |
| `busy` | 提交被拒（`submit result=rejected`，无 handle） |
