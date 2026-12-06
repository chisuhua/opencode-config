# commit-gate 拒绝消息可行动化 —— 审稿记录（DF-007）

> **对象**：`lib/commit-gate.ts` 的**消息层**改动（拒绝文案 + 分类前缀）。**判定矩阵与 `detail` 取值逐字未动。**
> **关联**：ADR `docs/adr/ADR-commit-verification-gate.md`（D5⑧ / D5⑩ / D9⑪）；评测面仓 `rdd-workflow-e2e` 的 DF-007 记录（`harness/defect_triage.py` 实测：7 天窗口 135 次该类拒绝）。
> **结论**：oracle PASS-WITH-NOTES + critic **APPROVE_WITH_CONDITIONS**（`mergeable: yes` / `scope_exceeded: false`；**无 BLOCKER** ⇒ 无复审轮）。

---

## 1. 审查序列

| 轮 | 审查者 | 档位 | 结论 | 要点 |
|---|---|---|---|---|
| 1 | oracle | 治理面（机制面 `lib/**`） | PASS-WITH-NOTES | 采纳方案 (a)「只改文案」；排除 (b) 放行前导 `cd`、(c) 放行 `git -C`、(d) 只改 prompt；给出消息骨架与红线（只报形状不报值 / 保留锚点 / 禁写任何暗示放宽的话） |
| 1 | critic | `build, arch` | APPROVE_WITH_CONDITIONS | 逐 hunk 核对「判定矩阵逐字未动」成立；无 BLOCKER；3 条 SHOULD_FIX + 2 条 NITS + 5 条验证建议 |

**critic 的独立核对结论（摘）**：判定矩阵、`seps` 仅追加、`compoundBlock` 无抛错路径、`blocked` 优先序未变、`hits` 与 `nonEmpty` 下标对齐 ⇒ 无「放行→拒绝」或「拒绝→放行」的路径；`detail` 无外部消费者（`scripts/commit-gate-doctor.ts` 用的是 `LivenessResult.detail`）；形状行无路径 / 提交正文 / token 泄露面；`workdir` 是宿主侧单通道（`canonicalRoot(workdir)` = `git rev-parse --show-toplevel` ⇒ 与实际提交落点同仓）⇒ 文案推荐 `workdir` 与 `git -C` 被拒**不矛盾**；回滚清单未改 ⇒ V8（哈希清单自身）不受影响，**无需重跑 drill**。

---

## 2. critic findings 的逐条处置

| # | 级别 | finding（摘） | 处置 | 证据 |
|---|---|---|---|---|
| S1 | SHOULD_FIX | 包装命令有**两条路径**：`startsWithWrapper` 兜底路径已是新文案，`wrapped` 分支（`sudo git commit` / `env X=1 git commit`）**仍是旧文案**（无分类前缀、无「下一步」）⇒ 按前缀分桶的分诊管线会把它归入 unknown | **本批已修**：`wrapped` 分支改走 `gateMessage("wrapper", …)`（形状行给出包装命令名，取值来自固定集合 `WRAPPERS`） | `tests/commit-gate.test.ts`「包装命令的两条路径文案一致」（覆盖 `sudo` / `timeout` / `"sudo"` 三种形态） |
| S2 | SHOULD_FIX | ADR `D5⑩:158` 仍逐字保留「门禁只能判定**会话所在的仓**」⇒ 与机制面（按 `workdir` 判）+ D9⑪:241 **可见地互相矛盾**；原先登记的残留只点名了 D5⑧ 的「整串前缀匹配」句 | **本批不改**（属 architect 面的 ADR 措辞修正）⇒ 已**精确登记为残留 R1**（含行号 + 冲突句 + 「不在 rollback pin 面 ⇒ 改它不触发 drill」的事实） | §3 R1 |
| S3 | SHOULD_FIX | `HEREDOC_MARKER` 裸正则**不辨引号** ⇒ `-m "fix: a << b"` 也会附 heredoc 提示（**本改动新引入的误导面**，与「不把 agent 引向错误修正方向」相悖）；`<<<` 也会误命中 | **本批已修**：改用 `hasHeredocMarker()`（复用 `scanLine` + `parseHeredocMarker` = 与 `stripHeredocs` **同一套**引号规则；并排除 `<<<` 的第二个 `<`） | `tests/commit-gate.test.ts`「heredoc 提示只在真有标记时出现（引号内 `<<` / herestring 不算）」 |
| N1 | NIT | `seps` 含空段分隔符 ⇒ 形状行可能自相矛盾（`git commit -m x && && echo` ⇒ 「段数 2；分隔符 [&& &&]」） | **不修**：纯诊断措辞；且 `&& &&` 本身是 shell 语法错误 ⇒ 登记为残留 R3 | §3 R3 |
| N2 | NIT | `compound:multi-commit` 优先级压掉了「换目录」信息 | **不修**：分类互斥是设计取舍（一条消息给一个成因 + 一个下一步），下一步仍然正确 ⇒ 登记为残留 R3 | §3 R3 |

