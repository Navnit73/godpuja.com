import { ApiError } from "../api";
import { connectDB } from "../db";
import { Booking } from "../models/Booking";
import { PUBLIC_PANDIT, Pandit, type PanditDoc } from "../models/Pandit";
import { dupKey, isId, iso } from "../utils";
import mongoose from "mongoose";
import { averageOf } from "@/lib/rating";
import { availabilityProblem, hoursSummary } from "@/lib/pandit-availability";
import { ACTIVE_BOOKING_STATUSES } from "@/lib/booking-status";
import type { PanditInput } from "@/lib/validation/pandits";

export type AdminPandit = PanditInput & { id: string; reviewedAt: string | null; updatedAt: string; rating: { avg: number; count: number } };
const toAdmin = (p: PanditDoc): AdminPandit => ({
  id: String(p._id), name: p.name, slug: p.slug, photo: p.photo, intro: p.intro, experienceYears: p.experienceYears ?? null, credentials: p.credentials,
  languages: p.languages, traditions: p.traditions, services: p.services, coverage: p.coverage,
  verification: { status: p.verification.status, evidence: p.verification.evidence, reviewer: p.verification.reviewer },
  availability: { timezone: p.availability?.timezone || "Asia/Kolkata", weekly: p.availability?.weekly ?? [], away: p.availability?.away ?? [] },
  phone: p.phone, email: p.email, isActive: p.isActive, rating: { avg: averageOf(p.rating?.sum ?? 0, p.rating?.count ?? 0), count: p.rating?.count ?? 0 }, reviewedAt: iso(p.verification.reviewedAt), updatedAt: p.updatedAt.toISOString(),
});
const taken = () => new ApiError("CONFLICT", "Another Pandit already uses this URL name", { slug: "Already in use" });

export async function listPanditsAdmin() {
  await connectDB();
  return (await Pandit.find().sort({ name: 1 }).limit(1000).lean()).map(toAdmin);
}

export async function createPandit(input: PanditInput) {
  await connectDB();
  try {
    return toAdmin((await Pandit.create({ ...input, verification: { ...input.verification, reviewedAt: input.verification.status === "verified" ? new Date() : null } })).toObject() as PanditDoc);
  } catch (e) { if (dupKey(e)) throw taken(); throw e; }
}

/** Approval (verification) is part of the same form; changing the verification record stamps a new review date. */
export async function updatePandit(id: string, input: PanditInput, baseUpdatedAt: string) {
  if (!isId(id)) throw new ApiError("NOT_FOUND", "Pandit not found");
  await connectDB();
  const cur = await Pandit.findById(id).select("verification").lean();
  if (!cur) throw new ApiError("NOT_FOUND", "Pandit not found");
  const v = input.verification;
  const reviewed = v.status !== cur.verification.status || v.reviewer !== cur.verification.reviewer || v.evidence !== cur.verification.evidence;
  try {
    const res = await Pandit.findOneAndUpdate({ _id: id, updatedAt: new Date(baseUpdatedAt) }, { $set: { ...input, verification: { ...v, reviewedAt: reviewed ? new Date() : cur.verification.reviewedAt } } }, { returnDocument: "after" }).lean();
    if (!res) throw new ApiError("CONFLICT", "This profile was changed by someone else. Reload and try again.");
    return toAdmin(res);
  } catch (e) { if (dupKey(e)) throw taken(); throw e; }
}

export async function deletePandit(id: string) {
  if (!isId(id)) throw new ApiError("NOT_FOUND", "Pandit not found");
  await connectDB();
  if (await Booking.exists({ provider: id })) throw new ApiError("CONFLICT", "This Pandit has bookings. Switch the profile off instead of deleting.");
  const res = await Pandit.deleteOne({ _id: id });
  if (!res.deletedCount) throw new ApiError("NOT_FOUND", "Pandit not found");
}

export type PublicReview = { rating: number; comment: string; displayName: string; at: string };
export type PublicPandit = {
  id: string; name: string; photo: string; intro: string; experienceYears: number | null; credentials: string; languages: string[]; traditions: string[]; services: string[]; cities: string[]; homeVisits: boolean; online: boolean;
  rating: { avg: number; count: number }; reviews: PublicReview[]; hours: string;
};
/** Verified, active Pandits only (PRD §10.2: admin approval before a profile is public). Contact details are never public. */
export async function findPublicPandits(limit = 60): Promise<PublicPandit[]> {
  await connectDB();
  const rows = await Pandit.find(PUBLIC_PANDIT).sort({ name: 1 }).limit(limit).lean();
  const recent = rows.length ? await Booking.aggregate<{ _id: mongoose.Types.ObjectId; reviews: PublicReview[] }>([
    { $match: { provider: { $in: rows.map((p) => p._id) }, "review.status": "published" } },
    { $sort: { "review.at": -1 } },
    { $group: { _id: "$provider", reviews: { $push: { rating: "$review.rating", comment: "$review.comment", displayName: "$review.displayName", at: "$review.at" } } } },
    { $project: { reviews: { $slice: ["$reviews", 2] } } },
  ]) : [];
  const byPandit = new Map(recent.map((r) => [String(r._id), r.reviews.map((x) => ({ ...x, at: new Date(x.at).toISOString() }))]));
  return rows.map((p) => ({
    rating: { avg: averageOf(p.rating?.sum ?? 0, p.rating?.count ?? 0), count: p.rating?.count ?? 0 }, reviews: byPandit.get(String(p._id)) ?? [], hours: hoursSummary(p.availability),
    id: String(p._id), name: p.name, photo: p.photo, intro: p.intro, experienceYears: p.experienceYears ?? null, credentials: p.credentials, languages: p.languages,
    traditions: p.traditions, services: p.services, cities: p.coverage?.cities ?? [], homeVisits: p.coverage?.homeVisits ?? false, online: p.coverage?.online ?? false,
  }));
}

