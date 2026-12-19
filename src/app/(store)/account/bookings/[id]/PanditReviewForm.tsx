"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Button from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Field";
import { api, ApiClientError } from "@/lib/api";
import { STARS } from "@/lib/rating";

const STATUS = { pending: "Thank you. Your review will appear once our team has read it.", published: "Your review is published.", rejected: "Your review was not published. You can edit and send it again." };

/** Rate the Pandit after a completed booking (PRD v1.1 §10.2). Editing sends it back for review. */
export default function PanditReviewForm({ id, pandit, initial }: { id: string; pandit: string; initial: { rating: number; comment: string; status: keyof typeof STATUS } | null }) {
  const router = useRouter();
  const [rating, setRating] = useState(initial?.rating ?? 0);
  const [comment, setComment] = useState(initial?.comment ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    if (!rating) { setError("Choose a star rating"); return; }
    setBusy(true); setError(null);
    try { await api.post(`/account/bookings/${id}/review`, { rating, comment }); router.refresh(); }
    catch (e) { setError(e instanceof ApiClientError ? (e.fields ? Object.values(e.fields)[0] : e.message) : "Something went wrong. Try again."); }
    finally { setBusy(false); }
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="space-y-3">
      {initial && <p role="status" className="text-sm text-muted">{STATUS[initial.status]}</p>}
      {error && <p role="alert" className="alert-error">{error}</p>}
      <fieldset>
        <legend className="label">How was {pandit}?</legend>
        <div className="flex gap-1">{STARS.map((n) => (
          <label key={n} className="cursor-pointer text-2xl leading-none">
            <input type="radio" name="rating" value={n} checked={rating === n} onChange={() => setRating(n)} className="sr-only peer" />
            <span aria-hidden="true" className={`peer-focus-visible:outline-2 ${n <= rating ? "text-saffron-600" : "text-muted"}`}>★</span>
            <span className="sr-only">{n} {n === 1 ? "star" : "stars"}</span>
          </label>
        ))}</div>
      </fieldset>
      <Textarea label="Your review" rows={3} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} />
      <Button type="submit" loading={busy}>{initial ? "Update review" : "Send review"}</Button>
    </form>
  );
}
