// Razorpay online payments: order creation, checkout verification, webhook, refunds, expiry of unpaid orders.
// Razorpay's API is replaced by an in-memory fake (global fetch); everything else runs against the test database.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
// Must be set before the first env() call.
process.env.RAZORPAY_KEY_ID = "rzp_test_ABC123";
process.env.RAZORPAY_KEY_SECRET = "test-key-secret-0123456789";
process.env.RAZORPAY_WEBHOOK_SECRET = "test-rzp-webhook-secret";
import { connectDB } from "@/server/db";
import { ApiError } from "@/server/api";
import { Category } from "@/server/models/Category";
import { Counter } from "@/server/models/Counter";
import { Order } from "@/server/models/Order";
import { Payment } from "@/server/models/Payment";
import { Product } from "@/server/models/Product";
import { WebhookEvent } from "@/server/models/WebhookEvent";
import { createProduct } from "@/server/services/products";
import { placeOrder } from "@/server/services/orders";
import { flushNotifications } from "@/server/services/notifications";
import { checkoutParams, confirmCheckout, expireUnpaidOrders, handleRazorpayEvent, refundThroughRazorpay, UNPAID_HOLD_MS } from "@/server/services/razorpay-payments";
import { checkoutSignatureValid, signForTest, webhookSignatureValid } from "@/server/payments/razorpay";
import { POST as webhookPOST } from "@/app/api/payments/razorpay/webhook/route";
import { _resetRateLimit } from "@/server/rate-limit";
import type { ProductInput } from "@/lib/validation/catalog";
import { emptySeo } from "@/lib/validation/pages";
import { checkoutSchema } from "@/lib/validation/orders";
import { Booking, BookingDetails } from "@/server/models/Booking";
import { Temple } from "@/server/models/Temple";
import { TempleService, TempleSlot } from "@/server/models/TempleService";
import { createTemple, setTempleControls } from "@/server/services/temples";
import { createTempleService, findAvailability } from "@/server/services/temple-services";
import { applyStaffAction, createTempleBooking } from "@/server/services/bookings";
import { bookingCheckoutParams, confirmBookingCheckout, expireUnpaidBookings, BOOKING_PAY_HOLD_MS } from "@/server/services/booking-payments";
import { templeControlSchema, templeInputSchema, templeServiceInputSchema } from "@/lib/validation/temples";
import { templeBookingSchema } from "@/lib/validation/bookings";
import { localDay, nextDay } from "@/lib/time";

const SECRET = process.env.RAZORPAY_KEY_SECRET!;
const ACTOR = { id: null, name: "Tester" };
const fails = async (p: Promise<unknown>, code: string) => {
  const err = await p.then(() => null, (e) => e);
  expect(err).toBeInstanceOf(ApiError);
  expect((err as ApiError).code).toBe(code);
};

// ---------- fake Razorpay ----------
type P = { id: string; order_id: string; amount: number; currency: string; status: string };
const fake = { orders: new Map<string, { id: string; amount: number; currency: string }>(), payments: new Map<string, P>(), refunds: [] as { id: string; payment_id: string; amount: number }[], captures: 0, n: 0 };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
  const u = new URL(url);
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  if (!String(init?.headers && (init.headers as Record<string, string>).Authorization).startsWith("Basic ")) return json({ error: { description: "auth" } }, 401);
  let m: RegExpMatchArray | null;
  if (u.pathname === "/v1/orders" && init?.method === "POST") { const o = { id: `order_T${++fake.n}`, amount: body.amount, currency: body.currency, receipt: body.receipt, status: "created" }; fake.orders.set(o.id, o); return json(o); }
  if ((m = u.pathname.match(/^\/v1\/orders\/([^/]+)\/payments$/))) return json({ items: [...fake.payments.values()].filter((p) => p.order_id === m![1]) });
  if ((m = u.pathname.match(/^\/v1\/payments\/([^/]+)\/capture$/))) { const p = fake.payments.get(m[1])!; p.status = "captured"; fake.captures++; return json(p); }
  if ((m = u.pathname.match(/^\/v1\/payments\/([^/]+)\/refund$/))) { const r = { id: `rfnd_T${++fake.n}`, payment_id: m[1], amount: body.amount, currency: "INR", status: "processed" }; fake.refunds.push(r); return json(r); }
  if ((m = u.pathname.match(/^\/v1\/payments\/([^/]+)$/))) { const p = fake.payments.get(m[1]); return p ? json(p) : json({ error: { description: "not found" } }, 400); }
  return json({ error: { description: `unexpected ${u.pathname}` } }, 404);
});
const pay = (orderId: string, amount: number, status = "captured") => { const p = { id: `pay_T${++fake.n}`, order_id: orderId, amount, currency: "INR", status }; fake.payments.set(p.id, p); return p; };

