import { afterEach, describe, expect, test, vi } from "vitest";
import { makeTest } from "../test.setup";
import { asSession, seedDoctorAccount, seedPatientLink } from "../test.fixtures";
import { accessPatient, recordPatientListView, resolveGate, runGatedMutation } from "./gateway";

const codeOf = (r: { ok: boolean; code?: string }) => (r.ok ? "ok" : r.code);

describe("gateway account", () => {
  test("пациент приложения без doctor-password: not_doctor_account на всех уровнях", async () => {
    const t = makeTest();
    const s = await seedDoctorAccount(t, {
      email: "p@x.kz",
      doctorAccount: false,
      doctorStatus: null,
      twoFactor: "valid",
    });
    const res = await asSession(t, s.userId, s.sessionId).run(async (ctx) => [
      await resolveGate(ctx, "authed"),
      await resolveGate(ctx, "doctor"),
      await resolveGate(ctx, "verifiedDoctor"),
      await resolveGate(ctx, "admin"),
    ]);
    expect(res.map(codeOf)).toEqual([
      "not_doctor_account",
      "not_doctor_account",
      "not_doctor_account",
      "not_doctor_account",
    ]);
  });
});

describe("gateway 2fa", () => {
  test("без doctorSessions: 2fa_required, authed проходит", async () => {
    const t = makeTest();
    const s = await seedDoctorAccount(t, { email: "a@x.kz", doctorStatus: "pending" });
    const [authed, doctor] = await asSession(t, s.userId, s.sessionId).run(
      async (ctx) => [await resolveGate(ctx, "authed"), await resolveGate(ctx, "doctor")]
    );
    expect(authed.ok).toBe(true);
    expect(codeOf(doctor)).toBe("2fa_required");
  });

  test("expiresAt в прошлом: session_expired", async () => {
    const t = makeTest();
    const s = await seedDoctorAccount(t, {
      email: "a@x.kz",
      twoFactor: "expired",
      withClinic: true,
    });
    const r = await asSession(t, s.userId, s.sessionId).run((ctx) =>
      resolveGate(ctx, "doctor")
    );
    expect(codeOf(r)).toBe("session_expired");
  });

  test("валидный 2FA: doctor ok", async () => {
    const t = makeTest();
    const s = await seedDoctorAccount(t, { email: "a@x.kz", twoFactor: "valid" });
    const r = await asSession(t, s.userId, s.sessionId).run((ctx) =>
      resolveGate(ctx, "doctor")
    );
    expect(r.ok).toBe(true);
  });
});

describe("gateway status", () => {
  test("pending и rejected: not_verified", async () => {
    const t = makeTest();
    for (const status of ["pending", "rejected"] as const) {
      const s = await seedDoctorAccount(t, {
        email: `${status}@x.kz`,
        doctorStatus: status,
        twoFactor: "valid",
        withClinic: true,
      });
      const r = await asSession(t, s.userId, s.sessionId).run((ctx) =>
        resolveGate(ctx, "verifiedDoctor")
      );
      expect(codeOf(r)).toBe("not_verified");
    }
  });

  test("verified без клиники: no_clinic", async () => {
    const t = makeTest();
    const s = await seedDoctorAccount(t, { email: "a@x.kz", twoFactor: "valid" });
    const r = await asSession(t, s.userId, s.sessionId).run((ctx) =>
      resolveGate(ctx, "verifiedDoctor")
    );
    expect(codeOf(r)).toBe("no_clinic");
  });

  test("роль не из списка: forbidden_role; с клиникой и ролью ok", async () => {
    const t = makeTest();
    const s = await seedDoctorAccount(t, {
      email: "a@x.kz",
      twoFactor: "valid",
      withClinic: true,
      clinicRole: "doctor",
    });
    const [bad, good] = await asSession(t, s.userId, s.sessionId).run(
      async (ctx) => [
        await resolveGate(ctx, "verifiedDoctor", { roles: ["owner"] }),
        await resolveGate(ctx, "verifiedDoctor"),
      ]
    );
    expect(codeOf(bad)).toBe("forbidden_role");
    expect(good.ok).toBe(true);
  });

  test("нет профиля doctors: no_doctor_profile", async () => {
    const t = makeTest();
    const s = await seedDoctorAccount(t, {
      email: "a@x.kz",
      doctorStatus: null,
      twoFactor: "valid",
    });
    const r = await asSession(t, s.userId, s.sessionId).run((ctx) =>
      resolveGate(ctx, "doctor")
    );
    expect(codeOf(r)).toBe("no_doctor_profile");
  });
});

