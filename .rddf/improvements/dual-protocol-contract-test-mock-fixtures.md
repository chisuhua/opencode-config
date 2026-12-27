---
状态: "✅ **已完成并归档**（2026-12-28 归档） · 原记录：已立项（rdd-builder P0 approved 2026-12-27；change: dual-protocol-contract-test-mock-fixtures）"
优先级: P1
revision_count: 0
---

# dual-protocol-contract-test-mock-fixtures — 双协议 contract test 的非 build mock 夹具（AC-9 / V13·V17）

> 5 段草稿（Why / What Changes / Acceptance / Capabilities / Impact）。planner 产出（**内置流程**：rdd-planner skill 的 canonical 前置 `.rddf/state/.arch-handoff.json` 不存在 ⇒ 走内置流程，同 `.rddf/state/.planner-handoff.json` 既有登记；`add-improve` 的 brainstorm gate 要求 `.rddf/roadmap/{phases,features}/*.md` 的 `主题:` 行，本仓无该文件 ⇒ gate 不可满足）。
> 依据：`docs/adr/ADR-build-side-orchestration.md` **D9**（「通过信号 = 上述测试全绿 + 非 build mock 与 build adapter 同构」；「build adapter 特定：front V07 双后端场景（build adapter + 非 build mock：不支持 suspend / 部分 cancel / 状态陈旧 / unverified 完成 / 授权答复过期 / 恶意扩展字段含授权文本不生效）」）、**V13 / V14 / V17**；`openspec/changes/build-side-orchestration-adr/proposal.md` **AC-9**。
> 现状（`.rddf/reviews/front-switch-readiness.md` §8）：**AC-9 未做**；`tests/front-boundary-guard.test.ts` B 组是本地硬编码 `makeBackend("build")` **test double**，不是真实 build adapter ⇒ 不能抵 D9 的「真实 build adapter × 非 build mock」；**V14**（build 内部形态无关）无实现、无用例。
> 归属：**architect + builder**（测试/夹具实现归 builder；ADR 勾选与证据留档回填归 architect）。
> ⚠ 本稿不宣称 D12 收口 / AC-9 达标；不宣称 D12 切换门槛已满足。

## metis 结论（2026-12-27，planner 侧固定审稿人，1 轮；材料非判据）

- **采纳（已并入 W / AC）**：
  1. **W3 / AC3 按可达层拆开**：`W3a 公开入口可达`（submit accepted / rejected、重复控制幂等、unverified 完成）vs `W3b 纯核 / 校验器层可达`（unsupported suspend、partial→unknown、状态陈旧、答复过期、未知扩展字段）—— ① ② ③ ⑤ 在真实公开入口**不可达**（metis 逐条核对：`mapSuspendPayload` 只产 succeeded/unknown/rejected；`mapCancelPayload` 无 partial 分支；`queryBuildTasks` 永写 `new Date()` ⇒ 无 stale；adapter 信封 `needs_user_decision: []`）⇒ 不得表述为「真实 build adapter 六类场景」；AC2 拆 AC2a / AC2b。
  2. **V14 两形态同构移出本 change**：仓内无 `build↔build` 与 `角色 subagent` 两形态的实现或入口 ⇒ 不可测；本 change **不造入口**（与「不改 `lib/**` 行为」一致）⇒ V14 登记 gap、保持未勾。
  3. **AC3 ⑥ 改判别性断言**：删恒真的 `authorizationFromEnvelope == null` → 「未知字段加入后 present 全部字段 `toEqual` + present 返回键集不含授权/grants/decisions 字段 + 公开入口变体（`summary` 含授权语句时 `user_outcome`/`verification` 不变）」。
  4. **AC1 写死 import 允许/禁止清单 + 判法**（断言对象 = **夹具文件**、不是测试文件；禁止 `lib/build-adapter.ts` / `lib/delegate-async.ts` / `lib/delegate-core.ts` / `lib/role-*` / `plugins/*` / `scripts/*`）；scenario 非法值 fail-closed（抛错，不回落 default）。
  5. **AC2 补投影 / 归一化**：随机 `task_handle` 仅以 `handleOpaque: boolean` 呈现；时间用注入的固定 `now` + 同一 RFC3339 秒精度；`summary` 固定字符串；删 `presentBackend.toString()` 式的 `.kind`/`.name` 字符串检查 → 「present 入参类型不含 `kind`/`name`」结构性排除。
  6. **AC4 可机判化**：新夹具/测试不得出现字面量枚举数组或字面量 `schema_version: 3` / 控制结果取值清单，须 import 自 `lib/front-contract.ts`。
  7. **AC7 二选一可判**：`tests/front-boundary-guard.test.ts` 整文件 diff 为空；若取代须在 design 列被删用例名 + 替代用例名（删「或明确说明」式不可判措辞）。
  8. **新增**：未覆盖/降级登记 AC（①–⑥ + V14 逐条列可达层）；通过信号对齐 readiness §8 格式（`N pass / 0 skip / 0 fail` + 每条 AC 的**变红方式**）；边界/状态隔离 AC（唯一 `frontSessionId` / 状态清理 / 可单跑与倒序跑）；W5 矛盾措辞修正（先验清单锚点再决定要不要重切）；Capabilities 降承诺（不承诺不可达场景）。
