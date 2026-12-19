// Phase 2 (Stages 18–22): temples, services & slots, bookings, donations, Pandits. PRD v1.1 §6, §7, §10, §21.1 #5–13.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import mongoose from "mongoose";

import { connectDB } from "@/server/db";
import { ApiError } from "@/server/api";
import { Booking, BookingDetails } from "@/server/models/Booking";
import { Counter } from "@/server/models/Counter";
import { Campaign, Donation, DonationRecipient } from "@/server/models/Donation";
import { Notification } from "@/server/models/Notification";
import { Pandit } from "@/server/models/Pandit";
import { Temple } from "@/server/models/Temple";
import { TempleService, TempleSlot } from "@/server/models/TempleService";
import { flushNotifications } from "@/server/services/notifications";
import {
  changedSections, createTemple, findPublicTemple, findPublicTemples, getTempleAdmin, listTemplesAdmin, setTempleControls, templeExists, updateTemple,
} from "@/server/services/temples";
import { createTempleService, editSlot, findAvailability, updateTempleService } from "@/server/services/temple-services";
import {
  applyCustomerAction, applyStaffAction, bookingAmount, createPanditRequest, createTempleBooking, devoteeDetails, getBookingAdmin, listBookingsAdmin,
} from "@/server/services/bookings";
import { createPandit, findPublicPandits } from "@/server/services/pandits";
import {
  canMoveDonation, createDonation, donationSplit, donationTotals, donationsCsv, findPublicCampaign, getMyDonation, saveCampaign, saveRecipient, taxNotice, updateDonationStatus,
} from "@/server/services/donations";
import { nextStatus, staffActionsFor } from "@/lib/booking-status";
import { slotsForDay, weekdayOf } from "@/lib/slots";
import { localDay, nextDay } from "@/lib/time";
import { templeControlSchema, templeInputSchema, templeServiceInputSchema } from "@/lib/validation/temples";
import { panditRequestSchema, templeBookingSchema } from "@/lib/validation/bookings";
import { campaignInputSchema, recipientInputSchema } from "@/lib/validation/donations";
import { panditInputSchema } from "@/lib/validation/pandits";

const fails = async (p: Promise<unknown>, code: string) => {
  const err = await p.then(() => null, (e) => e);
  expect(err).toBeInstanceOf(ApiError);
  expect((err as ApiError).code).toBe(code);
  return err as ApiError;
};

// ---------------------------------------------------------------- pure rules
describe("booking status machine (PRD §6.6)", () => {
  it("allows only listed moves", () => {
    expect(nextStatus("confirm", "pending_confirmation", false, "staff")).toBe("confirmed");
    expect(nextStatus("confirm", "completed", false, "staff")).toBeNull();
    expect(nextStatus("complete", "pending_confirmation", false, "staff")).toBeNull();
    expect(nextStatus("accept_reschedule", "reschedule_requested", false, "customer")).toBe("confirmed");
    expect(nextStatus("accept_reschedule", "confirmed", false, "customer")).toBeNull();
    expect(nextStatus("complete", "confirmed", false, "customer")).toBeNull(); // customers cannot use staff actions
  });
  it("a paid booking that is rejected or cancelled goes to refund pending, and only a paid one can be refunded", () => {
    expect(nextStatus("reject", "pending_confirmation", true, "staff")).toBe("refund_pending");
    expect(nextStatus("reject", "pending_confirmation", false, "staff")).toBe("rejected");
    expect(nextStatus("cancel", "confirmed", true, "customer")).toBe("refund_pending");
    expect(nextStatus("refund", "refund_pending", true, "staff")).toBe("refunded");
    expect(nextStatus("refund", "disputed", false, "staff")).toBeNull();
    expect(staffActionsFor("confirmed", false)).toEqual(expect.arrayContaining(["reschedule", "cancel", "complete", "no_show"]));
  });
});

