/**
 * commit-gate —— **层 1b 纯逻辑单测**（`docs/adr/ADR-commit-verification-gate.md` D2 / D5）
 *
 * 覆盖：① **命令识别矩阵**（ADR D5 的解析口径 + 提交形态闭口 + 必须单独成段 + 命令替换 + 判定对象可定位）；
 * ② **三判据组合**（D2）。
 * ⚠ fixture 硬规则：独立父目录（`mkdtempSync`）、**禁读真实 HOME**、真实文件形状。
 */
import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import {
  DECLARATION_REL,
  checkCommitForm,
  detectCommitInvocation,
  evaluateCommitGate,
  readDeclaration,
  tokenizeCommand,
} from "../lib/commit-gate.ts"

function makeRepo(): string {
  const root = mkdtempSync(path.join(tmpdir(), "cg-"))
  mkdirSync(path.join(root, ".rddf"), { recursive: true })
  return root
}

// ════════════════════════════════════════════════════════
// D5 命令识别矩阵
// ════════════════════════════════════════════════════════
describe("D5 命令识别：命中 commit 的形态", () => {
  const hits = [
    "git commit",
    "git commit -m 'fix: x'",
    "git -c user.name=x commit -m 'x'",
    "GIT_AUTHOR_NAME=x git commit -m 'x'",
    "git commit --no-verify -m 'x'",
    "git --namespace ns commit -m 'x'",
    "git commit -m 'x' --author 'A <a@b>'",
  ]
  for (const cmd of hits) {
    test(`命中：${cmd}`, () => {
      const r = detectCommitInvocation(cmd)
      expect(r.isCommit, `未识别为 commit：${cmd}`).toBe(true)
      expect(r.block, `不应被闭口拦下：${cmd}`).toBeUndefined()
    })
  }
})

describe("D5 命令词与兜底扫描（引号命令词 / 不把字面量当命令）", () => {
  test('`"git" commit -m x` ⇒ 识别为 commit（引号包住的命令词也是命令词）', () => {
    const r = detectCommitInvocation('"git" commit -m x')
    expect(r.isCommit).toBe(true)
    expect(r.block).toBeUndefined()
  })
  test("`echo git commit` ⇒ 不命中（字面量不是命令词）", () => {
    expect(detectCommitInvocation("echo git commit").isCommit).toBe(false)
  })
  // ⚠ 第 6 轮的两条 fail-open 回归
  test("`git commit -F - <<'MSG' && git push --force origin main` ⇒ 拒（标记行**尾部**是命令）", () => {
    const cmd = "git commit -F - <<'MSG' && git push --force origin main\nfix: x\nMSG"
    const r = detectCommitInvocation(cmd)
    expect(r.isCommit).toBe(true)
    expect(r.block).toContain("单独成段")
  })
  test("`git commit -F - <<'MSG' ; git push --force origin main` ⇒ 拒（另一分隔符形态）", () => {
    const cmd = "git commit -F - <<'MSG' ; git push --force origin main\nfix: x\nMSG"
    expect(detectCommitInvocation(cmd).block).toBeTruthy()
  })
  test("`GIT_AUTHOR_NAME=\"x\" git commit -m \"y\"` ⇒ 识别为 commit（值带引号的赋值前缀）", () => {
    const r = detectCommitInvocation('GIT_AUTHOR_NAME="x" git commit -m "y"')
    expect(r.isCommit).toBe(true)
    expect(r.block).toBeUndefined()
  })
  test('`"sudo" git commit -m x` ⇒ 拒（引号包住的包装命令仍是包装命令）', () => {
    const r = detectCommitInvocation('"sudo" git commit -m x')
    expect(r.isCommit).toBe(true)
    expect(r.block).toBeTruthy()
  })
  test('`VAR="a b" timeout 10 git commit` ⇒ 拒（引号值 + 包装命令）', () => {
    const r = detectCommitInvocation('VAR="a b" timeout 10 git commit')
    expect(r.isCommit).toBe(true)
    expect(r.block).toBeTruthy()
  })
  test("`git commit -m x &\n` / `git commit -m x &;` ⇒ 拒（末位 `&` 后可跟纯分隔符）", () => {
    expect(detectCommitInvocation("git commit -m x &\n").block).toContain("单独成段")
    expect(detectCommitInvocation("git commit -m x &;").block).toContain("单独成段")
  })
  test("`git commit -m \"&\"` ⇒ 放行（带引号的 `&` 是数据，不是分隔符）", () => {
    expect(detectCommitInvocation('git commit -m "&"').block).toBeUndefined()
  })
  test("`git commit -m x &> /dev/null` ⇒ 放行（`&>` 是重定向，不是后台执行）", () => {
    expect(detectCommitInvocation("git commit -m x &> /dev/null").block).toBeUndefined()
  })
  test("`git commit -F - <<'MSG' … MSG` ⇒ 放行（heredoc 正文是数据）", () => {
    const cmd = "git commit -F - <<'MSG'\nfix: x\n\nbody\nMSG"
    const r = detectCommitInvocation(cmd)
    expect(r.isCommit).toBe(true)
    expect(r.block).toBeUndefined()
  })
  test("heredoc 正文里的 `git commit` ⇒ 不命中（数据不是命令）", () => {
    const cmd = "cat > /tmp/x.md <<EOF\nplease git commit -m oops\nEOF"
    expect(detectCommitInvocation(cmd).isCommit).toBe(false)
  })
})

