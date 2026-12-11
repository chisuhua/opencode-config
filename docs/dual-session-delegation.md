# 双 session 工程架构 — 用法说明

> 实现形态（2026-11-06 起）：`front` 通过 **opencode 插件工具 `delegate`** 委托工程 session。
> 旧的 `scripts/delegate.sh` + `scripts/captoken.sh`（外部脚本 + 自研 HTTP + capability token）**已退役**。

## 1. 架构概览

```
┌─────────────────────────────┐        ┌──────────────────────────────┐
│ front session（primary）     │        │ 工程 session（agent=build）    │
│  · 与用户对话                │ 委托   │  · 在目标工程目录里干活        │
│  · 理解性问题自己答          │───────▶│  · 走 build 角色矩阵          │
│  · 实施性 → delegate 工具    │        │  · 权限在建立时已定型          │
│  · 流程性问题读状态出摘要     │◀───────│  · 结果结构化回传              │
└─────────────────────────────┘        └──────────────────────────────┘
```

- **唯一工程通道**：`delegate` 工具（`~/.config/opencode/plugins/delegate.ts`）。
- **门控**：每个工具各声明独立 `options.permission`（`delegate` / `delegate_dispatch` / `delegate_sessions` /
  `delegate_suspend` / `delegate_cancel`）→ 顶层五项全 `permission.* = "deny"` +
  `agent.front` / `agent.plan` 各 `"allow"` 五项 ⇒ **只有 `front` 与 `plan` 能拿到这些工具**，
  其余 agent（build / 各 subagent）调用时答 `NO_TOOL`。
- **front 不持任何凭证、不发任何 HTTP**：委托在插件进程内完成（`ctx.session.create/prompt/wait/get/context`）。

## 2. 角色边界速查

| 能力 | front | 工程 session |
|---|---|---|
| 与用户对话、给选项 | ✅ | — |
| 读工程代码（`read`/`grep`/`glob`） | ✅（受 `external_directory` 约束） | ✅ |
| 只读 shell（`ls`/`rg`/`git log`…） | ✅（仅 cwd 相对路径） | ✅（build 自身规则） |
| 改工程文件 | ❌（`edit: deny`） | ✅（scope 内） |
| 提交 / 推送 | ❌ | 提交：`git commit` 由工具层验证门决定（验证绿即可提交）；推送：`git push` 等用户确认后另行发起 |
| 调 subagent / skill | ❌ | ✅ |
| 发起工程任务 | 经 `delegate` | — |

## 3. 启动方式

### 方法 A：TUI（推荐）

```bash
# 终端 A —— front session（与用户对话）
opencode /path/to/工程根
#   在 TUI 里：/agent front
#   然后直接和 front 对话

# 终端 B —— 工程 session（可选，通常不需要手工开）
opencode /path/to/工程根
#   在 TUI 里：/agent build
```

> front 会在委托时**自动**建立/续接工程 session；手工开终端 B 只在需要旁观时才有必要。

### 方法 B：CLI 单次运行

```bash
opencode run --agent front "帮我看看 X 模块是怎么设计的"
```

## 4. 委托流程

### 步骤 1：front 判类（四分类）

| 类别 | 产物 | 出口 |
|---|---|---|
| 理解性 | 回答 | front 自己 `read`/`grep`/`glob`，**不建工程 session** |
| 实施性 | 文件变更 | `delegate` |
| 流程性 | 状态摘要 | front 读 `.rddf/state/` 等出摘要（带新鲜度标注） |
| 需裁决 | 决策输入 | `question` 问用户 |

### 步骤 2：front 组 brief（必填 5 个 + 选填）

```jsonc
{
  "project_dir": "/abs/path/to/project",   // ✅ 必填：工程根绝对路径
  "task":      "用户原话或等价转述",        // ✅ 必填
  "goal":      "一句话目标（产物是什么）",   // ✅ 必填
  "scope":     ["src/", "tests/"],          // ✅ 必填：允许变更的路径前缀
  "acceptance":"pytest tests/unit -q 通过", // ✅ 必填：可判定的完成判据

  "role_class": "builder",                  // 选填（缺省 builder）：builder / architect / verifier
  "agent":      "build",                    // 选填：build（工程）或只读 agent（知识）
  "base":       "<sha>",                    // role_class=verifier 时必填（取证基线）
  "plan_ref":   ".rddf/plans/x.md",         // plan 派可写实施时必填
  "constraints": "不要 commit",             // 选填
  "grants": [                               // 选填：用户预批的操作
    { "action": "shell", "resource": "git push *" }
  ]
}
```

- **`dispatch` 另多一个必填 `goal_key`**（幂等键：同 key 复用同一后端）。
- 插件只校验**存在性/类型/结构**；语义质量是 front 的责任。
- `grants` 只能给 `shell`（具体单条）/`read`（不含 `.env`）/`grep`/`glob`/`list`/`external_directory`（具体路径）/`webfetch`/`websearch`/`lsp`；
  **`question`/`form`/`edit`/`write` 永不可 grant**（会破坏工程 session 的安全边界）。

