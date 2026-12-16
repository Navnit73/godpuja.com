import { invalidateRouteCache } from "../route-check";
import { safeRevalidateTag } from "./revalidate";

/**
 * Temple, service and campaign pages read the database on each request (availability must be live), so only the
 * proxy's route verdicts and the sitemap need refreshing after an admin change.
 */
export function invalidatePhase2() {
  invalidateRouteCache(["t:", "dn:"]);
  safeRevalidateTag("sitemap", { expire: 0 });
}
