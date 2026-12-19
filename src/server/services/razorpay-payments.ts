import crypto from "node:crypto";
import mongoose from "mongoose";
import { ApiError } from "../api";
import { connectDB } from "../db";
import { Order, type Actor } from "../models/Order";
import { WebhookEvent } from "../models/WebhookEvent";
import {
  captureRazorpayPayment, checkoutSignatureValid, createRazorpayOrder, fetchRazorpayOrderPayments, fetchRazorpayPayment, razorpayKeys, refundRazorpayPayment, type RzpPayment,
} from "../payments/razorpay";
import { isId } from "../utils";
import { applyPaymentEvent } from "./payments";
import { applyRefund, changeStatus, getAdminOrder } from "./orders";
import { defer, siteName } from "./notifications";
import { sendOrderRefund } from "./order-notifications";
import { Booking } from "../models/Booking";
import { expireUnpaidBookings, noteBookingPaymentFailed, recordBookingRefund, settleBookingPayment } from "./booking-payments";

const SYSTEM: Actor = { id: null, name: "Payment timeout" };
/** An unpaid online order keeps its stock this long; Checkout itself closes 5 minutes earlier (see `timeoutSeconds`). */
export const UNPAID_HOLD_MS = 30 * 60_000;
const AWAITING = ["pending_payment", "payment_failed"] as const;
/** One event id per Razorpay payment outcome, shared by the browser confirmation and the webhook: whichever arrives second is a duplicate. */
const capturedId = (paymentId: string) => `razorpay:${paymentId}:captured`;

