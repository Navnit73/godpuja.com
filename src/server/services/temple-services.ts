import mongoose from "mongoose";
import { ApiError } from "../api";
import { assertTempleAccess, type ScopedUser } from "../auth/scope";
import { connectDB } from "../db";
import { Booking } from "../models/Booking";
import { PUBLIC_TEMPLE, Temple } from "../models/Temple";
import { TempleService, TempleSlot, type TempleServiceDoc, type TempleSlotDoc } from "../models/TempleService";
import { dupKey, isId } from "../utils";
import { MAX_ADVANCE_DAYS, slotsForDay } from "@/lib/slots";
import { localDay, nextDay, zonedToUtc, zoneLabel } from "@/lib/time";
import type { TempleServiceInput } from "@/lib/validation/temples";

const NOT_FOUND = () => new ApiError("NOT_FOUND", "Service not found");
const oid = (id: string) => new mongoose.Types.ObjectId(id);

export type AdminTempleService = TempleServiceInput & { id: string; templeId: string; updatedAt: string };
const toAdmin = (s: TempleServiceDoc): AdminTempleService => ({
  id: String(s._id), templeId: String(s.temple), name: s.name, slug: s.slug, description: s.description, deity: s.deity, image: s.image,
  durationMinutes: s.durationMinutes, language: s.language, inclusions: s.inclusions, requiredFields: s.requiredFields, pricingModel: s.pricingModel,
  price: s.price, currency: s.currency, leadTimeHours: s.leadTimeHours, cancellationPolicy: s.cancellationPolicy, confirmationMode: s.confirmationMode, onlinePayment: s.onlinePayment ?? "optional",
  schedule: { weekly: s.schedule?.weekly ?? [], capacity: s.schedule?.capacity ?? 1, exceptions: (s.schedule?.exceptions ?? []).map((e) => ({ ...e, capacity: e.capacity ?? null, note: e.note ?? "" })) },
  isActive: s.isActive, updatedAt: s.updatedAt.toISOString(),
});

async function serviceFor(user: ScopedUser, id: string, permission: "temples:read" | "temples:write") {
  if (!isId(id)) throw NOT_FOUND();
  await connectDB();
  const s = await TempleService.findById(id).lean();
  if (!s) throw NOT_FOUND();
  assertTempleAccess(user, String(s.temple), permission);
  return s;
}

export async function listTempleServices(user: ScopedUser, templeId: string) {
  if (!isId(templeId)) throw new ApiError("NOT_FOUND", "Temple not found");
  assertTempleAccess(user, templeId, "temples:read");
  await connectDB();
  return (await TempleService.find({ temple: oid(templeId) }).sort({ name: 1 }).lean()).map(toAdmin);
}

const slugTaken = () => new ApiError("CONFLICT", "This temple already has a service with this URL", { slug: "Already in use" });

export async function createTempleService(user: ScopedUser, templeId: string, input: TempleServiceInput): Promise<AdminTempleService> {
  if (!isId(templeId)) throw new ApiError("NOT_FOUND", "Temple not found");
  assertTempleAccess(user, templeId, "temples:write");
  await connectDB();
  if (!(await Temple.exists({ _id: templeId }))) throw new ApiError("NOT_FOUND", "Temple not found");
  try {
    return toAdmin((await TempleService.create({ ...input, temple: oid(templeId) })).toObject() as TempleServiceDoc);
  } catch (e) {
    if (dupKey(e)) throw slugTaken();
    throw e;
  }
}

/**
 * Save a service, then bring its future slots in line with the new schedule (PRD §21.1 #8). Existing bookings are
 * never moved or dropped: a slot that still has bookings keeps at least that capacity, and a slot that is no longer
 * scheduled is closed to new bookings but kept. `conflicts` counts such slots so the editor can warn.
 */
