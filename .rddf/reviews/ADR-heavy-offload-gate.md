# ADR-heavy-offload-gate 审稿报告（architect 落盘；审查者只读）

- ADR：`docs/adr/ADR-heavy-offload-gate.md`（Status → **Accepted**（生效范围 = P1 prompt-only；P2 NO-GO），2027-01-02）
- 主题文档：`docs/architecture/heavy-offload-gate.md`
- 审查链：architect 产 ADR → **oracle**（审查域: 其他审查）→ **critic**（`review_profile: arch`）
- 意图陈述（oracle 前置检查点，可判定）：要解决问题 = 本容器（ECI 4C/16G）重活挤占常驻会话，已有 build-budget 不能外派，`~/my-docker-env/aliyun_sandbox.sh` 已就绪但无规则/无门控；范围边界 = 仅本仓 lib/scripts/plugins/AGENTS.md/prompts/tests/docs（+ `.rddf/rollback` 登记与 `lib/build-budget.ts` 只读谓词导出），不改 `aliyun_sandbox.sh` 内部、不改 `build-gate`、无 GPU、不自动改写命令、不防绕过。意图由用户口令「切architect, 把上面的方案落成架构文档，然后再落ADR文档，然后切planner走rdd-workflow流程推进」直接给出，无残留歧义。

## oracle 第 1 轮（REJECT）

判定：`判定: REJECT`（其他审查词表）。定位：否决「当前稿进入 Proposed / 实施 P2 硬门」，不否决方向；四要素形式已齐。

主要 finding（F1–F7 + 小项）：

- **F1** `eci-run.sh` 的「纯薄转发」与「run 自捕获 id」宣称错误（`aliyun_sandbox.sh::cmd_run` 读共享 `latest.id`，多会话取错实例）；生命周期/超时/清理/退出码缺；`RDDF_HEAVY_*` 校验与引号拼装缺。
- **F2** `workdir` 与 NAS 可见性未入纯判据；诊断模板用 `bash -lc '<原文>'` 有引号问题；`BuildRequest.raw` 不能再造原文。
- **F3 / F5** D2 与 D5 政策轴矛盾（一刀切拦全部构建 vs 白名单留本地）；解析边界（`cargo --manifest-path`、`cargo +toolchain`、`command`/`exec`、`ninja -n`、`make -p -j8`、`--target=help`、`ctest --show-only=json-v1`、`cargo test -- --list`）；`HEAVY_LOCAL=1` 归属/精确性。
- **F4** 不依赖插件加载顺序处理 `build-gate` 共存 + 把 `heavy-gate:` 接进 verifier 契约。
- **F7** 范围边界（`.rddf/rollback`、`lib/build-budget.ts`）、L2 登记、V 项可证伪性（P1/P2 标签、删"可选"、startsWith、V5 只测 hook 内、V11 相对基线、新 `tests/heavy-gate-plugin.test.ts`、V6 8 项沙箱矩阵）。
- **F6** 沙箱信任边界（`--mount-nas` RW 挂 4 NAS 含 `/home/ubuntu` 凭据 ⇒ 非 ADR-0006 隔离沙箱，仅可信项目构建；规则不授予只读角色构建权限）。
- 中等/小项：P2 前置量化实测；`-j$(nproc)` 内存感知；删 `du -sh` 门槛；日期统一。

**处置 → v2**：eci-run.sh 改「生命周期监督器」（隔离 `SANDBOX_STATE_DIR` + 显式 `--image-snapshot-id` + 拒绝 `--reuse/--keep/start` + 超时 trap + 退出码 124/125/126 + 参数校验）；D2 改**策略 A**（复用 `judgeRequest(jobs=1)` 判「重并行」+ NAS 可见前缀）；`HEAVY_LOCAL=1` 精确到同段前缀；诊断改 argv 直传 + `--workdir <cwd>`；`prompts/build.md` 段改写（不改 build-gate）+ verifier 契约；范围含 `.rddf/rollback` 与 `lib/build-budget.ts`；信任边界进 D6/D8/INV8；V 项分 [P1]/[P2]；日期改 2027-01-02。

## oracle 第 2 轮（闭合复审，仅验 F1–F7）

判定：`判定: REJECT`（仅针对闭合项）。

