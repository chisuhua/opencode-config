# delegate 单元测试

本目录覆盖两类机制：`delegate` 插件（双 session 委托通道）与 `subagent 输入契约`（subagent 调用前的门）。**不依赖真实 opencode 运行时**：
用假 ctx（实现 `ctx.session.*`）驱动工具的 `execute`，因此可在 CI/本地秒级运行。

## 运行

```bash
cd ~/.config/opencode
bun test tests/            # 全部
bun test tests/delegate-core.test.ts   # 纯逻辑
bun test tests/delegate-tool.test.ts   # 假 ctx 端到端
```

`package.json` 在本仓库被 `.gitignore` 忽略（本地文件），其中的 `test` 脚本只是本地便利；
**入库的规范命令是 `bun test tests/`**。

## 覆盖范围

| 文件 | 覆盖 |
|---|---|
| `config-guards.test.ts` | **守卫漂移检测**（用例数以 `bun test` 输出为准）：受管 agent（front + 五个只读 subagent）的 shell 规则 == `scripts/agent-guard-rules.ts` 真源（含顺序）、D3.1 首参形态齐备、ADR D3/D3.1 全量 deny 族齐备、librarian clone 目标收敛顺序、deny-first、`front.subagent` 首条 `*: deny` + 五 allow 且不含 general/plan/build、**round-trip**（注入漂移 → 修复 → JSON 可解析 → 幂等） |
| `delegate-core.test.ts` | brief 六必填校验、**agent 白名单与 kind 推导**、grants 白名单（question/form/edit/write 永不可 grant）、**知识 session 的 scope/grants 约束**、scope→edit 规则（含文件型 scope 的 `x` 与 `x/*`）、常量 deny 集与**规则顺序即策略**、阻断提取（两种形态）、消息工具、越界判定、项目识别（git / 非 git）、pair-v2 与 role 分区登记（**knowledge 不写 role**）、**ledger 追加与脱敏截断**、**交付面证据 summarizeDelivery（含真实失败会话回归夹具）**、目录锁并发、简报文本组装 |
| `delegate-tool.test.ts` | 工具契约（权限 action / 输入 schema）、端到端主链路（建 session → 权限定型 → 简报投递 → 结果回传 → pair/role 登记）、**agent 白名单（含 resume 绕过）**、**知识 session 只读语义**、**ledger 行产生时机（正常 / busy / 校验失败）**、**静默失败检测（outcome=unverified / host_outcome / 时间窗 / 仍在跑不判定 / 知识 session 与 shell 写盘不误报）**、grants preflight、非法 grants 在建 session 前被拒、续接不新建、未登记 id 被拒、busy 不排队、blocked_reason 回传、越界文件可见、remove |
| `subagent-contract-core.test.ts` | **subagent 输入契约规则引擎**（40 例）：小节识别 5 种实测写法（编号标题/纯标题/标题+尾部说明/加粗独立行/行内赋值）、长度上下限、关键词豁免的结构前置（缺失 ≥ceil(n/2)）+ **任务陈述区窗口**（关键词只认开头 400 字符）、状态继承（继承"复审模式"且**本轮需引用上一轮**，续接轮不清零）、三个钩子处理函数（L3 注入幂等 / L1 门 warn-vs-enforce / L2 只检测）、配置解析 |
| `arch-docs-scope.test.ts` | **arch 文档范围守卫**（shell 版）：把 `tests/verify_arch_docs_scope.sh` 纳入规范命令
| ⚠ **环境依赖**：优先复用 `rdd-workflow-e2e` 的 fixture 床（`E2E_BED_DIR`）；**床不在时走脚本自带的本地兜底，仍全量执行 64 条断言**（不再静默 skip）
| 降级**可见**：输出含 `项目形状：e2e-bed` / `项目形状：local-fallback`；用例同时断言两条路径都 `FAIL=0` 且 `PASS=64` |
| `model-fallback-core.test.ts` | 模型降级链内核（链推进 / 冷却 / 换链） |
| `model-fallback-plugin.test.ts` | **插件接线层**：`setup()` 不抛错（接线层未定义引用会让宿主加载插件失败 ⇒ 降级全失且内核单测全绿）、硬不可用落 free 段、瞬时错误跳过 free 段、只配 free 段的 agent 不被 early return 跳过 |
| `plan-topics.test.ts` | 协作 topic 判据库 + CLI 契约：schema / node id / 成环 / 悬空 / progress·status 派生 / 缓存双向（`cache_ahead` 违规 vs `cache_behind` info）/ brief 完整性 / 孤儿 / 退出码四值 / `ready` / `scope-check` / `lock` |
| `plan-topics-dag.test.ts` | **L1 语义 e2e**（真文件 + 真 git fixture）：5 级链·fan-out·fan-in·菱形·4 层跨层 DAG·森林·120 节点长链·800 级深栈 / 交付物门控 / 动态改图（增删节点、改 deps、改 BRIEF）/ 调度并发（重复派发·锁·scope-check 并行假阳性·baseline 漂移）/ 收敛信号 / `--phase dispatch\|final` 契约。带「钉住」字样的用例断言的是**已登记缺陷**的现状 |
| `plan-topics-lifecycle.test.ts` | **生命周期语义**（ADR D9 取消 / D10 在飞与 fence / D11 收敛）：V16–V36 —— 取消派生与豁免·`cancelled_dep_active` 不变量·claim 互斥·close/reap·`stale_inputs` 逐成分指名·`inputs_reviewed` 豁免·图结构投影哈希（溯源）·`converged` + 七桶明细·dispatch 口径下的刻意不一致（`ok=true ∧ converged=false`） |
| `rollback-drill.test.ts` | **回滚清单**的纯逻辑层 + CLI 退出码 + 判别力负向（少删一件 / `find` 漂移 / 路径写法差异 / 顺序语义 / `replace` 按字面落盘 / `find` 按字面匹配 / dry-run 与 apply 同判据） |
| `rollback-manifests.test.ts` | **清单漂移守卫**（零成本）：每份清单的 schema / `mechanism`↔文件名 / `adr` 存在 / `verify` 非空 / `planDrill` 可执行；**共享 claim 一致性**（已登记锚点下逐字相等）+ **锚点覆盖**（每个登记锚点须被 ≥2 份清单命中，防删锚点行后判据静默消失） |
| `rollback-registry.test.ts` | **机制登记表**一致性守卫（M1–M9 / V1–V16）：ADR 全集双向相等、清单集合与 `active`∪`proving` 双向、指针闭集、豁免闭集、债指针逐机制 + 全状态卫生、清单形态防空壳、`last_drill` 时效（内容哈希） |
| `record-discipline.test.ts`（+ `verify_record_discipline.sh`） | **记录纪律 7 条判据**（C1 判据可机判 / C2 勾选要有证据 / C3 勘误要自足 / C4 过期段要标注 / C5 活文档指针不悬空 / C6 commit 级归因要带命令 / C7 门槛已到要带取数指针）；带 `--selftest` 判别力自测（每条必须能报出反例、且不误报正例）。保鲜期 `RECORD_EPOCH=2026-11-19` |
| `real-repo-git-budget.test.ts` | **元守卫**：触真实仓历史的 git 只能经 `tests/helpers/real-repo-git.ts`（R 形态 `cwd` 指向仓根 ⇒ 只允许在 helper 内；**缺 `cwd` ⇒ 红**）；清单项静态计数与用例超时下限（`{ timeout }` < 20s ⇒ 红）；helper 的两层预算与「超时不得被吞」的结构判据。规则文本见 `docs/test-authoring.md` §9 |
| `subagent-contract-audit.test.ts` | **审计 CLI**（8 例）：只收集有父会话的子会话、规则按条目 agent 解析、状态继承（引用上一轮才继承 / 不引用不放行）、`--strict` exit 1 / `--agent` 过滤（临时 sqlite 夹具，不依赖真实库） |
| `build-adapter.test.ts` | **build 侧 adapter 纯核**（ADR-build-side-orchestration D1/D3/D5/D6）：token v1 签发 / 内部态→D3 状态映射 / task generation + terminal latch / `interrupted` 按控制意图分支 / 交付证据→D2 信封映射 / stop-cancel 控制结果映射 / `role_class` 失败分流 / 无 I/O 无锁无持久边界 |
| `build-adapter-admission.test.ts` | **D5 八项安全不变量 + 唯一原子准入点**（复用既有 `pair`/`.role.lock` 单写者 API）：准入唯一性 / 停机守卫 / `cancel_pending` 钉住 / `claim_gen` 重验 / `NotFound` 特例 / 水位线判据 / 严格模式 / 基线不可读保守 / `mapReleaseAuthToControl` |
| `build-side-orchestration-contract.test.ts` | **双协议 contract test 基线 + build 特定用例**（AC-4/AC-5）：D2 `schema_version`/`as_of`/未知字段/枚举冲突/`host_observed` 写权 + D3 submit/status/control；interrupted 三夹具、task generation + terminal latch、新 adapter×旧 dispatch 争同树、两 adapter 争同树、陈旧回收、活跃写入者未排空回滚、证据不足且 force 不可用 |
| `build-orchestration-input-compile.test.ts` | **D12 前置1 输入编译纯核 + handle 映射 + D2 信封映射**：用户级载荷（project_dir/task/goal/acceptance/idempotency_key）+ 授权面（grants/remove 透传）；内部字段不进 schema；`goal_key` 派生；overrides；`TaskGenerationTracker.bind/lookup/listByFrontSession`；`buildEnvelopeFromLegacyOutcome`（D2 信封最小映射） |
| `build-orchestration-adapter-api.test.ts` | **D12 前置1 adapter 编排 API**：`submitBuildTask`（accepted+handle / rejected 无 handle / post-submit 未知不 rejected / 幂等）、`queryBuildTasks`（名册/单任务/未知/伪造/跨会话 ⇒ unknown；无内部标识）、`controlBuildTask`（suspend/cancel 枚举、force 风险文案 + verification=unknown、证据不足 rejected+forcedAvailable、terminal latch 幂等） |
| `build-orchestration-task-handle-persistence.test.ts` | **D12 前置2 task_handle 持久化**：落点 `<stateRoot>/.rddf/state/task-handles/<handle>.json` v1 记录；重启水化/跨根名册单任务；terminal latch 跨重启/新任务不复活（terminalAt 不可变）；异常版本/字段/跨 front ⇒ unknown；TTL（terminalAt）/CAP 逐出最旧 terminal；明确拒绝清理记录；claim 结果未知（pair 写 dispatching 后 role 写失败）⇒ 记录保留 + accepted+handle |
| `front-d3-tool-surface.test.ts` | **D12 工具面（D3 形状 · 待切面）**：入参 = 用户级载荷（内部字段不进 schema + 注入不被采信）；submit = accepted+handle / rejected 无 handle / post-submit 未知不 rejected；status = 名册/单任务 + 键集固定 + 伪造·截断·跨会话 ⇒ unknown；control = suspend/cancel 枚举 + **动作没做 ≠ succeeded**（暂停态终止 ⇒ rejected 且状态面仍 suspended）+ 终态幂等 + force 风险文案 + verification=unknown；`submitAndWaitBuildTask` 的 D2 信封 fail-closed（不伪装 completed/verified） |

