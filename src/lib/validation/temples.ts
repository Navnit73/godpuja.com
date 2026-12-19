import { z } from "zod";
import { isCountry } from "@/lib/address";
import { isCurrency } from "@/lib/money";
import { slugify } from "@/lib/slug";
import { isTimeZone } from "@/lib/time";

// ---------- shared constants (client + server safe) ----------
export const TEMPLE_TYPES = ["mandir", "shaktipeeth", "jyotirlinga", "dham", "math", "gurudwara", "ashram", "other"] as const;
export const TEMPLE_TYPE_LABEL: Record<(typeof TEMPLE_TYPES)[number], string> = {
  mandir: "Mandir", shaktipeeth: "Shakti Peeth", jyotirlinga: "Jyotirlinga", dham: "Dham", math: "Math", gurudwara: "Gurudwara", ashram: "Ashram", other: "Other",
};
export const VERIFICATION_STATUSES = ["unverified", "pending", "verified", "rejected", "suspended"] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];
export const VERIFICATION_LABEL: Record<VerificationStatus, string> = { unverified: "Not verified", pending: "In review", verified: "Verified", rejected: "Rejected", suspended: "Suspended" };

/** Profile sections GodPuja can mark as independently verified (PRD §6.8: distinguish verified from supplied information). */
export const TEMPLE_SECTIONS = ["identity", "location", "religious", "visitor", "contact"] as const;
export type TempleSection = (typeof TEMPLE_SECTIONS)[number];
export const TEMPLE_SECTION_LABEL: Record<TempleSection, string> = { identity: "Name and description", location: "Location", religious: "Deity, history and traditions", visitor: "Visitor information and events", contact: "Contact details" };
/** Which input fields belong to which section: editing a field un-verifies its section. */
export const SECTION_FIELDS: Record<TempleSection, readonly string[]> = {
  identity: ["name", "shortDescription", "description", "images"],
  location: ["country", "region", "city", "address", "postalCode", "lat", "lng", "timezone"],
  religious: ["deity", "templeType", "history", "significance", "traditions"],
  visitor: ["openingHours", "visitorInfo", "accessibility", "events"],
  contact: ["phone", "email", "website"],
};

export const PRICING_MODELS = ["fixed", "variable", "donation", "quote"] as const;
export type PricingModel = (typeof PRICING_MODELS)[number];
/** How a priced temple pooja is paid (PRD §6.4 step 8). `required` holds the place for 30 minutes until paid online. */
export const ONLINE_PAYMENT = ["none", "optional", "required"] as const;
export type OnlinePayment = (typeof ONLINE_PAYMENT)[number];
export const ONLINE_PAYMENT_LABEL: Record<OnlinePayment, string> = { none: "Pay at the temple only", optional: "Online or at the temple", required: "Online payment required to book" };
export const PRICING_LABEL: Record<PricingModel, string> = { fixed: "Fixed price", variable: "Price from", donation: "Offering (devotee chooses, minimum applies)", quote: "On request (temple quotes)" };

/** Devotee details a service may ask for. Only the ones a service lists are collected (PRD §6.4 step 6). */
export const DEVOTEE_FIELDS = ["gotra", "nakshatra", "rashi", "dateOfBirth", "sankalpa", "attendees"] as const;
export type DevoteeField = (typeof DEVOTEE_FIELDS)[number];
export const DEVOTEE_FIELD_LABEL: Record<DevoteeField, string> = { gotra: "Gotra", nakshatra: "Nakshatra", rashi: "Rashi", dateOfBirth: "Date of birth", sankalpa: "Sankalpa (intention)", attendees: "Number of people attending" };

export const TEMPLES_BASE = "/temples";
/** Public URL: /temples/<country>/<city>/<slug>[/<service>]. */
export const templeHref = (t: { country: string; citySlug: string; slug: string }, service?: string) =>
  `${TEMPLES_BASE}/${t.country.toLowerCase()}/${t.citySlug}/${t.slug}${service ? `/${service}` : ""}`;
