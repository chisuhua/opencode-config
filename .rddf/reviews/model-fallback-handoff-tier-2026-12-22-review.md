# 审稿记录：全局 free 队列修订批（2026-12-22，review_profile: arch, build）

补办 handoff `governance_tasks` 中列出的两项审查留痕：① `ADR-model-fallback-handoff-tier` 的 D1/D13 修订（全局 free 数组 + 持久化队列）；② 治理面路径改动（`commands/handoff-save.md` / `commands/handoff-resume.md` 删 `agent: build`、`scripts/model-catalog-check.ts` free 数组兼容）。

范围 = commit `e991ec6` + commit `3c7e077` + 本批修复（相对祖先 `bb3e5e3`）：
`docs/adr/ADR-model-fallback-handoff-tier.md` / `docs/model-fallback-usage.md` / `docs/architecture/host-write-inventory.md` / `lib/model-fallback-core.ts` / `plugins/model-fallback.ts` / `model-fallback.json` / `scripts/model-catalog-check.ts` / `commands/handoff-{save,resume}.md` / `tests/model-fallback-{core,plugin}.test.ts` / `tests/model-catalog.test.ts` / `.rddf/rollback/{model-fallback.json,registry.json}`。

执行身份：本会话解析角色 `general`（source: state-file，门控按 general）；按 handoff 授权补办 architect/治理面归属的审查留痕，审查链按 ADR 行（其他审查）与治理面口径分别走 oracle → critic，顺序不可颠倒。

## 0. 意图（已定）

用户 2026-12-22 确认的四项设计选择：
1. free 模型可用性排序队列：头部硬不可用时移到队尾、下一个成为头部重试；
2. 所有 agent 统一全局 free 模型列表与全局唯一队列（跨会话共享）；
3. 队列持久化到 `~/.local/share/opencode/model-fallback-free-queue.json`（`MODEL_FALLBACK_QUEUE` 可覆盖，测试隔离用），跨 server 重启保留；`model-fallback.json` 的 `free` 顺序为初始种子；
4. 仅硬不可用（`model-unavailable`：额度耗尽 / 401·403·404 / 模型不存在）触发轮转；429 限流与 5xx 瞬时错误不调整队列；
配置 `free` 改全局数组并兼容旧 `{ agent: [...] }` 形态（合并去重 + 告警）；同批更新文档与既有 ADR。
另两项治理面改动意图：commands 删 `agent: build` 避免执行 slash command 时切回 build 配置模型；catalog 脚本兼容 free 数组（`free.<index>`）与旧对象形态（`free.<agent>`）。

## 1. oracle 第 1 次（ADR 行 / 其他审查）—— `判定: REJECT`

| # | finding | 处置 |
|---|---|---|
| H1 | 仅队列重排触发链重建时，以当前失败模型作链头 ⇒ `buildChainWithTiers` 把链首标回 `paid` ⇒ 已在 free 档的会话遇 429/5xx 误落付费段（build 主会话还会误删 free 收尾态）；轮转后 `switchModel` 失败亦留下错误段归属 | **已修**：`buildChainWithTiers` 增可选 `headTier`（默认 `paid`，不变式保持）；retry 钩子仅当旧链存在且当前模型仍在旧链时按旧链 `tiers` 传 `headTier="free"`（`plugins/model-fallback.ts` + `lib/model-fallback-core.ts`）。补判别测试：跨会话队列重排后 free 档 429 仍选 free 候选 f2（不落 p1）；轮转后 switchModel 失败再次 429 仍选 free 候选 |
| M1 | 配置移除成员只体现在内存合并，磁盘旧成员残留 ⇒ remove→restart→re-add 复活历史位置 | **已修**：新增 `queueDocList` / `queueNeedsNormalization`（core）；setup 时 `normalizeQueueOnDisk()` 在锁内复检并按 seed 规范化回写（文件不存在则不写，保留「未轮转前不建文件」测试语义）。补测试：移除 f3 后磁盘规范化为 [f2,f1]；重加 f3 后 f3 追加队尾 |
| M2 | 写盘失败后的内存轮转不稳定，下一次 retry 被旧磁盘/种子回滚；文档「全局唯一队列」过度宣称 | **已修**：`queueDirty` 标志 —— 写盘失败后 refreshQueue 保留内存顺序（仅按 seed 增删规范化），下一次成功轮转写盘时收敛并清 dirty；文档写明降级期间跨进程共享不可用、重启回磁盘旧顺序 |
| L1 | ADR D13 仍称插件按 `candidates[agent]` 判空 early return（已被本次改动修复）；usage 仍称 oracle/metis 无 free 档；W11 漏 lock/tmp 写面；「新头部会被选中」缺冷却/去重限定 | **已修**：D13 改为「已按 free ∪ chains 判定」；usage 过期表述改写；W11 补 `${queuePath}.lock` 与 `.tmp-<pid>-<ts>` 及启动规范化回写；D1 / usage 两处补「未被冷却且未被付费段去重」限定；后果/风险章补全局队列同频副作用与写面降级代价 |

