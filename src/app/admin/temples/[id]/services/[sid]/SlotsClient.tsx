"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Button from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { api, ApiClientError } from "@/lib/api";
import { useUnsavedWarning } from "@/lib/use-unsaved-warning";
import type { AdminSlot } from "@/server/services/temple-services";

/** One slot row: capacity (never below booked places) and closed. Saved per slot; marked as a manual override. */
export default function SlotRow({ slot, canWrite }: { slot: AdminSlot; canWrite: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [cap, setCap] = useState(String(slot.capacity));
  const [blocked, setBlocked] = useState(slot.blocked);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = cap !== String(slot.capacity) || blocked !== slot.blocked;
  useUnsavedWarning(dirty); // rows save one by one; don't lose an unsaved row on "Next 14 days"
  async function save() {
    setBusy(true); setError(null);
    try { await api.patch(`/admin/temple-slots/${slot.id}`, { capacity: /^\d+$/.test(cap) ? Number(cap) : -1, blocked }); toast(`${slot.day} ${slot.time} saved`); router.refresh(); }
    catch (e) { setError(e instanceof ApiClientError ? e.message : "Could not save"); }
    finally { setBusy(false); }
  }
  const attention = slot.blocked && slot.reserved > 0;
  return (
    <tr className={attention ? "bg-danger-soft" : undefined}>
      <td className="whitespace-nowrap">{slot.time}</td>
      <td>{slot.reserved}</td>
      <td>{canWrite ? <input aria-label={`Capacity at ${slot.day} ${slot.time}`} inputMode="numeric" className="input w-20" value={cap} onChange={(e) => setCap(e.target.value)} /> : slot.capacity}</td>
      <td>{canWrite ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-saffron-600" checked={blocked} onChange={(e) => setBlocked(e.target.checked)} /> Closed</label> : slot.blocked ? "Closed" : "Open"}
        {attention && <span className="block text-xs text-danger">Closed but has {slot.reserved} booking(s): contact the customers</span>}
        {slot.manual && <span className="block text-xs text-muted">Set by hand</span>}
        {error && <span role="alert" className="block text-xs text-danger">{error}</span>}</td>
      <td className="text-right">{canWrite && <Button size="sm" variant="outline" disabled={!dirty} loading={busy} onClick={save}>Save</Button>}</td>
    </tr>
  );
}
