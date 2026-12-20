# external-commit-observability — 验收报告（verifier）

- **change**：`openspec/changes/archive/2026-12-21-external-commit-observability/`（2026-12-21 归档；原 `openspec/changes/external-commit-observability/`）
- **实现分支 tip（verdict 锚点）**：`23f8f48e33e7b30908f3951b2eb9912df0b43167`（第 1 轮 `fe529bc…` → 修复 `3b3e6bb` → 回填 `23f8f48`；已合并 master `70b9252`）
- **verdict cache**：`.rddf/state/verifier/.ac-verdict-external-commit-observability.json`
- **verification_state**：`passed`（failed_acs：无）｜第 1 轮（锚 `fe529bc…`）：`failed`（failed_acs：AC-1, AC-3, AC-4, AC-13, AC-14, AC-17, AC-19）
- **已用轮次**：1 / 3（`loop_count=1`；第 2 次重验 PASS ⇒ `route: archive-ready`）

## 第 2 轮重验（2026-12-21，PASS）

- 锚点（verdict cache `codebase_commit`）：`23f8f48e33e7b30908f3951b2eb9912df0b43167` = `3b3e6bb`（6 AC 修复）+ `23f8f48`（commit-gate 回滚 `last_drill` 回填 + registry 转回 `active`）。
- 判定：**25/25 pass**（`verification_state: passed`、`failed_acs: []`）。
- 第 1 轮失败 6 项的闭合证据：
  - **AC-3 detached 跳过**：`lib/commit-gate-advisory.ts:105-121` `isHeadAttached`（`symbolic-ref -q HEAD`）+ `isDeclaredAtRoot`；测试 `tests/commit-gate-advisory.test.ts`（detached ⇒ 零留痕）；探针 `bun /tmp/opencode/probe-verifier.ts` ⇒ `cycle={"wrote":0,"more":false}`、无 notice。
  - **AC-4 grace 抗伪造**：`lib/commit-gate-advisory.ts:123-136,273-287` grace = `now - max(e.timeMs, reflog logs/HEAD mtime)`；测试（`GIT_COMMITTER_DATE` 伪造不翻转 grace）；探针 `bun /tmp/opencode/probe-spoof.ts` ⇒ 宽限内 `{"wrote":0,"more":true}`、过 grace `{"wrote":1,"more":false}`。
  - **AC-13 `%ct` 回归**：新增 `GIT_COMMITTER_DATE` 伪造测试；其余变异面（朴素扫描 / 水位 / 接线 / 纯移动过滤）既有测试仍绿。
  - **AC-14 head-subset 接线**：`.githooks/post-commit:26-35` 后台 `--head-subset --sha <HEAD_SHA>`；hook 测试断言 `--head-subset` + `--sha` + 40-hex sha。
  - **AC-17 执行细节**：`scripts/commit-gate-doctor.ts:135-163` detached `symbolic-ref` 静默返回；`git archive` + tmpdir + 清 `GIT_*`/`MODEL_*` + finally 清理；测试（detached exit 0 零账本）；探针 ⇒ `status=0 wroteRow=false`。
  - **AC-19 单飞 + 捕获 sha**：`scripts/commit-gate-doctor.ts:142-163` `commit-gate-head-subset.lock`（`openSync(wx)`）、`--sha`；测试（`--sha` 判旧 sha / 锁被占用静默退出）；hook 传捕获 sha。
