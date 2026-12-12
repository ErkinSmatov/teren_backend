import { adminQuery } from "../doctor/gateway";

const LIMIT = 500;

export default adminQuery({
  name: "admin/listClinics",
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("clinics").order("desc").take(LIMIT + 1);
    const truncated = rows.length > LIMIT;
    rows.length = Math.min(rows.length, LIMIT);
    const clinics = [];
    for (const c of rows) {
      const linked = await ctx.db
        .query("doctors")
        .withIndex("byClinicId", (q) => q.eq("clinicId", c._id))
        .collect();
      clinics.push({ clinicId: c._id, name: c.name, doctorCount: linked.length });
    }
    return { ok: true as const, clinics, truncated };
  },
});