describe("V18 命令词的引用 / 转义还原（ADR Rev 3 D5③）", () => {
  const recognized = [
    '"git" commit -m x',
    "g\\it commit -m x",
    "$'git' commit -m x",
    '$"git" commit -m x',
    "git c\\ommit -m x",
  ]
  for (const cmd of recognized) {
    test(`识别为 commit：${cmd}`, () => {
      expect(detectCommitInvocation(cmd).isCommit, `未识别为 commit：${cmd}`).toBe(true)
    })
  }
  test("`git\\ commit -m x`（转义空格 ⇒ 一个词 `git commit`，bash 不执行）⇒ 不得识别为 commit", () => {
    expect(detectCommitInvocation("git\\ commit -m x").isCommit).toBe(false)
  })
  test("`git commit -m 'a\\b'` ⇒ 放行（单引号内反斜杠是字面量）", () => {
    expect(detectCommitInvocation("git commit -m 'a\\b'").block).toBeUndefined()
  })
  test("`git commit -m \"a\\\\b\"` ⇒ 放行（双引号内转义）", () => {
    expect(detectCommitInvocation('git commit -m "a\\\\b"').block).toBeUndefined()
  })
  test("`echo a\\ b` ⇒ 仍是一个 token（还原不得把词切开）", () => {
    const toks = tokenizeCommand("echo a\\ b").map((t) => t.value)
    expect(toks).toEqual(["echo", "a b"])
  })
})

describe("V13–V15 heredoc 预处理（单遍 + 跨行引号）", () => {
  test("AC1 跨行引号里的 `<<` 不是标记 ⇒ 真命令不得漏判", () => {
    const cmd = "bash -c \"line1\n<<'EOF'\n\" ; git commit -m x"
    const r = detectCommitInvocation(cmd)
    expect(r.isCommit, "跨行引号内的 `<<` 被当标记 ⇒ 吞掉真命令").toBe(true)
  })
  test("AC2a 合法 heredoc 提交 ⇒ 放行", () => {
    const cmd = "git commit -F - <<'MSG'\nsubject\nMSG"
    expect(detectCommitInvocation(cmd).block).toBeUndefined()
  })
  test("AC2a 正文含 `git commit` 且段首 `bash x.sh` ⇒ 不拦（正文是数据）", () => {
    const cmd = "bash scripts/x.sh <<'EOF'\nsome git commit text\nEOF"
    expect(detectCommitInvocation(cmd).block).toBeUndefined()
  })
  test("AC2b 标记行尾部保留 ⇒ `&& git push --force` 仍参与判定（拒：单独成段）", () => {
    const cmd = "git commit -F - <<'MSG' && git push --force origin main\nbody\nMSG"
    const r = detectCommitInvocation(cmd)
    expect(r.isCommit).toBe(true)
    expect(r.block).toContain("单独成段")
  })
  test("AC3 跨行引号合法提交 ⇒ 放行", () => {
    expect(detectCommitInvocation('git commit -m "a\nb"').block).toBeUndefined()
  })
  test("标记行尾部挂**未闭合 `$'…'`** ⇒ 命令行未完成 ⇒ `<<` 不是标记 ⇒ 真命令不得漏判", () => {
    // bash 实测：`cat <<EOF $'` 的 `$'` 跨行闭合 ⇒ heredoc 才在**之后**开始 ⇒ 末行的 git commit 真执行
    const cmd = "cat <<EOF $'\nx\n'\nEOF\ngit commit -m x"
    expect(
      detectCommitInvocation(cmd).isCommit,
      "未闭合 `$'…'` 让标记行被判成引号平衡 ⇒ 剥掉后续行 ⇒ 漏判真命令",
    ).toBe(true)
  })
  test("H5 终止行判定与 bash 一致：普通 `<<` 要求整行相等（`EOF ` 尾随空格 ⇒ 不终止 ⇒ 其后正文仍是数据）", () => {
    // ⚠ 正文里放一条**真命令**：若终止行判定过宽（把 `EOF ` 当终止行）⇒ 它会被当命令 ⇒ 可判别
    const cmd = "bash x.sh <<'EOF'\nEOF \ngit commit -m sneaky\nEOF"
    expect(
      detectCommitInvocation(cmd).isCommit,
      "尾随空格的 `EOF ` 被当终止行 ⇒ 正文里的命令被误当命令",
    ).toBe(false)
  })
})

describe("D9⑯ 引号包住的子命令 ⇒ fail-closed 误拒（已知误拒面，非需求）", () => {
  // ⚠ ADR D9⑯：`parseGitSubcommandIndex` 默认拒 quoted 子命令（`allowQuotedSub = false`）⇒
  //   门禁判「无法解析 `git` 的子命令 ⇒ 拒绝」。方向 **fail-closed**（拒的是**会执行**的命令 ⇒
  //   最坏后果是误拒，不是漏放）。本用例只**钉住当前行为**：若将来放开 `allowQuotedSub`，
  //   这里会红 ⇒ 届时须同步改 ADR D9⑯ 并补「tokenizer 词值还原 vs 子命令槽位」的判定面说明。
  for (const cmd of ['git "commit" -m x', 'git "status"', 'git -c k=v "commit" -m x']) {
    test(`fail-closed 误拒：${cmd}`, () => {
      const r = detectCommitInvocation(cmd)
      expect(r.isCommit).toBe(true)
      expect(r.block, "应命中 fail-closed 拒绝理由").toContain("无法解析 `git` 的子命令")
    })
  }
})

