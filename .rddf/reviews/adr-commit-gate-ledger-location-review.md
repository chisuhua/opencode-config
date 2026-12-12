# 审稿记录：`ADR-commit-verification-gate` SU 2026-12-11（留痕落点迁移）

- 日期：2026-12-11
- 改动：`docs/adr/ADR-commit-verification-gate.md`（新增 SU 段 + D9⑱ 口径 + V26 + 修订行）＋ `docs/CHANGELOG.md` v2.110
- 审查域：其他审查（`docs/adr/**` 按本仓特例裁定读作 **ADR 行**，不属治理面）
- 发现来源：`.rddf/reviews/delegate-committed-change-evidence-ac1-verify.md`（AC1 实证 PASS 时附带发现 D1）

## 第 1 轮（oracle）：**REJECT**

### 根因（oracle）

| # | 论断 | 核实 | 处置 |
|---|---|---|---|
| 1 | **「只在账本首次创建那轮出现」不成立**：`beforeSet` 取自委托前 `git status`，**只含已变更 / 未跟踪**路径，不是「全部已存在文件」⇒ 已跟踪且委托前干净的账本，追加后变 modified ⇒ **每轮都进 A**；`git commit -a` 时还会经提交观测进 A | **属实**（`lib/delegate-core.ts:2517` 的 `statusBefore`；`attributeChanges` 的 `worktreeDelta = after \ before`） | **已修**：ADR SU 的「出现条件」改为**两种前置态**（未跟踪 ⇒ 首轮；已跟踪干净 ⇒ 每轮）；`docs/CHANGELOG.md` v2.110 与 AC1 报告同步改准 |
| 2 | **`--git-common-dir` 的选择与偏离正确**；应复用仓内既有 `--path-format=absolute` + 旧 Git 回退口径 | 属实（`lib/delegate-core.ts:515-535::absoluteCommonDir`，当前**未导出**） | **已补**：ADR 决策段写明复用该口径（**导出 `absoluteCommonDir` 或抽到中性模块后复用 —— 禁止在插件内重写第二份**；`rev-parse` 的 cwd 必须 = `workRoot`），`rev-parse` 失败仍在静默 catch 内 |
| 3 | **V26 最弱的是 ②**（只钉字面旧路径，未钉「本次实际解析出的 ledger 路径」）；① 的「文件不存在」与「旧账本不迁移」冲突；③ 需覆盖未提交 / 已提交两形态；⑤ 需覆盖已跟踪干净前置态 | 属实 | **已重写 V26**：① 改为「本轮不创建 / 不追加」且分两种前置态；② 钉**实际解析结果**且禁止只做字符串包含判断；③ 明确未提交 + 已提交两例；④ 保留 linked worktree / prune；⑤ 两种前置态的零交付；⑥ 新增布局边界（symlink / 非标准 gitdir） |

### 其余核对（与 oracle 一致）

- 共享 notice 账本**不会**串 worktree 的 delegate 判定：delegate 不读该账本；工作树采集按各自 `workRoot`；
  观测桶按 `path.resolve(workRoot)` 哈希 ⇒ 共享只损失**留痕归属粒度**。已据此把代价改写为「per-clone 共享 +
  行内无 worktree 标识」。
- 另有同类**宿主写入面**（`role-gate` 的 `ledger.jsonl`、`subagent-contract` 的 `config.log` 可指到仓内、
  `commit-observer` 的 `RDDF_COMMIT_OBSERVATIONS_DIR` 可覆盖）⇒ 已作为**一类问题的设计约束 + inventory 义务**
  写进 SU 段（本批只落约束，不做泛化重构）。

### oracle 的 6 条建议 → 逐条处置

| # | 建议 | 处置 |
|---|---|---|
| 1 | 保留 `<git-common-dir>/info/`，复用 `--path-format=absolute` + 回退 | 已写入决策段 |
| 2 | 三处「只首轮」改为两形态 | 已改 ADR / CHANGELOG / AC1 报告 |
| 3 | V26 六项重写 | 已重写 |
| 4 | symlink / 非标准 gitdir 布局：登记为不支持边界或用真实 `git status` 验证 | 已写入 V26⑥（未在本轮实测，属实现另案的验收面） |
| 5 | 修订行「已审」应改为「审稿中」 | 已改为「审稿中」 |
| 6 | 登记一类问题的设计约束 + inventory，不扩大实现范围 | 已写入 SU 段 |

