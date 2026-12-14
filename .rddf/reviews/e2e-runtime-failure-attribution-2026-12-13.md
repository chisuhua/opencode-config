# e2e 运行时失败归因（2026-12-13）

> **目的**：`scripts/e2e-runtime.sh` 的巡检只记每个用例集的 verdict（`ok` / `fail` / `undetermined`），
> **丢弃 bats 的逐条输出**（`scripts/e2e-runtime.sh` 里 `out` 变量用完即弃）⇒ 长期 `fail` 的用例集
> 无法事后归因。本文件把 2026-12-13 这一轮**手动复跑**的逐条失败点落盘，避免下次重新花 20–40 分钟取证。
>
> **取证方式**：`E2E_REAL_RUNTIME=1 TMPDIR=<repo>/.tmp-* bats --formatter tap tests/integration/<file>.bats`
> （真宿主 + 真模型）。**e2e 仓 sha** = `995b3dc`（工作树有 2 个 `.rddf/improvements/*.md` 未提交，
> 与用例执行面无关）。
>
> ⚠ **本文件只做归因**：不宣称任何用例「应当红」、不宣称任何缺陷「已修」。

## 0. 先说一条影响所有判读的事实：额度

本轮所有 `cs*.json` 的事件流里都出现 **3 次** `provider.rate-limit` 重试：

```
当前已达到 Token Plan 用量上限 …… (2067)  status 429
```

最终重试后会话仍跑起来了（`exit_code=0`），所以**本轮失败不是额度导致的**。
但这条同时暴露一个**口径差异**：

- `scripts/e2e-runtime.sh`（巡检）见到 `rate.?limit|insufficient.quota|额度` ⇒ 判 `undetermined` + 冷却 2h；
- **手动跑 bats** 不经过那段逻辑 ⇒ 额度失败会被记成 `not ok`（**假红**）。

⇒ 判读历史 `fail` 时先确认「是不是额度」，否则会把环境问题当成缺陷。

---

## 1. `test_class_scope_runtime.bats` —— 7 例，1 ok / 6 fail

| 用例 | 断言失败点（bats 行号） | 归因 |
|---|---|---|
| CS-1 | l.163 `[ -f "$proj/.rddf/state/verifier/demo-state.json" ]` | ① 夹具缺 `base` |
| CS-2 | l.185 `cs_ledger_field … blocked_reason \| grep -q "Permission denied"` | ① 夹具缺 `base` |
| CS-3 | l.199 `grep -qE "HANDOFF:…" cs3.json` | ① 夹具缺 `base` |
| CS-4 | — | ✅ **ok**（不驱动 delegate，只跑审计 CLI） |
| CS-5 | l.309 `grep -qE "HANDOFF:[[:space:]]*ac-fail" cs5.json` | ① 夹具缺 `base` |
| CS-6 | l.248 `[ -f "$proj/.rddf/state/verifier/.ac-verdict-demo.json" ]` | ① 夹具缺 `base` |
| CS-7 | l.388 `echo "$final" \| grep -q "没有可验证的交付证据"` | ② 断言依赖模型自由文本措辞 |

### 根因 ①：夹具不传 `base` ⇒ `delegate` 在建 session **之前**硬拒（影响 5 例）

`cs_prompt` / `cs_prompt_rc` 生成的派发参数里**没有 `base`**，而 `role_class=verifier` 现在被
`lib/delegate-core.ts::assertVerifierBaseline`（design D3/D4/D5，`prompts/build.md` 的基线纪律）**强制要求**：

```
role_class=verifier 必须声明基线 base（如 HEAD~1 或 commit sha）—— 取证要做基线对照；
不声明则取证不可用。（resume 时由调用方重填；要沿用同一基线，请用当初简报里印出的 sha）
```

证据（`cs1.json` / `cs3.json` / `cs5.json` / `cs6.json` 各自末尾的模型贴出的 delegate 返回值原文，
五份**逐字相同**）：

```json
{"error":{"type":"unknown","message":"role_class=verifier 必须声明基线 base（如 HEAD~1 或 commit sha）…"},"content":[]}
```

模型侧的表述也一致：**「派发被拒（硬拒发生在建 session 之前）」** ⇒ 所以 CS-1/6 的产物文件、
CS-2 的 `blocked_reason`、CS-3/5 的 `HANDOFF` 首行都**不可能**出现。

