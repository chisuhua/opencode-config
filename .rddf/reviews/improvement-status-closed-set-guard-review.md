# 审稿记录：improvement 关闭判定 ↔ CLI 同源 + `状态:` 取值闭集（2026-12-05）

> 对象：`tests/config-guards.test.ts`（治理面，在 `.rddf/config/governance-paths.json` 清单内）、`docs/guard-authoring.md`、`.rddf/improvements/**`、`.rddf/rollback/role-class-write-set.json`（清单同步）。
> 目的：关闭 `.rddf/improvements/rddf-status-improvement-status-mismatch.md` §10 的残留 ① ②。
> 审稿链：**oracle（第 1 轮 BLOCK）→ 实施 → oracle 复审（不可用，降级自检）→ critic（第 1 轮）**。

## 一、oracle 第 1 轮（治理面）：BLOCK

判定读法：按「A + (b) 表解析 + Q4 的**终态域**反伪造」原样实施 ⇒ BLOCK；若改为「A + 词表常量在测试内 + **标记域**反伪造 + 解析 fail-loud」则可 PASS。

### 7 条必须（BLOCKER 级）与本批落地

| # | 必须项 | 落地 |
|---|---|---|
| 1 | 闭集守卫选 (a′)：词表常量放测试内 + 与 §9.2 **集合相等**断言 + **精确计数**（16/9/1）+ core anchors + 归一 golden cases；解析/计数 **fail-loud**（失败信息指名「§9.2 表解析失败」） | ✅ 常量在 `tests/config-guards.test.ts`；test「词表常量 ↔ §9.2 快照表」三组 `toEqual` + 计数 16/9/1 + anchors（terminal 8 / open 5 / partial 1）+ 9 例 golden cases；`parseSection92()` 行锚定位 + 解析失败 throw（外层包「§9.2 表解析失败」） |
| 2 | 选 A″ = 并集 + 归档指针分支**前置**（保机械核可达）+ 四条配套断言 | ✅ ① 归档指针（前置）→ ② frontmatter 终态 → ③ 散文兜底；配套：等价棘轮 / 反伪造 / stale 探测 / 6 支 fixture |
| 3 | 反伪造按**标记域**（`已完成并归档`/`已归档`），三条可核路径缺一即红 | ✅ 只对标记域 27 份核（同名归档目录 / 本仓可解析指针 / 首 16 行跨仓声明）+ `checked > 0` 防「无判别力」 |
| 4 | 签名改吃**全文**（frontmatter 块可超 15 行） | ✅ `isClosedImprovement(text)` 内部切 head；`improvementFrontmatter(text)` 从全文首个 `---` 块解析；3 个调用点全传全文。**解析器已模块级共用**：A6 的 `frontmatterKeys` 改为 `new Set(Object.keys(improvementFrontmatter(text)))`，不再两份 |
| 5 | 两条用例**改措辞不改判据** + fixture 逐支覆盖 | ✅ `:1958` → 「仍被实文件触发（防御性冗余）」+ 新增「frontmatter 是终态」的冗余登记断言，不再声称「不是死代码」；散文窗口判据保留、失败文案改写；6 支 fixture |
| 6 | 取值闭集必须**三分类**（partial 走子串）+ 显式接受「unknown ⇒ 本仓判红」的不对称 | ✅ `classifyImprovementStatus` 三分类；unknown 判红；§9.6 + 注释明文登记不对称；池内唯一越界值已修 |
| 7 | 修正计划书事实错误（不许写「`已立项` 是假陈述」；数字按实测） | ✅ 订正说明改为「原值 `待实施` 不在产品侧词表三张表内（实测落 unknown 兜底）」；数字按实测：17 条 `- [ ]` 全未勾 / 无 probe 文件 / e2e 日志 `not_run` / 无 change 目录 |

可选 8（等价棘轮）、9（stale 探测）已做；10（`已关闭` 死词）取「不删、注释登记」；11（`cross-repo-check.sh`）、12（前瞻覆盖损失）均已登记。

## 二、oracle 复审：**不可用，已降级**（不得当作「审查通过」）

