import { isPendingExpired, normalizeLinkStatus } from "@/lib/observers/linkStatus";
import { doctorQuery } from "../gateway";

const MAX_ROWS = 200;

type PendingStatus = "awaiting_install" | "awaiting_patient" | "expired";

// Неподтверждённые подключения врача (D-11). В ответ только маска номера:
// phone, codeHash и linkId наружу не уходят. R7 запрещает verifiedDoctorQuery,
// поэтому статус врача проверяем сами.
export default doctorQuery({
  name: "doctor/connect/listPending",
  args: {},
  handler: async (ctx) => {
    if (ctx.gate.doctor?.status !== "verified") {
      return { ok: false as const, code: "not_verified" as const };
    }
    const now = Date.now();
    const rows = await ctx.db
      .query("phoneConnections")
      .withIndex("byDoctorUserId", (q) => q.eq("doctorUserId", ctx.gate.userId))
      .take(MAX_ROWS + 1);
    const truncated = rows.length > MAX_ROWS;

    const connections: {
      connectionId: (typeof rows)[number]["_id"];
      phoneMasked: string;
      status: PendingStatus;
      expiresAt: number;
      createdAt: number;
    }[] = [];
    for (const row of rows.slice(0, MAX_ROWS)) {
      let status: PendingStatus | null = null;
      if (row.status === "awaiting_install" || row.status === "expired") {
        status = row.status;
      } else if (row.status === "awaiting_patient") {
        const link = row.linkId ? await ctx.db.get(row.linkId) : null;
        if (link) {
          const linkStatus = normalizeLinkStatus(link.status);
          if (linkStatus === "expired") {
            status = "expired";
          } else if (linkStatus === "pending") {
            status = isPendingExpired(link.requestedAt ?? link._creationTime, now)
              ? "expired"
              : "awaiting_patient";
          }
        }
      }
      if (status === null) continue;
      connections.push({
        connectionId: row._id,
        phoneMasked: row.phoneMasked,
        status,
        expiresAt: row.expiresAt,
        createdAt: row.createdAt,
      });
    }
    connections.sort((a, b) => b.createdAt - a.createdAt);
    return { ok: true as const, truncated, connections };
  },
});
