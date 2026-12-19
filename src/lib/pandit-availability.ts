// Shared (client + server safe). Pandit availability (PRD v1.1 §10.2, §15 Provider Availability): weekly working hours
// in the Pandit's own time zone plus "away" date ranges. No weekly hours set = hours not restricted.
import { localDay, tzOffsetMs } from "./time";
import { WEEKDAYS, weekdayOf } from "./slots";

export type WeeklyHours = { day: number; start: string; end: string }; // day: 0 = Sunday; "HH:MM" local, end > start
export type Away = { from: string; to: string; note: string }; // local "YYYY-MM-DD", inclusive
export type PanditAvailability = { timezone: string; weekly: WeeklyHours[]; away: Away[] };

const mins = (hhmm: string) => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5);

/** Why the Pandit cannot take a session at `startsAt` for `minutes`, or null when free. `clash`: another active booking overlaps. */
export function availabilityProblem(a: PanditAvailability | null | undefined, startsAt: Date, minutes: number, clash = false): string | null {
  if (clash) return "already booked at that time";
  if (!a?.timezone) return null;
  const day = localDay(startsAt, a.timezone);
  const away = a.away.find((x) => x.from <= day && day <= x.to);
  if (away) return `away ${away.from === away.to ? `on ${away.from}` : `${away.from} to ${away.to}`}${away.note ? ` (${away.note})` : ""}`;
  if (!a.weekly.length) return null;
  const local = new Date(startsAt.getTime() + tzOffsetMs(a.timezone, startsAt));
  const start = local.getUTCHours() * 60 + local.getUTCMinutes();
  const wd = weekdayOf(day);
  const today = a.weekly.filter((w) => w.day === wd);
  if (!today.length) return `does not work on ${WEEKDAYS[wd]}s`;
  // shortcut: a session must end by midnight local time; overnight ceremonies need this extended.
  if (!today.some((w) => mins(w.start) <= start && start + minutes <= mins(w.end))) return `works ${today.map((w) => `${w.start}–${w.end}`).join(", ")} on ${WEEKDAYS[wd]}s (${a.timezone})`;
  return null;
}

/** "Mon, Tue 07:00–19:00 · Sun 08:00–11:00 (Asia/Kolkata)", or "" when hours are not set. */
export function hoursSummary(a: PanditAvailability | null | undefined): string {
  if (!a?.weekly.length) return "";
  const groups = new Map<string, number[]>();
  for (const w of [...a.weekly].sort((x, y) => ((x.day + 6) % 7) - ((y.day + 6) % 7))) groups.set(`${w.start}–${w.end}`, [...(groups.get(`${w.start}–${w.end}`) ?? []), w.day]);
  return `${[...groups].map(([t, days]) => `${days.map((d) => WEEKDAYS[d].slice(0, 3)).join(", ")} ${t}`).join(" · ")} (${a.timezone})`;
}
