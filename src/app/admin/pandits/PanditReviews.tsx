"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Button from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { api, ApiClientError } from "@/lib/api";
import type { AdminPanditReview } from "@/server/services/pandits";

/** Customer reviews of Pandits waiting for a person to read them; only published ones count toward the rating. */
export default function PanditReviews({ items, canWrite }: { items: AdminPanditReview[]; canWrite: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  async function moderate(id: string, at: string, status: "published" | "rejected") {
    setBusy(id);
    try { await api.post(`/admin/pandits/reviews/${id}`, { status, at }); toast(status === "published" ? "Review published" : "Review rejected"); router.refresh(); }
    catch (e) { toast(e instanceof ApiClientError ? e.message : "Could not update the review", "error"); }
    finally { setBusy(null); }
  }
  if (!items.length) return null;
  return (
    <section aria-labelledby="pr-h" className="card mt-6 p-5">
      <h2 id="pr-h" className="mb-3 text-lg font-semibold">Reviews waiting ({items.length})</h2>
      <ul className="divide-y divide-border">{items.map((r) => (
        <li key={r.bookingId} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
          <div className="min-w-0">
            <p className="font-medium">{r.pandit} · <span aria-label={`${r.rating} out of 5 stars`}>{"★".repeat(r.rating)}{"☆".repeat(5 - r.rating)}</span></p>
            <p className="mt-1 whitespace-pre-line">{r.comment}</p>
            <p className="mt-1 text-xs text-muted">{r.displayName} · booking {r.reference}</p>
          </div>
          {canWrite && <div className="flex gap-2"><Button size="sm" loading={busy === r.bookingId} onClick={() => moderate(r.bookingId, r.at, "published")}>Publish<span className="sr-only"> review for {r.pandit}</span></Button><Button size="sm" variant="outline" disabled={busy === r.bookingId} onClick={() => moderate(r.bookingId, r.at, "rejected")}>Reject<span className="sr-only"> review for {r.pandit}</span></Button></div>}
        </li>
      ))}</ul>
    </section>
  );
}
