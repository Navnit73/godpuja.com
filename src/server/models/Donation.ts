import mongoose, { type Model } from "mongoose";

type Actor = { id: mongoose.Types.ObjectId | null; name: string };

/**
 * Legal recipient of donations (PRD v1.1 §7). Payment goes straight to the recipient's own account through the
 * arrangement recorded here: GodPuja never pools or holds the funds (decision 12: direct recipient arrangement).
 */
export type DonationRecipientDoc = {
  _id: mongoose.Types.ObjectId; legalName: string; displayName: string; temple: mongoose.Types.ObjectId | null; registrationId: string;
  verification: { status: "unverified" | "verified" | "suspended"; evidence: string; reviewer: string; reviewedAt: Date | null };
  payment: { method: "upi" | "bank" | "link"; upiId: string; bankDetails: string; paymentUrl: string; instructions: string };
  receiptIssuer: string;
  /** Shown only when confirmed for this recipient (PRD §7: never imply tax deductibility otherwise). */
  taxDeductible: { confirmed: boolean; note: string };
  platformFeeBps: number; isActive: boolean; createdAt: Date; updatedAt: Date;
};
const str = { type: String, default: "" };
const recipientSchema = new mongoose.Schema(
  {
    legalName: { type: String, required: true }, displayName: str, temple: { type: mongoose.Schema.Types.ObjectId, ref: "Temple", default: null }, registrationId: str,
    verification: { status: { type: String, enum: ["unverified", "verified", "suspended"], default: "unverified" }, evidence: str, reviewer: str, reviewedAt: { type: Date, default: null } },
    payment: { method: { type: String, enum: ["upi", "bank", "link"], default: "upi" }, upiId: str, bankDetails: str, paymentUrl: str, instructions: str },
    receiptIssuer: str, taxDeductible: { confirmed: { type: Boolean, default: false }, note: str },
    platformFeeBps: { type: Number, default: 0, min: 0, max: 10_000 }, isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);
recipientSchema.index({ temple: 1 });
if (process.env.NODE_ENV !== "production") delete mongoose.models.DonationRecipient;
export const DonationRecipient: Model<DonationRecipientDoc> = (mongoose.models.DonationRecipient as Model<DonationRecipientDoc>) || mongoose.model<DonationRecipientDoc>("DonationRecipient", recipientSchema as never);

/** A purpose people donate to, e.g. "Annadanam" or "General donation" for one recipient. */
export type CampaignDoc = {
  _id: mongoose.Types.ObjectId; recipient: mongoose.Types.ObjectId; title: string; slug: string; purpose: string; image: string;
  goal: number | null; presetAmounts: number[]; minAmount: number; currency: string; startsAt: Date | null; endsAt: Date | null; isActive: boolean; createdAt: Date; updatedAt: Date;
};
const campaignSchema = new mongoose.Schema(
  {
    recipient: { type: mongoose.Schema.Types.ObjectId, ref: "DonationRecipient", required: true },
    title: { type: String, required: true }, slug: { type: String, required: true, unique: true }, purpose: str, image: str,
    goal: { type: Number, default: null }, presetAmounts: { type: [Number], default: [] }, minAmount: { type: Number, default: 100 }, currency: { type: String, default: "INR" },
    startsAt: { type: Date, default: null }, endsAt: { type: Date, default: null }, isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);
campaignSchema.index({ isActive: 1, createdAt: -1 });
if (process.env.NODE_ENV !== "production") delete mongoose.models.Campaign;
export const Campaign: Model<CampaignDoc> = (mongoose.models.Campaign as Model<CampaignDoc>) || mongoose.model<CampaignDoc>("Campaign", campaignSchema as never);

export const DONATION_STATUSES = ["pledged", "received", "not_received", "refunded"] as const;
export type DonationStatus = (typeof DONATION_STATUSES)[number];

/**
 * One donation (PRD §7 steps 6–7). Amounts are fixed at creation (gross, fee, net); staff only move the status when the
 * recipient confirms the money arrived (reconciliation), never edit the amounts. Refunds are recorded as a status with
 * its own history row.
 */
export type DonationDoc = {
  _id: mongoose.Types.ObjectId; reference: string; recipient: mongoose.Types.ObjectId; campaign: mongoose.Types.ObjectId;
  recipientName: string; campaignTitle: string;
  user: mongoose.Types.ObjectId; donor: { name: string; email: string; phone: string };
  amount: number; fee: number; net: number; currency: string; dedication: string; message: string;
  donorReference: string; receiptNumber: string; status: DonationStatus; receivedAt: Date | null;
  history: { to: DonationStatus; note: string; by: Actor; at: Date }[];
  createdAt: Date; updatedAt: Date;
};
const actor = { id: { type: mongoose.Schema.Types.ObjectId, default: null }, name: { type: String, required: true } };
const donationSchema = new mongoose.Schema(
  {
    reference: { type: String, required: true, unique: true },
    recipient: { type: mongoose.Schema.Types.ObjectId, required: true }, campaign: { type: mongoose.Schema.Types.ObjectId, required: true },
    recipientName: { type: String, required: true }, campaignTitle: { type: String, required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }, donor: { name: String, email: String, phone: String },
    amount: { type: Number, required: true, min: 1 }, fee: { type: Number, required: true, min: 0 }, net: { type: Number, required: true, min: 0 }, currency: { type: String, required: true },
    dedication: str, message: str, donorReference: str, receiptNumber: str,
    status: { type: String, enum: DONATION_STATUSES, default: "pledged" }, receivedAt: { type: Date, default: null },
    history: { type: [{ to: String, note: String, by: actor, at: Date, _id: false }], default: [] },
  },
  { timestamps: true },
);
donationSchema.index({ user: 1, createdAt: -1 });
donationSchema.index({ recipient: 1, createdAt: -1 });
donationSchema.index({ status: 1, createdAt: -1 });
donationSchema.index({ createdAt: -1 });
donationSchema.index({ campaign: 1, status: 1 });
if (process.env.NODE_ENV !== "production") delete mongoose.models.Donation;
export const Donation: Model<DonationDoc> = (mongoose.models.Donation as Model<DonationDoc>) || mongoose.model<DonationDoc>("Donation", donationSchema as never);
