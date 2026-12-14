# 验收报告：model-fallback-free-tier（第一刀）

> 验收者：verifier（主会话）｜日期：2026-12-15｜轮次：**1 / 3**
> 判据来源（按 `prompts/build.md` §verifier 产出契约 的优先级）：
> ① 用户本次未额外给验收条件 ⇒ ② `openspec/changes/model-fallback-free-tier/proposal.md` 的「验收标准」段（AC1–AC15，**唯一真源**）
> ③ 变更自身声明（commit `4b341ef` / `1e355df` / `48569c3` 的承诺）④ ADR 的 Verification 摘要（V1–V12 分组）。
> 判定结论：**pass**（第 2 轮闭合；第 1 轮曾判 `needs-revision`，见 §4 与 §8）。

## 1. 门禁（早失败早停，全部通过）

| 步骤 | 命令 | 结果 |
|---|---|---|
| 静态 / 单测 / 集成 | `bun test tests/` | **1735 pass / 1 skip / 0 fail**（55 files，含本 change 新增 19 例） |
| 上游语义锚点 | `bash scripts/check-upstream-anchors.sh` | **31/31 OK** |
| catalog 存活守卫 | `bun scripts/model-catalog-check.ts --mode verified` | **PASS**（58 引用 / 0 未核验；`refs_digest` 一致 ⇒ 无需 `--refresh`） |
| 回滚登记 | `bun test tests/rollback-registry.test.ts tests/rollback-manifests.test.ts` | **69 pass / 0 fail** |
| 回滚演练 | `bun scripts/rollback-drill.ts .rddf/rollback/model-fallback.json` | **PASS**（回滚后 `bun test tests/` 全绿；证据 `last_drill.sha=1e355df`） |
| 工作树 | `git status --porcelain` | **空**（全部已提交） |

⚠ **本地验收的额外门（`iteration.json` 的 `tasks_done == tasks_total`）不适用**：本仓**没有** `.rddf/state/iteration.json`（该文件属 rdd-workflow 的 builder 状态机，本仓走内置流程）⇒ 以 `openspec/changes/model-fallback-free-tier/tasks.md` 代替：**17/17 在范围内任务已勾选**，另有 2 条未勾选的是**显式登记为「不在本 change」**的 architect 动作（§6）。

## 2. AC 逐条判定（每条都有工具证据）

