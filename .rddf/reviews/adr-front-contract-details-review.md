# 审稿记录：ADR-front-contract-details

> 对象：`docs/adr/ADR-front-contract-details.md`（Draft → Proposed）
> 日期：2026-12-24 起草 / 审稿收口
> 角色：architect（主会话，授权窗口内切角色）
> 审查者：oracle（第 1 轮 REJECT → 修订 → 闭合复审 APPROVE）→ critic（arch 档，APPROVE_WITH_CONDITIONS，0 BLOCKER）
> 依据：`docs/adr/ADR-front-user-interface-boundary.md` D2/D3/D7；`docs/adr/ADR-front-delegated-decision-authority.md` D4；`docs/front-user-interface-contract.md`（唯一权威命名处）；`.rddf/reviews/front-user-interface-boundary-verify.md` 遗留清扫第 4 项
> 意图陈述：解决 front 契约遗留清扫三项（D7 token 版本字段格式 / D2 子项字段命名与校验 / D3 幂等键与 public_correlation_id 作用域）；范围限契约细节与纯函数层，不改字段集原则、不实现 build adapter。

## 1. oracle 第 1 轮：REJECT

根因 5 类：
1. 保持 `schema_version=1` 的论证不足（同一 v1 下可接受实例集合被收窄 ⇒ 应按规格升版本）；混用信封版本与 token 版本。
2. D3 幂等键不可实现且验收越界：submit 返回 handle 之前无法用 handle 入键；键缺 action/请求指纹；缺 key 编码为统一 null 键会错误折叠；纯函数层无法验收结果重放。
3. D1 熵与截断矛盾：16 字符 body 达不到 ≥128-bit；截断后仍匹配 regex（`v1_` + 61×`a`）⇒ 不能保证 V02。
4. correlation 纯函数只覆盖单批数组内重复，未覆盖声明的 task 级作用域/生命周期/完整查找键。
5. D2 表格与 Verification 矛盾（`source_summary` 可省但 V03 要求必填、`cost` 仅 string 但 V04 要求非空）；「不可用」语义缺失。
6. 选项表把「升 v2」与「全量重构」捆绑否决（缺评估「仅升 v2」）；缺回滚口径。

## 2. 处置（oracle 第 1 轮）

- **版本**：选择只升信封 `schema_version` 至 2（不做字段结构重构）；token 自身格式版本独立 `v1`；Parent 登记部分修订上位 D3 幂等作用域句与 D2 子项校验强度；选项表拆分 B（保持 1→否决）/C（升 2+全量重构→否决）/A（采用）。
- **幂等**：拆分 submit scope `(front_session_id, idempotency_key)`（handle 尚未签发不能入键）与 control scope `(front_session_id, task_handle, action, idempotency_key)`（含 action）；缺 `idempotency_key` ⇒ 返回 `null`（不构造存储键、不去重）；同 key 不同请求指纹 ⇒ 冲突拒绝；纯函数层只验键与单信封判据，adapter 行为（重放/冲突/存储清理/task 级注册表/CSPRNG 熵）列为另案 AC。
- **熵/截断**：body 最小长度 22 字符（≈132-bit 编码容量）；实际熵由 adapter CSPRNG 保证（regex 不验证熵）；`truncateTokenForDisplay` 实际截断时输出「前 63 码点 + `…`（U+2026）」⇒ 必不能通过 handle 校验。
- **correlation**：定义完整查找键 `correlationLookupKey` 与 scope 键；生命周期定稿（同一 `(front_session_id, task_handle)` 任务生命周期内唯一，跨阶段/已答复/过期不得复用，终态失效；跨 session/task 允许）；task 级注册表归 adapter 另案。
- **D2 矛盾/不可用**：`null`=不可用（仅标注字段可 null；`unknown` 表不可判）；`source_summary` 按类别必需（front_autonomous 可省）；`options[].label/cost` 均非空；V03/V04 与表格一致。
- **选项表/回滚**：选项 A–G（含 F front-contract 持久存储否决、G 全留另案否决）；新增独立「回滚口径」（实施批 / schema_version=2 / token 形态 / scope key，当前无 adapter 无持久数据）。

## 3. oracle 闭合复审：APPROVE

- 上述 6 类全部闭合；未引入新 BLOCKER。
- 非阻断同步项：`ADR-build-side-orchestration.md:83` 仍写 `schema_version (=1)` → 已同步为「=2，随 `ADR-front-contract-details` 生效」。

## 4. critic（arch 档）：APPROVE_WITH_CONDITIONS / mergeable: yes / scope_exceeded: false / 0 BLOCKER

- 核对：部分修订已显式登记；选项/取舍/回滚齐；决策表与 V01–V09 无二义；adapter 能力均划为另案（未写成已具备）；行数 122 ≤250、三 D 小节属单一收口决策、选项表 7 行、独立后果章与前瞻 Verification 齐。
- **SHOULD_FIX 1**：`ADR-build-side-orchestration.md:83` 「当前 =2」在事实层为假（ADR 仍 Draft、`SCHEMA_VERSION` 仍 1、契约文档未更新）→ 已改为「=2，随 `ADR-front-contract-details` 生效」。
- **NITS 1**：Status 写「待 oracle → critic 审稿」时点漂移 → 转 Proposed 时已更新。
- **NITS 2**：「base64url 22 字符 ≥128-bit 理论上限」表述 → 改为「≈132-bit 编码容量，覆盖 128-bit」。
- 无 BLOCKER ⇒ 不触发复审（按规则 SHOULD_FIX / NITS 处置后直接放行）。

## 5. 收口状态

- Status：Draft → Proposed（2026-12-24）→ **Accepted**（2026-12-24 用户签批）。
- 关联 change：`backlog: front-user-interface-boundary`（遗留清扫第 4 项；实施批另立项后回填 AC 编号）。
- 未改既有 Accepted ADR 正文 / 实现 / prompt / 配置；registry 条目（新 ADR 触发 M1）由 builder 实施批补登。
- 未启用 rdd-workflow（本路径走内置流程）。
