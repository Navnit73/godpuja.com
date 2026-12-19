import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { invalidateDonationTotals } from "@/server/public/donation-totals";
import { audit } from "@/server/services/audit";
import { updateDonationStatus } from "@/server/services/donations";
import { donationUpdateSchema } from "@/lib/validation/donations";

// Reconciliation: record whether the recipient received the money (PRD v1.1 §7). Amounts never change.
export const PATCH = handle(async (req, ctx: RouteContext<"/api/admin/donations/[id]">) => {
  const user = await requireUser("donations:write");
  const id = (await ctx.params).id;
  const d = await updateDonationStatus(user, id, donationUpdateSchema.parse(await readJson(req)));
  invalidateDonationTotals();
  await audit(user, "donation.status", { type: "donation", id }, [`status:${d.status}`]);
  return ok(d);
});
