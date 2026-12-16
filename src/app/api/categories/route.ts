import { connection } from "next/server";
import { handle, ok } from "@/server/api";
import { getCategoryTree } from "@/server/public/catalog";

const PUBLIC_CACHE = { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" };

export const GET = handle(async () => {
  await connection();
  return ok(await getCategoryTree(), { headers: PUBLIC_CACHE });
});