describe("只有全局选项、没有子命令候选的 git ⇒ 不是 commit（2026-12-09 误拒修正）", () => {
  // `git --version` / `--exec-path` 一类只读命令曾被 fail-closed 判成 commit 并拒绝；
  // 它们**有参数但没有任何非选项 token** ⇒ 在本门禁的 argv 语义内不产生提交 ⇒ 必须放行。
  // 裸 `git`（无参数）仍按 D5⑥ fail-closed；引号子命令（上面 D9⑯）仍 fail-closed。
  for (const cmd of [
    "git --version",
    "git --exec-path",
    "git -c foo=bar --version",
    "git --no-pager --version",
    "cd /x && git --version; echo hi",
  ]) {
    test(`不是 commit：${cmd}`, () => {
      const r = detectCommitInvocation(cmd)
      expect(r.isCommit).toBe(false)
      expect(r.block).toBeUndefined()
    })
  }
})

describe("D5⑪ 解释器闭口（把 git 交给另一个解释器 ⇒ 拒）", () => {
  const interpreters = [
    'bash -c "git commit -m x"',
    "sh -c 'git commit -m x'",
    'eval "git commit -m x"',
    'ssh host "git commit -m x"',
    "docker exec ctr git commit -m x",
    "xargs git commit -m x",
    "sudo bash -c 'git commit -m x'",
    'bash -c "git push --force origin main"',
  ]
  for (const cmd of interpreters) {
    test(`拒（解释器）：${cmd}`, () => {
      const r = detectCommitInvocation(cmd)
      expect(r.isCommit, `未拦截：${cmd}`).toBe(true)
      expect(r.block).toContain("另一个解释器")
    })
  }
  test("`bash -c \"git push -uf origin main\"` ⇒ 拒（**短选项簇**也算强推，与 push-gate 同口径）", () => {
    const r = detectCommitInvocation('bash -c "git push -uf origin main"')
    expect(r.isCommit).toBe(true)
    expect(r.block).toContain("另一个解释器")
  })
  test("`bash lint.sh && echo \"git commit done\"` ⇒ 放行（**跨段**字面量不算）", () => {
    expect(detectCommitInvocation('bash lint.sh && echo "git commit done"').isCommit).toBe(false)
  })
  test("`docker build -t x . && echo \"git commit ok\"` ⇒ 放行（跨段字面量不算）", () => {
    expect(detectCommitInvocation('docker build -t x . && echo "git commit ok"').isCommit).toBe(false)
  })
  test("`\"bash\" -c \"git push -uf origin main\"` ⇒ 拒（**引号包住的解释器名**照样执行）", () => {
    const r = detectCommitInvocation('"bash" -c "git push -uf origin main"')
    expect(r.isCommit).toBe(true)
    expect(r.block).toContain("另一个解释器")
  })
  test("`'eval' \"git commit -m x\"` ⇒ 拒（引号解释器名 + 引号串）", () => {
    const r = detectCommitInvocation("'eval' \"git commit -m x\"")
    expect(r.isCommit).toBe(true)
    expect(r.block).toContain("另一个解释器")
  })
  test("`\"bash\" script.sh` ⇒ 放行（段内没提 commit / force push）", () => {
    expect(detectCommitInvocation('"bash" script.sh').isCommit).toBe(false)
  })
  test("`bash -c \"git push -uf origin main\"` ⇒ 拒（字符串侧与顶层**同一 helper** ⇒ `-uf` 簇也认）", () => {
    const r = detectCommitInvocation('bash -c "git push -uf origin main"')
    expect(r.isCommit).toBe(true)
    expect(r.block).toContain("另一个解释器")
  })
  test("`git commit -m docker` ⇒ 放行（包装词不在**段首**）", () => {
    expect(detectCommitInvocation("git commit -m docker").block).toBeUndefined()
  })
  test("`git commit -m \"fix git commit hook\"` ⇒ 放行（消息里的字面量不算）", () => {
    expect(detectCommitInvocation('git commit -m "fix git commit hook"').block).toBeUndefined()
  })
  test("heredoc 正文里提到 git commit + 段首是 bash ⇒ **不拦**（正文是数据）", () => {
    const cmd = "bash scripts/x.sh <<'EOF'\nsome git commit text\nEOF"
    expect(detectCommitInvocation(cmd).block).toBeUndefined()
  })
  test("`bash script.sh` ⇒ 放行（串内没提 git commit ⇒ 不属本闭口）", () => {
    expect(detectCommitInvocation("bash script.sh").isCommit).toBe(false)
  })
  test("`echo \"git commit\"` ⇒ 不命中（数据不是命令）", () => {
    expect(detectCommitInvocation('echo "git commit"').isCommit).toBe(false)
  })
})

