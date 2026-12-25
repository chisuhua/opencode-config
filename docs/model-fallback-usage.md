# model-fallback 使用手册

> 面向**使用者**（不是实现者）。降级链的唯一真源 = `~/.config/opencode/model-fallback.json`（`chains` 数组顺序即尝试顺序）；设计取舍的沿革见 [CHANGELOG](./CHANGELOG.md)；验收证据见 [model-fallback-verify.md](../.rddf/reviews/model-fallback-verify.md)。

## 1. 这套东西是什么

OpenCode v2.2.5 **没有**原生的"模型链"配置：`agent.model` 是单值，schema 里没有 `fallback` 字段。所以降级是一个本地插件实现的：

```
build agent ──请求模型 X──▶ X 挂了（401 / 403 / 5xx / 429 …）
                                    │
                                    ▼
              plugins/model-fallback.ts 挂在 session.retry 钩子上
                                    │
                     判定「原地重试 / 换下一个模型 / 放弃」
                                    │
                                    ▼
              session.switchModel(下一个) ──▶ 请求继续，任务不中断
```

| 性质 | 含义 |
|---|---|
| **只降级"模型/服务不可用"** | 内容策略拒绝、上下文超长、参数错误一律**不换模型** —— 换弱模型重试这些既无意义又有风险 |
| **链头 = 你正在用的模型** | 失败时正在用的那个模型就是链首；配置文件里写的是它后面的后备候选 |
| **两段链：free 段 + 付费段** | 有效链 = `[当前模型] + free 段（免费档） + 付费段（chains）`。**硬不可用**（额度耗尽 / 401·403·404 / model-not-found）⇒ **先落 free 段**；**瞬时错误与普通限流** ⇒ **跳过** free 段（原地退避后落付费段） |
| **全局 free 队列轮转** | `free` 是所有 agent 共享的**全局唯一队列**（头部最先尝试）。某个 free 模型**硬不可用** ⇒ 移到队尾（下一个成为头部）；队列顺序持久化到 `~/.local/share/opencode/model-fallback-free-queue.json`，跨会话 / server 重启共享。**429 限流与 5xx 瞬时错误不调整队列** |
| **不是静默的** | 切换会触发 TUI 模型指示器变化，并落一行日志（日志行带 `[free]` / `[paid]` 标出落点段） |
| **链耗尽就停** | 所有候选都不可用时直接报错给用户，不无限循环 |

> ⚠ **free 段不判定「是不是真的免费」** —— 仓内没有价格元数据，**「免费」是你在配置里声明的**（把候选放进 `free` 段即表示「它属于免费档」）。
> ⚠ **去重以付费段归属优先**：同一模型同时出现在 `free` 与 `chains` ⇒ **`free` 段的副本被丢弃** ⇒ 若你把免费模型留在 `chains` 里，`free` 段会**被吃空** ⇒ 配了但没反应（且单测仍全绿）。**迁移时必须把免费模型从 `chains` 移除。**

## 2. 快速上手

### 默认模型（链头）改哪

在 `opencode.jsonc` 里改对应 agent 的 `model`：

```jsonc
{
  "agent": {
    "build": { "model": "minimax-cn/MiniMax-M3.1-Flash" }   // ← build 的默认模型 = 降级链的链头（v2.97 起）
  }
}
```

（示例是当前配置的实际值；你自己的链头以 `opencode debug agents` 里 build 的 model 为准。）

### 后备模型（候选）改哪

在 `~/.config/opencode/model-fallback.json` 里改 `chains`：

```json
{
  "chains": {
    "build": [
      { "providerID": "opencode", "id": "deepseek-v4.1-flash" },
      { "providerID": "minimax-cn",  "id": "MiniMax-M3.1-Flash" },
      { "providerID": "kimi-code",    "id": "kimi-for-coding" },
      { "providerID": "opencode", "id": "minimax-m3" }
    ]
  },
  "free": [
    { "providerID": "opencode", "id": "deepseek-v4.1-flash-free" },
    { "providerID": "opencode", "id": "mimo-v2.6-flash-free" }
  ]
}
```

顺序即优先级，**从链首往后**逐个试。上例里 build 的链是（**示例值**；你当前的实际链以 `model-fallback.json` 为准）：

```
minimax-cn/MiniMax-M3.1-Flash（链头 = build 的默认模型）
  → opencode/deepseek-v4.1-flash-free   ← free 段（免费档；硬不可用时**先落这里**）
  → opencode/mimo-v2.6-flash-free       ← free 段
  → opencode/deepseek-v4.1-flash
  → minimax-cn/MiniMax-M3.1-Flash
  → kimi-code/kimi-for-coding
  → opencode/minimax-m3
```

—— 链头是**自动补在第一位的**，候选里重复写了它也不会出现两次。`providerID` / `id` 就是模型 id 本身（用 `opencode models` 查全量），不是配置里的 `providers` 段写法。