describe("gateway admin", () => {
  test("не админ: not_admin; админ без 2FA: 2fa_required; с 2FA: ok", async () => {
    const t = makeTest();
    const plain = await seedDoctorAccount(t, { email: "d@x.kz", twoFactor: "valid" });
    const noTf = await seedDoctorAccount(t, {
      email: "n@x.kz",
      platformAdmin: true,
      doctorStatus: null,
    });
    const adm = await seedDoctorAccount(t, {
      email: "ad@x.kz",
      platformAdmin: true,
      doctorStatus: null,
      twoFactor: "valid",
    });
    const r1 = await asSession(t, plain.userId, plain.sessionId).run((ctx) =>
      resolveGate(ctx, "admin")
    );
    const r2 = await asSession(t, noTf.userId, noTf.sessionId).run((ctx) =>
      resolveGate(ctx, "admin")
    );
    const r3 = await asSession(t, adm.userId, adm.sessionId).run((ctx) =>
      resolveGate(ctx, "admin")
    );
    expect(codeOf(r1)).toBe("not_admin");
    expect(codeOf(r2)).toBe("2fa_required");
    expect(codeOf(r3)).toBe("ok");
  });
});

describe("gateway audit", () => {
  test("отказ пишет access_denied, handler не вызывается", async () => {
    const t = makeTest();
    const s = await seedDoctorAccount(t, { email: "a@x.kz" });
    let called = false;
    const r = await asSession(t, s.userId, s.sessionId).run((ctx) =>
      runGatedMutation(ctx, "doctor", "doctor/test:fn", () => {
        called = true;
        return Promise.resolve(1);
      })
    );
    expect(r).toEqual({ ok: false, code: "2fa_required" });
    expect(called).toBe(false);
    const rows = await t.run((ctx) => ctx.db.query("auditEvents").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0].event).toBe("access_denied");
    expect(rows[0].actorUserId).toBe(s.userId);
    expect(rows[0].meta).toEqual({ code: "2fa_required", fn: "doctor/test:fn" });
  });

  test("успех вызывает handler и не пишет аудит", async () => {
    const t = makeTest();
    const s = await seedDoctorAccount(t, { email: "a@x.kz", twoFactor: "valid" });
    const r = await asSession(t, s.userId, s.sessionId).run((ctx) =>
      runGatedMutation(ctx, "doctor", "doctor/test:fn", (g) => Promise.resolve(g.userId))
    );
    expect(r).toBe(s.userId);
    const rows = await t.run((ctx) => ctx.db.query("auditEvents").collect());
    expect(rows).toHaveLength(0);
  });
});

describe("gateway link", () => {
  test("pending/revoked: no_active_link и accessLogs denied web", async () => {
    const t = makeTest();
    const s = await seedDoctorAccount(t, {
      email: "a@x.kz",
      twoFactor: "valid",
      withClinic: true,
    });
    for (const status of ["pending", "revoked"] as const) {
      const { patientId } = await seedPatientLink(t, s.userId, status);
      const r = await asSession(t, s.userId, s.sessionId).run(async (ctx) => {
        const g = await resolveGate(ctx, "verifiedDoctor");
        if (!g.ok) throw new Error("gate");
        return accessPatient(ctx, g.gate, patientId, "meals");
      });
      expect(r).toEqual({ ok: false, code: "no_active_link" });
      const logs = await t.run((ctx) =>
        ctx.db
          .query("accessLogs")
          .withIndex("byPatientIdAndAccessedAt", (q) => q.eq("patientId", patientId))
          .collect()
      );
      expect(logs).toHaveLength(1);
      expect(logs[0].outcome).toBe("denied");
      expect(logs[0].channel).toBe("web");
    }
  });

  test("active: ok и accessLogs granted", async () => {
    const t = makeTest();
    const s = await seedDoctorAccount(t, {
      email: "a@x.kz",
      twoFactor: "valid",
      withClinic: true,
    });
    const { patientId } = await seedPatientLink(t, s.userId, "active");
    const r = await asSession(t, s.userId, s.sessionId).run(async (ctx) => {
      const g = await resolveGate(ctx, "verifiedDoctor");
      if (!g.ok) throw new Error("gate");
      return accessPatient(ctx, g.gate, patientId, "glucose");
    });
    expect(r).toEqual({ ok: true });
    const logs = await t.run((ctx) => ctx.db.query("accessLogs").collect());
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      observerId: s.userId,
      patientId,
      section: "glucose",
      outcome: "granted",
      channel: "web",
    });
  });
});

describe("gateway session", () => {
  test("удалённая authSessions: unauthenticated", async () => {
    const t = makeTest();
    const s = await seedDoctorAccount(t, { email: "a@x.kz", twoFactor: "valid" });
    await t.run((ctx) => ctx.db.delete(s.sessionId));
    const r = await asSession(t, s.userId, s.sessionId).run((ctx) =>
      resolveGate(ctx, "authed")
    );
    expect(codeOf(r)).toBe("unauthenticated");
  });

  test("без identity: unauthenticated", async () => {
    const t = makeTest();
    const r = await t.run((ctx) => resolveGate(ctx, "authed"));
    expect(codeOf(r)).toBe("unauthenticated");
  });
});

const MIN15 = 15 * 60_000;

async function setup() {
  const t = makeTest();
  const s = await seedDoctorAccount(t, { email: "a@x.kz", twoFactor: "valid", withClinic: true });
  return { t, s };
}
const call = (
  t: ReturnType<typeof makeTest>,
  s: { userId: never; sessionId: never },
  patientId: never,
  section: Parameters<typeof accessPatient>[3]
) =>
  asSession(t, s.userId, s.sessionId).run(async (ctx) => {
    const g = await resolveGate(ctx, "verifiedDoctor");
    if (!g.ok) throw new Error("gate");
    return accessPatient(ctx, g.gate, patientId, section);
  });
