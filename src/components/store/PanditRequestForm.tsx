"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import Button from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Field";
import { api, ApiClientError } from "@/lib/api";
import { PANDIT_SERVICES } from "@/lib/validation/pandits";

type Props = { pandits: { id: string; name: string }[]; countries: { code: string; name: string }[]; account: "signed_out" | "unverified" | "ok"; name: string };

/** Request a Pandit at home / a venue, or online (PRD v1.1 §10.3). Operations confirm and assign; nothing is charged now. */
export default function PanditRequestForm({ pandits, countries, account, name }: Props) {
  const router = useRouter();
  const [f, setF] = useState({ type: "home" as "home" | "online", category: "griha-pravesh", panditId: "", day: "", time: "10:00", timezone: "", language: "", meeting: "", sankalpa: "", instructions: "" });
  const [venue, setVenue] = useState({ line1: "", line2: "", city: "", state: "", postalCode: "", country: "IN" });
  const [contact, setContact] = useState({ name, phone: "" });
  const [devotee, setDevotee] = useState({ name, gotra: "" });
  const [agree, setAgree] = useState(false);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const key = useRef("");
  const set = (k: keyof typeof f, v: string) => setF({ ...f, [k]: v });

  async function submit() {
    setBusy(true); setError(null); setErrs({});
    key.current ||= crypto.randomUUID();
    try {
      const r = await api.post<{ id: string }>("/bookings", {
        type: f.type, category: f.category, panditId: f.panditId || null, day: f.day, time: f.time, timezone: f.timezone.trim() || Intl.DateTimeFormat().resolvedOptions().timeZone, language: f.language,
        venue: f.type === "home" ? { name: contact.name, ...venue } : null, meeting: f.type === "online" ? f.meeting : "",
        contact, devotees: [{ name: devotee.name, gotra: devotee.gotra, nakshatra: "", rashi: "", dateOfBirth: "" }], sankalpa: f.sankalpa, instructions: f.instructions, acceptTerms: agree,
      }, { "Idempotency-Key": key.current });
      router.push(`/account/bookings/${r.id}?new=1`);
    } catch (e) {
      key.current = "";
      if (e instanceof ApiClientError) { setErrs(e.fields ?? {}); setError(e.message === "Invalid input" ? "Please check the highlighted fields." : e.message); } else setError("Something went wrong. Try again.");
      setBusy(false);
    }
  }

  if (account === "signed_out") return <div className="panel p-5"><p className="font-medium">Sign in to request a Pandit</p><p className="mt-1 text-sm text-muted">We keep your request and every update in your account.</p><Link href="/login?next=%2Fbook-a-pooja" className="btn-primary mt-4">Sign in or create an account</Link></div>;
  if (account === "unverified") return <div className="panel p-5"><p className="font-medium">Please confirm your email first</p><p className="mt-1 text-sm text-muted">We confirm your Pandit booking by email.</p><Link href="/account" className="btn-outline mt-4">Go to my account</Link></div>;
  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate className="panel space-y-5 p-5 sm:p-6" aria-labelledby="req-h">
      <h2 id="req-h" className="font-sans text-xl font-semibold">Request a Pandit</h2>
      {error && <p role="alert" className="alert-error">{error}</p>}
      <fieldset>
        <legend className="label">Where</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="radio" name="type" checked={f.type === "home"} onChange={() => set("type", "home")} className="accent-saffron-600" /> At home or another venue</label>
          <label className="flex items-center gap-2"><input type="radio" name="type" checked={f.type === "online"} onChange={() => set("type", "online")} className="accent-saffron-600" /> Online / live</label>
        </div>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Ceremony" value={f.category} error={errs.category} onChange={(e) => set("category", e.target.value)}>{PANDIT_SERVICES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select>
        {pandits.length > 0 && <Select label="Preferred Pandit (optional)" value={f.panditId} error={errs.panditId} onChange={(e) => set("panditId", e.target.value)}><option value="">No preference</option>{pandits.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>}
        <Input label="Preferred date" type="date" value={f.day} error={errs.day} onChange={(e) => set("day", e.target.value)} />
        <Input label="Preferred time" type="time" value={f.time} error={errs.time} onChange={(e) => set("time", e.target.value)} />
        <Input label="Time zone (optional)" value={f.timezone} error={errs.timezone} placeholder="e.g. Asia/Kolkata" hint="Leave blank to use your device's time zone. The date and time above are in this zone." onChange={(e) => set("timezone", e.target.value)} />
        <Input label="Language (optional)" value={f.language} maxLength={60} placeholder="e.g. Hindi, Tamil" onChange={(e) => set("language", e.target.value)} />
      </div>
      {f.type === "home" ? (
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-2 font-sans font-semibold">Venue address</legend>
          <div className="sm:col-span-2"><Input label="Address" autoComplete="address-line1" value={venue.line1} error={errs["venue.line1"]} onChange={(e) => setVenue({ ...venue, line1: e.target.value })} /></div>
          <div className="sm:col-span-2"><Input label="Address line 2 (optional)" autoComplete="address-line2" value={venue.line2} onChange={(e) => setVenue({ ...venue, line2: e.target.value })} /></div>
          <Input label="City" autoComplete="address-level2" value={venue.city} error={errs["venue.city"]} onChange={(e) => setVenue({ ...venue, city: e.target.value })} />
          <Input label="State / region" autoComplete="address-level1" value={venue.state} error={errs["venue.state"]} onChange={(e) => setVenue({ ...venue, state: e.target.value })} />
          <Input label="Postal code" autoComplete="postal-code" value={venue.postalCode} error={errs["venue.postalCode"]} onChange={(e) => setVenue({ ...venue, postalCode: e.target.value })} />
          <Select label="Country" value={venue.country} error={errs["venue.country"]} onChange={(e) => setVenue({ ...venue, country: e.target.value })}>{countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</Select>
        </fieldset>
      ) : (
        <div><label htmlFor="meet" className="label">How you would like to join</label><textarea id="meet" className="input min-h-20" maxLength={500} value={f.meeting} placeholder="e.g. Zoom or Google Meet; we send the link with the confirmation" onChange={(e) => set("meeting", e.target.value)} /></div>
      )}
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 font-sans font-semibold">Devotee and contact</legend>
        <Input label="Devotee name" value={devotee.name} error={errs["devotees.0.name"]} onChange={(e) => setDevotee({ ...devotee, name: e.target.value })} />
        <Input label="Gotra (optional)" value={devotee.gotra} maxLength={60} onChange={(e) => setDevotee({ ...devotee, gotra: e.target.value })} />
        <Input label="Your name" autoComplete="name" value={contact.name} error={errs["contact.name"]} onChange={(e) => setContact({ ...contact, name: e.target.value })} />
        <Input label="Phone" type="tel" autoComplete="tel" value={contact.phone} error={errs["contact.phone"]} onChange={(e) => setContact({ ...contact, phone: e.target.value })} />
        <div className="sm:col-span-2"><Input label="Sankalpa / purpose (optional)" value={f.sankalpa} maxLength={500} onChange={(e) => set("sankalpa", e.target.value)} /></div>
        <div className="sm:col-span-2"><label htmlFor="ins" className="label">Anything else we should know (optional)</label><textarea id="ins" className="input min-h-20" maxLength={1000} value={f.instructions} onChange={(e) => set("instructions", e.target.value)} /></div>
      </fieldset>
      <p className="rounded-xl bg-sandal-100 p-3 text-sm">This is a request, not a confirmed booking. Our team checks availability, assigns a verified Pandit and confirms the price with you before anything is due. You can cancel any time before it is confirmed.</p>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 h-4 w-4 accent-saffron-600" /> <span>I understand this is a request and agree to be contacted about it.</span></label>
      {errs.acceptTerms && <p className="field-error">{errs.acceptTerms}</p>}
      <Button type="submit" loading={busy}>Send request</Button>
    </form>
  );
}