已排除的替代方案（oracle）：只内存队列（不满足重启/跨进程共享）、按 agent 分队列（违背已确认全局唯一队列）、429 也轮转（队列抖动/herd）、放弃持久化（同样不满足排序延续）——均维持否。

oracle 证据限制：其尝试 `git show --format=fuller e991ec6` 被 shell 拒绝；结论基于已获准增量 diff 与源码。调用方已核对 `git show 3c7e077` 与全部 diff（本机有完整权限），与 oracle 所见一致。

## 2. oracle 第 2 次（治理面）—— `治理面判定: PASS-WITH-NOTES`

| # | finding | 处置 |
|---|---|---|
| N1 | catalog collector 缺针对性回归用例（数组逐项 source=free.<index>、旧对象 source=free.<agent>、同有效 ID 集摘要等价、非法项过滤） | **已修**：`tests/model-catalog.test.ts` 新增 4 条用例 |
| N2 | 保留运行时 build 硬门；其他 5 个 command 无需机械同步 | **采纳**：未改运行时 gate；未动其他 command；usage 补「命令不绑定 agent，非 build 被工具自身拒」说明 |
| N3 | 「其他 command 都绑 build」非通用不变式；归档 proposal 的 frontmatter 描述属历史记录 | **采纳**：不改归档件；D15 登记本批 frontmatter 语义变化 |
| N4 | 非法项静默过滤属既有运行时语义，严格 schema 校验应另立 | **不改**：保持 collector 与 `parseConfig` 过滤语义一致（记入已知边界，未另立项） |

自证：`commands/**` 与 `scripts/**` 属治理面（`scripts` 同时进 `governance-paths.json` 门控清单；`model-catalog-check` 退出码被提交检查消费）；已按 `审查域: 治理面` 调用并取得治理面判定行。

## 3. critic（`review_profile: arch, build`）—— `APPROVE_WITH_CONDITIONS` / 0 BLOCKER / `mergeable: yes` / `scope_exceeded: false`

0 BLOCKER ⇒ 不复审。SHOULD_FIX 逐条处置：

