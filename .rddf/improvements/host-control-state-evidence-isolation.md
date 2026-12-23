---
状态: "已立项（openspec/changes/host-control-state-evidence-isolation/）"
优先级: P1
revision_count: 0
---

# host-control-state-evidence-isolation — 宿主控制面状态的证据隔离

> 5 段草稿（Why / What Changes / Acceptance / Capabilities / Impact）。planner 产出（内置流程）。
> 决策依据：`docs/adr/ADR-host-control-state-evidence-isolation.md`（**Accepted**，2026-12-13；审稿 `.rddf/reviews/adr-host-control-state-evidence-isolation-review.md`）。
> 登记来源：`ADR-front-user-interface-boundary` D6 影响矩阵（`ADR-host-control-state-evidence-isolation` 行）；立项时沿用同名 improvement。
> **本稿性质**：backlog 登记 / 决策输入，**非批准实施计划**；不得据此修改旧 Accepted ADR 行为或移除过渡期路径。立项前置：metis 1 轮 gap 分析完成并回填（已完成，见下）；owner 确认范围/命名。

> **实施状态**：已立项（`openspec/changes/host-control-state-evidence-isolation/`；proposal 已立；tasks/design 待 builder）

## metis 结论（2026-12-23，planner 侧固定审稿人；批量 1 轮覆盖两份 backlog）

- **隐藏意图**：先消最可达的实例戳证据污染（假越界 / `artifacts` 抬高 / 洗绿 `no_work_evidence`），风险收敛而非宣称全量闭合；保跨主机可见与停机保护正确性优先级高于仓外干净。
- **采纳（已并入验收/改动）**：补 D1 单一真源/解析基准/submodule 共域/非 git 旧路径 AC；补 D2 显式阶段配置（默认 `extension`、可构造 `cutover`、可回退）；补 D7 退出删除接线 + 文件名含 `host` + 只删自身 `(host,pid)`；补 `instance_stamp_degraded` 消费面；V2 明确不适用于扩展期/fallback；V6/V4 反向布局作 characterization 不计入闭合；把 ADR 同批义务（registry 离开 exempt 规则、canonical-root 指针、front-stop-ownership 锚点、commit-verification-gate 指针、host-write-inventory 保持开放、CHANGELOG）转成检查项；8 项开放残余写明接受记录位置/责任人；按 CI 可自动化 / 运维门禁 / 文档记录拆表；明确本批不迁移 front 插件登记/审计面。
- **未采纳/留待立项**：具体 change 计划、阶段配置键名细节需在立项设计时定；残余接受人需用户/owner 确认。

## Why

`delegate` 交付证据 = 工作树差集 ∪ 提交观测 ⇒ 宿主在证据窗内写进该后端 `workRoot` 的 Git 可见文件会被算成后端产出（假越界 / `artifacts` 抬高 / 可能把 `no_work_evidence` 洗成 `false`）。`ADR-host-control-state-evidence-isolation`（Accepted）已判定宿主控制面状态（角色身份 / 租约 / 登记 / 记账 / 实例戳 / `.tmp-*`）的证据隔离方案，但机制尚未实施（registry `exempt` + `not-implemented`）。

## What Changes