// ---------- shop helpers ----------
const prod = (over: Partial<ProductInput> = {}): ProductInput => ({
  name: "Brass diya", slug: "brass-diya", sku: "DIYA-1", shortDescription: "", description: "", images: [{ url: "https://example.com/a.jpg", alt: "Diya" }], category: null, brand: "",
  price: 100_000, salePrice: null, stock: 5, lowStockThreshold: 1, status: "active", isFeatured: false, attributes: [], variants: [],
  shipping: { weightGrams: 0, length: 0, width: 0, height: 0, freeShipping: false }, seo: { ...emptySeo }, ...over,
});
const addr = { name: "Asha Rao", line1: "12 MG Road", city: "Pune", state: "Maharashtra", postalCode: "411001", country: "IN" };
let k = 0;
const order = (productId: string, method: "razorpay" | "cod" = "razorpay") => placeOrder(checkoutSchema.parse({
  items: [{ productId, qty: 2 }], email: "asha@example.com", phone: "+91 98765 43210", shippingAddress: addr, billingSameAsShipping: true, paymentMethod: method,
}), `rzp-test-${Date.now()}-${++k}`);
const signed = (orderId: string, paymentId: string) => signForTest(`${orderId}|${paymentId}`, SECRET);

describe("signatures", () => {
  it("checks the Checkout handler signature (order|payment, key secret)", () => {
    expect(checkoutSignatureValid("order_1", "pay_1", signForTest("order_1|pay_1", "s3cret-value"), "s3cret-value")).toBe(true);
    expect(checkoutSignatureValid("order_1", "pay_2", signForTest("order_1|pay_1", "s3cret-value"), "s3cret-value")).toBe(false);
    expect(checkoutSignatureValid("order_1", "pay_1", "not-hex", "s3cret-value")).toBe(false);
  });
  it("checks the webhook signature over the raw body", () => {
    const raw = new TextEncoder().encode('{"event":"x"}');
    expect(webhookSignatureValid(raw, signForTest(raw, "whsec"), "whsec")).toBe(true);
    expect(webhookSignatureValid(raw, signForTest(raw, "other"), "whsec")).toBe(false);
    expect(webhookSignatureValid(raw, null, "whsec")).toBe(false);
  });
});

