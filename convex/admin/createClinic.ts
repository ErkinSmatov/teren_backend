import { v } from "convex/values";
import { adminMutation, writeAudit } from "../doctor/gateway";

const MAX_LEN = 200;

export default adminMutation({
  name: "admin/createClinic",
  args: { name: v.string() },
  handler: async (ctx, args) => {
    const name = args.name.trim();
    if (name.length < 1 || name.length > MAX_LEN) {
      return { ok: false as const, code: "invalid_input" as const };
    }
    const nameNormalized = name.toLowerCase().replace(/\s+/g, " ");
    const dup = await ctx.db
      .query("clinics")
      .withIndex("byNameNormalized", (q) => q.eq("nameNormalized", nameNormalized))
      .first();
    if (dup !== null) return { ok: false as const, code: "duplicate" as const };
    const clinicId = await ctx.db.insert("clinics", {
      name,
      nameNormalized,
      createdAt: Date.now(),
      createdBy: ctx.gate.userId,
    });
    await writeAudit(ctx, {
      event: "clinic_created",
      actorUserId: ctx.gate.userId,
      meta: { clinicId },
    });
    return { ok: true as const, clinicId };
  },
});
