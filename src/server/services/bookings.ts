import crypto from "node:crypto";
import mongoose, { type ClientSession } from "mongoose";
import { ApiError } from "../api";
import { can } from "../auth/permissions";
import { assertTempleAccess, templeFilter, type ScopedUser } from "../auth/scope";
import { connectDB } from "../db";
import { Booking, BookingDetails, type BookingDetailsDoc, type BookingDoc } from "../models/Booking";
import { PUBLIC_PANDIT, Pandit } from "../models/Pandit";
import { PUBLIC_TEMPLE, Temple } from "../models/Temple";
import { TempleService, TempleSlot } from "../models/TempleService";
import { dupKey, escapeRegex, isId, iso } from "../utils";
import { defer } from "./notifications";
import { notifyBookingCreated, notifyBookingUpdate } from "./booking-notifications";
import { nextNumber } from "./sequence";
import { recordLedger } from "./ledger";
import { BOOKING_PAY_HOLD_MS, markEventOnce, payProblem, refundBookingOnRazorpay } from "./booking-payments";
import { razorpayEnabled } from "../payments/razorpay";
import { isTempleScoped } from "@/lib/roles";
import {
  BOOKING_STATUS_LABEL, isActiveBooking, nextStatus, staffActionsFor, type BookingPaymentStatus, type BookingStatus, type CustomerAction, type StaffAction,
} from "@/lib/booking-status";
import { addressLines, type Address } from "@/lib/address";
import { panditServiceLabel } from "@/lib/validation/pandits";
import { zonedToUtc } from "@/lib/time";
import { MAX_ADVANCE_DAYS } from "@/lib/slots";
import type { DevoteeField } from "@/lib/validation/temples";
import type { ListBookingsInput, PanditRequestInput, StaffBookingAction, TempleBookingInput } from "@/lib/validation/bookings";

type Customer = { _id: unknown; name: string; email: string };
type Staff = ScopedUser & { _id: unknown; name: string };
const NOT_FOUND = () => new ApiError("NOT_FOUND", "Booking not found");
const actorOf = (u: { _id: unknown; name: string }) => ({ id: new mongoose.Types.ObjectId(String(u._id)), name: u.name });
const SYSTEM = { id: null, name: "System" };

export type BookingResult = { id: string; reference: string; status: BookingStatus; created: boolean };

/** Bound to the customer so a key cannot be replayed by, or into, another account. */
const hashOf = (input: unknown, userId: string) => crypto.createHash("sha256").update(JSON.stringify([input, userId])).digest("hex");

async function replay(key: string, hash: string): Promise<BookingResult | null> {
  const b = await Booking.findOne({ idempotencyKey: key }).select("reference status requestHash").lean();
  if (!b) return null;
  if (b.requestHash !== hash) throw new ApiError("CONFLICT", "This Idempotency-Key was already used for a different booking. Generate a new key for a new booking.");
  return { id: String(b._id), reference: b.reference, status: b.status, created: false };
}

/** Keep only the devotee details this service asks for (PRD §6.4 step 6: collect only what the ritual needs). */
export function devoteeDetails(input: Pick<TempleBookingInput, "devotees" | "sankalpa" | "attendees">, required: readonly DevoteeField[]) {
  const need = new Set(required);
  const fields: Record<string, string> = {};
  const devotees = input.devotees.map((d) => ({
    name: d.name, gotra: need.has("gotra") ? d.gotra : "", nakshatra: need.has("nakshatra") ? d.nakshatra : "", rashi: need.has("rashi") ? d.rashi : "",
    dateOfBirth: need.has("dateOfBirth") ? d.dateOfBirth : "",
  }));
  for (const f of ["gotra", "nakshatra", "rashi", "dateOfBirth"] as const) if (need.has(f) && !devotees[0][f]) fields[`devotees.0.${f}`] = "Required for this pooja";
  if (need.has("sankalpa") && !input.sankalpa) fields.sankalpa = "Required for this pooja";
  if (need.has("attendees") && input.attendees == null) fields.attendees = "Required for this pooja";
  if (Object.keys(fields).length) throw new ApiError("VALIDATION_ERROR", "Please fill in the details this pooja needs.", fields);
  return { devotees, sankalpa: need.has("sankalpa") ? input.sankalpa : "", attendees: need.has("attendees") ? input.attendees : null };
}