describe("schedules → slots (PRD §6.3)", () => {
  const s = { weekly: [{ day: 1, times: ["18:00", "06:30", "06:30"] }], capacity: 5, exceptions: [{ date: "2026-12-28", closed: true, times: [], capacity: null, note: "Blackout" }, { date: "2026-12-29", closed: false, times: ["05:00"], capacity: 50, note: "Festival" }] };
  it("weekly times on the right weekday, sorted and de-duplicated", () => {
    expect(weekdayOf("2026-12-21")).toBe(1); // a Monday
    expect(slotsForDay(s, "2026-12-21")).toEqual([{ time: "06:30", capacity: 5 }, { time: "18:00", capacity: 5 }]);
    expect(slotsForDay(s, "2026-12-22")).toEqual([]);
  });
  it("blackout dates close the day; festival exceptions replace times and capacity", () => {
    expect(slotsForDay(s, "2026-12-28")).toEqual([]);
    expect(slotsForDay(s, "2026-12-29")).toEqual([{ time: "05:00", capacity: 50 }]);
  });
});

describe("booking inputs", () => {
  const d = { devotees: [{ name: "Asha", gotra: "Kashyap", nakshatra: "Rohini", rashi: "", dateOfBirth: "1990-01-01" }], sankalpa: "Health", attendees: 3 };
  it("collects only the details the service asks for", () => {
    const out = devoteeDetails(d, ["gotra"]);
    expect(out.devotees[0]).toEqual({ name: "Asha", gotra: "Kashyap", nakshatra: "", rashi: "", dateOfBirth: "" });
    expect(out.sankalpa).toBe("");
    expect(out.attendees).toBeNull();
  });
  it("refuses when a required detail is missing", () => {
    expect(() => devoteeDetails(d, ["rashi"])).toThrow(ApiError);
  });
  it("prices by model", () => {
    expect(bookingAmount({ pricingModel: "fixed", price: 50100 }, null)).toBe(50100);
    expect(bookingAmount({ pricingModel: "quote", price: 0 }, 999)).toBeNull();
    expect(bookingAmount({ pricingModel: "donation", price: 10000 }, 25000)).toBe(25000);
    expect(() => bookingAmount({ pricingModel: "donation", price: 10000 }, 5000)).toThrow(ApiError);
  });
  it("home requests need a venue address", () => {
    const base = { type: "home", category: "havan", day: "2027-01-10", time: "10:00", timezone: "Asia/Kolkata", contact: { name: "Ravi", phone: "9876543210" }, devotees: [{ name: "Ravi" }], acceptTerms: true };
    expect(panditRequestSchema.safeParse(base).success).toBe(false);
    expect(panditRequestSchema.safeParse({ ...base, type: "online", meeting: "Zoom" }).success).toBe(true);
  });
});

describe("temple controls", () => {
  it("cannot publish or open bookings before verification, and verification needs reviewer + evidence", () => {
    const base = { status: "draft", verification: { status: "unverified", evidence: "", reviewer: "", verifiedSections: [] }, bookingEnabled: false, bookingResponsibility: "" };
    expect(templeControlSchema.safeParse({ ...base, status: "published" }).success).toBe(false);
    expect(templeControlSchema.safeParse({ ...base, bookingEnabled: true }).success).toBe(false);
    expect(templeControlSchema.safeParse({ ...base, verification: { ...base.verification, status: "verified" } }).success).toBe(false);
  });
  it("detects which sections an edit touched", () => {
    const t = templeInputSchema.parse({ name: "Shri Ram Mandir", country: "IN", city: "Ayodhya" });
    expect(changedSections(t, { ...t, phone: "123" })).toEqual(["contact"]);
    expect(changedSections(t, { ...t, deity: "Ram", city: "Faizabad" })).toEqual(["location", "religious"]);
  });
});