describe("D5⑩ 判定对象可定位（换仓 / 包装命令 ⇒ 拒，不得跳过）", () => {
  const relocated = [
    "git -C /tmp/x commit -m 'x'",
    "git -C/tmp/x commit -m 'x'",
    "git --git-dir /tmp/x commit -m 'x'",
    "git --git-dir=/tmp/x commit -m 'x'",
    "git --work-tree /tmp/x commit -m 'x'",
    "GIT_DIR=/tmp/x/.git git commit -m 'x'",
    "GIT_WORK_TREE=/tmp/x git commit -m 'x'",
    "GIT_INDEX_FILE=/tmp/i git commit -m 'x'",
    "sudo git commit -m 'x'",
    "sudo -u u git commit -m 'x'",
    "env X=1 git commit -m 'x'",
    "nohup git commit -m 'x'",
    "timeout 10 git commit -m 'x'",
    "exec git commit -m 'x'",
  ]
  for (const cmd of relocated) {
    test(`拒（换仓 / 包装）：${cmd}`, () => {
      const r = detectCommitInvocation(cmd)
      expect(r.isCommit, `未识别为 commit ⇒ fail-open：${cmd}`).toBe(true)
      expect(r.block, `未拦下：${cmd}`).toBeTruthy()
    })
  }
  test("`git --namespace ns commit` ⇒ 不拦（namespace 不换仓）", () => {
    expect(detectCommitInvocation("git --namespace ns commit -m 'x'").block).toBeUndefined()
  })
})

describe("D5⑨ 命令替换（内容不可静态判定 ⇒ 拒）", () => {
  const subs = [
    'git commit -m "$(cat msg.txt)"',
    'git commit -m "$(git log -1 --format=%s)"',
    'git commit -m "`date`"',
    'git commit -m "$(cat <<EOF\nx\nEOF\n)"',
    "git commit -m x > >(tee /tmp/log)",
  ]
  for (const cmd of subs) {
    test(`拒（命令替换）：${cmd}`, () => {
      const r = detectCommitInvocation(cmd)
      expect(r.isCommit).toBe(true)
      expect(r.block).toBeTruthy()
    })
  }
  test("单引号内是字面量 ⇒ 不拦", () => {
    expect(detectCommitInvocation("git commit -m 'literal $(x)'").block).toBeUndefined()
  })
  test("`$HOME`（非 `$(`）⇒ 不拦", () => {
    expect(detectCommitInvocation('git commit -m "in $HOME"').block).toBeUndefined()
  })
  test("`\\$(x)`（转义）⇒ 不拦", () => {
    expect(detectCommitInvocation('git commit -m "esc \\$(x)"').block).toBeUndefined()
  })
})

describe("D5 命令识别：不应命中的形态（防误伤）", () => {
  const misses = [
    "git status",
    "git log --grep commit",
    "git config commit.gpgsign true",
    "git commit-tree abc123",
    "git diff --cached",
    'echo "git commit"',
    "ls -la",
    "bun test tests/",
  ]
  for (const cmd of misses) {
    test(`不命中：${cmd}`, () => {
      const r = detectCommitInvocation(cmd)
      expect(r.isCommit, `误判为 commit：${cmd}`).toBe(false)
      expect(r.block, `不应拦下：${cmd}`).toBeUndefined()
    })
  }
})

describe("D5⑦ 提交形态闭口（实际内容集 ≠ 暂存区 ⇒ 拒）", () => {
  const closed = [
    "git commit -a",
    "git commit --all",
    "git commit --only src/a.ts",
    "git commit -o src/a.ts",
    "git commit --include src/a.ts",
    "git commit -i src/a.ts",
    "git commit --pathspec-from-file=list.txt",
    "git commit src/a.ts",
    "git commit -- src/a.ts",
    "git commit -am 'x'",
    "git commit -a -m 'x'",
    "git commit -m 'x' --all",
  ]
  for (const cmd of closed) {
    test(`闭口：${cmd}`, () => {
      const r = detectCommitInvocation(cmd)
      expect(r.isCommit, `应识别为 commit：${cmd}`).toBe(true)
      expect(r.block, `未被闭口拦下：${cmd}`).toBeTruthy()
    })
  }
})

