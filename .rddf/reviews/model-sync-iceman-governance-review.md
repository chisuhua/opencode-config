# 治理面审稿记录：iceman 模型行同步（explore / librarian / context-builder）

> 对象：配置真源 `opencode.jsonc.opencode-go` 工作区改动（explore / librarian / context-builder → `opencode-go/iceman-contributor-free`）的两份治理面文档投影同步
> 治理面文件：`docs/MULTI-AGENT-DESIGN.md`（§2.1 模型表 3 行 Model + explore Context `1,048,576†`；`:231` context-builder 卡片模型行）、`docs/SUBAGENT-ORCHESTRATION.md`（agent 表 3 行 Model；`:30` 模型选型原则）
> 日期：2026-12-24｜审查者：oracle（治理面，2 轮：BLOCK → 复审 PASS）→ critic（arch+build，APPROVE_WITH_CONDITIONS）
> ⚠ **提交状态**：与配置真源 / `model-fallback.json` / `tests/fixtures/model-catalog.verified.json` / 前批 metis 行**同留 unstaged dirty**（提交原子性：不单独提交文档投影，随用户配置批一并落地）。
> ✅ **2026-12-24 落地**：本批已随用户配置批**原子提交**（配置真源 + 两份文档投影 + 降级链 + 已核验清单 + CHANGELOG v2.122）；critic SHOULD_FIX 要求的「CHANGELOG 条目覆盖配置侧三项 hunk」见 `docs/CHANGELOG.md` v2.122；critic NIT（metis `1,000,000†` 目录值来源、`k3.2-flash` 前向声明的用途）同条已注。

## 1. oracle 第 1 轮：`治理面判定: BLOCK`
两处守卫盲区的当前态散文投影未同步：
- `docs/MULTI-AGENT-DESIGN.md:231` context-builder 卡片仍写 `opencode/hy4-flash-free`；
- `docs/SUBAGENT-ORCHESTRATION.md:30` 仍写 explore 用 `commandcode`、librarian/context-builder 用 `opencode` 免费档（并保留无新证据的「滚动额度窗」概括）。
另确认：表格同步方向正确、无其它漏改同形表、Context `1,048,576†` 有依据、提交原子性处理正确。

## 2. oracle 第 2 轮（窄复审，只验两处闭合）：`治理面判定: PASS`
两处均已补齐（卡片 → `opencode-go/iceman-contributor-free`；选型原则 → explore/librarian/context-builder 用 `opencode-go` 免费档、title 用 `opencode` 免费档，删除「滚动额度窗」概括）。仅覆盖闭合，不扩面。

## 3. critic（arch+build）：**APPROVE_WITH_CONDITIONS** / `mergeable: yes` / `scope_exceeded: true`
- 0 BLOCKER；表格/卡片/选型原则与配置真源逐行一致；无残留当前态旧 id（其余命中在 CHANGELOG/归档/审稿记录，按惯例不回溯）；`model-fallback.json` 删死候选后 free 段结构不变量成立。
- SHOULD_FIX（落地动作约束，不要求本批返工）：dirty 批还搭载配置侧在途 hunk（`model-fallback.json` critic 段候选改 `opencode-go/glm-5.3-flash`；`opencode.jsonc.opencode-go` 新增 `kimi-code.models.k3.2-flash` 定义；fixture 随之移除 `commandcode/minimax/minimax-m3.1-flash`）⇒ 落地时的 CHANGELOG 条目须覆盖这三项。
- NITS：metis 行 `1,000,000†` 缺推导注（`:67` 通用口径已覆盖）；iceman 为 "free for a limited time" 未在选型原则提示（靠降级链兜底）。
- `scope_exceeded: true`：本批含用户配置在途改动，非单一 change。

## 4. 验证（执行方实测）
- `bun test tests/config-guards.test.ts tests/model-catalog.test.ts` → 235 pass / 0 fail
- `bun scripts/model-catalog-check.ts --mode verified` → PASS（14 条引用，captured_at 2026-12-24）
- 非治理面操作（用户授权）：`model-fallback.json` free 段删除死候选 `opencode-go/subq-savant-1.4-free`（上游下架，付费同族 1.4/1.5 不属 free 段）；`model-catalog-check --refresh` 重生成 verified 清单。