// ---------- availability (PRD §10.2, §15 Provider Availability) ----------
/**
 * Why each Pandit cannot take a session at `startsAt` for `minutes` (null = free): away dates, weekly hours, and overlap
 * with their other active bookings, in one booking query. shortcut: check-then-write, so two staff assigning the same
 * Pandit in the same second could both pass; add a per-Pandit lock if assignment volume grows.
 */
export async function panditProblems(ids: mongoose.Types.ObjectId[], startsAt: Date, minutes: number, excludeBooking?: mongoose.Types.ObjectId): Promise<Map<string, string | null>> {
  await connectDB();
  const [rows, others] = await Promise.all([
    Pandit.find({ _id: { $in: ids } }).select("availability").lean(),
    Booking.find({
      provider: { $in: ids }, status: { $in: ACTIVE_BOOKING_STATUSES }, startsAt: { $lt: new Date(startsAt.getTime() + minutes * 60_000), $gt: new Date(startsAt.getTime() - 24 * 3600_000) },
      ...(excludeBooking ? { _id: { $ne: excludeBooking } } : {}),
    }).select("provider startsAt durationMinutes").lean(),
  ]);
  const busy = new Set(others.filter((b) => b.startsAt.getTime() + (b.durationMinutes || 60) * 60_000 > startsAt.getTime()).map((b) => String(b.provider)));
  return new Map(rows.map((p) => [String(p._id), availabilityProblem(p.availability, startsAt, minutes, busy.has(String(p._id)))]));
}
export async function panditProblem(id: mongoose.Types.ObjectId, startsAt: Date, minutes: number, excludeBooking?: mongoose.Types.ObjectId) {
  const m = await panditProblems([id], startsAt, minutes, excludeBooking);
  return m.has(String(id)) ? m.get(String(id))! : "not found"; // null = free, so no ?? here
}

// ---------- reviews ----------
/** Recompute the Pandit's published-review totals from the bookings (the source of truth). */
export async function refreshPanditRating(id: mongoose.Types.ObjectId) {
  const [t] = await Booking.aggregate<{ sum: number; count: number }>([
    { $match: { provider: id, "review.status": "published" } }, { $group: { _id: null, sum: { $sum: "$review.rating" }, count: { $sum: 1 } } },
  ]);
  await Pandit.updateOne({ _id: id }, { $set: { rating: { sum: t?.sum ?? 0, count: t?.count ?? 0 } } });
}

const firstName = (name: string) => { const [a, b] = name.trim().split(/\s+/); return b ? `${a} ${b[0]}.` : a || "Customer"; };

/** The customer reviews the Pandit of their own completed booking. Editing sends it back for moderation. */
export async function saveBookingReview(userId: string, bookingId: string, input: { rating: number; comment: string }) {
  if (!isId(bookingId)) throw new ApiError("NOT_FOUND", "Booking not found");
  await connectDB();
  const b = await Booking.findOne({ _id: bookingId, user: new mongoose.Types.ObjectId(userId) }).select("status provider contact review").lean();
  if (!b) throw new ApiError("NOT_FOUND", "Booking not found");
  if (b.status !== "completed" || !b.provider) throw new ApiError("CONFLICT", "You can review the Pandit once the pooja is completed.");
  await Booking.updateOne({ _id: b._id }, { $set: { review: { ...input, displayName: firstName(b.contact.name), status: "pending", at: new Date(), moderatedBy: "" } } });
  if (b.review?.status === "published") await refreshPanditRating(b.provider);
  return { status: "pending" as const };
}

export type AdminPanditReview = { bookingId: string; reference: string; pandit: string; rating: number; comment: string; displayName: string; at: string };
export async function listPendingPanditReviews(limit = 50): Promise<AdminPanditReview[]> {
  await connectDB();
  const rows = await Booking.find({ "review.status": "pending" }).sort({ "review.at": 1 }).limit(limit).select("reference providerName review").lean();
  return rows.map((b) => ({ bookingId: String(b._id), reference: b.reference, pandit: b.providerName, rating: b.review!.rating, comment: b.review!.comment, displayName: b.review!.displayName, at: b.review!.at.toISOString() }));
}

export async function moderatePanditReview(bookingId: string, status: "published" | "rejected", at: string, actor: string) {
  if (!isId(bookingId)) throw new ApiError("NOT_FOUND", "Review not found");
  await connectDB();
  // Compare-and-set on the pending version the moderator saw.
  const b = await Booking.findOneAndUpdate({ _id: bookingId, "review.status": "pending", "review.at": new Date(at) }, { $set: { "review.status": status, "review.moderatedBy": actor } }).select("provider").lean();
  if (!b) {
    if (await Booking.exists({ _id: bookingId, "review.status": { $type: "string" } })) throw new ApiError("CONFLICT", "This review was changed or already handled. Reload to see the latest version.");
    throw new ApiError("NOT_FOUND", "Review not found");
  }
  if (!b.provider) throw new ApiError("NOT_FOUND", "Review not found");
  await refreshPanditRating(b.provider);
}