describe("D5⑦ 短选项簇：带值短选项的**附件值不算标志**（DF-009 误拒修正）", () => {
  // ⚠ 判据来源 = **层 2 实测**（2026-12-07，真 git）：短选项簇**从左到右**解析，
  //   **遇带值选项即止** —— 其后字符是**该选项的值**（数据），不是别的标志：
  //   `-ma` ⇒ message=`a`（**不是** `--all`；实测只提交暂存区）；`-am x` ⇒ `--all` + message=`x`（实测并入未暂存改动）。
  const allows = [
    'git commit -m"fix: one"', // 值里含 i
    'git commit -m"add option to parser"', // 值里含 a / o
    "git commit -mshort", // 值里含 o
    "git commit -mam", // 值里含 a / m
    "git commit -ma", // ⇒ message=`a`（**不是** --all）
    "git commit -mo", // ⇒ message=`o`
    "git commit -mi", // ⇒ message=`i`
    "git commit -uall", // `-u` 可选值（附着）
    "git commit -uno", // ⇒ mode=`no`
    "git commit -u", // `-u` 无值
    "git commit -Sdummykey", // `-S` 可选值（附着）
    "git commit -S", // `-S` 无值
    "git commit -qm init", // 簇尾是带值选项 ⇒ 值取下一个 token
    "git commit -c HEAD", // `-c` = --reedit-message
    "git commit -cHEAD",
    "git commit -t tmpl.txt", // `-t` = --template
    "git commit -F msg.txt", // `-F` = --file
    "git commit -C HEAD", // `-C` = --reuse-message
    "git commit -CHEAD",
    "git commit --reedit-message HEAD",
    "git commit --reuse-message HEAD",
    "git commit -m=x",
  ]
  for (const cmd of allows) {
    test(`放行（带值选项的附件值不是标志）：${cmd}`, () => {
      const r = detectCommitInvocation(cmd)
      expect(r.isCommit, `应识别为 commit：${cmd}`).toBe(true)
      expect(r.block, `被误拒（DF-009）：${cmd}`).toBeUndefined()
    })
  }

  // ⚠ **不放宽**：真闭口形态必须继续拒（真簇 `-am` / `-ao` 里 `a`/`o` **在带值选项之前** ⇒ 仍是标志）
  const stillBlocked = [
    "git commit -am x", // 实测：`-a` 生效（并入未暂存改动）⇒ 真闭口
    "git commit -ao", // `-a` + `-o` ⇒ git 自己报互斥
    "git commit -a -m x",
    "git commit -a",
    "git commit -o src/a.ts",
    "git commit -i src/a.ts",
    "git commit --all",
    "git commit --only src/a.ts",
    "git commit --include src/a.ts",
    "git commit -m x --all",
    "git commit src/a.ts",
    "git commit -- src/a.ts",
  ]
  for (const cmd of stillBlocked) {
    test(`仍拒（真闭口形态）：${cmd}`, () => {
      const r = detectCommitInvocation(cmd)
      expect(r.isCommit, `应识别为 commit：${cmd}`).toBe(true)
      expect(r.block, `漏拒：${cmd}`).toBeTruthy()
    })
  }

  // ⚠ **「不该吃却吃」的漏拒方向防线**（oracle 审稿要求）：放宽方向的唯一护栏 ——
  //   若有人给「可选值」分支误加 `i += 1`，或让带值选项吃掉下一个 argv，
  //   下列三条会**静默漏拒**（真闭口被放行）⇒ 必须有用例变红。
  const leakGuards = [
    // `-u` / `-S` 是**可选值**（只认紧贴）⇒ **不吃**下一个 argv ⇒ `no` / `HEAD` 是位置 pathspec ⇒ 拒
    "git commit -u no",
    "git commit -S HEAD",
    // `-c` 是**必带值** ⇒ 吃下一个 argv（`HEAD`）⇒ 但**后面**的 `-a` 仍必须抓到 ⇒ 拒
    "git commit -c HEAD -a",
  ]
  for (const cmd of leakGuards) {
    test(`漏拒防线（可选值不吃下一个 argv / 吃值后仍要抓后面的闭口）：${cmd}`, () => {
      const r = detectCommitInvocation(cmd)
      expect(r.isCommit, `应识别为 commit：${cmd}`).toBe(true)
      expect(r.block, `漏拒：${cmd}`).toBeTruthy()
    })
  }

  // ⚠ **承重前提钉住**（critic S3）：必带值选项**无条件**吃下一个 argv —— **即使它以 `-` 开头**。
  //   层 2 实测（真 git）：`git commit -m --all` ⇒ message=`--all`、`--all` **不生效**（只提交暂存区）；
  //   `-m -a` 同 ⇒ 门禁放行是**与 git 一致**的（不是漏拒）。
  //   ⚠ 若将来有人改成「既吃下一个 argv、又不把它从扫描里排除」⇒ `--all` 会被漏拒 ⇒ 这三条会变红。
  const attachedValueWins = [
    "git commit -m --all",
    "git commit -m -a",
    "git commit -m --only",
  ]
  for (const cmd of attachedValueWins) {
    test(`放行（必带值无条件吃下一个 argv，即使它以 - 开头）：${cmd}`, () => {
      const r = detectCommitInvocation(cmd)
      expect(r.isCommit, `应识别为 commit：${cmd}`).toBe(true)
      expect(r.block, `被误拒（值以 - 开头时 git 同样把它当值）：${cmd}`).toBeUndefined()
    })
  }
})

