import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { audit } from "@/server/services/audit";
import { editSlot } from "@/server/services/temple-services";
import { slotEditSchema } from "@/lib/validation/temples";

export const PATCH = handle(async (req, ctx: RouteContext<"/api/admin/temple-slots/[id]">) => {
  const user = await requireUser("temples:write");
  const id = (await ctx.params).id;
  const edit = slotEditSchema.parse(await readJson(req));
  const slot = await editSlot(user, id, edit);
  await audit(user, "temple_slot.update", { type: "temple_slot", id }, [`capacity:${edit.capacity}`, `blocked:${edit.blocked}`]);
  return ok(slot);
});
