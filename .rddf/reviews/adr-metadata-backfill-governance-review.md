# 治理面审稿留档：ADR 元数据回填 + Status 修订史外移（待办 1）

- 日期：2026-12-29
- 角色/写者：architect（主会话，cwd = `/home/ubuntu/.config/opencode`）
- 审的 patch（主仓工作树，3 文件；另有他人脏文件不在内）：
  - `docs/adr/ADR-backend-handoff-role-class.md`（Status → 当前态；新增 `| 修订 |` 行承载 3 条修订史 + 2026-12-29 元数据订正注）
  - `docs/adr/ADR-front-engineering-pipeline-handoff.md`（关联 change 回填归档路径；AC 映射回填 V16–V22 ↔ AC-16..AC-22（AC-21 deferred → B）+ AC-23..AC-31；修订行陈旧措辞两处订正）
  - `tests/config-guards.test.ts`（AC10 用例改读 `| 修订 |` 行 + Status 当前态/不含「修订」断言；A 批投影守卫 ③ 段改 Status+修订行断言与 5 条突变）
- 决策依据：`prompts/build.md:283`（SHOULD_FIX「元数据头膨胀」）；A 的治理面审稿 critic SHOULD_FIX-1（`.rddf/reviews/front-engineering-pipeline-handoff-revision-2-governance-review.md`）；同仓 `| 修订 |` 行 8 篇先例
- 验证：`bun test tests/config-guards.test.ts` → **189 pass / 0 fail**；`bun test tests/rollback-manifests.test.ts` → **56 pass / 2 fail**（预期：清单锚点漂移，见下方交办）

## oracle（治理面，`审查域: 治理面`，第 1 轮）

**治理面判定: PASS-WITH-NOTES**

- patch 内容核验通过（事实一致 / 守卫未放宽 / AC10④ 不误伤 / 写集合规）。
- 高风险均为**交接编排**（非 diff）：
  1. `front-engineering-pipeline-handoff.json` 实际断 **3 条** `find`（per-file 第 2/3/4 条 = `edits[132..134]`），不是 1 条；
  2. 本 patch **不能单独 commit**（commit-gate 硬跑 `bun test tests/`，现 2 fail ⇒ 拒）⇒ 必须与 builder 清单重切同批提交；
  3. 重切必触发 V8 `content_hash` 失效 ⇒ 同批须撤 `last_drill` + 3 个 registry 条目（`backend-handoff-role-class` / `class-write-scope-alignment` / `front-engineering-pipeline-handoff`）转 `proving` + `proving_debt: {kind:"bootstrap", review_epoch:1, close_conditions:["drill_pass"], since:"2026-12-29"}`，drill 后回填转 `active`。
- 3 条 NIT 已采纳：ADR-front 修订行时态/消歧（「已随修订案回填 AC-16..AC-31」「（已同批签批生效）」「首个 change 的 proposal.md」）、守卫用例标题与错误文案（`修订行缺`）。

## critic（第 1 轮）

**结论：APPROVE · mergeable: yes · scope_exceeded: true · BLOCKER 无**（arch / build 两档均 APPROVE）

- arch：元数据回填与事实逐条一致（归档目录 / AC 映射 / deferred 标注 / 双 ADR Status）；Status→修订外移有据、内容忠实、无第二真源。
- build：AC10 判据面等价迁移且 `startsWith` 更严；5 条新突变逐条推演命中；仓库既有守卫不误伤。
- SHOULD_FIX：
  1. `docs/adr/ADR-class-write-scope-alignment.md:147/:220` 两处「Status 行后续修订记录」指针因外移而陈旧 ⇒ **scope_exceeded=true，记 backlog 下批治理面 patch 订正**（不在本批返工）。
  2. `ADR-backend-handoff-role-class.md` 的 `| 修订 |` 行未记录本次元数据外移 ⇒ **已采纳**：行尾补「**2026-12-29 元数据订正（不变更决策）**：Status 行收敛为当前态、版本史外移本行」（同类先例 `ADR-governance-paths-ownership.md:14`），重跑 config-guards 189 pass。
- NITS：基准判别力断言 `some(e => e.includes("修订行缺"))` 冗余（`toEqual([])` 成立时恒假；原版已有）⇒ 记录不修。
- 验证/交接：本 patch 与 builder 清单重切 + drill 同批提交（见下）。

