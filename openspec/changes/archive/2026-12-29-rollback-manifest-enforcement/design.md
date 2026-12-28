# rollback-manifest-enforcement —— M10 / V18 / V16⑦ / M5-V12 收窄（设计）

> **性质**：ADR `ADR-rollback-manifest-enforcement` 第 9 轮（Accepted）的**实现批** —— 不改 ADR 决策语义，只把已签批的 M10 / V18 / V16⑦ / M5 / V12 落成可机判形态 + 数据迁移 + 旧债清理 + 测试。
> **决策真源**：`docs/adr/ADR-rollback-manifest-enforcement.md`（M10 / V18 / V16 / V12 / D5b）。本文只写**实现落点与取舍**，不复述 ADR 结论。

## 1. 落点与边界

| 落点 | 职责 | 本批改动 |
|---|---|---|
| `lib/rollback-registry.ts` | **判据本体**（ADR D2 的 M1–M10 纯逻辑层） | M10 / V18 形状与评审周期；M5 / V12 收窄；`parseRegistry` 顶层字段保留 |
| `lib/rollback-drill.ts` | 回滚**执行面**（`planDrill` / `applyDrill`） | V16⑦ 退役顺序前置；`retire[]` 转态清 `proving_debt`；`normRel` 导出；`DrillProblem` 增可选 `mechanism` |
| `.rddf/rollback/registry.json` | 机制登记表（**结构化债务的唯一真源**） | 顶层 `proving_review_epoch: 1`；7 条 `proving` 各挂 `proving_debt` |
| `.rddf/rollback/delegate-knowledge-delivery.json` | G2 组清单 | `delete[]` 去掉旧债文件；`notes` 指针改指迁移后位置 |
| `.rddf/rollback/debt/delegate-knowledge-delivery.json` | 旧结构化债文件（**M10 形状不兼容**） | **删除** |
| `.rddf/rollback/README.md` | 人读退役顺序口径 | 第 4 型「已登记边」的证据指针改指 `registry.json` 的 `proving_debt` |
| `tests/rollback-registry.test.ts` | M1–M10 守卫 | 补 M10 / V18 正负向；改口 M5 / V12 既有用例 |
| `tests/rollback-drill.test.ts` | 执行面守卫 | 补 V16⑦ 正负向 + `retire[]` 清债 |
| `tests/rollback-manifests.test.ts` | 真树清单守卫 | 真树断言**只**放行 `retire_order_blocked` 一类，并校验被放行项的范围 |

**不在本批**（与 improvement 的 Impact 一致）：A0（BSO 清单 `plugins/delegate.ts` import 回退）· BSO 先退与受波清单 rebase · M10 多清单联合退役 · `proving_review_epoch` 推进到 2 · `tests/README.md:36` 覆盖行 · 历史文档（readiness / CHANGELOG / 旧 review）的旧路径改述 · U14 语义面机判化。

## 2. `proving_debt` 的形状（判别联合）

**唯一真源 = `registry.json`**（ADR D5b）。评审真源 = `.rddf/reviews/rollback-proving-review.md`（architect 写面）；registry 只是它的**投影**。

```
proving_debt {
  kind:                "bootstrap" | "upstream_consumer" | "interlocked"
  review_epoch:        integer ≥ 1        // 三方精确相等：registry 顶层 ≡ 评审文件 N ≡ 本值
  close_conditions:    string[]           // 逐 kind 约束（见下）
  retirement_requires?: string[]          // 仅 upstream_consumer 可带且必填
  evidence?:           string             // 归一化相对路径的普通文件
  since?:              "YYYY-MM-DD"       // 仅 bootstrap 可带且必填
}
```

| kind | `close_conditions` | `retirement_requires` | `evidence` | `since` | 进评审名单 |
|---|---|---|---|---|---|
| `upstream_consumer` | 非空 ⊆ `{upstream_retired, adr_decision}` 且**含** `upstream_retired` | **必填**非空；每项是存在的 registry `mechanism`、≠ 自身；跨条目成 **DAG** | 必填 | 禁 | **是** |
| `interlocked` | 恰为 `["adr_decision"]` | **禁** | 必填 | 禁 | **是** |
| `bootstrap` | 恰为 `["drill_pass"]` | **禁** | 可选 | **必填**（`since >= 评审日期`，同日允许） | **否** |

**未知字段 ⇒ 红**（`proving_debt` 的键集是闭集 ⇒ 拼错的字段不会被静默忽略）。
**非 `proving` 态残留 `proving_debt` ⇒ 红**（表态与债务不一致）。
**手工 `proving→active` 路径机器只判「同批清 `proving_debt`」**（残留 ⇒ 红）；`close_conditions` 只是**声明集合**，不作机器旁路（含 `adr_decision` 不豁免）—— 上游是否已 `retired` 归 **U14** 人审（转后快照已无 `retirement_requires`，机器判不了）。