> ⚠ **`free` 段与 `chains` 的去重方向 = 付费段归属优先** ⇒ **同一个模型不能两处都写**（`free` 段的副本会被丢弃 ⇒ `free` 段被吃空 ⇒ **配了但没反应**，且单测仍全绿）。
> ⚠ **免费档候选仍要实测可用**（免费档被上游下架的频率高于付费档；`opencode models` 在清单里 ≠ 还能跑 ⇒ 用 `scripts/probe-models.sh` 探）。

> ⚠ **候选必须是「实跑可用」的模型，不能只看 `opencode models` 的清单**（2026-12-03 现场教训）：
> ① `opencode models` 列的是 **catalog**，不含「本账号能不能用」——`opencode-go` 的 `deepseek-v4.1-flash-free` /
>    `big-pickle` / `flint-40b-free` 在清单里，但本账号返回 **400「不在 OpenCode Go 套餐」**；
>    `opencode-go/qwen3.8-flash` / `gemini-4-argon` 等返回 **404**；`commandcode/deepseek/*` 返回 **429 额度耗尽**。
>    ⚠ **时效（2026-12-10 实测）**：上面这三个 `opencode-go/*-free` id **也已从 catalog 下架**
>    ⇒ 这段是**当时的历史记录**，**不是当前可用的候选清单** ⇒ 现在的候选一律以
>    `opencode models` 的**实时输出**为准（`scripts/model-catalog-check.ts --mode live` 会查它）。
> ② **死链不受降级保护**：模型 ID 不存在时报 `Model unavailable`，发生在**模型解析阶段、早于 retry 钩子**
>    ⇒ 插件**接不到** ⇒ 直接硬失败（实测让 4 个 agent 整体哑火）⇒ 死链比没有链更糟。
> ③ 逐个实跑确认后再写进链 —— **用 `scripts/probe-models.sh`**（本仓自带的实跑探针，2026-12-04 起）：
>    `scripts/probe-models.sh`                    # 探当前配置的候选清单
>    `scripts/probe-models.sh <provider/model> …` # 探指定模型
>    ⚠ **探针必须是多轮工具形态**（脚本默认强制一次 `glob`）：单轮「`Reply with exactly: OK`」**测不出**
>    「第 2 轮才撞额度」的形态 —— 实测 `alibaba-token-plan-cn/qwen3.8-flash` 单轮通过、工具回传后第 2 轮即
>    `provider.quota/429 Allocated quota exceeded` ⇒ 只看单轮会把「半可用」判成「可用」。
>    （`--simple` 是单轮退化形态，**只用于**「这个模型能不能起对话」这种最浅的问题。）

#### 改链 / 换模型后必跑：catalog 存活检查

> ①（catalog 有）与 ③（实跑可用）是**两件事**：① 只需 0.5s、零额度；③ 要真跑、耗额度。
> ⇒ **每次改链 / 换 agent 主模型后，先跑 ①**（秒级、零额度），再跑 ③。
> ⚠ **只有 `--refresh` 能让提交门转绿**（它写回「已核验清单」）；`--mode live` 只查、**不写**。

```bash
bun scripts/model-catalog-check.ts --refresh   # 查 live catalog ⇒ 写回「已核验清单」（有死 id ⇒ 退 1 且不写）
bun scripts/model-catalog-check.ts --mode live # 只查 live catalog（周期体检用）
```

- **死 id 判据**：链候选 / agent 主模型 / 内置默认链里的每个 `provider/id` 都得在 provider 目录里。
  不在 ⇒ **解析期硬失败**（早于 retry 钩子 ⇒ 降级接不住 ⇒ 整条 agent 链路死掉）。
  实测代价：2026-12-08/09 两天 7 个 critic 会话因 `commandcode/minimax/minimax-m4` 失败；
  12-07 一个 oracle 会话因 `kimi-code/k3.1-pro: max`（未声明变体）失败。
- **仓内守卫**：`tests/model-catalog.test.ts`（进 `bun test tests/` ⇒ 进提交门）用
  `tests/fixtures/model-catalog.verified.json`（**已核验清单**）判定 ⇒ **未被核验**的 id 进不了配置。
  ⚠ 清单是**快照** ⇒ 上游把某个 id 下架这件事**离线看不见** ⇒ 由 `--mode live` 负责（周期跑）。
  ⚠ `--mode verified` 报的是「**未被核验**」（不是「死 id」）：快照只证明「当时在目录里」，
  不能证明「现在还活着」⇒ 死 id 的确认权在 `--mode live`。
- ⚠ **换 id 后必须 `--refresh`**（只有它能让提交门转绿）：清单带 `refs_digest`（**当前引用集的摘要**）
  ⇒ **引用集一变**（哪怕只是把某个已在清单里的 id 挪到另一条链）⇒ 摘要不等 ⇒ 清单过期 ⇒ 门红
  ⇒ 强制重新核验。只跑 `--mode live` **不会**让门转绿。
