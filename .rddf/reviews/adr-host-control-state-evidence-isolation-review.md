# 审稿记录：`ADR-host-control-state-evidence-isolation`（宿主控制面状态的证据隔离）

- 日期：2026-12-12
- 草案：`.rddf/reviews/adr-host-control-state-evidence-isolation-draft.md`（**未进 `docs/adr/`** ——
  该目录每个文件被 registry **M1** 要求覆盖 ⇒ **待用户批准**后才落盘 + 同批补 registry 条目 + 三处指针）
- 审查域：其他审查（`docs/adr/**` 按本仓特例裁定读作 **ADR 行**）
- 起因：`docs/architecture/host-write-inventory.md` 的 W2 / W3（控制面状态落在仓内 ⇒ 可能进 delegate 的交付证据面）

## 第 1 轮（oracle）：**REJECT**

| # | 论断 | 核实 | 处置 |
|---|---|---|---|
| 1 | **D2 只提供单向兼容** ⇒ 旧进程**只读旧位置**、看不到新进程的新戳 ⇒ `suspend/cancel` 可能把多实例**误判为单实例**（现行调用点**先写戳再判活**）⇒ D2 与 V3「功能不退化」合读**不成立**；「双写」又直接违反 D1/V1/V2 | 属实 | ✅ D2 改为**两阶段协议**（扩展期 / 切换期 / 旧版退场条件）+ `(host, pid)` 去重口径 + **不建议双写**的理由写明 |
| 2 | **D1 的 fallback 无同时满足三条不变量（Git 不可见 + 跨主机可见 + 不静默缺戳）的可执行落点** —— 「仓外」不蕴含「跨主机共享」；且现行 `ensureInstanceStamp` 对写失败**静默吞掉** ⇒ 「不得静默不写」还需要健康状态 | 属实 | ✅ fallback 改为**二选一**（① 最低回归：继续写旧 `stateRoot` + **可见的 `instance_stamp_degraded`**；② 显式配置的**共享外部根** `<shared-root>/<stable-repo-id>/`，**稳定仓 ID 不能只由本机路径哈希产生**）；明确**主机本地 XDG 只在另加「可见性未知 ⇒ 保守停机」语义时才可考虑** |
| 3 | **D5 分类未覆盖全部写入面**：`pair.json` 在异步面仍写；W2 的「主会话在别的后端证据窗内写租约/台账」未归类；且草案**自相矛盾**（先承认实例戳不是唯一，后又称唯一） | 属实 | ✅ D5 改为**逐行矩阵**（9 行，每行给 ①/②/③ 之一）；「唯一」表述删除 |
| 4 | **`<git-common-dir>` 的解析基准与清理语义未钉死**：submodule 下从哪个根解析会拆开 tripwire 检测域；写/读/删 API 只接 `stateRoot`；**删除旧位置的已跟踪戳同样是 Git 可见变更** ⇒ 不能简单「双删」 | 属实 | ✅ 新增 **D7 清理规则**（写 / 读 / 删三条路径一起定；退出删除只删**自己 `(host,pid)`**；旧存量戳**不自动迁移/删除** ⇒ 人工清理且登记其可见变更）；解析基准定为 **`stateRoot`**（保持检测域）并要求**同时**验证反向证据面 |
| 5 | **元数据 + registry 义务**：`Parent` 预写「取代清理路径」但正文未支撑；`exempt/not-implemented` 要求 `watch[]` 非空且每条**当前不存在** + 独立 `exempt_evidence`；实现批的清单归属未定 | 属实 | ✅ `Parent` 改为「**修订** … 实例戳**写 / 读 / 清理路径**条款（判活、去重、严格模式判据不变）」；删「决策方向已由 oracle 裁定」的预写结论；registry 义务写明（含**实现批 `manifest_ref` 归属待定**） |
| 6 | **V1–V6 有多种「全绿但仍坏」**：两次 status 差集漏前置脏文件；V1 未覆盖 separate-git-dir / `GIT_DIR` / fallback 写失败 / 非 git / 清理 / 旧版读新戳；V5 只「记录」不断言；路径比较未归一会空判 | 属实 | ✅ V1 改为**hermetic + 写日志 / 内容哈希** + 取交 + 归一 + 穿真实 delegate；V3 补 4 项；V4 拆 4 个 hermetic 子项；V5 改为**明确断言**；V6 标为 characterization test |