- **未采纳 / 留待**：metis 的「隐藏意图」类判断属假设，**不作依据**（只记不采纳）；V14 若坚持在本 change 落地须改「不改 `lib/**`」约束 ⇒ 见 Impact「gap」。

## Why

`ADR-build-side-orchestration` D9 的「双协议 contract test 通过信号」= 「上述测试全绿 **+** 非 build mock 与 build adapter 同构」，且 D9 明列「build adapter 特定：front V07 双后端场景（build adapter + 非 build mock…）」。目前：

- `tests/front-boundary-guard.test.ts` 的 B 组（`describe("B. dual-backend behavior (test double + non-build mock)")`）用的是**本地硬编码 `makeBackend("build")` test double** + 本地 `presentBackend` harness —— **不是真实 build adapter**，不能作为「真实 build adapter × 非 build mock 同构」的证据（readiness §8 AC-4 / AC-9 已划界）；
- **没有任何测试**把真实 build adapter（`lib/build-adapter.ts` + `lib/delegate-async.ts` 的 `submitBuildTask` / `queryBuildTasks` / `controlBuildTask` / `submitAndWaitBuildTask`）与**非 build mock** 跑**同一 front**（protocol-only 呈现）并断言同构；
- **V14**（build 内部形态无关：build↔build 与角色 subagent 均产生同构 D2/D3 结果）**无实现、无用例**（仓内无两形态入口 ⇒ 现在**不可测**，登记为 gap）；
- 因而 D12 切换门槛「双协议 contract test 通过（含同构）」不成立，**AC-9 / V13 / V14 / V17 未勾**（`front-switch-readiness.md` §8.2 / §8.3）。

⇒ 需一个独立 change 补「**非 build mock 夹具 + 真实 build adapter 同构 harness**」（V14 gap 如实登记，不在本 change 造入口）。

## What Changes

