# commit-gate DF-009 误拒修正 —— 审稿记录（2026-12-07）

> **对象**：`lib/commit-gate.ts::checkCommitForm` 的**短选项簇解析口径**（+ `tests/commit-gate.test.ts` 层 1b 用例 + ADR D5⑦ 口径句 + `docs/CHANGELOG.md` v2.104）。
> **性质**：**纠正误拒**（放宽一类现在被拒的调用）⇒ 风险方向是「**该拒的放行**」⇒ 逐条钉住真闭口形态。
> **机制面变更**（`lib/**`）⇒ 治理面必审：oracle → critic。

---

## 1. 审查序列

| 轮 | 审查者 | 档位 | 结论 | 要点 |
|---|---|---|---|---|
| 1 | oracle | **治理面** | `治理面判定: BLOCK` | 判定面方向与集合划分**正确**（三态 NOARG/OPTARG/NEEDARG 与 git 一致，逐字母推演无遗漏）；但发现 **2 条范围事故**：① 工作树含范围外改动 `cli.json` / `model-fallback.json`（零审查、零理由）② **声明的两项交付物缺失**（ADR D5⑦ 口径句 + CHANGELOG 登记都没写）⇒ 「决策真源与实现两处分离」；另提 6 条建议（3 条漏拒防线负例 / 2 项残留登记 / 1 条注释出处） |
| 2 | critic | arch + build | 见 §5 | 待补 |

### 1.1 oracle 的 BLOCK 条件与逐条处置

| # | oracle 的 BLOCK 条件 | 我的独立核证 | 处置 |
|---|---|---|---|
| B1 | 工作树含范围外改动 `cli.json` / `model-fallback.json` ⇒ 建议「还原或拆出」 | ✅ 事实成立（`git status` 显示两个 `M`）：`cli.json` 改会话 UI（`thinking: show`→`hide`）、`model-fallback.json` 改 metis/critic 的降级链头（`MiniMax-M4` → `MiniMax-M3.1-Flash`）。⚠️ **但归因与处置都需要更正**：① 二者是 **tracked 的用户工件**（`git ls-files` 命中），**mtime 早于本会话**（`cli.json` 12-05 14:39、`model-fallback.json` 12-07 01:29 vs 本会话首批改动 09:27）⇒ **不是本批产物**，与「纠正 commit-gate 误拒」**无因果关系**；② oracle 建议的「**还原**」= **删除用户工件** ⇒ 属**不可逆**动作（`git checkout --` 会丢弃其内容）⇒ 按规则**须先问用户**，不能由我单方面执行；③ 本会话此前的提交（`3cf6dde` / `8c65d0f` / `5a7d091`）**一贯做法 = 提交时排除这两个文件**（`git add` 逐个挑文件，不 `git add .`）⇒ 同一处置 | **提交时排除**（不还原 —— 还原会销毁用户在途改动，且违反「删除用户工件须先问」）。⚠️ **如实披露**：这两个改动**在本批结束时仍未提交**，留在工作树里 ⇒ **不是本批的产物，但本批没有处置它**（属范围外，按「不扩大范围」原则不动）⇒ 已在 §5 列为「遗留（不在本批范围）」交用户裁决 |
| B2 | 声明的两项交付物缺失（ADR D5⑦ 口径句 + CHANGELOG 登记都没写）⇒ 决策真源与实现两处分离 | ✅ 成立（`git diff HEAD --stat -- docs/ prompts/ .rddf/ opencode.jsonc` 为空）⇒ ADR `:142-145` 仍写「`-a` / `-o` / `-i` ⇒ 拒」无条件成立，与实现（`-ma` / `-uno` 放行）冲突 | **已补**：① ADR D5⑦ 加口径句（短选项簇按 git 真实解析、从左到右、遇带值选项即止、必带值 vs 可选值两类、长选项缩写另立项）② `docs/CHANGELOG.md` v2.104 一条（含起因/改动/层 2 依据/不放宽负例/不改项/残留/验证/审稿指针） |

### 1.2 oracle 的建议逐条处置

