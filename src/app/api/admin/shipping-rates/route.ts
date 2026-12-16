import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { audit } from "@/server/services/audit";
import { createShippingRate } from "@/server/services/shipping";
import { shippingRateSchema } from "@/lib/validation/shipping";

// Shipping rates sit with tax rules: both are per-destination money settings for admin / superadmin.
export const POST = handle(async (req) => {
  const user = await requireUser("tax:write");
  const created = await createShippingRate(shippingRateSchema.parse(await readJson(req)));
  await audit(user, "shipping.create", { type: "shippingRate", id: created.id }, ["country", "flatFee", "freeOver"]);
  return ok(created, { status: 201 });
});