- ⚠ **`--refresh` 有死 id 时不写清单**（写了就把死 id 登记成「已核验」⇒ 守卫失效）⇒ 退 1 并点名。
- ⚠ **catalog 有 ≠ 能用**：目录只证明 ID **存在**；404 / 不在套餐 / 额度耗尽 / 工具调用丢键都查不出来
  ⇒ 那部分仍由上面的 ③（`scripts/probe-models.sh`）负责。
- ⚠ **上游会下架免费档模型**（实测：`opencode/flint-40b-free`（**provider 是 `opencode`**，与上面 ① 段的
  `opencode-go/flint-40b-free` **不是同一个**）在 2026-12-09 还在目录里且实测可跑，
  2026-12-10 已下架 ⇒ 实跑报 `Model unavailable`）⇒ **免费档候选要定期重测**，不能只查目录。
- ⚠ **判死 id 前建议实跑复核**：live 判据的两次采样相隔约 0.5s、**同一缓存源** ⇒ 高相关 ⇒
  **同源截断**（两次都只返回半截目录）仍可能把好 id 判死 ⇒ 判死 id 会驱动**不可逆的删 id 编辑**
  ⇒ 删之前用 ③ 的实跑探针复核一次。
- ⚠ **覆盖面不包含 plan 侧**：`plan-models.json`（合成模型 + 兜底）由 `scripts/plan-models-check.sh` 覆盖 ⇒ 本守卫不管它。

#### 周期复测（执行者）

> 门内守卫只证明「快照里的 id **当时**在目录里」；上游下架 / 免费档轮换**离线看不见** ⇒ 必须有人定期跑。
> 「有执行者」是本节的交付物 —— 不是「写一句周期跑」就算。

| 频率 | 命令 | 抓什么 | 代价 |
|---|---|---|---|
| 每日 | `bun scripts/model-catalog-check.ts --mode live` | id 已不在目录（含免费档下架）；⚠ **对 `providers.*.models` 本地声明的 id 无下架判别力**（它们总在目录里 ⇒ 不会假红但上游下架时会假绿） | ~1s，**零额度** |
| 每周 | `scripts/probe-models.sh` | 目录里还在但实际不可用（404 / 不在套餐 / 额度耗尽 / 免费档窗口用光 / 工具调用丢键）；以及**本地声明 id 的上游存活**（live 对其假绿） | 多轮真跑，**耗额度** |

- 两者都**只查不写**（只有 `--refresh` 写清单，见上）。
- 本机执行者 = OpenCode automation：每日 09:30 跑 live、每周一 09:40 跑探针，
  输出追加到 `/tmp/opencode/model-health-periodic.log`；任务名 `model-health-live` / `model-health-probe`。
- ⚠ 探针耗额度 ⇒ 额度紧张时当日可只跑 live，**下一周期补跑探针**，不要连跑两轮。
- ⚠ 日志在 `/tmp/opencode` 下（重启会丢）⇒ 需要长期留痕时手工归档关键结论到 review 记录。

### 改完要不要重启：按版本区分

**本机现为源码构建版**（2026-11-11 起从 `/workspace/main/opencode` 本地构建）：

- 插件 / `lib/` 改动：**下一次工具调用**即生效，不需要重启。
- 配置改动：由配置监视（`ConfigWatch`）热加载，**新会话**即刻读到新配置。
- ⚠「运行中会话立即换用新配置」**未实证** —— 只观察到新会话读到新配置。

**发布版 v2.2.5（历史）**才需要重启：

```bash
opencode service restart
```

不确定自己的版本时，**重启一次**仍是最稳的兜底（重复重启无副作用）。

> 口径真源：本文件；根因（**版本切换**而非加载时机变化）见 `.rddf/reviews/build-model-route-switch-ab.md` §7.2。

## 3. 降级行为

### 什么会换模型、什么不会

| 错误 | 判定 | 动作 |
|---|---|---|
| `401` / `403` / `404`、文案点名模型（`model not found` 等） | 模型不可用 | **立即换**下一个候选 |
| 订阅额度不足 / 余额不足（`subscription quota insufficient`、订阅额度不足） | 硬失败 | **立即换**（原地等也等不来） |
| `5xx` / `408` / 网络类（timeout、connection reset…） | 瞬时 | 先在**原模型**退避重试 2 次，仍失败再换 |
| `429` / `rate limit` | 限流 | 先按上游给的 `retryAfterMs` **原地等**，等不了再换（默认等 2 轮） |
| 内容策略拒绝（`content policy` / `forbidden by policy`） | 不降级 | **不换** —— 直接把错误报给你 |
| 上下文超限（`context length` / `token limit` / `max_tokens`） | 不降级 | **不换** —— 该压缩上下文，不是模型坏了 |
| `400` / `413` / `422`（参数、请求体、工具 schema 等） | 不降级 | **不换** |
| 认不出来的错误 | 不降级 | **不换** |

### 换到哪里、还回不回来

