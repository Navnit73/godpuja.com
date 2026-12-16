"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Button from "@/components/ui/Button";
import EmptyState from "@/components/ui/EmptyState";
import { Input, Select, Textarea } from "@/components/ui/Field";
import Modal from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { api, ApiClientError } from "@/lib/api";
import type { RecipientInput } from "@/lib/validation/donations";
import type { AdminRecipient } from "@/server/services/donations";

const blank: RecipientInput = {
  legalName: "", displayName: "", templeId: null, registrationId: "", verification: { status: "unverified", evidence: "", reviewer: "" },
  payment: { method: "upi", upiId: "", bankDetails: "", paymentUrl: "", instructions: "" }, receiptIssuer: "", taxDeductible: { confirmed: false, note: "" }, platformFeeBps: 0, isActive: true,
};
const STATUS = { unverified: "Not verified", verified: "Verified", suspended: "Suspended" } as const;

export default function RecipientsClient({ initial, temples, canWrite }: { initial: AdminRecipient[]; temples: { id: string; name: string }[]; canWrite: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState<{ id: string | null; base: string; form: RecipientInput } | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const f = editing?.form;
  const set = (patch: Partial<RecipientInput>) => editing && setEditing({ ...editing, form: { ...editing.form, ...patch } });

  async function save() {
    if (!editing) return;
    setBusy(true); setError(null); setErrs({});
    try {
      if (editing.id) await api.patch(`/admin/donations/recipients/${editing.id}`, { recipient: editing.form, baseUpdatedAt: editing.base });
      else await api.post("/admin/donations/recipients", editing.form);
      toast("Recipient saved"); setEditing(null); router.refresh();
    } catch (e) {
      if (e instanceof ApiClientError) { setErrs(Object.fromEntries(Object.entries(e.fields ?? {}).map(([k, v]) => [k.replace(/^recipient\./, ""), v]))); setError(e.fields ? "Please fix the highlighted fields." : e.message); }
      else setError("Something went wrong.");
    } finally { setBusy(false); }
  }
  const open = (r: AdminRecipient | null) => {
    setErrs({}); setError(null);
    setEditing(r ? { id: r.id, base: r.updatedAt, form: { legalName: r.legalName, displayName: r.displayName, templeId: r.templeId, registrationId: r.registrationId, verification: r.verification, payment: r.payment, receiptIssuer: r.receiptIssuer, taxDeductible: r.taxDeductible, platformFeeBps: r.platformFeeBps, isActive: r.isActive } } : { id: null, base: "", form: blank });
  };

  return (
    <>
      {canWrite && <div className="mb-4 flex justify-end"><Button onClick={() => open(null)}>Add recipient</Button></div>}
      <div className="card overflow-x-auto p-0">
        {initial.length === 0 ? <EmptyState title="No recipients yet" description="Add the temple trust or charity that will receive donations." /> : (
          <table className="data-table">
            <caption className="sr-only">Donation recipients</caption>
            <thead><tr><th scope="col">Legal name</th><th scope="col">Temple</th><th scope="col">Paid by</th><th scope="col">Verification</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{initial.map((r) => (
              <tr key={r.id}>
                <td className="font-medium">{r.legalName}{!r.isActive && <span className="badge-muted ml-2">Off</span>}<span className="block text-xs font-normal text-muted">Receipts: {r.receiptIssuer}</span></td>
                <td>{r.templeName || "—"}</td>
                <td>{r.payment.method === "upi" ? `UPI ${r.payment.upiId}` : r.payment.method === "bank" ? "Bank transfer" : "Payment link"}</td>
                <td><span className={r.verification.status === "verified" ? "badge-success" : "badge-muted"}>{STATUS[r.verification.status]}</span></td>
                <td className="text-right">{canWrite && <Button size="sm" variant="ghost" onClick={() => open(r)}>Edit<span className="sr-only"> {r.legalName}</span></Button>}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing?.id ? "Edit recipient" : "Add recipient"}>
        {editing && f && (
          <form onSubmit={(e) => { e.preventDefault(); save(); }} noValidate className="space-y-4">
            {error && <p role="alert" className="alert-error">{error}</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              <Input label="Legal name" value={f.legalName} error={errs.legalName} onChange={(e) => set({ legalName: e.target.value })} />
              <Input label="Registration number (optional)" value={f.registrationId} onChange={(e) => set({ registrationId: e.target.value })} />
              <Select label="Temple (optional)" value={f.templeId ?? ""} onChange={(e) => set({ templeId: e.target.value || null })}><option value="">None</option>{temples.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>
              <Input label="Receipts are issued by" value={f.receiptIssuer} error={errs.receiptIssuer} onChange={(e) => set({ receiptIssuer: e.target.value })} />
            </div>
            <fieldset className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-2">
              <legend className="px-1 font-semibold">How donors pay (directly to the recipient)</legend>
              <Select label="Method" value={f.payment.method} onChange={(e) => set({ payment: { ...f.payment, method: e.target.value as RecipientInput["payment"]["method"] } })}><option value="upi">UPI</option><option value="bank">Bank transfer</option><option value="link">Recipient&apos;s payment page</option></Select>
              {f.payment.method === "upi" && <Input label="UPI ID" value={f.payment.upiId} error={errs["payment.upiId"]} onChange={(e) => set({ payment: { ...f.payment, upiId: e.target.value } })} />}
              {f.payment.method === "link" && <Input label="Payment page (https)" value={f.payment.paymentUrl} error={errs["payment.paymentUrl"]} onChange={(e) => set({ payment: { ...f.payment, paymentUrl: e.target.value } })} />}
              {f.payment.method === "bank" && <div className="sm:col-span-2"><Textarea label="Bank details (one per line)" rows={4} value={f.payment.bankDetails} error={errs["payment.bankDetails"]} onChange={(e) => set({ payment: { ...f.payment, bankDetails: e.target.value } })} /></div>}
              <div className="sm:col-span-2"><Input label="Extra instructions (optional)" value={f.payment.instructions} onChange={(e) => set({ payment: { ...f.payment, instructions: e.target.value } })} /></div>
              <Input label="Platform fee (basis points, 100 = 1%)" inputMode="numeric" value={String(f.platformFeeBps)} error={errs.platformFeeBps} onChange={(e) => set({ platformFeeBps: /^\d+$/.test(e.target.value) ? Number(e.target.value) : 0 })} />
            </fieldset>
            <fieldset className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-2">
              <legend className="px-1 font-semibold">Verification</legend>
              <Select label="Status" value={f.verification.status} onChange={(e) => set({ verification: { ...f.verification, status: e.target.value as RecipientInput["verification"]["status"] } })}><option value="unverified">Not verified</option><option value="verified">Verified</option><option value="suspended">Suspended</option></Select>
              <Input label="Reviewer" value={f.verification.reviewer} error={errs["verification.reviewer"]} onChange={(e) => set({ verification: { ...f.verification, reviewer: e.target.value } })} />
              <div className="sm:col-span-2"><Textarea label="Evidence (registration, bank letter, signatory ID…)" rows={2} value={f.verification.evidence} onChange={(e) => set({ verification: { ...f.verification, evidence: e.target.value } })} /></div>
            </fieldset>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-saffron-600" checked={f.taxDeductible.confirmed} onChange={(e) => set({ taxDeductible: { ...f.taxDeductible, confirmed: e.target.checked } })} /> Tax deductibility is legally confirmed for this recipient</label>
            {f.taxDeductible.confirmed && <Input label="Exact wording shown to donors" value={f.taxDeductible.note} error={errs["taxDeductible.note"]} hint="e.g. the section and the country it applies to. Nothing about tax is shown unless this is ticked." onChange={(e) => set({ taxDeductible: { ...f.taxDeductible, note: e.target.value } })} />}
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-saffron-600" checked={f.isActive} onChange={(e) => set({ isActive: e.target.checked })} /> Active</label>
            <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button><Button type="submit" loading={busy}>Save</Button></div>
          </form>
        )}
      </Modal>
    </>
  );
}