/** Price for the booking (minor units) or null when the temple quotes later. */
export function bookingAmount(s: { pricingModel: string; price: number }, offering: number | null) {
  if (s.pricingModel === "quote") return null;
  if (s.pricingModel === "donation") {
    if (offering == null || offering < s.price) throw new ApiError("VALIDATION_ERROR", "Enter your offering amount", { offering: s.price > 0 ? "At least the minimum offering" : "Enter an amount" });
    return offering;
  }
  return s.price;
}
const paymentOf = (amount: number | null): BookingPaymentStatus => (amount ? "unpaid" : "not_required");

/**
 * Book a temple pooja (PRD §6.4, §15.1). In ONE transaction: take a place in the slot with a guarded increment
 * (`reserved + 1 <= capacity`, so two customers can never both get the last place, §21.1 #7) and create the booking
 * and its private details. A retry with the same Idempotency-Key returns the first booking without reserving again.
 */
export async function createTempleBooking(user: Customer, input: TempleBookingInput, key: string, now = new Date()): Promise<BookingResult> {
  await connectDB();
  const userId = String(user._id);
  const hash = hashOf(input, userId);
  const prior = await replay(key, hash);
  if (prior) return prior;

  const service = await TempleService.findOne({ _id: input.serviceId, isActive: true }).lean();
  const temple = service ? await Temple.findOne({ _id: service.temple, ...PUBLIC_TEMPLE, bookingEnabled: true }).lean() : null;
  if (!service || !temple) throw new ApiError("NOT_FOUND", "This pooja is not available for booking");
  const slot = await TempleSlot.findOne({ _id: input.slotId, service: service._id }).lean();
  if (!slot || slot.blocked || slot.startsAt.getTime() < now.getTime() + service.leadTimeHours * 3600_000 || slot.startsAt.getTime() > now.getTime() + (MAX_ADVANCE_DAYS + 1) * 86_400_000) {
    throw new ApiError("CONFLICT", "That time is no longer available. Please choose another.", { slotId: "No longer available" });
  }
  const details = devoteeDetails(input, service.requiredFields);
  const amount = bookingAmount(service, input.offering);
  const confirmed: BookingStatus = service.confirmationMode === "instant" ? "confirmed" : "pending_confirmation";
  // Online payment required (and possible): hold the place in `pending_payment` until paid (PRD §6.6).
  const holdForPayment = service.onlinePayment === "required" && !!amount && razorpayEnabled();
  const status: BookingStatus = holdForPayment ? "pending_payment" : confirmed;
  const reference = await nextNumber("BK", "booking", now);

  const session = await mongoose.startSession();
  try {
    let result!: BookingResult;
    await session.withTransaction(async () => {
      const again = await Booking.findOne({ idempotencyKey: key }).session(session).select("reference status requestHash").lean();
      if (again) { result = { id: String(again._id), reference: again.reference, status: again.status, created: false }; return; }
      const took = await TempleSlot.updateOne(
        { _id: slot._id, blocked: false, $expr: { $lt: ["$reserved", "$capacity"] } }, { $inc: { reserved: 1 } }, { session },
      );
      if (took.modifiedCount === 0) throw new ApiError("CONFLICT", "That time just filled up. Please choose another.", { slotId: "Fully booked" });
      const [b] = await Booking.create([{
        reference, type: "temple", status, idempotencyKey: key, requestHash: hash, user: new mongoose.Types.ObjectId(userId),
        contact: { name: input.contact.name, email: user.email, phone: input.contact.phone },
        temple: temple._id, service: service._id, slot: slot._id, templeName: temple.name, serviceName: service.name,
        startsAt: slot.startsAt, timezone: temple.timezone, durationMinutes: service.durationMinutes,
        pricingModel: service.pricingModel, amount, currency: service.currency, payment: { status: paymentOf(amount), paidAt: null, refundedAt: null, ...(holdForPayment ? { payBy: new Date(now.getTime() + BOOKING_PAY_HOLD_MS), confirmTo: confirmed } : {}) },
        history: [{ from: null, to: status, action: "created", note: status === "confirmed" ? "Booked and confirmed" : status === "pending_payment" ? "Place held for 30 minutes for online payment" : "Booking requested", by: SYSTEM, at: now }],
      }], { session });
      await BookingDetails.create([{ booking: b._id, ...details, instructions: input.instructions, language: service.language, venue: null, meeting: "" }], { session });
      result = { id: String(b._id), reference, status, created: true };
    });
    if (result.created) defer(() => notifyBookingCreated(result.id));
    return result;
  } catch (e) {
    if (dupKey(e)) { const won = await replay(key, hash); if (won) return won; }
    throw e;
  } finally {
    await session.endSession();
  }
}

