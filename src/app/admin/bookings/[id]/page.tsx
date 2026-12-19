import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Forbidden from "@/components/ui/Forbidden";
import PageHeader from "@/components/ui/PageHeader";
import { ApiError } from "@/server/api";
import { BOOKING_PAYMENT_LABEL, BOOKING_STATUS_LABEL, BOOKING_TYPE_LABEL, STAFF_ACTIONS, isActiveBooking, type BookingStatus } from "@/lib/booking-status";
import { formatMoney } from "@/lib/money";
import { formatInZone } from "@/lib/time";
import { panditServiceLabel } from "@/lib/validation/pandits";
import { currentUser } from "@/server/auth/guard";
import { can } from "@/server/auth/permissions";
import { getBookingAdmin, panditOptions } from "@/server/services/bookings";
import BookingAdminActions from "./BookingAdminActions";

export const metadata: Metadata = { title: "Booking" };

const sentence = (s: string) => { const t = s.replace(/_/g, " "); return t.charAt(0).toUpperCase() + t.slice(1); };
const statusLabel = (s: string) => BOOKING_STATUS_LABEL[s as BookingStatus] ?? sentence(s);
const actionLabel = (a: string) => (STAFF_ACTIONS as Record<string, { label: string }>)[a]?.label ?? sentence(a);

export default async function BookingAdminPage({ params }: PageProps<"/admin/bookings/[id]">) {
  const user = await currentUser();
  if (!user || !can(user.role, "bookings:read")) return <Forbidden />;
  const { id } = await params;
  const r = await getBookingAdmin(user, id).catch((e) => { if (e instanceof ApiError && e.code === "NOT_FOUND") notFound(); throw e; });
  const { booking: b, details: d } = r;
  const pandits = r.canWrite && b.type !== "temple" ? await panditOptions(b) : [];
  return (
    <>
      <PageHeader title={b.reference} description={`${b.serviceName} · ${b.statusLabel}`} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          <section aria-labelledby="sum" className="card space-y-4 p-5">
            <h2 id="sum" className="text-lg font-semibold">Booking</h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted">Type</dt><dd>{BOOKING_TYPE_LABEL[b.type]}{b.category && ` · ${panditServiceLabel(b.category)}`}</dd>
              {b.templeName && <><dt className="text-muted">Temple</dt><dd>{b.templeName}</dd></>}
              <dt className="text-muted">Pandit</dt><dd>{b.providerName || (b.type === "temple" ? "Temple staff" : "Not assigned")}</dd>
              <dt className="text-muted">When</dt><dd>{formatInZone(b.startsAt, b.timezone)} ({b.timezone})</dd>
              <dt className="text-muted">Price</dt><dd>{b.amount == null ? "To be agreed" : formatMoney(b.amount, b.currency)}</dd>
              <dt className="text-muted">Payment</dt><dd>{BOOKING_PAYMENT_LABEL[b.payment.status]}{b.payment.method === "razorpay" ? " (Razorpay)" : b.payment.method === "offline" ? " (recorded by staff)" : ""}</dd>
              <dt className="text-muted">Customer</dt><dd>{b.contact.name} · {b.contact.email} · {b.contact.phone}</dd>
              {b.message && <><dt className="text-muted">Last message</dt><dd>{b.message}</dd></>}
              {b.review && <><dt className="text-muted">Review</dt><dd>{b.review.rating}/5 · {b.review.comment} ({b.review.status === "published" ? "Published" : b.review.status === "rejected" ? "Rejected" : "Waiting for approval"})</dd></>}
            </dl>
            {r.canWrite && <BookingAdminActions id={b.id} updatedAt={b.updatedAt} type={b.type} serviceId={b.serviceId} actions={r.actions} unpaid={r.canMoney && b.payment.status === "unpaid" && (isActiveBooking(b.status) || b.status === "completed")} active={isActiveBooking(b.status)} pandits={pandits} providerId={b.providerId} paidOnline={b.payment.method === "razorpay"} session={b.type === "online" && d ? { joinUrl: d.joinUrl, recordingUrl: d.recordingUrl } : null} />}
          </section>
          <section aria-labelledby="det" className="card p-5 text-sm">
            <h2 id="det" className="mb-2 text-lg font-semibold">Devotee details</h2>
            {!d ? <p className="text-muted">Only staff who handle this booking can see the devotee details.</p> : (
              <>
                <ul className="space-y-1">{d.devotees.map((v, i) => <li key={i}>{[v.name, v.gotra && `Gotra: ${v.gotra}`, v.nakshatra && `Nakshatra: ${v.nakshatra}`, v.rashi && `Rashi: ${v.rashi}`, v.dateOfBirth && `DOB: ${v.dateOfBirth}`].filter(Boolean).join(" · ")}</li>)}</ul>
                {d.sankalpa && <p className="mt-2">Sankalpa: {d.sankalpa}</p>}
                {d.attendees != null && <p>Attending: {d.attendees}</p>}
                {d.language && <p>Language: {d.language}</p>}
                {d.venue && <p className="mt-2">Venue: {d.venue.join(", ")}</p>}
                {d.meeting && <p className="mt-2">Online: {d.meeting}</p>}
                {d.joinUrl && <p className="mt-2">Joining link: <a className="underline break-all" href={d.joinUrl} target="_blank" rel="noopener noreferrer">{d.joinUrl}</a></p>}
                {d.recordingUrl && <p>Recording: <a className="underline break-all" href={d.recordingUrl} target="_blank" rel="noopener noreferrer">{d.recordingUrl}</a></p>}
                {d.sessionNote && <p>Session note: {d.sessionNote}</p>}
                {d.instructions && <p className="mt-2">Instructions: {d.instructions}</p>}
              </>
            )}
          </section>
        </div>
        <section aria-labelledby="hist" className="card h-fit p-5 text-sm">
          <h2 id="hist" className="mb-2 text-lg font-semibold">History</h2>
          <ol className="space-y-2">{[...b.history].reverse().map((h, i) => (
            <li key={i}><span className="font-medium">{actionLabel(h.action)}</span>{h.from !== h.to && ` → ${statusLabel(h.to)}`}<span className="block text-xs text-muted">{formatInZone(h.at, b.timezone)} · {h.by}</span>{h.note && <span className="block">{h.note}</span>}</li>
          ))}</ol>
        </section>
      </div>
    </>
  );
}
