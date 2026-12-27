# dual-protocol-contract-test-mock-fixtures — 验收报告（Verifier）

- 日期：2026-12-28（UTC 2026-12-27T16:24Z）
- 角色：verifier（`source: user`）；验收者：本会话（`rdd-verifier` v2.0 内联 LLM 协议）
- 判据来源（优先级 2）：`openspec/changes/dual-protocol-contract-test-mock-fixtures/proposal.md` 的 `## Acceptance` 段（authoritative 副本 = worktree `openspec/dual-protocol-contract-test-mock-fixtures/proposal.md`）
- 实现锚点：`openspec/dual-protocol-contract-test-mock-fixtures` 分支 tip `10e51804f6b763cd07478c9bce06d0c7a27410ec`（主仓 HEAD 仍 945626b，实现位于 worktree `.rddf/wt/dual-protocol-contract-test-mock-fixtures`）
- staged context：`.rddf/state/verifier/rdd-verify-context-dual-protocol-contract-test-mock-fixtures.json`（ac_count=11，ac_fingerprint=`a27d3a19729b843aa5facd51f5e8b6cff1f6a16f7f0c1ac8dfcc4315a217ba82`）
- verdict cache：`.rddf/state/verifier/.ac-verdict-dual-protocol-contract-test-mock-fixtures.json`（schema v3；`verification_state=failed`；`failed_acs=["AC-6"]`）
- audit log：`.rddf/state/verifier/.ac-verification.jsonl`（追加一条 `exit_code: 1`）
- loop state：`.rddf/state/verifier/dual-protocol-contract-test-mock-fixtures.json`；`rddf rdd-verify --max-changes 1` → `aggregate exit 1 (states: ['failed'])`

> 注：`rdd-verifier` 解析器把 `## Acceptance` 段内 10 个 AC checkbox + 1 个「AC-5 证据」bullet 计为 11 条（AC-1..AC-11）。下表的 AC-6 = proposal 的 **AC5**；AC-11 = 证据 bullet。

## 逐条判定（11 条）

| ac_id | 对应 proposal AC | 判定 | 置信度 | 证据摘要 |
|---|---|---|---|---|
| AC-1 | AC1 非 build mock 夹具 | pass | 0.95 | `tests/helpers/non-build-backend-mock.ts:6` 唯一 import `../../lib/front-contract.ts`；非法 scenario 抛错（:49）；`-t 'AC1 '` → 3 pass / 0 fail |
| AC-2 | AC2a 公开入口同构 | pass | 0.90 | harness `FrontInputs` 无 `kind`/`name`、`FrontView` 仅协议字段（handle→`handleOpaque`、时间→注入 `nowMs`、不含 summary）；AC2a 默认路径 + ④ unverified 两侧 `normalize(present()) toEqual`；实跑通过 |
| AC-3 | AC2b 协议层同构（① ② ③ ⑤ ⑥） | pass | 0.90 | 5 用例逐条：① `mapStopControlResult` unsupported；② partial→unknown 且 `validateControlResult({result:"partial"}).ok===false`；③ stale→unknown；⑤ `reply_expired`；⑥ 未知字段/授权文本；`-t AC2b` → 5 pass / 0 fail；design 未表述为真实 adapter 六类场景 |
| AC-4 | AC3 场景逐条断言（W3a/W3b） | pass | 0.90 | test:67-134、:256-327 逐条断言（accepted opaque handle / rejected 无 handle + roster 0 / 重复 cancel 幂等 / unverified `partial`+`unverified`≠`completed` / W3b 逐条）；12 pass / 0 fail |
| AC-5 | AC4 不另写漂移清单 | pass | 0.88 | test:330-350 AC4 守卫；grep `schema_version\s*:\s*3` 三新文件 0 命中；mock 用 `SCHEMA_VERSION` 常量；`-t AC4` → 1 pass / 0 fail |
| **AC-6** | **AC5 通过信号留档** | **fail** | 0.90 | 测试侧 path/command/12 pass/red-ways 已留档（design:15-37）；但 **architect 侧三项 missing**：`front-switch-readiness.md` §8 AC-9 证据回填（:11 仍写「AC-9 未做…需另立项」，末次提交 `8a842ec`）、`docs/adr/ADR-build-side-orchestration.md:274-278` V13/V17 仍 `- [ ]`、`openspec/changes/build-side-orchestration-adr/proposal.md:48` AC-9 仍 `- [ ]`（V14 gap）⇒ 缺任一项 ⇒ 红 |
| AC-7 | AC6 回归 / 回滚 | pass | 0.95 | `bun test tests/` → 2227 pass / 1 skip / 0 fail（exit 0，150.37s）；`check-upstream-anchors.sh` → 31/31 OK；rollback-manifests 57 pass / registry PASS / rollback 目录无命中新文件；`git diff 945626b..10e5180 -- lib/` 空 |
| AC-8 | AC7 既有断言不静默删 | pass | 0.95 | `git diff --name-only 945626b..10e5180 -- tests/front-boundary-guard.test.ts` → 0 行；B 组 describe 原样在 :191 |
| AC-9 | AC8 未覆盖 / 降级登记 | pass | 0.90 | design:39-51 逐条列 ①–⑥ + V14 可达层与未覆盖原因；V14 显式移出 gap |
| AC-10 | AC9 边界 / 状态隔离 | pass | 0.90 | 用例唯一 `frontSessionId`（ses_front_dp_default/_unverified/_w3a）+ 独立 fake ctx + afterAll 清理 TMP；`-t` 子集单跑（3/1/1/1/5 pass）均 0 fail |
| AC-11 | AC-5 证据 bullet | pass | 0.85 | proposal:59 记录与实测一致（路径存在、12 pass / 0 fail / 0 skip、design 含逐 AC 变红方式与可达层、architect 侧未完成如实标注） |

