import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";

export type NoteView = {
  noteId: Id<"doctorNotes">;
  authorName: string | null;
  isMine: boolean;
  text: string;
  createdAt: number;
  updatedAt: number | null;
};

const NOTES_CEILING = 200;

async function authorNameOf(
  ctx: MutationCtx | QueryCtx,
  authorUserId: Id<"users">,
): Promise<string | null> {
  const rows = await ctx.db
    .query("doctors")
    .withIndex("byUserId", (q) => q.eq("userId", authorUserId))
    .take(5);
  const web = rows.find((d) => d.origin === "web");
  return web ? web.fullName : null;
}

export async function toNoteView(
  ctx: MutationCtx | QueryCtx,
  note: Doc<"doctorNotes">,
  viewerUserId: Id<"users">,
): Promise<NoteView> {
  return {
    noteId: note._id,
    authorName: await authorNameOf(ctx, note.authorUserId),
    isMine: note.authorUserId === viewerUserId,
    text: note.text,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt ?? null,
  };
}

// Вызывать ТОЛЬКО после успешного accessPatient.
export async function listVisibleNotes(
  ctx: MutationCtx | QueryCtx,
  viewer: { userId: Id<"users">; clinicId: Id<"clinics"> },
  patientId: Id<"users">,
): Promise<NoteView[]> {
  const rows = await ctx.db
    .query("doctorNotes")
    .withIndex("byPatientIdAndCreatedAt", (q) => q.eq("patientId", patientId))
    .order("desc")
    .take(NOTES_CEILING);
  const own = rows.filter((n) => n.clinicId === viewer.clinicId);
  return await Promise.all(own.map((n) => toNoteView(ctx, n, viewer.userId)));
}