const safeEqual = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
async function orderByToken(id: string, token: string) {
  const notFound = new ApiError("NOT_FOUND", "Order not found");
  if (!isId(id) || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw notFound;
  await connectDB();
  const o = await Order.findById(id).select("orderNumber status createdAt email phone shippingAddress.name currency pricing.total payment accessToken").lean();
  if (!o || !safeEqual(o.accessToken, token)) throw notFound;
  return o;
}

export type CheckoutParams = { keyId: string; razorpayOrderId: string; amount: number; currency: string; orderNumber: string; name: string; email: string; phone: string; customerName: string; timeoutSeconds: number };

/**
 * What the browser needs to open Razorpay Checkout for an order that is still waiting for payment (first attempt or a
 * retry after a failure). Refused once the hold has expired: by then the stock may have gone back on sale.
 */
export async function checkoutParams(orderId: string, token: string, now = Date.now()): Promise<CheckoutParams> {
  const o = await orderByToken(orderId, token);
  if (o.payment.method !== "razorpay") throw new ApiError("CONFLICT", "This order is not paid online.");
  if (!(AWAITING as readonly string[]).includes(o.status) || !["pending", "failed"].includes(o.payment.status)) throw new ApiError("CONFLICT", "This order does not need a payment.");
  const left = o.createdAt.getTime() + UNPAID_HOLD_MS - 5 * 60_000 - now;
  if (left <= 60_000) throw new ApiError("CONFLICT", "The time to pay for this order has run out. Please place the order again.");
  let rzpOrder = o.payment.providerOrderId;
  if (!rzpOrder) { // an order placed before Razorpay was configured / created by hand
    rzpOrder = (await createRazorpayOrder({ amount: o.pricing.total, currency: o.currency ?? "INR", receipt: o.orderNumber, notes: { orderNumber: o.orderNumber } })).id;
    await Order.updateOne({ _id: o._id, "payment.providerOrderId": { $in: [null, undefined] } }, { $set: { "payment.providerOrderId": rzpOrder } });
  }
  return {
    keyId: razorpayKeys()!.keyId, razorpayOrderId: rzpOrder, amount: o.pricing.total, currency: o.currency ?? "INR", orderNumber: o.orderNumber,
    name: await siteName(), email: o.email, phone: o.phone ?? "", customerName: o.shippingAddress?.name ?? "", timeoutSeconds: Math.floor(left / 1000),
  };
}

/**
 * Record a Razorpay payment as succeeded if, and only if, Razorpay itself says it is captured for this order and amount.
 * An authorised (not yet captured) payment is captured first. Duplicate reports are ignored (shared event id).
 */
async function settle(p: RzpPayment, now = new Date()) {
  if (p.status === "authorized") p = await captureRazorpayPayment(p.id, p.amount, p.currency);
  if (p.status !== "captured") return false;
  // Found by Razorpay's order id (the order does not carry this payment id until this event is applied).
  const o = await Order.findOne({ "payment.providerOrderId": p.order_id }).select("orderNumber").lean();
  if (!o) throw new ApiError("NOT_FOUND", "Order not found");
  await applyPaymentEvent({ eventId: capturedId(p.id), type: "payment.succeeded", timestamp: now.toISOString(), orderNumber: o.orderNumber, providerPaymentId: p.id, amount: p.amount, currency: p.currency });
  return true;
}

/** The Checkout success handler's response, verified (signature + Razorpay's own record) before anything is recorded. */
export async function confirmCheckout(input: { orderId: string; token: string; razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) {
  const o = await orderByToken(input.orderId, input.token);
  if (!o.payment.providerOrderId || o.payment.providerOrderId !== input.razorpay_order_id) throw new ApiError("VALIDATION_ERROR", "This payment is for a different order");
  if (!checkoutSignatureValid(input.razorpay_order_id, input.razorpay_payment_id, input.razorpay_signature)) throw new ApiError("VALIDATION_ERROR", "The payment could not be verified");
  const p = await fetchRazorpayPayment(input.razorpay_payment_id);
  if (p.order_id !== o.payment.providerOrderId) throw new ApiError("VALIDATION_ERROR", "This payment is for a different order");
  const paid = await settle(p);
  return { paid, status: (await Order.findById(o._id).select("status").lean())!.status };
}

/** Razorpay webhook payload → order updates. Unknown events are acknowledged and ignored. */
export async function handleRazorpayEvent(body: { event?: string; payload?: { payment?: { entity?: RzpPayment }; refund?: { entity?: { id: string; payment_id: string; amount: number; currency: string } } } }) {
  const pay = body.payload?.payment?.entity;
  const now = new Date().toISOString();
  // Bookings and shop orders share the account: route by which record owns the Razorpay order / payment.
  await connectDB();
  if (pay && (await Booking.exists({ "payment.providerOrderId": pay.order_id }))) {
    if (body.event === "payment.failed") await noteBookingPaymentFailed(pay);
    else if (["payment.captured", "payment.authorized", "order.paid"].includes(body.event ?? "")) await settleBookingPayment(pay);
    return { handled: true };
  }
  const refund = body.payload?.refund?.entity;
  if (body.event === "refund.processed" && refund && (await recordBookingRefund(refund))) return { handled: true };
  try {
    switch (body.event) {
      case "payment.captured":
      case "payment.authorized":
      case "order.paid":
        if (pay) await settle(pay);
        return { handled: true };
      case "payment.failed":
        if (pay) await applyPaymentEvent({ eventId: `razorpay:${pay.id}:failed`, type: "payment.failed", timestamp: now, providerOrderId: pay.order_id });
        return { handled: true };
      case "refund.processed": {
        const r = body.payload?.refund?.entity;
        if (r) await applyPaymentEvent({ eventId: `razorpay:${r.id}`, type: "payment.refunded", timestamp: now, providerPaymentId: r.payment_id, amount: r.amount, currency: r.currency });
        return { handled: true };
      }
      default:
        return { handled: false };
    }
  } catch (e) {
    // Payments for orders this shop does not know (e.g. created in the dashboard) are acknowledged, not retried forever.
    if (e instanceof ApiError && e.code === "NOT_FOUND") return { handled: false };
    throw e;
  }
}

/**
 * Refund a Razorpay-paid order through Razorpay, then record it. The refund row is stored under the refund's id, so
 * the later `refund.processed` webhook for the same refund is a duplicate rather than a second refund.
 */
export async function refundThroughRazorpay(orderId: string, amount: number | undefined, reason: string, actor: Actor) {
  if (!isId(orderId)) throw new ApiError("NOT_FOUND", "Order not found");
  await connectDB();
  const o = await Order.findById(orderId).select("pricing refundedTotal payment").lean();
  if (!o) throw new ApiError("NOT_FOUND", "Order not found");
  if (!o.payment.providerPaymentId) throw new ApiError("CONFLICT", "This order has no Razorpay payment to refund.");
  // Same precondition applyRefund enforces, checked BEFORE money moves.
  if (!["paid", "partially_refunded"].includes(o.payment.status)) throw new ApiError("CONFLICT", "Only paid orders can be refunded.");
  const remaining = o.pricing.total - (o.refundedTotal ?? 0);
  const amt = amount ?? remaining;
  if (amt < 1 || amt > remaining) throw new ApiError("VALIDATION_ERROR", "More than the refundable amount", { amount: "More than the refundable amount" });
  const r = await refundRazorpayPayment(o.payment.providerPaymentId, amt, { reason: reason.slice(0, 200) });
  const session = await mongoose.startSession();
  let refunded = 0;
  try {
    await session.withTransaction(async () => {
      await WebhookEvent.create([{ provider: "generic", eventId: `razorpay:${r.id}`, type: "payment.refunded", order: o._id }], { session });
      refunded = await applyRefund(orderId, amt, `${reason} (Razorpay ${r.id})`, actor, session);
    });
  } catch (e) {
    // The money already went back through Razorpay; its refund webhook records it (no marker was stored). Never say "failed".
    console.error(`[payments] Razorpay refund ${r.id} for order ${orderId} sent but not recorded yet`, e);
    throw new ApiError("CONFLICT", `The refund was sent through Razorpay (${r.id}) but could not be recorded yet. It will appear here when Razorpay confirms it. Do not refund again.`);
  } finally {
    await session.endSession();
  }
  defer(() => sendOrderRefund(orderId, refunded));
  return getAdminOrder(orderId);
}

/**
 * Cancel online orders left unpaid past the hold, giving their stock and coupon back (same path as any cancel). Each
 * one is checked with Razorpay first, so a payment whose webhook was lost is recorded instead of cancelled.
 */
export async function expireUnpaidOrders(now = new Date(), limit = 25) {
  if (!razorpayKeys()) return { expired: 0, paid: 0 };
  await connectDB();
  const stale = await Order.find({ status: { $in: AWAITING }, "payment.method": "razorpay", "payment.status": { $in: ["pending", "failed"] }, createdAt: { $lt: new Date(now.getTime() - UNPAID_HOLD_MS) } })
    .select("_id payment.providerOrderId").limit(limit).lean();
  let expired = 0, paid = 0;
  for (const o of stale) {
    try {
      const payments = o.payment.providerOrderId ? await fetchRazorpayOrderPayments(o.payment.providerOrderId) : [];
      let settled = false;
      for (const p of payments) if (await settle(p, now)) { settled = true; break; }
      if (settled) { paid++; continue; }
      await changeStatus(String(o._id), "cancelled", "Payment was not completed in time; the items were released.", SYSTEM);
      expired++;
    } catch (e) {
      if (!(e instanceof ApiError && e.code === "CONFLICT")) console.error("[razorpay] could not expire order", String(o._id), e);
    }
  }
  return { expired, paid };
}

let lastSweep = 0;
/** Run the expiry sweep at most once every 5 minutes per server instance (called after checkouts and webhooks). */
export function sweepSoon() {
  if (Date.now() - lastSweep < 5 * 60_000) return;
  lastSweep = Date.now();
  defer(() => expireUnpaidOrders());
  defer(() => expireUnpaidBookings());
}