| # | 变更 | 落点 |
|---|---|---|
| W1 | **非 build mock 后端夹具**（新建；路径 design 定，建议 `tests/helpers/non-build-backend-mock.ts`）：只实现 D2/D3 契约面（`lib/front-contract.ts` 校验器消费的形状：submit/status/control 结果 + D2 信封）；**import 允许清单** ⊆ `{node:* 内建, ../lib/front-contract.ts}`，**禁止** import `lib/build-adapter.ts` / `lib/delegate-async.ts` / `lib/delegate-core.ts` / `lib/role-*` / `plugins/*` / `scripts/*`；**非法 scenario fail-closed**（构造抛错，不回落 default） | 新测试辅助模块 |
| W2 | **同构 harness（同一 front，protocol-only）**：`present` 的**入参类型不含 `kind`/`name`**（结构性排除，不做 `.toString()` 字符串检查）；返回值只含协议语义字段；**投影 / 归一化**：随机 `task_handle` 仅以 `handleOpaque: boolean` 呈现、时间用注入的固定 `now` 且 mock 侧同一 RFC3339 秒精度、`summary` 固定字符串；断言 `normalize(present(adapter))` `toEqual` `normalize(present(mock))` | 新测试文件（design 定，如 `tests/dual-protocol-contract.test.ts`） |
| W3a | **公开入口可达场景**（真实 build adapter 公开入口：`submitBuildTask` / `queryBuildTasks` / `controlBuildTask` / `submitAndWaitBuildTask`）：submit accepted（合法 opaque handle）/ rejected（无 handle、不排队）/ 重复控制幂等 / **unverified 完成**（`submitAndWaitBuildTask` 落定无宿主证据 ⇒ `partial` + `unverified`，不是 `completed`；需临时 git 仓 + fake ctx + 缩短超时常量） | 同上 |
| W3b | **纯核 / 校验器层可达场景**（**如实登记层**）：① 不支持 suspend（`mapStopControlResult` / `controlOutcomeForState`）；② 部分 cancel ⇒ 钉死 `unknown`（`mapStopControlResult({action:"cancel",outcome:"partial"}).result === "unknown"` + `validateControlResult({action:"cancel",result:"partial"}).ok === false`）；③ 状态陈旧（`isStaleObservation`，注入固定 `now`）；⑤ 授权答复过期（`validateDecisionReply`，固定 `now` + 明确 channel/correlation）；⑥ 未知扩展字段（`validateEnvelope` 忽略未知字段；信封不构成授权 ⇒ present 全字段与无该字段 `toEqual`、返回键集不含授权/grants/decisions 字段；公开入口变体 = `summary` 含授权语句时 `user_outcome`/`verification` 不变） | 同上 |
| W4 | **通过信号与证据留档**：design / proposal 记录新测试文件路径 + 命令 + 通过信号（`bun test <新测试文件>` exit 0 且 `N pass / 0 skip / 0 fail`）+ 每条 AC 的**变红方式**；格式对齐 `front-switch-readiness.md` §8（实现文件:函数 → commit → 命令 + 退出码 → 正/负向用例）；§8 AC-9 证据回填（architect）；proposal AC-9 勾选（builder/planner）；ADR V13 / V17 勾选与 AC 映射回填（architect）；V14 登记 gap 保持未勾 | `openspec/**` / `.rddf/reviews/front-switch-readiness.md` / `docs/adr/ADR-build-side-orchestration.md` |
| W5 | **回滚面同批**：先跑 `bun test tests/rollback-manifests.test.ts` 确认新文件不在任何清单 `find` 锚点内；是则不改清单、registry notes 登记为纯测试文件；若被命中 ⇒ 同批重切 + drill 回填；不新建机制 ⇒ registry 条目不变（如实登记） | `.rddf/rollback/*` |

## Acceptance

- [ ] **AC1 非 build mock 夹具**：夹具存在于 design 指定路径；其 import 说明符集合 ⊆ `{node:* 内建, ../lib/front-contract.ts}` 且不含 `lib/build-adapter.ts` / `lib/delegate-async.ts` / `lib/delegate-core.ts` / `lib/role-*` / `plugins/*` / `scripts/*`（**判法**：新增单测读夹具文件源码提取 import 说明符断言子集 + 禁项；断言对象 = 夹具文件，非测试文件自身）；场景配置非法值 fail-closed（构造抛错）。**变红**：夹具 import build 内部模块 ⇒ 红；非法 scenario 静默回落 ⇒ 红。
- [ ] **AC2a 公开入口同构**：同一场景下 `normalize(present(真实 build adapter))` 与 `normalize(present(非 build mock))` `toEqual`（默认路径 + ④ unverified 完成）。投影规则按 W2（随机 handle → `handleOpaque`；时间 → 注入固定 `now` + 同一 RFC3339 秒精度；`summary` 固定）。**变红**：present 读取 `kind`/`name` ⇒ 红（入参类型不含这两个字段时该断言不可编译/直接失败）；归一化缺失导致 flaky ⇒ 不得放过。
- [ ] **AC2b 协议层同构（① ② ③ ⑤ ⑥）**：`normalize(present(协议层输入))` 两侧 `toEqual`；**不得**把 AC2b 表述为「真实 build adapter 六类场景」。
- [ ] **AC3 场景逐条断言（按 W3a / W3b 分层）**：W3a 逐条（accepted 带合法 opaque handle、rejected 无 handle、重复控制幂等、unverified ⇒ `partial`+`unverified` 非 `completed`）；W3b 逐条（① `unsupported`；② `unknown` 且 `"partial"` 非法 ControlResult；③ 过期 ⇒ `unknown`；⑤ 过期 decision 不被采纳；⑥ 未知字段忽略 + present 键集无授权字段 + `summary` 授权文本不改 outcome/verification）。逐条断言，不得一条笼统。
- [ ] **AC4 不另写漂移清单（可机判）**：新夹具 / 测试文件**不得**出现字面量枚举数组或字面量 `schema_version: 3` / 控制结果取值清单；须 import 自 `lib/front-contract.ts`（`SCHEMA_VERSION` 等常量 / 校验器）。**变红**：新文件出现字面量枚举数组 / `schema_version: 3` 字面量 ⇒ 红。
- [ ] **AC5 通过信号留档**：design / proposal 记录新测试文件路径 + `bun test <新测试文件>` 退出码 0 且 `N pass / 0 skip / 0 fail` + 每条 AC 的**变红方式**；`front-switch-readiness.md` §8 AC-9 证据回填（architect）；proposal AC-9 勾选（builder/planner）；ADR V13 / V17 勾选（architect）。**变红**：缺任一项 ⇒ 红。
- [ ] **AC6 回归 / 回滚**：`bun test tests/` 全绿 + `bash scripts/check-upstream-anchors.sh` 命中；W5 流程执行（rollback 清单是否命中锚点有结论）；**不改 `lib/**` 行为**（若发现真 bug ⇒ 另案/反馈，不夹带）。
- [ ] **AC7 既有断言不静默删（二选一可判）**：`tests/front-boundary-guard.test.ts` **整文件 diff 为空**（B 组原样通过）；或 design 明确列出被删用例名 + 替代用例名（diff 仅限该清单）。
- [ ] **AC8 未覆盖 / 降级登记**：design 对 ①–⑥ 与 V14 逐条列出**可达层**（公开入口 / 纯核 / 校验器）与未覆盖原因；任何降级或移出显式登记，不得隐去。
- [ ] **AC9 边界 / 状态隔离**：新测试用例使用唯一 `frontSessionId` 或显式清理 `buildTaskTracker` / `submitIdempotencyStore` / `deliveryBaselines` 遗留；断言不依赖用例执行顺序（可单独跑、可倒序跑）。

