import type { Metadata } from "next";
import Link from "next/link";
import EmptyState from "@/components/ui/EmptyState";
import Forbidden from "@/components/ui/Forbidden";
import PageHeader from "@/components/ui/PageHeader";
import { formatDateTime } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { DONATION_STATUSES, type DonationStatus } from "@/server/models/Donation";
import { currentUser } from "@/server/auth/guard";
import { can } from "@/server/auth/permissions";
import { DONATION_STATUS_LABEL, listDonationsAdmin, listRecipients } from "@/server/services/donations";
import ReconcileButton from "./ReconcileButton";
import { getDonationTotals } from "@/server/public/donation-totals";

export const metadata: Metadata = { title: "Donations" };

/** Donation reconciliation (PRD v1.1 §7): separate from orders; staff record what each recipient confirms. */
export default async function DonationsAdmin({ searchParams }: PageProps<"/admin/donations">) {
  const user = await currentUser();
  if (!user || !can(user.role, "donations:read")) return <Forbidden />;
  const raw = await searchParams;
  const status = (DONATION_STATUSES as readonly string[]).includes(String(raw.status)) ? (raw.status as DonationStatus) : undefined;
  const recipient = typeof raw.recipient === "string" && /^[a-f0-9]{24}$/.test(raw.recipient) ? raw.recipient : undefined;
  const p = Number(raw.page);
  const page = Number.isInteger(p) && p >= 1 && p <= 1000 ? p : 1;
  const [r, totals, recipients] = await Promise.all([listDonationsAdmin({ status, recipient, page }), getDonationTotals(status, recipient), listRecipients()]);
  const canWrite = can(user.role, "donations:write");
  const qs = new URLSearchParams({ ...(status ? { status } : {}), ...(recipient ? { recipient } : {}) });
  return (
    <>
      <PageHeader title="Donations" description="Donors pay recipients directly. Mark each donation received once the recipient confirms it."
        actions={<>
          <Link href="/admin/donations/recipients" className="btn-outline">Recipients</Link>
          <Link href="/admin/donations/campaigns" className="btn-outline">Campaigns</Link>
          <a href={`/api/admin/donations/export?${qs}`} className="btn-primary">Export CSV</a>
        </>} />
      <form method="get" className="mb-4 flex flex-wrap items-end gap-3">
        <div><label htmlFor="status" className="label">Status</label><select id="status" name="status" defaultValue={status ?? ""} className="input"><option value="">All</option>{DONATION_STATUSES.map((s) => <option key={s} value={s}>{DONATION_STATUS_LABEL[s]}</option>)}</select></div>
        <div><label htmlFor="recipient" className="label">Recipient</label><select id="recipient" name="recipient" defaultValue={recipient ?? ""} className="input"><option value="">All</option>{recipients.map((x) => <option key={x.id} value={x.id}>{x.legalName}</option>)}</select></div>
        <button type="submit" className="btn-outline h-10">Filter</button>
      </form>
      {totals.length > 0 && (
        <ul className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {totals.map((t) => (
            <li key={`${t.status}-${t.currency}`} className="stat-card">
              <p className="text-xs text-muted">{DONATION_STATUS_LABEL[t.status]} · {t.count}</p>
              <p className="text-lg font-semibold">{formatMoney(t.gross, t.currency)}</p>
              <p className="text-xs text-muted">Fees {formatMoney(t.fee, t.currency)} · Net {formatMoney(t.net, t.currency)}</p>
            </li>
          ))}
        </ul>
      )}
      <div className="card overflow-x-auto p-0">
        {r.items.length === 0 ? <EmptyState title="No donations" /> : (
          <table className="data-table">
            <caption className="sr-only">Donations</caption>
            <thead><tr><th scope="col">Reference</th><th scope="col">Recipient</th><th scope="col">Donor</th><th scope="col">Amount</th><th scope="col">Donor&apos;s payment ref.</th><th scope="col">Status</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>{r.items.map((d) => (
              <tr key={d.id}>
                <td className="font-medium">{d.reference}<span className="block text-xs font-normal text-muted">{formatDateTime(d.createdAt)}</span></td>
                <td>{d.recipientName}<span className="block text-xs text-muted">{d.campaignTitle}</span></td>
                <td>{d.donor.name}<span className="block text-xs text-muted">{d.donor.email}</span></td>
                <td className="whitespace-nowrap">{formatMoney(d.amount, d.currency)}{d.fee > 0 && <span className="block text-xs text-muted">net {formatMoney(d.net, d.currency)}</span>}</td>
                <td className="text-sm">{d.donorReference || "—"}{d.receiptNumber && <span className="block text-xs text-muted">Receipt {d.receiptNumber}</span>}</td>
                <td>{d.statusLabel}</td>
                <td className="text-right">{canWrite && <ReconcileButton key={d.updatedAt} id={d.id} status={d.status} updatedAt={d.updatedAt} reference={d.reference} />}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {r.pages > 1 && (
        <nav aria-label="Pagination" className="mt-4 flex items-center justify-between text-sm">
          <p className="text-muted">Page {r.page} of {r.pages}</p>
          <div className="flex gap-2">
            {r.page > 1 && <Link className="btn-outline btn-sm" href={`/admin/donations?${new URLSearchParams({ ...Object.fromEntries(qs), page: String(r.page - 1) })}`}>Previous</Link>}
            {r.page < r.pages && <Link className="btn-outline btn-sm" href={`/admin/donations?${new URLSearchParams({ ...Object.fromEntries(qs), page: String(r.page + 1) })}`}>Next</Link>}
          </div>
        </nav>
      )}
    </>
  );
}
