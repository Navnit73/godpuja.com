import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ApiError } from "@/server/api";
import { formatDate, formatDateTime } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { requireAccount } from "@/server/auth/guard";
import { getMyDonation } from "@/server/services/donations";
import AccountShell, { Loading } from "../../AccountShell";

export const metadata: Metadata = { title: "Donation", robots: { index: false, follow: false } };

/** A donation acknowledgement — deliberately not an invoice or a tax receipt (PRD v1.1 §7). */
async function Detail({ params, searchParams }: PageProps<"/account/donations/[id]">) {
  const { id } = await params;
  const user = await requireAccount(`/account/donations/${id}`);
  const r = await getMyDonation(String(user._id), id).catch((e) => { if (e instanceof ApiError && e.code === "NOT_FOUND") notFound(); throw e; });
  const d = r.donation;
  return (
    <div className="space-y-6">
      {(await searchParams).new === "1" && <p role="status" className="alert-success">Thank you. Please complete your donation using the details below. We have emailed them to you too.</p>}
      {r.payTo.length > 0 && (
        <section aria-labelledby="pay" className="panel border-primary p-5">
          <h2 id="pay" className="mb-2 font-sans text-lg font-semibold">Complete your donation</h2>
          <p className="text-sm">Pay {formatMoney(d.amount, d.currency)} directly to the recipient and quote reference <strong>{d.reference}</strong>:</p>
          <ul className="mt-2 space-y-1 text-sm font-medium">{r.payTo.map((l) => <li key={l} className="break-words">{l}</li>)}</ul>
          <p className="mt-3 text-xs text-muted">The recipient confirms receipt to us; your status here then changes to “Received”.</p>
        </section>
      )}
      {r.paused && <p role="status" className="alert-error">This recipient is not accepting donations through GodPuja at the moment. Please do not send a payment; contact us if you already have.</p>}
      <section aria-labelledby="ack" className="panel p-5 text-sm">
        <h2 id="ack" className="mb-1 font-sans text-lg font-semibold">Donation acknowledgement</h2>
        <p className="mb-3 text-xs text-muted">This is a record of your donation, not an invoice or a tax receipt. Receipts are issued by {r.receiptIssuer}.</p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt className="text-muted">Reference</dt><dd>{d.reference}</dd>
          <dt className="text-muted">Recipient</dt><dd>{d.recipientName}</dd>
          <dt className="text-muted">For</dt><dd>{d.campaignTitle}</dd>
          <dt className="text-muted">Date</dt><dd>{formatDate(d.createdAt)}</dd>
          <dt className="text-muted">Amount</dt><dd>{formatMoney(d.amount, d.currency)}{d.fee > 0 && ` (platform fee ${formatMoney(d.fee, d.currency)}, ${formatMoney(d.net, d.currency)} to the recipient)`}</dd>
          {d.dedication && <><dt className="text-muted">Dedication</dt><dd>{d.dedication}</dd></>}
          <dt className="text-muted">Status</dt><dd>{d.statusLabel}{d.receivedAt && ` on ${formatDateTime(d.receivedAt)}`}</dd>
          {d.receiptNumber && <><dt className="text-muted">Recipient&apos;s receipt no.</dt><dd>{d.receiptNumber}</dd></>}
        </dl>
        {r.taxNotice && <p className="mt-3">{r.taxNotice}</p>}
      </section>
    </div>
  );
}

export default function DonationPage(props: PageProps<"/account/donations/[id]">) {
  return <AccountShell active="donations" title="Donation" crumbs={[{ name: "Donations", href: "/account/donations" }, { name: "Donation" }]}><Suspense fallback={<Loading />}><Detail {...props} /></Suspense></AccountShell>;
}
