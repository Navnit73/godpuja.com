import mongoose, { type ClientSession } from "mongoose";
import { ApiError } from "../api";
import { connectDB } from "../db";
import { Booking, type BookingDoc } from "../models/Booking";
import { WebhookEvent } from "../models/WebhookEvent";
import { TempleSlot } from "../models/TempleService";
import {
  captureRazorpayPayment, checkoutSignatureValid, createRazorpayOrder, fetchRazorpayOrderPayments, fetchRazorpayPayment, razorpayKeys, refundRazorpayPayment, type RzpPayment,
} from "../payments/razorpay";
import { isId } from "../utils";
import { recordLedger } from "./ledger";
import { defer, siteName } from "./notifications";
import { notifyBookingUpdate } from "./booking-notifications";
import { isActiveBooking, type BookingStatus } from "@/lib/booking-status";
import type { CheckoutParams } from "./razorpay-payments";

/** A booking that must be paid online holds its place this long (PRD §6.6 "Pending Payment"). */
export const BOOKING_PAY_HOLD_MS = 30 * 60_000;
const WEBHOOK = { id: null, name: "Razorpay" };
const dup = (e: unknown) => (e as { code?: number })?.code === 11000;

/**
 * Mark an event processed inside the caller's transaction; false if it was already processed (duplicate delivery).
 * Checked first rather than caught: a duplicate-key error aborts the server-side transaction, so it must propagate
 * (two simultaneous deliveries: the loser's transaction fails with E11000 and `inTx` treats it as already done).
 */
async function once(eventId: string, type: string, session: ClientSession) {
  if (await WebhookEvent.exists({ provider: "generic", eventId }).session(session)) return false;
  await WebhookEvent.create([{ provider: "generic", eventId, type }], { session });
  return true;
}
async function inTx<T>(fn: (s: ClientSession) => Promise<T>): Promise<T> {
  const s = await mongoose.startSession();
  try { let out!: T; await s.withTransaction(async () => { out = await fn(s); }); return out; }
  catch (e) { if (dup(e)) return undefined as T; throw e; } // a concurrent delivery of the same event committed first
  finally { await s.endSession(); }
}

/** Can this booking be paid online right now? Null if yes, else the reason. */
export function payProblem(b: Pick<BookingDoc, "status" | "amount" | "payment">, now = new Date()): string | null {
  if (!razorpayKeys()) return "Online payment is not available right now.";
  if (b.payment.status !== "unpaid" || !b.amount) return "This booking has nothing to pay.";
  if (!isActiveBooking(b.status)) return "This booking is closed.";
  if (b.status === "pending_payment" && b.payment.payBy && b.payment.payBy <= now) return "The time to pay for this booking has run out.";
  return null;
}

async function ownBooking(userId: string, id: string) {
  if (!isId(id) || !isId(userId)) throw new ApiError("NOT_FOUND", "Booking not found");
  await connectDB();
  const b = await Booking.findOne({ _id: id, user: new mongoose.Types.ObjectId(userId) }).lean();
  if (!b) throw new ApiError("NOT_FOUND", "Booking not found");
  return b;
}

/** Razorpay Checkout options for the customer's own unpaid booking. A new Razorpay order is made if the price changed. */
export async function bookingCheckoutParams(userId: string, id: string, now = new Date()): Promise<CheckoutParams> {
  const b = await ownBooking(userId, id);
  const problem = payProblem(b, now);
  if (problem) throw new ApiError("CONFLICT", problem);
  let rzpOrder = b.payment.providerOrderId;
  if (!rzpOrder || b.payment.providerOrderAmount !== b.amount) {
    rzpOrder = (await createRazorpayOrder({ amount: b.amount!, currency: b.currency, receipt: b.reference, notes: { kind: "booking", reference: b.reference } })).id;
    await Booking.updateOne({ _id: b._id, "payment.status": "unpaid" }, { $set: { "payment.providerOrderId": rzpOrder, "payment.providerOrderAmount": b.amount } }, { timestamps: false });
  }
  const left = b.status === "pending_payment" && b.payment.payBy ? b.payment.payBy.getTime() - now.getTime() : 15 * 60_000;
  return {
    keyId: razorpayKeys()!.keyId, razorpayOrderId: rzpOrder, amount: b.amount!, currency: b.currency, orderNumber: b.reference, name: await siteName(),
    email: b.contact.email, phone: b.contact.phone, customerName: b.contact.name, timeoutSeconds: Math.max(60, Math.floor(left / 1000)),
  };
}

