# ADR-heavy-offload-gate 审稿报告（architect 落盘；审查者只读）

- ADR：`docs/adr/ADR-heavy-offload-gate.md`（Status → **Proposed**，2027-01-02）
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
