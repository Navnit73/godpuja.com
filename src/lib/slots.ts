// Shared (client + server safe). Temple service schedules -> daily slots, PRD v1.1 §6.3 (daily slots, capacity per slot,
// blackout dates, festival exceptions). Times are wall-clock in the temple's IANA time zone; see lib/time.ts.

export type WeeklyRule = { day: number; times: string[] }; // day: 0 = Sunday … 6 = Saturday
/** One calendar day that differs from the weekly pattern: `closed` = blackout; otherwise `times` replace the day's times. */
export type ScheduleException = { date: string; closed: boolean; times: string[]; capacity: number | null; note: string };
export type Schedule = { weekly: WeeklyRule[]; capacity: number; exceptions: ScheduleException[] };

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
/** How far ahead customers can book. */
export const MAX_ADVANCE_DAYS = 90;

/** Weekday of a "YYYY-MM-DD" calendar date (no time zone involved: it is already the local date). */
export const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

/** The slots a schedule offers on a local calendar day, sorted, de-duplicated. Empty on blackout days. */
export function slotsForDay(s: Schedule, day: string): { time: string; capacity: number }[] {
  const ex = s.exceptions.find((e) => e.date === day);
  if (ex?.closed) return [];
  const times = ex ? ex.times : s.weekly.filter((w) => w.day === weekdayOf(day)).flatMap((w) => w.times);
  const capacity = ex?.capacity ?? s.capacity;
  return [...new Set(times)].sort().map((time) => ({ time, capacity }));
}
