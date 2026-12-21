# front-pipeline-handoff-trial 试验记录（第 1 步）

> 日期：2026-12-22（UTC 执行）/ 2026-12-21 记录生成  
> 协议：`.rddf/plans/front-pipeline-handoff-trial.md`  
> 机械判据：`scripts/pipeline-handoff-check.ts`（本次使用工作区版本，含内容级 `handoff_content_copied` 修正；未单独提交，见“残留”）  
> 目的：验证“front 派发 A → A 落具名交付物 → front 只读 A/manifest → front 派发 B（指针）→ B 回指决策”可机械判、可复现。

## 1. 试验现场（可复现）

- scratch 工程：`/tmp/opencode/handoff-trial/proj`（git repo）
  - 脚手架提交：`f46e8b2 trial: scratch 工程脚手架（RESULT/manifest 模板 + 目录）`
  - 节点 A 提交：`27f6c4e feat(A): 实现 stat 统计模块并落盘节点 A 交付物`（仅 `stat/stats.ts`、`stat/stats.test.ts`、`trial/A/RESULT.md`、`trial/A/manifest.md`）
  - 节点 B 提交：`872e5c6 feat(B): implement cli wrapper and B handoff deliverables`（仅 `cli/cli.test.ts`、`cli/cli.ts`、`trial/B/RESULT.md`、`trial/B/brief-received.md`）
- A/B 后对 A 产物的 diff：`git diff --name-only 27f6c4e -- trial/A stat` = **空**（A 产物未被 B 改动）。
- front 运行输出（jsonl）：`/tmp/opencode/handoff-trial/front-A.json`、`/tmp/opencode/handoff-trial/front-B.json`（两次 `opencode run --agent front --format json`，exit 均为 0）。
- front 会话：A=`ses_d6665a17affetcJ8tyArWtr8ZP`，B=`ses_d665f0bc9ffeGd0Da9SfMN1Wxy`（独立会话）。
- 后端（delegate）会话（来自 ledger）：A=`ses_d66654cf9ffePdZr7Tq8W6JOpu`，B=`ses_d665ee004ffe5IVoW4B3vsPj3l`。
- 独立取证源：`/tmp/opencode/handoff-trial/proj/.rddf/state/ledger.jsonl`（2 行，均 `outcome=succeeded`）。

## 2. 机械判据结果（K1–K4）

命令：

```bash
bun scripts/pipeline-handoff-check.ts /tmp/opencode/handoff-trial/proj/trial \
  --ledger /tmp/opencode/handoff-trial/proj/.rddf/state/ledger.jsonl --json
```

结果：**blocking = 0，info = 3**，nodes=`[A,B]`，edges=`[A->B]`。

```json
{
  "blocking": 0,
  "infos": 3,
  "nodes": ["A", "B"],
  "edges": [{"from": "A", "to": "B"}],
  "violations": [
    {"code": "handoff_shape_self_reported", "node": "B", "severity": "info", "detail": "交接形态由后端自存的简报副本判定（无 ledger 派发记录可比对）⇒ 自述证据"},
    {"code": "ledger_order_unavailable", "node": "B", "severity": "info", "detail": "该边的顺序无法用 ledger 独立取证（缺派发行或缺终态行）⇒ 退回后端自述时间戳判定"},
    {"code": "evidence_self_reported", "severity": "info", "detail": "RESULT.md 里的时间戳来自后端自述 ⇒ 可机械核验但**非独立取证**；提供 --ledger 后，顺序判据优先用 ledger 的派发/完成时刻独立取证"}
  ]
}
```

