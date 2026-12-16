import { env } from "../env";
import { Booking, type BookingDoc } from "../models/Booking";
import { Temple } from "../models/Temple";
import { User } from "../models/User";
import * as T from "../email/templates";
import { BOOKING_STATUS_LABEL, BOOKING_TYPE_LABEL } from "@/lib/booking-status";
import { formatMoney } from "@/lib/money";
import { formatInZone } from "@/lib/time";
import { deliver, siteName } from "./notifications";

const base = () => env().SITE_URL.replace(/\/$/, "");

async function summary(b: BookingDoc): Promise<T.BookingSummary> {
  const t = b.temple ? await Temple.findById(b.temple).select("name address city region visitorInfo").lean() : null;
  return {
    reference: b.reference, what: b.serviceName, status: BOOKING_STATUS_LABEL[b.status], when: formatInZone(b.startsAt, b.timezone),
    where: t ? [t.name, t.address, t.city, t.region].filter(Boolean).join(", ") : BOOKING_TYPE_LABEL[b.type],
    amount: b.amount == null ? "Confirmed by our team" : `${formatMoney(b.amount, b.currency)}${b.payment.status === "paid" ? " (paid)" : b.status === "pending_payment" ? " (pay online within 30 minutes to keep your place)" : b.payment.status === "unpaid" ? " (pay online from your booking page, or as the temple instructs)" : ""}`,
    arrival: t?.visitorInfo ? `Before you go: ${t.visitorInfo.slice(0, 300)}` : "",
  };
}

/** Operators of the booking's temple; for home/online requests, operations staff who manage bookings. */
async function staffEmails(b: BookingDoc) {
  const filter = b.temple ? { role: "temple_operator", templeIds: b.temple } : { role: { $in: ["booking_manager", "provider_manager"] } };
  return (await User.find({ ...filter, isActive: true }).select("email").limit(50).lean()).map((u) => u.email);
}

export async function notifyBookingCreated(id: string) {
  const b = await Booking.findById(id).lean();
  if (!b) return;
  const [site, s] = await Promise.all([siteName(), summary(b)]);
  const ref = { kind: "booking", id };
  await deliver(T.bookingCreated(site, b.contact.email, s, b.status === "confirmed", `${base()}/account/bookings/${id}`), "booking.created", ref);
  for (const to of await staffEmails(b)) await deliver(T.staffNewBooking(site, to, s, `${base()}/admin/bookings/${id}`), "booking.staff_new", ref);
}

export async function notifyBookingUpdate(id: string, note: string) {
  const b = await Booking.findById(id).lean();
  if (!b) return;
  await deliver(T.bookingUpdate(await siteName(), b.contact.email, await summary(b), note, `${base()}/account/bookings/${id}`), `booking.${b.status}`, { kind: "booking", id });
}