- **按错误类选段**（两段链）：
  - **硬不可用**（额度耗尽 / `401`·`403`·`404` / `model not found` / 变体不可用）⇒ **先落 free 段**（免费档）；free 段用完 ⇒ 落付费段。
  - **瞬时错误**（5xx / 网络）与**普通限流**（429）⇒ **跳过 free 段**（原地退避 / 等待后落付费段）⇒ 不误切到弱模型。
  - **已经在 free 档内**（当前模型就是免费模型）⇒ 瞬时错误**优先在 free 段内**换候选，**不回落付费段**；free 段用完 ⇒ 直接放弃（把原始错误报给你）。
- **硬不可用时队列轮转**（全局 free 队列）：失败的模型在 free 队列里 ⇒ 移到队尾并写入 `~/.local/share/opencode/model-fallback-free-queue.json`（所有会话共享）⇒ 新队列头部成为下一次 free 候选（未被冷却且未被付费段去重时）；若失败的是付费模型（不在队列）⇒ 不轮转，仍落 free 队列头部。429 限流与 5xx 瞬时错误**不**轮转。
- 按候选顺序往后跳，**跳过冷却中的模型**（失败的模型冷却 5 分钟，冷却是**进程级**的：provider 挂了就是挂了，所有会话都跳它）。
- 走到链尾还能**绕回链首**（如果链首的冷却已过、它已恢复）—— 绕回发生在**段内**。
- 一轮用户输入内的换链次数有上限（链长 × 2），超了直接放弃；**free 段的切换单独计数**，不吃付费链的这个上限。
- **降级是会话级粘滞的**：切到哪个模型，本会话后续轮次继续用它，直到你 `/model` 改回或重开会话。

> ⚠ **额度耗尽的文案要认得准**：常见写法（`insufficient_quota` / `quota exceeded` / `insufficient credits` / `Free usage limit reached`（`provider.free-limit` / `provider.quota`）/ `weekly (7-day) usage limit` / `5-hour usage limit` / 中文 `Token Plan 用量上限`）都算硬失败（⇒ 会进 free 段 / 触发全局 free 队列轮转）；而 `rate limit exceeded` / `too many requests` 是**速率限流**（⇒ 等一等，不进 free 段）。文案写别的变体（如 `quota exhausted`）可能落到限流类 ⇒ 留在付费模型上继续撞墙。

### 放弃时是什么样

链上所有候选都不可用 → 插件不再重试，**原始错误直接报给你**（例如 `订阅额度不足或未配置订阅: subscription quota insufficient`），不会变成一句含糊的"出错了"。

## 4. 配置项逐条

文件：`~/.config/opencode/model-fallback.json`（仓库根目录下的同名文件）。想放到别处：`MODEL_FALLBACK_CONFIG=/path/to.json`。

### `chains` —— 各 agent 的后备候选

```json
{ "chains": { "<agent 名>": [ { "providerID": "...", "id": "..." }, ... ] } }
```

- **键是 agent 的 id（小写）**：`build` / `explore` / `librarian` / `oracle` / `metis` / `critic`…（不是 display name `Build`）。用 `opencode debug agents` 输出里的 id 列核对。
- **候选里不用写链头**。链头 = 失败时正在用的模型，会自动补在第一位并去重。所以你只写"后备"即可。
- 想换掉**默认模型** → 改 `opencode.jsonc` 的 `agent.<名>.model`，别在这里写链头（写了也只是去重后仍排在第二位）。
- 当前各 agent 的默认模型见 `opencode debug agents`（输出里的 `model` 字段）—— **以它为准**，别照抄配置文件某一时点的内容。
- **删掉这个文件 = 退回内置默认**：内置默认只有 `build` 一个 agent（4 节候选，含 `openstarry`），其余 agent 会静默失去降级能力。

### `free` —— **全局唯一**免费队列（所有 agent 共享）

```json
{ "free": [ { "providerID": "...", "id": "..." }, ... ] }
```

