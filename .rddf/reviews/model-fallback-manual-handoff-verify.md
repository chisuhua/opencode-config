# 验收报告：model-fallback-manual-handoff（/handoff-save → /handoff-resume）

- **日期**：2026-12-20
- **change**：`openspec/changes/model-fallback-manual-handoff/`（本报告产出时仍在 `openspec/changes/` 下，随后归档）
- **实现提交**：`9fcba29`（21 files）· 演练回填 `b3902a2`（4 files）
- **判据来源（按优先级）**：用户本次要求（手动 save/resume 两个入口）→ `openspec/changes/model-fallback-manual-handoff/proposal.md` 的 `## 验收标准` AC1–AC6 → `.rddf/reviews/model-fallback-handoff-spec.md` §2.7 M1–M6 → `docs/adr/ADR-model-fallback-handoff-tier.md` V13–V17（D15 / D12②）。
- **路由判定**：`rdd-verifier` skill 前置不成立（无 `.rddf/state/iteration.json` / 非 rdd-builder 状态机路径）⇒ 走内置本地验收（1–5 步）。
- **已用轮次**：1 / 3（首次验收，0 次打回）
- **结论**：**PASS**（AC1–AC6 全部满足；无失败项；遗留清扫完成）

---

## 1. 验证顺序与证据

### ① 编译 / 静态检查

- `bun test tests/` 内含静态守卫族（`tests/config-guards.test.ts`、`tests/record-discipline.test.ts`、`tests/rollback-*.test.ts` 等）：通过（见 ②③）。
- `bash scripts/check-upstream-anchors.sh` ⇒ `RESULT: OK（31/31 个语义锚点全部命中）`（exit 0）。
- `openspec validate model-fallback-manual-handoff` ⇒ `Change 'model-fallback-manual-handoff' is valid`。
- `git diff --check` ⇒ 无输出（exit 0）。
- 实现文件无 `TODO` / `FIXME` / `console.log` / `debugger`（`grep -nE "TODO|FIXME|XXX|console\.log|debugger"` 于 `lib/handoff.ts` / `plugins/model-fallback.ts` / 两个 command / 两个测试文件 / `docs/model-fallback-usage.md` ⇒ 0 命中）；新增/涉及的测试文件无 `.skip`。

### ② 单元测试（聚焦 6 文件 + record-discipline）

```
$ bun test tests/handoff-core.test.ts tests/model-fallback-plugin.test.ts tests/config-guards.test.ts \
      tests/rollback-manifests.test.ts tests/rollback-registry.test.ts tests/role-policy-handoff.test.ts \
      tests/record-discipline.test.ts
 351 pass
 0 fail
Ran 351 tests across 7 files.
```

（此前未含 record-discipline 的 6 文件运行为 349 pass / 0 fail；`record-discipline.test.ts` 单跑 2 pass / 0 fail。）

### ③ 集成 / 端到端

- 全仓 `bun test tests/` 在**两笔提交的 commit-gate 验证**中均通过（`commit-gate` 对 `9fcba29` 与 `b3902a2` 均放行 ⇒ `bun test tests/` 全绿 + anchors 绿）。
- 提交后一次复跑（宿主 load average ≈ 19.25，单次耗时 598s）出现 2 例**环境性 flake**：
  - `(fail) AC10④：父篇 ADR 的 commit 必须是代码 commit 的祖先或同一 commit` —— 单独重跑 `bun test tests/config-guards.test.ts -t "AC10④"` ⇒ 4 pass / 0 fail；
  - `(fail) 活体：运行中宿主的 commit-gate 插件 > commit-gate 插件处于 active` —— 单独重跑 `bun test tests/commit-gate-doctor.test.ts` ⇒ 13 pass / 1 skip / 0 fail。
  - 二者均为负载/宿主重载窗口下的瞬态（前者本身注释即登记过负载假红，后者重试 3×1.5s 仍撞上重载窗口）；非本次改动引入。
- 插件层接线用例覆盖真实 `setup` 注册工具与 hook 路径（`tests/model-fallback-plugin.test.ts:516,566,687,771`）。

### ④ 边界与错误路径（逐条取证见 §2）

覆盖：无租约拒存、在途 marker 拒存、墓碑拒存、`role.json` / `pair.json` / claims 损坏 fail-closed、`work_root` 不符、目标会话带 `role_class` 或已有其它角色、租约归属不符、`--discard` 撤销与 `requireManualPending` 竞态、符号链接白名单拒、`session.model` 缺失、仅本会话自身 pending、坏 schema 材料不卡自动路径。

### ⑤ 遗留清扫复核

