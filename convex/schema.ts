import { authTables } from "@convex-dev/auth/server";
import { defineSchema } from "convex/server";
import { accessLogs } from "./tables/accessLogs";
import { aggregateRecalcQueue } from "./tables/aggregateRecalcQueue";
import { auditEvents } from "./tables/auditEvents";
import { badges } from "./tables/badges";
import { bloodPressureReadings } from "./tables/bloodPressureReadings";
import { clinics } from "./tables/clinics";
import { dailyAggregates } from "./tables/dailyAggregates";
import { doctorNotes } from "./tables/doctorNotes";
import { doctors } from "./tables/doctors";
import { doctorSessions } from "./tables/doctorSessions";
import { doctorTotp } from "./tables/doctorTotp";
import { favoriteMeals } from "./tables/favoriteMeals";
import { foods } from "./tables/foods";
import { glucoseReadings } from "./tables/glucoseReadings";
import { meals } from "./tables/meals";
import { mealItems } from "./tables/mealItems";
import { movementData } from "./tables/movementData";
import { observerLinks } from "./tables/observerLinks";
import { phoneConnections } from "./tables/phoneConnections";
import { platformAdmins } from "./tables/platformAdmins";
import { profiles } from "./tables/profiles";
import { pushTokens } from "./tables/pushTokens";
import { weightEntries } from "./tables/weightEntries";

export default defineSchema({
  ...authTables,
  accessLogs,
  aggregateRecalcQueue,
  auditEvents,
  badges,
  bloodPressureReadings,
  clinics,
  dailyAggregates,
  doctorNotes,
  doctors,
  doctorSessions,
  doctorTotp,
  favoriteMeals,
  foods,
  glucoseReadings,
  meals,
  mealItems,
  movementData,
  observerLinks,
  phoneConnections,
  platformAdmins,
  profiles,
  pushTokens,
  weightEntries,
});
