// Cron истечения phoneConnections (Фаза 81, план 09).
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import { makeTest } from "../test.setup";
import { seedAppUser } from "../test.fixtures";

type T = ReturnType<typeof makeTest>;
type Status = "awaiting_code" | "awaiting_install" | "awaiting_patient" | "expired";

const NOW = Date.UTC(2026, 5, 10, 12, 0, 0);
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

function seed(t: T, doctorUserId: Id<"users">, status: Status, expiresAt: number) {
  return t.run(async (ctx) =>
    ctx.db.insert("phoneConnections", {
      doctorUserId,
      phone: status === "awaiting_patient" ? undefined : "+77011234567",
      phoneMasked: "+7 *** ***-45-67",
      status,
      sendState: "sent",
      attempts: 0,
      createdAt: NOW - 40 * DAY,
      confirmedAt: NOW - 31 * DAY,
      expiresAt,
    })
  );
}

const getRow = (t: T, id: Id<"phoneConnections">) =>
  t.run(async (ctx) => await ctx.db.get(id));
const run = (t: T) => t.mutation(internal.connect.expirePhoneConnections.default, {});

async function setup() {
  const t = makeTest();
  const d = await seedAppUser(t);
  return { t, doctorId: d.userId };
}

describe("expirePhoneConnections", () => {
  test("awaiting_code с истёкшим сроком удаляется", async () => {
    const { t, doctorId } = await setup();
    const id = await seed(t, doctorId, "awaiting_code", NOW - 1);
    await run(t);
    expect(await getRow(t, id)).toBeNull();
  });

  test("awaiting_install через 30 дней + 1 час -> expired без номера, +7 дней", async () => {
    const { t, doctorId } = await setup();
    const id = await seed(t, doctorId, "awaiting_install", NOW - HOUR);
    await run(t);
    const row = await getRow(t, id);
    expect(row?.status).toBe("expired");
    expect(row?.phone).toBeUndefined();
    expect(row?.phoneMasked).toBe("+7 *** ***-45-67");
    expect(row?.expiresAt).toBe(NOW + 7 * DAY);
  });

  test("awaiting_patient с истёкшим сроком -> expired, +7 дней", async () => {
    const { t, doctorId } = await setup();
    const id = await seed(t, doctorId, "awaiting_patient", NOW - 1);
    await run(t);
    const row = await getRow(t, id);
    expect(row?.status).toBe("expired");
    expect(row?.expiresAt).toBe(NOW + 7 * DAY);
  });

  test("expired с истёкшим сроком удаляется", async () => {
    const { t, doctorId } = await setup();
    const id = await seed(t, doctorId, "expired", NOW - 1);
    await run(t);
    expect(await getRow(t, id)).toBeNull();
  });

  test("строки с expiresAt в будущем не меняются", async () => {
    const { t, doctorId } = await setup();
    const ids = [
      await seed(t, doctorId, "awaiting_code", NOW + HOUR),
      await seed(t, doctorId, "awaiting_install", NOW + HOUR),
      await seed(t, doctorId, "awaiting_patient", NOW + HOUR),
      await seed(t, doctorId, "expired", NOW + HOUR),
    ];
    await run(t);
    for (const id of ids) {
      const row = await getRow(t, id);
      expect(row).not.toBeNull();
      expect(row?.expiresAt).toBe(NOW + HOUR);
    }
    expect((await getRow(t, ids[1]))?.phone).toBe("+77011234567");
  });

  test("201 просроченная строка: обработано 200 и запланировано продолжение", async () => {
    const { t, doctorId } = await setup();
    await t.run(async (ctx) => {
      for (let i = 0; i < 201; i++) {
        await ctx.db.insert("phoneConnections", {
          doctorUserId: doctorId,
          phone: "+77011234567",
          phoneMasked: "+7 *** ***-45-67",
          status: "awaiting_code",
          sendState: "sent",
          attempts: 0,
          createdAt: NOW - 2 * DAY,
          expiresAt: NOW - 1 - i,
        });
      }
    });
    await run(t);
    const left = await t.run(async (ctx) => await ctx.db.query("phoneConnections").collect());
    expect(left).toHaveLength(1);
    const scheduled = await t.run(async (ctx) =>
      (await ctx.db.system.query("_scheduled_functions").collect()).filter((r) =>
        r.name.includes("expirePhoneConnections")
      )
    );
    expect(scheduled).toHaveLength(1);
  });
});