- 工作树（排除另一会话的未跟踪/未提交文件）：`git status --short` 无本次相关残留（本次文件均已入 `9fcba29` / `b3902a2`）。
- 无注释掉的代码块 / 临时调试日志 / 未替换 mock / 被 skip 的测试（grep 见 ①）。
- 登记面闭环：`docs/CHANGELOG.md` v2.116、`docs/model-fallback-usage.md` §4/§7、`docs/architecture/host-write-inventory.md` W7–W10、`.rddf/rollback/model-fallback.json`（重锚 + `last_drill` 回填）、`.rddf/rollback/registry.json`（两条目 `active`）、`docs/adr/ADR-model-fallback-handoff-tier.md` D15/D12②/V13–V17、`docs/adr/ADR-role-session-identity.md` D2、`.rddf/reviews/model-fallback-handoff-spec.md` §2.7/§4.3/§4.5。
- 外部遗留（非本 change，未动）：`/tmp/opencode/external-commit-observability.main-tree-backup-2026-12-20`（按用户裁决移出的另一会话主树副本）；主树里另一会话的 `.rddf/improvements/*` 修改与未跟踪 `.rddf/plans|reviews|state|wt`。

---

## 2. AC 逐条判定

| AC | 判定 | 证据 | 规格映射 |
|---|---|---|---|
| **AC1 保存零副作用** | PASS | `tests/handoff-core.test.ts:808`（`saveManualHandoff` 写 JSON 真源 `.md` 简报；claims/role/free-phase/墓碑均不变）；`tests/model-fallback-plugin.test.ts:516`（`handoff_save` 工具）；预检不过零写：`:835`（墓碑）/`:1176`（无租约）/`:1194`（在途 marker）/`:1204`（role.json 损坏） | §2.7 M1 |
| **AC2 接管成立与可重入** | PASS | `tests/handoff-core.test.ts:957`（分区继承 `current_role`+`handoff_from`+`handoff_depth`、claims 改指、`claim_gen+1`、墓碑、删收尾态、回填 `to_session`）；`tests/model-fallback-plugin.test.ts:566`（工具层接管 + `already-resumed` 幂等）；恢复分支与无关旧会话负例见 `tests/handoff-core.test.ts` 接管 describe 内（`ownsRole && (to_session===to ‖ handoff_from===from)` 判据） | §2.7 M2 |
| **AC3 接管预检零写** | PASS | `tests/handoff-core.test.ts` 接管 describe 的负例组：材料缺失/非 manual/已交接他人/`work_root` 不符（`:1216`）/目标带 `role_class` 或其它角色/租约归属不符（`:1176`附近）/墓碑存在；`tests/model-fallback-plugin.test.ts:687`（pair.json 不可读 ⇒ 两工具均拒）、`:704`（target role.json 损坏 ⇒ 拒且不改写） | §2.7 M3 |
| **AC4 手动优先** | PASS | `tests/handoff-core.test.ts:1159`（自动路径让位 `stage=manual-pending`，零写，删收尾态）；`:1280`（`create` 期间 marker TTL 过期被手动材料覆盖 ⇒ 回填前锁内复检让位 + 补偿：claims 仍指向旧会话 / 无墓碑 / 无新分区 / `attempts=1` / `holder=null`）；`:1376`（`requireManualPending` 拒提交）；`tests/model-fallback-plugin.test.ts:546`（进 free 档不冻结不注入）；`:698`（已冻结 ⇒ 让位释放） | §2.7 M4 |
| **AC5 权限与 fail-closed / 白名单** | PASS | `tests/config-guards.test.ts:1963`（两工具 = `ask`；配置 `opencode.jsonc.opencode-go:123-124`）；`tests/model-fallback-plugin.test.ts:771`（symlink 拒）、`:653`（`.env` / `/etc/passwd` / 穿越 / 非白名单后缀拒）；`tests/model-fallback-plugin.test.ts:600`（`dry_run`/`semantic_only`/`.md` 零写）；`:687`（pair.json）、`tests/handoff-core.test.ts:1309`（`commitHandoffOwnership` 锁内 role.json 损坏 ⇒ `stage=role-file` 零写） | §2.7 M5 |
| **AC6 登记面** | PASS | `docs/adr/ADR-model-fallback-handoff-tier.md` D15/D12②/V13–V17；`docs/adr/ADR-role-session-identity.md:63`；规格 §2.7/§4.3/§4.5；`docs/model-fallback-usage.md` §4/§7；`docs/architecture/host-write-inventory.md` W7–W10；`.rddf/rollback/model-fallback.json`（`last_drill` 回填 `sha=9fcba29…`、`content_hash` 校验 True）+ `registry.json` 两条目 `active`；演练 `bun scripts/rollback-drill.ts .rddf/rollback/model-fallback.json` ⇒ **PASS: model-fallback 回滚后验证全绿（bun test tests/）**；`tests/rollback-manifests.test.ts` + `tests/rollback-registry.test.ts` 绿 | §2.7 M6 |

---

## 3. 失败项与路由

无失败项。无需回 build / planner。

## 4. 后续（归档后）

- `openspec archive model-fallback-manual-handoff` ⇒ `openspec/changes/archive/2026-12-20-model-fallback-manual-handoff/`。
- 归档后同步 `docs/adr/ADR-model-fallback-handoff-tier.md` 的关联 change 指针为归档路径（`docs/CHANGELOG.md` 属历史记录、不在 C5 指针面，保留原文）。
