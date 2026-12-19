import mongoose from "mongoose";
import { ApiError } from "../api";
import { assertTempleAccess, templeFilter, type ScopedUser } from "../auth/scope";
import { can } from "../auth/permissions";
import { connectDB } from "../db";
import { Booking } from "../models/Booking";
import { DonationRecipient } from "../models/Donation";
import { User } from "../models/User";
import { PUBLIC_TEMPLE, Temple, type TempleDoc } from "../models/Temple";
import { TempleService, TempleSlot, type TempleServiceDoc } from "../models/TempleService";
import { dupKey, escapeRegex, isId, iso } from "../utils";
import { isTempleScoped } from "@/lib/roles";
import { ACTIVE_BOOKING_STATUSES } from "@/lib/booking-status";
import {
  citySlugOf, SECTION_FIELDS, TEMPLE_SECTIONS, templeHref, type ListTemplesInput, type TempleControlInput, type TempleInput, type TempleSection,
} from "@/lib/validation/temples";

type Staff = ScopedUser & { _id: unknown; name: string };
const NOT_FOUND = () => new ApiError("NOT_FOUND", "Temple not found");

// ---------- shapes ----------
const inputOf = (t: TempleDoc): TempleInput => ({
  name: t.name, slug: t.slug, shortDescription: t.shortDescription, description: t.description, images: t.images ?? [],
  country: t.country, region: t.region, city: t.city, address: t.address, postalCode: t.postalCode, lat: t.lat ?? null, lng: t.lng ?? null, timezone: t.timezone,
  deity: t.deity, templeType: t.templeType, history: t.history, significance: t.significance, traditions: t.traditions,
  openingHours: t.openingHours, visitorInfo: t.visitorInfo, accessibility: t.accessibility, events: t.events ?? [],
  phone: t.phone, email: t.email, website: t.website, isFeatured: t.isFeatured,
});

export type AdminTemple = TempleInput & {
  id: string; citySlug: string; status: "draft" | "published"; bookingEnabled: boolean; bookingResponsibility: string;
  verification: { status: TempleDoc["verification"]["status"]; evidence: string; reviewer: string; reviewedAt: string | null; nextReviewAt: string | null; verifiedSections: TempleSection[] };
  public: boolean; href: string; updatedAt: string;
};
const toAdmin = (t: TempleDoc): AdminTemple => ({
  ...inputOf(t), id: String(t._id), citySlug: t.citySlug, status: t.status, bookingEnabled: t.bookingEnabled, bookingResponsibility: t.bookingResponsibility,
  verification: { ...t.verification, reviewedAt: iso(t.verification.reviewedAt), nextReviewAt: iso(t.verification.nextReviewAt), verifiedSections: t.verification.verifiedSections ?? [] },
  public: t.status === "published" && t.verification.status === "verified", href: templeHref(t), updatedAt: t.updatedAt.toISOString(),
});

/** Which sections an edit touched (compared field by field). */
export function changedSections(before: TempleInput, after: TempleInput): TempleSection[] {
  const same = (k: string) => JSON.stringify((before as Record<string, unknown>)[k]) === JSON.stringify((after as Record<string, unknown>)[k]);
  return TEMPLE_SECTIONS.filter((s) => !SECTION_FIELDS[s].every(same));
}

// ---------- admin ----------
export async function listTemplesAdmin(user: ScopedUser, q: { q?: string; page: number }, limit = 25) {
  await connectDB();
  const filter = { ...templeFilter(user, "_id"), ...(q.q ? { $or: [{ name: { $regex: escapeRegex(q.q), $options: "i" } }, { city: { $regex: escapeRegex(q.q), $options: "i" } }] } : {}) };
  const [rows, total] = await Promise.all([Temple.find(filter).sort({ updatedAt: -1 }).skip((q.page - 1) * limit).limit(limit).lean(), Temple.countDocuments(filter)]);
  return { items: rows.map(toAdmin), total, page: q.page, pages: Math.max(1, Math.ceil(total / limit)) };
}

