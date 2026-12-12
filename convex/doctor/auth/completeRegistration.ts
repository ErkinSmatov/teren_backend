import { v } from "convex/values";
import logError from "@/lib/utils/logError";
import { authedMutation, writeAudit } from "../gateway";

const MAX_LEN = 200;
const PHONE_RE = /^\+?\d{10,15}$/;

type Field = "fullName" | "requestedClinic" | "specialty" | "phone";
type Result =
  | { ok: true }
  | { ok: false; code: "invalid_input"; field: Field }
  | { ok: false; code: "already_registered" | "admin_account" };

// Регистрация врача (D-03, D-04, D-11): всегда pending, без клиники и роли.
// Клинику и роль пишет только admin/* (D-12).
export default authedMutation({
  name: "doctor/auth/completeRegistration",
  args: {
    fullName: v.string(),
    requestedClinic: v.string(),
    specialty: v.string(),
    phone: v.string(),
  },
  handler: async (ctx, args): Promise<Result> => {
    try {
      const { userId, doctor, isPlatformAdmin } = ctx.gate;
      if (isPlatformAdmin) return { ok: false, code: "admin_account" };
      if (doctor !== null) return { ok: false, code: "already_registered" };

      const fullName = args.fullName.trim();
      const requestedClinic = args.requestedClinic.trim();
      const specialty = args.specialty.trim();
      const phone = args.phone.replace(/[\s()-]/g, "");
      const textFields: [Field, string][] = [
        ["fullName", fullName],
        ["requestedClinic", requestedClinic],
        ["specialty", specialty],
      ];
      for (const [field, value] of textFields) {
        if (value.length < 1 || value.length > MAX_LEN) {
          return { ok: false, code: "invalid_input", field };
        }
      }
      if (!PHONE_RE.test(phone)) {
        return { ok: false, code: "invalid_input", field: "phone" };
      }

      const account = await ctx.db
        .query("authAccounts")
        .withIndex("userIdAndProvider", (q) =>
          q.eq("userId", userId).eq("provider", "doctor-password")
        )
        .first();
      await ctx.db.insert("doctors", {
        userId,
        origin: "web",
        fullName,
        clinic: requestedClinic,
        requestedClinic,
        specialty,
        phone,
        email: account?.providerAccountId,
        status: "pending",
        createdAt: Date.now(),
      });
      await writeAudit(ctx, { event: "registration_completed", actorUserId: userId });
      return { ok: true };
    } catch (error) {
      logError("completeRegistration error", error);
      throw error;
    }
  },
});