describe("D5⑧ commit 必须单独成段（任一段是 commit ⇒ 拒）", () => {
  const compounds = [
    "git add -A && git commit -m 'x'",
    'git commit -m x; echo "exit=$?"',
    "git commit -m x && echo done",
    "git commit -m x; echo done; git commit --amend",
    "git commit -m x && git status",
    "git commit -m x; git push --force origin main",
    "git commit -m x && git push origin main",
    "git commit -m x; git branch -D feature",
    "git commit -m x; cat .env",
    "git commit -m x | tee /tmp/log",
    "cd /other/repo && git commit -m x",
    "git commit -m x\ngit push --force origin main",
    "git status | git commit -m x",
  ]
  for (const cmd of compounds) {
    test(`拒（复合）：${JSON.stringify(cmd)}`, () => {
      const r = detectCommitInvocation(cmd)
      expect(r.isCommit, `未识别为 commit：${cmd}`).toBe(true)
      expect(r.block, `未拦下：${cmd}`).toBeTruthy()
    })
  }
  // ⚠ 末位分隔符 = **空命令**（语义与裸提交等价）⇒ 放行；段分隔符 token 不得泄漏进单段判定
  test("`git commit -m x;` ⇒ 放行（末位 `;` 只是空命令）", () => {
    const r = detectCommitInvocation("git commit -m x;")
    expect(r.isCommit).toBe(true)
    expect(r.block).toBeUndefined()
  })
  test("`git commit -m x\n` ⇒ 放行（末位换行只是空命令）", () => {
    expect(detectCommitInvocation("git commit -m x\n").block).toBeUndefined()
  })
  test("`\ngit commit -m x` ⇒ 放行（首行换行只是空命令）", () => {
    expect(detectCommitInvocation("\ngit commit -m x").block).toBeUndefined()
  })
  test("`git commit -m x &` ⇒ 拒（后台执行 ⇒ 退出码不反映提交结果），且文案含「单独成段」", () => {
    const r = detectCommitInvocation("git commit -m x &")
    expect(r.isCommit).toBe(true)
    expect(r.block).toContain("单独成段")
  })
  test("`git status && ls` ⇒ 不命中", () => {
    expect(detectCommitInvocation("git status && ls").isCommit).toBe(false)
  })
  // 重定向**不是**段分隔符（层 2 实测：`git commit … > /dev/null 2>&1` 是模型常用写法）
  test("`git commit -m x > /dev/null 2>&1` ⇒ 不拦（重定向被剥离）", () => {
    expect(detectCommitInvocation("git commit -m x > /dev/null 2>&1").block).toBeUndefined()
  })
  test("`git commit -m x 2>/dev/null` ⇒ 不拦（`2` 是 fd 前缀，不算 pathspec）", () => {
    expect(detectCommitInvocation("git commit -m x 2>/dev/null").block).toBeUndefined()
  })
  test("`(git commit -m x)` ⇒ 不拦（子 shell 前缀，无段分隔符）", () => {
    const r = detectCommitInvocation("(git commit -m x)")
    expect(r.isCommit).toBe(true)
    expect(r.block).toBeUndefined()
  })
  test("元字符紧贴时也要独立成 token（`x;` ⇒ [x][;]）", () => {
    const toks = tokenizeCommand("git commit -m x; echo hi").map((t) => t.value)
    expect(toks).toEqual(["git", "commit", "-m", "x", ";", "echo", "hi"])
  })
  test("换行也独立成 token", () => {
    expect(tokenizeCommand("git commit -m x\necho hi").map((t) => t.value)).toEqual([
      "git",
      "commit",
      "-m",
      "x",
      "\n",
      "echo",
      "hi",
    ])
  })
})

describe("D5⑥ fail-closed 兜底（裸 git / 子命令候选不可解析 ⇒ 拒；只带全局选项 ⇒ 不是 commit）", () => {
  test("只有 `git` 没有子命令 ⇒ 拒（既有行为，最小改动）", () => {
    const r = detectCommitInvocation("git")
    expect(r.isCommit).toBe(true)
    expect(r.block).toContain("无法解析")
  })
  test("空命令 ⇒ 拒", () => {
    const r = detectCommitInvocation("")
    expect(r.isCommit).toBe(false)
    expect(r.block).toBeTruthy()
  })
})

describe("分词（引号感知 ⇒ `echo \"git commit\"` 不是一个 git 调用）", () => {
  test("引号内空格不拆词", () => {
    const t = tokenizeCommand('echo "git commit"')
    expect(t.map((x) => x.value)).toEqual(["echo", "git commit"])
  })
  test("单引号同理", () => {
    expect(tokenizeCommand("echo 'git commit'").map((x) => x.value)).toEqual(["echo", "git commit"])
  })
  test("双引号内的转义引号是字面量（`\"` 不闭合引号 ⇒ 其中的 `&&` 不是分隔符）", () => {
    const cmd = 'git commit -m "say \\"hi\\" && b"'
    expect(tokenizeCommand(cmd).map((x) => x.value)).toEqual(["git", "commit", "-m", 'say "hi" && b'])
    expect(detectCommitInvocation(cmd).block).toBeUndefined()
  })
  test("闭口检查只看 commit 之后的 token（消息文本不算 pathspec）", () => {
    // `git commit -m 'src/a.ts'` ⇒ `-m` 的值是消息，**不是**位置 pathspec
    const tokens = tokenizeCommand("git commit -m 'src/a.ts'")
    const idx = tokens.findIndex((t) => t.value === "commit")
    expect(checkCommitForm(tokens, idx)).toBeUndefined()
  })
})

// ════════════════════════════════════════════════════════
// D2 三判据组合
// ════════════════════════════════════════════════════════
const DECL = { verify_commands: [["true"]] }

