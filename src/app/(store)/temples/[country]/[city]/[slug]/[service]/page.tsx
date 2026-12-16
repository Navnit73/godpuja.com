import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { io } from "next/cache";
import { Suspense } from "react";
import JsonLd from "@/components/JsonLd";
import BookingForm from "@/components/store/BookingForm";
import PageBand from "@/components/store/PageBand";
import StoreImage from "@/components/store/StoreImage";
import { durationLabel, priceLabel } from "@/components/store/TempleBits";
import { breadcrumbLd } from "@/lib/jsonld";
import { zoneLabel } from "@/lib/time";
import { DEVOTEE_FIELD_LABEL, TEMPLES_BASE, templeHref, type DevoteeField } from "@/lib/validation/temples";
import { currentUser } from "@/server/auth/guard";
import { env } from "@/server/env";
import { bookableRange } from "@/server/services/temple-services";
import { razorpayEnabled } from "@/server/payments/razorpay";
import { loadTemple } from "../load";

type Props = PageProps<"/temples/[country]/[city]/[slug]/[service]">;

async function load(params: Props["params"]) {
  const p = await params;
  const t = await loadTemple(Promise.resolve(p));
  const s = t?.services.find((x) => x.slug === p.service);
  return t && s ? { t, s } : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await io();
  const r = await load(params);
  if (!r) return { robots: { index: false } };
  const title = `${r.s.name} at ${r.t.name}`;
  const description = r.s.description.slice(0, 160) || `Book ${r.s.name} at ${r.t.name}, ${r.t.city}.`;
  return { title, description, alternates: { canonical: `${env().SITE_URL.replace(/\/$/, "")}${templeHref(r.t, r.s.slug)}` } };
}

async function Content({ params }: Props) {
  await io();
  const r = await load(params);
  if (!r) notFound();
  const { t, s } = r;
  const user = await currentUser();
  const { first, last } = bookableRange(t.timezone);
  const path = templeHref(t, s.slug);
  const site = env().SITE_URL;
  return (
    <main id="main" tabIndex={-1} className="w-full flex-1">
      <JsonLd data={breadcrumbLd(site, [{ name: "Home", path: "/" }, { name: "Temples", path: TEMPLES_BASE }, { name: t.name, path: t.href }, { name: s.name, path }])} />
      <PageBand title={s.name} description={`At ${t.name}, ${t.city}`} crumbs={[{ name: "Home", href: "/" }, { name: "Temples", href: TEMPLES_BASE }, { name: t.name, href: t.href }, { name: s.name }]} />
      <div className="mx-auto grid w-full max-w-7xl gap-6 px-4 py-8 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <section aria-labelledby="details-h" className="min-w-0 space-y-4">
          <h2 id="details-h" className="sr-only">About this pooja</h2>
          {s.image && <StoreImage src={s.image} alt="" width={800} height={450} className="aspect-video w-full rounded-xl object-cover" />}
          <dl className="panel grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 p-4 text-sm">
            <dt className="text-muted">Price</dt><dd className="font-medium">{priceLabel(s)}</dd>
            <dt className="text-muted">Duration</dt><dd>{durationLabel(s.durationMinutes)}</dd>
            {s.deity && <><dt className="text-muted">Deity</dt><dd>{s.deity}</dd></>}
            {s.language && <><dt className="text-muted">Language</dt><dd>{s.language}</dd></>}
            <dt className="text-muted">Book ahead</dt><dd>{s.leadTimeHours > 0 ? `At least ${s.leadTimeHours} hours before` : "Any time before it starts"}</dd>
            <dt className="text-muted">Confirmation</dt><dd>{s.confirmationMode === "instant" ? "Instant" : "Temple confirms each request"}</dd>
            <dt className="text-muted">Time zone</dt><dd>{t.timezone} ({zoneLabel(t.timezone)})</dd>
          </dl>
          {s.description && <p className="whitespace-pre-line">{s.description}</p>}
          {s.inclusions.length > 0 && <div><h3 className="font-sans font-semibold">Included</h3><ul className="mt-1 list-disc space-y-1 pl-5 text-sm">{s.inclusions.map((i) => <li key={i}>{i}</li>)}</ul></div>}
          {s.requiredFields.length > 0 && <div><h3 className="font-sans font-semibold">You will be asked for</h3><p className="text-sm">{["Devotee name(s)", ...s.requiredFields.map((f) => DEVOTEE_FIELD_LABEL[f as DevoteeField])].join(", ")}</p></div>}
          <div><h3 className="font-sans font-semibold">Cancellation terms</h3><p className="whitespace-pre-line text-sm">{s.cancellationPolicy}</p></div>
          <Link href={t.href} className="btn-ghost btn-sm">Other poojas at {t.name}</Link>
        </section>
        <div className="min-w-0">
          <BookingForm
            service={{ id: s.id, name: s.name, requiredFields: s.requiredFields, pricingModel: s.pricingModel, price: s.price, currency: s.currency, cancellationPolicy: s.cancellationPolicy, confirmationMode: s.confirmationMode, onlinePayment: s.onlinePayment }}
            priceText={priceLabel(s)} timezone={t.timezone} zone={zoneLabel(t.timezone)} first={first} last={last}
            account={!user ? "signed_out" : user.emailVerifiedAt ? "ok" : "unverified"} name={user?.name ?? ""} loginHref={`/login?next=${encodeURIComponent(path)}`} onlinePay={razorpayEnabled()}
          />
        </div>
      </div>
    </main>
  );
}

export default function TempleServicePage(props: Props) {
  return <Suspense fallback={<div className="mx-auto w-full max-w-7xl flex-1 px-4 py-12 text-muted" role="status">Loading…</div>}><Content {...props} /></Suspense>;
}
