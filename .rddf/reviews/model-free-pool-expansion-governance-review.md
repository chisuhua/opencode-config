# 模型 free 池扩容批 —— 治理面审稿记录

> 批次：B2（用户 2026-12-25 裁决）—— 保留 `providers.commandcode.models` 三个免费模型定义；explore / librarian 主模型回 HEAD；`model-fallback.json` 的 `free` 段 5 → 8；已核验清单刷新；两份治理面文档同步 `oracle` 档模型。
> 范围：`~/.config/opencode/opencode.jsonc.opencode-go`（配置真源，符号链接目标）、`model-fallback.json`、`tests/fixtures/model-catalog.verified.json`、`docs/CHANGELOG.md`、`docs/MULTI-AGENT-DESIGN.md`、`docs/SUBAGENT-ORCHESTRATION.md`。
> 审查域：**治理面**（`~/.config/opencode/**`）。审查者只读；本文件由执行方誊写。

## 1. 输入与意图（供复核）

- **要解决的问题**：用户要求「在 opencode 配置里给 `provider.commandcode.models` 补这三个模型定义」，使三个 CommandCode 免费模型成为可解析、可实跑的模型引用。
- **范围边界**：只动「模型引用与免费池构成」这一层；不动 agent 权限 / 角色矩阵 / 委托契约；不做 D12 运行时切换；不宣称 D12 readiness。
- **已实测事实**：`opencode models`（常驻服务）含三个新模型而 `--standalone` 不含（后者只列 models.dev 目录）；`minimax-cn-openai` / `kimi-code` / `openstarry` 不在 models.dev 却只在服务侧 ⇒ 坐实通道差异（前序「实验未成功」是假阴性）；`scripts/probe-models.sh` 强制一次工具调用实跑 3/3 OK；官方 schema（`https://opencode.ai/config.json`）核对 `capabilities` / `limit` 形状合法。

## 2. oracle 轮次 1 —— `治理面判定: BLOCK`（2 条 finding，逐条处置）

### 2.1 finding ①（高影响、低风险）：CHANGELOG 的 `refs_digest` 与 fixture 不一致

- **oracle 判定**：CHANGELOG 写 `da8d63b1`，而 `tests/fixtures/model-catalog.verified.json` 实际是 `b3f8ccd9` ⇒ **错误在审计台账**；测试不会发现（verified 守卫只比配置引用集与 fixture，不校验 CHANGELOG）。
- **根因（本次复核补充）**：`da8d63b1` 是 **B2 最终形态之前**的引用集摘要（当时 explore / librarian 仍指向 `commandcode/recursive/flint-v1.1:free`、free 段 6 个）。B2 落地后引用集再次变化 ⇒ `--refresh` 重写为 `b3f8ccd9`；随后**用户在工作区把 `agent.oracle.model` 切到 `kimi-code/k3.2-flash`**（2026-12-25 16:36）⇒ 引用集第三次变化 ⇒ 再次 `--refresh` 得 **`d5e52955`**。
- **处置（已修）**：CHANGELOG v2.123 的摘要改为 **`d5e52955`**，并与 fixture 实值逐字对齐（复核：`bun -e 'import {loadRefs,refsDigest} …'` 重算 = `d5e52955` = fixture 值）。两次 `--refresh` 的中间值 `b3f8ccd9` **不留痕**（不是最终状态，留痕会变成第二处漂移源）。
- **同时修**：CHANGELOG 补记**配置侧第 ④ 项**（用户在途的 `agent.oracle.model` 切 `kimi-code/k3.2-flash` + 两份文档投影同步 + 「Context / Temperature 列不变、历史记录不回溯」的取舍），避免审计台账只记本批产物、漏记同批落地的配置真源改动。

### 2.2 finding ②（中）：「本地声明 + free 成员」双身份使 live 存活检查对这三条形成循环证据

- **oracle 判定**：三个模型同时在 `providers.commandcode.models` 与 `model-fallback.json` 的 free 段 ⇒ `untrustedSampling` 要求本地声明的模型必须出现在采样目录里 ⇒ 缺失则判「不可判定」、在则必然在 ⇒ **不会假红成死 id，但会在上游下架时假绿**；当前可用性证据只能归于多轮工具探针 3/3 OK；该盲区影响 `docs/model-fallback-usage.md` 运维表宣称的「每日 live 抓免费档下架」覆盖面。
- **处置（已修，文档层）**：CHANGELOG v2.123 新增 **「⚠ 证据边界」**段，明写三条：① `live` / `verified` 对这三个模型**只证明「可解析 + 已合并进目录」**；② **上游存活与实跑可用性由 `scripts/probe-models.sh` 覆盖**（本批 3/3 OK）；③ 每日 live 体检对**本地声明模型没有下架判别力** ⇒ 靠周期 probe。
- **未采纳项（另批机制修复，不塞进本批）**：oracle 的低/可选建议「catalog 报告把 `local-declared` 与 `upstream-catalog` 分开，前者标『上游存在性不可由本判据判定』」—— 理由：属机制面改动（`scripts/model-catalog-check.ts` 报告形态 + 守卫），与本批「配置/文档层」不同层，且会牵动 `tests/model-catalog.test.ts` 的判据期望 ⇒ **登记为遗留项**，交 D12 收口批或独立 change 处理。

