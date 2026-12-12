import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { anyApi } from "convex/server";
import type { Id } from "../../_generated/dataModel";
import { makeTest } from "../../test.setup";
import { asSession, seedDoctorAccount } from "../../test.fixtures";
import { listVisibleNotes } from "../../utils/doctor/notes";

const api = anyApi.doctor.notes;
type T = ReturnType<typeof makeTest>;
type Any = Record<string, unknown>;
type Sess = ReturnType<typeof asSession>;
const m = async (as: Sess, ref: unknown, args: Any): Promise<Any> =>
  (await as.mutation(ref as never, args as never)) as unknown as Any;

const NOW = Date.UTC(2026, 5, 10, 12, 0, 0);
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

async function link(t: T, observerId: Id<"users">, patientId: Id<"users">, status = "active") {
  return await t.run(async (ctx) =>
    ctx.db.insert("observerLinks", {
      observerId,
      patientId,
      status: status as "active",
      requestedAt: NOW,
      confirmedAt: NOW,
    }),
  );
}

async function setup() {
  const t = makeTest();
  const a = await seedDoctorAccount(t, { email: "a@x.kz", twoFactor: "valid", withClinic: true });
  const b = await seedDoctorAccount(t, {
    email: "b@x.kz",
    twoFactor: "valid",
    clinicId: a.clinicId,
  });
  const c = await seedDoctorAccount(t, { email: "c@x.kz", twoFactor: "valid", withClinic: true });
  const patientId = await t.run(async (ctx) => ctx.db.insert("users", {}));
  const la = await link(t, a.userId, patientId);
  await link(t, b.userId, patientId);
  await link(t, c.userId, patientId);
  return {
    t,
    a,
    b,
    c,
    patientId,
    la,
    asA: asSession(t, a.userId, a.sessionId),
    asB: asSession(t, b.userId, b.sessionId),
    asC: asSession(t, c.userId, c.sessionId),
  };
}

function requireClinic(id: Id<"clinics"> | undefined): Id<"clinics"> {
  if (!id) throw new Error("clinic expected");
  return id;
}

const visible = (t: T, d: { userId: Id<"users">; clinicId?: Id<"clinics"> }, p: Id<"users">) =>
  t.run(async (ctx) =>
    listVisibleNotes(ctx, { userId: d.userId, clinicId: requireClinic(d.clinicId) }, p),
  );

describe("doctor/notes/create", () => {
  test("создаёт заметку, видимость по клинике, аудит без текста", async () => {
    const s = await setup();
    const r = await m(s.asA, api.create.default, { patientId: s.patientId, text: "  секрет-текст  " });
    expect(r.ok).toBe(true);
    const note = r.note as { isMine: boolean; authorName: string; text: string };
    expect(note.isMine).toBe(true);
    expect(note.authorName).toBe("Test Doctor");
    expect(note.text).toBe("секрет-текст");

    const rows = await s.t.run(async (ctx) => ctx.db.query("doctorNotes").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0].clinicId).toBe(s.a.clinicId);

    const vb = await visible(s.t, s.b, s.patientId);
    expect(vb).toHaveLength(1);
    expect(vb[0].isMine).toBe(false);
    expect(await visible(s.t, s.c, s.patientId)).toHaveLength(0);

    const events = await s.t.run(async (ctx) => ctx.db.query("auditEvents").collect());
    const created = events.filter((e) => e.event === "note_created");
    expect(created).toHaveLength(1);
    expect(created[0].actorUserId).toBe(s.a.userId);
    expect(created[0].targetUserId).toBe(s.patientId);
    const logs = await s.t.run(async (ctx) => ctx.db.query("accessLogs").collect());
    expect(JSON.stringify([events, logs])).not.toContain("секрет-текст");
  });

  test("пустой и слишком длинный текст", async () => {
    const s = await setup();
    expect((await m(s.asA, api.create.default, { patientId: s.patientId, text: "   " })).code).toBe(
      "empty_text",
    );
    expect(
      (await m(s.asA, api.create.default, { patientId: s.patientId, text: "x".repeat(2001) })).code,
    ).toBe("too_long");
    expect(await s.t.run(async (ctx) => ctx.db.query("doctorNotes").collect())).toHaveLength(0);
  });

  test("без активной связи: no_active_link", async () => {
    const s = await setup();
    const d = await seedDoctorAccount(s.t, { email: "d@x.kz", twoFactor: "valid", withClinic: true });
    await link(s.t, d.userId, s.patientId, "revoked");
    const r = await m(asSession(s.t, d.userId, d.sessionId), api.create.default, {
      patientId: s.patientId,
      text: "x",
    });
    expect(r).toEqual({ ok: false, code: "no_active_link" });
    expect(await s.t.run(async (ctx) => ctx.db.query("doctorNotes").collect())).toHaveLength(0);
  });
});

