import { v } from "convex/values";
import { adminMutation, writeAudit } from "../doctor/gateway";

// Врач привязывается ровно к одной клинике (D-13): повторный вызов заменяет её.
export default adminMutation({
  name: "admin/linkClinic",
  args: { doctorId: v.id("doctors"), clinicId: v.id("clinics") },
  handler: async (ctx, args) => {
    const doctor = await ctx.db.get(args.doctorId);
    if (doctor === null) return { ok: false as const, code: "not_found" as const };
    if (doctor.origin !== "web") return { ok: false as const, code: "not_web_doctor" as const };
    const clinic = await ctx.db.get(args.clinicId);
    if (clinic === null) return { ok: false as const, code: "not_found" as const };
    await ctx.db.patch(doctor._id, {
      clinicId: clinic._id,
      // LINK-05 показывает имя клиники пациенту только у verified.
      ...(doctor.status === "verified" ? { clinic: clinic.name } : {}),
    });
    await writeAudit(ctx, {
      event: "clinic_linked",
      actorUserId: ctx.gate.userId,
      targetUserId: doctor.userId,
      meta: { clinicId: clinic._id },
    });
    return { ok: true as const };
  },
});
