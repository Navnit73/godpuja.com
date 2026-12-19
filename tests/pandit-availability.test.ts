// Stage 27 (Phase 3): Pandit availability, Pandit reviews, online-session links. PRD v1.1 §10.2, §15 Provider Availability.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import mongoose from "mongoose";

import { connectDB } from "@/server/db";
import { ApiError } from "@/server/api";
import { Booking, BookingDetails } from "@/server/models/Booking";
import { Counter } from "@/server/models/Counter";
import { Notification } from "@/server/models/Notification";
import { Pandit } from "@/server/models/Pandit";
import { flushNotifications } from "@/server/services/notifications";
import { applyStaffAction, createPanditRequest, getMyBooking, panditOptions } from "@/server/services/bookings";
import { createPandit, findPublicPandits, listPendingPanditReviews, moderatePanditReview, saveBookingReview } from "@/server/services/pandits";
import { availabilityProblem, hoursSummary, type PanditAvailability } from "@/lib/pandit-availability";
import { localDay, nextDay, zonedToUtc } from "@/lib/time";
import { weekdayOf } from "@/lib/slots";
import { panditRequestSchema, staffBookingActionSchema } from "@/lib/validation/bookings";
import { panditInputSchema } from "@/lib/validation/pandits";

const IST = "Asia/Kolkata";
const fails = async (p: Promise<unknown>, code: string) => {
  const err = await p.then(() => null, (e) => e);
  expect(err).toBeInstanceOf(ApiError);
  expect((err as ApiError).code).toBe(code);
  return err as ApiError;
};

describe("availabilityProblem", () => {
  const a: PanditAvailability = { timezone: IST, weekly: [{ day: 1, start: "07:00", end: "12:00" }], away: [{ from: "2026-12-28", to: "2026-12-30", note: "Travelling" }] };
  const mon = "2026-12-21"; // a Monday
  it("free inside the weekly window, in the Pandit's own time zone", () => {
    expect(weekdayOf(mon)).toBe(1);
    expect(availabilityProblem(a, zonedToUtc(mon, "07:00", IST), 60)).toBeNull();
    expect(availabilityProblem(a, zonedToUtc(mon, "11:00", IST), 60)).toBeNull(); // ends exactly at 12:00
  });
  it("outside hours, on other weekdays, on away dates, or clashing", () => {
    expect(availabilityProblem(a, zonedToUtc(mon, "11:30", IST), 60)).toMatch(/works 07:00–12:00 on Mondays/);
    expect(availabilityProblem(a, zonedToUtc("2026-12-22", "09:00", IST), 60)).toMatch(/does not work on Tuesdays/);
    expect(availabilityProblem(a, zonedToUtc("2026-12-28", "09:00", IST), 60)).toMatch(/away 2026-12-28 to 2026-12-30 \(Travelling\)/);
    expect(availabilityProblem(a, zonedToUtc(mon, "09:00", IST), 60, true)).toBe("already booked at that time");
  });
  it("no hours set means not restricted; away dates still apply", () => {
    const open = { timezone: IST, weekly: [], away: a.away };
    expect(availabilityProblem(open, zonedToUtc("2026-12-22", "23:00", IST), 30)).toBeNull();
    expect(availabilityProblem(open, zonedToUtc("2026-12-29", "09:00", IST), 30)).toMatch(/away/);
    expect(availabilityProblem(null, new Date(), 60)).toBeNull();
  });
  it("summarises hours, grouping identical windows, Monday first", () => {
    expect(hoursSummary({ timezone: IST, weekly: [{ day: 0, start: "08:00", end: "11:00" }, { day: 2, start: "07:00", end: "19:00" }, { day: 1, start: "07:00", end: "19:00" }], away: [] }))
      .toBe("Mon, Tue 07:00–19:00 · Sun 08:00–11:00 (Asia/Kolkata)");
    expect(hoursSummary({ timezone: IST, weekly: [], away: [] })).toBe("");
  });
  it("validation rejects an end before the start and non-https session links", () => {
    expect(panditInputSchema.safeParse({ name: "Pt. X", coverage: {}, verification: {}, availability: { timezone: IST, weekly: [{ day: 1, start: "12:00", end: "07:00" }] } }).success).toBe(false);
    expect(panditInputSchema.safeParse({ name: "Pt. X", coverage: {}, verification: {}, availability: { timezone: "Mars/Base" } }).success).toBe(false);
    expect(staffBookingActionSchema.safeParse({ action: "online_session", joinUrl: "http://meet.example.com/x", baseUpdatedAt: new Date().toISOString() }).success).toBe(false);
  });
});

