# task-handle-mapping-persistence

**ac_sharing**: full
**source_improvement**: build-side-orchestration-adr
**siblings**: []

## Why

`ADR-build-side-orchestration` D12 前置 2（用户 2026-12-24 裁决）：`task_handle ↔ (session_id, dispatch_id, generation…)` 映射仅进程内内存时，重启/跨实例后仍活跃的写入者无法被 status/suspend/cancel 定位（只能 `unknown`）。D12 要求映射持久化，且须先通过 `ADR-host-control-state-evidence-isolation` 的证据隔离评估（评估已过 oracle 两轮：REJECT → APPROVE；见 `.rddf/reviews/task-handle-persistence-evidence-isolation.md`）。

## What Changes

**In Scope**:

- 落点 `<stateRoot>/.rddf/state/task-handles/<handle>.json`（每 handle 一文件；对齐 rdd-workflow `.rddf/state/` 持久 session 设施：逐项 `.gitignore` + 原子写 + 目录互斥锁；**不写 `sessions.json`**）。
- 记录 schema v1（必需字段含 `terminalAt`；未知版本/非法字段/跨 front ⇒ fail-closed `unknown`）；`dispatchId` 由 adapter 生成。
- **Durability point**：完整绑定在**占槽/投递之前**持久化（经 dispatch 内部 hook）；首写失败（未占槽/未投递）⇒ rejected；claim 结果未知 ⇒ 保留记录 + accepted+handle（不得 rejected）。
- **盘为共享真源**：query/control 每次重读盘并单调合并（`terminal`/`terminalAt` 不可逆、`phase` 单调）；内存仅缓存。
- **stateRoot 候选根遍历**：`project_dir` hint → front 名下后端 metadata `canonical_root` → front session `location.directory`（逐候选，全未命中 ⇒ unknown）；`queryBuildTasks` 转 async。
- 容量/TTL：CAP 1024（逐出最旧 terminal、不逐出 active）；TTL 7d 基于不可变 `terminalAt`；有效期 = `min(TTL, 容量保留期)`；同临界区 prune/逐出/新建。
- `.gitignore` 新增 `.rddf/state/task-handles/`（`git check-ignore` 正例）。

**Out of Scope**:

- 不写 `.rddf/state/sessions.json` / 不改 rddf-workflow 上游 schema；不迁移 `pair.json`/`ledger.jsonl`/`.role.lock` 写面；不引入持久 run 状态机（D11）；不改 `ADR-host-control-state-evidence-isolation` 既有决策。
- 幂等记录持久化（重启后重试不去重）—— 已知局限 / readiness 依赖，另案。
- 正常完成/`vanished` 终态写入（依赖 Phase B / submit+wait adapter）。

## Capabilities

- **MUST**：盘为共享真源；terminal latch 有效期内不可逆（单调合并）；占槽/投递前持久化；未知版本 fail-closed；不暴露原因为 front 内部标识。
- **MUST NOT**：不新建第二套槽位仲裁锁（该锁仅保护 metadata 文件集合）；不静默降级首写失败；不宣称 `.gitignore` 为证据隔离闭合（W 级 / ③ 类残余，用户已接受落 `.rddf`）。

## Impact

- **正面**：消除重启/跨实例后活跃写入者不可定位；D12 前置 2 落地。
- **代价/风险**：`.rddf/state/` 新写入面（W 级 ③ 残余，`.gitignore` 缓解）；跨 host 不共享（unknown）；幂等不持久化；`lib/**` 改动需治理面 oracle→critic 审查。

## Acceptance

- [ ] AC-1 落点/记录 schema v1（必需字段 + `terminalAt` 条件校验 + 未知版本/跨 front fail-closed）
- [ ] AC-2 durability point：占槽/投递前持久化；首写失败 rejected；claim 结果未知保留记录 + accepted+handle
- [ ] AC-3 盘为共享真源 + 单调合并（terminal/terminalAt 不可逆、phase 单调；新任务不复活旧 handle）
- [ ] AC-4 候选根遍历（跨工程 A front→B 任务重启恢复 / 无参名册聚合；全未命中 ⇒ unknown）
- [ ] AC-5 容量/TTL（TTL 按 terminalAt；CAP 逐出最旧 terminal；同临界区 prune）
- [ ] AC-6 `.gitignore` 登记 + `git check-ignore` 正例；host-write-inventory W12（architect 同批）；rollback 清单/registry + drill
