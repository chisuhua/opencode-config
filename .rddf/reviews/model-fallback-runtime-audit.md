# model-fallback 运行时用例族 — 判据审计记录（ADR-0003 转正规则）

- **审计对象**：`/workspace/main/rdd-workflow-e2e/tests/integration/test_model_fallback_runtime.bats`（5 例）。
- **审计人**：oracle（独立 AI 会话，只读交叉审）｜**作者**：builder（≠ auditor ✔）。
- **审计轮次**：第 1 轮 **BLOCK**（MF-1/MF-2/MF-3 reject；MF-4/MF-5 pass）→ 本轮返工闭合 → 第 2 轮复审待办（只验 D1–D6 闭合）。
- **性质声明**：本次为 **AI 交叉审**，不是双人背对背审计；审计人未独立重跑真实会话（只读纪律 + 权限拒绝），
  核对了代码、既有真跑 NDJSON/插件日志与调用方提供的实跑结果。

## 一、审计记录（第 1 轮）

```yaml
- case_id: MF-1
  oracle_sha: n/a
  auditor: oracle（独立 AI 会话，只读交叉审）
  author: builder
  defects:
    - "D1: 无 retry 在插件活性及完成态检查前 skip，可吞掉不再切换的核心回归"
    - "D3: 泛化 ' -> ' 计数包含失败切换且不校验 from/to，存在假红及错链假绿"
    - "D5: 额度污染但 switch 后成功会落 fail，而非未判定"
  verdict: reject
  date: 2026-12-10

- case_id: MF-2
  oracle_sha: n/a
  auditor: oracle（独立 AI 会话，只读交叉审）
  author: builder
  defects:
    - "D2: 未断 give-up=0 及预期错误形态，单链早退失效为 give-up 时仍可通过"
    - "D6: 两次超时只落 token，未见判红消费者，不能自行防止持续 skip"
  verdict: reject
  date: 2026-12-10

- case_id: MF-3
  oracle_sha: n/a
  auditor: oracle（独立 AI 会话，只读交叉审）
  author: builder
  defects:
    - "D1: 无 retry 自动 skip，可吞掉不再切换/不再设置 decision 的回归"
    - "D3: 未校验成功 switch 端点，未证明切到第二个指定无效 id"
    - "D4: rc=124 满足 rc!=0，超时配合既有日志可假绿"
  verdict: reject
  date: 2026-12-10

- case_id: MF-4
  oracle_sha: n/a
  auditor: oracle（独立 AI 会话，只读交叉审）
  author: builder
  defects: []
  verdict: pass
  date: 2026-12-10

- case_id: MF-5
  oracle_sha: n/a
  auditor: oracle（独立 AI 会话，只读交叉审）
  author: builder
  defects: []
  verdict: pass
  date: 2026-12-10
```

> `oracle_sha: n/a` 的原因（审计人原文记录）：尝试用 `git log` 读取 e2e 仓 HEAD 与该文件的基线 commit 时被
> `permission.rejected` 拒绝，按只读纪律未重试或绕行；可见 diff 只提供旧 blob `cf8c994`，
> 不能把 blob 值冒充上游 commit sha。**待有权限的调用方补录**。

## 二、D1–D6 的闭合证据（builder 返工 + 实测）

