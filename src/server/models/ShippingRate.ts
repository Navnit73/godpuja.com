import mongoose, { type Model } from "mongoose";

/**
 * Shipping to one destination country (PRD v1.1 §13: destination-dependent shipping). An active rate also makes the
 * country deliverable. Countries without a rate use the defaults from env (SHIPPING_FLAT_PAISE / FREE_SHIPPING_OVER_PAISE)
 * and are deliverable only if listed in SHIPPING_COUNTRIES. Amounts are minor units of the catalogue currency.
 */
export type ShippingRateDoc = {
  _id: mongoose.Types.ObjectId; country: string; flatFee: number; freeOver: number | null; isActive: boolean; createdAt: Date; updatedAt: Date;
};
const schema = new mongoose.Schema(
  {
    country: { type: String, required: true, unique: true, uppercase: true, match: /^[A-Z]{2}$/ },
    flatFee: { type: Number, required: true, min: 0, validate: Number.isInteger },
    freeOver: { type: Number, default: null, min: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);
if (process.env.NODE_ENV !== "production") delete mongoose.models.ShippingRate;
export const ShippingRate: Model<ShippingRateDoc> = (mongoose.models.ShippingRate as Model<ShippingRateDoc>) || mongoose.model<ShippingRateDoc>("ShippingRate", schema as never);