- **已闭合**：F1（状态隔离与生命周期主体）、F5（`HEAVY_LOCAL=1`）、F6（信任边界）、F4 的 `build-gate` 共存 prompt 改写与双顺序要求、F7 多数子项、小项（日期 / `du -sh` / 内存感知 / 非零退出说明 / P2 量化前置门）。
- **未闭合 5 组（U1–U5）**：
  - **U1** 纯函数签名缺 `readGenerator`（`JudgeContext` 必填三字段）；按字面调 `judgeRequest(req, {jobs:1})` 会在 Ninja generator 时 TypeError。
  - **U2** 「在 `parseBuildRequests` 基础上后处理」不能复活已被它丢弃的 `make -p -j8`；合成 `BuildRequest` 需未导出的 `scanJobFlags` ⇒ 会复制私有逻辑。
  - **U3** NAS 路径判定未写 `-C`/`--test-dir` 与 `path.resolve` 段边界；诊断文案未规定 shell 转义（`%q` 在下游救不了已拆错的参数）。
  - **U4** 把进程退出码 124/125/126 塞进「无退出码的 Tool.Error 第五类」自相矛盾；缺是否跳过基线对照。
  - **U5** 初始 `declared` 的 `watch[]` 混入 P2 路径（P1 转 `proving` 必红）；registry 与 ADR 落库时点矛盾（M1 提交态红）；V11/回滚留守卫半还原态。

**处置 → v3（最小文字修法，已落 ADR/主题文档）**：

- **U1**：`evaluateHeavyCommand(command, ctx: { cwd: string; readGenerator: (cachePath: string) => string | null })`；调 `judgeRequest(req, { jobs: 1, cwd: ctx.cwd, readGenerator: ctx.readGenerator })`；插件注入 `readGenerator`（同 build-gate 口径）；库内不 import fs。
- **U2**：D1 写清 `parseHeavyRequests` 管线 —— 已导出分词/切段 → 自有 query 集合判放行 → 纯 token 规范化（剥 `command`/`exec`；cargo 子命令归位并移走 `+toolchain`/`--manifest-path` 等错位参数，**job 旗标原样保留**；去掉会被旧 query 误滤的 `-p`/`--print-data-base`）→ shell quoting 拼**单段合成命令串**喂 `parseBuildRequests(syntheticCmd)` 复用其 `scanJobFlags`/`target`/`buildDir` → `segment` 改回原段号 → `judgeRequest`。不复制 `scanJobFlags`。
- **U3**：D2 路径判定统一为 `p = path.resolve(ctx.cwd, targetDir)`（`-C`/`--test-dir` 解析得出就按该目录判；解析不出 ⇒ 保守放行本地，不并存两读法 —— critic SHOULD_FIX 同项一并闭合）；命中 = `p === root || p.startsWith(root + "/")`。D3 文案生成加 `shellQuote`（`<cwd>` 与 `<原 argv>` 逐元素转义；复合串用 `-- bash -lc <shellQuote(完整原串)>`）；V2 加 round-trip 断言（`tokenizeCommand` 后 `--` 之后 token 值 == 原 argv）。
- **U4**：D4 verifier 契约拆两处 —— 第五类 Tool.Error bullet **只加 `heavy-gate:`**（按文案改走 eci-run 外派重跑、禁止 `ac-fail`、不算改实现）；**环境/基建不可用分类处另加一条**：`eci-run.sh` 退出码 124/125/126 + stderr 签名 ⇒ 直接 `blocked`、禁止 `ac-fail`、**不做基线对照**。D1 退出码表补 stderr 首行签名（124 `heavy-run: timeout` / 125 `heavy-run: infra-error …` / 126 `heavy-run: cleanup-error`）。V13 同步。
- **U5**：`declared` 的 `watch[]` 只列 P1 同批路径（`lib/heavy-offload.ts`、`scripts/eci-run.sh`、`tests/heavy-offload.test.ts`）；**ADR 保持未提交 Draft，builder 实现批首步把 registry 条目与 ADR 放同一原子 commit**；P1 落地同批写清单 + `manifest_ref` + `proving_debt`（M10 bootstrap）→ `proving` → drill → `active`；P2 同批把 `plugins/heavy-gate.ts` + P2 测试加入 `watch[]`/清单并退 `proving` 重 drill。回滚分两层（P2 门控单独关闭保留 P1 prompt 投影 / 全机制回滚含 `EXPECTED.lib` 清理、守卫 describe 撤除、`isNonCompilingTarget` 定性）；V11 改为 P2 单独关闭口径。

**预算说明**：oracle 预算 = 每 ADR 1 轮 + 1 次闭合复审 = **2/2 已用尽**；第 3 轮需用户明确批准，**未运行**（U1–U5 已按复审给的最小文字修法闭合，无未应答 finding）。architect 尝试 edit `.rddf/rollback/registry.json` 被 role-gate 拒（architect 写集不含 `.rddf/rollback`）—— 已如实登记，由 builder 实施批补（见 U5）。

