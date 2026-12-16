import type { Metadata } from "next";
import Link from "next/link";
import EmptyState from "@/components/ui/EmptyState";
import Forbidden from "@/components/ui/Forbidden";
import PageHeader from "@/components/ui/PageHeader";
import { BOOKING_STATUS_LABEL, BOOKING_STATUSES, BOOKING_TYPE_LABEL, BOOKING_TYPES } from "@/lib/booking-status";
import { formatInZone } from "@/lib/time";
import { listBookingsSchema, type ListBookingsInput } from "@/lib/validation/bookings";
import { currentUser } from "@/server/auth/guard";
import { can } from "@/server/auth/permissions";
import { listBookingsAdmin } from "@/server/services/bookings";
import { templeOptions } from "@/server/services/temples";

export const metadata: Metadata = { title: "Bookings" };
const KEYS = ["status", "type", "temple", "q", "page"] as const;

export default async function BookingsAdmin({ searchParams }: PageProps<"/admin/bookings">) {
  const user = await currentUser();
  if (!user || !can(user.role, "bookings:read")) return <Forbidden />;
  const raw = await searchParams;
  const picked: Record<string, unknown> = {};
  for (const k of KEYS) {
    const r = listBookingsSchema.shape[k].safeParse(typeof raw[k] === "string" && raw[k] ? raw[k] : undefined);
    if (r.success) picked[k] = r.data;
  }
  const q = listBookingsSchema.parse(picked);
  const [r, temples] = await Promise.all([listBookingsAdmin(user, q), templeOptions(user)]);
  const href = (over: Partial<ListBookingsInput>) => {
    const p = new URLSearchParams();
    const m = { ...q, ...over };
    for (const k of KEYS) if (m[k] && !(k === "page" && m.page === 1)) p.set(k, String(m[k]));
    return `/admin/bookings?${p}`;
  };
  const filtered = !!(q.status || q.type || q.temple || q.q);
  return (
    <>
      <PageHeader title="Bookings" description="Temple poojas and Pandit requests, soonest first. Times are in each booking's own time zone." />
      <form method="get" role="search" className="mb-4 flex flex-wrap items-end gap-3">
        <div><label htmlFor="q" className="label">Reference or email</label><input id="q" name="q" defaultValue={q.q} className="input" placeholder="BK-2612-…" /></div>
        <div><label htmlFor="status" className="label">Status</label><select id="status" name="status" defaultValue={q.status ?? ""} className="input"><option value="">All</option>{BOOKING_STATUSES.map((s) => <option key={s} value={s}>{BOOKING_STATUS_LABEL[s]}</option>)}</select></div>
        <div><label htmlFor="type" className="label">Type</label><select id="type" name="type" defaultValue={q.type ?? ""} className="input"><option value="">All</option>{BOOKING_TYPES.map((t) => <option key={t} value={t}>{BOOKING_TYPE_LABEL[t]}</option>)}</select></div>
        {temples.length > 1 && <div><label htmlFor="temple" className="label">Temple</label><select id="temple" name="temple" defaultValue={q.temple ?? ""} className="input"><option value="">All</option>{temples.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>}
        <button type="submit" className="btn-outline h-10">Filter</button>
        {filtered && <Link href="/admin/bookings" className="btn-ghost h-10">Clear</Link>}
      </form>
      <div className="card overflow-x-auto p-0">
        {r.items.length === 0 ? <EmptyState title={filtered ? "No bookings match" : "No bookings yet"} /> : (
          <table className="data-table">
            <caption className="sr-only">Bookings</caption>
            <thead><tr><th scope="col">Booking</th><th scope="col">Pooja</th><th scope="col">When</th><th scope="col">Customer</th><th scope="col">Status</th></tr></thead>
            <tbody>{r.items.map((b) => (
              <tr key={b.id}>
                <td className="font-medium"><Link href={`/admin/bookings/${b.id}`} className="hover:text-primary">{b.reference}</Link><span className="block text-xs font-normal text-muted">{BOOKING_TYPE_LABEL[b.type]}</span></td>
                <td>{b.serviceName}<span className="block text-xs text-muted">{b.templeName || b.providerName || "Pandit not assigned"}</span></td>
                <td className="whitespace-nowrap">{formatInZone(b.startsAt, b.timezone)}</td>
                <td>{b.contact.name}</td>
                <td><span className={b.status === "pending_confirmation" || b.status === "reschedule_requested" || b.status === "refund_pending" || b.status === "disputed" ? "badge-primary" : "badge-muted"}>{b.statusLabel}</span></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {r.pages > 1 && (
        <nav aria-label="Pagination" className="mt-4 flex items-center justify-between text-sm">
          <p className="text-muted">Page {r.page} of {r.pages} · {r.total} bookings</p>
          <div className="flex gap-2">{r.page > 1 && <Link className="btn-outline btn-sm" href={href({ page: r.page - 1 })}>Previous</Link>}{r.page < r.pages && <Link className="btn-outline btn-sm" href={href({ page: r.page + 1 })}>Next</Link>}</div>
        </nav>
      )}
    </>
  );
}
