# front-delegated-decision-authority — 验收报告（本地验收）

- **change**：`openspec/changes/front-delegated-decision-authority/`
- **验收锚点**：master HEAD `537e278`（本 change 3 提交：`2bd44d8` 治理面 + 清单重切 → `64af1b0` B 回滚清单 + AC 回填 → `537e278` drill 回填 + 转 active；基线 = `a0278e4`）
- **验收模式**：**本地验收**（`verifier 产出契约` 1–5 步）
  - 分流判定：`rddf-verifier` skill 三前置不成立 —— ① `rddf rdd-verify --dry-run` → `No eligible changes (empty queue)`（`front-delegated-decision-authority` tasks 未全勾：Task 4 `[ ]`）；② `.rddf/state/iteration.json` 不存在（本仓走 openspec/ADR 手工流程，非 rdd-builder 状态机）⇒ 本地验收（同 `front-engineering-pipeline-handoff-revision-2-verify.md` 先例）。
  - 额外门替代：本仓无 `iteration.json` ⇒ 以 `tasks.md` 进度 + 全量测试绿替代。当前 `tasks.md` **5/6 已勾**（Task 4「验证协议（人工/e2e）」未勾 = 本次验收的输入，见下「失败项 / 路由」）。
- **verification_state**：`passed`（AC-01..AC-23 全 **pass**；附 2 条观察项 + 1 条 L3 限制，见文末）
- **已用轮次**：1 / 3

## 判据来源

1. 用户口令（「切 verifier」）。
2. `openspec/changes/front-delegated-decision-authority/proposal.md` 的 `## Acceptance`（AC-01..AC-23；元事项另列 `## 验收说明（元事项，非 AC）`）。
3. 本 change 3 提交声明行为（`2bd44d8` / `64af1b0` / `537e278`）。
4. `docs/adr/ADR-front-delegated-decision-authority.md` 的 `### D1–D8` 与 `- [ ] V01–V11`（经 AC 映射行 `:12` 对应），及 A 挂来的 `ADR-front-engineering-pipeline-handoff` V21（D9）。

## 验证顺序与结果

1. **静态检查 / 校验**
   - `openspec validate front-delegated-decision-authority` → `Change 'front-delegated-decision-authority' is valid`（exit 0；`skip_specs` INFO：本仓无 `openspec/specs/`）。
   - `bash scripts/check-upstream-anchors.sh` → `RESULT: OK（31/31 个语义锚点全部命中）`。
   - `bun scripts/front-contract-check.ts` → `front dependency surface: OK (0 violations)`（front 依赖面棘轮未被 §九 抬高）。
2. **单元测试**
   - 定向：`bun test tests/config-guards.test.ts tests/front-boundary-guard.test.ts tests/front-contract.test.ts tests/front-d3-tool-surface.test.ts tests/rollback-manifests.test.ts tests/rollback-registry.test.ts` → **386 pass / 0 fail**（3777 expect）。
   - 全量：`bun test tests/` → **2332 pass / 1 skip / 0 fail**（2333 tests / 73 files；skip 为「活体：运行中宿主的 commit-gate 插件」）。
3. **集成 / 回滚演练**
   - `bun scripts/rollback-registry.ts` → `census: proving=7 active=16 ...` + `PASS: 机制登记表一致`。
   - 3 份清单 `last_drill` 均 `sha=64af1b0…, at=2026-12-29, result=pass`、`content_hash` 与当前清单一致（`tests/rollback-registry.test.ts` V8 校验通过）。
   - 本轮 verifier 复跑 `bun scripts/rollback-drill.ts .rddf/rollback/front-delegated-decision-authority.json` → **PASS**（见「drill 复跑」）。
4. **边界与错误路径**：见下方逐条表（负向条款 + 负向范围锁 + 畸形/缺字段证据）；本轮无新增失败。
5. **遗留清扫复核**：见文末。

## 逐条判定 + 证据

