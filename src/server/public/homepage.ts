import { cacheLife, cacheTag } from "next/cache";
import { findPublicHomepage } from "../services/homepage";
import { safeRevalidateTag } from "./revalidate";

/**
 * Cached 60 s (offers expire by time). Tagged with list tags so publishing content or updating catalog rails
 * refreshes the homepage without coupling to unrelated entity detail caches.
 */
export async function getPublicHomepage() {
  "use cache";
  cacheTag("home", "product-list", "categories", "page-list", "vidhi-list", "devotional-list");
  const home = await findPublicHomepage();
  cacheLife("chrome");
  return home;
}

export const invalidateHomepage = () => safeRevalidateTag("home", { expire: 0 });
