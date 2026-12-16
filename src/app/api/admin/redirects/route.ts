import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { invalidateRedirectCache } from "@/server/route-check";
import { createRedirect, listRedirects } from "@/server/services/redirects";
import { listRedirectsSchema, redirectInputSchema } from "@/lib/validation/seo";

export const GET = handle(async (req) => {
  await requireUser("seo:write");
  const { items, ...meta } = await listRedirects(listRedirectsSchema.parse(Object.fromEntries(new URL(req.url).searchParams)));
  return ok(items, { meta });
});

// Immediately clears this instance's redirect table; peer instances refresh within 60 s.
export const POST = handle(async (req) => {
  await requireUser("seo:write");
  const created = await createRedirect(redirectInputSchema.parse(await readJson(req)));
  invalidateRedirectCache();
  return ok(created, { status: 201 });
});
