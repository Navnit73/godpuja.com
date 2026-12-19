"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Button from "@/components/ui/Button";
import EmptyState from "@/components/ui/EmptyState";
import { Input, Select, Textarea } from "@/components/ui/Field";
import Modal from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { api, ApiClientError } from "@/lib/api";
import { PANDIT_SERVICES, panditServiceLabel } from "@/lib/validation/pandits";
import { WEEKDAYS } from "@/lib/slots";
import { formatRating } from "@/lib/rating";
import type { Away } from "@/lib/pandit-availability";
import { VERIFICATION_LABEL, VERIFICATION_STATUSES, type VerificationStatus } from "@/lib/validation/temples";
import type { AdminPandit } from "@/server/services/pandits";

type Form = { name: string; slug: string; photo: string; intro: string; experienceYears: string; credentials: string; languages: string; traditions: string; services: string[]; countries: string; cities: string; homeVisits: boolean; online: boolean; vstatus: VerificationStatus; evidence: string; reviewer: string; phone: string; email: string; isActive: boolean;
  timezone: string; hours: { start: string; end: string }[]; away: Away[] };
const noHours = () => WEEKDAYS.map(() => ({ start: "", end: "" }));
const blank: Form = { timezone: "Asia/Kolkata", hours: noHours(), away: [],  name: "", slug: "", photo: "", intro: "", experienceYears: "", credentials: "", languages: "", traditions: "", services: [], countries: "IN", cities: "", homeVisits: true, online: false, vstatus: "unverified", evidence: "", reviewer: "", phone: "", email: "", isActive: true };
const csv = (v: string) => v.split(",").map((s) => s.trim()).filter(Boolean);
const toForm = (p: AdminPandit): Form => ({
  name: p.name, slug: p.slug, photo: p.photo, intro: p.intro, experienceYears: p.experienceYears == null ? "" : String(p.experienceYears), credentials: p.credentials,
  languages: p.languages.join(", "), traditions: p.traditions.join(", "), services: p.services, countries: p.coverage.countries.join(", "), cities: p.coverage.cities.join(", "),
  homeVisits: p.coverage.homeVisits, online: p.coverage.online, vstatus: p.verification.status, evidence: p.verification.evidence, reviewer: p.verification.reviewer, phone: p.phone, email: p.email, isActive: p.isActive,
  timezone: p.availability.timezone, away: p.availability.away,
  hours: WEEKDAYS.map((_, d) => { const w = p.availability.weekly.find((x) => x.day === d); return { start: w?.start ?? "", end: w?.end ?? "" }; }),
});
const toBody = (f: Form) => ({
  name: f.name, slug: f.slug, photo: f.photo, intro: f.intro, experienceYears: f.experienceYears.trim() === "" ? null : /^\d+$/.test(f.experienceYears.trim()) ? Number(f.experienceYears) : -1,
  credentials: f.credentials, languages: csv(f.languages), traditions: csv(f.traditions), services: f.services,
  coverage: { countries: csv(f.countries), cities: csv(f.cities), homeVisits: f.homeVisits, online: f.online },
  verification: { status: f.vstatus, evidence: f.evidence, reviewer: f.reviewer }, phone: f.phone, email: f.email, isActive: f.isActive,
  availability: { timezone: f.timezone, weekly: f.hours.flatMap((h, day) => (h.start || h.end ? [{ day, start: h.start, end: h.end }] : [])), away: f.away },
});

