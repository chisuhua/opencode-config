# 审稿记录：ADR-front-delegated-decision-authority

> 对象：`docs/adr/ADR-front-delegated-decision-authority.md`（Draft → Proposed）
> 日期：2026-12-22
> 依据：`.rddf/reviews/adr-front-engineering-pipeline-handoff-review-v2.md`（复审记录 + metis gap 分析 + oracle 建议）
> 审查者：oracle（3 轮：初审 → 闭合复审 → 定向闭合）→ critic（1 轮；arch 档）

## 1. oracle 第 1 轮：REJECT（不否决授权代理方向）

根因（5 类）：
1. **D5 四路径留痕事实错**：`dispatch` 的 `dispatched` 行**无 `dispatch_id`**；普通 `cancel` 行无 `goal`；`suspend` 成功不写 ledger ⇒ 不能一概借 `dispatch_id`/`recorded_at`。
2. **D3/D8 不可逆动作口径**：普通 `cancel` 也永久不可逆（不只 `force`）；未排除 `remove=true`；`git commit` 现行由验证门决定不逐次问用户（`ADR-commit-verification-gate`）；`cancel_refused` 未终止仍可 resume。
3. **D2/D3 授权闭集不全**：未绑定 project/worktree/任务-run/次数；`role_class` 未区分「新建/重派选类」vs「改既有 session 的类」。
4. **D4 证据口径**：`node_id/decision_id/version` 仅 pipeline 字段，非 pipeline 只能给实际可得证据 + 标「不可用」；后端独立决策限「实际观测到的」，非完备。
5. **D6 三「自动」混写**（显式有预算重试 ≠ 插件隐式重试 ≠ 红灯放行）；预算计数口径未定。
6. **三授权分词不全**：漏 `ADR-front-stop-ownership` 的槽位授权释放与逐动作确认。

## 2. oracle 第 2 轮（闭合复审）：REJECT（仅剩 2 点）

1. D2 允许 `question` 答案作授权来源，V02 又排除 `question` 返回 ⇒ 自相矛盾。
2. D6 未定义「run 重置」及「授权卡次数上限 vs 重试预算」双上限规则。

## 3. 处置与定向闭合

- D2 采用保守口径：**授权来源 = 仅用户直接消息正文**，显式排除 `question` 工具返回；V02 同口径。
- D6 补：新授权 run 计数从 0 开始、同 run 累计；授权卡次数上限与重试预算分别计数、任一耗尽即停自治问用户；V08 同步具体预期。
- **oracle 第 3 轮（定向闭合）：APPROVE**（2 点闭合）。

## 4. critic 第 1 轮（arch 档）：APPROVE_WITH_CONDITIONS / mergeable: yes / scope_exceeded: false

**无 BLOCKER**（逐条核过：D7 部分修订声明与 `ADR-front-knowledge-capability` D1 / `adr-front-agent-redesign` D1 的取代关系合规；D3 排除清单与 `ADR-commit-verification-gate` / `ADR-front-cancel-release` / `ADR-role-aware-permissions` D4 一致；D5 留痕矩阵不虚报机器能力，且 `front_decision_id` 写 `goal` 不污染 `goal_key` 判等与 `handoff_content_copied`；授权来源 fail-closed 自洽；诚实边界与 V02–V11 匹配）。

SHOULD_FIX（3）：
1. D5.2「不复用 `goal_key`」两读 ⇒ 改为「重试换 `front_decision_id`；`goal_key` 保持目标判等职责、照常复用」。
2. 异步 `dispatch` 的 `goal` 同样可写 `front_decision_id`（留痕对称）⇒ 补上。
3. `front_decision_id` 格式未定义、无拒者；并注意勿与 manifest 指针 / `result_sha256=` 形态重叠 ⇒ 定固定前缀 `fdec-<slug>` 并声明不重叠；重复=front 自查后换新 ID 重报。

NITS（2）：`halted` 首次出现补定义；选项表补「授权覆盖不可逆动作 ⇒ 否决」行。

**处置**：SHOULD_FIX + NITS 已在送签前文本修订一并落地（不动决策结构）。无 BLOCKER ⇒ 按评审预算规则不发起 critic 复审轮（记录放行）。

## 5. 收口状态

- Status：Draft → **Proposed**（待用户签批）。
- 关联 change：`backlog: front-delegated-decision-authority`。
- 未改 `prompts/front.md` / 配置 / 实现（与签批同批实施的前提）。
- **2026-12-22 用户签批 → Status = Accepted。**
