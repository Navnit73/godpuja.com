import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { rateLimitShared } from "@/server/rate-limit";
import { applyCustomerAction } from "@/server/services/bookings";
import { customerBookingActionSchema } from "@/lib/validation/bookings";

// The customer cancels their booking or accepts a new time the temple / operations proposed.
export const POST = handle(async (req, ctx: RouteContext<"/api/account/bookings/[id]">) => {
  const user = await requireUser();
  await rateLimitShared(`booking-action:${String(user._id)}`, 20, 15 * 60_000);
  const { action, note } = customerBookingActionSchema.parse(await readJson(req));
  return ok(await applyCustomerAction(String(user._id), (await ctx.params).id, action, note));
});
