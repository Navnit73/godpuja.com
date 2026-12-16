import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { audit } from "@/server/services/audit";
import { createTemple } from "@/server/services/temples";
import { templeInputSchema } from "@/lib/validation/temples";

export const POST = handle(async (req) => {
  const user = await requireUser("temples:write");
  const t = await createTemple(user, templeInputSchema.parse(await readJson(req)));
  await audit(user, "temple.create", { type: "temple", id: t.id }, ["profile"]);
  return ok(t, { status: 201 });
});
