"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Button from "@/components/ui/Button";
import EmptyState from "@/components/ui/EmptyState";
import { Input, Select, Textarea } from "@/components/ui/Field";
import Modal from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { api, ApiClientError } from "@/lib/api";
import { formatMoney, paiseToRupees, rupeesToPaise } from "@/lib/money";
import { WEEKDAYS } from "@/lib/slots";
import { DEVOTEE_FIELD_LABEL, DEVOTEE_FIELDS, ONLINE_PAYMENT, ONLINE_PAYMENT_LABEL, PRICING_LABEL, PRICING_MODELS, type DevoteeField, type OnlinePayment, type PricingModel } from "@/lib/validation/temples";
import type { AdminTempleService } from "@/server/services/temple-services";

type Ex = { date: string; closed: boolean; times: string; capacity: string; note: string };
type Form = {
  name: string; slug: string; description: string; deity: string; image: string; durationMinutes: string; language: string; inclusions: string; requiredFields: DevoteeField[];
  pricingModel: PricingModel; price: string; currency: string; leadTimeHours: string; cancellationPolicy: string; confirmationMode: "instant" | "approval"; onlinePayment: OnlinePayment; isActive: boolean;
  capacity: string; weekly: string[]; exceptions: Ex[];
};
const blank: Form = {
  name: "", slug: "", description: "", deity: "", image: "", durationMinutes: "60", language: "", inclusions: "", requiredFields: [], pricingModel: "fixed", price: "", currency: "INR",
  leadTimeHours: "24", cancellationPolicy: "", confirmationMode: "approval", onlinePayment: "optional", isActive: true, capacity: "1", weekly: Array(7).fill(""), exceptions: [],
};
const splitTimes = (v: string) => v.split(/[,\s]+/).map((t) => t.trim()).filter(Boolean).map((t) => (/^\d:\d\d$/.test(t) ? `0${t}` : t));
const toForm = (s: AdminTempleService): Form => ({
  name: s.name, slug: s.slug, description: s.description, deity: s.deity, image: s.image, durationMinutes: String(s.durationMinutes), language: s.language, inclusions: s.inclusions.join("\n"),
  requiredFields: s.requiredFields, pricingModel: s.pricingModel, price: paiseToRupees(s.price), currency: s.currency, leadTimeHours: String(s.leadTimeHours), cancellationPolicy: s.cancellationPolicy,
  confirmationMode: s.confirmationMode, onlinePayment: s.onlinePayment, isActive: s.isActive, capacity: String(s.schedule.capacity),
  weekly: WEEKDAYS.map((_, d) => s.schedule.weekly.filter((w) => w.day === d).flatMap((w) => w.times).join(", ")),
  exceptions: s.schedule.exceptions.map((e) => ({ date: e.date, closed: e.closed, times: e.times.join(", "), capacity: e.capacity == null ? "" : String(e.capacity), note: e.note })),
});
const int = (v: string, d = 0) => (v.trim() === "" ? d : /^\d+$/.test(v.trim()) ? Number(v) : -1);
function toBody(f: Form) {
  const price = rupeesToPaise(f.price);
  return {
    name: f.name, slug: f.slug, description: f.description, deity: f.deity, image: f.image, durationMinutes: int(f.durationMinutes, 60), language: f.language,
    inclusions: f.inclusions.split("\n").map((s) => s.trim()).filter(Boolean), requiredFields: f.requiredFields, pricingModel: f.pricingModel,
    price: price == null ? 0 : Number.isNaN(price) ? -1 : price, currency: f.currency, leadTimeHours: int(f.leadTimeHours), cancellationPolicy: f.cancellationPolicy,
    confirmationMode: f.confirmationMode, onlinePayment: f.onlinePayment, isActive: f.isActive,
    schedule: {
      capacity: int(f.capacity, 1),
      weekly: f.weekly.map((v, day) => ({ day, times: splitTimes(v) })).filter((w) => w.times.length),
      exceptions: f.exceptions.map((e) => ({ date: e.date, closed: e.closed, times: e.closed ? [] : splitTimes(e.times), capacity: e.capacity.trim() ? int(e.capacity) : null, note: e.note })),
    },
  };
}

