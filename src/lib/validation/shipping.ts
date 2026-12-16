import { z } from "zod";
import { isCountry } from "@/lib/address";

const money = z.number().int("Whole minor units").min(0).max(100_000_000_00);
export const shippingRateSchema = z.object({
  country: z.string().trim().toUpperCase().refine(isCountry, "Choose a country"),
  flatFee: money,
  freeOver: money.nullable().default(null),
  isActive: z.boolean().default(true),
});
export type ShippingRateInput = z.infer<typeof shippingRateSchema>;
export const updateShippingRateSchema = shippingRateSchema.safeExtend({ baseUpdatedAt: z.iso.datetime({ offset: true }) });
/** Countries a product cannot be shipped to (import rules, fragile items, restricted materials). */
export const restrictedCountriesSchema = z.array(z.string().trim().toUpperCase().refine(isCountry, "Unknown country")).max(250).default([]).transform((a) => [...new Set(a)]);
