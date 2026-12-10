# 链 id 存活守卫（catalog 判据机判化）— 审稿记录

- **批次**：2026-12-10；实施角色 = builder（延续 2026-12-09 的「会话历史缺陷修复批」遗留项 S4）。
- **范围**：只做 S4「链 id 存活守卫」——把「模型 id 必须在 provider 目录内」从人工记忆变成**可机判**的提交门判据；**不改** `lib/**`、`plugins/**`、`opencode.jsonc*`、既有 ADR、既有守卫断言。

## 一、验证证据

| 项 | 结果 |
|---|---|
| `bun test tests/model-catalog.test.ts` | **50 pass / 0 fail**（纯离线：不调 `opencode` CLI、不联网） |
| `bun test tests/` | **1643 pass / 1 skip / 0 fail**（91.27s，exit 0） |
| `bun tests/{config-guards,model-config-schema,rollback-registry}` | **197 pass / 0 fail** |
| `bash scripts/check-upstream-anchors.sh` | `RESULT: OK（31/31 个语义锚点全部命中）` |
| 退役演练（`bun scripts/rollback-drill.ts .rddf/rollback/model-fallback.json`） | 首次 3 fail（含本批引入的 `refs_digest` 断言）→ 修后只剩 2 条既有治理面缺口（见 §五·3） |
| 判别力演练 | 清单缺一条 ⇒ 4 用例红；配置加未核验 id ⇒ 3 用例红；**已在清单里的 id 挪进另一条链 ⇒ 4 用例红（SF1 封洞）**；`--refresh` 自愈 ⇒ 50 pass |
| `bun scripts/model-catalog-check.ts --mode live` | exit 0（判定引用数 57 = 链候选 40 + agent 主模型 13 + 内置链 4；live catalog 358 条） |
| `bun scripts/model-catalog-check.ts --mode verified` | exit 0（当前引用均被清单覆盖） |
| `bun scripts/model-catalog-check.ts --refresh` | 写回清单 14 条 |
| `opencode models` 特性 | 与鉴权/网络**无关**（无 key、代理指向黑洞仍返回同样条目，0.5s）；**偶发返回半截目录**（一次 349 vs 常态 360）⇒ 双采样的由来 |
| 实跑探针（多轮工具形态） | `opencode/deepseek-v4.1-flash-free` ✓、`opencode/hy4-flash-free` ✓（链上其余两个免费档候选）；`opencode/flint-40b-free` ✗（`Model unavailable`） |

## 二、oracle（治理面）三轮

### 第 1 轮：**BLOCK**（4 条）

| # | finding | 处置 |
|---|---|---|
| B1 | 真实 variant 配置形态静默放行（agent 块**同级** `variant` 字段 —— 12-07 故障形态 `{model:"kimi-code/k3.1-pro", variant:"max"}`；上游 `ConfigAgentV1.Info` 有同级 `variant`，`migrateAgent` 经 `modelSelection(info.model, info.variant)` 并入 selection ⇒ 同级 variant **真的生效**）；链候选/内置链的 `variant` 也被丢弃；提交门未对**真实配置**跑变体判据 | ✅ 三处提取器补齐（3 种形态 + 变体优先级 = 字符串内 `#variant` > 对象 `variant` > 同级 `variant`，与上游 `modelSelection` 同序）；`checkVariants` 改对**全部引用**判；提交门新增 §2b（真实配置无未声明变体 + `f9cd766` 形态负例） |
| B2 | `--refresh` 忽略 `fatal` ⇒ 必需配置坏时**写回空清单**并 exit 0；可选面容错过宽（读失败与解析失败都当「跳过」） | ✅ `refreshVerified` 改为**先判配置 → 再取 catalog → 最后才写**（fatal ⇒ exit 2 不写；采样不一致 ⇒ exit 3 不写）；`loadRefs` 的可选面**只容忍 ENOENT**，存在但损坏 ⇒ fatal；新增 §5 四条用例 |
| B3 | verified 模式把「未核验」误述成「死 id」、把「快照曾存在」误述成「现在活着」 | ✅ `CheckReport` 增 `mode` 字段；`formatReport` 按 mode 分流措辞；文档同步（实现是**单向**口径：当前引用 ⊆ 清单） |
| B4 | 采样不稳定时可能出现 `ok:true` + `exit:3` | ✅ `ok` 恒等于 `(exit === 0)`；新增「真实跑判据」的不可判定用例（假 CLI 两次输出不同） |

