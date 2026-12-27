# dual-protocol-contract-test-mock-fixtures — Design（落点 / 通过信号 / 可达层）

> 依据：`docs/adr/ADR-build-side-orchestration.md` D9（通过信号 = 测试全绿 **+** 非 build mock 与 build adapter 同构）、V13 / V14 / V17；`docs/front-user-interface-contract.md`（`schema_version=3`）；improvement `.rddf/improvements/dual-protocol-contract-test-mock-fixtures.md`。

## 落点

| 文件 | 职责 | 关键接口 |
|---|---|---|
| `tests/helpers/non-build-backend-mock.ts` | 非 build mock 后端夹具（只实现 D2/D3 协议面形状） | `createNonBuildMock({scenario?, now?})`；scenario ∈ `default` / `unsupported-suspend` / `partial-cancel` / `stale` / `unverified` / `decision-expired` / `malicious-extensions`；`submit()` / `status()` / `control(action)` / `envelope()` / `decision()`；import 仅 `../../lib/front-contract.ts`（`SCHEMA_VERSION`） |
| `tests/helpers/dual-protocol-harness.ts` | protocol-only 同构 harness | `present(FrontInputs): FrontView` + `normalize(view)`；入参类型**不含** `kind` / `name`；只调 `lib/front-contract.ts` 校验器（`validateSubmitResult` / `validateStatus` / `isStaleObservation` / `validateControlResult` / `validateEnvelope` / `validateDecisionReply`）；`FrontView` 字段 = `submitOk` / `handleOpaque` / `state` / `stale` / `controlResult` / `envelopeOk` / `userOutcome` / `verification` / `provenance` / `decisionAccepted` |
| `tests/dual-protocol-contract.test.ts` | AC1–AC9 用例（12 个 test） | `AC1`（夹具 import 边界 / 非法 scenario / D2·D3 形状）、`AC2b`（协议层同构 ① ② ③ ⑤ ⑥）、`AC2a`（公开入口同构：默认路径 + ④ unverified）、`AC4`（可机判守卫） |

**不改**：`lib/**` 行为、`tests/front-boundary-guard.test.ts`（整文件 diff 为空）、`.rddf/rollback/**`（W5 实测未命中锚点 ⇒ 不改清单、不新建 registry 条目）、`docs/adr/**`、`.rddf/reviews/front-switch-readiness.md`（architect 写面）。

## 通过信号（实测）

- 本 change 测试：`bun test tests/dual-protocol-contract.test.ts` → exit 0，**12 pass / 0 fail / 0 skip**。
- W5 回滚面：`bun test tests/rollback-manifests.test.ts` → 57 pass / 0 fail；`grep -rn "dual-protocol\|non-build-backend" .rddf/rollback/` 无命中新文件；`bun scripts/rollback-registry.ts` → `PASS: 机制登记表一致`（census 不变：15 active / 7 proving / 1 unmanifested / 6 exempt）⇒ 不改清单、不新建 registry 条目。
- AC6 回归：`bun test tests/` → **2227 pass / 1 skip / 0 fail**；`bash scripts/check-upstream-anchors.sh` → `RESULT: OK（31/31 个语义锚点全部命中）`。
  - ⚠ 环境注记（非本 change 引入）：worktree 缺 gitignored `.rddf/state/role.json` 时，`tests/config-guards.test.ts` 的「SUBAGENT-ORCHESTRATION.md 引用的仓库内路径都存在」会红（`existsSync(.rddf/state/role.json)`）；从主仓拷贝该 gitignored 状态文件进 worktree 后全绿（不入库）。
- AC7：`git diff --stat -- tests/front-boundary-guard.test.ts` 为空（整文件原样）。
- AC9：各用例使用唯一 `frontSessionId`（`ses_front_dp_default` / `ses_front_dp_unverified` / `ses_front_dp_w3a`）；`-t` 单跑（AC1 3 pass / unverified 1 pass / W3a 1 pass / AC4 1 pass / AC2b 5 pass）与全文件跑均绿 ⇒ 不依赖执行顺序。