| # | 缺陷 | 处置 | 证据 |
|---|---|---|---|
| **D1** | 档①过宽：「没有 retry ⇒ skip」把**不再切换**这一核心回归吞掉 | **删除「无 retry ⇒ skip」这条 skip 理由**。skip 只保留三种**前提不成立**的情形：① 插件未加载 ② **失败**场景下请求未到达 provider（无 `unknown model`）③ 最终错误被额度/5xx 污染。前提成立而「不再切换」⇒ 落到断言 ⇒ **红** | **行为级变红演练 A**：把 MF-1 的链改成链长 1（⇒ 插件早退、不再切换）⇒ **`not ok`**（失败点 `mf1.meta ≠ exit_code=0`，`:307`）⇒ **不是 skip** |
| **D2** | MF-2 没测到「插件不碰 decision」：早退失效（链耗尽 give-up）仍可通过 | MF-2 增断：`give up == 0` ∧ 宿主**无 retry 事件** ∧ 最终错误形态 = `provider.invalid-request` + `400` + `unknown model` | **行为级变红演练 B**：把 MF-2 的链改成链长 2（早退失效 ⇒ 链耗尽 give-up）⇒ **`not ok`**（失败点 `give up == 0`，`:337`） |
| **D3** | ` -> ` 计数含**失败切换**且不校验端点 | 计数改为**只数成功切换**（排除含 `failed:` 的行：失败切换记 `switch … failed`，成功切换记 `<agent>: <from> -> <to>; <err>`）；MF-1 断「切到链次」、MF-3 断「切到第二个无效 id」的**端点** | 真跑 5/5 绿；端点断言在演练 A/B 中均按预期生效（失败点落在端点/计数断言上） |
| **D4** | MF-3 把超时当普通非零退出 | MF-3 显式排除 `rc == 124`；并断「最终错误来自**第二个**无效 id」 | 真跑 MF-3 绿；`rc != 124` 与端点断言同时在位 |
| **D5** | 额度标记扫**整份**输出 ⇒ 早前的无关标记会假 skip；且「成功但前提被额度污染」会落 fail | 额度/5xx 判定改为**只扫 NDJSON 的最后一条 error 事件**（`mf_final_error_is_quota`）；文案表补内核认识的 transient 形态（`gateway timeout`） | 真跑 5/5 绿、0 skip |
| **D6** | 对照臂超时 token 无判红消费者 ⇒ 不能防空转 | token 语义改为**连续**计数（成功一次清零）；**连续 ≥2 次 ⇒ 判红**（不再 skip）⇒ token 有消费者 | 实现即消费者（`mf_note_contrast_timeout` + MF-2 的 `false "…"` 分支） |

### 返工后的实跑

| 项 | 结果 |
|---|---|
| 真跑（`E2E_REAL_RUNTIME=1`） | **5/5 ok、0 skip**（exit 0） |
| 默认态 | 5 skip、exit 0（CI 安全） |
| 变红演练 A（不再切换） | MF-1 **not ok**（`:307`）⇒ 核心回归不再被 skip 吞掉 |
| 变红演练 B（早退失效） | MF-2 **not ok**（`:337`） |

## 三、审计人明确确认无问题的两点（记录在案）

- `Set + sort()` 去重排序：消费者只做过滤/计数/整体返回，无位置语义。
- 删除文件计入变更：`gitStatusPaths` 本就识别 `D`，且删除越界文件尤其应进 `out_of_scope_files`。

## 四、审计人列出的「已修问题核对」

- 裸 `5[0-9][0-9]` ⇒ 已改为 `provider.<kind>/5xx` + 网关类文案（时间戳假匹配已闭合）；本轮进一步收窄到**最终错误事件**。
- 档①限定：已从「全局套用」收窄为「仅 MF-1/MF-3」，本轮**进一步删除**该 skip 理由。

## 五、遗留（不阻塞，但登记）

1. `oracle_sha` 待补录（有权限的调用方补；本记录连同「权限拒绝」原因一并落盘）。
2. 审计建议的**可选**项未做：结构化 `step_finish/reason=stop` 完成态断言（真跑产物已含该事件）⇒ 不做（当前「有 text + rc=0」已足够，且不加断言面更小）。
3. 本族**不扩**到冷却 / 绕回 / 跨 provider 矩阵（已有机械 token 登记）：
   `MODEL-FALLBACK-PROMPT-HOOK-UNOBSERVABLE` / `MODEL-FALLBACK-NEGATIVE-CLASS-PATH` /
   `MODEL-FALLBACK-SWITCH-BUDGET` / `MODEL-FALLBACK-CROSS-PROVIDER-ERROR-MATRIX`。
