"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Button from "@/components/ui/Button";
import EmptyState from "@/components/ui/EmptyState";
import { Input, Select, Textarea } from "@/components/ui/Field";
import Modal from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { api, ApiClientError } from "@/lib/api";
import { formatMoney, paiseToRupees, rupeesToPaise } from "@/lib/money";
import type { AdminCampaign } from "@/server/services/donations";

type Form = { recipientId: string; title: string; slug: string; purpose: string; image: string; goal: string; presets: string; minAmount: string; endsAt: string; isActive: boolean };
const blank: Form = { recipientId: "", title: "", slug: "", purpose: "", image: "", goal: "", presets: "501, 1100, 2100", minAmount: "101", endsAt: "", isActive: true };
const money = (v: string) => { const p = rupeesToPaise(v); return p == null ? null : Number.isNaN(p) ? -1 : p; };

export default function CampaignsClient({ initial, recipients, canWrite }: { initial: AdminCampaign[]; recipients: { id: string; name: string; verified: boolean }[]; canWrite: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState<{ id: string | null; base: string; form: Form } | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const f = editing?.form;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => editing && setEditing({ ...editing, form: { ...editing.form, [k]: v } });

  async function save() {
    if (!editing || !f) return;
    setBusy(true); setError(null); setErrs({});
    const body = {
      recipientId: f.recipientId, title: f.title, slug: f.slug, purpose: f.purpose, image: f.image, goal: money(f.goal), minAmount: money(f.minAmount) ?? 100,
      presetAmounts: f.presets.split(",").map((s) => money(s)).filter((n): n is number => n != null), currency: "INR",
      endsAt: f.endsAt ? new Date(`${f.endsAt}T23:59:59+05:30`).toISOString() : null, isActive: f.isActive,
    };
    try {
      if (editing.id) await api.patch(`/admin/donations/campaigns/${editing.id}`, { campaign: body, baseUpdatedAt: editing.base }); else await api.post("/admin/donations/campaigns", body);
      toast("Campaign saved"); setEditing(null); router.refresh();
    } catch (e) {
      if (e instanceof ApiClientError) { setErrs(Object.fromEntries(Object.entries(e.fields ?? {}).map(([k, v]) => [k.replace(/^campaign\./, ""), v]))); setError(e.fields ? "Please fix the highlighted fields." : e.message); }
      else setError("Something went wrong.");
    } finally { setBusy(false); }
  }
  const open = (c: AdminCampaign | null) => {
    setErrs({}); setError(null);
    setEditing(c ? { id: c.id, base: c.updatedAt, form: { recipientId: c.recipientId, title: c.title, slug: c.slug, purpose: c.purpose, image: c.image, goal: paiseToRupees(c.goal), presets: c.presetAmounts.map((p) => paiseToRupees(p)).join(", "), minAmount: paiseToRupees(c.minAmount), endsAt: c.endsAt?.slice(0, 10) ?? "", isActive: c.isActive } } : { id: null, base: "", form: { ...blank, recipientId: recipients[0]?.id ?? "" } });
  };

  return (
    <>
      {canWrite && <div className="mb-4 flex justify-end"><Button onClick={() => open(null)} disabled={!recipients.length}>Add campaign</Button></div>}
      <div className="card overflow-x-auto p-0">
        {initial.length === 0 ? <EmptyState title="No campaigns yet" description={recipients.length ? "Create one for a verified recipient." : "Add a donation recipient first."} /> : (
          <table className="data-table">
            <caption className="sr-only">Donation campaigns</caption>
            <thead><tr><th scope="col">Campaign</th><th scope="col">Recipient</th><th scope="col">Received</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{initial.map((c) => (
              <tr key={c.id}>
                <td className="font-medium">{c.title}<span className="block text-xs font-normal text-muted">/donate/{c.slug}</span></td>
                <td>{c.recipientName}</td>
                <td>{formatMoney(c.raised, c.currency)}{c.goal ? ` of ${formatMoney(c.goal, c.currency)}` : ""}</td>
                <td>{c.live ? <span className="badge-success">Open</span> : <span className="badge-muted">Closed</span>}</td>
                <td className="text-right">{canWrite && <Button size="sm" variant="ghost" onClick={() => open(c)}>Edit<span className="sr-only"> {c.title}</span></Button>}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing?.id ? "Edit campaign" : "Add campaign"}>
        {editing && f && (
          <form onSubmit={(e) => { e.preventDefault(); save(); }} noValidate className="space-y-4">
            {error && <p role="alert" className="alert-error">{error}</p>}
            <Select label="Recipient" value={f.recipientId} error={errs.recipientId} onChange={(e) => set("recipientId", e.target.value)}>{recipients.map((r) => <option key={r.id} value={r.id}>{r.name}{r.verified ? "" : " (not verified: hidden from donors)"}</option>)}</Select>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input label="Title" value={f.title} error={errs.title} onChange={(e) => set("title", e.target.value)} />
              <Input label="URL name" value={f.slug} error={errs.slug} hint="Blank = from the title." onChange={(e) => set("slug", e.target.value)} />
            </div>
            <Textarea label="Purpose" rows={4} value={f.purpose} error={errs.purpose} onChange={(e) => set("purpose", e.target.value)} />
            <Input label="Image URL (https, optional)" value={f.image} error={errs.image} onChange={(e) => set("image", e.target.value)} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Input label="Suggested amounts (₹, comma separated)" value={f.presets} error={Object.entries(errs).find(([k]) => k.startsWith("presetAmounts"))?.[1]} onChange={(e) => set("presets", e.target.value)} />
              <Input label="Smallest donation (₹)" inputMode="decimal" value={f.minAmount} error={errs.minAmount} onChange={(e) => set("minAmount", e.target.value)} />
              <Input label="Goal (₹, optional)" inputMode="decimal" value={f.goal} error={errs.goal} onChange={(e) => set("goal", e.target.value)} />
              <Input label="Ends on (optional)" type="date" value={f.endsAt} error={errs.endsAt} onChange={(e) => set("endsAt", e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-saffron-600" checked={f.isActive} onChange={(e) => set("isActive", e.target.checked)} /> Open for donations</label>
            <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button><Button type="submit" loading={busy}>Save</Button></div>
          </form>
        )}
      </Modal>
    </>
  );
}
