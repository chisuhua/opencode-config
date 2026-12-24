---
状态: 待审查
优先级: P1
---

# improvement: build-prompt-adr-0068-0014-wording-sync — `prompts/build.md` 与 ADR-0068 D6 / ADR-0014 决策 6 对齐

> 5 段草稿。**起草：architect（受 rdd-workflow handoff `governance_tasks` 移交）；待 planner / metis 审查。**
> 来源：rdd-workflow 已签批 `ADR-0068`（D6/D7）与 `ADR-0014` 决策 6 的治理面移交项；
> 对应产品侧 change `align-gate-at-archive` / `debt-record-path-corpus-collision` / `share-review-debt-exemption-policy`。
> 执行路径：治理面（`prompts/build.md`）⇒ **oracle → critic**。

## Why

治理面 `prompts/build.md` 的措辞仍停留在产品侧已裁决前，与已签批 ADR 冲突：

1. **判据来源第 4 项（`prompts/build.md` §verifier 产出契约，`#4` 条）** 写：
   「ADR 的「Verification（可勾选验收判据）」章（经元数据 AC 映射对应到 change AC 编号）」。
   产品侧 `ADR-0068` D6 已裁决 **`chosen: exclude + 映射闭合`**：ADR 判据**不并入 AC 集**
   （`parse_acs` 保持唯一 AC 源，只读 proposal）；改为归档门做映射闭合校验
   （引用的 ADR 的 Verification 章非空且 ≥1 可勾选，复用 `_verification_findings`；
   每条判据需 `AC 映射 → AC-N` 或在 proposal AC 段反向标注；缺映射报 `unmapped_verification`，
   与 `missing_verification` 独立计数，默认 warning / `STRICT_CHANGE_GATE=yes` 升级）。
   ⇒ 现措辞会让 agent 把 ADR 章当第 4 个 AC 来源，与产品实际行为及 `classify_failure` 路由冲突。
2. **`.rddf/reviews` 的语义行（§verifier 状态落点等）** 只把 `.rddf/reviews` 描述为「验收报告/受阻记录」。
   产品侧 `ADR-0014` 决策 6 已把 `.rddf/reviews/` 定为 **committed 的执行期证据命名空间**，
   并新增 P2.5 债务回执落点 `.rddf/reviews/debt/<change>.md`；
   且 rdd-workflow 的 `_lib/deferral_registration.py::SCAN_DIRS` 会**递归扫描** `.rddf/reviews`（`rglob("*.md")`）
   —— 这意味着该目录下的任何文档（含债务回执）都会进入 deferral 措辞检查，噪声只能走
   `.rddf/deferral-exemptions.txt` 登记，**不得**为此新增排除分支。

## What Changes

1. **判据来源第 4 项改写**（`prompts/build.md` §verifier 产出契约「判据来源」列表第 4 条）：
   改为「ADR 的 Verification 章**不并入 AC 集**（ADR-0068 D6）：归档门做**映射闭合**校验 —— 引用 ADR 的章非空且
   ≥1 可勾选（复用 `_verification_findings`），每条判据需 `AC 映射 → AC-N` 或 proposal AC 段反向标注；
   缺映射报 `unmapped_verification`（与 `missing_verification` 独立计数，默认 warning /
   `STRICT_CHANGE_GATE=yes` 升级）；`parse_acs` 保持单源，ADR 前瞻判据不得灌进 feature AC 或 shape 基线」。
   - 同时检查 `prompts/build.md:271` 的「AC 映射」表述与之处口径一致（指向同一规则，不重复定义两套）。
2. **`.rddf/reviews` 语义行同步**：
   - `§verifier 状态落点`（约 `:380`，按字面检索）与服务契约相关行改为
     「产品落点 = `.rddf/reviews/`：**执行期证据（含审稿/验收报告、受阻记录、P2.5 债务回执
     `.rddf/reviews/debt/<change>.md`）**」；
   - 增补一句：rdd-workflow 侧 `_lib/deferral_registration.py::SCAN_DIRS` 递归扫描 `.rddf/reviews`；
     噪声只走 `.rddf/deferral-exemptions.txt` 登记（不得为此新增排除分支）。
3. 不改产品代码；仅文档/治理面措辞同步。

## Acceptance

- [ ] `prompts/build.md` 的「判据来源」第 4 项**不再**把 ADR Verification 章表述为 AC 集来源；
      含字面 `不并入 AC 集`（或等价明确否定）、`映射闭合`、`unmapped_verification`、`missing_verification`
      独立计数、`STRICT_CHANGE_GATE` 升级口径（按字面 grep 可判，不依赖行号）
- [ ] `prompts/build.md` 含字面 `执行期证据`、`P2.5 债务回执`、`.rddf/reviews/debt/`
- [ ] `prompts/build.md` 含 `deferral_registration` / `SCAN_DIRS` 递归扫描 `.rddf/reviews` 的说明，
      且含 `.rddf/deferral-exemptions.txt` 作为唯一救济阀
- [ ] `prompts/build.md:271` 的 AC 映射措辞与新的「映射闭合」口径不冲突（同一个定义，不复述两套）
- [ ] 全文不出现「ADR Verification 章作为第 4 个 AC 收集来源」的旧表述
- [ ] `bun test tests/` 全绿（含引用了 prompts/build.md 的守卫）
- [ ] 审查链：治理面（`prompts/**`）⇒ **oracle → critic**；`oracle` 判定行与 critic 审稿报告留档

## Capabilities

- **MUST**：治理面措辞与已签批 ADR（ADR-0068 D6/D7、ADR-0014 决策 6）单一事实一致。
- **MUST NOT**：不得把 `unmapped_verification` 写成 AC 集/判据来源第 2/4 项的扩张（它是归档门 signal）。
- **MUST NOT**：不得为 `.rddf/reviews` 的 deferral 扫描建议「新增排除分支」；只允许既有
  `.rddf/deferral-exemptions.txt` 救济阀。

## Impact

- 触及：仅 `prompts/build.md`（判据来源第 4 项 + `.rddf/reviews` 语义行；可能 1 处 AC 映射措辞对齐）。
- **审查**：治理面 ⇒ oracle → critic。
- **风险**：低（纯文档）；但 `prompts/build.md` 注入所有 agent 上下文 ⇒ 改后跑 `tests/config-guards.test.ts`
  确认无断言锚定旧措辞。
- **回滚**：`git revert` 即可。
