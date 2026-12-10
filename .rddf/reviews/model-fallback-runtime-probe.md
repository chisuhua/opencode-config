# model-fallback 运行时探针记录（阶段 A · 五问）

- **来源**：`.rddf/improvements/model-fallback-runtime-e2e.md`（已立项，方案已定，metis 12 finding 已处置）阶段 A「探针五问」。
- **日期**：2026-12-10；**执行角色**：builder；**额度**：真实会话 4 次（成功形态 2 次 + 对照臂 1 次 + 失败 provider 1 次）。
- **结论**：**探针通过** ⇒ 允许进入阶段 B（写 e2e 用例）。

## 0. 探针做法（隔离与 fixture）

- **hermetic HOME** = `$HOME/.config/opencode` 的**符号链接农场**（排除 `.git`）⇒ `plugins/` 被链入
  ⇒ **插件真加载**（⚠ 不链 `plugins/` ⇒ 插件根本不加载 ⇒ 看不到任何插件日志 ⇒ **假阴性**）。
- `opencode.jsonc` 与 `model-fallback.json` 在 hermetic HOME 里改成**测试专用真文件**（覆盖链接），
  链配置写在 `model-fallback.json`；`MODEL_FALLBACK_CONFIG` 指向它（插件已支持该环境变量）。
- 其余隔离：`env -u OPENCODE_SERVER_URL` + `--standalone` + `OPENCODE_DB` 落 hermetic HOME + `--auto` + `--archived`。
- ⚠ **provider 配置字段是 `package` + `settings`**（不是 `npm` / `options`）—— 写错 ⇒ key 被忽略 ⇒
  探到的是 `provider.auth/401` 而不是模型级错误（第一次探针即踩此坑）。

## 1. 五问结论

| 问 | 结论 | 证据 |
|---|---|---|
| ① 无效 id 能否起会话并走到 retry 钩子 | **能**（会话启动、retry 钩子触发、插件换链成功、终态 `OK`） | 插件日志：`build: minimax-cn/probe-invalid-id -> minimax-cn/MiniMax-M3.1-Flash; provider.invalid-request/400: invalid params, unknown model 'probe-invalid-id' (2013)`；`exit_code=0`；NDJSON 末条 text = `OK`；**同一形态复现 2 次** |
| ② 失败形态 + 插件分类 | `type=provider.invalid-request`、`status=400`、文案含 **`unknown model`** ⇒ 插件分类 = **`model-unavailable`** ⇒ 触发换链 | 分类口径（`lib/model-fallback-core.ts::classifyError`）：**文案模式先于 status** ⇒ `unknown model` 命中 `MODEL_UNAVAILABLE_PATTERN`；若只看 status（400）会被归 `client-error` ⇒ **不降级** ⇒ 文案与 status 的优先级是本条能成立的关键 |
| ③ 是否消耗模型额度 | 失败调用**不计费**（无 step-finish / cost 事件）；成功兜底 = 一次极短回复（`OK`）⇒ 极小消耗；整轮 elapsed 15~20s | 双链探针两次：elapsed 20s / 15s，`exit_code=0` |
| ④ 插件不设 `decision` 时宿主的默认行为与耗时 | **立即失败、不重试**；elapsed **15s**；终态 = 错误终止（无 text 事件） | 对照臂（链长 1 ⇒ 插件早退）：插件日志只有 `loaded;`（无 switch / 无 give up），`exit_code=1`，无 text 事件 |
| ⑤ provider 是否静默接受未知 id | **不静默**（minimax-cn 显式 400 `unknown model`；opencode-go 显式 400 `isn't included in OpenCode Go`） | 见 §2 |

## 2. 三件套（固定记录）

| 项 | 值 |
|---|---|
| **provider × 无效 id 组合** | `minimax-cn` × `probe-invalid-id`（测试专用 id，hermetic 配置里显式声明进 `models` map ⇒ 能起会话） |
| **原始错误形态（status + 文案）** | `type=provider.invalid-request`、`status=400`、`message="invalid params, unknown model 'probe-invalid-id' (2013)"` |
| **插件分类结果** | **`model-unavailable`** ⇒ 换链到 `minimax-cn/MiniMax-M3.1-Flash` ⇒ 成功（终态 text `OK`，switch 行恰 1 条，give up 行 0 条） |

## 3. 对照 provider（不可用的那个，记录以免后人重踩）

`opencode-go` × `probe-invalid-id` ⇒ `provider.invalid-request` / **400** / 文案
`Model probe-invalid-id isn't included in OpenCode Go. See the models it includes at https://opencode.ai/console/go.`
⇒ 文案**不含** `unknown model` ⇒ 分类 = **`client-error`** ⇒ 插件**不换链**（实测插件日志只有 `loaded;`）。
⇒ **该 provider 组合不可用**（是 provider 文案形态问题，**不是插件缺陷** ⇒ 不判 fail）。

## 4. 对阶段 B（用例）的直接结论

- **可用组合**：`minimax-cn` × 无效 id（链首）+ `minimax-cn/MiniMax-M3.1-Flash`（链次）。
- **对照臂超时阈值**：宿主默认耗时 15s ⇒ 探针④ ×1.5 ≈ 23s ⇒ 实现取 **60s**（留余量，且远小于主臂 180s）。
- **主臂判据（完成态四件套）**：`rc==0` ∧ NDJSON 含 `"type":"text"` ∧ 插件日志 switch 行**恰 1** 条 ∧ give up 行 0 条。
  ⇒ 实测均成立（两次复现）。
- **插件活性断言**：`$HOME/.local/share/opencode/model-fallback.log` 含 `loaded;` 启动行 ⇒ 否则「零 switch 行」无法区分「插件没加载」与「钩子没触发」。
- **额度四档**：`ib_skip_if_out_of_quota` 的现有模式表（`provider.rate-limit|rate_limit|insufficient_quota`）
  **不含** `insufficient quota`（带空格）与本仓实测的 `provider.quota` ⇒ 阶段 B 须按插件 `describeError`
  的实际输出补齐模式，否则该 skip 的会假红（improvement 第 3 条已预警，本探针再次确认）。
