import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BOOKING_TYPE_LABEL } from "@/lib/booking-status";
import { formatInZone } from "@/lib/time";
import { requireAccount } from "@/server/auth/guard";
import { listMyBookings } from "@/server/services/bookings";
import AccountShell, { Loading } from "../AccountShell";

export const metadata: Metadata = { title: "My bookings", robots: { index: false, follow: false } };

async function Bookings({ searchParams }: { searchParams: PageProps<"/account/bookings">["searchParams"] }) {
  const user = await requireAccount("/account/bookings");
  const raw = Number((await searchParams).page);
  const page = Number.isInteger(raw) && raw >= 1 && raw <= 1000 ? raw : 1;
  const r = await listMyBookings(String(user._id), page);
  if (r.total === 0) {
    return (
      <div className="panel px-6 py-12 text-center">
        <p className="text-lg font-semibold">No bookings yet</p>
        <p className="mt-2 text-sm text-muted">Book a pooja at a temple, or ask for a Pandit at home or online.</p>
        <Link href="/book-a-pooja" className="btn-primary mt-5">Book a pooja</Link>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div className="panel overflow-x-auto p-0">
        <table className="data-table">
          <caption className="sr-only">Your bookings, newest first</caption>
          <thead><tr><th scope="col">Booking</th><th scope="col">Pooja</th><th scope="col">When (local time)</th><th scope="col">Status</th></tr></thead>
          <tbody>
            {r.items.map((b) => (
              <tr key={b.id}>
                <td><Link href={`/account/bookings/${b.id}`} className="font-medium hover:text-primary">{b.reference}</Link></td>
                <td>{b.serviceName}<span className="block text-xs text-muted">{b.templeName || BOOKING_TYPE_LABEL[b.type]}</span></td>
                <td className="whitespace-nowrap">{formatInZone(b.startsAt, b.timezone)}</td>
                <td>{b.statusLabel}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {r.pages > 1 && (
        <nav aria-label="Pagination" className="flex items-center justify-between text-sm">
          <p className="text-muted">Page {r.page} of {r.pages}</p>
          <div className="flex gap-2">
            {r.page > 1 && <Link className="btn-outline btn-sm" href={`/account/bookings?page=${r.page - 1}`}>Previous</Link>}
            {r.page < r.pages && <Link className="btn-outline btn-sm" href={`/account/bookings?page=${r.page + 1}`}>Next</Link>}
          </div>
        </nav>
      )}
    </div>
  );
}

export default function BookingsPage({ searchParams }: PageProps<"/account/bookings">) {
  return <AccountShell active="bookings" title="My bookings" crumbs={[{ name: "Bookings" }]}><Suspense fallback={<Loading />}><Bookings searchParams={searchParams} /></Suspense></AccountShell>;
}
