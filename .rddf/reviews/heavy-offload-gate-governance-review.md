# heavy-offload-gate — 治理面审稿记录（oracle → critic）

- 日期：2027-01-02
- 范围（治理面）：`AGENTS.md`、`prompts/build.md`、`lib/heavy-offload.ts`、`lib/build-budget.ts`、`scripts/eci-run.sh`、`tests/config-guards.test.ts`（断言增删）、`docs/CHANGELOG.md`
- 审查者：`oracle`（治理面审查域，2 轮 = 1 轮 + 1 次闭合复审）→ `critic`（`review_profile: plan, build`，2 轮 = 1 轮 + 1 次 BLOCKER 闭合复审）
- 决策真源：`docs/adr/ADR-heavy-offload-gate.md`（Proposed）；arch 层审稿见 `.rddf/reviews/ADR-heavy-offload-gate.md`

## 1 · oracle 第 1 轮（治理面判定: BLOCK）

判定行原文：`治理面判定: BLOCK`（B1–B5 + N1–N5）

| # | finding（摘要） | 处置 | 闭合证据 |
|---|---|---|---|
| B1 | verifier 124/125/126 契约与 wrapper stderr 不闭合：`heavy-run:` 前缀被业务 note 抢占；126 与首行错配；伪锚定行可把超时洗成成功 | **已修**：`scripts/eci-run.sh` 重写为单一收尾出口 `finish(rc,kind,msg,note)`（先清理 → 再按**最终** rc 打**恰好一条** stderr 首行签名；清理失败 ⇒ `kind=cleanup-error` + `rc=126` 覆盖原 rc）；业务非零提示改前缀 `eci-run-note:` 且**只在签名之后**打；`biz_rc` 改**行首整行锚定** `grep -E '^✅ 命令退出码：[0-9]+$'` 且 **N == rc** 才采信；`prompts/build.md` verifier bullet 改为按**精确三个首行签名**判 `blocked`、无签名（`eci-run-note:` 或空）⇒ 业务退出码透传 | `scripts/eci-run.sh:131-159,185-206`；`prompts/build.md:349`；`tests/heavy-offload.test.ts`：业务自退 124/125/126 首行非 `heavy-run:`、业务非零+清理失败 ⇒ 126 首行 `cleanup-error`、SIGTERM+清理失败 ⇒ 126、伪锚定行 `✅ 命令退出码：0` 仍 124 |
| B2 | 判据自相矛盾：NAS 前置 / 白名单优先级；复合 shell 无 `bash -lc` 指引；`buildBlock` 丢 `--workdir`；125 无出路 | **已修**：`AGENTS.md` 与 `prompts/build.md` 都加「**先判可达性**（非 4 个 NAS 前缀 / 依赖本地盘、状态、`/tmp` ⇒ 一律留本地，即使预估 >60s）」才按判据外派；复合语法（`&&` / `;` / 管道 / 重定向）在 `AGENTS.md`、`prompts/build.md` 第 3 条、投影块 `compound:` 行三处都写明 `-- bash -lc '<整串>'`；`lib/heavy-offload.ts::buildBlock` 两形态都带 `--workdir`（cwd 非 NAS ⇒ 用解析出的 NAS 目标目录）；125 出路写进两处（**角色限定**：仅构建/实现执行角色；verifier 按 §verifier 产出契约判 `blocked`、不做本地/远端对照） | `AGENTS.md` 规则节；`prompts/build.md:878-885`；`lib/heavy-offload.ts::buildBlock`；测试「多段命令 ⇒ 照抄行带 `--workdir … -- bash -lc`」「cwd 非 NAS 但 `-C` 指向 NAS ⇒ `--workdir '/home/ubuntu/b'`」 |
| B3 | 生命周期：SIGTERM 建实例窗口泄漏；`list` 失败当已删除；无轮询；`biz_rc` 非锚定 | **已修**：`finish` 顺序 = `stop_children`（TERM → 有界等 ≤3s → KILL → `wait` 回收）→ `read_instance_id`（10×0.1s 短轮询）→ **创建在途回捞** `recover_instance_by_name()`（`run.out` 里 `▶ 创建 ECI：name=<name>` 是调 API **之前**打印的 ⇒ 按 name 在 `list` 里定位实例并 stop；`list` 始终失败 ⇒ 126）→ `do_stop` → **`confirm_deleted` 轮询 4×1s**（`list` 自身非零 ⇒ 视为未确认）→ 删隔离目录 | `scripts/eci-run.sh:84-125,131-176`；测试：`FAKE_LIST_FAIL` ⇒ 126、`FAKE_RUN_CREATE_DELAY` 超时 ⇒ 按创建名回捞并 stop、`FAKE_RUN_CREATE_DELAY + FAKE_LIST_FAIL` ⇒ 126 带创建名 |
| B4 | `gate-env` 行违反 D3 / 无 P2 却注入；`HEAVY_LOCAL` 边界放宽 | **已修**：`renderHeavyOffloadProjectionBlock()` 删 `gate-env` 行（`AGENTS.md` 投影块同步，守卫逐字比对）；`AGENTS.md` / `prompts/build.md` 明写「**当前为 P1 prompt-only**：无 `heavy-gate` 插件 ⇒ 不会出现 `heavy-gate:` 拒判」；`HEAVY_LOCAL=1` 三处恢复「仅远端基建失败 / 已确认非 NAS 路径」且声明 P1 下不豁免 build-budget；断言投影块不含 `gate-env` / `RDDF_HEAVY_GATE` | `lib/heavy-offload.ts::renderHeavyOffloadProjectionBlock`；`AGENTS.md` 规则节 + 投影块；测试 `expect(block).not.toContain("gate-env")` 等 |
| B5 | CHANGELOG 提前断言 `active` / drill PASS（实际 `proving`）+「不追加签名」失实 | **已修**：v2.132 条目写成 L2 流转序列（`declared` → `proving` → 隔离副本 drill → 回填 `last_drill` → `active`），drill 结果**不在** CHANGELOG 断言（由 registry / 清单的 `last_drill` 承载）；「不追加签名」改为签名优先 + `eci-run-note:`；measure 报告删「无需轮询」越权口径（改按 ADR D7 轮询 4×1s、list 失败按未确认） | `docs/CHANGELOG.md` v2.132 条；`.rddf/reviews/heavy-offload-gate-measure.md` §1.1 表 |
| N1 | 投影块 entries / NAS 前缀应派生 | **已修**：`entries` 由 `ENTRY_LABELS`（与 `HEAVY_ENTRIES` 同源）派生、`nas-prefixes` 由 `NAS_PREFIXES.join(", ")` 派生；加 `compound:` / `resources:` 行 | `lib/heavy-offload.ts::renderHeavyOffloadProjectionBlock` |
| N2 | `computeNonCompiling` 只认首个 target；`timeout` 取值旗标 | **已修**：`computeNonCompiling` 限 `tool === "cmake"` 且**全部** `--target` 非编译才豁免；交 `judgeRequest` 时把 `target` 置 null（防 build-budget 的「首个 target = help」单个豁免漏掉 `--target help --target app`）；`WRAPPER_VALUE_OPTIONS.timeout` 补 `-k/--kill-after/-s/--signal`（按包装层记值旗标） | `lib/heavy-offload.ts`；语料 `timeout -k 5 30 ninja`、`timeout -s KILL 30 make -j8`、`cmake --build b --target help --target app`（拒）/ `--target help --target graphviz`（放） |
| N3 | NAS 并发 / 默认资源口径 | **已修**：`AGENTS.md` 与 `prompts/build.md` 加「同一 NAS 构建目录同一时刻只跑一个沙箱」；投影块加 `resources:` 行（默认 `--cpu 4 --mem 8` / 超时 3600s，`RDDF_HEAVY_CPU/MEM/TIMEOUT` 可调；重链接内存吃紧 ⇒ 降 `-j` 或加 `--mem`） | `AGENTS.md`、`prompts/build.md:884`、投影块 |
| N4 | ADR V13 分期 / 主题文档「双顺序单测」 | **部分修**：主题文档 `docs/architecture/heavy-offload-gate.md` §5 改「hook 顺序共存测试属 P2（V7），待 P2 落地」；**ADR V13 分期矛盾不改**（builder 不在 ADR 决策 / Verification 章写集）⇒ 记 **architect carryover**（与「关联 change / AC 映射」回填同批） | `docs/architecture/heavy-offload-gate.md` §5 |
| N5 | 脚本健壮性 / 注释 / 指引 | **已修**：去掉 `set +e` / `set -e`（只留顶层 `set -uo pipefail`）；清掉 `--reuse` 过时注释；`timeout -k 10`；INT/TERM 归 `heavy-run: timeout` 在脚本头注释明示为刻意约定；`infra-error` 文案对「镜像缓存失效 ⇒ `warm-cache --flash`」与「余额不足 `InsufficientBalance` ⇒ 检查/充值」分开指引 | `scripts/eci-run.sh` 头部与 `finish` 调用点 |

