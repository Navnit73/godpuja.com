import { findPublicTemple } from "@/server/services/temples";

const SEG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Public temple by URL params; junk params never reach the database. */
export async function loadTemple(params: Promise<{ country: string; city: string; slug: string }>) {
  const { country, city, slug } = await params;
  if (!/^[a-z]{2}$/.test(country) || !SEG.test(city) || !SEG.test(slug) || slug.length > 80 || city.length > 80) return null;
  return findPublicTemple(country, city, slug);
}
