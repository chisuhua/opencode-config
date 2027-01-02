# heavy-offload-gate — P1 实测报告（AC3 / V6 沙箱矩阵 + AC9 对比测量 + P2 go/no-go）

- 日期：2027-01-02
- 被测实现：`scripts/eci-run.sh`（worktree `.rddf/wt/heavy-offload-gate`，分支 `openspec/heavy-offload-gate`）
- 环境：本容器（阿里云 ECI，4C/16G，`nproc=4`）＋ 外部沙箱脚本 `~/my-docker-env/aliyun_sandbox.sh`（不改）
  - 共享状态：`~/.local/state/aliyun-sandbox/imagecache.id` = `imc-uf62t16gc8p715kl5hu1`（Ready 的 Flash 缓存）
  - 沙箱规格：`--cpu 2 --mem 4`
- 取证脚本与原始输出：`/tmp/opencode/eci-test/`（`matrix.sh` / `matrix-out/`；`measure.sh` / `measure-out/`）—— 属本机会话临时件，不进仓库；本报告已誊写全部关键输出。

## 1 · AC3 · V6 真实沙箱矩阵（8 项）

| # | 项 | 实测 | 判定 |
|---|---|---|---|
| ① | `--mount-nas --workdir` 下 `pwd` 与哨兵可读、远端写产物本地可见 | `pwd` = `/home/ubuntu/.config/opencode`；哨兵 `sentinel-value-1798867281` 读出；远端写 `…/state/eci-matrix-probe.txt` 本地读到 `sandbox-wrote-eci-sandbox-20270102052121-6986`；`RC=0` | **PASS** |
| ② | `cmake / ninja / make / ctest` 在沙箱存在 | `cmake=/usr/bin/cmake` `ninja=/usr/bin/ninja` `make=/usr/bin/make` `ctest=/usr/bin/ctest`；`RC=0` | **PASS** |
| ③ | 含空格 / 单引号 / `$` 的 argv 原样传递 | `printf '[%s]\n' "a b" "x'y" '$HOME' $'tab\tsep'` → `[a b]` / `[x'y]` / `[$HOME]` / `[tab<TAB>sep]`；`RC=0` | **PASS** |
| ④ | 退出码 42 透传 | 沙箱 `✅ 命令退出码：42`；wrapper `RC=42`；stderr 有业务非零提示（**勘误**：矩阵实测时该提示前缀还是 `heavy-run:`，后于 §1.1「签名命名空间」修复定稿为 `eci-run-note:` —— 现实现输出 `eci-run-note: 远端命令非零退出（exit=42），非脚本成功提示`；`heavy-run:` 只留三种签名） | **PASS** |
| ⑤ | 并发两个 `eci-run.sh`：不同实例 id、互不停止对方 | 同时在跑两个：`eci-uf69p0l34g354pnjyn2k`（name `eci-sandbox-20270102052236-20806`）与 `eci-uf6fum9d2py50kkqbhjp`（name `eci-sandbox-20270102052236-4574`）；两条均 `RC=0`（各自 `done-1` / `done-2` 输出完整）；运行中 `DescribeContainerGroups` 同时见两个实例；结束后仅剩 `my-eci-group-poc`（50s） | **PASS** |
| ⑥ | SIGTERM / 超时（124）后无残留 + stderr 首行 `heavy-run: timeout` | **超时**：`RDDF_HEAVY_TIMEOUT=30` + 远端 `sleep 120` ⇒ 31s 后 `RC=124`、stderr 首行 `heavy-run: timeout`、`DescribeContainerGroups` **立即**不见实例（gone_after=0s）。**SIGTERM**：远端已 `started`（21s 时）后 `kill -TERM` ⇒ `term_to_exit_ms=577`、`RC=124`、stderr 首行 `heavy-run: timeout`、实例 0s 内消失 | **PASS** |
| ⑦ | 缺凭据 / 缺脚本 ⇒ 退出 125 且本地哨兵未执行 | 缺脚本（`ALIYUN_SANDBOX_SH=<不存在>`）⇒ `RC=125`，stderr `heavy-run: infra-error 缺少沙箱脚本：…（不回落本地执行）`，本地哨兵 `ABSENT`。缺凭据（沙箱脚本副本无 `my_eci.txt`、env 清空）⇒ `RC=125`，stderr 首行 `heavy-run: infra-error 沙箱执行失败（exit=1；… warm-cache --flash）`，本地哨兵 `ABSENT` | **PASS** |
| ⑧ | `imagecache.id` 失效 ⇒ 退出 125 + 文案含恢复指引 | **空 / 仅空白** ⇒ `RC=125`，stderr `heavy-run: infra-error imagecache.id 失效或缺失：…（恢复：在 ~/my-docker-env 运行 ./aliyun_sandbox.sh warm-cache --flash）`。**缺失** ⇒ 同上（见 AC7 单测）。⚠ **实测修正**：**良构但不存在的 `imc-*` id**（`imc-invalid-0000000000000000` / `not-an-imc-id`）被 ECI `CreateContainerGroup` **静默容忍**（`RC=0`，实例照常创建、只是没命中缓存）⇒ 「失效」可判形态 = 缺失 / 空；**不存在却良构的 id 不会触发 125**（如实登记，见 §4） | **PASS（含口径修正）** |

