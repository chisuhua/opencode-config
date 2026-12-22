# 审稿记录：ADR-front-pipeline-orchestration

> 对象：`docs/adr/ADR-front-pipeline-orchestration.md`（Draft → Proposed）
> 日期：2026-12-22
> 依据：`.rddf/reviews/adr-front-engineering-pipeline-handoff-review-v2.md`（复审记录 + oracle 建议）
> 审查者：oracle（2 轮：初审 → 闭合复审）→ critic（1 轮；arch 档）

## 1. oracle 第 1 轮：REJECT

根因（7 类）：
1. **join 预检 ≠ 全量审计**：现有 checker 只在遍历下游 `input_refs` 时查上游可消费性 ⇒ 下游未创建时上游失败/HANDOFF 不阻断；终端节点缺 manifest 被放行。需拆两判定面。
2. **D4 `supersedes` 代际冲突**：旧产物保留 + 全量 checker 持续 blocking，旧红节点让 run 永远红；需代际代数（单父/同 run/禁自指/禁环/禁多链头）+ 旧代际仅审计投影 + 升代后下游 stale 级联重试。
3. **run 身份/根**：run_id 字符约束/碰撞/随机后缀、根 basename 与产物 run_id 一致性；`.rddf/pipeline-runs/` 同批 `.gitignore`；跨 front 只读恢复 vs 自治续跑要区分。
4. **方案 B 路径安全**：ledger 由 `stateRoot` 推导不接受任意路径；allowed roots / realpath / symlink 逃逸；front-only 权限（不加 front/plan 共用 action 清单）；同批改配置/prompt/文档/守卫。
5. **D2 隐式建目录**：scope 只生成 edit 规则不负责 mkdir；须从多级父目录不存在起实测。
6. **D6 收窄承诺 + 签批依赖**（pipeline D6–D9 与授权 ADR 均 Draft）。
7. **默认 ignore / 版本化根语义**（gitignore 同批；版本化只表示可追踪不表示自动 commit）。

## 2. oracle 第 2 轮（闭合复审）：APPROVE

7 组 finding 全部闭合；仅 1 处拼写（`realfpath` → `realpath`，已改）。新 diff 无新 BLOCKER。

## 3. critic 第 1 轮（arch 档）：APPROVE_WITH_CONDITIONS / mergeable: yes / scope_exceeded: false

**无 BLOCKER**（核过：`pipeline_check` 不违反 `ADR-front-multi-backend` D1「唯一门控出口」（口径为门控边界非工具名）；权限方案与 `tests/config-guards.test.ts` 的 front/plan 共用清单守卫相容——不加共用清单正确；`supersedes` 未新增依赖边来源，未重开「不借 attempt/fence/converged」；D6 不报 `converged` 与 plan D11 定位一致；签批依赖登记充分）。

SHOULD_FIX（3）：
1. D4.3/D5.1 未定义 checker 输出分级 ⇒ 钉死「旧代际 finding 以 audit 级输出、不进 gate blocking 集；D5.1 的 blocking 限定为 current blocking；stale 由 join 预检给出」。
2. D4.1 与 D4.2 的「禁环」与「不参与成环判据」易混 ⇒ 注明环检查作用于 `supersedes` 链自身，与 `input_refs` 图成环是两个独立检查。
3. D3.3 ledger 缺失/不可读语义未钉（fail-open 残口）⇒ 补「ledger 缺失/不可读 ⇒ 未观测或 blocking，不得 info 放行」，并进 V03。

NITS（2）：D3.1「等」收尾改封闭（pipeline D6–D9 判据全集）；D1 声明 `run 根 = pipeline 契约 trial 根的实例化`。

**处置**：SHOULD_FIX + NITS 已在文本修订一并落地（不动决策结构）。无 BLOCKER ⇒ 不发起 critic 复审轮（记录放行）。

## 4. 收口状态

- Status：Draft → **Proposed**（待用户签批）。
- 关联 change：`backlog: front-pipeline-orchestration`。
- 签批依赖：V04/V05/V10 以 pipeline 修订案（D6–D9 与 `ADR-front-delegated-decision-authority` 先签批落实）为前提；未签批前不宣称无人值守能力成立。
- 未改实现 / 配置 / prompt。
- **2026-12-22 用户签批 → Status = Accepted。**
