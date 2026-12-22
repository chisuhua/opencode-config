---
状态: "已立项（rdd-builder P0 approved）"
优先级: P1
revision_count: 0
---

# front-pipeline-orchestration — front 管线运行时编排契约（run 根 / pipeline_check / supersedes 代际 / 只读 run 投影）

> 5 段草稿（Why / What Changes / Acceptance / Capabilities / Impact）。planner 产出（**内置流程**：增强层已装但 `rdd-planner` 前置 #1 `.arch-handoff.json` 缺失；`add-improve` HARD-GATE 要求 `**主题**` 匹配 roadmap `主题:` 行，本仓无该行 ⇒ gate 不可满足；按工件归属规则第 3 条走内置流程）。
> 决策依据：`docs/adr/ADR-front-pipeline-orchestration.md`（**Accepted**，2026-12-22 用户签批；oracle 2 轮 → critic 1 轮 `APPROVE_WITH_CONDITIONS` 无 BLOCKER；审稿 `.rddf/reviews/adr-front-pipeline-orchestration-review.md`）。
> **落实依赖**：V04/V05/V10 以 `front-engineering-pipeline-handoff-revision-2` 与 `front-delegated-decision-authority` 先落实为前提；V07 停自治依赖 B；checker core 依赖 A。

## metis 结论（2026-12-22，planner 侧固定审稿人；批量 1 轮覆盖三份）

- 采纳（已并入 Acceptance/Capabilities）：`pipeline_check` 输入/输出分级契约；join 预检负例（不得用全 run 历史 blocking）；不存在 run 根「未观测」不创建；ledger 缺失定型；allowed-roots 双路径；`.gitignore` 同批 + 目标工程检查；「无原子唯一保证」诚实声明；`supersedes` 镜像一致性与「链末端唯一（多链并存）」；`stale` severity；V08 明确不实施；文档同批含使用手册；「未满足依赖不宣称无人值守」。
- 依赖：C 的 V04/V05/V10 依赖 A/B 落实；V07 依赖 B；checker core 依赖 A（顺序见 handoff `order_note`）。
- 基线：两篇新 ADR 未入 `.rddf/rollback/registry.json` ⇒ M1 红 / `bun test` 不绿 ⇒ 由 builder/architect 补（planner 无写权）。

## Why

`ADR-front-engineering-pipeline-handoff` 只定义「产物交接 + 事后检查」的静态契约，未定义运行时编排：试验里 run 根准备与 checker 执行交给了「人 / 会话，不是 front」（试验 §3/§7），且 front 被禁止跑扫描脚本（`prompts/front.md` §4.1）。要支持「front 无人值守推进管线」，需裁决 6 个缺口：

1. `run_id` 谁生成 / run 根约定 / 跨 front 唯一性；
2. 节点目录谁创建（front `edit: deny`，`scope` 只生成 edit 规则不负责 mkdir）；
3. **join 预检 vs 全 run 审计**由谁执行（现有 checker 只在遍历下游 `input_refs` 时查上游可消费性 ⇒ 下游未创建时上游失败不阻断；终端节点缺 manifest 被放行）；
4. 红灯如何阻断下一次派发；
5. 重试代际（旧产物保留 + 全量 checker 会持续 blocking ⇒ 旧红节点让 run 永远红）；
6. run 维度只读观测（不新增持久状态机）。

## What Changes

- **D1 run 身份/目录**：`run_id` 字符集 `^[a-z0-9][a-z0-9._-]{0,63}$`；根存在拒绝复用 + 随机后缀；run 根 `<workRoot>/.rddf/pipeline-runs/<run_id>/`（运行态 gitignore，须同批登记）；版本化另经 scope（只可追踪、不自动 commit）；run 根 basename/RESULT/manifest 的 run_id 一致；改 plan 放弃节点 ⇒ 新建 run。
- **D2 节点目录**：每节点后端经 scope 写产物隐式建目录；从多级父目录不存在起实测；front 不建根/不建目录。
- **D3 独立只读 `pipeline_check` 工具（方案 B）**：两个判定面（**join 预检**：给定拟消费上游集，下游未创建也逐节点查 RESULT/必需 manifest/结构/§4/ledger 关联/settled/outcome/HANDOFF/blocked/out_of_scope/pipeline D6–D9 全集；**run 审计**）；同插件同门控边界、仅 front 可见、顶层 deny + 仅 front allow（**不加** front/plan 共用 action 清单）；ledger 由 stateRoot 推导；路径 realpath 不逃逸；**ledger 缺失/不可读 ⇒ fail-closed**；只读、零 prompt、零写。
- **D4 `supersedes` 代际**：字段落 RESULT §1 + manifest；单父/同 run/禁自指/禁环（链自身）/禁多链头；代际关系非依赖边；当前代际子图 = 链末端及其下游；**旧代际仅 audit 级投影，不进 gate blocking**；升代后下游 stale 级联重试；重试新 node_id；不得同名覆盖；改 plan/放弃可新建整个 run。
- **D5 红灯路由**：join 预检/run 审计有 **current blocking** ⇒ 不得派发下游；front 路由修复/重派/改 plan/停止；不得绕过豁免。
- **D6 只读 run 投影**：现存产物 + ledger 只读派生；不新增持久文件/不扩 `sessions`/不报 `converged=true`；换 front 后计划未知 ⇒ 停自治。
- **D7 范围**：不重开 multi-backend/stop-confirmation/cancel-release/pipeline D1–D9。
- **载体（builder）**：`pipeline_check` 工具 + 配置权限 + `prompts/front.md` 能力投影 + 守卫 + 同批文档（`plugins/delegate.ts`、`docs/front-delegate-architecture.md`）、`.gitignore` 条目。