- **全局一段**：不再按 agent 配置；所有 agent 使用同一个全局队列（顺序即队列顺序，头部最先尝试）。旧形态 `{ "<agent>": [ ... ] }` 仍兼容 —— 会按各 agent 首次出现顺序**合并去重**并记录告警日志，建议尽快改为全局数组。
- **段序**：有效链 = `[当前模型] + free 段（全局队列）+ 付费段（chains）` ⇒ **硬不可用时先落 free 段**。
- **队列轮转（硬不可用）**：失败的 free 模型**移到队尾**，下一个成为头部并在重建后的链上被选中（前提：未被冷却、且未被付费段去重）；再失败则继续轮转。队列顺序持久化到 `~/.local/share/opencode/model-fallback-free-queue.json`（`MODEL_FALLBACK_QUEUE` 可覆盖路径，测试隔离用），**所有会话共享并跨 server 重启保留**；配置文件里的 `free` 顺序仅作为初始种子（新增模型追加到队尾，从配置删除的模型会从队列移除并回写队列文件）。写盘失败时本进程内存保持轮转顺序（至下一次轮转写盘成功收敛；该期间跨进程共享不可用；规范化回写失败同样在下次轮转写盘收敛）。人工恢复队列顺序 = 删除 `~/.local/share/opencode/model-fallback-free-queue.json` 或手改该 JSON（回到配置种子顺序）。队列重排不影响已在 free 档内的会话的段归属（瞬时错误 / 429 仍在 free 段内换候选）。
- **不轮转的情形**：429 限流（`rate-limited`）与 5xx 瞬时错误**不调整队列**，维持原地退避 / 按原链顺序推进。
- **无内置默认**：缺省即空 ⇒ 没有 free 档 ⇒ 行为与今天一致（对所有 agent 生效；本仓当前配置了 6 个全局 free 模型）。
- **同一个模型不能与 `chains` 重复**：去重**以付费段归属优先** ⇒ 重复项的 `free` 副本被丢弃 ⇒ `free` 段被吃空 ⇒ **配了但没反应**（单测仍全绿）。
- **不判定「是不是真的免费」**（无价格元数据）⇒ 「免费」由你在配置里声明；仍需实测可用（免费档被下架更频繁）。
- **catalog 存活守卫覆盖本段**（`scripts/model-catalog-check.ts`）⇒ free 段的死 id 会在核验里报出来（否则解析期硬失败，降级接不住）。

### `policy` —— 策略参数

| 键 | 默认 | 调大意味着 | 调小意味着 |
|---|---|---|---|
| `maxSameModelRetries` | 2 | 瞬时错误（5xx/网络）在原模型上多扛几次才换 | 更早换模型（更快换到备用，但更浪费请求） |
| `maxRateLimitWaits` | 2 | 429 时多等几轮再换 | 更快换模型（但可能撞上同样限流的其他 provider） |
| `baseDelayMs` | 500 | 退避起点更保守 | 更激进 |
| `maxDelayMs` | 15000 | 允许等更久（超过就不等了，改换模型） | 更早放弃等待 |
| `cooldownMs` | 300000 | 失败模型被跳得更久 | 更早重新尝试它 |

### `notify` —— 要不要在会话里说话

| 值 | 行为 |
|---|---|
| `"log"`（默认） | 只写日志。会话里能看到的只有 **TUI 模型指示器的变化** |
| `"synthetic"` | 额外在会话里发一条降级通知。**代价**：该消息会被当作新输入，**多触发一轮模型调用**，并把本轮降级状态重置 |

### `handoff` —— 会话交接（第二刀；配置缺省关闭，**本仓已启用**）

```json
{ "handoff": { "enabled": true, "confirmTimeoutMs": 120000, "freezeTimeoutMs": 600000 } }
```

| 键 | 默认 | 含义 |
|---|---|---|
| `enabled` | **false**（解析缺省） | 总开关。本仓 `model-fallback.json` 当前为 `true`（已启用免费收尾交接）；false ⇒ 预检第 ① 项不过 ⇒ **不冻结、不派发新会话**；free 段降级**仍生效**（收尾在免费模型上做完） |
| `confirmTimeoutMs` | 120000 | 投递后等待新会话**首条 assistant 消息**的上界；超时 ⇒ 补偿（claim 回指旧会话 + 释放收尾态） |
| `freezeTimeoutMs` | 600000 | free 收尾期治理面冻结的上界（自标记写入起，**无论是否有在途尝试**）⇒ 超时删除标记，治理面恢复可写 |

**启用后（`enabled: true`）的可见语义**：

- **进入 free 档且交接可行性预检 6 项全过** ⇒ 写「收尾态」标记 ⇒ 该会话在 **`edit` / `write`** 面**不得改治理面路径**（治理任务必须写入 `governance_tasks` 移交清单）；非治理面路径照常收尾。
- 插件注入一次收尾指令 ⇒ 模型收尾后调用 `handoff_dispatch`（参数：`summary` / `tasks` / `governance_tasks`）；模型未调用时由 `experimental.idle` 兜底。
- 交接成立 ⇒ 生成 handoff 材料（`<stateRoot>/.rddf/state/handoff/<旧 sid>.json`）+ 墓碑（旧会话写面关闭）+ **新会话接手**（同 location、`agent=build`、**付费段下一候选**、**完整继承旧角色**）；旧会话被 `interrupt`。
- **确认超时 / 投递失败** ⇒ **补偿**：claim 回指旧会话 + `holders` 同步 + 释放收尾态 + marker 持有者释放（`attempts` +1，上限 2）⇒ 不会出现「旧会话已停 + 新会话没开工」的两侧皆死。
- 预检任一不过（`enabled=false` / `pair.json` 不可读 / 角色不可继承 / 租约非本会话 / 深度·频率·尝试超限 / 非 build 主会话）⇒ **不冻结**（治理面照常可做、治理任务留在本会话）。
- ⚠ **冻结只在 `edit` / `write` 面生效**：`shell` 重定向 / `patch` 工具 / Code Mode 的 `Bun.file` **仍可绕开**（与既有写门八项免宣称同口径，如实登记不是「结构性挡住」）。
- ⚠ **free 档仍不判定「是不是真的免费」**：`free` 段是配置语义（见 §1 的提醒）。

