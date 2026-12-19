import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { invalidatePhase2 } from "@/server/public/phase2";
import { audit } from "@/server/services/audit";
import { deleteTempleService, updateTempleService } from "@/server/services/temple-services";
import { updateTempleServiceSchema } from "@/lib/validation/temples";

type Ctx = RouteContext<"/api/admin/temple-services/[id]">;

// Schedule changes are audited (PRD v1.1 §6.7); `conflicts` = slots that keep existing bookings against the new schedule.
export const PATCH = handle(async (req, ctx: Ctx) => {
  const user = await requireUser("temples:write");
  const id = (await ctx.params).id;
  const { service, baseUpdatedAt } = updateTempleServiceSchema.parse(await readJson(req));
  const r = await updateTempleService(user, id, service, baseUpdatedAt);
  invalidatePhase2();
  await audit(user, "temple_service.update", { type: "temple_service", id }, ["terms", "schedule", ...(r.conflicts ? [`conflicts:${r.conflicts}`] : [])]);
  return ok(r);
});

export const DELETE = handle(async (_req, ctx: Ctx) => {
  const user = await requireUser("temples:write");
  const id = (await ctx.params).id;
  await deleteTempleService(user, id);
  invalidatePhase2();
  await audit(user, "temple_service.delete", { type: "temple_service", id });
  return ok({ deleted: true });
});
