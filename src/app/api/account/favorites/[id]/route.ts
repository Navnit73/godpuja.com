import { handle, ok } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { removeFavorite } from "@/server/services/playlists";

export const DELETE = handle(async (_req, ctx: RouteContext<"/api/account/favorites/[id]">) =>
  ok(await removeFavorite(String((await requireUser())._id), (await ctx.params).id)));
