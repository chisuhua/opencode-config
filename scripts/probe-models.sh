#!/usr/bin/env bash
# scripts/probe-models.sh —— 模型 / 通道的**实跑探针**（"可用"的唯一权威判据）
#
# 为什么必须实跑：`opencode models` 只证明 ID **在目录里**，证明不了
#   ① provider 404 / 模型不在套餐 / 区域限制（403）/ 模型退役（410）
#   ② 额度耗尽（402 insufficient balance / 429 quota / 429 token-plan limit）
#   ③ 免费档滚动窗口用光（429 free-limit）—— **目录里永远在，运行时才死**
#   ④ 工具调用丢键 / 空参数载荷（模型级缺陷，目录查不出来）
# ⇒ 降级链的候选**必须**逐个实跑过才能进链（v2.96 / v2.97 的既有做法）。
#
# ⚠ **探针形态必须贴近生产**：探针任务默认**强制一次工具调用**
#   （`glob` 读探针工作目录里的 *.ts）⇒ 走「模型 → 工具 → 模型回传」的**两轮**链路。
#   单轮「只回复 OK」**测不出**「第 2 轮才撞额度」的形态 —— 实测：
#   `alibaba-token-plan-cn/qwen3.8-flash` 单轮通过、工具回传后第 2 轮即
#   `provider.quota/429 Allocated quota exceeded` ⇒ 只看单轮会把"半可用"判成"可用"。
#
# 用法：
#   scripts/probe-models.sh                        # 探当前配置的候选清单（agent 模型 + 降级链）
#   scripts/probe-models.sh <model> [model...]     # 探指定模型
#   scripts/probe-models.sh --agent explore <m...> # 指定 agent（默认 general）
#   scripts/probe-models.sh --timeout 180 <m...>   # 单个探针超时（秒，默认 120）
#   scripts/probe-models.sh --simple               # 单轮形态（只发一句话，不做工具调用）
#
# 输出：每行 `OK|FAIL  <model>  <工具调用数/参数形态/错误类别>`；退出码 = FAIL 数量（0 = 全通过）。
#
# ⚠ **会话卫生（本脚本存在的另一半理由）**：探针会创建**真实会话**，
#   而 opencode 的会话库存是**全局**的 ⇒ 在项目 cwd 里探针会把
#   "Greeting / OK / (untitled)" 这类垃圾会话写进**真实项目的会话历史**。
#   ⇒ 本脚本把两件事写死：
#     ① 工作目录 = ${PROBE_DIR:-/tmp/opencode/probe}/work（**不进真实项目目录**）
#     ② 每次探针都带 `--archived`（会话不进会话列表，可事后归档清理）
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROBE_DIR="${PROBE_DIR:-/tmp/opencode/probe}"
WORK_DIR="$PROBE_DIR/work"
OPENCODE_BIN="${OPENCODE_BIN:-$(command -v opencode || true)}"
TIMEOUT="${TIMEOUT:-120}"
AGENT="general"
SIMPLE=0
TOOL_PROMPT="用 glob 列出当前目录下 *.ts 文件的文件名"
SIMPLE_PROMPT="只回复 OK 两个字"

usage() { sed -n '2,40p' "${BASH_SOURCE[0]}"; }

MODELS=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help) usage; exit 0 ;;
    --agent) AGENT="${2:?--agent 需要值}"; shift 2 ;;
    --timeout) TIMEOUT="${2:?--timeout 需要值}"; shift 2 ;;
    --simple) SIMPLE=1; shift ;;
    --) shift; MODELS+=("$@"); break ;;
    -*) echo "未知参数: $1" >&2; exit 2 ;;
    *) MODELS+=("$1"); shift ;;
  esac
done

