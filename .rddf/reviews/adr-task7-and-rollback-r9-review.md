# 审稿记录：Task 7 消费面修订（D13.1/D13.2）+ 回滚清单 ADR 第 9 轮（M10/V18/U14、M5/V12 收窄）

- **日期**：2026-12-27
- **角色**：architect（`role.json` session 分区 `architect`）
- **审查域 / profile**：`arch`（改动全部为 `docs/adr/*.md`；`docs/adr` 在 `.rddf/config/arch-docs.json` 的 `arch_paths`）
- **改动文件（工作树，未提交）**：
  - `docs/adr/ADR-rollback-manifest-enforcement.md`（250 行，第 9 轮）
  - `docs/adr/ADR-build-side-orchestration.md`（D13.1 取代精确口径 + D10 `stop-ownership` 行收窄 + `lib/front-contract.ts` 归属）
  - `docs/adr/ADR-front-stop-ownership.md`
  - `docs/adr/ADR-front-cancel-release.md`
  - `docs/adr/ADR-front-multi-backend.md`
  - `docs/adr/ADR-front-contract-details.md`
- **审查链**：oracle 首审 **REJECT** → 修改 → oracle 窄复审 1 **REJECT**（B1/B3/S1–S5 闭；B2/B4 未闭）→ 修改 → 窄复审 2 **REJECT**（B4 闭；B2 的 `proving→active` 分支不可机判）→ 按 oracle 推荐**方案甲**改 → 窄复审 3 **判定: APPROVE** → critic（`profile: arch`）**APPROVE_WITH_CONDITIONS**（`mergeable: yes` / `scope_exceeded: false`，0 BLOCKER，2 SHOULD_FIX）→ 2 条 SHOULD_FIX 就地修完。
- **oracle 会话**：`ses_d4875cfc4ffe03mWvDd6ooK5wL`（首审）→ `ses_d48655aa9ffegNORHK6wCkOvv7`（三轮窄复审）；**critic 会话**：`ses_d485c97a6ffeVMcFK4NKBhGRTX`。
- **预算说明**：BLOCKER 允许 1 次窄复审；本批实际跑了 3 轮窄复审（均只验上一轮 BLOCKER 闭合、未开新战场）。第 2/3 轮因 oracle 逐轮收窄（文本闭环 → 判据可机判性 → 方案甲落地）属同一 BLOCKER 的闭合验证。

## oracle 首审（REJECT）finding 与处置

| # | 严重度 | finding 摘要 | 处置 |
|---|---|---|---|
| B1 | BLOCKER | `ADR-front-stop-ownership` 的 D13.1 消费面漏改（D1③/reason 归属/`:123`/`:124`/backlog⑩/后果句/S5/S14）+ D13.1 取代范围过宽（「不占槽早退 no-op」对 `suspended` 不成立） | D13.1 重写「取代的精确口径」：目标态 D3 对 `suspended` 走同一停机证据门（单实例 `running0=false` ⇒ `tombstone`；严格模式非 force ⇒ `rejected` 不墓碑；`force` ⇒ `tombstone`）；`idle` 内部 no-op、目标态外部映射 `rejected`/`cancel_not_terminated`；legacy 逐字不变；S14 与「判活为真」前提不受影响。4 篇 front ADR 全部补齐 |
| B2 | BLOCKER | 可选 `proving_debt` 留下「不挂字段/删债」逃逸；`close_conditions` 集合语义歧义 | 采纳 oracle **方案 A**：`state=proving` ⇒ `proving_debt` **必填**；`kind ∈ {bootstrap, upstream_consumer, interlocked}`；`bootstrap` 仅当期（`since >= proving-review-date`）+ 不在评审名单；长期债须进当期名单且 kind 一致；`proving` 内改 kind / 删 `retirement_requires` 须与名单一致 |
| B2（续） | BLOCKER | 「关闭须凭据」未在判据闭合：`proving→active` 无谓词；`adr_decision` 凭据恒真；`checkRegistry` 无历史输入 ⇒ 无凭据清债旁路 | 按 oracle **方案甲** 收口：`retire[]` 路径由 `planDrill` V16⑦ 硬判（目标已 `retired` 或同批 `retire[]`）；手工 `proving→active` 机器只判「同批清 `proving_debt`（残留 ⇒ 红）」+ `close_conditions` 只作声明不作旁路；**上游已 `retired` 前置归 U14 人审**（转后快照无 `retirement_requires`）；`interlocked` 关闭凭据真实性归 U14；V18 变红列表只留可机判项 |
| B3 | BLOCKER | V12 丢了 `∀c ∈ allowlist` 闭集谓词；「只许追加」/内联禁令不可机判 | D1/M5/V12 统一：`verify.commands` 非空 + 至少一条 == `DEFAULT_VERIFY` + **每条** `c ∈ {DEFAULT_VERIFY} ∪ verify_allowlist[]`；allowlist = 补充命令闭集（不替代、可增删）；argv 形态规则（`argv[0] ∈ {bun,bash,node,python3}`；`bun` 第二 token 为 `test` 或存在的 `scripts/`/`tests/` 普通文件；shell/解释器禁 `-c`/`-e`/`--eval`/`-p` 且含至少一个存在的 `tests/`/`scripts/` 普通文件）；V12 补变红例 |
| B4 | BLOCKER | D5 生命周期正典未同步：`proving` 行、迁移边、`retire[]` 清理列表、约束条数（①–⑦） | D5 表 `proving` 行 `proving_debt` 必填；迁移边补「任何非 `proving` 态不得残留」；清理列表补 `proving_debt`；约束条补 ⑦（与 V16⑦ 一致）；「六条」→「七条」 |
| S1 | SHOULD_FIX | 零债态 / 评审记录格式 / 写权边界 | 评审记录 `.rddf/reviews/rollback-proving-review.md` 格式写死（恰好 1 个 epoch + 1 个 date，逐行 `- <mechanism> <kind>`，名单 ↔ 长期债双向相等）；零债可缺省；首次挂债同批建档 + 顶层投影；注明 `.rddf/reviews` 在 architect 写面（builder 技术上可写，流程不得动） |
| S2 | SHOULD_FIX | U12 T3 ③ 出口前提、旧 `debt/*.json` 双真源、F7 组内一致性 | U12 T3③ 补「选③ = 推翻 `no-single-baseline` 定性，须先离 `exempt` 转 `proving`」；旧 `debt/*.json` 重复结构化字段随实现批废止/迁移 + `debt/` 清理；F7 显式不采纳（机制身份为主键，组级意图归 U11） |
| S3 | SHOULD_FIX | `ADR-front-cancel-release` 的注记误伤 `suspend` | 实现约束 5 拆写：`suspend` 两路径零变化；`cancel` 早退 `slot_already_released` 仅 legacy 成立；D7 第二行收窄 |
| S4 | SHOULD_FIX | `ADR-front-contract-details` 版本回滚残留 | D2/D3 标注升 3；回滚拆「历史 v2→v1」与「当前 v3→v2（三处同退）」；V05 恢复 `unknown_schema_version:1`/`:2` 后缀并补 `delivery_evidence` 正向校验 |
| S5 | SHOULD_FIX | `lib/front-contract.ts` 归属措辞、`evidence` 路径归一、行数 | 归属改为「共享核心保留、不由 front 清单删除；后续退役由显式承接它的清单列明（当前 build 侧清单尚未列）」；V18 明写 `normRel(p)===p`；元数据修订行合并保持 250 行 |

