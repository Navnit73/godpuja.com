"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { DevotionalCard } from "@/server/services/devotional";
import type { PublicProduct } from "@/server/services/products";
import DevotionalCardView from "./DevotionalCardView";
import ProductCard from "./ProductCard";

const RECENT_KEY = "gp_recent_v1"; // written by RecentlyViewed
const readRecent = () => { try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]"); return Array.isArray(v) ? v.filter((s) => typeof s === "string").slice(0, 12) : []; } catch { return []; } };

/** "Recommended for you". Shows nothing until there is something to base it on (no generic filler). */
export default function ForYou({ heading = "Recommended for you" }: { heading?: string }) {
  const [data, setData] = useState<{ products: PublicProduct[]; devotionals: DevotionalCard[] } | null>(null);
  useEffect(() => {
    let live = true;
    api.post<{ products: PublicProduct[]; devotionals: DevotionalCard[] }>("/recommendations", { recent: readRecent() }).then((r) => live && setData(r)).catch(() => {});
    return () => { live = false; };
  }, []);
  if (!data || (!data.products.length && !data.devotionals.length)) return null;
  return (
    <section aria-labelledby="for-you" className="mx-auto mt-12 w-full max-w-7xl px-4 sm:px-6">
      <h2 id="for-you" className="section-title">{heading}</h2>
      {data.products.length > 0 && <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-5">{data.products.slice(0, 4).map((p) => <ProductCard key={p.id} p={p} />)}</ul>}
      {data.devotionals.length > 0 && (
        <>
          <h3 className="mt-8 font-sans text-lg font-semibold">Aarti and mantras you may like</h3>
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-5">{data.devotionals.slice(0, 4).map((d) => <DevotionalCardView key={d.id} d={d} />)}</ul>
        </>
      )}
    </section>
  );
}
