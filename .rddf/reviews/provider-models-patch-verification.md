# provider.commandcode.models 补丁 —— 复核结论（Task 1）

> 对应 handoff Task 1：「排查并完成 opencode provider.commandcode.models 补丁：确认本地 opencode v2.4.1 对 providers.commandcode.models 的合并/字段要求（package/settings/baseURL 或 deprecated provider 兼容），或定位为何 opencode models --standalone 不显示新增模型；失败则从 /tmp/opencode/opencode.pre-provider.jsonc 回退该试验块并记录结论」。
>
> **结论一句话：补丁成功，不需要回退**；前序会话的「实验未成功」结论**基于错误的探针**。

## 1. 复核的问题

前序会话（`ses_d57c52018ffeBBDpUEMpNryK4U`）在 `opencode.jsonc.opencode-go` 插入 `providers.commandcode.models` 块（三个 CommandCode 免费模型），随后记录：

> 「但 `opencode models --standalone` 仍只显示 commandcode/stealth/glyph-cluster:free（实验未成功，需继续排查 opencode config/provider 合并或需补充 package/settings/其他字段）」

⇒ 隐含结论：**本地 `providers.<id>.models` 不进入模型目录** ⇒ 补丁无效。

## 2. 方法与证据

### 2.1 配置解析侧：**不是**问题

`opencode debug config --standalone` 的解析结果里，`providers.commandcode.models` 三个定义**原样在**（键、`name` / `limit` / `capabilities` 全部保留）⇒ **配置解析没有丢弃它们**。同时 `opencode debug config --standalone` 的配置来源只有一份：`/home/ubuntu/.config/opencode/opencode.jsonc`（它是指向 `opencode.jsonc.opencode-go` 的符号链接 ⇒ **实验块就是生效的真源**，不存在「读的是另一个文件」）。

### 2.2 官方 schema 核对：**不是**问题

对照 `https://opencode.ai/config.json`（V2 官方 schema）：

- `providers.<id>` 的形状 = `Config.ProviderEncoded`，其 `models` 的值 = `Config.ModelEncoded`；
- `Config.ModelEncoded.capabilities` = `Config.Model.Capabilities`（`tools` / `freeform` / `input` / `output` / `temperature` / `reasoning.supported` …）⇒ 本批的 `{"tools":true,"temperature":true,"reasoning":{"supported":false}}` 与 `{"…","input":["text","image"], …}` **形状合法**；
- `Config.ModelEncoded.limit` = `{context, input, output}`（无必填）⇒ 本批的 `limit` 合法；
- `package` / `settings` 缺省：官方 Providers 文档明写「Custom providers without one (and no `canonical`) use `@opencode/ai/providers/openai-compatible`」，而 `commandcode` 本身在 models.dev 目录内 ⇒ 其 npm / baseURL 仍取目录值。

⇒ **字段要求满足，无需补 `package` / `settings`。**

### 2.3 关键差异：**探针选错了通道**

| 通道 | 目录条数 | 含三个新模型？ | 含 `kimi-code` / `minimax-cn-openai` / `openstarry`？ |
|---|---|---|---|
| `opencode models`（常驻服务 = **真正跑会话的那个**） | 380 | **是**（3/3） | **是** |
| `opencode models --standalone` | 495 | **否** | **否** |

⇒ 两个列表的差集**双向**都非空：

- 服务侧独有 = 三个新模型 + `kimi-code/k3-256k` + `kimi-code/k3.1-pro` + `kimi-code/k3.2-flash` + `kimi-code/kimi-for-coding` + `minimax-cn-openai/MiniMax-M3.1-Flash`；
- `--standalone` 侧独有 = 123 条上游新模型（`opencode/*` 等）⇒ **服务的 models.dev 目录是旧快照，standalone 是新鲜目录**。

**决定性反证**：`minimax-cn-openai` / `kimi-code` / `openstarry` **都不在 models.dev 目录里**（逐个查 `https://models.dev/api.json`：`present: false`），却**只出现在服务侧清单** ⇒

> **`opencode models --standalone` 只列 models.dev 目录（不含本地声明的 provider 模型）；常驻服务 = models.dev 目录 + 本地 `providers.*.models`。**

⇒ 前序会话的探针选错了通道 ⇒ 「实验未成功」是**假阴性**。

### 2.4 实跑可用性（`scripts/probe-models.sh`，强制一次工具调用的两轮链路）

```
OK  commandcode/recursive/flint-v1.1:free        tools=1 bad_args=0
OK  commandcode/reflection/beam-contributor:free  tools=1 bad_args=0
OK  commandcode/stealth/crux-alpha:free           tools=1 bad_args=0
OK  opencode-go/iceman-contributor-free           tools=2 bad_args=0   ← HEAD 的 explore/librarian 模型
OK  commandcode/stealth/glyph-cluster:free        tools=3 bad_args=0
```

⇒ **5/5 可用，0 额度 / 0 能力失败**（单轮「只回复 OK」会漏掉「第 2 轮才撞额度」的形态，故用带工具调用的探针）。

### 2.5 仓库判据改判

`bun scripts/model-catalog-check.ts --mode live`（走 `opencode models` = 服务通道）⇒ **PASS：17 引用 / 0 死 id**（前序记录为「4 个死 id」，那是 providers 块尚未加入时的状态）。

## 3. 结论

1. **补丁成功**：三个模型已注册、可解析、可实跑 ⇒ **不触发回退**（`/tmp/opencode/opencode.pre-provider.jsonc` 保留不动，作为本批前的备份）。
2. **字段要求**：`providers.<id>.models` 的键即 OpenCode 模型 id；`modelID` 才是发给 provider 的 id（未用 ⇒ 键即 id，与上游 `commandcode` 的 id 形态 `stealth/glyph-cluster:free` 一致，含 `/` 合法）；`capabilities` / `limit` 形状按 V2 官方 schema；`package` / `settings` 缺省时由 models.dev 目录补齐。
3. **B2 决策（用户 2026-12-25 裁决）**：保留 providers 块；**explore / librarian 主模型回 HEAD**（`opencode-go/iceman-contributor-free` 实测仍可用）；**free 池 5 → 8**（追加三个 commandcode 免费模型）。
4. **运维口径（新增，写入本仓避免复发）**：**核验模型 id 存活必须用 `opencode models`（服务通道），不要用 `--standalone`** —— 后者不含本地 `providers.*.models` ⇒ 会对本地声明的模型产生**假阴性**。`scripts/model-catalog-check.ts` 已用服务通道（`fetchCatalog` 跑 `opencode models`）⇒ 无需改；但**任何手工排查**都须知此口径。

## 4. 残留 / 移交

- `providers.commandcode.models` 属**治理面**（`~/.config/opencode/opencode.jsonc.*`）⇒ 本批按治理面流程走 oracle → critic（留档 `.rddf/reviews/model-free-pool-expansion-governance-review.md`）。
- `lib/front-contract.ts` 的**机制归属**（已成 `lib/delegate-async.ts` / `lib/build-adapter.ts` 共同依赖的共享核心模块）需在 D12 收口批（Task 7）由 architect 落 ADR 记录 —— 见 `.rddf/rollback/front-user-interface-boundary.json` 的 notes。