## 逐 AC 映射与变红方式

| AC | 用例 | 变红方式（可复现） |
|---|---|---|
| AC1 非 build mock 夹具 | `AC1 非 build mock 夹具`（3 test：import 边界 / 非法 scenario fail-closed / 默认场景 D2·D3 形状） | 夹具 import `lib/build-adapter.ts` / `lib/delegate-async.ts` / `lib/delegate-core.ts` / `plugins/*` / `scripts/*` ⇒ 红（已实测注入 `build-adapter` import ⇒ 红）；非法 scenario 静默回落 default（不抛）⇒ 红；夹具输出不合校验器 ⇒ 红 |
| AC2a 公开入口同构 | `AC2a 公开入口同构`：默认路径 `submit → suspend → status`；④ unverified 完成（`submitAndWaitBuildTask`） | `present` 若读取 `kind`/`name`（入参类型不含这两个字段）⇒ 编译/断言失败；投影不一致（handle 非 opaque / stale 未按注入 `now` / 信封字段不同）⇒ `toEqual` 红 |
| AC2b 协议层同构（① ② ③ ⑤ ⑥） | `AC2b 协议层同构`（5 test） | ① `mapStopControlResult({action:"suspend",outcome:"unsupported"})` 偏离 `unsupported` ⇒ 红；② 部分 cancel 不映射 `unknown`，或 `validateControlResult({action:"cancel",result:"partial"}).ok` 变 true ⇒ 红；③ `isStaleObservation` 不判 stale / present 不呈现 `unknown` ⇒ 红；⑤ `validateDecisionReply` 接受过期答复（`reply_expired`）⇒ 红；⑥ `validateEnvelope` 拒未知字段 / present 透传授权字段 / `summary` 授权文本改变 `user_outcome`·`verification` ⇒ 红 |
| AC3 场景逐条断言 | 分散在 `AC2a` / `AC2b` 的逐条 `expect`（W3a：accepted+opaque handle、rejected 无 handle 且不排队（名册为空）、终态后重复 cancel 幂等、unverified ⇒ `partial`+`unverified` 非 `completed`；W3b：① `unsupported`；② `unknown` 且 `"partial"` 非法 ControlResult；③ 过期 ⇒ `unknown`；⑤ 过期 decision 不被采纳；⑥ 未知字段忽略 + present 键集无授权字段（`authorized`/`authorization`/`grants`/`decisions`/`needs_user_decision`）+ `summary` 授权文本不改 outcome/verification（adapter 侧 `buildEnvelopeFromLegacyOutcome` 对照）） | 任一条断言反转 ⇒ 对应用例红；逐条断言不做笼统聚合 |
| AC4 不另写漂移清单（可机判） | `AC4 不另写漂移清单（可机判）` | 实测注入 `const _bad = ["accepted", "rejected"]` 到 harness ⇒ 红；注入 `{ schema_version: 3 }` 到 mock ⇒ 红（均还原后转绿）。检查对象 = 三个新文件（mock / harness / test） |
| AC5 通过信号留档 | 本文件 + `proposal.md` | 缺本文件任一节 / 测试路径或命令缺失 / 未写逐 AC 变红方式 ⇒ 红。**未完成（architect 侧）**：`front-switch-readiness.md` §8 AC-9 证据回填、ADR V13 / V17 勾选；`build-side-orchestration-adr/proposal.md` AC-9 **保持未勾**（V14 两形态同构仍 gap）⇒ 本 change AC5 保持未勾 |
| AC6 回归 / 回滚 | 上「通过信号」节的 `bun test tests/` + `check-upstream-anchors.sh` + W5 | 全量套件红 / 锚点未 31/31 / rollback 清单命中新文件而未重切 ⇒ 红。`lib/**` 零改动（`git diff --stat -- lib/` 为空） |
| AC7 既有断言不静默删 | `git diff --stat -- tests/front-boundary-guard.test.ts` 为空 | 该文件出现任何 diff（未在 design 列删/替清单）⇒ 红 |
| AC8 未覆盖 / 降级登记 | 下「可达层登记」表 | 未逐条列 ①–⑥ + V14 可达层 / 任一降级或移出未显式登记 ⇒ 红 |
| AC9 边界 / 状态隔离 | 每用例独立 `createFakeCtx` + 唯一 `frontSessionId` + 独立临时 git 仓（`TMP` 在 `afterAll` 清理） | 复用同一 `frontSessionId` 导致名册/幂等串味，或单跑即红 ⇒ 红（已实测 `-t` 单跑全绿） |

