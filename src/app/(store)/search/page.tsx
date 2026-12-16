import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import Link from "next/link";
import { Suspense } from "react";
import DevotionalCardView from "@/components/store/DevotionalCardView";
import PostCard from "@/components/store/PostCard";
import VidhiCardView from "@/components/store/VidhiCardView";
import PageBand from "@/components/store/PageBand";
import ProductListing from "@/components/store/ProductListing";
import { parseListing } from "@/lib/listing";
import { findFacets, findPublicProducts } from "@/server/services/products";
import { cleanQuery, contentCounts, correctedQuery, searchContentOverview, searchServices, type PoojaHit } from "@/server/services/search";
import { redirect } from "next/navigation";
import { priceLabel } from "@/components/store/TempleBits";
import { countryName } from "@/lib/address";
import { panditServiceLabel } from "@/lib/validation/pandits";
import type { PublicTempleCard } from "@/server/services/temples";
import type { PublicPandit } from "@/server/services/pandits";
import { findPublicDevotionalList } from "@/server/services/devotional";
import { findPublicPosts } from "@/server/services/pages";
import { findPublicVidhiList } from "@/server/services/vidhi";
import { DEVOTIONAL_TYPE_KEYS } from "@/lib/validation/devotional";
import { ApiError } from "@/server/api";
import { clientIpFromHeaders, rateLimit } from "@/server/rate-limit";

// Full-text search is the most expensive public query; cap it per client (per instance, see server/rate-limit.ts).
const SEARCH_LIMIT = 30;
function searchAllowed(h: Headers) {
  try {
    rateLimit(`search:${clientIpFromHeaders(h)}`, SEARCH_LIMIT, 60_000);
    return true;
  } catch (err) {
    if (err instanceof ApiError && err.code === "RATE_LIMITED") return false;
    throw err;
  }
}

export const metadata: Metadata = { title: "Search", robots: { index: false, follow: true } }; // result pages are not indexed

type Props = PageProps<"/search">;

const TABS = [["", "Everything"], ["temples", "Temples"], ["poojas", "Temple poojas"], ["pandits", "Pandits"], ["vidhi", "Pooja Vidhi"], ["devotional", "Aarti & Mantras"], ["posts", "Blog & guides"]] as const;
const SERVICE_TABS = ["temples", "poojas", "pandits"] as const;
type ServiceTab = (typeof SERVICE_TABS)[number];
const isServiceTab = (t: string): t is ServiceTab => (SERVICE_TABS as readonly string[]).includes(t);
type Tab = (typeof TABS)[number][0];
const tabHref = (q: string, tab: Tab, page = 1) => `/search?q=${encodeURIComponent(q)}${tab ? `&in=${tab}` : ""}${page > 1 ? `&page=${page}` : ""}`;

const TempleItem = ({ t }: { t: PublicTempleCard }) => (
  <li className="panel p-4"><Link href={t.href} className="font-medium hover:text-primary">{t.name}</Link>
    <p className="text-sm text-muted">{[t.city, t.region, countryName(t.country)].filter(Boolean).join(", ")}{t.deity && ` · ${t.deity}`}</p>
    {t.bookingEnabled && <span className="badge-primary mt-2">Poojas bookable</span>}</li>
);
const PoojaItem = ({ p }: { p: PoojaHit }) => (
  <li className="panel p-4"><Link href={p.href} className="font-medium hover:text-primary">{p.name}</Link>
    <p className="text-sm text-muted">At {p.templeName}, {p.city}</p><p className="mt-1 text-sm">{priceLabel(p)}</p></li>
);
const PanditItem = ({ p }: { p: PublicPandit }) => (
  <li className="panel p-4"><p className="font-medium">{p.name} <span className="badge-success ml-1">Verified</span></p>
    <p className="text-sm text-muted">{[p.languages.join(", "), p.cities.join(", "), p.online && "Online"].filter(Boolean).join(" · ")}</p>
    {p.services.length > 0 && <p className="mt-1 text-sm">{p.services.map(panditServiceLabel).join(", ")}</p>}
    <Link href="/book-a-pooja" className="btn-outline btn-sm mt-2">Request a Pandit</Link></li>
);
const PER = 12;