const MODELS = [Booking, BookingDetails, Pandit, Notification, Counter] as const;
const wipe = () => Promise.all(MODELS.map((m) => (m as unknown as typeof Booking).deleteMany({})));
const oid = () => new mongoose.Types.ObjectId();
const admin = { _id: oid(), name: "Admin", role: "admin" as const, templeIds: [] as string[] };
const customer = { _id: oid(), name: "Asha Verma", email: "asha@example.com" };
let keyN = 0;
const key = () => `s27-${Date.now()}-${++keyN}`;
/** A future date (IST) that falls on `weekday`, at least 3 days out. */
function nextWeekday(weekday: number) {
  let d = nextDay(nextDay(nextDay(localDay(new Date(), IST))));
  while (weekdayOf(d) !== weekday) d = nextDay(d);
  return d;
}
const request = (day: string, time: string, over: Record<string, unknown> = {}) => panditRequestSchema.parse({
  type: "online", category: "havan", day, time, timezone: IST, contact: { name: "Asha Verma", phone: "9876543210" }, devotees: [{ name: "Asha" }], acceptTerms: true, ...over,
});
const verified = (name: string, availability: unknown = undefined) => createPandit(panditInputSchema.parse({
  name, services: ["havan"], coverage: { online: true }, verification: { status: "verified", reviewer: "Ops", evidence: "ID" }, ...(availability ? { availability } : {}),
}));
const fresh = async (id: string) => (await Booking.findById(id).lean())!.updatedAt.toISOString();

