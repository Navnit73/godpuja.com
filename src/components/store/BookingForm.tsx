"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import Button from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { api, ApiClientError } from "@/lib/api";
import { formatMoney, rupeesToPaise } from "@/lib/money";
import { DEVOTEE_FIELD_LABEL, type DevoteeField } from "@/lib/validation/temples";
import type { Availability } from "@/server/services/temple-services";
import { payBooking } from "./razorpay-pay";

type Service = { id: string; name: string; requiredFields: string[]; pricingModel: string; price: number; currency: string; cancellationPolicy: string; confirmationMode: "instant" | "approval"; onlinePayment: "none" | "optional" | "required" };
type Props = { service: Service; priceText: string; timezone: string; zone: string; first: string; last: string; account: "signed_out" | "unverified" | "ok"; name: string; loginHref: string; onlinePay: boolean };
type Devotee = { name: string; gotra: string; nakshatra: string; rashi: string; dateOfBirth: string };
const blank: Devotee = { name: "", gotra: "", nakshatra: "", rashi: "", dateOfBirth: "" };
const PER_DEVOTEE = ["gotra", "nakshatra", "rashi", "dateOfBirth"] as const;

/** Temple pooja booking (PRD v1.1 §6.4 steps 5–9). Times are the temple's local time, labelled with its zone. */
export default function BookingForm({ service, priceText, timezone, zone, first, last, account, name, loginHref, onlinePay }: Props) {
  const router = useRouter();
  const need = new Set(service.requiredFields as DevoteeField[]);
  const [day, setDay] = useState("");
  const [avail, setAvail] = useState<Availability | null>(null);
  const [loading, setLoading] = useState(false);
  const [slotId, setSlotId] = useState("");
  const [devotees, setDevotees] = useState<Devotee[]>([{ ...blank, name }]);
  const [contact, setContact] = useState({ name, phone: "" });
  const [sankalpa, setSankalpa] = useState("");
  const [attendees, setAttendees] = useState("1");
  const [instructions, setInstructions] = useState("");
  const [offering, setOffering] = useState("");
  const [agree, setAgree] = useState(false);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const key = useRef<string>("");

  async function pick(d: string) {
    setDay(d); setSlotId(""); setAvail(null); setError(null);
    if (!d) return;
    setLoading(true);
    try { setAvail(await api.get<Availability>(`/temple-services/${service.id}/availability?day=${d}`)); }
    catch (e) { setError(e instanceof ApiClientError ? e.message : "Could not load times. Try again."); }
    finally { setLoading(false); }
  }

  async function submit() {
    setBusy(true); setError(null); setErrs({});
    key.current ||= crypto.randomUUID(); // same key on retries of this submission: never books twice
    try {
      const offeringMinor = service.pricingModel === "donation" ? rupeesToPaise(offering) : null;
      const r = await api.post<{ id: string; status: string }>("/bookings", {
        type: "temple", serviceId: service.id, slotId, contact, devotees, sankalpa, instructions, acceptTerms: agree,
        attendees: need.has("attendees") ? Number(attendees) || null : null, offering: offeringMinor == null || Number.isNaN(offeringMinor) ? null : offeringMinor,
      }, { "Idempotency-Key": key.current });
      // Required online payment: the place is held while the customer pays; the booking page offers "Pay now" again.
      if (r.status === "pending_payment") await payBooking(r.id).catch(() => "closed");
      router.push(`/account/bookings/${r.id}?new=1`);
    } catch (e) {
      key.current = ""; // the request was refused: a corrected submission is a new booking attempt
      if (e instanceof ApiClientError) {
        setErrs(e.fields ?? {}); setError(e.message === "Invalid input" ? "Please check the highlighted fields." : e.message);
        if (e.code === "CONFLICT" && day) pick(day).then(() => setError(e.message));
      } else setError("Something went wrong. Try again.");
      setBusy(false);
    }
  }

  if (account === "signed_out") {
    return <div className="panel p-5"><p className="font-medium">Sign in to book this pooja</p><p className="mt-1 text-sm text-muted">Your booking, confirmations and any changes from the temple are kept in your account.</p><Link href={loginHref} className="btn-primary mt-4">Sign in or create an account</Link></div>;
  }
  if (account === "unverified") {
    return <div className="panel p-5"><p className="font-medium">Please confirm your email first</p><p className="mt-1 text-sm text-muted">We send booking confirmations to that address. Use the link we emailed you, or request a new one from your account.</p><Link href="/account" className="btn-outline mt-4">Go to my account</Link></div>;
  }
  const slot = avail?.slots.find((s) => s.id === slotId);
  const priced = service.pricingModel !== "quote";
  const online = onlinePay && priced && service.onlinePayment !== "none";
  const payText = !priced ? "The temple will confirm the price with you before anything is due."
    : online && service.onlinePayment === "required" ? "Pay online (UPI, card, net banking) right after you book. Your place is held for 30 minutes while you pay."
    : online ? "Pay online now or later from your booking page, or pay at the temple."
    : "Pay at the temple or as the temple instructs in your confirmation.";
  const setDev = (i: number, k: keyof Devotee, v: string) => setDevotees(devotees.map((d, j) => (j === i ? { ...d, [k]: v } : d)));
  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate className="panel space-y-6 p-5 sm:p-6" aria-labelledby="book-h">
      <h2 id="book-h" className="font-sans text-xl font-semibold">Book this pooja</h2>
      {error && <p role="alert" className="alert-error">{error}</p>}

      <fieldset className="space-y-3">
        <legend className="font-sans font-semibold">1. Date and time</legend>
        <p className="text-sm text-muted">All times are the temple&apos;s local time: <strong>{timezone} ({zone})</strong>.</p>
        <Input label="Date" type="date" min={first} max={last} value={day} error={errs.slotId && !slotId ? errs.slotId : undefined} onChange={(e) => pick(e.target.value)} />
        {loading && <p role="status" className="text-sm text-muted">Loading times…</p>}
        {avail && (avail.slots.length === 0 ? <p role="status" className="text-sm">{avail.reason}</p> : (
          <div role="radiogroup" aria-label={`Times on ${day} (${zone})`} className="flex flex-wrap gap-2">
            {avail.slots.map((s) => (
              <label key={s.id} className={`chip cursor-pointer ${slotId === s.id ? "border-primary text-primary" : ""}`}>
                <input type="radio" name="slot" value={s.id} checked={slotId === s.id} onChange={() => setSlotId(s.id)} className="sr-only" />
                {s.time} <span className="ml-1 text-xs text-muted">({s.remaining} left)</span>
              </label>
            ))}
          </div>
        ))}
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="font-sans font-semibold">2. Devotee details</legend>
        <p className="text-sm text-muted">We ask only for what this pooja needs.</p>
        {devotees.map((d, i) => (
          <div key={i} className="grid gap-3 rounded-xl border border-sandal-200 p-3 sm:grid-cols-2">
            <Input label={`Name ${devotees.length > 1 ? i + 1 : ""}`.trim()} value={d.name} maxLength={100} error={errs[`devotees.${i}.name`]} onChange={(e) => setDev(i, "name", e.target.value)} />
            {PER_DEVOTEE.filter((f) => need.has(f)).map((f) => (
              <Input key={f} label={`${DEVOTEE_FIELD_LABEL[f]}${i > 0 ? " (optional)" : ""}`} type={f === "dateOfBirth" ? "date" : "text"} maxLength={60} value={d[f]} error={errs[`devotees.${i}.${f}`]} onChange={(e) => setDev(i, f, e.target.value)} />
            ))}
            {devotees.length > 1 && <Button variant="ghost" size="sm" className="self-end" onClick={() => setDevotees(devotees.filter((_, j) => j !== i))}>Remove name {i + 1}</Button>}
          </div>
        ))}
        {devotees.length < 10 && <Button variant="outline" size="sm" onClick={() => setDevotees([...devotees, { ...blank }])}>Add another name</Button>}
        {need.has("sankalpa") && <Input label={DEVOTEE_FIELD_LABEL.sankalpa} value={sankalpa} maxLength={500} error={errs.sankalpa} onChange={(e) => setSankalpa(e.target.value)} />}
        {need.has("attendees") && <Input label={DEVOTEE_FIELD_LABEL.attendees} type="number" min={1} max={500} inputMode="numeric" value={attendees} error={errs.attendees} onChange={(e) => setAttendees(e.target.value)} />}
        <div><label htmlFor="instr" className="label">Special instructions (optional)</label><textarea id="instr" className="input min-h-20" maxLength={1000} value={instructions} onChange={(e) => setInstructions(e.target.value)} /></div>
      </fieldset>

      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 font-sans font-semibold">3. Your contact details</legend>
        <Input label="Your name" autoComplete="name" value={contact.name} error={errs["contact.name"]} onChange={(e) => setContact({ ...contact, name: e.target.value })} />
        <Input label="Phone" type="tel" autoComplete="tel" value={contact.phone} error={errs["contact.phone"]} hint="The temple may call about your booking." onChange={(e) => setContact({ ...contact, phone: e.target.value })} />
      </fieldset>

      <section aria-labelledby="sum-h" className="rounded-xl bg-sandal-100 p-4 text-sm">
        <h3 id="sum-h" className="mb-2 font-sans font-semibold">4. Review</h3>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt className="text-muted">Pooja</dt><dd>{service.name}</dd>
          <dt className="text-muted">When</dt><dd>{slot ? `${day}, ${slot.time} (${zone})` : "Choose a date and time"}</dd>
          <dt className="text-muted">Price</dt><dd>{service.pricingModel === "donation" ? (offering ? formatMoney(rupeesToPaise(offering) || 0, service.currency) : "Enter your offering below") : priceText}</dd>
          <dt className="text-muted">Payment</dt><dd>{payText}</dd>
          <dt className="text-muted">Confirmation</dt><dd>{service.confirmationMode === "instant" ? "Confirmed as soon as you book." : "The temple reviews your request; you will see “Pending confirmation” until it accepts."}</dd>
        </dl>
        {service.pricingModel === "donation" && <div className="mt-3 max-w-xs"><Input label={`Your offering (${service.currency})`} inputMode="decimal" value={offering} error={errs.offering} hint={service.price > 0 ? `Minimum ${formatMoney(service.price, service.currency)}` : undefined} onChange={(e) => setOffering(e.target.value)} /></div>}
        <p className="mt-3"><span className="font-medium">Cancellation terms:</span> {service.cancellationPolicy}</p>
      </section>

      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 h-4 w-4 accent-saffron-600" aria-describedby={errs.acceptTerms ? "agree-err" : undefined} />
        <span>I have read the cancellation terms and confirm the details above are correct.</span>
      </label>
      {errs.acceptTerms && <p id="agree-err" className="field-error">{errs.acceptTerms}</p>}
      <Button type="submit" loading={busy} disabled={!slotId}>{online && service.onlinePayment === "required" ? "Book and pay" : service.confirmationMode === "instant" ? "Book now" : "Send booking request"}</Button>
    </form>
  );
}
