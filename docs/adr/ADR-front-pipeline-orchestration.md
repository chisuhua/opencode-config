# ADR-front-pipeline-orchestration：front 管线的运行时编排契约（run 根 / checker 执行面 / 重试代际 / 只读 run 投影）

## 元数据

| 字段 | 值 |
|---|---|
| Status | **Accepted**（2026-12-22 oracle→critic 双审通过、同日用户签批） |
| Date | 2026-12-22 |
| Author | architect |
| Parent | `docs/adr/ADR-front-engineering-pipeline-handoff.md`（D1–D9 产物交接契约；本篇补其未定义的「运行时编排」面，不改其判据）；`docs/adr/ADR-front-multi-backend.md`（四工具面 / 单槽 / D6 / D1「唯一门控入口指门控边界」）；`docs/adr/ADR-front-stop-confirmation.md` 与 `docs/adr/ADR-front-cancel-release.md`（停机/释放，本篇只引用其边界）；`docs/adr/ADR-front-delegated-decision-authority.md`（授权态边界，D3 排除清单） |
| 关联 change | `backlog: front-pipeline-orchestration`（尚未立项；立项后回填 AC 编号） |
| AC 映射 | 待立项回填（V01–V10 为前瞻判据） |
| 审稿报告 | `.rddf/reviews/adr-front-pipeline-orchestration-review.md` |
| 依据 | `.rddf/reviews/adr-front-engineering-pipeline-handoff-review-v2.md` §4–§5（含 oracle 第 1 轮 finding） |
| 范围 | 只定义「无人值守自主管线」所需的运行时编排：`run_id`/run 根/节点目录/checker 执行面/重试代际/红灯路由/只读 run 投影。不重开交接契约、单槽、工具面语义；不新增持久 run 状态机 |
| **签批依赖** | V04/V05/V10 的新增前提 = `ADR-front-engineering-pipeline-handoff` 修订案（D6–D9）与 `ADR-front-delegated-decision-authority` 先经签批并落实；两者尚未签批落实时不宣称无人值守能力已成立 |

## 背景与问题

`ADR-front-engineering-pipeline-handoff` 只定义「产物交接 + 事后检查」的静态契约。试验里 run 根准备与 checker 执行交给了「人 / 会话，**不是 front**」，且 front 被明确禁止跑扫描脚本（`prompts/front.md` §4.1：`bash`/`skill` 被 deny）。要宣称「front 可无人值守推进管线」，必须裁决 6 个运行时缺口：

1. `run_id` 谁生成、run 根怎么定、**跨 front 唯一性**与身份一致性；
2. 节点目录谁创建（front `edit: deny`；`scope` 只生成 edit 规则，**不负责 mkdir**）；
3. **join 前的预检**与**全 run 审计**由谁执行、输入/阻断域各是什么（现有 checker 只在遍历下游 `input_refs` 时查上游可消费性 ⇒ 下游未创建时上游失败不会阻断）；
4. 红灯如何阻止下一次派发；
5. 重试的**代际代数**（旧产物保留却不能被全量 checker 永久判红）与「当前代际」识别；
6. run 维度只读观测面（不新增持久状态机）。

**不重开既有结论**：不改交接判据（pipeline D1–D9 为准）、不改 multi-backend 工具面/单槽、不改停机/释放判据。不引入 plan 侧 `graph.json` / `attempt[]` / `converged`。

## 决策

**主决策**：为 front 管线定义独立运行时编排契约——front 生成 `run_id` 并编排节点；产物落约定 run 根（每节点后端经 `scope` 写产物时隐式建目录）；由**独立只读 `pipeline_check` 工具**（内含**join 预检**与**run 审计**两个判定面）在 join 前判定；重试用新 `node_id` + `supersedes` 表达生产代际（旧代际仅审计投影）；run 视图「现存产物 + ledger」只读派生，不新增持久 run 状态机。

### D1 run 身份与目录约定