/** Ask for a Pandit at home / a venue or online (PRD §10.3). Starts as a request; operations assign and confirm. */
export async function createPanditRequest(user: Customer, input: PanditRequestInput, key: string, now = new Date()): Promise<BookingResult> {
  await connectDB();
  const userId = String(user._id);
  const hash = hashOf(input, userId);
  const prior = await replay(key, hash);
  if (prior) return prior;
  const startsAt = zonedToUtc(input.day, input.time, input.timezone);
  if (startsAt.getTime() < now.getTime() + 24 * 3600_000) throw new ApiError("VALIDATION_ERROR", "Please choose a time at least 24 hours from now.", { day: "At least 24 hours ahead" });
  if (startsAt.getTime() > now.getTime() + 180 * 24 * 3600_000) throw new ApiError("VALIDATION_ERROR", "Please choose a date within the next 6 months.", { day: "Within 6 months" });
  let preferred = "";
  if (input.panditId) {
    const p = await Pandit.findOne({ _id: input.panditId, ...PUBLIC_PANDIT }).select("name").lean();
    if (!p) throw new ApiError("VALIDATION_ERROR", "That Pandit is not available", { panditId: "Not available" });
    preferred = `Preferred Pandit: ${p.name}`;
  }
  const reference = await nextNumber("BK", "booking", now);
  try {
    const b = await Booking.create({
      reference, type: input.type, status: "pending_confirmation", idempotencyKey: key, requestHash: hash, user: new mongoose.Types.ObjectId(userId),
      contact: { name: input.contact.name, email: user.email, phone: input.contact.phone },
      serviceName: panditServiceLabel(input.category), category: input.category, startsAt, timezone: input.timezone,
      pricingModel: "quote", amount: null, currency: "INR", payment: { status: "not_required", paidAt: null, refundedAt: null },
      history: [{ from: null, to: "pending_confirmation", action: "created", note: ["Pandit requested", preferred].filter(Boolean).join(". "), by: SYSTEM, at: now }],
    });
    try {
      await BookingDetails.create({
        booking: b._id, devotees: input.devotees, sankalpa: input.sankalpa, attendees: null, instructions: input.instructions, language: input.language,
        venue: input.type === "home" ? input.venue : null, meeting: input.type === "online" ? input.meeting : "",
      });
    } catch (e) {
      await Booking.deleteOne({ _id: b._id }); // no transaction needed for two documents: undo the first if the second fails
      throw e;
    }
    defer(() => notifyBookingCreated(String(b._id)));
    return { id: String(b._id), reference, status: b.status, created: true };
  } catch (e) {
    if (dupKey(e)) { const won = await replay(key, hash); if (won) return won; }
    throw e;
  }
}