describe("donation rules (PRD §7)", () => {
  it("splits gross into fee and net", () => {
    expect(donationSplit(100_000, 250)).toEqual({ fee: 2500, net: 97_500 });
    expect(donationSplit(101, 0)).toEqual({ fee: 0, net: 101 });
  });
  it("never mentions tax unless confirmed", () => {
    expect(taxNotice({ taxDeductible: { confirmed: false, note: "80G" } })).toBeNull();
    expect(taxNotice({ taxDeductible: { confirmed: true, note: "Eligible under section 80G (India)" } })).toBe("Eligible under section 80G (India)");
  });
  it("only moves forward through reconciliation", () => {
    expect(canMoveDonation("pledged", "received")).toBe(true);
    expect(canMoveDonation("received", "pledged")).toBe(false);
    expect(canMoveDonation("pledged", "refunded")).toBe(false);
  });
  it("a recipient needs a usable payment arrangement", () => {
    const r = { legalName: "Shri Trust", verification: {}, payment: { method: "upi", upiId: "nope" }, receiptIssuer: "Shri Trust", taxDeductible: {} };
    expect(recipientInputSchema.safeParse(r).success).toBe(false);
    expect(recipientInputSchema.safeParse({ ...r, payment: { method: "upi", upiId: "shritrust@sbi" } }).success).toBe(true);
  });
});

// ---------------------------------------------------------------- database
const MODELS = [Temple, TempleService, TempleSlot, Booking, BookingDetails, Pandit, DonationRecipient, Campaign, Donation, Notification, Counter] as const;
const wipe = () => Promise.all(MODELS.map((m) => (m as unknown as typeof Temple).deleteMany({})));
const oid = () => new mongoose.Types.ObjectId();
const admin = { _id: oid(), name: "Admin", role: "admin" as const, templeIds: [] as string[] };
const customer = { _id: oid(), name: "Asha", email: "asha@example.com" };
const customer2 = { _id: oid(), name: "Ravi", email: "ravi@example.com" };
let keyN = 0;
const key = () => `test-key-${Date.now()}-${++keyN}`;

async function seedTemple(over: Record<string, unknown> = {}, publish = true) {
  const t = await createTemple(admin, templeInputSchema.parse({ name: "Shri Kashi Vishwanath", country: "IN", city: "Varanasi", region: "Uttar Pradesh", deity: "Shiva", timezone: "Asia/Kolkata", phone: "0542-000", ...over }));
  if (!publish) return t;
  return setTempleControls(admin, t.id, templeControlSchema.parse({
    status: "published", verification: { status: "verified", evidence: "Trust deed + site visit", reviewer: "Ops", verifiedSections: ["identity", "location", "contact"] },
    bookingEnabled: true, bookingResponsibility: "Temple office handles delivery; GodPuja support handles disputes.",
  }));
}
/** A service with one slot a day at 10:00, every day, starting tomorrow (temple time). */
async function seedService(templeId: string, over: Record<string, unknown> = {}) {
  return createTempleService(admin, templeId, templeServiceInputSchema.parse({
    name: "Rudrabhishek", price: 110_000, cancellationPolicy: "Free cancellation up to 24 hours before.", leadTimeHours: 0, confirmationMode: "approval",
    schedule: { weekly: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, times: ["10:00"] })), capacity: 1, exceptions: [] }, ...over,
  }));
}
const tomorrow = () => nextDay(localDay(new Date(), "Asia/Kolkata"));
const bookingInput = (serviceId: string, slotId: string, over: Record<string, unknown> = {}) => templeBookingSchema.parse({
  type: "temple", serviceId, slotId, contact: { name: "Asha", phone: "9876543210" }, devotees: [{ name: "Asha" }], acceptTerms: true, ...over,
});