**汇总（第 1 轮，2026-12-28）**：10 pass / **1 fail**（AC-6 = proposal AC5）；`exit_code = 1`。

> ⚠ 本条为第 1 轮记录；**第 2 轮复验已转 11 pass / 0 fail（见文末「第 2 轮复验」节）**。

## 失败项与路由

- **AC-6（proposal AC5 通过信号留档）— fail**
  - 复现证据：
    - `grep -n "AC-9 未做\|需另立项" .rddf/reviews/front-switch-readiness.md` → §8 仍写 AC-9 未做（无 AC-9 证据回填；末次提交 `8a842ec`）
    - `grep -n "V13\|V17" docs/adr/ADR-build-side-orchestration.md` → `- [ ]`（:274 / :278）
    - `grep -n "AC-9（同构）" openspec/changes/build-side-orchestration-adr/proposal.md` → `- [ ]`（:48）
  - 分类（启发式）：`classify_failure` → `implementation_gap`（reasoning 命中 `missing`/`absent`）
  - 实际归属：**非实现代码缺失**；缺口在 **architect 角色**（readiness §8 AC-9 回填、ADR V13/V17 勾选、build-side-orchestration-adr proposal AC-9 勾选）。其中 proposal AC-9 还含 V14（build↔build vs 角色 subagent 两形态同构）half —— 本 change 已登记 gap，**AC-9 勾选仍需另裁/另案**。
  - 建议路由：切 **architect** 补齐（readiness §8 + ADR V13/V17；对 AC-9/V14 先答 D12 §8.4 裁决），而非回 builder 改代码。

## 遗留清扫复核（Verifier 第 5 步）

- `grep -nE "TODO|FIXME|XXX|console\.(log|debug)|\.skip|test\.only|describe\.only|\.todo\("` 三新文件 → 无命中
- 无被 skip 的测试（本 change 全部 12 例执行）；无临时调试日志；无注释掉的代码
- mock 为**契约夹具**（非未替换的临时代码）；`front-boundary-guard.test.ts` B 组 test double 未被冒充为真实 adapter（design 划界）
- 未改动 `lib/**`、未改 `docs/adr/**` / readiness（architect 写面）
- ⚠ 环境注记：worktree 缺 gitignored `.rddf/state/role.json` 时 `tests/config-guards.test.ts` 路径存在断言会红；拷贝该 gitignored 状态文件后全量绿（非本 change 引入，未入库）

