import { defineTable } from "convex/server";
import { v } from "convex/values";

// Фаза 80, D-12: роль врача внутри клиники.
export const clinicRoleValidator = v.union(
  v.literal("owner"),
  v.literal("doctor"),
  v.literal("admin")
);

// Фаза 80, D-11: клиника создаётся платформенным админом или при верификации.
// nameNormalized нужен для поиска дублей без учёта регистра и пробелов.
export const clinicsFields = {
  name: v.string(),
  nameNormalized: v.string(),
  createdAt: v.number(),
  createdBy: v.id("users"),
};

export const clinics = defineTable(clinicsFields).index("byNameNormalized", [
  "nameNormalized",
]);
