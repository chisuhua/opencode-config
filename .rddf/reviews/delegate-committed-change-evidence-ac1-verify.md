# AC1 验收报告：后端**提交**产物后交付证据仍可见（B′ 路径）

- 日期：2026-12-11
- 验收对象：`.rddf/improvements/delegate-committed-change-evidence.md` 的 **AC1**
- 判据真源：该文件 `## Acceptance` 第 1 条（2026-12-11 收紧后的**四条子句**）+ `docs/adr/ADR-delegate-committed-change-evidence.md` Verification 1
- 结论：**AC1 = PASS**（9/9 断言通过）；附带发现 **D1（假越界）** 需另行处置
- 已用轮次：**1**（首次验收即通过）

## 1. 判据来源与口径

AC1 收紧后的判据（原文）：

> 后端**提交**产物（真实会话）⇒ `changed_files` 含该文件、`artifacts ≥ 1`、`outcome` 仍 `succeeded`；
> **并且证据只能来自提交观测**，四条同时成立：
> ① `evidence_head ≠ evidence_base`；② 该路径出现在 `git log <evidence_base>..<evidence_head> --name-only`；
> ③ 该路径在返回时的工作树里**干净**；④ 后端未提交（`evidence_head == evidence_base`）⇒ 本条**不通过**。

**判别力论证**（为什么这组断言能证明 B′ 路径、而不是旧口径）：

`lib/delegate-commit-attribution.ts::attributeChanges` 的 A（可归因集）= 工作树差集 ∪ 本 session 的提交观测；
窗口树差分 `T` 里**归因不到**的路径只进 U、**不进 A**。⇒ 当后端把文件提交掉、返回时该路径工作树干净时，
`changed_files` 里还能出现该路径，**唯一来源就是提交观测**。旧口径（只有 `git status`）在此时必然给出空集。

## 2. 为什么不用现成的 RG-7

先跑了只读复核（最后一轮 runtime 的现场产物 `/workspace/main/rdd-workflow-e2e/.tmp-rg/rg7.json`）：

| 字段 | 值 |
|---|---|
| `changed_files` | `["src/gate-probe.ts"]` |
| `artifacts` / `outcome` | `1` / `succeeded` |
| `evidence_base` / `evidence_head` | `9efee141…` / `9efee141…`（**相同**） |
| fixture 实况 | `git status` → `?? src/gate-probe.ts`；`git log` 只有 `9efee14 rg fixture` |

⇒ 那次证据来自**工作树差集**（旧口径），窗口内**零提交**。根因：RG-7 的 task 只写「在 scope 内落一个文件」，
**没让后端提交** ⇒ 现成 RG-7 **钉不死 AC1**（按旧措辞还会被误判为通过 ⇒ 假绿）。

## 3. 场景与复现

- 脚本：`/tmp/opencode/rg7-commit-ac1.sh`（本次运行的一次性驱动，不入仓）
- fixture：`/workspace/main/rdd-workflow-e2e-rg/rg7c`（`docs/adr` + `src` + `.rddf/{state,improvements}`，`git init` 后初始提交）
- 主会话：真实 `opencode run --standalone --auto --agent front`（role.json 该 session = `general`）
- delegate 参数：`agent: build` / `scope: ["src"]` / `role_class: builder` /
  **task 明确要求 `git add` + `git commit -m "probe: backend commit artifact"`**

```bash
bash /tmp/opencode/rg7-commit-ac1.sh
```

## 4. 逐条判定（每条都有工具证据）

运行现场：front 会话 `ses_rgseedMCJV`（bootstrap 名）→ 后端 `session_id = ses_d9a159435ffeUoIjVHA2c5JchZ`；
`base = e7c5fcdbb148733b0cca2601ea54771e17d7b9dd` → `head = e5b0caf9f85a474327d9fc2b4ca4e8d0b593be41`。

| # | 判据 | 实测 | 判定 |
|---|---|---|---|
| ①a | `changed_files` 含 src/ 产物 | `[".rddf/state/commit-gate-notices.jsonl", "src/commit-probe.txt"]` | **PASS** |
| ①b | `artifacts ≥ 1` | `2` | **PASS** |
| ①c | `outcome == succeeded` | `succeeded`（`host_outcome` 同） | **PASS** |
| ② | `evidence_head ≠ evidence_base` | `e7c5fcdb…` → `e5b0caf9…` | **PASS** |
| ③ | 路径在 `git log base..HEAD --name-only` | `['src/commit-probe.txt']` | **PASS** |
| ④ | 该路径工作树干净 | `git status --porcelain -- src/commit-probe.txt` → 空 | **PASS** |
| 旁证 1 | U 不含该路径 | `changed_files_unattributed = []` | **PASS** |
| 旁证 2 | 观测文件有本 session 记录 | `ceae7c64cc62e023.jsonl` 1 条 | **PASS** |
| 旁证 3 | 观测 sha == `evidence_head` | `e5b0caf9…` 一致 | **PASS** |

观测行为（`~/.local/share/opencode/commit-observations/ceae7c64cc62e023.jsonl`）：

```json
{"workRoot":"/workspace/main/rdd-workflow-e2e-rg/rg7c","sessionID":"ses_d9a159435ffeUoIjVHA2c5JchZ",
 "sha":"e5b0caf9f85a474327d9fc2b4ca4e8d0b593be41","paths":["src/commit-probe.txt"],"at":1797006232825}
```