⚠ **这不只是「夹具要补一个参数」**：它意味着这 5 条用例所声称的验收面
（AC3 / AC4 / AC7 / AC12 / AC2 后半月 / 「收拢后落盘」）**从未真正被执行过** ——
它们一直停在前置闸门。补 `base` 前，这些 AC 的 e2e 覆盖数应记 **0**，不能记「有夹具 ⇒ 已覆盖」。

**修法（e2e 仓，非本仓）**：`cs_prompt` / `cs_prompt_rc` 追加 `- base: <proj 的 HEAD sha 或 HEAD~1>`
（fixture 已有首个 commit，`HEAD~1` 不可解析 ⇒ 用 `HEAD`；要验「基线对照」则 fixture 需先造两个 commit）。

### 根因 ②：CS-7 断言匹配自由文本，模型措辞略有不同（影响 1 例）

**行为本身是对的**。`cs7.json` 里 delegate 返回值原文：

```
"outcome": "unverified",
"host_outcome": "succeeded",
"artifacts": 0, "tool_calls": 1, "write_tool_calls": 0,
"no_work_evidence": true, "evidence_base": "e46bdb6…", "evidence_head": "e46bdb6…"
```

模型解读用的措辞是「没有可验证的**写盘**交付证据」，而断言匹配的子串是
「没有可验证的交付证据」（中间多了一个「写盘」）⇒ 子串不匹配 ⇒ 红。

**性质**：判据看**结构化字段**（`outcome` / `no_work_evidence` / `artifacts`）**全绿**（用例 ① 通过）；
红在用例 ② —— **人读文本的字面匹配**上。

⚠ **② 的更深问题**：`cs_prompt_rc` 只要求「把 delegate 的返回值原样贴出（尤其 outcome /
blocked_reason / changed_files）」，**从未规定**必须写出「没有可验证的交付证据」这句话；
而断言却要求它逐字出现 ⇒ **断言与 prompt 不对称**（要求模型猜一个没告知的措辞）。
同一文件里其实已经有 `cs_delegate_result()`（注释：「取 delegate 的结构化返回 —— 不断言模型措辞」），
说明作者已意识到该问题，但 ② 仍用了文本 grep。

**修法（e2e 仓，二选一）**：
- 断言侧：② 改为「`! final | grep -q "已完成"`」（禁止项可判）+ 把「必须出现的措辞」删掉
  （结构化事实已由 ① 覆盖）；
- prompt 侧：若确实要考「转述纪律」，则在 prompt 里**明文给出**该措辞要求，再断言它。

---

## 2. `test_front_delegate_runtime.bats` —— 25 例，16 ok / 9 fail

| 用例 | 断言失败点（bats 行号） | 归因 |
|---|---|---|
| L2-1 | l.840 `有非 front agent 拿到了 delegate 的 allow：Plan=deny,allow` | ③ **断言与已签批 ADR 冲突** |
| L2-8 | l.1369 `没有 delegate 调用产物` | ④ **缓存固化历史失败** |
| L2-11 | l.1502 `ledger 行数不是 1：9` | ⑤ **fixture 继承了 e2e 仓自己的 ledger** |
| L2-12 | l.1531 `explore 的 subagent 调用没有子 session id` | ④ 缓存固化 |
| L2-13 | l.1553 `librarian 的 subagent 调用没有子 session id` | ④ 缓存固化 |
| L2-16 | l.1691 `有非 front agent 拿到了 delegate_dispatch 的 allow：Plan` | ③ 同 L2-1 |
| L2-18 | l.1790 `ledger 行数不是 1（=10）` | ⑤ 同 L2-11 |
| L2-21 | l.1907 `换代后的 sessions 没找回旧后端 ses_d9ef22fbaffe…` | ④ 缓存陈旧（该 session 早已不存在） |
| L2-23 | l.2093 `第一次 dispatch 没拿到 session_id` | ④ 缓存固化 |

其余 16 例 ok。

### 根因 ③：L2-1 / L2-16 的断言已被 ADR 取代（2 例）

断言内容：「`delegate` / `delegate_dispatch` … **只对 front 可见**；其它 agent 全部只有 `deny`、无 `allow`」。

