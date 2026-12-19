import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Forbidden from "@/components/ui/Forbidden";
import PageHeader from "@/components/ui/PageHeader";
import { ApiError } from "@/server/api";
import { assertTempleAccess } from "@/server/auth/scope";
import { currentUser } from "@/server/auth/guard";
import { can } from "@/server/auth/permissions";
import { zoneLabel } from "@/lib/time";
import { WEEKDAYS, weekdayOf } from "@/lib/slots";
import { listSlotsAdmin } from "@/server/services/temple-services";
import SlotRow from "./SlotsClient";

export const metadata: Metadata = { title: "Slots" };
const DAYS = 14;
const shift = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Slot calendar for one service, 14 days at a time, in the temple's time zone (PRD v1.1 §6.7). */
// "2026-12-17" -> "17 Dec 2026" (a calendar day, so format in UTC to avoid shifting it).
const niceDay = (d: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

export default async function SlotsPage({ params, searchParams }: PageProps<"/admin/temples/[id]/services/[sid]">) {
  const user = await currentUser();
  if (!user || !can(user.role, "temples:read")) return <Forbidden />;
  const { id, sid } = await params;
  const raw = (await searchParams).from;
  const r = await listSlotsAdmin(user, sid, typeof raw === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null, DAYS)
    .catch((e) => { if (e instanceof ApiError && e.code === "NOT_FOUND") notFound(); throw e; });
  if (r.temple.id !== id) notFound();
  const from = r.days[0];
  let canWrite = true;
  try { assertTempleAccess(user, id, "temples:write"); } catch { canWrite = false; }
  const base = `/admin/temples/${id}/services/${sid}`;
  return (
    <>
      <PageHeader title={`${r.service.name}: slots`} description={`${r.temple.name} · times in ${r.temple.timezone} (${zoneLabel(r.temple.timezone)}). Capacity can never be set below places already booked.`}
        actions={<Link href={`/admin/temples/${id}`} className="btn-outline">Back to temple</Link>} />
      <nav aria-label="Dates" className="mb-4 flex items-center justify-between text-sm">
        <Link className="btn-outline btn-sm" href={`${base}?from=${shift(from, -DAYS)}`}>Previous {DAYS} days</Link>
        <p className="text-muted">{niceDay(r.days[0])} to {niceDay(r.days[r.days.length - 1])}</p>
        <Link className="btn-outline btn-sm" href={`${base}?from=${shift(from, DAYS)}`}>Next {DAYS} days</Link>
      </nav>
      <div className="space-y-4">
        {r.days.map((d) => {
          const slots = r.slots.filter((s) => s.day === d);
          return (
            <section key={d} aria-labelledby={`d-${d}`} className="card overflow-x-auto p-0">
              <h2 id={`d-${d}`} className="px-4 pt-3 font-semibold">{WEEKDAYS[weekdayOf(d)]}, {niceDay(d)}</h2>
              {slots.length === 0 ? <p className="px-4 pb-3 text-sm text-muted">No times scheduled.</p> : (
                <table className="data-table">
                  <thead><tr><th scope="col">Time</th><th scope="col">Booked</th><th scope="col">Capacity</th><th scope="col">State</th><th scope="col"><span className="sr-only">Save</span></th></tr></thead>
                  <tbody>{slots.map((s) => <SlotRow key={s.id} slot={s} canWrite={canWrite} />)}</tbody>
                </table>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}
