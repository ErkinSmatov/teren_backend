import { query } from "../_generated/server";
import { profilesFields } from "../tables/profiles";
import { ageOn, nutritionTargets } from "@/lib/nutrition/nutritionTargets";

const answers = profilesFields.data.fields;

/**
 * Норма на день по ответам анкеты. Ничего не пишет: клиент показывает
 * результат и сохраняет его сам (онбординг, смена цели, взвешивание).
 */
const computeNutritionTargets = query({
  args: {
    sex: answers.sex,
    birthDate: answers.birthDate,
    height: answers.height,
    weight: answers.weight,
    activityLevel: answers.activityLevel,
    weeklyWorkouts: answers.weeklyWorkouts,
    training: answers.training,
    goal: answers.goal,
    liftingExperience: answers.liftingExperience,
    cardioExperience: answers.cardioExperience,
    weightChangeRate: answers.weightChangeRate,
  },
  handler: (_ctx, { birthDate, ...answers }) =>
    nutritionTargets({ ...answers, age: ageOn(new Date(birthDate)) }),
});

export default computeNutritionTargets;