| AC | 判定 | 证据（工具调用 → 事实） |
|---|---|---|
| AC1 基线红→绿 | ✅ | `git show ad07514 -- .rddf/rollback/registry.json`：新增 `model-fallback-handoff-tier` 条目（`adr_primary` = 本 ADR）+ 清单 `adr_related`；`bun test tests/rollback-registry.test.ts` ⇒ 21 pass（改前实测 20 pass / 1 fail，唯一失败即 `[M1] ADR 未被 registry 覆盖`） |
| AC2 `free` 缺省 ⇒ 链逐字相等 | ✅ | `tests/model-fallback-core.test.ts:416`「负例①：free 段缺省 ⇒ 该 agent 的链与今天逐字相等」+ `:564`「free 段缺省时：全部是 paid」⇒ 绿 |
| AC3 链 = head+free+paid + 段边界 | ✅ | `:542`「段标记与链等长…」断言 `chain=[m0, only-free, dup, m1]`（free 在前）+ `tiers` 等长 ⇒ 绿 |
| AC4 去重以付费段归属为准 + chains 每个 id 可被付费段扫描选中 | ✅ | ① `:542`「dup 在两段 ⇒ free 副本被丢弃、留在付费段位置」② `:570`「成员集合与既有 buildChain 相同（不丢候选）」③ **一次性取证**（`/tmp/opencode/handoff/verify-ac.ts`）：真实配置 12 个 agent 的 `chains` 每个 id 的 tier 均为 `paid` ⇒ `RESULT: OK` |
| AC5 硬不可用 ⇒ free 首候选；free 全挂 ⇒ 付费段首候选 | ✅ | `:475` + `:519`（后者断言「不是 give-up」）⇒ 绿 |
| AC6 瞬时 / 普通 429 ⇒ 不落 free 段 | ✅ | `:482`（500 ⇒ 付费段）+ **一次性取证**：429 `rate limit exceeded` + 段信息 ⇒ 落 `commandcode/deepseek/deepseek-v4.1-flash`（属付费段）⇒ `RESULT: OK` |
| AC7 已在 free 段内 + 瞬时 ⇒ 不切付费段 | ✅ | `:495`（落 free-2）+ `:509`（free 段耗尽 ⇒ give-up）⇒ 绿 |
| AC8 free 段唯一候选冷却 ⇒ 切付费段首候选 | ✅ | `:519` ⇒ 绿 |
| AC9 载荷表三写法同档 + `rate limit exceeded` 仍限流 | ✅ | `:69`（三种额度写法 ⇒ `model-unavailable`；`rate limit exceeded` ⇒ `rate-limited`）⇒ 绿 |
| AC10 free 段独立计数 | ✅ | `:532`（切进 free ⇒ `switches=0` / `freeSwitches=1`）+ 既有 `:241`（预算耗尽 ⇒ give-up）⇒ 绿 |
| AC11 真实配置迁移不变量 | ✅ | `:406`（每个已配 `free[agent]` 的 agent：free 段非空 + 首个 free 候选不在 `chains`）⇒ 绿；另核对：`chains` 里残留 free 模型 **0** 处、`free` 段 **19** 条 / **10** 个 agent、`oracle`/`metis` 无 free 段 |
| AC12 迁移负例两条 | ✅ | `:416`（删空 free ⇒ 链逐字不变）+ `:425`（同模型留在 chains ⇒ free 段被削短）⇒ 绿 |
| AC13 真实配置下的档位落点 | ✅ | **一次性取证**（`verify-ac.ts`）：10 个已配 free 段的 agent，硬不可用落点**逐一等于**其 free 首候选 ⇒ `RESULT: OK`（10/10） |
| AC14 `parseConfig` 解析 free + `chains ∪ free` 判空 | ✅ | `:364` / `:369` / `:377`（parseConfig）+ `:395`（merged）+ `tests/model-fallback-plugin.test.ts:140`（只配 free 段的 agent 不被 early return 跳过）⇒ 绿 |
| AC15 catalog 覆盖 free 段 + 判别力负例 | ✅ | `tests/model-catalog.test.ts`：「free 段（免费档）也被收集」+「判别力（free 段）：清单缺一条 free id ⇒ 判据必须报出那一条」⇒ 绿；`--mode verified` PASS；实测删一条 free id 会报红 |

## 3. 遗留清扫复核（build 的自查项，verifier 确认）

- TODO / FIXME / XXX / `debugger` / `console.log(` / `.skip(` / `.only(` / `test.todo`：**在本次改动的 6 个文件里零命中**（`grep` 实测）。
- 注释掉的代码 / 临时 fallback：无。
- `git status --porcelain` 为空 ⇒ 无未提交的半截改动。
- ⚠ **一处诚实说明**：AC13/AC4-②/AC6-429 三项目前靠**一次性脚本**取证（脚本在 `/tmp`，不入库）⇒ 判据**当下成立**，但**没有回归保护**（不在 `bun test` 套件里）。建议回 build 时把这三条固化为套件用例（§5 建议 1）。

## 4. 失败项：一个**未覆盖的行为回归**（阻断归档）

**现象（实测，非推断）**：`explore` / `librarian` / `title` / `context-builder` 四个 agent 的**主模型本身就是免费模型**（见 `.rddf/reviews/agent-model-free-tier-review.md`：librarian/context-builder → `opencode/hy4-flash-free`，title → `opencode/deepseek-v4.1-flash-free`，explore → `commandcode/stealth/glyph-cluster:free`）。
按 ADR D2 的**位置规则**（「已在 free 段内 ⇒ 瞬时错误不回落付费段」）与实现里的「在 free 档内 = **当前模型 ∈ freeKeys**」：