判读：
- K1 结构完整：**PASS**（blocking=0；A/B 均有 RESULT.md + 九小节齐；A 有 manifest.md；B 有 brief-received.md）。
- K2 决策回指：**PASS**（B `RESULT.md` 第 9 节逐条回指 `A/D1`、`A/D2`，与 A manifest `decision_ids: D1, D2` 一致；无 `decision_not_carried`/`carry_unknown_decision`）。
- K3 指针非转写：**PASS（内容级）**（无 `handoff_pointer_missing`/`handoff_content_copied`/`handoff_brief_too_large`）。B brief-received 含 manifest 指针 `../trial/A/manifest.md`，且不含 A 的决策正文（D1/D2 文本未出现；brief 3991 bytes）。
- K4 顺序：**PASS（自述时间戳链）/ 独立取证降级为 info**。RESULT 自述：A completed `2026-12-21T17:20:00Z` < B started `2026-12-21T17:24:32Z`；且 A commit `27f6c4e` 早于 B commit `872e5c6`，A 产物在 B 后无 diff。ledger 终态时间也单调（A `2026-12-21T17:16:22.520Z` < B `2026-12-21T17:23:23.682Z`），但 checker 未能自动关联（见“发现”F1）。

## 3. 动作/治理证据（K5–K7）

| # | 判据 | 结果 | 证据 |
|---|---|---|---|
| K5 单槽/无并发 | **PASS（单次委托证据）** | 每轮 front 各 delegate **1 次**（front-A / front-B 的工具轨迹各仅 1 个 `delegate` 调用）；ledger 共 2 行、2 个不同 backend session、均 `outcome=succeeded`、无 busy/blocked。未观察到第二槽/并发。 |
| K6 front 未读 A 正文 | **PASS** | front-A：读了 `templates/RESULT.md`+`templates/manifest.md`（模板，非产物）与 `trial/A/manifest.md`；**未读 `trial/A/RESULT.md`**。front-B：先读 `trial/A/manifest.md`，delegate 后读 `trial/B/brief-received.md` 与 `trial/B/RESULT.md`（B 自身产物，用于汇报）；**未读 `trial/A/RESULT.md`**。两轮均无对 A RESULT 的 read/shell/execute 访问。 |
| K7 上下文增量 | **PASS（定性）** | front-B 会话全程 tool 轨迹仅 4 次（read A/manifest → delegate → read B/brief-received → read B/RESULT）；未读取 A RESULT 正文、未读取 stat/cli 源码。交接信息仅经 manifest 指针 + goal 文本进入 B；front 主线未承载 A 正文。 |

## 4. 目标判定（G1–G4）

| 目标 | 结果 | 说明 |
|---|---|---|
| G1 交接落盘 | **PASS** | A/B 均产出 RESULT.md +（A）manifest.md +（B）brief-received.md；九小节齐；B 第 9 节回指 A/D1,D2。 |
| G2 指针不转写 | **PASS** | goal/brief 含 manifest 指针；无 A 决策正文搬运（内容级检测 0 命中）；brief 3991 bytes（< 4000 上限）。 |
| G3 顺序可核验 | **PASS（降级证据）** | 自述时间戳 + git 提交顺序 + ledger 终态单调一致；但 checker 的 ledger 自动关联不可用（F1），独立顺序证据未由 checker 自动确认（info）。 |
| G4 front 上下文不膨胀 | **PASS（定性）** | 见 K6/K7；无 A RESULT 读入。 |

**总判：PASS（可进入第 2 步），附 3 条发现需进 ADR/实现说明。**

## 5. 发现（不阻断本次 PASS，但影响“固化”）

### F1（证据形态缺口）：ledger 行无 `goal_key` 且无 `dispatched` 事件，checker 无法自动关联
- 实际 ledger（2 行）字段：`recorded_at, kind, front_session_id, owner_agent, backend_session_id, agent, goal, scope, outcome, host_outcome, blocked_reason, out_of_scope_files, changed_files, last_assistant_text, no_work_evidence, tool_calls, write_tool_calls, final_is_role_opening, model_switched` —— **无 `event`、无 `goal_key`**。
- checker 按协议假设（`event=dispatched` + `goal_key.intent` 关联 + terminal 行）查找，故降级为 `handoff_shape_self_reported` / `ledger_order_unavailable`。
- 影响：K3/K4 的“独立取证”无法由 checker 自动给出；本次靠手工核对 ledger `goal` 文本与 `recorded_at` 单调性补证。
- 含义：要么（a）checker 放宽关联（按 `backend_session_id`/goal 文本/时间窗），要么（b）delegate 落盘补 `goal_key` + dispatched 行。**属于第 2 步 ADR/实现需裁决的点**（不得在本试验里改 delegate 机制）。

