# m1 合成稿 —— build 多 wave 并行实施通道

## 结论

**C1【判定】** 现状中 `build` 没有并行实施通道且这是刻意串行化的结果，未来若确有需求，唯一可采纳方向是让 `build` 只编排并复用 `delegate`，不得自建第二通道或按 owner 拆槽。
- 证据链：C1 ← n1 §4 ← `opencode.jsonc:30-34`
- 推断链：delegate 五项对 build  deny ∧ 可派集合无可写实施者 ⇒ 现状不能并行；n5 的 owner、`plan_ref`、权限泄漏三项前置 ⇒ 只能条件性复用 delegate ⇒ C1

**C2【判定】** 写隔离应选「每 wave 一个独立 worktree、树内一个后端」，同树分支/目录隔离与可写 subagent 均否决，并须接受全局活跃后端上限 3 和计划文件必须对目标树可见两项约束。
- 证据链：C2 ← n2 §3 ← `lib/delegate-core.ts:476`
- 推断链：差集判定单元是 workRoot ∧ 每 workRoot 一槽 ⇒ 跨树并行不破坏既有不变式；同树多写者使差集无法归因 ⇒ C2

**C3【判定】** 合并应由专用 integration 后端在每批 join 点按确定性顺序逐 wave 执行 `--no-ff --no-commit` 后单独 `git commit`，冲突只检测、隔离、留痕并基于新 main 重派，commit trailer 是唯一合并真源。
- 证据链：C3 ← n3 §1.6 ← `prompts/build.md:858`
- 推断链：merge 可绕过只认 commit 子命令的门禁 ∧ 未提交结果会污染后续差集 ⇒ 必须独立 commit 重新进门；合并点解冲突不可机判其语义 ⇒ 隔离重派 ⇒ C3

**C4【判定】** 判据面必须把「分支侧 done」与「main 侧 merged」分开，以提交差集对批次 scope 并集判越界，并复用 dispatch/final 两阶段和既有 converged 三子句而非新造阶段或第四子句。
- 证据链：C4 ← n4 §4.2 ← `docs/architecture/plan-topics-topic-model.md:113`
- 推断链：deriveStatus 不读 git ⇒ done 不等于落地；工作树差集看不见跨树合并且 git 不记写者 ⇒ 采用提交差集与 topic 级 union；新增合并阻断码进入零阻断子句 ⇒ C4

**C5【判定】** 该方向尚不能直接落地，因为 `claim`–spawn 无补偿、`reap` 不吊销旧 worker、回滚第三步不可清单化及 P2 上游不可核实等缺口必须先显式处置或作为人读风险接受。
- 证据链：C5 ← n7 §5/R10 ← `scripts/plan-topic-check.ts:611-617`
- 推断链：未闭合 attempt 不能区分 spawn 失败与父崩 ∧ reap 后旧会话可复活 ⇒ 接管无双写者保证；保留/停写无 schema 载体 ∧ P2 步骤不可读本仓 ⇒ 不能把设计当作已安全实施 ⇒ C5

## 各节点结论的合并

