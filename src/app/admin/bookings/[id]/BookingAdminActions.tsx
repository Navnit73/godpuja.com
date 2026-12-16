"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Button from "@/components/ui/Button";
import { Input, Select, Textarea } from "@/components/ui/Field";
import Modal from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { api, ApiClientError } from "@/lib/api";
import { STAFF_ACTIONS, type StaffAction } from "@/lib/booking-status";
import { rupeesToPaise } from "@/lib/money";
import type { Availability } from "@/server/services/temple-services";

type Props = {
  id: string; updatedAt: string; type: "temple" | "home" | "online"; serviceId: string | null; actions: StaffAction[]; unpaid: boolean; active: boolean;
  pandits: { id: string; name: string; covers: boolean }[]; providerId: string | null; paidOnline: boolean;
};
type Op = StaffAction | "assign" | "mark_paid" | "message";
const LABEL: Record<Op, string> = { ...Object.fromEntries(Object.entries(STAFF_ACTIONS).map(([k, v]) => [k, v.label])) as Record<StaffAction, string>, assign: "Assign Pandit", mark_paid: "Record payment received", message: "Send a message" };

/** Staff actions on one booking (PRD v1.1 §6.7). The customer is emailed after every status change or message. */
export default function BookingAdminActions(p: Props) {
  const router = useRouter();
  const toast = useToast();
  const [op, setOp] = useState<Op | null>(null);
  const [note, setNote] = useState("");
  const [providerId, setProviderId] = useState(p.providerId ?? "");
  const [amount, setAmount] = useState("");
  const [day, setDay] = useState("");
  const [time, setTime] = useState("10:00");
  const [avail, setAvail] = useState<Availability | null>(null);
  const [slotId, setSlotId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ops: Op[] = [...(p.type !== "temple" && p.active ? (["assign"] as Op[]) : []), ...p.actions, ...(p.unpaid ? (["mark_paid"] as Op[]) : []), "message"];

  async function loadDay(d: string) {
    setDay(d); setSlotId(""); setAvail(null);
    if (d && p.serviceId) setAvail(await api.get<Availability>(`/temple-services/${p.serviceId}/availability?day=${d}`).catch(() => null));
  }
  async function run() {
    if (!op) return;
    setBusy(true); setError(null);
    try {
      const amt = rupeesToPaise(amount);
      await api.post(`/admin/bookings/${p.id}`, {
        action: op, note, baseUpdatedAt: p.updatedAt,
        ...(op === "assign" ? { providerId } : {}),
        ...(op === "confirm" && p.type !== "temple" && amt != null ? { amount: Number.isNaN(amt) ? -1 : amt } : {}),
        ...(op === "reschedule" ? (p.type === "temple" ? { slotId } : { day, time }) : {}),
      });
      toast("Booking updated"); setOp(null); setNote(""); router.refresh();
    } catch (e) { setError(e instanceof ApiClientError ? (e.fields ? Object.values(e.fields)[0] : e.message) : "Something went wrong."); }
    finally { setBusy(false); }
  }

  return (
    <div className="flex flex-wrap gap-2">
      {ops.map((o) => <Button key={o} size="sm" variant={o === "confirm" ? "primary" : o === "reject" || o === "cancel" ? "danger" : "outline"} onClick={() => { setError(null); setOp(o); }}>{LABEL[o]}</Button>)}
      <Modal open={!!op} onClose={() => setOp(null)} title={op ? LABEL[op] : ""}>
        <form onSubmit={(e) => { e.preventDefault(); run(); }} className="space-y-4">
          {error && <p role="alert" className="alert-error">{error}</p>}
          {op === "assign" && <Select label="Pandit" value={providerId} onChange={(e) => setProviderId(e.target.value)}><option value="">Choose…</option>{p.pandits.map((x) => <option key={x.id} value={x.id}>{x.name}{x.covers ? "" : " (does not list this ceremony)"}</option>)}</Select>}
          {op === "confirm" && p.type !== "temple" && <Input label="Agreed price (₹, optional)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} hint="Shown to the customer; payment is collected as agreed." />}
          {op === "reschedule" && p.type === "temple" && (
            <>
              <Input label="New date (temple time)" type="date" value={day} onChange={(e) => loadDay(e.target.value)} />
              {avail && (avail.slots.length ? <Select label="New time" value={slotId} onChange={(e) => setSlotId(e.target.value)}><option value="">Choose…</option>{avail.slots.map((s) => <option key={s.id} value={s.id}>{s.time} ({s.remaining} left)</option>)}</Select> : <p className="text-sm">{avail.reason}</p>)}
            </>
          )}
          {op === "reschedule" && p.type !== "temple" && <div className="grid gap-3 sm:grid-cols-2"><Input label="New date" type="date" value={day} onChange={(e) => setDay(e.target.value)} /><Input label="New time (booking's time zone)" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></div>}
          {op === "refund" && <p className="text-sm text-muted">{p.paidOnline ? "The full amount is refunded through Razorpay to the customer's original payment method." : "Records that you have returned the money to the customer."}</p>}
          {(op === "reject" || op === "cancel") && <p className="text-sm text-muted">The place is released. If the customer paid, the booking moves to “Refund pending”.</p>}
          <Textarea label={op === "message" ? "Message to the customer" : "Note to the customer (optional)"} rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setOp(null)}>Cancel</Button><Button type="submit" loading={busy}>{op ? LABEL[op] : ""}</Button></div>
        </form>
      </Modal>
    </div>
  );
}
