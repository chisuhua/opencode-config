# AGENTS.md — 所有会话生效

请用中文输出, 要求简洁且准确。

## 临时目录

临时文件、scratch 脚本、调试输出写到 `/tmp/opencode/<name>`。
**不要用 `/tmp`** —— OpenCode 默认拒绝通用系统临时目录,会导致读写失败。

---

## Build Agent 角色矩阵

**本矩阵只属于 build agent**，已移到 `prompts/build.md` 的「角色矩阵」段。

原因：AGENTS.md 会注入**所有** agent 的上下文。矩阵放在这里时，explore / librarian / oracle / metis / general / critic / context-builder 也会读到「每回合必须输出开场报告」的要求 —— 与它们各自 prompt 里「只输出固定小节、不要开场白」直接冲突，输出结构会不稳。

- **build agent** → 读 `prompts/build.md` 的「角色矩阵」段并遵守
- **其它 agent** → **完全忽略**一切角色相关内容（开场报告格式、角色切换、越权处理）

---

## 代码图谱工具：codebase-memory-mcp

> 本节只放**中性工具参考**（工具名 / 用法 / 权限 / 新鲜度）—— **只陈述工具事实，
> 不规定某 agent 该用哪个工具、也不规定搜索该派给谁**（各 agent 的职责与委派规则
> 以各自 prompt 为准：如 `librarian` 的「本地代码搜索 MUST 委派 explore」优先于本节）。

> ⚠️ **旧的 `code-review-graph` 工具名一律作废** —— MCP server 已换成 `codebase-memory-mcp`
> （配置见 `~/.config/opencode/opencode.jsonc` 的 `mcp` 段；版本以该段或 `--version` 为准）。
> 旧名 `semantic_search_nodes` / `get_impact_radius` / `get_review_context` /
> `get_affected_flows` / `get_architecture_overview` / `list_communities` / `refactor_tool`
> **全部不存在**；`query_graph` 虽同名，但它是 **Cypher**（不是 `pattern="tests_for"`）。
> ⚠️ **`code-review-graph` 这个 CLI 仍在用**（Python 包 `code_review_graph`）—— 某些仓的
> `.git/hooks/pre-commit` 靠它 ⇒ 与本 MCP 是**两个东西**，别一起删。

**何时用图谱**（**条件句**，不是「无条件优先」）：

- **适用**：任务对象是**本地代码**（定义在哪 / 谁调用 / 影响面 / 整体结构），且
  `list_projects` 能看到当前项目（= 已索引）⇒ ⇒ ⚠️ 若**自身 prompt 已规定搜索归属**
  （如 `librarian` 的「本地代码搜索 MUST 委派 explore」）⇒ **沿用 prompt**，本节不改它。
- **不适用 ⇒ 直接用 Grep/Glob/Read**：外部库 / 上游源码调研（图谱只索引本地 project）·
  治理面配置审查（图谱不索引 `~/.config/opencode/`）· 只做材料搬运（`context-builder` 的
  「只搬运、不推断」边界不因本节改变）· 项目从未索引。
- ⚠️ **图谱偏旧 ≠ 空结果**：索引跟随 git 提交更新；若 `index_status` 的 `head_sha` 落后于
  HEAD ⇒ 以 Grep/Glob/Read 为准 ⇒ **在产出里标注「图谱可能偏旧」**（有没有用户通道由各
  agent 自己的 prompt 决定 —— 只读 subagent 只回调用方，不要去找用户）。

| 想知道 | 用这个 |
|--------|--------|
| 「X 在哪定义 / 有哪些同名符号」 | `search_graph`（BM25 + camelCase 拆分 + 结构加权；`name_pattern` / `qn_pattern` / `file_pattern` / `label` / `include_connected` 过滤；`offset`+`limit` 翻页）|
| 「含某段文本的代码在哪」 | `search_code`（grep 后用图增强：命中归并到所在函数，按定义/被调用/测试排序；`regex` / `path_filter` / `file_pattern`）|
| 「谁调用了 X / X 调用了谁 / 影响面」 | `trace_path`（`direction=inbound\|outbound\|both`、`mode=calls\|data_flow\|cross_service`、`depth`、`risk_labels`、`include_tests`）|
| 「读 X 的源码」 | `get_code_snippet`（传 `search_graph` 返回的 `qualified_name`；**短名也可**（歧义时返回候选）；`include_neighbors` 带邻居上下文）|
| 「整体结构 / 热点 / 入口点 / 模块聚类」 | `get_architecture`（`aspects=[structure, dependencies, entry_points, hotspots, clusters, layers, boundaries, packages]`；`clusters` = Leiden 社区检测）|
| 「多跳 / 聚合 / 跨层查询」 | `query_graph`（**Cypher**；节点标签 `Function`/`Class`/`Method`/`Field`/`Section`/`File`/`Module`/`Variable`，边 `CALLS`/`USAGE`/`DEFINES`/`TESTS`/`IMPORTS`/`INHERITS`/`WRITES`）⚠️ **必须显式写节点 label 且显式写边类型** —— 不写 label 只采样约 30 个节点，写边类型才不返回空。可用 `get_graph_schema` 查标签/边清单 |
| 「这次改动的影响面」 | `detect_changes`（`project` 必填 + `since=<ref>` 或 `base_branch`、`scope`、`depth`）|
| 「图谱新不新鲜 / 有哪些项目」 | `index_status` / `list_projects` |