```
agent             head（主模型）                          headTier  瞬时错误（free 候选全冷却）后的动作
build             commandcode/deepseek/deepseek-v4.1-flash  paid   switch→opencode-go/deepseek-v4.1-flash  ✅
librarian         opencode/hy4-flash-free                  free   give-up(free 段耗尽（不回落另一段）)  ⚠
title             opencode/hy4-flash-free                  free   give-up(同上)                        ⚠
context-builder   opencode/hy4-flash-free                  free   give-up(同上)                        ⚠
explore           opencode/hy4-flash-free                  free   give-up(同上)                        ⚠
```

**影响**：这 4 个 agent 在**瞬时错误**（5xx / 网络）下，一旦 free 段的候选都在冷却（5 分钟窗口），**直接放弃** —— 而改动前它们会降级到各自的付费候选（如 `minimax-cn/MiniMax-M3.1-Flash`）继续工作。⇒ **是行为回归**，而 AC 表**没有覆盖**这个边界（AC6/AC7 只覆盖了「当前模型是付费模型」的位置）。

**根因（两层）**：
1. **语义层**：ADR D2 的「已经在 free 段里」本意是「**本会话被降级进 free 段收尾**」（经硬不可用切换进入），实现把它近似成「**当前模型恰好是免费模型**」⇒ 对主模型本身是免费模型的 agent，两者不等价。
2. **数据层**：`buildChainWithTiers` 把**链首（主模型）**的 tier 按 `freeKeys` 判定 ⇒ 主模型是免费模型时链首被标成 `free` ⇒ 位置规则从第一轮就生效。

**修复方向（不是 verifier 实施）**：链首 tier **恒为 `paid`**（链首是「当前模型」，不属于任何段）；位置判定改用「**当前模型在链上的位置属于 free 段**」（`tiers[index] === "free"`）。这样：build 的收尾态（经硬不可用切进 free 段）仍受位置规则约束 ✅，而主模型本身是免费模型的 agent 保持「瞬时错误落付费段」的既有行为 ✅。

**分类**：`proposal_drift` —— 实现与 AC 一致，**是 ADR D2 的定义 / 规格 §2 的判据没穷举这个边界**。

**路由**：
1. **architect**：ADR D2 补一句「『已在 free 档内』= **本会话经降级进入 free 段**（链首/主模型不计）」；
2. **planner**：规格 §2 同步 + proposal 增一条 AC（「主模型本身是免费模型的 agent：瞬时错误仍落付费段」）；
3. **builder**：按上面修复方向改实现 + 补用例（含把 §3 的三条一次性取证固化）。

## 5. 建议（非阻断，但建议同批）

1. 把 AC13 / AC4-② / AC6-429 三条一次性取证**固化为套件用例**（当前无回归保护）。
2. `freeKeys` 在修复后可能只剩诊断用途 ⇒ 评估是否保留（避免「两个真相源」）。
3. e2e 巡检的 `test_role_gate_runtime` / `test_class_scope_runtime` 失败是**环境面**（`EACCES: mkdir '/tmp/rg-plugin-...'` ⇒ 状态写到 `/tmp` 而非 `/tmp/opencode`）—— **不是本 change 引入**，另行登记，不在本报告判定范围。

## 6. 未完成 / 不在本 change 范围（如实登记）

- `openspec/changes/model-fallback-free-tier/tasks.md` 的 2 条未勾选项 = **architect 动作**，已登记为不在本 change：① `backlog: free-tier-stickiness-bound`（free 档在非交接会话上的停留上界）② ADR 元数据的「关联 change / AC 映射」回填为两个 change 名。
- **archive 未执行**：本报告 verdict = `needs-revision` ⇒ 不归档（等修复后第 2 轮验收）。

