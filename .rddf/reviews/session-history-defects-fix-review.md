# 会话历史缺陷修复批 — 审稿记录（oracle → critic）

- **批次**：2026-12-09；实施角色 = builder（用户直令：「请你切相应的角色进行修复」）。
- **范围**：A1–A6（+ A7 预算），只改报告列出的缺陷；不改 role-gate/lease 语义、不提高 subagent enforce、不做重构。
- **流程偏差（如实登记）**：A1 的 `docs/MULTI-AGENT-DESIGN.md` / `docs/SUBAGENT-ORCHESTRATION.md` 属治理面，按纪律应由 architect 写盘；本批由 builder 做**事实同步**（用户直令 + 落点唯一）。v2.105 有同类先例（`docs/CHANGELOG.md:18`）。

## 一、验证证据

- `bun test tests/`：**1592 pass / 1 skip / 0 fail**（87.38s，2026-12-09）。
- 目标文件：`commit-gate.test.ts` / `model-fallback-core.test.ts` / `subagent-contract-core.test.ts` / `real-repo-git-budget.test.ts` / `config-guards.test.ts` = **461 pass / 0 fail**。
- 多轮工具探针（`opencode run --standalone --agent general -m <model>`，要求先 glob 再 grep）：
  - `commandcode/minimax/minimax-m3.1-flash` ⇒ glob(11) + grep(99) + 「可用」。
  - `commandcode/deepseek/deepseek-v4.1-flash` ⇒ glob(11) + grep(99) + 「可用」。
  - `kimi-code/k3.1-pro#max` ⇒ glob(11) + grep(99) + 「可用」。
- 修复前复现（已消除）：`detectCommitInvocation("git --version")` ⇒ `isCommit:true` + block；`classifyError(VariantUnavailable…)` ⇒ `client-error`。

## 二、oracle 第 1 轮（治理面）：**BLOCK**

审查域: 治理面；判定行 = `治理面判定: BLOCK`。三条阻断项与处置：

### B1 A3 的分类修复在真实调用链上不可达（高）

- 事实：`VariantUnavailableError` 由 `model-resolver.ts` 在 `SessionContext.load` 阶段抛出，早于 `session.retry` 钩子；`classifyError` 只在 retry 钩子里生效。
- 处置：① `lib/model-fallback-core.ts` 注释明确「**仅请求期**；解析期接不住」；② `docs/model-fallback-usage.md` §6.1 把 `VariantUnavailableError` 与 `ModelUnavailableError` 并列为解析期不可接；③ 具体故障由 `k3.1-pro` variants 声明修复（多轮工具探针通过）；**不再声称「正则已修复变体降级」**。
- 通用「解析期降级」方案：**不在本批**（需另开解析阶段方案并以真实会话证明换链）。

### B2 `model-fallback.json` 含未申报的链改写（高）

- 事实：`metis` 新增 `commandcode/deepseek/deepseek-v4.1-flash` 首候选、`critic` 链前两候选被替换 —— 属**用户 2026-12-09 17:18 的在途改动**，非本批「仅删死 id」。
- 处置：不还原；在 CHANGELOG / 提交说明中**单独归因**，并逐个跑**多轮工具探针**（结果见上，均可用）。
- 若后续要回退用户改动，由用户裁决（本批不擅自还原）。

### B3 治理留痕与预算投影未收口（中）

- 处置：① 新增本记录 + `docs/CHANGELOG.md` v2.106（含用户直令授权出处、builder 写治理面的偏差、链差异、探针）；② `tests/config-guards.test.ts` 的旧预算注释（6s/20s）更新为 12s/45s，并同步回滚清单 `role-class-write-set` edits[113] 的 `find`；③ `bun scripts/rollback-drill.ts .rddf/rollback/role-class-write-set.json --dry-run` ⇒ **DRY-RUN OK**；④ 完整 drill 首轮暴露**清单既有漂移**（`verifierWriteSetBlock` / `VERIFIER_ALLOW_ROOTS` 的退役后测试未清理）⇒ 补 4 条 edit 后重跑 ⇒ **PASS（基线 `a354fdb`）**；`last_drill` 与 registry 状态已回填（`proving → active`）。

