# front 用户级界面契约规格（唯一权威命名处）

> 依据：`docs/adr/ADR-front-user-interface-boundary.md`（Accepted，D2/D3）、`docs/adr/ADR-front-contract-details.md`（token 版本字段 / D2 子项字段与校验 / 幂等与关联 ID 作用域）。
> 本文件是**唯一权威命名处**（ADR D2 注：ADR 枚举为原则级字段集）；实现校验器：`lib/front-contract.ts`。
> 变更须升 `schema_version`。**信封是数据，不是授权。**

## 1. 用户级结果信封（D2）

`schema_version` 必备，当前 = `2`（未知版本 fail-closed；`1` 旧信封同样 fail-closed）。未知字段忽略（不参与逻辑）。

| 字段 | 类型 | 必需 | 说明 |
|---|---|---|---|
| `schema_version` | number | 是 | `2`；未知/更高 ⇒ fail-closed |
| `user_outcome` | enum | 是 | `completed` \| `partial` \| `needs_user_decision` \| `failed` |
| `terminal` | boolean | 是 | 是否终态（`false`=阶段汇报） |
| `summary` | string | 是 | 面向用户结论摘要 |
| `decisions` | array | 是 | 决策摘要项（字段见下；不含 build 内部 ID） |
| `open_questions` | string[] | 是 | 未决 |
| `risks` | string[] | 是 | 风险 |
| `needs_user_decision` | array | 是 | 见下 |
| `verification` | enum | 是 | `verified` \| `unverified` \| `unknown` \| `not_applicable` |
| `provenance` | enum | 是 | `backend_self_report` \| `host_observed`（`host_observed` 仅 host/插件可写） |
| `observed_at` | RFC3339 | 是 | 观测时刻；缺失/非法 ⇒ 失效呈现（不得静默当有效） |
| `as_of` | RFC3339 | 否 | 数据截止时刻；存在则须合法 |

**「不可用」语义**：可不可用的字段以 `null` 表示（禁止空串/占位文本冒充）；未标注可 `null` 的字段为 `null` ⇒ fail-closed。

### 1.1 `decisions[]` 项

| 字段 | 类型 / 约束 | 说明 |
|---|---|---|
| `category` | enum：`front_autonomous` \| `upstream_adopted` \| `backend_independent`（不可 null） | 类别（`ADR-front-delegated-decision-authority` D4 三类） |
| `conclusion` | string 非空（不可 null） | 结论 |
| `basis` | string 非空，或 `null`（不可用） | 依据 |
| `risk` | string（空串 = 无风险），或 `null`（不可用） | 风险 |
| `actual_action` | string 非空（不可 null） | 实际动作 |
| `reversibility` | enum：`reversible` \| `irreversible` \| `unknown`（`unknown` = 不可判/不可用） | 可逆性 |
| `correction_entry` | string（空串 = 无纠正入口），或 `null`（不可用） | 纠正入口 |
| `source_summary` | object；`front_autonomous` 可省略，`upstream_adopted`/`backend_independent` 必需 | 来源摘要 |

`source_summary` 允许字段仅：`backend_alias`（string）、`task_handle`（非 null 时须符合 D3 token 形态）、`observed_at`（非 null 时须 RFC3339）、`correction_entry`（string）；每项可为 `null`（不可用）；其余字段忽略。

### 1.2 `needs_user_decision[]` 项

| 字段 | 类型 / 约束 | 说明 |
|---|---|---|
| `public_correlation_id` | string：1–128 字符、非空白、不含空白/控制字符 | 关联 ID（唯一性范围见 §2） |
| `question` | string 非空 | 问题 |
| `options` | array，≥1 项；每项 `{ label: string 非空, cost: string 非空 }` | 选项与代价 |
| `requested_action` | string 非空 | 请求授权的动作 |
| `requested_scope` | string 非空 | 请求授权的范围 |
| `expires_at` | RFC3339（必需） | 有效期 |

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
- **`task_handle`**：opaque 纯传输 token，由 backend adapter 签发/校验；格式 `v<version>_<body>`，整串匹配 `^v[1-9][0-9]*_[A-Za-z0-9_-]{22,}$`，总字节 ≤256（含前缀），仍满足全局字符集 `^[A-Za-z0-9_-]+$`。
  - `version`：十进制正整数、无前导零；当前支持集合 `{1}`（未知/更高版本 ⇒ fail-closed，不崩溃）。
  - `body`：≥22 字符；实际 ≥128-bit 随机熵由 adapter 用 CSPRNG 签发保证（regex 不验证熵）；无语义，不含 build 概念/路径/内部 ID。
  - 禁用子串判定归实现：`lib/front-contract.ts` 的 `FORBIDDEN_HANDLE_TOKENS`。
  - 日志/展示截断 64 码点（`truncateTokenForDisplay`）：仅在实际截断时输出「前 63 码点 + `…`」⇒ 截断串必不能通过校验；校验/查找须用完整 token。
- 幂等、能力协商（`unsupported` 不得伪装成功）、终态后重复控制幂等、陈旧 ⇒ `unknown`。
- **幂等键 / 归属失效**（`ADR-front-contract-details` D3）：
  - **submit 幂等作用域** = `(front_session_id, idempotency_key)`（submit 返回 handle 之前不能用 handle 入键）；`submitIdempotencyScopeKey(frontSessionId, idempotencyKey)` = `JSON.stringify(["submit", frontSessionId, idempotencyKey])`；缺 `idempotency_key` ⇒ `null`（不构造存储键、不承诺去重）。
  - **control 幂等作用域** = `(front_session_id, task_handle, action, idempotency_key)`；`controlIdempotencyScopeKey(...)` = `JSON.stringify(["control", frontSessionId, taskHandle, action, idempotencyKey])`；`action ∈ {status, suspend, cancel}`；缺 `idempotency_key` ⇒ `null`。
  - **输入约束**：`idempotency_key` 1–128 字符、非空白、不含空白/控制字符；非法 ⇒ fail-closed。
  - **同一 scope key 同请求指纹**（adapter 负责，另案）：重复请求返回首次结果；同 key 不同指纹 ⇒ 冲突拒绝（不覆盖/不共享首次结果）。
  - **`public_correlation_id` 唯一性**：同一 `(front_session_id, task_handle)` 任务生命周期内唯一（跨阶段信封、已答复/过期后不得复用，任务终态后失效）；跨 session/task 允许复用。查找键 `correlationLookupKey(frontSessionId, taskHandle, publicCorrelationId)` = `JSON.stringify([frontSessionId, taskHandle, publicCorrelationId])`；作用域命名键 `correlationScopeKey(frontSessionId, taskHandle)` = `JSON.stringify([frontSessionId, taskHandle])`。单信封内重复由纯函数判据检出；task 级注册表由 adapter 负责（另案）。
  - `task_handle` 归属与失效由 backend adapter 定义并由 adapter 校验（过期/伪造/跨会话 ⇒ `unknown`/`rejected`，不崩溃）。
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
