import { handle, ok, readJson } from "@/server/api";
import { requireVerifiedCustomer } from "@/server/auth/customer";
import { clientIp, rateLimitShared } from "@/server/rate-limit";
import { invalidateDonationTotals } from "@/server/public/donation-totals";
import { createDonation } from "@/server/services/donations";
import { donateSchema } from "@/lib/validation/donations";

// Record a donation the donor pays to the verified recipient directly (PRD v1.1 §7, decision 12).
export const POST = handle(async (req) => {
  await rateLimitShared(`donate:${clientIp(req)}`, 10, 60_000);
  const user = await requireVerifiedCustomer(req);
  const d = await createDonation(user, donateSchema.parse(await readJson(req)));
  invalidateDonationTotals();
  return ok(d, { status: 201 });
});
