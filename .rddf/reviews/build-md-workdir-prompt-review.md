# 提示层批次 A + 模型表同步 —— 审稿记录（2026-12-07）

> **对象**：
> 1. `prompts/build.md` §输出 段 **3 行**（`:869` 归因句 / `:870` 调用形态句 / `:871` 出路句）—— `git commit` 调用形态约束（ADR D5⑧）的**归因与出路措辞**。
> 2. 两份文档的**模型表 6 行** + `critic` 卡片的模型动机句（对齐配置真源；起因见 §3.2）。
> 3. 回滚过渡态：`.rddf/rollback/commit-gate.json` 的 `find` 同步 + 撤 `last_drill`；`registry.json` 的 `commit-gate` 条目 `active → proving`。
>
> **性质**：措辞修订 + **事实同步**（模型表）；**判定语义逐字不动**（ADR D5⑧ 的判定标准与被拒形态清单不动；机制面不动）。
> ⚠ **流程偏差（如实登记）**：文档模型表属**治理面**，按纪律应由 `architect` 写盘。本批在用户明确要求「合并提交」且未切换角色的情况下，由 `builder` 做**最小事实同步**（只改模型列 / Context / `†` / 一句动机），并走 critic 审稿。
> ⚠ **本批故意破 rollback pin**（edit #5 的 `find` 跨 `prompts/build.md:865`–`:872`）⇒ 已在同一提交内同步清单，并按 ADR D5 转 `proving`（见 §3.3）。

---

## 1. 审查序列

| 轮 | 审查者 | 档位 | 结论 | 要点 |
|---|---|---|---|---|
| 1 | oracle | 治理面 | ⚠ **不可用**（`Variant unavailable for kimi-code/k3.1-pro: max`） | 宿主进程加载的是**会话启动时**的配置；`k3.1-pro` 在 provider 定义里没有 `variants` ⇒ 报错。按纪律**不换模型重试** ⇒ 走内置自检清单（§2）。**根因已定位且用户已修**（工作树移除 `variant: max`；重启后生效） |
| 2 | critic | arch + build | **APPROVE_WITH_CONDITIONS** / `mergeable: yes` / `scope_exceeded: false` | **0 BLOCKER**；**S1**（`:869` 漏「判定不变」限定 + 缺「含 commit 段」限定）、**S2**（A/B 提交级原子性不可行）**均已处置**；N1–N3 记录不修 |
| 3 | critic | arch + build | **APPROVE_WITH_CONDITIONS** / `mergeable: yes` / `scope_exceeded: true` | **0 BLOCKER**；4 条 SHOULD_FIX：前 3 条（`Context` 列 / `†` / 同文档反证句）**本批已修**，第 4 条（`fallback_models` 死配置）**登记不修**；4 条 NIT 记录 |
| 4 | oracle | 治理面 | **BLOCK**（BC1 / BC2） | oracle 恢复可用后补审：① oracle 的 `1,048,576†` 无来源（`kimi-code` 不在 models.dev ⇒ 未声明 `limit` 时兜底 200,000）② critic 应为 `1,000,000†`（目录值）。处置见 §4.3 |
| — | 复审 | — | **不需要** | 两轮 critic 均无 BLOCKER；oracle 的 BLOCK 已按 §4.3 逐条处置（同类 finding 不重复开轮） |

### 1.1 oracle 缺席的处置（降级路径）

- 首轮（会话内配置仍带 `variant: max`）**未启用 oracle 审查（原因：model-unavailable）—— 已用内置自检清单代替**（§2）。
- 恢复后（用户移除 variant）**实跑了一次治理面补审**：`BLOCK`（BC1 / BC2 两条事实错）⇒ 逐条处置见 §4.3。
- 两轮 critic 覆盖了**决策一致性**与**事实正确性**；oracle 补审判定了 `Context` 列的**来源真伪**。
- **未重试、未换模型**（首轮失败是持续态）。

---

## 2. architect 内置自检清单（oracle 不可用 ⇒ 降级代偿）

### 2.1 arch 档 BLOCKER 四类判据（逐条自答）

