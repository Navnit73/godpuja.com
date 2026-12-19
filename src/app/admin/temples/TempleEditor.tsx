"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Button from "@/components/ui/Button";
import { Input, Select, Textarea } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import { allCountries } from "@/lib/address";
import { api, ApiClientError } from "@/lib/api";
import { TEMPLE_SECTION_LABEL, TEMPLE_TYPE_LABEL, TEMPLE_TYPES, type TempleInput } from "@/lib/validation/temples";
import type { AdminTemple } from "@/server/services/temples";

type Form = Omit<TempleInput, "lat" | "lng"> & { lat: string; lng: string };
const empty: Form = {
  name: "", slug: "", shortDescription: "", description: "", images: [], country: "IN", region: "", city: "", address: "", postalCode: "", lat: "", lng: "", timezone: "Asia/Kolkata",
  deity: "", templeType: "mandir", history: "", significance: "", traditions: "", openingHours: "", visitorInfo: "", accessibility: "", events: [], phone: "", email: "", website: "", isFeatured: false,
};
const toForm = (t: AdminTemple): Form => ({ ...t, lat: t.lat == null ? "" : String(t.lat), lng: t.lng == null ? "" : String(t.lng) });
const num = (v: string) => (v.trim() === "" ? null : Number(v));
const COUNTRIES = allCountries();

