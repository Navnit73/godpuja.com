import { cacheLife, cacheTag } from "next/cache";
import { donationTotals } from "../services/donations";
import type { DonationStatus } from "../models/Donation";
import { safeRevalidateTag } from "./revalidate";

const TAG = "donation-totals";

/**
 * Reconciliation totals for the admin donations screen. Cached so paging doesn't re-add every donation, and still
 * exact: every donation write (pledge, status change) expires the tag at once via invalidateDonationTotals().
 */
export async function getDonationTotals(status: DonationStatus | undefined, recipient: string | undefined) {
  "use cache";
  cacheTag(TAG);
  cacheLife("hours"); // safety net only; the tag is what keeps it exact
  return donationTotals({ status, recipient });
}

/** Call after any write that creates a donation or changes its status. */
export function invalidateDonationTotals() {
  safeRevalidateTag(TAG, { expire: 0 });
}