- **n1｜现有派发通道盘点**：现状判定为 `build` 无并行实施通道，这是明文权限、唯一工程出口和角色租约共同造成的刻意结果，需求侧是否构成缺口不可机判；**父的取舍：采纳**，但保留「无需求则非缺口」的条件，不把未来需求当成既有裁决。
- **n2｜写隔离方案选型**：C-A 每 wave 一 worktree 是单一推荐，C-B/C-C/C-E 否决，C-D 仅作串行降级；**父的取舍：采纳**，同时把配额 3、plan_ref 树内可见和树生命周期归父列为推荐成立的硬前置。
- **n3｜合并与冲突语义**：integration 后端在批 join 点逐 wave 合入当前主分支 HEAD，K1–K9 分类检测，冲突不现场修复，trailer 派生留痕；**父的取舍：采纳**，但「独立 commit 进门」只是流程规避，不声称 merge 门禁机制已经补齐。
- **n4｜判据面设计**：J1–J20 复用两阶段、两严重度和 converged，新增 merged 维度及提交差集，既有违规码真源为 23 个；**父的取舍：修正后采纳**，采用其设计方向与 23 码更正，明确全部 J 和候选码均未落地，exit 3 扩义仍待另案裁决。
- **n5｜与 delegate 全局单槽的关系**：推荐 build 只编排并纳入 delegate，否决并存第二通道与按 owner 分槽；**父的取舍：修正为条件性采纳**，只有实测 wall-clock 阻塞、P1–P7 可同批闭合、accepted roots 内计划来源确定三者同时成立才开启，否则维持单写者。
- **n6｜与 rdd-builder P2 worktree 模式的关系**：机制复用、路径分层并存，编排者建/删树，wave backend 实施，P2 暂停上提且 join 前补 commit 前置；**父的取舍：修正后采纳**，统一措辞为「机制复用」，并附带 SKILL.md 实读前置，不复用已退役 execute 的调用表述。
- **n7｜失败模式与回滚可达性**：F1–F8 区分可机判形态、显示提示和不可检出，回滚按能力关闸、机制删除、运行态清理三步走；**父的取舍：采纳为草案**，第三步保留/停写暂只进 notes，占位 find 串不得直接落地，F5 无判据的缺口不得隐藏。

## 父的裁决汇总

- **R1** —— 载荷 token 固定：§反哺清单已逐项带回 n3/n4/n6/n7 的 9 个强制 token，并扩展覆盖全部可提取 token；没有以概括替代原 token。
- **R2** —— 不得回看：§结论给出可独立判定的五项总判断，§各节点结论的合并与§反哺清单自带方案、边界、依据和动作，不要求根再读上游 RESULT。
- **R3** —— 诚实口径：本稿仅复用上游实际存在的 path:line；P2、宿主 subagent 与部分 git 行为均标为「上游语义（未在本仓核实）」，§不声称的东西列出不可机判与未落地边界。

## 反哺清单

### n1：通道现状与文档面

- **最重 `build-no-parallel-impl`**｜现象：build 无并行实施通道，但「是否真有并行需求」不是机判项｜依据 `opencode.jsonc:30-34`、`prompts/build.md:508-513`｜建议动作：以实测 wall-clock 阻塞作开启证据，无需求则维持单写者。
- **必须上报 `design-doc-missing-delegate-row`**｜现象：agent 权限对比表没有 delegate 行，读者只能由配置与 capability 块反推｜依据 `docs/MULTI-AGENT-DESIGN.md:852-867`｜建议动作：补 delegate 权限行并与配置派生面同步。
- **必须上报 `worktree-prereq-unenforced`**｜现象：同仓并行要求先建 worktree，但不建也能 dispatch，只会随后撞单槽｜依据 `prompts/front.md:78`、`docs/adr/ADR-front-multi-backend.md:368`｜建议动作：把目标树存在及归属检查纳入派发前置，不能只靠 prompt 记忆。
- **薄弱点 `adr-line-drift`**｜现象：ADR 内嵌代码行号已指向旧位置｜依据 `docs/adr/ADR-plan-delegate-engineering-session.md:15`、`lib/delegate-core.ts:103-105`｜建议动作：长期引用函数名与语义形态，行号只作一次性取证。
- **薄弱点 `adr-profile-fact-stale`**｜现象：ADR 称仅 front 在 agent 级 allow，现配置 plan 也 allow｜依据 `docs/adr/ADR-plan-delegate-engineering-session.md:15`、`opencode.jsonc:228-232`｜建议动作：修订前置事实表，禁止再用「唯一 front」作论据。
- **薄弱点 `l2-gate-cannot-block`**｜现象：subagent L2 session 钩子结构上不能拦且默认 warn｜依据 `plugins/subagent-contract.ts:134-187`、`:14`｜建议动作：把 L2 明确定位为观测面，需要硬门时在 execute.before 的 L1 落点实现。

### n2：worktree 选型的前置与代价

