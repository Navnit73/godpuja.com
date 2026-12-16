import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { audit } from "@/server/services/audit";
import { applyStaffAction } from "@/server/services/bookings";
import { staffBookingActionSchema } from "@/lib/validation/bookings";

// Confirm / reject / reschedule / assign / … (PRD v1.1 §6.7). Access is checked per booking (temple scope) in the service.
export const POST = handle(async (req, ctx: RouteContext<"/api/admin/bookings/[id]">) => {
  const user = await requireUser("bookings:write");
  const id = (await ctx.params).id;
  const a = staffBookingActionSchema.parse(await readJson(req));
  const b = await applyStaffAction(user, id, a);
  await audit(user, `booking.${a.action}`, { type: "booking", id }, [`status:${b.status}`]);
  return ok(b);
});
