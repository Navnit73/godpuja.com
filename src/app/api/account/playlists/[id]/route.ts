import { z } from "zod";
import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { deletePlaylist, updatePlaylist } from "@/server/services/playlists";

type Ctx = RouteContext<"/api/account/playlists/[id]">;
const body = z.object({
  name: z.string().trim().min(1, "Name your playlist").max(80).optional(),
  items: z.array(z.string().regex(/^[a-f0-9]{24}$/)).max(100).optional(),
  shared: z.boolean().optional(),
}).refine((v) => Object.keys(v).length > 0, "Nothing to update");

export const PATCH = handle(async (req, ctx: Ctx) => {
  const r = await updatePlaylist(String((await requireUser())._id), (await ctx.params).id, body.parse(await readJson(req)));
  return ok(r);
});

export const DELETE = handle(async (_req, ctx: Ctx) => {
  await deletePlaylist(String((await requireUser())._id), (await ctx.params).id);
  return ok({ deleted: true });
});
