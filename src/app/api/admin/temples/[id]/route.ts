import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { invalidatePhase2 } from "@/server/public/phase2";
import { audit } from "@/server/services/audit";
import { deleteTemple, updateTemple } from "@/server/services/temples";
import { updateTempleSchema } from "@/lib/validation/temples";

type Ctx = RouteContext<"/api/admin/temples/[id]">;

export const PATCH = handle(async (req, ctx: Ctx) => {
  const user = await requireUser("temples:write");
  const id = (await ctx.params).id;
  const { temple, baseUpdatedAt } = updateTempleSchema.parse(await readJson(req));
  const r = await updateTemple(user, id, temple, baseUpdatedAt);
  await audit(user, "temple.update", { type: "temple", id }, ["profile", ...r.unverified.map((s) => `unverified:${s}`)]);
  invalidatePhase2();
  return ok(r);
});

export const DELETE = handle(async (_req, ctx: Ctx) => {
  const user = await requireUser("temples:verify");
  const id = (await ctx.params).id;
  await deleteTemple(user, id);
  await audit(user, "temple.delete", { type: "temple", id });
  invalidatePhase2();
  return ok({ deleted: true });
});
