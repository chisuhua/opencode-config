# 治理面审稿记录：front-user-interface-boundary（Task 4 治理面）

> 对象：change `front-user-interface-boundary` 的治理面改动
> - `prompts/front.md` §八「用户级界面边界（ADR-front-user-interface-boundary；目标态与过渡期）」
> - `tests/config-guards.test.ts`：describe「front 用户级界面契约」AC-B1..B4 + 新增文件闸门 EXPECTED（`docs/front-user-interface-contract.md`、`lib/front-contract.ts`）
> - `.rddf/rollback/front-user-interface-boundary.json`（find 锚点）
> 真源：`docs/adr/ADR-front-user-interface-boundary.md`（Accepted）；命名权威：`docs/front-user-interface-contract.md`
> 日期：2026-12-23｜审查者：oracle（治理面）→ critic（arch, build 混合档）

## 1. oracle（治理面）：`治理面判定: PASS-WITH-NOTES`

根因/发现：
- 过渡期声明与 ADR 一致（切换条件「build 侧编排 ADR 签批 **且** adapter 功能对等 + 双协议 contract test 通过」+ 不授权移除/绕过旧路径）；§1–§7 旧路径在过渡期仍有效。
- 中等缺口：§4.1 直读状态的目标态替代关系未投影进 §八（ADR D4.2：过渡期保留，切换后 D3 status 取代）。
- 守卫：AC-B1 未钉住切换条件合取（「且→或」仍绿）；AC-B3 五个知识 agent 名已被旧 §1/§2.1 满足；AC-B2/B4 锚点偏弱；未登记漏检边界；其中 `plan_ref` / 不得授权派发 build 有增量判别力。
- 授权/耦合：信封是数据不是授权与用户预批路径可执行闭环；未扩大依赖面棘轮 token；EXPECTED 两处增项正确。

处置（已落）：
- §八 补「时态」句（§1–§7 是切换前现行规则；§八全节在切换点前不生效；§4.1 过渡期保留，切换后由 D3 status 取代）。
- AC-B1 改**§八段内**锚点 + 钉住切换条件五锚点（含「且」/adapter 功能对等/双协议 contract test 通过/不授权移除/绕过）+ **变异反证**（且→或、删 adapter 条件、删 contract test 条件均判红）。
- AC-B2/B3 改段内断言；AC-B4 改段内 + 契约文件读取移入 test；新增 §4.1 生命周期锚点。

## 2. critic（arch, build 混合档）：**APPROVE** / `mergeable: yes` / `scope_exceeded: false`

- 0 BLOCKER / 0 SHOULD_FIX；未发现与已签批 ADR 冲突、时态指令矛盾、决策二义或越权。
- build 档核对：`lib/front-contract.ts` 与契约文档枚举/fail-closed 冲突规则逐条一致；AC-B1 段内切片与变异反证有效；`FORBIDDEN_HANDLE_TOKENS` 黑名单不扩大棘轮。
- NITS（已处置）：
  1. front.md §八「§八能力」→ 统一「§八全节在切换点前不生效」（已改）。
  2. 契约文档补「handle 禁用子串判定归实现 `lib/front-contract.ts` 的 `FORBIDDEN_HANDLE_TOKENS`」（已补）。
  3. AC-B1 变异依赖「且」首次出现位置（失败方向安全，仅记录，不改）。

## 3. 验证（worktree）

- `bun test tests/config-guards.test.ts tests/front-boundary-guard.test.ts tests/front-contract.test.ts` → 213 pass
- `bun test tests/rollback-manifests.test.ts tests/rollback-registry.test.ts` → 75 pass
- 定向回归后全量 `bun test tests/`（worktree）→ 见提交后复核。

## 4. 治理面清单补充 + V10 人工留档化

- **治理面精确清单（按 `.rddf/config/governance-paths.json`）**：
  - `prompts/front.md`（§八）— architect 批（本批同批 oracle→critic 审稿如上）
  - `tests/config-guards.test.ts`（AC-B1..B4 + 新增文件闸门 EXPECTED）— 同批
  - `scripts/front-contract-check.ts`（`scripts/` 命中治理面；critic build 档已对照 spec 审查）
  - `lib/front-contract.ts`、`docs/front-user-interface-contract.md` → 机制/规格（非治理面）；`opencode.jsonc` 本批无改动。
- **V10 人工留档化（抽检记录 + 签署人）**：
  - 证据文件：本文件 + `.rddf/reviews/adr-front-user-interface-boundary-review.md`
  - 检查清单：① front prompt/契约无新增 build 内部知识（`bun scripts/front-contract-check.ts` 0 violations；§八 用中文类别名避开 token）；② 信封是数据不是授权（AC-B tests）；③ §八 时态/过渡期声明保旧路径。
  - 签署人：oracle（治理面 PASS-WITH-NOTES）、critic（arch/build APPROVE）；抽检执行：verifier。
