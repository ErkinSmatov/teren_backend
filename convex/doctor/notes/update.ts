import { v } from "convex/values";
import { normalizeNoteText } from "@/lib/doctor/notes";
import { toNoteView } from "../../utils/doctor/notes";
import { accessPatient, verifiedDoctorMutation, writeAudit } from "../gateway";

// Правка заметки: только автор при активной связи (D-09, D-10).
export default verifiedDoctorMutation({
  name: "doctor/notes/update",
  args: { patientId: v.id("users"), noteId: v.id("doctorNotes"), text: v.string() },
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

    const norm = normalizeNoteText(args.text);
    if (!norm.ok) return { ok: false as const, code: norm.code };

    await ctx.db.patch(note._id, { text: norm.text, updatedAt: Date.now() });
    const fresh = await ctx.db.get(note._id);
    if (fresh === null) return { ok: false as const, code: "not_found" as const };

    await writeAudit(ctx, {
      event: "note_updated",
      actorUserId: ctx.gate.userId,
      targetUserId: args.patientId,
      meta: { fn: "doctor/notes/update" },
    });
    return { ok: true as const, note: await toNoteView(ctx, fresh, ctx.gate.userId) };
  },
});