### 2.1 `evidence` 的判据（形状面）

归一化相对路径（`normRel(p) === p` ⇒ `./x` 与 `a//b` 均红）、非绝对、不含 `..`、resolve 不出仓；**必须是普通文件**（目录 ⇒ 红）；归一化后 ≠ 本条目 `adr_primary` 且 ≠ `.rddf/rollback/registry.json`（自证不算证据）。

### 2.2 评审真源的解析（周期面）

`.rddf/reviews/rollback-proving-review.md` 全文：

- **恰好 1 个** `<!-- proving-review-epoch: <N> -->`（`N ≥ 1` 整数）；
- **恰好 1 个** `<!-- proving-review-date: YYYY-MM-DD -->`（**合法日历日期** ⇒ `2026-13-01` 红）；
- 其余行：忽略**空行**、**标题行**（`#` 开头）、**HTML 注释行**；其余逐行必须匹配 `- <mechanism> <kind>`（**恰好两个 token**，行尾空白 / CRLF 归一）；
- `kind ∈ {upstream_consumer, interlocked}`（`bootstrap` 出现在名单 ⇒ 红 —— bootstrap 只能当期，不能续期）；
- 名单内 `mechanism` 重复 ⇒ 红。

**三方精确相等**：`proving_debt.review_epoch === registry.proving_review_epoch === 评审文件 N`。
**名单 ↔ 长期债双向相等**：挂 `upstream_consumer` / `interlocked` 的条目机制集合与名单机制集合**双向相等**，且每条 `kind` 一致。
**零债豁免**：没有任何 `proving_debt` 时，评审文件与顶层 epoch **均可缺省**（按 0 / 无记录）；一旦存在**任一** `proving_debt`（含仅 `bootstrap`），评审文件（含 date 注释）与顶层 epoch **必填**（首次挂债必须同批建评审文件 + 写顶层投影）。

## 3. 退役顺序前置（V16⑦，`planDrill` 面）

待退役条目若带 `proving_debt.retirement_requires`，每个目标机制 T 必须满足其一：

1. **应用前** registry 里 `T.state === "retired"`；或
2. `T` 也在**本清单同一 `retire[]`** 内。

否则 ⇒ `ProblemKind = "retire_order_blocked"`（**独立** kind，不与 `retire_invalid` 混 —— 结构错配与顺序未满足是两类问题）。

**校验材料 = 应用前的 registry 原文**（`edits` 模拟之前读）—— 与 V16①–⑥ 同源，避免状态自指。
**校验与变异分离**：V16⑦ 的判定发生在**任何** `e.state = "retired"` / `delete` 之前；一旦有 `retire_order_blocked`，`planDrill` 不产生 registry 写入 ⇒ `applyDrill` 抛 `DrillError` 且**隔离副本内 `registry.json` 与清单字节未变**。
**转态清债**：`retire[]` 转态时 `delete e.proving_debt`（非 `proving` 不得残留）；`last_drill` **保留**（ADR D5 未要求删，M6 不查）。
**不顺手放宽 V16④**：跨清单 `retire[]` 仍非法（联合退役另案）。

### 3.1 真树断言的放行边界（碰撞 A）

M10 数据落地后，BSO（`build-side-orchestration`）仍 `active` ⇒ G1 / G2 的 `planDrill` 会**如实**报 `retire_order_blocked`（按设计：G1/G2 暂不得真退役，直到 BSO 先退并 rebase）。

⇒ `tests/rollback-manifests.test.ts` 的真树断言**只**放行这一类：

- `problems.filter(p => p.kind !== "retire_order_blocked")` 必须为空 —— `retire_invalid` / `find_count` / `missing_file` / `path_overlap` 等**一切结构问题照红**；
- 被放行的每一条必须**逐条**落在登记范围内：`path === ".rddf/rollback/registry.json"`、机制 ∈ 当前 7 条挂长期债的 `proving` 机制、且其 `retirement_requires` 目标当前**非** `retired`（否则 ⇒ 用例红，不静默吞掉真正的错配）。

## 4. `verify.commands` 收窄（M5 / V12）

```
允许集合 = DEFAULT_VERIFY ∪ registry.verify_allowlist[]      // 逐元素精确相等
判据 = 非空 ∧ (至少一条 ∈ DEFAULT_VERIFY) ∧ (每条 ∈ 允许集合)
```

**旧口径**（`.some(...) == DEFAULT_VERIFY || ∈ allowlist`）允许「清单只留一条收窄命令、把默认整包验证删掉」而仍绿 ⇒ 收窄。

**allowlist 的 argv 形态约束**（ADR V12）：

