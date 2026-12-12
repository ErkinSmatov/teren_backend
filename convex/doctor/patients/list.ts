import { computePatientStatus } from "@/lib/doctor/trafficLight";
import type { PatientStatus } from "@/lib/doctor/trafficLight";
import { patientDisplayName } from "@/lib/doctor/patientLabel";
import type { Id } from "../../_generated/dataModel";
import { loadDoctorPatients } from "../../utils/doctor/doctorLinks";
import {
  LIST_RAW_BUDGET,
  loadStatusInputs,
  type StatusInputs,
} from "../../utils/doctor/statusInputs";
import { loadTodayProgress, type TodayProgress } from "../../utils/doctor/todayProgress";
import { recordPatientListView, verifiedDoctorMutation } from "../gateway";

export const MAX_LIST_ROWS = 200;

export type PatientListRow = {
  patientId: Id<"users">;
  displayName: string;
  status: PatientStatus;
  approximate: boolean;
  lastGlucose: StatusInputs["lastGlucose"];
  lastBloodPressure: StatusInputs["lastBloodPressure"];
} & TodayProgress;

// Список активных пациентов врача со светофором (DPAT-01, D-03). BOLA решает
// сама выборка по ctx.gate.userId; accessPatient на строку не вызывается, иначе
// он записал бы N журналов. В аудит пишется одно событие с дедупом 15 минут.
export default verifiedDoctorMutation({
  name: "doctor/patients/list",
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const patients = await loadDoctorPatients(ctx, ctx.gate.userId);
    const truncated = patients.length > MAX_LIST_ROWS;
    const budget = { remaining: LIST_RAW_BUDGET };

    const rows: PatientListRow[] = [];
    for (const p of patients.slice(0, MAX_LIST_ROWS)) {
      const user = await ctx.db.get(p.patientId);
      const inputs = await loadStatusInputs(ctx, p.patientId, now, budget);
      const status = computePatientStatus({
        now,
        lastRecordAt: inputs.lastRecordAt,
        glucose: inputs.glucose,
        bloodPressure: inputs.bloodPressure,
      });
      const today = await loadTodayProgress(
        ctx,
        p.patientId,
        inputs.timezoneOffsetMinutes,
        now
      );
      rows.push({
        patientId: p.patientId,
        displayName: patientDisplayName(user?.name, p.ordinal),
        status,
        approximate: inputs.approximate,
        lastGlucose: inputs.lastGlucose,
        lastBloodPressure: inputs.lastBloodPressure,
        ...today,
      });
    }

    await recordPatientListView(ctx, ctx.gate, rows.length);
    return { ok: true as const, generatedAt: now, truncated, rows };
  },
});
