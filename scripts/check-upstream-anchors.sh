#!/usr/bin/env bash
# check-upstream-anchors.sh — 上游（opencode）**语义锚点**漂移检查
#
# 为什么需要：`ADR-front-multi-backend` / `ADR-front-stop-confirmation` 的关键判据
# （停机确认、NotFound 判定、interrupt 语义、插件可见方法集合）都依赖上游行为。
# ADR 里曾用**行号**引用上游源码 —— opencode 升级后行号会静默漂移，而**语义**才是
# 真正的前提。本脚本只校验语义（grep 模式），故意**不校验行号**。
#
# 用法:
#   scripts/check-upstream-anchors.sh [--src DIR] [--quiet] [--require-src]
#
#   --src DIR   上游源码根（默认 $OPENCODE_SRC，再回退 /workspace/main/opencode）
#   --quiet     只输出 FAIL / SKIP
#   --require-src  **缺上游源码 ⇒ 退 3（ENV）而不是 0（SKIP）** ⇒ 「缺仓不算一致」
#               （默认口径保持 SKIP=0：CI 环境通常没有上游源码，强制退 3 会让门禁恒红；
#                需要「缺仓即失败」的判定面（如本地复核、跨仓登记）显式加本参数。）
#
# 退出码:
#   0 = 全部锚点命中；或源码不存在（SKIP —— 非本仓可控，**除非**加了 --require-src）
#   2 = 发现漂移（至少一个锚点不成立）⇒ 需要重新核对 ADR 的技术前提
#   3 = 环境不满足（仅 --require-src）：上游源码缺失 ⇒ **不算一致**
#
# 约定：锚点只写「语义断言 + 文件 + grep 模式」，不写行号。
set -uo pipefail

# ⚠️ 默认指向**本地源码构建所用的那份源码**（`/workspace/main/opencode` 的 `dev` 分支）——
#    本机的 opencode 二进制已改为「从这份源码构建」（见 `scripts/opencode-update.sh`）⇒
#    锚点必须对着**真正在跑的那份源码**校验，而不是某个发布版的快照。
#    （旧的 `/workspace/project/opencode` 是另一个开发 checkout，与运行版本早已分叉。）
SRC="${OPENCODE_SRC:-/workspace/main/opencode}"
QUIET=0
REQUIRE_SRC=0
while [ $# -gt 0 ]; do
  case "$1" in
    --src) SRC="${2:-}"; shift 2 ;;
    --quiet) QUIET=1; shift ;;
    --require-src) REQUIRE_SRC=1; shift ;;
    -h|--help) sed -n '2,25p' "$0"; exit 0 ;;
    *) echo "未知参数: $1" >&2; exit 1 ;;
  esac
done

say() { [ "$QUIET" -eq 1 ] || echo "$@"; }

if [ ! -d "$SRC/packages" ]; then
  if [ "$REQUIRE_SRC" -eq 1 ]; then
    echo "ENV: 未找到上游源码（$SRC）⇒ --require-src ⇒ **缺仓不算一致**（退出码 3）" >&2
    exit 3
  fi
  say "SKIP: 未找到上游源码（$SRC）；设置 OPENCODE_SRC 或传 --src 后重跑"
  exit 0
fi

FAIL=0
N=0

# check <名称> <文件（相对 SRC）> <ERE 模式> [说明]
check() {
  local name="$1" file="$2" pattern="$3" why="${4:-}"
  N=$((N + 1))
  local path="$SRC/$file"
  if [ ! -f "$path" ]; then
    echo "FAIL [$name] 文件缺失: $file ${why:+($why)}"
    FAIL=$((FAIL + 1))
    return
  fi
  if grep -Eq "$pattern" "$path"; then
    say "PASS [$name] $file"
  else
    echo "FAIL [$name] 语义锚点未命中: $file :: $pattern ${why:+($why)}"
    FAIL=$((FAIL + 1))
  fi
}

say "上游源码: $SRC"

# ── A1：不存在 session 的上游错误是 tagged `Session.NotFoundError` ──
# 依据：isSessionMissingError 的 tag 分支（lib/delegate-async.ts）
check "A1 SessionNotFound 的 tag" "packages/core/src/session/error.ts" '"Session\.NotFoundError"' \
  "isSessionMissingError 依赖该 tag 判「已删除」"

