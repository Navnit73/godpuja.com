/**
 * Seeds the Phase 2 E2E database (godpuja_e2e) used by scripts/e2e-phase2.mjs: temples, services, a Pandit, donation
 * recipients/campaigns and the users who act in the run. Refuses to touch any other database. Writes the ids the run
 * needs to $TMPDIR/godpuja-e2e-phase2.json.
 *   npx tsx scripts/e2e-phase2-seed.ts
 */
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
const u = new URL(process.env.MONGODB_URI ?? "");
u.pathname = "/godpuja_e2e";
process.env.MONGODB_URI = u.toString();

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import mongoose from "mongoose";
import { connectDB } from "../src/server/db";
import { hashPassword } from "../src/server/auth/password";
import { User } from "../src/server/models/User";
import { Temple } from "../src/server/models/Temple";
import { TempleService, TempleSlot } from "../src/server/models/TempleService";
import { Booking, BookingDetails } from "../src/server/models/Booking";
import { Pandit } from "../src/server/models/Pandit";
import { Campaign, Donation, DonationRecipient } from "../src/server/models/Donation";
import { Counter } from "../src/server/models/Counter";
import { Devotional } from "../src/server/models/Devotional";
import { DevotionalFavorite, Playlist } from "../src/server/models/Playlist";
import { Product } from "../src/server/models/Product";
import { WishlistItem } from "../src/server/models/WishlistItem";
import { createDevotional, setDevotionalPublishState } from "../src/server/services/devotional";
import { createProduct } from "../src/server/services/products";
import { devotionalInputSchema, emptyDevotional } from "../src/lib/validation/devotional";
import { emptySeo } from "../src/lib/validation/pages";
import { Homepage } from "../src/server/models/Homepage";
import { updateHomepage } from "../src/server/services/homepage";
import { defaultData, type HomeSection } from "../src/lib/validation/homepage";
import { Notification } from "../src/server/models/Notification";
import { RateLimit } from "../src/server/models/RateLimit";
import { AuditLog } from "../src/server/models/AuditLog";
import { createTemple, setTempleControls } from "../src/server/services/temples";
import { createTempleService, findAvailability } from "../src/server/services/temple-services";
import { createTempleBooking } from "../src/server/services/bookings";
import { createPandit } from "../src/server/services/pandits";
import { saveCampaign, saveRecipient } from "../src/server/services/donations";
import { flushNotifications } from "../src/server/services/notifications";
import { localDay, nextDay } from "../src/lib/time";
import { templeControlSchema, templeInputSchema, templeServiceInputSchema } from "../src/lib/validation/temples";
import { templeBookingSchema } from "../src/lib/validation/bookings";
import { campaignInputSchema, recipientInputSchema } from "../src/lib/validation/donations";
import { panditInputSchema } from "../src/lib/validation/pandits";

export const PASSWORD = "E2e-phase2-password!";
const MODELS = [Homepage, Devotional, DevotionalFavorite, Playlist, Product, WishlistItem, User, Temple, TempleService, TempleSlot, Booking, BookingDetails, Pandit, DonationRecipient, Campaign, Donation, Counter, Notification, RateLimit, AuditLog];