## 第 2 轮（oracle 复审，只验闭合）：**REJECT**（原 4 点已闭合，剩 3 点）

| # | 论断 | 核实 | 处置 |
|---|---|---|---|
| 1 | **D2 的两类「旧进程」混淆**：真旧版读取器**只扫旧目录** ⇒ 「旧版读取器 + 新版写戳 ⇒ 旧版仍触发严格模式」**不可能成立**（本篇明确不双写）；三种表述不能同时成立 | 属实 | ✅ 草案**分清三类进程**（**升级前旧版** / **扩展期实例** / **切换期实例**）；V3④ 改为「**扩展期实例（仍写旧、已具备双读）+ 切换期实例 ⇒ 双方都进入严格模式**」；升级前旧版列为**过渡残余 + 准入限制**（不得独自执行 `suspend/cancel`），并写明这是「不双写」的**直接代价** |
| 2 | **D5 分类仍不闭合**：把「本仓已 ignore」归 ②（时序证明）是错的 —— ignore 既不是 ① 也不是 ②，且与同节「ignore 只是缓解」自相矛盾 | 属实 | ✅ `pair.json` / `ledger.jsonl` / `role-claims.json` 改为**默认归 ③**，ignore 只写进「缓解」说明；**只有能逐路径给出 `statusBefore/statusAfter` 时序证据**的调用路径才可另列 ② |
| 3 | **V1 / V2 未按阶段与布局分期望**：统一要求「空交集 / 旧目录无新增」与扩展期、fallback 的开放残余**直接冲突** ⇒ 诚实覆盖则必然红，全绿则说明被空心化；V1 还有两个假绿（非 git 恒空、symlink 别名） | 属实 | ✅ V1 改为**「阶段 × 布局」期望矩阵**（切换期标准布局 / 扩展期 / fallback / 混合版本 / 非 git / symlink，每格写明通过条件，且扩展期与 fallback **不得**用「空交集」当通过条件）；V2 明确**只适用于切换期 · 标准布局**；补**反假绿**断言（非 git：断言落点 + 戳存在 + 判活可用；symlink：用 **realpath** 或统一 canonical root） |

## 待办（下一步）

- **oracle 第 3 轮**：已由用户批准并执行（结论见下）；上述三处 diff 中 2 处已修、1 处确认闭合。
- **critic（arch 档）**：待 oracle 闭合后进行（本 change 的 critic 预算未用）。
- **用户批准**：批准后草案落 `docs/adr/ADR-host-control-state-evidence-isolation.md`（Status: Accepted）+
  同批补 registry 条目（`exempt` + `not-implemented` + 非空 `watch[]`（每条当前不存在）+ 独立 `exempt_evidence`）+
  三处指针（stop-ownership 后续修订 / SU 2026-12-11 裁定指针 / inventory 补登）+ CHANGELOG。
- **实现另案**：只消费本决策，不重复盘点。

## 第 3 轮（oracle，用户批准；只复核第 2 轮的三处 diff）：**REJECT**（复核点 3 已闭合，剩 2 处机械遗漏）