# ── A2：interrupt 只保证「已接受」，cleanup 异步 settle；返回 boolean ──
check "A2 interrupt 异步 settle" "packages/core/src/session/execution.ts" 'cleanup settles asynchronously' \
  "停机判据不能用 interrupt 返回值当「已停」"
check "A2b interrupt 返回 boolean" "packages/core/src/session/execution.ts" 'interrupt: \(' \
  "插件侧 interrupt 的返回形状"

# ── A3：session.wait = get（不存在 ⇒ NotFound）+ execution.awaitIdle ──
check "A3 wait 先 get" "packages/core/src/session/session.ts" 'const wait = Effect\.fn\("Session\.wait"\)' \
  "wait 对已删 session 抛 NotFound（D3：视为已停机）"
check "A3b wait 等 awaitIdle" "packages/core/src/session/session.ts" 'execution\.awaitIdle\(sessionID\)' \
  "wait 必须等 execution 真正 idle，而不是只看 DB"

# ── A4：awaitIdle 在 settle 后**重判后继**（覆盖清理期间新起的 execution） ──
check "A4 awaitIdle 递归重判" "packages/core/src/session/run-coordinator.ts" 'awaitIdle\(key\)' \
  "wait 语义覆盖「后继 execution」是 AC3 的前提"

# ── A5：interrupt 在「无 execution / stopping 中 / settlement 窗口」返回 false ──
check "A5 interrupt 返回 false 的成因" "packages/core/src/session/run-coordinator.ts" \
  'execution === undefined \|\| execution\.stopping\) return false' \
  "interrupted:false 不等于「已停」，不得作为停机判据"

# ── A6：time.idle 是**严格单调**的终态水位线（max(time, prev+1)） ──
check "A6 time.idle 单调水位线" "packages/core/src/session/projector.ts" 'time_idle: sql`max\(' \
  "suspend 的「水位线前移」判据依赖它严格单调"

# ── A7：插件 ctx.session 暴露本仓用到的全部方法 ──
for m in get create remove prompt interrupt wait context list; do
  check "A7 ctx.session.$m" "packages/plugin/src/promise/adapter.ts" \
    "adaptApiMethod\(SessionEndpoints\[\"session\.$m\"\]" \
    "lib/ 直接调用的方法必须仍在插件可见面"
done

# ── A9：`executions` 是**进程内** Map ⇒ `awaitIdle` 跨实例必然空转 ──
check "A9 executions 是进程内 Map" "packages/core/src/session/run-coordinator.ts" \
  'const executions = new Map<Key, Execution<E, Reason>>\(\)' \
  "跨实例时 ctx.session.wait 空转 ⇒ 停机判据退化为 DB 级证据"

# ── A10：`time_busy` 是 Execution.Started 的**投影**（跨实例可见但滞后） ──
check "A10 time_busy 是 Started 投影" "packages/core/src/session/projector.ts" \
  'time_busy: event\.created' \
  "投影滞后 ⇒ 跨实例下「判活为假」不可信 ⇒ 需 tripwire + 严格判据"

# ── A8：HTTP interrupt 返回 { interrupted }（与插件侧返回值形状一致） ──
check "A8 server interrupt 形状" "packages/server/src/handlers/session.ts" \
  'return \{ interrupted: yield\* session\.interrupt' \
  "lib 读取 r?.interrupted 的契约来源"

# ── A11：`interrupt({resume:false})` **不提升 inbox 行** ⇒ pending 行留存 ──
# 依据：`ADR-front-cancel-release` D1 的「后继 execution 复活是常设事实」——
# `resume:false` 时中断路径**直接返回**：既不 promote inbox 行、也不 wake
# ⇒ 之前入队的 steer/queue 行**留在 inbox** ⇒ settle 时可能被提升 ⇒ 后端复活。
check "A11 resume:false 不提升 inbox" "packages/core/src/session/execution.ts" \
  'if \(!options\?\.resume\) return interrupted' \
  "cancel 的 interrupt 用 resume:false ⇒ pending inbox 行留存 ⇒ 复活是常设事实"

