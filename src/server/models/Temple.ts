import mongoose, { type Model } from "mongoose";
import { TEMPLE_SECTIONS, TEMPLE_TYPES, VERIFICATION_STATUSES, type TempleSection, type VerificationStatus } from "@/lib/validation/temples";

/**
 * Temple profile (PRD v1.1 §6.1–6.2, §6.8). Public only when `status: published` AND `verification.status: verified`;
 * bookable only when also `bookingEnabled`. Operators edit the profile; verification, publication and bookings are
 * GodPuja's (temples:verify).
 */
export type TempleDoc = {
  _id: mongoose.Types.ObjectId; name: string; slug: string; status: "draft" | "published";
  shortDescription: string; description: string; images: { url: string; alt: string }[];
  country: string; region: string; city: string; citySlug: string; address: string; postalCode: string; lat: number | null; lng: number | null; timezone: string;
  deity: string; templeType: (typeof TEMPLE_TYPES)[number]; history: string; significance: string; traditions: string;
  openingHours: string; visitorInfo: string; accessibility: string;
  events: { title: string; startsOn: string; endsOn: string; description: string }[];
  phone: string; email: string; website: string;
  verification: { status: VerificationStatus; evidence: string; reviewer: string; reviewedAt: Date | null; nextReviewAt: Date | null; verifiedSections: TempleSection[] };
  bookingEnabled: boolean; bookingResponsibility: string; isFeatured: boolean;
  createdAt: Date; updatedAt: Date;
};

const str = { type: String, default: "" };
const schema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true }, slug: { type: String, required: true, unique: true },
    status: { type: String, enum: ["draft", "published"], default: "draft" },
    shortDescription: str, description: str, images: { type: [{ url: String, alt: String, _id: false }], default: [] },
    country: { type: String, required: true }, region: str, city: { type: String, required: true }, citySlug: { type: String, required: true },
    address: str, postalCode: str, lat: { type: Number, default: null }, lng: { type: Number, default: null }, timezone: { type: String, default: "Asia/Kolkata" },
    deity: str, templeType: { type: String, enum: TEMPLE_TYPES, default: "mandir" }, history: str, significance: str, traditions: str,
    openingHours: str, visitorInfo: str, accessibility: str,
    events: { type: [{ title: String, startsOn: String, endsOn: String, description: String, _id: false }], default: [] },
    phone: str, email: str, website: str,
    verification: {
      status: { type: String, enum: VERIFICATION_STATUSES, default: "unverified" }, evidence: str, reviewer: str,
      reviewedAt: { type: Date, default: null }, nextReviewAt: { type: Date, default: null },
      verifiedSections: { type: [{ type: String, enum: TEMPLE_SECTIONS }], default: [] },
    },
    bookingEnabled: { type: Boolean, default: false }, bookingResponsibility: str, isFeatured: { type: Boolean, default: false },
  },
  { timestamps: true },
);
// Directory filters run on public (published + verified) temples only.
schema.index({ status: 1, "verification.status": 1, country: 1, region: 1, city: 1 });
schema.index({ status: 1, "verification.status": 1, deity: 1 });
schema.index({ status: 1, "verification.status": 1, isFeatured: -1, createdAt: -1 });
schema.index({ updatedAt: -1 });

if (process.env.NODE_ENV !== "production") delete mongoose.models.Temple;
export const Temple: Model<TempleDoc> = (mongoose.models.Temple as Model<TempleDoc>) || mongoose.model<TempleDoc>("Temple", schema as never);

/** Mongo filter for temples anyone may see. */
export const PUBLIC_TEMPLE = { status: "published" as const, "verification.status": "verified" as const };
