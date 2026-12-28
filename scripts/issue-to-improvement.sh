#!/usr/bin/env bash
# scripts/issue-to-improvement.sh — 从 GitHub issue 派发工程会话补全改进提案
#
# 这是 `commands/issue-to-improvement.md` 的**机器入口**（人类入口是那个 slash command）。
# 流程本身只存在于命令文件里（唯一真源）—— 本脚本**不复制流程文本、不复述输出契约**，
# 只负责：
#   1. 解析参数（--issue / --repo / --project-root / --dry-run）
#   2. 按 `.rddf/config/workspace.json` 解析目标仓 checkout 的绝对路径（owner/repo 精确匹配）
#   3. 预检目标仓**布局**（流程真实依赖的文件是否存在）
#      ⚠ 工作树是否干净 / 是否与远端一致 ⇒ 交命令文件的 Step 2.5 五态判定（脚本不重复该判据）
#   4. 起一个**独立会话**（`opencode run --agent plan --session <新 id>`），
#      把「读命令文件并按它执行」的指令喂给它 —— 真正的补全在那个会话里做
#
# 用法:
#   bash scripts/issue-to-improvement.sh --issue 42
#   bash scripts/issue-to-improvement.sh --issue 42 --repo owner/repo --project-root /path/to/checkout
#   bash scripts/issue-to-improvement.sh --issue 42 --dry-run
#
# 退出码: 0=已交付或幂等无需派发 / 2=参数错 / 3=目标仓解析或预检失败 / 4=派发失败、未交付或超时
#
# ⚠ `delegate` 是**同步面**：`opencode run` 返回时编排会话已拿到后端结果（outcome / changed_files 等）。
#   只有超时/中断时后端可能仍在跑。

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

ISSUE=""
GH_REPO="${RDDF_REPORT_GH_REPO:-chisuhua/rdd-workflow}"
PROJECT_ROOT=""
DRY_RUN=0

usage() {
    local rc="${1:-2}"
    cat <<EOF
用法: $0 --issue <N> [--repo <owner/repo>] [--project-root <dir>] [--dry-run]

选项:
  --issue         必填：issue 号（正整数）
  --repo          OPTIONAL：issue 所在仓（默认 \$RDDF_REPORT_GH_REPO 或 chisuhua/rdd-workflow）
  --project-root  OPTIONAL：目标仓 checkout 绝对路径（默认按 .rddf/config/workspace.json 解析）
  --dry-run       只做参数/路径/布局预检并打印 prompt；**不查 issue、不查现有稿、不派发**

退出码: 0=已交付或幂等无需派发 / 2=参数错 / 3=目标仓解析或预检失败 / 4=派发失败、未交付或超时
EOF
    exit "$rc"
}

while [[ $# -gt 0 ]]; do
    case "$1" in
        --issue)        ISSUE="${2:-}"; shift 2 ;;
        --repo)         GH_REPO="${2:-}"; shift 2 ;;
        --project-root) PROJECT_ROOT="${2:-}"; shift 2 ;;
        --dry-run)      DRY_RUN=1; shift ;;
        -h|--help)      usage 0 ;;
        *)              echo "未知参数: $1" >&2; usage 2 ;;
    esac
done

if [[ -z "$ISSUE" ]]; then
    echo "ERROR: --issue 必填" >&2
    usage 2
fi
if ! [[ "$ISSUE" =~ ^[0-9]+$ ]] || [[ "$ISSUE" -le 0 ]]; then
    echo "ERROR: --issue 必须是正整数（收到: '$ISSUE'）" >&2
    exit 2
fi

# ── 目标仓 checkout 路径解析（owner/repo **精确**匹配，避免跨 owner 串仓）────────
resolve_project_root() {
    python3 - "$REPO_ROOT" "$1" <<'PY'
import json, os, re, sys

root, want = sys.argv[1], sys.argv[2]

def clean(s: str) -> str:
    s = (s or "").strip().rstrip("/")
    if s.endswith(".git"):
        s = s[:-4]
    s = re.sub(r"^[a-zA-Z][a-zA-Z0-9+.-]*://", "", s)   # scheme
    s = re.sub(r"^[^/@]+@", "", s)                        # user@
    return s

def owner_repo_from_url(u: str):
    """scp-like（git@host:owner/repo）与 host/owner/repo 两种形态 ⇒ owner/repo。"""
    s = clean(u)
    m = re.match(r"^([^/:]+):(.*)$", s)          # git@host:owner/repo
    if m:
        s = m.group(2)
    elif "/" in s:                               # host/owner/repo
        s = s.split("/", 1)[1]
    segs = [x for x in s.split("/") if x]
    return f"{segs[-2]}/{segs[-1]}" if len(segs) >= 2 else None

def owner_repo_want(w: str):
    """调用方给的 --repo：取**末两段**（容忍多级路径），不做 host 剥离。"""
    segs = [x for x in clean(w).split("/") if x]
    return f"{segs[-2]}/{segs[-1]}" if len(segs) >= 2 else None

want_n = owner_repo_want(want)
if not want_n:
    sys.exit(3)
path = os.path.join(root, ".rddf", "config", "workspace.json")
try:
    with open(path, encoding="utf-8") as fh:
        data = json.load(fh)
except (OSError, json.JSONDecodeError):
    sys.exit(3)

for entry in data.get("repos", []) or []:
    if owner_repo_from_url(entry.get("url")) != want_n:
        continue
    cp = (entry.get("canonical_path") or "").strip()
    if cp and cp != ".":
        print(cp)
        sys.exit(0)
sys.exit(3)
PY
}

