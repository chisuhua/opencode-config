# 探针记录：model-fallback-handoff-tier 的探针门（P1–P4）

> 执行者：builder（主会话）｜日期：2026-12-15｜方式：临时探针插件（`plugins/zzz-handoff-probe.ts`，实验后已删除）+ 一次 `opencode run`（本机源码构建版 v2.4.1）+ `/tmp/opencode/handoff/probe.log` 实证。
> 判据来源：`openspec/changes/model-fallback-handoff-tier/proposal.md` 的「探针门（前置；不勾选）」表。**任一 token 触发 ⇒ 同批改判据或改宣称面。**

## 结论总表

| 探针 | 问题 | 实测 | 结论 |
|---|---|---|---|
| P1 | `experimental.idle` 钩子在本机运行时是否触发 | `idle fired; sessionID=ses_…; background=0`（**多次触发**，含探针自建会话每次空闲） | ✅ **触发**（无 token） |
| P2 | 插件侧能否观测到新会话的**第一条 assistant 消息** | `FIRST assistant visible after 4 polls; kinds=user:0\|assistant:2\|idle:0`；`session.get outcome=succeeded idle=<ts>` | ✅ **可观测**（`session.context` 轮询；`session.get` 的 `outcome`/`time.idle` 亦可判） |
| P3 | `session.prompt` 钩子能否挡住**入站 prompt** | `prompt hook fired`（每轮入站都触发） | ⚠ **钩子存在且触发**已验；**「抛错是否拦截入站」未验**（探针未抛错，见 §残留） |
| P4a | 插件能否注册工具（`handoff_dispatch`） | `tool.transform=function`（另有 `plugins/delegate.ts` 注册 5 个工具的先例） | ✅ **可注册** |
| P4b | `ctx.vcs` 是否可用（git 事实来源，不假定 `child_process`） | `vcs.status=function; vcs.diff=function` | ✅ **可用** |

**门禁结论：探针门通过**（4/5 通过，P3 的「拦截」语义未验 ⇒ 不改设计，但**宣称面须收窄** —— 见 §残留 1）。

## 关键观察（影响实现，不是探针失败）

1. ⚠ **idle 钩子是「每个会话每次空闲」都触发**（探针自建的 3 个会话各触发一次）⇒ 交接的「空闲兜底」**必须**先判「本会话是否处于 free 收尾态」（D12 的交接可行性预检 + 收尾态标记），否则任何空闲会话都会触发交接。
2. ✅ `session.context` 返回的消息带 `type: user|assistant|idle` ⇒「第一条 assistant 消息」的判据可直接落地（无需事件订阅）。
3. ✅ `session.create` / `prompt` / `context` / `get` / `interrupt` **全部为 function** ⇒ D8/D9 的两阶段提交与确认窗口所需原语齐备。
4. ⚠ 探针里 `created?.agent=general` ⇒ `create({agent})` 的 agent 参数生效 ✔（新会话用 `build` 是可行的）。

## 残留（如实登记）

1. **P3 的「拦截」未验**：钩子会触发，但**抛错是否让入站 prompt 被拒**未测 ⇒ D10 的「旧会话不再接受新 prompt」**不得**宣称是结构性保证 —— 落地时按「尽力而为 + 墓碑关写面」的措辞写，不写成硬约束（与 ADR D10 的宣称面一致：停工 = 写面被拒 + **尽力**拒答）。
2. **P2 的跨 server 实例面未验**：`session.context` 读的是同一 server 实例的 DB/内存视图；跨实例（`ADR-front-multi-backend` D11.3 的同款前车之鉴）仍登记为已知限制 —— 交接的「确认」在跨实例下可能与 D9 的期望不一致。
3. **探针时机的副作用**：探针插件对本机**所有**会话生效（全局 `plugins/`）⇒ 已删除；日志留在 `/tmp/opencode/handoff/probe.log`（非入库物）。