### 手动接力：`/handoff-save` → `/handoff-resume`

自动交接的**手动入口**（不依赖额度耗尽、不切模型、不派发会话）：在还能干活的旧会话里把交接材料存成离线文件，用户**自己**新开一个会话接手。

| 命令 | 在哪跑 | 做什么 |
|---|---|---|
| `/handoff-save` | 旧会话（当前模型仍可用） | 调 `handoff_save` 工具：整理 `summary` / `tasks` / `governance_tasks` ⇒ 写材料。**不切模型、不建会话、不动租约、不写墓碑**（旧会话照常可写） |
| `/handoff-resume` | 你新开的会话 | 调 `handoff_resume` 工具：默认模式 = **接管**（写新会话角色分区 + 租约改指新会话 + 给旧会话写墓碑 + 释放旧会话收尾态）⇒ 按 `tasks` 继续 |

- **落盘**：`<stateRoot>/.rddf/state/handoff/<旧 sid>.json`（**机器真源**）+ 同名 `.md`（人读简报，可跨机粘贴，**不参与判定**）。`origin` 字段区分来源：`manual` = 手动保存，`auto` = 自动收尾交接；手动材料另记 `work_root`。
- **手动优先**：该旧会话存在待接管的手动材料时，**自动路径让位**（不冻结、不注入收尾指令、不派发新会话；若已冻结则**释放收尾态标记**，旧会话照常工作）。自动侧与 `/handoff-save` 共用 `.role.lock`：「复检 pending manual + 取幂等 marker + 写骨架」同一锁内；`backfillToSession` 与提交前 `commitHandoffOwnership` 各自锁内再复检（`create` 期间 marker TTL 过期被覆盖、`--discard` 竞态均在写前拒）。
- **保存预检**（任一不过 ⇒ 拒存，零写）：build 主会话（`pair.json` 可读、非后端）、角色可继承（非 `no-role`）、**本会话仍持该角色 active 租约**（先有一次写类工具调用会占用租约）、自动交接不在途（幂等 marker）、`role.json` 未损坏。
- **接管预检**（任一不过 ⇒ 不接管且零写）：材料存在且 `schema=handoff-v1` / `origin=manual` / 未交接给别的会话、角色可继承（非 `no-role`）、旧会话无墓碑、旧会话仍是该角色 active 租约持有者、目标会话不是派发后端且没有别的角色、目标会话未持别的 active 租约、`role.json` 未损坏、`pair.json` 可读、`work_root` 与本会话 `workRoot` 一致。
- **只预览**：`--dry-run`（同参数拼写 `dry_run: true`）；**只读语义 / 跨机粘贴**：`--semantic-only`（或直接给 `.md` 路径）⇒ 零写、不接管身份。`path` 只接受 `<stateRoot>/.rddf/state/handoff/` 目录内的 `.json` / `.md`（不接受任意路径；目录内的符号链接也被拒）；跨机粘贴请直接把 `.md` 文本贴进对话，或先把 `.md` 放进本项目的 handoff 目录再传路径。
- **撤销**：`/handoff-save --discard`（`handoff_save` 传 `discard: true`）⇒ 删本会话 pending 的手动材料 JSON + `.md`；不动租约 / 墓碑。
- **权限**：`handoff_save` / `handoff_resume` 在 build 的 permission 里是 **`ask`**（调用需用户确认 —— 它们会写状态文件 / 改指租约 / 写墓碑）；非 build agent 没配该键（默认放行），但运行时被工具自身拒（仅 build 主会话可保存 / 接管；非 build 只能走 `semantic_only` 只读）。
- **命令不绑定 agent**：`commands/handoff-save.md` / `commands/handoff-resume.md` 的 frontmatter 已移除 `agent: build`（2026-12-22）⇒ 执行 slash command 时**沿用当前会话模型**，不切回 build 配置的模型；非 build 会话执行会被工具自身拒绝（同上），不会自动切到 build。
- **限制**：接管**只支持 build 主会话**；手动路径**不受** `handoff_depth ≤ 2` 约束（深度照实记录；「一个旧会话只交接一次」由墓碑保证）；接管**不切模型**（要换模型你自己 `/model`）；材料与接管会话须在**同一 `workRoot`**（否则报 `work-root`）。
- **与 `handoff.enabled` 的关系**：手动入口**不读** `handoff.enabled`（它是独立于自动交接的手动逃生口）；`handoff.enabled=false` 只关自动冻结/派发。
- ⚠ **门控面同自动路径**：接管后旧会话只在 `edit` / `write` 面被拦（`shell` / `patch` / Code Mode 仍可绕开；与写门八项免宣称同口径）；`git commit` 经 commit-gate 的墓碑读点被拒。
- ⚠ **存量的 `origin` 缺失**按 `auto` 处理（旧材料不会被手动路径接管）；坏 `schema` 的 manual 材料不算 pending（不会卡死自动路径）。

