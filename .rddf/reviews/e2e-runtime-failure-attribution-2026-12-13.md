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