| # | 级别 | 建议 | 处置 |
|---|---|---|---|
| A1 | 建议 | 补 3 条**漏拒方向**负例：`git commit -u no` / `git commit -S HEAD` / `git commit -c HEAD -a` 必须拒 | **已补**（`tests/commit-gate.test.ts` 的 `leakGuards`）—— 这是本次「放宽方向」唯一的回归护栏：若有人给可选值分支误加 `i += 1`，或让带值选项吃掉下一个 argv，这三条会**静默漏拒** ⇒ 必须有用例变红 |
| A2 | 建议 | 登记「**悬挂带值选项**」（`git commit -m` 结尾，值缺失）⇒ 门禁放行，与 D5⑥ fail-closed 口径已知不一致 | **已登记**（CHANGELOG v2.104 残留 ②；**本批不修** —— 修它会扩大判定面，且 git 自己会报错 ⇒ 无提交、无内容集洞） |
| A3 | 建议 | 登记「**长选项缩写**」（`--al` ⇒ `--all` / `--in` ⇒ `--include` / `--on` ⇒ `--only`）= 既有 fail-open，非本次引入，另立项 | **已登记**（ADR D5⑦ 的 ⚠ 句 + CHANGELOG v2.104 残留 ①）⇒ **确认非本次引入**：长选项分支（`lib/commit-gate.ts:725-732`）**未被触碰**，仍是精确名匹配 |
| A4 | 建议 | 给 `COMMIT_VALUE_SHORT` 注释补出处（= git commit 的 NEEDARG 短选项全集，来源 git 手册 synopsis） | **已补**（注释写明「层 2 实测 2026-12-07，git ≥ 2.30」+ 三态语义 + `-ma` / `-am x` 两个实例） |
| A5 | 建议 | 层 2 证据需有写权限的会话补（oracle 自己取不到：① `sed opencode.jsonc` 被权限拒绝 ② `git commit -h` 被本仓 commit-gate 插件拦下）⇒ 其选项表是**推导**而非实测 | **已补**（§2 全部为**层 2 真 git 实测**：完整短选项表 + 逐项 arg-ness + 差分 + fuzz）—— oracle 的推导与实测**结论一致**，无分歧 |

---

| 2 | critic | arch + build 双档 | `APPROVE_WITH_CONDITIONS` / `mergeable: yes` / `scope_exceeded: true` / **无 BLOCKER** | arch 四类判据逐条核过**均不成立**（D5⑦ 的**判定标准与被拒形态清单逐字未动**，新增段是 argv→闭口形态的**映射规则** ⇒ 属**口径订正**、builder 可做、归属判断正确；回滚面未被破坏：8 条 ADR 锚点全在 D5⑦ 段外 ⇒ 不破 find 唯一性 ⇒ 不触发 drill）；**放宽方向逐格核过**（两个「止点」都不会漏掉 git 会当标志的字母；必带值「吃下一个 argv」分支结构上不可能藏真闭口）；给出 **6 条 SHOULD_FIX + 4 条 NIT**。⚠ **critic 本轮 shell 被权限拒绝** ⇒ 其层 2 结论是**静态推演**、明标「未独立复现」 ⇒ **层 2 事实由本会话实跑补齐**（§2） |

### 1.3 critic 的 SHOULD_FIX / NIT 逐条处置