## 5. 排障

### 日志在哪

`~/.local/share/opencode/model-fallback.log`。两类记录：

```
2026-11-08T08:41:33.522Z loaded; config=/home/ubuntu/.config/opencode/model-fallback.json; agents=build,explore,...; notify=log
2026-12-22T00:10:30.858Z build: opencode/deepseek-v4.1-flash-free -> commandcode/stealth/glyph-cluster:free [free]; session=ses_xxx; class=model-unavailable; provider.quota/429: Free usage limit reached...
2026-12-22T00:10:30.858Z free queue rotated: opencode/deepseek-v4.1-flash-free -> tail; before=opencode/deepseek-v4.1-flash-free; head=commandcode/stealth/glyph-cluster:free; session=ses_xxx; agent=build; class=model-unavailable; provider.quota/429: Free usage limit reached...
```

- `loaded; …` —— **启动记录**，每个 server 启动时写一次。它证明插件已加载、读的是哪个配置文件。
- `build: <原模型> -> <新模型> [free|paid]; session=<sid>; class=<错误类>; <错误类型>/<状态码>: <消息>` —— 一次换链（`session=` / `class=` 为 2026-12-22 新增字段）。
- `build: give up (<原因>); session=<sid>; class=<错误类>; …` —— 链耗尽，放弃重试。
- `free queue rotated: <模型> -> tail; before=<旧头>; head=<新头>; session=<sid>; agent=<agent>; class=<错误类>; …` —— 全局 free 队列轮转（写盘成功后记录）。

**原地重试 / 原地等待不写日志**（只有换链与放弃才写）。所以"日志里什么都没有"有几种可能，按下面顺序排查。

### "没有降级"怎么排查

| 现象 | 原因 | 怎么确认 |
|---|---|---|
| 日志里连 `loaded;` 都没有 | 插件没加载：改了配置没重启 / 插件文件不在 `plugins/` 目录 | `opencode plugin list` 里有没有 `model-fallback`；有就 `opencode service restart` |
| 有 `loaded;` 但没有换链记录 | 错误属**不降级类**（内容策略 / 上下文超限 / 400 / 413 / 422 / 认不出来的错误） | 看报错原文，对照 §3 的表 |
| 有 `loaded;` 但没有换链记录 | 链上没有第二个候选（链长 1） | 对照配置文件里 `chains.<agent>` 的候选数 |
| 报的是 `Model unavailable: provider/model` | 失败发生在**模型解析阶段**，早于 retry 钩子，插件接不到 ⇒ **死链 = 硬失败，降级接不住** | 这个 **ID 在本账号不存在**（catalog 里有 ≠ 能用）⇒ 先跑 `bun scripts/model-catalog-check.ts --mode live` 确认它在不在目录里（秒级、零额度），再改用实测可用的模型：`scripts/probe-models.sh <provider/model>` 跑一次（**多轮工具形态**，见上） |
| 反复切来切去 | 该 provider 真的在抖（5xx 反复），或多个 provider 同时在限流 | 看日志里每次的错误类型；把不稳的候选从 `chains` 里去掉 |
| 切了之后没切回来 | 降级是会话级粘滞的 | `/model` 手动切回，或重开会话 |

### 临时停用降级

| 范围 | 做法 | 代价 |
|---|---|---|
| **全局** | 把 `plugins/model-fallback.ts` 移走（改名或移到别处）→ 插件不再加载 | 需要 `opencode service restart`；恢复后再移回 |
| **单个 agent** | 把 `chains.<agent>` 配成**该 agent 正在用的那一个模型** → 链长退化为 1 → 不再降级 | 前提是那个 agent 一直用这个模型；你 `/model` 换过模型后链长又会变回 2，降级会重新生效 |
| ~~某个 agent 置空~~ | ~~`"chains": { "build": [] }`~~ | **不管用**：空数组会被忽略并回落到内置默认链（实测仍发生切换）。别用这个 |

## 6. 已知边界

1. **解析阶段的模型 / 变体不可用接不住**：`ModelUnavailableError`（模型在 catalog 里解析不出来）与 `VariantUnavailableError`（给未声明 `variants` 的模型 pin 了变体，2026-12-09 实测）都发生在 retry 钩子之前，插件无从介入。真实会话里"模型不可用"通常表现为请求级 `401/403/5xx`，这些是能接住的。⇒ 配置侧不要给未声明 `variants` 的模型 pin 变体；死 id 不该留在链里（解析期硬失败会阻断后续候选）。
2. **降级是会话级粘滞的**，不会自动切回原模型。
3. **`decision.delay` 的单位、`variant` 透传是否跨轮沿用、`give-up` 后错误是否一定直接暴露** —— 三项构造困难，尚未专项实测（单测覆盖了决策层，宿主层行为属推断）。
4. **没有显式的开关字段**：想停用得靠"移走插件文件"或"把链配成长度 1"，见 §5。
5. **`safety` 词条偏宽**：provider 若把瞬时错误写成 `safety check timeout` 之类，会被判成不降级（少降级一次，方向安全）。
6. **「id 在目录里」不等于「id 还能用」**：catalog 存活检查（§2 的「改链 / 换模型后必跑」）只判**存在性**；provider 404 / 不在套餐 / 额度耗尽 / 工具调用丢键都查不出来 ⇒ 仍需 `scripts/probe-models.sh` 的**多轮工具形态**实跑探针（§2 的 ③）。

