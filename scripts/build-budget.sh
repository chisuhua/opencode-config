#!/usr/bin/env bash
# 构建作业预算的公共入口（ADR-build-concurrency-budget D1 / D10 #2）。
# ⚠ 真源在 lib/build-budget.ts —— 本文件**只做转发**，不复述公式（复述 = 第二真源，必漂）。
# stdout 只输出一个整数，可直接嵌入（与 ADR D5 / D7 的 token **逐字一致**）：
#   cmake --build <dir> -j"$($HOME/.config/opencode/scripts/build-budget.sh)"
set -uo pipefail

here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
lib="$here/../lib/build-budget.ts"
bun_bin=$(command -v bun 2>/dev/null || echo "$HOME/.bun/bin/bun")

if [ ! -f "$lib" ] || [ ! -x "$bun_bin" ]; then
  # D8：预算不可用 ⇒ 输出 1（唯一的带内降级），绝不输出空串把命令变成裸 `-j`
  echo "build-gate: 预算不可用（缺 bun 或 lib/build-budget.ts）⇒ 请用 -j1" >&2
  echo 1
  exit 0
fi

exec "$bun_bin" "$lib" "$@"
