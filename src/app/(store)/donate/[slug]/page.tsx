import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { io } from "next/cache";
import { Suspense } from "react";
import DonateForm from "@/components/store/DonateForm";
import PageBand from "@/components/store/PageBand";
import StoreImage from "@/components/store/StoreImage";
import { formatMoney } from "@/lib/money";
import { currentUser } from "@/server/auth/guard";
import { env } from "@/server/env";
import { findPublicCampaign } from "@/server/services/donations";

type Props = PageProps<"/donate/[slug]">;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const load = async (params: Props["params"]) => { const { slug } = await params; return SLUG.test(slug) && slug.length <= 80 ? findPublicCampaign(slug) : null; };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await io();
  const c = await load(params);
  if (!c) return { robots: { index: false } };
  return { title: `Donate: ${c.title}`, description: c.purpose.slice(0, 160), alternates: { canonical: `${env().SITE_URL.replace(/\/$/, "")}/donate/${c.slug}` } };
}

async function Content({ params }: Props) {
  await io();
  const c = await load(params);
  if (!c) notFound();
  const user = await currentUser();
  const r = c.recipient;
  return (
    <main id="main" tabIndex={-1} className="w-full flex-1">
      <PageBand title={c.title} description={`Received by ${r.legalName}`} crumbs={[{ name: "Home", href: "/" }, { name: "Donate", href: "/donate" }, { name: c.title }]} />
      <div className="mx-auto grid w-full max-w-7xl gap-6 px-4 py-8 sm:px-6 lg:grid-cols-2">
        <div className="min-w-0 space-y-4">
          {c.image && <StoreImage src={c.image} alt="" width={800} height={450} className="aspect-video w-full rounded-xl object-cover" />}
          <p className="whitespace-pre-line">{c.purpose}</p>
          {c.goal && <p><strong>{formatMoney(c.raised, c.currency)}</strong> confirmed received of {formatMoney(c.goal, c.currency)}</p>}
          <section aria-labelledby="who-h" className="panel p-4 text-sm">
            <h2 id="who-h" className="mb-2 font-sans text-lg font-semibold">Who receives your donation</h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt className="text-muted">Legal recipient</dt><dd>{r.legalName} <span className="badge-success ml-1">Verified</span></dd>
              {r.registrationId && <><dt className="text-muted">Registration</dt><dd>{r.registrationId}</dd></>}
              {r.temple && <><dt className="text-muted">Temple</dt><dd><Link href={r.temple.href} className="underline">{r.temple.name}</Link></dd></>}
              <dt className="text-muted">Paid to</dt><dd>The recipient&apos;s own account (details after you continue). GodPuja does not hold donated money.</dd>
              <dt className="text-muted">Platform fee</dt><dd>{r.platformFeeBps ? `${r.platformFeeBps / 100}%` : "None"}</dd>
              <dt className="text-muted">Receipts</dt><dd>Issued by {r.receiptIssuer}</dd>
            </dl>
            {r.taxNotice && <p className="mt-3">{r.taxNotice}</p>}
          </section>
        </div>
        <div className="min-w-0">
          <DonateForm campaignId={c.id} currency={c.currency} presets={c.presetAmounts} minAmount={c.minAmount} feeBps={r.platformFeeBps} recipient={r.legalName}
            account={!user ? "signed_out" : user.emailVerifiedAt ? "ok" : "unverified"} name={user?.name ?? ""} loginHref={`/login?next=${encodeURIComponent(`/donate/${c.slug}`)}`} />
        </div>
      </div>
    </main>
  );
}

export default function CampaignPage(props: Props) {
  return <Suspense fallback={<div className="mx-auto w-full max-w-7xl flex-1 px-4 py-12 text-muted" role="status">Loading…</div>}><Content {...props} /></Suspense>;
}