# ── 候选清单（未显式给模型时）：生效配置的 agent 模型 + 降级链候选 ──────────
if [[ ${#MODELS[@]} -eq 0 ]]; then
  MODELS=()
  while IFS= read -r m; do
    [[ -n "$m" ]] && MODELS+=("$m")
  done < <(python3 - "$ROOT" <<'PY'
import json, sys
root = sys.argv[1]
out = []

def load_jsonc(path):
    lines = open(path, encoding="utf-8").read().split("\n")
    kept = [l for l in lines if not l.strip().startswith("//")]
    return json.loads("\n".join(kept))

# ⚠ **解析失败必须硬失败**（不许静默）：静默退化成「空清单」会让探针覆盖面无声收缩，
#   而「13/13 全通」这类结论最容易被误读成「全都验过了」⇒ 这里 exit 2 + 明确信息。
try:
    cfg = load_jsonc(f"{root}/opencode.jsonc")
except Exception as exc:
    sys.stderr.write(f"probe-models: 解析 {root}/opencode.jsonc 失败：{exc}\n")
    sys.exit(2)
agents = cfg.get("agent") or {}
if not agents:
    sys.stderr.write(f"probe-models: {root}/opencode.jsonc 里没有 agent 段 ⇒ 拒绝在空清单上跑探针\n")
    sys.exit(2)
for name, spec in agents.items():
    m = spec.get("model") if isinstance(spec, dict) else None
    if isinstance(m, str) and m:
        out.append(m)
try:
    fb = json.load(open(f"{root}/model-fallback.json", encoding="utf-8"))
except Exception as exc:
    sys.stderr.write(f"probe-models: 解析 {root}/model-fallback.json 失败：{exc}\n")
    sys.exit(2)
chains = fb.get("chains") or {}
if not chains:
    sys.stderr.write(f"probe-models: {root}/model-fallback.json 里没有 chains ⇒ 拒绝在空清单上跑探针\n")
    sys.exit(2)
for agent, chain in chains.items():
    for item in chain:
        pid, mid = item.get("providerID"), item.get("id")
        if pid and mid:
            out.append(f"{pid}/{mid}")

seen, uniq = set(), []
for m in out:
    if m not in seen:
        seen.add(m)
        uniq.append(m)
print("\n".join(uniq))
PY
)
fi

if [[ ${#MODELS[@]} -eq 0 ]]; then
  echo "没有可探的模型（配置解析失败？脚本已在解析处硬失败）" >&2
  exit 2
fi
if [[ -z "$OPENCODE_BIN" ]]; then
  echo "找不到 opencode 可执行文件" >&2
  exit 2
fi

mkdir -p "$WORK_DIR" || { echo "无法创建探针目录 $WORK_DIR" >&2; exit 2; }
if [[ $SIMPLE -eq 0 ]]; then
  for f in alpha beta gamma; do printf 'export const %s = 1\n' "$f" > "$WORK_DIR/$f.ts"; done
fi

# ── 目录存在性（先查目录，省掉必然失败的探针）────────────────────────────────
CATALOG="$(cd "$WORK_DIR" && "$OPENCODE_BIN" models 2>/dev/null | tr -d '\r')"

# 两类失败**分列计数**（口径不同 ⇒ 处置不同）：
#   · 通道/额度类（provider 报错：402/429/404/401…）⇒ 该模型**额度/可用性**不稳 ⇒ 排序问题；
#   · 能力类（工具调用丢键 / 空参数 / 根本没调工具）⇒ 该模型**能力**有缺陷 ⇒ 与额度无关，
#     **不能**据此把它挪到链尾（会把「能力缺陷」误当「额度不稳」）。
FAILED_CHANNEL=0
FAILED_CAPABILITY=0
for model in "${MODELS[@]}"; do
  base="${model%%#*}"
  if ! grep -qxF "$base" <<<"$CATALOG"; then
    printf 'FAIL  %-46s  catalog: 该 ID 不在 opencode models 目录里（解析期即死，降级接不住）\n' "$model"
    FAILED_CHANNEL=$((FAILED_CHANNEL + 1))
    continue
  fi

  prompt="$TOOL_PROMPT"; [[ $SIMPLE -eq 1 ]] && prompt="$SIMPLE_PROMPT"
  out="$(cd "$WORK_DIR" && timeout "$TIMEOUT" "$OPENCODE_BIN" run --archived --format json \
          -m "$model" --agent "$AGENT" "$prompt" 2>&1)"
  rc=$?

  if [[ $rc -eq 124 ]]; then
    printf 'FAIL  %-46s  timeout: %ss 内无响应\n' "$model" "$TIMEOUT"
    FAILED_CHANNEL=$((FAILED_CHANNEL + 1))
    continue
  fi

  raw_file="$(mktemp "$PROBE_DIR/probe-raw.XXXXXX")"
  printf '%s\n' "$out" > "$raw_file"
  parsed="$(python3 - "$raw_file" <<'PY'
import json, sys

tools = bad = 0
reply = ""
err = ""
try:
    fh = open(sys.argv[1], encoding="utf-8", errors="replace")
except Exception:
    fh = None
if fh:
    for line in fh:
        line = line.strip()
        if not line.startswith("{"):
            continue
        try:
            d = json.loads(line)
        except Exception:
            continue
        t = d.get("type")
        if t == "tool_use":
            p = d.get("part") or {}
            st = p.get("state") or {}
            inp = st.get("input")
            tools += 1
            if not isinstance(inp, dict) or not inp:
                bad += 1
            elif not any(k in inp for k in ("pattern", "command", "path", "filePath", "query")):
                bad += 1
        elif t == "text":
            reply += ((d.get("part") or {}).get("text") or "")
        elif t == "error":
            e = d.get("error") or {}
            etype = str(e.get("type") or "error")
            estat = str(e.get("status") or "?")
            emsg = str(e.get("message") or "")[:110]
            err = etype + "/" + estat + ": " + emsg
print(str(tools) + "|" + str(bad) + "|" + reply.strip()[:24] + "|" + err)
PY
)" 2>/dev/null
  rm -f "$raw_file"
  IFS='|' read -r n_tools n_bad reply err <<<"$parsed"
  n_tools="${n_tools:-0}"; n_bad="${n_bad:-0}"; reply="${reply:-}"; err="${err:-}"

  if [[ -n "$err" ]]; then
    printf 'FAIL[通道]  %-44s  %s\n' "$model" "$err"
    FAILED_CHANNEL=$((FAILED_CHANNEL + 1))
  elif [[ -n "$reply" ]]; then
    if [[ "$n_bad" == "0" ]]; then
      printf 'OK         %-44s  tools=%-2s bad_args=%-2s reply="%s"\n' "$model" "$n_tools" "$n_bad" "$reply"
    else
      printf 'FAIL[能力]  %-44s  工具调用参数丢键/空参数（bad_args=%s）—— **能力缺陷，不是额度不稳**\n' "$model" "$n_bad"
      FAILED_CAPABILITY=$((FAILED_CAPABILITY + 1))
    fi
  else
    printf 'FAIL[通道]  %-44s  无文本回复（rc=%s）\n' "$model" "$rc"
    FAILED_CHANNEL=$((FAILED_CHANNEL + 1))
  fi
done

echo
echo "探针目录：$WORK_DIR（会话带 --archived，不进会话列表）"
echo "通道/额度类失败：$FAILED_CHANNEL / ${#MODELS[@]}（402/429/404/401… ⇒ 排序问题）"
echo "能力类失败：$FAILED_CAPABILITY / ${#MODELS[@]}（工具调用丢键/空参数 ⇒ 模型能力问题，**不据此改排序**）"
exit $((FAILED_CHANNEL + FAILED_CAPABILITY > 0 ? 1 : 0))