- **最重 `worktree-merge-second-writer`**｜现象：跨树可重复写同一文件，第二写者只是被推迟到合并点｜依据 `docs/adr/ADR-plan-multi-session-collaboration.md:40`｜建议动作：采用 n3 的确定性合并、冲突隔离与新 main 重派，不宣称每文件全局单写者。
- **必须上报 `global-quota-caps-waves`**｜现象：全局活跃后端默认上限 3，第四个 wave fail-fast 而非排队｜依据 `lib/delegate-async.ts:96`、`:1337-1347`｜建议动作：父显式排波次，报告不得把 wave 数等同于同时并行度。
- **必须上报 `plan-ref-existence-in-worktree`**｜现象：plan_ref 相对 project_dir 解析且只判存在，新树可能看不到未提交计划｜依据 `lib/delegate-core.ts:1353-1358`｜建议动作：派发前提交计划，或使用命中 accepted roots 且实际存在的绝对路径。
- **薄弱点 `worktree-lifecycle-ownerless`**｜现象：建树、清树和分支处置没有既有机制 owner｜依据 `docs/adr/ADR-front-multi-backend.md:175`｜建议动作：本方案暂指定编排者负责，落地时把命名、保留、清理和失败树策略写入计划。

### n3：合并门、在飞态与留痕

- **最重 `merge-commit-bypass`**｜现象：merge/cherry-pick/revert 可产生 commit，而 commit 门禁只认 commit 子命令且只挂 shell｜依据 `lib/commit-gate.ts:870`、`plugins/commit-gate.ts:7`、`:125`｜建议动作：固定 merge --no-ff --no-commit 后独立 git commit；是否扩机制门禁另开 change。
- **必须上报 `merge-dirty-state`**｜现象：no-commit 到 commit 之间的 MERGE_HEAD 残留会污染后续 statusBefore/after 差集｜依据 `lib/delegate-core.ts:2504`、`:2596`｜建议动作：派下一后端前检查 MERGE_HEAD 与 status，失败固定 merge --abort 并隔离。
- **薄弱点 `merge-ledger-second-book`**｜现象：另写合并台账会形成第二本账并漂移｜依据 `docs/adr/ADR-plan-multi-session-collaboration.md:56`｜建议动作：只从 merge commit trailer 和 git log 派生，TOPIC 索引不参与判据。

### n4：done/merged 分离与证据真源

- **最重 `merge-ungated-no-gate`**｜现象：merge 产生的提交没有任何既有验证门，声明验证也不能证明门真跑过｜依据 `lib/commit-gate.ts:871`、`opencode.jsonc.opencode-go:132`、`:204`｜建议动作：判据只查独立提交形状与 trailer 声明，不宣称合并已过验证。
- **必须上报 `wave-done-not-merged`**｜现象：deriveStatus 只看 TODO/RESULT/交付物在场，分支侧 done 可在 main 上完全缺席｜依据 `lib/plan-topics.ts:428-462`、`nodes/n3/RESULT.md:235-237`｜建议动作：单独派生 merged＝产物在 main HEAD 且 wave head 为其祖先。
- **薄弱点 `merge-evidence-second-book`**｜现象：合并证据若另落文件会与派生范式冲突｜依据 `docs/adr/ADR-plan-multi-session-collaboration.md:56`、`nodes/n3/RESULT.md:267`｜建议动作：判据只读 git log --merges --format=%B，不新增 merge_ledger_drift 之类伪判据。

### n5：build 成为 delegate 调用方的原子前置