async function loadFor(user: ScopedUser, id: string, permission: "temples:read" | "temples:write" | "temples:verify") {
  if (!isId(id)) throw NOT_FOUND();
  assertTempleAccess(user, id, permission);
  await connectDB();
  const t = await Temple.findById(id).lean();
  if (!t) throw NOT_FOUND();
  return t;
}

export const getTempleAdmin = async (user: ScopedUser, id: string) => toAdmin(await loadFor(user, id, "temples:read"));

/** New temples come from GodPuja staff; an operator only edits the temples assigned to them. Always starts as an unverified draft. */
export async function createTemple(user: Staff, input: TempleInput): Promise<AdminTemple> {
  if (!can(user.role, "temples:write") || isTempleScoped(user.role)) throw new ApiError("FORBIDDEN", "Not allowed");
  await connectDB();
  try {
    const t = await Temple.create({ ...input, citySlug: citySlugOf(input.city) });
    return toAdmin(t.toObject() as TempleDoc);
  } catch (e) {
    if (dupKey(e)) throw new ApiError("CONFLICT", "Another temple already uses this URL", { slug: "Already in use" });
    throw e;
  }
}

/**
 * Save the profile. Changing a field removes GodPuja's "verified" mark from its section, so supplied information is
 * never shown as verified (PRD §6.8). The URL parts (slug, country, city) are fixed while the temple is published.
 */
export async function updateTemple(user: Staff, id: string, input: TempleInput, baseUpdatedAt: string): Promise<{ temple: AdminTemple; unverified: TempleSection[] }> {
  const cur = await loadFor(user, id, "temples:write");
  if (cur.status === "published" && (input.slug !== cur.slug || input.country !== cur.country || citySlugOf(input.city) !== cur.citySlug)) {
    throw new ApiError("VALIDATION_ERROR", "Unpublish the temple before changing its URL, country or city.", { slug: "Fixed while published" });
  }
  // Slots are keyed by UTC start; moving the zone would create a second set beside the booked ones.
  if (input.timezone !== cur.timezone && await TempleSlot.exists({ temple: cur._id, startsAt: { $gt: new Date() } })) {
    throw new ApiError("VALIDATION_ERROR", "The time zone cannot change while the temple has upcoming slots.", { timezone: "Fixed while slots exist" });
  }
  if (!can(user.role, "temples:verify")) input = { ...input, isFeatured: cur.isFeatured }; // featuring is a GodPuja decision
  const unverified = changedSections(inputOf(cur), input).filter((s) => cur.verification.verifiedSections.includes(s));
  try {
    const res = await Temple.findOneAndUpdate(
      { _id: id, updatedAt: new Date(baseUpdatedAt) },
      { $set: { ...input, citySlug: citySlugOf(input.city) }, $pull: { "verification.verifiedSections": { $in: unverified } } },
      { returnDocument: "after" },
    ).lean();
    if (!res) throw new ApiError("CONFLICT", "This temple was changed by someone else. Reload and try again.");
    return { temple: toAdmin(res), unverified };
  } catch (e) {
    if (dupKey(e)) throw new ApiError("CONFLICT", "Another temple already uses this URL", { slug: "Already in use" });
    throw e;
  }
}

/** Verification, publication and bookings (temples:verify only, never a temple's own operator). */
export async function setTempleControls(user: Staff, id: string, c: TempleControlInput): Promise<AdminTemple> {
  const cur = await loadFor(user, id, "temples:verify");
  const reviewed = c.verification.status !== cur.verification.status || c.verification.reviewer !== cur.verification.reviewer || c.verification.evidence !== cur.verification.evidence;
  const res = await Temple.findByIdAndUpdate(id, {
    $set: {
      status: c.status, bookingEnabled: c.bookingEnabled, bookingResponsibility: c.bookingResponsibility,
      "verification.status": c.verification.status, "verification.evidence": c.verification.evidence, "verification.reviewer": c.verification.reviewer,
      "verification.nextReviewAt": c.verification.nextReviewAt ? new Date(c.verification.nextReviewAt) : null,
      "verification.verifiedSections": c.verification.status === "verified" ? c.verification.verifiedSections : [],
      ...(reviewed ? { "verification.reviewedAt": new Date() } : {}),
    },
  }, { returnDocument: "after" }).lean();
  if (!res) throw NOT_FOUND();
  return toAdmin(res);
}