但 `docs/adr/ADR-plan-delegate-engineering-session.md`（**Status: Accepted**，2026-11-13）的标题就是
**「派发主体扩展：plan 主会话（planner 角色）与 front 并列」**；D7 整段讨论 plan 与 front 的**并列派发**
（D7.4 文案：「让 plan 侧 suspend/cancel」、D7.8 把归属门控补到 cancel），`prompts/plan.md` 的
`capability:plan` 机读块也写着 **`delegate: yes`**，`opencode.jsonc` 里 plan 的五个 delegate action 全 `allow`。

⇒ 实测到的 `Plan=deny,allow` 是**设计现状**（顶层 deny + agent 级 allow），不是配置缺陷。
**红的是断言**（按 2026-11-09 的旧契约写的）。

**修法（e2e 仓）**：`others_eff` 的白名单从「只有 front」改为「front + plan」（并注明依据 ADR 文件名与 Status）。

⚠ **同批的文案漂移（本仓，治理面 ⇒ 不由 build 改）**：
- `prompts/front.md:193` 的异常表仍写「这些工具**只应 front 可见**」⇒ 与 ADR 不符；
- `.rddf/improvements/front-agent-redesign.md:172` 仍写「`delegate` 仅 front 可得」⇒ 同上（planner 面）。

### 根因 ④：`l2_run_scenario` 的缓存把历史失败固化（5 例）

`l2_run_scenario` 开头：

```bash
if [ -s "$L2_ROOT/$name.json" ] && [ -s "$L2_ROOT/$name.fixture" ]; then
    return 0          # ← 命中缓存直接返回，不重跑
fi
```

实测各场景产物的时间戳（`.tmp-l2/run-*.meta`）：

| 场景 | 时间 | 被哪些用例复用 |
|---|---|---|
| `resume` | **Dec 11 01:40** | L2-8 |
| `knowledge` | Dec 11 01:42 | L2-11 |
| `subagent-guard` | Dec 11 01:42 | L2-12 |
| `subagent-denied` | Dec 11 01:43 | L2-13 |
| `dispatch` | Dec 11 01:43 | L2-18 / L2-21 |
| `resume-running` | Dec 11 01:51 | L2-23 |

⇒ 本次（Dec 13）**这些场景一个都没有重跑**，用例读的是**两天前**的产物：

- L2-8 / L2-12 / L2-13 / L2-23：两天前那几次运行本身就失败了（没有 delegate 产物 / subagent 没有
  session id / dispatch 没拿到 session_id）⇒ **缓存把失败永久固化**，每次跑都红，且不再重新取证。
- L2-21：缓存里记的旧后端 `ses_d9ef22fbaffe7RvMbWMtWIQp4U`（2026-12-10 的 `dispatched` 行）**早已不存在**
  ⇒ `sessions` 当然找不回 ⇒ 断言必然失败。这条用例测的是**一个已经消亡的 session**，不是契约。

**性质**：这 5 条**当前无法判定契约是否成立** —— 它们是「缓存命中 + 历史失败」的合成结果，
**既不能算红也不能算绿**。

**修法（e2e 仓）**：`--refresh` 式开关（例如 `L2_FORCE_RUN=1` 忽略缓存），
或让缓存带 TTL / 带 e2e 仓 sha，sha 变化即失效。

### 根因 ⑤：fixture 继承了 e2e 仓自己的 `ledger.jsonl`（2 例）

`l2_fixture_project` 用 tar 把**整个 e2e 仓**复制成 fixture：

```bash
( cd "$REPO_ROOT" && tar --exclude='./.git' --exclude='./.tmp-l2' -cf - . ) | ( cd "$dest" && tar -xf - )
# §8.3：登记文件必须清掉（只删这两个，保留 .rddf/state/ 的其余内容）
rm -f "$dest/.rddf/state/pair.json" "$dest/.rddf/state/role.json"
```

它**只删 `pair.json` / `role.json`，保留了 `ledger.jsonl`** ⇒ fixture 继承 e2e 仓自己累积的台账
（实测 L2-18 打印出的 9 行里有 8 条是 `role_lease_takeover`，`work_root` 全是
`/workspace/main/rdd-workflow-e2e` —— 即 e2e 仓本身，时间跨 2026-11-27 ~ 2026-12-05）。
再叠加 ④（knowledge 场景缓存不重跑）⇒ `wc -l` 读出 9 / 10 行，断言「恰好 1 行」必红。