- **最重 `build-plan-ref-bypass`**｜现象：plan_ref 必填条件硬编码 callerAgent=plan，build 派工程后端会静默绕过计划门｜依据 `lib/delegate-core.ts:2340`、`lib/delegate-async.ts:1230`｜建议动作：改为所有 engineering 派发均必填，与调用方 agent 解耦。
- **最重 `build-owner-collapses-to-front`**｜现象：ownerAgentOf 二值使 build 的后端登记成 front，跨 owner 保护退化为同 kind 放行｜依据 `lib/delegate-core.ts:1413-1415`、`docs/adr/ADR-plan-delegate-engineering-session.md:214`｜建议动作：owner-kind 扩三值并同批改 pair/ledger/sessions/resume/cancel 五处消费点。
- **必须上报 `delegate-allow-leaks-to-backend`**｜现象：agent 级 allow 会泄漏给 build 后端，使后端可再派后端｜依据 `lib/delegate-core.ts:1266-1288`、`docs/adr/ADR-plan-delegate-engineering-session.md:215`｜建议动作：classPermissions 同批显式 deny 全部 delegate 能力。
- **必须上报 `builder-lease-blockade`**｜现象：build 主会话持 builder 租约时，同树同角色后端必被拒｜依据 `lib/delegate-async.ts:657-680`、`lib/role-lease.ts:283`｜建议动作：编排者不持实施树 builder 租约，每 wave 使用独立 worktree。
- **最重 `build-orchestrator-trigger`**｜现象：替代推荐只是方向，需求实测、原子前置和计划来源任一缺失都不应开启｜依据 `docs/adr/ADR-plan-delegate-engineering-session.md:214-215`、`lib/delegate-core.ts:1321-1326`｜建议动作：三项触发条件同时满足才立项，否则维持单写者。
- **必须上报 `plan-delegate-semi-retired`**｜现象：ADR 称 plan delegate 半退役而当前配置五项仍 allow｜依据 `docs/adr/ADR-plan-delegate-engineering-session.md:152-157`、`opencode.jsonc:228-232`｜建议动作：父统一文档与配置口径，再确定 owner-kind 是二扩三还是一扩二。
- **必须上报 `build-capability-dual-source`**｜现象：build delegate 能力由配置和 capability 块双真源钉住，临时试点会撞守卫｜依据 `opencode.jsonc:43-113`、`prompts/build.md:508-513`｜建议动作：配置、投影、守卫测试和回滚清单原子同批修改。
- **薄弱点 `stop-guard-inprocess`**｜现象：停机门控是进程内 Map，跨进程派发将看不到它｜依据 `lib/delegate-core.ts:363-397`｜建议动作：当前仅限同宿主进程语义，未来独立 CLI 必须另设停机证据机制。
- **薄弱点 `adr-line-drift`**｜现象：ALLOWED_AGENTS 与 PLAN_REF_ROOTS 的 ADR 行号均已漂移｜依据 `lib/delegate-core.ts:103-105`、`:1321`｜建议动作：按代码现行位置复核，并改用语义锚点；与 n1/n7 同名项合并治理。
- **薄弱点 `scope-diff-not-a-gate`**｜现象：out_of_scope_files 只写 ledger，不改 outcome，也不是拒绝门｜依据 `lib/delegate-core.ts:2625`、`:2615-2618`｜建议动作：若要把越界变阻断须新增判据，现行报告只能称事后观测。

### n6：P2 复用的不可核实边界

- **最重 `p2-unverifiable-upstream`**｜现象：本仓只能确认 P2 语义落点，无法实读上游 SKILL.md 步骤｜依据 `docs/MULTI-AGENT-DESIGN.md:329`、`.rddf/reviews/adr-plan-multi-session-collaboration-residue-registration.md:60`｜建议动作：立项前实读 SKILL.md，未读则显式登记未核实上游依赖。
- **必须上报 `execute-skill-retired`**｜现象：prompt 仍引用已于 2026-11-20 退役的 execute skill｜依据 `prompts/build.md:413`、`scripts/rdd-skills.sh:39-42`｜建议动作：只复用「worktree context 已设」概念，清理 execute 陈旧引用，不得写调用 execute。
- **最重 `p2-upstream-drift`**｜现象：上游 SKILL.md 与实现已有落点漂移记录，本仓无 CI 可测其步骤语义｜依据 `docs/rdd-workflow-product-issues.md:132-140`、`docs/MULTI-AGENT-DESIGN.md:329`｜建议动作：以本仓 F1–F8 语义落点表作契约，不引用未核实的上游行号。
- **薄弱点 `orchestrator-write-unattributable`**｜现象：changedSince 只给路径不给写入者，编排者是否越界写计划或树不可机判｜依据 `lib/delegate-core.ts:2092-2105`｜建议动作：明确「编排者不实施、实施者不编排」是流程纪律，靠事后人工复核而非伪闸门。

