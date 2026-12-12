import { v } from "convex/values";
import { internal } from "../_generated/api";
import { adminMutation, writeAudit } from "../doctor/gateway";

// Отказ разрешён и для verified-врача (отзыв доступа).
export default adminMutation({
  name: "admin/rejectDoctor",
  args: { doctorId: v.id("doctors") },
  handler: async (ctx, args) => {
    const doctor = await ctx.db.get(args.doctorId);
    if (doctor === null) return { ok: false as const, code: "not_found" as const };
    if (doctor.origin !== "web") return { ok: false as const, code: "not_web_doctor" as const };
    // WR-03: повторный отказ ничего не пишет и не шлёт письмо.
    if (doctor.status === "rejected") return { ok: true as const, code: "no_change" as const };
    await ctx.db.patch(doctor._id, { status: "rejected", rejectedAt: Date.now() });
    await writeAudit(ctx, {
      event: "doctor_rejected",
      actorUserId: ctx.gate.userId,
      targetUserId: doctor.userId,
      meta: { fromStatus: doctor.status, toStatus: "rejected" },
    });
    if (doctor.email) {
      await ctx.scheduler.runAfter(0, internal.admin.sendDecisionEmail.default, {
        email: doctor.email,
        fullName: doctor.fullName,
        decision: "rejected",
      });
    }
    return { ok: true as const };
  },
});