## Capabilities

- **MUST**：真实 build adapter（公开入口）与**非 build mock** 跑**同一 front**（protocol-only 呈现）产同构结果；对 ①–⑥ 中所有**可达**场景给出可判断言，对不可达场景给出书面可达层说明与未覆盖登记。
- **MUST**：复用 `lib/front-contract.ts` 校验器与 `docs/front-user-interface-contract.md` 权威命名；不另写第二份清单。
- **MUST**：通过信号 / 产物位置写入 design / proposal（D9「执行者/产物位置由后续 change 定义并留档」）。
- **MUST NOT**：不改 ADR 决策语义 / 不改契约 `schema_version`；不改 `lib/**` 行为（除另案）。
- **MUST NOT**：把 `front-boundary-guard` 的 test double 冒充真实 build adapter（readiness §8 已划界）。
- **MUST NOT**：为 V14 造「两形态入口」或新增 `lib/**` API（V14 留 gap）。
- **MUST NOT**：声明 AC-9 达标直到用例绿 + 证据回填。

## Impact

- **正面**：补 **AC-9 的同构一半**（非 build mock ↔ 真实 build adapter）；**V13 / V17** 可勾；D9「双协议 contract test 通过信号」可信度提升。
- **代价 / 风险**：新增 test/helper 文件 + 回滚面同批；mock 夹具与真实 adapter 语义漂移风险 ⇒ 必须复用校验器 / `lib/front-contract.ts` 常量；归一化 / 状态隔离纪律（AC2 / AC9）要写死否则 flaky。
- **gap（如实登记）**：**V14 两形态同构**当前**不可测**（仓内无 build↔build / 角色 subagent 两形态实现或入口）⇒ 移出本 change、保持未勾；若要在本 change 落地须先改「不改 `lib/**`」约束（另裁）。**AC-9 的「两形态」一半仍未闭**。
- **关联**：`ADR-build-side-orchestration` D9 / V13 / V14 / V17；`ADR-front-user-interface-boundary` V07；`tests/front-boundary-guard.test.ts`（B 组 test double，不改语义）；`tests/front-contract.test.ts`；`tests/build-side-orchestration-contract.test.ts:135`（V27 ⑤ 最小形状断言 —— **不构成** AC-9）。
- **不在本 change**：D12 收口其余未达标/待裁项（readiness §8.4）；`delegate` 工具面 D2 信封切换（阻塞于宿主证据提供方）；AC-6 / AC-7 / V02 / V04 / V20 / V21 等口径裁定；V14 两形态入口。