## 交办 builder（切 builder 后执行；本工作树已含本 patch 未提交改动）

1. **重切清单（同批一次改全）**：
   - `.rddf/rollback/role-class-write-set.json`：`edits[111]`（`tests/config-guards.test.ts` 上 per-file 第 9 条）→ 新 AC10 测试块 `find`（含尾界 `\n\n`），`replace` 保持 `""`；
   - `.rddf/rollback/front-engineering-pipeline-handoff.json`：`edits[132..134]` **三条全部**（`edits[131]` 仍命中不动）→ 4 段在 `tests/config-guards.test.ts` 新投影守卫区段上连续无重叠切分，`replace` 维持首段 `"\n"` 后接 `""`；每段 `find ≤ 2894`、无 `sep`/多行 `|` 表格块。
2. **V8 / M10 过渡态同批**：两份清单删 `last_drill`；`registry.json` 把 `backend-handoff-role-class` / `class-write-scope-alignment`（共用 `role-class-write-set`）与 `front-engineering-pipeline-handoff` 三条改 `state:"proving"` + `proving_debt {kind:"bootstrap", review_epoch:1, close_conditions:["drill_pass"], since:"2026-12-29"}`（**不进** `rollback-proving-review.md` 名单；不带 `retirement_requires`）。
3. **commit #1**：本地跑 `bun test tests/config-guards.test.ts tests/rollback-manifests.test.ts tests/rollback-registry.test.ts` + `bun scripts/rollback-registry.ts` 全绿；**按路径显式 stage**（2 篇 ADR、`tests/config-guards.test.ts`、2 份清单、`registry.json`、本留档；避开他人脏文件 `model-fallback.json` / `.rddf/reviews/task-4-idempotency-persistence-decision.md`）→ `git commit`（commit-gate 会跑全量）。
4. **drill**：在 commit #1 HEAD 上分别跑 `bun scripts/rollback-drill.ts .rddf/rollback/role-class-write-set.json` 与 `bun scripts/rollback-drill.ts .rddf/rollback/front-engineering-pipeline-handoff.json`（如遇 `AC10④` 类负载超时抖动，定向复跑确认后重跑 drill）。
5. **commit #2**：回填两份清单 `last_drill{sha:<commit #1 sha>, at:"2026-12-29", result:"pass", content_hash:contentHash(清单)}`、3 个 registry 条目转回 `active` 并删 `proving_debt`；复跑 `rollback-manifests`/`rollback-registry` + `rollback-registry.ts` 后显式 stage 5 文件提交。
6. **另项（builder 修复笔误）**：归档 `openspec/changes/archive/2026-12-29-front-engineering-pipeline-handoff-revision-2/proposal.md` 有一段重复的 `## Capabilities` + `## Impact`（builder 上批改 AC 编号时 python 切片笔误，48-62 行处）⇒ 删除第二份（保留 Why / What Changes / Capabilities / Impact / Acceptance 各一份）。

## 遗留（记 backlog）

- `docs/adr/ADR-class-write-scope-alignment.md:147/:220` 的「Status 行」指针订正（下批治理面 patch）。
- critic NITS 的冗余断言（可留）。

## builder 收口（2026-12-29）

- commit #1 `2bd44d8`：2 篇 ADR + `tests/config-guards.test.ts` + 2 份重切清单 + `registry.json`（3 条目 `proving` + bootstrap 债）+ 本留档 + B 治理面批（`prompts/front.md` §九、ADR-front-delegated-decision-authority、B 留档）。
- 重切实测：`role-class-write-set.json` edits[111] = 新 AC10 块（680 字符，含尾 `\n\n`）；`front-engineering-pipeline-handoff.json` edits[131..134] = 4 段连续无重叠（2687/2618/2659/2459），首段 `replace "\n"` 余 `""`。
- drill（隔离副本，commit #2 `64af1b0` 树）：`role-class-write-set` **PASS**、`front-engineering-pipeline-handoff` **PASS**（`bun test tests/` exit 0）。
- commit #3：回填两清单 `last_drill`（sha `64af1b0`、at 2026-12-29、result pass、content_hash 见各清单）+ 3 个 registry 条目转回 `active` 并删 `proving_debt`。
- 附：归档 proposal 重复 Capabilities/Impact 段已去重（同一批）。
- 遗留不变：`ADR-class-write-scope-alignment.md:147/:220` 陈旧指针（backlog）；critic NITS 冗余断言。