| # | 论断 | 核实 | 处置 |
|---|---|---|---|
| 1 | **D2 正文仍留着第 2 轮已判定「不可能成立」的必选反例**：`:94` 写「旧版读取器 + 新版写戳 ⇒ 旧版仍触发严格模式」，而同一小节新增的三类进程定义明说「升级前旧版只扫旧目录 ⇒ 看不到新位置戳 ⇒ 不双写下不可能成立」⇒ 同节自相矛盾；若指扩展期实例则**未用新术语** | 属实（我改了术语定义但漏改这条） | ✅ 改为「**扩展期实例**（读旧 + 读新）+ **切换期实例**（写新）⇒ **扩展期实例仍触发严格模式**」，并显式注明「**不是**升级前旧版」 |
| 2 | **D5 的 ③ 归类与「仍未闭合」清单一一对应被破坏**：矩阵 8 行归 ③，而文末清单只有 7 项 ⇒ **漏掉刚从 ② 改判为 ③ 的 `pair.json` / `ledger.jsonl` / `role-claims.json`**（含异步活跃期写 `pair.json` 与 W2 跨后端证据窗场景）⇒ 按现清单提请批准会漏掉该项的**明示接受** | 属实 | ✅ 清单补第 **8** 项（③，写明 ignore 仅作缓解、**不是**闭合证明、用户批准本篇 ≠ 自动豁免）；并把 #6 补成**读写两侧**（写侧仍写旧位置 / 读侧看不见新戳），与 D5 第 7 行口径对齐 |
| 3 | **复核点 3（V1/V2 阶段 × 布局矩阵）已闭合**：V1 的「空交集」严格限定在「切换期 · 标准布局」，扩展期 / fallback 明令**禁用**空交集；V2 限定适用范围并与 V1 一致 | — | 无需处置 |

**机械核对**：D5 矩阵归 ③ 的行数 = **8**；「仍未闭合」逐项接受清单编号 = **1–8** ⇒ **一一对应**。

**低 / 可选（已记录，未改）**：① V1「混合版本」格的「不得独自执行 `suspend/cancel`」属**车队 / 运维门禁**
（升级前二进制自身无新代码可强制）⇒ 实现另案注明由发布门禁核验，单测只承担 characterization；
② V1 注记的「先 `path.resolve` 归一」与 symlink 格的「不得只靠 `path.resolve`」互为补充（词法归一后再按需 `realpath`），
实现时不要读成二选一。

## 当前状态

- **oracle 预算已用满**（1 + 1 复审 + 用户特批的第 3 轮）⇒ 上述两处为**纯机械同步**（各 1–2 行），
  按 oracle 的意见：「改完后可由用户直接核验这两行 diff 予以批准」。
- **critic（arch 档）尚未进行**（本 change 的 critic 预算未用）。
- **草案仍未进 `docs/adr/`**（等用户批准）。

## critic（arch 档，第 1 轮）：**APPROVE_WITH_CONDITIONS** / `mergeable: yes` / `scope_exceeded: true` / **0 BLOCKER**

critic 逐条排除四类 BLOCKER：① 与已签批 ADR 的未走流程冲突 —— 不成立；② 缺备选方案 / 取舍理由 / 回滚路径 —— 不成立；
③ 文档内自相矛盾 —— 不成立（且确认 D2「不双写」与 D2③ 准入限制**可同时满足**：阶段②的进入条件使车队底版本一旦满足即无「升级前旧版」⇒ 两者互为前提而非互斥）；
④ 把未决问题写成已决 —— 不成立。
⇒ 并核对了「D5 的 8 行 ③ ↔ 仍未闭合 1–8」的**一一对应**（复核计数成立）。

### 12 条 SHOULD_FIX —— 逐条处置（全部已修）