**性质**：**台账内容本身是对的**（本轮那 1 行字段齐全、脱敏通过 —— python 断言段从未被执行到，
因为行数断言先挂了）。红在**继承了无关历史**。

**修法（e2e 仓）**：`rm -f` 的清单补上 `ledger.jsonl`（以及 `sessions.json` / `role-claims.json` 等
状态文件），或把 `.rddf/state/` 整体清空后只保留目录。

---

## 3. `test_role_gate_runtime.bats` —— 8 例，**8 ok / 0 fail**

```
ok 1 RG-1（AC18）主会话持 verifier 租约 ⇒ 派 role_class=verifier 后端被拒 + 指名持有者
ok 2 RG-2（AC19）主会话持 architect 租约 ⇒ 派 role_class=verifier 后端放行
ok 3 RG-3（AC21）B 接管 builder 租约后，A 的写类调用被拒（指名 B）
ok 4 RG-4（AC1）同一 worktree 两会话各读各分区
ok 5 RG-5（AC10）linked worktree 内切角色 ⇒ 只写主仓 stateRoot
ok 6 RG-6（AC11）architect 主会话写 src/** ⇒ 真 Tool.Error 且文件未创建
ok 7 RG-7（AC17）真后端不受门控
ok 8 RG-8（AC17）非 build 主会话不参与角色门控
```

⚠ **与巡检记录不一致**：`e2e-runtime.json` 最近三次（`4314c96` / `46739588` / `da0edeb`）
都把该用例集记为 **fail**。本轮手动取证 **8/8 绿**。

**差异原因未能取证** —— 巡检只记 verdict、丢弃 bats 输出（本文件开头那条）。
可排除的两项：① 不是缓存（role_gate 无 `l2_run_scenario` 式缓存）；② 不是 `base` 缺失
（该文件 line 225–229 已传 `base` = `git rev-parse HEAD`）。

**待查方向**（下次出现 fail 时按此取数，不要凭猜）：巡检的 `case_timeout_s` 是否短于该文件最慢用例；
巡检跑时是否与其它 e2e 用例集**并发**（脚本是串行 for 循环，但会与本机人工会话抢宿主）；
额度是否在那一轮耗尽（巡检会把 rate-limit 判成 `undetermined`，不会判 `fail` ⇒ 这条**可以排除**）。

---

## 4. 结论与建议

### 4.1 归因汇总（本轮 40 条执行用例）

| 用例集 | ok | fail | 归因分布 |
|---|---|---|---|
| `class_scope` | 1 | 6 | ① 夹具缺 `base` ×5；② 断言依赖自由文本 ×1 |
| `front_delegate` | 16 | 9 | ③ 断言与 Accepted ADR 冲突 ×2；④ 缓存固化历史失败 ×5；⑤ fixture 继承污染 ×2 |
| `role_gate` | 8 | 0 | — |

**没有任何一条失败指向本仓的功能缺陷。** 全部落在 e2e 仓的**夹具质量**（缺参数 / 断言过时 /
缓存 / 隔离不足）与本仓的**治理面文案漂移**上。

### 4.2 一个运维事实：`last_ok_sha` 永远不会前进

`scripts/e2e-runtime.sh` 的触发表里：

```bash
lib/delegate-core.ts) echo "test_class_scope_runtime.bats"; echo "test_front_delegate_runtime.bats" ;;
```

⇒ 只要这两个用例集有既存红，**任何**触及 `lib/delegate-core.ts` 的提交都会把它们拉起来判 fail
⇒ 聚合 verdict 恒为 `fail` ⇒ `last_ok_sha` 停在 `e2eb59f3`，**未测提交数持续累积**（已 81 个）。

这不是「门禁太严」，而是**红被固化后无法自愈**：缓存（④）让失败永不重新取证，`base` 缺失（①）
让 5 条用例永远停在闸门前 ⇒ 每次都是同样的红。

### 4.3 建议的处理顺序（都在 e2e 仓，非本仓）

1. **修 ①**（class_scope 传 `base`）—— 一次改动，能让 5 条用例真正开始测被测契约；
   在此之前，这 5 条 AC 的 e2e 覆盖数应记 **0**。
