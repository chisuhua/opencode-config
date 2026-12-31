# commandcode `COMMAND_CODE_KEY` 可移植性缺口登记（F2）

> 日期：2026-12-31｜状态：**未完成 / 待用户闭环**｜关联：`opencode.jsonc.opencode-go`（本批同提交）/ `model-fallback.json`（本批同提交）/ oracle 窄复审（ses_d3552f547ffeZv0kZUTWJrjNX5，治理面判定 BLOCK→待复审关闭 N1/N2 后再收口）

## 事实

- 配置引用点：`opencode.jsonc.opencode-go` 中 commandcode provider 的 `"apiKey": "{env:COMMAND_CODE_KEY}"`（同段将 commandcode 切为 `@opencode/ai/providers/openai-compatible` + `baseURL https://api.commandcode.ai/provider/v1`）。
- 当前状态：`COMMAND_CODE_KEY` **仅存在于当前进程 env**；`~/.config/opencode/.env` **不含该键**（`.env` 文件存在但无此条目）。
- 触发条件：**新进程 / 重启宿主**后进程 env 不继承该键。

## 影响（按已知事实口径）

- 重启后以 commandcode 为主模型的调用（如 metis；以及其他配置为 commandcode 主模型的 agent）会先 **401 白撞**，再走降级链接住（降级可用性不等于主模型可用；本条为风险登记，非已实测复现的重启事故记录）。注：critic 链（`model-fallback.json`）当前不含 commandcode，故不计入本条直接影响面。

## 处置（本批）

- 本批**不改密钥落盘、不写入密钥值**（密钥值严禁入 git / 命令行参数 / 会话输出）。
- 本批仅做**登记 + 请用户闭环**；**不得**宣称 commandcode 配置“已闭环 / 重启无忧”。

## 用户闭环指令（由用户本人执行）

1. 由**用户本人**把 `COMMAND_CODE_KEY=<真实值>` 追加到 `~/.config/opencode/.env`（不要经 shell 命令行参数或会话输出传递密钥值，避免落入 shell 历史 / 会话记录）。
2. 重启宿主后，在**新拉起的宿主进程**（不是当前已带 env 的进程）核实 `COMMAND_CODE_KEY` 已加载。
3. 在新宿主进程实跑一次 `commandcode` 模型请求，确认不再 401、未触发降级切换。
4. 用户确认复测通过前，本条保持「**未完成 / 待用户闭环**」。