**critic 未列 BLOCKER** ⇒ 按「同一 change 最多 2 轮 critic、只有 BLOCKER 触发复审」的预算规则，本批**不触发复审轮**；S1 / S3 属**同批内的消息层修正**（不改变判定、不扩大范围），其正确性由新增用例 + 全量单测覆盖。

---

## 3. 残留（**不在本批范围**，逐条点名）

- **R1（architect 面 · 优先）**：`docs/adr/ADR-commit-verification-gate.md:158`（D5⑩）的括注「门禁只能判定**会话所在的仓**」与 D9⑪:241（判定对象以 shell 的 `workdir` 为准，**有意为之**）冲突 ⇒ **ADR 措辞修正待 architect 单独处理**（纯措辞、不改决策）。⚠ critic 已核实：该句**不在** `.rddf/rollback/commit-gate.json` 的 pin 面（pin 的是 ADR Status 行 / D2① 表行 / D9 标题 / 标识口径 / AC 面① / V10 / ⑰⑱ 行）⇒ 改它**不触发** drill。
- **R2**：`prompts/build.md` D5⑧ 的「唯一出路」一句**未改**（落在 `.rddf/rollback/commit-gate.json` 的 pin 块内 ⇒ 改它要撤 `last_drill` + 重跑 drill + 回填）。该句对「换仓」情形不准确，是 agent 反复重试的次要诱因。
- **R3（NITS）**：`seps` 空段分隔符的形状行措辞（N1）、`multi-commit` 丢失换目录信息（N2）。
- **R4（既知解析怪癖，非本批引入）**：`scanLine` 把 `<<<`（herestring）的**第二个** `<` 当成 `<<` 候选（`stripHeredocs` 同样如此）⇒ `hasHeredocMarker()` 已**在本地排除**（不改 `stripHeredocs` ⇒ 判定语义不动）；`stripHeredocs` 的该怪癖属既有解析层，**本批不动**。
- **R5（效果未复测）**：判据「7 天窗口 ≤5 次」取决于 agent 是否照做 ⇒ 须由评测面仓（`rdd-workflow-e2e`）按新分类前缀**精确匹配**复测；**本批未复测**（新前缀已可机判）。
- **R6（层 2 未跑）**：真宿主定向探针 3 条（`workdir` + 单段 commit 在另一个仓 ⇒ 门禁按该仓判 / 多行诊断是否被宿主截断 / `cd X && git commit` ⇒ Exit code 1 且 HEAD 未推进）**待跑**。

---

## 4. 验证证据

| 项 | 结果 |
|---|---|
| `bun test tests/commit-gate.test.ts` | **165 pass**（层 1b：基线 140 ⇒ **新增 25 条** = 可行动诊断 15 + 「仍拒」负例 10） |
| `bun test tests/commit-gate-plugin.test.ts` | **15 pass**（接线层：基线 11 ⇒ **新增 4 条**：判定对象按 `workdir` 的两条**有判别力**用例 + heredoc live 形态正例 + 复合串带分类前缀） |
| `bun test tests/rollback-registry.test.ts tests/rollback-manifests.test.ts` | **69 pass**（回滚清单未改 ⇒ V8 内容哈希未变） |
| `bun test tests/`（全量） | **1532 pass / 1 skip / 0 fail**（首次全量并行跑出现过 1 条 `config-guards` AC10④ 假红，复跑全绿 ⇒ 判为并行抖动，非本改动引入） |
| `tests/verify_record_discipline.sh` | 随套件绿（记录纪律 7 条判据） |

**判定未动的证据**：同批「仍拒」负例 **10 条**（`cd /other; git commit`、`(cd /other && git commit)`、`cd "$OTHER" && …`、`cd /other && git commit -F - <<'MSG'`、`git commit -F - <<'MSG' && echo done`、`cd /other && git commit && git push --force`、`git commit && cd /other && git commit --amend`、`git -C a -C b commit`、`git -C /o --git-dir=… commit`、`GIT_INDEX_FILE=… git commit`）⇒ 「换仓 / 复合」仍**全拒**；既有 140 条层 1b + 11 条接线层用例**逐字未改**、全绿。