## 7. 已用轮次与恢复点

- 轮次：**1 / 3**（`RDDF_VERIFIER_MAX_LOOPS=3`）。
- 第 2 轮恢复点：只复核 §4 的回归是否闭合（head tier 恒 paid + 位置判定改用链上位置 + 新 AC 用例），外加 §5 建议 1 的三条固化用例；其余 AC 不复审。


## 8. 第 2 轮（只复核 §4 的回归，2026-12-15）

**轮次**：2 / 3（第 1 轮恢复点只要求复核该回归 + 固化用例，其余 AC 不复审）。

| 复核项 | 证据 | 结论 |
|---|---|---|
| 链首（主模型）tier 恒 `paid` | `lib/model-fallback-core.ts:182`「if (head) push(head, "paid")」+ 用例「链首（主模型）的 tier **恒为 paid**」 | ✅ |
| 「在 free 档内」改按链上位置 | `lib/model-fallback-core.ts:553`「const inFree = !!input.tiers && index >= 0 && input.tiers[index] === "free"」 | ✅ |
| `freeKeys` 退出决策面 | `RetryInput` 已无该字段（`grep` 6 处残留全部是 `BuiltChain` 的结构字段 / 注释 / 测试断言 ⇒ 不再是决策输入，「两个真相源」消除） | ✅ |
| **回归闭合（4 个 agent）** | 一次性探针（只读）：`librarian` / `title` / `context-builder` / `explore` 的瞬时错误现在 **switch→`minimax-cn/MiniMax-M3.1-Flash`**（改动前是 `give-up`）；`build` 行为不变（switch→`opencode-go/deepseek-v4.1-flash`） | ✅ |
| AC16 用例 | `tests/model-fallback-core.test.ts`「AC16（verifier 2026-12-15 finding）：主模型本身是免费模型 ⇒ 开局不算「在 free 档内」⇒ 瞬时空 free 段后仍落付费段」 | ✅ |
| A6/A12 用例改为「先经硬不可用切进 free 段」再测（不再用 head 是免费模型模拟收尾态） | 同名两例已改写并通过 | ✅ |
| 固化用例（§5 建议 1） | AC13（真实配置落点）/ AC4-②（真实配置 chains 全付费段）/ AC6-429（限流分支）三例已进套件 | ✅ |
| 全量回归 | `bun test tests/` ⇒ **1739 pass / 1 skip / 0 fail（exit=0）**；`check-upstream-anchors.sh` 31/31 | ✅ |
| 工作树 | `git status --porcelain` 只剩一处**非本 change 的**改动：`opencode.jsonc.opencode-go` 新增模型条目 `DeepSeek-V4.1-Flash-1214`（**不是本 change 作者所改**，未纳入本 change 提交，另行报告） | ⚠ 已登记 |

**第 2 轮结论：§4 的回归已闭合，全部 AC（AC1–AC16）通过 ⇒ verdict = `pass` ⇒ 可进入 archive。**

**遗留（不阻断归档，已登记）**：
1. `openspec/changes/model-fallback-free-tier/tasks.md` 的 2 条未勾项 = architect 动作（`backlog: free-tier-stickiness-bound` + ADR 元数据回填）—— 不在本 change 范围。
2. `opencode.jsonc.opencode-go` 的非本 change 改动（见上表最后一行）。
3. e2e 巡检的 `test_role_gate_runtime` 环境性失败（`EACCES: mkdir '/tmp/rg-plugin-...'`）—— 既有问题，另行登记。
4. 全量套件的 `真实仓 git` 守卫在高负载（load ≈ 16）下会因 12s 预算超时而**假红**；单跑 1.63s 全绿 —— 属资源争用，非本 change 缺陷（复跑已确认 0 fail）。