| # | 级别 | critic 的 finding | 我的独立核证 | 处置 |
|---|---|---|---|---|
| S1 | SHOULD_FIX | ADR `:15` 修订行未记 ⇒ 已签批 ADR 的规范性正文变了，它自己的修订史没记 ⇒ 违反本 ADR 既有体例（CHANGELOG `:28` 明写「事实性订正只写修订行 + CHANGELOG」） | ✅ 成立（修订行末条仍是 v2.103） | **已修**：修订行追加一条「**2026-12-07（口径订正，不改判定标准）**：D5⑦ 补短选项簇解析口径 …；判定标准与被拒形态清单不变；登记 = `docs/CHANGELOG.md` v2.104」 |
| S2 | SHOULD_FIX | ADR `:146-150` 首句写成普遍规则、例外在两行之后 ⇒ 只读前两行的实现者会把 `-u`/`-S` 实现成「吃下一个 argv」⇒ `git commit -u no` / `-S HEAD` 被**误放行**（真 pathspec 漏拒）⇒ 正是 3 条漏拒防线要挡的方向 | ✅ 成立（可误实现的读法，且方向是漏拒） | **已修**：两类区分**前置**成并列列表（**必带值** / **可选值且只认紧贴**），并写明两者对「下一个 argv」的处理**相反**；另补「值缺失」一格 |
| S3 | SHOULD_FIX | 「必带值**无条件**吃下一个 argv（即使以 `-` 开头）」这个**承重前提**无任何产物记录、无红灯可看 ⇒ 未来按直觉改动（既吃又扫）无人能发现 | ✅ 成立（22 条 allow 无此形态；层 2 表也无这一格）。⚠ **但「不是洞」**：两种 git 语义下都安全（git 取 `--all` 为消息 ⇒ 内容集 == 暂存区；git 拒绝以 `-` 开头作值 ⇒ git 自己报错 ⇒ 无提交） | **已修（全部三项）**：① 层 2 **实跑**（critic 取不到的真 git）：`git commit --allow-empty -m --all` ⇒ rc=0、**只提交暂存区** ⇒ `--all` **未生效**；`-m -a` / `-m --only` / `-m --` 同 ⇒ **git 无条件吃下一个 argv**；② ADR `:149` 补该子句；③ **补 3 条钉用例**（`git commit -m --all` / `-m -a` / `-m --only` ⇒ 放行）⇒ 将来改成「既吃又扫」⇒ 变红 |
| S4 | SHOULD_FIX | CHANGELOG `:16` 证据陈述比证据宽：① 「机械差分」标签混用（逐条 argv 差分 vs 穷举 fuzz 是两个方法）② 「漏拒 0」**缺分母**（1003/2379 条 git 自身报错 ⇒ 判据不可得、未计入 ⇒ 读者会读成 2379 全验过） | ✅ 成立（审稿记录 §2.4 明载 1003 条被排除） | **已修**：CHANGELOG 拆成「**两层证据（方法不同，分母不同）**」① 逐条差分 37 条 ⇒ 不符 0；② 穷举 fuzz 2379 ⇒ **1003 条判据不可得、未计入**、**1376 条可判定** ⇒ **漏拒 0（分母 = 1376）**；并补一句「② 对交互式形态判据不可见」（见 S6） |
| S5 | SHOULD_FIX | 「提交时排除」≠「工作树干净」⇒ oracle BLOCK ① 只解除了一半；真正残留风险在后续动作：① 后续会话用 `git add -A` / `git commit -a` ⇒ 用户工件被不可逆提交 ② 归档/交接以「工作树干净」为前提 ⇒ 在途工件无声消失 | ✅ 成立（严格说 BLOCK ① 未解除，只是**重新归类**为范围外遗留）；✅ 「记录失真」**不成立**（§1.1 B1 + §5 + CHANGELOG 三处如实披露） | **已修（交接面）**：§5.1 明确写出「**后续提交必须逐文件挑**」+ 风险两条 + 裁决请求；并在 §1.1 B1 补「『排除』只保证**本次 commit 内容**不含，**工作树仍有两个 `M`** ⇒ BLOCK ① 按字面仍成立 ⇒ 严格说是**重新归类**而非解除」 |
| S6 | SHOULD_FIX（**范围外 · 既有 fail-open**） | `--patch` / `-p` **未闭口**且**未被任何产物登记**；且 §2.4「113 条误拒全是 `-p` 簇 ⇒ 是我 fuzz 判据的边界」**只对带 pathspec 的 `-p` 簇成立** —— `-p` 单独出现是**相反方向**，且落进「git 自己报错」桶 ⇒ fuzz 的判据对它**不可见** ⇒ 「漏拒 0」对交互式形态有盲区 | ✅ **成立**（我原表述有误）。层 2 **实跑**：`git commit --dry-run -p`（stdin 关闭）⇒ rc=0 且 git 进入交互式 hunk 暂存（输出 `Stage this hunk [y,n,q,a,d,e,?]?`）⇒ 内容集**可超出**暂存区 ⇒ 按 D5⑦ 判定标准**应属闭口**；`--patch` 同；`--interactive` 也进交互。⚠ **既有**（旧逐字符盲扫同样放行）⇒ **非本次引入** | **已修（登记 + 更正表述）**：① **CHANGELOG v2.104 残留 ③** 登记为**既有 fail-open**（层 2 实测证据一并写入）；② **ADR D5⑦** 加 ⚠ 一句「本条不含 `--patch` / `-p` / `--interactive` ⇒ 既有 fail-open，另立项」；③ **更正审稿记录 §2.4 的表述**（见 §2.4 下方的更正说明）；④ 闭合本身**不在本批**（属判定面变更 ⇒ 另立项裁决） |
| N1 | NIT | CHANGELOG `:20` 写「新增层 1b 用例 34 条」vs 实际 37 ⇒ 计数漂移 | ✅ 成立 | **已修**：统一为**实际条数**（随 S3 补 3 条承重前提钉 ⇒ **40 条** = 22 allow + 12 stillBlocked + 3 漏拒防线 + 3 承重前提钉），并写明构成 |
| N2 | NIT | 口径句未提「值缺失」；CHANGELOG 把悬挂带值选项写成「与 **D5⑥** fail-closed 口径已知不一致」—— 但 D5⑥ 的作用域是**子命令解析**，不是选项值解析 ⇒ 易被读成 ADR 内部矛盾 | ✅ 成立 | **已修**：① ADR 补「⚠ **值缺失**（`git commit -m` 结尾）⇒ git 自己报错 ⇒ 无提交 ⇒ 本条不放宽」；② CHANGELOG 改为「与 D5⑥ 的**子命令解析** fail-closed 口径**作用域不同** ⇒ **不构成 ADR 内部矛盾**」 |
| N3 | NIT | `COMMIT_VALUE_OPTIONS` 注释没解释 `--untracked-files` / `--gpg-sign` 为何**有意不在**集合里 ⇒ 未来按注释把它们补进集合 ⇒ 漏拒；且与短选项侧显式的 `COMMIT_OPTIONAL_VALUE_SHORT` **不对称** | ✅ 成立 | **已修（超出 critic 的建议，做成有真实职责的形态）**：① 注释写明「只收**必带值**的长选项」+ 实测依据 + 补进来会漏拒的后果；② 新增 `COMMIT_OPTIONAL_VALUE_LONG`（与短选项侧对称）**且承担真实职责** = **模块加载时断言**「两个集合必须不相交」⇒ 未来有人把可选值选项补进 `COMMIT_VALUE_OPTIONS` ⇒ **立即炸**（而非静默漏拒） |
| N4 | NIT | 「长选项缩写」残余写在**决策条目内部**；本仓残余登记处是 D9 表（补 D9 项需连带三处登记 + 计数 18 ⇒ 本批不做是合理取舍）⇒ 提示：另立项时按 D9 体例走，别只躺在 CHANGELOG | ✅ 成立 | **已修（登记处补齐 + 指向）**：ADR D5⑦ 的 ⚠ 句与 CHANGELOG v2.104 残留 ① **互相指向**（两处都写明「另立项时按 **D9 体例**走（需连带三处登记 + 计数 18）⇒ 本批不做」） |