### 步骤 3：工程 session 干活

`delegate` 建 session 时把权限**定型**为：

```
[常量 deny(build 的 ask 类目 + question + form + MCP 写), scope 的 edit 规则, 用户 grants]
```

- 工程 session **没有 UI**：任何 `ask` 会永久挂死 → ask 类目一律落成 `deny`（快速失败）。
- `scope` → `edit` 规则：scope 内 allow、其余 `edit` deny（**scope 的强制点**）。
- 登记：建立后立刻写 `<stateRoot>/.rddf/state/pair.json`（pair-v2）与 `role.json` 的 `sessions` 分区
  ⇒ 工程 session 开局就拿到自己的角色（`builder`），不会退化成 `general`。
  - **`stateRoot` 与 `workRoot` 是两个根**：`stateRoot` 是状态文件落点（worktree 下归一到主仓，
    否则主仓读不到、resume 查无此条）；`workRoot` 是 `git status` 差集与 scope 相对解析的基准
    （在主仓跑数不到 worktree 的变更）。非 worktree 场景两者恒等。

### 步骤 4：结果解读

工具返回 JSON，重点字段：

| 字段 | 含义 |
|---|---|
| `event` | **独立字段（不塞进 `outcome`）**：`dispatched`（异步派发已投递）/ `dispatch_failed`（投递失败或结果未知）/ `cancelled`（被终止）/ `taken_over`（回收他 front 遗留的槽位）。⚠️ 这些行**没有** `outcome` 语义（`outcome` 恒为 `null`），消费者按「**有 `event` ⇒ 动作行；无 `event` ⇒ 终态行**」分派 |
| `outcome` | `succeeded` / **`unverified`（宿主报成功但无交付证据，不得当完成）** / `failed` / `interrupted` / `unknown`（没有新活动，结论不可信）/ `busy`（上次运行仍在进行，别排队）/ **`vanished`（后端被外部删除；与「从未派发」的区分点是该后端曾有 `event:"dispatched"` 行）** |
| `state` | 槽位登记态（仅异步派发面）：`dispatching` / `active` / `idle` / `suspended` / `tombstone` |
| `goal_key` / `work_root` | 目标判等键（`{repo, intent}`）与工作树根（**槽位键**）。⚠️ `work_root` 缺失 ⇒ 该条目**不参与**槽位判定（存量条目由 `backfillPairEntry` 回填后才进入槽位表） |
| `blocked_reason` | 被权限拦住了 —— **不要换写法绕过**，把被拒操作报给用户，问是否追加 grant |
| `out_of_scope_files` | 本次改了 scope 外的文件 —— 必须点名告知用户 |
| `changed_files` | 本次委托期间**可归因**的变更文件（工作树差集 ∪ **本后端 session 观测到的提交**；委托前就脏的路径不回流） |
| `changed_files_unattributed` | 窗口内另有**不可归因**的路径（他人提交 / 切到既有分支 / rebase 带入）⇒ **只报告**：不归责后端、不据此判越界、不据此回滚 |
| `evidence_base` / `evidence_head` | 委托窗口两端的 `HEAD`（**复核用的唯一基线** ⇒ 派发方不要自己猜基线）。⚠ **越界结论只认 `out_of_scope_files`**；raw `git status` / `git diff <base>..<head>` **仅供人工了解窗口**（含 U，以及**委托前就脏、窗口内被一并提交**的路径 —— 后者被 `before` 过滤同时排除在 A 与 U 之外，**只出现在 raw diff 里**）⇒ **不得**据此判越界 / 归责后端 / 回滚。 |
| `last_assistant_text` | 工程 session 的最终说明，原样转述 |
| `resumed_by_other_front` | 续接的 session 属于另一个 front 会话（正常：隔天回来继续） |

### 步骤 5：被拒后的救援

`blocked_reason` 非空 → 用户同意追加权限 → **新建 session 重派**（brief 带新 `grants`、**不带** `resume_session`）。

⚠ **不能原地补 grant 续接**：`ctx.session.update({permissions})` 在上游 API 层可用，但 `delegate` 插件没调用它
（`permissions` 只在 `session.create` 提交；resume 分支重算了却不提交）⇒ 带 `resume_session` 重派**不会**让新 `grants` 生效。
代价：新建 session 丢掉旧会话上下文（`plan_ref` / `task` 需重述）。

## 5. front 的工具边界（权限层强制，非 prompt 承诺）

| 工具 | front | 说明 |
|---|---|---|
| `read` / `grep` / `glob` / `list` | allow | 跨目录受 `external_directory` 约束（只放行 `/workspace/**` 与治理面目录） |
| `shell` | **白名单** | `*: deny` 打头 + 48 条只读 allow + 尾部守卫 deny；**禁止绝对路径**（`"* /*": deny`） |
| `webfetch` / `websearch` / `lsp` | allow | 只读性质 |
| `question` | allow | 向用户提问 |
| `delegate` | allow | 唯一工程通道 |
| `edit` / `write` | deny | front 不能改工程文件 |
| `skill` | deny | front 不能调技能 |
| `subagent` | allow（5 个只读） | 仅 `explore` / `librarian` / `oracle` / `metis` / `critic`；`"*": deny` 必须是第一条（顺序错会把整个工具隐藏） |