async function main() {
  await connectDB();
  if (mongoose.connection.name !== "godpuja_e2e") throw new Error(`Refusing to seed ${mongoose.connection.name}`);
  await Promise.all(MODELS.map((m) => (m as unknown as typeof User).deleteMany({})));
  await Promise.all(MODELS.map((m) => (m as unknown as typeof User).syncIndexes()));

  const hash = await hashPassword(PASSWORD);
  const now = new Date();
  const user = (email: string, name: string, role: string, templeIds: mongoose.Types.ObjectId[] = []) => User.create({ email, name, role, templeIds, passwordHash: hash, emailVerifiedAt: now });
  const admin = await user("admin@e2e.test", "E2E Admin", "admin");
  const customer = await user("asha@e2e.test", "Asha Devi", "customer");
  const customer2 = await user("ravi@e2e.test", "Ravi Kumar", "customer");
  const staff = { _id: admin._id, name: admin.name, role: "admin" as const, templeIds: [] };

  const controls = templeControlSchema.parse({
    status: "published", bookingEnabled: true, bookingResponsibility: "Temple office delivers the pooja; GodPuja support handles disputes.",
    verification: { status: "verified", reviewer: "E2E Ops", evidence: "Trust deed + site visit", verifiedSections: ["identity", "location", "contact"] },
  });
  const kashi = await createTemple(staff, templeInputSchema.parse({
    name: "Shri Kashi Vishwanath", country: "IN", region: "Uttar Pradesh", city: "Varanasi", address: "Lahori Tola", deity: "Shiva", timezone: "Asia/Kolkata",
    shortDescription: "One of the twelve Jyotirlingas.", openingHours: "3:00 am to 11:00 pm", visitorInfo: "Mobile phones are not allowed inside.", phone: "0542-2392629",
    lat: 25.3109, lng: 83.0107, events: [{ title: "Maha Shivaratri", startsOn: "2027-03-06" }],
  }));
  await setTempleControls(staff, kashi.id, controls);
  const sankat = await createTemple(staff, templeInputSchema.parse({ name: "Sankat Mochan", country: "IN", region: "Uttar Pradesh", city: "Varanasi", deity: "Hanuman" }));
  await setTempleControls(staff, sankat.id, controls);
  await createTemple(staff, templeInputSchema.parse({ name: "Hidden Mandir", country: "IN", city: "Varanasi", deity: "Durga" })); // unverified draft

  const everyDay = (times: string[]) => [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, times }));
  const rudra = await createTempleService(staff, kashi.id, templeServiceInputSchema.parse({
    name: "Rudrabhishek", price: 110_000, cancellationPolicy: "Free cancellation up to 24 hours before.", leadTimeHours: 0, confirmationMode: "approval",
    schedule: { weekly: everyDay(["10:00"]), capacity: 1, exceptions: [] },
  }));
  await createTempleService(staff, kashi.id, templeServiceInputSchema.parse({
    name: "Ganga Aarti Seva", price: 51_100, cancellationPolicy: "Non-refundable once confirmed.", leadTimeHours: 0, confirmationMode: "instant", requiredFields: ["gotra"],
    schedule: { weekly: everyDay(["18:30"]), capacity: 5, exceptions: [] },
  }));
  const sankatSeva = await createTempleService(staff, sankat.id, templeServiceInputSchema.parse({
    name: "Hanuman Chalisa Path", price: 21_100, cancellationPolicy: "Free cancellation any time.", leadTimeHours: 0, schedule: { weekly: everyDay(["07:00"]), capacity: 10, exceptions: [] },
  }));
  const operator = await user("operator@e2e.test", "Kashi Operator", "temple_operator", [new mongoose.Types.ObjectId(kashi.id)]);

  // A booking at the OTHER temple, which the Kashi operator must never see (§21.1 #13).
  const day = nextDay(localDay(now, "Asia/Kolkata"));
  const slot = (await findAvailability(sankatSeva.id, day)).slots[0];
  const other = await createTempleBooking(customer2, templeBookingSchema.parse({ type: "temple", serviceId: sankatSeva.id, slotId: slot.id, contact: { name: "Ravi Kumar", phone: "9876500000" }, devotees: [{ name: "Ravi" }], acceptTerms: true }), `e2e-seed-${Date.now()}`);

  await createPandit(panditInputSchema.parse({
    name: "Pt. Ramesh Sharma", intro: "Vedic scholar from Varanasi.", experienceYears: 22, languages: ["Hindi", "Sanskrit"], services: ["havan", "satyanarayan", "griha-pravesh"],
    coverage: { countries: ["IN"], cities: ["Varanasi", "Delhi"], homeVisits: true, online: true }, verification: { status: "verified", reviewer: "E2E Ops", evidence: "ID + 2 references" },
  }));
  const trust = await saveRecipient(null, recipientInputSchema.parse({
    legalName: "Shri Kashi Vishwanath Temple Trust", templeId: kashi.id, verification: { status: "verified", reviewer: "E2E Ops", evidence: "Registration + bank letter" },
    payment: { method: "upi", upiId: "kashitrust@sbi" }, receiptIssuer: "Shri Kashi Vishwanath Temple Trust", taxDeductible: { confirmed: false, note: "" }, platformFeeBps: 0,
  }));
  const unknown = await saveRecipient(null, recipientInputSchema.parse({ legalName: "Unchecked Trust", verification: {}, payment: { method: "link", paymentUrl: "https://pay.example.com" }, receiptIssuer: "Unchecked Trust", taxDeductible: {} }));
  await saveCampaign(null, campaignInputSchema.parse({ recipientId: trust.id, title: "Annadanam", slug: "annadanam", purpose: "Free meals for pilgrims every day.", presetAmounts: [50_100, 110_000], minAmount: 10_100 }));
  await saveCampaign(null, campaignInputSchema.parse({ recipientId: unknown.id, title: "Hidden appeal", slug: "hidden-appeal", purpose: "Must never be shown to donors." }));

  // Phase 3 (playlists, recommendations): aartis with and without a licensed recording, and related products.
  for (const [slug, title, deity, audio] of [["ganesh-aarti", "Ganesh Aarti", "Ganesha", true], ["ganesh-chalisa", "Ganesh Chalisa", "Ganesha", false], ["durga-aarti", "Durga Aarti", "Durga", false]] as const) {
    const d = await createDevotional(devotionalInputSchema.parse({ ...emptyDevotional, title, slug, type: slug.includes("chalisa") ? "chalisa" : "aarti", deity, language: "hindi", lyrics: "जय देव", reviewer: "Pt. Sharma", reviewedAt: "2026-11-01T00:00:00+05:30",
      ...(audio ? { audioUrl: "https://cdn.example.com/ganesh.mp3", rights: { source: "Recorded for GodPuja", licence: "original", reference: "", expiresAt: "", withdrawn: false } } : {}) }));
    await setDevotionalPublishState(d.id, { action: "publish" });
  }
  for (const [slug, name] of [["ganesh-idol", "Brass Ganesh Idol"], ["ganesh-diya", "Ganesh Diya Set"]]) {
    await createProduct({ name, slug, sku: slug.toUpperCase(), shortDescription: "", description: "", images: [{ url: "https://example.com/a.jpg", alt: name }], category: null, brand: "", price: 49_900, salePrice: null, stock: 20, lowStockThreshold: 1, status: "active", isFeatured: false, attributes: [{ name: "Deity", value: "Ganesha" }], variants: [], shipping: { weightGrams: 0, length: 0, width: 0, height: 0, freeShipping: false }, seo: { ...emptySeo } });
  }

  await updateHomepage({ baseUpdatedAt: null, sections: [{ id: "p1", type: "pillars", enabled: true, data: structuredClone(defaultData.pillars) } as unknown as HomeSection] });

  await flushNotifications();
  const out = { password: PASSWORD, kashi: kashi.id, rudra: rudra.id, otherBooking: other.id, users: { admin: admin.email, customer: customer.email, customer2: customer2.email, operator: operator.email } };
  fs.writeFileSync(path.join(os.tmpdir(), "godpuja-e2e-phase2.json"), JSON.stringify(out, null, 2));
  console.log("Seeded godpuja_e2e:", out);
  await mongoose.disconnect();
}
main().catch(async (e) => { console.error(e); await mongoose.disconnect(); process.exit(1); });
