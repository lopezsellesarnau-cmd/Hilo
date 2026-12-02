/**
 * The weight chart draws one point per day: the last weight saved that day (the phone's day).
 * Several saves on the same day sat at almost the same x on a 3-month axis and drew a vertical line (2 Dec 2026).
 */
export function onePerDay<T extends { kg: number; at: string }>(points: T[]): T[] {
  const byDay = new Map<string, T>();
  const sorted = [...points].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  for (const p of sorted) {
    const d = new Date(p.at);
    byDay.set(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`, p);
  }
  return [...byDay.values()];
}