### 另外两处代价（oracle 低优先，已补）

- 多 worktree 共享后**无锁并发追加**（本账本不是审计级流水）；
- **旧账本不迁移** ⇒ 升级后排查需看**两处**。

## 第 2 轮（oracle 复审，仅验闭合）：**REJECT**

### 复审判定

| # | 未闭合项 | 核实 | 处置 |
|---|---|---|---|
| 1 | **根因 1 未闭合**：新文写「两种前置态」，漏了**已跟踪且委托前已 dirty** —— 该路径已在 `beforeSet` ⇒ 追加不进 `after \ before`，即便随本 session 提交被观测，`ownAttributed` / U 也**同样被 `beforeSet` 过滤**。并且「已跟踪干净 ⇒ **每轮**都进 A」过宽（上一轮留下的 modified 会让下一轮落进第三态） | 属实（`lib/delegate-commit-attribution.ts` 的 A/U **两侧**都套 `before` 过滤） | **已修**：ADR SU 改为**三态**矩阵；「每轮」收窄为「**每个委托前干净的轮次**」；CHANGELOG 与 AC1 报告同步 |
| 2 | **根因 2 闭合**（`absoluteCommonDir` 口径已对齐） | — | 无需处置 |
| 3 | **根因 3 部分闭合**：V26 的 ②③④⑤ 已闭合；但 **V26① 的前置态矩阵缺 dirty 态** ⇒ 若错误实现对 dirty 遗留账本仍追加，①—⑤ **全绿而留痕仍写旧位置** | 属实（dirty 态被 `beforeSet` 吞掉） | **已修**：V26① 扩为**四种前置态都测**（无遗留 / 未跟踪已存在 / 已跟踪干净 / 已跟踪 dirty），并对 dirty 态要求**比对旧文件追加前后字节不变** + 断言 notice 出现在 `noticeLedgerPath(workRoot)` |

### 复审结论的处理

- 两项均按 oracle **处方逐字修复**（无自行发挥），修复点见上表「处置」列。
- **预算**：本 change 的 oracle 轮次已用满（首次 1 + 复审 1）⇒ 按评审预算，**第 3 轮须用户批准**。
  ⇒ 下一轮：若用户批准，只验这两处闭合；否则直接把「处方 + 逐字修复」作为闭合证据交 **critic（arch 档，第 1 轮）** 判 BLOCKER。


## 第 3 轮（oracle，用户批准后的第 3 轮，只验闭合）：**APPROVE**

- 根因 1（三态表述）**闭合**，且 oracle 自行复核了 A/U 两侧的 `beforeSet` 过滤顺序（`worktreeDelta` → `ownAttributed` → U 统一排除）⇒ 无说反。
- 根因 3 的 V26① **足以封住「全绿坏形态」**：旧文件**字节相等**（错误实现必红）+ 新账本 **notice 出现**（防「完全不写留痕」假绿）⇒ 两条合取充分。
- 唯一剩余项 = **计数笔误**「三种都测」应为「**四种**都测」（配置数 = 无遗留 + 三种既有账本态）⇒ 已按 oracle 给出的逐字措辞替换。
  ⚠ 「出现条件」段仍写**三种**是对的（不跟着改成四种：「无遗留文件」不是既有账本的前置态）。

## critic（arch 档，第 1 轮）：**APPROVE_WITH_CONDITIONS** / `mergeable: yes` / `scope_exceeded: false` / **0 BLOCKER**

critic 逐条排除四类 BLOCKER：① 与已签批 ADR 冲突且未走取代流程 —— 不成立（同篇 SU 通道 + D10 / 措辞订正先例，且已同步 D9⑱ 行与修订行）；② 缺备选方案 / 取舍理由 / 回滚路径 —— 不成立（5 项备选 + 5 条取舍 + 回滚面已登记 + ADR 级三步回滚不受影响）；③ 文档内自相矛盾 —— **有 1 处**（D9⑱ 触发集 vs SU 触发集）但**不构成二义**（SU 更具体、与实现一致）⇒ 降为 SHOULD_FIX #2；④ 把未决问题写成已决 —— V26⑥ 留了「二选一」，但决策段不依赖该答案且已显式登记 ⇒ 降为 SHOULD_FIX #5。

### 12 条 SHOULD_FIX —— 逐条处置（全部已修）

