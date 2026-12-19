import mongoose, { type Model } from "mongoose";
import { BOOKING_PAYMENT_STATUSES, BOOKING_STATUSES, BOOKING_TYPES, type BookingPaymentStatus, type BookingStatus, type BookingType } from "@/lib/booking-status";
import type { Address } from "@/lib/address";

type Actor = { id: mongoose.Types.ObjectId | null; name: string };

/**
 * One booking of any kind (PRD v1.1 §6.4–6.6, §10, §15): at a temple (temple + service + slot), at home/venue or online
 * (Pandit request; `provider` assigned by operations). Customer ritual details live in BookingDetails so lists and
 * reports never load them.
 */
export type BookingDoc = {
  _id: mongoose.Types.ObjectId; reference: string; type: BookingType; status: BookingStatus;
  idempotencyKey: string | null; requestHash: string;
  user: mongoose.Types.ObjectId; contact: { name: string; email: string; phone: string };
  temple: mongoose.Types.ObjectId | null; service: mongoose.Types.ObjectId | null; slot: mongoose.Types.ObjectId | null;
  /** Snapshots shown on the booking even if the temple or service is renamed later. */
  templeName: string; serviceName: string; category: string;
  provider: mongoose.Types.ObjectId | null; providerName: string;
  startsAt: Date; timezone: string; durationMinutes: number;
  pricingModel: string; amount: number | null; currency: string;
  /**
   * `method`: "razorpay" once paid online, "offline" when staff record cash/at-temple payment. `providerOrderId` is the
   * Razorpay order for the current amount (`providerOrderAmount`); a new one is made if the agreed price changes.
   * `payBy` / `confirmTo`: a booking created as `pending_payment` is held until `payBy`, then moves to `confirmTo` when paid.
   */
  payment: {
    status: BookingPaymentStatus; paidAt: Date | null; refundedAt: Date | null; method: string;
    providerOrderId: string | null; providerOrderAmount: number | null; providerPaymentId: string | null; payBy: Date | null; confirmTo: BookingStatus | null;
  };
  /** Customer's review of the Pandit after a completed home/online booking (PRD §10.2). Counts only once published. */
  review: { rating: number; comment: string; displayName: string; status: "pending" | "published" | "rejected"; at: Date; moderatedBy: string } | null;
  message: string; // latest instruction from the temple / operations to the customer
  history: { from: BookingStatus | null; to: BookingStatus; action: string; note: string; by: Actor; at: Date }[];
  createdAt: Date; updatedAt: Date;
};
const actor = { id: { type: mongoose.Schema.Types.ObjectId, default: null }, name: { type: String, required: true } };
const schema = new mongoose.Schema(
  {
    reference: { type: String, required: true, unique: true },
    type: { type: String, enum: BOOKING_TYPES, required: true },
    status: { type: String, enum: BOOKING_STATUSES, required: true },
    idempotencyKey: { type: String, default: null }, requestHash: { type: String, default: "" },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    contact: { name: String, email: String, phone: String },
    temple: { type: mongoose.Schema.Types.ObjectId, ref: "Temple", default: null },
    service: { type: mongoose.Schema.Types.ObjectId, ref: "TempleService", default: null },
    slot: { type: mongoose.Schema.Types.ObjectId, default: null },
    templeName: { type: String, default: "" }, serviceName: { type: String, required: true }, category: { type: String, default: "" },
    provider: { type: mongoose.Schema.Types.ObjectId, ref: "Pandit", default: null }, providerName: { type: String, default: "" },
    startsAt: { type: Date, required: true }, timezone: { type: String, required: true }, durationMinutes: { type: Number, default: 60 },
    pricingModel: { type: String, default: "quote" }, amount: { type: Number, default: null }, currency: { type: String, default: "INR" },
    payment: {
      status: { type: String, enum: BOOKING_PAYMENT_STATUSES, default: "unpaid" },
      paidAt: { type: Date, default: null }, refundedAt: { type: Date, default: null }, method: { type: String, default: "" },
      providerOrderId: { type: String, default: null }, providerOrderAmount: { type: Number, default: null }, providerPaymentId: { type: String, default: null },
      payBy: { type: Date, default: null }, confirmTo: { type: String, enum: [...BOOKING_STATUSES, null], default: null },
    },
    review: { type: { rating: Number, comment: String, displayName: String, status: String, at: Date, moderatedBy: String, _id: false }, default: null },
    message: { type: String, default: "" },
    history: { type: [{ from: { type: String, default: null }, to: String, action: String, note: String, by: actor, at: Date, _id: false }], default: [] },
  },
  { timestamps: true },
);
schema.index({ idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string" } } });
schema.index({ user: 1, createdAt: -1 });
schema.index({ temple: 1, startsAt: 1 });
schema.index({ status: 1, startsAt: 1 });
schema.index({ provider: 1, startsAt: 1 });
schema.index({ "review.status": 1, "review.at": -1 }, { partialFilterExpression: { "review.status": { $type: "string" } } });
schema.index({ createdAt: -1 });
schema.index({ startsAt: 1, _id: 1 });
schema.index({ "contact.email": 1 });
schema.index({ "payment.providerOrderId": 1 }, { sparse: true });
schema.index({ "payment.providerPaymentId": 1 }, { sparse: true });
schema.index({ status: 1, "payment.payBy": 1 }, { partialFilterExpression: { status: "pending_payment" } });

if (process.env.NODE_ENV !== "production") delete mongoose.models.Booking;
export const Booking: Model<BookingDoc> = (mongoose.models.Booking as Model<BookingDoc>) || mongoose.model<BookingDoc>("Booking", schema as never);

/** Private ritual and contact details (PRD §15 Booking Details, §15.1 separate public from private data). */
export type Devotee = { name: string; gotra: string; nakshatra: string; rashi: string; dateOfBirth: string };
export type BookingDetailsDoc = {
  _id: mongoose.Types.ObjectId; booking: mongoose.Types.ObjectId; devotees: Devotee[]; sankalpa: string; attendees: number | null;
  instructions: string; language: string; venue: Address | null; meeting: string;
  /** Online sessions: set by operations, shown to the customer. */
  joinUrl: string; recordingUrl: string; sessionNote: string;
};
const detailsSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true },
    devotees: { type: [{ name: String, gotra: String, nakshatra: String, rashi: String, dateOfBirth: String, _id: false }], default: [] },
    sankalpa: { type: String, default: "" }, attendees: { type: Number, default: null }, instructions: { type: String, default: "" },
    language: { type: String, default: "" },
    venue: { type: { name: String, line1: String, line2: String, city: String, state: String, postalCode: String, country: String, _id: false }, default: null },
    meeting: { type: String, default: "" },
    joinUrl: { type: String, default: "" }, recordingUrl: { type: String, default: "" }, sessionNote: { type: String, default: "" },
  },
  { versionKey: false },
);
if (process.env.NODE_ENV !== "production") delete mongoose.models.BookingDetails;
export const BookingDetails: Model<BookingDetailsDoc> = (mongoose.models.BookingDetails as Model<BookingDetailsDoc>) || mongoose.model<BookingDetailsDoc>("BookingDetails", detailsSchema as never);