describe("D2 三判据组合", () => {
  test("全绿 ⇒ 放行", () => {
    const r = evaluateCommitGate({
      declaration: DECL,
      stagedFiles: ["/w/a.ts"],
      stagedState: "has",
      writeSetViolations: [],
      verification: { ok: true },
    })
    expect(r.allowed).toBe(true)
  })

  test("① 验证红 ⇒ 拒（reason 含失败命令 + 输出尾部）", () => {
    const r = evaluateCommitGate({
      declaration: DECL,
      stagedFiles: ["/w/a.ts"],
      stagedState: "has",
      writeSetViolations: [],
      verification: { ok: false, failedCommand: ["bun", "test"], outputTail: "3 fail" },
    })
    expect(r.allowed).toBe(false)
    expect(r.reason).toContain("bun test")
    expect(r.reason).toContain("3 fail")
  })

  test("② 暂存区为空 ⇒ 拒", () => {
    const r = evaluateCommitGate({
      declaration: DECL,
      stagedFiles: [],
      stagedState: "empty",
      writeSetViolations: [],
      verification: { ok: true },
    })
    expect(r.allowed).toBe(false)
    expect(r.reason).toContain("暂存区为空")
  })

  test("② 暂存区**判定失败**（退出码 ≥2）⇒ 拒（fail-closed，不得放行）", () => {
    const r = evaluateCommitGate({
      declaration: DECL,
      stagedFiles: [],
      stagedState: "failed",
      writeSetViolations: [],
      verification: { ok: true },
    })
    expect(r.allowed).toBe(false)
    expect(r.reason).toContain("fail-closed")
  })

  test("③ 暂存内容越角色写集 ⇒ 拒（reason 指名文件）", () => {
    const r = evaluateCommitGate({
      declaration: DECL,
      stagedFiles: ["/w/src/a.ts"],
      stagedState: "has",
      writeSetViolations: [{ file: "src/a.ts", reason: "角色「architect」禁止写 src/**" }],
      verification: { ok: true },
    })
    expect(r.allowed).toBe(false)
    expect(r.reason).toContain("src/a.ts")
  })

  test("**无声明 ⇒ 放行**（其它仓库零影响）", () => {
    const r = evaluateCommitGate({
      declaration: null,
      stagedFiles: [],
      stagedState: "empty",
      writeSetViolations: [{ file: "x", reason: "越界" }],
      verification: { ok: false },
    })
    expect(r.allowed).toBe(true)
  })
})

describe("声明读取（未声明 ⇒ 不设门禁）", () => {
  test("缺失 ⇒ null", () => {
    const repo = makeRepo()
    expect(readDeclaration(repo).decl).toBeNull()
  })

  test("损坏 JSON ⇒ null + error", () => {
    const repo = makeRepo()
    writeFileSync(path.join(repo, DECLARATION_REL), "{ broken")
    const r = readDeclaration(repo)
    expect(r.decl).toBeNull()
    expect(r.error).toContain("解析失败")
  })

  test("verify_commands 为空 ⇒ null + error（不得视作「门禁通过」）", () => {
    const repo = makeRepo()
    writeFileSync(path.join(repo, DECLARATION_REL), JSON.stringify({ verify_commands: [] }))
    const r = readDeclaration(repo)
    expect(r.decl).toBeNull()
    expect(r.error).toBeTruthy()
  })

  test("形状非法（非 argv 数组）⇒ null + error", () => {
    const repo = makeRepo()
    writeFileSync(path.join(repo, DECLARATION_REL), JSON.stringify({ verify_commands: ["bun test"] }))
    const r = readDeclaration(repo)
    expect(r.decl).toBeNull()
    expect(r.error).toContain("形状非法")
  })

  test("合法声明 ⇒ 读出", () => {
    const repo = makeRepo()
    writeFileSync(
      path.join(repo, DECLARATION_REL),
      JSON.stringify({ verify_commands: [["bun", "test", "tests/"]], timeout_ms: 1000 }),
    )
    const r = readDeclaration(repo)
    expect(r.decl?.verify_commands).toEqual([["bun", "test", "tests/"]])
    expect(r.error).toBeUndefined()
  })
})

// ════════════════════════════════════════════════════════════════════════
// D5⑧ 可行动诊断（**消息层**；判定矩阵与 `detail` 取值逐字不动）
//   动机：旧文案把「命令内部换目录」误归因为「前缀绕过」⇒ agent 被引向错误方向
//   （改形态 / 把 commit 挪到最前）⇒ 反复重试（实测 135 次/7 天）。
// ════════════════════════════════════════════════════════════════════════

