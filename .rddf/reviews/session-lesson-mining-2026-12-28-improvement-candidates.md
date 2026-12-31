# 2026-12-28 每日会话挖掘 · 候选复核与改进提案候选清单

> 输入：`/tmp/opencode/lesson-mining/2026-12-28.md`（`lesson-mining-daily` 首次产出；窗口 `--since 2026-12-26 --max-text 0 --include-reasoning`）
> 原始数据：导出 22887 行 / 80.5 MB；`mine_lessons.py` 产出 **2629 条候选 → 180 类**
> 复核：2026-12-28（general 会话）；**候选 ≠ 结论**（本清单是工程输入，仍须走 `add-improve` / rdd-planner 复核后才可立项）
> 算法：先按检测器拆「真信号 / 误报」，再对真信号做证据核对与改进候选

## 0. 结论摘要

| # | 候选改进 | 归属 | 证据强度 | 处置 |
|---|---|---|---|---|
| C1 | 只读 subagent 的 shell 拒绝 136 次 / 2 天：prompt 规则与权限真源不一致 | harness（本仓 `prompts/**`） | 强 | **已起草** `.rddf/improvements/subagent-shell-prompt-permission-alignment.md` |
| C2 | `mine_lessons.py` 的 `self_correction` / `guard_selfhit` 扫了 tool 输出（文件内容）⇒ 93% / 77% 误报 | rdd-workflow 上游 skill | 强 | 候选（上游立项，待确认） |
| C3 | `session_export.py --since` 按会话 `time_created` 过滤 ⇒ 漏跨天会话消息（31% 实测） | rdd-workflow 上游 skill | 中强 | 候选（上游立项，待确认） |
| C4 | `user_correction` 命中子代理任务 prompt（role=user） | rdd-workflow 上游 skill | 中 | 并进 C2（同族：扫描面过滤） |
| — | `commit-gate[compound:cd-prefix]` 18 次 / 2 天（全 build） | 本仓门禁 | 中 | 观察；不立项（prompt 已有该规则，门禁文案已给纠正） |
| — | `role-gate[contract]` edit 解析不到 path（4 distinct / 2 天，模型 MiniMax-M3.1-Flash） | 本仓 | 弱 | 既有已实施项 `.rddf/improvements/role-gate-edit-tool-contract-drift.md` 的残余频率；不新立项 |

## 1. 先校准检测器（命中按 kind 拆分）

用 `mine_lessons.scan(recs)` 对同一份 JSONL 重算（总量与 md 的 2629 一致）：

| 检测器 | 命中 | 其中 `kind=tool` | 占比 | 复核判定 |
|---|---:|---:|---:|---|
| `guard_selfhit` | 1043 | 968 | **93%** | 误报为主：tool 输出 = 读到的文件 / 命令正文 |
| `self_correction` | 137 | 105 | **77%** | 误报为主 |
| `user_correction` | 8 | 0 | 0% | 8 条里 7 条是子代理任务 prompt（含「重新」「不对」等指令词），1 条真实用户消息（`ses_d4aad4dc1ffemqYenRcDKYG2eY#seq1435`）|
| `tool_error` | 425 | 424 | 99.8% | 真信号（§2） |
| `failure_signature` | 509 | 509 | 100% | 真信号（主体是 `Permission denied: shell`） |
| `test_failure` | 238 | 238 | 100% | 真信号（commit-gate 拒绝提交 / 测试红）；未逐条复核 |
| `retry_loop` | 269 | 269 | 100% | 噪音偏多（重复 read 同一文件属正常） |

**C2 根因**：`mine_lessons.py::scan()` 里 `self_correction` / `guard_selfhit` 的判定条件是 `rec.get("role") == "assistant" and text` —— 而 **tool 结果行的 role 也是 assistant**（`kind=tool`）⇒ 读到的文档/命令输出里的词被当作模型自述。
例：`guard_selfhit` 最高一类 356 次 = 读 `.rddf/reviews/front-switch-governance-review.md` 的 tool 输出命中「误报」。
**候选改进**：这两个检测器把扫描面收窄到 `kind in ("text", "reasoning")`；`user_correction` 排除子代理任务 prompt（如文本以 `You are a subagent spawned` 开头的 user 消息 / `session_v2.parent_id` 非空的会话）。

## 2. 真信号拆解

`status=error` 的 276 行按工具：**shell 205 / edit 41 / read 11 / handoff_dispatch 9 / grep 6 / subagent 3 / bash 1**。

### 2.1 C1：只读 subagent 的 shell 拒绝 136 次 / 2 天（46 会话）

按 agent：`metis 42 / critic 41 / oracle 40 / explore 12 / build 1`（前四是只读 subagent）。

按形态（对 `input` 归类）：

| 类别 | 次数 |
|---|---:|
| 复合命令（含 `;` `\|` `&&` `\|\|`） | 95 |
| 单命令 `sed` | 11 |
| 单命令含绝对路径 | 11 |
| 单命令 `git … --format` | 8 |
| 其他 | 11 |

与权限真源对照（`opencode.jsonc` 四个只读 agent 的 `shell` 三段式规则）：

