# ADR-commit-verification-gate · SU 2026-12-19（外部提交的可观测性）审稿记录

- **日期**：2026-12-19
- **产物**：`docs/adr/ADR-commit-verification-gate.md` 的 `### SU 2026-12-19` 段 + 选项表 P–S 行 + Verification V27–V30 + 元数据行；`docs/adr/ADR-build-concurrency-budget.md` 的 V14 checkbox 勾选与证据句
- **审查域 / 档位**：oracle `其他审查`（调用方声明）；critic `arch`
- **审查轮次**：metis 1 轮（gap 分析，材料）；oracle 4 轮（REJECT → REJECT → REJECT → APPROVE，后三轮只验上一轮 finding 闭合）；critic 1 轮（`APPROVE` / `mergeable: yes` / `scope_exceeded: false`）

> 注：oracle 轮次超过「1 轮 + 1 次复审」的常规预算 —— 每轮闭合后复审都发现前一轮修订引入的残余时序缺口（尾部提交 / 水位下界 / 退出前置条件），由 oracle 在「下一步」中明确要求送复审（只核增量）后继续；记录于此不隐藏。

## 1. metis（gap 分析，材料）

要点（全落进 SU 正文）：
- 隐藏意图：要缩短的是「红 HEAD 出现 → 被发现」的时延，**写入之外必须有下次会被真正看到的读出口**（已落：`post-commit` 同步摘要 + doctor 显式模式）。
- 谓词混用风险：区分「外部提交 / 未观测提交 / 绕过验证门 / HEAD 红」⇒ SU 定为「未观测提交（疑似绕过）」且文案不得升级语义。
- 基线/游标/宽限是三件事；reflog per-worktree 而账本 per-clone ⇒ 水位行带 worktree 标识。
- HEAD 红态退出码未映射（`model-catalog-check` 0/1/2/3、anchors SKIP=0）⇒ SU 逐码映射、不可判定 ≠ 绿。
- 锚点冲突：不改紧锚行、不新增 D9 表行、D9⑲ 义务由 V27 钉住；声明对 D9⑱ 旧陈述的优先关系。
- 「不做 pre-commit」写成已裁决的否定目标 + 形态锁（V30）。

## 2. oracle 逐轮 finding 与处置

### 轮 1（`判定: REJECT`）

| # | finding | 处置 |
|---|---|---|
| 1 | 尾部提交活性缺口：「宽限跳过 + 不存游标 + 重叠即弃 + 同步段先打印」叠加 ⇒ 搁置前最后一次提交永不落账；grace 不得复用 `%ct`（可被 `GIT_COMMITTER_DATE` 伪造） | 采纳：后台等一次 grace（> `COMMIT_TAIL_WINDOW_MS` 2000ms，3–5s 常量）+ 释放锁前循环排空 + 进度水位行（同账本、per-worktree、不另存状态库）；grace 用 reflog 条目本地时间戳 |
| 2 | 谓词写「不判 reachable」却复用 `readObservations`（每行 `gitCommitReachable` spawn git）⇒ O(历史) 开销 | 采纳：禁止用默认实现；须走轻量导出 `readObservedShas(workRoot)` 或 `checkReachable=false` 可选参（默认行为不变） |
| 3 | `COMMIT_REFLOG_ACTION` 扩到全量 reflog ⇒ `rebase (start): checkout <base>` 等纯移动条目误报 | 采纳：抽共享 `isCommitCreatingReflogEntry`（排除不产生提交的条目）；谓词改为「产生提交的 commit 类动作」；V28⑦ 判别夹具 |
| 4 | 接线陷阱：`post-commit` 的 `[[ -x "$SCRIPT" ]] || exit 0` 早退会连带跳过新检测；`worktree add` 写活仓 `.git/worktrees/`；未列退出码（1/127）无归属；继承 `GIT_DIR` 等 env | 采纳：物化改 `git archive \| tar -x`（trap 清理）；显式清 `GIT_DIR`/`GIT_WORK_TREE`/`GIT_INDEX_FILE`/`GIT_COMMON_DIR`；未列非 0/信号 ⇒ `undetermined`；登记无上游源码的逐提交 `undetermined` 噪声；接线不得在 e2e-runtime 可执行检查之后 |
| 5 | V14 证据句含伪变异（「撤 `REAL_REPO_GUARDS` 登记 ⇒ 用例红」不成立：AC5/AC6 只正向遍历已登记项） | 采纳：改为真实变异（隔离副本 `git update-index --chmod=-x` ⇒ mode 用例红；删 `lib/build-budget.ts` 任一导出 ⇒ 真源用例红）；`[x]` 保留 |

