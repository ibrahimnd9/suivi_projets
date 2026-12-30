/**
 * Périodes du PTBA (refonte P1, arbitrage A3) : trimestres civils, T1 = janvier à mars.
 * Module partagé entre le serveur et le formulaire d'activité.
 */

export type QuarterKey = "q1" | "q2" | "q3" | "q4";

const QUARTER_KEYS: QuarterKey[] = ["q1", "q2", "q3", "q4"];

/** Date au format AAAA-MM-JJ, sans fuseau : comparaison sur le jour seul. */
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Trimestres de l'année `year` couverts par la période [start, end] (dates AAAA-MM-JJ).
 * Une activité de février à mai couvre T1 et T2.
 */
export function quartersFromDates(start: string, end: string, year: number): Record<QuarterKey, boolean> {
  const result = { q1: false, q2: false, q3: false, q4: false };
  if (!start || !end || end < start) return result;
  QUARTER_KEYS.forEach((key, index) => {
    const month = String(index * 3 + 1).padStart(2, "0");
    const quarterStart = `${year}-${month}-01`;
    const lastMonth = index * 3 + 3;
    const lastDay = new Date(Date.UTC(year, lastMonth, 0)).getUTCDate();
    const quarterEnd = `${year}-${String(lastMonth).padStart(2, "0")}-${lastDay}`;
    result[key] = start <= quarterEnd && end >= quarterStart;
  });
  return result;
}

export const quarterLabels = (q: Record<QuarterKey, boolean>) =>
  QUARTER_KEYS.filter((k) => q[k]).map((k) => `T${QUARTER_KEYS.indexOf(k) + 1}`);

/** Bornes par défaut d'un exercice : année civile. */
export const defaultYearBounds = (year: number) => ({ start: `${year}-01-01`, end: `${year}-12-31` });
