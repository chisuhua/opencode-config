# ADR：commit 审批点搬到工具层验证门（push 维持人工）

## 元数据

| 字段 | 值 |
|---|---|
| Status | **Accepted**（2026-11-18；oracle 1 轮 + critic 7 轮，末轮 `APPROVE_WITH_CONDITIONS` 无 BLOCKER ⇒ 逐轮处置见审稿报告）。**SU 2026-11-27（D10 baseline）：Accepted**（oracle 1 轮 ⇒ BLOCK，6 条全采纳；critic 2 轮 ⇒ REJECT 2 BLOCKER ⇒ 复审 `APPROVE_WITH_CONDITIONS` 0 BLOCKER）—— 审稿报告 `.rddf/reviews/commit-verification-gate-su-baseline-review.md`  **SU 2026-12-11（未声明仓的留痕落点迁 git 元数据区）：Accepted**（oracle 3 轮 ⇒ REJECT / REJECT / **APPROVE**；critic 1 轮 ⇒ `APPROVE_WITH_CONDITIONS` / **0 BLOCKER** ⇒ 12 条 SHOULD_FIX 已逐条处置 ⇒ 审稿记录 `.rddf/reviews/adr-commit-gate-ledger-location-review.md`） **SU 2026-12-19（外部提交的可观测性）：Accepted**（oracle ⇒ `APPROVE`；critic 1 轮 ⇒ `APPROVE` / 0 BLOCKER / `mergeable: yes` ⇒ 审稿记录 `.rddf/reviews/adr-commit-gate-external-observability-review.md`） |
| Date | 2026-11-18 |
| Author | architect（主会话） |
| Parent | `ADR-role-aware-permissions`（其 D5② 免宣称由本文**部分**闭合；其 `:43` 的执行点表述由本文改写）＋ `ADR-class-write-scope-alignment`（能力面投影纪律，引用点 = `lib/delegate-core.ts:619-627` 的 ask/deny 计数派生） |
| 关联 change | **已归档**（2026-11-18）：`openspec/changes/archive/2026-11-18-commit-gate-force-push-heredoc/`（Rev 1 + Rev 2 / 2.1 + Rev 3 的实施载体；AC 表 = V1 / V13–V18 的映射）；**D10 baseline 实现载体**（2026-11-28 归档）：`openspec/changes/archive/2026-11-28-commit-gate-baseline-known-failures/`（AC 表 = **V20–V25** 的映射：V20 → AC1 / V21 → AC1② / V22 → AC2 / V23 → AC3 / V24 → AC5 / V25 → AC4 + AC6；另 AC7 判别力 / AC8 回滚面 / AC9 门）。⚠ Rev 1 批次的 change = `role-aware-permissions`（V2–V12 的载体）；**外部提交可观测性实现载体**（SU 2026-12-19；2026-12-21 归档）：`openspec/changes/archive/2026-12-21-external-commit-observability/`（AC 表 = **V27–V30** 的映射：V27 → AC4（AC-22）/ V28 → AC1（AC-1..AC-13）/ V29 → AC2（AC-14..AC-20）/ V30 → AC3（AC-21）；另 AC5 回归 / AC6 D9 面 / AC7 映射回填） |
| 关联 backlog | **SU 2026-11-27（D10）**：`backlog: add-commit-gate-baseline-known-failures`（rdd-workflow 仓的 improvement 草稿；本 SU 只改**判据语义**，实现另案）—— ⚠ **实现已落地并归档**（2026-11-28，见上行「关联 change」）⇒ 本条 backlog **指针**仅作沿革；其草稿的状态行 / AC 仍是**实施前快照（未同步）**；本仓可点到的落地副本 = `.rddf/improvements/commit-gate-baseline-known-failures.md`； ① `openspec/changes/required-question-commit-confirm/proposal.md`（**已归档** 2026-11-19 ⇒ `openspec/changes/archive/2026-11-19-required-question-commit-confirm/`）的 AC5/AC6 原以「权限层加 ask」为机制结论⇒ **本文反转该档位** ⇒ **该 change 归档时已按本文改写 AC5/AC6**（当时的机制记为历史事实，现行机制以本文为准）；② `prompts/front.md` 的「提交由用户在确认后另行发起」措辞会陈旧（front 的 commit 本就 deny ⇒ 行为不变）；**SU 2026-12-19**：backlog: external-commit-observability（本 SU 只定语义，实现另案）—— ⚠ **实现已落地并归档**（2026-12-21，见上行「关联 change」）⇒ 本条 backlog 指针仅作沿革 |
| AC 映射 | **V26（SU 2026-12-11）→ 无 change 映射**（实现另案立项后回填 AC 编号；V26 六项本身即验收判据）｜**V18 → AC0**（tokenizer 词值还原，**排在 V13–V17 之前实施** —— 词值还原是 V13–V15 heredoc 用例所依赖的同一份引号/转义规则，先落它可避免基于旧词值写用例再返工）；**V13 → AC1**、**V14 → AC2a + AC2b**、**V15 → AC3**、**V16 → AC4**、**V17 → AC5**、**V1 → AC6**（Rev 2 / 2.1 / Rev 3 批次，`openspec/changes/archive/2026-11-18-commit-gate-force-push-heredoc/proposal.md`）；**V2–V12 → `role-aware-permissions` 的 AC2–AC24**（Rev 1 批次）。AC7（回归）/ AC8（证据包）/ AC9（push-gate 前处理对齐）是本 change 的**附加**判据（无对应 V 项）；**D10 批次**：**V20 → AC1**、**V21 → AC1②**（无专属 AC ⇒ 落 AC1 的第二子句）、**V22 → AC2**、**V23 → AC3**、**V24 → AC5**、**V25 → AC4 + AC6**（另 AC7 判别力 / AC8 回滚面 / AC9 门）｜**SU 2026-12-19**：**V27 → AC4**、**V28 → AC1**、**V29 → AC2**、**V30 → AC3**（`openspec/changes/archive/2026-12-21-external-commit-observability/` 的 proposal；逐条证据见 `.rddf/reviews/external-commit-observability-verify.md`） |
| 审稿报告 | `.rddf/reviews/commit-verification-gate-review.md`（oracle → critic 输出誊写；oracle 轮逐条应答在同文件，**不进正文**）｜ **本 SU（2026-12-11）**：` .rddf/reviews/adr-commit-gate-ledger-location-review.md`（oracle 3 轮 ⇒ REJECT/REJECT/APPROVE；critic 1 轮 ⇒ `APPROVE_WITH_CONDITIONS` / 0 BLOCKER ⇒ 12 条 SHOULD_FIX 逐条处置见该文件）｜ **本 SU（2026-12-19）**：`.rddf/reviews/adr-commit-gate-external-observability-review.md` |
| 修订 | **SU 2026-11-27（D10）**：D2① 追加**显式容忍**口径（失败且命中 `known_failures` ⇒ 视为通过；未命中仍拒）—— 决策与依据见 **D10**（含 D10④ 两个必答题的答案与实测数字），本行只留指针。2026-11-18：oracle / critic 的逐轮处置见审稿报告（§1–§2.4）；本文只保留**结论**。**Rev 2（2026-11-18，用户裁决）**：强推形状补 `+refspec` / `--mirror`（D4 / D9⑬）；heredoc 预处理改单遍跨行引号感知（D5 第 0 步 / D9⑫）；新增 D9⑭（删除类未纳入）；计数以 D4 为**唯一定义处**。Rev 2 的审查与逐条处置见审稿报告 §7（**不进正文**）。⚠ **Verification 勾选口径**：只勾**有证据**的项 —— V1 / V13–V18 的证据在审稿报告 §9（本批）与 §4.1（变红演练）；V2–V12 的证据在 §4 / §4.2（Rev 1 批次）⇒ 保持未勾（归档批统一核对），**不**在本文声称「已全部验证」。**Rev 3（2026-11-18，用户裁决并入本批）**：规划期实测发现**命令词的引用 / 转义**形态漏判（`g\it commit` / `$'git' commit` / `$"git" commit` ⇒ bash 真的执行 `git commit`，门禁判 `isCommit: false`）⇒ D5③ 扩为「**引用 / 转义还原后也算命令词**」、D9 新增 ⑮、Verification 增 V18。**Rev 3 收尾（归档前补登）**：D9 新增 ⑯（引号包住的 `git` 子命令 ⇒ fail-closed 误拒，方向安全）并把 ⑮ 的后果类补成两类（单条命令词不可识别 / **行吞** —— 后者会让**其后**的真命令完全不可见）。**2026-11-18（实施）**：D9 前言 / V10 / ⑯ 行补「标识口径 + 三处载体 + 机械载体」（change `commit-gate-d9-three-place-registration`；**不改任何决策内容**）；**2026-11-20（实施）**：回滚路径步骤 1/2 **清单化**（`.rddf/rollback/commit-gate.json`）并在隔离副本实测通过 ⇒ V12 勾选；步骤 2 的覆盖面补全（含同一批措辞的其它投影）＋登记保留项（D9⑯ 指针行）。**事实性补登，不改决策**。**2026-12-07（事实性订正，不改决策）**：D5⑩ 首句与 **D3**「仓库根」口径订正为「判定对象 = shell 的 **`workdir`**（缺失时回退会话目录）」，与本 ADR **D9⑪**（`:241`，明写「有意为之」）及实现（`plugins/commit-gate.ts:161-164`：`workRoot` 取 `workdir`、`stateRoot` 取会话）对齐 —— 原文「门禁只能判定会话所在的仓」与之矛盾；D5⑧ 补「**两类拒因**」的区分（权限档位面 / 判定对象错位面）并声明**枚举不穷尽**；D5⑩ 的文案要求句与已落地文案对齐，并把误挂本条的 `cd /other && git commit` 归因交还 D5⑧ ⇒ 只改**表述与理由归属**，**被拒形态集合逐字不变**。⚠ ① 的「宿主按串匹配」前提自 **v2.99 ③** 起即登记为**待复核**（本批不裁定，已在 `docs/CHANGELOG.md` v2.103 残留内点名）。文案侧对应落地 = commit `3cf6dde`（oracle PASS-WITH-NOTES / critic APPROVE_WITH_CONDITIONS）；本批（ADR 措辞订正）审稿：oracle（其他审查）`判定: APPROVE` → critic（arch 档）`APPROVE_WITH_CONDITIONS` / `mergeable: yes` / **无 BLOCKER**（2 条 SHOULD_FIX + 3 条 NIT **全部本批已修**，逐条处置见 `.rddf/reviews/adr-commit-gate-wording-review.md`）；登记 = `docs/CHANGELOG.md` v2.103。**不新开 Rev 号、不新开 openspec change**。**2026-12-07（口径订正，不改判定标准）**：D5⑦ 补短选项簇解析口径（按 git 真实解析：簇内从左到右、遇带值选项即止；必带值 vs 可选值只认紧贴两类对「下一个 argv」的处理相反）⇒ 此前被误拒的形态（`-ma` / `-m"<含 a/o/i 的消息>"`）按**判定标准**（实际提交内容集 ≠ 暂存区）不再属闭口；**判定标准与被拒形态清单不变**；登记 = `docs/CHANGELOG.md` v2.104 **2026-12-09（口径收窄，已审）**：D5⑥ / V6 的 fail-closed 收窄为「**有子命令候选却不可解析**」；**只带全局选项**（`git --version` / `git --exec-path`）**不是 commit**（修复实测误拒，见 `tests/commit-gate.test.ts`）；**裸 `git` 保持 fail-closed**（最小改动；shell function / PATH wrapper 属既有盲区）；同批按实测把 `.rddf/commit-gate.json` 的 `timeout_ms` 调至 900000（本仓 `bun test tests/` ≈ 569s）。  **2026-12-11（留痕落点，已审）**：D9⑱ 的留痕落点由工作树内 `.rddf/state/commit-gate-notices.jsonl` 迁到 **`<git-common-dir>/info/commit-gate-notices.jsonl`**（见 SU 2026-12-11）；理由 = 写在工作树会进入 `delegate` 的交付证据面（假越界 + 洗绿 `no_work_evidence`）。留痕内容 / 触发条件 / 三判据 / delegate 的 A/U 定义**均不变**；新增判据 **V26**（实现另案立项后回填 AC 映射）。审稿：oracle 3 轮 + critic 1 轮 ⇒ **0 BLOCKER**（12 条 SHOULD_FIX 逐条处置见 `.rddf/reviews/adr-commit-gate-ledger-location-review.md`）。**SU 2026-12-19（外部提交的可观测性）**：见 SU 2026-12-19 段（新增 V27–V30；不改 D2 / D3 / D5 / D10）；审稿记录见审稿报告行。**2026-12-21（归档）**：SU 2026-12-19 的实现载体 `external-commit-observability` 已归档（`openspec/changes/archive/2026-12-21-external-commit-observability/`）；V27–V30 按验收证据勾选，AC 映射 / 关联 change 回填（**无决策变更**）。 |

## 背景与问题

1. **非交互路径的提交能力为零**：`ask` 在**非交互场景 = 硬拒**（`docs/CHAGELOG.md:39-40` 实测：模型被工具层拦住、HEAD 未变）；交互场景是否拦**机制未查明**（`:49-52`）
   ⇒ 被派发后端 / `opencode run` 这类**无人值守**路径当前**无法提交**（是能力为零，不是「麻烦」）。次要收益：交互场景每 change 多次提交 ⇒ 弹窗成本随流程线性增长。
2. **现状拦截是前缀匹配 ⇒ 有盲区**：`ADR-role-aware-permissions` D5② 已登记 —— `git -c user.name=x commit` / `GIT_AUTHOR_NAME=x git commit` **不匹配** `git commit *`
   ⇒ 软约束可被写法绕过；`docs/CHANGELOG.md:44` 另记 `git -C dir commit`。
3. **要拦的是「未验证 / 越角色」的提交**：commit 是归档闸门（`archive.sh::check_worktree_commits`）与评审的输入；把提交与「提交前可判定地通过」绑起来比人确认更可靠、更可审计。

## 决策

### D1 审批点搬家：`git commit` ⇒ `allow`，闸门移到工具层

`opencode.jsonc` 的 **build agent** shell 权限：`git commit` / `git commit *` 由 `ask` 改为 **`allow`**（catch-all 已是 allow，规则仅作显式声明，便于守卫断言）。
闸门由新插件 `plugins/commit-gate.ts`（纯逻辑 `lib/commit-gate.ts`）在 `tool.execute.before` 拦 **shell** 调用：
**通过 ⇒ 放行（不打扰用户）；不通过 ⇒ 抛错（受控 Tool.Error，模型看到缺项并自行修正）**。

### D2 门禁判据（三条**全绿**才放行）

| # | 判据 | 口径 |
|---|---|---|
| ① **验证命令全绿** | 仓库在 `<workRoot>/.rddf/commit-gate.json` 声明 `verify_commands`（argv 数组的数组）；逐条执行（cwd = `workRoot`），任一非 0 或超时 ⇒ **拒**（**SU 2026-11-27 / D10**：失败**且命中** `known_failures` ⇒ 视为通过；未命中仍拒） | 声明文件（须 git-tracked） |
| ② **暂存区非空** | `git diff --cached --quiet`：退出码 **0 = 无差异 ⇒ 拒**；**1 = 有差异 ⇒ 继续**；**≥2 = 判定失败 ⇒ 拒**（非 git 目录 / 索引损坏 ⇒ fail-closed，不得静默放行） | git |
| ③ **暂存内容落在当前角色的写集内** | 逐个 staged 文件**调用 `lib/role-policy.ts::decideWrite`**（`action = "edit"`，含治理面分支 + `resolveArchPaths` 三态）；⚠ **禁止**在 commit-gate 内重写「角色→写根」公式（否则 = 第二份实现，违反 `ADR-role-aware-permissions` D3/V6 的单一真源判据） | `lib/role-policy.ts`（**单一真源**） |

**③ 的角色口径**：写入方的**工作角色**（主会话 = 身份链解析结果 `lib/role-identity.ts::resolveRole`；后端 = 其 `role_class`）—— 与 `ADR-role-aware-permissions` D6 的租约键口径**逐条一致**。
⇒ 具体可提交面**一律由 `decideWrite` 判定**（本文不复述任何角色清单 —— 复述必漂；`ROLE_WRITE_POLICY` 是真源）。
⚠ **身份链 fallback**（`lib/role-identity.ts`）：无角色文件的新会话 ⇒ 落 `general`（写集 `**`）；
但**角色文件损坏 / `current_role` 非法 ⇒ 保守落 `no-role`**（`denyAll` ⇒ 一律拒）⇒ 门禁在文件损坏时**不放行**。

**③ 的口径差异（有意为之）**：门禁判的是「**提交**」的写集，`ROLE_WRITE_POLICY` 的 `governance` 分支对 architect 类**允许治理面**；
而后端的 **edit 上限**（`classAllowRoots`）不含治理面 ⇒ **后端的提交面宽于其 edit 面**（有意：门禁管提交、scope 管写）⇒ 登记为免宣称第 ⑨ 项。

**⚠ 明确不做**：「change 已完成且已验收」**不作为 commit 的前置**。
理由（**时序互锁**）：commit 是**实施过程的一部分**（`prompts/build.md:423`「先向用户确认 → commit → 再继续」；一个 change 通常多次提交）
⇒ 正在实施的 change 永远不满足「已完成且已验收」⇒ 门禁会**恒拒**，本仓一次也提交不了。
「未验收不得归档」的职责**交还原位**：`archive.sh::check_worktree_commits` + `openspec archive` 的 verify 前置 + verifier 产物契约（`.rddf/state/verifier/.ac-verdict-<change>.json`，**产品侧写入者**，本仓不可改 ⇒ 不能作为本仓门禁的前置）。