- `run_id`：front 生成的 slug，字符集限 `^[a-z0-9][a-z0-9._-]{0,63}$`（与 node_id 同族）；启动时 run 根已存在 ⇒ **拒绝复用**；采用足够随机后缀。**如实声明**：无持久预留时不提供跨 front 的原子唯一保证。
- run 根：`<workRoot>/.rddf/pipeline-runs/<run_id>/`（运行态，`.gitignore`——须同批登记该 ignore 条目；对未配置该规则的目标工程须显式检查，不得默认声称已 ignored）。需版本化交付的：由 front 在 `scope` 显式指定另一个 `workRoot` 内根（如 `pipeline/<run_id>/`），并同步给 `pipeline_check`；版本化根只表示「可被追踪」，**不表示 front 自动 commit**。本篇 **run 根 = pipeline 契约的 trial 根的实例化**。
- **一致性**：run 根 basename、各节点 `RESULT`/`manifest` 的 `run_id` 三者必须一致（checker 校验）。节点目录 = `<run-root>/<node_id>/`，目录名 = `node_id`。
- 改 plan 若意味**放弃已有节点** ⇒ 终止旧 run、**新建 run**（不继续同 run 假装旧红节点消失；本 ADR 不引入 `cancelled` 状态）。

### D2 节点目录创建（front 不写文件）

1. front 不创建 run 根、不创建节点目录（`edit: deny`）。
2. **每个节点**的 brief `scope` 必须包含 `<run-root>/<node_id>/`（及该节点实现产物路径）；目录由该节点后端在写产物时隐式创建（`scope` 只是 edit allow 规则，**不负责 mkdir**；须从**多级父目录均不存在**起实测）。
3. `pipeline_check` 对不存在的 run 根返回「未观测」，**不自动创建**。

### D3 checker 执行面：独立只读 `pipeline_check` 工具（采用方案 B）

1. **两个判定面**（同一 checker core，CLI 与工具共用，防判据漂移）：
   - **join 预检**（输入：拟消费的上游节点集合）：在下游尚不存在时也逐节点检查 `RESULT`、**必需 `manifest`**、结构 / §4、ledger 关联、`settled/outcome`、`HANDOFF`、`blocked_reason`、`out_of_scope_files` 及 pipeline D6–D9 判据全集；任一项 blocking ⇒ 不得派发下游。**不得**用「全 run 任一历史 blocking」直接当 join 结果。
   - **run 审计**：继续全量检查下游指针、简报、顺序、图判据。
2. 工具形态：与 delegate 同插件、同门控边界（multi-backend D1：唯一性指门控边界）、**仅 front 可见**；权限用**顶层 deny + 仅 front allow**，**不得**加入 front/plan 共用的 action 清单（否则守卫会错要求 plan 也放行）。**同批**修订 `plugins/delegate.ts`、`docs/front-delegate-architecture.md`、使用手册、`prompts/front.md` 能力投影与守卫测试。
3. 路径安全：**ledger 由 `stateRoot` 推导为唯一 `.rddf/state/ledger.jsonl`，不接受调用方任意 `--ledger` 路径**；run 根只允许默认根或 `workRoot` 内显式根，canonical/realpath 后不得逃逸（覆盖绝对路径、`..`、symlink、文件冒充目录）。**ledger 缺失 / 不可读 ⇒ 相关节点判「未观测」或 blocking（fail-closed），不得沿用 info 放行**。只读、不投递 prompt、不写文件。
4. 备选（否决）：**方案 A**（外部执行者 + 事后检查）= 试验期形态，保留降级路径，不得宣称自主 gate；**方案 C**（给 front 放开固定 bun 命令）= 安全审计面最差，否决。

### D4 重试与生产代际（`supersedes` 代数）

