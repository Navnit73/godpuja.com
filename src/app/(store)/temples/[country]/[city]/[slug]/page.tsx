import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { io } from "next/cache";
import { Suspense, type ReactNode } from "react";
import JsonLd from "@/components/JsonLd";
import PageBand from "@/components/store/PageBand";
import StoreImage from "@/components/store/StoreImage";
import { directionsUrl, durationLabel, priceLabel, Source } from "@/components/store/TempleBits";
import { countryName } from "@/lib/address";
import { breadcrumbLd } from "@/lib/jsonld";
import { formatMoney } from "@/lib/money";
import { zoneLabel } from "@/lib/time";
import { TEMPLE_TYPE_LABEL, TEMPLES_BASE, templeHref } from "@/lib/validation/temples";
import { env } from "@/server/env";
import { renderMarkdown } from "@/server/markdown";
import { campaignsForTemple } from "@/server/services/donations";
import type { PublicTemple } from "@/server/services/temples";
import { loadTemple } from "./load";

type Props = PageProps<"/temples/[country]/[city]/[slug]">;
const DAY = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await io();
  const t = await loadTemple(params);
  if (!t) return { robots: { index: false } };
  const title = `${t.name}, ${t.city}`;
  const description = t.shortDescription || `Timings, location and poojas at ${t.name}, ${t.city}.`;
  const canonical = `${env().SITE_URL.replace(/\/$/, "")}${t.href}`;
  const image = t.images[0]?.url;
  return { title, description, alternates: { canonical }, openGraph: { type: "website", title, description, url: canonical, images: image ? [{ url: image }] : undefined } };
}

/** schema.org HinduTemple with only the parts GodPuja has verified (PRD v1.1 §18: structured data from verified data only). */
function templeLd(base: string, t: PublicTemple) {
  const url = `${base.replace(/\/$/, "")}${t.href}`;
  const v = t.verified;
  return {
    "@context": "https://schema.org", "@type": "HinduTemple", name: t.name, url,
    ...(v.identity && t.shortDescription ? { description: t.shortDescription } : {}),
    ...(v.identity && t.images[0] ? { image: t.images.map((i) => i.url) } : {}),
    ...(v.location ? { address: { "@type": "PostalAddress", streetAddress: t.address || undefined, addressLocality: t.city, addressRegion: t.region || undefined, postalCode: t.postalCode || undefined, addressCountry: t.country } } : {}),
    ...(v.location && t.lat != null && t.lng != null ? { geo: { "@type": "GeoCoordinates", latitude: t.lat, longitude: t.lng } } : {}),
    ...(v.contact && t.phone ? { telephone: t.phone } : {}),
    ...(v.contact && t.website ? { sameAs: [t.website] } : {}),
    ...(v.visitor && t.events.length ? { event: t.events.map((e) => ({ "@type": "Event", name: e.title, startDate: e.startsOn, ...(e.endsOn ? { endDate: e.endsOn } : {}), location: { "@type": "Place", name: t.name, address: `${t.city}, ${t.country}` } })) } : {}),
  };
}

function Section({ id, title, verified, children }: { id: string; title: string; verified: boolean; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="panel p-5 sm:p-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 id={id} className="font-sans text-xl font-semibold">{title}</h2><Source verified={verified} /></div>
      {children}
    </section>
  );
}
const Text = ({ children }: { children: string }) => <p className="whitespace-pre-line text-sm leading-relaxed">{children}</p>;

