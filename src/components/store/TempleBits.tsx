import { formatMoney } from "@/lib/money";

/** PRD v1.1 §6.8: say plainly whether GodPuja checked a section or the temple supplied it. */
export function Source({ verified }: { verified: boolean }) {
  return verified
    ? <span className="badge-success">Verified by GodPuja</span>
    : <span className="badge-muted">Supplied by the temple, not independently verified</span>;
}

export function priceLabel(s: { pricingModel: string; price: number; currency: string }) {
  if (s.pricingModel === "quote") return "Price on request";
  if (s.pricingModel === "variable") return `From ${formatMoney(s.price, s.currency)}`;
  if (s.pricingModel === "donation") return s.price > 0 ? `Offering, from ${formatMoney(s.price, s.currency)}` : "Offering of your choice";
  return formatMoney(s.price, s.currency);
}

export const durationLabel = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`);

export function directionsUrl(t: { name: string; address: string; city: string; lat: number | null; lng: number | null }) {
  const dest = t.lat != null && t.lng != null ? `${t.lat},${t.lng}` : [t.name, t.address, t.city].filter(Boolean).join(", ");
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`;
}
