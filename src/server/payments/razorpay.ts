import crypto from "node:crypto";
import { ApiError } from "../api";
import { env } from "../env";
import type { PaymentProvider } from "./provider";

/**
 * Razorpay REST client (https://razorpay.com/docs/api/). Plain fetch with Basic auth: no SDK dependency.
 * Amounts are in the currency's minor units (paise for INR), the same unit the app stores.
 */
const API = "https://api.razorpay.com/v1";

export function razorpayKeys(): { keyId: string; keySecret: string } | null {
  const e = env();
  return e.RAZORPAY_KEY_ID && e.RAZORPAY_KEY_SECRET ? { keyId: e.RAZORPAY_KEY_ID, keySecret: e.RAZORPAY_KEY_SECRET } : null;
}
export const razorpayEnabled = () => razorpayKeys() !== null;

function keys() {
  const k = razorpayKeys();
  if (!k) throw new ApiError("NOT_CONFIGURED", "Online payment is not available right now");
  return k;
}

async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const k = keys();
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method, signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Basic ${Buffer.from(`${k.keyId}:${k.keySecret}`).toString("base64")}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    console.error("[razorpay] network error", path, e);
    throw new ApiError("UPSTREAM", "The payment service did not respond. Please try again.");
  }
  const json = await res.json().catch(() => null) as (T & { error?: { description?: string } }) | null;
  if (!res.ok || !json) {
    console.error("[razorpay]", method, path, res.status, json?.error);
    throw new ApiError("UPSTREAM", json?.error?.description ? `Payment service: ${json.error.description}` : "The payment service refused the request.");
  }
  return json;
}

export type RzpOrder = { id: string; amount: number; currency: string; receipt: string; status: string };
export type RzpPayment = { id: string; order_id: string; amount: number; currency: string; status: "created" | "authorized" | "captured" | "refunded" | "failed"; method?: string; error_description?: string | null };
export type RzpRefund = { id: string; payment_id: string; amount: number; currency: string; status: string };

export const createRazorpayOrder = (o: { amount: number; currency: string; receipt: string; notes?: Record<string, string> }) =>
  call<RzpOrder>("POST", "/orders", { amount: o.amount, currency: o.currency, receipt: o.receipt.slice(0, 40), notes: o.notes ?? {} });
export const fetchRazorpayPayment = (id: string) => call<RzpPayment>("GET", `/payments/${encodeURIComponent(id)}`);
export const fetchRazorpayOrderPayments = async (orderId: string) => (await call<{ items: RzpPayment[] }>("GET", `/orders/${encodeURIComponent(orderId)}/payments`)).items;
export const captureRazorpayPayment = (id: string, amount: number, currency: string) => call<RzpPayment>("POST", `/payments/${encodeURIComponent(id)}/capture`, { amount, currency });
export const refundRazorpayPayment = (id: string, amount: number, notes: Record<string, string>) => call<RzpRefund>("POST", `/payments/${encodeURIComponent(id)}/refund`, { amount, notes });

const hmacHex = (data: string | Uint8Array, secret: string) => crypto.createHmac("sha256", secret).update(data).digest("hex");
const sameHex = (a: string, b: string | null | undefined) => {
  if (!b || !/^[a-f0-9]{64}$/i.test(b)) return false;
  const x = Buffer.from(a, "hex"), y = Buffer.from(b, "hex");
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
/** Checkout handler signature: HMAC-SHA256(`order_id|payment_id`, key secret). */
export const checkoutSignatureValid = (orderId: string, paymentId: string, signature: string, secret = keys().keySecret) => sameHex(hmacHex(`${orderId}|${paymentId}`, secret), signature);
/** Webhook signature: HMAC-SHA256(raw body, webhook secret) in `X-Razorpay-Signature`. */
export const webhookSignatureValid = (raw: Uint8Array, signature: string | null, secret: string) => sameHex(hmacHex(raw, secret), signature);
export const signForTest = hmacHex;

/** Online gateway: the order waits in `pending_payment` until Razorpay reports the payment captured. */
export const razorpay: PaymentProvider = {
  id: "razorpay",
  confirmsOnPlacement: false,
  async createPayment(order) {
    const o = await createRazorpayOrder({ amount: order.pricing.total, currency: order.currency ?? "INR", receipt: order.orderNumber, notes: { orderNumber: order.orderNumber } });
    return { providerOrderId: o.id, status: "pending" };
  },
};