describe("Phase 2 services", () => {
  beforeAll(async () => {
    await connectDB();
    if (mongoose.connection.name !== "godpuja_test") throw new Error(`Refusing to run on ${mongoose.connection.name}`);
    await Promise.all(MODELS.map((m) => (m as unknown as typeof Temple).syncIndexes()));
  });
  beforeEach(async () => { await flushNotifications(); await wipe(); });
  afterAll(async () => { await flushNotifications(); await wipe(); await mongoose.disconnect(); });

  it("#5 a temple is public only once published and verified, with its timezone and offerings", async () => {
    const draft = await seedTemple({}, false);
    expect(await findPublicTemple("in", "varanasi", draft.slug)).toBeNull();
    expect(await templeExists("IN", "varanasi", draft.slug)).toBe(false);
    const t = await seedTemple({ name: "Sankat Mochan", slug: "sankat-mochan" });
    await seedService(t.id);
    const pub = await findPublicTemple("in", "varanasi", "sankat-mochan");
    expect(pub?.timezone).toBe("Asia/Kolkata");
    expect(pub?.services.map((s) => s.name)).toEqual(["Rudrabhishek"]);
    expect(pub?.verified.contact).toBe(true);
    expect(pub?.verified.religious).toBe(false);
    const dir = await findPublicTemples({ page: 1 });
    expect(dir.items.map((i) => i.name)).toEqual(["Sankat Mochan"]);
    expect(dir.facets.deities).toEqual(["Shiva"]);
  });

  it("editing a verified section removes its verified mark (supplied ≠ verified)", async () => {
    const t = await seedTemple();
    const r = await updateTemple(admin, t.id, { ...templeInputSchema.parse({ ...t, phone: "0542-999" }), slug: t.slug }, t.updatedAt);
    expect(r.unverified).toEqual(["contact"]);
    expect(r.temple.verification.verifiedSections).not.toContain("contact");
  });

  it("#7 two customers racing for the last place: exactly one gets it", async () => {
    const t = await seedTemple();
    const s = await seedService(t.id);
    const a = await findAvailability(s.id, tomorrow());
    expect(a.slots).toHaveLength(1);
    const slotId = a.slots[0].id;
    const results = await Promise.allSettled([
      createTempleBooking(customer, bookingInput(s.id, slotId), key()),
      createTempleBooking(customer2, bookingInput(s.id, slotId, { contact: { name: "Ravi", phone: "9876500000" } }), key()),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect((lost.reason as ApiError).code).toBe("CONFLICT");
    expect((await TempleSlot.findById(slotId).lean())?.reserved).toBe(1);
    expect((await findAvailability(s.id, tomorrow())).slots).toHaveLength(0);
  });

  it("#6 approval services start pending, instant ones confirmed; retries with the same key do not book twice", async () => {
    const t = await seedTemple();
    const approval = await seedService(t.id, { schedule: { weekly: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, times: ["10:00"] })), capacity: 3, exceptions: [] } });
    const slot = (await findAvailability(approval.id, tomorrow())).slots[0].id;
    const k = key();
    const first = await createTempleBooking(customer, bookingInput(approval.id, slot), k);
    expect(first.status).toBe("pending_confirmation");
    const again = await createTempleBooking(customer, bookingInput(approval.id, slot), k);
    expect(again).toMatchObject({ id: first.id, created: false });
    await fails(createTempleBooking(customer, bookingInput(approval.id, slot, { sankalpa: "different" }), k), "CONFLICT");
    expect((await TempleSlot.findById(slot).lean())?.reserved).toBe(1);

    const instant = await seedService(t.id, { name: "Ganga Aarti Seva", confirmationMode: "instant" });
    const slot2 = (await findAvailability(instant.id, tomorrow())).slots[0].id;
    expect((await createTempleBooking(customer, bookingInput(instant.id, slot2), key())).status).toBe("confirmed");
  });

  it("#8 availability changes never drop below booked places or silently remove bookings", async () => {
    const t = await seedTemple();
    const s = await seedService(t.id, { schedule: { weekly: [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, times: ["10:00"] })), capacity: 3, exceptions: [] } });
    const slot = (await findAvailability(s.id, tomorrow())).slots[0].id;
    const b1 = await createTempleBooking(customer, bookingInput(s.id, slot), key());
    await createTempleBooking(customer2, bookingInput(s.id, slot), key());

    await fails(editSlot(admin, slot, { capacity: 1, blocked: false }), "CONFLICT");
    const cur = (await TempleService.findById(s.id).lean())!;
    const r1 = await updateTempleService(admin, s.id, templeServiceInputSchema.parse({ ...s, schedule: { ...s.schedule, capacity: 1 } }), cur.updatedAt.toISOString());
    expect(r1.conflicts).toBe(1);
    expect((await TempleSlot.findById(slot).lean())?.capacity).toBe(2); // kept at the booked count

    const r2 = await updateTempleService(admin, s.id, templeServiceInputSchema.parse({ ...s, schedule: { weekly: [], capacity: 1, exceptions: [] } }), r1.service.updatedAt);
    expect(r2.conflicts).toBe(1);
    const closed = (await TempleSlot.findById(slot).lean())!;
    expect(closed.blocked).toBe(true);
    expect(closed.reserved).toBe(2);
    expect((await Booking.findById(b1.id).lean())?.status).toBe("pending_confirmation");
  });

  it("#9 rejecting frees the place, notifies the customer, and a paid booking goes to refund", async () => {
    const t = await seedTemple();
    const s = await seedService(t.id);
    const slot = (await findAvailability(s.id, tomorrow())).slots[0].id;
    const b = await createTempleBooking(customer, bookingInput(s.id, slot), key());
    const cur = (await Booking.findById(b.id).lean())!;
    const paid = await applyStaffAction(admin, b.id, { action: "mark_paid", note: "", baseUpdatedAt: cur.updatedAt.toISOString() });
    const rej = await applyStaffAction(admin, b.id, { action: "reject", note: "Priest unavailable that day", baseUpdatedAt: paid.updatedAt });
    expect(rej.status).toBe("refund_pending");
    expect((await TempleSlot.findById(slot).lean())?.reserved).toBe(0);
    await flushNotifications();
    expect(await Notification.exists({ "ref.id": b.id, template: "booking.refund_pending" })).toBeTruthy();
    const refunded = await applyStaffAction(admin, b.id, { action: "refund", note: "", baseUpdatedAt: rej.updatedAt });
    expect(refunded).toMatchObject({ status: "refunded", payment: { status: "refunded" } });
  });

  it("reschedule moves the reservation; the customer accepts or cancels", async () => {
    const t = await seedTemple();
    const s = await seedService(t.id);
    const day1 = tomorrow(), day2 = nextDay(day1);
    const slot1 = (await findAvailability(s.id, day1)).slots[0].id;
    const slot2 = (await findAvailability(s.id, day2)).slots[0].id;
    const b = await createTempleBooking(customer, bookingInput(s.id, slot1), key());
    const cur = (await Booking.findById(b.id).lean())!;
    const moved = await applyStaffAction(admin, b.id, { action: "reschedule", slotId: slot2, note: "Festival crowd on day one", baseUpdatedAt: cur.updatedAt.toISOString() });
    expect(moved.status).toBe("reschedule_requested");
    expect((await TempleSlot.findById(slot1).lean())?.reserved).toBe(0);
    expect((await TempleSlot.findById(slot2).lean())?.reserved).toBe(1);
    expect((await applyCustomerAction(String(customer._id), b.id, "accept_reschedule", "")).status).toBe("confirmed");
    await fails(applyCustomerAction(String(customer2._id), b.id, "cancel", ""), "NOT_FOUND"); // not their booking
    expect((await applyCustomerAction(String(customer._id), b.id, "cancel", "")).status).toBe("cancelled");
    expect((await TempleSlot.findById(slot2).lean())?.reserved).toBe(0);
  });

  it("#13 a temple operator sees only their own temple's records", async () => {
    const mine = await seedTemple({ name: "Temple A", slug: "temple-a" });
    const other = await seedTemple({ name: "Temple B", slug: "temple-b" });
    const sOther = await seedService(other.id);
    const slot = (await findAvailability(sOther.id, tomorrow())).slots[0].id;
    const b = await createTempleBooking(customer, bookingInput(sOther.id, slot), key());
    const operator = { _id: oid(), name: "Op", role: "temple_operator" as const, templeIds: [mine.id] };

    await fails(getTempleAdmin(operator, other.id), "NOT_FOUND");
    expect((await getTempleAdmin(operator, mine.id)).name).toBe("Temple A");
    expect((await listTemplesAdmin(operator, { page: 1 })).items.map((t) => t.name)).toEqual(["Temple A"]);
    expect((await listBookingsAdmin(operator, { page: 1 })).total).toBe(0);
    expect((await listBookingsAdmin(operator, { page: 1, temple: other.id })).total).toBe(0);
    await fails(getBookingAdmin(operator, b.id), "NOT_FOUND");
    await fails(createTemple(operator, templeInputSchema.parse({ name: "New", country: "IN", city: "X" })), "FORBIDDEN");
    await fails(setTempleControls(operator, mine.id, templeControlSchema.parse({ status: "draft", verification: { status: "unverified" }, bookingEnabled: false, bookingResponsibility: "" })), "FORBIDDEN");
    // Read-only support staff see the booking but not the devotee details.
    const support = { _id: oid(), name: "Support", role: "support_agent" as const, templeIds: [] };
    const seen = await getBookingAdmin(support, b.id);
    expect(seen.details).toBeNull();
    expect((await getBookingAdmin(admin, b.id)).details?.devotees[0].name).toBe("Asha");
  });

  it("#10 a Pandit request is assigned to a verified Pandit and confirmed", async () => {
    const p = await createPandit(panditInputSchema.parse({ name: "Pt. Sharma", services: ["havan"], languages: ["Hindi"], coverage: { cities: ["Delhi"], homeVisits: true, online: true }, verification: { status: "verified", reviewer: "Ops", evidence: "ID + references" } }));
    await createPandit(panditInputSchema.parse({ name: "Pt. Unverified", coverage: {}, verification: {} }));
    expect((await findPublicPandits()).map((x) => x.name)).toEqual(["Pt. Sharma"]);
    const day = nextDay(nextDay(tomorrow()));
    const r = await createPanditRequest(customer, panditRequestSchema.parse({
      type: "home", category: "havan", day, time: "10:00", timezone: "Asia/Kolkata", contact: { name: "Asha", phone: "9876543210" }, devotees: [{ name: "Asha" }], acceptTerms: true,
      venue: { name: "Asha", line1: "12 MG Road", city: "Delhi", state: "DL", postalCode: "110001", country: "IN" },
    }), key());
    expect(r.status).toBe("pending_confirmation");
    const b = (await Booking.findById(r.id).lean())!;
    await fails(applyStaffAction(admin, r.id, { action: "confirm", note: "", baseUpdatedAt: b.updatedAt.toISOString() }), "VALIDATION_ERROR"); // assign first
    const assigned = await applyStaffAction(admin, r.id, { action: "assign", providerId: p.id, note: "", baseUpdatedAt: b.updatedAt.toISOString() });
    expect(assigned.providerName).toBe("Pt. Sharma");
    const confirmed = await applyStaffAction(admin, r.id, { action: "confirm", amount: 510_000, note: "Pandit ji will arrive 30 minutes early", baseUpdatedAt: assigned.updatedAt });
    expect(confirmed).toMatchObject({ status: "confirmed", amount: 510_000, payment: { status: "unpaid" } });
    await fails(applyStaffAction(admin, r.id, { action: "complete", note: "", baseUpdatedAt: confirmed.updatedAt }), "CONFLICT"); // not started yet
    const operator = { _id: oid(), name: "Op", role: "temple_operator" as const, templeIds: [] };
    await fails(getBookingAdmin(operator, r.id), "NOT_FOUND"); // home/online bookings are not a temple operator's
  });

  it("#11 a donation to a verified recipient is recorded, reconciled and exported; unverified recipients are hidden", async () => {
    const t = await seedTemple();
    const verified = await saveRecipient(null, recipientInputSchema.parse({
      legalName: "Shri Kashi Trust", templeId: t.id, verification: { status: "verified", reviewer: "Ops", evidence: "Trust deed" },
      payment: { method: "upi", upiId: "kashitrust@sbi" }, receiptIssuer: "Shri Kashi Trust", taxDeductible: { confirmed: false, note: "" }, platformFeeBps: 200,
    }));
    const unverified = await saveRecipient(null, recipientInputSchema.parse({ legalName: "Unknown Trust", verification: {}, payment: { method: "link", paymentUrl: "https://pay.example.com" }, receiptIssuer: "Unknown", taxDeductible: {} }));
    await saveCampaign(null, campaignInputSchema.parse({ recipientId: verified.id, title: "Annadanam", purpose: "Free meals for pilgrims every day.", minAmount: 10_000 }));
    await saveCampaign(null, campaignInputSchema.parse({ recipientId: unverified.id, title: "Hidden", purpose: "Should never be shown publicly." }));
    expect(await findPublicCampaign("hidden")).toBeNull();
    const c = (await findPublicCampaign("annadanam"))!;
    expect(c.recipient.taxNotice).toBeNull();
    expect(c.recipient.payment).toContain("UPI ID: kashitrust@sbi");

    await fails(createDonation(customer, { campaignId: c.id, amount: 5000, donor: { name: "Asha", phone: "" }, dedication: "", message: "", donorReference: "", acceptTerms: true }), "VALIDATION_ERROR");
    const d = await createDonation(customer, { campaignId: c.id, amount: 100_000, donor: { name: "Asha", phone: "" }, dedication: "In memory of Dadi", message: "", donorReference: "UTR123", acceptTerms: true });
    const mine = await getMyDonation(String(customer._id), d.id);
    expect(mine.donation).toMatchObject({ amount: 100_000, fee: 2000, net: 98_000, status: "pledged" });
    await fails(getMyDonation(String(customer2._id), d.id), "NOT_FOUND");

    const got = await updateDonationStatus(admin, d.id, { status: "received", receiptNumber: "R-77", note: "Confirmed by the trust", baseUpdatedAt: mine.donation.updatedAt });
    expect(got.status).toBe("received");
    await fails(updateDonationStatus(admin, d.id, { status: "received", receiptNumber: "", note: "", baseUpdatedAt: got.updatedAt }), "CONFLICT");
    expect((await findPublicCampaign("annadanam"))?.raised).toBe(100_000);
    expect(await donationTotals({})).toEqual([{ status: "received", currency: c.currency, gross: 100_000, fee: 2000, net: 98_000, count: 1 }]);
    expect(await donationTotals({ status: "pledged" })).toEqual([]);
    const csv = await donationsCsv({});
    expect(csv).toContain(`${d.reference},`);
    expect(csv).toContain("1000.00,20.00,980.00,received,UTR123,R-77");
    await flushNotifications();
    expect(await Notification.exists({ "ref.id": d.id, template: "donation.pledged" })).toBeTruthy();
  });

  // ---- regressions from the independent review
  it("review: money actions need bookings:refund; a paid booking keeps its payment through re-confirmation", async () => {
    const t = await seedTemple();
    const s = await seedService(t.id);
    const slot = (await findAvailability(s.id, tomorrow())).slots[0].id;
    const b = await createTempleBooking(customer, bookingInput(s.id, slot), key());
    const operator = { _id: oid(), name: "Op", role: "temple_operator" as const, templeIds: [t.id] };
    const cur = (await Booking.findById(b.id).lean())!;
    await fails(applyStaffAction(operator, b.id, { action: "mark_paid", note: "", baseUpdatedAt: cur.updatedAt.toISOString() }), "FORBIDDEN");

    const p = await createPandit(panditInputSchema.parse({ name: "Pt. Joshi", coverage: { online: true }, verification: { status: "verified", reviewer: "Ops", evidence: "ID" } }));
    const r = await createPanditRequest(customer, panditRequestSchema.parse({ type: "online", category: "havan", day: nextDay(nextDay(tomorrow())), time: "10:00", timezone: "Asia/Kolkata", contact: { name: "Asha", phone: "9876543210" }, devotees: [{ name: "Asha" }], acceptTerms: true }), key());
    let v = await applyStaffAction(admin, r.id, { action: "assign", providerId: p.id, note: "", baseUpdatedAt: (await Booking.findById(r.id).lean())!.updatedAt.toISOString() });
    v = await applyStaffAction(admin, r.id, { action: "confirm", amount: 500_000, note: "", baseUpdatedAt: v.updatedAt });
    v = await applyStaffAction(admin, r.id, { action: "mark_paid", note: "", baseUpdatedAt: v.updatedAt });
    v = await applyStaffAction(admin, r.id, { action: "reschedule", day: nextDay(nextDay(nextDay(tomorrow()))), time: "11:00", note: "", baseUpdatedAt: v.updatedAt });
    await fails(applyStaffAction(admin, r.id, { action: "confirm", amount: 0, note: "", baseUpdatedAt: v.updatedAt }), "CONFLICT");
    v = await applyStaffAction(admin, r.id, { action: "confirm", note: "", baseUpdatedAt: v.updatedAt });
    expect(v.payment.status).toBe("paid");
    expect((await applyStaffAction(admin, r.id, { action: "cancel", note: "", baseUpdatedAt: v.updatedAt })).status).toBe("refund_pending");
  });

  it("review: a customer accepting a new time on an unassigned Pandit request does not confirm it", async () => {
    const r = await createPanditRequest(customer, panditRequestSchema.parse({ type: "online", category: "havan", day: nextDay(nextDay(tomorrow())), time: "10:00", timezone: "Asia/Kolkata", contact: { name: "Asha", phone: "9876543210" }, devotees: [{ name: "Asha" }], acceptTerms: true }), key());
    const v = await applyStaffAction(admin, r.id, { action: "reschedule", day: nextDay(nextDay(nextDay(tomorrow()))), time: "09:00", note: "", baseUpdatedAt: (await Booking.findById(r.id).lean())!.updatedAt.toISOString() });
    expect(v.status).toBe("reschedule_requested");
    expect((await applyCustomerAction(String(customer._id), r.id, "accept_reschedule", "")).status).toBe("pending_confirmation");
  });

  it("review: the time zone is fixed once slots exist", async () => {
    const t = await seedTemple();
    const s = await seedService(t.id);
    await findAvailability(s.id, tomorrow());
    const cur = await getTempleAdmin(admin, t.id);
    await fails(updateTemple(admin, t.id, templeInputSchema.parse({ ...cur, timezone: "Asia/Dubai" }), cur.updatedAt), "VALIDATION_ERROR");
  });

  it("review: a CSV cell with a carriage return cannot start a formula row; suspended recipients stop showing pay details", async () => {
    const t = await seedTemple();
    const rcp = await saveRecipient(null, recipientInputSchema.parse({ legalName: "Trust", templeId: t.id, verification: { status: "verified", reviewer: "Ops", evidence: "Deed" }, payment: { method: "upi", upiId: "trust@sbi" }, receiptIssuer: "Trust", taxDeductible: {} }));
    const cid = await saveCampaign(null, campaignInputSchema.parse({ recipientId: rcp.id, title: "Seva", purpose: "General temple seva fund." }));
    const d = await createDonation(customer, { campaignId: cid, amount: 10_000, donor: { name: 'x\r=HYPERLINK("http://evil")', phone: "" }, dedication: "", message: "", donorReference: "", acceptTerms: true });
    expect(await donationsCsv({})).toContain('"x\r=HYPERLINK(""http://evil"")"');
    await DonationRecipient.updateOne({ _id: rcp.id }, { $set: { "verification.status": "suspended" } });
    const mine = await getMyDonation(String(customer._id), d.id);
    expect(mine.payTo).toEqual([]);
    expect(mine.paused).toBe(true);
  });
});
