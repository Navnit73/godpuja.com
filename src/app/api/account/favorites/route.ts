import { z } from "zod";
import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { addFavorite, favoriteIds } from "@/server/services/playlists";

export const GET = handle(async () => ok({ ids: await favoriteIds(String((await requireUser())._id)) }, { headers: { "Cache-Control": "private, no-store" } }));

export const POST = handle(async (req) => {
  const user = await requireUser();
  const { devotionalId } = z.object({ devotionalId: z.string().regex(/^[a-f0-9]{24}$/, "Invalid item") }).parse(await readJson(req));
  return ok(await addFavorite(String(user._id), devotionalId), { status: 201 });
});
