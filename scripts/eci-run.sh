#!/usr/bin/env bash
# eci-run.sh — 重任务外派门的生命周期监督器（ADR-heavy-offload-gate D1/D7）。
#
# ⚠ 真源判定在 lib/heavy-offload.ts；本脚本只做“起新 ECI 实例→执行→销毁”的生命周期监督。
# ⚠ 绝不回落本地执行（缺依赖/基建失败 ⇒ exit 125 + stderr 首行 heavy-run: infra-error …）。
#
# 用法：
#   eci-run.sh [--mount-nas] [--workdir <dir>] [--cpu N] [--mem G] [--image-snapshot-id ID] -- <cmd argv...>
#   eci-run.sh [--mount-nas] [--workdir <dir>] [--cpu N] [--mem G] [--image-snapshot-id ID] -- bash -lc '<cmd>'
#
# 生命周期：单次 `run --keep` 起新实例（不 `start`+`run --reuse`，那会建两个）；清理由
#   `finish` 单出口完成，并轮询确认删除。⚠ 创建中途被打断（`latest.id` 未写出）时按
#   `run.out` 里的**创建名**（`▶ 创建 ECI：name=<name>`，在调 API **之前**打印）在 `list`
#   里回捞实例 id ⇒ 不静默漏掉「已建成但 id 未知」的实例。
#
# 退出码（wrapper 保留码；**stderr 首行签名与退出码一一对应**）：
#   0-123  业务命令退出码透传
#   124    超时（或收到 INT/TERM）  stderr 首行 `heavy-run: timeout`
#   125    基建错误                 stderr 首行 `heavy-run: infra-error …`
#   126    清理失败                 stderr 首行 `heavy-run: cleanup-error 未确认删除的 ContainerGroupId=…`
# 签名优先：业务命令自己退出 124/125/126（**无**上述 `heavy-run:` 首行签名）⇒ 按业务退出码透传。
# 业务非零提示写 `eci-run-note:` 前缀（**不占** `heavy-run:` 命名空间）。
set -uo pipefail

SANDBOX="${ALIYUN_SANDBOX_SH:-$HOME/my-docker-env/aliyun_sandbox.sh}"
STATE_ROOT="${ECI_RUN_STATE_ROOT:-$HOME/.local/state/aliyun-sandbox}"
CPU="${RDDF_HEAVY_CPU:-4}"
MEM="${RDDF_HEAVY_MEM:-8}"
TIMEOUT_SEC="${RDDF_HEAVY_TIMEOUT:-3600}"
MOUNT_NAS=0
WORKDIR=""
SNAPSHOT_ID=""
CMD=()

die_infra() { echo "heavy-run: infra-error $*" >&2; exit 125; }
die_usage() { echo "heavy-run: infra-error 用法: eci-run.sh [--mount-nas] [--workdir <dir>] [--cpu N] [--mem G] [--image-snapshot-id ID] -- <cmd...>" >&2; exit 125; }

is_posint() { [[ "$1" =~ ^[1-9][0-9]*$ ]]; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --mount-nas) MOUNT_NAS=1; shift ;;
    --workdir) [[ $# -ge 2 ]] || die_usage; WORKDIR="$2"; shift 2 ;;
    --cpu) [[ $# -ge 2 ]] || die_usage; CPU="$2"; shift 2 ;;
    --mem) [[ $# -ge 2 ]] || die_usage; MEM="$2"; shift 2 ;;
    --image-snapshot-id) [[ $# -ge 2 ]] || die_usage; SNAPSHOT_ID="$2"; shift 2 ;;
    --reuse|--keep|start) die_infra "不支持参数/子命令 $1（v1 禁止复用/常驻；请用 run）" ;;
    --help|-h) die_usage ;;
    --) shift; CMD=("$@"); break ;;
    -*) die_infra "未知参数 $1" ;;
    *) CMD=("$@"); break ;;
  esac
done

