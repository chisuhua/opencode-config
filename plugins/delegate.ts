import { Plugin } from "@opencode/plugin"
import { delegateToolDefinition } from "../lib/delegate-core.ts"
import {
  cancelLegacyToolDefinition as cancelToolDefinition,
  dispatchLegacyToolDefinition as dispatchToolDefinition,
  sessionsLegacyToolDefinition as sessionsToolDefinition,
  suspendLegacyToolDefinition as suspendToolDefinition,
} from "../lib/delegate-async.ts"

export default Plugin.define({
  id: "front-delegate",
  async setup(ctx: any) {
    await ctx.tool.transform((editor: any) => {
      // 同步单发面（既有语义与既有判据全部不变）
      editor.add(delegateToolDefinition(ctx))
      // 异步派发面（dispatch / sessions / suspend / cancel）
      // ⚠ **注册面仍钉旧形状**：D12「切面」**尚未生效**（`prompts/front.md` §八：切换门槛未满足
      //   ⇒ front 行为仍按既有 Accepted ADR）⇒ 先切 runtime 会让 front 的现行调用被 schema 拒绝。
      //   D3 形状已就绪（`lib/delegate-async.ts` 的 `dispatchToolDefinition` 等）⇒ 切换 = 去掉
      //   下面四个别名（与治理批同批落；理由与证据见 `.rddf/reviews/front-switch-readiness.md`）。
      editor.add(dispatchToolDefinition(ctx))
      editor.add(sessionsToolDefinition(ctx))
      editor.add(suspendToolDefinition(ctx))
      editor.add(cancelToolDefinition(ctx))
    })
  },
})