| 判据 | 自答 |
|---|---|
| ① 与已签批 ADR 冲突且未走取代流程 | **不成立** —— prompt 改写是 ADR D5⑧ **已有**两类拒因（`:160`）的下游投影；模型表是配置投影（`MAD:44` 裁定真源 = `opencode.jsonc` 的 `agent` 段），不是新决策 |
| ② 决策缺备选方案 / 取舍理由 / 回滚路径 | **不成立** —— 非新决策；回滚路径未被破坏：清单同步 + `proving` 过渡态 + 两段式提交（commit #1 → drill → commit #2） |
| ③ 文档内对同一决策自相矛盾 | **不成立** —— 已修 `MAD:177` 的 critic 模型动机句（原写 `kimi-for-coding`，与 `:57` 的 M4 矛盾） |
| ④ 把未决问题写成已决 | **不成立** —— 「宿主按串还是按段匹配」仍不裁定（`CHANGELOG` v2.99 ③ 在册）；`proving` 的 notes 明写「下一步：commit #1 → drill → 回填」 |

### 2.2 arch 档 SHOULD_FIX 六类判据（逐条自答）

| 判据 | 自答 |
|---|---|
| ① 决策陈述被稀释 | **不成立** —— prompt 的规则句（`:868`）逐字未动 |
| ② 过程日志混入决策文档 | **不成立** —— 改动只含事实与口径；审稿轮次只落本文件 |
| ③ 缺独立「后果 / 代价」章 | **不适用** —— 非 ADR |
| ④ Verification 只写实测日志而无前瞻判据 | **不适用** —— 非 ADR |
| ⑤ 元数据头膨胀 | **不成立** —— 未动元数据 |
| ⑥ 一篇文档承载多个独立决策点 | **不成立** —— 同一处（commit 调用形态）的措辞修订 + 同一事实（模型真源）的同步 |

### 2.3 降级自检 6 问（逐条自答）

| # | 问 | 自答 |
|---|---|---|
| 1 | 与 3 条不变式冲突？ | **不冲突** —— 不涉 workflow 阶段推进、不伪造前置条件 |
| 2 | 与角色列表的权限边界矛盾？ | **⚠ 是（已登记）** —— 文档属治理面，本批由 builder 写（见文首流程偏差） |
| 3 | 是否引入第二套判定标准？ | **未引入** —— prompt 删掉的是与 ADR 冲突的那套；模型表对齐唯一真源 |
| 4 | 触发条件可客观判定？ | **可判定** —— ① ADR D5⑧ 两类拒因（`:160`）② v2.99 ③ 过期登记 ③ v2.102 残留 ② / v2.103 残留 ① 两次登记「另案」④ `config-guards` 红（可复现） |
| 5 | 有降级路径且降级后有载体？ | **有** —— 内置自检清单 + critic（载体 = 本文件 + CHANGELOG v2.105） |
| 6 | 预算是否冲突？ | **不冲突** —— 两个独立 change 各 1 轮 critic（批次 A / 文档同步），未超 2 轮上限 |

---

## 3. 改动与依据

### 3.1 `prompts/build.md`（3 行，判定语义不变）

| 位置 | 改前 | 改后 | 依据 |
|---|---|---|---|
| `:869` | 「shell 权限是**整串前缀匹配** ⇒ …**其余任意段都搭便车**」（含 `cd 别的仓` 作搭便车例） | **两类拒因**（① 权限档位面 ② 判定对象错位面）+「这两类只解释**为什么**；**判定不变**」+「本枚举**不穷尽**」 | ADR D5⑧（`:160`）；v2.99 ③（`CHANGELOG:51` 前提过期）；D9⑪（`:252`）；critic S1 |
| `:870` | （无换目录指引） | 补「**要换目录就换 `workdir`** ⇒ 命令串里不留 `cd …`」 | 同文件 `:33`（工具纪律段同款指引）；D9⑪ |
| `:871` | 「**拆成两次调用是唯一出路**」 | 「**一次调用一条命令是唯一出路**（**换目录用 `workdir` 参数**，不是 `cd`）」 | 原句对换仓情形不准确（换 `workdir` 后是**一条**命令） |

**锚点保留**（实跑核）：`由工具层验证门决定`（3 处）、`单独成段`（1 处）、`commit 由全局规则约束`（1 处）；负向串 `不要主动 \`git commit\`` **0 命中**。

### 3.2 文档模型表（事实同步）