is_posint "$CPU" || die_infra "RDDF_HEAVY_CPU/--cpu 必须是正整数（当前=${CPU}）"
is_posint "$MEM" || die_infra "RDDF_HEAVY_MEM/--mem 必须是正整数（当前=${MEM}）"
is_posint "$TIMEOUT_SEC" || die_infra "RDDF_HEAVY_TIMEOUT 必须是正整数（当前=${TIMEOUT_SEC}）"
(( ${#CMD[@]} > 0 )) || die_infra "缺少命令（用法：eci-run.sh [选项] -- <cmd...>）"

[[ -f "$SANDBOX" ]] || die_infra "缺少沙箱脚本：$SANDBOX（不回落本地执行）"
command -v jq >/dev/null 2>&1 || die_infra "缺少 jq"

# imagecache.id 只读（显式 --image-snapshot-id，避免隔离后掉进 AutoMatchImageCache）
if [[ -z "$SNAPSHOT_ID" ]]; then
  if [[ -f "$STATE_ROOT/imagecache.id" ]]; then
    SNAPSHOT_ID="$(tr -d '[:space:]' < "$STATE_ROOT/imagecache.id" || true)"
  fi
fi
[[ -n "$SNAPSHOT_ID" ]] || die_infra "imagecache.id 失效或缺失：$STATE_ROOT/imagecache.id（恢复：在 ~/my-docker-env 运行 ./aliyun_sandbox.sh warm-cache --flash）"

ISOLATED="$(mktemp -d "${TMPDIR:-/tmp}/eci-run.XXXXXX")"
cleanup_dir() { rm -rf "$ISOLATED" 2>/dev/null || true; }

INSTANCE_ID=""
CREATE_NAME=""
CLEANED=0
FINISHED=0
HARD_KILL=0
RUN_PID=""
TEE_PID=""

is_alive() { [[ -n "${1:-}" ]] && kill -0 "$1" 2>/dev/null; }

do_stop() {
  local id="$1"
  [[ -n "$id" ]] || return 0
  SANDBOX_STATE_DIR="$ISOLATED" bash "$SANDBOX" stop "$id" >/dev/null 2>&1 || true
}

# 删除确认（**轮询**，不假设 DeleteContainerGroup 同步完成；`list` 自身失败 ⇒ 未确认）
confirm_deleted() {
  local id="$1" try out
  for try in 1 2 3 4; do
    if out="$(SANDBOX_STATE_DIR="$ISOLATED" bash "$SANDBOX" list 2>/dev/null)"; then
      if ! printf '%s\n' "$out" | grep -q -- "$id"; then return 0; fi
    fi
    sleep 1
  done
  return 1
}

# 实例 id 落在隔离状态目录（`$ISOLATED/latest.id`，由下游 cmd_run→cmd_start 写入）。
# ⚠ **不能**先 `start` 再 `run --reuse`：`cmd_run` 的 --reuse 只认 Running/Pending，而刚创建
#   实例 Status=Scheduling ⇒ 会**再建一个**实例（原实例泄漏）。⇒ 只调一次 `run --keep`。
read_instance_id() {
  local try
  for try in 1 2 3 4 5 6 7 8 9 10; do
    if [[ -z "$INSTANCE_ID" && -f "$ISOLATED/latest.id" ]]; then
      INSTANCE_ID="$(tr -d '[:space:]' < "$ISOLATED/latest.id" 2>/dev/null || true)"
    fi
    [[ -n "$INSTANCE_ID" ]] && return 0
    sleep 0.1
  done
  return 0
}

# 创建中途被打断时的回捞（`latest.id` 未写出）：`cmd_start` 在调 CreateContainerGroup
# **之前**打印创建名（`▶ 创建 ECI：name=<name> …`，名字带时间戳+RANDOM ⇒ 唯一）⇒ 即使本地
# 脚本被杀，服务端建成的实例仍可按 name 在 `list` 里定位并 stop（不会静默漏成孤儿）。
# 返回 0 = 已定位（写入 INSTANCE_ID）或已确认不存在；1 = `list` 始终失败 ⇒ 无法确认。
recover_instance_by_name() {
  local try out hit saw_list=0
  CREATE_NAME="$(grep -oE '▶ 创建 ECI：name=[^ ]+' "$ISOLATED/run.out" 2>/dev/null | tail -1 | sed 's/.*name=//' || true)"
  [[ -n "$CREATE_NAME" ]] || return 0
  for try in 1 2 3 4 5; do
    if out="$(SANDBOX_STATE_DIR="$ISOLATED" bash "$SANDBOX" list 2>/dev/null)"; then
      saw_list=1
      hit="$(printf '%s\n' "$out" | awk -F'\t' -v n="$CREATE_NAME" '$2 == n { print $1; exit }')"
      if [[ -n "$hit" ]]; then INSTANCE_ID="$hit"; return 0; fi
    fi
    sleep 1
  done
  [[ "$saw_list" -eq 1 ]] && return 0 # list 可用且 5 次都未出现该 name ⇒ 无残留
  return 1
}

# 收掉子进程（TERM → 有界等 ≤3s → KILL → wait 回收）
stop_children() {
  local pid i
  if is_alive "$RUN_PID"; then HARD_KILL=1; fi # 我们打断的（创建可能仍在途）
  for pid in "$RUN_PID" "$TEE_PID"; do
    if [[ -n "$pid" ]]; then kill -TERM "$pid" 2>/dev/null || true; fi
  done
  for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
    if ! is_alive "$RUN_PID" && ! is_alive "$TEE_PID"; then break; fi
    sleep 0.2
  done
  for pid in "$RUN_PID" "$TEE_PID"; do
    if [[ -n "$pid" ]]; then kill -KILL "$pid" 2>/dev/null || true; fi
  done
  if [[ -n "$RUN_PID" ]]; then wait "$RUN_PID" 2>/dev/null || true; fi
  if [[ -n "$TEE_PID" ]]; then wait "$TEE_PID" 2>/dev/null || true; fi
}

# 单一收尾出口：清子进程 → 取实例 id → stop + 轮询确认 → 删隔离目录
# → **恰好一条** stderr 首行签名（按最终退出码决定）→ 之后才打 note（`eci-run-note:`）。
#   kind ∈ ""（业务/无签名）| timeout | infra-error | cleanup-error
#   清理失败 ⇒ kind=cleanup-error + rc=126（覆盖原 rc，签名与退出码保持配对）
finish() {
  local rc="$1" kind="$2" msg="${3:-}" note="${4:-}"
  if [[ "$FINISHED" -eq 1 ]]; then return 0; fi
  FINISHED=1

  stop_children
  read_instance_id
  # 被打断（超时 / 信号 / 我们杀的）且 `latest.id` 未写出 ⇒ 创建可能仍在途：按创建名回捞
  if [[ -z "$INSTANCE_ID" && "$CLEANED" -eq 0 ]] && { [[ "$rc" -eq 124 ]] || [[ "$HARD_KILL" -eq 1 ]]; }; then
    if ! recover_instance_by_name; then
      kind="cleanup-error"
      rc=126
      msg="未确认删除（创建名=${CREATE_NAME:-未知}；list 失败）"
    fi
  fi

  if [[ -n "$INSTANCE_ID" && "$CLEANED" -eq 0 ]]; then
    do_stop "$INSTANCE_ID"
    if ! confirm_deleted "$INSTANCE_ID"; then
      kind="cleanup-error"
      rc=126
      msg="未确认删除的 ContainerGroupId=$INSTANCE_ID"
    fi
    CLEANED=1
  fi
  cleanup_dir
  trap - EXIT TERM INT

  case "$kind" in
    cleanup-error) echo "heavy-run: cleanup-error $msg" >&2 ;;
    timeout) echo "heavy-run: timeout" >&2 ;;
    infra-error) echo "heavy-run: infra-error $msg" >&2 ;;
    "") : ;;
  esac
  if [[ -n "$note" ]]; then echo "$note" >&2; fi
  exit "$rc"
}