## critic（`review_profile: arch`）

`profile: arch`｜`# 审查结论: APPROVE_WITH_CONDITIONS`｜`mergeable: yes`｜`scope_exceeded: false`

- **BLOCKER**：无（已核对 `judgeRequest(jobs=1)` 语义、`parseBuildRequests` 段首判入口、导出件在场、`readGenerator` 注入范式、L2 M1/M4/M7/M9/M10 无冲突、与 `ADR-build-concurrency-budget` D6 verifier 规则通过 D4 显式收窄、P2 以前置门未写成已决、后果/回滚两层齐备）。
- **SHOULD_FIX**（2 条，**均已修**）：
  1. `-C`/`--test-dir` 同句并存两种读法 ⇒ 已统一为「解析得出按该目录判、解析不出保守放行」；V2 补判别语料（`ctx.cwd="<NAS>" + make -C /tmp/x -j8` 放行；`ctx.cwd="/tmp/x" + make -C /home/ubuntu/b -j8` 拒）并同步主题文档。
  2. `--target help` / `--target=help` 语料须在 **Ninja cache 夹具**上断言（防经「无 cache 旁路」侥幸通过）⇒ V2 已写明。
- **NITS**（3 条，**已修**）：Status 行如实反映双审与 oracle 预算；D8 P2 `proving_debt.kind` 补 M10 定性规则（bootstrap 仅当期、跨周期改挂长期债）；V2 补 argv 直传 sanctioned 形态 `eci-run.sh --mount-nas --workdir <cwd> -- make -j8`。
- **验证建议**（留给 build/verifier 实施后执行）：`bun test tests/heavy-offload.test.ts`、`bun test tests/build-budget.test.ts`（零行为回归）、`git ls-files -s scripts/eci-run.sh` = `100755`；`-C` 判别语料；Ninja cache 夹具；P2 时点按 M10/V18 机判 `proving_debt` 与评审名单。

## 收口：ADR 完成的标志（`prompts/build.md` 五条）

1. 四要素齐（元数据 / 选项对比表 10 行 / 独立后果章 / 前瞻 Verification V1–V13）—— ✅
2. oracle + critic 双审完成；critic 无 BLOCKER ⇒ 无需 critic 复审 —— ✅（oracle 2/2，第 3 轮未获批准未跑，已如实登记）
3. Status 已从 Draft 转已决 → **Proposed** —— ✅
4. 关联 change 已登记（`backlog: heavy-offload-gate`）—— ✅（待 planner 立项回填指针与 AC 映射）
5. 审稿报告已落 `.rddf/reviews/ADR-heavy-offload-gate.md` 且 ADR 元数据有指针 —— ✅

---

# 第 2 轮收口审（2027-01-02 · change 归档后回填）

- **ADR 变更**：Status `Proposed → Accepted`（生效范围 = P1 prompt-only）· 关联 change `backlog:` → `openspec/changes/archive/2027-01-02-heavy-offload-gate/` · AC 映射逐条 V↔AC 回填 · D3「P2 前置门」补实测结论与用户签批（并修 typo「上牙」→「前置门」）· Verification 段头补分期状态注记（P1 PASS / P2 N/A）· V13 去掉 P2 归属的「并断言双顺序用例（V7）存在」子句 + 措辞对齐 D4/AC6/落盘文本。主题文档 4 处状态同步跟随（`docs/architecture/heavy-offload-gate.md`）。
- **意图检查点（oracle 前置）**：意图明确且不存在 ≥2 种合理解读 ⇒ 直接调 oracle，metis 未先行（无「意图只有用户知道」的隐藏意图）。意图来源 = 用户口令「切 architect」（回填 ADR 元数据/分期口径 + 裁定 Status）与 handoff 的 architect 任务项；范围边界 = 仅 ADR 元数据与分期口径，不改 D1–D8 的决策内容、选项表、后果章、回滚两层，不新增/不改 V 条目语义。
- **审查域**：**其他审查**（ADR 行；按 2026-11-14 本仓特例，`docs/adr/**` 不属治理面）。

## oracle（本轮 · 判定 REJECT → B1 闭合）

判定：`判定: REJECT`（其他审查词表）。