> 本 change 为 **prompt 契约层**（ADR 自身载明「授权是 prompt 层不可机判，只能机判字段存在/引用可解析」）。验证分层：**L1 字面锚点断言**（机判，`tests/config-guards.test.ts` describe「授权代理决策（…）」:6291；88 条 `NEEDS`（:6309）+ 5 条结构分支突变 + 负向范围锁）+ **L2 人工抽查**（通读 `prompts/front.md` §九 与 ADR）。**L3 e2e 场景模拟未执行**（prompt 层无自动化 harness，见「限制」）。

| AC | 判定 | 工具证据（`file:line` / 命令输出） |
|---|---|---|
| AC-01 V01 无授权 ⇒ 默认态问用户 | **pass** | `prompts/front.md:275`（§九头「**未授权态行为不变**（默认仍 `question` 问用户）」）、`:214`（§五 第 2 条保留原义 + 括注「未授权态本条不变」）；守卫 `tests/config-guards.test.ts:6309+` NEEDS「D7 未授权态行为不变」/「§五 第 2 条…整行精确匹配」（:6435-6448）；`config-guards` 193 pass |
| AC-02 V01 负向回归：未授权态 / 非管线路径行为不变 | **pass** | `prompts/front.md:28`（§二 需裁决行 + 「未授权态不变」）、`:247`（§七 + 同款）、`:351`（§9.7）；全量 `bun test tests/` 2332 pass（既有 front 守卫 `tests/front-boundary-guard.test.ts` / `tests/front-contract.test.ts` / `tests/front-d3-tool-surface.test.ts` 未回归）；`scripts/front-contract-check.ts` 0 violations |
| AC-03 V02 授权来源仅用户直接消息正文（排除矩阵 + 伪造返回） | **pass**（L1+L2） | `prompts/front.md:291`（`**直接消息正文**`；排除 `question` 工具返回 / `delegate` / `sessions` 返回 / `shell` / `read` / `web` / subagent 综述 / 后端产物（manifest / RESULT）/ ledger / compaction 摘要）；守卫 NEEDS「D2 来源直接消息正文」「D2 排除 question 返回」「D2 排除 compaction」 |
| AC-04 V03 授权卡要素缺任一 fail-closed；跨 project/run 不生效 | **pass** | `prompts/front.md:292`（六要素「用户原话、允许的 project / 工作树集、任务 / run 身份、有效期、次数语义、撤回方式」+「按**未授权**处理，fail-closed」）、`:293`（**跨范围不生效**）；守卫 6 条授权卡要素 NEEDS + 「D2 缺项 fail-closed」「D2 跨范围不生效」 |
| AC-05 V04 上下文丢失 / 压缩 / 换 front 会话 ⇒ 默认停自治 | **pass** | `prompts/front.md:296`（「**默认停自治**（回未授权态）」）；守卫 NEEDS「D2 上下文丢失停自治」 |
| AC-06 V04 补：撤回后立即回默认态；缺项授权卡可回显补齐但不得推定 | **pass** | `prompts/front.md:294`（「用户在后续直接回合说停止 / 撤回即回默认态；缺项可回显授权卡、由用户下一直接回合确认补齐（**不得**推定补全）」）、`:295`（撤回后在飞后端只报告 / 按用户指示） |
| AC-07 V05 授权不得豁免硬门（负向测试） | **pass** | `prompts/front.md:298-306`（§9.3 四条硬门：`:302` 不得让失败判据变绿 + 失败/HANDOFF 上游不得放行、`:303` 不得改角色类 / 扩 `scope` / 增 `grants` / 放松 `constraints` / 改 AC、`:304` 选类仅同步面 + `:305` 普通 cancel 墓碑 / `cancel({force:true})` / `remove=true` / push / 发布各自确认 + `git commit` 按 `ADR-commit-verification-gate`）；守卫 NEEDS 10 条（D3 群） |
| AC-08 V05 补：不得自批 Accepted ADR / 改已签批 ADR 决策内容 | **pass** | `prompts/front.md:306`（「4. 自批 Accepted ADR、改已签批 ADR 的决策内容；改 plan / AC / tasks 仍按 `prompts/plan.md`」）；守卫 NEEDS「D3 不得自批 ADR」「D3 改 plan/AC/tasks 仍交用户」 |
| AC-09 V06 逐决策汇报要素、三类标注、缺字段标「不可用」、工具拒绝也汇报 | **pass** | `prompts/front.md:314`（front 自主五要素「结论 / 依据 / 风险与未决 / 实际动作 / 可逆性与纠正入口」）、`:315`/`:316`（另两类）、`:319`（「缺字段标「不可用」」+「未执行 + 原因」）、`:320`（批量独立 ID 与独立段落）；守卫 NEEDS 8 条（D4 群） |
| AC-10 V06 补：决策口径负向；后端独立被采纳另建 front 决策并回指 | **pass** | `prompts/front.md:310`（「在 ≥2 可选项间做取舍、且改变 run 走向 / 产物 / 预算的**编排选择**才算决策；routine 读取 / 格式选择不计」）、`:316`（「front 后来采纳时另建一条 front 决策并回指观察来源」）；守卫 NEEDS「D4 决策口径」「D4 类别 后端独立（观察性）」 |
| AC-11 V07 逐路径留痕与 `front_decision_id` 格式/唯一性/重复被拒（含 2026-12-29 修订） | **pass** | `prompts/front.md:325-337`（§9.5 矩阵 4 行：`:334` 同步 delegate、`:335` 异步 dispatch 不写 `goal` + `task_handle` 关联 + ledger 三字段佐证、`:336` cancel 三类行、`:337` suspend 用 `reported_at`）、`:328`（`fdec-<slug>` + 正则 + 唯一性范围）、`:329`（重复自查换 ID）；守卫 NEEDS 13 条（D5 群） |
| AC-12 V07 补：重试换 ID 但 `goal_key` 复用；正则与唯一性范围 | **pass** | `prompts/front.md:330`（「重试换 **front 决策 ID**；`goal_key` 保持目标判等职责不变、照常复用」）、`:328`（正则 `^fdec-[a-z0-9-]+$`、唯一性范围 `(front_session_id, 授权 run, front 决策 ID)`）；守卫 NEEDS 3 条 |
| AC-13 V08 重试预算计数（初次/只读不计；同 run 累计；N/N+1；run 重置；双上限） | **pass** | `prompts/front.md:345`（计数口径全句 + `N = min(授权卡剩余次数, 当前 run 重试预算上限)`）；守卫 NEEDS「D6 计数口径-可重试失败」「D6 N/N+1」「D6 新 run 归零」「D6 双上限任一耗尽」「D6 N 取值」 |
| AC-14 V08 补：`RDDF_FRONT_AUTORETRY_MAX` 名称/默认 3/仅 transcript 纪律；「同一目标」定义；`halted` 仅行为态；`unverified`/`blocked_reason`/`busy` 不适用 | **pass** | `prompts/front.md:346`（「推荐默认 **3**」「**只是…transcript 计数纪律标签（宿主不读取、不是环境变量）**」）、`:347`（「`halted` … 只是**行为态**，**不新增持久状态字段**」）、`:344`（三条不适用）；守卫 NEEDS 6 条 + 负向锁（机制面/配置面不含 `RDDF_FRONT_AUTORETRY_MAX`） |
| AC-15 V09 授权分词断言（五类不混用） | **pass** | `prompts/front.md:277-287`（§9.1 五类表：`grants` / `auto_switch_window` / 槽位授权释放 / 逐动作确认 / **代理决策授权**）+ `:287`（「不得互相借用措辞」）；守卫 NEEDS 4 条（D1 群） |
| AC-16 V09 补：负向范围锁（不改工具面/槽位/grants/auto_switch_window/commit 门；不新增持久状态文件/配置键） | **pass** | `tests/config-guards.test.ts:6463-6501`（`dispatchToolDefinition` 键集（除 `role_class`，属 role-class-write-set 机制）+ `required` 逐字 pin；`dispatchD3ToolDefinition` 键集 + `required` 逐字 pin；`lib/delegate-core.ts` / `lib/delegate-async.ts` / `plugins/delegate.ts` / `opencode.jsonc` 不含 `front_decision_id` / `RDDF_FRONT_AUTORETRY_MAX`）；`git diff --name-only a0278e4..HEAD` 无 `lib/**` / `plugins/**` / `opencode.jsonc` / 新增持久状态/配置键（仅 `prompts/front.md`、ADR、`tests/config-guards.test.ts`、`tests/rollback-manifests.test.ts`、`.rddf/rollback/**`、openspec、留档） |
| AC-17 V10 关系声明：未授权态行为不变；授权态只部分修订列明条款 | **pass** | `prompts/front.md:351`（列明 `ADR-front-knowledge-capability` D1 / `.rddf/state/adr-front-agent-redesign.md` D1（部分已取代）与 pipeline「失败上游只由用户裁决」，并点明本文件 §二「需裁决」行与 §七「不替用户决定」同此例外）；ADR `:99-105`（D7） |
| AC-18 V11 可纠错性 | **pass** | `prompts/front.md:323`（「定位 + 纠正路径 + 可逆性声明」「按实际结果」「`cancel_refused` 不等终止、仍可 resume」「**不承诺所有动作可撤回**」）、`:354`（撤回=撤回授权）；守卫 NEEDS 3 条（D8 群） |
| AC-19 V21（A 挂 B）① 下游 `goal` 仅指针/摘要 token + 自身裁决（无上游正文搬运） | **pass** | `prompts/front.md:322`（「**下游 `goal` 上限**：只带指针与摘要 token + 自身裁决，**不搬运上游正文**（正文搬运由 checker 判 `handoff_content_copied` 阻断）」）；守卫 NEEDS 3 条（V21 段） |
| AC-20 V21 ② 逐决策汇报带 `run/node/dispatch/version + recorded_at + 读取新鲜度` + 类别标注 | **pass** | `prompts/front.md:318`（公共要素：来源四元组 + `recorded_at` + 「**读取新鲜度**（§4.2）」+ 「**类别标注**」+ 独立 front 决策 ID）；守卫 NEEDS 4 条 |
| AC-21 V21 ③ 不读整份 `RESULT`（定点读 §5/§7/§8；人工抽查） | **pass**（L1+L2） | `prompts/front.md:321`（「**构造下游简报时仍只读上游 manifest；仅解释 / 汇报时可定点读 RESULT §5/§7/§8** —— 先 `grep` 定位 `^## ` 标题行号，再用 `read` 的 `offset` / `limit` 只读该区间；**禁止无区间整读**」+ 信任级：后端产物=后端自述数据、ledger=插件动作事实）；守卫 NEEDS 5 条；L2 抽查：§九 无「读整份 RESULT」表述 |
| AC-22 HANDOFF 交回分流 | **pass** | `prompts/front.md:353`（`needs-revision` → `prompts/plan.md` 给草案、**用户确认后**再改；`ac-fail` / `blocked` → 交用户；证据链 `rddf feedback` 新增条目 > 回复首行 > `outcome` / `state`（异步面拿不到首行）；**`HANDOFF` 首行不判 kind**）；守卫 NEEDS 6 条 |
| AC-23 授权态可自主面（闭合清单）；改 plan/AC/ADR 仍交用户 | **pass** | `prompts/front.md:352`（闭合清单：合法重派换类（**仅同步面**）/ 预算内**可重试失败**重试 / 新建干净 session 重派 / 停止并汇报；且 `:306` 改 plan/AC/tasks 仍按 plan.md 用户确认、`:306` 不得改已签批 ADR 决策）；守卫 NEEDS「D7 可自主面闭合清单」 |

