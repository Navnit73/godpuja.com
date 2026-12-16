import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { audit } from "@/server/services/audit";
import { deleteShippingRate, updateShippingRate } from "@/server/services/shipping";
import { updateShippingRateSchema } from "@/lib/validation/shipping";

type Ctx = RouteContext<"/api/admin/shipping-rates/[id]">;

export const PATCH = handle(async (req, ctx: Ctx) => {
  const user = await requireUser("tax:write");
  const id = (await ctx.params).id;
  const updated = await updateShippingRate(id, updateShippingRateSchema.parse(await readJson(req)));
  await audit(user, "shipping.update", { type: "shippingRate", id }, ["rate"]);
  return ok(updated);
});

export const DELETE = handle(async (_req, ctx: Ctx) => {
  const user = await requireUser("tax:write");
  const id = (await ctx.params).id;
  await deleteShippingRate(id);
  await audit(user, "shipping.delete", { type: "shippingRate", id });
  return ok({ deleted: true });
});
