"use client";

import { api } from "@/lib/api";
import type { CheckoutParams } from "@/server/services/razorpay-payments";

type RzpResponse = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RzpInstance = { open: () => void };
declare global { interface Window { Razorpay?: new (options: Record<string, unknown>) => RzpInstance } }

let loading: Promise<void> | null = null;
function loadScript() {
  if (window.Razorpay) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { loading = null; reject(new Error("Could not load the payment window. Check your connection and try again.")); };
    document.body.append(s);
  });
  return loading;
}

/**
 * Open Razorpay Checkout for an order waiting for payment. Resolves "paid" once our server has verified and recorded
 * the payment, "closed" if the customer closed the window. The order page offers "Pay now" again afterwards.
 */
export async function payOrder(orderId: string, token: string): Promise<"paid" | "closed"> {
  const [p] = await Promise.all([api.post<CheckoutParams>("/payments/razorpay/checkout", { orderId, token }), loadScript()]);
  return new Promise((resolve, reject) => {
    const rzp = new window.Razorpay!({
      key: p.keyId, order_id: p.razorpayOrderId, amount: p.amount, currency: p.currency, name: p.name, description: `Order ${p.orderNumber}`,
      prefill: { name: p.customerName, email: p.email, contact: p.phone }, timeout: p.timeoutSeconds, theme: { color: "#ffb21e" },
      handler: (r: RzpResponse) => { api.post<{ paid: boolean }>("/payments/razorpay/verify", { orderId, token, ...r }).then((v) => resolve(v.paid ? "paid" : "closed"), reject); },
      modal: { ondismiss: () => resolve("closed"), confirm_close: true },
    });
    rzp.open();
  });
}