export async function updateTempleService(user: ScopedUser, id: string, input: TempleServiceInput, baseUpdatedAt: string) {
  const cur = await serviceFor(user, id, "temples:write");
  // Same rule as temples: the public URL is fixed while the temple is published (old links and search results would break).
  if (input.slug !== cur.slug && await Temple.exists({ _id: cur.temple, status: "published" })) {
    throw new ApiError("VALIDATION_ERROR", "Unpublish the temple before changing this pooja's web address.", { slug: "Fixed while the temple is published" });
  }
  let res: TempleServiceDoc | null;
  try {
    res = await TempleService.findOneAndUpdate({ _id: id, updatedAt: new Date(baseUpdatedAt) }, { $set: input }, { returnDocument: "after" }).lean();
  } catch (e) {
    if (dupKey(e)) throw slugTaken();
    throw e;
  }
  if (!res) throw new ApiError("CONFLICT", "This service was changed by someone else. Reload and try again.");
  const conflicts = await resyncSlots(res);
  return { service: toAdmin(res), conflicts };
}

export async function resyncSlots(s: TempleServiceDoc, now = new Date()): Promise<number> {
  const slots = await TempleSlot.find({ service: s._id, startsAt: { $gt: now }, manual: false }).lean();
  let conflicts = 0;
  const ops = slots.map((slot) => {
    const want = slotsForDay(s.schedule, slot.localDay).find((x) => x.time === slot.localTime);
    if (!want) {
      if (slot.reserved > 0) conflicts++;
      return { updateOne: { filter: { _id: slot._id }, update: { $set: { blocked: true } } } };
    }
    if (want.capacity < slot.reserved) conflicts++;
    // Guarded: if a booking lands between the read and this write, `reserved` changed and the update is skipped (the
    // next resync or the slot screen fixes it) rather than writing a capacity below the new reservation count.
    return { updateOne: { filter: { _id: slot._id, reserved: slot.reserved }, update: { $set: { blocked: false, capacity: Math.max(want.capacity, slot.reserved) } } } };
  });
  if (ops.length) await TempleSlot.bulkWrite(ops);
  return conflicts;
}

/** A service that has bookings is switched off instead of deleted (bookings keep pointing at it). */
export async function deleteTempleService(user: ScopedUser, id: string) {
  const s = await serviceFor(user, id, "temples:write");
  // One transaction: a booking that reserves a slot meanwhile write-conflicts with the slot delete, so the retry sees it.
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      if (await Booking.exists({ service: s._id }).session(session)) throw new ApiError("CONFLICT", "This service has bookings. Switch it off instead of deleting.");
      await TempleSlot.deleteMany({ service: s._id }, { session });
      await TempleService.deleteOne({ _id: s._id }, { session });
    });
  } finally {
    await session.endSession();
  }
  return s;
}

// ---------- slots ----------
/** Make sure the slot documents for a local day exist (idempotent upserts; never touches existing slots). */
export async function ensureSlots(s: Pick<TempleServiceDoc, "_id" | "temple" | "schedule">, timezone: string, day: string) {
  const want = slotsForDay(s.schedule, day);
  if (!want.length) return;
  await TempleSlot.bulkWrite(want.map((w) => ({
    updateOne: {
      filter: { service: s._id, startsAt: zonedToUtc(day, w.time, timezone) },
      update: { $setOnInsert: { temple: s.temple, localDay: day, localTime: w.time, capacity: w.capacity, reserved: 0, blocked: false, manual: false } },
      upsert: true,
    },
  })), { ordered: false }).catch((e) => { if (!dupKey(e)) throw e; }); // two first looks at the same day raced
}

export type PublicSlot = { id: string; time: string; startsAt: string; remaining: number };
export type Availability = { day: string; timezone: string; zone: string; slots: PublicSlot[]; reason: string | null };

/** The bookable days for a service: from today (temple time) for MAX_ADVANCE_DAYS. */
export function bookableRange(timezone: string, now = new Date()) {
  const first = localDay(now, timezone);
  let last = first;
  for (let i = 0; i < MAX_ADVANCE_DAYS; i++) last = nextDay(last);
  return { first, last };
}