| # | critic 的论断 | 处置 |
|---|---|---|
| 1 | **D1 落点解析缺单一真源与 cwd 基准** —— 按 SU 的写法（cwd = `workRoot`）实现 ⇒ submodule 场景解析到 `<super>/.git/modules/vendor/sub` ⇒ 戳落进 submodule 私有 git dir ⇒ **tripwire 检测域被拆开** | ✅ D1 钉死：`absoluteGitCommonDir(stateRoot)`（**禁止**第二份实现）+ **`rev-parse` 的 cwd = `stateRoot`** + 旧 Git 回退口径同 canonical-root D1 + 非 git 目录兜底回旧路径；并补**一手实测证据**（submodule 夹具：cwd=sub ⇒ `.git/modules/vendor/sub`，cwd=super ⇒ `<super>/.git`） |
| 2 | **D5 前提句把 SU 的约束改写成更宽的「宿主自有文件」** —— SU 原文限定「后端工具钩子**同步**产生的、非交付目的的**宿主私有遥测**」⇒ 控制面状态本就不在绑定范围内；按宽口径 D3（`role.json` 留仓内）= 违反已签批约束，而「用户逐项接受残余」不能替代修订流程 | ✅ D5 前提句改为**如实引用 SU 原文口径** + 明写「本篇**主动把同一纪律扩展到控制面状态**（扩展声明）」；③ 类 = 对该扩展口径的**显式接受项**（不是豁免）；落地 item 4 升级为「口径裁定 + 扩展声明」 |
| 3 | **V1 切换期格只判「不可见」不判「落在新位置」⇒ 写错落点也绿**（写到仓外任意路径 / 主机本地 XDG 同样不可见，但跨主机语义已破） | ✅ 该格补**落点断言**（必须是 `absoluteGitCommonDir(stateRoot)/info/rddf-instance-stamps/`）＋ 与 fallback ② 由**配置命中**区分 |
| 4 | **`instance_stamp_degraded` 的消费面未定义 ⇒ 该格不可判** | ✅ D1 定义：通道 = 落点函数返回值字段 `instance_stamp_degraded: boolean` + 一行诊断日志；**不进 front 文案** ⇒ 由调用方 / doctor 消费 |
| 5 | **D2 缺「阶段选择机制」与「回退到阶段①」口径** ⇒ V1 两格与 V3④ **构造不出来** | ✅ D2 补：**阶段选择面** = 显式配置文件（`<stateRoot>/.rddf/state/instance-stamp-phase`，`extension` / `cutover`，**默认 `extension`**；**不用版本自省**）+ **回退口径**（退回阶段① ⇒ 写旧位置 ⇒ 可逆）+ 测试中**可显式构造** |
| 6 | **V1 混合版本格要求断言「准入限制生效」，但该项属车队 / 运维门禁 ⇒ 单测不可判** | ✅ 该格拆成「**单测可判部分**（旧版看不到新戳 + 扩展期实例看得到新戳）」与「**不由单测承担**（发布 / 运维门禁核验）」 |
| 7 | **D1 未定义非 git 目录下的落点 ⇒ 「落点可解析」不可判** | ✅ D1 补兜底：无 common dir ⇒ 落点回旧路径 `<stateRoot>/.rddf/state/`（无 Git 可见集合 ⇒ 无污染；与 canonical-root 非 git 零行为变化一致） |
| 8 | **D7 的「退出删除」指向一条当前未接线的代码路径 ⇒ 规则空转**（`removeInstanceStamp` 全仓无调用点 ⇒ 进程退出并不删戳） | ✅ D7 明写「**含接线义务**」；并把「已跟踪旧戳删除是 Git 可见变更 ⇒ 取保守侧：不双删」的措辞精确化；另钉住「文件名**是否编码 host**」 |
| 9 | **registry 义务只给约束、没给可执行路径与状态迁移 ⇒ 落盘批 M1/M3 会红** | ✅ 落地 item 1 给出**具体未来路径**（`lib/instance-stamps.ts` / `tests/instance-stamps.test.ts` / `tests/fixtures/instance-stamp-phase.json` —— **当前不存在** ⇒ 满足 M3「每条当前不得存在」）；并补**状态迁移义务**（实现落地批须**同批离开 exempt**：转 `proving`/`active` + 补 `manifest_ref` + 清单 + `watch[]` 换成当前存在的路径；`exempt` 态**不得**带 `manifest_ref`） |
| 10 | **D6「不改 canonical D2」与本篇新增的根绑定不完全相容**（新增了第四类用途却不登记 ⇒ 两篇各自可写、漂移风险） | ✅ D6 改为「不改**两根拆分语义**（D1 判别式 / D2 三行绑定逐字不变）；**但新增派生绑定** ⇒ canonical-root D2 表**加一行指针**」（⇒ canonical-root ADR 不是不动，而是加一行事实性登记） |
| 11 | **对 stop-ownership 的指针只点 `:99`/`:106`，漏 S11（`:200`）与「人工清理须删两处」；且宜用内容锚点而非行号** | ✅ 落地 item 3 改为**内容锚点**（标题 + 原文片段）并覆盖三处：D2 实例戳落点段 / D2 清理指引段（**两处都删**）/ **S11 生命周期**段（指向 D7 与接线义务） |
| 12 | （critic 的第 12 条与 NIT 合并）**选项对比表缺「单份追加账本」行** | ✅ 补行并写明否决理由（追加账本**不可删行** ⇒ 与 D7「退出删除只删自己 `(host,pid)`」不兼容） |

