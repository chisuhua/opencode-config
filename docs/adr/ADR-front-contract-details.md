# ADR-front-contract-details：front 用户级契约收口（token 版本字段 / D2 子项字段与校验 / 幂等与关联 ID 作用域）

## 元数据

| 字段 | 值 |
|---|---|
| Status | **Accepted**（2026-12-24 起草；oracle 审稿 + 闭合复审 APPROVE；critic arch 档 APPROVE_WITH_CONDITIONS 0 BLOCKER；2026-12-24 用户签批） |
| Date | 2026-12-24 |
| Author | architect |
| Parent | `docs/adr/ADR-front-user-interface-boundary.md`（D2/D3/D7；**部分修订**其 D3 幂等作用域句与 D2 子项校验强度，不改字段集原则）、`docs/adr/ADR-front-delegated-decision-authority.md`（D4 三类与「不可用」语义） |
| 修订（2026-12-27，消费面） | **`ADR-build-side-orchestration` D13.2 取代版本取值**：信封 `schema_version` 由 2 升 **3** 并新增可选 `delivery_evidence`（`1`/`2` ⇒ fail-closed；**V05 第三分句「本次不引入 D2 原则项之外的新字段」已被取代**）；本篇 D2 原则（必需字段集合 / 不可用语义（`null`，禁空串占位）/ fail-closed / token `v1` 形态 / 幂等与作用域键）**继续有效**。 |
| 机制归属（2026-12-27） | `lib/front-contract.ts` 自 `build-side-orchestration` D12 前置 1/2 起被 `lib/delegate-async.ts` / `lib/build-adapter.ts` 导入 ⇒ 属 **build/delegate 侧共享核心**（不再是 front 机制独占）：`front-user-interface-boundary` 的回滚面**不得删除该文件**（该清单已撤其 `delete`）；当前作为共享核心保留、**不由** front 清单删除；后续退役须由显式承接它的清单在 `delete` 中列明（当前 build 侧清单尚未列它）。 |
| 关联 change | `backlog: front-user-interface-boundary`（归档 change 遗留清扫第 4 项；实施批另立项，立项后回填 AC 编号） |
| AC 映射 | 待立项回填（V01–V09 为前瞻判据） |
| 审稿报告 | `.rddf/reviews/adr-front-contract-details-review.md` |
| 范围 | 收口 `ADR-front-user-interface-boundary` 遗留的三处未细化项：D7 纯传输 token 版本字段格式、D2 `decisions[]`/`needs_user_decision[]` 剩余字段命名与校验、D3 幂等键/`public_correlation_id` 作用域纯函数层。不改过渡期声明、不实现 build adapter、不改既有 Accepted ADR 正文 |
| 依据 | `docs/adr/ADR-front-user-interface-boundary.md` D2/D3/D7；`docs/front-user-interface-contract.md`（唯一权威命名处）；`.rddf/reviews/front-user-interface-boundary-verify.md` 遗留清扫第 4 项 |

## 背景与问题

`ADR-front-user-interface-boundary`（Accepted）已定出 D2 结果信封 / D3 通用任务控制协议 / D7 纯传输 token 的原则级契约；验收报告遗留清扫登记了三处未细化缺口，使实现与测试无法机械判定：

1. **D7 token 版本字段**：D7 要求纯传输 token「须有版本字段、≤256 字节、日志/展示截断 64 字符」；当前只校验字符集/长度/禁用子串，无版本字段格式 ⇒ 无法演进、无法对未知版本 fail-closed。
2. **D2 子项字段级校验**：`decisions[]` 只校验 `conclusion`/`actual_action`；`needs_user_decision[]` 只校验 `public_correlation_id`/`question`/`expires_at`；其余原则项（类别/依据/风险/可逆性/纠正入口/来源摘要、选项与代价、请求授权动作与范围）无字段名与校验。
3. **作用域实现**：契约声明幂等作用域 `(front_session_id, task_handle, idempotency_key?)`、`public_correlation_id` 唯一性范围 `(front_session_id, task_handle, public_correlation_id)`，但只有文档声明，无可判实现。

## 决策

**主决策**：收口上述三处未细化项；因**同一 schema_version 下可接受实例集合被收窄**（handle 形态、子项必填校验），信封 `schema_version` 由 `1` 升至 **`2`**（只升版本、不做字段结构重构；字段名沿用 D2 原则项的既有命名；⚠ 2026-12-27 消费面：该取值已被 D13.2 升为 **3** 并新增可选 `delivery_evidence`）；token 自身的格式版本独立为 `v1`（不随信封 `schema_version` 变化）。`lib/front-contract.ts` 保持**无状态**（只做校验/映射/键构造）；adapter 侧状态（幂等结果存储、待决注册表）另案归 build adapter change。

