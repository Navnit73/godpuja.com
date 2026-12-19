import { z } from "zod";
import { addressIssues, isCountry } from "@/lib/address";
import { BOOKING_STATUSES, BOOKING_TYPES, STAFF_ACTION_KEYS } from "@/lib/booking-status";
import { isTimeZone } from "@/lib/time";
import { PANDIT_SERVICE_KEYS } from "./pandits";

const text = (max: number) => z.string().trim().max(max).default("");
const id = z.string().regex(/^[a-f0-9]{24}$/, "Invalid id");
const devotee = z.object({ name: z.string().trim().min(1, "Enter a name").max(100), gotra: text(60), nakshatra: text(60), rashi: text(60), dateOfBirth: z.union([z.literal(""), z.iso.date()]).default("") });
const contact = z.object({ name: z.string().trim().min(2, "Enter your name").max(100), phone: z.string().trim().min(6, "Enter a phone number").max(30) });
const agree = z.literal(true, { error: "Please accept the booking and cancellation terms" });

/** Book a temple pooja for a slot (PRD §6.4). Which devotee fields are required depends on the service (checked on the server). */
export const templeBookingSchema = z.object({
  type: z.literal("temple"), serviceId: id, slotId: id, contact,
  devotees: z.array(devotee).min(1, "Add at least one name").max(10),
  sankalpa: text(500), attendees: z.number().int().min(1).max(500).nullable().default(null), instructions: text(1000),
  /** Offering amount (minor units) for donation-based services. */
  offering: z.number().int().min(0).max(100_000_000_00).nullable().default(null),
  acceptTerms: agree,
});

const venue = z.object({ name: z.string().trim().min(1).max(100), line1: z.string().trim().min(1, "Enter the address").max(200), line2: text(200), city: z.string().trim().min(1, "Enter the city").max(100), state: text(100), postalCode: text(20), country: z.string().trim().toUpperCase().refine(isCountry, "Choose a country") })
  .superRefine((a, ctx) => { for (const [k, m] of Object.entries(addressIssues(a))) ctx.addIssue({ code: "custom", path: [k], message: m as string }); });

/** Ask for a Pandit at home / a venue or online (PRD §10.3: request first, operations confirm). */
export const panditRequestSchema = z.object({
  type: z.enum(["home", "online"]), category: z.enum(PANDIT_SERVICE_KEYS), panditId: id.nullable().default(null),
  day: z.iso.date(), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a time"), timezone: z.string().refine(isTimeZone, "Choose a time zone"),
  language: text(60), venue: venue.nullable().default(null), meeting: text(500), contact,
  devotees: z.array(devotee).min(1, "Add at least one name").max(10), sankalpa: text(500), instructions: text(1000), acceptTerms: agree,
}).superRefine((r, ctx) => {
  if (r.type === "home" && !r.venue) ctx.addIssue({ code: "custom", path: ["venue.line1"], message: "Enter the address where the pooja will be held" });
});

export const createBookingSchema = z.union([templeBookingSchema, panditRequestSchema]);
export type TempleBookingInput = z.infer<typeof templeBookingSchema>;
export type PanditRequestInput = z.infer<typeof panditRequestSchema>;

export const staffBookingActionSchema = z.object({
  action: z.enum(["message", "assign", "mark_paid", "online_session", ...STAFF_ACTION_KEYS]),
  /** online_session: links shown to the customer (https only). */
  joinUrl: z.union([z.literal(""), z.url({ protocol: /^https$/ }).max(500)]).optional(),
  recordingUrl: z.union([z.literal(""), z.url({ protocol: /^https$/ }).max(500)]).optional(),
  /** confirm (home / online): the agreed price in minor units. */
  amount: z.number().int().min(0).max(100_000_000_00).nullable().optional(),
  note: text(1000),
  /** reschedule: a new slot (temple) or a new local day + time (home / online). */
  slotId: id.optional(), day: z.iso.date().optional(), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  providerId: id.optional(),
  baseUpdatedAt: z.iso.datetime({ offset: true }),
});
export type StaffBookingAction = z.infer<typeof staffBookingActionSchema>;

export const customerBookingActionSchema = z.object({ action: z.enum(["cancel", "accept_reschedule"]), note: text(500) });

export const listBookingsSchema = z.object({
  status: z.enum(BOOKING_STATUSES).optional(), type: z.enum(BOOKING_TYPES).optional(), temple: id.optional(), q: z.string().trim().max(60).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});
export type ListBookingsInput = z.infer<typeof listBookingsSchema>;