export const citySlugOf = (city: string) => slugify(city) || "city";

// ---------- field helpers ----------
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const slug = z.string().trim().toLowerCase().max(80).regex(SLUG, "Use lowercase letters, numbers and single hyphens");
const text = (max: number) => z.string().trim().max(max).default("");
const url = z.union([z.literal(""), z.url({ protocol: /^https?$/ }).max(500)]).default("");
const email = z.union([z.literal(""), z.email().max(200)]).default("");
const isoDate = z.union([z.literal(""), z.null(), z.iso.datetime({ offset: true })]).optional().transform((v) => v || null);
const day = z.iso.date();
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour HH:MM");
const money = z.number().int("Whole minor units").min(0).max(100_000_000_00);
const image = z.object({ url: z.url({ protocol: /^https$/ }).max(500), alt: text(200) });

// ---------- temple ----------
export const templeInputSchema = z.object({
  name: z.string().trim().min(2, "Enter the official name").max(150),
  slug: slug.optional().default(""),
  shortDescription: text(300), description: text(20_000), images: z.array(image).max(12).default([]),
  country: z.string().trim().toUpperCase().refine(isCountry, "Choose a country"),
  region: text(100), city: z.string().trim().min(1, "Enter the city").max(100), address: text(300), postalCode: text(20),
  lat: z.number().min(-90).max(90).nullable().default(null), lng: z.number().min(-180).max(180).nullable().default(null),
  timezone: z.string().trim().refine(isTimeZone, "Choose a valid time zone").default("Asia/Kolkata"),
  deity: text(100), templeType: z.enum(TEMPLE_TYPES).default("mandir"), history: text(20_000), significance: text(10_000), traditions: text(5000),
  openingHours: text(2000), visitorInfo: text(5000), accessibility: text(2000),
  events: z.array(z.object({ title: z.string().trim().min(1).max(150), startsOn: day, endsOn: z.union([z.literal(""), day]).default(""), description: text(1000) })
    .refine((e) => !e.endsOn || e.endsOn >= e.startsOn, { path: ["endsOn"], message: "Must be on or after the start" })).max(50).default([]),
  phone: text(40), email, website: url,
  isFeatured: z.boolean().default(false),
}).transform((t) => ({ ...t, slug: t.slug || slugify(t.name) }))
  .refine((x) => !!x.slug, { path: ["slug"], message: "Enter a web address using English letters (the name has none)" })
  .refine((t) => (t.lat === null) === (t.lng === null), { path: ["lng"], message: "Enter both latitude and longitude, or neither" });
export type TempleInput = z.infer<typeof templeInputSchema>;
export const updateTempleSchema = z.object({ temple: templeInputSchema, baseUpdatedAt: z.iso.datetime({ offset: true }) });

/** GodPuja-only controls (temples:verify): verification record, publication and whether bookings are open. */
export const templeControlSchema = z.object({
  status: z.enum(["draft", "published"]),
  verification: z.object({
    status: z.enum(VERIFICATION_STATUSES), evidence: text(2000), reviewer: text(100),
    nextReviewAt: isoDate, verifiedSections: z.array(z.enum(TEMPLE_SECTIONS)).max(TEMPLE_SECTIONS.length).default([]),
  }),
  bookingEnabled: z.boolean(),
  /** Who handles service delivery, support, cancellations and disputes (PRD §6.8). Required to open bookings. */
  bookingResponsibility: text(1000),
}).superRefine((c, ctx) => {
  if (c.status === "published" && c.verification.status !== "verified") ctx.addIssue({ code: "custom", path: ["status"], message: "Only a verified temple can be published" });
  if (c.bookingEnabled && c.verification.status !== "verified") ctx.addIssue({ code: "custom", path: ["bookingEnabled"], message: "Verify the temple before opening bookings" });
  if (c.bookingEnabled && !c.bookingResponsibility) ctx.addIssue({ code: "custom", path: ["bookingResponsibility"], message: "Say who handles delivery, support, cancellations and disputes" });
  if (c.verification.status === "verified" && !c.verification.reviewer) ctx.addIssue({ code: "custom", path: ["verification.reviewer"], message: "Name the reviewer" });
  if (c.verification.status === "verified" && !c.verification.evidence) ctx.addIssue({ code: "custom", path: ["verification.evidence"], message: "Record the evidence reviewed" });
});
export type TempleControlInput = z.infer<typeof templeControlSchema>;

