# ADR-front-pipeline-orchestration C 修订（B-1 checker 覆盖补齐 + critic SHOULD_FIX 消歧）— 审稿留档（2026-12-30）

- 审查对象：`docs/adr/ADR-front-pipeline-orchestration.md` —— 新增元数据 `修订（2026-12-30，B-1 checker 覆盖补齐 + critic SHOULD_FIX 消歧）` 行 + D1.6 四处 inline（计划形状/重派/scope 语义/已知差距）+ 选项表「每次重试直接新建整个 run」行 + 审稿报告行。
- 触发：backlog（`front-pipeline-orchestration` 归档遗留）—— ① B-1 checker 与 D3.1「pipeline D6–D9 判据全集」的覆盖差距；② B-2 critic SHOULD_FIX 4 条的 ADR 侧（重派语义措辞张力、`<run-root>` 内非节点目录 scope 跨节点撞车、`MAX_PIPELINE_NODES` 定值、plan 不落盘措辞）。
- 审查配对：ADR 修订 → oracle → critic（arch 档）。

## 意图陈述

- 要解决的问题：D3.1 写了「pipeline D6–D9 判据全集」但无单一真源/枚举，B-1 checker 只覆盖子集而被登记为「已知差距」；以及 B-2 审稿遗留的 4 处 ADR 措辞/口径张力。
- 范围边界：只改 `docs/adr/ADR-front-pipeline-orchestration.md`。不改 V 文本编号、不改 AC 枚举（留给 planner 后续补行）、不改实现代码、不改其他 ADR。
- 方案：① checker core 的 D6–D9 判据全集以 `scripts/pipeline-handoff-check.ts::checkTrial` 已实现判据为单一真源并逐条枚举（含分档与「复用其导出解析函数」要求），实现归后续 change；② 重派消歧（改 plan/放弃 ⇒ 新 run；同 run `supersedes` 生产者不在本 ADR/B-2 范围；显式重派 = 新 submit ⇒ 新 handle/generation/run；选项表该行不替代同 run 代数）；③ `<run-root>` 内 non-node scope 一律拒（防跨节点撞车）；④ `MAX_PIPELINE_NODES = 8` 定值；⑤ 点明 plan 本体不落盘、幂等指纹走内存幂等存储。
- 风险/代价自述：改动 Accepted ADR 的决策约束（需用户签批）；把 `checkTrial` 判据搬进 checker core 存在双实现漂移风险（故要求复用导出解析函数 + 后续补等价性测试）；禁止 `<run-root>` 内共享目录会排除「节点共享暂存」用法（当前无既有用例依赖）。

## oracle（第 1 轮）

判定：**REJECT**（`ses_d39fe6622ffekE9KZh8sTM1YNC`）。主要问题（原「修订行单格枚举」版本）：

1. 枚举与 `checkTrial` 实际不符：`acceptance_failed` 非 `checkTrial` code（应归 `result_acceptance_invalid`）；漏 `trial_empty`/`upstream_not_consumable`/`result_missing`/`manifest_missing`；`info` 级 `handoff_shape_self_reported`/`evidence_self_reported` 被卷进 current blocking（后者只要填时间戳就触发 ⇒ 正常上游假红，违背父 ADR D7.2/V11）；`evidence_self_reported` 错归 §9；`unobserved` 未覆盖 RESULT/manifest 读取异常（readNode catch 路径）与 `parseLedgerStrict` 前置。
2. 把 `checkTrial` 实现细节错锚为规范真源；分桶与父 ADR D6–D9 不符且 ⑥ 借 V03 重定义了「D6–D9 全集」外延 ⇒ 撞 Parent/D7/V09「不改 pipeline 判据」。
3. 防漂移无效：5 个 parser 早已被 core 复用，真正漂移的内联谓词未共享；join 求值方向未定义（`checkJoin` 按 `selected.has(f.node)` 会丢掉挂在消费方 id 的边判据）；等价域未写；Brief 模板（`PIPELINE_NODE_PROTOCOL` 双份 + 裸 `manifest.md` 串）会与 `input_ref_pointer_mismatch` / `handoff_brief_too_large` 确定性自撞；新旧 code 无归并表。
4. 窗口期假绿：`audit.gate === "clear"` 现行语义与「补齐前不得声称全集」自相矛盾。
5. 重派消歧改错范围层级（把 critic 原意「不在本 change 实现范围」改成「不在本 ADR 范围」⇒ 否掉 D4 主语/D4.4/D1.5/D5.3）；选项表「仅用于」字面未消；丢 D1.4「终止旧 run」前提（在飞旧 run 撞槽）；授权态改 plan 未提 D7。
6. 文档落位：枚举应落 D3.1 子条（元数据单元格过长）；签批态标记；留档占位需真实回填。

