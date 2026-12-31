# FPO 退役决策包（供用户拍板）

> 日期：2027-01-01 ｜ 作者：build agent（材料，**不代决策**）
> 依据：`docs/architecture/rollback-retirement-order.md`（§3/§4）、`.rddf/reviews/rollback-g1-retirement-decision.md`、
> `.rddf/reviews/front-pipeline-checker-coverage-rollback.md` §⑦、`openspec/changes/build-side-orchestration-adr/proposal.md` AC-7。

## 1 需要你拍板的两件事

| # | 决策 | 我的推荐 |
|---|---|---|
| 1 | **是否真实退役 `front-pipeline-orchestration`（FPO）机制** | **退役**（它是整条有序退役链唯一的环 1 前置；不退役 ⇒ FEH / BSO / G1 / G2 共 10 条 `proving` 全部无法推进） |
| 2 | **拓扑**：A 同窗顺序退役 FPO+BSO / B FPO 先独立落一个提交、BSO 在 post-FPO HEAD 上 recut | **拓扑 B**（见 §5 理由） |

## 2 FPO 退役的精确范围（真源 = `.rddf/rollback/front-pipeline-orchestration.json`）

- `retire[]`: `["front-pipeline-orchestration"]` ⇒ registry 条目转 `retired` + `retired_at` + `retired_evidence` + 清 `proving_debt`，**清单自删**（`delete[]` 含自身）。
- `delete[]`（除清单自身）：`lib/pipeline-orchestration-check.ts`、`scripts/pipeline-orchestration-check.ts`、
  `tests/pipeline-orchestration.test.ts`、`tests/pipeline-orchestration-b2.test.ts`。
- `edits[]`（26 条）：回退 pipeline 编排在 `lib/delegate-async.ts`（含 B-2 导入块）、`prompts/front.md` / `prompts/plan.md`、
  `docs/front-delegate-*.md` 等处的接线。
- **不撤掉的东西**：G1 的异步派发面（`dispatch` / `sessions` / `suspend` / `cancel`）与 BSO 的 build adapter 主体
  —— 那是各自清单的事；FPO 退役只撤「管线编排」这一层。
- **当前态 favourable**：FPO 条目 `active`、无债、`last_drill = pass`（2026-12-31，`sha 694654d`，内容哈希 `30585257…`）⇒
  **清单本身可独立演练**，不需要先改清单。

## 3 退役影响面（有序链）

```
环 1  FPO (active, last_drill pass)   ← 本次决策对象
        ├─► FEH (proving, upstream_consumer)
        └─► BSO (proving, upstream_consumer)
              ├─► G1 组 4 条 + host-control-state-evidence-isolation (proving, 共 5 条)
              └─► G2 组 3 条 (proving)
```

- **FEH 只等 FPO**，**不等 BSO 的 recut** ⇒ FPO 退役后 FEH 即可独立推进。
- **BSO 的已知红**：FPO→BSO 有序联合演练红（`lib/delegate-async.ts` post-apply `:2658` 孤儿 `}` + 6 fail + 4 errors）
  ⇒ 出路③已裁定：**本批不做 recut，推迟到 FPO 真退役那批按 post-FPO 文本重生成 edits**
  （`.rddf/reviews/front-pipeline-checker-coverage-rollback.md` §⑦；AC-7 / Task 4）。
- **G1 清单缺口已补**（`a34cf59`：`retire[]` 5 条 / 名单 5 行清理 / A1 两处存活引用改写）⇒ 仍受 V16⑦ 拦（BSO 未 `retired`）。
- **G1↔G2 交叉边**（G1 删 `tests/delegate-async.test.ts`，G2 `edits` 仍编辑它）⇒ G1 退役同批须 rebase G2 / `plan-delegate` / `role-class-write-set`（**届时 `planDrill` 现算**）。

## 4 前置门（执行前逐条核）