/** Only a temple that never took a booking can be deleted; otherwise unpublish it. */
export async function deleteTemple(user: Staff, id: string) {
  const t = await loadFor(user, id, "temples:verify");
  // One transaction: a booking that reserves a slot meanwhile write-conflicts with the slot delete, so the retry sees it.
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      if (await Booking.exists({ temple: t._id }).session(session)) throw new ApiError("CONFLICT", "This temple has bookings. Unpublish it instead of deleting.");
      await TempleSlot.deleteMany({ temple: t._id }, { session });
      await TempleService.deleteMany({ temple: t._id }, { session });
      await DonationRecipient.updateMany({ temple: t._id }, { $set: { temple: null } }, { session });
      await User.updateMany({ templeIds: t._id }, { $pull: { templeIds: t._id } }, { session });
      await Temple.deleteOne({ _id: t._id }, { session });
    });
  } finally {
    await session.endSession();
  }
  return t;
}

/** Temples a staff member may choose from (booking filters, operator assignment). */
export async function templeOptions(user: ScopedUser) {
  await connectDB();
  return (await Temple.find(templeFilter(user, "_id")).select("name city").sort({ name: 1 }).limit(1000).lean()).map((t) => ({ id: String(t._id), name: `${t.name}, ${t.city}` }));
}

// ---------- public ----------
export type PublicTempleCard = { id: string; name: string; href: string; city: string; region: string; country: string; deity: string; templeType: string; shortDescription: string; image: { url: string; alt: string } | null; bookingEnabled: boolean };
const CARD = "name slug country citySlug city region deity templeType shortDescription images bookingEnabled";
const toCard = (t: Pick<TempleDoc, "_id" | "name" | "slug" | "country" | "citySlug" | "city" | "region" | "deity" | "templeType" | "shortDescription" | "images" | "bookingEnabled">): PublicTempleCard => ({
  id: String(t._id), name: t.name, href: templeHref(t), city: t.city, region: t.region, country: t.country, deity: t.deity, templeType: t.templeType,
  shortDescription: t.shortDescription, image: t.images?.[0] ?? null, bookingEnabled: t.bookingEnabled,
});

/** Directory search. Facets list only values that public temples actually have (PRD §6.1). */
export async function findPublicTemples(q: ListTemplesInput, limit = 24) {
  await connectDB();
  const filter: Record<string, unknown> = { ...PUBLIC_TEMPLE };
  if (q.country) filter.country = q.country;
  if (q.region) filter.region = q.region;
  if (q.city) filter.city = q.city;
  if (q.deity) filter.deity = q.deity;
  if (q.type) filter.templeType = q.type;
  if (q.q) {
    const rx = { $regex: escapeRegex(q.q), $options: "i" };
    filter.$or = [{ name: rx }, { deity: rx }, { city: rx }, { region: rx }];
  }
  const [rows, total, facets] = await Promise.all([
    Temple.find(filter).select(CARD).sort({ isFeatured: -1, name: 1 }).skip((q.page - 1) * limit).limit(limit).lean(),
    Temple.countDocuments(filter),
    Temple.aggregate<{ countries: string[]; regions: string[]; cities: string[]; deities: string[]; types: string[] }>([
      { $match: { ...PUBLIC_TEMPLE, ...(q.country ? { country: q.country } : {}) } },
      { $group: { _id: null, countries: { $addToSet: "$country" }, regions: { $addToSet: "$region" }, cities: { $addToSet: "$city" }, deities: { $addToSet: "$deity" }, types: { $addToSet: "$templeType" } } },
    ]),
  ]);
  const f = facets[0];
  const clean = (a?: string[]) => (a ?? []).filter(Boolean).sort();
  return {
    items: rows.map(toCard), total, page: q.page, pages: Math.max(1, Math.ceil(total / limit)),
    facets: { countries: clean(f?.countries), regions: clean(f?.regions), cities: clean(f?.cities), deities: clean(f?.deities), types: clean(f?.types) },
  };
}