describe("Stage 27 services", () => {
  beforeAll(async () => {
    await connectDB();
    if (mongoose.connection.name !== "godpuja_test") throw new Error(`Refusing to run on ${mongoose.connection.name}`);
    await Promise.all(MODELS.map((m) => (m as unknown as typeof Booking).syncIndexes()));
  });
  beforeEach(async () => { await flushNotifications(); await wipe(); });
  afterAll(async () => { await flushNotifications(); await wipe(); await mongoose.disconnect(); });

  it("a preferred Pandit who is not working then is refused at request time", async () => {
    const p = await verified("Pt. Mon", { timezone: IST, weekly: [{ day: 1, start: "07:00", end: "12:00" }] });
    const mon = nextWeekday(1);
    const err = await fails(createPanditRequest(customer, request(mon, "15:00", { panditId: p.id }), key()), "VALIDATION_ERROR");
    expect(err.message).toMatch(/Pt\. Mon is not available then/);
    expect((await createPanditRequest(customer, request(mon, "09:00", { panditId: p.id }), key())).status).toBe("pending_confirmation");
  });

  it("a Pandit cannot be assigned over another booking; the assign list says why", async () => {
    const p = await verified("Pt. Busy");
    const day = nextWeekday(3);
    const first = await createPanditRequest(customer, request(day, "10:00"), key());
    await applyStaffAction(admin, first.id, { action: "assign", providerId: p.id, note: "", baseUpdatedAt: await fresh(first.id) });
    const second = await createPanditRequest(customer, request(day, "10:30"), key());
    await fails(applyStaffAction(admin, second.id, { action: "assign", providerId: p.id, note: "", baseUpdatedAt: await fresh(second.id) }), "CONFLICT");
    const b = (await Booking.findById(second.id).lean())!;
    const opts = await panditOptions({ id: second.id, category: "havan", startsAt: b.startsAt.toISOString(), durationMinutes: b.durationMinutes });
    expect(opts.find((o) => o.id === p.id)?.problem).toBe("already booked at that time");
    // An hour later is free again (60-minute sessions).
    const third = await createPanditRequest(customer, request(day, "11:00"), key());
    expect((await applyStaffAction(admin, third.id, { action: "assign", providerId: p.id, note: "", baseUpdatedAt: await fresh(third.id) })).providerName).toBe("Pt. Busy");
    // Rescheduling the third onto the first's time is refused too.
    await fails(applyStaffAction(admin, third.id, { action: "reschedule", day, time: "10:15", note: "", baseUpdatedAt: await fresh(third.id) }), "CONFLICT");
  });

  it("online session links reach the customer's booking and are emailed; https only, online bookings only", async () => {
    const r = await createPanditRequest(customer, request(nextWeekday(4), "10:00"), key());
    const before = await Notification.countDocuments();
    await fails(applyStaffAction(admin, r.id, { action: "online_session", note: "", baseUpdatedAt: await fresh(r.id) }), "VALIDATION_ERROR");
    await applyStaffAction(admin, r.id, { action: "online_session", joinUrl: "https://meet.example.com/abc", note: "Keep a diya ready", baseUpdatedAt: await fresh(r.id) });
    const mine = await getMyBooking(String(customer._id), r.id);
    expect(mine.details).toMatchObject({ joinUrl: "https://meet.example.com/abc", sessionNote: "Keep a diya ready", recordingUrl: "" });
    await flushNotifications();
    expect(await Notification.countDocuments()).toBeGreaterThan(before);
    const home = await createPanditRequest(customer, request(nextWeekday(4), "16:00", { type: "home", venue: { name: "Asha", line1: "1 MG Road", city: "Delhi", state: "DL", postalCode: "110001", country: "IN" } }), key());
    await fails(applyStaffAction(admin, home.id, { action: "online_session", joinUrl: "https://meet.example.com/x", note: "", baseUpdatedAt: await fresh(home.id) }), "VALIDATION_ERROR");
  });

  it("reviews: only after completion, count only once published, and editing un-publishes", async () => {
    const p = await verified("Pt. Rated");
    const r = await createPanditRequest(customer, request(nextWeekday(5), "10:00"), key());
    await applyStaffAction(admin, r.id, { action: "assign", providerId: p.id, note: "", baseUpdatedAt: await fresh(r.id) });
    await fails(saveBookingReview(String(customer._id), r.id, { rating: 5, comment: "Wonderful" }), "CONFLICT"); // not completed
    await fails(saveBookingReview(String(oid()), r.id, { rating: 5, comment: "Wonderful" }), "NOT_FOUND"); // not theirs
    await Booking.updateOne({ _id: r.id }, { $set: { status: "completed" } });
    await saveBookingReview(String(customer._id), r.id, { rating: 4, comment: "Clear and patient" });
    expect((await findPublicPandits())[0].rating).toEqual({ avg: 0, count: 0 }); // pending: not counted
    const [seen] = await listPendingPanditReviews();
    expect(seen.displayName).toBe("Asha V.");
    await new Promise((res) => setTimeout(res, 5));
    await saveBookingReview(String(customer._id), r.id, { rating: 4, comment: "Clear and patient" }); // edited after the moderator read it
    await fails(moderatePanditReview(r.id, "published", seen.at, "Ops"), "CONFLICT"); // never publish text nobody read
    await moderatePanditReview(r.id, "published", (await listPendingPanditReviews())[0].at, "Ops");
    const pub = (await findPublicPandits())[0];
    expect(pub.rating).toEqual({ avg: 4, count: 1 });
    expect(pub.reviews[0]).toMatchObject({ rating: 4, comment: "Clear and patient", displayName: "Asha V." });
    await saveBookingReview(String(customer._id), r.id, { rating: 1, comment: "Changed my mind" });
    expect((await findPublicPandits())[0].rating).toEqual({ avg: 0, count: 0 });
  });
});