describe("doctor/notes/update и remove", () => {
  async function withNote() {
    const s = await setup();
    const r = await m(s.asA, api.create.default, { patientId: s.patientId, text: "один" });
    const noteId = (r.note as { noteId: Id<"doctorNotes"> }).noteId;
    return { ...s, noteId };
  }

  test("автор меняет и удаляет", async () => {
    const s = await withNote();
    const u = await m(s.asA, api.update.default, {
      patientId: s.patientId,
      noteId: s.noteId,
      text: "два",
    });
    expect(u.ok).toBe(true);
    const row = await s.t.run(async (ctx) => ctx.db.get(s.noteId));
    expect(row?.text).toBe("два");
    expect(row?.updatedAt).toBe(NOW);
    const del = await m(s.asA, api.remove.default, { patientId: s.patientId, noteId: s.noteId });
    expect(del.ok).toBe(true);
    expect(await s.t.run(async (ctx) => ctx.db.get(s.noteId))).toBeNull();
    const events = await s.t.run(async (ctx) => ctx.db.query("auditEvents").collect());
    expect(events.some((e) => e.event === "note_updated")).toBe(true);
    expect(events.some((e) => e.event === "note_deleted")).toBe(true);
    expect(
      (await m(s.asA, api.remove.default, { patientId: s.patientId, noteId: s.noteId })).code,
    ).toBe("not_found");
  });

  test("не автор: not_author, данные целы", async () => {
    const s = await withNote();
    expect(
      (await m(s.asB, api.update.default, { patientId: s.patientId, noteId: s.noteId, text: "взлом" }))
        .code,
    ).toBe("not_author");
    expect(
      (await m(s.asB, api.remove.default, { patientId: s.patientId, noteId: s.noteId })).code,
    ).toBe("not_author");
    expect((await s.t.run(async (ctx) => ctx.db.get(s.noteId)))?.text).toBe("один");
  });

  test("другая клиника и чужой пациент: not_found", async () => {
    const s = await withNote();
    expect(
      (await m(s.asC, api.remove.default, { patientId: s.patientId, noteId: s.noteId })).code,
    ).toBe("not_found");
    const other = await s.t.run(async (ctx) => ctx.db.insert("users", {}));
    await link(s.t, s.a.userId, other);
    expect(
      (await m(s.asA, api.update.default, { patientId: other, noteId: s.noteId, text: "x" })).code,
    ).toBe("not_found");
  });

  test("пустой текст при update: empty_text, текст прежний", async () => {
    const s = await withNote();
    const r = await m(s.asA, api.update.default, {
      patientId: s.patientId,
      noteId: s.noteId,
      text: " ",
    });
    expect(r.code).toBe("empty_text");
    expect((await s.t.run(async (ctx) => ctx.db.get(s.noteId)))?.text).toBe("один");
  });

  test("отзыв связи: no_active_link; восстановление возвращает заметку", async () => {
    const s = await withNote();
    await s.t.run(async (ctx) => ctx.db.patch(s.la, { status: "revoked" }));
    expect(
      (await m(s.asA, api.update.default, { patientId: s.patientId, noteId: s.noteId, text: "x" }))
        .code,
    ).toBe("no_active_link");
    expect(
      (await m(s.asA, api.remove.default, { patientId: s.patientId, noteId: s.noteId })).code,
    ).toBe("no_active_link");
    await link(s.t, s.a.userId, s.patientId);
    expect(await visible(s.t, s.a, s.patientId)).toHaveLength(1);
  });
});
