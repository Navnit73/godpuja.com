import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { directionsUrl } from "@/components/store/TempleBits";
import { ApiError } from "@/server/api";
import { BOOKING_PAYMENT_LABEL, BOOKING_TYPE_LABEL } from "@/lib/booking-status";
import { formatMoney } from "@/lib/money";
import { formatInZone } from "@/lib/time";
import { requireAccount } from "@/server/auth/guard";
import { getMyBooking } from "@/server/services/bookings";
import AccountShell, { Loading } from "../../AccountShell";
import BookingActions from "./BookingActions";
import PanditReviewForm from "./PanditReviewForm";

export const metadata: Metadata = { title: "Booking", robots: { index: false, follow: false } };

async function Detail({ params, searchParams }: PageProps<"/account/bookings/[id]">) {
  const { id } = await params;
  const user = await requireAccount(`/account/bookings/${id}`);
  const r = await getMyBooking(String(user._id), id).catch((e) => { if (e instanceof ApiError && e.code === "NOT_FOUND") notFound(); throw e; });
  const { booking: b, details: d, temple: t } = r;
  const isNew = (await searchParams).new === "1";
  return (
    <div className="space-y-6">
      {isNew && <p role="status" className="alert-success">{b.status === "confirmed" ? "Your booking is confirmed." : b.status === "pending_payment" ? "Your place is held. Complete the payment below to secure it." : "Your request was sent. We have emailed you a copy."}</p>}
      <section aria-labelledby="sum" className="panel p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="sum" className="font-sans text-lg font-semibold">{b.reference}</h2>
          <span className={b.status === "confirmed" || b.status === "completed" ? "badge-success" : "badge-primary"}>{b.statusLabel}</span>
        </div>
        {b.status === "pending_payment" && <p className="mt-2 text-sm">Your place is held until {b.payment.payBy ? formatInZone(b.payment.payBy, b.timezone) : "shortly"}. Pay online to keep it; otherwise it is released.</p>}
        {b.status === "pending_confirmation" && <p className="mt-2 text-sm">Not confirmed yet. {b.type === "temple" ? "The temple will accept or decline your request" : "Our team is arranging a Pandit"}; we will email you.</p>}
        {b.status === "reschedule_requested" && <p className="mt-2 text-sm">A new time has been proposed (shown below). Accept it, or cancel if it does not suit you.</p>}
        {b.message && <p className="mt-3 rounded-lg bg-sandal-100 p-3 text-sm"><span className="font-medium">Message: </span>{b.message}</p>}
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted">Pooja</dt><dd>{b.serviceName}</dd>
          <dt className="text-muted">Type</dt><dd>{BOOKING_TYPE_LABEL[b.type]}</dd>
          {b.templeName && <><dt className="text-muted">Temple</dt><dd>{b.templeName}</dd></>}
          {b.providerName && <><dt className="text-muted">Pandit</dt><dd>{b.providerName}</dd></>}
          <dt className="text-muted">When</dt><dd>{formatInZone(b.startsAt, b.timezone)}</dd>
          <dt className="text-muted">Price</dt><dd>{b.amount == null ? "To be confirmed" : formatMoney(b.amount, b.currency)}</dd>
          <dt className="text-muted">Payment</dt><dd>{BOOKING_PAYMENT_LABEL[b.payment.status]}{b.payment.status === "paid" && b.payment.method === "razorpay" ? " online" : ""}{b.payment.status === "unpaid" && !r.canPayOnline ? " — pay at the temple or as instructed" : ""}</dd>
        </dl>
        <div className="mt-4"><BookingActions id={b.id} status={b.status} policy={r.cancellationPolicy} pay={r.canPayOnline && b.amount ? { amount: b.amount, currency: b.currency } : null} /></div>
      </section>
      {t && (
        <section aria-labelledby="arr" className="panel p-5 text-sm">
          <h2 id="arr" className="mb-2 font-sans text-lg font-semibold">Getting there</h2>
          <p>{t.name}{t.address && `, ${t.address}`}</p>
          {(t.phone || t.email) && <p className="mt-1">{t.phone && <>Phone: <a className="underline" href={`tel:${t.phone.replace(/[^\d+]/g, "")}`}>{t.phone}</a></>}{t.phone && t.email && " · "}{t.email && <a className="underline" href={`mailto:${t.email}`}>{t.email}</a>}</p>}
          {t.visitorInfo && <p className="mt-2 whitespace-pre-line text-muted">{t.visitorInfo}</p>}
          <a href={directionsUrl({ name: t.name, address: t.address, city: "", lat: t.lat, lng: t.lng })} target="_blank" rel="noopener noreferrer" className="btn-outline btn-sm mt-3">Directions<span className="sr-only"> (opens Google Maps in a new tab)</span></a>
        </section>
      )}
      {b.type === "online" && d && (d.joinUrl || d.recordingUrl) && (
        <section aria-labelledby="ses" className="panel p-5 text-sm">
          <h2 id="ses" className="mb-2 font-sans text-lg font-semibold">Online session</h2>
          <p>Starts {formatInZone(b.startsAt, b.timezone)}. Join a few minutes early.</p>
          {d.sessionNote && <p className="mt-2 whitespace-pre-line">{d.sessionNote}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {d.joinUrl && ["confirmed", "reschedule_requested"].includes(b.status) && <a href={d.joinUrl} target="_blank" rel="noopener noreferrer" className="btn-primary btn-sm">Join the pooja<span className="sr-only"> (opens in a new tab)</span></a>}
            {d.recordingUrl && <a href={d.recordingUrl} target="_blank" rel="noopener noreferrer" className="btn-outline btn-sm">Watch the recording<span className="sr-only"> (opens in a new tab)</span></a>}
          </div>
        </section>
      )}
      {b.status === "completed" && b.type !== "temple" && b.providerName && (
        <section aria-labelledby="rev" className="panel p-5">
          <h2 id="rev" className="mb-2 font-sans text-lg font-semibold">Review your Pandit</h2>
          <PanditReviewForm id={b.id} pandit={b.providerName} initial={b.review} />
        </section>
      )}
      {d && (
        <section aria-labelledby="det" className="panel p-5 text-sm">
          <h2 id="det" className="mb-2 font-sans text-lg font-semibold">Your details</h2>
          <ul className="space-y-1">{d.devotees.map((v, i) => <li key={i}>{[v.name, v.gotra && `Gotra ${v.gotra}`, v.nakshatra && `Nakshatra ${v.nakshatra}`, v.rashi && `Rashi ${v.rashi}`, v.dateOfBirth && `Born ${v.dateOfBirth}`].filter(Boolean).join(" · ")}</li>)}</ul>
          {d.sankalpa && <p className="mt-2">Sankalpa: {d.sankalpa}</p>}
          {d.attendees != null && <p className="mt-1">Attending: {d.attendees}</p>}
          {d.venue && <p className="mt-2">Venue: {d.venue.join(", ")}</p>}
          {d.meeting && <p className="mt-2">Online: {d.meeting}</p>}
          {d.instructions && <p className="mt-2">Instructions: {d.instructions}</p>}
        </section>
      )}
      <section aria-labelledby="hist" className="panel p-5 text-sm">
        <h2 id="hist" className="mb-2 font-sans text-lg font-semibold">History</h2>
        <ol className="space-y-1">{[...b.history].reverse().map((h, i) => <li key={i}><span className="text-muted">{formatInZone(h.at, b.timezone)}</span> — {h.note || h.action}</li>)}</ol>
      </section>
    </div>
  );
}

export default function BookingPage(props: PageProps<"/account/bookings/[id]">) {
  return <AccountShell active="bookings" title="Booking" crumbs={[{ name: "Bookings", href: "/account/bookings" }, { name: "Booking" }]}><Suspense fallback={<Loading />}><Detail {...props} /></Suspense></AccountShell>;
}