### 2.3 oracle 的「落地前补齐审稿留档」要求（已处置）

- oracle 指出 CHANGELOG 预先写成「oracle + critic 1 轮 ⇒ 留档 …」而留档路径尚不存在 ⇒ 本文件即该留档（`.rddf/reviews/model-free-pool-expansion-governance-review.md`），**在提交前落盘**；critic 的判定行见 §4（提交前填实，不留「已完成」的未兑现表述）。

## 3. 窄复审（只验 finding ① / ② 的闭合，不重审运行时队列与 D12）

- oracle 第 1 轮要求：「窄复审只验两点：摘要已对齐实际 fixture、live/probe 证据边界已写清。通过后再交 critic，不重审运行时队列和 D12。」
- 闭合证据：① `docs/CHANGELOG.md` v2.123 的 `refs_digest` = `d5e52955`，与 `tests/fixtures/model-catalog.verified.json` 的 `refs_digest` **逐字一致**（并经 `refsDigest(loadRefs().refs)` 独立重算复核）；② 「⚠ 证据边界」段已写入 CHANGELOG v2.123。
- 复审结论（§3.1）。

### 3.1 oracle 窄复审 —— `治理面判定: PASS`

- **① 已闭合**：`docs/CHANGELOG.md` 与 `tests/fixtures/model-catalog.verified.json` 的 `refs_digest` 均为 `d5e52955`，且按 `refsDigest` 算法对 17 个唯一 id 复算同值；fixture 已纳入 `kimi-code/k3.2-flash`，与配置真源及两份文档投影一致；最终态不留中间摘要的取舍成立。
- **② 已闭合**：CHANGELOG 的「⚠ 证据边界」段已完整限定 live / verified 的证明范围（上游下架会假绿、当前可用性证据来自 probe 3/3 OK、每日 live 盲区由周期 probe 补足）。**机制拆分（catalog 报告拆 local-declared / upstream-catalog）不是本批硬要求** —— 上一轮即列为低／可选建议，可留待独立 change。
- **③ 留档要求已闭合**：本文件 §2 已记录两条 finding、逐条处置与闭合证据，§4 明示 critic 待跑，不再指向不存在的文件。
- **本轮无未闭合 finding**。回填项：§3.1 写入本结论（已落）→ 交 critic → critic 判定回填 §4 + CHANGELOG 审稿行 → 提交。

## 4. critic 轮次 —— `APPROVE_WITH_CONDITIONS`（mergeable: yes / scope_exceeded: false）

- **范围/证据**：读了本批 7 个改动文件 + 两份留档 + `scripts/model-catalog-check.ts` + `docs/model-fallback-usage.md` + `docs/SUBAGENT-ORCHESTRATION.md` §1 + `docs/MULTI-AGENT-DESIGN.md` §2.1 + `plugins/model-fallback.ts` 队列路径口径。台账数字逐项核对（`refs_digest` / `live_catalog_count` / 17 条 / 5→8 / id / oracle 行 / Context=1048576 无 † / Temperature 语义）均与现值一致。
- **BLOCKER**：无。核对过高危面：双身份 live 假绿有守卫兜底（删声明块保留 free 段 ⇒ `--refresh` 死 id 退 1 不写）；refs 收集「两段都收」；与既有治理约定无冲突。
- **SHOULD_FIX（2 条，已闭合）**：
  1. `docs/model-fallback-usage.md` 运维表未限定「本地声明 id 无下架判别力」⇒ **已修**（每日行补限定 + 每周行补「以及本地声明 id 的上游存活」；同时在「已核验清单」段补例外说明）。
  2. 「删声明块而保留 free 段 ⇒ 解析期硬失败」的隐性耦合只在留档里、未在 CHANGELOG 记 ⇒ **已补**（CHANGELOG v2.123 新增「隐性前提（critic SHOULD_FIX）」段）。
- **NITS（记录，不阻断）**：Temperature 列释义与 `capabilities.temperature:false` 可能被读者混淆（既有状态，非本批引入）；CHANGELOG「3/3 OK」与复核报告「5/5 OK」计数口径不同（3=新模型，5 含 iceman/glyph 复测）。
