import type { Dose } from './time';

/**
 * Pills by time of day, the pure part (no texts, so it can be tested with node --test): which meal a time goes
 * with, and pills or today's doses gathered into groups. Names and sentences: pill-groups.ts.
 */

export type Meal = 'breakfast' | 'lunch' | 'snack' | 'dinner' | 'night';

/** 'HH:mm' → the meal it goes with */
export function mealOf(time: string): Meal {
  const h = Number(time.slice(0, 2));
  if (h >= 5 && h < 11) return 'breakfast';
  if (h >= 11 && h < 16) return 'lunch';
  if (h >= 16 && h < 19) return 'snack';
  if (h >= 19 && h < 23) return 'dinner';
  return 'night';
}

/** The times a family picks most, offered first when adding a time */
export const USUAL_TIMES = ['09:00', '14:00', '21:00'];

type Med = { id: string; name: string; times: string[] };

/** A grandparent's pills as groups: each time with the pills taken then, in order of the day */
export function groupMeds<M extends Med>(meds: M[]): { time: string; meds: M[] }[] {
  const times = [...new Set(meds.flatMap((m) => m.times.map((x) => x.slice(0, 5))))].sort();
  return times.map((time) => ({ time, meds: meds.filter((m) => m.times.some((x) => x.slice(0, 5) === time)) }));
}

export type DoseGroup = {
  time: string;
  doses: Dose[];
  /** how many are marked taken */
  taken: number;
  /** when the last one was marked, if all are */
  takenAt: string | null;
};

/** Today's doses as groups (Hoy, Salud, her pills screen) */
export function groupDoses(doses: Dose[]): DoseGroup[] {
  const times = [...new Set(doses.map((d) => d.time))].sort();
  return times.map((time) => {
    const inGroup = doses.filter((d) => d.time === time);
    const taken = inGroup.filter((d) => d.takenAt).length;
    const last = inGroup.map((d) => d.takenAt).filter((x): x is string => Boolean(x)).sort().pop() ?? null;
    return { time, doses: inGroup, taken, takenAt: taken === inGroup.length ? last : null };
  });
}
