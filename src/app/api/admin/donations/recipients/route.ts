import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { invalidatePhase2 } from "@/server/public/phase2";
import { audit } from "@/server/services/audit";
import { saveRecipient } from "@/server/services/donations";
import { recipientInputSchema } from "@/lib/validation/donations";

export const POST = handle(async (req) => {
  const user = await requireUser("donations:write");
  const r = await saveRecipient(null, recipientInputSchema.parse(await readJson(req)));
  invalidatePhase2();
  await audit(user, "donation_recipient.create", { type: "donation_recipient", id: r.id }, [`verification:${r.verification.status}`]);
  return ok(r, { status: 201 });
});
