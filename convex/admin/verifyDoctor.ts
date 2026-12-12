import { v } from "convex/values";
import { internal } from "../_generated/api";
import { adminMutation, writeAudit } from "../doctor/gateway";

// pending/rejected -> verified; только при выбранных клинике и роли (D-12, D-13).
export default adminMutation({
  name: "admin/verifyDoctor",
  args: { doctorId: v.id("doctors") },
  handler: async (ctx, args) => {
    const doctor = await ctx.db.get(args.doctorId);
    if (doctor === null) return { ok: false as const, code: "not_found" as const };
    if (doctor.origin !== "web") return { ok: false as const, code: "not_web_doctor" as const };
    // WR-03: повторное подтверждение ничего не пишет и не шлёт письмо.
    if (doctor.status === "verified") return { ok: true as const, code: "no_change" as const };
    const clinic = doctor.clinicId ? await ctx.db.get(doctor.clinicId) : null;
    if (clinic === null || !doctor.clinicRole) {
      return { ok: false as const, code: "clinic_required" as const };
    }
    await ctx.db.patch(doctor._id, {
      status: "verified",
      verifiedAt: Date.now(),
      verifiedBy: ctx.gate.userId,
      rejectedAt: undefined,
      clinic: clinic.name,
    });
    await writeAudit(ctx, {
      event: "doctor_verified",
      actorUserId: ctx.gate.userId,
      targetUserId: doctor.userId,
      meta: { fromStatus: doctor.status, toStatus: "verified" },
    });
    if (doctor.email) {
      await ctx.scheduler.runAfter(0, internal.admin.sendDecisionEmail.default, {
        email: doctor.email,
        fullName: doctor.fullName,
        decision: "verified",
      });
    }
    return { ok: true as const };
  },
});
