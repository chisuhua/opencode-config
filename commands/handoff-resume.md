---
description: 在新会话里接手手动保存的 handoff 材料（继承旧会话角色与租约；或 --semantic-only 只读语义）
agent: build
---

在新开的会话里接手 `<stateRoot>/.rddf/state/handoff/<旧 sid>.json`（由 `/handoff-save` 保存）：默认模式 = **接管**（写本会话的角色分区 + 租约改指本会话 + 给旧会话写墓碑 + 释放旧会话收尾态）；`--semantic-only` / `.md` 路径 = **只读语义、零写**。

**用法**：
- `/handoff-resume` — 自动取本项目最新一份待接管的手动材料（排除本会话自己的 pending）
- `/handoff-resume <旧 session id>` — 指定旧会话
- `/handoff-resume <材料.json | 简报.md>` — 指定文件（只接受 `<stateRoot>/.rddf/state/handoff/` 目录内的 `.json` / `.md`；`.md` 自动走 semantic-only）
- `/handoff-resume --dry-run` — 只预览将发生什么，不写任何状态
- `/handoff-resume --semantic-only <路径>` — 只读语义、不接管身份（跨机粘贴：直接把 `.md` 文本贴进对话，或先把 `.md` 放进 `<stateRoot>/.rddf/state/handoff/` 再传路径）

**步骤**：
1. 调 `handoff_resume` 工具（参数：`from_session` / `path` / `dry_run` / `semantic_only`）
2. `ok: true` 且 `outcome.status` 是 `resumed` / `already-resumed`：
   - 先复述接手状态：旧会话、角色、剩余任务条数、`summary` 要点
   - 再按 `material.tasks` 顺序逐条继续；`material.governance_tasks` 逐条执行（治理面任务只从这里进）
3. `dry_run` / `semantic_only`：只报告将做什么 / 读到的语义，**不要**开始改代码，等用户确认
4. `ok: false` ⇒ 原样报告 `outcome.stage` / `outcome.reason ?? error`，**不要**绕过（不要手写 role.json / role-claims.json）

**约束**：
- 接管模式**只支持 build 主会话**（被派发后端 / 子代理 / 非 build agent 会被拒）；跨机粘贴用 `semantic_only`（`.md` 文本直接贴进对话，或先放入 handoff 目录再传路径）
- 接管要求：材料 `origin=manual` 且未交接给别的会话；旧会话仍是该角色 active 租约持有者且无墓碑；
  目标会话是全新会话（无其它角色 / 非后端）且 `pair.json` / `role.json` 可读（损坏 ⇒ fail-closed 拒）
- 材料与接管会话须在**同一 `workRoot`**（否则报 `work-root`，请在同一个 worktree 的新会话里接管）
- 接管后**旧会话即被关闭**（墓碑 + 租约围栏）：不得回旧会话继续写，也不要试图修复 / 删除墓碑
- 接管**不切模型** —— 模型由用户自己 `/model` 决定
- 这两个工具在 build 的 permission 里是 `ask`（调用时用户会看到确认框；这不是故障）
