import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { invalidatePhase2 } from "@/server/public/phase2";
import { audit } from "@/server/services/audit";
import { createTempleService } from "@/server/services/temple-services";
import { templeServiceInputSchema } from "@/lib/validation/temples";

export const POST = handle(async (req, ctx: RouteContext<"/api/admin/temples/[id]/services">) => {
  const user = await requireUser("temples:write");
  const id = (await ctx.params).id;
  const s = await createTempleService(user, id, templeServiceInputSchema.parse(await readJson(req)));
  await audit(user, "temple_service.create", { type: "temple_service", id: s.id }, [`temple:${id}`]);
  invalidatePhase2();
  return ok(s, { status: 201 });
});
