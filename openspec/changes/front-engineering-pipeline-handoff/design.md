# 设计：front 工程管线交接契约（实施规格）

> 决策真源：`docs/adr/ADR-front-engineering-pipeline-handoff.md`。本文只给实现落点与判据规格，不复述 ADR 推导。

## 1. 数据形状

### 1.1 同步 `delegate` ledger 单行（`lib/delegate-core.ts`）

保持「一次同步 delegate 一行、行产生时机不变」，在该行追加：

| 字段 | 类型 | 语义 |
|---|---|---|
| `goal_key` | `{repo,intent}?` | brief 提供时写入（非管线调用可缺省） |
| `dispatch_id` | `string` | 本次派发执行唯一标识，由插件生成；同步/异步同一字段名 |
| `dispatched_at` | ISO string | 投递 `ctx.session.prompt` 前时刻（busy 拒单行也写） |
| `completed_at` | ISO string? | wait 结束后落行时刻；**仅 `settled=true` 时写** |
| `settled` | `boolean` | 该次 wait 已落定，与 `outcome` 正交：超时 / 异常 / 结果未知（`outcome==null` 或 `outcome=="unknown"`）⇒ `false`；wait 正常返回（succeeded/unverified/failed/interrupted）⇒ `true`；`busy` 拒单行 ⇒ `false` |

既有字段（含 `recorded_at`）语义不变；`recorded_at` 不再用于顺序判据。

### 1.2 `dispatch_id` 传递链

```
插件生成 dispatchId (dsp_<hex>)
  → ledger 行 .dispatch_id
  → buildBrief opts.dispatchId → 简报文本 "- 执行标识（dispatch_id）: <id>"
  → 后端写入 RESULT.md §1 "- dispatch_id: <id>"（manifest.md 同步可选携带）
  → checker: RESULT §1 dispatch_id ↔ ledger 行 dispatch_id 精确唯一匹配
```

### 1.3 `RESULT.md` §1 / manifest 解析新增

- `parseResult`：新增 `dispatchId?: string`（§1 `- dispatch_id: ...`）。
- `parseManifest`：新增 `dispatchId?: string`。
- 输入解析：`ParsedResult` 增加 `inputsMalformed?: string`（§2 至少一行有效 input 或恰一行 `- (none)`；否则记原因）。

## 2. checker 规格（`scripts/pipeline-handoff-check.ts`）

### 2.1 ledger 索引与关联

- `LedgerRow` 增 `dispatch_id?` / `dispatched_at?` / `completed_at?` / `settled?`。
- `parseLedger`：按 `dispatch_id` 建 `byDispatchId: Map<string, LedgerRow[]>`（保留旧 `bySession` / `dispatch` / `terminal` 供既有调用与测试）。
- `checkTrial(..., { ledgerText })`：
  - 每个节点按 `node.result.dispatchId` 取行：
    - 无 `dispatchId` ⇒ blocking `ledger_association_missing`；
    - 匹配 0 行 ⇒ `ledger_association_missing`；匹配 >1 行 ⇒ `ledger_association_ambiguous`（**不得取最后一行**）；
    - 唯一行即该节点的 ledger 行（`row`）；顺序/形态/可消费性均以它为准。
  - 无 `ledgerText` ⇒ 保持旧自述路径（`briefReceived` / 自述时间戳）并产出 `handoff_shape_self_reported` / `ledger_order_unavailable` info。
- 独立时间戳：`dispatched_at ?? recorded_at`（旧/异步行兼容）；`completed_at` 仅 `settled === true` 时视为完成时刻。

### 2.2 闭环判据（全部 blocking）

| code | 触发 |
|---|---|
| `run_id_missing_or_mismatch` | 节点 `RESULT §1 run_id` 缺失 / 各节点不一致 / 与 manifest `run_id` 不一致 |
| `input_ref_malformed` | §2 既非恰一行 `- (none)` 也非全为合法 `INPUT_LINE`（空段/坏行/`(none)` 与 input 并存） |
| `input_ref_pointer_mismatch` | `goal` / `brief-received.md` 中出现的 manifest 指针集合 ≠ `input_refs.manifestPath` 集合 |
| `input_ref_path_mismatch` | `path.resolve(trialDir, manifestPath) !== path.resolve(trialDir, upstream, "manifest.md")` |
| `input_ref_version_mismatch` | 上游 manifest.version 缺失或 ≠ `input_refs.version` |
| `dep_cycle` | 由 `input_refs` 派生的边成环 |
| `manifest_decision_ids_mismatch` | 上游 manifest `decision_ids` 集合 ≠ 上游 RESULT §5 决策 ID 集合 |
| `brief_missing` | 有上游的节点缺 `brief-received.md`（有 ledger 也不豁免） |
| `ledger_association_missing` / `ledger_association_ambiguous` | 见 §2.1 |
| `upstream_not_consumable` | `--ledger` 模式下上游行非 `settled=true ∧ outcome="succeeded"`（含 `unverified`/`failed`/超时/无行） |
| `ledger_order_violation` | 上游 `completed_at` > 下游 `dispatched_at` |

既有 code 保留：`result_missing` / `result_sections_missing` / `manifest_missing` / `upstream_missing` / `decision_not_carried` / `carry_unknown_decision` / `handoff_pointer_missing` / `handoff_content_copied` / `handoff_brief_too_large` / `order_violation` / `downstream_started_at_missing`。

### 2.3 形态判据（两证据面）

- `brief-received.md`（自述）：有上游必需；始终做 pointer / content-copied / size 判据。
- ledger `goal`（独立证据）：存在时同样做 pointer / content-copied / size 判据。
- 两者分别报告（detail 标来源）；`ledgerGoal` 存在不跳过 brief 检查。

### 2.4 pointer 提取与路径基准

- 指针提取：对简报文本提取形如 `<path>/manifest.md` 的 token（含 `../` 相对形态）；集合与 `input_refs.manifestPath` 集合比较。
- 路径基准 = `trialDir`（trial 根）；`path.resolve(trialDir, manifestPath)` 必须等于 `path.resolve(trialDir, upstreamId, "manifest.md")`。

## 3. 兼容性与既有判据

- 同步 `delegate` 行数/行时机不变 ⇒ `ADR-front-knowledge-capability` D5 与 `ADR-front-multi-backend` D1/V45 判据保持通过。
- `goal_key` 在同步 `delegate` 仍可选（既有调用不引入必填）。
- 既有测试 fixture 需补 `run_id` / `input_refs.version` / `manifest` 默认字段与 `dispatch_id`（按新契约）。

## 4. 回滚面

- 实现落地后写 `.rddf/rollback/front-engineering-pipeline-handoff.json`：
  - `delete`：无新增生产文件（若测试文件新增则列）；
  - `edits`：`lib/delegate-core.ts` 的 5 字段 + brief 行；`scripts/pipeline-handoff-check.ts` 判据；`tests/*` 期望；registry 条目转 `active`（`retire` 不用）。
- 共享 claim：`lib/delegate-core.ts` / `tests/delegate-core.test.ts` 与 `delegate-knowledge-delivery`、`delegate-slot-kernel` 组清单共享；`tests/pipeline-handoff-check.test.ts` 为本机制新凭据（已有文件，由本清单覆盖）。顺序按 `.rddf/rollback/README.md` 第 4/5 条。
- 隔离副本 drill PASS 后回填 `last_drill` 并由 `proving → active`。