describe("Razorpay payments", () => {
  const wipe = () => Promise.all([Order, Product, Category, Counter, Payment, WebhookEvent].map((m) => (m as unknown as typeof Order).deleteMany({})));
  let productId = "";
  const stock = async () => (await Product.findById(productId).lean())!.stock;
  beforeAll(async () => {
    await connectDB();
    if (mongoose.connection.name !== "godpuja_test") throw new Error(`Refusing to run on ${mongoose.connection.name}`);
    await Promise.all([Order, Product, Payment, WebhookEvent].map((m) => (m as unknown as typeof Order).syncIndexes()));
  });
  beforeEach(async () => {
    await flushNotifications(); await wipe(); _resetRateLimit();
    fake.orders.clear(); fake.payments.clear(); fake.refunds = []; fake.captures = 0;
    productId = (await createProduct(prod())).id;
  });
  afterAll(async () => { await flushNotifications(); await wipe(); }); // disconnects after the booking tests below

  it("an online order waits for payment with a Razorpay order for the exact total", async () => {
    const r = await order(productId);
    expect(r.status).toBe("pending_payment");
    const o = (await Order.findById(r.orderId).lean())!;
    expect(fake.orders.get(o.payment.providerOrderId!)?.amount).toBe(o.pricing.total);
    expect(await stock()).toBe(3); // held while the customer pays
    const p = await checkoutParams(r.orderId, r.accessToken);
    expect(p).toMatchObject({ keyId: "rzp_test_ABC123", razorpayOrderId: o.payment.providerOrderId, amount: o.pricing.total, currency: "INR" });
    await fails(checkoutParams(r.orderId, "x".repeat(32)), "NOT_FOUND");
    const cod = await order(productId, "cod");
    await fails(checkoutParams(cod.orderId, cod.accessToken), "CONFLICT");
  });

  it("confirms only a correctly signed, captured payment for this order; the webhook for it is a duplicate", async () => {
    const r = await order(productId);
    const o = (await Order.findById(r.orderId).lean())!;
    const rzpOrder = o.payment.providerOrderId!;
    const p = pay(rzpOrder, o.pricing.total);
    const base = { orderId: r.orderId, token: r.accessToken, razorpay_order_id: rzpOrder, razorpay_payment_id: p.id };
    await fails(confirmCheckout({ ...base, razorpay_signature: signForTest(`${rzpOrder}|${p.id}`, "wrong-secret") }), "VALIDATION_ERROR");
    const other = pay("order_SOMEONE_ELSE", o.pricing.total);
    await fails(confirmCheckout({ ...base, razorpay_payment_id: other.id, razorpay_signature: signed(rzpOrder, other.id) }), "VALIDATION_ERROR");

    expect(await confirmCheckout({ ...base, razorpay_signature: signed(rzpOrder, p.id) })).toEqual({ paid: true, status: "confirmed" });
    const after = (await Order.findById(r.orderId).lean())!;
    expect(after.payment).toMatchObject({ status: "paid", providerPaymentId: p.id });
    await handleRazorpayEvent({ event: "payment.captured", payload: { payment: { entity: p as never } } });
    expect(await Payment.countDocuments({ refId: after._id, type: "charge" })).toBe(1); // recorded once
  });

  it("captures an authorised payment, and refuses one whose amount differs from the order", async () => {
    const r = await order(productId);
    const o = (await Order.findById(r.orderId).lean())!;
    const p = pay(o.payment.providerOrderId!, o.pricing.total, "authorized");
    await handleRazorpayEvent({ event: "payment.authorized", payload: { payment: { entity: p as never } } });
    expect(fake.captures).toBe(1);
    expect((await Order.findById(r.orderId).lean())!.status).toBe("confirmed");

    const r2 = await order(productId);
    const o2 = (await Order.findById(r2.orderId).lean())!;
    const short = pay(o2.payment.providerOrderId!, o2.pricing.total - 100);
    await fails(handleRazorpayEvent({ event: "payment.captured", payload: { payment: { entity: short as never } } }), "VALIDATION_ERROR");
    expect((await Order.findById(r2.orderId).lean())!.payment.status).toBe("pending");
  });

  it("records failures, and refunds through Razorpay exactly once even when the refund webhook follows", async () => {
    const r = await order(productId);
    const o = (await Order.findById(r.orderId).lean())!;
    await handleRazorpayEvent({ event: "payment.failed", payload: { payment: { entity: pay(o.payment.providerOrderId!, o.pricing.total, "failed") as never } } });
    expect((await Order.findById(r.orderId).lean())!.status).toBe("payment_failed");
    const p = pay(o.payment.providerOrderId!, o.pricing.total); // the customer retried and paid
    await handleRazorpayEvent({ event: "payment.captured", payload: { payment: { entity: p as never } } });
    expect((await Order.findById(r.orderId).lean())!.status).toBe("confirmed");

    await refundThroughRazorpay(r.orderId, 5000, "Damaged diya", ACTOR);
    expect(fake.refunds).toHaveLength(1);
    const rf = fake.refunds[0];
    await handleRazorpayEvent({ event: "refund.processed", payload: { refund: { entity: { ...rf, currency: "INR" } } } });
    const done = (await Order.findById(r.orderId).lean())!;
    expect(done.refundedTotal).toBe(5000);
    expect(done.payment.status).toBe("partially_refunded");
    await fails(refundThroughRazorpay(r.orderId, done.pricing.total, "Too much", ACTOR), "VALIDATION_ERROR");
    expect(fake.refunds).toHaveLength(1); // never sent to Razorpay
  });

  it("cancels online orders left unpaid past the hold and returns their stock, unless Razorpay has the payment", async () => {
    const unpaid = await order(productId);
    const lostWebhook = await order(productId);
    expect(await stock()).toBe(1);
    const lw = (await Order.findById(lostWebhook.orderId).lean())!;
    pay(lw.payment.providerOrderId!, lw.pricing.total);
    const later = new Date(Date.now() + UNPAID_HOLD_MS + 60_000);
    expect(await expireUnpaidOrders(later)).toEqual({ expired: 1, paid: 1 });
    expect((await Order.findById(unpaid.orderId).lean())!.status).toBe("cancelled");
    expect((await Order.findById(lostWebhook.orderId).lean())!.status).toBe("confirmed");
    expect(await stock()).toBe(3);
    await fails(checkoutParams(unpaid.orderId, unpaid.accessToken), "CONFLICT");
  });

  it("webhook route: verifies the signature before doing anything", async () => {
    const raw = JSON.stringify({ event: "payment.captured", payload: {} });
    const call = (sig: string) => webhookPOST(new Request("http://localhost/api/payments/razorpay/webhook", { method: "POST", body: raw, headers: { "content-type": "application/json", "x-razorpay-signature": sig } }));
    expect((await call(signForTest(raw, "nope"))).status).toBe(401);
    const ok = await call(signForTest(raw, process.env.RAZORPAY_WEBHOOK_SECRET!));
    expect(ok.status).toBe(200);
  });
});

