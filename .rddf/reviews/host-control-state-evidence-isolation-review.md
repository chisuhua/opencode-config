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

- **oracle 第 3 轮**：本 change 的 oracle 预算（1 + 1 复审）**已用满** ⇒ 第 3 轮**须用户批准**（只复核上述三处 diff）。
- **critic（arch 档）**：待 oracle 闭合后进行（本 change 的 critic 预算未用）。
- **用户批准**：批准后草案落 `docs/adr/ADR-host-control-state-evidence-isolation.md`（Status: Accepted）+
  同批补 registry 条目（`exempt` + `not-implemented` + 非空 `watch[]`（每条当前不存在）+ 独立 `exempt_evidence`）+
  三处指针（stop-ownership 后续修订 / SU 2026-12-11 裁定指针 / inventory 补登）+ CHANGELOG。
- **实现另案**：只消费本决策，不重复盘点。
