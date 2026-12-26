import { Plugin } from "@opencode/plugin"
import { delegateToolDefinition } from "../lib/delegate-core.ts"
import {
  cancelD3ToolDefinition,
  dispatchD3ToolDefinition,
  sessionsD3ToolDefinition,
  suspendD3ToolDefinition,
} from "../lib/delegate-async.ts"

export default Plugin.define({
  id: "front-delegate",
  async setup(ctx: any) {
    await ctx.tool.transform((editor: any) => {
      // 同步单发面（既有语义与既有判据全部不变）
      editor.add(delegateToolDefinition(ctx))
      // 异步派发面（ADR-front-multi-backend + ADR-build-side-orchestration D12：dispatch / sessions / suspend / cancel = D3 形状）
      editor.add(dispatchD3ToolDefinition(ctx))
      editor.add(sessionsD3ToolDefinition(ctx))
      editor.add(suspendD3ToolDefinition(ctx))
      editor.add(cancelD3ToolDefinition(ctx))
    })
  },
})