1. **字段位置与形状**：新节点 `RESULT §1` 与 `manifest` 记 `supersedes: <old_node_id>`；**单父引用**；`old_node_id` 必须存在于同 run；**禁自指、禁成环、禁多个当前链头**（两个节点同 `supersedes` 同一旧节点 ⇒ blocking）。（此处的环检查作用于 **`supersedes` 链自身**，与 D4.2 排除的 `input_refs` 依赖图成环判据是**两个独立检查**）
2. `supersedes` 表达**代际关系**，**不是** `input_refs` 之外的第二类依赖边（不得参与图依赖派生/成环判据）。
3. **当前代际子图** = `supersedes` 链末端及其下游；join/run gate 只对当前代际子图产生 current blocking；**旧代际仅作审计投影**，不得持续制造 current blocking（否则旧红节点会让 run 永远红）。**输出分级**：旧代际 finding 以 **audit 级**输出、**不进 gate blocking 集**；stale 判定由 join 预检给出（见 D3.1）。甲升代后仍引用旧代际的当前下游 ⇒ 报 stale，**要求级联重试**。
4. 重试**不得**复用同一 `node_id`（新 `node_id` 合法且未用）；旧产物**保留**作审计痕迹，不删除；不得同名目录静默覆盖（覆盖 ⇒ 旧 `dispatch_id`/产物丢失）。
5. 简化降级路径：若要放弃/改 plan，可**新建整个 run**（自然隔离旧代际），不必以 `supersedes` 承载放弃语义。

### D5 红灯路由

1. join 预检或 run 审计有 **current blocking**（旧代际 audit 级 finding 不计）⇒ **不得派发下游**（沿用 pipeline D1 闭环约束 3 / V10）。
2. front 对红灯路由：修复 / 重派 / 改 plan（→ 新 run）/ 停止；**不得**绕过或人工豁免（`ADR-front-delegated-decision-authority` D3）。授权态可按授权自主选择路由，但仍不得把红判改变绿。

### D6 只读 run 投影（不新增持久状态 / 不扩 `sessions`）

1. run 视图由 `pipeline_check` 从「现存产物 + ledger」只读派生：节点、边、各节点可消费性、**未观测**项；front 再用**当前会话内计划**计算剩余项。
2. **不**新增持久文件；**不**扩 `sessions` 成 run 状态机；**不**引入 `converged`（pipeline 无声明完整计划节点集 ⇒ 扫目录答不出「尚未创建的计划节点」；无计划真源时不得报 `converged=true`）。
3. **跨 front / 换会话**：仅有 run 根时，计划剩余项必须报**未知**，并按 `ADR-front-delegated-decision-authority` **停自治**（不得自动续跑）。
4. 如需按 run 聚合的插件状态：另案（可选 brief/ledger `run_id`/`node_id` 字段 = 对 `ADR-front-knowledge-capability` D5 的增量扩展；**不复用 `goal_key`**）。本篇不做。

### D7 范围与既有 ADR 关系

- 不重开 `ADR-front-multi-backend`、不改 `ADR-front-stop-confirmation` / `ADR-front-cancel-release` 职责（中止活跃后端按 cancel-release、释放槽位按 stop-confirmation）。
- 不改 pipeline D1–D9 交接判据（本篇以其为 checker 核心）。

## 选项对比表

| 方案 | 结论 | 理由 |
|---|---|---|
| **独立只读 `pipeline_check`（方案 B，含 join 预检 + run 审计两判定面）+ run 根 + `supersedes` 代际** | 采用 | 支持自主 gate 的最小安全面：零写零 prompt、路径受限、不改 delegate 五工具语义；join 预检解决「下游未创建时上游失败不阻断」 |
| 方案 A：外部执行者 + 事后检查 | 仅降级路径 | 试验期形态；不能宣称自主机械 gate |
| 方案 C：给 front 放开固定 bun 命令 | 否决 | shell 路径/参数读取/安全审计面最差 |
| 原样复用现有 `checkTrial` 当 join 门 | 否决 | 它是现存图的事后检查器，缺上游预检与代际隔离语义 |
| 每次重试直接新建整个 run | 仅用于改 plan / 放弃（降级） | 隔离旧红产物但重做未受影响节点、丢同 run 部分重试语义 |
| 扩 `sessions` 为 run 状态机 / 持久 run 元数据 | 否决（登记残余） | 试验 §9 已后置；multi-backend metadata 只是可丢弃索引 |
| 搬 plan 的 `graph.json` / `attempt[]` / `converged` | 否决 | 冲突 pipeline D4/D5；无父写计划图、front 无写权 |
| 重试复用同名目录 / 同 `node_id` | 否决 | 静默覆盖丢 `dispatch_id`/产物，无判据 |
| 把 stop-confirmation 停机判据并入 join | 否决 | 两轴不同（产物可消费 vs 槽位可释放） |