/**
 * Open slots of a public, bookable service on a local day in the temple's time zone (PRD §6.4 step 5). Slots inside the
 * lead time, full, or closed are left out.
 */
export async function findAvailability(serviceId: string, day: string, now = new Date()): Promise<Availability> {
  if (!isId(serviceId)) throw NOT_FOUND();
  await connectDB();
  const s = await TempleService.findOne({ _id: serviceId, isActive: true }).lean();
  const t = s ? await Temple.findOne({ _id: s.temple, ...PUBLIC_TEMPLE, bookingEnabled: true }).select("timezone").lean() : null;
  if (!s || !t) throw NOT_FOUND();
  const { first, last } = bookableRange(t.timezone, now);
  const base = { day, timezone: t.timezone, zone: zoneLabel(t.timezone, now) };
  if (day < first || day > last) return { ...base, slots: [], reason: `Choose a date between ${first} and ${last}.` };
  await ensureSlots(s, t.timezone, day);
  const earliest = new Date(now.getTime() + s.leadTimeHours * 3600_000);
  const rows = await TempleSlot.find({ service: s._id, localDay: day, blocked: false, startsAt: { $gte: earliest } }).sort({ startsAt: 1 }).lean();
  const slots = rows.filter((r) => r.reserved < r.capacity).map((r) => ({ id: String(r._id), time: r.localTime, startsAt: r.startsAt.toISOString(), remaining: r.capacity - r.reserved }));
  return { ...base, slots, reason: slots.length ? null : "No times are available on this date." };
}

export type AdminSlot = { id: string; day: string; time: string; startsAt: string; capacity: number; reserved: number; blocked: boolean; manual: boolean };
const toAdminSlot = (r: TempleSlotDoc): AdminSlot => ({ id: String(r._id), day: r.localDay, time: r.localTime, startsAt: r.startsAt.toISOString(), capacity: r.capacity, reserved: r.reserved, blocked: r.blocked, manual: r.manual });

/** Slot calendar for staff: `days` local days from `from` (default: today, temple time), including closed slots that still hold bookings. */
export async function listSlotsAdmin(user: ScopedUser, serviceId: string, from: string | null, days = 14) {
  const s = await serviceFor(user, serviceId, "temples:read");
  const t = await Temple.findById(s.temple).select("name timezone").lean();
  if (!t) throw new ApiError("NOT_FOUND", "Temple not found");
  const dayList: string[] = [from ?? localDay(new Date(), t.timezone)];
  while (dayList.length < days) dayList.push(nextDay(dayList[dayList.length - 1]));
  await Promise.all(dayList.map((d) => ensureSlots(s, t.timezone, d)));
  const rows = await TempleSlot.find({ service: s._id, localDay: { $in: dayList } }).sort({ startsAt: 1 }).lean();
  return { service: toAdmin(s), temple: { id: String(s.temple), name: t.name, timezone: t.timezone }, days: dayList, slots: rows.map(toAdminSlot) };
}

/** Change one slot by hand. Capacity can never go below the places already reserved (PRD §21.1 #8). */
export async function editSlot(user: ScopedUser, slotId: string, edit: { capacity: number; blocked: boolean }) {
  if (!isId(slotId)) throw new ApiError("NOT_FOUND", "Slot not found");
  await connectDB();
  const slot = await TempleSlot.findById(slotId).lean();
  if (!slot) throw new ApiError("NOT_FOUND", "Slot not found");
  assertTempleAccess(user, String(slot.temple), "temples:write");
  const res = await TempleSlot.findOneAndUpdate({ _id: slotId, reserved: { $lte: edit.capacity } }, { $set: { ...edit, manual: true } }, { returnDocument: "after" }).lean();
  if (!res) {
    const cur = await TempleSlot.findById(slotId).select("reserved").lean();
    throw new ApiError("CONFLICT", `${cur?.reserved ?? slot.reserved} place(s) are already booked at this time. Capacity cannot be lower than that.`, { capacity: "Below booked places" });
  }
  return toAdminSlot(res);
}