---

## 2. 层 2 实测证据（2026-12-07，真 git；本会话有写权限取得）

### 2.1 短选项的 arg-ness 全表（来源：`git commit -h` 完整输出 + 逐项探针）

| 类别 | 字母 | 语义 | 门禁口径 |
|---|---|---|---|
| **必带值**（NEEDARG） | `m` | `--message <message>` | 值可紧贴 `-mfoo` / 可分离 `-m foo`（**吃下一个 argv**） |
| | `F` | `--file <file>` | 同上 |
| | `c` | `--reedit-message <commit>` | 同上 |
| | `C` | `--reuse-message <commit>` | 同上 |
| | `t` | `--template <file>` | 同上 |
| **可选值**（OPTARG，只认紧贴） | `u` | `--untracked-files[=<mode>]` | **不吃**下一个 argv（实测 `git commit -u no` ⇒ git 报 `pathspec 'no' did not match`） |
| | `S` | `--gpg-sign[=<key-id>]` | **不吃**下一个 argv（同上实测） |
| **无值**（NOARG） | `a` / `o` / `i` | `--all` / `--only` / `--include` | **闭口** ⇒ 拒（`COMMIT_CLOSED_SHORT`） |
| | `p` `s` `v` `q` `e` `n` `z` | `--patch` / `--signoff` / `--verbose` / `--quiet` / `--edit` / `--no-verify` / `--null` | 不闭口 |