- `argv[0] ∈ {bun, bash, node, python3}`；
- `bun` ⇒ 第二 token 为 `test`，**或**是**存在**的 `scripts/` / `tests/` 普通文件（`["bun","-e","x"]` ⇒ 红）；
- shell / 解释器 ⇒ **首个脚本操作数之前**禁 `-c` / `-e` / `--eval` / `-p`（含 `sh -c` / `bash -c`）；且 argv 须含**至少一个存在的** `tests/` / `scripts/` 普通文件（目录不算 ⇒ `["bash","tests/"]` 红）；
- 空 argv / 指向不存在或非普通文件 ⇒ 红（`parseRegistry` 已拒空数组；argv 形态在 `checkRegistry` 判，因需文件系统）。

**存量举证**：`.rddf/rollback/*.json` 共 14 份清单，`verify.commands` **全部**为 `[["bun","test","tests/"]]`（= `DEFAULT_VERIFY`）且 `registry.verify_allowlist` **未设置** ⇒ 收窄后**零误红**。

## 5. 数据迁移与旧债清理（原子同批）

### 5.1 registry

顶层 `proving_review_epoch: 1`（顶层位置与条目顺序无关）。7 条 `proving` 各挂：

| 组 | 机制 | `evidence` |
|---|---|---|
| G1（`delegate-slot-kernel` 清单） | `front-multi-backend` / `front-stop-confirmation` / `front-stop-ownership` / `front-cancel-release` | `.rddf/reviews/rollback-g1-retirement-decision.md` |
| G2（`delegate-knowledge-delivery` 清单） | `front-knowledge-capability` / `delegate-delivery-evidence` / `delegate-commit-attribution` | `.rddf/reviews/front-switch-governance-review.md`（§6-5） |

全体：`kind: "upstream_consumer"`、`retirement_requires: ["build-side-orchestration"]`、`close_conditions: ["upstream_retired","adr_decision"]`、`review_epoch: 1`、**无** `since`。
⚠ **不得**把旧债文件的 `close_conditions` **对象数组**搬进 registry（M10 的形状是**字符串集合**）。

census 不变：`active=15 / proving=7 / exempt=6 / unmanifested=1`。

### 5.2 旧债文件与指针（碰撞 C）

删除 `.rddf/rollback/debt/delegate-knowledge-delivery.json`（旧形状：对象数组 `close_conditions` + `observed_failure` + `forbidden_shortcuts`，M10 不兼容，且它**不在** M1 的顶层扫描面内 ⇒ 删它不触发误扫）。**同一提交**内：

1. 从 G2 清单的 `delete[]` 移除该路径（否则真树 `planDrill` 报 `missing_file` ⇒ 套件红）；
2. registry 的 G2 三条 `notes`、G2 清单 `notes`、`.rddf/rollback/README.md` 第 4 型的「已登记边」证据指针 —— 改指 `registry.json` 的 `proving_debt`；
3. `grep -rn 'debt/delegate-knowledge-delivery'` 只剩**历史记述**（readiness / CHANGELOG / 旧 review）与测试夹具；**历史文档不改**。

## 6. 已知后果（如实登记，不假装覆盖）

- **M10 生效后 G1/G2 的 drill 会被拒**：`retire_order_blocked` 是**设计内**的门（G1/G2 暂不应真退役）。真退役须先退 BSO 并 rebase（后续批次）。
- **长期债机制退役时须同批更新评审名单**：名单与「挂长期债集合」**双向相等** ⇒ 机制转 `retired`（债被清）后，评审真源的**对应 `- <mechanism> <kind>` 成员行必须同批移除** ⇒ 否则 M10 变红（`retire[]` 只改 `registry.json`，**不同步**评审真源）。⚠ **只推进 epoch 无效** —— 成员行仍在 ⇒ 双向仍不等。全部 **`proving_debt`（含 `bootstrap`）**清零时，评审文件与顶层 `proving_review_epoch` 可同批删除/缺省；**若仅剩 `bootstrap` 债** ⇒ 须保留评审文件与**相等**的 epoch（成员名单可为空）—— 机器判据的豁免条件是「零 `proving_debt`」，不是「零长期债」。该同步的落地方式（清单 `edits` 随 `applyDrill` 原子落盘 / architect 同批改评审真源）属 BSO 先退 + G1/G2 rebase 批；本批只把口径写对（见 `.rddf/rollback/README.md` 第 9 条 runbook）。
- **U14 语义面仍归评审**：评审是否真发生、`retirement_requires` 边是否真对应依赖、`evidence` 是否与债相关、`bootstrap` 的 `since` 是否伪造、手工 `proving→active` 的上游前置 —— 机器只判形状 / 证据存在 / 周期一致。
- **`registry.json` 是债务的唯一结构化真源**；`evidence` 只承载人读叙事。

## 7. 审查链

`lib/**` 属**机制面**（决定「谁被允许写什么」「门控何时生效」）⇒ 本批改动必须经**治理面** oracle（显式 `审查域: 治理面`）→ critic，**0 BLOCKER** 才可收口；`registry.json` + `lib/**` + G2 清单/旧债删除/指针 + tests **同批原子提交**（避免 epoch 短暂不等与中间红窗）。