> **触真实仓历史的 git 访问只能经 `tests/helpers/real-repo-git.ts`**（`lastCommitShaInRepo` / `isAncestorInRepo`：
> 用例级 20s + 每次调用 6s + 超时不吞）。在测试文件里直接以「仓根」为 `cwd` 跑 git（或干脆省略 `cwd`）会被
> `real-repo-git-budget.test.ts` 判红。规则正文见 `docs/test-authoring.md` §9。

被委托的工程 = **测试自建的最小 git 仓库**（`fixtureProject()`）：临时目录 + `README.md`+ `tests/` 目录 + 一次 commit。**不依赖任何外部仓库**（此前依赖
`/workspace/main/rdd-workflow-e2e`，会让「完全离线」在别的机器上不成立）。

## 与真实运行时的关系

单元测试覆盖**逻辑与契约**；依赖真实 opencode 运行时的那部分（门控生效、真实 session 驱动、
权限层实际裁决）在 `.rddf/reviews/front-agent-redesign-acceptance.md` 有实测记录。
重构 `plugins/delegate.ts` → `lib/delegate-core.ts` + 插件壳后，**必须回归真实运行时的端到端委托**
（`bun test` 覆盖不到宿主接线）。

`subagent 输入契约` 同样有单测覆盖不到的部分（**钩子是否真的挂上、失败是否真的被包成 Tool.Error**）：
证据见 `.rddf/reviews/subagent-contract-verify.md` —— warn 模式日志两条违规、enforce 模式调用被拒、合规调用放行。
上游前提（“只有 tool 域允许失败”）由 `scripts/check-upstream-anchors.sh` 的 A13/A13b 锚点守住。
豁免判据的**误伤面**靠真实语料复核（真实库 90 条豁免全量分类，误命中 12 条 → 已收紧），
证据见 `.rddf/reviews/subagent-contract-exemption-sampling.md` —— 这类抽样单测替代不了。