### 未被采纳 / 已知残留

- **query 集合未与 `build-budget` 共享常量**：`lib/build-budget.ts` 属零行为保留面（ADR 回滚第二层），只加只读谓词 `isNonCompilingTarget`，不加导出常量 ⇒ 自有集合（`HEAVY_QUERY_FLAGS`）仍由语料表锁定（N1 未做的那一半）。
- **`--jobs=8` / `--parallel=8`（等号形态）**：`build-budget.ts::scanJobFlags` 的 `v.split(/[=-]/)[0]` 对 `--jobs=8` 取到 `""`（首字符即 `-`）⇒ 该形态本来就是 `explicit=null`（**本 change 之前**即如此，`build-gate` 同口径）。本 change 不改 `build-budget` 行为（零行为约束）⇒ 作为**已知缺口**登记，待另案 backlog（属 `ADR-build-concurrency-budget` 侧）。
- **创建在途被杀**：`aliyun CLI` 子进程可能在本脚本被杀后短暂存活 ⇒ 实例名回捞轮询 5×1s；极端情况下（API 响应 > 5s 且 `list` 恰好在此窗口失败）仍可能漏 ⇒ 与 ADR 已声明的 `SIGKILL` / 宿主崩溃类残留同族。

## 2 · oracle 第 2 轮（闭合复审；治理面判定: BLOCK）

