# 审稿记录：ADR-front-engineering-pipeline-handoff

> 对象：`docs/adr/ADR-front-engineering-pipeline-handoff.md`（Draft → Proposed）
> 日期：2026-12-22
> 角色：build 主会话（general）承接治理任务；审查者：oracle → critic（arch 档）

## 1. oracle 第 1 轮

**判定：REJECT**（审查域=未声明，默认其他审查）

根因（5 类）：

1. **终态时间语义不成立**：同步 `delegate` 的 ledger 行 `recorded_at` 取自 prompt 前构造的 `ledgerBase`（`lib/delegate-core.ts`），不是完成时刻；checker 又把任何非 busy `outcome` 当终态；wait 超时可能带陈旧 `outcome` ⇒ 「上游完成后才派发下游」可假绿（试验 F4 倒挂即此实现表象）。
2. **`goal_key.intent` 是目标/session 身份，不是一次执行的身份**：重复 run / 重试 / resume 会错配历史 ledger 行；checker 映射取最后一个。
3. **`ledgerGoal` 存在时跳过完整 `brief-received.md`**：`task`/`acceptance`/`constraints` 的正文搬运与体积可漏检。
4. **依赖与 join 的 fail-open**：§2 空/畸形行令边消失并跳过后继判据；manifest 指针只做字面包含匹配；`run_id` 仅查 RESULT（未查 manifest）。
5. **与既有 ADR 冲突**：草稿原方案「sync delegate 新增 `event:"dispatched"` 行」与 `ADR-front-knowledge-capability` D5「单次 delegate 不产生两行」及 `ADR-front-multi-backend` D1/V45「ledger 行时机不变」正面冲突。

处置（已全部写入 ADR）：

1. D2.1 新增 `dispatched_at` / `completed_at`（仅 settled 时写）/ `settled`（与 outcome 正交）；顺序判据只用独立时间戳；D1 闭环约束 3 + V10；V07 增 fixture（A 开始 < B 派发 < A 实际完成；wait 超时仍运行）。
2. D2.2 改执行级唯一关联 `dispatch_id`（插件生成 → 简报 → RESULT §1/manifest → ledger 行）；checker 只按 dispatch_id 精确唯一关联；缺失/重复/多匹配 ⇒ 阻断；选项表否决 goal_key.intent 关联。
3. D1 闭环约束 2 + V12：有上游节点必需 `brief-received.md`；完整简报搬运/体积始终受检，ledger goal 另单独核验（两证据面互不替代）。
4. D1：§2 无上游须 `- (none)`、畸形行阻断；简报指针集合与 input_refs 集合必须一致；manifestPath 以 trial 根规范化后必须恰好解析到 `<trial-root>/<上游>/manifest.md`；run_id 在 RESULT 与 manifest 均须一致；V01–V03。
5. 撤回「新增 dispatched 行」方案，改为**保持单行/行时机不变、仅追加 5 个字段**；D5 关系声明 + 选项表把「新增行」列为否决；V14 回归既有行数/时机测试。

## 2. critic 第 1 轮（arch 档）

**判定：APPROVE_WITH_CONDITIONS**｜`mergeable: yes`｜`scope_exceeded: false`｜无 BLOCKER。

SHOULD_FIX（2 条）：

1. 异步 `dispatch` 路径边界未声明 ⇒ 已在 D2.4 末段补：本篇按同步 delegate 定义；async `dispatched` 动作行无 dispatch_id/settled ⇒ `--ledger` 严格模式恒阻断（可见拒绝），支持异步节点属范围外、另立裁决。
2. `settled` 对 `unverified` 取值二义 ⇒ 已在 D2.1 钉死：`settled` 表示 wait 已落定、与 outcome 正交；`unverified` 行 settled=true 但可消费性门仍拒；V07 补句。

NITS（已顺带收敛）：

- 元数据 Status 行去掉过程性表述（审稿过程见本报告）。
- D1 闭环约束 2 补「有上游的」限定。

## 3. oracle 第 2 轮（只验闭合）

**判定：APPROVE**（审查域: 其他审查）

5 条 REJECT findings 均闭合（是/否逐条给依据）；新增 diff 无 BLOCKER。末句：可进入后续审稿／签批流程。

## 4. critic 第 2 轮（复审：继承第 1 轮 arch）

**判定：APPROVE**｜`mergeable: yes`｜`scope_exceeded: false`

- 上一轮 2 条 SHOULD_FIX 均闭合（是，逐条给依据）。
- 本轮新增 diff（用户补充的与 plan / plan-worker 协作对齐：Parent 指针 + D4 对照表 + 选项表否决行 + D4→D5 改号 + 小修）无新 BLOCKER、无新增 SHOULD_FIX。

## 5. 用户中途补充与处置

用户指出 front 管线设计应对齐 plan / plan-worker 协作（`ADR-plan-multi-session-collaboration`）。