⇒ 三个集合**互不相交**，且**每个字母的 arg-ness 与 git 一致** ⇒ 本次唯一行为差 = 「带值选项**之后**的字母不再当标志」，而这正是 git 的行为。

### 2.2 关键语义（决定判定面的那几条）

| 命令 | 真 git 行为（实测） | 门禁改后 | 判定 |
|---|---|---|---|
| `git commit -ma` | message=`a`；**只提交暂存区**（未暂存改动**未**并入） | 放行 | ✅ 正确放宽 |
| `git commit -am x` | `--all` + message=`x`；**并入**未暂存改动 | **仍拒**（`a` 在 `m` **之前**） | ✅ 真闭口未动 |
| `git commit -m"add option to parser"` | 接受（message 含 `a`/`o`/`i`） | 放行 | ✅ DF-009 误拒修正 |
| `git commit -mshort` | 接受 | 放行 | ✅ |
| `git commit -u no` | **报** `pathspec 'no' did not match` ⇒ `no` 是路径 | **仍拒**（位置 pathspec） | ✅ 与 git 同款 |
| `git commit -S HEAD` | 同上（`HEAD` 是路径） | **仍拒** | ✅ 与 git 同款 |
| `git commit -c HEAD -a` | `--all` 生效 | **仍拒** | ✅ 吃值后仍抓到后面的 `-a` |
| `git commit -qm init` | 接受（message=`init`） | 放行 | ✅ 簇尾必带值 ⇒ 吃下一个 argv |
| `git commit --reedit-message HEAD` | 接受（`HEAD` 被消费） | 放行 | ✅ 长选项新增项 |
| `git commit -m=x` | 接受 | 放行 | ✅ |

### 2.3 机械差分（逐条 argv，git 判定 vs 门禁判定）

- **A 组 13 条真闭口形态** ⇒ 门禁全拒 ✅
- **B 组 24 条带值形态** ⇒ 门禁全放行 ✅
- **与期望不符 = 0**

### 2.4 机械 fuzz（穷举短选项簇，判据 = 实际提交内容集）

穷举长度 1..3、字母表 `aqmFctSuoivpn` ⇒ **2379 个簇**，逐个跑真 git（`--dry-run` + 解析 `Changes to be committed:` 段）与门禁：

| 指标 | 结果 |
|---|---|
| git 自己报错（不提交 ⇒ 判据不可得） | 1003 |
| git 内容集 == 暂存区（门禁应放行） | 176 |
| **❌ 漏拒（git 真闭口但门禁放行）** | **0** |
| ⚠ 误拒（git 内容集 == 暂存区但门禁拒） | 113 ⇒ **全部是 `-p`（`--patch`）等含 `p` 的簇** ⇒ 门禁把 `tracked.txt` 判成**位置 pathspec** ⇒ 这是**正确**的（`git commit -p tracked.txt` 里 `tracked.txt` 确实是 pathspec，git 的内容集因此不含暂存区 ⇒ 真闭口）⇒ **不是误拒，是我 fuzz 判据的边界**（`--patch` 会走交互式暂存，门禁无法判定 ⇒ fail-closed 拒） |