## 已用轮次

- 本 change verifier 轮次：**第 1 轮**（loop state `loop_count=0` → 失败分类待用户确认后 +1；`max_loops=3`）
- 失败路线：AC-6 fail（architect 交付缺口）。**未改实现**（角色边界）。


## 第 2 轮复验（2026-12-28；用户裁决「按 oracle 建议」）

- **背景**：第 1 轮唯一 fail = AC-6（proposal AC5「通过信号留档」）。architect 已按第 1 轮报告补：`.rddf/reviews/front-switch-readiness.md` §8 AC-9 分层证据回填 + §8.3 V13/V17 限定行（commit `fc6ff92`，oracle 首审 REJECT → 窄复审 APPROVE，记录 `.rddf/reviews/adr-ac9-evidence-v13-v17-review.md`）；`docs/adr/ADR-build-side-orchestration.md` V13 / V17 勾 `[x]`（`V14` 保持 `[ ]`）。
- **用户裁决**（2026-12-28，「裁决按 oracle 建议」）：AC5 第三子项（`build-side-orchestration-adr` proposal AC-9 勾选）按 oracle 建议口径评判 = 「AC-9 未勾状态与 V14 gap 如实登记留档，未勾不判 AC5 红」；**不得为消 fail 去勾 AC-9**。依 verifier 判据优先级第 1 项（用户明确给出的验收条件）优先于 proposal 原文。
- **取证（第 2 轮实跑）**：
  - `bun test tests/dual-protocol-contract.test.ts`（worktree tip `10e5180`）→ **12 pass / 0 fail / 0 skip**（exit 0）
  - `bun test tests/`（worktree）→ **2227 pass / 1 skip / 0 fail**（exit 0，183.55s）
  - `bash scripts/check-upstream-anchors.sh` → **OK（31/31）**
  - `grep -nE '^- \[.\] V(13|14|17) ' docs/adr/ADR-build-side-orchestration.md` → `V13 [x]`（:274）、`V14 [ ]`（:275）、`V17 [x]`（:278）
  - readiness §8：AC-9 行「未达标（整体仍不勾；同构子项分层有部分证据）」+ §8.3 V13/V17 限定行（`front` = harness `present`；V17 勾 ≠ AC-5 达标/≠ D9:114 闭环/≠ D12 门槛）+ §8.4 C「AC5 结构性冲突」+ 未合并锚点（主仓 `fc6ff92`，分支 worktree tip `10e5180`）
  - `openspec/changes/build-side-orchestration-adr/proposal.md:48` AC-9 仍 `- [ ]`；V14 gap 在 readiness §8.2/§8.4 C 与 worktree `design.md:33,49` / `proposal.md:59` 如实登记
- **逐条更新**：AC-6（proposal AC5）**fail → pass**（依据：测试侧通过信号已留档 + architect 两项已补 + AC-9 未勾状态与 V14 gap 如实登记留档，按用户裁决不判红）；其余 AC-1..5 / AC-7..11 **维持 pass**（同一 commit 复跑仍绿）。
- **结果**：verdict cache 重写 → `verification_state=passed`、`failed_acs=[]`、11/11 pass；audit log 追加 `exit_code: 0`；`rddf rdd-verify --max-changes 1` → `aggregate exit 0 (states: ['passed'])`；loop state `route=archive-ready`。
- **遗留（不改本轮结论）**：
  - `dual-protocol-contract-test-mock-fixtures/proposal.md:54` AC5 原文字面仍写「缺任一项 ⇒ 红」，正式文本修订归 **planner**（用户裁决已先作为本轮判据）——修订后 `ac_fingerprint` 变化需再验一次；
  - 实现分支（worktree `10e5180`）未含 architect 主仓提交 `fc6ff92` 的两份文档；合并/同步后回填主仓 sha；
  - `build-side-orchestration-adr/proposal.md:48` AC-9 与 ADR `V14` 保持未勾（V14 gap / D9:114 六类场景公开入口未闭环，待用户/另案）。
- **已用轮次**：第 2 轮（loop_count=1；验证 passed；未再打回）。