// ---------- views ----------
export type BookingView = {
  id: string; reference: string; type: BookingDoc["type"]; status: BookingStatus; statusLabel: string; templeName: string; serviceName: string; category: string;
  templeId: string | null; serviceId: string | null; providerName: string; startsAt: string; timezone: string; durationMinutes: number;
  pricingModel: string; amount: number | null; currency: string; payment: { status: BookingPaymentStatus; paidAt: string | null; refundedAt: string | null; method: string; payBy: string | null };
  message: string; contact: { name: string; email: string; phone: string }; createdAt: string; updatedAt: string;
  history: { from: BookingStatus | null; to: BookingStatus; action: string; note: string; by: string; at: string }[];
};
const toView = (b: BookingDoc): BookingView => ({
  id: String(b._id), reference: b.reference, type: b.type, status: b.status, statusLabel: BOOKING_STATUS_LABEL[b.status], templeName: b.templeName, serviceName: b.serviceName,
  category: b.category, templeId: b.temple ? String(b.temple) : null, serviceId: b.service ? String(b.service) : null, providerName: b.providerName,
  startsAt: b.startsAt.toISOString(), timezone: b.timezone, durationMinutes: b.durationMinutes, pricingModel: b.pricingModel, amount: b.amount ?? null, currency: b.currency,
  payment: { status: b.payment.status, paidAt: iso(b.payment.paidAt), refundedAt: iso(b.payment.refundedAt), method: b.payment.method ?? "", payBy: iso(b.payment.payBy) }, message: b.message, contact: b.contact,
  createdAt: b.createdAt.toISOString(), updatedAt: b.updatedAt.toISOString(),
  history: b.history.map((h) => ({ from: h.from, to: h.to, action: h.action, note: h.note, by: h.by.name, at: h.at.toISOString() })),
});
export type BookingDetailsView = Omit<BookingDetailsDoc, "_id" | "booking" | "venue"> & { venue: string[] | null };
const detailsView = (d: BookingDetailsDoc | null): BookingDetailsView | null => d && ({
  devotees: d.devotees, sankalpa: d.sankalpa, attendees: d.attendees ?? null, instructions: d.instructions, language: d.language, meeting: d.meeting,
  venue: d.venue ? addressLines(d.venue as Address) : null,
});

export async function listMyBookings(userId: string, page = 1, limit = 10) {
  await connectDB();
  const filter = { user: new mongoose.Types.ObjectId(userId) };
  const [rows, total] = await Promise.all([Booking.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), Booking.countDocuments(filter)]);
  return { items: rows.map(toView), total, page, pages: Math.max(1, Math.ceil(total / limit)) };
}

/** A customer's own booking with its details, plus the temple's address/contact for arrival (§6.4 step 10). */
export async function getMyBooking(userId: string, id: string) {
  if (!isId(id)) throw NOT_FOUND();
  await connectDB();
  const b = await Booking.findOne({ _id: id, user: new mongoose.Types.ObjectId(userId) }).lean();
  if (!b) throw NOT_FOUND();
  const [d, t, s] = await Promise.all([
    BookingDetails.findOne({ booking: b._id }).lean(),
    b.temple ? Temple.findById(b.temple).select("name address city region postalCode country lat lng phone email openingHours visitorInfo").lean() : null,
    b.service ? TempleService.findById(b.service).select("cancellationPolicy").lean() : null,
  ]);
  return {
    booking: toView(b), details: detailsView(d), canPayOnline: !payProblem(b),
    temple: t && { name: t.name, address: [t.address, t.city, t.region, t.postalCode].filter(Boolean).join(", "), lat: t.lat ?? null, lng: t.lng ?? null, phone: t.phone, email: t.email, visitorInfo: t.visitorInfo },
    cancellationPolicy: s?.cancellationPolicy ?? "",
  };
}

/** Staff access: temple bookings follow temple scope; home/online bookings are for unscoped operations staff only. */
function assertBookingAccess(user: ScopedUser, b: Pick<BookingDoc, "temple">, permission: "bookings:read" | "bookings:write") {
  if (b.temple) return assertTempleAccess(user, String(b.temple), permission);
  if (!can(user.role, permission)) throw new ApiError("FORBIDDEN", "Not allowed");
  if (isTempleScoped(user.role)) throw NOT_FOUND();
}