## 7. 相关文件

| 文件 | 作用 |
|---|---|
| `plugins/model-fallback.ts` | 宿主接线（retry / prompt 钩子、switchModel、日志） |
| `lib/model-fallback-core.ts` | 纯逻辑（错误分类、链推进、冷却、组链、配置解析） |
| `model-fallback.json` | 降级链与策略配置 |
| `tests/model-fallback-core.test.ts` | 单测（`bun test tests/model-fallback-core.test.ts`） |
| `scripts/model-catalog-check.ts` | **catalog 存活判据**（死 id / 未声明变体）：`--mode live` 查 live catalog · `--mode verified` 查仓内清单 · `--refresh` 写回清单 |
| `tests/model-catalog.test.ts` | catalog 存活守卫（进 `bun test tests/` ⇒ 进提交门） |
| `tests/fixtures/model-catalog.verified.json` | **已核验清单**（快照：`captured_at` + live catalog 条数 + 已核验 id 列表） |
| `commands/handoff-save.md` | `/handoff-save` 手动保存 handoff 材料（`handoff_save` 工具） |
| `commands/handoff-resume.md` | `/handoff-resume` 在新会话里接管（`handoff_resume` 工具；`--dry-run` / `--semantic-only`） |
| `lib/handoff.ts` | 交接核心（材料 / 墓碑 / 收尾态 / 幂等锁 + 手动保存 `saveManualHandoff` / 接管 `resumeHandoff`） |
| `.rddf/reviews/model-fallback-verify.md` | 验收报告（判据 + 证据 + 已知边界） |

## 8. 运行时证据与重跑触发

> 本节回答「这套兜底在**真会话**里到底有没有生效」，以及「改了它之后谁来重跑」。

### 8.1 今天的状态

| 层 | 覆盖 | 说明 |
|---|---|---|
| L1 纯逻辑 | ✅ `tests/model-fallback-core.test.ts`（33 例） | 分类 / 链推进 / 冷却 / 组链 / 配置解析 |
| L2 运行时 | ❌ **0 例** | 「真失败时链真的推进」**今天无法回答** |

⇒ 已立项：`.rddf/improvements/model-fallback-runtime-e2e.md`（**探针先行**，不硬写用例）。

### 8.2 探针门（实施该提案前的硬前置）

三个问题必须先有答案，否则用例必空转：

1. 用一个**不存在的 model id** 启动会话，宿主是否**走 `retry` 钩子**（而不是直接终止）？
2. 失败形态与**插件分类**是什么？（分类 ∈ {`model-unavailable`, `transient`} 才算通过；= `client-error` ⇒ 登记 `MODEL-FALLBACK-CLASSIFY-UNREACHABLE` 并终止）
3. 这次失败**是否消耗额度**（决定探针成本）？

⚠ **`ModelUnavailableError` 发生在 retry 钩子之前**（§6 第 1 条）⇒ 若「无效 model id」被解析层拦下，探针① 直接不成立 ⇒ 登记 `MODEL-FALLBACK-RETRY-UNREACHABLE`，**不产生空转用例**。

### 8.3 重跑触发（与 push-gate 共用同一套机制）

- 用例落 e2e 仓 `tests/integration/test_model_fallback_runtime.bats`（`E2E_REAL_RUNTIME=1`，默认 skip）。
- 本仓 `scripts/e2e-runtime.sh` 的触发表已把 `plugins/model-fallback.ts` / `lib/model-fallback-core.ts` 映射到它（用例未落地期间记 `not_run`，不算 ok）。
- 机制说明见 `docs/test-authoring.md` §10。

### 8.4 已知不可测面（登记，不假装覆盖）

| 面 | 原因 |
|---|---|
| `prompt` 钩子的「重置降级状态」 | 需「瞬时失败**恰好一次** ⇒ 新用户轮 ⇒ 再失败」的三轮剧本；真实 provider 无法确定性注入 |
| 负向面：**不该切时会不会乱切** | 误切（context 超长 / 安全策略被误判）比不切更伤用户；需确定性负向用例（context 超限 ⇒ 零 switch 日志行），另立后续项 |
| 跨 provider 错误形态矩阵 | 每个 provider 对无效 id 的失败形态不同 ⇒ 结论只在「探针锁定的那个组合」上成立 |
