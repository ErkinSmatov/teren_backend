import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { rateLimiter } from "../rateLimit";
import logError from "@/lib/utils/logError";

// Лимиты регистрации и сброса пароля врача (D-03). Не бросает исключений:
// throw откатил бы списание лимита. Email в лог не пишется.
export default internalMutation({
  args: {
    email: v.string(),
    kind: v.union(v.literal("signUp"), v.literal("reset")),
  },
  handler: async (ctx, args): Promise<{ ok: boolean }> => {
    try {
      const email = args.email.trim().toLowerCase();
      if (args.kind === "signUp") {
        const perEmail = await rateLimiter.limit(ctx, "doctorSignUp", {
          key: email,
        });
        const global = await rateLimiter.limit(ctx, "doctorSignUpGlobal");
        return { ok: perEmail.ok && global.ok };
      }
      const res = await rateLimiter.limit(ctx, "doctorEmailSend", {
        key: email,
      });
      return { ok: res.ok };
    } catch (error) {
      logError("checkAuthLimit error", error);
      return { ok: false };
    }
  },
});