### 第 2 轮：**BLOCK**（B3 残留 3 处文案）

- `tests/model-catalog.test.ts` 用例名仍写「无死 id」、失败诊断仍写「解析期硬失败」、脚本退出码表仍写「一致」⇒ ✅ 三处改为「未被核验 / 当前引用均被清单覆盖」的单向口径。

### 第 3 轮：**PASS**（B1 / B2 / B3 / B4 全闭合，无需再补负例）

## 三、critic（arch + build）

**结论：APPROVE_WITH_CONDITIONS / `mergeable: yes` / `scope_exceeded: false` / 无 BLOCKER**（7 条 SHOULD_FIX，0 条 NITS 阻塞）。按评审预算规则：SHOULD_FIX 记录并处置，**不触发返工与复审**。

| # | finding | 处置 |
|---|---|---|
| SF1 | 清单是「当前引用集」的派生副本 + 单向子集口径 ⇒ **已在清单里的 id 被挪进另一条链**时门仍绿，若该 id 期间被上游下架则死 id 进链。 | ✅ 清单新增 `refs_digest`（引用集摘要）⇒ 引用集一变（含挪链）即摘要不等 ⇒ 判「清单过期」（exit 2）⇒ **强制 refresh**。判别力实测：把已在清单里的 id 挪进 `general` 链 ⇒ 4 用例红；恢复后 50 pass。 |
| SF2 | 「双采样」实际规则（两次**一致**且都缺）与文案（两次都缺）不一致；同源截断残余仍可能判死 id。 | ✅ ①文案改为「两次一致且都缺 ⇒ 死 id」+ 标注同源截断残余；②加**体量护栏**（两次一致但条数 < 清单记录 90% ⇒ 不可判定）；③加**采样可信度自检**（`untrustedSampling`：采样缺了本地配置自己声明的模型 ⇒ 采样整体截断 ⇒ 不可判定），实测半截目录假 CLI ⇒ exit 3 而非死 id；④报告对「判死 id」加实跑探针复核提示。 |
| SF3 | 3 个新增件未登记进 `.rddf/rollback/README.md` 的「无回滚面的新增件」节；且 `model-fallback` 退役会删手册、留守卫脚本 ⇒ 孤儿载体。 | ✅ 登记 3 个新增件；并写明「本守卫**刻意不随 `model-fallback` 退役**」——退役后降级为「只守 agent 主模型面」继续可用（对缺失面按 ENOENT 容错）。 |
| SF4 | 审稿记录残留 #2 表述与实现相反（说清单单调膨胀，实际是整份覆盖写）。 | ✅ §五 残留 #2 订正为「清单是派生副本，refresh 整份覆盖写 ⇒ 不会膨胀；无法自愈的是『上游下架后清单不自动更新』」。 |
| SF5 | 内置链面靠源码正则维持 ⇒ 键序一换即静默缩小覆盖面（4→0 条无告警）。 | ✅ 抽取改「逐个对象字面量、键序无关」；新增 `builtinChainCoverage` 交叉核对「抽出条数 vs 源码 `providerID:` 出现次数」⇒ 漏抽判**硬错**。判别力：键序颠倒后旧正则抽 0 条，新实现仍抽全；键名改坏 ⇒ 覆盖不完整判硬错。 |
| SF6 | 覆盖面边界未与 plan 侧判据（`scripts/plan-models-check.sh`）交叉引用。 | ✅ `docs/model-fallback-usage.md` §2/§6 与 `docs/CHANGELOG.md`「已知边界」均点明「本守卫不覆盖 `plan-models.json`，那由 `plan-models-check.sh` 覆盖」。 |
| SF7 | CHANGELOG 对「上线当天天抓到真实死 id」归因不准（真正抓到的是 live 路径，提交门当时并不红）。 | ✅ 改为「live 判据（`--refresh`）上线当天即抓到」，并补「提交门只挡新增的未核验 id」——这正是 `refs_digest` 要补的原因。 |