⚠️ **权限**：`codebase-memory-mcp_*` 全局默认 **deny**，仅 10 个只读工具 allow
（即上表用到的那些 + `get_graph_schema`）。写类工具（`index_repository` / `ingest_traces` /
`manage_adr` / `delete_project`）：**`build` / `plan` / `front` = `ask`（需用户批准）**；
**其它 agent = `deny`（调不到 ⇒ 请用户执行）**。


---

## 重任务走 ECI 沙箱

本容器 4C/16G（常驻 ~10 会话）。**耗 CPU/内存的动作不在本容器直接跑**，改用 ECI 沙箱（独立规格、用完销毁）。
**当前为 P1 prompt-only**：无 `heavy-gate` 门控插件 ⇒ 不会出现 `heavy-gate:` 拒判；本地构建始终受 `build-gate` 约束。

```bash
$HOME/.config/opencode/scripts/eci-run.sh --mount-nas --workdir <cwd> -- <cmd argv...>
# 含 && / ; / 管道 / 重定向等复合 shell 语法（要 shell 解释整串）⇒ 单引号整串：
#   $HOME/.config/opencode/scripts/eci-run.sh --mount-nas --workdir <cwd> -- bash -lc '<整串命令>'
```

- **先判可达性**：目标路径**不在** 4 个 NAS 前缀（`/workspace/project`、`/home/ubuntu`、`/workspace/main`、`/workspace/low`）内，或依赖本容器本地盘 / 状态 / `/tmp` 中间件 ⇒ **一律留本地**（即使预计 >60s）。满足可达性且不在白名单时，才按下列判据外派。
- **判据**（命中任一 ⇒ 走沙箱）：`cmake --build` / `make` / `gmake` / `ninja` / `cargo build|test` / `ctest` 的**高置信重并行**（裸 `ninja`、裸 `cargo build|test`、`-jN (N>1)`、无界 `-j`、Ninja generator 的 `cmake --build`）；或预计 >60s / ≥2 核持续 / >2 GiB 内存 / 全量测试 / 训练 / 打包大目录。
- **留本地白名单**：`grep`/读文件、`git` 操作、单文件 lint、单测（<10s）、交互 TTY、依赖本容器本地盘/状态（opencode 自身、`/tmp` 中间件）。
- 沙箱内并发写 `-j$(nproc)` 起，重 C++ 模板/链接按远端内存下调；沙箱默认 `--cpu 4 --mem 8`、超时 3600s（`RDDF_HEAVY_CPU` / `RDDF_HEAVY_MEM` / `RDDF_HEAVY_TIMEOUT` 可调）；重链接内存吃紧 ⇒ 降 `-j` 或加 `--mem`。
- **同一 NAS 构建目录同一时刻只跑一个沙箱**（多会话并行时用各自独立的 build 子目录）—— 沙箱不参与本容器 build token 限流。
- 本容器本地构建仍须走 build-budget token。`HEAVY_LOCAL=1` 是**有界兜底**（仅远端基建失败 / 已确认非 NAS 路径）；P1 无门控插件 ⇒ 它不豁免 build-budget。
- `eci-run.sh` 退 **125**（`heavy-run: infra-error …`）= 外派通道不可用 ⇒ **（仅构建/实现执行角色）** 回本地按 build-budget token（或 `-j1`）+ `nice -n 10` 构建并在结果里注明外派不可用原因；不要反复重试起沙箱。**verifier 不适用本条**：verifier 遇 125 按 §verifier 产出契约直接判 `blocked`、不做本地/远端对照。
- 退出码（wrapper 保留码，stderr **首行**签名）：124 超时（`heavy-run: timeout`，含 SIGTERM/INT 取消）· 125 基建错误（`heavy-run: infra-error …`）· 126 清理失败（`heavy-run: cleanup-error …`）；业务自退 124/125/126（stderr 首行是 `eci-run-note:` 或空，**无** `heavy-run:` 签名）⇒ 按业务退出码透传。
- 本规则只改变已获准执行任务的运行位置，**不授予只读角色构建权限**。
- `--mount-nas` 以 RW 挂 4 个 NAS（含 `/home/ubuntu` 凭据与工作区）⇒ **非隔离沙箱**，仅用于可信项目构建。

<!-- heavy-offload:projection
script: $HOME/.config/opencode/scripts/eci-run.sh
token: $HOME/.config/opencode/scripts/eci-run.sh --mount-nas --workdir <cwd> -- <cmd argv...>
compound: 含 && / ; / 管道 / 重定向 ⇒ --workdir <cwd> -- bash -lc '<整串命令>'（单条 argv 才直接 -- <argv...>）
bypass: HEAVY_LOCAL=1 (同段前缀；有界：仅远端基建失败 / 已确认非 NAS 路径 —— P1 无门控，仅 build token 生效)
entries: cmake --build, make, gmake, ninja, cargo build|test, ctest
scale: >60s | >=2 cores sustained | >2 GiB mem | full test suite / training / large-dir archive
nas-prefixes: /workspace/project, /home/ubuntu, /workspace/main, /workspace/low
resources: 默认 --cpu 4 --mem 8 / 超时 3600s（RDDF_HEAVY_CPU / RDDF_HEAVY_MEM / RDDF_HEAVY_TIMEOUT 可调）
-->
