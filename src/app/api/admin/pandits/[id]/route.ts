import { z } from "zod";
import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { audit } from "@/server/services/audit";
import { deletePandit, updatePandit } from "@/server/services/pandits";
import { panditInputSchema } from "@/lib/validation/pandits";

type Ctx = RouteContext<"/api/admin/pandits/[id]">;
const body = z.object({ pandit: panditInputSchema, baseUpdatedAt: z.iso.datetime({ offset: true }) });

export const PATCH = handle(async (req, ctx: Ctx) => {
  const user = await requireUser("providers:write");
  const id = (await ctx.params).id;
  const { pandit, baseUpdatedAt } = body.parse(await readJson(req));
  const p = await updatePandit(id, pandit, baseUpdatedAt);
  await audit(user, "pandit.update", { type: "pandit", id }, [`verification:${p.verification.status}`]);
  return ok(p);
});

export const DELETE = handle(async (_req, ctx: Ctx) => {
  const user = await requireUser("providers:write");
  const id = (await ctx.params).id;
  await deletePandit(id);
  await audit(user, "pandit.delete", { type: "pandit", id });
  return ok({ deleted: true });
});