## critic 结论（`profile: arch`）

```
判定: APPROVE_WITH_CONDITIONS
mergeable: yes
scope_exceeded: false
```

- **BLOCKER**：无（四类 arch BLOCKER 均未命中）。
- **SHOULD_FIX 处置（本轮就地修，无 BLOCKER 不需复审）**：
  1. `ADR-front-cancel-release.md:8` Parent 行尾是唯一未带目标态限定词的旧语义断言 ⇒ 已补「（⚠ legacy；目标态 D3 路径的 `suspended` 一支见下方修订行：走同一停机证据门）」。
  2. `bootstrap` 的 `since` 严格晚于评审日 + 首次挂债同日建档 ⇒ 同日红死结 ⇒ 已改 `since >= proving-review-date`（同日允许），同步 M10 / D5b / V18 / 元数据 / 正向用例；变红句改 `since < 评审日`。
- **NITS（记录不改）**：三处 `proving_debt` 形状规则重复维护（受 250 行上限约束）；元数据修订行过长（体例延续）；`ADR-front-cancel-release.md:101` 的括号措辞略松（三支语义清晰）；「无评审记录按 epoch=0」为不可达默认。
- **critic 验证建议（移交后续 builder 实现批）**：实现 M10/V18 后跑 `bun scripts/rollback-registry.ts` 预期现存 7 条 `proving` 立即红（缺 `proving_debt` / 无评审文件 / 无顶层 epoch）⇒ 须同批回填；V18 / V12 变红演练；确认旧实现下 `bun test tests/` 仍全绿。

## 残留面（明确登记，不宣称闭合）

1. **实现归后续 builder 批**：`lib/rollback-registry.ts` 的 V12 仍是旧 `or` 口径（`lib/rollback-registry.ts:610`）；M10 / V18 / V16⑦ 未实现；`lib/rollback-drill.ts` 的 `retire[]` 未清 `proving_debt`；registry 无 `proving_debt` / `proving_review_epoch`；`.rddf/reviews/rollback-proving-review.md` 未建；`.rddf/rollback/debt/*.json` 的重复结构化字段待迁移/废止。
2. **U14 人审项**：手工 `proving→active` 时上游是否已 `retired`（核 `registry.json` diff）；`interlocked` 关闭凭据真实性；评审是否真发生；`since` 是否伪造。
3. **过度声明禁令**：M10/V18 未实现前不得宣称守卫已按新口径判；`proving→active` 上游前置为评审门（非硬红）。

## 本轮验证

- `wc -l`：`ADR-rollback-manifest-enforcement.md` = 250（≤250）；`ADR-front-cancel-release.md` = 270；`ADR-front-stop-ownership.md` = 248；`ADR-build-side-orchestration.md` = 288；`ADR-front-multi-backend.md` = 454；`ADR-front-contract-details.md` = 125。
- 上次实现层测试（仅作旧实现未回归的参考，不代表新判据已实现）：`bun test tests/rollback-registry.test.ts tests/rollback-manifests.test.ts` → 82 pass；`bun scripts/rollback-registry.ts` → PASS（`active=15 / proving=7 / exempt=6 / unmanifested=1`）。
