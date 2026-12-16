/**
 * Lightweight, zero-dependency storefront URL builders and shared limits.
 * Kept separate from `lib/validation/*` (which imports Zod v4) so Client Components
 * never pull Zod schemas into the browser bundle.
 */

export const VIDHI_BASE = "/pooja-vidhi";
export const vidhiHref = (slug: string) => `${VIDHI_BASE}/${slug}`;

export const AARTI_BASE = "/aarti";
export const MANTRA_BASE = "/mantras";
export const devotionalBase = (type: string) => (type === "aarti" ? AARTI_BASE : MANTRA_BASE);
export const devotionalHref = (type: string, slug: string) => `${devotionalBase(type)}/${slug}`;

export const MAX_ADDRESSES = 10;
