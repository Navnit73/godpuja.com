import type { Metadata } from "next";
import Link from "next/link";
import { io } from "next/cache";
import { Suspense } from "react";
import PageBand from "@/components/store/PageBand";
import PanditRequestForm from "@/components/store/PanditRequestForm";
import StoreImage from "@/components/store/StoreImage";
import { allCountries } from "@/lib/address";
import { panditServiceLabel } from "@/lib/validation/pandits";
import { formatRating, ratingText } from "@/lib/rating";
import { currentUser } from "@/server/auth/guard";
import { findPublicPandits } from "@/server/services/pandits";
import { findFeaturedTemples } from "@/server/services/temples";

export const metadata: Metadata = {
  title: "Book a Pooja",
  description: "Book a pooja at a verified temple, or ask for a verified Pandit at your home, another venue or online.",
};

async function Content() {
  await io();
  const [user, pandits, temples] = await Promise.all([currentUser(), findPublicPandits(), findFeaturedTemples(3)]);
  const bookable = temples.filter((t) => t.bookingEnabled);
  return (
    <main id="main" tabIndex={-1} className="w-full flex-1">
      <PageBand title="Book a Pooja" description="At a temple, at your home or another venue, or online." crumbs={[{ name: "Home", href: "/" }, { name: "Book a Pooja" }]} />
      <div className="mx-auto w-full max-w-7xl space-y-10 px-4 py-8 sm:px-6">
        <section aria-labelledby="temple-h" className="panel p-5 sm:p-6">
          <h2 id="temple-h" className="font-sans text-xl font-semibold">At a temple</h2>
          <p className="mt-1 text-sm text-muted">Each temple offers its own poojas, prices and times. Choose a temple to see what you can book there.</p>
          {bookable.length > 0 && <ul className="mt-3 flex flex-wrap gap-2">{bookable.map((t) => <li key={t.id}><Link href={`${t.href}#poojas`} className="chip">{t.name}, {t.city}</Link></li>)}</ul>}
          <Link href="/temples" className="btn-primary mt-4">Find a temple</Link>
        </section>

        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
          <section aria-labelledby="pandits-h" className="min-w-0">
            <h2 id="pandits-h" className="font-sans text-xl font-semibold">At home, a venue or online</h2>
            <p className="mt-1 text-sm text-muted">Send a request; our team assigns a verified Pandit and confirms with you. Every Pandit listed here has been checked by GodPuja.</p>
            {pandits.length === 0 ? <p className="mt-4 text-sm">Our Pandit network is being set up. You can still send a request and we will get back to you.</p> : (
              <ul className="mt-4 space-y-3">
                {pandits.map((p) => (
                  <li key={p.id} className="panel flex gap-4 p-4">
                    {p.photo && <StoreImage src={p.photo} alt="" width={72} height={72} className="h-18 w-18 shrink-0 rounded-full object-cover" />}
                    <div className="min-w-0 text-sm">
                      <p className="font-sans text-base font-semibold">{p.name} <span className="badge-success ml-1 align-middle">Verified</span></p>
                      {p.rating.count > 0 && <p className="text-sm"><span aria-hidden="true">★ {formatRating(p.rating.avg)} ({p.rating.count})</span><span className="sr-only">{ratingText(p.rating.avg, p.rating.count)}</span></p>}
                      {p.experienceYears != null && <p className="text-muted">{p.experienceYears} years of experience</p>}
                      {p.intro && <p className="mt-1 line-clamp-3">{p.intro}</p>}
                      <p className="mt-1 text-muted">{[p.languages.join(", "), p.traditions.join(", ")].filter(Boolean).join(" · ")}</p>
                      {p.services.length > 0 && <p className="mt-1">{p.services.map(panditServiceLabel).join(", ")}</p>}
                      <p className="mt-1 text-xs text-muted">{[p.homeVisits && (p.cities.length ? `Home visits: ${p.cities.join(", ")}` : "Home visits"), p.online && "Online"].filter(Boolean).join(" · ")}</p>
                      {p.hours && <p className="mt-1 text-xs text-muted">Usually available: {p.hours}</p>}
                      {p.reviews.length > 0 && <ul className="mt-2 space-y-1">{p.reviews.map((r, i) => <li key={i} className="text-xs"><span aria-label={`${r.rating} out of 5`}>{"★".repeat(r.rating)}</span> “{r.comment}” — {r.displayName}</li>)}</ul>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <div className="min-w-0">
            <PanditRequestForm pandits={pandits.map((p) => ({ id: p.id, name: p.name }))} countries={allCountries()} account={!user ? "signed_out" : user.emailVerifiedAt ? "ok" : "unverified"} name={user?.name ?? ""} />
          </div>
        </div>
      </div>
    </main>
  );
}

export default function BookAPoojaPage() {
  return <Suspense fallback={<div className="mx-auto w-full max-w-7xl flex-1 px-4 py-12 text-muted" role="status">Loading…</div>}><Content /></Suspense>;
}
