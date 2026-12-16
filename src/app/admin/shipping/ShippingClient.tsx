"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Button from "@/components/ui/Button";
import EmptyState from "@/components/ui/EmptyState";
import { Input, Select } from "@/components/ui/Field";
import Modal from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { countryName } from "@/lib/address";
import { api, ApiClientError } from "@/lib/api";
import { formatMoney, paiseToRupees, rupeesToPaise } from "@/lib/money";
import type { AdminShippingRate } from "@/server/services/shipping";

type Form = { country: string; flatFee: string; freeOver: string; isActive: boolean };
const money = (v: string) => { const p = rupeesToPaise(v); return p === null ? null : Number.isNaN(p) ? -1 : p; };

export default function ShippingClient({ initial, countries }: { initial: AdminShippingRate[]; countries: { code: string; name: string }[] }) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState<{ id: string | null; base: string; form: Form } | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<AdminShippingRate | null>(null);
  const set = (k: keyof Form, v: string | boolean) => editing && setEditing({ ...editing, form: { ...editing.form, [k]: v } });
  const name = (c: string) => countryName(c) ?? c;

  async function save() {
    if (!editing) return;
    const f = editing.form;
    setErrs({}); setError(null); setBusy(true);
    try {
      const body = { country: f.country, flatFee: money(f.flatFee) ?? 0, freeOver: money(f.freeOver), isActive: f.isActive };
      if (editing.id) await api.patch(`/admin/shipping-rates/${editing.id}`, { ...body, baseUpdatedAt: editing.base }); else await api.post("/admin/shipping-rates", body);
      toast("Shipping rate saved"); setEditing(null); router.refresh();
    } catch (e) {
      if (e instanceof ApiClientError) { setErrs(e.fields ?? {}); setError(e.fields ? "Please fix the highlighted fields." : e.message); } else setError("Something went wrong. Try again.");
    } finally { setBusy(false); }
  }
  async function remove() {
    if (!removing) return;
    setBusy(true);
    try { await api.delete(`/admin/shipping-rates/${removing.id}`); toast("Shipping rate deleted"); setRemoving(null); router.refresh(); }
    catch (e) { setError(e instanceof ApiClientError ? e.message : "Could not delete."); } finally { setBusy(false); }
  }

  const f = editing?.form;
  return (
    <>
      <div className="mb-4 flex justify-end"><Button onClick={() => { setErrs({}); setError(null); setEditing({ id: null, base: "", form: { country: "IN", flatFee: "", freeOver: "", isActive: true } }); }}>Add shipping rate</Button></div>
      <div className="card overflow-x-auto p-0">
        {initial.length === 0 ? <EmptyState title="No shipping rates" description="Every order uses the default rate. Add a country to charge differently or to start delivering there." /> : (
          <table className="data-table">
            <caption className="sr-only">Shipping rates</caption>
            <thead><tr><th scope="col">Country</th><th scope="col">Shipping</th><th scope="col">Free over</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{initial.map((r) => (
              <tr key={r.id}>
                <td className="font-medium">{name(r.country)}</td>
                <td>{r.flatFee ? formatMoney(r.flatFee) : "Free"}</td>
                <td>{r.freeOver === null ? "Never" : formatMoney(r.freeOver)}</td>
                <td><span className={r.isActive ? "badge-success" : "badge-muted"}>{r.isActive ? "Delivering" : "Off"}</span></td>
                <td className="whitespace-nowrap text-right">
                  <Button variant="ghost" size="sm" aria-label={`Edit ${name(r.country)}`} onClick={() => { setErrs({}); setError(null); setEditing({ id: r.id, base: r.updatedAt, form: { country: r.country, flatFee: paiseToRupees(r.flatFee), freeOver: paiseToRupees(r.freeOver), isActive: r.isActive } }); }}>Edit</Button>
                  <Button variant="ghost" size="sm" aria-label={`Delete ${name(r.country)}`} onClick={() => { setError(null); setRemoving(r); }}>Delete</Button>
                </td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing?.id ? "Edit shipping rate" : "Add shipping rate"}>
        {editing && f && (
          <form onSubmit={(e) => { e.preventDefault(); save(); }} noValidate className="space-y-4">
            {error && <p role="alert" className="alert-error">{error}</p>}
            <Select label="Destination country" value={f.country} disabled={!!editing.id} error={errs.country} onChange={(e) => set("country", e.target.value)}>{countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</Select>
            <Input label="Shipping charge (₹)" inputMode="decimal" value={f.flatFee} error={errs.flatFee} hint="0 = free shipping to this country." onChange={(e) => set("flatFee", e.target.value)} />
            <Input label="Free shipping over (₹, optional)" inputMode="decimal" value={f.freeOver} error={errs.freeOver} hint="Blank = never free by order value." onChange={(e) => set("freeOver", e.target.value)} />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.isActive} onChange={(e) => set("isActive", e.target.checked)} className="h-4 w-4 accent-saffron-600" /> Deliver to this country</label>
            <div className="flex justify-end gap-2 pt-2"><Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button><Button type="submit" loading={busy}>{editing.id ? "Save changes" : "Add rate"}</Button></div>
          </form>
        )}
      </Modal>
      <Modal open={!!removing} onClose={() => setRemoving(null)} title="Delete this shipping rate?">
        <p className="text-sm text-muted">New orders to {removing ? name(removing.country) : "this country"} will use the default rate, and only be possible if the country is in SHIPPING_COUNTRIES. Past orders keep their figures.</p>
        {error && <p role="alert" className="alert-error mt-3">{error}</p>}
        <div className="mt-5 flex justify-end gap-2"><Button variant="outline" onClick={() => setRemoving(null)}>Keep</Button><Button variant="danger" onClick={remove} loading={busy}>Delete rate</Button></div>
      </Modal>
    </>
  );
}