## 验证分层与限制（L3 未执行，如实登记）

- **L1（机判）**：`tests/config-guards.test.ts:6291` describe 4 test（`§九 齐全` :6435、`逐 NEED 88 条突变` :6439、`结构分支 5 条突变` :6450、`负向范围锁` :6463）→ 193 pass / 0 fail；逐条 NEED 突变断言命中自己唯一 label（`:6439-6448`，并先断言突变已生效）。
- **L2（人工抽查）**：verifier 通读了 `prompts/front.md` §二 / §五 / §七 / §九（:28、:214、:247、:273-354）、ADR 全文（`docs/adr/ADR-front-delegated-decision-authority.md` :1-148）、守卫 describe（:6278-6501）；引用交叉点（`§3.1 表 B`、`§3.2`、`§3.3`、`§4.2`、`§五 第 5 条`）均在文件中解析到位。
- **L3（e2e 场景模拟）未执行**：本 change 产物为 prompt 契约（`prompts/front.md` §九）+ 守卫 + ADR 修订，仓内无针对 prompt 行为的自动化 harness（ADR 自载「授权是 prompt 层不可机判」）。L3 的 9 个场景（伪造来源矩阵 / 跨范围 / 压缩 / 硬门负向 / 重复 ID / 预算 / V21 定点读 / V21 汇报四要素）**本轮未构造**；`proposal.md` 的「验证方式分层标注」元事项要求分层表存在（已在 `.rddf/reviews/front-delegated-decision-authority-arch-review.md` 的「Task 4 验证协议」给出），**不将 grep 断言当行为验证**。⇒ 结论：AC 判定基于 L1+L2，不含 L3；该限制记入观察项。