describe("Razorpay for bookings", () => {
  const MODELS = [Temple, TempleService, TempleSlot, Booking, BookingDetails, Payment, WebhookEvent, Counter];
  const wipe = () => Promise.all(MODELS.map((m) => (m as unknown as typeof Order).deleteMany({})));
  const admin = { _id: new mongoose.Types.ObjectId(), name: "Admin", role: "admin" as const, templeIds: [] as string[] };
  const customer = { _id: new mongoose.Types.ObjectId(), name: "Asha", email: "asha@example.com" };
  const uid = String(customer._id);
  beforeAll(async () => { await connectDB(); await Promise.all(MODELS.map((m) => (m as unknown as typeof Order).syncIndexes())); });
  beforeEach(async () => { await flushNotifications(); await wipe(); fake.orders.clear(); fake.payments.clear(); fake.refunds = []; fake.captures = 0; });
  afterAll(async () => { await flushNotifications(); await wipe(); await mongoose.disconnect(); });

  async function setup(onlinePayment: "none" | "optional" | "required", confirmationMode: "instant" | "approval" = "approval") {
    const t = await createTemple(admin, templeInputSchema.parse({ name: "Kashi", country: "IN", city: "Varanasi" }));
    await setTempleControls(admin, t.id, templeControlSchema.parse({ status: "published", bookingEnabled: true, bookingResponsibility: "Temple office", verification: { status: "verified", reviewer: "Ops", evidence: "Deed" } }));
    const s = await createTempleService(admin, t.id, templeServiceInputSchema.parse({ name: "Rudrabhishek", price: 110_000, cancellationPolicy: "Free cancellation up to 24 hours before.", leadTimeHours: 0, confirmationMode, onlinePayment, schedule: { weekly: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, times: ["10:00"] })), capacity: 1, exceptions: [] } }));
    const slot = (await findAvailability(s.id, nextDay(localDay(new Date(), "Asia/Kolkata")))).slots[0].id;
    const b = await createTempleBooking(customer, templeBookingSchema.parse({ type: "temple", serviceId: s.id, slotId: slot, contact: { name: "Asha", phone: "9876543210" }, devotees: [{ name: "Asha" }], acceptTerms: true }), `bk-${Date.now()}-${++k}`);
    return { b, slot };
  }
  const payFor = async (bookingId: string) => {
    const params = await bookingCheckoutParams(uid, bookingId);
    const p = pay(params.razorpayOrderId, params.amount);
    return { params, p, res: await confirmBookingCheckout(uid, bookingId, { razorpay_order_id: params.razorpayOrderId, razorpay_payment_id: p.id, razorpay_signature: signed(params.razorpayOrderId, p.id) }) };
  };

  it("required payment holds the place in pending_payment, then moves on once paid (recorded once)", async () => {
    const { b } = await setup("required", "instant");
    expect(b.status).toBe("pending_payment");
    const { p, res } = await payFor(b.id);
    expect(res).toEqual({ paid: true, status: "confirmed" });
    await handleRazorpayEvent({ event: "payment.captured", payload: { payment: { entity: p as never } } }); // webhook after the browser
    expect(await Payment.countDocuments({ kind: "booking", type: "charge" })).toBe(1);
    expect((await Booking.findById(b.id).lean())!.payment).toMatchObject({ status: "paid", method: "razorpay", providerPaymentId: p.id });
    await fails(bookingCheckoutParams(uid, b.id), "CONFLICT"); // nothing left to pay
    await fails(bookingCheckoutParams(String(new mongoose.Types.ObjectId()), b.id), "NOT_FOUND"); // not their booking
  });

  it("an unpaid hold expires and frees the place, unless Razorpay has the payment", async () => {
    const one = await setup("required");
    const later = new Date(Date.now() + BOOKING_PAY_HOLD_MS + 60_000);
    expect(await expireUnpaidBookings(later)).toEqual({ expired: 1, paid: 0 });
    expect((await Booking.findById(one.b.id).lean())!.status).toBe("cancelled");
    expect((await TempleSlot.findById(one.slot).lean())!.reserved).toBe(0);

    await wipe();
    const two = await setup("required");
    const params = await bookingCheckoutParams(uid, two.b.id);
    pay(params.razorpayOrderId, params.amount); // paid, but the webhook never arrived
    expect(await expireUnpaidBookings(later)).toEqual({ expired: 0, paid: 1 });
    expect((await Booking.findById(two.b.id).lean())!.status).toBe("pending_confirmation");
  });

  it("optional payment: book first, pay later; rejecting a paid booking refunds through Razorpay once", async () => {
    const { b } = await setup("optional");
    expect(b.status).toBe("pending_confirmation");
    await payFor(b.id);
    let cur = (await Booking.findById(b.id).lean())!;
    const rej = await applyStaffAction(admin, b.id, { action: "reject", note: "Priest away", baseUpdatedAt: cur.updatedAt.toISOString() });
    expect(rej.status).toBe("refund_pending");
    const done = await applyStaffAction(admin, b.id, { action: "refund", note: "", baseUpdatedAt: rej.updatedAt });
    expect(done).toMatchObject({ status: "refunded", payment: { status: "refunded" } });
    expect(fake.refunds).toHaveLength(1);
    await handleRazorpayEvent({ event: "refund.processed", payload: { refund: { entity: { ...fake.refunds[0], currency: "INR" } } } });
    expect(await Payment.countDocuments({ kind: "booking", type: "refund" })).toBe(1);
    cur = (await Booking.findById(b.id).lean())!;
    expect(cur.status).toBe("refunded");
  });

  it("refuses a payment for a different amount, and keeps pay-at-temple services offline", async () => {
    const { b } = await setup("optional");
    const params = await bookingCheckoutParams(uid, b.id);
    const short = pay(params.razorpayOrderId, params.amount - 100);
    await fails(handleRazorpayEvent({ event: "payment.captured", payload: { payment: { entity: short as never } } }), "VALIDATION_ERROR");
    expect((await Booking.findById(b.id).lean())!.payment.status).toBe("unpaid");

    await wipe();
    const offline = await setup("none");
    expect(offline.b.status).toBe("pending_confirmation");
    const staffPaid = await applyStaffAction(admin, offline.b.id, { action: "mark_paid", note: "Cash at counter", baseUpdatedAt: (await Booking.findById(offline.b.id).lean())!.updatedAt.toISOString() });
    expect(staffPaid.payment).toMatchObject({ status: "paid", method: "offline" });
    expect(await Payment.countDocuments({ kind: "booking", type: "charge", provider: "offline" })).toBe(1);
  });
});

