import { cacheLife, cacheTag } from "next/cache";
import { findPublicFooter } from "../services/footer";
import { safeRevalidateTag } from "./revalidate";

/** Cached storefront read (60 s) — links to scheduled pages go live without a footer edit. */
export async function getPublicFooter() {
  "use cache";
  cacheTag("footer");
  const footer = await findPublicFooter();
  cacheLife("chrome");
  return footer;
}

export const invalidateFooter = () => safeRevalidateTag("footer", { expire: 0 });
