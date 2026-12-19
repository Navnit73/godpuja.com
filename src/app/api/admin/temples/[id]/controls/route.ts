import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { invalidatePhase2 } from "@/server/public/phase2";
import { audit } from "@/server/services/audit";
import { setTempleControls } from "@/server/services/temples";
import { templeControlSchema } from "@/lib/validation/temples";

// Verification, publication and bookings: GodPuja staff only (PRD v1.1 §6.8).
export const PUT = handle(async (req, ctx: RouteContext<"/api/admin/temples/[id]/controls">) => {
  const user = await requireUser("temples:verify");
  const id = (await ctx.params).id;
  const t = await setTempleControls(user, id, templeControlSchema.parse(await readJson(req)));
  invalidatePhase2();
  await audit(user, "temple.controls", { type: "temple", id }, [`status:${t.status}`, `verification:${t.verification.status}`, `booking:${t.bookingEnabled}`]);
  return ok(t);
});