on_exit() { finish "$?" ""; }
on_signal() { finish 124 timeout; }
trap on_exit EXIT
trap on_signal TERM INT

# 运行（委托 sandbox run 的轮询/日志/退出码透传能力，但用我们隔离的状态与 trap）
run_args=(--cpu "$CPU" --mem "$MEM" --keep --image-snapshot-id "$SNAPSHOT_ID")
[[ "$MOUNT_NAS" -eq 1 ]] && run_args+=(--mount-nas)
[[ -n "$WORKDIR" ]] && run_args+=(--workdir "$WORKDIR")

# 用 timeout 包裹实际执行；`-k 10` 兜底强杀（子进程不响应 TERM 时）。
# ⚠ 不能把管道放前台：bash 在等前台命令时会**推迟** TERM/INT trap 到管道结束
#   ⇒ SIGTERM 会被超长远端命令阻塞。改用 FIFO + 后台 `wait`（`wait` 可被 trap 立即打断），
#   仍用 `tee` 实时转出远端日志。
mkfifo "$ISOLATED/run.pipe"
SANDBOX_STATE_DIR="$ISOLATED" timeout -k 10 "$TIMEOUT_SEC" bash "$SANDBOX" run "${run_args[@]}" -- "${CMD[@]}" \
  > "$ISOLATED/run.pipe" 2>&1 &
RUN_PID=$!
tee "$ISOLATED/run.out" < "$ISOLATED/run.pipe" &
TEE_PID=$!
wait "$RUN_PID"
rc=$?
wait "$TEE_PID" 2>/dev/null || true

# 业务退出码识别（**行首整行锚定** + 与 $rc 一致才采信）：
#   sandbox run 只在**远端命令结束**时打印 `✅ 命令退出码：N` 并 `return N`。
#   不一致（如日志里伪行 / timeout 杀掉）⇒ 不采信（防把超时洗成成功）。
biz_rc=""
last_anchor="$(grep -E '^✅ 命令退出码：[0-9]+$' "$ISOLATED/run.out" 2>/dev/null | tail -1 || true)"
if [[ -n "$last_anchor" ]]; then
  n="${last_anchor//[^0-9]/}"
  if [[ "$n" == "$rc" ]]; then biz_rc="$n"; fi
fi
note=""
if [[ -n "$biz_rc" && "$biz_rc" != "0" ]]; then
  note="eci-run-note: 远端命令非零退出（exit=$biz_rc），非脚本成功提示"
fi

if [[ -n "$biz_rc" ]]; then
  finish "$biz_rc" "" "" "$note"
fi
if [[ "$rc" -eq 124 ]]; then
  finish 124 timeout
fi
# sandbox run 自身失败（无与 rc 一致的业务退出码行）⇒ 基建错误
finish 125 infra-error "沙箱执行失败（exit=$rc；若为镜像缓存失效 ⇒ 在 ~/my-docker-env 运行 ./aliyun_sandbox.sh warm-cache --flash；若为余额不足 InsufficientBalance ⇒ 检查/充值账户余额）"
