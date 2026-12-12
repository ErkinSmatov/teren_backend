import { v } from "convex/values";
import { adminQuery } from "../doctor/gateway";

export default adminQuery({
  name: "admin/getDoctor",
  args: { doctorId: v.id("doctors") },
  handler: async (ctx, args) => {
    const d = await ctx.db.get(args.doctorId);
    if (d?.origin !== "web") return { ok: false as const, code: "not_found" as const };
    const totp = await ctx.db
      .query("doctorTotp")
      .withIndex("byUserId", (q) => q.eq("userId", d.userId))
      .first();
    return {
      ok: true as const,
      doctor: {
        doctorId: d._id,
        userId: d.userId,
        fullName: d.fullName,
        requestedClinic: d.requestedClinic ?? null,
        specialty: d.specialty ?? null,
        phone: d.phone ?? null,
        email: d.email ?? null,
        status: d.status,
        createdAt: d.createdAt ?? null,
        clinicId: d.clinicId ?? null,
        clinicRole: d.clinicRole ?? null,
        totpConfigured: totp?.confirmedAt !== undefined,
      },
    };
  },
});
