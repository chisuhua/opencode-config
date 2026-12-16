# 审稿记录：role.json / role-claims.json 只读命令 allow 补齐（2026-12-16）

范围：`opencode.jsonc.opencode-go`（`opencode.jsonc` 符号链接指向它）的 `build.permission.shell` + `tests/config-guards.test.ts` 对应守卫断言。纯权限白名单与守卫改动，不改实现代码。

## 0. 意图

交接后无人值守的接手会话读取 `role.json` / `role-claims.json` 时，`ls` / `stat` / `wc` / `grep` / `rg` 等非 `cat|head|tail` 只读命令会命中 `*role*.json*: ask`；宿主 permission ask 为 `Deferred.await`（无超时）且无人点同意 ⇒ turn 永久挂起。修复：补齐只读命令显式 `allow`（保留 ask 写保护不弱化），并封 `rg --pre` 命令执行旁路。

## 1. oracle 第 1 轮（`审查域: 治理面`）—— `治理面判定: BLOCK`

| # | BLOCKER | 处置 |
|---|---|---|
| B1 | `rg *role.json*` / `rg *role-claims.json*` allow 同时放行 `rg --pre <cmd>` 任意命令执行（`rg --pre` 以 `sh -c` 执行子命令） | **已修**：块末尾追加 `"rg *--pre*": "ask"`（位于两条 rg 只读 allow 之后，按 last-match-wins 覆盖 `--pre` / `--pre=` 形态；正常只读 `rg` 不受影响） |
| B2 | 守卫缺判别力：只查键存在，未查 key 顺序、未封写/执行形态 allow 例外蠕变 | **已修**：`tests/config-guards.test.ts` 扩 16 条只读 allow 断言 + 顺序断言（allow index > 对应 ask index）+ `rg *--pre*` 为 ask 且排在 rg 只读 allow 之后 + `effectiveLevel` last-match-wins 求值器对 6 条写/执行命令串断言最终档位为 `ask`（echo > / sed -i / python3 -c / tee / rg --pre / rg --pre=） |

非阻断处置：在测试注释登记 `role-claims.json` 的 `>` 重定向写盘随本批进入 D5① 已知残余（保留放行，`cat` 排查确需）；文档/其他变体已核无需扩改（`docs/MULTI-AGENT-DESIGN.md` 未硬编码只读清单；`capability:build` 投影仍为 `shell: allow-ask-and-deny`）。

## 2. oracle 第 2 轮复审（只验 BLOCKER 闭合）—— `治理面判定: PASS`

- B1 闭合：`rg --pre` 后置 ask 生效，正常只读 `rg <pattern> …/role.json` 仍 allow。
- B2 闭合：顺序断言 + 6 条负例探针构造正确；残余已登记。
- 可选未采纳：可补 1 条正例 `effectiveLevel("rg current_role .rddf/state/role.json") === "allow"`（非必需，未改，记录后续）。

## 3. critic —— 未启用（原因：quota）

`subagent(critic)` 调用返回 `Free usage limit reached`（额度不可用）。按主会话降级规则：不重试、不换模型重试；以治理面降级自检清单逐条代替，并在响应首行注明。

### 治理面降级自检清单（逐条结论）

1. 与 3 条不变式（团队自足 / 不伪造前置条件 / 不代 workflow 推阶段）冲突？**否** —— 仅补既有权限白名单只读项与守卫断言。
2. 与角色列表权限边界矛盾？**否** —— 只改 `build` 的 shell 只读 allow；`*role.json*` / `*role-claims.json*` ask 写保护与 edit ask 原样保留；未改任何角色写集。
3. 引入第二套判定标准？**否** —— 沿用既有 `*role*.json*: ask` + 只读 `allow` 机制与宿主 last-match-wins 语义；守卫直接读 `opencode.jsonc` 真源。
4. 触发条件可客观判定？**是** —— 改 `opencode.jsonc.opencode-go` 的 `build.permission.shell` 与 `tests/config-guards.test.ts` 的 ask 档断言块（可点数）。
5. 不可用降级路径 + 落盘载体？**有** —— 本报告 + 当回合响应首行注明；oracle 已两轮审（BLOCK → PASS）。
6. 预算冲突？**否** —— oracle 1 轮 + 1 次复审（BLOCKER 闭合）；critic 调用失败未产生判定、不计入评审轮次；未超任何上限。

## 4. 已知残余 / 后续

- `python3 -c` / `node -e` 等解释器读 `role.json` / `role-claims.json` 仍走 `ask`（可写可执行，不能给 allow）⇒ 结构性候选（无人值守遇 ask 挂死无告警）另立 change。
- `cat/head/tail/ls/stat/wc/grep/rg *role-claims.json*` 使 shell 重定向写 `role-claims.json` 进入 D5① 既有残余（已登记于测试注释）。
- 可选：补 `effectiveLevel` 正例；按惯例可在 `docs/CHANGELOG.md` 补一条（未做，避免扩大审批面）。

## 5. 验证

- `bun test tests/config-guards.test.ts`：170 pass / 0 fail。
- `bun test tests/`：1813 pass / 1 skip / 0 fail。
- `bash scripts/check-upstream-anchors.sh`：OK（31/31）。
- 遗留清扫（本批范围）：改动内无 TODO / 注释掉代码 / 临时日志 / 被 skip 测试 / 未替换 mock。
