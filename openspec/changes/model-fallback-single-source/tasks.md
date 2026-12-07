# Tasks — model-fallback-single-source

- [x] T1 先写 `tests/model-config-schema.test.ts`（断言 agent 块不含 `fallback_models`），并确认它在当前配置上**红**（2 fail：oracle / critic）
- [x] T2 删除 `oracle` 块的 `fallback_models`
- [x] T3 删除 `critic` 块的 `fallback_models`
- [x] T4 `tests/model-config-schema.test.ts` 转绿（13 pass / 0 fail）；`grep -c '"fallback_models"' opencode.jsonc.opencode-go` ⇒ 0
- [x] T5 `git diff model-fallback.json` 为空（真源未动）
- [x] T6 `bun test tests/` + `bash scripts/check-upstream-anchors.sh` 全绿
