import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { audit } from "@/server/services/audit";
import { createPandit } from "@/server/services/pandits";
import { panditInputSchema } from "@/lib/validation/pandits";

export const POST = handle(async (req) => {
  const user = await requireUser("providers:write");
  const p = await createPandit(panditInputSchema.parse(await readJson(req)));
  await audit(user, "pandit.create", { type: "pandit", id: p.id }, [`verification:${p.verification.status}`]);
  return ok(p, { status: 201 });
});
