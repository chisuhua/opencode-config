# plan 侧回滚面 / 判据载体的审查要点清单（快照 2026-11-29）

> **用途**：给后续批次的 `oracle` / `critic` 审查 prompt **直接引用**（省 token + 提高跨批一致性）。
> **性质**：**快照**，不是契约 —— 每批的判据面以该批 diff 与对应 ADR 为准；本清单只收录**跨批复现**的检查项。
> **来源**：P0（共享 claim 收口）/ P0′（ADR V11 口径）/ P1（判据可靠性）/ P2（V7 判据载体）四批的审查经验。

## A. 回滚清单（`.rddf/rollback/**`）

| # | 检查项 | 本仓的落点 |
|---|---|---|
| A1 | **清单内容哈希变了 ⇒ 必须同批重跑 drill**（V8 只比内容哈希，**不比树**） | `lib/rollback-registry.ts` 的 V8；树变（含 `tests/**` 改动）**不会**被 V8 发现 ⇒ 手工重跑 |
| A2 | **同一路径不得同时出现在 `delete[]` 与 `edits[]`**（部分应用） | `lib/rollback-drill.ts` 的 `path_overlap` |
| A3 | **`delete` 目标必须存在**；**跨清单共享 delete** 时，后退役者的目标会不存在 ⇒ 属**顺序耦合**（要 rebase），不是清单错误 | `missing_file` |
| A4 | **区间重叠型共享 claim**（两份清单对同一文件的 `find` 字符级重叠）⇒ 顺序自由、**后退役者必 rebase**；**逐字重复 claim** 允许（各自从 HEAD drill 均 PASS） | `.rddf/rollback/README.md` 第 4 条（三型口径） |
| A5 | **强制分层会把 drill 从绿变红** —— 共享往往有**测试层理由**（例：`config-guards` AC7 的段边界随 base 删 H2 而消失 ⇒ base 必须删合成节） | P0 实测：删 base 的 `[27][28]` ⇒ base drill 5 fail |
| A6 | **上层补丁不可为了「少一处 rebase」移除** —— 移除后该机制单独退役会留**可执行指令悬空**（让跑已删脚本 / 用已删子命令 / 信已删守卫）⇒ 绿但错 | P0 实测：移除 hardening 的 6 条 prompt edits ⇒ 4 处悬空 |
| A7 | **形态守卫禁止整表被 `find` pin 住**（`pipe` 计「起始 `|` 且连续 >1 行」；单行 row 不触发）⇒ **干净删表格行**需 ≥2 行 pipe 上下文 ⇒ 现行回滚模型表达不了 ⇒ 登记残留 | `tests/rollback-manifests.test.ts` 的形态守卫 |
| A8 | **判据载体的生命周期** ⇒ 载体文件应与被断言对象**同生共死**（同一退役动作同时删掉两者） | `docs/test-authoring.md` §2.2 |
| A9 | **registry 的 `watch[]`**：`active` 分支**不**校验存在性（只有 `proving`/`unmanifested`/`declared` 查）⇒ 载体入 `watch[]` 机械安全 | `lib/rollback-registry.ts` |
| A10 | **`watch[]` 口径变更必须显式写「先前 X ⇒ 现 Y + 两侧理由」** | P2 critic S2 |

## B. 判据载体（`scripts/*-check.ts` 一类）

| # | 检查项 | 本仓的落点 |
|---|---|---|
| B1 | **四值退出码**：`0` PASS / `1` FAIL / `2` 用法错 / `3` **不可观测**（DB 不可读 / **查询期失败（表缺失）** / 目标不存在 / 值 = 0 / **零观测**） | `scripts/plan-model-served-check.ts`、`scripts/plan-root-context-check.ts` |
| B2 | **不可观测绝不能与 FAIL 撞码** ⇒ 查询期的异常也要走 exit 3 | P2 oracle H1 |
| B3 | **零观测 ≠ 全绿**（空集为真）；「零 tool part ⇒ exit 3」 | P2 oracle H2 |
| B4 | **判据谓词不许加码**：字面只禁 `read` ⇒ `glob`/`grep`/`bash` 的旁路只作**佐证**（人工裁决），机器不判 | P2 oracle focus 2 |
| B5 | **退出码语义必须与实现一致**（含**边界等号**）：`起点 ≥ 当前值` 的等号也是错误用法 ⇒ 文档与代码都要写 `>=` | P2 critic B1（`>` ⇒ `increment = 0` ⇒ 假绿） |
| B6 | **口径可被入参覆盖时必须可见**（`deviations[]` + `evidenceValid` + stderr 标记）⇒ 防止「传大上限让判据过」被当成证据 | P2 critic S1 |
| B7 | **人工入参（起点快照）要写明取不到时的近似口径及其偏差**；且**先核字段语义**（`tokens.input` ≠ 上下文大小；近似口径 = `input + cache.read`） | P2 oracle M1 + 实测 |
| B8 | **载体比字面判据宽/紧之处必须登记**（路径模式 vs 作用域；`k ≥ 1` vs `n[1-7]`；拒绝 `增量 = 0`） | P2 critic S5 |

## C. 记录面