## 三、oracle 建议的其余处置

- **A4**：不新增普通 argv 漏判（alias / `git -c alias.x=commit x` 属既有盲区）；把「完全没有子命令 ⇒ 不可能提交」收窄为「**有参数但只含全局选项** ⇒ 在本门禁 argv 语义内不是 commit」，**裸 `git` 保持 fail-closed**；ADR 明写 shell function / PATH wrapper 属 D5 既有盲区。
- **A5**：不翻 enforce（12-05 决策）；文案改为「warn 只改变违例处置，**不改变契约要求**」。
- **A2**：删除方向正确（解析期硬失败会阻断后续候选）；stealth/free 若重新上线，经 catalog + 多轮探针回加。
- **A6/A7**：预算调整是最低成本的修法（未删除断言 / 未把失败改通过）；删除「45s 只可能是真挂死」的绝对表述。

## 四、oracle 第 2 轮（闭合复审，只验 BLOCK）：**PASS**

- **B1 闭合**：`lib/model-fallback-core.ts` 注释明确「仅请求期 / 解析期接不住」；`docs/model-fallback-usage.md` §6.1 并列两类解析期错误；具体故障由 `k3.1-pro` variants 修复（多轮工具探针通过）；不再声称正则修复解析期降级。
- **B2 闭合**：`metis` / `critic` 链 hunk 已单独归因（用户 2026-12-09 17:18 在途改动，非本批产物），未还原；两项候选多轮工具探针通过。
- **B3 闭合**：审稿记录 + CHANGELOG v2.106 已落盘；预算注释 12s/45s 与 helper / 文档 / 回滚清单 `find` 一致；`--dry-run` OK，完整 drill 留待提交后。

## 五、critic（arch + build）：**APPROVE_WITH_CONDITIONS**

`mergeable: yes` / `scope_exceeded: false` / **无 BLOCKER**。SHOULD_FIX / NITS 逐条处置：

| # | finding | 处置 |
|---|---|---|
| S1 | helper 仍写「~45s 只可能是真挂死」，与 per-call 12s 超时矛盾 | ✅ 已改：删除绝对表述，写明 per-call 12s 也会红 |
| S2 | 预算推导以 5.1s 为基准、与实测 6039ms 矛盾 | ✅ 已改：注释按 6039ms / 569s 重写，12s = 旧 6s 被越过的修正 |
| S3 | `hasNonOptionTokenAfter` 与 `parseGitSubcommandIndex` 是两份实现 | ⏸ **本批不改**（属重构，另立项；当前逐形态等价） |
| S4 | 链 id 无存活判据（死 id 会复发） | ⏸ **本批不改**（需新 improvement：链 id ∈ catalog + 多轮探针） |
| S5 | `timeout_ms` 余量与失败语义未写 | ✅ 已改：ADR 代价段补「超时 ⇒ 验证未命中 ⇒ 拒所有提交」+ 常态 87s / 尖峰 569s |
| S6 | 模型表守卫只查第一张表 + 只查模型名 | ⏸ **本批不改**（既有缺口已登记 `model-config-health-2026-12-03-review.md:92`；A1 症状已修） |
| S7 | 注入文案内嵌「当前为 warn」⇒ 长驻进程切档后不一致 | ✅ 已改：文案不内嵌档位，只写「处置由配置决定、契约要求不变」 |
| N1 | `opencode/flint-40b-free` 是否死 id 未探针 | ✅ 已探：glob + grep 多轮工具调用通过 ⇒ **不是死 id** |
| N2 | `detail` 两套语义未注明 | ✅ 已改：接口注释写明 |
| N3 | 旧审稿记录仍写旧注入头 | 不改（归档记录不回改；新旧头并存由 marker 兼容） |

- 未实跑声明：critic 的 shell 被拒，以上验证由 build 侧实跑（461 pass / 全量 1592 pass / dry-run OK）。
