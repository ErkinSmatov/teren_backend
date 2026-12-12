import { v } from "convex/values";
import { accessPatient, verifiedDoctorMutation, writeAudit } from "../gateway";

// Удаление заметки: только автор при активной связи (D-09, D-10).
export default verifiedDoctorMutation({
  name: "doctor/notes/remove",
  args: { patientId: v.id("users"), noteId: v.id("doctorNotes") },
  handler: async (ctx, args) => {
    const access = await accessPatient(ctx, ctx.gate, args.patientId, "notes");
    if (!access.ok) return access;

    const note = await ctx.db.get(args.noteId);
    if (
      note === null ||
      note.patientId !== args.patientId ||
      note.clinicId !== ctx.gate.doctor?.clinicId
    ) {
      return { ok: false as const, code: "not_found" as const };
    }
    if (note.authorUserId !== ctx.gate.userId) {
      return { ok: false as const, code: "not_author" as const };
    }

    await ctx.db.delete(note._id);
    await writeAudit(ctx, {
      event: "note_deleted",
      actorUserId: ctx.gate.userId,
      targetUserId: args.patientId,
      meta: { fn: "doctor/notes/remove" },
    });
    return { ok: true as const };
  },
});