结论：V6 矩阵 **8/8 PASS**。

### 1.1 矩阵过程中发现并修复的 `eci-run.sh` 缺陷（同批）

| 缺陷 | 现象（实测） | 修复 |
|---|---|---|
| `start` + `run --reuse` 双实例泄漏 | `cmd_run --reuse` 只认 `Running`/`Pending`，而**刚创建**实例的 `Status=Scheduling` ⇒ `run` 再建一个实例（泄漏）；`INSTANCE_ID`（先 `start` 的）被 stop，真正跑命令的那个留 `Running` | **只调一次 `run --keep`**，实例 id 事后从隔离 `$ISOLATED/latest.id` 读（`read_instance_id`）；不传 `--reuse` |
| SIGTERM 被长命令阻塞 | bash 在等**前台管道**时会把 trap **推迟**到管道结束 ⇒ `kill -TERM` 要等到远端命令跑完（实测：前台管道 4s 延迟） | 管道改 **FIFO + 后台 + `wait`**（`wait` 可被 trap 立即打断）；`finish` 内先收子进程（TERM → 有界等 ≤3s → KILL → wait）再读实例 id（短轮询）；实测 `term_to_exit_ms=577` |
| 业务自退 124/125/126 被洗成 infra/timeout 签名 | wrapper 只按 `rc` 判断 ⇒ 业务自退 124 → 追加 `heavy-run: timeout`；业务 125/126 → 归 125/`infra-error` | **签名优先**：`run.out` 里出现**行首整行锚定**的 `✅ 命令退出码：N` 且 **N == rc** 才采信为业务退出码 ⇒ 原样透传、**不**打 `heavy-run:` 签名；业务非零提示用 `eci-run-note:` 前缀（不占签名命名空间）；无锚定行/不一致 ⇒ 124 超时 / 125 基建 |
| 125 的签名不在 stderr 首行 | 创建失败路径先 `echo start_out`（沙箱原始输出）再打 `heavy-run:` ⇒ 首行不是签名（verifier 按首行分类会漏） | 签名恒**先于**沙箱原始输出（创建失败/未拿到 id/执行失败三处） |
| 恢复指引只在「缺 imagecache.id」分支 | 创建失败（含失效缓存 / 余额不足）文案无 `warm-cache --flash` | `infra-error` 文案统一带恢复指引 |
| 只 trap `TERM` 不 trap `INT` | `ADR D1` 写 `INT/TERM/EXIT` trap | `trap on_signal TERM INT`（同走 124） |

> 以上修复点都进了 `tests/heavy-offload.test.ts` 的 AC7 契约用例（fake sandbox），见 §3。

## 2 · AC9 对比测量（本地 budget 构建 vs `eci-run.sh` 端到端，N=5 each）

**代表性构建**（在 NAS `/home/ubuntu/.cache/heavy-measure/proj`）：CMake + Ninja + g++ 的 60 个 TU 模板实例化项目（`-O2`，depth 70 递归模板 × 2 种类型），`cmake --build …` 全量重建（每轮前 `ninja -t clean`）。

- **本地臂**：`cmake --build build-local -j"$(build-budget.sh)"`（预算 token 当轮实读：5 轮里 4 轮 = 1、1 轮 = 2）
- **远端臂（端到端）**：`eci-run.sh --cpu 2 --mem 4 --mount-nas --workdir <proj> -- bash -lc 'cmake --build build-remote -j$(nproc)'`（含创建实例 / 等 Running / 执行 / 轮询日志 / stop；沙箱 `nproc=2`）
- 两臂交替执行（local i → remote i），同一台机器、同一时段

| 轮 | 本地 ms | 本地 token | 端到端 ms | rc |
|---|---|---|---|---|
| 1 | 18,870 | 1 | 39,545 | 0 / 0 |
| 2 | 48,857 | 1 | 42,426 | 0 / 0 |
| 3 | 32,431 | 1 | 39,051 | 0 / 0 |
| 4 | 29,762 | 1 | 37,065 | 0 / 0 |
| 5 | 17,613 | 2 | 40,084 | 0 / 0 |

| 指标 | 本地 budget | eci-run 端到端 |
|---|---|---|
| 排序 | 17.6 / 18.9 / **29.8** / 32.4 / 48.9 s | 37.1 / 39.1 / **39.5** / 40.1 / 42.4 s |
| **p50** | **29.8 s** | **39.5 s** |
| **p95** | 48.9 s | 42.4 s |
| mean | 29.5 s | 39.6 s |
| 成功率 | 5/5 = 100% | 5/5 = 100% |
| 孤儿实例 | — | **0**（`orphans.txt` 空；前后 `DescribeContainerGroups` 仅 `my-eci-group-poc`） |
| 外派/本地比例 | — | 5 次外派 / 5 次本地（测量设计 1:1；**只记录不设阈值**） |

