"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Button from "@/components/ui/Button";
import { Input, Select, Textarea } from "@/components/ui/Field";
import Modal from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { api, ApiClientError } from "@/lib/api";
import type { DonationStatus } from "@/server/models/Donation";

const NEXT: Record<DonationStatus, { value: DonationStatus; label: string }[]> = {
  pledged: [{ value: "received", label: "Received by recipient" }, { value: "not_received", label: "Not received" }],
  not_received: [{ value: "received", label: "Received by recipient" }],
  received: [{ value: "refunded", label: "Refunded by recipient" }],
  refunded: [],
};

/** Record what the recipient reported. The donor is emailed; amounts never change. */
export default function ReconcileButton({ id, status, updatedAt, reference }: { id: string; status: DonationStatus; updatedAt: string; reference: string }) {
  const router = useRouter();
  const toast = useToast();
  const options = NEXT[status];
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState<DonationStatus>(options[0]?.value ?? "received");
  const [receipt, setReceipt] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!options.length) return null;
  async function save() {
    setBusy(true); setError(null);
    try { await api.patch(`/admin/donations/${id}`, { status: to, receiptNumber: receipt, note, baseUpdatedAt: updatedAt }); toast("Donation updated"); setOpen(false); router.refresh(); }
    catch (e) { setError(e instanceof ApiClientError ? e.message : "Something went wrong."); }
    finally { setBusy(false); }
  }
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Update<span className="sr-only"> {reference}</span></Button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Update ${reference}`}>
        <form onSubmit={(e) => { e.preventDefault(); save(); }} className="space-y-4">
          {error && <p role="alert" className="alert-error">{error}</p>}
          <Select label="What the recipient reported" value={to} onChange={(e) => setTo(e.target.value as DonationStatus)}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select>
          {to === "received" && <Input label="Recipient's receipt number (optional)" value={receipt} onChange={(e) => setReceipt(e.target.value)} />}
          <Textarea label="Note to the donor (optional)" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" loading={busy}>Save</Button></div>
        </form>
      </Modal>
    </>
  );
}