### D3 适用范围与「无声明 ⇒ 不设门禁」

- 门禁对**所有能执行 `git commit` 的会话**生效（主会话 + 被派发后端：后端 shell 权限由 `classPermissions` 派生，而 `CONSTANT_DENY`（`lib/delegate-core.ts:48`）**不含** `git commit` ⇒ 后端也能 commit）。
  ⚠ 与 `role-gate` 不同：后者按 `ADR-role-aware-permissions` D3 跳过后端。
- **仓库根**：**两个根不混用**（见 **D9⑪** 的缓解）—— **判定对象**的根 = `canonicalRoot(workdir)`（`workdir` 缺失时回退会话目录 = `session.location.directory`）⇒ `workRoot`（git toplevel，声明文件与写集判定都用它）；**角色身份**的根 = `canonicalRoot(会话目录)` ⇒ `stateRoot`（主仓根）。**不用 `process.cwd()`**（同 `plugins/role-gate.ts:108-114` 的既有教训：进程 cwd 会取到**另一个仓**的根 ⇒ 整条 fail-open）。
  ⚠ **roots 不混用**：`workRoot` ≠ `stateRoot` 的**真实情形只有两种** —— worktree（同一仓的不同工作树）或 `workdir` 指向**另一个仓**；⚠ `workdir` 只是**同一仓的子目录**时两根**相等**（`canonicalRoot` 取的是 git toplevel，`lib/delegate-core.ts:487-489`）⇒ 不得据此写「子目录 ⇒ 两根不等」的断言。分配：声明与写集判定取 `workRoot`，角色身份取 `stateRoot`。
- `<workRoot>/.rddf/commit-gate.json` **不存在 ⇒ D2 的三判据不设门禁 ⇒ 放行**（只对显式声明的仓库生效）。
  ⚠ **但 D5 的「形态闭口」对**所有**仓库生效**（含未声明的仓）：它封的是**宿主整串前缀匹配**的漏洞
  （`git commit -m x; git push --force …` 整串命中 `git commit *: allow` ⇒ force-push 的 `deny` 失效）——
  这与「有没有声明」无关 ⇒ 若形态闭口也随声明生效，未声明的仓仍可被搭便车打穿。
  ⇒ **职责切分**：D5 = 「这条命令**是不是**一次可判定的提交」（全仓生效）；D2 = 「这次提交**能不能**过」（仅声明仓生效）。
  ⚠ 声明文件**必须 git-tracked**（否则 worktree 内无声明 ⇒ 静默无门禁）⇒ 守卫钉住。

### D4 `push` 维持人工，且 force push 收紧

`git push *` / `git push` **保持 `ask`**（不变）。
**新增 deny**：`git push --force*` / `git push -f*` / `git push * --force*` / `git push * -f*`。
⚠ **理由更正**（`docs/CHANGELOG.md:44-45`「前缀通配够不着中缀」+ `docs/MULTI-AGENT-DESIGN.md:844`「shell 是整串前缀匹配」）：
`git push origin main --force`（flag 在末位）**会**命中已有的 `git push *` ⇒ 落点是 **ask**、不是 catch-all allow；
⇒ `deny` 形态（条数见下文 D4 的唯一计数定义处）的真实价值是 **「ask ⇒ deny」的收紧**（交互会话里 `ask` 可被宿主「Allow always」放行，**`deny` 不会**）。
⇒ **本文不豁免任何 publish 动作的人工确认**（saved approval 能否越过 `deny` 见 D9⑧）。

**工具层兜底**（D9⑧ 的缓解）：同一个插件在 `tool.execute.before` 里对 force push **直接抛错**
（`lib/push-gate.ts`：`git push` 之后出现任一强推标志 ⇒ 拒）⇒ 不管权限层怎么合并「Allow always」与 `deny`，
工具层都拒。

**强推形状（Rev 2 / 2.1：四形态 ⇒ 8 条 `deny` / 6 种形状 —— 计数以本段为唯一定义处，他处只引用）**
- **config `deny`（8 条）**：`git push --force*` / `git push -f*` / `git push * --force*` / `git push * -f*`
  ＋ **`git push +*` / `git push * +*` / `git push --mirror*` / `git push * --mirror*`**。
  **6 种形状** = ① `--force*` ② `-f*` ③ `+refspec` ④ `--mirror*` ⑤ 短选项簇 `-uf`（config 的 glob 表达不了 ⇒ 只有工具层）
  ⑥ 带引号形态（`git push "--force"`，config 一般匹配不到 ⇒ 工具层兜住）。
  理由：`+refspec` = 强制更新该 ref；`--mirror` = 推送全部 ref 并删掉远端多出的 ref ⇒ 同属「重写远端历史」。
- **工具层谓词**（`lib/commit-gate.ts`；`lib/push-gate.ts` 与 D5⑪ 的字符串侧调用**同一个 helper** ⇒ 单一真源）：
  - **长选项按前缀匹配**：`--force*` / `--mirror*`。⚠ git 允许**长选项缩写**（实测 `git push --mirro` 被接受为 `--mirror`）
    ⇒ 精确名集合会漏；前缀匹配覆盖它。`--no-*` 形态天然不匹配 ⇒ `--no-force-with-lease` **不**误拒；
    ⚠ **代价的另一面**：`--force-with-lease` / `--force-if-includes`（相对更安全的强推变体）同样被拒 ⇒ 本口径
    是「凡重写远端历史即拒」，不区分 lease 与否（收紧，有意为之）；
  - **短选项簇**含 `f`（`-f` / `-uf`）；
  - **前导 `+` 的 refspec**；
  - ⚠ **quoted token 不跳过**：`git push "+main"` / `git push "--force"` 经 shell 去引号后就是真强推
    （与 D5③「引号包住也算命令词」同一立场）⇒ 调用侧**删掉** `if (t.quoted) continue`；
  - ⚠ **必须跳过 `push` 的带值选项的值**（`-o` / `--push-option` / `--receive-pack` / `--exec` / `--repo`；
    **分离值与等号形态都要覆盖**，同 D5④ 的口径）——等号形态（`--push-option=+ci`）不以 `+` 开头 ⇒ 天然安全，
    但「安全」来自 token 形状而非跳过逻辑 ⇒ 仍按同一规则处理，避免实施者误以为可以省掉跳过；
    否则 `git push -o +ci origin main`（合法、非强推）会被误拒（V16 反向判据）。
  - ⚠ 「跳带值」与「不跳 quoted」两条规则必须写在**同一个 helper** 里 ⇒ `detectForcePush` 与
    `mentionsCommitOrForcePush` 两个调用点自动一致（否则 `bash -c "git push -o +ci …"` 会被解释器闭口误拒）。
- ✅ **实测（2026-11-18，层 2）**：宿主 shell 权限的 glob **能**用 `*` **跨空格**匹配中缀
  ⇒ `git push * +*` 在 **config 层生效**（`git push origin +main` ⇒ 宿主 `permission.rejected`；
  对照：`git push origin main` 只匹配 `ask` ⇒ **过了权限层**、真执行了 git ⇒ 拒的确实是新增的 `deny`）。
  ⚠ **但带引号形态匹配不到**（`git push "+main"` 的串里没有「 +」⇒ 落 `git push *` = `ask`）⇒ **那类只能靠工具层**
  （层 2 实测：`push-gate: 检测到 **force push**（`git push … +main`）⇒ 拒绝）
  ⇒ **工具层仍是权威兜底**，config 层是第一道。
- ⚠ **删除类不入本口径**（`--delete` / `-d` / `:refspec` / `--prune`）：它们删远端 ref，是「不可逆」但**不是重写历史**
  ⇒ 仍落 `git push *` = `ask`（人工确认在）⇒ 登记 D9⑭。
- ⚠ **config 层无法表达「跳带值选项」**（**层 2 实测的假阳性**）：`git push -o +ci origin main`（合法、非强推）
  在**权限层**就命中 `git push * +*`（串里有「 +ci」）⇒ 被 deny ⇒ 工具层的「跳带值」**轮不到执行**
  ⇒ 方向 fail-closed（误拒 > 漏判），但与 V16 的反向判据**不一致**（V16 是**工具层**口径）。
  ⇒ 工具层保持「跳带值」（真源口径），config 层的这条假阳性**登记为已知限制**。

### D5 命令识别（窄口径，避免误伤）+ 提交形态闭口

门禁识别 git 的 **`commit` 子命令本身**（不依赖配置的 glob 前缀）：

0. **heredoc 预处理**：识别前把 heredoc 的**标记 + 正文 + 结束标记**整段剥离（**正文是数据**，不是命令；否则正文会被当成位置 pathspec、正文里的 `git commit` 字面量会被当成命令）。
   ⚠ **只删标记本身**（`<<` / `<<-` / 结束标记词）⇒ **标记行尾部仍是命令**（`git commit -F - <<'MSG' && git push --force …` 的尾部必须保留，否则搭便车打穿 D4 的 `deny`）。
   ⚠ **单遍扫描 + 引号状态跨行**（Rev 2）：`<<` 只在**引号外**才算 heredoc 标记；引号 / 转义规则与第 1 步分词器
   **同一套**：双引号内 `\"` `\\` 转义、单引号内 `\` **全字面**、引号外 `\` 转义下一个字符、`$'…'` / `$"…"` 按对应引用处理。理由：`bash -c "a` / `<<'EOF'` / `" ; git commit -m x` 里
   那个 `<<'EOF'` 在**跨行引号内**（是数据），逐行状态机会把它当真标记 ⇒ 剥到串尾 ⇒ 吞掉真正的第二段命令
   （**实测 fail-open**：真实 shell 执行了第二段，门禁判 `isCommit: false`；见 V13）。
   `<<<`（herestring）**不算** heredoc；`<<-` 允许终止行带前导 tab；正文**不做**引号跟踪（正文是数据）。
   残余：同一行多个 heredoc（`cat <<A <<B`）只处理第一个 ⇒ D9⑫。