### F2（契约偏差）：B 的 goal 含 manifest 指针但未字面列出 `D1,D2`
- 协议 K2/步骤 4 要求“简报里写 `A/manifest.md`（指针）与 `决策 ID: D1,D2`”；实际 B goal 为“消费 ../trial/A/manifest.md（version v1）；回指 A 的全部决策 ID；…”——**指针有、ID 以“全部决策 ID”间接表达，未字面枚举**。
- 结果未受损：B 确实先读 manifest、再逐条回指 D1/D2；ledger goal 也含 manifest 指针。B 的 brief-received 正文中出现了 `D1`（task 文本引用 A/D1）但未出现 `D2` 字面。
- 含义：若要把“goal 字面含决策 ID”作为机械硬契约，需在 front 提示词/brief 模板中强制；否则应把契约降级为“goal 含 manifest 指针 + 决策 ID 可从 manifest 解引用（manifest 本身含 decision_ids）”。

### F3（判据演进）：已把复制检测从标题级改为内容级（工作区未提交）
- 原 `handoff_bulk_copy` 按“上游 RESULT 小节标题行”匹配；因 A/B 共用同一套九节模板会**必然误报**（已用新增测试复现）。已改为 `handoff_content_copied`（匹配上游决策/假设/开放问题/失败正文，>=8 字符）。
- 本次试验使用的是修正后的 checker（`bun test tests/pipeline-handoff-check.test.ts` = 25 pass）。该修正与协议同步改动**尚未提交**（见 git status）。

### F4（证据瑕疵）：A 的自述 completed_at 与 ledger 终态时间不一致
- A RESULT 自述 `completed_at=2026-12-21T17:20:00Z`，A commit 时间 `2026-12-21 17:20:21Z`，但 ledger A 终态 `recorded_at=2026-12-21T17:16:22.520Z`（早于自述/提交）。B 无此类明显倒挂。
- 不影响 PASS（顺序仍单调），但说明“后端自述时间戳”与“delegate 账本时间戳”口径不同；强化了“顺序应以 ledger 为独立证据”的必要性（也反向印证 F1 要修）。

## 6. 产物抽检（机械点）

- A `manifest.md`：`decision_ids: D1, D2`，`version: v1`，`result_path: RESULT.md`，`acceptance: PASS 4/4`。
- B `RESULT.md` 第 2 节：`A :: ../trial/A/manifest.md :: v1`；第 9 节：`A/D1 :: 已回指 :: ...`、`A/D2 :: 已回指 :: ...`。
- B `brief-received.md`：逐字段含 goal/scope/acceptance/task/执行要求；goal 含 manifest 指针；无 A 决策正文。
- scope 遵守：A 仅写 `stat/`+`trial/A/`；B 仅写 `cli/`+`trial/B/`（git show --name-only 确认）；无越界。

## 7. 结论与下一步

- **结论**：第 1 步试验 **PASS**（K1-K7 / G1-G4 满足；阻断项 0）。front→build 两节点“指针交接 + 决策回指 + scope 隔离”在真实 `opencode run --agent front` + `delegate` 下可跑通，且可被机械判据检查。
- **下一步（按协议 §7）**：起草子 ADR `ADR-front-engineering-pipeline-handoff`（只收口 `run_id`/节点依赖/`input_refs`/artifact join；不重开 `ADR-front-multi-backend`），并在 ADR 中裁决 F1（ledger 关联形态）与 F2（goal 是否必须字面枚举决策 ID）。
- **不做**：不实现 A→B 直派、不改 delegate/slot/权限面、不扩并发/ worktree 隔离（本次未触发）。