| 位置 | 改前 | 改后 | 依据 |
|---|---|---|---|
| `MAD:54` / `ORCH:24` oracle | `kimi-code/kimi-for-coding`（`variant: max`） | `kimi-code/k3.1-pro`，Context **`1,048,576`**（无 `†`） | 配置真源（`opencode.jsonc` symlink；`:707`）；`k3.1-pro` 在**自建 provider** `kimi-code` 下 ⇒ 目录无条目，必须在配置声明 `limit`（已补 `limit.context: 1048576` + `capabilities`，值同目录的 `kimi-code-plan-*`） |
| `MAD:55` / `ORCH:22` metis | `kimi-code/kimi-for-coding`（1,048,576） | `opencode-go/deepseek-v4.1-flash`，Context **`524,288`** | 配置 `limit.context = 524288`（同表 general / plan-worker 同值） |
| `MAD:57` / `ORCH:27` critic | `kimi-code/kimi-for-coding`（1,048,576） | `minimax-cn/MiniMax-M4`，Context **`1,000,000†`** | 配置的 `models` 映射**不删目录条目**（add or override）⇒ 取 models.dev 的 `MiniMax-M4.limit.context = 1,000,000` |
| `MAD:177` critic 动机句 | 「`kimi-code/kimi-for-coding`（…1M 上下文…）」 | 「`minimax-cn/MiniMax-M4`（…配置未声明 `limit` ⇒ 见 `†` 口径…）」 | 消除同文档反证（critic 第 3 轮 S1） |
| `ORCH:1` | 最后更新 2026-12-05 | 2026-12-07 | 本批确实改了该文档 |

### 3.3 回滚过渡态（批次 B）

- `commit-gate.json`：`edits[5].find` 同步为新文本（**1722 字符**，工作树命中恰好 1 次）；按 ADR D5 **撤 `last_drill`**。
- `registry.json`：`commit-gate` 条目 `active → proving`，notes 追加本次改动与「下一步：commit #1 → drill → 回填 → commit #2」。
- 依据：`lib/rollback-registry.ts` —— `proving` 下证据**可缺失**（M9），`active` 才强制（V8）⇒ commit #1 的「无 `last_drill`」不会被读成「已演练通过」。

---

## 4. critic finding 逐条处置

### 4.1 第 2 轮（批 A）

| # | 级别 | finding | 处置 |
|---|---|---|---|
| S1 | SHOULD_FIX | `:869` 漏「判定不变」限定；「多段串一律拒」缺「含 commit 段」 | ✅ 已修 |
| S2 | SHOULD_FIX | 「A 提交、B 再同步」在提交级不可行（pin 破 ⇒ tests 红 ⇒ D2① 拒） | ✅ 采纳：清单在同一提交内同步；`proving` 过渡态走两段式 |
| N1 | NIT | `workdir` 说两遍 | 不改（面向不同动作：换目录 vs 出路总结） |
| N2 | NIT | 删掉「无害后缀白名单」论证 | 采纳 critic 判断 —— agent 侧不需要；ADR `:161` 保留 |
| N3 | NIT | `cd 别的仓` 从错误示例变出路 | 不改（措辞取舍；`:870` 同时写「命令串里不留 `cd …`」） |

### 4.2 第 3 轮（文档同步）

| # | 级别 | finding | 处置 |
|---|---|---|---|
| S1 | SHOULD_FIX | `MAD:177` critic 动机句仍写 `kimi-for-coding`，与 `:57` 的 M4 矛盾 | ✅ 已修 |
| S2 | SHOULD_FIX | `MAD:55` metis Context `1,048,576` 与 deepseek `limit.context=524288` 矛盾 | ✅ 已修（实测配置值确认） |
| S3 | SHOULD_FIX | `MAD:54` oracle / `:57` critic 的 Context 缺 `†` | ⚠ **首版处置错误**：给 oracle 加 `†` 不成立（自建 provider 无目录值，运行时兜底 200,000）；critic 的数值也抄错。**已按 oracle 补审（§4.3）改为**：oracle 去 `†`（配置补 `limit`）、critic 改 `1,000,000†` |
| S4 | SHOULD_FIX | 配置里的 `fallback_models`（oracle / critic）零读者，与 `model-fallback.json` 不一致 | **登记不修**（既有缺陷，HEAD 即如此；属「降级链真源」另案） |
| N1 | NIT | `docs/model-fallback-usage.md` 示例链过时 | 登记（文中已标「以 `model-fallback.json` 为准」） |
| N2 | NIT | ADR `:161` 仍断言「整串前缀匹配」 | 登记（在册 v2.99 ③ / v2.103 ③） |
| N3 | NIT | `ORCH` 的「最后更新」未随本批更新 | ✅ 已修（2026-12-07） |
| N4 | NIT | `proving` 无时效判据（本批再叠加一个同类态） | 登记（若 commit #2 拖延，另案加陈旧度可见性） |

### 4.3 第 4 轮（oracle 恢复后 · 治理面补审：BLOCK ⇒ 逐条处置）