### D1 纯传输 token 版本字段（`task_handle`）

- **形态**：`task_handle = v<version>_<body>`；整串匹配 `^v[1-9][0-9]*_[A-Za-z0-9_-]{22,}$`，总字节数 ≤256（含前缀），仍满足全局字符集 `^[A-Za-z0-9_-]+$`。
  - `version`：十进制正整数、无前导零；当前支持集合 = `{1}`。
  - `body`：opaque 随机串，**≥22 字符**（base64url 22 字符 ≈132-bit 编码容量，覆盖 128-bit）；**实际 ≥128-bit 随机熵由 adapter 用 CSPRNG 签发保证**（regex 不能验证熵，属 adapter 判据）；无语义。
- **版本校验**：只接受当前支持版本；缺版本/未知版本/更高版本/前导零 ⇒ fail-closed（submit `rejected`；查询/控制 `unknown` 或 `rejected`），不得降级或无版本解释、不崩溃。
- **不透明性**：由 backend adapter 签发与校验；`body` 不承载用户可见正文 / 内部 artifact / 授权 / 安全判定；不得含禁用子串（`FORBIDDEN_HANDLE_TOKENS`，大小写不敏感）或内部概念；仅 adapter 内映射到任务 generation。
- **截断**：`truncateTokenForDisplay` 仅在**实际截断**时输出「前 63 码点 + `…`（U+2026）」（总 64 码点）；`…` 不在 handle 字符集 ⇒ 截断串**必然不能通过** `isOpaqueTaskHandle`。校验与查找必须用完整 token；日志/展示只用截断输出。
- **兼容性**：token `v1` 形态尚未上线（仓内无 adapter 实现）；随本 ADR 的 `schema_version=2` 一同生效；旧无版本前缀 handle 不再合法，既有测试夹具（`t_abc123`/`t_ok1` 等）随实施批更新。

### D2 `decisions[]` / `needs_user_decision[]` 字段命名与完整校验

通则：字段名 snake_case；未知字段忽略（同信封未知字段规则）；必需字段缺失/类型错/枚举非法 ⇒ fail-closed。**「不可用」语义**（承接 `ADR-front-delegated-decision-authority` D4「缺字段标不可用、不得补造」）：可不可用的字段**以 `null` 表示**（禁止用空串/占位文本冒充）；未标注可 `null` 的字段为 `null` ⇒ fail-closed。`schema_version` 升 `2`。（⚠ 2026-12-27 消费面：D13.2 已将该值升为 **3** 并新增可选 `delivery_evidence`；见 V05 修订）

**`decisions[]` 项**（全部必需，除 `source_summary` 见下）：

| 字段 | 类型 / 约束 | 说明 |
|---|---|---|
| `category` | enum：`front_autonomous` \| `upstream_adopted` \| `backend_independent`（不可 null） | 类别（D4 三类） |
| `conclusion` | string，非空（不可 null） | 结论 |
| `basis` | string 非空，或 `null`（不可用） | 依据 |
| `risk` | string（空串 = 无风险），或 `null`（不可用） | 风险 |
| `actual_action` | string 非空（不可 null） | 实际动作 |
| `reversibility` | enum：`reversible` \| `irreversible` \| `unknown`（`unknown` = 不可判/不可用） | 可逆性 |
| `correction_entry` | string（空串 = 无纠正入口），或 `null`（不可用） | 纠正入口 |
| `source_summary` | object；`front_autonomous` 可省略，`upstream_adopted`/`backend_independent` 必需 | 来源摘要 |

- `source_summary` 允许字段仅：`backend_alias`（string）、`task_handle`（非 null 时须符合 D1 形态）、`observed_at`（非 null 时须 RFC3339）、`correction_entry`（string）；每项可为 `null`（不可用）；其余字段忽略；非法值 ⇒ fail-closed。

**`needs_user_decision[]` 项**（全部必需）：

| 字段 | 类型 / 约束 | 说明 |
|---|---|---|
| `public_correlation_id` | string：1–128 字符、非空白、不含空白/控制字符 | 关联 ID |
| `question` | string，非空 | 问题 |
| `options` | array，≥1 项；每项 `{ label: string 非空, cost: string 非空 }` | 选项与代价 |
| `requested_action` | string，非空 | 请求授权的动作 |
| `requested_scope` | string，非空 | 请求授权的范围 |
| `expires_at` | RFC3339（必需） | 有效期 |

- 命名兼容：`options`/`requested_action` 与既有夹具一致；新增 `requested_scope`。`SCHEMA_VERSION` 同步升为 `2`（v1 信封 ⇒ `unknown_schema_version:1` fail-closed）。（⚠ 2026-12-27 消费面：D13.2 将其升为 **3**；v1/v2 均 fail-closed，错码带版本后缀；见 V05）