- 已在 Parent 补概念对齐指针（含 `ADR-plan-synthesis-offload` 指针交接依据）。
- 新增 D4「与 plan / plan-worker 协作的关系（概念对齐，不复用其载体）」：对齐 node/deps、RESULT.md、fork-join 判据思想、执行身份与状态派生；说明不复用 `graph.json`/`attempt[]`/`TODO.md`/`plan-worker` 的原因（front `edit: deny`、单槽串行、同步 delegate）。
- 选项表补「直接复用 plan-topics 载体」否决行。
- 经 oracle 第 2 轮 + critic 第 2 轮确认不引入新 BLOCKER。

## 5b. 后续澄清（不触发返工/复审）

用户追问：「若 front 写 `graph.json` 会造成第二真相，plan + plan-worker 的做法是不是也有问题」。

- 澄清结论（已写入 D4 附注 + 选项表措辞收紧）：plan 的 `graph.json` **本身不是第二真相** —— `deps`/`owner`/`cancelled` 是父单写的**声明意图输入**（只此一处），`status` 才是从磁盘派生的结果，两轴正交且单一写者。本篇不采用它是因为 ① front `edit: deny`；② `input_refs` 已由消费者节点单写为边的唯一声明点，再加 `graph.json` 才构成同一事实两来源；③ 无并行/claim/fence 需求。
- critic 预算：本 change 已用 2 轮（第 1 轮 APPROVE_WITH_CONDITIONS + 第 2 轮 APPROVE），此次为**术语澄清、不改决策**，按「只有 BLOCKER 触发返工与复审」不发起第 3 轮。

## 6. 收口状态

- 双审完成，无未闭合 BLOCKER；Status 由 Draft 转 **Proposed**，2026-12-22 **用户签批 → Accepted**。
- 关联 change：`backlog: front-engineering-pipeline-handoff` 占位（未立项；立项后回填 change 路径与 AC 编号）。
- 本次仅产 ADR 草稿 + 审稿记录，未改实现代码/既有 ADR 正文。

---

## 修订（2026-12-22 复审）双审记录（D6–D9 / V16–V22）

> 对象：`docs/adr/ADR-front-engineering-pipeline-handoff.md` 的 2026-12-22 复审修订草案（D6–D9 + V16–V22）
> 依据：`.rddf/reviews/adr-front-engineering-pipeline-handoff-review-v2.md`（复审记录 + metis gap 分析 + oracle 原建议）
> 审查者：oracle（3 轮：初审 → 闭合复审 → 定向闭合）→ critic（2 轮：初审 → BLOCKER 闭合复审；arch 档）

### oracle
- **第 1 轮：REJECT**。根因：① HANDOFF 硬门与 `ADR-backend-handoff-role-class` D5「不作门禁」及 `prompts/build.md` 绝对禁令冲突；② D8 漏派发 `goal` 摘要轴（需三方比对）；③ D7 fail-closed 未闭严（result_path 缺失/空/类型/realpath/symlink；时间戳缺失/类型/日历）；④ D6 §4 解析口径 +「结构不过」需封闭集；⑤ D8 兼容/回滚事实错误（旧 reader 对多段不忽略）；⑥ blocked_reason 恢复口径应为新建干净 session 重派。
- **第 2 轮（闭合复审）：REJECT**（仅剩 2 点）：D7/V19 漏无 ledger 路径的 `started_at`；D9③ goal 描述与 D8③ 摘要 token 冲突。
- **第 3 轮（定向闭合）：APPROVE**（2 点闭合）。

### critic（arch 档；复审继承第 1 轮 arch）
- **第 1 轮：REJECT** / `mergeable: no` / `scope_exceeded: false`。1 BLOCKER：V13（`goal` 含 manifest 指针即不阻断）与 D8.3/D8.4（`goal` 须带摘要 token，缺失 ⇒ `goal_digest_malformed`）自相矛盾。3 SHOULD_FIX：元数据修订行未列 D9.1 对 D1 的口径收窄；缺目标 ADR（`ADR-backend-handoff-role-class`）镜像注；同批 Draft ADR 引用缺签批依赖标注。NITS：D1.3 加 D6 指针；「降格」措辞；第三比对命名；负面段补「合法完成但 HANDOFF」例。
- 处置：V13 改为「不要求字面枚举决策 ID」+ 加注 D8 增补（goal 仍须带 token，V20）；元数据行补 D1 口径收窄 / 签批依赖 / 镜像注；D1.3 加「已被 D6 取代」指针；D6.1 改「改为单向排除证据（规范力增强、使用面限定）」+ 镜像注；D8.4 第三比对改 `goal_digest_mismatch`；V16 补镜像注；负面段补例。
- **第 2 轮（闭合复审，只验 BLOCKER 闭合 + 新 diff）：APPROVE** / `mergeable: yes` / `scope_exceeded: false`（BLOCKER 闭合；新 diff 无新 BLOCKER；SHOULD_FIX 亦全闭合；留 1 NIT 措辞不改）。

### 收口
- 修订行 Status：Draft → **Proposed**（待用户签批；原 D1–D5 的 Status=Accepted 不变）。
- 关联 change：修订 V16–V22 尚未立项 ⇒ 登记 `backlog: front-engineering-pipeline-handoff-revision-2`。
- 未改实现 / checker / 模板 / prompt；实施走后续 change，且与 `prompts/build.md` 例外、目标 ADR 镜像注同批。
- **2026-12-22 用户签批 → 修订行 Status = Accepted。**