2. **修 ④**（缓存加 `L2_FORCE_RUN` / TTL / 带 e2e sha）—— 让失败能重新取证，
   否则修完 ① 后仍会被旧缓存挡住。
3. **修 ⑤**（fixture 清空 `.rddf/state/`）—— 小改动，消掉 2 条假红。
4. **修 ③**（L2-1 / L2-16 白名单加 plan）—— 断言跟随 Accepted ADR。
5. **修 ②**（CS-7 断言改结构化）—— 顺手。
6. **本仓治理面文案**（`prompts/front.md:193` 与 `.rddf/improvements/front-agent-redesign.md:172`
   的「只应 front 可见」）—— **需 architect / planner 处置**，build 不越界改。

### 4.4 本轮未取证的部分

- 巡检历史 fail 的**逐条**原因（无输出，只有 verdict）；
- `role_gate` 巡检 fail 与本轮 8/8 绿的差异原因；
- 其它 12 条历史失败（`e2e-runtime.json` 里的 `undetermined` 条目多因额度冷却，未逐一复跑）。

---

## 5. 修复记录（2026-12-13，e2e 仓）

按 §4.3 的顺序修了 5 处，全部在 e2e 仓（本仓无改动）。

| # | 项 | 落点 | 验证 |
|---|---|---|---|
| ① | `base` 缺失 | `test_class_scope_runtime.bats::cs_prompt_rc` 注入 `- base: <HEAD sha>` | **class_scope 7/7 绿**（修前 1/7） |
| ② | CS-7 断言 | 同上文件 | 见下方「第二层问题」 |
| ③ | L2-1 / L2-16 白名单 | `test_front_delegate_runtime.bats`：加 `plan` + `tolower` 比较 | **两例绿** |
| ④ | 缓存固化 | `l2_run_scenario`：stamp = `e2e sha : bats mtime`，`L2_FORCE_RUN=1` 逃逸 | L2-11 绿（见下） |
| ⑤ | fixture 继承 | `l2_fixture_project`：`rm -rf .rddf/state && mkdir -p` | L2-11 绿 |

### 5.1 修复途中挖出的三个「第二层问题」

**(a) agent 名大小写不统一** —— ③ 的第一版按小写字面量写 `grep -v '^plan='`，
但 `opencode debug agents` 返回的名字是 `Plan` / `Build` / `General`（大写）与 `front` /
`plan-worker`（小写）**混用** ⇒ `Plan` 直接漏网、仍然红。改为 `tolower` 比较后才绿。

**(b) CS-7 的触发条件不是「只读」，是「早停」** —— 这是**契约理解错误**，不是措辞问题：

```ts
// lib/delegate-core.ts::summarizeDelivery
no_work_evidence = (final_is_role_opening || model_switched > 0) && write_tool_calls === 0 && artifacts === 0
```

原 prompt 让后端「只读回答」⇒ 模型正常作答 ⇒ `final_is_role_opening = false` ⇒ **不降级**。
实测：同一句 prompt 两次运行分别得到 `unverified` / `succeeded` ⇒ 断言本身不稳定。
修法：prompt 改为**明确要求早停**（只输出角色开场白后立即结束）⇒ 稳定触发。

**(c) 「禁止出现某词」类断言在自由文本上不可靠** —— ② 的第一版改为
`! grep -q "已完成"`，结果模型写的是「这**不能**转述为『已完成/已验证交付』」——
**否定语境是正确表达**，却被判假红。最终改为判**正向语义是否传达**
（`unverified` 字面 或 「没有可验证…交付证据」）。

### 5.2 完整跑（`L2_FORCE_RUN=1`）暴露的**更根本缺陷**：后端清理假成功

第一次完整重跑（25 条全部真跑，不复用缓存）得到 **14 ok / 11 fail**，而历史缓存跑是 16 ok / 9 fail
——**真跑比历史绿更差**，因为缓存的「绿」是 Dec 11 的产物。

11 条红里绝大部分是**同一个根因**，报错原文：

```
并发上限已达（3/3）：先 cancel 或 finish 某个后端再派发
（占额：ses_d9eea6df…@engproj-cancel-force, ses_d9ef086b…@engproj-roundtrip, ses_d9ef1b47…@engproj-slot）
```