## Acceptance

- [ ] V01 `run_id` 字符集/碰撞/根已存在拒绝复用/随机后缀；run 根 basename 与 RESULT/manifest `run_id` 三者一致
- [ ] V02 每节点目录由该节点后端经 `scope` 隐式创建（多级父目录不存在起实测）；front 不写任何文件
- [ ] V03 `pipeline_check` 两判定面 + 只读/零 prompt/零写 + ledger 由 stateRoot 推导（不接受任意路径）+ ledger 缺失 fail-closed + 路径 realpath 不逃逸（`..`/绝对路径/symlink/文件冒充目录）+ CLI 与工具共用 checker core
- [ ] V04 无人工准备 root/无外部执行者，front 仅经 `pipeline_check` 完成合法 A→B（前提：两份依赖 ADR 已落实）
- [ ] V05 上游红灯 ⇒ 下游未派发（含「只有失败 A、无 B」必红、「成功 A 缺 manifest」必红）
- [ ] V06 `supersedes` 代数（单父/同 run/禁自指/禁环/禁多链头；当前代际唯一；旧代际 audit 不进 gate blocking；升代后旧 B stale 级联；A1→A2→B / 分支 / 悬空 / 环）
- [ ] V07 run 投影只读派生、不新增持久文件、不扩 sessions、无计划真源不报 converged=true、换 front 计划未知且停自治
- [ ] V08 若加可选 brief/ledger `run_id`/`node_id` 字段须显式声明对 `ADR-front-knowledge-capability` D5 的增量（不复用 goal_key）；未实施则标注
- [ ] V09 回归：pipeline D1–D9 不变；multi-backend D1/D2/D4/D6 与 stop-confirmation/cancel-release 职责不变；权限顶层 deny + 仅 front allow（不加共用 action 清单）
- [ ] V10 授权态红灯仍阻断
- [ ] V03 补：`pipeline_check` 输入/输出契约（参数 run_id/root/拟消费上游集；输出分级 current blocking / audit / 未观测 / info）；「CLI 与工具共用 checker core」等价性测试；不存在 run 根返回「未观测」且不自动创建
- [ ] V05 补：join 预检**不得**用「全 run 任一历史 blocking」直接当 join 结果（无关旧红节点不阻断合法上游）
- [ ] V03 定型：ledger 缺失/不可读的**单一可机判期望**（未观测 vs blocking 二选一）及 front 路由
- [ ] V01/V03 补：allowed roots 双路径（默认根 + `workRoot` 内显式版本化根，显式根越出 `workRoot` 拒绝）；`.gitignore` 条目同批 + 目标工程无该规则时显式检查、不得默认声称已 ignored；「无跨 front 原子唯一保证」诚实声明；版本化根不自动 commit（负向）
- [ ] V06 补：`supersedes` 在 RESULT §1 与 manifest 镜像一致性（缺一 / 不一致）；「链末端唯一」精确定义（每链一根、run 可多链 / 多当前节点，≠ 全 run 单当前节点）；`stale` severity 与是否阻断下游派发
- [ ] V07 补：换 front 停自治依赖 B 明示
- [ ] V08 明确「本 change 不实施可选 `run_id`/`node_id` 字段」+ 负向 AC（ledger schema 不变、不复用 `goal_key`）
- [ ] V09 补：文档同批含使用手册（`plugins/delegate.ts`、`docs/front-delegate-architecture.md`、使用手册、`prompts/front.md` capability 机读块、`opencode.jsonc` 顶层 deny + 仅 front allow、`tests/config-guards.test.ts` 新增 action 闭集 / 共享清单守卫）
- [ ] 回滚面 / registry 同批：C 新机制需新 rollback 清单 + registry 条目（两篇新 ADR 须先入 `registry.json`）；AC ↔ V 回填与 ADR AC 映射回填条目
- [ ] 「未满足依赖时不得宣称已支持无人值守」（文档/grep 断言）
- [ ] 负向回归：非授权态 / 未满足依赖时行为与宣称不变

## Capabilities

- 新增只读 `pipeline_check` 工具（join 预检 + run 审计两判定面）；run 根约定；`supersedes` 代际代数；只读 run 投影。
- run_id 字符集/唯一性、路径安全契约（realpath/allowed roots/ledger 固定）。

### MUST / MUST NOT

- **MUST**：`pipeline_check` 只读/零 prompt/零写；ledger 由 `stateRoot` 推导；旧代际仅 audit 级不进 gate blocking；权限顶层 deny + 仅 front allow。
- **MUST NOT**：不新增持久 run 状态机 / 不改 ledger schema / 不扩 `sessions`；不引 `graph.json`/`attempt[]`/`converged`；不把新 action 加进 front/plan 共用清单；不重开 pipeline D1–D9 / multi-backend / stop-confirmation / cancel-release。

## Impact

- **行为**：front 可无人值守跑合法 A→B；红灯阻断下游；重试代际隔离旧红；run 视图只读派生。
- **用户可感知**：run 根默认 gitignored（需同批 `.gitignore` 并在目标工程检查）；无 `converged`，front 只报已观测项 + 会话内计划。
- **代价/风险**：新增只读工具（配置/权限/prompt/守卫同批）；`supersedes` 代数复杂度；多实例只读本机文件；旧 node 产物累积（清理策略待定）；**签批依赖**（依赖两份 ADR 落实前不宣称无人值守能力）。
- **不做**：不重开交接契约/单槽/工具面/停机释放；不引 plan graph.json/attempt/converged；不新增持久 run 状态机。

## Feedback