判定行原文：`治理面判定: BLOCK`（B2 残余 / B5 残余 / 新增 1 项 L2 回滚清单 BLOCKER）。B1、B3、B4 判**已闭合**。

| # | finding（摘要） | 处置 | 闭合证据 |
|---|---|---|---|
| R2-1 | B2 残余：`AGENTS.md` 的 125 出路面向所有 agent（含 verifier / 主会话本地验收形态），与 `prompts/build.md` verifier 契约「125 ⇒ 直接判 blocked、不做基线对照」冲突 | **已修**：`AGENTS.md` 该 bullet 加「**（仅构建/实现执行角色）** … **verifier 不适用本条**：verifier 遇 125 按 §verifier 产出契约直接判 `blocked`、不做本地/远端对照」；`prompts/build.md` 第 4 条末尾同句（「仅构建/实现执行角色；**verifier 按 §verifier 产出契约判 `blocked`**」） | `AGENTS.md` 规则节；`prompts/build.md:885` |
| R2-2 | B5 残余：`docs/CHANGELOG.md` 验证行仍写「隔离副本 drill … PASS（回滚后副本内 `bun test tests/` 全绿）」= 提交 B 落库前就断言未执行的 drill；且该句被清单 `find` 锚定 ⇒ 事后改它会自指失配 | **已修**：该句改为「隔离副本 drill 结果由 registry/清单的 `last_drill` 字段承载（不在本行断言）」（提交 B 即定稿，提交 C 不再改 CHANGELOG）；清单 `edits` 的 CHANGELOG 锚点同步重生成 | `docs/CHANGELOG.md` 验证行；`.rddf/rollback/heavy-offload-gate.json`（生成器逐字取当前内容） |
| R2-3 | **新增 BLOCKER（L2）**：清单 `edits` 漏锚 `prompts/build.md` 的「外派前先判可达性」段与第 4 条 ⇒ 回滚后半还原（`build.md` 仍提已删的 `eci-run.sh`），且 drill 只跑 `bun test tests/` 抓不到 | **已修**：清单生成器（`/tmp/opencode/eci-test/gen_manifest.py`，一次性脚本不进仓）补两条 `prompts/build.md` 编辑 ⇒ `edits` 13 条；并加**生成期回滚仿真**：把 edits 依次应用到当前内容后，逐文件与 `git show HEAD:<path>` **逐字相等**（6 个被改文件全等）⇒ 半还原在生成期即判红 | 生成器输出：`edits=13 sep=0 pipe=0 maxLen=2597`；`rollback-simulation == HEAD: OK for [pending/build-concurrency-budget.md, AGENTS.md, docs/CHANGELOG.md, docs/architecture/README.md, prompts/build.md, tests/config-guards.test.ts]` |