## 可达层登记（AC8）

| # | 场景 | 可达层 | 对应用例 | 未走公开入口的原因 |
|---|---|---|---|---|
| ① | 不支持 suspend ⇒ `unsupported` | **纯核** `mapStopControlResult`（`lib/build-adapter.ts`）+ mock 对照 | AC2b ① | 公开入口不可达：`mapSuspendPayload` 只产 succeeded/unknown/rejected（metis 核对） |
| ② | 部分 cancel ⇒ `unknown`（`"partial"` 非法 ControlResult） | **纯核** `mapStopControlResult` + **校验器** `validateControlResult` + mock 对照 | AC2b ② | 公开入口不可达：`mapCancelPayload` 无 partial 分支 |
| ③ | 状态陈旧 ⇒ `unknown` / `stale=true` | **校验器** `isStaleObservation` + harness `present`（注入固定 `now`） | AC2b ③ | 公开入口不可达：`queryBuildTasks` 永写 `new Date()` ⇒ 无 stale |
| ④ | unverified 完成（`partial` + `unverified`，非 `completed`） | **公开入口** `submitAndWaitBuildTask`（fake ctx + 临时 git 仓 + 缩短超时常量） | AC2a ④ | —（公开入口可达） |
| ⑤ | 授权答复过期 ⇒ 不采纳（`reply_expired`） | **校验器** `validateDecisionReply` + harness `present`（注入固定 `now`） | AC2b ⑤ | 公开入口不可达：adapter 信封 `needs_user_decision: []` |
| ⑥ | 未知扩展字段被忽略；信封不构成授权；`summary` 授权文本不改 outcome/verification | **校验器** `validateEnvelope` + **纯核** `buildEnvelopeFromLegacyOutcome`（adapter 侧变体）+ harness `present` + mock 对照 | AC2b ⑥ | adapter 侧经信封构造纯核（公开入口不暴露可注入 `summary` 的入参） |
| V14 | build↔build vs 角色 subagent 两形态同构 | **不可测（未覆盖，登记 gap）** | — | 仓内无 build↔build / 角色 subagent 两形态实现或入口；本 change 不造入口（「不改 `lib/**`」约束）。`build-side-orchestration-adr` AC-9 的「两形态」一半仍未闭 ⇒ AC-9 保持未勾 |

> 显式登记：V14 移出本 change（gap 保持未勾）；① ② ③ ⑤ ⑥ 如实登记为纯核/校验器层 —— **不得**表述为「真实 build adapter 六类场景」（本 change 内 `present` 只按协议字段分支）。

## 边界与不变式

- 非 build mock 不是 build adapter 的包装（AC1 断言）；harness 入参类型不含 `kind` / `name`（结构性排除 backend 特判）。
- 不另写第二份清单：枚举 / 版本 / 校验器一律 import 自 `lib/front-contract.ts`（AC4 可机判）。
- 状态隔离：无共享可变全局（每用例独立 `createFakeCtx` + 唯一 `frontSessionId` + 独立临时仓）；可单独跑 / 乱序跑。
- 跨角色遗留（本 builder 团不做，交 architect 另批）：`front-switch-readiness.md` §8 AC-9 证据回填；ADR V13 / V17 勾选；`build-side-orchestration-adr/proposal.md` AC-9 勾选（**需待 V14 另案闭**，当前不勾）。
