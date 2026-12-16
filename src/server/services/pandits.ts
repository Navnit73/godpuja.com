import { ApiError } from "../api";
import { connectDB } from "../db";
import { Booking } from "../models/Booking";
import { PUBLIC_PANDIT, Pandit, type PanditDoc } from "../models/Pandit";
import { dupKey, isId, iso } from "../utils";
import type { PanditInput } from "@/lib/validation/pandits";

export type AdminPandit = PanditInput & { id: string; reviewedAt: string | null; updatedAt: string };
const toAdmin = (p: PanditDoc): AdminPandit => ({
  id: String(p._id), name: p.name, slug: p.slug, photo: p.photo, intro: p.intro, experienceYears: p.experienceYears ?? null, credentials: p.credentials,
  languages: p.languages, traditions: p.traditions, services: p.services, coverage: p.coverage,
  verification: { status: p.verification.status, evidence: p.verification.evidence, reviewer: p.verification.reviewer },
  phone: p.phone, email: p.email, isActive: p.isActive, reviewedAt: iso(p.verification.reviewedAt), updatedAt: p.updatedAt.toISOString(),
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

export type PublicPandit = { id: string; name: string; photo: string; intro: string; experienceYears: number | null; credentials: string; languages: string[]; traditions: string[]; services: string[]; cities: string[]; homeVisits: boolean; online: boolean };
/** Verified, active Pandits only (PRD §10.2: admin approval before a profile is public). Contact details are never public. */
export async function findPublicPandits(limit = 60): Promise<PublicPandit[]> {
  await connectDB();
  const rows = await Pandit.find(PUBLIC_PANDIT).sort({ name: 1 }).limit(limit).lean();
  return rows.map((p) => ({
    id: String(p._id), name: p.name, photo: p.photo, intro: p.intro, experienceYears: p.experienceYears ?? null, credentials: p.credentials, languages: p.languages,
    traditions: p.traditions, services: p.services, cities: p.coverage?.cities ?? [], homeVisits: p.coverage?.homeVisits ?? false, online: p.coverage?.online ?? false,
  }));
}