export const listTemplesSchema = z.object({
  q: z.string().trim().max(100).optional(), country: z.string().trim().toUpperCase().length(2).optional(), region: z.string().trim().max(100).optional(),
  city: z.string().trim().max(100).optional(), deity: z.string().trim().max(100).optional(), type: z.enum(TEMPLE_TYPES).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});
export type ListTemplesInput = z.infer<typeof listTemplesSchema>;

// ---------- temple services ----------
const scheduleSchema = z.object({
  weekly: z.array(z.object({ day: z.number().int().min(0).max(6), times: z.array(time).max(48) })).max(7).default([]),
  capacity: z.number().int().min(1, "At least 1").max(10_000).default(1),
  exceptions: z.array(z.object({ date: day, closed: z.boolean(), times: z.array(time).max(48).default([]), capacity: z.number().int().min(1).max(10_000).nullable().default(null), note: text(200) })).max(366).default([]),
}).refine((s) => new Set(s.exceptions.map((e) => e.date)).size === s.exceptions.length, { path: ["exceptions"], message: "Each date can have only one exception" });

export const templeServiceInputSchema = z.object({
  name: z.string().trim().min(2, "Enter a name").max(150), slug: slug.optional().default(""),
  description: text(5000), deity: text(100), image: z.union([z.literal(""), z.url({ protocol: /^https$/ }).max(500)]).default(""),
  durationMinutes: z.number().int().min(5).max(24 * 60).default(60), language: text(60), inclusions: z.array(z.string().trim().min(1).max(200)).max(30).default([]),
  requiredFields: z.array(z.enum(DEVOTEE_FIELDS)).max(DEVOTEE_FIELDS.length).default([]),
  pricingModel: z.enum(PRICING_MODELS).default("fixed"), price: money.default(0), currency: z.string().trim().toUpperCase().refine(isCurrency, "Unknown currency").default("INR"),
  leadTimeHours: z.number().int().min(0).max(24 * 60).default(24), cancellationPolicy: z.string().trim().min(10, "Describe the cancellation terms").max(2000),
  confirmationMode: z.enum(["instant", "approval"]).default("approval"),
  onlinePayment: z.enum(ONLINE_PAYMENT).default("optional"),
  schedule: scheduleSchema.default({ weekly: [], capacity: 1, exceptions: [] }),
  isActive: z.boolean().default(true),
}).transform((s) => ({ ...s, slug: s.slug || slugify(s.name), inclusions: [...new Set(s.inclusions)], requiredFields: [...new Set(s.requiredFields)] }))
  .refine((x) => !!x.slug, { path: ["slug"], message: "Enter a web address using English letters (the name has none)" })
  .superRefine((s, ctx) => {
    if ((s.pricingModel === "fixed" || s.pricingModel === "variable") && s.price < 1) ctx.addIssue({ code: "custom", path: ["price"], message: "Enter a price" });
  });
export type TempleServiceInput = z.infer<typeof templeServiceInputSchema>;
export const updateTempleServiceSchema = z.object({ service: templeServiceInputSchema, baseUpdatedAt: z.iso.datetime({ offset: true }) });

export const slotEditSchema = z.object({ capacity: z.number().int().min(0).max(10_000), blocked: z.boolean() });
export const availabilityQuerySchema = z.object({ day });
