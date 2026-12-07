# 降级链单一真源：删除 schema 外的 `fallback_models`

## Why

`opencode.jsonc.opencode-go` 的 `oracle` / `critic` 两个 agent 块里各有一段 `fallback_models`：

- **它不是 opencode config schema 的字段**（`AgentConfig` 无该键，且为 `additionalProperties: false`；`https://opencode.ai/config.json` 全文无 `fallback`）⇒ 运行时**完全不生效**。
- 真实降级链只读 `model-fallback.json`（`plugins/model-fallback.ts:60`）⇒ 同一事实存在**两份书写**，且内容不一致（配置 2 跳 vs 真源 5 跳；critic 那段甚至把**自己**列为首个后备）。
- 下一轮「模型真源同步」很可能把这段死配置当成第二真源去对齐（oracle 治理面复审已点名该风险）。

## What Changes

- 删除 `oracle` / `critic` 两个 agent 块里的 `fallback_models`（共 2 段）。
- 新增 `tests/model-config-schema.test.ts`：断言 `opencode.jsonc`（符号链接 → 生效变体）的任何 agent 块都**不含** `fallback_models`（schema 外键守卫，防止再次写入）。
- **不改** `model-fallback.json` 的链路语义（它是唯一真源，本 change 只删影子）。

## Acceptance Criteria

- [ ] `opencode.jsonc.opencode-go` 中 `fallback_models` 出现次数 = **0**（`grep -c` 验证）。
- [ ] `tests/model-config-schema.test.ts` 在**删除前**红、**删除后**绿（本 change 的判别力证据）。
- [ ] `model-fallback.json` 内容**逐字未变**（`git diff` 为空）。
- [ ] `bun test tests/` 全绿；`bash scripts/check-upstream-anchors.sh` 31/31。

## Out of Scope

- 降级链的实际跳数与选型（`model-fallback.json` / `lib/model-fallback-core.ts` 不动）。
- `docs/model-fallback-usage.md` 的示例链更新（另登记）。