| # | 检查项 |
|---|---|
| C1 | 文档里引用的**导出名/指针名**要有断言钉住（改名 ⇒ 静默指空）；断言**逐个硬性点名**，不用「过滤 + 计数阈值」 |
| C2 | **「载体已落地」≠「判据已通过」** —— 状态列与概括段都要写明 |
| C3 | **先复现再引用因果**（本会话教训：oracle 首审据读文件推断「AC7 不可能红」，实测红但机制不同 ⇒ 记录改为「两条件叠加」）|
| C4 | **dated artifact（`reviews/**`、`v7-probe/**`）是历史产物**，不当死指针去改；但**若它仍被当作交接件使用**（带可粘贴 prompt）⇒ 必须加警告或**勘误其口径** |
| C5 | **死指针判据（v2.89 已落地：逐指针三态 + 显式扫描面 + 判别力自测同批）**：① 旧实现的两条兜底是**文件级**的 ⇒ 真悬空一并放过 ⇒ 当时「命中 0」是**假零**（v2.87 快照：**真死指针 3 条** = `prompts/plan.md:298` / `.rddf/improvements/commit-gate-d9-three-place-registration.md:69` / `docs/review-automation-backlog.md:131`；**v2.88 已全部修复 ⇒ 当前文件级真死指针 = 0**）；② 现行判据**逐指针三态**（活 change ⇒ 文件级目标必须存在 / 已归档 ⇒ 同**行 ±1 行**并列 archive 路径 = 沿革引用不报红 / change 不存在 ⇒ 报红）+ 通配占位豁免 + **显式扫描面**（`prompts/**` + `docs/**`（排除 CHANGELOG）+ `.rddf/improvements/**` + `openspec/changes/**`（排除 archive/））；③ **目录级指针已在覆盖内**（文件级优先判定、目录级去重 ⇒ 同一指针只报一次）⇒ v2.87 记录的「目录级仍在假零区」**已不成立**；④ **覆盖边界（登记）**：只覆盖带 `openspec/changes/` 前缀的指针｜**archive 内指针不在覆盖内**（只匹配到目录级 `archive/` ⇒ 恒绿）｜三层路径不可见｜字符集不合的 name 被跳过｜**CHANGELOG 整文件排除 ⇒ 其内死指针永不被抓**（更窄的替代 = 按版本块日期的**块级保鲜期**，未实现、已登记 backlog）｜沿革判定要求归档路径**带尾斜杠**｜沿革引用**不报红也不登记**（无 info 通道）；⑤ **C5 不受 `RECORD_EPOCH` 约束** ⇒ 扫描面内存量全查。
| C6 | **判据自证纪律**（v2.89 已把 selftest 正/反例与判据改造**同批**落）：⚠ **恒绿断言的撤回理由必须是机制事实，不得是「实测没单独触发」**（后者只说明变异选错了 —— v2.89 曾因此误撤回「共享 claim 相等断言」，后被实测推翻）。⚠ **机制陈述要准**：drill 对 find 的要求是「在当前内容里**恰好 1 次**」⇒ 对**同一个串**它**就是**唯一落点；真正的风险是「**两份不同**的 find（整段与其前缀）可各自**恰好**命中 1 次」⇒ 两份清单各自 drill 都 PASS 而内容已分叉 ⇒ 漂移守卫与 drill 都不覆盖；（定义补充）**无 `openspec/changes/` 前缀的裸名**（如 `role-aware-permissions/proposal.md`）**不在判据内** —— 扫描器只认带前缀的路径 ⇒ 别把「裸名未命中」当成漏扫。C5 那两条兜底是**文件级**的 ⇒ 「真悬空 = 0」可能是**兜底造成的假零** ⇒ 数之前须**去掉启发式**再数一遍；且**「指针」与「沿革举例」不可机械区分**（同句并列 archive 路径 ⇒ 可解析 ⇒ 不报红）⇒ 精确化必须**逐指针**判定 + 三态分类 + **selftest 正反例**（正例 = 同处并列 archive 路径 ⇒ 不红；反例 = 已归档但只给非归档路径 ⇒ 必红） |
| C7 | **改 prompt 里的一处指针的成本（2026-11-30 实测，口径已按 oracle 复核更正）**：判据 = 「**`find` 的文本是否包含被改字节**」（**子串判据**，不依赖坐标 —— 清单没有 `offset/range` 字段，patch 是纯 `find`→`replace` 文本锚定）。三个数**各是什么**：**claim 面 = 触及该小节（合成节）的 7 条**（`plan-synthesis-offload` ×2 + `plan-topics` ×2 + `plan-collaboration-hardening` ×3）；**文件面 = 涉及 `prompts/plan.md` 的 edit 共 38 条**（7 份清单）；**刷新面 = `find` 文本含该指针行的 2 条**（`plan-synthesis-offload.json` 的 `edits[0]` 与 `plan-topics.json` 的 `edits[27]`，**同一串 2470 字符的逐字重复共享 claim**，刷新后 2489）⇒ 成本 = **2 条 find + 3 次 drill**（synthesis / topics / hardening —— 后者因**树变**证据过期，按 A1 手工重跑）。⚠ **claim 面 ≠ 文件面 ≠ 刷新面**：前两者都**不能**用来估刷新量（hardening 的 3 条虽在合成节内，但 `find` 文本不含该指针行 ⇒ 不需刷新） |

## D. 给审查 prompt 的准备（省轮次）

1. **首轮 prompt 自带实测证据**：复测输出、门禁数字、关键行号 —— subagent 的 `shell` 常被拒 ⇒ 它们只能读文件推断 ⇒ 推断的机制解释可能错（本会话 R1 即如此）。
2. **只判本批 diff**：给出基线 commit 与「上一轮已闭合项」清单，避免重开。
3. **明确判据预算**：每批至多 oracle 1 + critic 2；BLOCKER 才复审，且复审只验闭合。