async function Content({ params }: Props) {
  await io();
  const t = await loadTemple(params);
  if (!t) notFound();
  const site = env().SITE_URL;
  const campaigns = await campaignsForTemple(t.id);
  const upcoming = t.events.filter((e) => (e.endsOn || e.startsOn) >= new Date().toISOString().slice(0, 10));
  const place = [t.city, t.region, countryName(t.country)].filter(Boolean).join(", ");
  return (
    <main id="main" tabIndex={-1} className="w-full flex-1">
      <JsonLd data={[templeLd(site, t), breadcrumbLd(site, [{ name: "Home", path: "/" }, { name: "Temples", path: TEMPLES_BASE }, { name: t.name, path: t.href }])]} />
      <PageBand title={t.name} description={place} crumbs={[{ name: "Home", href: "/" }, { name: "Temples", href: TEMPLES_BASE }, { name: t.name }]}>
        <p className="mt-3 flex flex-wrap gap-2">
          {t.services.length > 0 && <a href="#poojas" className="btn-primary btn-sm">View poojas & book</a>}
          <a href={directionsUrl(t)} target="_blank" rel="noopener noreferrer" className="btn-outline btn-sm">Directions<span className="sr-only"> (opens Google Maps in a new tab)</span></a>
          {campaigns.length > 0 && <a href="#donate" className="btn-outline btn-sm">Donate</a>}
        </p>
      </PageBand>
      <div className="mx-auto grid w-full max-w-7xl gap-6 px-4 py-8 sm:px-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          <Section id="about" title="About" verified={t.verified.identity}>
            {t.images[0] && <StoreImage src={t.images[0].url} alt={t.images[0].alt || t.name} width={960} height={540} sizes="(min-width: 1024px) 66vw, 100vw" priority className="mb-4 aspect-video w-full rounded-xl object-cover" />}
            {t.shortDescription && <p className="mb-3 text-base">{t.shortDescription}</p>}
            {t.description && <div className="content" dangerouslySetInnerHTML={{ __html: renderMarkdown(t.description) }} />}
          </Section>
          {(t.deity || t.history || t.significance || t.traditions) && (
            <Section id="religious" title="Deity, history and traditions" verified={t.verified.religious}>
              <dl className="mb-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                {t.deity && <><dt className="text-muted">Main deity</dt><dd>{t.deity}</dd></>}
                <dt className="text-muted">Type</dt><dd>{TEMPLE_TYPE_LABEL[t.templeType]}</dd>
              </dl>
              {t.history && <><h3 className="mt-4 font-sans font-semibold">History</h3><div className="content" dangerouslySetInnerHTML={{ __html: renderMarkdown(t.history) }} /></>}
              {t.significance && <><h3 className="mt-4 font-sans font-semibold">Significance</h3><Text>{t.significance}</Text></>}
              {t.traditions && <><h3 className="mt-4 font-sans font-semibold">Traditions</h3><Text>{t.traditions}</Text></>}
            </Section>
          )}
          {t.services.length > 0 && (
            <section aria-labelledby="poojas-h" id="poojas" className="scroll-mt-24">
              <h2 id="poojas-h" className="mb-3 font-sans text-xl font-semibold">Poojas at {t.name}</h2>
              <p className="mb-4 text-sm text-muted">Times are shown in the temple&apos;s local time ({t.timezone}, {zoneLabel(t.timezone)}). Price, duration and terms are set by this temple.</p>
              <ul className="grid gap-4 sm:grid-cols-2">
                {t.services.map((s) => (
                  <li key={s.id} className="panel flex flex-col gap-1 p-4">
                    <h3 className="font-sans text-lg font-semibold"><Link href={templeHref(t, s.slug)} className="hover:text-primary">{s.name}</Link></h3>
                    <p className="text-sm font-medium">{priceLabel(s)} · {durationLabel(s.durationMinutes)}</p>
                    {s.description && <p className="line-clamp-3 text-sm text-muted">{s.description}</p>}
                    <p className="mt-auto pt-2 text-xs text-muted">{s.confirmationMode === "instant" ? "Confirmed instantly" : "Temple confirms each request"}</p>
                    <Link href={templeHref(t, s.slug)} className="btn-primary btn-sm mt-2 self-start">Book this pooja<span className="sr-only">: {s.name}</span></Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {campaigns.length > 0 && (
            <section aria-labelledby="donate-h" id="donate" className="panel scroll-mt-24 p-5 sm:p-6">
              <h2 id="donate-h" className="mb-3 font-sans text-xl font-semibold">Donate</h2>
              <ul className="space-y-3">
                {campaigns.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-3">
                    <div><p className="font-medium">{c.title}</p><p className="text-xs text-muted">Received by {c.recipient.legalName}{c.goal ? ` · ${formatMoney(c.raised, c.currency)} of ${formatMoney(c.goal, c.currency)}` : ""}</p></div>
                    <Link href={`/donate/${c.slug}`} className="btn-outline btn-sm">Donate<span className="sr-only"> to {c.title}</span></Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <aside className="min-w-0 space-y-6" aria-label="Visiting">
          <Section id="visit" title="Visiting" verified={t.verified.visitor}>
            {t.openingHours ? <><h3 className="font-sans font-semibold">Opening hours</h3><Text>{t.openingHours}</Text></> : <p className="text-sm text-muted">Opening hours not provided yet.</p>}
            {t.visitorInfo && <><h3 className="mt-4 font-sans font-semibold">Visitor guidance</h3><Text>{t.visitorInfo}</Text></>}
            {t.accessibility && <><h3 className="mt-4 font-sans font-semibold">Accessibility</h3><Text>{t.accessibility}</Text></>}
            {upcoming.length > 0 && (
              <>
                <h3 className="mt-4 font-sans font-semibold">Upcoming festivals and events</h3>
                <ul className="mt-1 space-y-2 text-sm">{upcoming.map((e) => <li key={`${e.title}-${e.startsOn}`}><span className="font-medium">{e.title}</span> — {DAY.format(new Date(e.startsOn))}{e.endsOn && e.endsOn !== e.startsOn ? ` to ${DAY.format(new Date(e.endsOn))}` : ""}{e.description && <span className="block text-muted">{e.description}</span>}</li>)}</ul>
              </>
            )}
          </Section>
          <Section id="location" title="Location" verified={t.verified.location}>
            <address className="text-sm not-italic">{[t.address, t.city, t.region, t.postalCode, countryName(t.country)].filter(Boolean).join(", ")}</address>
            <p className="mt-2 text-xs text-muted">Local time zone: {t.timezone} ({zoneLabel(t.timezone)})</p>
            <a href={directionsUrl(t)} target="_blank" rel="noopener noreferrer" className="btn-outline btn-sm mt-3">Get directions<span className="sr-only"> (opens Google Maps in a new tab)</span></a>
          </Section>
          {(t.phone || t.email || t.website) && (
            <Section id="contact" title="Contact" verified={t.verified.contact}>
              <ul className="space-y-1 text-sm">
                {t.phone && <li>Phone: <a href={`tel:${t.phone.replace(/[^\d+]/g, "")}`} className="underline">{t.phone}</a></li>}
                {t.email && <li>Email: <a href={`mailto:${t.email}`} className="underline">{t.email}</a></li>}
                {t.website && <li><a href={t.website} target="_blank" rel="noopener noreferrer" className="underline">Official website<span className="sr-only"> (opens in a new tab)</span></a></li>}
              </ul>
            </Section>
          )}
          {t.reviewedAt && <p className="text-xs text-muted">Last reviewed by GodPuja on {DAY.format(new Date(t.reviewedAt))}.</p>}
        </aside>
      </div>
    </main>
  );
}

export default function TemplePage(props: Props) {
  return <Suspense fallback={<div className="mx-auto w-full max-w-7xl flex-1 px-4 py-12 text-muted" role="status">Loading…</div>}><Content {...props} /></Suspense>;
}
