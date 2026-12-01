# 上游证据快照 —— `edit`/`write` 的路径别名键为何在到达门控前消失

> 判据真源：improvement `role-gate-edit-tool-contract-drift`（**已批准·待实施**，2026-12-01）的 §Why。
> 决策真源：`docs/adr/ADR-role-aware-permissions.md` **D2**（门控面）/ **D5**（免宣称清单）。
> ⚠ **本文件不是 grep 锚点** —— 行为语义（`delete next[key]` 的触发条件）用 ERE 钉住极易误报/恒绿
>   ⇒ 改用「**独立证据快照 + 人工复核清单**」；可机判的部分只保留**稳定**的事实（schema 形状 / 工具名）。
> 复现命令的**基准** = `/workspace/main/opencode`（本机跑着的 opencode 就是从这份源码构建的）。
> ⚠ **本文件的所有行号引用都只对上游 `HEAD = 9cd59d91e3`（2026-11-30 实测）成立** ——
>   本仓口径是「文档不得把行号当契约」（`docs/adr/ADR-plan-synthesis-offload.md`）⇒ 行号只作定位提示，
>   **判据是行为**（§2 的复核清单按行为判定，不按行号）。

## 1. 证据（每条含复现命令）

### E1 宿主的 `edit`/`write` input schema 是**闭合**的

```
cd /workspace/main/opencode/packages/core
bun -e 'import {Schema} from "effect"; import * as E from "./src/tool/plugin/edit.ts";
  console.log(JSON.stringify(Schema.toJsonSchemaDocument(E.Input,{onExcessProperty:"error"}).schema))'
```

⇒ `properties = {path, oldString, newString, replaceAll}` · `required = [path, oldString, newString]` ·
**`additionalProperties: false`**（来源：`packages/core/src/tool/plugin/edit.ts:23-33`；
生成路径：`packages/core/src/tool/runtime.ts:169-174`）。

### E2 核心插件 `tool-input-repair` 会**删掉未声明的键**

`packages/core/src/plugin/tool-input-repair.ts`：

- `:41-67` 挂在**同一个** `execute.before` 上，`event.input = repair(event.input, schema, schema, 0)`；
- `:168-172` `repairObject`：`!declared && schema.additionalProperties === false` ⇒ **`delete next[key]`**（`:170`）。

⇒ 形如 `file_path` / `filePath` / `file` 的**路径别名键在到达本仓门控前已被删除**。

### E3 hook 按**注册顺序**串行 ⇒ 核心插件先跑

`packages/core/src/plugin/hooks.ts:89` 的 `trigger` 遍历 `callbacks`（注册序）；
`tool-input-repair` 是 core 插件，`plugins/role-gate.ts` 是用户插件 ⇒ **repair 先、role-gate 后**。

### E4 现场记录（三仓 6 会话 · 2026-11-24 → 11-30）

```
sqlite3 ~/.local/share/opencode/opencode.db \
  "SELECT json_extract(data,'\$.state.input'), json_extract(data,'\$.state.error.message')
   FROM session_part
   WHERE type='tool' AND data LIKE '%参数解析目标路径%';"
```

⇒ 失败调用的 `input` 键是 `file_path` / `filePath` / `file`（**成功调用一律 `path`**）；
payload 仅 ~250–300 字节 ⇒ **与参数体大小、字符内容无关**。

## 2. 人工复核清单（**上游升级后必跑** —— 语义变了就改本文件 + 重新评估 D5）

| # | 检查 | 期望 | 不符时 |
|---|---|---|---|
| 1 | E1 的命令 | 输出含 `"additionalProperties": false` | schema 变开放 ⇒ **删键机制消失** ⇒ 重新评估「别名键被删」结论与 D5 登记 |
| 2 | `grep -n "delete next\[key\]" packages/core/src/plugin/tool-input-repair.ts` | 命中 | 修复行为被改 ⇒ 重跑 E4 并更新结论 |
| 3 | `grep -n "for (const entry of callbacks" packages/core/src/plugin/hooks.ts` | 命中（按注册序遍历） | 顺序语义变了 ⇒ **role-gate 可能先跑** ⇒ 结论反转（此时别名键**不会**被删） |
| 4 | E4 的命令 | 仍有失败样本 | 若查无失败 ⇒ 说明问题面已变（可能上游已归一别名）⇒ 关闭 D5⑦/D5⑧ 的登记理由需重写 |

## 3. 与 `--require-src` 的关系

`scripts/check-upstream-anchors.sh` 的**默认**口径：上游源码缺失 ⇒ **SKIP 退 0**（CI 通常没有上游源码，
强制失败会让门禁恒红）。**需要「缺仓即不算一致」的判定面**（本清单的复核、跨仓登记）显式加
`--require-src` ⇒ 退 **3（ENV）**。

```bash
bash scripts/check-upstream-anchors.sh --require-src    # 缺仓 ⇒ rc=3（不算一致）
```