### NIT 处置

| NIT | 处置 |
|---|---|
| D5 矩阵按**写入面**分行，而接受清单是文件级 ⇒ 粒度不一 | ✅ D5 导语补「归类按该**调用路径**的可判定性；**『逐项接受』的对象 = 开放写入路径，不是整文件**」 |
| D7 理由只对**已跟踪**旧戳成立 | ✅ 措辞精确为「**已跟踪**的旧戳删除是 Git 可见变更 ⇒ 取保守侧：不双删」（未跟踪戳删除后 `git status` 无痕） |
| 指针宜用内容锚点 | ✅ 同 SHOULD_FIX #11 |
| `backlog:` 命名一致性 | ✅ 元数据补「立项时须沿用同名 `.rddf/improvements/host-control-state-evidence-isolation.md`」 |
| 审稿报告文件名与惯例不一致 | ✅ **已重命名**为 `adr-host-control-state-evidence-isolation-review.md`（草案指针同步） |
| 文件名是否编码 host | ✅ 钉在 D7（免实现期二次决策） |

### critic 的 `scope_exceeded: true` 所指（**记 backlog，不在本篇返工**）

`ADR-front-stop-ownership` D2「删：进程退出时删」与 S11「进程退出删戳」在实现里**未落地**
（`removeInstanceStamp` 无调用点）⇒ 属 **stop-ownership 的既有 backlog**，**超出本篇范围**；
本篇 D7 只把它写成**接线义务**（实现批必须补），并如实登记该偏离。

### critic 的验证建议 —— 本批已实测的一项

**cwd 基准实验（submodule 夹具，2026-12-13 一手实测）**：

| rev-parse 的 cwd | `--git-common-dir` | dirname | canonical `stateRoot` |
|---|---|---|---|
| submodule 工作树 | `<super>/.git/modules/vendor/sub` | `.git/modules/vendor`（**私有 git dir**） | `<super>`（superproject 工作树） |
| superproject | `<super>/.git` | `<super>` ✓ | `<super>` |

⇒ **以 `stateRoot` 为解析基准**才能让同一 superproject 的所有 submodule **共用一个检测域**
⇒ 证据已写进草案 D1。其余（ignore 口径复跑 / registry M1-M3）属**落盘批**的验证面。

## 当前状态

- **审稿链**：oracle 3 轮（REJECT / REJECT / REJECT ⇒ 逐条已修）+ critic 1 轮（**APPROVE_WITH_CONDITIONS**，**0 BLOCKER**，12 条 SHOULD_FIX + 6 条 NIT **全部已修**）⇒ **0 未闭 BLOCKER**。
- **草案仍未进 `docs/adr/`** ⇒ 等**用户批准**后落盘 + 同批补 registry 条目（`exempt` + `not-implemented` +
非空 `watch[]`（每条当前不存在）+ 独立 `exempt_evidence`）+ 三处指针（stop-ownership / SU 2026-12-11 /
inventory）+ CHANGELOG。