- **BLOCKER B1（已闭合）**：本轮新增 `V13↔AC6` 绑定与「P1 全 PASS」声明，与 V13 正文的旧措辞（「只含 `heavy-gate:`」「另有两项」「不产生 `ac-fail`」）自相矛盾，且与 D4（`只加` / `另加一条` / `禁止`）、AC6、落盘文本 `prompts/build.md:348-349`（同一 bullet 同时含 `build-gate:` 与 `heavy-gate:`；eci-run 退出码为**单列一条** bullet）与已 PASS 测试 `tests/heavy-offload.test.ts:187-204` 冲突 ⇒ 命中文档内自相矛盾。**闭合方式**：V13 整行按 oracle 给出的可照抄文本替换；复验 `prompts/build.md:348-349` 与 `tests/heavy-offload.test.ts:187-204` 一致。
- **SHOULD_FIX（3 条，全部采纳）**：S1 = AC7 的「对照准绳」写法（以归档 change 的 AC7 正文为准绳 + 指向 §D1/§D7 与实测报告 §1.1）；S2 = AC10 自承载注明（本批闭合元数据回填 carryover）；S3 = AC9 侧注记（V6 对比侧 + §D3 的 P2 前置门结论）。
- **NITS（2 条，全部采纳）**：N1 = V7 末句冗余 ⇒ V7 恢复原文（分期归位只体现为 V13 删除该子句，不在正文留迁移过程注记）；N2 = Status 括号格式 ⇒ 按 oracle 建议的整行写法。
- **三个待裁定关键点的 oracle 结论**：① Status 转 `Accepted（P1 范围；P2 NO-GO）` 诚实且不误导读者认为 D3 门控已落地（D3 写明插件不落盘 + Verification 分期注记 + D8「P2 永不落地则 P1 的 `active` 条目自然完备」）；② AC7/AC8/AC10 无独立 V 条目**不会**让 verifier 无从对照（AC 映射规则方向 = 每条 V 标注对应 AC；verifier 判据来源优先级 = proposal `Acceptance` > ADR Verification；三条已由 verifier 按 proposal AC 实验留证 `.rddf/reviews/heavy-offload-gate-verify.md:30-33`）；③ V13→V7 迁移方向正确且**未**掏空 `[P1]`（V13 剩余两条即 AC6 的实测承载）。
- **oracle 已排除的替代方案**：不给 AC7/AC8/AC10 新增 V14–V16（会把已执行完的实测倒写成前瞻判据）；不删 `[P2]` 的 V 条目（会让正文交叉引用悬空）；不动 `docs/CHANGELOG.md`（历史快照 + 被清单 `edits[].find` 逐字锚定）。

## critic（第 2 轮 · `review_profile: arch`）

`# 审查结论: APPROVE`｜`mergeable: yes`｜`scope_exceeded: false`｜BLOCKER **0** · SHOULD_FIX **0** · NITS **3**

- **B1 闭合确认**：V13 新措辞与 `prompts/build.md:348-349`、已 PASS 测试 `tests/heavy-offload.test.ts:187-204`、D4（`:85-86`）、AC 映射 `V13↔AC6` 四方一致；`[P1]` 标签不再超期承载 P2 内容。
- **元数据真实性**：AC 映射逐条与归档 proposal `## Acceptance` 编号核对无漂移；关联 change 指针指向真实存在的归档目录。
- **Accepted 分期口径**：Status 行 + D3 前置门 bullet + Verification 分期注记三处互锁；与 D8、§回滚两层、风险表相容；签批是已决事实（非把未决写成已决）。
- **主题文档 4 处同步**：机械状态更新，数字与 ADR / 实测报告一致；主题文档在清单 `delete[]`（目标存在约束不受影响）。
- **NITS（均为后续项，不阻塞本轮）**：
  1. `docs/architecture/README.md:13` 索引行摘要陈旧（「P2 待 AC9 门」）—— **刻意保留**：该行被清单 `edits[9]` 逐字锚定（`find` 须在当前工作树恰好命中 1 次），改它须同批重切 `find` + 重跑 drill ⇒ 属 L2 另案（builder）；权威当前态已上移到主题文档与 ADR。
  2. `.rddf/rollback/registry.json:426` `notes` 仍写「ADR…Proposed」—— 描述字段、不参与 drill 语义 ⇒ 建议与 NITS-1 同一 L2 批次顺手更正。
  3. 主题文档模块图/模块表仍按设计蓝图列 `plugins/heavy-gate.ts` 接线（无 N/A 标记）—— 文档头已声明「P2 不建」兜底，属既有蓝图内容、非本轮增量 ⇒ 可选优化。

## 本轮验证（工具证据）

