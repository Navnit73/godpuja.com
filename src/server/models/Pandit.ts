import mongoose, { type Model } from "mongoose";
import type { PanditAvailability } from "@/lib/pandit-availability";
import { VERIFICATION_STATUSES, type VerificationStatus } from "@/lib/validation/temples";

/** Pandit / provider profile (PRD v1.1 §10.2). Publicly listed and assignable only when verified and active. */
export type PanditDoc = {
  _id: mongoose.Types.ObjectId; name: string; slug: string; photo: string; intro: string; experienceYears: number | null; credentials: string;
  languages: string[]; traditions: string[]; services: string[];
  coverage: { countries: string[]; cities: string[]; homeVisits: boolean; online: boolean };
  verification: { status: VerificationStatus; evidence: string; reviewer: string; reviewedAt: Date | null };
  availability: PanditAvailability;
  /** Running totals of published reviews (Booking.review), kept in step by services/pandits.ts refreshPanditRating. */
  rating: { sum: number; count: number };
  /** Private: operations contact only, never shown publicly. */
  phone: string; email: string;
  isActive: boolean; createdAt: Date; updatedAt: Date;
};
const str = { type: String, default: "" };
const schema = new mongoose.Schema(
  {
    name: { type: String, required: true }, slug: { type: String, required: true, unique: true }, photo: str, intro: str,
    experienceYears: { type: Number, default: null }, credentials: str,
    languages: { type: [String], default: [] }, traditions: { type: [String], default: [] }, services: { type: [String], default: [] },
    coverage: { countries: { type: [String], default: [] }, cities: { type: [String], default: [] }, homeVisits: { type: Boolean, default: true }, online: { type: Boolean, default: false } },
    verification: { status: { type: String, enum: VERIFICATION_STATUSES, default: "unverified" }, evidence: str, reviewer: str, reviewedAt: { type: Date, default: null } },
    availability: {
      timezone: { type: String, default: "Asia/Kolkata" },
      weekly: { type: [{ day: Number, start: String, end: String, _id: false }], default: [] },
      away: { type: [{ from: String, to: String, note: String, _id: false }], default: [] },
    },
    rating: { sum: { type: Number, default: 0 }, count: { type: Number, default: 0 } },
    phone: str, email: str, isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);
schema.index({ isActive: 1, "verification.status": 1, services: 1 });

if (process.env.NODE_ENV !== "production") delete mongoose.models.Pandit;
export const Pandit: Model<PanditDoc> = (mongoose.models.Pandit as Model<PanditDoc>) || mongoose.model<PanditDoc>("Pandit", schema as never);
export const PUBLIC_PANDIT = { isActive: true, "verification.status": "verified" as const };