- `"* /*": "deny"` —— 命令文本含 `" /"` 即拒（禁绝对路径）；**prompt 未提**，且 `prompts/explore.md:20` 还写着「所有路径必须绝对路径」（未限定是 read/grep/glob 工具，和 shell 的绝对路径禁令自相矛盾）。
- `sed` **不在**只读白名单（prompt 的动词表用 `…` 省略，容易被读成"其它只读命令也行"）。
- `git * --format*` / `git * --pretty*` 被尾部守卫拒，但 prompt 只把 `git log` / `git show` 列为允许。
- 复合命令按 `; | && ||` **拆段判定**，任一段不在白名单就整条拒（prompt 已写，但仍有 95 条违反）。

⇒ 候选改进见 `.rddf/improvements/subagent-shell-prompt-permission-alignment.md`（改 `prompts/**` = 治理面 ⇒ oracle → critic）。

> 权限判定实现核对：`/workspace/main/opencode/packages/core/src/shell/permissions.ts`（`ShellParse.scan` 把命令拆成子命令逐段过 `PermissionPolicy`；deny 先判）—— 与上面「复合命令逐段判、绝对路径命 `* /*` deny」的归类一致。

### 2.2 其它真信号（本批不立项）

- `commit-gate[compound:cd-prefix]`：**18 次 / 2 天**，全部 `agent=build`；`prompts/build.md` 已写「`git commit` 必须单独成段」「换目录用 `workdir`」，门禁拒绝文案也已给出纠正 ⇒ 观察，不立项。
- `edit` 报 `Could not find oldString`（41 条 `edit` error 的主体）—— 常规编辑冲突；观察。
- `role-gate[contract]`：edit 参数里没有 `path`（顶层键只有 `newString`/`oldString`），**4 个 distinct 调用 / 2 天**，来源模型 `MiniMax-M3.1-Flash`（provider `minimax-cn-coding-plan`）发性 `file_path` ⇒ 被宿主 `tool-input-repair` 裁掉后 fail-closed。这已是既有已实施改进 `role-gate-edit-tool-contract-drift`（2026-12-01）覆盖的诊断面，**不新立项**。

## 3. 给 rdd-workflow 上游的候选（待上游 planner）

### C2 · （上游）`mine_lessons.py` 文本检测器扫描面含 tool 输出

- 证据：`guard_selfhit` 1043 命中 → 968（93%）来自 `kind=tool`；`self_correction` 137 → 105（77%）来自 `kind=tool`；`user_correction` 8 条里 7 条是子代理任务 prompt。
- 候选改法：`scan()` 把 `self_correction` / `guard_selfhit` 限定到 `kind in ("text","reasoning")`；`user_correction` 过滤子代理会话的 user 消息。
- 附件：上面 §1 的数字；可复算命令 `python3 -c "…mine_lessons.scan…"`（输入 `/tmp/opencode/lesson-mining/2026-12-28.jsonl`）。

### C3 · （上游）`session_export.py --since` 按会话 `time_created` 过滤 ⇒ 漏跨天会话

- 证据：2026-12-26 当日 `session_message` 5093 条中，**1560（31%）** 来自 12-25 及更早创建的 **12** 个会话（11 个 12-25 创建 + 1 个 12-15 创建）。
- 当前规避：daily automation 的窗口已取 `--since 2 days ago`（仍漏 12-15 那 1 例，13 条）。
- 候选改法：`--since` 改按会话活动时间（`time_updated` 或存在 `message.time_created >= since`）过滤；或新增 `--since-activity`。

## 5. 上游 issue（已提交，2026-12-28）

- C2 → https://github.com/chisuhua/rdd-workflow/issues/14
- C3 → https://github.com/chisuhua/rdd-workflow/issues/15

（通道 B：`gh issue create -R chisuhua/rdd-workflow`，labels `auto-reported,manual,needs-triage`；自动化 `lesson-mining-daily` 的每日摘要走同一通道，脚本 `scripts/lesson-mining-submit-issue.py`。）

## 4. 流程信号（`mine_workflow_signals.py`，同一批上游改进新增）

跑 `python3 ~/.agents/skills/session-lesson-mining/scripts/mine_workflow_signals.py --state-dir .rddf/state --format md` ⇒ **16 类**：

| 检测器 | 类数 |
|---|---:|
| `stage_dangling` | 2 |
| `verifier_without_builder` | 1 |
| `phase_retry` | 1 |
| `handoff_churn` | 12 |

值得注意的一类（**待复核，候选 ≠ 结论**）：`handoff_churn` 里存在**同秒级连发** —— `ses_d55609855ffeYr4ygF0MpIWkk3` 在 2026-12-25T08:53:26.858 → 27.756（约 0.9s 内）连续 `handoff_dispatch` 9 次；`ses_d73cd2385ffezwETnZuiXEMpm6` 在 06:51:56 → 07:28:47 间 4 次（后 3 次相隔 <1s）。疑似 dispatch 重试风暴，值得单独看一眼（本清单只登记，不下结论）。