if [[ -z "$PROJECT_ROOT" ]]; then
    PROJECT_ROOT="$(resolve_project_root "$GH_REPO")" || {
        echo "ERROR: 解析不到 '$GH_REPO' 的本地 checkout（workspace.json 里没有 owner/repo 精确匹配的条目）" >&2
        echo "       ⇒ 用 --project-root <绝对路径> 显式指定" >&2
        exit 3
    }
fi
PROJECT_ROOT="$(realpath "$PROJECT_ROOT" 2>/dev/null || true)"
if [[ -z "$PROJECT_ROOT" || ! -d "$PROJECT_ROOT" ]]; then
    echo "ERROR: 目标仓 checkout 不存在: ${PROJECT_ROOT:-<空>}" >&2
    exit 3
fi

# ── 目标仓布局预检（只补全 rdd-workflow 系仓的占位稿）──────────────────────────
# ⚠ 判据只收**流程真实依赖**的文件：硬门禁脚本（命令 Step 2.5 / 后端第 4 步都要跑它）。
#   `skills/add-improve/scripts/from_issue.py` **不收** —— 「无稿新建」分支已移除，本流程不调它
#   （把它当判据 ⇒ 上游删该文件时本通道假红 exit 3）。
for f in skills/rdd-workflow-brainstorm/scripts/pre_create_brainstorm_check.sh; do
    if [[ ! -f "$PROJECT_ROOT/$f" ]]; then
        echo "ERROR: 目标仓不是 rdd-workflow 布局（缺 $f）" >&2
        echo "       ⇒ 本通道只补全 rdd-workflow 系仓的 CI 占位稿" >&2
        exit 3
    fi
done
# ⚠ 工作树是否干净 / 是否与 origin/master 同步 ⇒ **由命令文件的 Step 2.5 五态判定**负责
#   （「本地已有补全稿」也是脏工作树，脚本层一刀切拒绝会把重跑挡死）⇒ 脚本不重复该判据。

PROMPT="读取 $REPO_ROOT/commands/issue-to-improvement.md，按其中 Step 1 → Step 4 执行：
处理 issue $GH_REPO#$ISSUE，目标仓 checkout = $PROJECT_ROOT。
不要自行改流程或另写步骤 —— 命令文件是唯一真源。
报告严格按命令文件 Step 4 的契约输出：末行必须原样是其中规定的三种 DELEGATED_SESSION 行之一（顶格、不加反引号、不加额外字符）。"

if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[DRY-RUN] issue: $GH_REPO#$ISSUE"
    echo "[DRY-RUN] project_root: $PROJECT_ROOT"
    echo "[DRY-RUN] would run: opencode run --agent plan --session <new-id> <prompt>"
    echo "--- prompt ---"
    echo "$PROMPT"
    exit 0
fi

# ⚠ `I2I_SESSION_ID` 仅供测试注入**唯一** id 用；传入已存在的 id 会变成**续接旧会话**，
#   不属于本通道支持的用法。
SESSION_ID="${I2I_SESSION_ID:-ses_i2i_$(date +%s)_$RANDOM}"
# ⚠ `delegate` 是同步面：opencode run 要等后端跑完才返回。
#   实测后端补全 + metis 审查约 13~18 分钟 ⇒ 默认预算 1800s。
#   ⚠ 超时只杀编排会话，**后端可能仍在跑**（查目标仓 .rddf/state/ledger.jsonl）。
DISPATCH_TIMEOUT="${I2I_DISPATCH_TIMEOUT:-1800}"
echo "DISPATCH: issue=$GH_REPO#$ISSUE project_root=$PROJECT_ROOT session=$SESSION_ID"

OUT="$(mktemp /tmp/opencode/i2i-out.XXXXXX 2>/dev/null || mktemp)" || exit 4
trap 'rm -f "$OUT"' EXIT

cd "$REPO_ROOT" || exit 4
timeout "$DISPATCH_TIMEOUT" opencode run --agent plan --session "$SESSION_ID" "$PROMPT" | tee "$OUT"
rc=${PIPESTATUS[0]}
if [[ $rc -eq 124 ]]; then
    echo "DISPATCH_TIMEOUT: opencode run 超过 ${DISPATCH_TIMEOUT}s 被终止（后端可能仍在跑：查目标仓 .rddf/state/ledger.jsonl）" >&2
    exit 4
fi
if [[ $rc -ne 0 ]]; then
    echo "DISPATCH_FAILED: opencode run 退出码 $rc" >&2
    exit 4
fi

# 只认命令文件 Step 4 规定的三种末行形态；拿不到「已交付的后端 session id」⇒ 判失败。
LINE="$(grep -E '^DELEGATED_SESSION: ' "$OUT" | tail -n 1)"
case "$LINE" in
    "DELEGATED_SESSION: skipped-complete")
        echo "DISPATCHED: skipped-complete"
        exit 0
        ;;
    DELEGATED_SESSION:\ ses_*)
        echo "DISPATCHED: delegated_session=${LINE#DELEGATED_SESSION: }"
        exit 0
        ;;
    *)
        echo "DISPATCH_FAILED: 未获得已交付的后端 session（${LINE:-报告里没有 DELEGATED_SESSION 行}）" >&2
        exit 4
        ;;
esac
