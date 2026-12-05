# 审稿记录：`MULTI-AGENT-DESIGN.md` 去实施化

- **性质**：治理面改动（`docs/MULTI-AGENT-DESIGN.md` 在 `.rddf/config/governance-paths.json` 清单内；`tests/config-guards.test.ts` 同）⇒ 按 `prompts/build.md` §审查配对 走 **oracle → critic**。
- **主体提交**：`7914084`（去实施化删节）+ `994ea79`/`dd23186`（回滚清单同步）。
- **增量修正**：本记录对应的 working-tree diff（oracle 一审 finding 落实 + critic 二审 SHOULD_FIX/NIT）。
- **审查者可用性**：oracle/critic 一度因降级链持有旧链（含已不存在的 `opencode/minimax-m4`）不可用；未重启常驻服务（重启会杀当前会话），改用 `opencode run --standalone --agent <oracle|critic>`（读当前配置、不连常驻服务）实跑。

## oracle（治理面一审）判定：`BLOCK`

| # | 级别 | finding | 处置 |
|---|---|---|---|
| 1 | BLOCKER | `docs/adr/ADR-role-aware-permissions.md:80` 的「§5.4『生效时机』行」订正声明悬空（§5.4 已删） | 追加「2026-12-05 注」：§5.4 已删，存活载体 = `docs/model-fallback-usage.md` 同名段 + `.rddf/reviews/build-model-route-switch-ab.md` §7.2；并在修订行追加 2026-12-05 条目。**已修** |
| 2 | BLOCKER | `docs/SUBAGENT-ORCHESTRATION.md:30` 我替换指针后「轻量链路用 `opencode-go` 档（v2.98 换通道）」与生效配置 / MAD §2.1 表直接冲突（实为 `commandcode/*:free`） | 改为「用 `commandcode` 免费档（explore/librarian/context-builder/title）」；头部新鲜度日期同步 2026-12-05。**已修** |
| 3 | SHOULD_FIX | `MAD:65` oracle（k3-256k）与 :54 表行 kimi-code 冲突，消歧句随 §5.1 删 | 删旧模型括注（并见下方 critic 指出的回归）。**已修** |
| 4 | SHOULD_FIX | `MAD:231`/`:254` v2.99 迁移括注与 `:8` 自述冲突 | 删迁移括注，保留「降级链兜底」操作事实。**已修** |
| 5 | SHOULD_FIX | `MAD:27`「5 provider 13 model」不可核对 | 改为「具体数量见配置 `providers` 段，不在本文镜像」。**已修** |
| 6 | SHOULD_FIX | `MAD:6` 自述「不绑定实现」vs 守卫③要求卡片含输出契约（须裁决） | **选「收窄自述」而非「放宽守卫③」**：`:6` 改「不绑定实现细节 + §2.1 表 / §2.2 accepted-roots 块是配置投影」。守卫③ 保留（配置↔文档唯一机械对照面）。**已修** |
| NIT | — | `config-guards:1805`「文件树不再是真源」措辞失准 | 改「文件树历来是投影，现连投影面也不存在」。**已修** |
| NIT | — | `MAD:924`「9 个 prompt」/`:926` 不存在的 `backup/` | 改「各 agent 的 prompt」/删 backup 行。**已修** |
| NIT | — | commit message「全部回归 CHANGELOG」易被读成本批搬运 | 本记录澄清：内容在 CHANGELOG 既有条目，本批未新增。 |

## critic（治理面二审）判定：`APPROVE_WITH_CONDITIONS` / mergeable: yes / scope_exceeded: false

**2 条 oracle BLOCKER 确认闭合**（critic 逐条核对载体可达、选型与配置一致）。SHOULD_FIX / NIT 处置：

| # | 级别 | finding | 处置 |
|---|---|---|---|
| 1 | SHOULD_FIX | `MAD:6`/`:8` 自述「不在此维护」清单仍与保留物（§4.2 权限字段 / §4.4.5 schema 坑 / accepted-roots 块）冲突 | `:6` 改「权限模型（含 host schema 的权限约束）」保留、清单只列「provider 路由细节/文件树/模型迁移与版本增量/运维命令」；`:8`「版本增量」→「版本变更日志」。**已修** |
| 2 | SHOULD_FIX | `MAD:63` 称「守卫会红」高估覆盖（守卫只校验 Model 列）；`:65`「oracle 因 capabilities.temperature=false」与生效配置矛盾（`kimi-code/kimi-for-coding` 的 `capabilities.temperature=true`）—— **我把「（k3-256k）」删掉造成的回归** | `:63` 限定「Model 列…Temperature/Context 两列无守卫，须人工同步」；`:65` 改「oracle/plan/title 均为配置主动不设」。**已修**（核实：oracle 模型 cap=true，旧句的理由错挂当前模型） |
| NIT | — | ADR:80 指针沿用旧节名「改完必须重启」，实际标题为「改完要不要重启：按版本区分」 | 两处段名订正为实际标题。**已修** |
| NIT | — | ADR:15 修订行未追加 2026-12-05 | 已追加。**已修** |
| NIT | — | `SUBAGENT-ORCHESTRATION.md:1` 新鲜度日期停 2026-11-23 | 改 2026-12-05。**已修** |
| NIT | — | `MAD:8` 与正文 v1.x/v2.x 溯源标签张力 | 随 SHOULD_FIX #1 一并收口，不单独处理 |

## 验证（working tree）

- `bun test tests/`：1505 pass / 1 skip / 0 fail（48 files）
- `tests/verify_record_discipline.sh`：OK（7 条判据）
- `scripts/check-upstream-anchors.sh`：31/31
- 活文档残留 `§5.4` / `k3-256k` / `v2.99` / `opencode-go\` 档`：零命中
- 回滚清单落到本批改动文件的 edit（commit-gate #14/#15/#30–40、delegate-* #18/#19/#63、plan-* / role-class）：find 与本次改动行不重叠，`tests/rollback-manifests.test.ts` 全绿

## 遗留（明确不做）

- `docs/adr/**` 与 `docs/**` 之间的「MAD 节号引用有效性」目前无守卫（本次两处悬空均属此类）—— 根治须另立 improvement，超出本 patch「不新建机制」范围。oracle 亦记为根因，登记为后续。
- 曾被 critic 提及但属**既有陈旧**且不在本批范围：`MAD` 正文各处 v1.x/v2.x 溯源标签（用户要求去实施化时未要求清历史标签；`⭐v1.3 新增` 类为设计沿革标记，保留）。
