# Tasks — model-fallback-free-tier

> 实施计划：`.rddf/plans/model-fallback-free-tier.md`（TDD 5 步）；设计裁决：`design.md`；判据真源：`proposal.md` 的 AC 表。
> 每条 task 的「红→绿→验」细节在 plan 里；此处只做进度勾选。

## 阶段 0：解除提交门基线红

- [x] T1 回滚登记：`registry.json` 增条目（`proving`）+ 既有条目退 `proving`；`model-fallback.json` 增 `adr_related` + **删 `last_drill`** ⇒ `bun test tests/rollback-registry.test.ts` 绿（基线红 → 绿）
- [x] T2 提交规划批次（ADR + 规格 + 审稿报告 + 两份 improvement + 两份 proposal + 登记改动）⇒ 提交门两条命令全绿（commit `ad07514`；全量 1709 pass / 1 skip / 0 fail）

## 阶段 1：内核（纯逻辑）

> ⚠ **实施顺序合并说明**：T4（候选合并）与 T5（组链段标记）的**内核部分**已连续完成；**插件接线（T9）延到内核全部就绪后一次做完** ⇒ 避免出现「free 段已解析但还没进链」的半截实现态（那正是 ADR D13 点名的「配了但没反应」静默失效形态）。

- [x] T3 分类器修正：额度三写法同档 + `rate limit exceeded` 仍 `rate-limited`（红 → 绿）+ `:196-197` 注释改写
- [x] T4 `parseConfig` 解析 `free` 段 + `FallbackConfig.free`
- [x] T5 候选合并移入内核（`mergedCandidates` ⇒ free/paid 分列）
- [x] T6 `buildChainWithTiers`：段标记 + 付费归属优先去重 + `freeKeys`
- [ ] T7 选段（按错误类 × 当前位置）+ 两态返回（段耗尽 ≠ 全链耗尽）
- [ ] T8 free 段独立计数（不吃付费链预算）

## 阶段 2：宿主接线与配置

- [ ] T9 插件接线：per-session 缓存改存 `BuiltChain` + 日志行标段
- [ ] T10 配置迁移：`model-fallback.json` 增 `free` 段 + 从 `chains` 移除 19 处（10 个 agent）

## 阶段 3：守卫、登记与收尾

- [ ] T11 真实配置判据（AC11）+ 两条迁移负例（AC12）+ 真实配置下的档位落点（AC13）
- [ ] T12 catalog 守卫覆盖 `free` 段（collector + `refs_digest` + `--refresh`）+ 判别力负例（AC15）
- [ ] T13 `.gitignore` 登记 `.rddf/state/.planner-handoff.json`
- [ ] T14 回滚清单收尾（`delete[]` / `edits[]`：分类器行 + `free` 段 + `parseConfig` 行）
- [ ] T15 手册同步 `docs/model-fallback-usage.md`（free 段语义 + 「不判定是否真的免费」+ 「硬不可用才进 free 段」）
- [ ] T16 全量回归：`bun test tests/` + `bash scripts/check-upstream-anchors.sh` 全绿 ⇒ 提交实现批次
- [ ] T17 隔离副本演练 `bun scripts/rollback-drill.ts .rddf/rollback/model-fallback.json` ⇒ PASS ⇒ 回填 `last_drill` + 两条目转 `active` ⇒ 提交收尾批次

## 遗留（不在本 change）

- [ ] 登记 `backlog: free-tier-stickiness-bound`（free 档在非交接会话上的停留上界 = 架构决策 ⇒ architect 处理）
- [ ] ADR 元数据的「关联 change / AC 映射」回填为两个 change 名（architect 动作 ⇒ builder 不改 `docs/adr/**` 的决策面）
