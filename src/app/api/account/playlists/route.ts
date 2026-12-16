import { z } from "zod";
import { handle, ok, readJson } from "@/server/api";
import { requireUser } from "@/server/auth/guard";
import { createPlaylist, listMyPlaylists } from "@/server/services/playlists";

const body = z.object({ name: z.string().trim().min(1, "Name your playlist").max(80), devotionalId: z.string().regex(/^[a-f0-9]{24}$/).nullish() });

export const GET = handle(async () => ok(await listMyPlaylists(String((await requireUser())._id)), { headers: { "Cache-Control": "private, no-store" } }));

export const POST = handle(async (req) => {
  const user = await requireUser();
  const { name, devotionalId } = body.parse(await readJson(req));
  return ok(await createPlaylist(String(user._id), name, devotionalId), { status: 201 });
});