# ── A12：`nextPromotable` **优先提升 steer**（再考虑 queued input） ──
# 依据：steer 行排在 queue 行之前 ⇒ 「中断后先跑 steer」是上游既定语义
# ⇒ 本仓 cancel 的「丢弃待提升的 steer」只影响**本次**提升，不影响行留存。
check "A12 nextPromotable 优先 steer" "packages/core/src/session/inbox.ts" \
  'const steer = \(yield\* pendingSteers\(db, sessionID\)\)\[0\]' \
  "steer 优先于 queued input ⇒ cancel 的 resume:false 只挡本次提升，不删行"

# ── A13：**只有 tool.execute.before 允许失败** ⇒ 插件的 session 域钩子不得抛错 ──
# 依据：`lib/subagent-contract-core.ts` 的 L1/L2 分工 —— 硬门只放在
# `tool.hook("execute.before")`（宿主把失败包成受控 Tool.Error，调用在执行前被拒）；
# `session.hook("prompt")` 只做检测。若上游放开 session 域的失败通道，
# L2「只检测不拦」的前提会被静默改变（那时才能考虑把硬门下移）。
check "A13 只有 tool 域允许失败" "packages/core/src/plugin/hooks.ts" \
  'readonly tool: ToolFailures' \
  "subagent 契约硬门依赖「tool.execute.before 是唯一可失败的钩子」"

check "A13b session 域钩子不可失败" "packages/core/src/plugin/hooks.ts" \
  'readonly session: NoFailures' \
  "L2（session.prompt 钩子）只能检测不能拦 ⇒ 不得在此抛错"

# ── P 族：plan 侧多会话协作（ADR-plan-multi-session-collaboration 前置事实 ①–⑤、⑦）──────────
# 依据：该 ADR 的 D3/D4/D6 与「已知不可机判清单」全部押在这些宿主语义上；
#       上游任一改动会静默击穿降级表述 ⇒ 必须以语义锚点钉住（只写语义，不写行号）。
# ⚠ ⑥（delegate 单槽）是**本仓语义** ⇒ 本脚本无其锚点，由 `tests/delegate-core.test.ts` 覆盖。
# ⚠ **撰写口径（2026-11-25 P5 事故的教训）**：锚点要钉**前提面**，不钉**偶然词汇** ——
#    函数名（如 `merge(`）与行号同属易变指针 ⇒ 上游一次重构即假红 ⇒ **假红会阻断全仓提交**
#    （提交门 verify_commands 含本脚本）。钉**语义 token / 行为标记**（`agent?.permissions`、
#    `agent: agent.id,`）并接受「组合子改名不影响」。
#    ⚠ **作用域**：本口径自 **P 族**起适用（该族被事故咬过）；**A 族历史锚点仍钉名称**
#    （如 `Effect.fn("Session.wait")`）⇒ 漂移时再逐个语义化，**不在本次范围内**。

check "P1 primary agent 拒绝作 subagent" "packages/core/src/tool/plugin/subagent.ts" \
  'cannot run as a subagent' \
  "plan 是 primary ⇒ 子会话不能是 plan 本身（ADR D4 新增 plan-worker 的前提）"

check "P2 建子会话设 parentID" "packages/core/src/tool/plugin/subagent.ts" \
  'parentID: context\.sessionID' \
  "父子会话树是宿主内建（ADR D3 不新造派发通道的前提）"

check "P3 完成合成消息投回父会话" "packages/core/src/session/subagent-completion.ts" \
  'sessions\.synthetic' \
  "join（子完成唤醒父）是宿主内建能力（ADR D3）"

check "P4 resume 校验 parentID" "packages/core/src/tool/plugin/subagent.ts" \
  'existing\.parentID !== context\.sessionID' \
  "续接仅限同一父会话（ADR D6 不承诺跨会话续接的判据）"

check "P5 子会话权限取 agent 自身配置" "packages/core/src/permission.ts" \
  'agent\?\.permissions' \
  "权限是 agent 级静态、不是每会话级 ⇒ 单写者只能到 topic 树粒度（ADR 残留 #1）"