| # | critic 的论断 | 处置（**逐条**） |
|---|---|---|
| 1 | **代价登记失真：doctor 不读账本** —— `lib/commit-gate-doctor.ts` 只判插件在场性，不读账本、也不判「该仓未声明」⇒ 新落点下「这个仓没门禁」的可见通道只剩人工 cat | ✅ 修两处：① 代价章新增「**doctor 不读账本** ⇒ 可用性下降（已登记为代价）」；② D9⑱ 的 doctor 句加限定「**只覆盖 D9② 的『门禁不存在』，不覆盖『该仓未声明』**」 |
| 2 | **触发集二处互斥**：SU 含「判定产生的 notices」（已声明且合法时 baseline 命中也写，`:256-258`），D9⑱ 却写「已声明且合法 ⇒ 不写」⇒ 照 D9⑱ 实现会破 D10① | ✅ D9⑱ 的缓解子句改为**三类**（未声明 / 声明不可用 / **已声明且合法但 baseline 命中**（承 D10① 指针）⇒ 明写「**已声明且合法时并非一概不写**」） |
| 3 | **覆盖面被收窄却写成「不新增」**：旧实现对非 git 目录**也会**落盘 ⇒ 新落点使非 git 目录从「有痕」变「无痕」 | ✅ 改为「**覆盖面收窄：非 git 目录不再有任何留痕** ⇒ 这是**新增一个不留痕的形态**，不是『同类失败面、不新增』」 |
| 4 | **V26② 可被平凡满足**：三类字段是**仓相对路径**，而 `noticeLedgerPath` 是**绝对路径** ⇒ 字面比较恒真（空判） | ✅ V26② 写死**归一口径**：每条 entry 先 `path.resolve(workRoot, entry)` 再比较，并断言 `path.relative(workRoot, ledger)` 不在该仓 `git status` 可见集合内；明写「不得只做路径字符串包含判断」 |
| 5 | **V26⑥ 是未决二选一**，而决策段「不进入工作树 ⇒ 从根上不污染」是**无条件断言**（`--separate-git-dir` / `GIT_DIR` 指仓内时不成立） | ✅ 决策段改为**不变式 + 回落**：「落点必须不在 `workRoot` 的 Git 可见集合内；不满足 ⇒ **静默不写**并登记为不支持边界（**不降级写工作树**）」；V26⑥ 改为**对该不变量的真实 `git status` 机判**（删掉二选一） |
| 6 | **选项对比不对称**：把「新增保留期 / 清理约定」当作 B 独有（B′ 同样无轮转、无清理约定）；「commit-observer 是外部事实、不可类比」不是有效区分轴（它同样是宿主私有遥测、同样因落仓内而自污染 ⇒ 是**同类先例**） | ✅ B 的否决理由改为**对称比较** + 明列真正区分轴（查询位置 / 非 git 目录覆盖 / 跨 clone 聚合）；同时**补登 B′ 的两条代价**（账本随 clone 消失、跨 clone 不聚合） |
| 7 | **「复用」缺可执行约束**：`absoluteCommonDir` **未导出** ⇒ 实施者可能在插件内重写一份（违 D2③「单一真源」）；且审稿记录声称 ADR 写了「必要时导出或抽到中性模块」，**ADR 实际没有**这句 | ✅ ADR 决策段补：「**导出它或抽到中性模块后复用** —— ⚠ **禁止在插件内重写第二份**」+「`rev-parse` 的 cwd 必须 = `workRoot`」；本审稿记录第 1 轮的处置列同步为与 ADR 一致（不再声称 ADR 已写该句） |
| 8 | **问题段普遍性未加前提**：污染成立的前提是该路径未被 ignore 面遮住（整目录被忽略的仓**不**污染） | ✅ 问题段改「可能进入」+ 明写前提（⚠ 本仓 `.gitignore` 逐文件忽略 `.rddf/state/` 下若干项、**不含**该账本 ⇒ 本仓确实污染；整目录被忽略的仓则**不**污染） |
| 9 | **同步面与指针缺口**：① 同步清单只列 improvement 的 A1，漏 **A2**（仍写「无 `.rddf/state/` ⇒ 静默跳过」，该失败面已不存在）；② Status / 审稿报告 / AC 映射行均未指向本 SU 的审稿记录 ⇒ 审稿链在 ADR 内不可达；③ AC 映射行未登记 V26 | ✅ 三处全修：同步清单补 **A2**；**Status 行**加本 SU 指针（承 D10 先例）、**审稿报告行**加本审稿记录指针、**AC 映射行**登记「V26 → 无 change 映射（实现另案立项后回填）」 |
| 10 | **CHANGELOG 把已纠正的弱判据写回去**：v2.110 摘要写「**工作树无该文件**」，与 ADR V26① 明确否定的旧判据**相反**；且漏 ⑥ | ✅ v2.110 的 V26 摘要重写为与 ADR 一致（「本轮**不创建、不追加**」+ 四种前置态 + 归一要求 + 后端直写两例 + linked worktree/prune + 零交付 + **布局边界 ⑥**） |
| 11 | **inventory 义务落点两义**：本 SU 实现是「另案」⇒「同批义务 = inventory」指哪个批、交在哪个文件、由谁产都没写 ⇒ 义务无承接点 | ✅ 明写承接点：「**本 ADR 批**交一份 **inventory 记录**（落点 + 责任人 + 每项的可见面风险），**实现另案只消费结论**、不重复盘点」 |

