import { v } from "convex/values";
import { computePatientStatus } from "@/lib/doctor/trafficLight";
import { patientDisplayName } from "@/lib/doctor/patientLabel";
import { loadDoctorPatients } from "../../utils/doctor/doctorLinks";
import { loadMealFeed } from "../../utils/doctor/mealFeed";
import { listVisibleNotes } from "../../utils/doctor/notes";
import { loadProfileView } from "../../utils/doctor/profileView";
import { loadSeries } from "../../utils/doctor/series";
import { LIST_RAW_BUDGET, loadStatusInputs } from "../../utils/doctor/statusInputs";
import { accessPatient, verifiedDoctorMutation } from "../gateway";

// Карточка пациента одной мутацией (D-01, DPAT-02..04). Первая строка handler -
// accessPatient (R5): до проверки связи нет ни одного чтения данных.
export default verifiedDoctorMutation({
  name: "doctor/patients/get",
  args: {
    patientId: v.id("users"),
    periodDays: v.union(v.literal(7), v.literal(30), v.literal(90)),
    mealDays: v.number(),
  },
  handler: async (ctx, args) => {
    const access = await accessPatient(ctx, ctx.gate, args.patientId, [
      "history",
      "glucose",
      "bloodPressure",
      "weight",
      "steps",
      "meals",
      "notes",
    ]);
    if (!access.ok) return access;

    const now = Date.now();
    const clinicId = ctx.gate.doctor?.clinicId;
    if (!clinicId) return { ok: false as const, code: "no_clinic" as const };

    const patients = await loadDoctorPatients(ctx, ctx.gate.userId);
    const mine = patients.find((p) => p.patientId === args.patientId);
    const user = await ctx.db.get(args.patientId);
    const { name: _name, ...profile } = await loadProfileView(ctx, args.patientId, now);
    void _name;
    const inputs = await loadStatusInputs(ctx, args.patientId, now, {
      remaining: LIST_RAW_BUDGET,
    });
    const status = computePatientStatus({
      now,
      lastRecordAt: inputs.lastRecordAt,
      glucose: inputs.glucose,
      bloodPressure: inputs.bloodPressure,
    });
    const series = await loadSeries(
      ctx,
      args.patientId,
      args.periodDays,
      inputs.timezoneOffsetMinutes,
      now
    );
    const meals = await loadMealFeed(
      ctx,
      args.patientId,
      args.mealDays,
      inputs.timezoneOffsetMinutes,
      now
    );
    const notes = await listVisibleNotes(
      ctx,
      { userId: ctx.gate.userId, clinicId },
      args.patientId
    );

    return {
      ok: true as const,
      generatedAt: now,
      patient: {
        patientId: args.patientId,
        displayName: patientDisplayName(user?.name, mine?.ordinal ?? 0),
        linkedAt: mine?.linkedAt ?? null,
      },
      profile,
      status,
      approximate: inputs.approximate,
      series,
      meals,
      notes,
    };
  },
});