| # | finding | 处置 |
|---|---|---|
| **BC1** | oracle 的 `1,048,576†` **无来源**：`kimi-code` 是自建 provider（models.dev 目录只有 `kimi-code-plan-cn/global`），其 `k3.1-pro` 未声明 `limit` ⇒ 运行时按未知名模型兜底 **200,000**（官方 Models 文档原文） | ✅ **修源头**：`opencode.jsonc.opencode-go` 的 `kimi-code.models["k3.1-pro"]` 补 `limit.context: 1048576` + `capabilities`（目录同型值）；文档 oracle 行写 `1,048,576`（去 `†`） |
| **BC2** | critic 的 `1,048,576†` 数值错：`models.dev` 的 `MiniMax-M4.limit.context = 1,000,000`（配置的 `models` 映射是 add-or-override，不删目录条目） | ✅ 改 `1,000,000†`；动机句理由改为「配置未定义该模型 ⇒ 取目录值」 |
| S-a | `†` 口径缺前提（默认 provider id 必有目录条目） | ✅ `MAD §2.1` 补：`†` **仅当 provider id 在目录内**；自建 provider 无目录值 ⇒ 兜底 200,000 ⇒ 须配置声明 `limit` 或表中直写 200,000 |
| S-b | `fallback_models` 不只是「零读者」——**opencode config schema 无此字段**（`opencode.ai/config.json` 全文无 `fallback`；`AgentConfig` 无该键且 `additionalProperties: false`） | 登记为「**可安全删除**」（比「零读者」更硬）；另立项清理 + 加「agent 块不得含 schema 外键」守卫（见 §6.1） |
| S-c | critic 的 `temperature: 0.1` 与 `M4` 目录值 `temperature: false` 可能冲突 | **实跑已证伪风险**：本轮 critic（M4 + temperature 0.1）正常返回完整 4 段式 ⇒ 运行时不报 400（是否被剥离未逐层核，记作观察项） |
| NIT-a | `†` 在本文件复用了两种含义（上下文来源 vs 权限表脚注） | 登记；下次动权限表时换 `‡`，本批不改 |
| NIT-b | `docs/model-fallback-usage.md` 示例链过时 | 登记（文中已标「以 `model-fallback.json` 为准」） |
| NIT-c | ADR `:161` 仍以断言形式写「整串前缀匹配」 | 登记（在册 v2.99 ③ / v2.103 ③） |

**流程闭环（oracle 给的三条判据）**：① 逐条应答 → **本节**；② BC1/BC2 由**用户批准的 builder 代写** follow-up 提交落地 → **本批 commit #3**；③ 本记录的「oracle 不可用」口径改为「首轮不可用 + 恢复后实跑 BLOCK→已处置」→ **§1 / §1.1 已改**。

---

## 5. 验证

| 项 | 结果 | 归因 |
|---|---|---|
| `bun test tests/`（全量） | **1572 pass / 1 skip / 0 fail** | 改前 1571 pass / 1 fail（唯一红即 config-guards） |
| `bun test tests/config-guards.test.ts` | **163/163** | 模型表 6 行 + Context 修正后转绿 |
| `bun test tests/rollback-manifests.test.ts` | **48/48** | 清单 `find` 同步后「恰好 1 次」 |
| `bash scripts/check-upstream-anchors.sh` | **31/31** | 不引用 `build.md` ⇒ 无牵连 |
| drill | **待 commit #1 后执行** | drill 在 **HEAD** 的隔离 clone 里跑；`--dry-run` 已证未提交时 `[find_count]` 红 |

---

## 6. 遗留

1. **`fallback_models` 死配置**（oracle / critic，`opencode.jsonc.opencode-go:708-711` / `:1103-1106`）：**opencode config schema 里没有这个字段**（`AgentConfig` 无该键且 `additionalProperties: false`），真实降级链只读 `model-fallback.json` ⇒ 可**安全删除**；另立项 `model-fallback-single-source`（删除 + 「agent 块不得含 schema 外键」守卫）。
2. **`docs/model-fallback-usage.md`** 示例链仍含 `kimi-for-coding`（非真源，文中已声明）。
3. **ADR `:161`** 仍以断言形式写「整串前缀匹配」（在册）。
4. **长选项缩写 / `--patch` 交互式暂存**：既有 fail-open，另立项。
5. **`proving` 无时效判据**：`model-fallback` / `backend-handoff-role-class` / `class-write-scope-alignment` 自 2026-12-04 起一直 `proving` 且无 `last_drill`；本批的 `commit-gate` 加入同类态（commit #2 后转回 `active`）。
6. **流程偏差**：文档模型表由 builder 写（应属 architect）⇒ 建议 architect / oracle 补一轮复核。