- 症状：`subagent` 报 `Model unavailable: opencode/glm-5.3-flash`（`model-fallback.json` 的 `oracle` 链第 2 跳即该 id）。按 `prompts/build.md`「审查调用失败不重试」⇒ 不换模型重试，走降级。
- 降级动作：逐条过「治理面降级自检清单」6 问：

| # | 自检问题 | 结论 |
|---|---|---|
| 1 | 与 3 条不变式（团队自足 / 不伪造前置条件 / 不代 workflow 推阶段）冲突？ | 否。守卫不读产品仓（词表是快照常量）⇒ 不新增跨仓依赖；未调用任何 rdd-* skill / 未写 handoff / 未动 `iteration.json` |
| 2 | 与角色列表的**权限边界**矛盾？ | 否（有据）。本批落点在治理面清单内，`builder` 的 `edit` 覆盖（机器层 `allow: **`）；用户已明说「切 builder 推进残留 ①②」，且按流程走 **oracle → critic** 双审（oracle 不可用已降级、critic 照走）。⚠ 流程上治理面产出归 `architect` ⇒ 本次为**用户直令 builder + 落点唯一**，已在响应正文如实报告 |
| 3 | 引入**第二套判定标准**？ | 否。词表两份副本（§9.2 表 / 测试常量）由集合相等机判绑定（一份真源 + 一份投影）；关闭判定是**同一函数内**的三条并集，且等价棘轮消除分叉。⚠ 唯一「结果不同」是未知取值（CLI 兜底 / 本仓判红）⇒ **刻意 + 明文登记** |
| 4 | 触发条件**可客观判定**？ | 是。全部按路径 / 集合 / 计数 / 样本数 > 0；8 支变红演练均有可点数的注入点 |
| 5 | 有**不可用降级路径**且有**落盘载体**？ | 是。§9.2 解析失败 ⇒ fail-loud（红，无静默降级）；产品仓不在 ⇒ 测试无依赖；审查者不可用 ⇒ 本文件 + 响应正文 + commit message |
| 6 | 预算与既有上限冲突？ | 否。本 change critic 预算 2 轮，本批 1 轮；oracle 1 轮 + 复审 1 轮（失败） |

## 三、critic（第 1 轮，`review_profile: plan, build`）：**不可用，已降级**

- 症状（两次调用，原文）：oracle → `Model unavailable: opencode/glm-5.3-flash`；critic → `Model unavailable: opencode/minimax-m4`。
- 与环境的关系（实测，只读诊断）：`opencode models` 的 345 个 id 里**不存在** `model-fallback.json` 实际引用的这三条（共 **10 处**）——
  - `opencode/glm-5.3-flash`（`oracle` 链第 2 跳）
  - `opencode/deepseek-v4.1-flash`（`build`／`plan`／`front`／`oracle`／`metis`／`critic`，**6 处**）
  - `opencode/minimax-m3`（`build` 第 4 跳 + `general`／`plan-worker` 第 2 跳，**3 处**）

  `opencode` provider 现在只提供 `*-free` 系列 ⇒ 死 id 的 `Model unavailable` 发生在**模型解析阶段、早于 retry 钩子**（`docs/MULTI-AGENT-DESIGN.md` §5.4 已明文「死链不受降级保护」）⇒ **走到就整链中止**，不是「跳过继续」。
- **订正（2026-12-05，本文件先前写错的两处）**：① 报错文本里的 `opencode/minimax-m4` **不在** `model-fallback.json`（也不在该文件的 git 历史里）⇒ 它**不属于本批死 id 清单**；先前把「critic 链第 2 跳」记成它是错的（critic 链第 2 跳实为 `opencode/deepseek-v4.1-flash`）。② 死 id 的第三条是 `opencode/minimax-m3`，不是 `opencode/minimax-m4`。
- **同类另有 2 条（不在上面三条内）**：`commandcode/recursive/flint-v1.1:free` / `commandcode/reflection/beam-contributor:free` —— `opencode models` 实测不存在，分别出现在 `explore`／`librarian`／`title`／`context-builder` 的链里（各 2 处，共 **8 处**）⇒ 轻量链同样「走到就断」。登记不修（另批）。
- 降级动作：按 `prompts/build.md`「审查调用失败不重试」⇒ 不换模型重试；critic 侧的替代 = 已完成的**治理面降级自检 6 问**（见 §二）+ 本节登记。
- **结论：本批的架构/治理面审稿不成立为「已通过」** —— oracle 复审与 critic 均未产出判定行。⇒ 待模型链修复后，本批应按「只验上轮 BLOCKER 闭合 + 本轮 diff」补一次 critic（计入本 change 的 2 轮预算的**第 1 轮**：环境失败不消耗轮次）。
- ⚠ 该缺陷是**跨 agent 的基础设施问题**（任何需要 oracle/critic/metis 的治理面改动都会同时受阻），已作为**更高优先级 finding** 报给用户，未在本批擅自改 `model-fallback.json`（模型链属机制面，改动需自身审查，且本会话审查链当前不可用）。

