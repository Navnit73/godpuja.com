import { revalidateTag } from "next/cache";

/**
 * Wrapper around Next.js `revalidateTag`. In real Next.js requests (and mocked unit tests) it forwards directly;
 * when a route handler is called directly inside Vitest without a Next.js request store, it ignores the expected
 * `static generation store missing` invariant instead of turning a committed write into a 500.
 */
export function safeRevalidateTag(tag: string, profile: string | { expire?: number }) {
  try {
    revalidateTag(tag, profile);
  } catch (err) {
    if (err instanceof Error && err.message.includes("static generation store missing")) return;
    throw err;
  }
}