export default function PanditsClient({ initial, canWrite }: { initial: AdminPandit[]; canWrite: boolean }) {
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
      if (editing.id) await api.patch(`/admin/pandits/${editing.id}`, { pandit: body, baseUpdatedAt: editing.base }); else await api.post("/admin/pandits", body);
      toast("Profile saved"); setEditing(null); router.refresh();
    } catch (e) {
      if (e instanceof ApiClientError) { setErrs(Object.fromEntries(Object.entries(e.fields ?? {}).map(([k, v]) => [k.replace(/^pandit\./, ""), v]))); setError(e.fields ? "Please fix the highlighted fields." : e.message); }
      else setError("Something went wrong.");
    } finally { setBusy(false); }
  }
  async function remove(p: AdminPandit) {
    if (!confirm(`Delete ${p.name}? A Pandit with bookings cannot be deleted — switch the profile off instead.`)) return;
    try { await api.delete(`/admin/pandits/${p.id}`); toast("Deleted"); router.refresh(); } catch (e) { toast(e instanceof ApiClientError ? e.message : "Could not delete", "error"); }
  }

  return (
    <>
      {canWrite && <div className="mb-4 flex justify-end"><Button onClick={() => { setErrs({}); setError(null); setEditing({ id: null, base: "", form: blank }); }}>Add Pandit</Button></div>}
      <div className="card overflow-x-auto p-0">
        {initial.length === 0 ? <EmptyState title="No Pandits yet" description="Add a profile, check their credentials and mark it verified to make it public." /> : (
          <table className="data-table">
            <caption className="sr-only">Pandits</caption>
            <thead><tr><th scope="col">Name</th><th scope="col">Ceremonies</th><th scope="col">Coverage</th><th scope="col">Rating</th><th scope="col">Verification</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{initial.map((p) => (
              <tr key={p.id}>
                <td className="font-medium">{p.name}{!p.isActive && <span className="badge-muted ml-2">Off</span>}<span className="block text-xs font-normal text-muted">{p.languages.join(", ")}</span></td>
                <td className="text-sm">{p.services.map(panditServiceLabel).join(", ") || "—"}</td>
                <td className="text-sm">{[p.coverage.homeVisits && (p.coverage.cities.join(", ") || "Home visits"), p.coverage.online && "Online"].filter(Boolean).join(" · ")}</td>
                <td className="text-sm">{p.rating.count ? `${formatRating(p.rating.avg)} ★ (${p.rating.count})` : "—"}</td>
                <td><span className={p.verification.status === "verified" ? "badge-success" : "badge-muted"}>{VERIFICATION_LABEL[p.verification.status]}</span></td>
                <td className="whitespace-nowrap text-right">{canWrite && <><Button variant="ghost" size="sm" onClick={() => { setErrs({}); setError(null); setEditing({ id: p.id, base: p.updatedAt, form: toForm(p) }); }}>Edit<span className="sr-only"> {p.name}</span></Button><Button variant="ghost" size="sm" onClick={() => remove(p)}>Delete<span className="sr-only"> {p.name}</span></Button></>}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      <Modal open={!!editing} onClose={() => setEditing(null)} dismissible={false} title={editing?.id ? "Edit Pandit" : "Add Pandit"}>
        {editing && f && (
          <form onSubmit={(e) => { e.preventDefault(); save(); }} noValidate className="space-y-4">
            {error && <p role="alert" className="alert-error">{error}</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              <Input label="Name" value={f.name} error={errs.name} onChange={(e) => set("name", e.target.value)} />
              <Input label="Photo URL (https)" value={f.photo} error={errs.photo} onChange={(e) => set("photo", e.target.value)} />
              <Input label="Years of experience" inputMode="numeric" value={f.experienceYears} error={errs.experienceYears} onChange={(e) => set("experienceYears", e.target.value)} />
              <Input label="Languages (comma separated)" value={f.languages} onChange={(e) => set("languages", e.target.value)} />
              <Input label="Traditions / specialisations" value={f.traditions} onChange={(e) => set("traditions", e.target.value)} />
              <Input label="Cities served (comma separated)" value={f.cities} onChange={(e) => set("cities", e.target.value)} />
              <Input label="Countries served" hint="2-letter codes separated by commas, e.g. IN, US, GB" value={f.countries} error={Object.entries(errs).find(([k]) => k.startsWith("coverage.countries"))?.[1]} onChange={(e) => set("countries", e.target.value.toUpperCase())} />
            </div>
            <Textarea label="Introduction (public)" rows={3} value={f.intro} onChange={(e) => set("intro", e.target.value)} />
            <Textarea label="Credentials (public, only what has been checked)" rows={2} value={f.credentials} onChange={(e) => set("credentials", e.target.value)} />
            <fieldset><legend className="label">Ceremonies</legend><div className="flex flex-wrap gap-3 text-sm">{PANDIT_SERVICES.map((s) => (
              <label key={s.key} className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-saffron-600" checked={f.services.includes(s.key)} onChange={(e) => set("services", e.target.checked ? [...f.services, s.key] : f.services.filter((x) => x !== s.key))} /> {s.label}</label>
            ))}</div></fieldset>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-saffron-600" checked={f.homeVisits} onChange={(e) => set("homeVisits", e.target.checked)} /> Home / venue visits</label>
              <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-saffron-600" checked={f.online} onChange={(e) => set("online", e.target.checked)} /> Online</label>
            </div>
            {errs["coverage.online"] && <p className="field-error">{errs["coverage.online"]}</p>}
            <fieldset className="space-y-3 rounded-lg border border-border p-3">
              <legend className="px-1 font-semibold">Availability</legend>
              <p className="text-xs text-muted">Leave every day empty if hours are not fixed. Staff cannot assign the Pandit outside these hours, on away dates, or over another booking.</p>
              <Input label="Time zone" hint="e.g. Asia/Kolkata or America/New_York" value={f.timezone} error={errs["availability.timezone"]} onChange={(e) => set("timezone", e.target.value)} />
              <div className="grid gap-2 sm:grid-cols-2">{WEEKDAYS.map((w, d) => (
                <div key={w} className="flex items-end gap-2">
                  <Input label={`${w} from`} type="time" value={f.hours[d].start} onChange={(e) => set("hours", f.hours.map((h, i) => (i === d ? { ...h, start: e.target.value } : h)))} />
                  <Input label={`${w} to`} type="time" value={f.hours[d].end} onChange={(e) => set("hours", f.hours.map((h, i) => (i === d ? { ...h, end: e.target.value } : h)))} />
                </div>
              ))}</div>
              {Object.entries(errs).find(([k]) => k.startsWith("availability.weekly"))?.[1] && <p className="field-error">Check the hours: each day needs a start and an end after it.</p>}
              <div className="space-y-2">
                <p className="label">Away dates</p>
                {f.away.map((a, i) => (
                  <div key={i} className="flex flex-wrap items-end gap-2">
                    <Input label="From" type="date" value={a.from} onChange={(e) => set("away", f.away.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)))} />
                    <Input label="To" type="date" value={a.to} error={errs[`availability.away.${i}.to`]} onChange={(e) => set("away", f.away.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)))} />
                    <Input label="Note" value={a.note} onChange={(e) => set("away", f.away.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))} />
                    <Button variant="ghost" size="sm" onClick={() => set("away", f.away.filter((_, j) => j !== i))}>Remove<span className="sr-only"> away dates {i + 1}</span></Button>
                  </div>
                ))}
                <Button variant="outline" size="sm" onClick={() => set("away", [...f.away, { from: "", to: "", note: "" }])}>Add away dates</Button>
              </div>
            </fieldset>
            <fieldset className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-2">
              <legend className="px-1 font-semibold">Verification (admin approval)</legend>
              <Select label="Status" value={f.vstatus} onChange={(e) => set("vstatus", e.target.value as VerificationStatus)}>{VERIFICATION_STATUSES.map((s) => <option key={s} value={s}>{VERIFICATION_LABEL[s]}</option>)}</Select>
              <Input label="Reviewer" value={f.reviewer} error={errs["verification.reviewer"]} onChange={(e) => set("reviewer", e.target.value)} />
              <div className="sm:col-span-2"><Textarea label="Evidence reviewed" rows={2} value={f.evidence} onChange={(e) => set("evidence", e.target.value)} /></div>
            </fieldset>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input label="Phone (private)" type="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} />
              <Input label="Email (private)" type="email" value={f.email} error={errs.email} onChange={(e) => set("email", e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.isActive} onChange={(e) => set("isActive", e.target.checked)} className="h-4 w-4 accent-saffron-600" /> Active</label>
            <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button><Button type="submit" loading={busy}>Save</Button></div>
          </form>
        )}
      </Modal>
    </>
  );
}
