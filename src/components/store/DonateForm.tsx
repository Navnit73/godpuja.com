"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Button from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { api, ApiClientError } from "@/lib/api";
import { formatMoney, rupeesToPaise } from "@/lib/money";

type Props = { campaignId: string; currency: string; presets: number[]; minAmount: number; feeBps: number; recipient: string; account: "signed_out" | "unverified" | "ok"; name: string; loginHref: string };

/** PRD v1.1 §7 steps 3–4: amount, donor details, optional dedication. Payment is made to the recipient directly afterwards. */
export default function DonateForm({ campaignId, currency, presets, minAmount, feeBps, recipient, account, name, loginHref }: Props) {
  const router = useRouter();
  const [amount, setAmount] = useState(presets[0] ? String(presets[0] / 100) : "");
  const [donor, setDonor] = useState({ name, phone: "" });
  const [dedication, setDedication] = useState("");
  const [message, setMessage] = useState("");
  const [agree, setAgree] = useState(false);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const minor = rupeesToPaise(amount);
  const valid = minor != null && !Number.isNaN(minor) && minor > 0;
  const fee = valid ? Math.min(minor, Math.round((minor * feeBps) / 10_000)) : 0;

  async function submit() {
    setBusy(true); setError(null); setErrs({});
    try {
      const r = await api.post<{ id: string }>("/donations", { campaignId, amount: valid ? minor : 0, donor, dedication, message, donorReference: "", acceptTerms: agree });
      router.push(`/account/donations/${r.id}?new=1`);
    } catch (e) {
      if (e instanceof ApiClientError) { setErrs(e.fields ?? {}); setError(e.message === "Invalid input" ? "Please check the highlighted fields." : e.message); } else setError("Something went wrong. Try again.");
      setBusy(false);
    }
  }

  if (account === "signed_out") return <div className="panel p-5"><p className="font-medium">Sign in to donate</p><p className="mt-1 text-sm text-muted">Your donation record and the recipient&apos;s confirmation are kept in your account.</p><Link href={loginHref} className="btn-primary mt-4">Sign in or create an account</Link></div>;
  if (account === "unverified") return <div className="panel p-5"><p className="font-medium">Please confirm your email first</p><Link href="/account" className="btn-outline mt-4">Go to my account</Link></div>;
  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate className="panel space-y-4 p-5 sm:p-6" aria-labelledby="give-h">
      <h2 id="give-h" className="font-sans text-xl font-semibold">Your donation</h2>
      {error && <p role="alert" className="alert-error">{error}</p>}
      {presets.length > 0 && (
        <div role="group" aria-label="Choose an amount" className="flex flex-wrap gap-2">
          {presets.map((p) => <button key={p} type="button" aria-pressed={minor === p} onClick={() => setAmount(String(p / 100))} className={`chip ${minor === p ? "border-primary text-primary" : ""}`}>{formatMoney(p, currency)}</button>)}
        </div>
      )}
      <Input label={`Amount (${currency})`} inputMode="decimal" value={amount} error={errs.amount} hint={`Minimum ${formatMoney(minAmount, currency)}`} onChange={(e) => setAmount(e.target.value)} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Your name" autoComplete="name" value={donor.name} error={errs["donor.name"]} onChange={(e) => setDonor({ ...donor, name: e.target.value })} />
        <Input label="Phone (optional)" type="tel" autoComplete="tel" value={donor.phone} onChange={(e) => setDonor({ ...donor, phone: e.target.value })} />
      </div>
      <Input label="Dedication (optional)" placeholder="e.g. In memory of …" maxLength={200} value={dedication} onChange={(e) => setDedication(e.target.value)} />
      <div><label htmlFor="msg" className="label">Message to the recipient (optional)</label><textarea id="msg" className="input min-h-16" maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} /></div>
      {valid && (
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 rounded-xl bg-sandal-100 p-3 text-sm">
          <dt>Your donation</dt><dd className="text-right">{formatMoney(minor, currency)}</dd>
          {feeBps > 0 && <><dt>Platform fee ({feeBps / 100}%)</dt><dd className="text-right">{formatMoney(fee, currency)}</dd></>}
          <dt className="font-semibold">Goes to {recipient}</dt><dd className="text-right font-semibold">{formatMoney(minor - fee, currency)}</dd>
        </dl>
      )}
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 h-4 w-4 accent-saffron-600" /> <span>I will pay {recipient} directly using the details shown next, quoting my donation reference.</span></label>
      {errs.acceptTerms && <p className="field-error">{errs.acceptTerms}</p>}
      <Button type="submit" loading={busy}>Continue</Button>
    </form>
  );
}
