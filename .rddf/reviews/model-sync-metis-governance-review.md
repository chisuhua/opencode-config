# 治理面审稿记录：metis 模型行同步（docs/MULTI-AGENT-DESIGN.md / docs/SUBAGENT-ORCHESTRATION.md）

> 对象：配置真源 `opencode.jsonc.opencode-go` 在会话期间被用户改动（`agent.metis.model`: `opencode-go/deepseek-v4.1-flash` → `commandcode/deepseek/deepseek-v4.1-flash`），同步两份治理面文档模型表的 metis 行。
> 治理面文件：`docs/MULTI-AGENT-DESIGN.md`（§2.1 模型表 metis 行）、`docs/SUBAGENT-ORCHESTRATION.md`（agent 表 metis 行）
> 日期：2026-12-24｜审查者：oracle（治理面，2 轮：BLOCK → 复审 PASS）｜用户裁决：同步文档到配置真源（含治理面审稿）
> ⚠ **提交状态**：按 oracle 方案 2（提交原子性），两份文档改动与配置真源 **同留 dirty、不单独提交**；本文件亦未提交，随用户配置批一并落地。**本条治理面改动尚未过 critic**（未提交；用户配置批落地前应补 critic 或随该批审稿）。
> ✅ **2026-12-24 补审（落地前）**：本条 metis 行治理面改动已随用户配置批过 **critic（arch+build）= APPROVE_WITH_CONDITIONS / 0 BLOCKER / mergeable yes / scope_exceeded false**（SHOULD_FIX：CHANGELOG 条目须覆盖配置侧三项 hunk ⇒ 见 `docs/CHANGELOG.md` v2.122；NIT：metis `1,000,000†` 的 models.dev 目录值来源须在 CHANGELOG 注明 ⇒ 同条已注）。**同批已提交**（配置真源 + 两份文档投影 + 降级链 + 已核验清单，原子落地）。

## 1. oracle 第 1 轮：`治理面判定: BLOCK`

- 提交原子性：只提交两份文档、配置留 dirty ⇒ 提交后 HEAD = 旧配置 + 新文档（干净 checkout 仍红）。
- Context：metis 新模型 `commandcode/deepseek/deepseek-v4.1-flash` 在 models.dev 目录 `limit.context = 1,000,000`，且 provider 未在配置声明 limit ⇒ 按 §2.1 应写 `1,000,000†`（原 `524,288` 是旧 provider 值）。
- 其余范围不需扩（`model-fallback.json` 已含新旧候选、catalog 已核验、回滚清单模型串属 `plan-worker` 锚点无需重锚）。

## 2. oracle 第 2 轮（复审，只验 BLOCK 闭合）：`治理面判定: PASS`

- 提交原子性已闭合：两份文档与配置均保持 unstaged dirty；本次只提交无关的 CHANGELOG v2.119 / tests/README / 审稿记录；HEAD 保持旧配置 + 旧文档一致。
- Context 已闭合：`docs/MULTI-AGENT-DESIGN.md:55` = `commandcode/deepseek/deepseek-v4.1-flash` / `0.3` / `1,000,000†`；`docs/SUBAGENT-ORCHESTRATION.md:22` 仅 Model 列（无 Context 列）。
- 复审范围声明：仅覆盖上一轮两条 BLOCK，不构成对其它暂存内容或全量套件的额外审查结论。

## 3. 验证（执行方实测）

- `bun test tests/config-guards.test.ts` → 179 pass / 0 fail
- `bun scripts/model-catalog-check.ts --mode verified` → PASS（45 引用 0 未核验）
- `bun test tests/rollback-manifests.test.ts tests/rollback-registry.test.ts` → 78 pass / 0 fail