/** The Checkout success handler for a booking, verified (signature + Razorpay's record) before anything is recorded. */
export async function confirmBookingCheckout(userId: string, id: string, r: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) {
  const b = await ownBooking(userId, id);
  if (!b.payment.providerOrderId || b.payment.providerOrderId !== r.razorpay_order_id) throw new ApiError("VALIDATION_ERROR", "This payment is for a different booking");
  if (!checkoutSignatureValid(r.razorpay_order_id, r.razorpay_payment_id, r.razorpay_signature)) throw new ApiError("VALIDATION_ERROR", "The payment could not be verified");
  const p = await fetchRazorpayPayment(r.razorpay_payment_id);
  if (p.order_id !== b.payment.providerOrderId) throw new ApiError("VALIDATION_ERROR", "This payment is for a different booking");
  const paid = await settleBookingPayment(p);
  return { paid, status: (await Booking.findById(b._id).select("status").lean())!.status };
}

/**
 * Record a captured Razorpay payment on its booking, once (event id shared by the browser and the webhook). A
 * `pending_payment` booking moves on to its `confirmTo` status; money arriving for a booking that has since closed
 * moves it to `refund_pending` so staff refund it.
 */
export async function settleBookingPayment(p: RzpPayment, now = new Date()): Promise<boolean> {
  if (p.status === "authorized") p = await captureRazorpayPayment(p.id, p.amount, p.currency);
  if (p.status !== "captured") return false;
  await connectDB();
  const b = await Booking.findOne({ "payment.providerOrderId": p.order_id }).lean();
  if (!b) throw new ApiError("NOT_FOUND", "Booking not found");
  if (p.amount !== b.payment.providerOrderAmount || p.currency !== b.currency) throw new ApiError("VALIDATION_ERROR", "Amount does not match the booking", { amount: "Mismatch" });
  let moved: BookingStatus | null = null;
  await inTx(async (session) => {
    moved = null;
    if (!(await once(`razorpay:${p.id}:captured`, "payment.succeeded", session))) return;
    const cur = (await Booking.findById(b._id).session(session).lean())!;
    const to: BookingStatus = cur.status === "pending_payment" ? (cur.payment.confirmTo ?? "pending_confirmation") : isActiveBooking(cur.status) || cur.status === "completed" ? cur.status : "refund_pending";
    const note = to === "refund_pending" && cur.status !== "refund_pending" ? `Paid online after the booking was ${cur.status.replace(/_/g, " ")}: refund due` : "Paid online";
    const res = await Booking.updateOne(
      { _id: b._id, "payment.status": "unpaid" },
      { $set: { status: to, "payment.status": "paid", "payment.method": "razorpay", "payment.paidAt": now, "payment.providerPaymentId": p.id }, $push: { history: { from: cur.status, to, action: "paid_online", note, by: WEBHOOK, at: now } } },
      { session },
    );
    if (!res.modifiedCount) return; // already paid by other means: nothing more to record here
    await recordLedger({ kind: "booking", refId: b._id, refNumber: b.reference, type: "charge", provider: "razorpay", method: p.method ?? "razorpay", providerRef: p.id, amount: p.amount, currency: p.currency, actor: WEBHOOK }, session);
    moved = to;
  });
  if (moved) defer(() => notifyBookingUpdate(String(b._id), moved === "refund_pending" ? "Your payment arrived after the booking had closed. It will be refunded." : "We have received your payment."));
  return true;
}

