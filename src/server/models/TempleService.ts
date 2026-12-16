import mongoose, { type Model } from "mongoose";
import { DEVOTEE_FIELDS, ONLINE_PAYMENT, PRICING_MODELS, type DevoteeField, type OnlinePayment, type PricingModel } from "@/lib/validation/temples";
import type { Schedule } from "@/lib/slots";

/** A pooja offered by ONE temple, with that temple's own price, terms and schedule (PRD v1.1 §6.3). */
export type TempleServiceDoc = {
  _id: mongoose.Types.ObjectId; temple: mongoose.Types.ObjectId; name: string; slug: string; description: string; deity: string; image: string;
  durationMinutes: number; language: string; inclusions: string[]; requiredFields: DevoteeField[];
  pricingModel: PricingModel; price: number; currency: string; leadTimeHours: number; cancellationPolicy: string;
  confirmationMode: "instant" | "approval"; onlinePayment: OnlinePayment; schedule: Schedule; isActive: boolean; createdAt: Date; updatedAt: Date;
};
const str = { type: String, default: "" };
const schema = new mongoose.Schema(
  {
    temple: { type: mongoose.Schema.Types.ObjectId, ref: "Temple", required: true },
    name: { type: String, required: true }, slug: { type: String, required: true }, description: str, deity: str, image: str,
    durationMinutes: { type: Number, default: 60 }, language: str, inclusions: { type: [String], default: [] },
    requiredFields: { type: [{ type: String, enum: DEVOTEE_FIELDS }], default: [] },
    pricingModel: { type: String, enum: PRICING_MODELS, default: "fixed" }, price: { type: Number, default: 0, min: 0 }, currency: { type: String, default: "INR" },
    leadTimeHours: { type: Number, default: 24 }, cancellationPolicy: str, confirmationMode: { type: String, enum: ["instant", "approval"], default: "approval" },
    onlinePayment: { type: String, enum: ONLINE_PAYMENT, default: "optional" },
    schedule: {
      weekly: { type: [{ day: Number, times: [String], _id: false }], default: [] },
      capacity: { type: Number, default: 1, min: 1 },
      exceptions: { type: [{ date: String, closed: Boolean, times: [String], capacity: { type: Number, default: null }, note: String, _id: false }], default: [] },
    },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);
schema.index({ temple: 1, slug: 1 }, { unique: true });

if (process.env.NODE_ENV !== "production") delete mongoose.models.TempleService;
export const TempleService: Model<TempleServiceDoc> = (mongoose.models.TempleService as Model<TempleServiceDoc>) || mongoose.model<TempleServiceDoc>("TempleService", schema as never);

/**
 * One bookable time of a service (PRD §15 Temple Service Slots). Materialised from the schedule on first look and kept
 * in step when the schedule changes; `reserved` only ever moves inside a booking transaction, and capacity can never
 * be set below it. `manual` = capacity/blocked set by hand on this slot, so schedule changes leave it alone.
 */
export type TempleSlotDoc = {
  _id: mongoose.Types.ObjectId; service: mongoose.Types.ObjectId; temple: mongoose.Types.ObjectId; startsAt: Date; localDay: string; localTime: string;
  capacity: number; reserved: number; blocked: boolean; manual: boolean;
};
const slotSchema = new mongoose.Schema(
  {
    service: { type: mongoose.Schema.Types.ObjectId, required: true }, temple: { type: mongoose.Schema.Types.ObjectId, required: true },
    startsAt: { type: Date, required: true }, localDay: { type: String, required: true }, localTime: { type: String, required: true },
    capacity: { type: Number, required: true, min: 0 }, reserved: { type: Number, default: 0, min: 0 },
    blocked: { type: Boolean, default: false }, manual: { type: Boolean, default: false },
  },
  { versionKey: false },
);
slotSchema.index({ service: 1, startsAt: 1 }, { unique: true });
slotSchema.index({ service: 1, localDay: 1 });

if (process.env.NODE_ENV !== "production") delete mongoose.models.TempleSlot;
export const TempleSlot: Model<TempleSlotDoc> = (mongoose.models.TempleSlot as Model<TempleSlotDoc>) || mongoose.model<TempleSlotDoc>("TempleSlot", slotSchema as never);
