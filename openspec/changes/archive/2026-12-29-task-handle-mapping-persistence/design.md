# task-handle-mapping-persistence — Design

> 真源：`ADR-build-side-orchestration` D12 前置2 / V23；评估：`.rddf/reviews/task-handle-persistence-evidence-isolation.md`（oracle 两轮 REJECT→APPROVE）。

## 模块边界

| 模块 | 职责 |
|---|---|
| `lib/build-adapter.ts`（纯核） | `TaskGenerationTracker.hydrate/remove/clear`（水化校验、generation 作用域 = `(handle, dispatchId)`） |
| `lib/delegate-async.ts` | 持久 store（读/写/单调合并/prune/锁）、候选根解析、submit durability hook、queryBuildTasks（async）、controlBuildTask（盘真源） |
| `.gitignore` | `.rddf/state/task-handles/`（逐项登记） |
| `.rddf/reviews/task-handle-persistence-evidence-isolation.md` | 证据隔离评估（W 级 / ③ 类残余 + 用户接受） |

## 关键点

- **落点**：`<stateRoot>/.rddf/state/task-handles/<handle>.json`（每 handle 一文件）；锁 `<stateRoot>/.rddf/state/task-handles.lock`（目录互斥，仅保护 metadata 文件集合，**非槽位仲裁锁**）。
- **Durability point**：submit 先生成 handle+dispatchId → dispatch `create session` → hook `persist`（写完整绑定）→ `claimSlot`（占槽）→ `prompt`（投递）。失败分流：首写失败 ⇒ 清 session + rejected；`claim.ok===false` 明确拒 ⇒ 删除记录 + rejected；claim 结果未知（抛错/锁超时/`writePairs` 后 `writeRoleSession` 失败）⇒ 保留记录 + accepted+handle。
- **盘为真源**：每次 query/control 重新读盘 + 单调合并（`terminal = old || new`、`terminalAt` 首设不可变、`phase` 单调）。
- **候选根**：hint → front 名下后端 metadata `canonical_root` → front session `location.directory`；逐候选查文件，未命中继续，全未命中 ⇒ unknown。
- **TTL/CAP**：TTL 7d 基于 `terminalAt`（仅 terminal）；CAP 1024 逐出最旧 terminal；有效期 = `min(TTL, 容量保留期)`；prune/逐出/新建同临界区。
- **已知局限**：幂等记录不持久化（重启不去重）；跨 host unknown；正常完成/`vanished` 终态写入依赖 Phase B。

## 不做 / 边界

- 不写 `.rddf/state/sessions.json`；不改 rdd-workflow；不迁移 `pair`/`ledger`/`.role.lock`；不引入持久 run 状态机（D11）。
