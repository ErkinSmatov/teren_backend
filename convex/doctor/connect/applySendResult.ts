import { v } from "convex/values";
import { internalMutation } from "../../_generated/server";

export default internalMutation({
  args: {
    connectionId: v.id("phoneConnections"),
    sendState: v.union(v.literal("sent"), v.literal("failed")),
    sendError: v.optional(v.string()),
    generation: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.connectionId);
    if (row?.status !== "awaiting_code") return null;
    // WR-01: результат прежнего поколения игнорируется.
    if ((row.sendGeneration ?? 0) !== (args.generation ?? 0)) return null;
    if (args.sendState === "sent") {
      await ctx.db.patch(row._id, { sendState: "sent", sendError: undefined });
    } else {
      // Недоставленный код недействителен.
      await ctx.db.patch(row._id, {
        sendState: "failed",
        sendError: args.sendError,
        codeHash: undefined,
        codeExpiresAt: undefined,
      });
    }
    return null;
  },
});