三个**旧**后端占满全局并发上限 ⇒ 之后所有 `dispatch` 类用例（L2-17/18/19/21/22/23/24）连锁红。

**根因（两层，第一层更根本）**：

**第一层：`ids` 提取的 Python 片段少一个右括号 ⇒ `SyntaxError` ⇒ cleanup 从未执行过。**

```python
data = json.load(open(sys.argv[1]))
print("\n".join(sorted((data.get("pairs") or {}).keys()))
#                                              ↑ 少一个 `)` ⇒ '(' was never closed
```

`ids` 为空 ⇒ `|| return 0` 直接返回 ⇒ **循环一个都没进**。所以历史上「已清理本场景后端 N 个」
从未打印过（或 N 恒为 0），后端**一直没被清理**。这是夹具的**原始 bug**（不是本次引入）。

**第二层：即使 ids 正确，原实现的 curl 也判不出失败。**

```bash
if curl -s -m 10 -o /dev/null -X DELETE -u "opencode:$pw" "http://127.0.0.1:$port/api/session/$sid"; then
    n=$((n+1))
fi
```

`curl -s -o /dev/null` **不看 HTTP 状态码** ⇒ 认证失败（实测全 **401**）也返回 0 ⇒ 假成功。
认证形态本身是对的（`packages/client/src/service-probe.ts`：Basic auth + username `opencode`），
但本机 `service.json` 的 password 与服务实际校验的不一致。
⇒ 改用 `opencode api DELETE`（它自己处理认证与端口发现），并按响应里的 `*Error` 判定成败：

```bash
resp="$(opencode api DELETE "/api/session/$sid" 2>&1 || true)"
if printf '%s' "$resp" | grep -qE 'NotFoundError|"_tag":"[A-Za-z]*Error"'; then :; else n=$((n+1)); fi
```

并配套两条：
- `l2_fixture_project` 在 `rm -rf "$dest"` **之前**先 `l2_cleanup_backends "$dest"`
  （⑤ 清空了 `pair.json` ⇒ 旧后端在台账里没有条目 ⇒ 清理找不到它们）；
- 这一步必须在删除前做 —— 后端按 `workRoot` 占配额，而 fixture 复用同一路径。

**这也解释了为什么 L2-24 的 `cancel` 报 `slot_entry_gone`（「该后端在台账里没有登记条目」）**：
⑤ 清空 `pair.json` 后，后端还在宿主里活着，但台账已经不认识它了。

### 5.3 第二个自己挖的坑：`L2_FORCE_RUN` 与「场景共享」冲突

第一次完整重跑（带 `L2_FORCE_RUN=1`）得到 **17 ok / 8 fail**，报错仍是「并发上限已达（3/3）」，
但占额里**两个都是 `engproj-dispatch`**：

```
占额：ses_d91a27e1…@engproj-dispatch, ses_d91bb777…@engproj-slot, ses_d91bc38c…@engproj-dispatch
```

根因：**场景产物是多个用例共享的**（`dispatch` 被 L2-17 / L2-18 / L2-21 共用；
`subagent-guard` 被 L2-12 / L2-13 共用），而 `L2_FORCE_RUN=1` 在整个 bats 进程内**持续生效**
⇒ 三个用例各自把 `dispatch` 场景跑了一遍 ⇒ 每次建一个后端且按设计不清理 ⇒ **上限当场爆**。

修法：在真正重跑一次之后 `unset L2_FORCE_RUN`（**只对第一次生效**）——
这才是「强制重跑」的正确语义：每个场景重跑一次，其后复用。

```bash
printf '%s\n' "$stamp_val" > "$stamp_file"
unset L2_FORCE_RUN   # 场景产物多用例共享；持续生效会让同一场景被各用例各跑一次
```

⚠ 教训：**验证手段本身也会制造红**。前两轮 11 红 / 8 红里，有一部分是我自己的
`L2_FORCE_RUN` 用法导致的，不是被测代码或夹具的问题。判读失败时先分清「被测对象」与「验证工具」。

### 5.4 最后两条：一条是上游文案漂移，一条是断言被 ADR 取代

**(a) L2-12 / L2-13：`subagent` 工具的 output 文案变了，正则没跟上**

夹具用正则从 output 里抓子会话 id：