function Section({ title, total, tabKey, text, children }: { title: string; total: number; tabKey: Tab; text: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`s-${tabKey}`} className="mb-10">
      <div className="mb-4 flex items-end justify-between gap-3"><h2 id={`s-${tabKey}`} className="font-sans text-xl font-semibold">{title} <span className="text-sm font-normal text-muted">({total})</span></h2>
        {total > 3 && <Link href={tabHref(text, tabKey)} className="text-sm text-primary underline">See all {total}</Link>}</div>
      {children}
    </section>
  );
}

async function Content({ searchParams }: Props) {
  await connection();
  const raw = await searchParams;
  const q = typeof raw.q === "string" ? raw.q.trim() : "";
  const tab: Tab = TABS.some(([k]) => k && k === raw.in) ? (raw.in as Tab) : "";
  const exact = raw.exact === "1"; // the shopper asked for their own spelling: no automatic correction
  const from = typeof raw.from === "string" ? cleanQuery(raw.from) : "";
  const page = Math.max(1, Math.min(500, Number(raw.page) || 1));
  const query = parseListing(raw);
  const allowed = !query.q || searchAllowed(await headers());
  const text = cleanQuery(query.q ?? "");
  const active = !!query.q && allowed;

  // Run product search and content search in parallel (single pass instead of sequential waterfall + duplicate count/preview reads).
  let partial = false;
  let products: Awaited<ReturnType<typeof findPublicProducts>> | null = null;
  let facets: Awaited<ReturnType<typeof findFacets>> | undefined;
  let counts = { vidhi: 0, devotional: 0, posts: 0 };
  let services: Awaited<ReturnType<typeof searchServices>> | null = null;
  let overview: Awaited<ReturnType<typeof searchContentOverview>> | null = null;
  let full:
    | Awaited<ReturnType<typeof findPublicVidhiList>>
    | Awaited<ReturnType<typeof findPublicDevotionalList>>
    | Awaited<ReturnType<typeof findPublicPosts>>
    | null = null;

  if (active && !tab) {
    const [prodRes, ov, sv] = await Promise.all([findPublicProducts(query), searchContentOverview(text, 3), searchServices(text, { limit: 3 })]);
    services = sv;
    products = prodRes;
    overview = ov;
    counts = ov.counts;
    if (products.total === 0) {
      const alt = await findPublicProducts(query, { partial: true });
      if (alt.total > 0) { products = alt; partial = true; }
    }
    if (products.total > 0) facets = await findFacets(query, { partial });
  } else if (active && tab && isServiceTab(tab)) {
    const [cnts, sv] = await Promise.all([contentCounts(text), searchServices(text, { page, limit: PER })]);
    counts = cnts;
    services = sv;
  } else if (active && tab) {
    const [cnts, tabRes, sv] = await Promise.all([
      contentCounts(text),
      tab === "vidhi" ? findPublicVidhiList({ q: text, page, limit: PER, skipFacets: true })
        : tab === "devotional" ? findPublicDevotionalList({ types: DEVOTIONAL_TYPE_KEYS, q: text, page, limit: PER, skipFacets: true })
        : findPublicPosts("all", { q: text, page, limit: PER }),
      searchServices(text, { limit: 1 }),
    ]);
    counts = cnts;
    full = tabRes;
    services = sv;
  }
  const sCount = (t: ServiceTab) => services?.[t].total ?? 0;
  const nothing = active && !tab && (products?.total ?? 0) === 0 && counts.vidhi + counts.devotional + counts.posts + sCount("temples") + sCount("poojas") + sCount("pandits") === 0;
  // Typo tolerance: nothing found, and the site uses a close spelling -> show results for that instead (once).
  if (nothing && !exact && !from) {
    const fixed = await correctedQuery(text);
    if (fixed && fixed !== text.toLowerCase()) redirect(`/search?q=${encodeURIComponent(fixed)}&from=${encodeURIComponent(text)}`);
  }
  const countOf = (t: Tab) => (t === "vidhi" ? counts.vidhi : t === "devotional" ? counts.devotional : t === "posts" ? counts.posts : t && isServiceTab(t) ? sCount(t) : null);
  const pages = full ? full.pages : tab && isServiceTab(tab) ? Math.max(1, Math.ceil(sCount(tab) / PER)) : 1;

  return (
    <main id="main" tabIndex={-1} className="w-full flex-1">
      <PageBand title={query.q ? `Results for “${query.q}”` : "Search"} crumbs={[{ name: "Home", href: "/" }, { name: "Search" }]}>
        <form method="get" action="/search" role="search" aria-label="Search the site" className="mt-3 flex max-w-xl gap-2">
          <label htmlFor="q" className="sr-only">Search products, guides, aarti and mantras</label>
          <input id="q" name="q" type="search" defaultValue={q} maxLength={100} placeholder="Search products, guides, aarti, mantras…" className="input h-11 flex-1 rounded-md pl-5" />
          {tab && <input type="hidden" name="in" value={tab} />}
          <button type="submit" className="btn-primary">Search</button>
        </form>
      </PageBand>
      <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6">
        {active && (
          <nav aria-label="Result types" className="mb-6"><ul className="flex flex-wrap gap-2">
            {TABS.map(([k, label]) => {
              const n = countOf(k);
              return <li key={k || "all"}><Link href={tabHref(text, k)} aria-current={tab === k ? "page" : undefined} className={`chip ${tab === k ? "border-primary text-primary" : ""}`}>{label}{n !== null && ` (${n})`}</Link></li>;
            })}
          </ul></nav>
        )}
        {from && active && <p className="mb-4 text-sm" role="status">Showing results for <strong>{text}</strong>. <Link className="text-primary underline" href={`/search?q=${encodeURIComponent(from)}&exact=1`}>Search instead for “{from}”</Link></p>}
        {!allowed ? <p className="text-muted" role="status">Too many searches in a short time. Please wait a minute and try again.</p>
        : !query.q ? <p className="text-muted">{q.length === 1 ? "Type at least 2 characters to search." : "Enter a word to search products, temples, poojas, Pandits, Pooja Vidhi guides, aarti, mantras and the blog."}</p>
        : nothing ? (
          <div className="rounded-2xl border border-dashed border-sandal-300 bg-surface px-6 py-12 text-center" role="status">
            <p className="text-lg font-semibold">Nothing found for “{text}”</p>
            <p className="mt-2 text-muted">Check the spelling, try fewer or simpler words, or browse:</p>
            <p className="mt-5 flex flex-wrap justify-center gap-2">
              {[["Shop", "/shop"], ["Temples", "/temples"], ["Book a Pooja", "/book-a-pooja"], ["Pooja Vidhi", "/pooja-vidhi"], ["Aarti", "/aarti"], ["Mantras", "/mantras"], ["Blog", "/blog"]].map(([l, h]) => <Link key={h} href={h} className="chip">{l}</Link>)}
            </p>
          </div>
        )
        : tab && isServiceTab(tab) ? (
          <>
            {sCount(tab) === 0 ? <p className="text-muted">No results in this section.</p> : (
              <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {tab === "temples" && services!.temples.items.map((t) => <TempleItem key={t.id} t={t} />)}
                {tab === "poojas" && services!.poojas.items.map((p) => <PoojaItem key={p.id} p={p} />)}
                {tab === "pandits" && services!.pandits.items.map((p) => <PanditItem key={p.id} p={p} />)}
              </ul>
            )}
            {pages > 1 && (
              <nav aria-label="Pagination" className="mt-10 flex items-center justify-between gap-3 border-t border-sandal-200 pt-6 text-sm">
                {page > 1 ? <Link rel="prev" className="btn-outline btn-sm" href={tabHref(text, tab, page - 1)}>Previous</Link> : <span />}
                <p className="text-muted">Page {page} of {pages}</p>
                {page < pages ? <Link rel="next" className="btn-outline btn-sm" href={tabHref(text, tab, page + 1)}>Next</Link> : <span />}
              </nav>
            )}
          </>
        )
        : tab ? (
          <>
            {full && (full as { items: unknown[] }).items.length === 0 ? <p className="text-muted">No results in this section.</p> : (
              <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {tab === "vidhi" && (full as Awaited<ReturnType<typeof findPublicVidhiList>>).items.map((v) => <VidhiCardView key={v.id} v={v} />)}
                {tab === "devotional" && (full as Awaited<ReturnType<typeof findPublicDevotionalList>>).items.map((d) => <DevotionalCardView key={d.id} d={d} />)}
                {tab === "posts" && (full as Awaited<ReturnType<typeof findPublicPosts>>).items.map((p) => <PostCard key={p.id} p={p} showKind />)}
              </ul>
            )}
            {pages > 1 && (
              <nav aria-label="Pagination" className="mt-10 flex items-center justify-between gap-3 border-t border-sandal-200 pt-6 text-sm">
                {page > 1 ? <Link rel="prev" className="btn-outline btn-sm" href={tabHref(text, tab, page - 1)}>Previous</Link> : <span />}
                <p className="text-muted">Page {page} of {pages}</p>
                {page < pages ? <Link rel="next" className="btn-outline btn-sm" href={tabHref(text, tab, page + 1)}>Next</Link> : <span />}
              </nav>
            )}
          </>
        ) : (
          <>
            {services && sCount("temples") > 0 && <Section text={text} title="Temples" total={sCount("temples")} tabKey="temples"><ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">{services.temples.items.map((t) => <TempleItem key={t.id} t={t} />)}</ul></Section>}
            {services && sCount("poojas") > 0 && <Section text={text} title="Temple poojas" total={sCount("poojas")} tabKey="poojas"><ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">{services.poojas.items.map((p) => <PoojaItem key={p.id} p={p} />)}</ul></Section>}
            {services && sCount("pandits") > 0 && <Section text={text} title="Pandits" total={sCount("pandits")} tabKey="pandits"><ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">{services.pandits.items.map((p) => <PanditItem key={p.id} p={p} />)}</ul></Section>}
            {overview && counts.vidhi > 0 && <Section text={text} title="Pooja Vidhi" total={counts.vidhi} tabKey="vidhi"><ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">{overview.vidhi.map((v) => <VidhiCardView key={v.id} v={v} />)}</ul></Section>}
            {overview && counts.devotional > 0 && <Section text={text} title="Aarti & Mantras" total={counts.devotional} tabKey="devotional"><ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">{overview.devotional.map((d) => <DevotionalCardView key={d.id} d={d} />)}</ul></Section>}
            {overview && counts.posts > 0 && <Section text={text} title="Blog & guides" total={counts.posts} tabKey="posts"><ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">{overview.posts.map((p) => <PostCard key={p.id} p={p} showKind />)}</ul></Section>}
            {products && products.total > 0 && (
              <>
                {partial && <p className="mb-4 text-sm text-muted" role="status">No exact matches, so these products contain words starting with “{text}”.</p>}
                <ProductListing base="/search" query={query} result={products} facets={facets} hiddenFields={{ q: query.q }} heading={`Products for ${query.q}`} />
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}

export default function SearchPage(props: Props) {
  return <Suspense fallback={<div className="mx-auto w-full max-w-7xl flex-1 px-4 py-12 text-muted" role="status">Loading…</div>}><Content {...props} /></Suspense>;
}