**critic 已排除的替代方案**（记录，避免下一轮重复讨论）：① 把 live catalog 直接接进提交门（已否决：上游 churn ⇒ 非确定性判据 ⇒ 假红阻断全仓；缺口由 `refs_digest` + 采样可信度自检在门内机判化解决）；② 清单改累积式（已否决：会让陈旧 id 滞留且掩盖漂移）；③ 把 `plan-models.json` 并入本守卫（另机制面，`ADR-plan-collaboration-hardening` D1 已有 live 判据）；④ 单次采样（已否决：半截目录）。

## 四、本批抓到的**真实上游漂移**（守卫价值的直接证据）

`opencode/flint-40b-free`（explore / librarian / title / context-builder 四条链的候选之一）：

| 时点 | 事实 |
|---|---|
| 2026-12-09 00:29 | **在** `opencode models` 目录里；实跑可跑（上一批探针记录：`.rddf/reviews/session-history-defects-fix-review.md:63`） |
| 2026-12-10 | **已下架** —— `opencode models` 无此条（独立证据 1）；实跑 `Model unavailable: opencode/flint-40b-free`（独立证据 2） |

⇒ 本批已从四条链移除该 id，并实测确认链上其余两个免费档候选仍可跑。
⇒ **含义**：上游免费档会**轮换**，「目录里有」不等于「现在能用」⇒ 免费档候选需**定期复测**（本批未接定时机制，已登记为残留）。

## 五、已登记残留（本批不做）

1. **免费档轮换的定期复测无执行者**：三层判据里，`--mode live` 能抓到「id 已不在目录」，但**抓不到**「id 还在目录却已不能用（404 / 不在套餐 / 额度耗尽）」⇒ 那部分仍靠 `scripts/probe-models.sh` 的人工实跑。本批**未把 `--mode live` 接进任何定时机制**（周期触发待定）。
2. **清单是「当前引用集」的派生副本**（`--refresh` **整份覆盖写** ⇒ 已不被引用的 id 会被清掉，**不会**单调膨胀）；
   真正无法自愈的是另一条：**上游下架后清单不会自己更新**（快照的本质）⇒ 需周期跑 `--mode live`。
   ⇒ 已由 critic SF1 补上**引用集摘要**（`refs_digest`）：引用集一变 ⇒ 清单失效 ⇒ 强制 refresh。
3. **`model-fallback` 机制的退役演练当前仍是 2 fail（既有缺口，非本批引入；本批已消除自己引入的第 3 条）**：
   - ① `tests/config-guards.test.ts` 判 `docs/SUBAGENT-ORCHESTRATION.md` 引用的 `docs/model-fallback-usage.md` 存在，而退役清单会删该文档 ⇒ 悬空引用（与 registry 已登记的 v2.96 / v2.98 同款残留）；
   - ② `tests/model-config-schema.test.ts` 硬读 `model-fallback.json`，而该测试不在退役删除清单里。
   - ⚠ **本批曾引入第 3 条（已修）**：守卫的 `refs_digest` 等价性断言在退役副本（可选面被删、引用集合法变小）下会与提交的快照摘要不等 ⇒ 判红 ⇒ **堵死该机制的退役演练**。首次 drill（HEAD `c879483`）实测 **3 fail**（含 `§3b … 清单带 refs_digest …`）⇒ 已改：可选面缺失时摘要等价性断言**不适用**（退役后守卫降级为「只守 agent 主模型面」，与 `.rddf/rollback/README.md` 的登记一致），改为断言「必需面仍被清单覆盖」。修复后 drill 只剩上面 2 条既有缺口。
   - ①② 修它需动**治理面**（`tests/config-guards.test.ts` / `docs/SUBAGENT-ORCHESTRATION.md` 都在 `governance-paths.json` 内）⇒ 归 `architect`，属另一件事。
4. **S3 / S6**（上一批登记的另两条）：`hasNonOptionTokenAfter` 与 `parseGitSubcommandIndex` 两份实现；模型表守卫只查第一张表 + 只查模型名 ⇒ 均**不在本批范围**。
