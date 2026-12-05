import { t } from '@/i18n';
import { mealOf } from '@/lib/pill-times';

/**
 * Pills by time of day (Dec 2026): most grandparents take five or six together after a meal, not one an hour.
 * A group is simply a time: every pill with that time in `medications.times` is in it. One alarm per group,
 * one "taken" for the whole group. Its name comes from the time (Desayuno, Comida, Merienda, Cena, Noche).
 */

export { groupDoses, groupMeds, mealOf, USUAL_TIMES, type DoseGroup, type Meal } from '@/lib/pill-times';

/** The group's name, from its time */
export const groupName = (time: string) => t.pillGroups.meals[mealOf(time)];

/** "Sintrom, Omeprazol y Adiro" */
export const listNames = (names: string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} ${t.pillGroups.and} ${names[names.length - 1]}`;