export async function findFeaturedTemples(limit = 6) {
  await connectDB();
  return (await Temple.find({ ...PUBLIC_TEMPLE }).select(CARD).sort({ isFeatured: -1, createdAt: -1 }).limit(limit).lean()).map(toCard);
}

export type PublicTempleService = {
  id: string; slug: string; name: string; description: string; deity: string; image: string; durationMinutes: number; language: string; inclusions: string[];
  requiredFields: string[]; pricingModel: string; price: number; currency: string; leadTimeHours: number; cancellationPolicy: string; confirmationMode: "instant" | "approval"; onlinePayment: "none" | "optional" | "required";
};
export type PublicTemple = Omit<TempleInput, "isFeatured" | "slug"> & {
  id: string; slug: string; citySlug: string; href: string; bookingEnabled: boolean; verified: Record<TempleSection, boolean>; reviewedAt: string | null; updatedAt: string;
  services: PublicTempleService[];
};
const toPublicService = (s: TempleServiceDoc): PublicTempleService => ({
  id: String(s._id), slug: s.slug, name: s.name, description: s.description, deity: s.deity, image: s.image, durationMinutes: s.durationMinutes, language: s.language,
  inclusions: s.inclusions, requiredFields: s.requiredFields, pricingModel: s.pricingModel, price: s.price, currency: s.currency, leadTimeHours: s.leadTimeHours,
  cancellationPolicy: s.cancellationPolicy, confirmationMode: s.confirmationMode, onlinePayment: s.onlinePayment ?? "optional",
});

/** A public temple by its URL parts, with its active services when bookings are open. */
export async function findPublicTemple(country: string, citySlug: string, slug: string): Promise<PublicTemple | null> {
  await connectDB();
  const t = await Temple.findOne({ slug, country: country.toUpperCase(), citySlug, ...PUBLIC_TEMPLE }).lean();
  if (!t) return null;
  const services = t.bookingEnabled ? await TempleService.find({ temple: t._id, isActive: true }).sort({ name: 1 }).lean() : [];
  const rest: Partial<TempleInput> = inputOf(t);
  delete rest.isFeatured; // internal ranking flag, not public data
  return {
    ...(rest as Omit<TempleInput, "isFeatured">), id: String(t._id), citySlug: t.citySlug, href: templeHref(t), bookingEnabled: t.bookingEnabled,
    verified: Object.fromEntries(TEMPLE_SECTIONS.map((s) => [s, t.verification.verifiedSections.includes(s)])) as Record<TempleSection, boolean>,
    reviewedAt: iso(t.verification.reviewedAt), updatedAt: t.updatedAt.toISOString(), services: services.map(toPublicService),
  };
}

export async function templeExists(country: string, citySlug: string, slug: string, service?: string) {
  const t = await Temple.findOne({ slug, country: country.toUpperCase(), citySlug, ...PUBLIC_TEMPLE }).select("_id bookingEnabled").lean();
  if (!t) return false;
  if (!service) return true;
  return t.bookingEnabled && !!(await TempleService.exists({ temple: t._id, slug: service, isActive: true }));
}

export async function findTemplesForSitemap() {
  await connectDB();
  const temples = await Temple.find({ ...PUBLIC_TEMPLE }).select("slug country citySlug updatedAt bookingEnabled").limit(20_000).lean();
  const bookable = temples.filter((t) => t.bookingEnabled);
  const services = bookable.length ? await TempleService.find({ temple: { $in: bookable.map((t) => t._id) }, isActive: true }).select("temple slug updatedAt").lean() : [];
  const byId = new Map(temples.map((t) => [String(t._id), t]));
  return [
    ...temples.map((t) => ({ path: templeHref(t), lastModified: t.updatedAt })),
    ...services.flatMap((s) => { const t = byId.get(String(s.temple)); return t ? [{ path: templeHref(t, s.slug), lastModified: s.updatedAt }] : []; }),
  ];
}

/** Bookings still holding a place at this temple (for warnings before unpublishing / closing bookings). */
export const activeBookingCount = (templeId: string) =>
  Booking.countDocuments({ temple: new mongoose.Types.ObjectId(templeId), status: { $in: ACTIVE_BOOKING_STATUSES } });