### D3 幂等键 / `public_correlation_id` 作用域（纯函数层）

- **对上位 D3 作用域句的部分修订**（登记在 Parent）：submit 返回 handle **之前**无法用 handle 入键 ⇒ 拆分 submit 与 control：
  - **submit 幂等** scope = `(front_session_id, idempotency_key)`；`submitIdempotencyScopeKey(frontSessionId, idempotencyKey)` = `JSON.stringify(["submit", frontSessionId, idempotencyKey])`；`idempotency_key` 缺省 ⇒ 返回 `null`（**不构造存储键、不承诺去重**）。
  - **control 幂等** scope = `(front_session_id, task_handle, action, idempotency_key)`；`controlIdempotencyScopeKey(frontSessionId, taskHandle, action, idempotencyKey)` = `JSON.stringify(["control", frontSessionId, taskHandle, action, idempotencyKey])`；`action` 限于 `status`/`suspend`/`cancel`（避免同 key 跨 action 共享结果）；缺 `idempotency_key` ⇒ 返回 `null`。
  - **关联查找键** `correlationLookupKey(frontSessionId, taskHandle, publicCorrelationId)` = `JSON.stringify([frontSessionId, taskHandle, publicCorrelationId])`；作用域命名键 `correlationScopeKey(frontSessionId, taskHandle)` = `JSON.stringify([frontSessionId, taskHandle])`；答复路由必须查完整查找键。
- **输入约束**：`front_session_id`/`task_handle` 非空且符合各自格式；`idempotency_key` / `public_correlation_id`：1–128 字符、非空白、不含空白/控制字符；非法 ⇒ fail-closed（不构造键 / 校验报错）。
- **语义分层**：
  - **本批（纯函数可判）**：键构造确定性且维度区分（缺 key ⇒ `null`；任一维度不同 ⇒ 键不同）；单信封内重复 `public_correlation_id` ⇒ fail-closed（`hasDuplicateCorrelationIds` 作用于同一 `correlationScopeKey`）；`validateDecisionReply` 的过期/重复/终态/已取消拒绝、`controlOutcomeForState` 等既有判据不变。
  - **adapter 另案（需状态；不在本 ADR 验收）**：同 scope key + 同请求指纹 ⇒ 返回首次结果；同 key 不同请求指纹 ⇒ 冲突拒绝（不覆盖/不共享首次结果）；幂等结果存储/清理；**task 级 `public_correlation_id` 唯一性**（同一 `(front_session_id, task_handle)` 任务生命周期内唯一，跨阶段信封、已答复/过期后不得复用，任务终态后失效；跨 session/task 允许复用）由 adapter 待决注册表落实；handle 归属/失效/过期校验。
- **无状态**：`lib/front-contract.ts` 不新增持久存储（幂等/待决状态属 adapter）。

### 回滚口径

- **实施批回滚**：回退 `docs/front-user-interface-contract.md`、`lib/front-contract.ts`、`tests/front-contract.test.ts`、`tests/front-boundary-guard.test.ts` 至实施前版本，并撤本 ADR + registry 条目。
- **schema_version=2 回滚（历史：v2→v1）**：恢复 `SCHEMA_VERSION=1` 及旧校验；若已有 v2 信封被持久化/消费，须先停止新 v2 生产并丢弃/隔离 v2 数据，不得双版本混读。
- **schema_version=3 回滚（2026-12-27，D13.2）**：回到 `SCHEMA_VERSION=2` 并去 `delivery_evidence`（须契约文档 / 校验器 / 生产者**三处同退**；见 `ADR-build-side-orchestration` D13.2 回滚点）；与上一条（v2→v1）**不可混用** —— 当前生效版本是 3。
- **token 形态回滚**：恢复无版本前缀校验与旧夹具；若已有 adapter 签发 `v1_` token，须先失效该批 handle 再回滚（不得混用两套格式）。
- **scope key 回滚**（若后续 adapter 已按其存储）：先停止新提交并丢弃旧键表（或整体清空对应存储），不得新旧键并存混查。当前仓内无 adapter 实现 ⇒ 本批回滚无持久数据影响。

## 选项对比表