/** A failed attempt is noted; a `pending_payment` booking keeps its hold so the customer can try again. */
export async function noteBookingPaymentFailed(p: RzpPayment) {
  await connectDB();
  const b = await Booking.findOne({ "payment.providerOrderId": p.order_id }).select("_id status").lean();
  if (!b) return;
  await inTx(async (session) => {
    if (!(await once(`razorpay:${p.id}:failed`, "payment.failed", session))) return;
    await Booking.updateOne({ _id: b._id }, { $push: { history: { from: b.status, to: b.status, action: "payment_failed", note: p.error_description || "Online payment failed", by: WEBHOOK, at: new Date() } } }, { session });
  });
}

/** Refund reported by Razorpay (e.g. made in the dashboard). Ignored if this refund was already recorded. */
export async function recordBookingRefund(r: { id: string; payment_id: string; amount: number; currency: string }) {
  await connectDB();
  const b = await Booking.findOne({ "payment.providerPaymentId": r.payment_id }).lean();
  if (!b) return false;
  await inTx(async (session) => {
    if (!(await once(`razorpay:${r.id}`, "payment.refunded", session))) return;
    const at = new Date();
    const to: BookingStatus = b.status === "refund_pending" || b.status === "disputed" ? "refunded" : b.status;
    await Booking.updateOne({ _id: b._id, "payment.status": "paid" }, { $set: { status: to, "payment.status": "refunded", "payment.refundedAt": at }, $push: { history: { from: b.status, to, action: "refund", note: `Refunded through Razorpay (${r.id})`, by: WEBHOOK, at } } }, { session });
    await recordLedger({ kind: "booking", refId: b._id, refNumber: b.reference, type: "refund", provider: "razorpay", method: "razorpay", providerRef: r.id, amount: r.amount, currency: r.currency, actor: WEBHOOK }, session);
  });
  return true;
}

/** Send the money back through Razorpay before a staff "refund" is recorded. Returns the refund id to record with it. */
export async function refundBookingOnRazorpay(b: Pick<BookingDoc, "payment" | "amount" | "reference">) {
  if (b.payment.method !== "razorpay" || !b.payment.providerPaymentId || !b.amount) return null;
  return (await refundRazorpayPayment(b.payment.providerPaymentId, b.amount, { reference: b.reference })).id;
}
export const markEventOnce = once;

/**
 * Release `pending_payment` bookings whose hold ran out (slot given back, customer emailed). Razorpay is asked first,
 * so a payment whose webhook was lost is recorded instead.
 */
export async function expireUnpaidBookings(now = new Date(), limit = 25) {
  if (!razorpayKeys()) return { expired: 0, paid: 0 };
  await connectDB();
  const stale = await Booking.find({ status: "pending_payment", "payment.payBy": { $lt: now } }).select("_id slot payment.providerOrderId").limit(limit).lean();
  let expired = 0, paid = 0;
  for (const b of stale) {
    try {
      let settled = false;
      if (b.payment.providerOrderId) for (const p of await fetchRazorpayOrderPayments(b.payment.providerOrderId)) if (await settleBookingPayment(p, now)) { settled = true; break; }
      if (settled) { paid++; continue; }
      const done = await inTx(async (session) => {
        const res = await Booking.updateOne({ _id: b._id, status: "pending_payment" }, { $set: { status: "cancelled" }, $push: { history: { from: "pending_payment", to: "cancelled", action: "expired", note: "Payment was not completed in time; the place was released.", by: { id: null, name: "Payment timeout" }, at: now } } }, { session });
        if (res.modifiedCount && b.slot) await TempleSlot.updateOne({ _id: b.slot, reserved: { $gt: 0 } }, { $inc: { reserved: -1 } }, { session });
        return res.modifiedCount > 0;
      });
      if (done) { expired++; defer(() => notifyBookingUpdate(String(b._id), "The payment was not completed in time, so the booking was cancelled and the place released.")); }
    } catch (e) {
      console.error("[razorpay] could not expire booking", String(b._id), e);
    }
  }
  return { expired, paid };
}