已按上述逐条改写（见 git diff；当前版本）：D3 新增第 6 条（规范真源=父 ADR D6–D9 + D3.1、父 D9 显式排除、四档分档、重分桶枚举、新旧 code 归并表、共享导出纯谓词、join 求值方向、等价域、Brief 兼容前提、生效时点、实现归属同一后续 change）；D1.6 inline 四处 + 结果映射生效前提 + 选项表一行 + 修订行瘦身旁注「（C 修订，待用户签批）」。

## oracle（第 2 轮，窄复审）

判定：**REJECT（仅 2 处一句话级残留）**（`ses_d39fe6622ffekE9KZh8sTM1YNC`）。其余各项（规范真源/父 D9 排除、四档分档、归并表、防漂移、join 方向、Brief 兼容、生效时点、重派消歧、③④⑤、落位/签批态/范围）均已闭合。残留：

1. `run_id_missing_or_mismatch` 在从修订行搬到 D3.6 重分桶时漏列（`checkTrial` 35 个 code 中唯一漏项）。
2. 等价域未扣除自声明加严差异（`manifest_missing` 链尾加严、`node_id` 缺失判不一致、`trial_empty` 的 core 分档为 `unobserved` vs `checkTrial` blocking）。

处置（按 oracle 建议原句补齐，仅两处文本）：
- D3.6 父 D6 桶补 `run_id_missing_or_mismatch`（RESULT §1 / manifest / run 根 basename 三者一致，含 D1.3 basename 校验）。
- D3.6 等价域补自声明差异豁免句（`manifest_missing` 链尾 / `node_id` 缺失 / 空 run `trial_empty` 只比对 code 与 `gate==="blocking"`）。
- 机械核对：D3.6 枚举含 `checkTrial` 全部 **35/35** 个 code（0 漏）。
- ⚠ 预算说明：oracle 预算（1 轮 + 1 次复审）已用尽，未再开第 3 轮 oracle；两处为 oracle 原句指定文本，闭合由机械核对 + 交 critic 复核。若需第 3 轮极窄确认须经用户批准。

## critic（arch profile）

结论：**APPROVE · mergeable: yes · scope_exceeded: false · 0 BLOCKER · 0 SHOULD_FIX**（`ses_d39ee9b18ffeXI36h0Pw7u2vny`）。

- 核过：父 ADR D6–D9 语义未被暗改（分桶可回溯、父 D9 排除有据且未改写）；`checkTrial` 35/35 code 全覆盖（含 `run_id_missing_or_mismatch`/`trial_empty`/`result_missing`/`manifest_missing`/`upstream_not_consumable`）；两个 `info` 码分档与父 D7.2/V11 一致；新旧 code 归并表与 core 现状相符；`manifest_missing` 链尾加严与等价域豁免已闭合；防漂移复用清单均为 `scripts/pipeline-handoff-check.ts` 实际导出；`listNodeDirs` 把 run 根下目录当节点 ⇒ scope 禁令动机有代码依据；重派消歧无范围层级错误、D4 文本零 diff、D1.5/D5.3/选项表自洽；内存幂等存储陈述属实；生效时点自洽（未写成已决）；V01–V10 零 diff。
- NITS（记录不阻断，未再改 ADR 文本以免偏离已审产物）：
  1. D3.6 分档段首句可补 `trial_empty` 例外指针（例外已在枚举行内）；
  2. D3.6 真源句可补「及本篇 D1.3/D2 相关条款」；
  3. D3.6 标题字面略宽（全集实际限定 D6–D9+D3.1 覆盖差距）；
  4. 实现归属行可明示同 run `supersedes` 生产者是否同批（留给 planner 立项时钉死）。
- 签批程序：当前仍处「（C 修订，待用户签批）」态；**须用户签批**后方可去标、回填日期并提交；签批前不派发实现。

## 用户签批（2026-12-30）

- 用户签批：**已签批（2026-12-30）**（user 口令「签批」）。
- 已按签批收口：移除 inline 的「待用户签批」标记（改为「2026-12-30 已签批」）、修订行回填 `**2026-12-30 用户签批**`。
- 后续（planner 立项）：后续 change 实现 D3.6 checker 全集补齐 + D1.6 scope 禁令 + 在飞旧 run 拒新 submit + Brief 兼容；在 proposal 写新 AC 编号并挂 V03/V04/V05，立项回填本 ADR `AC 映射` 行；4 条 critic NITS 立项时一并考虑。