export async function listBookingsAdmin(user: ScopedUser, q: ListBookingsInput, limit = 25) {
  if (!can(user.role, "bookings:read")) throw new ApiError("FORBIDDEN", "Not allowed");
  await connectDB();
  const filter: Record<string, unknown> = { ...templeFilter(user, "temple") };
  if (q.status) filter.status = q.status;
  if (q.type) filter.type = q.type;
  if (q.temple) {
    if (isTempleScoped(user.role) && !(user.templeIds ?? []).map(String).includes(q.temple)) return { items: [], total: 0, page: 1, pages: 1 };
    filter.temple = new mongoose.Types.ObjectId(q.temple);
  }
  if (q.q) filter.$or = [{ reference: { $regex: `^${escapeRegex(q.q.toUpperCase())}` } }, { "contact.email": q.q.toLowerCase() }];
  const [rows, total] = await Promise.all([Booking.find(filter).sort({ startsAt: 1, _id: 1 }).skip((q.page - 1) * limit).limit(limit).lean(), Booking.countDocuments(filter)]);
  return { items: rows.map(toView), total, page: q.page, pages: Math.max(1, Math.ceil(total / limit)) };
}

/**
 * One booking for staff. Devotee details are field-level protected: only staff who can act on the booking
 * (bookings:write in scope) see them; read-only roles (support) see the summary.
 */
export async function getBookingAdmin(user: ScopedUser, id: string) {
  if (!isId(id)) throw NOT_FOUND();
  await connectDB();
  const b = await Booking.findById(id).lean();
  if (!b) throw NOT_FOUND();
  assertBookingAccess(user, b, "bookings:read");
  let canWrite = true;
  try { assertBookingAccess(user, b, "bookings:write"); } catch { canWrite = false; }
  const details = canWrite ? detailsView(await BookingDetails.findOne({ booking: b._id }).lean()) : null;
  const paid = b.payment.status === "paid";
  const money = can(user.role, "bookings:refund");
  return { booking: toView(b), details, canWrite, canMoney: canWrite && money, actions: canWrite ? staffActionsFor(b.status, paid).filter((x) => x !== "refund" || money) : [] };
}

// ---------- changes ----------
/** Give back a slot place (never below zero). */
const release = (slotId: mongoose.Types.ObjectId, session: ClientSession) =>
  TempleSlot.updateOne({ _id: slotId, reserved: { $gt: 0 } }, { $inc: { reserved: -1 } }, { session });

async function take(slotId: string, serviceId: mongoose.Types.ObjectId, session: ClientSession) {
  const took = await TempleSlot.updateOne({ _id: slotId, service: serviceId, blocked: false, $expr: { $lt: ["$reserved", "$capacity"] } }, { $inc: { reserved: 1 } }, { session });
  if (took.modifiedCount === 0) throw new ApiError("CONFLICT", "That time is full or closed. Choose another.", { slotId: "Not available" });
  const s = (await TempleSlot.findById(slotId).session(session).select("startsAt").lean())!;
  if (s.startsAt <= new Date()) throw new ApiError("VALIDATION_ERROR", "Choose a time in the future", { slotId: "In the past" }); // aborts the transaction
  return s;
}

/**
 * Apply a staff action (PRD §6.7): status moves follow lib/booking-status.ts; ending a booking releases its slot; a
 * reschedule moves the reservation to the new slot in the same transaction. Optimistic concurrency on `updatedAt`.
 */
