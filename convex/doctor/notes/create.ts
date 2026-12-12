import { v } from "convex/values";
import { normalizeNoteText } from "@/lib/doctor/notes";
import { toNoteView } from "../../utils/doctor/notes";
import { accessPatient, verifiedDoctorMutation, writeAudit } from "../gateway";

// Заметка врача к пациенту (D-09). Текст не попадает в журналы (D-10).
export default verifiedDoctorMutation({
  name: "doctor/notes/create",
  args: { patientId: v.id("users"), text: v.string() },
  handler: async (ctx, args) => {
    const access = await accessPatient(ctx, ctx.gate, args.patientId, "notes");
    if (!access.ok) return access;

    const clinicId = ctx.gate.doctor?.clinicId;
    if (!clinicId) return { ok: false as const, code: "no_active_link" as const };

    const norm = normalizeNoteText(args.text);
    if (!norm.ok) return { ok: false as const, code: norm.code };

    const noteId = await ctx.db.insert("doctorNotes", {
      patientId: args.patientId,
      authorUserId: ctx.gate.userId,
      clinicId,
      text: norm.text,
      createdAt: Date.now(),
    });
    const note = await ctx.db.get(noteId);
    if (note === null) return { ok: false as const, code: "no_active_link" as const };

    await writeAudit(ctx, {
      event: "note_created",
      actorUserId: ctx.gate.userId,
      targetUserId: args.patientId,
      meta: { fn: "doctor/notes/create" },
    });
    return { ok: true as const, note: await toNoteView(ctx, note, ctx.gate.userId) };
  },
});
