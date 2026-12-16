import { z } from "zod";
import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { addToPlaylist } from "@/server/services/playlists";

export const POST = handle(async (req, ctx: RouteContext<"/api/account/playlists/[id]/items">) => {
  const user = await requireUser();
  const { devotionalId } = z.object({ devotionalId: z.string().regex(/^[a-f0-9]{24}$/, "Invalid item") }).parse(await readJson(req));
  return ok(await addToPlaylist(String(user._id), (await ctx.params).id, devotionalId), { status: 201 });
});