export async function applyStaffAction(user: Staff, id: string, a: StaffBookingAction) {
  if (!isId(id)) throw NOT_FOUND();
  await connectDB();
  const cur = await Booking.findById(id).lean();
  if (!cur) throw NOT_FOUND();
  assertBookingAccess(user, cur, "bookings:write");
  const now = new Date();
  const paid = cur.payment.status === "paid";
  const set: Record<string, unknown> = {};
  let to: BookingStatus = cur.status;
  let releaseSlot = false;
  let newSlot: string | null = null;

  switch (a.action) {
    case "message":
      if (!a.note) throw new ApiError("VALIDATION_ERROR", "Write a message", { note: "Required" });
      set.message = a.note;
      break;
    case "assign": {
      if (cur.type === "temple") throw new ApiError("VALIDATION_ERROR", "Temple bookings are served by the temple");
      if (!isActiveBooking(cur.status)) throw new ApiError("CONFLICT", "This booking is closed");
      const p = a.providerId ? await Pandit.findOne({ _id: a.providerId, ...PUBLIC_PANDIT }).select("name").lean() : null;
      if (!p) throw new ApiError("VALIDATION_ERROR", "Choose a verified, active Pandit", { providerId: "Choose a Pandit" });
      set.provider = p._id; set.providerName = p.name;
      break;
    }
    case "mark_paid":
      if (!can(user.role, "bookings:refund")) throw new ApiError("FORBIDDEN", "Not allowed");
      if (cur.payment.status !== "unpaid") throw new ApiError("CONFLICT", "There is no unpaid amount on this booking");
      if (!isActiveBooking(cur.status) && cur.status !== "completed") throw new ApiError("CONFLICT", "This booking is closed");
      set["payment.status"] = "paid"; set["payment.paidAt"] = now; set["payment.method"] = "offline";
      break;
    default: {
      const action = a.action as StaffAction;
      if (action === "refund" && !can(user.role, "bookings:refund")) throw new ApiError("FORBIDDEN", "Not allowed");
      const next = nextStatus(action, cur.status, paid, "staff");
      if (!next) throw new ApiError("CONFLICT", `This booking cannot be changed that way while it is ${BOOKING_STATUS_LABEL[cur.status].toLowerCase()}.`);
      to = next;
      if (action === "confirm") {
        if (cur.type !== "temple" && !cur.provider) throw new ApiError("VALIDATION_ERROR", "Assign a Pandit before confirming", { providerId: "Required" });
        if (a.amount != null && cur.type !== "temple") {
          if (cur.payment.status === "paid") throw new ApiError("CONFLICT", "This booking is already paid; its price can no longer change.");
          set.amount = a.amount; set["payment.status"] = paymentOf(a.amount);
        }
      }
      if (action === "reschedule") {
        if (cur.type === "temple") {
          if (!a.slotId || a.slotId === String(cur.slot)) throw new ApiError("VALIDATION_ERROR", "Choose the new time", { slotId: "Required" });
          newSlot = a.slotId;
        } else {
          if (!a.day || !a.time) throw new ApiError("VALIDATION_ERROR", "Choose the new date and time", { day: "Required" });
          const at = zonedToUtc(a.day, a.time, cur.timezone);
          if (at <= now) throw new ApiError("VALIDATION_ERROR", "Choose a time in the future", { day: "In the past" });
          set.startsAt = at;
        }
      }
      if (action === "complete" && cur.startsAt > now) throw new ApiError("CONFLICT", "A booking can be completed only after its start time.");
      if (action === "refund") { set["payment.status"] = "refunded"; set["payment.refundedAt"] = now; }
      releaseSlot = !!cur.slot && isActiveBooking(cur.status) && !isActiveBooking(to);
    }
  }
  if (a.note && a.action !== "message") set.message = a.note;
  set.status = to;
  const entry = { from: cur.status, to, action: a.action, note: a.note, by: actorOf(user), at: now };
  // Money first: a Razorpay-paid booking is refunded through Razorpay before the refund is recorded (§14.1).
  const rzpRefund = a.action === "refund" ? await refundBookingOnRazorpay(cur) : null;
  const ledger = (type: "charge" | "refund", s: ClientSession) => recordLedger({
    kind: "booking", refId: cur._id, refNumber: cur.reference, type, provider: type === "refund" && rzpRefund ? "razorpay" : cur.payment.method === "razorpay" ? "razorpay" : "offline",
    method: cur.payment.method || "offline", providerRef: rzpRefund, amount: cur.amount ?? 0, currency: cur.currency, note: a.note, actor: { id: String(user._id), name: user.name },
  }, s);

  const session = await mongoose.startSession();
  let updated = null as BookingDoc | null;
  try {
    await session.withTransaction(async () => {
      if (newSlot) {
        const s = await take(newSlot, cur.service!, session);
        set.slot = new mongoose.Types.ObjectId(newSlot); set.startsAt = s.startsAt;
      }
      updated = await Booking.findOneAndUpdate({ _id: id, status: cur.status, updatedAt: new Date(a.baseUpdatedAt) }, { $set: set, $push: { history: entry } }, { session, returnDocument: "after" }).lean();
      if (!updated) throw new ApiError("CONFLICT", "This booking was changed by someone else. Reload and try again.");
      if (cur.slot && (newSlot || releaseSlot)) await release(cur.slot, session);
      if (a.action === "mark_paid") await ledger("charge", session);
      if (a.action === "refund" && (cur.amount ?? 0) > 0) {
        if (rzpRefund) await markEventOnce(`razorpay:${rzpRefund}`, "payment.refunded", session); // its webhook is then a duplicate
        await ledger("refund", session);
      }
    });
  } finally {
    await session.endSession();
  }
  if (a.action !== "assign" && a.action !== "mark_paid") defer(() => notifyBookingUpdate(id, a.note));
  return toView(updated!);
}