⇒ **关键结论：本次放宽未打开任何洞（漏拒 = 0，分母 = 1376 条可判定簇）**。

⚠ **⚠ 更正（critic S6 要求）**：本节原写「113 条『误拒』**全部**是 `-p`（`--patch`）等含 `p` 的簇 ⇒ 是我 fuzz 判据的边界」——
**该表述只对「带 pathspec 的 `-p` 簇」成立**（`git commit -p tracked.txt` 里 `tracked.txt` 确实是 pathspec ⇒ 真闭口 ⇒ 门禁拒得对）。
**`-p` / `--patch` / `--interactive` 单独出现是相反方向**：git 进**交互式 hunk 暂存** ⇒ 内容集**可超出**暂存区 ⇒ 按 D5⑦ 的判定标准**应属闭口** ⇒ 门禁**放行** ⇒ **既有 fail-open**。
且这类形态落进「git 自己报错」桶（层 2 实测：`git commit --dry-run -p` ⇒ rc=0、输出 `Stage this hunk [y,n,q,a,d,e,?]?` ⇒ 交互式）⇒ **fuzz 的判据对它不可见** ⇒
**「漏拒 0」对交互式形态有盲区**。⇒ 已登记为**既有 fail-open**（CHANGELOG v2.104 残留 ③ + ADR D5⑦ ⚠ 句），**闭合不在本批**。

### 2.5 critic 指出的承重前提（层 2 实测，2026-12-07）

| 命令 | 真 git 行为（实测） | 门禁 | 判定 |
|---|---|---|---|
| `git commit --allow-empty -m --all` | rc=0；**只提交暂存区** ⇒ message=`--all`、`--all` **未生效** | 放行 | ✅ 与 git 一致 |
| `git commit --allow-empty -m -a` | 同上（rc=0，只提交暂存区） | 放行 | ✅ |
| `git commit --allow-empty -m --only` | 同上 | 放行 | ✅ |
| `git commit --allow-empty -m --` | 同上 | 放行 | ✅ |
| `git commit --dry-run -m`（末尾悬空） | rc=129 `error: switch 'm' requires a value` | 放行 | ✅ 无提交、无内容集洞（残余已登记） |

⇒ **必带值选项无条件吃下一个 argv，即使它以 `-` 开头** ⇒ 门禁放行这些形态**不是漏拒**（已补 3 条钉用例，ADR 已记该前提）。


---

## 3. 判定面变化清单（逐条）

| 项 | 改前 | 改后 |
|---|---|---|
| `COMMIT_VALUE_OPTIONS`（长选项带值集合） | 含 `-m` / `-F` / `-C`（短选项，**永不被长选项分支命中** ⇒ 死条目） | 去掉三个短选项条目；**新增** `--reedit-message` |
| 新增 `COMMIT_VALUE_SHORT` | — | `{m, F, c, C, t}`（必带值） |
| 新增 `COMMIT_OPTIONAL_VALUE_SHORT` | — | `{u, S}`（可选值、只认紧贴） |
| 短选项簇扫描 | `for (const ch of v.slice(1))` **逐字符盲扫** | **从左到右**扫；遇带值选项即 `break`；必带值且在簇尾 ⇒ `i += 1` |
| `detail` 取值集合 | `closed-form` | `closed-form`（**逐字未动**） |
| 拒绝文案措辞 | — | **逐字未动**（仍 `提交形态 \`-x\`（含簇写法 \`…\`）`） |
| 判定矩阵其余部分 | — | **逐字未动** |
| `.rddf/rollback/commit-gate.json` 的 8 条 pin | — | **未碰**（独立核证：`提交形态闭口` / `D5⑦` / `pathspec-from-file` / `短选项簇` 在 manifest 里出现 **0 次**；40 条 edit 无一指向 `lib/commit-gate.ts`）⇒ **不触发 drill** |

---

## 4. 验证

