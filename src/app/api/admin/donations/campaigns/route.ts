import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { invalidatePhase2 } from "@/server/public/phase2";
import { audit } from "@/server/services/audit";
import { saveCampaign } from "@/server/services/donations";
import { campaignInputSchema } from "@/lib/validation/donations";

export const POST = handle(async (req) => {
  const user = await requireUser("donations:write");
  const id = await saveCampaign(null, campaignInputSchema.parse(await readJson(req)));
  invalidatePhase2();
  await audit(user, "campaign.create", { type: "campaign", id });
  return ok({ id }, { status: 201 });
});