- `bun test tests/rollback-manifests.test.ts tests/rollback-registry.test.ts` → **114 pass / 0 fail**（13 条 `edits[].find` 仍各命中 1 次；ADR 与主题文档**无** `edits[]` 锚点 ⇒ `last_drill` 未受影响，**无需重 drill**）。
- `bun test tests/heavy-offload.test.ts tests/config-guards.test.ts` → **283 pass / 0 fail**（含 V13 文案断言 `:187-204`）。
- `grep -c "P1 已落地，P2 待 AC9 门" docs/architecture/README.md` → **1**（README 锚点完整性旁证）。
- `openspec validate heavy-offload-gate` → valid（归档前）。

## 收口：ADR 完成的标志（`prompts/build.md` 五条）—— 本轮复核

1. 四要素齐（元数据 / 选项对比表 10 行 / 独立后果章 / 前瞻 Verification V1–V13）—— ✅
2. oracle + critic 双审完成；本轮 critic `APPROVE` 无 BLOCKER（oracle 本轮 REJECT 的 B1 已闭合，无未应答 finding）—— ✅（本轮 oracle 1 轮 + critic 1 轮；首轮 oracle 2 轮 + critic 1 轮见上文）
3. Status 已从 Draft 转已决 → **Accepted**（生效范围 = P1 prompt-only；D3 工具层门控 P2 按 AC9 NO-GO + 用户签批不实施）—— ✅
4. 关联 change 已落库 → `openspec/changes/archive/2027-01-02-heavy-offload-gate/`（已立项并归档；AC 映射逐条回填）—— ✅
5. 审稿报告已落 `.rddf/reviews/ADR-heavy-offload-gate.md` 且 ADR 元数据有指针 —— ✅

**遗留（交后续，不在本轮范围）**：NITS-1（README 索引行）＋ NITS-2（registry notes）⇒ 一并归 L2 另案（清单 `find` 重切 + 重 drill，builder 走 L2 流程）；NITS-3（主题文档模块图角标）⇒ 可选。

## 后续项闭合记录（2027-01-02 · builder 侧 L2 批次）

NITS-1 + NITS-2 已按 **ADR D5 的 L2 状态机**闭合（同一批内完成「撤证据 → 退 `proving` → 隔离副本 drill → 回填证据 → 转回 `active`」）：

1. **清单锚点重切**：`docs/architecture/README.md` 索引行摘要改为「P1 已落地并验收 PASS，P2 按 AC9 量化门 NO-GO + 用户签批不实施」，清单 `edits[9].find` 与该行**逐字相等**（含尾换行）；清单 `notes` 的 change 路径订正为归档路径 `openspec/changes/archive/2027-01-02-heavy-offload-gate/`。
2. **registry notes**：ADR 状态 `Proposed` → **Accepted**（生效范围 = P1 prompt-only；D3 工具层门控 P2 按 AC9 NO-GO + 用户签批不实施）。
3. **L2 状态机**：commit `14c67ec` 撤 `last_drill` 退 `proving`（挂 `proving_debt` = bootstrap / epoch 1 / `drill_pass` / since 2027-01-02）→ 隔离副本 drill **PASS**（`bun scripts/rollback-drill.ts .rddf/rollback/heavy-offload-gate.json`，回滚后 `bun test tests/` 全绿）→ commit `6be6a14` 回填 `last_drill{sha=14c67ec…, at=2027-01-02, result=pass, content_hash=e561b8c7…}` 并转回 `active`。
4. **验证**：`bun test tests/rollback-manifests.test.ts tests/rollback-registry.test.ts` → 114 pass / 0 fail（13 条 `edits[].find` 各命中 1 次；ADR 与主题文档**无** `edits[]` 锚点 ⇒ 本批未改 `delete[]` 目标 ⇒ 回滚面不受影响）。
5. **NITS-3（主题文档模块图/模块表仍按蓝图列 `plugins/heavy-gate.ts` 接线）** ⇒ 保持不做：文档头已声明「P2 不建」，属既有蓝图内容，改动收益低于其引入的「蓝图 vs 现状」歧义。

⚠ **drill 首跑失败的取证**：首跑 `bun test tests/` 退出 1，3 个失败全为 **~5000ms 超时**（D11 收敛判据 V31/V32/V35，`tests/plan-topics-lifecycle.test.ts`）；同批隔离复跑该组 **7 pass / 0 fail**（每个 ~3.3s，紧贴 5s 默认超时）⇒ 判定为**机器超载导致的超时抖动**（宿主 load 16+ / 4 核），**与本批改动无关**；重跑 drill 即 PASS。