export default function ServicesPanel({ templeId, services, canWrite }: { templeId: string; services: AdminTempleService[]; canWrite: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState<{ id: string | null; base: string; form: Form } | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const f = editing?.form;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => editing && setEditing({ ...editing, form: { ...editing.form, [k]: v } });

  async function save() {
    if (!editing) return;
    setBusy(true); setError(null); setErrs({});
    try {
      const body = toBody(editing.form);
      if (editing.id) {
        const r = await api.patch<{ conflicts: number }>(`/admin/temple-services/${editing.id}`, { service: body, baseUpdatedAt: editing.base });
        toast(r.conflicts ? `Saved. ${r.conflicts} future time(s) keep existing bookings that no longer fit the schedule — see Slots.` : "Service saved");
      } else { await api.post(`/admin/temples/${templeId}/services`, body); toast("Service added"); }
      setEditing(null); router.refresh();
    } catch (e) {
      if (e instanceof ApiClientError) {
        setErrs(Object.fromEntries(Object.entries(e.fields ?? {}).map(([k, v]) => [k.replace(/^service\./, ""), v])));
        setError(e.fields ? "Please fix the highlighted fields." : e.message);
      } else setError("Something went wrong.");
    } finally { setBusy(false); }
  }
  // Server errors for schedule.weekly.N refer to the Nth day that HAS times (empty days are dropped before sending).
  const weeklyDays = f ? f.weekly.map((v, day) => ({ day, n: splitTimes(v).length })).filter((w) => w.n).map((w) => w.day) : [];
  const weeklyError = (day: number) => {
    for (const [k, v] of Object.entries(errs)) {
      const m = /^schedule\.weekly(?:\.(\d+))?/.exec(k);
      if (m && (m[1] === undefined ? day === -1 : weeklyDays[Number(m[1])] === day)) return v;
    }
    return undefined;
  };
  async function remove(s: AdminTempleService) {
    if (!confirm(`Delete ${s.name}? A service with bookings cannot be deleted — switch it off instead.`)) return;
    try { await api.delete(`/admin/temple-services/${s.id}`); toast("Service deleted"); router.refresh(); }
    catch (e) { toast(e instanceof ApiClientError ? e.message : "Could not delete", "error"); }
  }

  return (
    <section aria-labelledby="svc-h" className="card p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 p-5 pb-3">
        <h2 id="svc-h" className="text-lg font-semibold">Poojas offered at this temple</h2>
        {canWrite && <Button size="sm" onClick={() => { setErrs({}); setError(null); setEditing({ id: null, base: "", form: blank }); }}>Add pooja</Button>}
      </div>
      {services.length === 0 ? <EmptyState title="No poojas yet" description="Each temple sets its own poojas, prices, terms and times." /> : (
        <table className="data-table">
          <caption className="sr-only">Poojas at this temple</caption>
          <thead><tr><th scope="col">Pooja</th><th scope="col">Price</th><th scope="col">Confirmation</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{services.map((s) => (
            <tr key={s.id}>
              <td className="font-medium">{s.name}<span className="block text-xs font-normal text-muted">{s.schedule.weekly.reduce((n, w) => n + w.times.length, 0)} weekly times · {s.schedule.capacity} per time</span></td>
              <td>{s.pricingModel === "quote" ? "On request" : `${s.pricingModel === "fixed" ? "" : "From "}${formatMoney(s.price, s.currency)}`}</td>
              <td>{s.confirmationMode === "instant" ? "Instant" : "Temple approves"}</td>
              <td>{s.isActive ? <span className="badge-success">On</span> : <span className="badge-muted">Off</span>}</td>
              <td className="whitespace-nowrap text-right">
                <Link href={`/admin/temples/${templeId}/services/${s.id}`} className="btn-ghost btn-sm">Slots</Link>
                {canWrite && <Button variant="ghost" size="sm" onClick={() => { setErrs({}); setError(null); setEditing({ id: s.id, base: s.updatedAt, form: toForm(s) }); }}>Edit<span className="sr-only"> {s.name}</span></Button>}
                {canWrite && <Button variant="ghost" size="sm" onClick={() => remove(s)}>Delete<span className="sr-only"> {s.name}</span></Button>}
              </td>
            </tr>
          ))}</tbody>
        </table>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)} dismissible={false} title={editing?.id ? "Edit pooja" : "Add pooja"}>
        {editing && f && (
          <form onSubmit={(e) => { e.preventDefault(); save(); }} noValidate className="space-y-4">
            {error && <p role="alert" className="alert-error">{error}</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              <Input label="Name" value={f.name} error={errs.name} onChange={(e) => set("name", e.target.value)} />
              <Input label="URL name" value={f.slug} error={errs.slug} hint="Blank = from the name." onChange={(e) => set("slug", e.target.value)} />
              <Input label="Deity / tradition" value={f.deity} onChange={(e) => set("deity", e.target.value)} />
              <Input label="Language" value={f.language} onChange={(e) => set("language", e.target.value)} />
              <Input label="Duration (minutes)" inputMode="numeric" value={f.durationMinutes} error={errs.durationMinutes} onChange={(e) => set("durationMinutes", e.target.value)} />
              <Input label="Image URL (https, optional)" value={f.image} error={errs.image} onChange={(e) => set("image", e.target.value)} />
            </div>
            <Textarea label="Description" rows={3} value={f.description} onChange={(e) => set("description", e.target.value)} />
            <Textarea label="What is included (one per line)" rows={3} value={f.inclusions} onChange={(e) => set("inclusions", e.target.value)} />
            <fieldset><legend className="label">Devotee details to ask for (besides names)</legend>
              <div className="flex flex-wrap gap-4 text-sm">{DEVOTEE_FIELDS.map((d) => (
                <label key={d} className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-saffron-600" checked={f.requiredFields.includes(d)} onChange={(e) => set("requiredFields", e.target.checked ? [...f.requiredFields, d] : f.requiredFields.filter((x) => x !== d))} /> {DEVOTEE_FIELD_LABEL[d]}</label>
              ))}</div>
            </fieldset>
            <div className="grid gap-3 sm:grid-cols-3">
              <Select label="Pricing" value={f.pricingModel} onChange={(e) => set("pricingModel", e.target.value as PricingModel)}>{PRICING_MODELS.map((m) => <option key={m} value={m}>{PRICING_LABEL[m]}</option>)}</Select>
              {f.pricingModel !== "quote" && <Input label={f.pricingModel === "donation" ? "Minimum offering (₹)" : "Price (₹)"} inputMode="decimal" value={f.price} error={errs.price} onChange={(e) => set("price", e.target.value)} />}
              <Select label="Confirmation" value={f.confirmationMode} onChange={(e) => set("confirmationMode", e.target.value as "instant" | "approval")}><option value="approval">Temple approves each request</option><option value="instant">Instant (only if slots are reliable)</option></Select>
              {f.pricingModel !== "quote" && <Select label="Payment" value={f.onlinePayment} onChange={(e) => set("onlinePayment", e.target.value as OnlinePayment)}>{ONLINE_PAYMENT.map((m) => <option key={m} value={m}>{ONLINE_PAYMENT_LABEL[m]}</option>)}</Select>}
              <Input label="Book at least (hours ahead)" inputMode="numeric" value={f.leadTimeHours} error={errs.leadTimeHours} onChange={(e) => set("leadTimeHours", e.target.value)} />
            </div>
            <Textarea label="Cancellation terms" rows={2} value={f.cancellationPolicy} error={errs.cancellationPolicy} onChange={(e) => set("cancellationPolicy", e.target.value)} />

            <fieldset className="space-y-3 rounded-lg border border-border p-3">
              <legend className="px-1 font-semibold">Schedule (temple local time)</legend>
              {weeklyError(-1) && <p role="alert" className="text-sm text-danger">{weeklyError(-1)}</p>}
              <Input label="Bookings per time" inputMode="numeric" value={f.capacity} error={errs["schedule.capacity"]} onChange={(e) => set("capacity", e.target.value)} />
              <div className="grid gap-2 sm:grid-cols-2">{WEEKDAYS.map((d, i) => (
                <Input key={d} label={d} placeholder="e.g. 06:30, 18:00" value={f.weekly[i]} error={weeklyError(i)} onChange={(e) => set("weekly", f.weekly.map((x, j) => (j === i ? e.target.value : x)))} />
              ))}</div>
              <p className="label">Blackout dates and festival schedules</p>
              {f.exceptions.map((ex, i) => (
                <div key={i} className="grid gap-2 rounded-lg bg-sandal-100 p-2 sm:grid-cols-4">
                  <Input label="Date" type="date" value={ex.date} error={errs[`schedule.exceptions.${i}.date`]} onChange={(e) => set("exceptions", f.exceptions.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)))} />
                  <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-saffron-600" checked={ex.closed} onChange={(e) => set("exceptions", f.exceptions.map((x, j) => (j === i ? { ...x, closed: e.target.checked } : x)))} /> Closed</label>
                  {!ex.closed && <Input label="Times that day" value={ex.times} onChange={(e) => set("exceptions", f.exceptions.map((x, j) => (j === i ? { ...x, times: e.target.value } : x)))} />}
                  {!ex.closed && <Input label="Per time (optional)" inputMode="numeric" value={ex.capacity} onChange={(e) => set("exceptions", f.exceptions.map((x, j) => (j === i ? { ...x, capacity: e.target.value } : x)))} />}
                  <div className="sm:col-span-3"><Input label="Note" value={ex.note} placeholder="e.g. Maha Shivaratri" onChange={(e) => set("exceptions", f.exceptions.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))} /></div>
                  <Button variant="ghost" size="sm" className="self-end" onClick={() => set("exceptions", f.exceptions.filter((_, j) => j !== i))}>Remove</Button>
                </div>
              ))}
              {errs["schedule.exceptions"] && <p className="field-error">{errs["schedule.exceptions"]}</p>}
              <Button variant="outline" size="sm" onClick={() => set("exceptions", [...f.exceptions, { date: "", closed: true, times: "", capacity: "", note: "" }])}>Add date</Button>
              <p className="text-xs text-muted">Changing the schedule never removes existing bookings: a booked time that no longer fits stays, closed to new bookings.</p>
            </fieldset>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.isActive} onChange={(e) => set("isActive", e.target.checked)} className="h-4 w-4 accent-saffron-600" /> Bookable</label>
            <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button><Button type="submit" loading={busy}>{editing.id ? "Save" : "Add pooja"}</Button></div>
          </form>
        )}
      </Modal>
    </section>
  );
}
