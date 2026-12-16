import { z } from "zod";
import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { invalidatePhase2 } from "@/server/public/phase2";
import { audit } from "@/server/services/audit";
import { saveRecipient } from "@/server/services/donations";
import { recipientInputSchema } from "@/lib/validation/donations";

const body = z.object({ recipient: recipientInputSchema, baseUpdatedAt: z.iso.datetime({ offset: true }) });

export const PATCH = handle(async (req, ctx: RouteContext<"/api/admin/donations/recipients/[id]">) => {
  const user = await requireUser("donations:write");
  const id = (await ctx.params).id;
  const { recipient, baseUpdatedAt } = body.parse(await readJson(req));
  const r = await saveRecipient(id, recipient, baseUpdatedAt);
  await audit(user, "donation_recipient.update", { type: "donation_recipient", id }, [`verification:${r.verification.status}`, "payment"]);
  invalidatePhase2();
  return ok(r);
});
