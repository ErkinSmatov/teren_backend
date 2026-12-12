import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { adminQuery } from "../doctor/gateway";

const LIMIT = 200;

// Список заявок без телефона и email (T-80-08-06): полная карточка только в getDoctor.
export default adminQuery({
  name: "admin/listDoctors",
  args: {
    status: v.union(
      v.literal("pending"),
      v.literal("verified"),
      v.literal("rejected")
    ),
  },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("doctors")
      .withIndex("byOriginAndStatus", (q) =>
        q.eq("origin", "web").eq("status", args.status)
      )
      .order("desc")
      .take(LIMIT + 1);
    const truncated = rows.length > LIMIT;
    rows.length = Math.min(rows.length, LIMIT);
    rows.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
    const names = new Map<Id<"clinics">, string | null>();
    const doctors = [];
    for (const d of rows) {
      let clinicName: string | null = null;
      if (d.clinicId) {
        if (!names.has(d.clinicId)) {
          names.set(d.clinicId, (await ctx.db.get(d.clinicId))?.name ?? null);
        }
        clinicName = names.get(d.clinicId) ?? null;
      }
      doctors.push({
        doctorId: d._id,
        fullName: d.fullName,
        requestedClinic: d.requestedClinic ?? null,
        specialty: d.specialty ?? null,
        createdAt: d.createdAt ?? null,
        status: d.status,
        clinicName,
      });
    }
    return { ok: true as const, doctors, truncated };
  },
});