## 后果 / 代价

**正面**：front 可无人值守跑合法 A→B；红灯能阻断下游；重试代际可隔离旧红；run 视图只读派生；无持久 run 状态机/无第二本账。

**负面 / 代价**：新增只读工具（配置/权限/prompt/守卫须同批）；run 根默认 gitignored 需同批登记 `.gitignore` 并在目标工程检查；无 `converged`，front 只能报已观测项 + 会话内计划；`supersedes` 代数引入代际判据复杂度。

**风险**：路径逃逸（allowed roots + realpath 必须钉）；工具权限配置漂移（守卫派生比对）；多实例/跨 server 只读本机文件（沿用 stop-confirmation 跨实例假设）；旧 node 产物累积（清理策略待定）；授权态误绕红判据（delegated-decision-authority D3 兜底）；**签批依赖**：pipeline 修订案与授权 ADR 未签批前不得宣称无人值守能力。

**回滚口径**：移除 `pipeline_check` 工具与配置条目、撤相关 prompt/文档增项即回到「外部执行者 + 事后检查」；run 根残留为只读文件，无需迁移。

## Verification（可勾选验收判据）

- [ ] V01 front 生成 `run_id`（字符集/碰撞/随机后缀；根已存在拒绝复用）；固定 run 根；run 根 basename、RESULT、manifest 的 `run_id` 三者一致
- [ ] V02 每节点目录由该节点后端经 `scope` 隐式创建（从多级父目录不存在起实测）；front 不写任何文件 / 不建 run 根
- [ ] V03 `pipeline_check` 两判定面：join 预检（下游未创建时上游失败/缺 manifest 也阻断）与 run 审计；只读、不投递 prompt、不写文件；ledger 由 `stateRoot` 推导（不接受任意路径）；ledger 缺失/不可读 ⇒ 未观测或 blocking（不得 info 放行）；run 根/realpath 不逃逸（覆盖 `..`、绝对外部路径、symlink、文件冒充目录）；CLI 与工具共用 checker core
- [ ] V04 无人工准备 root / 无外部执行者，front 仅经 `pipeline_check` 完成合法 A→B（前提：pipeline D6–D9 与授权 ADR 已签批落实）
- [ ] V05 上游红灯 ⇒ 下游未派发（含「只有失败 A、无 B」必红；「成功 A 但缺 manifest」必红）
- [ ] V06 `supersedes` 代数：单父/同 run/禁自指/禁环/禁多链头；当前代际唯一（链末端）；旧代际仅审计投影不持续 blocking（audit 级、不进 gate blocking 集）；A 升代后旧 B 未升代报 stale 并级联重试；覆盖 A1→A2→B、分支重试、悬空引用、代际环
- [ ] V07 run 投影只读派生自现存产物 + ledger；不新增持久文件；不扩 `sessions`；无计划真源不得报 `converged=true`；未创建节点报「未观测 / 未知」；换 front 后计划未知且停自治
- [ ] V08 若后续加可选 brief/ledger `run_id`/`node_id` 字段，须显式声明对 `ADR-front-knowledge-capability` D5 的增量（不复用 `goal_key`）；本篇未实施则标注
- [ ] V09 回归：pipeline D1–D9 判据不变；multi-backend D1/D2/D4/D6 与 stop-confirmation/cancel-release 职责不变；权限用顶层 deny + 仅 front allow（未加入 front/plan 共用 action 清单）
- [ ] V10 授权态红灯仍阻断（与 `ADR-front-delegated-decision-authority` D3 联动）