- 第 2 轮新发现（已闭合）：`3b3e6bb` 改了 `.githooks/post-commit` 的清单锚点 ⇒ 撤 `last_drill` + commit-gate 退 `proving`，但「drill → 回填 active」的后续提交缺失（分支停在 `3b3e6bb`、worktree clean）。隔离副本 drill 实测 PASS，随后 `23f8f48` 补回填（`last_drill`：sha `3b3e6bb` / at 2026-12-21 / content_hash `5e0628da…`；registry `commit-gate` → `active`），`rollback-manifests` / `rollback-registry` 69 pass / 0 fail。
- 回归：worktree@`3b3e6bb` `bun test tests/` 1922 pass / 1 skip / 0 fail（61 files）、`check-upstream-anchors.sh` 31/31；合并后 master@`70b9252` `bun test tests/` 1970 pass / 1 skip / 0 fail（61 files）、anchors 31/31；合并态隔离副本 drill（commit-gate）PASS。
- 合并：`70b9252 Merge branch 'openspec/external-commit-observability'`（master）；合并前 `merge-tree` 预检无冲突。合并时主树未跟踪的 `.rddf/plans/external-commit-observability.md` 与分支版本逐字相同（sha256 `4391d9c2…`）⇒ 先移开再合并，合并后由分支版本恢复（同 sha）。
- 归档（2026-12-21）：补 `openspec/changes/external-commit-observability/.openspec.yaml`（`skip_specs: true`）⇒ `openspec validate` valid（rc=0）；`archive_gate_check` PASS（cache 复用，锚 `23f8f48`）→ `openspec archive` → `openspec/changes/archive/2026-12-21-external-commit-observability/`；worktree / `openspec/external-commit-observability` 分支已清理、`.rddf/plans/external-commit-observability.md` 已移除；ADR `docs/adr/ADR-commit-verification-gate.md` 的 AC 映射 / 关联 change 回填 + `V27–V30` 勾选 + 组级证据（无决策变更）。未做：`git push`（等用户确认）。
- 遗留清扫：本轮只改 `.rddf/rollback/{commit-gate.json,registry.json}`（回填）+ 验证记账（`.rddf/state/verifier/**`，gitignored）；未新增 TODO / 调试日志 / skip 测试。

## 判据来源

1. 用户本次验收要求（「切 verifier 继续」→ 按 verifier 产出契约验收）。
2. `openspec/changes/external-commit-observability/proposal.md` 的 `## 验收标准`（AC1–AC7 及子项，由 `rdd-verifier` 解析为 25 个 AC 项）。
3. 本次变更 commit 声明行为（`d1d6f7e` / `9dda345` / `fe529bc`）。
4. `docs/adr/ADR-commit-verification-gate.md` 的 Verification V27–V30。

## 逐条判定 + 证据

完整逐条（含工具证据）见 verdict cache JSON。摘要：

| AC | 判定 | 说明 |
|---|---|---|
| AC-1（AC1 标题） | partial | 主路径可用；子项 AC-3/AC-4/AC-13 未达标 |
| AC-2 未观测提交正例 | pass | 夹具仓：恰好一行 `unobserved-commit`，`git status --porcelain` 前后一致，HEAD/index 不变 |
| AC-3 声明仓 scope 负例 | **fail** | **detached HEAD 未跳过**：实测 `runAdvisoryCycle` 在 detached 声明仓写入 notice（`{wrote:1}`） |
| AC-4 grace 时序 / `%ct` 伪造 | **fail** | `GIT_COMMITTER_DATE` 伪造会改写 git reflog 条目时间戳（实测 `.git/logs/HEAD` = 伪造时间）⇒ 宽限窗口被绕过，grace 内的调用直接落账（`exists but differs from ac`） |
| AC-5 首跑基线 / 水位 / 幂等 | pass | 基线首跑不回溯；假水位退化为重扫且 `(kind,sha)` 去重；坏行被解析器忽略 |
| AC-6 尾部排空 / 单飞交接 / 退出前置条件 | pass | 单发提交当轮落账；`more=true` 不清 pending；pending 再现 seq 变不清；有界 retrigger |
| AC-7 常量 / 注入 | pass | `ADVISORY_GRACE_MS=4000` 等均为常量；时钟/观测走参数 DI；无 env 抑制开关 |
| AC-8 零阻断 / 接线 | pass | post-commit 全路径 exit 0；e2e-runtime 缺失仍执行；git 解析 worktree root；同步摘要实测 145ms |
| AC-9 读出口 | pass | `--read-notices --json` exit 0；尾部读取；账本不存在不创建 |
| AC-10 worktree | pass | 共享 common-dir 账本；观测桶按 workRoot 哈希；行/标记带 worktree 标识 |
| AC-11 谓词 / 文案 | pass | 完整 sha 匹配；纯移动条目排除；禁用词 grep 无命中 |
| AC-12 轻量读取 | pass | `readObservedShas` 仅读文件不 spawn；默认行为未改 |
| AC-13 变红 | **fail** | **缺少 `GIT_COMMITTER_DATE` 伪造（`%ct`）回归**：该分支当前会漏（见 AC-4） |
| AC-14（AC2 标题） | **fail** | **`--head-subset` 无生产调用者**：`.githooks/post-commit` 只调摘要与 advisory worker，不触发 HEAD 离线子集检查（缺失接线） |
| AC-15 HEAD 离线子集正例 | pass | 读 HEAD tree（`git archive`）；工作树改绿仍判红；绿不写行 |
| AC-16 退出码全表 | pass | 映射单测（含 127/exit1→undetermined）+ 缺脚本→undetermined；默认 doctor 模式回归绿 |
| AC-17 执行细节 | **fail** | **detached HEAD 未静默跳过**：实测 `--head-subset` 在 detached 仓返回 0 并写 notice 行 |
| AC-18 幂等 | pass | 同 `(kind,sha,check)` 至多一行 |
| AC-19 单飞 / 捕获 sha | partial | advisory worker 有 `wx` 单飞锁；head-subset 没有 post-commit 后台触发/单飞集成 |
| AC-20 变红 | pass | HEAD tree 判别力测试；SKIP/未知退出码不作绿 |
| AC-21 advisory 形态锁 | pass | 无 pre-commit 阻断；post-commit 恒 0；无 env 抑制开关；未改 hooksPath/opencode.jsonc |
| AC-22 D9⑲ 四面 + 回滚面 | pass | 四面齐备标题保真、计数 19；rollback guards/registry 绿；两份清单隔离副本 drill PASS；git status 干净 |
| AC-23 回归 | pass | `bun test tests/` 1917 pass / 1 skip / 0 fail；`check-upstream-anchors.sh` 31/31 OK |
| AC-24 proposal D9 面 | pass | `## D9 免宣称项登记（AC 面）` 与标题保真守卫绿；AC↔V27–V30 映射齐全 |
| AC-25 AC7 回填归属 | pass | 本 change 未预先勾 V27–V30；ADR 回填属 architect 最终验收批（AC 自身约定） |

