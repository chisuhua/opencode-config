#!/usr/bin/env python3
"""lesson-mining 每日摘要 → 上游 rdd-workflow issue（通道 B：gh issue create）。

用法：
  python3 scripts/lesson-mining-submit-issue.py --md /tmp/opencode/lesson-mining/2026-12-29.md \
      --date 2026-12-29 --since 2026-12-27 [--dry-run]

行为：
  1. 从 `mine_lessons.py` 的 md 读检测器分布，生成标题/正文
  2. 去重：在目标仓全部 issue 里找 `lesson-mining-daily-<date>` 标记，命中 ⇒ 打印已有 URL，不重复创建
     （**查询失败会抛错并中止** —— 不能与「不存在」混同，否则会重复建 issue）
  3. `gh issue create -R <repo> --title ... --body-file ... --label needs-proposal,manual,needs-triage`
  4. 打印 issue URL；失败退出非 0
  5. 可选：把 issue 交给 `scripts/issue-to-improvement.sh`（= `commands/issue-to-improvement.md` 的
     机器入口）派发工程会话补全改进提案。
     ⚠ **默认不派发**（`LESSON_MINING_AUTO_DELEGATE=1` 才开），且**聚合摘要类 issue 一律跳过**
     —— 日摘要正文自述「候选 ≠ 结论」，不是「意图已定的单候选」，自动铸成 `待审` 稿会污染待审池。
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

DEFAULT_REPO = "chisuhua/rdd-workflow"
DEFAULT_LABELS = "needs-proposal,manual,needs-triage"

DET_ROW = re.compile(r"^\|\s*`([a-z_]+)`\s*\|\s*(\d+)\s*\|\s*$")
TOTAL = re.compile(r"候选总数：(\d+)\s*类")


def parse_md(md: Path) -> tuple[int, list[tuple[str, int]]]:
    classes = 0
    rows: list[tuple[str, int]] = []
    for line in md.read_text(encoding="utf-8").splitlines():
        m = TOTAL.search(line)
        if m:
            classes = int(m.group(1))
        d = DET_ROW.match(line)
        if d and d.group(1) not in ("detector",):
            rows.append((d.group(1), int(d.group(2))))
    return classes, rows


def build(date: str, since: str, classes: int, rows: list[tuple[str, int]]) -> tuple[str, str]:
    title = f"[lesson-mining] {date} 每日会话教训候选（{classes} 类）"
    table = "\n".join(f"| `{name}` | {count} |" for name, count in rows)
    body = (
        "`lesson-mining-daily` 每日自动产出（**只读**：会话库 → `mine_lessons.py` 文本检测器）。"
        "**候选 ≠ 结论**，需 P3 复核。\n\n"
        f"- 日期：{date}\n- 窗口：`--since {since}`\n"
        f"- 候选：{classes} 类\n"
        f"- 本地完整清单：`/tmp/opencode/lesson-mining/{date}.md`（含证据截断，不入库）\n\n"
        "| 检测器 | 候选数 |\n|---|---:|\n"
        f"{table}\n\n"
        "> 已知噪音：`guard_selfhit` / `self_correction` 会把 tool 输出（读到的文件内容）当模型自述（见已提 issue）。\n\n"
        f"<!-- lesson-mining-daily-{date} -->\n"
    )
    return title, body


def run_gh(args: list[str]) -> subprocess.CompletedProcess:
    return subprocess.run(["gh", *args], capture_output=True, text=True, timeout=60)


def find_existing(repo: str, marker: str) -> str | None:
    """找已存在的 issue URL；**查询失败必须抛错**，不能与「不存在」混同。

    混同的后果：GitHub API 抖动 ⇒ 误判「不存在」⇒ **重复建 issue** + 连带重复派发 LLM。

    ⚠ 用服务端 `--search` 检索 marker，**不用** `--limit N` 全量拉取后内存过滤 ——
      issue 数超过 N 时旧日期的 marker 落在截断页外 ⇒ 同样误判「不存在」。
    """
    r = run_gh(["issue", "list", "--repo", repo, "--state", "all",
                "--search", f'"{marker}" in:body', "--limit", "50",
                "--json", "url,body"])
    if r.returncode != 0:
        raise RuntimeError(f"gh issue list 失败: {r.stderr.strip() or r.returncode}")
    try:
        items = json.loads(r.stdout or "[]")
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"gh issue list 输出不可解析: {exc}") from exc
    for it in items:
        if marker in (it.get("body") or ""):
            return it.get("url")
    return None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--md", required=True, help="mine_lessons.py 产出的 md 路径")
    ap.add_argument("--date", required=True, help="YYYY-MM-DD")
    ap.add_argument("--since", required=True, help="导出窗口 --since 的日期")
    ap.add_argument("--repo", default=DEFAULT_REPO)
    ap.add_argument("--labels", default=DEFAULT_LABELS)
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()

    md = Path(a.md)
    if not md.is_file():
        print(f"NO_MD: {md}", file=sys.stderr)
        return 2
    classes, rows = parse_md(md)
    if not rows:
        print(f"NO_CANDIDATE_ROWS: {md}（跳过提 issue）")
        return 0
    title, body = build(a.date, a.since, classes, rows)
    marker = f"lesson-mining-daily-{a.date}"

    if a.dry_run:
        print(f"[DRY-RUN] title: {title}\n--- body ---\n{body}--- labels: {a.labels} repo: {a.repo}")
        return 0

    try:
        existing = find_existing(a.repo, marker)
    except RuntimeError as exc:
        # 查询失败 ≠ 不存在 ⇒ 中止，**不要**建新 issue（否则重复建 + 重复烧 LLM）
        print(f"LIST_FAIL: {exc}", file=sys.stderr)
        return 1
    if existing:
        print(f"EXISTS: {existing}")
        # 幂等重跑入口：若该 issue 的占位稿还没被补全，重跑本脚本会再派一次（命令文件的
        # Step 2.5 会按 issue 号精确判定完成度 ⇒ 已补全则跳过，不重复评论）。
        # ⚠ 本脚本产出的 issue **恒为日聚合摘要** ⇒ 正文命中 AGGREGATE_MARKERS ⇒
        #   `_dispatch_to_improvement` 会恒跳过 ⇒ 这条自愈路径对**本脚本自己的 issue** 不成立，
        #   它只在**未来把本脚本用于单候选 issue** 时才有意义。
        _dispatch_to_improvement(existing, a.repo)
        return 0

    with tempfile.NamedTemporaryFile("w", suffix=".md", encoding="utf-8", delete=False) as fh:
        fh.write(body)
        body_path = fh.name
    try:
        r = run_gh(["issue", "create", "--repo", a.repo, "--title", title,
                    "--body-file", body_path, "--label", a.labels])
    finally:
        Path(body_path).unlink(missing_ok=True)
    if r.returncode != 0:
        print(f"CREATE_FAIL: {r.stderr.strip()}", file=sys.stderr)
        return 1
    url = r.stdout.strip().splitlines()[-1] if r.stdout.strip() else ""
    print(f"CREATED: {url}")

    _dispatch_to_improvement(url, a.repo)
    return 0


# 聚合摘要类 issue 的特征串：正文自述「候选 ≠ 结论」或带每日摘要 marker。
# 这类 issue 的内容是**统计表 + 已知噪音声明**，不是「意图已定的单候选」⇒ 不能自动铸成待审提案。
AGGREGATE_MARKERS = ("候选 ≠ 结论", "lesson-mining-daily")


def _dispatch_to_improvement(url: str, repo: str) -> None:
    """把 issue 交给 commands/issue-to-improvement.md 的机器入口处理。

    流程真源在 `commands/issue-to-improvement.md`；本函数只做四件事：
    抠 issue 号 → 查正文判定是不是「意图已定的单候选」→ 调 `scripts/issue-to-improvement.sh` → 打印结果。

    - **默认不自动派发**（`LESSON_MINING_AUTO_DELEGATE=1` 才开）：每日自动化默认铸 `待审` 稿
      会把「候选 ≠ 结论」的统计摘要变成待审池里的提案。
    - 聚合摘要类 issue（见 `AGGREGATE_MARKERS`）即使开了开关也**跳过** ⇒ 需人工 P3 复核后逐条提单候选 issue。
    - 派发失败**不致命**（issue 已经提成功了，提案可以之后手工补）。
    """
    if os.environ.get("LESSON_MINING_AUTO_DELEGATE", "0") != "1":
        print("DELEGATE_SKIPPED: 自动派发默认关闭（LESSON_MINING_AUTO_DELEGATE=1 才开）")
        return

    m = re.search(r"/issues/(\d+)(?:[/?#]|$)", url)
    if not m:
        print(f"DELEGATE_SKIPPED: 无法从 URL 解析 issue 号（{url!r}）")
        return
    num = m.group(1)

    # 来源门禁：聚合摘要不是「意图已定的单候选」⇒ 不自动铸稿。
    r = run_gh(["issue", "view", num, "--repo", repo, "--json", "body"])
    if r.returncode != 0:
        print(f"DELEGATE_SKIPPED: 读 issue #{num} 正文失败（{r.stderr.strip()}）")
        return
    try:
        ibody = (json.loads(r.stdout or "{}").get("body") or "")
    except json.JSONDecodeError:
        ibody = ""
    hit = [k for k in AGGREGATE_MARKERS if k in ibody]
    if hit:
        print(f"DELEGATE_SKIPPED: issue #{num} 是聚合摘要（命中 {hit}）⇒ "
              "需人工 P3 复核选定单候选后逐条提 issue 再派发")
        return

    script = Path(__file__).resolve().parent / "issue-to-improvement.sh"
    if not script.is_file():
        print(f"DELEGATE_SKIPPED: 缺脚本 {script}")
        return

    inner_timeout = int(os.environ.get("I2I_DISPATCH_TIMEOUT", "600"))
    env = {**os.environ, "I2I_DISPATCH_TIMEOUT": str(inner_timeout)}
    try:
        proc = subprocess.run(
            ["bash", str(script), "--issue", num, "--repo", repo],
            capture_output=True, text=True, timeout=inner_timeout + 60, env=env,
        )
    except subprocess.TimeoutExpired:
        print(f"DELEGATE_FAILED: 派发超时（>{inner_timeout + 60}s）；issue 已提成功，提案可事后手工补")
        return
    except OSError as exc:
        print(f"DELEGATE_FAILED: 无法启动派发脚本: {exc}")
        return
    if proc.returncode != 0:
        print(f"DELEGATE_FAILED: rc={proc.returncode} {proc.stderr.strip()}")
        return
    for line in proc.stdout.splitlines():
        if line.startswith(("DISPATCH:", "DISPATCHED:", "DELEGATED_SESSION:")):
            print(line)


if __name__ == "__main__":
    raise SystemExit(main())
