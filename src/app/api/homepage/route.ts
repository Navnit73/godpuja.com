import { connection } from "next/server";
import { handle, ok } from "@/server/api";
import { getPublicHomepage } from "@/server/public/homepage";

const PUBLIC_CACHE = { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" };

export const GET = handle(async () => {
  await connection(); // request-time: never read the database during `next build`
  return ok(await getPublicHomepage(), { headers: PUBLIC_CACHE });
});