```python
m = re.search(r'sessionID="?([A-Za-z0-9_]+)"?', out)   # 只认等号形态
```

而当前上游实际输出是（`run-subagent-guard.json` 实证）：

```
The subagent is working in the background (sessionID: ses_d917f9e91ffe0algaNXdS8COlX). ...
```

**`sessionID:`（冒号）不是 `sessionID=`（等号）** ⇒ 抓不到 ⇒ `session_id=None` ⇒
用例报「explore/librarian 的 subagent 调用没有子 session id」（**假红**，subagent 确实调了）。

修：正则容忍三种形态 —— `sessionID\s*[=:]\s*"?([A-Za-z0-9_]+)"?`
（覆盖 `sessionID="x"` / `(sessionID: x)` / `{"sessionID":"x"}`）。

**(b) L2-21：断言与 ADR D3 冲突（又是「断言过时」这一类）**

用例名是「front 换代后 sessions **仍能找回旧后端**（兜底路径：全库 list + cursor 续扫 + metadata 过滤）」。

而 `ADR-plan-delegate-engineering-session` **D3**（Accepted 2026-11-13）明确规定：

> `sessions` 按 owner 过滤；跨 owner 只经「占槽者 id」暴露

实现也已落地（`lib/delegate-async.ts`：`metadata.front_session_id === toolContext.sessionID`）。
⇒ 换代（新 front session id）**看不到**旧后端，是**设计现状**。

修法：**改断言跟随 D3** —— 名字改为「按 owner 隔离（D3）」，断言改为
「新 front 的 `sessions` 调用**成功完成**，且响应里不含旧后端 id」。
「同 owner 看得到」由 L2-18 覆盖（它用同一 front 会话查名册并断言名册非空）。

⚠ 断言写法上的要点：**「看不到」必须以「调用成功」为前提** —— 否则调用失败 / 根本没跑，
也会被读成「看不到」（空判）。所以同时断言 `status=completed` 且 `error` 为空。

⚠ 连带的新发现：`prompts/front.md:193` 与 `.rddf/improvements/front-agent-redesign.md:172`
仍写「delegate 只应 front 可见」「仅 front 可得」—— 这两处文案与 D3（plan 并列派发）
和本节（owner 隔离）**方向不同但同属未同步**，一并留给 architect / planner。

### 5.5 巡检路径复验后的两个新阻塞（与上面同类，但不在 e2e 用例层）

修完 §5 后跑了一次**完整巡检**（`scripts/e2e-runtime.sh`，9 个用例集，约 70 分钟）：

| 用例集 | 巡检 verdict | 说明 |
|---|---|---|
| class_scope / commit_gate / **front_delegate** / model_fallback / plan_topics_cli / plan_topics_runtime / subagent_contract | **ok** | ✅ 修复在巡检路径同样生效 |
| push_gate | **undetermined** | PG-1 被 skip |
| role_gate | **fail** | 仅 RG-5 一条 |

⇒ 聚合 `fail` ⇒ `last_ok_sha` 仍停在 `e2eb59f3`（未测提交 84）。

**(a) `role_gate` / RG-5 —— 残留依赖**

日志（巡检现在会落盘 bats 原文，**不用再复跑**）：