### 3 条 NIT —— 处置

| # | NIT | 处置 |
|---|---|---|
| 1 | 全局「## 选项对比表」未登记本 SU 的选项行 ⇒ 查「本文选了哪个方案」需跳两处 | ✅ 全局表加 **O 行**（「留痕落点迁 git 元数据区（SU 2026-12-11）」）并指向 SU 段的选项对比表 |
| 2 | 历史验收报告 `.rddf/reviews/commit-gate-baseline-known-failures-verify.md:14` 仍写旧账本路径 ⇒ 后来者可能照它实现 | ✅ 该文件加旁注「落点已迁（2026-12-11）⇒ 旧路径仅作历史记录，**不要**照它实现」 |
| 3 | AC1 报告的「候选处置」仍列着已被否决的路径 ⇒ 会被当成待定项 | ✅ 加裁决指针：oracle 判 `PASS-WITH-NOTES`、选定 B′；「消费侧排除」「XDG 仓外」**已否决**，实现以 SU 段为准 |

### critic 的验证建议（留待实现批 / builder 执行）

1. `bun test tests/rollback-manifests.test.ts` ⇒ 确认 `.rddf/rollback/commit-gate.json` 第 8 条 `edit` 的 D9⑱ `find` 锚点在本 SU 后 `find_count=0`（**本批已实测红** ⇒ 归属 builder 同批重算）。
2. 实现批的夹具必须用**真 git 仓库**作 `workRoot`（非 git 目录 ⇒ 新落点无账本 ⇒ 旧断言「未声明 ⇒ 留痕」不可复现）。
3. linked worktree 用例须断言**主仓 `.git/info/` 与 worktree 共享同一文件**且 `git worktree prune` 后仍可读。

### 收尾

- ADR 修订行由「审稿中」改为「**已审**」+ 指针；Status 行加本 SU 指针；AC 映射行登记 V26。
- **本 change 的审稿轮次**：oracle 3 轮（REJECT / REJECT / **APPROVE**）+ critic 1 轮（**APPROVE_WITH_CONDITIONS**，0 BLOCKER）⇒ **0 未闭 BLOCKER**。

---

## 附：SU 2026-12-11 遗留的「inventory 义务」的审稿（2026-12-12）

SU 段留了一条义务：「**本 ADR 批**交一份 **inventory 记录**（落点 + 责任人 + 每项的可见面风险），
**实现另案只消费结论**、不重复盘点」⇒ 本批交付 `docs/architecture/host-write-inventory.md`
（架构主题文档；`docs/architecture/README.md` 的 Doc Map 已登记）。

**审稿：oracle 3 轮**（主题文档 ⇒ 按 `prompts/build.md` 的审查配对走**只 oracle**）——
第 1 轮 **REJECT**（8 条意见：W3 的异步写入面漏登记、`beforeSet` 语义、三种口径混用等）⇒ 重写；
第 2 轮 **REJECT**（原 8 条已闭合，但重写引入 2 处新缺陷：布局泛化、W3 第③组时序）⇒ 修正；
第 3 轮 **APPROVE**（两处 closed，无残留混写、无新阻断）。

⚠ 第 3 轮的 APPROVE **只覆盖那两处修订** ⇒ **不代表** inventory 里登记的 W2–W6 开放风险与另案守卫已实施
（那些在 inventory 的 §4「待办」里，归属 builder / architect）。

逐轮意见与处置：inventory 文档自身的 §5（**落盘载体**）。