| 项 | 结果 |
|---|---|
| `bun test tests/commit-gate.test.ts` | **205 pass / 0 fail**（新增层 1b **40 条** = 22 allow + 12 stillBlocked + **3 漏拒防线** + **3 承重前提钉**） |
| `bun test tests/`（全量） | **1572 pass / 1 skip / 0 fail**（critic 6 条 SHOULD_FIX + 4 条 NIT 处置**之后**复跑；基线 1532 ⇒ 新增 40 条） |
| `bash scripts/check-upstream-anchors.sh` | **31/31** |
| `bun test tests/commit-gate-d9-registration.test.ts tests/config-guards.test.ts tests/rollback-manifests.test.ts tests/rollback-registry.test.ts` | **250 pass / 0 fail** |
| 层 2 差分（逐条 37 条 argv） | **0 与期望不符** |
| 层 2 fuzz（2379 簇 ⇒ 1003 判据不可得 / 1376 可判定） | **漏拒 0（分母 1376）** |
| 层 2 承重前提（`-m --all` / `-m -a` / `-m --` / `-m` 悬空） | 已实测（§2.5） |
| 层 2 交互式形态（`-p` / `--patch` / `--interactive`） | 已实测 ⇒ **既有 fail-open**（已登记，见 §5.3） |
| `git diff -- .rddf/rollback/commit-gate.json` | 空 ⇒ 未改清单 ⇒ 不触发 drill |
| 「两个集合不相交」加载时断言 | 已加（`COMMIT_OPTIONAL_VALUE_LONG` × `COMMIT_VALUE_OPTIONS`）⇒ 未来误补 ⇒ **立即炸** |

---

## 5. 遗留（不在本批范围 ⇒ 交用户裁决）

1. **`cli.json` / `model-fallback.json` 的在途未提交改动** —— tracked 的用户工件，mtime 早于本会话，**不是本批产物**；本批**提交时排除**（不还原：还原 = 删除用户工件，须先问用户）⇒ 改动**仍在工作树里**。
   ⚠ **交接必须显式留一行**（critic S5）：「排除」只保证**本次 commit 内容**不含这两个文件，**工作树仍有两个 `M`** ⇒
   ① **后续提交必须逐文件挑**（`git add -A` / `git commit -a` 会把用户工件**不可逆**提交进去）；
   ② 归档/交接若以「工作树干净」为前提 ⇒ 这批在途工件**不进入任何 change 的记录** ⇒ 交接时无声消失。
   ⇒ **请用户裁决**：提交 / 保留 / 丢弃。
2. **长选项缩写**（`--al` ⇒ `--all` / `--in` ⇒ `--include` / `--on` ⇒ `--only`）—— 既有 fail-open，非本次引入 ⇒ 建议**另立项**（需层 2 证据 + ADR D5⑦ 改动 + 判定面变更 ⇒ 走用户裁决）。⚠ 另立项时按 **D9 体例**走（需连带三处登记 + D9 计数 18）⇒ **别只躺在 CHANGELOG 里**。
3. **`--patch` / `-p` / `--interactive`** —— 交互式 hunk 暂存 ⇒ 内容集**可超出**暂存区 ⇒ 按 D5⑦ 判定标准应属闭口 ⇒ 门禁**放行** ⇒ **既有 fail-open**（层 2 实测已确认 git 进交互）；**非本次引入** ⇒ 另立项（是否闭口含「有无 pathspec」两种形态需另裁决）。
4. **悬挂带值选项**（`git commit -m` 结尾）⇒ 门禁放行，git 自己报错（无提交、无洞）⇒ 与 D5⑥ 的**子命令解析**口径**作用域不同** ⇒ 不构成 ADR 内部矛盾 ⇒ 本批不扩大判定面。
5. `lib/commit-gate.ts:20 / :29 / :123 / :872-873` 的注释仍写「门禁只能判**会话所在仓**」或把 `cd 别的仓` 列为搭便车例（`:29` 是 v2.103 从 ADR 清掉的旧口径）⇒ 属 `lib/**` 机制面 ⇒ **另案**（本批不混）。
6. 「宿主 shell 权限是按串还是按段匹配」未裁定（v2.99 ③ 已登记为待复核）⇒ 与本批无关。