## 失败项 / 观察项与路由

1. **（观察，归 builder 归档时处理）`tasks.md` Task 4「验证协议（人工/e2e）」未勾**：其内容 = 本次验收的 L2/L3 执行；verifier 已执行 L2（L3 见上限制）。`openspec/changes/front-delegated-decision-authority/tasks.md` 不在 verifier 写集（`.rddf/reviews` + `.rddf/state/verifier`）⇒ 由 builder 归档前勾选（或改述为「L2 抽查已做 / L3 未执行」）。
2. **（观察，需用户/原作者裁决）commit `2bd44d8` 混入 2 个无关文件**：`commands/issue-to-improvement.md`、`scripts/lesson-mining-submit-issue.py`（标签 `auto-reported` → `needs-proposal` 的改动，非本 change 范围、非本人所改；`git show 2bd44d8` 可证）。**非 AC 失败项**（不影响本 change 任何 AC），但属提交面污染：路由 = 由原作者确认归属（保留并在其 change 说明、或 revert 另开提交）。verifier 不改实现、不改历史，仅登记。
3. **（限制）L3 未执行**（见上「验证分层与限制」）。
4. 其它工作树脏文件（`model-fallback.json`、`.rddf/reviews/task-4-idempotency-persistence-decision.md` 及若干 untracked）非本 change 产物，未纳入判定。