## 失败项与路由建议

| AC | 失败形态 | 证据/复现 | 分类 | 建议归属 |
|---|---|---|---|---|
| AC-3 | 缺 detached-HEAD 跳过 | `bun /tmp/opencode/probe-verifier.ts`（detached 写入 notice）；`lib/commit-gate-advisory.ts` 无 detached 判定 | implementation_gap | builder |
| AC-4 | grace 使用 reflog 时间戳仍被 `GIT_COMMITTER_DATE` 改写 | `bun /tmp/opencode/probe-reflog2.ts`（`.git/logs/HEAD` 时间戳 = 伪造时间）；`probe-verifier.ts` SPOOF within-grace `wrote=1` | proposal_drift（git 事实：reflog 条目时间戳也取自 committer date ⇒ AC 前提需修正或改判据） | architect/planner |
| AC-13 | 缺 `%ct` 伪造回归 | 测试套件无 `GIT_COMMITTER_DATE` 用例 | implementation_gap | builder |
| AC-14 | `--head-subset` 未接入 `.githooks/post-commit` | `grep --head-subset` 仅 doctor 自身/测试；hook 只调 summary + advisory CLI | implementation_gap | builder |
| AC-17 | head-subset 未跳过 detached | `probe-verifier.ts` DETACHED head-subset `wroteRow=true` | implementation_gap | builder |
| AC-19 | head-subset 无后台单飞/触发集成 | 同 AC-14 | implementation_gap | builder |

## 遗留清扫结果

- 新增/修改范围内未见 TODO / 注释掉的代码 / 临时调试日志 / 被 skip 的新测试 / 未替换 mock。
- 既有遗留（范围外，仅记录）：`tests/config-guards.test.ts` 的「汇总文档引用路径」依赖 `.rddf/state/role.json` 存在（本 worktree 已复制该 state 以运行全量测试；属 worktree 环境属性，非本 change 缺陷）。

## 路由（用户已确认）

- 用户确认「确认分类 → 回 builder」。
- `route_loop.sh external-commit-observability implementation_gap` ⇒ `route: rdd-builder`（P2 fix implementation），loop 1/3。
- AC-4（`%ct` 伪造 / reflog 时间戳前提）按 proposal_drift 另交 planner/architect 修正 AC 措辞 —— 已记录于 loop state 的 classification 说明与本报告。
- 修完后需重跑 verifier（新 commit ⇒ verdict cache stale ⇒ fresh run）。

## 下一步

- 切回 builder 实施 AC-3 / AC-13 / AC-14 / AC-17 / AC-19 修复；AC-4 的 AC 前提修正交 planner/architect。

> ⚠ 以上「判据来源 / 逐条判定 / 失败项与路由 / 下一步」为第 1 轮（锚 `fe529bc…`）记录；当前状态见顶部「第 2 轮重验（2026-12-21，PASS）」。
