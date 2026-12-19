import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { audit } from "@/server/services/audit";
import { moderatePanditReview } from "@/server/services/pandits";
import { reviewModerationSchema } from "@/lib/validation/pandits";

// Publish or reject a customer's Pandit review. `id` is the booking the review belongs to.
export const POST = handle(async (req, ctx: RouteContext<"/api/admin/pandits/reviews/[id]">) => {
  const user = await requireUser("providers:write");
  const id = (await ctx.params).id;
  const { status, at } = reviewModerationSchema.parse(await readJson(req));
  await moderatePanditReview(id, status, at, user.name);
  await audit(user, `pandit_review.${status}`, { type: "booking", id });
  return ok({ status });
});