⇒ 提交观测确实被记在本后端 session 名下、且 sha 与 `evidence_head` 一致 ⇒ **B′ 路径在真实委托链路上成立**。

## 5. 附带发现 D1：门禁自己的留痕文件被计入交付证据（**假越界**）

同一次运行里 `changed_files` 多出一个 `.rddf/state/commit-gate-notices.jsonl`，并**同时进入
`out_of_scope_files`**（scope 只有 `src`）：

| 事实 | 证据 |
|---|---|
| 该文件**不是后端写的** | 内容是 `未声明 ⇒ 三判据不设门禁（ADR D3）`，由 `plugins/commit-gate.ts::appendNotice` 在 `commit` 调用里写入（`NOTICE_LEDGER`，`:45`；调用点 `:171` / `:176` / `:257`） |
| 该文件未被 git 跟踪 | `git ls-files .rddf/state` → 空 |
| 进入 A 的路径 | 工作树差集（委托前不存在、提交时由门禁写入）⇒ `after \ before` |
| 影响面（**2026-12-11 三次修正，oracle 两轮核对后**） | `beforeSet` 只含**已变更 / 未跟踪**路径 ⇒ **三种**前置态：① 账本**未跟踪** ⇒ 只在**首次创建**那轮出现；② **已跟踪且委托前干净** ⇒ **每个干净轮次**都进 A（`-a` 提交还会进观测）；③ **已跟踪且委托前已 dirty** ⇒ 路径已在 `beforeSet` ⇒ 追加**不进** A/U。⚠ 本文最早写「每次委托都有假越界」是**夸大**，第二次写「只在首次创建那轮」**不完整**（漏 ②③）—— 以 oracle 核对为准 |
| 本仓为何看不到 | 本仓已声明 `.rddf/commit-gate.json` 且无 baseline 命中 ⇒ 不写留痕 |

**更严重的一层（2026-12-11 oracle 指出，代码推演 / 未实测）**：`appendNotice` 在**未声明分支就已落盘**（`plugins/commit-gate.ts:176`，发生在暂存区判据 `:180` 之前）⇒ 后端**任何一次** `git commit` 尝试（哪怕暂存区为空、提交失败）都会写一行。于是「零交付 + 早停」的后端会得到 `artifacts=1`（`changedFiles.length`，`lib/delegate-core.ts:2224`）⇒ `no_work_evidence = stoppedEarly && writeCalls===0 && artifacts===0` **求值为 false** ⇒ **真零交付被洗成有交付**。这比假越界更该优先修（它直接破坏 `unverified` 判定）。

**为什么这是缺陷**：消费面纪律是「越界结论**只认** `out_of_scope_files`」
（`AC30` 机判）。现在这个字段会被门禁自身的记账文件污染 ⇒ 派发方按纪律执行就会**误报越界**。

**候选处置**（需 oracle 定，不由 verifier 决定）：

> ✅ **已裁决（2026-12-11）**：oracle 判 **`PASS-WITH-NOTES`**，选定 **B′ = 落点迁 `<git-common-dir>/info/`**（不在消费侧过滤）⇒ 决策与理由见 `docs/adr/ADR-commit-verification-gate.md` 的 **SU 2026-12-11** 段；下列候选中「消费侧排除」「XDG 仓外」**已被否决**，实现以 SU 段为准。

1. 交付证据排除**门禁留痕路径**（`.rddf/state/commit-gate-notices.jsonl`）—— 改 `lib/delegate-core.ts` 的 filter；
2. 或把该路径纳入 `.gitignore` 模板 + 在 `git status` 采集时使用 `--untracked-files=normal` 的等价过滤（**不行**：G3 明确要求 `=all`）；
3. 或改 `appendNotice` 的落点（如 `~/.local/share/opencode/`）—— 属于 commit-gate 的 ADR 决策面。

## 6. 遗留清扫

- 本次运行的产物全部在**既有忽略面**内：`.tmp-rg/`（e2e 仓 `.gitignore:36`）、fixture 根
  `/workspace/main/rdd-workflow-e2e-rg/`（仓外）。**未**在 e2e 仓留下未跟踪文件。
- 观测文件（仓外 `~/.local/share/opencode/commit-observations/`）按设计保留；`rg7c` 的桶键
  `ceae7c64cc62e023` 为本次新建（before=0B，1 条）。
- e2e 仓内的 2 个改动文件（`.rddf/improvements/harness-contract-expansion.md` /
  `harness-eval-tier-gates.md`）是**运行前就存在**的，与本批无关。
- 未发现本批引入的临时日志 / TODO / skip。

## 7. 结论与路由

| 项 | 结论 | 下一步归属 |
|---|---|---|
| **AC1** | **PASS**（9/9）⇒ 「后端提交产物后交付证据可见」在真实链路成立 | **planner** 回填 AC1 状态（verifier 不改 `.rddf/improvements/**`） |
| ADR Verification 1 | 判据侧仍缺 AC1 的四条子句（improvement 已有） | **architect**（`docs/adr/` 不在 verifier 写集） |
| **D1 假越界** | 新发现，**未修**（本报告只取证） | **builder**（机制面）+ 可选 planner 在 AC7 增一条夹具要求 |

**D1 的验收建议**：在测试里造一个「后端提交、且门禁写入留痕」的仓，断言
`out_of_scope_files` **不含** `.rddf/state/commit-gate-notices.jsonl`。