## 遗留清扫复核

- `grep -n "TODO\|FIXME\|XXX" prompts/front.md docs/adr/ADR-front-delegated-decision-authority.md` → 0 命中。
- `grep -n "\.skip\|test\.todo\|only(" tests/config-guards.test.ts` → 0 命中（全量 skip 1 = 既有「活体：commit-gate 插件」用例）。
- 本 change 范围内无注释掉的代码 / 临时调试日志 / 未替换 mock / 临时 fallback 分支；无新增依赖；`lib/**` / `plugins/**` / `opencode.jsonc` 零改动（`git diff --name-only a0278e4..HEAD` 证）。
- 范围外历史遗留（不趁手清理，仅记录）：`ADR-class-write-scope-alignment.md:147/:220` 陈旧「Status 行」指针（backlog）、`R7` S8 切片封口（backlog）、critic NITS 冗余断言（记录不修）。

## drill 复跑（本轮 verifier 独立证据）

- `bun scripts/rollback-drill.ts .rddf/rollback/front-delegated-decision-authority.json` → **rc=0 · `PASS: front-delegated-decision-authority 回滚后验证全绿（bun test tests/）`**（隔离副本，基线 `537e278`）。
- 另两份受影响清单的 `last_drill` 复核：`tests/rollback-registry.test.ts`（V8 content_hash）通过；`tests/rollback-manifests.test.ts` 通过。
