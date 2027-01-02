## Tasks

- [ ] ### Task 1: 红复现用例（W1+W2 · `tests/build-budget.test.ts`）：把 AC1/AC2/AC3/AC4 的判据先写成**会红**的用例（含等号形态两种写法的判定一致性、短选项簇、无值/空值/非整数/末位覆盖/`--` 之后不当作旗标）
- [ ] ### Task 2: W1 修旗标名提取（`lib/build-budget.ts::scanJobFlags`）：不再依赖 `v.split(/[=-]/)[0]`（前导 `-` ⇒ 空串 ⇒ 旗标被静默丢弃）⇒ 双横线等号形态与空格形态解析出同一显式值；**修法函数体内自足（不得新增 import、不得改 import 块）**
- [ ] ### Task 3: W2 短选项簇识别（`lib/build-budget.ts::scanJobFlags`）：`-kj8` / `-sj8` 等 `-<字母><值>` 形态中含并发旗标者解析出显式值（取值语义与 `-j8` 一致）
- [ ] ### Task 4: W3 裸展开符（`lib/heavy-offload.ts::hasShellSyntax`）：识别**未引号且未转义**的 `~` 与 `{`/`}` ⇒ 触发 `bash -lc` 形态；引号内 / 转义 / 非词首 / 单元素花括号**不**触发
- [ ] ### Task 5: W4 判别力用例（`tests/heavy-offload.test.ts`）：AC5 四格 + 不误伤（断言走 `evaluateHeavyCommand` 的输出文案，`hasShellSyntax` 私有不直接测）+ 变异必红标注
- [ ] ### Task 6: 零回归 + 零清单影响自证：`bun test tests/build-budget.test.ts` + `tests/heavy-offload.test.ts` 用例集零减少；`bun test tests/rollback-manifests.test.ts tests/rollback-registry.test.ts` 绿；`git diff` 的 `lib/build-budget.ts` import 块为空；`planDrill(commit-gate.json)` 无 `find_count`
- [ ] ### Task 7: 治理面审稿（`lib/**` + `tests/**` 断言增删 ⇒ oracle → critic 必审），审稿记录落 `.rddf/reviews/`
- [ ] ### Task 8（收尾 · builder 侧）: 主题文档 / CHANGELOG 的**当前态**同步（若涉及清单 `find` 命中路径 ⇒ 按「硬约束」升级范围并重跑 drill）+ 全量测试（`bun test tests/`）
