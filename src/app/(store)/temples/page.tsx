import type { Metadata } from "next";
import Link from "next/link";
import { io } from "next/cache";
import { Suspense } from "react";
import PageBand from "@/components/store/PageBand";
import StoreImage from "@/components/store/StoreImage";
import { countryName } from "@/lib/address";
import { listTemplesSchema, TEMPLE_TYPE_LABEL, TEMPLE_TYPES, TEMPLES_BASE, type ListTemplesInput } from "@/lib/validation/temples";
import { env } from "@/server/env";
import { findPublicTemples } from "@/server/services/temples";

type Props = PageProps<"/temples">;
const KEYS = ["q", "country", "region", "city", "deity", "type", "page"] as const;

async function parse(searchParams: Props["searchParams"]): Promise<ListTemplesInput> {
  const raw = await searchParams;
  const pick = (k: string) => (typeof raw[k] === "string" && raw[k] ? (raw[k] as string) : undefined);
  const out: Record<string, unknown> = {};
  for (const k of KEYS) {
    const r = listTemplesSchema.shape[k].safeParse(pick(k));
    if (r.success) out[k] = r.data; // one bad value must not discard the others
  }
  return listTemplesSchema.parse(out);
}
const href = (q: ListTemplesInput, page = 1) => {
  const p = new URLSearchParams();
  for (const k of KEYS) if (k !== "page" && q[k]) p.set(k, String(q[k]));
  if (page > 1) p.set("page", String(page));
  const s = p.toString();
  return `${TEMPLES_BASE}${s ? `?${s}` : ""}`;
};

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  await io();
  const q = await parse(searchParams);
  const title = "Find temples";
  const description = "Verified temples with their timings, location, visitor information and the poojas you can book at each one.";
  const filtered = KEYS.some((k) => k !== "page" && q[k]);
  return {
    title, description, alternates: { canonical: `${env().SITE_URL.replace(/\/$/, "")}${TEMPLES_BASE}` },
    robots: filtered ? { index: false, follow: true } : undefined, // filtered views would compete with the main directory
  };
}

async function Content({ searchParams }: Props) {
  await io();
  const q = await parse(searchParams);
  const r = await findPublicTemples(q);
  const f = r.facets;
  const filtered = KEYS.some((k) => k !== "page" && q[k]);
  const select = (name: string, label: string, value: string | undefined, options: { value: string; label: string }[]) => options.length > 0 && (
    <div><label htmlFor={`f-${name}`} className="label">{label}</label>
      <select id={`f-${name}`} name={name} defaultValue={value ?? ""} className="input"><option value="">All</option>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></div>
  );
  return (
    <main id="main" tabIndex={-1} className="w-full flex-1">
      <PageBand title="Find temples" description="Every temple here has been reviewed by GodPuja. Information we have checked is marked verified." crumbs={[{ name: "Home", href: "/" }, { name: "Temples" }]} />
      <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6">
        <form method="get" role="search" aria-label="Search temples" className="mb-8 grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-7">
          <div className="sm:col-span-2"><label htmlFor="f-q" className="label">Temple, deity or city</label><input id="f-q" name="q" defaultValue={q.q} className="input" placeholder="e.g. Kashi Vishwanath" /></div>
          {select("country", "Country", q.country, f.countries.map((c) => ({ value: c, label: countryName(c) ?? c })))}
          {select("region", "State / region", q.region, f.regions.map((v) => ({ value: v, label: v })))}
          {select("city", "City", q.city, f.cities.map((v) => ({ value: v, label: v })))}
          {select("deity", "Deity", q.deity, f.deities.map((v) => ({ value: v, label: v })))}
          {select("type", "Type", q.type, TEMPLE_TYPES.filter((t) => f.types.includes(t)).map((t) => ({ value: t, label: TEMPLE_TYPE_LABEL[t] })))}
          <div className="flex gap-2 sm:col-span-2 lg:col-span-7">
            <button type="submit" className="btn-primary">Search</button>
            {filtered && <Link href={TEMPLES_BASE} className="btn-ghost">Clear filters</Link>}
          </div>
        </form>
        <p className="mb-4 text-sm text-muted" role="status">{r.total === 0 ? "No temples found" : `${r.total} temple${r.total === 1 ? "" : "s"}`}</p>
        {r.items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-sandal-300 bg-surface px-6 py-16 text-center">
            <p className="text-lg font-semibold">{filtered ? "No temples match your search" : "Temples are being added"}</p>
            <p className="mt-2 text-sm text-muted">{filtered ? "Try fewer filters or a different spelling." : "We publish a temple only after we have verified it."}</p>
            {filtered && <Link href={TEMPLES_BASE} className="btn-outline mt-5">See all temples</Link>}
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {r.items.map((t) => (
              <li key={t.id} className="panel flex flex-col overflow-hidden p-0">
                {t.image && <StoreImage src={t.image.url} alt={t.image.alt || ""} width={640} height={400} className="aspect-[16/10] w-full object-cover" />}
                <div className="flex flex-1 flex-col gap-1 p-4">
                  <h2 className="font-sans text-lg font-semibold"><Link href={t.href} className="hover:text-primary">{t.name}</Link></h2>
                  <p className="text-sm text-muted">{[t.city, t.region, countryName(t.country)].filter(Boolean).join(", ")}</p>
                  {t.deity && <p className="text-sm">Deity: {t.deity}</p>}
                  {t.shortDescription && <p className="mt-1 line-clamp-3 text-sm text-muted">{t.shortDescription}</p>}
                  <p className="mt-auto flex flex-wrap gap-2 pt-3">
                    <span className="badge-success">Verified</span>
                    {t.bookingEnabled && <span className="badge-primary">Poojas bookable</span>}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {r.pages > 1 && (
          <nav aria-label="Pagination" className="mt-10 flex items-center justify-between gap-3 border-t border-sandal-200 pt-6 text-sm">
            {r.page > 1 ? <Link rel="prev" className="btn-outline btn-sm" href={href(q, r.page - 1)}>Previous</Link> : <span />}
            <p className="text-muted">Page <span className="font-semibold text-foreground">{r.page}</span> of {r.pages}</p>
            {r.page < r.pages ? <Link rel="next" className="btn-outline btn-sm" href={href(q, r.page + 1)}>Next</Link> : <span />}
          </nav>
        )}
      </div>
    </main>
  );
}

export default function TemplesPage(props: Props) {
  return <Suspense fallback={<div className="mx-auto w-full max-w-7xl flex-1 px-4 py-12 text-muted" role="status">Loading…</div>}><Content {...props} /></Suspense>;
}