| 方案 | 结论 | 理由 |
|---|---|---|
| **A. 信封 `schema_version` 升 2（只升版本；字段名/结构沿用，补完整校验 + token `v1` 形态）；scope key 纯函数；adapter 状态另案** | 采用 | 可接受实例集合已收窄（handle 形态/子项必填）⇒ 按规格「变更须升 schema_version」升版本；不做字段结构重构；无状态层可独立验收 |
| B. 保持 `schema_version=1`（声称发布前澄清） | 否决 | 可核实前提不成立/不可核实（无法证明无外部 v1 消费者或持久化数据），且与规格「变更须升 schema_version」冲突 |
| C. 升 v2 + 全量重构字段名/结构 | 否决 | 过度；字段名沿用既有命名即可，重构徒增漂移与迁移面 |
| D. token 版本改用旁字段 `task_handle_version` | 否决 | D3 传输面只有单串 opaque `task_handle`；旁字段增加传输面/漏传/双真源 |
| E. token 用可解码格式（JSON/base64 携带内部字段） | 否决 | 违背 D7 纯传输/opaque/无内部概念 |
| F. 在 front-contract 内建持久存储（幂等/待决注册表） | 否决 | 破坏无状态职责；持久状态与清理属 adapter（另案 build adapter change） |
| G. 本批不做 scope key/纯校验，全部留到 adapter 另案 | 否决 | 纯函数层可独立定义键与单信封判据（早定防漂移）；adapter 只承接状态部分 |

## 后果 / 代价

**正面**：三处遗留缺口闭合为可机械判定规则；token 可演进；D2 子项校验完整；作用域键确定且不碰撞；无状态分层清晰。

**负面 / 代价**：`schema_version` 升 2（消费者须同步）；既有测试夹具须更新（旧 handle 形态、`needItem` 补 `requested_scope`、decisions 补字段、截断期望改含 `…`、`SCHEMA_VERSION=2`）；adapter 侧幂等存储/待决注册表与 CSPRNG 签发属另案实现。

**风险**：文档/实现/测试未同批更新会漂移；截断串被误当校验/查找输入；token body 熵不足（adapter CSPRNG 义务，非 regex 可判）；task 级 correlation 唯一性在 adapter 另案落地前仅文档约束。

## Verification（可勾选验收判据，前瞻；仅纯函数层/文档层）

- [ ] V01 `task_handle` 形态 `^v[1-9][0-9]*_[A-Za-z0-9_-]{22,}$` 且总字节 ≤256；缺版本/未知版本/更高版本/前导零/body<22/字符集非法/禁用子串 ⇒ 校验失败（不崩溃）
- [ ] V02 `truncateTokenForDisplay`：≤64 码点原样返回；>64 码点 ⇒ 前 63 码点 + `…`（必不能通过 `isOpaqueTaskHandle`）
- [ ] V03 `decisions[]` 全字段校验：`category`/`conclusion`/`basis`/`risk`/`actual_action`/`reversibility`/`correction_entry`/`source_summary` 缺项/类型错/枚举非法/非法 null ⇒ fail-closed；`source_summary` 按类别必需（front_autonomous 可省）；四允许字段与 `task_handle`/`observed_at` 合法性校验
- [ ] V04 `needs_user_decision[]` 全字段校验：`public_correlation_id`（1–128/无空白控制符）、`question`、`options`（≥1 项，`label`/`cost` 非空）、`requested_action`、`requested_scope`、`expires_at` 缺项/非法 ⇒ fail-closed
- [ ] V05 **（2026-12-27 消费面修订；D13.2 取代）** `SCHEMA_VERSION === 3`（原 =2）；`schema_version:1` / `:2` 信封 ⇒ `unknown_schema_version:1` / `unknown_schema_version:2` fail-closed（错码带版本后缀，见 `lib/front-contract.ts`）；`delivery_evidence` 可选（`object | null`；缺省 = 不可用；非 `null` 时须为 plain object 且子字段合规、非法 fail-closed —— 细则同 `ADR-build-side-orchestration` V27②）；原第三分句「本次不引入 D2 原则项之外的新字段」**已被取代**
- [ ] V06 幂等键纯函数：submit/control scope key 与 correlation lookup/scope key 确定性；缺失 `idempotency_key` ⇒ `null`；维度（session/task/action/key）不同 ⇒ 键不同；输入非法 ⇒ fail-closed；同 key 跨 action 不共享键
- [ ] V07 单信封内重复 `public_correlation_id` ⇒ fail-closed；`correlationLookupKey` 完整构造（含 session+task+id）；`validateDecisionReply` 过期/重复/终态/已取消拒绝判据不变
- [ ] V08 文档/实现/测试同批更新：`docs/front-user-interface-contract.md`（含幂等作用域句修订）、`lib/front-contract.ts`、`tests/front-contract.test.ts`、`tests/front-boundary-guard.test.ts`（正向 + 负向用例；夹具同步）
- [ ] V09 回滚：按「回滚口径」可回退且无持久数据残留（当前无 adapter 实现）；若已有 v2 数据/`v1_` token/键表的场景按口径处置

> 另案（build adapter change 的 AC，不属本 ADR 验收）：同 key 同指纹重放返回首次结果、同 key 不同指纹冲突拒绝、幂等存储清理、task 级 correlation 待决注册表、adapter CSPRNG ≥128-bit 签发与 `v1_` token 查找。
