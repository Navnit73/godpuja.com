import type { Metadata } from "next";
import Link from "next/link";
import { io } from "next/cache";
import { Suspense } from "react";
import PageBand from "@/components/store/PageBand";
import StoreImage from "@/components/store/StoreImage";
import { formatMoney } from "@/lib/money";
import { findPublicCampaigns } from "@/server/services/donations";

export const metadata: Metadata = { title: "Donate", description: "Give directly to verified temples and seva programmes. Every recipient is named and checked by GodPuja." };

async function Content() {
  await io();
  const campaigns = await findPublicCampaigns();
  return (
    <main id="main" tabIndex={-1} className="w-full flex-1">
      <PageBand title="Donate" description="Your donation goes straight to the named, verified recipient. GodPuja does not hold donated money." crumbs={[{ name: "Home", href: "/" }, { name: "Donate" }]} />
      <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6">
        {campaigns.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-sandal-300 bg-surface px-6 py-16 text-center">
            <p className="text-lg font-semibold">No open donation campaigns right now</p>
            <p className="mt-2 text-sm text-muted">We list a recipient only after verifying who they are and how they receive money.</p>
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {campaigns.map((c) => (
              <li key={c.id} className="panel flex flex-col overflow-hidden p-0">
                {c.image && <StoreImage src={c.image} alt="" width={640} height={360} className="aspect-video w-full object-cover" />}
                <div className="flex flex-1 flex-col gap-1 p-4">
                  <h2 className="font-sans text-lg font-semibold"><Link href={`/donate/${c.slug}`} className="hover:text-primary">{c.title}</Link></h2>
                  <p className="text-sm text-muted">Received by {c.recipient.legalName}{c.recipient.temple ? ` (${c.recipient.temple.name})` : ""}</p>
                  <p className="line-clamp-3 text-sm">{c.purpose}</p>
                  {c.goal && <p className="mt-auto pt-2 text-sm"><strong>{formatMoney(c.raised, c.currency)}</strong> received of {formatMoney(c.goal, c.currency)}</p>}
                  <Link href={`/donate/${c.slug}`} className="btn-primary btn-sm mt-3 self-start">Donate<span className="sr-only"> to {c.title}</span></Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}

export default function DonatePage() {
  return <Suspense fallback={<div className="mx-auto w-full max-w-7xl flex-1 px-4 py-12 text-muted" role="status">Loading…</div>}><Content /></Suspense>;
}