| # | SHOULD_FIX | 处置 |
|---|---|---|
| S1 | ADR 选项表缺本批机制对应行、回滚口径未覆盖队列文件残留 | **已修**：选项表增 **Q**（按 agent 队列 / 仅内存 / 落 stateRoot 三者否掉理由）；回滚口径补队列文件（及 lock/tmp）残留与人工恢复 |
| S2 | 2026-12-22 修订无签批依据、未标注 D1 形态被取代 | **已修**：修订行补「用户 2026-12-22 确认四项设计选择」+「形状取代（不反转两段模型决策）」 |
| S3 | V1–V17 无本批可勾选项、AC 映射未覆盖 | **已修**：AC 映射加 V18；Verification 增 **V18 全局 free 队列** 可勾选判据 |
| S4 | 风险未登记误判全局持久爆炸半径 / 无自动回迁 / 默认模型连带 | **已修**：风险章补一条（含人工恢复 = 删队列文件 / 手改 JSON） |
| S5 | host-write-inventory §3 分类行与 §4 待办未列 W11 | **已修**：§3 行列 W11（未加守卫）；§4 增待办 #6（builder，W11 机判守卫） |
| S6 | commands 删 `agent: build` 未登记（D15 落地登记 + usage §手动接力） | **已修**：D15 落地登记补一行；usage 手动接力补「命令不绑定 agent」条目 |
| S7 | 写盘失败「直至下次成功写盘」口径宽于实现（仅下一次轮转写盘才落盘；规范化回写失败不置 dirty） | **已修（文档对齐）**：ADR D1 / 风险 / usage 改为「直至下一次轮转写盘成功收敛」；并写明规范化回写失败同口径与人工恢复路径。代码行为未扩（不新增独立重试写盘路径） |

NITS（已看，不改，记录）：`queueDocList` 不校验 `schema`（未知 schema 仍按 `queue` 数组读）；`refreshQueue()` 每 retry 读盘（性能）；`source` 标签变 `free.<index>`（显示层，摘要按 ID 集）；其余 5 个 command 仍带 `agent: build`（oracle 裁定不机械同步）。

## 4. 验证

- `bun test tests/model-fallback-core.test.ts tests/model-fallback-plugin.test.ts tests/model-catalog.test.ts tests/model-config-schema.test.ts tests/model-fallback-chains.test.ts tests/rollback-manifests.test.ts tests/rollback-registry.test.ts tests/config-guards.test.ts`：**435 pass / 0 fail**。
- 本批提交时经 commit-gate 跑 `bun test tests/` 与 `bash scripts/check-upstream-anchors.sh`（见 commit 日志）。
- 回滚机制：`model-fallback` 清单 edits #28（W7–W11 find 锚点）随 W11 文本同步，并新增一条 `tests/model-catalog.test.ts` 新增 collector 用例块的回滚锚点（`2007293`；首次 drill 因用例残留失败 ⇒ 补锚后重跑）；registry 两条目按 V8 转 `proving`、撤 `last_drill`；**隔离副本 drill PASS**（基线 `200729320c22974e91768d484f3a62c2a888d048`）⇒ 已回填 `last_drill` 并转回 `active`。
- oracle / critic 均只读未跑测试（按各自纪律）；critic 列出的实跑建议见下（未在本批自动化的部分记 backlog / 人工验收项）。

## 5. 后续 / 验证建议（未在本批自动化）

1. 跨进程共享实跑（两个 opencode server 进程，各自硬失败 free 模型，确认第二进程下一次 retry 读到新队列）—— 单测以同进程两次 setup 模拟。
2. 写盘失败降级手测（`MODEL_FALLBACK_QUEUE` 不可写路径 → 日志 `queue: 写盘失败` → 再触发一次轮转确认落盘收敛）。
3. 手动交接命令实跑（build 主会话 `/handoff-save` → 新会话 `/handoff-resume` 确认不切回 build 模型；非 build 会话 `/handoff-resume` 确认被工具自身拒）。
4. W11 机判守卫（`MODEL_FALLBACK_QUEUE` 落 workRoot 内 ⇒ 忽略覆盖）—— 已登记 host-write-inventory 待办 #6（builder），未在本批实施。

## 6. 遗留清扫（本批范围内）

- 本批改动文件内 TODO / 注释掉的代码 / 临时调试日志 / 被 skip 的测试 / 未替换的 mock：**无**。
- 测试替身（`makeCtx` 的 `failSwitchFor`、`setupAt` 辅助）为故障注入 / 复用所需，非临时代码。
- 未跟踪 / 范围外文件（`.rddf/improvements/*`、`.rddf/state/*`）：未纳入、未改动。