1. **排空门**：真仓 `.rddf/state/pair.json` 无 `state ∈ {dispatching, active}` 的占槽条目；损坏 ⇒ fail-closed。
2. **真运行时基线**：`e2e-runtime` 上次 `last_ok_sha = e2eb59f3`，**289 个未测提交** ⇒ 一直因「工作树脏」拒绝运行
   （根因 = 仓库里 2 个**本会话之前就存在**的未跟踪文件，我未擅自删除）⇒ **建议先由你决定这 2 个文件的处置**，
   让 `e2e-runtime` 在干净树上跑一轮真实委托基线，再执行能力退役。
3. **机判门**：V16⑦（`retirement_requires` 上游已 `retired`）、M10（评审名单 ↔ 长期债集合双向相等）、
   `bun scripts/rollback-registry.ts` exit 0、**不带 `ROLLBACK_DRILL_CHILD`** 的 `bun test tests/` 全绿。
4. **提交纪律**（ADR D7）：清单改动**先提交**再演练（drill 基于 HEAD）⇒ 回填后提交/amend；**禁从 drill 副本拷回 `registry.json`**。

## 5 拓扑 A / B 取舍

| 拓扑 | 做法 | 优点 | 代价 / 风险 |
|---|---|---|---|
| **A** 同一原子窗口顺序退役 FPO + BSO | 副本从 pre-FPO HEAD 顺序 `applyDrill(FPO)` → `applyDrill(recut BSO)` ⇒ 外围 rebase ⇒ 非 drill 全量 + registry CLI ⇒ 真仓同批顺序落盘 | 一次落地窗口完成两环 | 单窗口爆炸半径大（两机制 + 外围 rebase + 评审名单同步同时落）；人工顺序 `applyDrill` **不能**用官方单清单 CLI 一次完成 |
| **B（推荐）** FPO 先落一个提交，BSO 批再 recut | FPO 按自身清单真实退役并提交 ⇒ 在 **post-FPO HEAD** 上 recut BSO（出路③）⇒ 官方**单清单** CLI 隔离演练 ⇒ 回填 `last_drill` ⇒ 再执行 BSO `retire[]` | 全程可用官方单清单 CLI、V8 内容哈希证据链与真树守卫闭环；每环独立可验证、可回退 | 多一个落地提交窗口；FPO 退役后其 `delete[]` 目标已不存在 ⇒ BSO 的 recut **必须**只锚 post-FPO 文本 |

**推荐 B 的理由**：本链已经有过一次「跨清单有序演练红」的教训（`FPO→BSO` 联合演练 `SyntaxError`），
把每环分别落到官方单清单 CLI 能验收的粒度，能把「下一环的红」归因到具体一环，而不是两环互锁后再排查。

## 6 明确不做

- ❌ 在 FPO 未 `retired` 时真执行 BSO / G1 的 `retire[]`（V16⑦ 机判必拒、零写入）。
- ❌ 现在就 recut BSO（出路③明确推迟到 FPO 真退役那批 ⇒ 现在做会被 rebase 掉 = 无效功）。
- ❌ 用未经 U14 人审的手工 `proving→active` 清债来洗掉 `retirement_requires`（绕过顺序门）。
- ❌ 未确认就 `git push`、或删除那 2 个历史未跟踪文件（用户工件）。

## 7 你回复后我立即执行的动作

- 若选「**退役 FPO + 拓扑 B**」：① 先按你的决定处理那 2 个未跟踪文件并跑 `e2e-runtime` 基线；
  ② 按 FPO 清单走排空门 → 隔离演练 → 真执行 `retire[]` → 非 drill 全量 + `bun scripts/rollback-registry.ts` 验收；
  ③ 在 post-FPO HEAD 上启动 BSO 的 recut 与 FEH 的独立退役准备。
- 若选「**暂不退役 FPO**」：整条链保持现状（10 条 `proving` 挂债），我转做其它无依赖事项。
