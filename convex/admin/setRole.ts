import { v } from "convex/values";
import { clinicRoleValidator } from "../tables/clinics";
import { adminMutation, writeAudit } from "../doctor/gateway";

// Права ролей внутри клиники не реализуются (D-12, отложено): только запись роли.
export default adminMutation({
  name: "admin/setRole",
  args: { doctorId: v.id("doctors"), role: clinicRoleValidator },
  handler: async (ctx, args) => {
    const doctor = await ctx.db.get(args.doctorId);
    if (doctor === null) return { ok: false as const, code: "not_found" as const };
    if (doctor.origin !== "web") return { ok: false as const, code: "not_web_doctor" as const };
    await ctx.db.patch(doctor._id, { clinicRole: args.role });
    await writeAudit(ctx, {
      event: "role_changed",
      actorUserId: ctx.gate.userId,
      targetUserId: doctor.userId,
      meta: { fromRole: doctor.clinicRole, toRole: args.role },
    });
    return { ok: true as const };
  },
});