/** Temple profile (PRD v1.1 §6.2). Operators edit this; verification and publishing live in the controls panel. */
export default function TempleEditor({ temple, canFeature }: { temple: AdminTemple | null; canFeature: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [f, setF] = useState<Form>(temple ? toForm(temple) : empty);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF({ ...f, [k]: v });
  const locked = temple?.status === "published";

  async function save() {
    setBusy(true); setError(null); setErrs({});
    const body = { ...f, lat: num(f.lat), lng: num(f.lng) };
    try {
      if (!temple) {
        const t = await api.post<AdminTemple>("/admin/temples", body);
        toast("Temple created as an unverified draft");
        router.push(`/admin/temples/${t.id}`);
        return;
      }
      const r = await api.patch<{ temple: AdminTemple; unverified: string[] }>(`/admin/temples/${temple.id}`, { temple: body, baseUpdatedAt: temple.updatedAt });
      toast(r.unverified.length ? `Saved. Needs re-verification: ${r.unverified.map((s) => TEMPLE_SECTION_LABEL[s as keyof typeof TEMPLE_SECTION_LABEL]).join(", ")}` : "Temple saved");
      router.refresh();
    } catch (e) {
      if (e instanceof ApiClientError) {
        const fields = Object.fromEntries(Object.entries(e.fields ?? {}).map(([k, v]) => [k.replace(/^temple\./, ""), v]));
        setErrs(fields); setError(e.fields ? "Please fix the highlighted fields." : e.message);
      } else setError("Something went wrong. Try again.");
    } finally { setBusy(false); }
  }

  const img = f.images;
  return (
    <form onSubmit={(e) => { e.preventDefault(); save(); }} noValidate className="space-y-6">
      {error && <p role="alert" className="alert-error">{error}</p>}
      <fieldset className="card grid gap-4 p-5 sm:grid-cols-2">
        <legend className="px-1 font-semibold">Name and description</legend>
        <Input label="Official name" value={f.name} error={errs.name} maxLength={150} onChange={(e) => set("name", e.target.value)} />
        <Input label="URL name" value={f.slug} error={errs.slug} disabled={locked} hint={locked ? "Fixed while published." : "Blank = made from the name."} onChange={(e) => set("slug", e.target.value)} />
        <div className="sm:col-span-2"><Textarea label="Short description" rows={2} maxLength={300} value={f.shortDescription} error={errs.shortDescription} onChange={(e) => set("shortDescription", e.target.value)} /></div>
        <div className="sm:col-span-2"><Textarea label="Full description (Markdown)" rows={6} value={f.description} error={errs.description} onChange={(e) => set("description", e.target.value)} /></div>
        <div className="space-y-2 sm:col-span-2">
          <p className="label">Images (https links; the first is the main image)</p>
          {img.map((im, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[2fr_1fr_auto]">
              <Input label={`Image ${i + 1} URL`} value={im.url} error={errs[`images.${i}.url`]} onChange={(e) => set("images", img.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} />
              <Input label="Description (alt text)" value={im.alt} onChange={(e) => set("images", img.map((x, j) => (j === i ? { ...x, alt: e.target.value } : x)))} />
              <Button variant="ghost" size="sm" className="self-end" onClick={() => set("images", img.filter((_, j) => j !== i))}>Remove</Button>
            </div>
          ))}
          {img.length < 12 && <Button variant="outline" size="sm" onClick={() => set("images", [...img, { url: "", alt: "" }])}>Add image</Button>}
        </div>
      </fieldset>

      <fieldset className="card grid gap-4 p-5 sm:grid-cols-2">
        <legend className="px-1 font-semibold">Location</legend>
        <Select label="Country" value={f.country} error={errs.country} disabled={locked} onChange={(e) => set("country", e.target.value)}>{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</Select>
        <Input label="State / region" value={f.region} onChange={(e) => set("region", e.target.value)} />
        <Input label="City" value={f.city} error={errs.city} disabled={locked} onChange={(e) => set("city", e.target.value)} />
        <Input label="Postal code" value={f.postalCode} onChange={(e) => set("postalCode", e.target.value)} />
        <div className="sm:col-span-2"><Input label="Full address" value={f.address} onChange={(e) => set("address", e.target.value)} /></div>
        <Input label="Latitude" inputMode="decimal" value={f.lat} error={errs.lat} onChange={(e) => set("lat", e.target.value)} />
        <Input label="Longitude" inputMode="decimal" value={f.lng} error={errs.lng} onChange={(e) => set("lng", e.target.value)} />
        <Input label="Time zone" value={f.timezone} error={errs.timezone} hint="Booking times are shown in this zone. Write it like Asia/Kolkata or America/New_York." onChange={(e) => set("timezone", e.target.value)} />
      </fieldset>

      <fieldset className="card grid gap-4 p-5 sm:grid-cols-2">
        <legend className="px-1 font-semibold">Deity, history and traditions</legend>
        <Input label="Main deity" value={f.deity} onChange={(e) => set("deity", e.target.value)} />
        <Select label="Type" value={f.templeType} onChange={(e) => set("templeType", e.target.value as Form["templeType"])}>{TEMPLE_TYPES.map((t) => <option key={t} value={t}>{TEMPLE_TYPE_LABEL[t]}</option>)}</Select>
        <div className="sm:col-span-2"><Textarea label="History (Markdown)" rows={5} value={f.history} onChange={(e) => set("history", e.target.value)} /></div>
        <div className="sm:col-span-2"><Textarea label="Significance" rows={3} value={f.significance} onChange={(e) => set("significance", e.target.value)} /></div>
        <div className="sm:col-span-2"><Textarea label="Traditions" rows={3} value={f.traditions} onChange={(e) => set("traditions", e.target.value)} /></div>
      </fieldset>

      <fieldset className="card grid gap-4 p-5">
        <legend className="px-1 font-semibold">Visitor information and events</legend>
        <Textarea label="Opening hours" rows={3} value={f.openingHours} hint="Include special schedules, e.g. festival hours." onChange={(e) => set("openingHours", e.target.value)} />
        <Textarea label="Visitor guidance" rows={3} value={f.visitorInfo} hint="Dress code, items not allowed, queue advice. Shown in booking confirmations." onChange={(e) => set("visitorInfo", e.target.value)} />
        <Textarea label="Accessibility" rows={2} value={f.accessibility} onChange={(e) => set("accessibility", e.target.value)} />
        <div className="space-y-2">
          <p className="label">Festivals and events</p>
          {f.events.map((ev, i) => (
            <div key={i} className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-3">
              <Input label="Title" value={ev.title} error={errs[`events.${i}.title`]} onChange={(e) => set("events", f.events.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
              <Input label="Starts" type="date" value={ev.startsOn} error={errs[`events.${i}.startsOn`]} onChange={(e) => set("events", f.events.map((x, j) => (j === i ? { ...x, startsOn: e.target.value } : x)))} />
              <Input label="Ends (optional)" type="date" value={ev.endsOn} error={errs[`events.${i}.endsOn`]} onChange={(e) => set("events", f.events.map((x, j) => (j === i ? { ...x, endsOn: e.target.value } : x)))} />
              <div className="sm:col-span-2"><Input label="Description (optional)" value={ev.description} onChange={(e) => set("events", f.events.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} /></div>
              <Button variant="ghost" size="sm" className="self-end" onClick={() => set("events", f.events.filter((_, j) => j !== i))}>Remove event</Button>
            </div>
          ))}
          <Button variant="outline" size="sm" onClick={() => set("events", [...f.events, { title: "", startsOn: "", endsOn: "", description: "" }])}>Add event</Button>
        </div>
      </fieldset>

      <fieldset className="card grid gap-4 p-5 sm:grid-cols-3">
        <legend className="px-1 font-semibold">Contact</legend>
        <Input label="Phone" type="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} />
        <Input label="Email" type="email" value={f.email} error={errs.email} onChange={(e) => set("email", e.target.value)} />
        <Input label="Official website" type="url" value={f.website} error={errs.website} onChange={(e) => set("website", e.target.value)} />
      </fieldset>

      {canFeature && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.isFeatured} onChange={(e) => set("isFeatured", e.target.checked)} className="h-4 w-4 accent-saffron-600" /> Feature this temple at the top of the directory</label>}
      {temple && temple.verification.verifiedSections.length > 0 && <p className="text-sm text-muted">Changing a verified section removes its “Verified” mark until GodPuja reviews it again.</p>}
      <div className="flex justify-end"><Button type="submit" loading={busy}>{temple ? "Save profile" : "Create temple"}</Button></div>
    </form>
  );
}
