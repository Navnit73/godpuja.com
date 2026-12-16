import mongoose from "mongoose";
import { ApiError } from "../api";
import { connectDB } from "../db";
import { env } from "../env";
import { ShippingRate, type ShippingRateDoc } from "../models/ShippingRate";
import { dupKey, isId } from "../utils";
import { countryName } from "@/lib/address";
import type { ShippingRateInput } from "@/lib/validation/shipping";

export type ShippingTerms = { flat: number; freeOver: number | null };
export const defaultShipping = (): ShippingTerms => ({ flat: env().SHIPPING_FLAT_PAISE, freeOver: env().FREE_SHIPPING_OVER_PAISE });

/** Shipping for a destination: its active rate, else the defaults. */
export async function shippingTermsFor(country: string | undefined, session?: mongoose.ClientSession): Promise<ShippingTerms> {
  if (!country) return defaultShipping();
  await connectDB();
  const r = await ShippingRate.findOne({ country: country.toUpperCase(), isActive: true }).session(session ?? null).lean();
  return r ? { flat: r.flatFee, freeOver: r.freeOver ?? null } : defaultShipping();
}

/** Countries we deliver to: SHIPPING_COUNTRIES plus every country with an active rate, sorted by name. */
export async function deliverableCountries(): Promise<string[]> {
  await connectDB();
  const rated = await ShippingRate.find({ isActive: true }).select("country").lean();
  return [...new Set([...env().SHIPPING_COUNTRIES, ...rated.map((r) => r.country)])].sort((a, b) => (countryName(a) ?? a).localeCompare(countryName(b) ?? b));
}

export async function assertDeliverable(country: string, session?: mongoose.ClientSession) {
  if (env().SHIPPING_COUNTRIES.includes(country)) return;
  await connectDB();
  if (await ShippingRate.exists({ country, isActive: true }).session(session ?? null)) return;
  const name = countryName(country) ?? country;
  throw new ApiError("VALIDATION_ERROR", `We do not deliver to ${name} yet.`, { "shippingAddress.country": `We do not deliver to ${name} yet` });
}

// ---------- admin ----------
export type AdminShippingRate = ShippingRateInput & { id: string; updatedAt: string };
const toAdmin = (r: ShippingRateDoc): AdminShippingRate => ({ id: String(r._id), country: r.country, flatFee: r.flatFee, freeOver: r.freeOver ?? null, isActive: r.isActive, updatedAt: r.updatedAt.toISOString() });

export async function listShippingRates() {
  await connectDB();
  return (await ShippingRate.find().sort({ country: 1 }).lean()).map(toAdmin);
}
export async function createShippingRate(input: ShippingRateInput) {
  await connectDB();
  try { return toAdmin((await ShippingRate.create(input)).toObject() as ShippingRateDoc); }
  catch (e) { if (dupKey(e)) throw new ApiError("CONFLICT", "This country already has a shipping rate. Edit it instead.", { country: "Already has a rate" }); throw e; }
}
/** The country is fixed once created (like tax rules). Optimistic concurrency on updatedAt. */
export async function updateShippingRate(id: string, input: ShippingRateInput & { baseUpdatedAt: string }) {
  if (!isId(id)) throw new ApiError("NOT_FOUND", "Shipping rate not found");
  await connectDB();
  const { baseUpdatedAt, country, ...rest } = input;
  const res = await ShippingRate.findOneAndUpdate({ _id: id, country, updatedAt: new Date(baseUpdatedAt) }, { $set: rest }, { returnDocument: "after" }).lean();
  if (res) return toAdmin(res);
  const cur = await ShippingRate.findById(id).select("country").lean();
  if (!cur) throw new ApiError("NOT_FOUND", "Shipping rate not found");
  if (cur.country !== country) throw new ApiError("VALIDATION_ERROR", "The country cannot be changed. Create a new rate instead.", { country: "Cannot be changed" });
  throw new ApiError("CONFLICT", "This rate was changed by someone else. Reload and try again.");
}
/** Past orders keep their own shipping amount, so a rate can be deleted at any time. */
export async function deleteShippingRate(id: string) {
  if (!isId(id)) throw new ApiError("NOT_FOUND", "Shipping rate not found");
  await connectDB();
  if ((await ShippingRate.deleteOne({ _id: id })).deletedCount === 0) throw new ApiError("NOT_FOUND", "Shipping rate not found");
}
