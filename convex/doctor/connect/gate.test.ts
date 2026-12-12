import { describe, expect, test, vi } from "vitest";
import { anyApi } from "convex/server";
import type { Id } from "../../_generated/dataModel";
import { makeTest } from "../../test.setup";
import { asSession, seedDoctorAccount, seedPhonePatient } from "../../test.fixtures";

// T-81-10-01: матрица доступа по шести публичным функциям doctor/connect.
const api = anyApi.doctor.connect;
type T = ReturnType<typeof makeTest>;
type Any = Record<string, unknown>;

const MUTATIONS = ["startPhone", "confirmPhone", "redeemPatientCode", "cancel"] as const;
const QUERIES = ["getConnection", "listPending"] as const;
const FN_NAMES = [...MUTATIONS, ...QUERIES];

type Actor = {
  label: string;
  // Ожидаемый код отказа для мутаций и для запросов (null = запрос проходит).
  mutationCode: string;
  queryCode: string | null;
  seed: (t: T) => Promise<{ userId: Id<"users">; sessionId: Id<"authSessions"> }>;
};

const ACTORS: Actor[] = [
  {
    label: "пациент приложения",
    mutationCode: "not_doctor_account",
    queryCode: "not_doctor_account",
    seed: (t) => seedPhonePatient(t, "+77010000001", { verified: true }),
  },
  {
    label: "врач pending",
    mutationCode: "not_verified",
    queryCode: "not_verified",
    seed: (t) =>
      seedDoctorAccount(t, { email: "p@x.kz", doctorStatus: "pending", twoFactor: "valid", withClinic: true }),
  },
  {
    label: "врач rejected",
    mutationCode: "not_verified",
    queryCode: "not_verified",
    seed: (t) =>
      seedDoctorAccount(t, { email: "r@x.kz", doctorStatus: "rejected", twoFactor: "valid", withClinic: true }),
  },
  {
    label: "verified без 2FA",
    mutationCode: "2fa_required",
    queryCode: "2fa_required",
    seed: (t) => seedDoctorAccount(t, { email: "n@x.kz", twoFactor: "none", withClinic: true }),
  },
  {
    label: "verified с просроченной 2FA",
    mutationCode: "session_expired",
    queryCode: "session_expired",
    seed: (t) => seedDoctorAccount(t, { email: "e@x.kz", twoFactor: "expired", withClinic: true }),
  },
  {
    // Запросы стоят на уровне doctor (R7): клиника для них не требуется.
    label: "verified без клиники",
    mutationCode: "no_clinic",
    queryCode: null,
    seed: (t) => seedDoctorAccount(t, { email: "c@x.kz", twoFactor: "valid", withClinic: false }),
  },
];

async function seedForeignRow(t: T): Promise<Id<"phoneConnections">> {
  const owner = await seedDoctorAccount(t, { email: "owner@x.kz", twoFactor: "valid", withClinic: true });
  return await t.run(async (ctx) => {
    const now = Date.now();
    return await ctx.db.insert("phoneConnections", {
      doctorUserId: owner.userId,
      phone: "+77015550000",
      phoneMasked: "+7 *** ***-00-00",
      status: "awaiting_code",
      sendState: "sent",
      attempts: 0,
      createdAt: now,
      expiresAt: now + 24 * 60 * 60 * 1000,
    });
  });
}

function argsFor(name: string, connectionId: Id<"phoneConnections">): Any {
  switch (name) {
    case "startPhone":
      return { country: "KZ", phone: "8 701 555 00 00" };
    case "confirmPhone":
      return { connectionId, code: "123456" };
    case "redeemPatientCode":
      return { code: "12345" };
    case "cancel":
    case "getConnection":
      return { connectionId };
    default:
      return {};
  }
}

describe("матрица шлюза doctor/connect", () => {
  test("покрыты все шесть функций", () => {
    expect(new Set(FN_NAMES).size).toBe(6);
  });

  for (const actor of ACTORS) {
    describe(actor.label, () => {
      for (const name of MUTATIONS) {
        test(`мутация ${name}: отказ, access_denied, нет побочных строк`, async () => {
          const fetchMock = vi.fn<typeof fetch>();
          vi.stubGlobal("fetch", fetchMock);
          try {
            const t = makeTest();
            const connectionId = await seedForeignRow(t);
            const s = await actor.seed(t);
            const before = await t.run(async (ctx) => ({
              pc: (await ctx.db.query("phoneConnections").collect()).length,
              ol: (await ctx.db.query("observerLinks").collect()).length,
            }));
            const res = (await asSession(t, s.userId, s.sessionId).mutation(
              api[name].default as never,
              argsFor(name, connectionId) as never,
            )) as unknown as Any;
            expect(res).toEqual({ ok: false, code: actor.mutationCode });

            const audit = await t.run(async (ctx) => await ctx.db.query("auditEvents").collect());
            const denied = audit.filter((e) => e.event === "access_denied");
            expect(denied).toHaveLength(1);
            expect(denied[0].meta).toMatchObject({
              fn: `doctor/connect/${name}`,
              code: actor.mutationCode,
            });

            const after = await t.run(async (ctx) => ({
              pc: (await ctx.db.query("phoneConnections").collect()).length,
              ol: (await ctx.db.query("observerLinks").collect()).length,
              sched: (await ctx.db.system.query("_scheduled_functions").collect()).length,
            }));
            expect(after.pc).toBe(before.pc);
            expect(after.ol).toBe(before.ol);
            expect(after.sched).toBe(0);
            expect(fetchMock).not.toHaveBeenCalled();
          } finally {
            vi.unstubAllGlobals();
          }
        });
      }

      for (const name of QUERIES) {
        test(`запрос ${name}: ${actor.queryCode === null ? "проходит без данных чужой строки" : "отказ"}`, async () => {
          const t = makeTest();
          const connectionId = await seedForeignRow(t);
          const s = await actor.seed(t);
          const res = (await asSession(t, s.userId, s.sessionId).query(
            api[name].default as never,
            argsFor(name, connectionId) as never,
          )) as unknown as Any;
          if (actor.queryCode === null) {
            expect(res.ok === true || res.code === "not_found").toBe(true);
            expect(JSON.stringify(res)).not.toContain("5550000");
          } else {
            expect(res).toEqual({ ok: false, code: actor.queryCode });
          }
        });
      }
    });
  }

  test("без сессии: unauthenticated на каждой функции", async () => {
    const t = makeTest();
    const connectionId = await seedForeignRow(t);
    for (const name of MUTATIONS) {
      const r = (await t.mutation(
        api[name].default as never,
        argsFor(name, connectionId) as never,
      )) as unknown as Any;
      expect(r).toEqual({ ok: false, code: "unauthenticated" });
    }
    for (const name of QUERIES) {
      const r = (await t.query(
        api[name].default as never,
        argsFor(name, connectionId) as never,
      )) as unknown as Any;
      expect(r).toEqual({ ok: false, code: "unauthenticated" });
    }
  });
});
