---
description: 手动把当前会话的 handoff 材料保存为离线文件（不切模型、不建会话、不动租约）
agent: build
---

把当前会话的交接材料保存到 `<stateRoot>/.rddf/state/handoff/<旧 sid>.json`（+ 同名 `.md` 人读简报），供在新会话里用 `/handoff-resume` 接手。

**用法**：
- `/handoff-save` — 由你整理三件套后调 `handoff_save` 工具
- `/handoff-save <备注>` — 把备注并进 `summary`
- `/handoff-save --discard` — 撤销本会话待接管的手动材料（调 `handoff_save` 带 `{ discard: true }`）

**步骤**：
1. 若带 `--discard`：跳过下面第 1–2 步的整理三件套，直接调 `handoff_save` 带 `{ discard: true }`，回报撤销结果即可。
2. 整理三项（不要跳过）：
   - `summary`：当前进展 / 下一步 / 注意事项
   - `tasks`：剩余任务（有序、可逐条执行；每条一句话）
   - `governance_tasks`：治理面待办（ADR / prompts / commands / 配置等，逐条列出）；没有就传 `[]`
3. 调 `handoff_save` 工具，参数 = `{ summary, tasks, governance_tasks }`
4. 回显返回里的 `materialPath`（JSON 真源）与 `briefingPath`（`.md` 人读简报），并提示：在新会话里执行 `/handoff-resume`

**约束**：
- 本命令**不切模型、不建会话、不动租约、不写墓碑**；保存后旧会话照常可以继续工作
- 预检（任一不过 ⇒ 拒）：本会话须是 build 主会话（`pair.json` 可读、非后端）、角色可继承（非 `no-role`）、
  **本会话仍持有该角色的 active 租约**（先有一次写类工具调用会占用租约）、自动交接不在途
- 本命令**不改任何治理面文件**；治理任务写进 `governance_tasks` 移交
- 保存成功（`ok: true`）后再告知用户已完成；`ok: false` ⇒ 原样报告 `outcome.reason ?? error`，不要绕过（不要手写 state 文件）
- 旧会话已交接（有墓碑）时保存会被拒 —— 这是预期行为，不是要修的错误
- 这两个手动工具在 build 的 permission 里是 `ask`（调用时用户会看到确认框；这不是故障）