> **已知边界**：shell 权限是"命令节点文本做 glob 匹配"，上游存在绕过族（重定向、`--opt=value` 截断、零节点跳过）。
> 守卫已覆盖当前版本实测的 5 个用例（拦截率 100%），但**不是完备边界**——详见 ADR D4。

## 6. 排障

> ⚠ **重启建议的版本口径**：本机自 2026-11-11 起为**源码构建版** —— 插件 / `lib/` 改动在**下一次工具调用**即生效，配置由 `ConfigWatch` 热加载（新会话可见）⇒ 下表的「重启」不再是**必需**步骤，但仍是最稳的**兜底**（重复重启无副作用）。发布版 v2.2.5 才必须重启。详见 `docs/model-fallback-usage.md`。

| 现象 | 原因 | 处理 |
|---|---|---|
| front 工具列表里没有 `delegate` / `dispatch` / `sessions` / `suspend` / `cancel` | 门控异常 | 明确报错，**不要**用 shell 脚本绕过 |
| `dispatch` 返回 `state:"dispatching"` | 简报已入队但**未被确认消费** | 该后端暂**不可** `suspend`（旧简报会抢先跑）；稍后 `sessions` 复查，或 `cancel` 后重派 |
| 派发被拒且错误里有后端 id | 同一工作树已有活跃后端（单槽） | 先 `suspend` 那个后端再派；**不要**换个写法硬闯 |
| `Permission denied: external_directory` | 目标路径不在允许目录 | 问用户是否放开该路径 |
| `outcome: busy` | 目标 session 还在跑 | 等待，不要新建顶替 |
| `outcome: unknown` | 没有新活动 | 明确说"未拿到可信结果"，可重试一次 |
| `outcome: unverified` | 宿主报成功但没有可验证的交付证据 | 转述证据字段，问用户重试还是换做法；不得说完成 |
| `outcome: vanished` | 后端被**外部删除** | 该后端已不可续接；重新派发会按同一 `goal_key` **新建**后端（旧条目已墓碑）。⚠️ 名册里看不到它 ≠ 从未派发（看 `event:"dispatched"` 行） |
| `suspend`/`cancel` 报「无法定位该后端所属的工程仓」 | 该后端已被外部删除，**且**调用方未提供 `project_dir` ⇒ 定位不到它属于哪个仓 | 补 `project_dir`（该后端所在工程仓绝对路径）后重试；否则**无法**做台账标记 |
| 改了 `opencode.jsonc` 但不生效 | 后台 service 缓存了配置 | `opencode service restart` |
| 新增/修改插件后不生效 | 同上（插件在 location 激活时加载） | `opencode service restart` |
| `ServiceUnavailableError: Location plugins did not finish activating` | ① 插件构建失败 ② MCP 启动阻塞 ③ 插件 setup 迟迟不 settle | 先看 `--print-logs` 的 `failed to load plugin`；再查 MCP；最后怀疑插件 API |

## 7. 代码布局与测试

```
plugins/delegate.ts      插件入口（只负责把工具注册进 opencode 的工具表，11 行）
lib/delegate-core.ts     工具的纯逻辑内核 + 工具定义工厂（无宿主依赖，可独立单测）
tests/delegate-core.test.ts   纯逻辑单元测试
tests/delegate-tool.test.ts   假 ctx 端到端单元测试
```

```bash
cd ~/.config/opencode && bun test tests/     # 单元测试（用例数以本次输出为准），不依赖 opencode 运行时
```

被委托的**示例工程 = `rdd-workflow-e2e`**：单元测试复制其工作树到临时目录作 fixture
（只复制工作树、不复制 `.git`），不污染该仓库。

## 8. 相关文档

- **开发者架构文档**：[front-delegate-architecture.md](./front-delegate-architecture.md)（全图 / 机制根因 / 开放指南 / 陷阱手册）
- **使用手册**：[front-delegate-usage.md](./front-delegate-usage.md)（面向使用者：怎么用、结果怎么读、排障）
- **测试文档**：[front-delegate-testing.md](./front-delegate-testing.md)（面向改代码的人：怎么跑、覆盖矩阵、新增测试的写法）
- 架构决策：`.rddf/state/adr-front-agent-redesign.md`
- 实施路径与验收：`.rddf/improvements/front-agent-redesign.md`
- 探针报告：`.rddf/reviews/front-agent-redesign-p0-probes.md`
- 审稿记录：`.rddf/reviews/adr-front-agent-redesign-review.md`
- 角色与权限总表：`docs/MULTI-AGENT-DESIGN.md`