# ⚠ 2026-11-25：P5 原模式为 `merge\(agent\?\.permissions`（钉函数名）⇒ 上游把 `merge` 重构为
#    `PermissionPolicy.fromRules` 后**语义未变、模式失效** ⇒ 假红（且假红会阻断全仓提交）。
#    改为只钉**语义 token**（`agent?.permissions` 出现在权限解析处），函数名/调用形态随上游演进自动跟随。
#    ⚠ **本条的判别力前提（已核实，2026-11-25）**：`agent?.permissions` 在 `permission.ts` **单点出现**
#    （`:194` 的 `PermissionPolicy.fromRules(agent?.permissions ?? …, session.permissions ?? [])`）
#    ⇒ 「token 在 ⟺ 权限解析处咨询 agent 配置」成立。若上游在同文件引入**第二处** `agent?.permissions`
#    （即把该字段从权限解析中解耦），本条会**无声失效** ⇒ 届时须人工复核（不在锚点能覆盖的范围）。
#    为何不升级为 `agent\?\.permissions \?\?`（钉「带默认兜底」）：该模式要求 `??` 与 token 同行相邻
#    ⇒ 上游一次 prettier 重排即假红（当前该行仅 9 字符余量）⇒ **假红阻断提交的风险高于漏检风险**。
check "P5b 子会话按 agent id 建会话（权限随之取 agent 配置）" "packages/core/src/tool/plugin/subagent.ts" \
  'agent: agent\.id,' \
  "只钉「建会话绑定 agent id」；⚠ 「建会话不传 per-session permissions」**无法正向断言**（本脚本的 check helper 只支持**正向** grep）⇒ 上游若新增 permissions 下发入参，本锚点**不报警** ⇒ ADR 残留 #1 的前提需人工重估"
#    ⚠ **P5b 的判别力前提（已核实 2026-11-25）**：判别力**全押在尾逗号**上 —— 上游 `subagent.ts`
#       的 `sessions.create` 处写 `agent: agent.id,`（带逗号），而 `sessions.switchAgent`
#       （resume 换 agent 路径）写 `agent: agent.id })`（无逗号）⇒ 逗号把命中点限定在 create。
#       上游若翻转逗号风格（给 switchAgent 加逗号 / 给 create 去逗号）⇒ P5b **失锚或假红**
#       ⇒ 届时须人工复核（与 P5 的单点前提同款登记）。

check "P6 Wildcard 的 * 跨斜杠" "packages/core/src/util/wildcard.ts" \
  'replace\(/\\\*/g, "\.\*"\)' \
  "edit 白名单是前缀语义 ⇒ .rddf/plan-topics/* 覆盖 nodes/<id>/（ADR D4 / 残留 #1）"

# ── P7：每次派发可覆盖模型（ADR-plan-synthesis-offload D3 的 A 档前提）──────────
# 依据：D3 的 A 档 = `subagent(agent="plan-worker", model="<强模型>")` ⇒ 依赖「显式 model 入参
#       优先于 agent 配置的模型」。只钉**优先级语义**（不钉函数名、不钉行号、不钉 `parent.model` 尾巴
#       —— 后者是继承兜底，与本档无关；钉上只会增加一次格式化假红）。
# ⚠ 判别力边界（如实登记）：本锚点只钉「源码里 override 优先于 agent.model」；
#   **provider 是否真按该模型服务**钉不住（模型白名单/静默降级）⇒ 由 V11b（响应级
#   `session_message.model`）覆盖，不靠本锚点。
# ⚠ 单点前提：当前 `override ?? agent.model` 在 subagent.ts **恰好 1 处**（create 路径）；
#   resume/switch 路径是 `override ?? (switched ? agent.model : undefined)`（形态不同、不被命中）
#   ⇒ 若上游把两条路径统一（或引入第二处），须人工复核本锚点的判别力。
# ⚠ **覆盖盲区（审查 F6）**：本锚点是**单行存在性断言** —— 若上游**保留该行**却在别处覆盖解析结果
#   （如后续 `effective = agent.model`）⇒ 锚点仍命中 ⇒ **漏检**。该形态由 V11b（响应级
#   `session_message.model`）兜，不靠本锚点。
check "P7 每次派发可覆盖模型（override 优先于 agent 配置）" "packages/core/src/tool/plugin/subagent.ts" \
  'override \?\? agent\.model' \
  "ADR-plan-synthesis-offload D3 的 A 档：显式 model 入参优先于 agent 配置"

echo "----"
if [ "$FAIL" -gt 0 ]; then
  echo "RESULT: DRIFT（$FAIL/$N 个锚点不成立）⇒ 重新核对 ADR 的技术前提，勿只改行号"
  exit 2
fi
echo "RESULT: OK（$N/$N 个语义锚点全部命中）"