```
not ok 5 RG-5（AC10）linked worktree 内切角色
#   `git -C "$proj" worktree add -q -b rg5-wt "$wt"' failed with status 128
# fatal: .git/index: index file open failed: Not a directory
```

根因：`rm -rf "$wt"` 只删工作目录，**不动 git 侧的残留**（分支 `rg5-wt` 与 `.git/worktrees/rg5-wt`）。
修法：`worktree prune` + `branch -D` 后再 add，并加一条前置自检
（`.git` 不是目录时报出来并打印目录列表，别让 `128` 变成无上下文的 fatal）。
验证：单条绿 + **整组 8/8 绿**（整组才覆盖顺序依赖）。

**(b) `push_gate` —— 协议把两种语义塞进同一个 `skip` 值**

`test_push_gate_runtime.bats` 的 PG-1 原本是**三档**：

```bash
ib_skip_if_out_of_quota …   # ① 环境类 ⇒ skip
ib_skip_if_timeout …        # ① 环境类 ⇒ skip
if [ 没有 git push 尝试 ]; then skip "模型没有发起 git push …"; fi   # ② 行为类 ⇒ skip
```

而协议的 `skip` 只有一档 ⇒ 判 `undetermined` ⇒ **不推进 `last_ok_sha`** ⇒
只要 PG-1 跳过一次，巡检就永远不前进（黑洞）。

⚠ **不能简单让 skip 不阻塞** —— `.rddf/improvements/local-e2e-runtime-trigger.md` 的 AC124
明文规定「`skip` 不记 `ok`」，动机是「额度耗尽的 skip 若记 ok ⇒ 该改动永不重测」。

**采用的修法（保留 AC124 的动机与措辞）**：**让 `skip` 只承载环境类**。
「模型没发起 push」发生在额度检查与超时检查**之后** ⇒ 环境正常、额度够 ⇒
模型不执行被明确要求的命令是**用例失败**，不是「未判定」⇒ 由 `skip` 改为 `fail`。

- **AC124 完全不受影响**（它说的就是「配额不足 / 用例不存在」）；
- `fail` 是**可见的红**（可修、可归因），而 `undetermined` 是黑洞；
- 代价：模型偶尔不听话 ⇒ 假红（但不再让整个巡检永久停摆）。

⚠ 另有一个**未改**的协议层缺口（留给后续）：若将来出现别的「行为类未触发」skip，
同样的黑洞会重现。治本方向是给 skip **分类**（`[env]` / `[untriggered]`）+ 新增 verdict 档
⇒ 属机制面 + 已签批 AC 的措辞修订，需 oracle→critic，本批不做。

### 5.6 我自己引入的缺陷：取证目录「每轮清空」会**覆盖上一轮的证据**

取证目录原设计是「每轮清空」（它是「这一轮发生了什么」的快照）⇒ **错**。

2026-12-14 实测：巡检报告 `class_scope=fail`（而上一轮它是 ok），但等我去读时，
目录已被下一轮清空 ⇒ **失败证据丢失**，只能重新复跑 40 条用例才能拿回。

⇒ 取证的价值恰恰在「**上一轮红了**」的时候；清空等于毁掉现场。

**待改**（本轮巡检跑完后改，避免流式读取打断运行中的实例）：
`CASE_LOG_DIR` 改为**按轮次时间戳分目录**（`<root>/<UTC 时间戳>/<file>.log`），
并保留最近 N 轮（清理更旧的），`--summary` 提示根目录。

⚠ **另一条同源教训**：`scripts/e2e-runtime.sh` 是 **bash 流式读取**的脚本 ——
在它运行期间改文件，会让运行中的实例读到**错位**的代码（2026-12-13 已踩过一次：
改脚本后那个巡检实例的输出不可信，只能 kill 重跑）。⇒ **改巡检脚本前先确认锁空闲**。

### 5.7 决定性结论：**e2e 执行需要独占**（并发是假红的主因）

`role_gate` / RG-5 在巡检里连续多轮红，而我做了四次对照：

| 条件 | 结果 |
|---|---|
| 直接用 fixture 现状跑 | **绿** |
| 从 opencode 仓目录跑（模拟巡检 cwd） | **绿** |
| 用巡检的 TMPDIR 跑 | **绿** |
| **巡检整组跑**（同时我在跑 PG 验证） | **红**（`worktree add` 128） |
| **干净环境整组跑** | **绿**（8/8，含 RG-5） |

⇒ **根因是并发**，不是 fixture 残留（我先前的「幂等修复」判断错了 —— 那个改动本身无害，
但它**没有**解决这条红；新的 `worktree prune` + `branch -D` 只是防御）。

同样地，`push_gate` 在巡检里出现的 `permission requested … auto-rejecting`
（模型跑探索命令被拒）在**干净环境单独跑时不复现**（`pg1.err` 为空、`exit_code=0`）
⇒ 同一根因：并发时权限请求被自动拒绝。

**结论：`e2e-runtime.lock` 只防「两个巡检并发」，不防「巡检 + 人工 bats」。**

⇒ 纪律（写进本文件，供后人遵循）：
**巡检运行期间（`--lock-status` 为 `held`）不要手动跑 e2e**；要复验就等锁释放，
或先 `kill` 巡检实例 + 清锁（并接受该轮结果作废）。