- **未采纳 critic 建议「给清单 `verify.commands` 加一条残留自检命令」**：`lib/rollback-registry.ts` 的 V12 是**闭集白名单**（`verify.commands` 每条须 ∈ `{DEFAULT_VERIFY} ∪ registry.verify_allowlist`；`verify_allowlist` 的 argv 形态约束禁 `bash -c` 内联）⇒ 加自定义命令会让 `tests/rollback-registry.test.ts` 红。改由**生成期回滚仿真**（上表 R2-3）承担半还原判红。

## 3 · critic 第 1 轮（REJECT · mergeable: no · scope_exceeded: false）

`review_profile: plan, build`。BLOCKER 1 项（plan 档）+ SHOULD_FIX 3 项 + NITS 3 项。

| # | 档位 | finding（摘要） | 处置 |
|---|---|---|---|
| C1BLK | plan | `proposal.md` AC1/AC2 语料与 ADR V1/V2 + 测试三方矛盾：AC1 写 `make HEAVY_LOCAL=1`（串行 make ⇒ 实际放行）、AC2 把 `--parallel=8` / `-- -j8` 挂在 `block === null`（实为拒 / 无测试背书） | **已修**：AC1 改 `make -j8 HEAVY_LOCAL=1`（并注明裸 `make HEAVY_LOCAL=1` 是串行 ⇒ 放行）；`cargo test -- -j8`、`cmake --build d --parallel=8`（Ninja 夹具）移到 AC1 拒判侧并补进 `tests/heavy-offload.test.ts` V1 语料；AC2 删除该子句、补 `--target help --target graphviz`；AC1 同步补 timeout 旗标 / 多 target 语料；AC7 补「创建在途回捞」条文 |
| C2SF | build | `buildBlock` 的 simple/compound 判别只看 `totalSegments === 1`，而重定向不是段分隔符 ⇒ 单段 `make -j8 > /tmp/x.log` / `make -j$(nproc)` 会走 argv 直传（`>` / `$(nproc)` 变字面 argv） | **已修**：`lib/heavy-offload.ts` 新增 `hasShellSyntax(command)`（引号感知：重定向 `<`/`>`、反引号、`$` 展开、通配 `*?[`；单引号内一律字面量；双引号内只认 `$`/反引号）⇒ `simple = totalSegments === 1 && !hasShellSyntax(command)`。测试：「单段含重定向 / 命令替换 ⇒ bash -lc 形态」「单引号里的 `$` / `>` 字面量 ⇒ 仍 argv 直传」 |
| C3SF | build | `eci-run.sh` 的 `read_instance_id` 窗口仅 1s：超时 / SIGTERM 落在实例创建最初几秒时 `latest.id` 未写 ⇒ 跳过 `do_stop` ⇒ 实例泄漏且 rc 仍 124「干净超时」 | **已修**（强于「拉长轮询」）：`recover_instance_by_name()` —— 用 `run.out` 里**调 API 之前**打印的 `▶ 创建 ECI：name=<name>`（名字带时间戳+`$RANDOM`，唯一）在 `list` 里定位实例并 stop；轮询 5×1s；`list` 始终失败 ⇒ `cleanup-error` / rc 126（带创建名，不洗成干净超时）。仅在「被打断（rc 124 或我们杀的 `HARD_KILL`）且 `latest.id` 未写」时触发（正常 125 路径不额外等待）。测试 2 例（fake sandbox `FAKE_RUN_CREATE_DELAY`） |
| C4SF | build | `docs/CHANGELOG.md` 留档行指向 `.rddf/reviews/heavy-offload-gate-governance-review.md`，该文件不存在（同 oracle B5 的「预断言证据」） | **已修**：本文件（`heavy-offload-gate-governance-review.md`）已写出，含 oracle 两轮判定行 + 逐条处置 + critic 记录 |
| C5NIT | build | 125 出路 bullet 未提 `HEAVY_LOCAL=1` 段前缀（与 `lib/heavy-offload.ts` 兜底行 / verifier bullet 口径不一） | **不修（记 backlog）**：P1 无 `heavy-gate` 门控 ⇒ 该前缀在 P1 无行为；补它会改治理面文本（oracle 预算已用尽，不再开一轮审稿）。记入 change notes / 待 P2 落地时一并统一四处口径 |
| C6NIT | build | measure 报告矩阵 ④ 把业务非零提示誊写为 `heavy-run: 远端命令非零退出…`（定稿前缀是 `eci-run-note:`） | **已修**：该项加**勘误**注（矩阵实测时点早于前缀定稿；现实现输出 `eci-run-note:`，`heavy-run:` 只留三种签名） |
| C7NIT | build | ADR 元数据「关联 change: backlog 未立项 / AC 映射暂缺」与已立项不符 | **已确认（architect carryover）**：与任务清单 Task 10 / CHANGELOG「未做」同处登记，不越权改 ADR |