### n7：接管、回滚与孤儿资源

- **最重 `claim-spawn-gap`**｜现象：claim 写 attempt 后直接返回，spawn 失败与父崩都只留下未闭合 attempt 且不可区分｜依据 `scripts/plan-topic-check.ts:484-491`、`docs/adr/ADR-plan-multi-session-collaboration.md:358-359`｜建议动作：实现 claim --spawn 或 abandon-spawn 独立原因字段，不只改 prompt。
- **最重 `reap-no-revoke`**｜现象：reap 只闭合 attempt，不吊销旧 subagent，人工接管后仍可能双活体写同节点｜依据 `scripts/plan-topic-check.ts:611-617`、`docs/adr/ADR-plan-multi-session-collaboration.md:341-346`｜建议动作：短期输出未吊销告警，长期以 attempt generation 与产物 gen 围栏封堵。
- **必须上报 `stage3-not-manifestable`**｜现象：回滚第三步的保留产物和停止写入无 delete/edits/retire 字段可表达，drill 不校验 notes｜依据 `.rddf/rollback/README.md:152-158`｜建议动作：本稿接受 notes 人读纪律；若要求机判则另开 change 增加 retain/stop_writes。
- **薄弱点 `orphan-worktree-no-lifecycle-owner`**｜现象：worktree 清理归结算但结算无 owner，J19 又仅 info，孤儿树可能永不修｜依据 `nodes/n3/RESULT.md:244-248`、`lib/plan-topics.ts:120-129`｜建议动作：结算清单加入 worktree/branch 对账与责任指针，明确由编排者闭环。
- **薄弱点 `adr-line-drift`**｜现象：ADR 所写 reap 行号已从旧位置漂到现实现，复核可能读到另一个函数｜依据 `docs/adr/ADR-plan-multi-session-collaboration.md:342`、`scripts/plan-topic-check.ts:611`｜建议动作：反哺项统一写函数名与形态，行号标为一次性取证。

## 不声称的东西

- **不声称机制已落地**：n2/n3/n5/n6 是方案选择，n4 的 J1–J20 与候选违规码是设计，n7 的回滚 JSON 是含占位符草案；本 topic 没有修改 delegate、plan-topic checker、rollback schema 或任何机制文件。
- **不声称语义可机判**：冲突解决是否忠于双方意图、两个 wave 的需求是否相容、测试是否覆盖真实行为、这次交付是否成功，均不可由 git 状态、trailer 或 converged 证明。
- **不声称活体与归因可机判**：僵尸 worker、reap 后双活体写者、跨 node 污染的真实写入者、编排者是否亲手写实施路径，现有判据均不能可靠识别；liveness_stale 也只是 mtime 提示。
- **不声称门禁与交付等价**：独立 commit 的形状和 trailer 声明可检查，但门禁是否真跑、声明是否真实不可由 git 派生；分支侧 done、main 侧 merged、声明验证绿和语义正确是四个不同命题。
- **不声称上游已核实**：rdd-builder P2 的 SKILL.md 步骤、archive.sh 行为、宿主 subagent 的内部并行/续接实现、部分 git worktree 与 merge-tree 版本行为均为「上游语义（未在本仓核实）」，本稿没有补造 path:line。
- **不声称回滚已可执行**：第三步的「保留并停写」是未来时纪律，当下 git status 为空不能证明以后不写；草案 find/replace 的真实字节必须待机制落地后从真树抽取并 drill。
- **不声称需求已获裁决**：build 多 wave 的开启仍受 n5 三项触发条件约束，本稿只收敛「若要做的唯一形状」，没有把「应该现在做」写成既定事实。
- **不声称无遗漏标注可全部结构化回带**：上游有 6 处标注未带稳定 token，合成侧无法回带；它们位于 n5 的 K1–K6 标题，本稿仅吸收其语义，不伪造新 token。
- **不声称本稿是 V7 观测报告**：根上下文增量、read 命中、退出码和排除段应由根的规定载体另测，本稿不提供降幅百分比，也不替代该观测。

## STATUS: COMPLETE