describe("D5⑧ 可行动诊断：分类前缀 + 可照做的下一步", () => {
  const cases: Array<{ cls: string; cmd: string; next: RegExp }> = [
    { cls: "compound:cd-prefix", cmd: "cd /other/repo && git commit -m x", next: /workdir/ },
    { cls: "compound:trailing", cmd: "git commit -m x && echo done", next: /另起一次调用/ },
    { cls: "compound:leading-other", cmd: "git add -A && git commit -m x", next: /分两次调用/ },
    { cls: "compound:multi-commit", cmd: "git commit -m x; echo done; git commit --amend", next: /一次调用只提交一次/ },
  ]
  for (const c of cases) {
    test(`分类前缀 + 下一步：${c.cls}`, () => {
      const r = detectCommitInvocation(c.cmd)
      expect(r.isCommit).toBe(true)
      expect(r.block).toContain(`commit-gate[${c.cls}]`)
      expect(r.block).toMatch(c.next)
      // ⚠ 锚点必须保留（既有用例逐字钉住「单独成段」）
      expect(r.block).toContain("单独成段")
      // ⚠ 旧句已废（与 ADR D9⑪ 的 workdir 口径冲突）
      expect(r.block).not.toContain("门禁只能判会话所在的仓")
    })
  }

  test("cd-prefix **不得**归因为前缀绕过（防回退）", () => {
    const r = detectCommitInvocation("cd /other/repo && git commit -m x")
    expect(r.block).not.toContain("permission 档位")
    expect(r.block).toContain("判定对象会错位")
  })

  test("形状行只报形状：**不回显路径 / 提交正文**", () => {
    const secret = "SUPERSECRET-BODY-9f3a"
    const r = detectCommitInvocation(`cd /home/alice/secret-repo && git commit -m "${secret}"`)
    expect(r.block).not.toContain(secret)
    expect(r.block).not.toContain("/home/alice")
    expect(r.block).not.toContain("secret-repo")
    expect(r.block).toContain("形状")
  })

  test("heredoc：正文是数据，被拒的是标记行", () => {
    const cmd = "cd /other/repo && git commit -F - <<'MSG'\nfix: x\nMSG"
    const r = detectCommitInvocation(cmd)
    expect(r.block).toContain("heredoc 正文是**数据**")
    expect(r.block).toContain("标记行")
  })

  test("heredoc 提示**只在真有标记时**出现（引号内 `<<` / herestring 不算）", () => {
    // `<<` 在 `-m` 的引号里 ⇒ 是提交正文，不是 heredoc ⇒ 不得给 heredoc 提示
    const quoted = detectCommitInvocation('cd /other/repo && git commit -m "fix: a << b"')
    expect(quoted.block).toContain("commit-gate[compound:cd-prefix]")
    expect(quoted.block).not.toContain("heredoc")
    const herestring = detectCommitInvocation("cd /other/repo && git commit -m x <<< y")
    expect(herestring.block).not.toContain("heredoc")
  })

  test("换仓类文案：给出 workdir 出路（并删掉旧句）", () => {
    const r = detectCommitInvocation("git -C /other/repo commit -m x")
    expect(r.block).toContain("换仓")
    expect(r.block).toContain("workdir")
    expect(r.block).not.toContain("门禁只能判会话所在的仓")
  })

  test("换仓环境变量文案同样给 workdir 出路", () => {
    const r = detectCommitInvocation("GIT_DIR=/other/repo/.git git commit -m x")
    expect(r.block).toContain("commit-gate[relocated]")
    expect(r.block).toContain("workdir")
  })

  test("包装命令文案：直接调用 `git commit`", () => {
    const r = detectCommitInvocation("timeout 10 git commit -m x")
    expect(r.block).toContain("commit-gate[wrapper]")
    expect(r.block).toContain("直接调用 `git commit`")
  })

  test("包装命令的两条路径文案一致（`sudo` 与 `timeout` 都带前缀 + 下一步）", () => {
    for (const cmd of ["sudo git commit -m x", "timeout 10 git commit -m x", '"sudo" git commit -m x']) {
      const r = detectCommitInvocation(cmd)
      expect(r.block, `未识别：${cmd}`).toContain("commit-gate[wrapper]")
      expect(r.block).toContain("下一步")
    }
  })

  test("末位 `&`：保留「单独成段」锚点 + 给出下一步", () => {
    const r = detectCommitInvocation("git commit -m x &")
    expect(r.block).toContain("单独成段")
    expect(r.block).toContain("commit-gate[background]")
    expect(r.block).toContain("去掉 `&`")
  })

  test("`detail` 取值不变（外部消费方依赖）", () => {
    expect(detectCommitInvocation("cd /other/repo && git commit -m x").detail).toBe("compound")
    expect(detectCommitInvocation("git commit -m x &").detail).toBe("compound")
    expect(detectCommitInvocation("git -C /other/repo commit -m x").detail).toBe("relocated")
    expect(detectCommitInvocation("timeout 10 git commit -m x").detail).toBe("wrapper")
  })
})

describe("D5⑧ 仍拒负例（钉住**不放宽**）", () => {
  const negatives = [
    "cd /other/repo; git commit -m x",
    "(cd /other/repo && git commit -m x)",
    'cd "$OTHER" && git commit -m x',
    "cd /other/repo && git commit -F - <<'MSG'\nfix: x\nMSG",
    "git commit -F - <<'MSG' && echo done\nfix: x\nMSG",
    "cd /other/repo && git commit -m x && git push --force origin main",
    "git commit -m x && cd /other/repo && git commit --amend",
    "git -C a -C b commit -m x",
    "git -C /other/repo --git-dir=/other/repo/.git commit -m x",
    "GIT_INDEX_FILE=/tmp/idx git commit -m x",
  ]
  for (const cmd of negatives) {
    test(`仍拒：${JSON.stringify(cmd)}`, () => {
      const r = detectCommitInvocation(cmd)
      expect(r.isCommit, `未识别为 commit：${cmd}`).toBe(true)
      expect(r.block, `未拦下：${cmd}`).toBeTruthy()
    })
  }
})
