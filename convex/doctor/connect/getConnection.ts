import { v } from "convex/values";
import { doctorQuery } from "../gateway";

const MAX_ATTEMPTS = 5;

// Состояние отправки кода только своей строки. phone, codeHash и linkId
// в ответ не попадают. R7 запрещает verifiedDoctorQuery: статус проверяем сами.
export default doctorQuery({
  name: "doctor/connect/getConnection",
  args: { connectionId: v.id("phoneConnections") },
  handler: async (ctx, args) => {
    if (ctx.gate.doctor?.status !== "verified") {
      return { ok: false as const, code: "not_verified" as const };
    }
    const row = await ctx.db.get(args.connectionId);
    if (row?.doctorUserId !== ctx.gate.userId) {
      return { ok: false as const, code: "not_found" as const };
    }
    return {
      ok: true as const,
      status: row.status,
      sendState: row.sendState,
      sendError: row.sendError ?? null,
      phoneMasked: row.phoneMasked,
      codeExpiresAt: row.codeExpiresAt ?? null,
      attemptsLeft: Math.max(0, MAX_ATTEMPTS - row.attempts),
    };
  },
});
