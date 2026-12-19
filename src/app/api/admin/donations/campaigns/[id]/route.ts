import { z } from "zod";
import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { invalidatePhase2 } from "@/server/public/phase2";
import { audit } from "@/server/services/audit";
import { saveCampaign } from "@/server/services/donations";
import { campaignInputSchema } from "@/lib/validation/donations";

const body = z.object({ campaign: campaignInputSchema, baseUpdatedAt: z.iso.datetime({ offset: true }) });

export const PATCH = handle(async (req, ctx: RouteContext<"/api/admin/donations/campaigns/[id]">) => {
  const user = await requireUser("donations:write");
  const id = (await ctx.params).id;
  const { campaign, baseUpdatedAt } = body.parse(await readJson(req));
  await saveCampaign(id, campaign, baseUpdatedAt);
  invalidatePhase2();
  await audit(user, "campaign.update", { type: "campaign", id });
  return ok({ id });
});