> 端到端固定成本 ≈ **20–21 s 起**（创建实例 + 等 Running + 轮询 + stop；命中 Flash 缓存），构建本体（远程 2 核、NAS I/O）≈ 本地同量级。本地 p50 的抖动（17.6→48.9s）来自宿主 4 核共享负载（token 被预算压到 1）。

## 3 · P2 go/no-go 结论（AC9 门槛）

| 门槛（ADR-heavy-offload-gate AC9） | 实测 | 通过？ |
|---|---|---|
| eci-run 端到端 **p50 ≤ 本地 baseline p50** | 39.5 s vs 29.8 s（**1.33×**） | ❌ |
| 成功率 ≥ 90%（N≥5） | 100%（5/5） | ✅ |
| 孤儿实例 = 0 | 0 | ✅ |

⇒ **P2 结论：NO-GO**（1/3 门槛未过；门槛是合取）。按 ADR D3/D8：**不启用 throw 门** —— 不创建 `plugins/heavy-gate.ts` / `tests/heavy-gate-plugin.test.ts`，只保留 P1 的 prompt 规则 + 投影 + `eci-run.sh`（外派通道本身可用，只是不该上硬门）。

**给用户签批的结论**：AC9 门槛未达 ⇒ 建议 P2 不落盘（维持 P1 prompt-only）；若用户认为「p50 门槛」在该宿主的 4 核共享场景下应以别口径重估（例如「大构建 >60s 时的摊薄」），属**另案**（需改 ADR 门槛 → architect）。**签批：用户已签批（2027-01-02，本会话；接受 P2 NO-GO 结论 —— P1 prompt-only 为最终态，不落 `plugins/heavy-gate.ts`）。** 详见 §6。

## 4 · 观测与口径修正（如实登记）

1. **`imagecache.id` 失效 ≠ 一定失败**：`CreateContainerGroup` 对**良构但不存在**的 `imc-*` / 任意串 id **不报错**（不命中缓存而已）⇒ 只有「文件缺失 / 空」与「创建/余额等硬失败」落 125。ADR D7 表里的「`imagecache.id` 失效 ⇒ 125 + 恢复指引」应读作「id 缺失/空 或 使用该缓存创建失败」。
2. **沙箱脚本 `--reuse` 语义与新建实例不兼容**（`Scheduling` 态）⇒ 调用方必须只调一次 `run`（本批已照此实现，见 §1.1）。
3. **bash 前台管道推迟 trap** ⇒ 生命周期监督器必须用 `wait`（本批已改 FIFO + 后台 wait）。
4. **沙箱 `cmd_list`/`stop` 的 `aliyun` CLI 调用**靠 `ALIBABA_CLOUD_REGION_ID`（由 `ensure_creds` export）—— 隔离 `SANDBOX_STATE_DIR` 不影响它；`eci-run.sh` 的「确认删除」按 ADR D7 **轮询**（4×1s；`list` 自身失败按「未确认」⇒ 126；不再把查询失败当已删除）。实测 stop 后首次查询即不见（0s），故轮询未额外加时。
5. **中止清理的 126 判据**（stop 后 list 仍见 id）：单测（fake sandbox，`FAKE_STOP_FAIL=1`）覆盖；真实 ECI 未复现失败（stop 均成功）。

## 5 · 复现

```bash
# V6 矩阵（8 项；约 4–5 分钟，含真实 ECI 实例创建/销毁）
bash /tmp/opencode/eci-test/matrix.sh && ls /tmp/opencode/eci-test/matrix-out/

# AC9 测量（N=5 each；约 6–8 分钟）
N=5 bash /tmp/opencode/eci-test/measure.sh && cat /tmp/opencode/eci-test/measure-out/results.txt

# 单测（不触真实 ECI）
bun test tests/heavy-offload.test.ts        # 93 pass
```

## 6 · 用户签批（AC9 go/no-go）

- **日期**：2027-01-02（本会话，用户明确「签批」）
- **签批对象**：§3 的 P2 前置量化门结论 = **NO-GO**（`eci-run` 端到端 p50 39.5s > 本地 baseline p50 29.8s，1.33×；成功率 100% / 孤儿 0 两条达标；门槛合取 ⇒ 未过）
- **签批含义**：**接受 NO-GO** ⇒ 按 ADR D3/D8 维持 **P1 prompt-only**，不创建 `plugins/heavy-gate.ts` / `tests/heavy-gate-plugin.test.ts`（`openspec/changes/heavy-offload-gate/tasks.md` Task 9 保持未勾）。
- **不包含**：① 不批准改 ADR 的 P2 门槛口径（要改 ⇒ architect 另案，须重测）；② 不批准 P2。