1. 按**引号感知**分词；
2. 跳过 `VAR=val` 前缀（如 `GIT_AUTHOR_NAME=x`）；
3. 定位 `git` token（允许带路径，**basename 必须是 `git`**；⚠ **引用 / 转义还原后也算命令词** ——
   `"git" commit` / `g\it commit` / `$'git' commit` / `$"git" commit` 都会执行 git，
   而它们既不触发门禁、也不匹配 `git commit *: allow`（build 的 shell 默认档是 `"*": "allow"`）⇒ 未验证提交直接落地）：

   - **tokenizer 按 bash 语义还原词值**：引号外 `\` 转义下一个字符（**不产生分隔** ⇒ `git\ commit` 仍是**一个**词 `git commit`，不是 git）；
     `$` 紧跟 `'` / `"` 时按该引用处理（`$` **不进**词值 ⇒ `$'git'` ⇒ 词值 `git`）；
   - 判定「是不是 `git`」与「子命令是不是 `commit`」一律用**还原后**的词值（`git c\ommit` ⇒ 子命令 `commit`）；
   - ⚠ 还原**只影响词值**，不改变 `quoted` / `leadingQuote` 这类**源码形态**标记（它们描述的是写法，不是还原后的词）；
   - ⚠ 还原只覆盖**字面转义**（`\`）与**引用外壳**（`"` / `'` / `$'` / `$"`）；**转义序列表**（ANSI-C `\xNN` / `\n`）
     与**参数展开**不在其内（`$'\x67it'` ⇒ bash 解码成 `git`，逐层还原拿不到）⇒ D9⑮；
4. 取子命令 = **跳过所有 `-` 前缀 token**；对**已知带值选项额外跳过其值**（清单：`--git-dir[=]<dir>` / `--work-tree[=]<dir>` / `--namespace[=]<ns>` / `--exec-path[=]<p>` / `--config-env <n=env>` / `-c <k=v>` / `-C <dir>`）—— ⚠ **分离值形态与等号形态都要覆盖**（只列等号形态 ⇒ 解析出的「子命令」= `<dir>` ⇒ 门禁整条不触发）；其后的第一个 token 即子命令；
5. 判 `subcommand === "commit"`（**精确相等** ⇒ `commit-tree` / `commit-graph` / `git config commit.gpgsign` / `git log --grep commit` **不算**）；
6. 命中 ⇒ 进入 D2 判定；**有子命令候选却解析不出 / 解析歧义 ⇒ 拒绝**（fail-closed 兜底，**不得**默认「不是 commit」而放行）；**有参数但只含全局选项**（如 `git --version` / `git --exec-path`）⇒ **不是 commit**（2026-12-09 收窄：原「解析不出 ⇒ 拒」把这些只读诊断命令一并误拒）；**裸 `git`（无参数）保持 fail-closed**（最小改动）。⚠ 本步只覆盖 git **argv** 语义；shell function / PATH wrapper 换掉 `git` 的执行体属 D9 既有盲区，不在本判定面内；
   ⚠ **复合命令**（`&&` / `||` / `;` / `|` / `&` / 换行）⇒ 按第 8 步处理；**命令替换** ⇒ 第 9 步；**换仓 / 包装** ⇒ 第 10 步；**解释器 / 远程执行包装** ⇒ 第 11 步；
7. **提交形态闭口**：若 argv 含下列任一 ⇒ **拒**
   （这些形态的**实际提交内容集 ≠ 暂存区** ⇒ 门禁不可判定 ⇒ fail-closed；错误文案须说明原因）：
   `-a` / `--all`（并入全部已跟踪文件的改动）/ `--only` / `-o` / `--include` / `-i` / `--pathspec-from-file`
   / **位置 pathspec**（`git commit <path>` / `git commit -- <path>`：git 手册明文其「忽略 index，改记所列文件的**当前内容**」）。
   ⚠ **短选项簇按 git 的真实解析走**（层 2 实测 2026-12-07）：簇内**从左到右**扫，**遇到带值选项即止** ——
   它**后面的字符是该选项的值**（数据），**不是**别的标志 ⇒ 值里的 `a` / `o` / `i` **不得**当闭口标志
   （`-ma` ⇒ message=`a`，**不是** `--all`；`-am x` ⇒ `--all` + message=`x` ⇒ **仍拒**，因 `a` 在 `m` **之前**）。
   带值短选项分**两类**（**两类对「下一个 argv」的处理相反**）：
   - **必带值**（`m` / `F` / `c` / `C` / `t`）：值可紧贴 `-mfoo` 或分离 `-m foo`；分离形态**无条件吃下一个 argv**
     —— **即使它以 `-` 开头**（层 2 实测：`git commit -m --all` ⇒ message=`--all`、`--all` **不生效**；`-m -a` 同）。
   - **可选值且只认紧贴**（`u` / `S`）：**不吃**下一个 argv —— git 同款（`git commit -u no` 里 `no` 是 pathspec）。
   ⚠ **值缺失**（`git commit -m` 结尾）⇒ git 自己报错（`switch 'm' requires a value`）⇒ 无提交 ⇒ 本条不放宽。
   ⚠ **本条不含长选项缩写**（git 允许 `--al` ⇒ `--all` / `--in` ⇒ `--include`）⇒ 既有残余，另立项。
   ⚠ **本条不含 `--patch` / `-p` / `--interactive`**（交互式 hunk 暂存 ⇒ 内容集可超出暂存区）⇒ 既有 fail-open，另立项。
8. **commit 必须单独成段**：命令串按 `;` / `&&` / `||` / `|` / `&` / **换行** 分段（引号外的元字符紧贴时也独立成 token；**重定向不是段分隔符** —— `> f` / `>> f` / `2>&1` / `< f` / fd 前缀 `2>` 一律剥离）。
   只要**任一段**是 commit 而**去空段后段数 > 1** ⇒ **拒**（错误文案要求分两次调用）。
   ⚠ **末位分隔符**：末位 `;` / 换行 ⇒ 只是**空命令**（语义与裸提交等价）⇒ **放行**；末位 `&` ⇒ **后台执行**
   （退出码不再反映提交结果 ⇒ 可诊断性受损）⇒ **拒**（文案与复合形态同一句）。
   ⚠ **两类拒因**（文案要能区分，否则 agent 被引向错误的修正方向；**判定不变** —— 仍是「任一段是 commit 且去空段后段数 > 1 ⇒ 拒」）：① **权限档位面** —— 一段命令串里混进其他命令时，那些段是否各按自己的档位被判定**取决于宿主的匹配模型**（现行口径见下方 ⚠ 与 `docs/CHANGELOG.md` v2.99 ③；门禁**不依赖**该结论成立 —— 无论宿主按串还是按段匹配，多段串一律拒）；② **判定对象错位面** —— 命令内部换目录（`cd … && git commit`）⇒ 实际落点与被判定的仓（**shell 的 `workdir`**，口径见 D9⑪）不一致 ⇒ fail-closed。⚠ 本枚举**不穷尽**：其余形态（commit 不在首段 / 一串多条 commit / 末位 `&`）仍按「单独成段」的形态闭口拒；机制侧分类前缀见 `lib/commit-gate.ts`（`compound:trailing` / `compound:cd-prefix` / `compound:leading-other` / `compound:multi-commit` / `background`）。
   ⚠ **为什么不用「无害命令白名单」**：shell 权限是**整串前缀匹配** ⇒ 整串以 `git commit ` 开头即命中 `git commit *: allow` ⇒ **其余任意段**都能搭便车，而配置里真实的 `ask` / `deny` 集合（`.env` 读取、`git branch -D`、`git config` 写入、`rm -r`、`git reset --hard` …）会随配置演进 ⇒ 白名单**必然**与之漂移（实测：`cat` / `head` / `tail` / `branch` 都带着 `ask` 档位，却被当成「无害」）。⇒ fail-closed。
   **代价（显式登记）**：① `git commit -m x; echo "exit=$?"` 这类**尾随报告段**被拒（层 2 实测过模型确实这么写）—— 可见的假阳性（模型重试不带 `;` 即可）；
   ② **提交消息里出现 `$(`** 也被拒（D5⑨ 的口径）—— 出路是 `-F <file>`；
   ③ **只判**这一条命令串**里出现**的 `git` 命令词：引号包住的**命令词**（`"git" commit`）**在**识别范围内（D5③），
   把 `git` 藏进字符串交给解释器的 `bash -c` / `eval` / `xargs` / `ssh` / `docker exec` 形态**已由 D5⑪ 封闭**；
   残余 = **脚本文件内容** / 别名 / 函数（见 D9③⑩）；
   heredoc 正文里的 `git commit` 是**数据** ⇒ 不算命令（D5 第 0 步）。
9. **命令替换 ⇒ 拒**：`$(…)` / 反引号 / 进程替换 `<(...)` `>(...)`，**单引号外**（双引号内仍会执行）一律拒；`\$(` 这类转义不算。理由：内容不在静态可见范围，而 `git commit *: allow` 会把它们一起放行（`git commit -m "$(git push --force …)"` 即打穿 D4 的 force-push `deny`）。提交消息请用 `-F <file>`。
10. **判定对象必须可定位 ⇒ 否则拒**：判定对象 = **shell 的 `workdir`**（缺失时回退**会话目录**；口径见 **D9⑪**），所以
    - 换仓选项：`git -C <dir>` / `--git-dir[=]<dir>` / `--work-tree[=]<dir>`；
    - 换仓环境变量：`GIT_DIR=` / `GIT_WORK_TREE=` / `GIT_INDEX_FILE=` / `GIT_COMMON_DIR=`；
    - `git` 之前的**包装命令**（`sudo` / `env` / `nohup` / `time` / `timeout` / `exec` / `builtin` / `setsid` / `chroot` / `nice` / `ionice` / `stdbuf` / `command`）；
    ⇒ **拒**（文案：去掉换仓选项 / 换仓环境变量，改用 shell 工具的 **`workdir`** 参数指向目标仓 + 单段 `git commit …` —— 与 `lib/commit-gate.ts` 的 `relocated` 文案一致；**包装命令**的出路另是「直接调用 `git commit`」，不含 `workdir`）。不这么做的后果：`git -C /other commit` / `GIT_DIR=… git commit` / `sudo git commit` 会用在 **A 仓**算出的暂存区 / 写集 / 验证结果放行 **B 仓**的提交（`cd /other && git commit` 同理，但那一形态由 **D5⑧** 拒，不在本条）。
11. **解释器闭口 ⇒ 拒**：段首是**解释器 / 远程执行包装**（`bash` / `sh` / `zsh` / `dash` / `ksh` / `fish` / `eval` / `xargs` / `ssh` / `docker` / `podman` / `kubectl` / `nsenter` / `expect`，
  以及能指定**远端 shell / 传输程序**的 `scp`（`-S`）/ `rsync`（`-e`/`--rsh`）—— 该参数值同样是「交给另一个程序执行的字符串」；
  **引号包住的解释器名**（`"bash" -c …`）同样命中；可带前置 `sudo` / `env`）
    且**本段**（含引号内；去引号后**分词**判 —— `-uf` 这类短选项簇同样识别）提到 `git commit` 或 force push ⇒ **拒**。理由：被解释的字符串对门禁**不可见**
    （`bash -c 'git commit -m x'` / `ssh host 'git commit'` / `docker exec ctr git commit`）。
    ⚠ 不误伤：`git commit -m docker`（包装词不在**段首**）/ `git commit -m "fix git commit hook"`（消息里的字面量）/
    `bash script.sh`（段内没提 `git commit`）/ **跨段**字面量（`bash lint.sh && echo "git commit done"`）⇒ 放行。
    残余：**脚本文件内**的提交、别名 / 函数 ⇒ 见 D9⑩。

⚠ **间接提交的残余面**：`bash -c` / `eval` / `xargs` / `ssh` / `docker exec` 已由**第 11 步**封闭；
仍不在门禁内的是**脚本文件内容**（`bash x.sh` 里的 `git commit`）、别名 / 函数 ⇒ 见 D9③⑥⑩。

### D6 失败语义：fail-closed + 可诊断

- shell 工具的 `command` 字段**取不到** ⇒ **拒绝**（不得放行；同型事故见 `lib/role-policy.ts` 的「取不到就 `return` ⇒ 静默 fail-open」）。
- 门禁不通过 ⇒ **抛错**（不是静默放行，也不是静默拒绝）：错误文本必须含**失败命令 + 输出尾部** / **越界文件 + 角色** / **该 stage 什么** 三者之一。

### D7 治理面同批落地（配置 ⇄ 规则真源不两处分离）

| 面 | 落点 |
|---|---|
| 权限档位 | `opencode.jsonc`（build agent shell 段：`git commit*` ⇒ allow；force-push **8 条** ⇒ deny（计数定义见 D4），置于 `git push *` 之后 ⇒ last-match-wins） |
| agent 行为规则 | `prompts/build.md` §输出（commit 改写为「由验证门决定」；**push 仍须用户确认** + **保留**「停机并交付裁决请求」兜底句） |
| 用户侧纪律（唯一真源） | `docs/MULTI-AGENT-DESIGN.md` §3.4（收窄为「**只针对 push**」+ 历史残留处置条）+ §4.4.1 |
| 漂移守卫 | `tests/config-guards.test.ts`（档位断言**替换**「commit=ask」那条；§3.4 措辞不得进 `prompts/**`） |
| 变更史 | `docs/CHANGELOG.md`「权限加固记录」 |

### D8 落点**逐点清单**（20 点；核对依据 = **内容锚点（标题 + 原文片段）**，行号为 2026-11-18 快照，实施期会漂）

| # | 落点（内容锚点） | 现状 | 改成 |
|---|---|---|---|
| 1 | MAD「本版（v2.3.1）变更」版本摘要 | 提「§4.4.1 补 `git commit` ask（v2.44）」 | 补记本文 |
| 2 | MAD **§2.6** / pause-commit 契约（「全局『不主动 commit，等用户确认』**优先**」） | 指向旧全局规则 | 改指本文 D1（commit 由门禁决定；publish 仍优先） |
| 3 | MAD §2.8.7 **D5②** 条 | 「shell 层 pattern 盲区……不在范围」 | 「**已由本文 D5 部分闭合**（限顶层命令串）；残余见 D9」 |
| 4 | MAD §3.4 **理由句** | 「`git commit` 之所以是 `ask`」 | 改写（纪律对象只剩 push） |
| 5 | MAD §3.4 **纪律句**（「不要对 `git commit` / `git push` 的权限弹窗点 **Allow always**」） | 含 commit | 收窄为 **push** + 新增「历史残留处置」条（曾对 commit 点过 Always 的持久化批准需清除） |
| 6 | MAD §3.4 其余残留句（`:711-714`、`:723` 一带） | 提及 commit 弹窗 | 同批改 |
| 7 | MAD §4.4.1 「另有一条**不属「不可逆」类**的 `ask`：`git commit` / `git commit *`（v2.44）」整段 | commit = ask | 退役 ⇒ 换成本文门禁说明 + force-push deny 一行 |
| 8 | MAD §4.4.3 尾（「shell 是整串前缀匹配」的已知残留） | 泛指 | 补「本文的 force-push deny 因此**必须列全 D4 定义的全部形态**（Rev 2 起 8 条，计数见 D4）」 |
| 9 | `prompts/build.md` 角色表 builder 行（「commit（先确认）」） | 先确认 | 「commit（工具层验证门）」 |
| 10 | `prompts/build.md` 增强层「**commit 仍受全局规则约束**……先向用户确认 → commit → 再继续」 | 等用户确认 | 「commit 由验证门决定（红 ⇒ 工具层拒绝）；**push 仍须确认**」 |
| 11 | `prompts/build.md` **§角色列表**四行（architect / planner / builder / no-role；⚠ 不是「§角色矩阵」） | 旧措辞 | 与 9 同口径（architect/planner/verifier 的提交**受限** ⇒ 写进「禁止」列） |
| 12 | `prompts/build.md` 点名条款括注（「不要主动 `git commit` / `git push` —— **等用户确认**」） | 旧措辞 | 同步改写（守卫只查节名 ⇒ 矛盾查不出，只能显式改） |
| 13 | `prompts/build.md` 机读清单 `sec: ## 输出 \| kind: halt` | 登记 | **保留**（push 仍走停机兜底） |
| 14 | `prompts/build.md` §输出 三行 | 「不要主动 commit / push —— 等用户确认」 | 改写（commit 由门禁决定 / push 仍确认 / **保留停机兜底句**） |
| 15 | `opencode.jsonc` build shell 段（`git commit *` / `git commit`） | ask | ⇒ allow；新增 force-push **8 条** = deny（D4 定义） |
| 16 | `tests/config-guards.test.ts`（「`git commit` 必须是 ask 档」那条） | 断言 ask | **替换**为「= allow」+「force-push **8 条** = deny」+「push 仍 ask」（旧断言与新决策**互斥** ⇒ 不是「同步」而是替换） |
| 17 | `tests/role-exemptions.test.ts` 文件头 **D5②** 条 | 「不在范围」 | 「已由本文 D5 部分闭合；残余见 D9」 |
| 18 | `docs/adr/ADR-role-aware-permissions.md` **父篇**：`:15` 修订行 + `:43` 表格行 | 「已由权限层 ask 覆盖（v2.44）」 | 修订行加指针；`:43` 改指本文（**父篇本体必须落改** —— 子篇宣告 ≠ 父篇已改，实施方会读父篇） |
| 19 | `lib/delegate-core.ts` **后端 brief 规则第 3 条**（「不要 git commit / git push —— 提交由用户确认后另行发起」） | 后端模型被禁止 commit ⇒ 与 D3「后端也能 commit」**直接冲突** | 改写为「commit 由工具层验证门决定；**push 仍由用户发起**」 |
| 20 | `docs/dual-session-delegation.md`（提交 / 推送 一栏） | 「❌（等用户确认后另行发起）」 | 同上改写（与点 19 同族残留） |

⚠ 另需（同批）：`docs/CHANGELOG.md`「权限加固记录」留史；`tests/config-guards.test.ts` 中叙述性注释（「已修（v2.44）」）会陈旧 ⇒ 同批改；
能力面投影：`capabilityBlock()`（`lib/delegate-core.ts:619-627`）按 ask/deny **计数**派生 ⇒ Rev 1 新增 4 条 deny 使分类由 `allow-ask` 变 `allow-ask-and-deny`；Rev 2 再增 4 条（合计 8 条）**不改分类**（派生规则是定性判定：ask>0 且 deny>0）
⇒ **`prompts/build.md` 的 `<!-- capability:build -->` 块**必须同步（逐字比对守卫；plan/front 的 shell 分类不变 ⇒ 不受影响）。

### D9 宣称边界 / 免宣称（**防事故，不防绕过** —— 十九项）

> 按 `ADR-role-aware-permissions` D5 的形态：每项写清「防什么 / 不防什么 / 缓解」，并在 **AC + 测试注释 + 主题文档三处**登记。
> **标识口径**：`D9` + 本表 `#` 列的原文（`D9①` … `D9⑲`，由该列**派生**，**不在表里另加列**）。
> **三处载体**（**真源 = 本文 D9 表**；「三处登记」指的是下面三面，**不含本表** —— 本表是判据来源，不是登记面）：
> ① **AC 面** = 对应 change 的 `proposal.md` 的**行首标题** `## D9 免宣称项登记（AC 面）` 小节（活跃 change 或 `archive/<date>-<n>`，**各小节并集**；⚠ **判别口径**：同一项只在**一处**小节登记 —— 跨小节重复 ⇒ 按面唯一性判红（归档 proposal 不可回改 ⇒ 新项只能登在**新** change 的同名小节；两个**活跃** change 同时登记同一新项 ⇒ 亦红，需其一归档后合流））；
> ② **测试注释面** = `tests/commit-gate-d9-registration.test.ts` 的 **JSDoc 头**（首个 `import` 之前）；
> ③ **主题文档面** = `docs/MULTI-AGENT-DESIGN.md` **§2.8.8** 索引段。
> ①②③ 一行一项，只写「标识 + 本表标题原文 + 指回本文」，**不复述**本表的决策列（避免第二真源）。

| # | 免宣称 | 防什么 / 不防什么 / 缓解 |
|---|---|---|
| ① | **声明文件可被改写 / 被弱化** | 防「未验证就提交」；**不防**把 `verify_commands` 改成 `[["true"]]` 之类空壳（且能在**同一次提交**里改，因为 builder 写集含 `**`）；缓解：守卫**逐条相等**断言本仓声明的期望命令清单（不是「非空」） |
| ② | **插件缺席 ⇒ 门禁不存在** | 防未验证提交；**不防**插件未加载 / `--standalone` / 未 `service restart`；**检测面**（2026-11-20 补）：`lib/commit-gate-doctor.ts` + `scripts/commit-gate-doctor.ts` 问宿主「`commit-gate` 插件是否 `active`」⇒ 未加载 ⇒ **判红**（退出码 1）而非静默（挂在 `bun test tests/` ⇒ 每次运行测试都会**尝试**体检）；⚠ **检测 ≠ 拦截**（doctor 不拦提交，只让失败可见）＋ **宿主不可达 ⇒ 判定不可得**（skip / 退出码 2 ⇒ 不算失败，**不可判定 ≠ 健康**）；⚠ **史实**（同一形态真实发生过）：2026-11-20 本仓宿主进程的模块缓存固化了旧版 `lib/push-gate.ts` ⇒ 插件加载失败 ⇒ 门禁静默消失**两天**，而 206 个单测全绿（纯逻辑测试覆盖不到**接线层** ⇒ 接线层覆盖见 `tests/commit-gate-plugin.test.ts`）；缓解：机械体检（doctor）+ 层 2 真宿主验 + 文档登记（同 `role-gate` D5⑥） |
| ③ | **间接提交不在门禁内** | 防顶层 `git commit` 与 `$(...)`；**不防** `bash x.sh`（**脚本文件内**的提交）/ `make commit` / 自研包装脚本；缓解：D5⑪ 已封「解释器 + 串内提到 commit」的形态（`bash -c` / `eval` / `ssh` / `xargs` / `docker exec`）⇒ 残余只剩「脚本文件内容」 |
| ④ | **其它仓库不受门禁** | 防本仓未验证提交；**不防**后端在 `project_dir` 指向的任意目录提交（无声明 ⇒ 放行）；缓解：声明文件随仓走 |
| ⑤ | **非交互路径能力扩张** | ask ⇒ 硬拒 ⇒ 变成「门禁放行即可」；**不防**无人复核（无人可点 Always，也无人复核）；缓解：②（角色写集）+ ①（验证绿）两道门仍在 |
| ⑥ | **命令解析固有盲区** | 防顶层 `git commit` 的常见变体（含**引号包住的命令词** `"git" commit`）；**不防**别名 / 函数 / **脚本文件内容**（`bash x.sh` 里的 `git commit` ⇒ 未验证提交直接落地）；缓解：解析口径按「精确相等 + 带值选项跳过 + `-` 前缀 token 全跳过」收窄，误伤面小；`bash -c` / `eval` / `ssh` / `xargs` / `docker exec` 已由 D5⑪ 封 |
| ⑦ | **语义类缺陷验证命令覆盖不到** | 防「验证红」；**不防**措辞 / 治理面漂移 / 设计错误（测试不红）；缓解：**不豁免 push** 的人工确认 + 评审与验收 |
| ⑧ | **saved approval 可能越过 D4 的 `deny`** | 宿主的持久化授权与 config `deny` 的优先级**无源码锚点**（合并算法未查明）⇒ 曾点过 Always 的用户可能连 force-push 也不再被问；缓解：**工具层兜底**（`lib/push-gate.ts`，见 D4）⇒ 权限层放行与否都不影响结果 |
| ⑨ | **后端的提交面宽于其 edit 面** | 门禁按 `decideWrite`（architect 类含治理面）；后端 edit 上限（`classAllowRoots`）不含治理面 ⇒ 治理面可被后端**提交**（但写不了）；缓解：scope 派生仍限制其写盘面 |
| ⑩ | **字符串级判定的残余面** | 防顶层 `git commit` 的复合 / 替换 / 换仓 / 包装形态（D5⑧⑨⑩）+ 解释器形态（D5⑪）；**不防**别名 / 函数 / **脚本文件内容**（`bash x.sh` 里的 `git commit`）⇒ 未验证提交可能落地；缓解：无（与 ③ 同源，登记为已知面） |
| ⑪ | **判定对象以 shell 的 `workdir` 为准**（`workdir` 缺失时回退会话目录） | 防「在别的仓提交却按会话目录判暂存区」；**不防**命令**内部**再换目录（`cd … && git commit` 已被 D5⑧ 拒）；⚠ **行为反转**：`workdir` 指向**无声明**的仓 ⇒ D2 三判据不设门禁 ⇒ **放行**（旧口径按会话目录判 ⇒ fail-closed 拒）；这是 D9④ 口径的推导结果，**有意为之**；缓解：`workRoot` 取 `workdir`、角色身份（`stateRoot`）仍取会话 ⇒ 两个根不混用 |
| ⑫ | **同一行多个 heredoc 只处理第一个** | Rev 2 已把「逐行状态机 / 跨行引号」**闭合**（D5 第 0 步，V13–V15）；残余 = `cat <<A <<B` 的第二个正文会被当命令文本 ⇒ 方向是**误拒**（不是放行）；缓解：形态罕见，登记；⚠ 另：**赋值名字带引号**（`"GIT_AUTHOR_NAME"="x" git commit`）按 shell 语义**不是赋值前缀**（实测 bash 报 `command not found` ⇒ 该命令根本不会执行 ⇒ 无绕过） |
| ⑬ | **命令行之外的强推不可见** | Rev 2 已把 `+refspec` / `--mirror`（含 git 长选项缩写）与带引号形态纳入口径（D4，V16）；残余 = 强推由 **git 配置**驱动时命令行里没有强推 token（`remote.<n>.push` 的 refspec 里带 `+`、`remote.<n>.mirror=true`；`push.default` 只选 refspec、本身不产生 `+`）⇒ 门禁看不到 refspec；缓解：无（要读仓库 git 配置才能判，且配置本身不受门禁约束；登记为已知面） |
| ⑭ | **删除类 push 未纳入强推口径**（`--delete` / `-d` / `:refspec` / `--prune`） | 它们**删除**远端 ref（不可逆，但不是「重写历史」）⇒ 落在 `git push *` = `ask` ⇒ 人工确认仍在；**不防** saved approval 越过 ask（与 D9⑧ 同一机制）⇒ 同一风险面、不同语义；缓解：无（用户裁决本批只收 `+refspec` / `--mirror`） |
| ⑮ | **命令词的运行时 / 转义表还原不可静态判定** | Rev 3 已封「引用 / 转义还原」（`"git"` / `g\it` / `$'git'` / `$"git"` / `git c\ommit`）；残余 = ① **参数展开**（`$CMD commit` / `${CMD} commit`）的运行时值不可见；② **转义序列表**（ANSI-C `$'\x67it'` ⇒ bash 解码成 `git`，逐层还原拿不到）⇒ 未验证提交可能落地；缓解：无（读 `process.env` 看似可行，但 shell 可用局部赋值 / `export` 覆盖 ⇒ 静态不可靠；登记为已知面）。⚠ **后果类不止「单条命令词不可识别」**：引号状态判错时后果是**行吞** —— 预处理把后续行当 heredoc 正文**整行删除**（有实证）、或分词器把后续行吞进**未闭合引用**（同类机理推定）⇒ **其后的真命令完全不可见**（比漏判当条更严重，因为被漏掉的是**后续**命令）。实测一例（Rev 2 实施期）：`$'…'` 分支多跳一格 ⇒ `cat <<EOF $'` 的标记行被判成引号平衡 ⇒ heredoc 吞掉含真命令的行 ⇒ fail-open（已修 + 回归用例 + 变红 `C-H2b`）⇒ **判据要按「漏掉其后命令」设计，不能只测单条命令词** |
| ⑯ | **引号包住的 `git` 子命令走 fail-closed 误拒** | `git "commit" -m x` / `git "push" origin main` / `git -c k=v "commit"` 在 shell 里**去引号后照常执行**，而 `parseGitSubcommandIndex` 默认拒绝 quoted 子命令（Rev 3 还原的是**词值**，**子命令槽位仍按 `quoted` 形态标记拒绝** —— `allowQuotedSub` 默认 `false`；与词值还原无关，别去改 tokenizer）⇒ 门禁判「无法解析 `git` 的子命令 ⇒ 拒绝」⇒ **误拒**（实测含 `git "status"` 一类非提交命令同样被拒）；方向 **fail-closed**（不会让未验证提交落地）⇒ 记作已知误拒面，不记作漏洞；缓解：无（放开子命令会同时放宽「引用包住 / 解释器闭口」的判定面 ⇒ 需单独裁决，另立）。⚠ push 侧不受此影响：`detectForcePush` 用 `allowQuotedSub = true` ⇒ `git "push" --force` 仍被 push-gate 拦。**登记沿革**（V10 机械载体落地**前**，保留作史实）：AC = 归档 proposal 的 Out of Scope（指向本行）；测试注释 = `tests/commit-gate.test.ts` 的「D9⑯ 钉证」用例（断言当前是 fail-closed 拒绝，不是需求）；主题文档 = 本行当时写作 §2.8.7。⚠ **现行三处载体以 D9 前言（上表前的 `:221` 段）为准**：AC 面 = 本 change 的 `## D9 十六项登记（AC 面）` 小节、测试注释 = `tests/commit-gate-d9-registration.test.ts` 的 JSDoc 头、主题文档 = `MULTI-AGENT-DESIGN.md` **§2.8.8** 索引段 —— 本行不再单列一套「三处」 |
| ⑰ | **baseline 命中放行** | 防「未登记的失败提交」；**不防**宽 `match` 误命中（`"3 fail"` ⊆ `"13 fail"` ⇒ 放过真回归）/ **巡检缺席** ⇒ 单调性失效 / 登记腐坏（条目不再命中却仍在清单）/ 输出措辞漂移 ⇒ 命中不到；**缓解** = `match` **特异性守卫**（去空白后 ≥ 8 字、末尾 token 非通用词）+ **巡检载体必须存在**（缺席 ⇒ `known_failures` 字段无效 ⇒ 退回 D2① 硬门）+ 巡检层的**标识集合**比对（数字边界 ⇒ 失败数膨胀必被发现）+ 「可清理」提示 + 运行时留痕（D10①–D10③） |
| ⑱ | **未声明仓的留痕是尽力而为** | 防「门禁静默缺席却无人知道」；**不防**留痕写不进（**非 git 目录**（`rev-parse --git-common-dir` 失败）/ 磁盘不可写 / 账本是目录 ⇒ 静默无痕）/ 留痕被人工删除 / 账本无轮转 / **同一 clone 的多个 worktree 共享一笔账本、且行内不带 worktree 标识**；**缓解** = 留痕在**五类**情形各写一行：**未声明** / **声明存在但不可用** / **已声明且合法但 baseline 命中** / **未观测提交（外部提交检测）** / **HEAD 离线子集红或不可判定**（后两类承 SU 2026-12-19；**已声明且合法时并非一概不写**），写入失败**静默**（绝不影响判定）；doctor `commit-gate` 三面与 `commit-gate-baseline-doctor` 提供**另一条**可见通道，**且 SU 2026-12-19 起 `commit-gate-doctor` 新模式读账本**（`--read-notices` / `--head-subset` / post-commit 尾部摘要）—— 但「该仓未声明」的可见通道仍需**人工按已知路径 cat** 账本。**落点 = `<git-common-dir>/info/commit-gate-notices.jsonl`**（SU 2026-12-11）：**不写工作树** —— 写入工作树会进入 `delegate` 的交付证据面 ⇒ 假越界 + 洗绿 `no_work_evidence` |
| ⑲ | **外部提交（非 opencode 触发）不在门禁内** | 防「非 opencode 触发的提交零拦截也零留痕」；**不防**外部提交被拦截（advisory，不是阻断）/ 假阳性面（`commit-observer` 已知漏记面）/ 漏报面（hook 未启用 / reflog 过期 / bare / submodule）；**缓解** = 未观测提交检测 + HEAD 离线子集红（SU 2026-12-19；advisory 留痕，零阻断） |

### D10 SU（2026-11-27）：失败可被 baseline 显式容忍（`known_failures`）

**问题**：D2① 是硬门 —— 任一验证命令非 0 ⇒ 拒 ⇒ **有存量红的仓无法声明门禁** ⇒ 门禁在有历史债的仓里只能关着，
而「关着」在 agent 侧**不可见**（commit 照样过，且没有任何痕迹说明「三判据一条都没跑」）。
实测（CppTLM，2026-11-26 → 2026-11-27）：`format.sh --check` 的存量红由 **5 个文件**增至 **12 个文件**
⇒ 「先把存量红修完」是**持续**成本，不是一次性。

**D10① 声明形状**（`.rddf/commit-gate.json` 新增**可选**字段）：

```json
{
  "verify_commands": [["bun", "test", "tests/"]],
  "known_failures": [
    { "command": ["bun", "test", "tests/"], "match": "pre-existing failures in test_llm_cache" }
  ]
}
```

- `command` 必须与 `verify_commands` 里某条 argv **逐字相等**（绑定明确；不匹配 ⇒ 该条目**无效** ⇒ **不放行**）；
- `match` = 该命令输出（**stdout + stderr 合并**）中**必须出现**的子串；
- **判定**：命令失败 **且** 输出含 `match` ⇒ 视为通过（**显式登记的放行**）；失败但输出**不含** `match` ⇒ 照旧拒；
- **同一条 command 允许多个条目**，任一命中即放行（多模式登记）；
- **特异性约束（防误命中）**：`match` 长度 **≥ 8**，且**不得**是纯数字或纯通用词（`fail` / `failed` / `error`
  等）⇒ 宽泛模式**不合法**（守卫断言）——理由见「后果」段的**误命中**方向（`"3 fail"` ⊆ `"13 fail"`）；
- **运行时留痕**：命中放行时门禁输出一行**非抛错**提示（`baseline 命中: <command> / match=<…>`）
  ⇒ 审计链不只到声明文件层（运行时可区分「真绿」与「baseline 命中」）；
- **默认不变**：没有 `known_failures`（或该命令无条目）⇒ 行为与 D2① **逐字相同**（任一非 0 ⇒ 拒）。

**D10② 分层：commit 路径只做「命中判定」**

- **commit 路径**（`lib/commit-gate.ts`）：只判「命中 / 未命中」—— **不**再跑第二遍命令（否则每次提交双倍成本）；
- **巡检层**：**载体自选**（治理仓的 `rddf doctor` category 或使用方仓的 CI job），
  但声明含 `known_failures` ⇒ **必须存在巡检载体**（守卫断言其存在；形态同 D9① 的「声明须 git-tracked + 守卫钉住」）
  ⇒ 跑声明命令一次 ⇒ 得**实际失败集合** ⇒ 断言 `known_failures` **⊆** 实际失败集合（⇒ **防腐坏**：
  登记的仍对应真实失败、失效条目可清理）+ 不再命中的条目给出「可清理」提示；
  ⚠ **巡检缺席 ⇒ `known_failures` 字段整体无效 ⇒ 退回 D2① 硬门**（fail-closed）。
  措辞要点：失效的是**该字段**（其命中不再被承认），**不是**「整个声明作废 ⇒ 放行」—— 后者会与 D3 叠成 fail-open；
  ⚠ **该 fail-closed 必须在 commit 路径上有执行者** ⇒ 三条硬约束（缺一 ⇒「字段无效」落空）：
  ① **巡检存在性守卫必须是 `verify_commands` 的独立条目**（不得与其它命令共享合并输出）——
     否则该守卫的失败输出会被**同命令**里已 baseline 命中的条目**一并吞掉**（D10① 的判定粒度 = 命令 + 合并输出子串）；
  ② **任何 `known_failures` 条目不得绑定该巡检守卫命令** ⇒ 绑定即**条目无效**（不放行）——
     否则「巡检缺席」会被它自己的登记条目掩盖；
  ③ **巡检载体文件必须 git-tracked**（否则 worktree 内无巡检载体 ⇒ 同样按「缺席」处理 ⇒ 字段无效）；
  ⇒ 「巡检缺席」的判定发生在 **commit 时**（存在性 + 绑定检查）⇒ 安全方向唯一；**CI 事后发现不能替代它**
  （事后 ⇒ 已经放行 ⇒ 无效）；
- **如实口径（不夸大语义对齐）**：commit 路径的判定用**输出子串**，**弱于** rdd-workflow 既有
  `tests/KNOWN_FAILURES.txt` + `report_regression.sh` 的「**失败标识集合**比对」；巡检层的集合比对**补齐**集合语义
  ⇒ 两者**不是**同一套机制，但**方向一致**（已知名单 vs 实际失败集合）⇒ **不发明第二套"基线"概念**，
  也不把子串命中说成集合命中。

**D10③ 方向与边界**

- **「baseline 不能增」由**声明内容守卫**保证，不是巡检层的 ⊆ 断言**：
  D9① 的形态扩展到 `known_failures` 字段 —— 守卫**逐项相等**断言该清单（改清单 ⇒ 守卫红）；
  使用方仓由巡检载体承担同职。⚠ ⊆ 断言**交付不了**这一条：同一次提交里「制造新失败 + 登记对应条目」
  后，新条目仍 ⊆ 实际失败集合 ⇒ 巡检仍绿 ⇒ baseline 实增 ⇒ 职责必须**显式指派**，否则「不能增」是空话；
- 条目长期不命中 ⇒ 提示清理（否则清单腐坏）；
- baseline **只作用于 D2① 的命令退出码** —— **不豁免** D2②（暂存区为空）、D2③（越角色写集）与 D5（形态闭口）：
  「这次提交**能不能**过」的整体语义不变，只有「验证命令的失败**是否已知**」这一位被显式登记。

**D10③′ 本面登记（免宣称面）**

| 面 | 防什么 | **不防什么** | 缓解 |
|---|---|---|---|
| baseline 命中放行 | 未登记的失败提交 | **宽 `match` 误命中**（`"3 fail"` ⊆ `"13 fail"` ⇒ 放过真回归）· **巡检缺席** ⇒ 单调性失效 · 登记腐坏（条目不再命中却仍在清单）· 输出措辞漂移 ⇒ 命中不到 | `match` **特异性守卫**（≥8 字、非纯数字/通用词）+ **巡检载体必须存在**（缺席 ⇒ 字段无效 ⇒ 退回硬门）+ 巡检层的**集合比对** + 「可清理」提示 + 运行时留痕 |

⇒ 本面在**实现另案**落地时登记为 **D9⑰**（**ADR 表（真源）+ 三处载体**（测试注释 / 主题文档 / AC 面载体）同批；
守卫的「恰 16 项」与四面覆盖在另案立项前无法满足 ⇒ **本 SU 不提前改 D9 表**，义务由 **V25** 钉住）。

**D10④ 两个必答题的答案**（oracle 建议 11）

| 问题 | 答案 | 依据 |
|---|---|---|
| 修存量红 vs 制度成本 | **走 baseline，但按需**：存量红**持续增长**的仓 ⇒ 一次性成本其实是重复成本（实测：一天内 5 → 12 个文件，**单点观察，非稳定速率**）；存量红很少且能立刻修完的仓（本仓门全绿）⇒ 先修更快。baseline **不是默认要求**，是「存量红修不完 / 修不完因为环境性」的机制 | 实测数字见「修订」行 |
| `verify_commands` 加「仅暂存文件」占位符 | **否决**：① **变更集绿 ≠ 主干绿**（把「主干红」变成「不在变更集里就看不见」⇒ 门变弱，独立成立）；② schema 改动虽小（1 处字符串展开），但**改变验证语义**（全量 ⇒ 变更集）；③ 只对**接受文件列表**的工具有效（CppTLM 的 `format.sh --check` 不接受；本次未独立复核该事实，但不影响 ①）⇒ 覆盖不了「存量红」这个主场景 | ① 独立成立 |

**D10⑤ 不做**：不给未声明仓设门禁（D3 不变）；不引入「时间窗口内忽略失败」这类**不可判定**机制；
不自动生成 baseline（由作者登记）；不改 D2②③ / D5。

**D10⑥ 另案落地时的同批义务**（回滚面）：实现另案落地 ⇒ **同批**更新 `.rddf/rollback/commit-gate.json`
（新增的声明内容守卫 / 巡检载体 / baseline 字段相关的 **delete** 与 **edits** 条目）⇒ 否则回滚清单漂移
（「删除 9 件」计数与 V12 期望会变），且回滚演练的机械兜底不再覆盖新增件。

### SU 2026-12-11：未声明仓的留痕迁到 git 元数据区（`<git-common-dir>/info/`）

**问题**（实测，2026-12-11 真实委托）：留痕原先落在**工作树内** `.rddf/state/commit-gate-notices.jsonl`。
而 `delegate` 的交付证据 = 工作树差集 ∪ 提交观测（`ADR-delegate-committed-change-evidence` D1）⇒
门禁**自己的记账**被算成**后端的产出**（⚠ **前提**：该路径未被仓的 ignore 面遮住 —— 本仓 `.gitignore` 逐文件忽略 `.rddf/state/` 下若干项、**不含** `commit-gate-notices.jsonl` ⇒ 本仓确实污染；整目录被忽略的仓则**不**污染）：

- `out_of_scope_files` 出现该路径（实测 scope 只有 `src`）⇒ 违反消费面纪律「越界结论只认
  `out_of_scope_files`」⇒ **假越界**；
- **更严重**：`appendNotice` 在**未声明分支就已落盘**（早于暂存区判据）⇒ 后端任何一次 `git commit`
  尝试（哪怕暂存区为空、提交失败）都会写一行 ⇒ `artifacts ≥ 1` ⇒ 把「零交付 + 早停」的
  `no_work_evidence` 洗成 `false` ⇒ **`unverified` 判定被绕过**。

出现条件（**2026-12-11 oracle 两轮纠正**：原写「只在账本首次创建那轮」**不准确**）：`beforeSet` 取自委托前的
`git status`，**只含已变更 / 未跟踪**的路径，不是「全部已存在文件」⇒ **三种**前置态：

- 账本**未跟踪且已存在** ⇒ 追加不改变 `??` 状态 ⇒ 被 `after \ before` 吞掉 ⇒ 只在**首次创建**那轮出现；
- 账本**已跟踪且委托前干净** ⇒ 追加后变 modified ⇒ **每个委托前干净的轮次**都进 A（“每轮”过宽：上一轮留下的
  modified 会让下一轮落进第三种态）；若后端用 `git commit -a`，还会被一并提交 ⇒ 经 `gitCommitPaths` +
  本 session 观测**再次进 A**；
- 账本**已跟踪且委托前已 dirty** ⇒ 该路径**已在 `beforeSet`** ⇒ 追加不进 `after \ before`；即便随本 session 提交
  被观测，`ownAttributed` / U 也**同样被 `beforeSet` 过滤** ⇒ **不因本轮追加进入 A/U**（`lib/delegate-commit-attribution.ts`
  的 A/U 两侧都套 `before` 过滤）。

**决策**：留痕落点改为 **`<git-common-dir>/info/commit-gate-notices.jsonl`**，定位方式
`git rev-parse --git-common-dir` + `path.resolve(workRoot, out)`（该命令可能返回**相对**路径）。

- **不拼 `<workRoot>/.git`**：linked worktree 下 `.git` 是**文件**（`gitdir: …`）⇒ 拼出来是错的。
- **不用 `--absolute-git-dir`**（实测 2026-12-11）：普通仓返回 `<root>/.git`，而 linked worktree 返回
  `<root>/.git/worktrees/<name>` ⇒ **per-worktree**，且 `git worktree prune` 会删掉该目录 ⇒ 留痕随
  worktree 一起消失（与「可查」的目的相悖）。
- 定位**复用**仓内既有口径（`lib/delegate-core.ts::absoluteCommonDir`）：**导出它或抽到中性模块后复用** —— ⚠ **禁止在插件内重写第二份**（同 D2③「单一真源」纪律）；优先 `--path-format=absolute --git-common-dir`，旧 Git 回退「裸 `--git-common-dir` + 以**调用 cwd** 为基准 `path.resolve`」⇒ **`rev-parse` 的 cwd 必须 = `workRoot`**（否则相对路径解析错位）；`rev-parse` 失败留在留痕的静默 catch 内（与「写入失败不影响判定」一致）。
- 留痕**内容**、**触发条件**（未声明 / 声明不可用 / 判定产生的 notices）与「写入失败静默」**全部不变**；
  三判据（①②③）与 `delegate` 的 A/U 定义**不动** —— 修的是**写入方**，不是消费者。

**选项对比**

| 方案 | 结论 | 理由 |
|---|---|---|
| **B′ `<git-common-dir>/info/`** | **采纳** | **不变式**：落点必须**不在该后端 `workRoot` 的 Git 可见集合内**（标准布局下 = 工作树之外）⇒ 满足时从根上不污染交付证据；**不满足时**（如 `git init --separate-git-dir=<仓内路径>`或 `GIT_DIR` 指仓内）⇒ **静默不写**并按 D9⑱ 登记为**不支持边界**（不降级写工作树）；仍在**本 clone 内可查**；`worktree prune` 后仍存活；不动任何消费面 |
| A `delegate` 侧过滤该路径 | 否决 | 会把**后端自己写同一路径**的真实越界一并隐藏（静默漏报）—— 用消费者去兜写入方的错 |
| B `~/.local/share/opencode/…` | 否决 | **对称比较**：本方案同样「无轮转」（D9⑱ 的「不防账本无轮转」仍在）、同样无清理约定 ⇒ 这两条**不构成区分轴**。真正的区分轴是**查询位置**（clone 内 vs 本机）＋ **非 git 目录覆盖**（B 覆盖，本方案不覆盖）＋ **跨 clone 聚合**（B 聚合，本方案不聚合）⇒ 以「可查性在 clone 内 + 非 git 目录不留痕 + 跨 clone 不聚合」为代价，选 clone 内 |
| C 排除整个 `.rddf/state/**` | 否决 | `role_class=verifier` 后端的交付物就是 `.rddf/state/verifier/**`（verdict cache / audit）⇒ 会吞掉合法交付并抬高 `no_work_evidence` 误报 |
| D `.gitignore` 加一行 | 否决 | `--untracked-files=all` **不绕过** ignore 规则（只有 `--ignored` 才显示）⇒ 只遮住未跟踪形态；已跟踪账本仍进树差分，且会连后端对该路径的真实写入一起隐藏 |

**代价 / 新的边界**

- `info/` 是 **per-clone** ⇒ 同一 clone 的多个 worktree **共享**一个账本；留痕行**不带** worktree 标识
  ⇒ 无法归属到具体 worktree（可接受：留痕是「门禁没跑」的可见信号，不是审计流水）。
- 账本不再出现在 `git status` 视野 ⇒ 对用户更隐蔽（**本决策的取舍**：留痕服务于 agent / doctor；
  doctor 的 `commit-gate` 三面仍是**主**可见通道）。
- **覆盖面收窄**：非 git 目录在旧实现下**本来会有痕**（`mkdirSync(recursive)` + `appendFileSync` 对任意目录成立）⇒ 新落点下非 git 目录**不再有任何留痕** ⇒ 这是**新增一个不留痕的形态**，不是「与原失败面同类、不新增」。
- **无锁并发追加**：多 worktree / 多进程同时追加同一账本时可能交错（行内无序号）⇒ 本账本**不是审计级流水**。
- **旧账本不迁移**：升级后历史留痕仍可能留在工作树内的旧路径 ⇒ 排查时需**看两处**（旧文件不自动删除）。
- **账本随 clone 一起消失**（`info/` 在 clone 目录内 ⇒ 删 clone 即删账本）⇒ **跨 clone 不聚合**（这是 B（XDG 仓外）相对本方案的两项优势，B′以「查询位置在 clone 内」换取）。
- **doctor 不读账本** ⇒ 「这个仓没门禁」在**新落点**下只剩「人工按已知路径 cat」一条通道（旧落点至少能被 `git status` 看见）⇒ 可用性下降，已登记为代价。

**一类问题的设计约束（本次只落约束与盘点，不做泛化重构）**：后端工具钩子**同步**产生的、**非交付目的**的
宿主私有遥测，默认落点**不得进入该后端 `workRoot` 的 Git 可见集合**；**不得**以 `.gitignore` 或消费侧路径黑名单
代替证明。⇒ **义务的承接点**：**本 ADR 批**交一份 **inventory 记录**
（**落点：`docs/architecture/host-write-inventory.md`** —— 落点 + 责任人 + 每项的可见面风险；
**已交付**（2026-12-12，oracle 3 轮 ⇒ APPROVE））。

**口径裁定（2026-12-13）**：本段的约束**原文**限定于「后端工具钩子**同步**产生的、**非交付目的**的
**宿主私有遥测**」⇒ **控制面状态**（`<stateRoot>/.rddf/state/`）**本就不在它的绑定范围内**。
⇒ 由 `ADR-host-control-state-evidence-isolation`（**Accepted**，2026-12-13）**主动把同一纪律扩展到控制面状态**：
扩展后，**登记只证明「知道它是宿主文件」，不能证明某个 Git 变更由宿主产生** ⇒ `.gitignore`（不覆盖已跟踪文件）
与本地 `.git/info/exclude`（**不随 clone 传播**）**只能作辅助缓解**，消费侧路径名单**会吞掉**后端对同一路径的真实写入
⇒ 三者**都不能**当闭合证明。⇒ 合法结论只有三种：**① 写方落点由构造保证不可见** / **② 时序证明不进入窗口** /
**③ 用户明确接受开放残余**；该篇的 D5 矩阵逐行归类，并列明 **8 项 ③ 类开放残余**（须**逐项显式接受**）。

**落地记录（2026-12-12，`8341a7c`）**：盘点里**两条自足**的守卫已落地 ——
**W6**（`RDDF_COMMIT_OBSERVATIONS_DIR` 覆盖目录落在该仓 `workRoot` 内 ⇒ **忽略覆盖**、写默认**仓外**目录）
与 **W4**（`config.log` 落在当前会话的 canonical `workRoot` 内 ⇒ **改用默认的仓外落点**，保留记录并标注改写来源）；
两者共用同一判定 `lib/path-scope.ts::isPathInside`（**symlink 感知**，不各写一份）。
⚠ **W2 / W3 的守卫未落地**：走「把控制面状态迁出仓内」这条路会改本仓另一篇已签批 ADR
（`ADR-canonical-root-normalization` 的 **D2 用途标签**）⇒ **归 architect 决策**，不在机制批里单方面做
（见 inventory §4 待办 1 / 4）。**实现另案只消费结论**、不重复盘点。盘点内容 = `plugins/` 的直接 / 间接写入（默认落点 + 可覆盖落点 + 是否可能在
delegate 窗口内执行），至少覆盖：`role-gate` 的 `ledger.jsonl`（写 `<stateRoot>/.rddf/state/`）、
`subagent-contract` 的 `config.log`（可指到仓内任意路径）、`commit-observer` 的
`RDDF_COMMIT_OBSERVATIONS_DIR`（测试可覆盖到仓内）。发现面已足以触发登记，不必等第三次事故。

**同批须同步**（实现另案，不在本文）：

- `plugins/commit-gate.ts` 的 `NOTICE_LEDGER` 常量 → `noticeLedgerPath(workRoot)`（`rev-parse` + `path.resolve`）；
- `tests/commit-gate-undeclared-trace.test.ts` 与 `tests/commit-gate-plugin-baseline.test.ts` 改用该函数取路径
  （补 **linked worktree** 落点用例：与主仓共享同一账本）；
- `lib/commit-gate.ts:1428` 的注释提到旧路径 ⇒ 同步；
- `.rddf/improvements/unmanifested-commit-gate-trace.md` 的 **A1**（落点描述）与 **A2**（「无 `.rddf/state/` 目录 ⇒ 静默跳过」
  这一**失败面已不存在** ⇒ 该条须改写）同步（**planner** 写集）；
- **`openspec/changes/archive/**` 不改**（历史记录）；
- **回滚面**：`.rddf/rollback/commit-gate.json` 的第 8 条 `edit` 的 `find` 就是 D9⑱ **整行** ⇒ 本 SU 改口径后
  该锚点 `find_count=0`（`tests/rollback-manifests.test.ts` 实测红）⇒ **同批按新文本重算**（改清单，不改判据）。

### SU 2026-12-19：外部提交的可观测性（D9 免宣称面的留痕）

**状态**：`Accepted`（oracle ⇒ `APPROVE`；critic 1 轮 ⇒ `APPROVE` / 0 BLOCKER / `mergeable: yes`；逐轮处置见 `.rddf/reviews/adr-commit-gate-external-observability-review.md`）。本 SU **不改** `Status` 行 —— 该行被 `.rddf/rollback/commit-gate.json` 的 `edits` 逐字锚定，改它会令 `tests/rollback-manifests.test.ts` 红；SU 标记回填 Status 行列入实现另案同批。

**问题**（实测，2026-12-18/19）：门禁挂在 `tool.execute.before`（opencode 的 shell 工具层）⇒ **非 opencode 触发的提交**（人类终端 / IDE / 其它 git 客户端）从不进入判定：既无拦截，也无留痕。实测事故：`7d2930b update free model list` 在 `bun test tests/` 红（`tests/model-catalog.test.ts` §3/§3b 的 30 条失败）时进了 HEAD；证据 = reflog 有 `commit:` 条目（主工作树）、`commit-observations` 无该 sha、`.rddf/commit-gate.json` 未变、无生效 hook。该红一周后才被调查撞见（期间 opencode 提交全被门禁拒，直到 v2.115 修复）。⇒ 缺口不是「拦」（工具层之外本就不在 D5 的判定面），而是**那一面之后无人看守**：外部提交既零拦截、也零留痕。

**术语 / 判定谓词（只此一套，文案不得升级语义）**

- **未观测提交（疑似绕过）** = 当前 worktree 的 HEAD reflog 中**产生提交的** commit 类动作（共享 `isCommitCreatingReflogEntry`，见下）产生的**完整 40 位 sha**，在判定时点 `commit-observations`（canonical `workRoot` 桶）中**无同 sha 记录**。
- 它只是**候选信号**：**不等于**「已绕过 / 未经验证 / 违规」，不得作唯一证据；文案一律用「未观测 / 疑似」。
- **不**叫「未验证」—— 与 D2① 的 `verify_commands` 无耦合（见下「HEAD 离线子集红」）。
- 动作集合**复用** `plugins/commit-observer.ts` 的 `COMMIT_REFLOG_ACTION`（同样排除 fast-forward）并抽同模块的 `isCommitCreatingReflogEntry`（**排除不产生提交的纯移动条目**，如 `rebase (start): checkout <base>` —— 它命中 `^rebase\b` 但不新建提交）⇒ 共享导出、**禁止第二套正则**。
- 匹配按**完整 sha**、不判 reachable（观测是「曾由工具层创建」的凭据，不是「仍在 HEAD 上」的凭据）；**禁止**为此调 `readObservations` 的默认实现（它每行调 `gitCommitReachable` ⇒ 每行 spawn 一个 git 子进程）⇒ 检测侧须走 `lib/delegate-commit-attribution.ts` 的轻量导出（`readObservedShas(workRoot)` 或 `checkReachable=false` 可选参，**默认行为不变**）。
- **只对声明了 `<workRoot>/.rddf/commit-gate.json` 的仓**运行（未声明仓按 D3 本就不设门禁 ⇒ 报「绕过」只会是噪声）。

**决策 1 —— 外部提交检测（advisory，零阻断）**

- 对当前 worktree 的 HEAD reflog 中、基线之后且**已过宽限窗口**的未观测提交 ⇒ 每个 `(kind, sha)` 在 `<git-common-dir>/info/commit-gate-notices.jsonl` 追加**恰好一行**可解析通知（kind / 完整 sha / 时间 / worktree 标识 / 原因摘要；**不写** commit message 或大段测试输出）。
- 落点 / 写入口复用 `lib/commit-gate.ts::noticeLedgerPath(workRoot)`（`isGitVisiblePath` 不变式）与既有 append 路径；观测桶复用 `lib/delegate-commit-attribution.ts::observationStorePath` 与**轻量读取导出**（不判 reachable，见上）。**禁止**在 hook / 脚本里重算路径、sha1 分桶或观测口径（第二份真源）。
- **首跑基线（不回溯、不洪水）**：某 worktree 首次被检测时，在账本写**一行**基线行（「基线初始化：worktree=`<canonical workRoot>` 截至 `<sha>`，忽略 N 条历史」）—— 既有 reflog 历史（本仓 704 条）**不**逐条通知；只有基线之后的新条目进入判定。账本内无该 worktree 的基线行 ⇒ 视为未初始化 ⇒ 先落基线行、本轮不判。**禁止**用「wall-clock 未来截止时间」压制未来提交。
- **进度水位行（同一账本，不另存状态库）**：每次排空后追加一行 per-worktree 进度行（「已扫至 `<sha>`」—— 账本 per-clone、reflog per-worktree ⇒ 行内带 worktree 标识）；下次只扫水位之后的新条目（防每次从基线重扫全部历史）。**水位推进下界（硬约束）**：只能推进到「已过 grace **且已完成判定**（含观测命中、无需写通知）」的最新条目 —— **严禁越过仍在 grace 内的未判条目**；因单轮批量 / 时长上限退出时，水位同样停在最后一个已判条目。水位行丢失 / 损坏 / 指向已不在 reflog 的 sha ⇒ **不得当作已扫** ⇒ 退化为从基线重扫（「`(kind, sha)` 已写则不重报」挡住重报）。
- **宽限窗口（grace）+ 尾部自排空**：`commit-observer` 的 observation 在 `execute.after` 才落盘（晚于 git 进程退出）⇒ 后台 worker 先等**一次** `grace`（略 > `COMMIT_TAIL_WINDOW_MS` = 2000ms，如 3–5s；常量化、可注入时钟）再读观测；**grace 时点取 reflog 条目本地时间戳，不用 commit 的 `%ct`**（后者可被 `GIT_COMMITTER_DATE` 伪造）。worker 在释放单飞锁前**循环排空**水位后**已过 grace** 的条目（设单轮批量 / 时长上限，防持续提交下不退出）⇒ 「外部提交恰是搁置前的最后一次提交」也在当轮落账（不依赖「下次提交」）。`post-commit` 同步段仍**零 sleep、不跑验证、exit 0**（不挤占 `COMMIT_TAIL_WINDOW_MS`）。**单飞交接**：`post-commit` 在判锁**之前**落 pending 标记（`<git-common-dir>/info/` 下轻量标记、**按 worktree 键控** —— 文件名或标记内含 canonical `workRoot`：pending 落 per-clone 目录而 reflog / 水位是 per-worktree；worker 持锁期间排空所有带 pending 的 worktree）；持锁 worker 在最终扫描后**持锁状态下**清除标记，清除前若再现则继续排空 ⇒ 不存在「最终扫描后、放锁前落地」的丢报（亦可辅以有上限的锁等待）。**退出前置条件**：持锁 worker 只有在「水位之后已无任何未判条目（含仍在 grace 内的条目）」时才允许清除 pending 并放锁退出；最终扫描时水位之后仍有未过 grace 的未判条目 ⇒ 须在单轮时长上限内**补等其剩余 grace** 并完成判定后再推进水位 / 清 pending（撞上时长上限仍判不完 ⇒ **不得静默清标记退出**：保留 pending 并安排一次有上限的延迟自触发）。迟到的 observation **不**回写撤销已写通知（advisory 的已知假阳性面，见「代价」）。
- **读出口（本 SU 的必要组成）**：留痕不得只是「另一个没人看的文件」—— `post-commit` 同步摘要打印账本最新一条 / 总行数（**尾部读取**，不整份 `JSON.parse`；沿用该 hook「先把上次结果摆在眼前」的铁律），同步段预算 < 500ms（不随账本增长膨胀）；`scripts/commit-gate-doctor.ts` 加显式模式读账本。⚠ 同步段先于后台落账 ⇒ **当轮**新写的那行由下一次提交摘要可见；「搁置前的最后一次提交」的当轮落账由上面的排空契约保证（落的是账本，可见靠下一次触发或手动 doctor）。

**决策 2 —— HEAD 离线子集红（advisory）**

- 名称 / 语义：**HEAD 离线子集红**（**不**叫「HEAD 未验证」；**子集绿 ⇏ D2① 绿**，与三判据无耦合）。
- 判据（便宜的离线子集，两项，命令清单以单一实现常量为准）：① `bun scripts/model-catalog-check.ts --mode verified`（≡ `tests/model-catalog.test.ts` §3/§3b 的离线判据）；② `bash scripts/check-upstream-anchors.sh --require-src`。
- **被测对象 = 被提交 sha 的 tree**（`git rev-parse <sha>^{tree}`）：**不读工作树**，不 `checkout` / `reset` / `stash`；物化只在工作树外（**优先 `git archive <sha> | tar -x -C <临时目录>`**，`trap` 清理；避免 `git worktree add` 写活仓 `.git/worktrees/`）；后台进程判**传入的 sha**（不判醒来时的 HEAD），并**显式清除钩子继承的 `GIT_DIR` / `GIT_WORK_TREE` / `GIT_INDEX_FILE` / `GIT_COMMON_DIR`**（或全程显式 `--git-dir` + `cwd`）。
- **退出码映射（逐码；不可判定 ≠ 绿）**：`model-catalog-check --mode verified`：0 = 绿；1 = 红（未核验 / 摘要不符）；2 = 红（配置或清单缺失 / 损坏）；3 = `undetermined`（**不**记绿）。`check-upstream-anchors.sh --require-src`：0（PASS）= 绿；2 = 红；3（缺上游源码）= `undetermined`（**不**记绿）。**任何其它非 0 退出码 / 信号退出 ⇒ 一律 `undetermined`**（不得当绿、也不得吞掉）。红 / `undetermined` 都写一行（含 sha + 子集项 + 退出码 + 短原因）；同 `(kind, sha, check)` 至多一行。⚠ 噪声登记：无上游源码（`check-upstream-anchors.sh` 默认路径缺失）的 clone 每次提交都落一条 `undetermined`（advisory）。
- 触发：`.githooks/post-commit` 后台（nohup）；单飞；unborn / 非 git ⇒ 静默跳过。**接线顺序**：新检测调用**不得**放在 `post-commit` 的 `[[ -x "$SCRIPT" ]] || exit 0`（e2e-runtime 的可执行检查）之后 —— e2e-runtime 缺失时检测仍须执行。

**不做（已裁决的否定目标，非待办）**

- **不新增 `.githooks/pre-commit` 硬门**、不改 `core.hooksPath` / `install-git-hooks.sh` 的「永不阻断」语义、**不改 `post-commit` 的 exit 0**、不在 `opencode.jsonc` 加档位、**不基于本留痕拒绝任何提交**。理由：人类终端 / IDE 正常提交流程、无 sessionID / 角色 / workdir 语义、`--no-verify` 可跳过、误拒非 opencode 提交；**advisory 是本 SU 的终态**。
- 升级为阻断 = **决策反转** ⇒ 另开 SU 重新裁决；**不得**由实现常量 / 脚本 / 配置就地升级。
- 不改 D2 三判据 / D3 / D5 / D10；不改 `commit-observer` 的观测口径与落点。
- **不引入运行时关闭开关**（env 关检测 / 可调阈值 / sha 白名单 —— 都会成静默压制留痕的口）。
- 本 SU 未做阻断**不构成**日后缩减 / 撤销观测面的理由（撤销任一观测判据同样须走 SU 逆转）。

**D9 关系与四面登记义务**

- 「外部提交不在门禁内」是 D1 执行点的直接推论，**现 D9 表未单列该项**；本 SU 给**可观测性**，**不**免除该免宣称（不拦截）。
- 本 SU **不**提前改 D9 表（不动 D9 标题 / 标识行 / 计数；不新增表行 —— 计数守卫与四面覆盖在另案立项前无法满足，**同 D9⑰ 先例**）⇒ **V27** 钉住实现另案的同批义务：四面登记新增 D9⑲ + 重算 `.rddf/rollback/commit-gate.json`（含 `Status` 行锚点回填）+ 隔离副本 drill。
- **与 D9⑱ 行的旧陈述**：其「三类情形 / doctor 不读账本」仅描述本 SU 之前的默认行为；本 SU 新增第 4/5 类留痕、且 doctor 新模式读账本 ⇒ 冲突以**本 SU 为准**（该行改写列入实现另案同批）。

**选项对比（SU 专属）**

| 方案 | 结论 | 理由 |
|---|---|---|
| **A 只留痕：reflog×观测差分 + HEAD 离线子集红（本 SU）** | ✅ 采纳 | 正命中失效模式：外部提交不触发工具层 ⇒ 拦不了，但能变「当天可见」；零阻断、复用既有落点、不进工作树 |
| B 只做 HEAD 离线子集红（单独） | 否决 | 只答「子集红不红」、不答「谁绕过了工具层」；红未必来自外部提交，外部提交也未必立刻红 |
| C `.githooks/pre-commit` 硬门（候选 3） | 否决（另案） | advisory → blocking 的**决策反转**（与「永不阻断」相反）；手跑提交每次等 ~103s、`--no-verify` 可跳；须另开 SU 由用户签批 |
| D 新审计框架 / 守护进程 / 独立状态库 | 否决 | 过度设计；第二份账本 / 路径 / 正则是第二真源 |
| E 全量 reflog 差分（无基线 / 宽限） | 否决 | 首跑 652 条洪水 + race 误报（observation 晚于 hook 落盘） |

**代价 / 新的边界（将来 D9⑲ 的子集，实现另案落表）**

- 假阳性面（advisory 可接受）：`commit-observer` 已知漏记面全部落进「未观测提交」—— 一次调用多次提交只记末次 / 提交后 checkout / `cd` 到别处提交 / 会话目录与 workdir 分叉 / `--amend`（首父不匹配）/ `--allow-empty`（paths 空）/ rebase·cherry-pick·merge 多提交 / 插件未加载 / 宿主重启 / 迟到 observation；文案一律「未观测 / 疑似」。
- 漏报面：hook 未启用（`core.hooksPath` opt-in、换 clone、`git -c core.hooksPath=/dev/null`、IDE 不跑 hook）、reflog 过期 / 禁用（`core.logAllRefUpdates=false`、`reflog expire`、detached HEAD、非 HEAD 分支提交）、`commit-tree` + `update-ref`（无 reflog commit 动作）、bare / submodule 形态。
- 账本限制全承 D9⑱（无锁 / 无轮转 / 旧行无 worktree 标识 / 随 clone 消失 / 非标准布局静默不写）；基线行随账本被删而失 ⇒ 下次重新初始化（不回溯）；基线损坏不得当已扫。
- HEAD 离线子集**覆盖不到** D2① 全量（只看两项）；`--mode verified` 看不到上游下架（live 不在本检测内）。
- 后台检测 / 锁 / 临时物化失败 ⇒ 静默（不影响提交）；单飞 ⇒ 重叠提交由持锁 worker 的排空循环 / 水位后重扫兜住（不丢）；「当天可见」= 当轮落账后由下一次提交摘要或手动跑 doctor 时可见，**不是**实时通知（同步段先于后台落账）。
- 验收必须钉住**尾部提交**：单发外部提交后**不再有后续提交** ⇒ 当轮后台排空仍须把它落账（不得等「下次提交」）。

**同批须同步（实现另案）**：检测模块 + CLI + `.githooks/post-commit` 后台调用 + doctor 读账本模式；`plugins/commit-observer.ts` 的动作正则抽共享（`isCommitCreatingReflogEntry` 等符号名以实现批落地为准，改名同批回填本文）；四面登记 D9⑲ + `.rddf/rollback/commit-gate.json` 锚点重算（含 `Status` 行）+ 隔离副本 drill；新 change 立项（planner）→ AC 映射回填 V27–V30。

## 选项对比表

| 方案 | 结论 | 理由 |
|---|---|---|
| **A 维持 `ask`（现状）** | ❌ 否决 | 非交互路径提交能力为零（`CHANGELOG.md:39-40`）；D5② 前缀盲区不解；弹窗成本随流程增长 |
| **B 工具层验证门（本文）** | ✅ 采纳 | 判定**确定性**（红 ⇒ 拒）；闭 D5② 的**顶层**盲区；补上「角色 ⇒ 提交写集」的工具层执行点；publish 仍人工 |
| **C 无条件 `allow` + 只靠 prompt** | ❌ 否决 | 重蹈 v2.44：prompt 说「等确认」被更具体的配置压过；未验证的提交被固化 |
| **D 只对「归档类 commit」放行** | ❌ 否决 | 「归档类」不可机判；复杂度换不到确定性 |
| **E 强推口径只认标志（Rev 1）** | ❌ 修正为 E′ | `+refspec` / `--mirror` 都是强推 ⇒ 只认 `--force*` / `-f*` 会留下**可执行**的强推形态 |
| **E′ 标志 + `+refspec` + `--mirror`（Rev 2，本文推荐）** | ✅ 采纳 | 三种都是「重写远端历史」；删除类（`--delete` 等）语义不同 ⇒ 分开登记（D9⑭） |
| **F heredoc 预处理器保守拒（正文含命令词即拒）** | ❌ 否决 | 误伤「写文档时正文提到 `git commit`」（现明确放行且有用例）|
| **G heredoc 预处理改单遍跨行引号感知（Rev 2，本文推荐）** | ✅ 采纳 | `tokenizeCommand` 本就整串单遍、引号可跨行 ⇒ 只有预处理器逐行 ⇒ 同一输入被两套引号规则解释（根因）；修法即对齐 |
| **I 允许「已登记的已知失败」显式放行（SU 2026-11-27，本文推荐）** | ✅ 采纳 | 有存量红的仓也能声明门禁 ⇒ 门禁覆盖面从「只有全绿仓」扩到「所有仓」；放行是**显式登记**（不是隐式忽略）⇒ 仍可审计；保持**全量**验证语义 |
| **J `verify_commands` 只跑暂存文件（占位符）** | ❌ 否决 | **改变验证语义**（全量 ⇒ 变更集 ⇒ 门变弱）；只对**接受文件列表**的工具有效（`format.sh --check` 不接受）⇒ 覆盖不了「存量红」主场景 |
| **K 维持现状（存量红的仓干脆不声明门禁）** | ❌ 否决 | 门禁在有历史债的仓里形同虚设，且**不可见**（commit 照样过、无任何痕迹说明三判据一条都没跑） |
| **L `verify_commands` 允许 `|| true`** | ❌ 否决 | 与 D9① 已登记的「声明弱化成 `[["true"]]`」同族 —— **隐式**、无审计、新失败同样放行；严格差于 I（I 未命中仍拒） |
| **M 门禁降级为 warning（只提示不拒）** | ❌ 否决 | 放弃硬门 ⇒ 与「红必红、绿必绿」的判定确定性冲突；等价于「不设门禁 + 噪音」⇒ 严格差于 K（K 至少诚实） |
| **N 失败标识清单（`match_failures` 取代子串）** | ⚠️ 更安全但更贵 | 免疫「`3 fail` ⊆ `13 fail`」类误命中，且与 `KNOWN_FAILURES.txt` **真正同语义**；但要**逐工具解析输出**提取失败标识（format.sh 列文件、bun test 列测试名，规则各异）⇒ commit 路径的复杂度与工具耦合度显著上升 ⇒ **本次不采纳**，其集合语义由**巡检层**吸收（见 D10②） |
| **O 留痕落点迁 git 元数据区（SU 2026-12-11）** | ✅ 采纳 | 详见 **SU 2026-12-11** 段的「选项对比」表（B′ 采纳；A 消费侧过滤 / B XDG 仓外 / C 排除 `.rddf/state/**` / D `.gitignore` 四项否决）；**只改落点**，不动三判据、不动 `delegate` 的 A/U 定义 |
| **P 只留痕：外部提交可观测性（SU 2026-12-19，本文推荐）** | ✅ 采纳 | 详见 **SU 2026-12-19** 段：reflog×观测差分（未观测提交）+ HEAD 离线子集红两项 advisory 留痕；零阻断、复用既有落点、不进工作树 |
| **Q `.githooks/pre-commit` 硬门（候选 3）** | ❌ 否决（另案） | 详见 **SU 2026-12-19** 段的选项对比表（C 行）：advisory → blocking 的决策反转；须另开 SU 由用户签批 |
| **R 只做 HEAD 离线子集红（候选 2 单独）** | ❌ 否决 | 详见 **SU 2026-12-19** 段的选项对比表（B 行）：不答「谁绕过了工具层」 |
| **S 全量 reflog 差分（无基线 / 宽限）** | ❌ 否决 | 详见 **SU 2026-12-19** 段的选项对比表（E 行）：首跑洪水 + race 误报 |

## 后果 / 代价

**正面**
- commit 审批**可判定**：同一状态 ⇒ 同一结论（红必红、绿必绿），可写变红演练。
- 非交互路径（后端 / `opencode run`）**恢复提交能力**（当前为零）。
- `git -c … commit` / `GIT_AUTHOR_NAME=x git commit` 的**顶层**盲区闭合（D5② 降级）。
- 「角色 ⇒ 提交写集」有了**工具层执行点**（此前是 prompt-only，登记于 `docs/CHANGELOG.md:47-48`）。

**负面 / 代价**
- **门禁本身可能有假红 / 漏判** ⇒ 必须配层 1b 用例 + 变红演练（改实现 ⇒ 用例必红）。
- 每次 commit 跑一遍声明的验证命令（本仓 2026-12-09 实测：常态 `bun test tests/` ≈ 87s；并行历史查询的负载尖峰 ≈ 569s ⇒ `timeout_ms` 调至 900000，留 ~1.58× 尖峰余量）；**超时按「验证未命中」处理 ⇒ 拒绝所有提交（fail-closed）** ⇒ 验证命令超长应分文件。
- **声明文件需维护**（`verify_commands` + tracked + 守卫逐条相等）⇒ 漏改 ⇒ 门禁变弱 ⇒ 守卫先红。
- 语义类缺陷（措辞、治理面漂移、设计错误）验证命令覆盖不到 ⇒ 只能靠评审与验收 ⇒ **不豁免 push** 的人工确认。
- 取代了 `ADR-role-aware-permissions.md:43` 的执行点表述 ⇒ 父篇须记**修订指针**（避免两份真源）。
- **Rev 3：词值还原会波及全部判定**（命令词定位 / 子命令解析 / 提交形态闭口 / D4 的 `detectForcePush` / D5⑪ 的 `mentionsCommitOrForcePush` —— 五处共用同一 tokenizer）⇒ 改动**必须**配全量回归（`bun test tests/`）+ V18 的变红演练；还原只改**词值**，不改 `quoted` / `leadingQuote` 标记（否则形态闭口的判定依据被动摇）。

**回滚路径（三步，**不可只退一半**）**

> ⚠ **形态约束（2026-11-20 隔离副本演练实测，`.rddf/reviews/commit-gate-rollback-drill.md`）**：
> 步骤 1 / 2 一律**逐条 / 逐段**改，**不得**用 `git checkout <旧提交> -- <文件>` 整文件还原
> （会把门禁之后的**无关变更**一起回退：模型清单 / 能力面块 / 技能清单 / `plan-worker` 等 agent ⇒ 实测 11 红）；
> 且 `opencode.jsonc` 在本仓是**符号链接** ⇒ 还原**链接**静默无效，要改的是目标文件 `opencode.jsonc.opencode-go`。

1. `opencode.jsonc.opencode-go`（**符号链接的目标文件**）：build shell 的 `git commit` / `git commit *` ⇒ 改回 `ask`；force-push **8 条** deny 移除（Rev 1 + Rev 2 同批，恢复原状）。**只改这几行**，不整文件还原。
2. `prompts/build.md`（§输出 的 commit 两条 ⇒ 旧的「不要主动 commit —— 等用户确认」一条；点名条款；角色矩阵 `builder` 行；rdd-* 增强层 commit 契约；`capability:build` 机读块 ⇒ `allow-ask`；`no-role` 行的「提交面亦受写集约束」）+ `docs/MULTI-AGENT-DESIGN.md`（§3.4 / §2.6 / §4.4.1 / §4.4.3）**以及同一批措辞的其它投影**（`lib/delegate-core.ts` 后端 brief 第 3 条 / `docs/dual-session-delegation.md` / 父篇 ADR 的 `:43` 与修订行 / `tests/role-exemptions.test.ts` 的 D5② 头注释）⇒ **逐段**改回原措辞。⚠ `MAD §2.8.8`（D9 索引段）**保留** —— 本 ADR 保留 ⇒ 三处登记仍成立；⚠ `MAD §3.4` 的 **D9⑯ 指针行保留** —— 载体用例的 AC5 以「§2.8.8 之外仍提到 D9⑯」为前提（删 ⇒ 该用例红）。
3. 删除或停用 **9 件**（缺一件 ⇒ `bun test` 因 import 失败 / 悬空载体而红）：`plugins/commit-gate.ts`、`lib/commit-gate.ts`、`lib/push-gate.ts`（插件 import 它）、`lib/commit-gate-doctor.ts`（承 D9② 的检测面）、`scripts/commit-gate-doctor.ts`、`tests/commit-gate-doctor.test.ts`、`tests/commit-gate-plugin.test.ts`、以及两个**引用 lib 的老单测** `tests/commit-gate.test.ts` / `tests/push-gate.test.ts`。
   **同批复原守卫期望**（`tests/config-guards.test.ts` —— ⚠ 这一块**横跨三步的回退对象**：它能断言的是步骤 2 的措辞与步骤 1 的档位 ⇒ 随**整批**同改，不是只跟步骤 3 的删文件走）：「新增文件闸门」EXPECTED 移除 3 项（`commit-gate.ts` / `push-gate.ts` / `commit-gate-doctor.ts`）；移除「治理面落点完整性」守卫整块（它断言的正是 build.md / MAD 的门禁措辞）；「`git commit *` ⇒ `allow`」一条改回 `ask`。
   ⚠ **保留** `tests/commit-gate-d9-registration.test.ts`（= **V10 的机械载体**；本 ADR 保留 ⇒ 三处登记守卫仍成立；删它会让「V10 载体存在」断言红 —— 实测）。
   ⚠ **保留** `.rddf/commit-gate.json`（本仓门禁声明）：插件退役后 `readDeclaration` 不再被调用 ⇒ **惰性无害**；而 `tests/config-guards.test.ts` 有一条守卫仍断言它**存在**且 `verify_commands` 逐条相等 ⇒ **删它必须同批改那条守卫**（演练 C 的绿**未覆盖**该分支 ⇒ 属未实测路径，本批不纳入）。

**可执行真源**：`.rddf/rollback/commit-gate.json` —— `bun scripts/rollback-drill.ts .rddf/rollback/commit-gate.json` 在**隔离 clone** 里执行上述三步（`delete` 9 件 + `edits` 29 条），再跑声明的验证命令（V12 的机械载体；清单漂移 ⇒ `find` 不唯一 ⇒ 立即红）。

**回滚 ≠ 彻底删除**：本路径退役的是**机制、配置档位与执行点措辞**，**不是决策记录本身**（本文与其 D9 表保留）。因此保留项都是「本文保留」的**连带投影**，行为上惰性 —— 声明文件不再被读取、V10 载体只断言登记存在、`MAD §2.8.8` 只做索引、`§3.4` 的 D9⑯ 指针只是指回本文。它们不构成「半吊子退役」，但也不得被当作「机制仍生效」的证据。

**实测（2026-11-20，隔离副本）**：① 手工演练（7 次实验，`.rddf/reviews/commit-gate-rollback-drill.md`）证明按「9 件 + 守卫期望同批 + 保留声明」执行 ⇒ `783 pass / 0 fail`（**步骤 3 的清单可执行**）。
② 步骤 1 / 2 已**清单化**并随步骤 3 **同批**在隔离副本执行：`bun scripts/rollback-drill.ts .rddf/rollback/commit-gate.json` ⇒ **PASS**（`bun test tests/` **809 pass / 0 fail**；`bash scripts/check-upstream-anchors.sh` **29/29**）；`--keep` 检视副本 ⇒ 9 件机制文件已删、保留项（V10 载体 / 门禁声明）仍在 ⇒ **三步同批可执行**（V12）。
③ 步骤 1/2 的逐段清单由 drill 的「`find` 恰好 1 次」判据兜住 —— 措辞一改就红，不会静默变 no-op。
⚠ **只退一半 ⇒ 复现 v2.44**（`docs/CHANGELOG.md:41-42`）：若只把配置改回 `ask`、而 §输出仍写「commit 由验证门决定」⇒ prompt 与权限层**互相矛盾**，模型信更具体的配置 ⇒ 行为退化成「不 commit」（与原状语义相近，但文档不一致 ⇒ 守卫会红）。
⇒ 回滚必须**三步同批**完成，并跑 `bun test tests/` + `check-upstream-anchors.sh`。

**SU 2026-11-27（D10）新增后果**
- **正**：有存量红的仓也能声明门禁 ⇒ 门禁覆盖面扩大；放行是**显式登记**⇒ 审计链完整（谁登记、登记了什么）。
- **负**：baseline 是**显式放行**的登记 ⇒ 登记不严谨就会放过真回归 ⇒ 单调性守卫（V24）+ 可清理提示是**配套**，不是可选项。
- **风险 ①（误拒方向）**：命中判定依赖**输出文本**子串匹配 ⇒ 工具输出格式变化可能导致「命中不到」⇒ 退回「照旧拒」（方向安全，但会误拒 ⇒ 需人工更新 `match`）。
- **风险 ②（误命中方向 · 更危险）**：`match` 过宽 ⇒ **新失败的输出仍含该子串** ⇒ commit 路径**放过真回归**（例：`match: "3 fail"`，失败数 3 → 13 后输出 `"13 fail"` **仍含** `"3 fail"`）⇒ 缓解 = `match` **特异性守卫**（≥8 字、非纯数字/通用词）+ 巡检层按**失败标识/计数**做**集合比对**（不复用子串语义 ⇒ 失败数膨胀会被发现）。
- **风险 ③（机制在、没人跑）**：**若 fail-closed 未落实** ⇒ 巡检层缺席 ⇒ 「防增」无人执行 ⇒ baseline 只增不减 ⇒ 真回归被放过；⇒ 缓解 = **巡检载体必须存在**（缺席 ⇒ `known_failures` 字段无效 ⇒ 退回 D2① 硬门）+ commit 时存在性/绑定检查（D10② 三条硬约束）。⚠ 修复后的口径：**「防增」归声明内容守卫**（非巡检）；巡检缺席时 baseline 根本不适用（字段无效 ⇒ 硬门），故该风险只在「fail-closed 未落地」时成立。

**风险**
- 门禁依赖插件与声明 ⇒ 任一缺席 ⇒ 静默无门禁（D9①②④）⇒ 层 2 真宿主验 + 守卫 + **在场性体检**（doctor 检出「静默」本身；⚠ **检测 ≠ 拦截**）。
- 角色写集判据（③）依赖 `ROLE_WRITE_POLICY` 语义 ⇒ 某角色写集被改宽 ⇒ 其可提交范围随之变宽（单一真源 ⇒ 一处改动两处生效；既是优点也是耦合点）。

## Verification（可勾选验收判据，前瞻）

> 形态：层 1a 静态契约（配置档位 + 治理面措辞）/ 层 1b 纯逻辑单测（门禁判定）/ 层 2（真宿主）。
> ⚠ **关键判据必须配变红演练**（立项后写入 change 的 `design.md`；本文直接内联各条的突变动作）。

- [x] **V1 档位**：`build` 的 `git commit` / `git commit *` = `allow`；`git push *` = `ask`；force-push **8 条**（D4 定义，含 `+refspec` / `--mirror`）= `deny`。**变红**：把 `git commit *` 改回 `ask` ⇒ V1 红；少写 Rev 2 的四条 ⇒ V1 红（否则 D9⑬ 在 config 层仍开着）。
- [ ] **V2 验证红 ⇒ 硬拒**：Tool.Error 含失败命令 + 输出尾部；不得静默放行。**变红**：门禁改成恒放行 ⇒ V2 红。
- [ ] **V3 暂存内容越角色写集 ⇒ 硬拒**：错误指名角色 + 越界文件。**变红**：去掉 ③ ⇒ V3 红。
- [ ] **V4 暂存区为空 ⇒ 硬拒**；`git diff --cached --quiet` 退出码 ≥2（判定失败）⇒ **亦拒**。**变红**：把退出码 ≥2 当放行 ⇒ V4 红。
- [ ] **V5 无声明仓库 ⇒ 放行**（其它仓库零影响）。**变红**：无声明时改为拒绝 ⇒ V5 红。
- [ ] **V6 命令识别**：`git commit` / `git -c k=v commit` / `GIT_AUTHOR_NAME=x git commit` / `git commit --no-verify` / `git --namespace ns commit` 被识别为 commit **且放行**；`git -C dir commit` / `git --git-dir=<dir> commit`（分离值与等号两形态）/ `GIT_DIR=… git commit` / `sudo git commit` / `timeout 10 git commit` 被识别为 commit **且拒**（D5⑩）；**且** `git commit-tree` / `git log --grep commit` / `git config commit.gpgsign` **不**被误伤；**有子命令候选却解析不出 ⇒ 拒**（不静默放行）；**有参数但只含全局选项**（`git --version` / `git --exec-path` 一类只读命令）⇒ **不是 commit**；**裸 `git` 保持拒**（既有行为）。**变红**：只认 `git commit ` 前缀 ⇒ V6 红；去掉 fail-closed 兜底 ⇒ V6 红；把 `git -C dir commit` 当放行 ⇒ V6 红。
- [ ] **V7 提交形态闭口 + 单独成段 + 命令替换**：
  - 提交形态：`-a` / `--only` / `-o` / `--include` / `-i` / `--pathspec-from-file` / **位置 pathspec**（`git commit <path>` / `git commit -- <path>`）⇒ **拒**；
  - **任一段是 commit 且段数 > 1**（`&&` / `||` / `;` / `|` / `&` / **换行**）⇒ **拒** —— 含 `git add -A && git commit`、`git commit …; git push --force …`、`git commit …; cat .env`、`git commit … | tee x`、`cd /other && git commit`、`git commit -m x` 换行再接 `git push --force`；
  - **命令替换**（`$(…)` / 反引号 / `<(` `>(`，单引号外）⇒ **拒**；
  - **重定向**（`> /dev/null 2>&1` / `2>/dev/null`，含 fd 前缀）与**子 shell 前缀**（`(git commit …)`）⇒ **放行**。

  **变红**：放行 `-a` ⇒ V7 红；放行位置 pathspec ⇒ V7 红；放行 `git commit …; git push --force …` ⇒ V7 红；放行 `git commit -m "$(…)"` ⇒ V7 红；放行 `git commit …; cat .env` ⇒ V7 红。
- [ ] **V8 后端会话同样受门禁**（后端按其 `role_class` 的写集判）。
- [ ] **V9 治理面逐点清单 20 点全部命中**（内容锚点核对）+ 能力面投影块同步（否则投影守卫判红）。**变红**：把 `MAD §2.8.7 D5②` 措辞改回「不在范围」⇒ V9 红。
- [ ] **V10 免宣称十九项三处登记**（AC + 测试注释 + 主题文档）+ D5② 旧措辞三处同批改 + 父篇 `:43` / 修订行已落改。**变红**：删掉任一处登记 ⇒ V10 红。
  **机械载体** = `tests/commit-gate-d9-registration.test.ts`：期望集**从本文 D9 表派生**（不写死）+ 区段作用域（只认行首标题 / JSDoc 头 / §2.8.8）+ 行形态与**标题保真** + 按面唯一性 + **「本文加第 ⑰ 行而未登记 ⇒ 必红」的判别力用例**；证据包 = `.rddf/reviews/commit-gate-d9-registration-mutations.md`。✅ **本项的第二子句（D5② 旧措辞三处同批改）已闭合**（2026-11-18）：`openspec/changes/role-aware-permissions/proposal.md`（2026-11-19 起归档于 `openspec/changes/archive/2026-11-19-role-aware-permissions/`）的 D5② 行已同步为「已由本文 D5 部分闭合」措辞（与本主题文档 §2.8.7、`tests/role-exemptions.test.ts` 的文件头**三处同措辞**）。
- [ ] **V11 层 2**：真宿主触发 `git commit`（验证红）⇒ 观察到受控 Tool.Error；绿侧在**一次性临时 worktree** 里验（不污染本仓）⇒ 观察到放行；**并**实测 force-push 八条 `deny` 规则（Rev 1 四形态 + Rev 2 四形态）命中、`git push origin main` 仍 `ask`、saved approval 与 config `deny` 的优先级。
- [x] **V12 回滚路径可执行**：三步回滚后 `bun test tests/` 绿 + anchors 绿 + 文档与配置一致。
  **证据（2026-11-20）**：清单 = `.rddf/rollback/commit-gate.json`（`delete` 9 件 + `edits` 29 条，其中**步骤 1/2** = 25 条逐段回退）⇒ `bun scripts/rollback-drill.ts .rddf/rollback/commit-gate.json` **PASS**（隔离 clone：`bun test tests/` **809 pass / 0 fail**；`check-upstream-anchors.sh` **29/29** —— 后者校验的是**上游源码**语义锚点，与本仓回滚无关，此处仅记「同批复跑」）。「文档与配置一致」= **1 个仍然活着的守卫**（AC23：`capability:build` 机读块 == 配置投影）+ **3 项由清单同批编辑达成的结构自洽**（MAD 与 `role-exemptions` 的 D5② 同措辞 / 版本摘要行移除 / 落点完整性块移除）⇒ 后者是**编辑动作**，不是机械判据。
  ⚠ **未覆盖（如实登记）**：drill 基于 **HEAD**（`git clone` 只含已提交内容）⇒ 未提交改动不参与；「文档与配置一致」是**结构性**判据（守卫 + `find` 唯一性），不证明语义正确。
  **证据（2026-11-28，D10 baseline 实现落地后补登 · V20–V25 组级说明）**：实现载体 = `openspec/changes/archive/2026-11-28-commit-gate-baseline-known-failures/`；验收报告 = `.rddf/reviews/commit-gate-baseline-known-failures-verify.md`；门 = `bun test tests/` ⇒ **1377 pass / 0 fail**（**归档前**实测：`openspec validate commit-gate-baseline-known-failures --strict` ⇒ valid —— change 已归档 ⇒ 该 change-id 形式不再解析，故此处记归档前的可复现形式）；回滚面（AC8）= 四步顺序实测完成（commit `4cbf5c0` → 隔离副本演练 → 回填 `last_drill` → 再 commit `973b451`）。

  **逐条证据映射**（V ↔ AC ↔ 用例 / 变异）：

  | V | AC | 用例 / 变异 | 覆盖强度 |
  |---|---|---|---|
  | V20 | AC1 | `tests/commit-gate-baseline.test.ts`：命中 ⇒ `matched: true` + `pattern` | 逻辑层**直接**；**接线层间接**（见下方未覆盖登记） |
  | V21 | AC1② | 同文件「未命中 ⇒ 拒」 | 直接 |
  | V22 | AC2 | 同文件「无 `known_failures` ⇒ 行为不变」 | 直接 |
  | V23 | AC3 | 同文件（无效条目 / 特异性 / 超时按未命中 / 不豁免 D2②③ / 畸形声明兜底） | 直接；⚠ **「不匹配也放行」的变红子句未实测** |
  | V24① | AC5 | `tests/commit-gate-baseline-doctor.test.ts`（膨胀必被发现 + 可清理 + 防增守卫） | 直接；⚠ **「去掉 ⊆ 断言」的变红子句未实测**（实测的是「复用子串」「去数字边界」） |
  | V24② | AC5 | `tests/config-guards.test.ts` + `tests/fixtures/commit-gate-known-failures.expected.json` | 直接；⚠ **「只实现 ⊆ 而不做声明内容守卫」的变红子句未实测** |
  | V25① | AC4 | `tests/commit-gate-baseline.test.ts`（巡检缺席 ⇒ 字段无效；**注入层**事实） | 逻辑层**直接**；**接线层间接**（见下） |
  | V25② | AC6 | `tests/commit-gate-d9-registration.test.ts`（D9⑰ 四面齐备；删 ADR 行 ⇒ 计数 16≠17 ⇒ 红） | 直接 |
  | 判别力 | AC7 | 7 条变异逐条实测必红（恒放行 / 不留痕 / 无条目当命中 / 去特异性 / 超时当命中 / 巡检复用子串 / 巡检缺席仍放行） | 直接 |

  **⚠ 未覆盖（如实登记，同 V12 的写法）**：① **接线层已补用例（2026-11-28）** —— 新增 `tests/commit-gate-plugin-baseline.test.ts`（真实 git 仓 + 直接 import 插件）：命中放行 + notice 串格式 + 账本落盘 / 未命中仍拒 / 巡检缺席三态（缺 `inspection` / carrier 未 tracked / carrier 是 symlink）/ 条目绑定巡检命令 ⇒ **V20(b) 与 V25① 的执行点由间接覆盖转为直接覆盖**；同批修掉一处接线层缺口（`evaluateCommitGate` 的拒绝分支不回传 `notices` ⇒ 拒绝路径上的 notice 一条不落账本 ⇒ 「声明不可用」只有抛错没有留痕）⇒ 四条拒绝分支一律回传 `notices`。② AC7②「不留痕 ⇒ 红」的变异**已落到插件层**：接线层用例断言账本里确有 `baseline 命中: <argv> / match=<pattern>` 一行 ⇒ 不留痕即红。
- [x] **V20 baseline 命中 ⇒ 放行**：声明带 `known_failures` 且该命令失败、输出含 `match` ⇒ 放行，且门禁输出一行**非抛错**留痕（`baseline 命中: <command> / match=<…>` ⇒ 运行时可区分「真绿」与「baseline 命中」）。**变红**：命中即拒 ⇒ V20 红；命中但**不留痕** ⇒ V20 红。
- [x] **V21 未命中仍拒**：失败但输出**不含** `match` ⇒ 拒（错误仍指名失败命令 + 输出尾部）。**变红**：未命中也放行 ⇒ V21 红。
- [x] **V22 默认不变**：**无** `known_failures` 的声明 ⇒ 行为与 SU 前**逐字相同**（任一非 0 ⇒ 拒）。**变红**：把「无条目」当命中 ⇒ V22 红。
- [x] **V23 绑定与边界**：`known_failures.command` 与 `verify_commands` 任一条**不逐字相等** ⇒ 该条目**无效**（不放行）；baseline **不豁免** D2②（暂存区为空）/ D2③（越写集）。**变红**：不匹配也放行 ⇒ V23 红。
- [x] **V24 单调性巡检（两条独立判据）**：① **防腐坏**：巡检层断言 `known_failures` ⊆ 实际失败集合；不再命中的条目 ⇒ 「可清理」提示。**变红**：去掉 ⊆ 断言 ⇒ V24① 红。② **防增长**：**声明内容守卫**逐项相等断言 `known_failures` 清单（改清单 ⇒ 守卫红）；使用方仓由巡检载体承担同职。**变红**：只实现 ⊆ 而不做声明内容守卫 ⇒ V24② 红（⚠ 只实现 ⊆ 时，「制造新失败 + 登记对应条目」仍能通过 ⇒ 「不能增」落空）。
- [x] **V25 巡检存在性与 D9⑰ 登记义务**：① 声明含 `known_failures` ⇒ 巡检载体**必须存在**（守卫断言）⇒ **baseline 绑定巡检守卫 command ⇒ 红**（否则该守卫的失败输出会被自己命中吞掉 ⇒「缺席」永远不可见）；**巡检守卫与其它 `verify_command` 共享合并输出 ⇒ 红**（吞没机理的专属钉；否则另案把巡检守卫并进其它命令时各条 V 判据均不会红）；**巡检缺席 ⇒ `known_failures` 字段无效 ⇒ 退回 D2① 硬门**（不是「声明作废 ⇒ 放行」）。② **实现另案**落地时，本 SU 的 D10③′ 面登记为 **D9⑰**（ADR 表（真源）+ 三处载体同批）⇒ 未登记 ⇒ 守卫红。**变红**：把「巡检缺席」做成「字段无效」以外的处理（⇒ 仍放行）⇒ V25 红；另案落地而 D9⑰ 未四面登记 ⇒ V25 红。


- [x] **V13 heredoc 跨行引号 ⇒ 不得漏判**：`bash -c "line1\n<<'EOF'\n" ; git commit -m x` ⇒ **拒**（理由应为「单独成段」/解释器闭口，**不是**「暂存区为空」）。**变红**：退回逐行 `stripHeredocs` ⇒ V13 红。
- [x] **V14 heredoc 正文仍是数据 ⇒ 不得误拒**：`git commit -F - <<'MSG' … MSG` ⇒ **放行**；标记行尾部保留（`… <<'MSG'` 之后的 `&& …` 仍参与判定）；正文含 `git commit` 且段首 `bash x.sh` ⇒ **不拦**。**变红**：不剥离正文 ⇒ V14 红。
- [x] **V15 跨行引号合法提交 ⇒ 放行**：`git commit -m "a\nb"` ⇒ 放行；`"bash" -c …`（引号包住的解释器名）⇒ 仍拒。
- [x] **V16 强推形状 + 反向判据**：`git push origin +main` / `+a:b` / `--mirror` / `--mirro`（长选项缩写）/ `"+main"` / `"--force"`（带引号）/ `bash -c "git push -uf origin main"` ⇒ **拒**；`git push -o +ci origin main` / `bash -c "git push -o +ci origin main"` / `--no-force-with-lease` / `--tags` / `-u origin main` / `origin main` ⇒ **放行**。**变红**：删掉「带值选项跳过」⇒ V16 红（`-o +ci` 被误拒）；删掉 `+refspec` 分支 / 改回精确名匹配 / 保留 `if (t.quoted) continue` ⇒ V16 红。
- [x] **V17 层 2 归因**：`git push origin +main` 在真宿主上被拒时，**记录是哪一层**（宿主权限错 / `push-gate:` 文案），并如实写进报告 —— 不得把「工具层命中」写成「config 生效」。
  **实测结论（2026-11-18）**：`git push origin +main` ⇒ **宿主 `permission.rejected`**（⇒ **config 层**的 `git push * +*` 生效）；
  `git push "+main"` ⇒ 宿主放行、**工具层** `push-gate:` 拒（⇒ 带引号形态**只有**工具层能拦）。
- [x] **V18 命令词的引用 / 转义还原**：`"git" commit -m x` / `g\it commit -m x` / `$'git' commit -m x` / `$"git" commit -m x` / `git c\ommit -m x` ⇒ **被识别为 commit**（不得漏判）；⚠ `$'\x67it' commit -m x`（转义序列表）**不在**本判据内 ⇒ 登记 D9⑮；`git commit -m 'a\b'` / `git commit -m "a\\b"` ⇒ 放行；`echo a\ b` ⇒ 仍是**一个** token（还原不得把词切开）；
⚠ `git\ commit -m x`（转义**空格** ⇒ 词值是 `git commit`，bash **不执行**）⇒ **不得**被识别为 commit（单段无子命令）——
防「先按空白切词、再逐词剥转义」这类潦草实现。**变红**：还原逻辑删掉 / 只做引号不做转义 ⇒ V18 红；按空白先切词再剥转义 ⇒ V18 红。
- [x] **V19 门禁在场性体检**（2026-11-20 补，承 D9②）：`bun scripts/commit-gate-doctor.ts` ⇒ 宿主里 `commit-gate` 为 `active` ⇒ **PASS**（退出码 0）；插件 `failed` 或从宿主插件列表里缺失 ⇒ **FAIL**（退出码 1，**红**）；宿主不可达 ⇒ **SKIP**（退出码 2，**不算失败**、不可判定 ≠ 健康）。**变红**：把 `evaluateLiveness` 的 `failed` 分支改成恒 `pass` ⇒ V19 红；把插件从宿主插件列表里摘掉 ⇒ V19 红；把 `skip` 当 `pass` 上报 ⇒ V19 红。
  **实测结论（2026-11-20）**：`bun scripts/commit-gate-doctor.ts` ⇒ PASS（退出码 0，宿主里 `commit-gate` = `active`）；替身 CLI 喂三种宿主状态 ⇒ `active` → 0 / `failed` → 1 / 不可达 → 2（机械载体 `tests/commit-gate-doctor.test.ts`）。

- [x] **V26 未声明仓的留痕不得进入交付证据面**：
  ① 本轮**不创建、不追加**旧工作树路径 `.rddf/state/commit-gate-notices.jsonl`（**不是**「文件不存在」——
     历史旧账本不迁移、不删除 ⇒ 前置态矩阵**四种都测**：**无遗留文件** / **未跟踪且已存在** /
     **已跟踪且干净** / **已跟踪且委托前已 dirty**）。⚠ dirty 态是**最易漏的**：它被 `beforeSet` 过滤 ⇒
     ②⑤ 都会**全绿而留痕仍写旧位置** ⇒ 该态须**直接比对旧文件追加前后字节不变**，并断言本轮 notice
     **确实出现在 `noticeLedgerPath(workRoot)`**；
  ② 对 `noticeLedgerPath(workRoot)` 的**实际解析结果**与旧路径，断言 `changed_files` / `changed_files_unattributed`
     / `out_of_scope_files` 三类字段均不含、`artifacts` 不被抬高。⚠ **归一口径（否则空判）**：三类字段的条目是**仓相对路径**，
     而 `noticeLedgerPath(workRoot)` 是**绝对路径** ⇒ 断言前须把每条 entry `path.resolve(workRoot, entry)` **再比较**
     （并同时断言 `path.relative(workRoot, ledger)` 的结果**不在该仓 `git status` 的可见集合**内）⇒ 不得只做路径字符串包含判断；
  ③ scope=`src` 时，后端直写**旧工作树路径**的**未提交**与**已提交**两例都必须进 `out_of_scope_files`
     （走真实 delegate + observer 链路 ⇒ 防「用消费侧路径黑名单替代本决策」）；
  ④ linked worktree 与主仓**共享同一账本**（`--git-common-dir` 口径），且 `git worktree prune` 后仍可读；
  ⑤ 零交付用例覆盖**两种前置态**（首次创建 / 已跟踪干净账本）：都必须 `no_work_evidence=true` /
     `outcome=unverified`（不得被留痕洗绿）；
  ⑥ **不变式的机判**：对 `noticeLedgerPath(workRoot)` 断言 `path.relative(workRoot, ledger)` **不在该仓 `git status`
     的可见集合**内（含 symlink / `--separate-git-dir` / `GIT_DIR` 指仓内等布局）—— **以真实 `git status` 为准**，
     不得只用路径字符串前缀判断；若不满足 ⇒ 实现须**静默不写**（而非降级写工作树），本条判为**红**。
  **变红**：把留痕写回工作树 ⇒ ① 红；在消费侧过滤该路径 ⇒ ③ 红；改用 `--absolute-git-dir` ⇒ ④ 红；
  只按字面旧路径排除 ⇒ ②/⑥ 红。⚠ **无 change 映射**（实现另案立项后回填）。
  **✅ 已验（2026-12-13，六项逐条补齐后）**：
  **①–⑥ 全部有机判证据**（④ 为**夹具级**；⑤ 含**两种**前置态；⑥ 以**真实 `git status`** 判定可见性）。
  - **已验部分**：**夹具级** `tests/commit-gate-undeclared-trace.test.ts` **14 例**（四种前置态 / linked worktree
    共享 + `worktree prune` 后仍可读 / 非 git 目录静默不写 / **⑥ 的三个落点布局**：标准布局、`.git` 指向仓外的
    symlink、`--separate-git-dir` 指仓内）**+ delegate 级** `tests/delegate-commit-gate-ledger.test.ts`
    **5 例 = ②×1 + ③×2 + ⑤×2**（**④ 仅夹具级覆盖**）⇒ **V26 相关合计 19 例全绿**；另有
    `tests/commit-gate-plugin-baseline.test.ts` **6 例**（**V20–V25 的回归面**）仍绿，但**不计入** V26 的证据；
    **真实链路复验 9/9 PASS**（`rg7d`：工作树内无旧留痕、
    新留痕落在 `<common-dir>/info/`、`out_of_scope_files == []`、`artifacts == 1`）。
    **判别力反证**（针对 ②⑤）：临时把落点改回旧路径 ⇒ 该两例**变红**（还原后全绿）。
    **证据**：`.rddf/reviews/commit-gate-ledger-location-verify.md`。
  - **⑤ 已补齐**（2026-12-13）：「首次创建」**与**「已跟踪干净账本」**两种**前置态的零交付 delegate 例
    ⇒ 后者额外断言**旧账本字节不变**（门禁不再写它 ⇒ 不进工作树差集 ⇒ 不抬高 `artifacts`）。
  - **⑥ 已补齐，且实现已修正**（2026-12-13）：落点面新增**三个布局夹具**（标准布局 / `.git` 指向仓外的
    symlink / `--separate-git-dir` 指仓内）⇒ 可见性**以真实 `git status --porcelain -uall` 判定**；
    实现侧 `ledgerVisibleToGit`（`lib/commit-gate.ts`）已从**布局启发式**（`gitDir !== top/.git`）改为
    **git 事实**（标准 `.git` 的特殊排除 + `git check-ignore --no-index` 的真实 ignore 规则）
    ⇒ ⚠ 原启发式在 `GIT_COMMON_DIR` / `commondir` / `--separate-git-dir` 指仓内时会**误判为不可见**
    ⇒ 已消除。**判别力反证**：临时把落点改回旧工作树路径 ⇒ ②⑤×2 与 ⑥ 的 symlink 用例**变红**（还原后全绿）。
  - **仍开放（控制面状态 = D5 矩阵 **8 项 ③ 的全表摘录**）**：`role.json` 反向布局场景 / `.tmp-*` 残留 /
    旧版写旧戳 / 旧戳删除 / `beforeSet` 漏报 / 扩展期旧位置写 / 非标准布局 fallback /
    `pair.json`·`ledger.jsonl`·`role-claims.json` 开放写入 ⇒ 全表见
    `docs/adr/ADR-host-control-state-evidence-isolation.md` 的 D5 矩阵（此处即该矩阵 8 行 ③ 的**全表**）。

  **证据（2026-12-21，external-commit-observability 归档批 · V27–V30 组级说明）**：实现载体 = `openspec/changes/archive/2026-12-21-external-commit-observability/`；验收报告 = `.rddf/reviews/external-commit-observability-verify.md`（25/25 AC pass，verdict cache 锚 `23f8f48`）；门 = `bun test tests/`（合并态 **1970 pass / 1 skip / 0 fail**）+ `check-upstream-anchors.sh` **31/31** + `bun scripts/rollback-drill.ts .rddf/rollback/commit-gate.json` **PASS**。V27 ↔ AC4（AC-22）；V28 ↔ AC1（AC-1..AC-13）；V29 ↔ AC2（AC-14..AC-20）；V30 ↔ AC3（AC-21）。

- [x] **V27 D9⑲ 登记义务与回滚面**（SU 2026-12-19）：实现另案落地时 —— 四面登记新增 D9⑲（外部提交不在门禁内；缓解 = 未观测提交 + HEAD 离线子集红），`.rddf/rollback/commit-gate.json` 同批重算（含 `Status` 行锚点回填 SU 标记）+ 隔离副本 drill；新落点不得落工作树（沿用 V26⑥ 的真实 `git status` 判法）。**变红**：另案落地而 D9⑲ 未四面登记 / 清单未同步 / 新落点可见于 `git status`。
- [x] **V28 外部提交检测（未观测提交）**（SU 2026-12-19）：① 正例：声明仓构造一次绕过工具层的提交（无 observation）⇒ 账本恰好一行可解析记录（kind / sha / 时间 / worktree / 原因），`git status --porcelain` 前后一致、无新文件落工作树、HEAD / index 不变。② 负例（时序）：observation 在宽限窗口内迟到 ⇒ 不误报（注入时钟，不真 sleep）；宽限时点取 **reflog 条目时间戳**（`GIT_COMMITTER_DATE` 伪造 `%ct` 不得翻转判定）。③ 首跑不洪水 + 水位：预置 N 条历史 reflog ⇒ 首跑只写一行基线、历史条目零逐条通知；紧随的新外部提交恰报一次；进度行推进后不再重扫基线；重跑幂等；水位丢失不得当已扫。④ 尾部提交 + 单飞交接：**单发外部提交后无后续提交** ⇒ 当轮后台排空把它落账（不依赖「下次提交」）；**C1 起 worker，C2 在 grace / 检查窗口内落地且随后无 C3** ⇒ 水位不得越过 C2，C2 最终必落账（含 Decision 2 快速返回 + C2 在初始 grace 等待期内落地 ⇒ 必须补等剩余 grace 再退出，不得清标记走人）；**最终扫描与放锁之间落地的提交有接管者**（按 worktree 键控的 pending 标记 / 有上限等待）。⑤ 零阻断 + 接线：检测脚本缺失 / 抛错 / 账本不可写 ⇒ `post-commit` 仍 exit 0、`git commit` 退出码不受影响；同步段不调验证子进程且预算 < 500ms；**`e2e-runtime.sh` 缺失 / 不可执行时检测仍执行**。⑥ worktree：linked worktree 共享账本、观测桶按该 worktree 的 `workRoot` 哈希（复用 resolver）；基线 / 水位行带 worktree 标识。⑦ 谓词：`rebase (start): checkout <base>` 之类纯移动条目**不**算未观测提交（共享 `isCommitCreatingReflogEntry` 判别夹具）。**变红**：全量朴素扫描 ⇒ ③ 红；水位推进到 HEAD 吞掉 grace 内条目 ⇒ ③/④ 红；无宽限 / 用 `%ct` ⇒ ② 红；检测接阻断 ⇒ ⑤ 红；剪掉纯移动过滤 ⇒ ⑦ 红。
- [x] **V29 HEAD 离线子集红**（SU 2026-12-19）：① 正例：HEAD 提交引用未核验模型 / 摘要不符 ⇒ 通知含 sha + 子集项 + 退出码；**同仓工作树修绿而 HEAD 仍红 ⇒ 仍判红**（证明读的是 HEAD tree）；HEAD 绿而工作树脏 ⇒ 不判红。② 不可判定 ≠ 绿：`model-catalog-check` exit 3 / `check-upstream-anchors.sh --require-src` 缺上游源码（exit 3）⇒ 记 `undetermined` 一行，不得记绿；**未列出的非 0 退出码 / 信号退出同样归 `undetermined`**。③ 同一 `(kind, sha, check)` 至多一行；重跑幂等。④ 单飞：重叠触发不堆后台进程；后台判**提交时捕获的 sha**（醒来 HEAD 已变 ⇒ 仍判原 sha）；物化用 `git archive`（不写 `.git/worktrees/`）且清 `GIT_DIR` 等继承 env。**变红**：读工作树而非 HEAD tree ⇒ ① 红；SKIP 当绿 ⇒ ② 红。
- [x] **V30 advisory 形态锁**（SU 2026-12-19）：`.githooks/pre-commit` 不得引入 commit-gate 阻断；`.githooks/post-commit` 全部路径 exit 0；检测结果不接任何拒绝 / 失败分支；无运行时关闭 / 抑制开关（env / 阈值 / sha 白名单）。**变红**：新增 pre-commit 阻断 / post-commit 非零退出 / 结果被消费为拒绝 ⇒ V30 红。