## 四、变红演练（`docs/guard-authoring.md` §3.1：每支「注入 ⇒ 必须红 ⇒ 失败信息指向预期断言 ⇒ 还原 ⇒ 必须绿」）

| 支 | 注入 | 期望红在哪 | 结果 |
|---|---|---|---|
| D1 | `docs/guard-authoring.md` §9.2 terminal 行删 `已拒绝` | 集合相等（「terminal 词表 ↔ §9.2 快照表不一致」） | ✅ |
| D2 | `### 9.2 词表` → `### 九点二 词表` | fail-loud（「§9.2 表解析失败」） | ✅ |
| D3 | §9.2 与测试常量**同时**删 `已拒绝` | 精确计数（「terminal 词条数变了」） | ✅ |
| D4 | partial 判定 `includes` → `startsWith` | golden case（「的分类与产品侧不一致」） | ✅ |
| D5 | `model-fallback-runtime-e2e` 的 `状态:` 改回 `待实施` | 取值闭集（「取值不在 §9.2 词表内」） | ✅ |
| D6 | `critic-contract-reeval-trigger` 头部散文写「已完成」（frontmatter 仍 `未立项`） | 等价棘轮（「关闭判定与 frontmatter 终态不等价」） | ✅ |
| D7 | `role-matrix-allow-deny-guard-design` 的 `状态:` 改成 `已归档（2026-12-05）`（无指针/无跨仓） | 反伪造（「声称归档却无可核路径」） | ✅ |
| D8 | `canonical-root-normalization`（有同名归档目录）改成 `未立项` | stale 探测（「先归档、后忘改状态」） | ✅ |

还原后全绿（`bun test tests/config-guards.test.ts` 163 pass / 0 fail）。

## 五、实测数字（2026-12-05，42 份 improvement）

| 指标 | 改前 | 改后 |
|---|---|---|
| 守卫判「已关闭」 | 11 | **34** |
| CLI 判 terminal | 34 | 34 |
| 单向分歧（CLI 终态 / 守卫未关闭） | **23** | **0** |
| 等价棘轮反例 | — | 0 |
| 取值闭集外（unknown） | 1（`待实施`） | **0** |
| 标记域样本 / 不可核 | 27 / 0 | 27 / 0 |
| stale 探测命中 | 0 | 0 |

## 六、验证命令与结果

```
bun test tests/config-guards.test.ts        → 163 pass / 0 fail
bun test tests/rollback-manifests.test.ts   → 48 pass / 0 fail
bun test tests/                             → 1504 pass / 1 skip / 0 fail
bash scripts/check-upstream-anchors.sh      → 31/31
bash tests/verify_record_discipline.sh      → OK（7/7）
```

## 七、已知面（有意登记、不闭合）

1. `已实施` / `已落地` 等**不声称归档**的终态词仍是**语义式关闭**（无机械核）。
2. 反伪造只覆盖**标记域**；且指针只验「可解析」、跨仓声明是首 16 行 token 匹配 ⇒ 挡「零成本伪造」，不挡「精心伪造」。
3. 产品侧改词表 ⇒ 本仓不会自动跟随（跨仓不可机械核）；兜底 = §9.2 的 `rddf migrate-improvement-status`。
4. **34 份终态件不再被 AC14/AC20 扫** ⇒ 残留必须外化到独立 open improvement。
5. 未知取值在本仓判红、在 CLI 只是兜底（刻意不对称）。
