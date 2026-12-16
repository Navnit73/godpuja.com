"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import { api, ApiClientError } from "@/lib/api";
import type { BookingStatus } from "@/lib/booking-status";
import { formatMoney } from "@/lib/money";
import { payBooking } from "@/components/store/razorpay-pay";

/** Customer actions: accept a proposed new time, or cancel (frees the place at once). */
export default function BookingActions({ id, status, policy, pay }: { id: string; status: BookingStatus; policy: string; pay: { amount: number; currency: string } | null }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canCancel = ["pending_payment", "pending_confirmation", "confirmed", "reschedule_requested"].includes(status);
  async function run(action: "cancel" | "accept_reschedule") {
    setBusy(true); setError(null);
    try { await api.post(`/account/bookings/${id}`, { action, note: "" }); setConfirming(false); router.refresh(); }
    catch (e) { setError(e instanceof ApiClientError ? e.message : "Something went wrong. Try again."); }
    finally { setBusy(false); }
  }
  async function payNow() {
    setBusy(true); setError(null);
    try { await payBooking(id); router.refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "Payment could not be started."); }
    finally { setBusy(false); }
  }
  if (!canCancel) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {error && !confirming && <p role="alert" className="alert-error w-full">{error}</p>}
      {pay && <Button onClick={payNow} loading={busy}>Pay {formatMoney(pay.amount, pay.currency)} online</Button>}
      {status === "reschedule_requested" && <Button onClick={() => run("accept_reschedule")} loading={busy}>Accept the new time</Button>}
      <Button variant="outline" onClick={() => { setError(null); setConfirming(true); }}>Cancel booking</Button>
      <Modal open={confirming} onClose={() => setConfirming(false)} title="Cancel this booking?">
        <p className="text-sm">Your place will be released straight away.</p>
        {policy && <p className="mt-2 text-sm text-muted">Cancellation terms: {policy}</p>}
        {error && <p role="alert" className="alert-error mt-3">{error}</p>}
        <div className="mt-5 flex justify-end gap-2"><Button variant="outline" onClick={() => setConfirming(false)}>Keep booking</Button><Button variant="danger" onClick={() => run("cancel")} loading={busy}>Cancel booking</Button></div>
      </Modal>
    </div>
  );
}