const countLogs = (t: ReturnType<typeof makeTest>) =>
  t.run(async (ctx) => (await ctx.db.query("accessLogs").collect()).length);

afterEach(() => {
  vi.useRealTimers();
});

describe("gateway dedup", () => {
  test("active: два вызова подряд одна запись, через 15 минут вторая", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_800_000_000_000);
    const { t, s } = await setup();
    const { patientId } = await seedPatientLink(t, s.userId, "active");
    await call(t, s as never, patientId as never, "glucose");
    await call(t, s as never, patientId as never, "glucose");
    expect(await countLogs(t)).toBe(1);
    vi.setSystemTime(1_800_000_000_000 + MIN15);
    await call(t, s as never, patientId as never, "glucose");
    expect(await countLogs(t)).toBe(2);
  });

  test("массив разделов даёт три записи, повтор в 15 минут не добавляет", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_800_000_000_000);
    const { t, s } = await setup();
    const { patientId } = await seedPatientLink(t, s.userId, "active");
    const sections = ["glucose", "meals", "notes"] as const;
    await call(t, s as never, patientId as never, sections);
    expect(await countLogs(t)).toBe(3);
    await call(t, s as never, patientId as never, sections);
    expect(await countLogs(t)).toBe(3);
  });

  test("дубли в массиве дают одну запись", async () => {
    const { t, s } = await setup();
    const { patientId } = await seedPatientLink(t, s.userId, "active");
    await call(t, s as never, patientId as never, ["meals", "meals"]);
    expect(await countLogs(t)).toBe(1);
  });

  test("pending/revoked: два вызова дают две записи denied", async () => {
    for (const status of ["pending", "revoked"] as const) {
      const { t, s } = await setup();
      const { patientId } = await seedPatientLink(t, s.userId, status);
      const r1 = await call(t, s as never, patientId as never, "meals");
      const r2 = await call(t, s as never, patientId as never, "meals");
      expect(r1).toEqual({ ok: false, code: "no_active_link" });
      expect(r2).toEqual({ ok: false, code: "no_active_link" });
      const logs = await t.run((ctx) => ctx.db.query("accessLogs").collect());
      expect(logs).toHaveLength(2);
      expect(logs.every((l) => l.outcome === "denied")).toBe(true);
    }
  });

  test("разные врачи дедуплицируются независимо", async () => {
    const t = makeTest();
    const a = await seedDoctorAccount(t, { email: "a@x.kz", twoFactor: "valid", withClinic: true });
    const b = await seedDoctorAccount(t, { email: "b@x.kz", twoFactor: "valid", withClinic: true });
    const { patientId } = await seedPatientLink(t, a.userId, "active");
    await t.run((ctx) =>
      ctx.db.insert("observerLinks", {
        observerId: b.userId,
        patientId,
        status: "active",
        requestedAt: Date.now(),
        confirmedAt: Date.now(),
      })
    );
    await call(t, b as never, patientId as never, "meals");
    await call(t, a as never, patientId as never, "meals");
    await call(t, a as never, patientId as never, "meals");
    expect(await countLogs(t)).toBe(2);
  });
});

describe("gateway list view", () => {
  const listCall = (t: ReturnType<typeof makeTest>, s: { userId: never; sessionId: never }, rows: number) =>
    asSession(t, s.userId, s.sessionId).run(async (ctx) => {
      const g = await resolveGate(ctx, "verifiedDoctor");
      if (!g.ok) throw new Error("gate");
      await recordPatientListView(ctx, g.gate, rows);
    });
  const events = (t: ReturnType<typeof makeTest>) =>
    t.run((ctx) => ctx.db.query("auditEvents").collect());

  test("первый вызов пишет событие, повтор в 15 минут нет, после 15 минут да", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_800_000_000_000);
    const { t, s } = await setup();
    await listCall(t, s as never, 5);
    const first = await events(t);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({
      event: "patient_list_viewed",
      actorUserId: s.userId,
      meta: { fn: "doctor/patients/list", rows: 5 },
    });
    expect(first[0].targetUserId).toBeUndefined();
    await listCall(t, s as never, 6);
    expect(await events(t)).toHaveLength(1);
    vi.setSystemTime(1_800_000_000_000 + MIN15);
    await listCall(t, s as never, 6);
    expect(await events(t)).toHaveLength(2);
  });

  test("другие события врача не мешают дедупу, id пациентов не попадают", async () => {
    const { t, s } = await setup();
    const { patientId } = await seedPatientLink(t, s.userId, "active");
    await t.run((ctx) =>
      ctx.db.insert("auditEvents", {
        event: "connect_cancelled",
        actorUserId: s.userId,
        at: Date.now(),
      })
    );
    await listCall(t, s as never, 1);
    const rows = await events(t);
    expect(rows.filter((e) => e.event === "patient_list_viewed")).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(patientId);
  });
});