- **D1 实例戳落点**：改为 `<common-dir(stateRoot)>/info/rddf-instance-stamps/`（目标 = Git 不可见）；解析基准 = `stateRoot`，单一真源 `lib/delegate-core.ts::absoluteGitCommonDir(stateRoot)`（`rev-parse` cwd = `stateRoot`）；submodule 下与 superproject 共享同一检测域；非标准可见布局写旧路径并返回 `instance_stamp_degraded` 健康状态（返回值 + 诊断日志，不静默、不得进 front 文案）；非 git 目录回旧路径。
- **D2 两阶段滚动协议**：按 ADR 的扩展期 / 切换期兼容阶段实施，阶段配置显式可构造（ADR 规定），可回退；避免新旧实例戳并存造成误判。
- **D3 持久状态留在 `stateRoot`**（保留仓内可查性）。
- **D4 `.tmp-*` 残留**：按 ADR 登记为残余（可选缩小，如 `writeRoleSession` 传 `cleanupOnError: true`）。
- **D7 清理接线**：退出删除路径有实际调用接线；文件名含 `host`；只删自身 `(host,pid)`；旧位置存量戳不自动删（文档标注人工清理会产生可见变更）。
- **D5–D6**：完整矩阵归类、不改 canonical-root 两根拆分语义（只加指针）。
- **同批义务**：`docs/architecture/host-write-inventory.md` W2/W3 在实现证据出现前保持「开放」、不得提前标闭合；`rollback/registry` 条目从 `exempt(not-implemented)` 离开时须同批满足 watch 路径当前存在 + 补 `manifest_ref` 指向新建清单 + exempt 态不得带 manifest_ref；`ADR-front-stop-ownership` / `ADR-commit-verification-gate` / `CHANGELOG` 同步。

## Acceptance

- [ ] AC1（V1）实例戳污染「阶段 × 布局」矩阵逐格通过条件成立（不得把「空交集」套到所有格）；V2 不适用于扩展期 / fallback
- [ ] AC2（V2）防 `beforeSet` 空判：旧戳不存在 / 未跟踪已存在 / 已跟踪干净 / 已跟踪脏 四种前置态运行通过
- [ ] AC3（V3）判别力与功能不退化：后端自行写旧实例戳路径的未提交/已提交案例仍进 `out_of_scope_files`
- [ ] AC4（V4）`role.json` 传播口径（hermetic Git 配置隔离 / 全局 system exclude）验证；反向布局当前仍污染主仓 A 的断言保留
- [ ] AC5（V5）`.tmp-*` 残余如实：对 `writeRoleSession` / `writePairs` 注入 rename 失败验证
- [ ] AC6（V6）`beforeSet` 漏报登记（characterization test，**不计入「污染已闭合」证据**）
- [ ] AC7 D1 落点/解析基准/submodule 共域/非 git 旧路径断言；D2 阶段配置（默认 `extension`、可构造 `cutover`、可回退）；D7 退出删除接线 + 文件名含 `host` + 只删自身 `(host,pid)`
- [ ] AC8 健康状态消费面：`instance_stamp_degraded` 经返回值 + 诊断日志可观察（至少一种机判/日志断言），不进入 front 文案
- [ ] AC9 8 项 ③ 类开放残余按 ADR「仍未闭合」章逐项处置/显式接受（写明接受记录位置与责任人，不得默认豁免）
- [ ] AC10 同批义务：registry 离 exempt 规则、canonical-root 指针（不改语义）、front-stop-ownership 内容锚点修订、commit-verification-gate 指针、host-write-inventory 状态保持开放、CHANGELOG
- [ ] AC11 按「CI 可自动化 / 运维门禁 / 文档记录」分层列验收证据（不得把运维门禁伪装成单测绿灯）

## Capabilities

- **MUST**：实例戳对后端 `workRoot` 与共享 `stateRoot` 的反向证据面均 Git 不可见；解析基准 = `stateRoot`；降级可见（`instance_stamp_degraded` + 诊断日志）；滚动协议兼容；同批义务与残余接受有载体。
- **MUST NOT**：不改 `ADR-canonical-root-normalization` 的 stateRoot/workRoot 拆分；不改判活/去重/严格模式判据；不静默丢戳（削弱停机保护）；不宣称非标准布局已闭合；**本 change 不迁移 front 插件登记/审计面**（若后续 build-side 编排 ADR 改变插件职责归属，按 front ADR D6 重新审视本 ADR 判定对象）。

## Impact

- 正面：消除假越界 / `artifacts` 抬高；保停机保护检测域。
- 负面/代价：涉及 `lib/delegate-core.ts` / `lib/delegate-async.ts` 改动与多布局兼容；新增独立落点模块/夹具；需更新盘点文档、rollback registry 与多处文档指针。
- 风险：跨主机可见性、非标准 Git 布局、旧实例戳残留、`beforeSet` 漏报（ADR 已列 8 项开放残余）。
