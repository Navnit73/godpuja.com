import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { requireAccount } from "@/server/auth/guard";
import { listMyDonations } from "@/server/services/donations";
import AccountShell, { Loading } from "../AccountShell";

export const metadata: Metadata = { title: "My donations", robots: { index: false, follow: false } };

async function Donations() {
  const user = await requireAccount("/account/donations");
  const rows = await listMyDonations(String(user._id));
  if (!rows.length) return <div className="panel px-6 py-12 text-center"><p className="text-lg font-semibold">No donations yet</p><Link href="/donate" className="btn-primary mt-5">Donate</Link></div>;
  return (
    <div className="panel overflow-x-auto p-0">
      <table className="data-table">
        <caption className="sr-only">Your donations, newest first</caption>
        <thead><tr><th scope="col">Reference</th><th scope="col">To</th><th scope="col">Date</th><th scope="col">Amount</th><th scope="col">Status</th></tr></thead>
        <tbody>{rows.map((d) => (
          <tr key={d.id}>
            <td><Link href={`/account/donations/${d.id}`} className="font-medium hover:text-primary">{d.reference}</Link></td>
            <td>{d.recipientName}<span className="block text-xs text-muted">{d.campaignTitle}</span></td>
            <td className="whitespace-nowrap">{formatDate(d.createdAt)}</td>
            <td className="whitespace-nowrap">{formatMoney(d.amount, d.currency)}</td>
            <td>{d.statusLabel}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export default function DonationsPage() {
  return <AccountShell active="donations" title="My donations" crumbs={[{ name: "Donations" }]}><Suspense fallback={<Loading />}><Donations /></Suspense></AccountShell>;
}