### 轮 2（`判定: REJECT`，只验闭合）

- 已闭合：2、3、4、5。
- 未闭合（1 的残余）：水位「已扫至 `<sha>`」未限制下界 ⇒ 可越过仍在 grace 内的未判条目（C2 永久丢报）；且「最终扫描后、放锁前」落地的提交无接管者。
- 处置：水位推进下界硬约束（只能推进到「已过 grace 且已完成判定」的最新条目；上限退出时停最后一个已判条目）；pending 标记（`post-commit` 判锁前落、持锁 worker 最终扫描后持锁清除、清除前再现则继续排空）。

### 轮 3（`判定: REJECT`，只验增量）

- 已闭合：水位推进下界。
- 未闭合（2 的残余）：worker 退出前置条件缺失（Decision 2 快速返回 + C2 在初始 grace 等待期内落地 ⇒ 水位停 C1、pending 已清、无 worker ⇒ C2 永不落账）；pending 落 per-clone 需按 worktree 键控。
- 处置：补「退出前置条件」（水位之后无未判条目（含 grace 内）才可清 pending 放锁；否则在单轮时长上限内补等剩余 grace；撞上限不得静默清标记退出 ⇒ 保留 pending + 有上限的延迟自触发）；pending 按 worktree 键控（文件名或标记内带 canonical `workRoot`）；V28④ 同步补该时序夹具。

### 轮 4（`判定: APPROVE`）

- 上一轮唯一剩余项已闭合，无残留缺口。低优先提醒：延迟自触发的退避常量与单轮时长上限一并写入实现常量、测试注入时钟覆盖。

## 3. critic 审查（arch 档）

- `profile: arch` / 审查结论 `APPROVE` / `mergeable: yes` / `scope_exceeded: false`
- **BLOCKERS**：无（三个 focus 面均核过：与 D1/D2/D3/D5/D9/D10 一致；8 条 ADR 锚逐字未改；advisory 边界与 V30 形态锁可机判）。
- **SHOULD_FIX**：无。
- **NITS（3 条，均已采纳）**：
  1. 段内点名的 `isCommitCreatingReflogEntry` / `readObservedShas` 是**实现批**的抽共享/新增指令 ⇒ 在「同批须同步」补「符号名以实现批落地为准，改名同批回填本文」。
  2. 选项表 Q/R/S 与 SU 段内表重复 ⇒ 收敛为指针式（各自指向 SU 段内 B/C/E 行）。
  3. 噪声登记句写死机器绝对路径 ⇒ 改为「无上游源码（`check-upstream-anchors.sh` 默认路径缺失）的 clone」。
- critic 验证建议归入实现另案（V28/V29 变红清单）。

## 4. 验证（本轮可复现）

- `bun test tests/rollback-manifests.test.ts tests/commit-gate-d9-registration.test.ts` ⇒ **66 pass / 0 fail**
- `bun test tests/config-guards.test.ts` ⇒ **174 pass / 0 fail**
- 改动前后锚点行未动（仅元数据行 12/13/14/15 追加指针、SU 段 / 选项表新增行 / Verification 末尾追加 V27–V30）。

## 5. 后续（实现另案）

- 立项（planner）→ 实现（builder）→ 按 V27–V30 取证（verifier）。
- 实现批须同批：D9⑲ 四面登记、`.rddf/rollback/commit-gate.json` 锚点重算（含 `Status` 行回填 SU 标记）+ 隔离副本 drill。
- oracle 低优先提醒：延迟自触发的退避常量与单轮时长上限一并写入实现常量、测试注入时钟覆盖。
