import { doctorQuery } from "../gateway";

// Собственный профиль врача (уровень doctor: нужен 2FA, pending допускается).
// Без аргументов: данные только из ctx.gate.
export default doctorQuery({
  name: "doctor/profile/getMyProfile",
  args: {},
  handler: async (ctx) => {
    const d = ctx.gate.doctor;
    if (d === null) return { ok: false as const, code: "no_doctor_profile" as const };
    const clinic = d.clinicId ? await ctx.db.get(d.clinicId) : null;
    return {
      ok: true as const,
      fullName: d.fullName,
      requestedClinic: d.requestedClinic ?? d.clinic,
      specialty: d.specialty ?? "",
      phone: d.phone ?? "",
      email: d.email ?? "",
      status: d.status,
      clinicName: clinic?.name ?? null,
      clinicRole: d.clinicRole ?? null,
    };
  },
});