## 4 · critic 第 2 轮（BLOCKER 闭合复审）

- 输入：仅上一轮 BLOCKER（C1BLK）闭合证据 + 本轮新增 diff（C2SF / C3SF / C4SF / C6NIT）+ `review_profile` 继承第 1 轮（`plan, build`）。
- 判定原文：`# 审查结论：APPROVE` · `mergeable: yes` · `scope_exceeded: false`；BLOCKERS：**无**（C1BLK 已闭合：`proposal.md:67-68` AC1/AC2 与 ADR V1/V2 + 测试三方一致；`tests/heavy-offload.test.ts:103-104` 两条新拒判语料在 V1 块内）。
- SHOULD_FIX：本轮无（第 1 轮 C2SF / C3SF / C4SF / C6NIT 逐条核销；C5NIT 记 backlog 的理由成立，不阻断）。
- NITS（2 条，均**不改**、只留档）：
  1. `docs/CHANGELOG.md` v2.132 条目 ② 的 `eci-run.sh` 段未提「创建在途按创建名回捞」兜底（现有描述不假只是不全）⇒ 记 backlog（下次动该条时顺手补）。
  2. `hasShellSyntax` 未覆盖裸 `~` / 花括号扩展 `{a,b}`（发生面极窄、误判方向保守）⇒ 留档不改。
- 验证建议：归档前由 verifier 按惯例跑全量 `bun test tests/` + `check-upstream-anchors.sh`；提交计划（A → B → drill → C）按原样执行。

## 5 · 验证记录（本轮最终态，实跑）

- `bun test tests/heavy-offload.test.ts` → **93 pass / 0 fail**
- `bun test tests/config-guards.test.ts tests/build-budget.test.ts tests/rollback-registry.test.ts tests/rollback-manifests.test.ts` + heavy-offload → **472 pass / 0 fail**
- 全量 `bun test tests/` → **2281 pass / 1 skip / 0 fail**（67 文件）
- `bash scripts/check-upstream-anchors.sh` → **31/31 OK**
- drill：提交 B 落库后跑 `bun scripts/rollback-drill.ts .rddf/rollback/heavy-offload-gate.json`，结果由 registry / 清单 `last_drill` 承载（提交 C）