/** Customer: cancel, or accept a new time the temple proposed. Cancelling frees the place at once. */
export async function applyCustomerAction(userId: string, id: string, action: CustomerAction, note: string) {
  if (!isId(id)) throw NOT_FOUND();
  await connectDB();
  const cur = await Booking.findOne({ _id: id, user: new mongoose.Types.ObjectId(userId) }).lean();
  if (!cur) throw NOT_FOUND();
  const to = nextStatus(action, cur.status, cur.payment.status === "paid", "customer");
  if (!to) throw new ApiError("CONFLICT", `This booking can no longer be ${action === "cancel" ? "cancelled" : "changed"} online. Please contact us.`);
  if (action === "cancel" && cur.startsAt <= new Date()) throw new ApiError("CONFLICT", "This booking has already started. Please contact us.");
  const resolved: BookingStatus = action === "accept_reschedule" && cur.type !== "temple" && !cur.provider ? "pending_confirmation" : to; // no Pandit yet: back to operations, not confirmed
  const entry = { from: cur.status, to: resolved, action, note: note || (action === "cancel" ? "Cancelled by customer" : "New time accepted"), by: { id: cur.user, name: cur.contact.name }, at: new Date() };
  const session = await mongoose.startSession();
  let updated = null as BookingDoc | null;
  try {
    await session.withTransaction(async () => {
      updated = await Booking.findOneAndUpdate({ _id: id, status: cur.status }, { $set: { status: resolved }, $push: { history: entry } }, { session, returnDocument: "after" }).lean();
      if (!updated) throw new ApiError("CONFLICT", "This booking just changed. Reload and try again.");
      if (cur.slot && !isActiveBooking(resolved)) await release(cur.slot, session);
    });
  } finally {
    await session.endSession();
  }
  defer(() => notifyBookingUpdate(id, ""));
  return toView(updated!);
}

/** Verified, active Pandits for the assign list, those covering the booking's service first. */
export async function panditOptions(category: string) {
  await connectDB();
  const rows = await Pandit.find(PUBLIC_PANDIT).select("name services coverage.cities").sort({ name: 1 }).limit(500).lean();
  return rows.map((p) => ({ id: String(p._id), name: p.name, covers: p.services.includes(category), cities: p.coverage?.cities ?? [] }))
    .sort((x, y) => Number(y.covers) - Number(x.covers));
}
