// Phase 3 — shipping by country: per-country rates, deliverable countries, product restrictions.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import mongoose from "mongoose";

import { connectDB } from "@/server/db";
import { ApiError } from "@/server/api";
import { Counter } from "@/server/models/Counter";
import { Order } from "@/server/models/Order";
import { Product } from "@/server/models/Product";
import { ShippingRate } from "@/server/models/ShippingRate";
import { computePricing, validateCart } from "@/server/services/cart";
import { placeOrder } from "@/server/services/orders";
import { createProduct, getProduct } from "@/server/services/products";
import { createShippingRate, deliverableCountries, shippingTermsFor, updateShippingRate } from "@/server/services/shipping";
import { flushNotifications } from "@/server/services/notifications";
import { checkoutSchema } from "@/lib/validation/orders";
import { shippingRateSchema } from "@/lib/validation/shipping";
import type { ProductInput } from "@/lib/validation/catalog";
import { emptySeo } from "@/lib/validation/pages";

const fails = async (p: Promise<unknown>, code: string) => {
  const err = await p.then(() => null, (e) => e);
  expect(err).toBeInstanceOf(ApiError);
  expect((err as ApiError).code).toBe(code);
  return err as ApiError;
};
const prod = (slug: string, over: Partial<ProductInput["shipping"]> = {}): ProductInput => ({
  name: slug, slug, sku: slug.toUpperCase(), shortDescription: "", description: "", images: [{ url: "https://example.com/a.jpg", alt: slug }], category: null, brand: "",
  price: 200_000, salePrice: null, stock: 10, lowStockThreshold: 1, status: "active", isFeatured: false, attributes: [], variants: [],
  shipping: { weightGrams: 0, length: 0, width: 0, height: 0, freeShipping: false, ...over }, seo: { ...emptySeo },
});
const US = { name: "Asha Rao", line1: "1 Main St", city: "Edison", state: "NJ", postalCode: "08817", country: "US" };
let k = 0;
const order = (productId: string, shippingAddress = US) => placeOrder(checkoutSchema.parse({
  items: [{ productId, qty: 1 }], email: "asha@example.com", phone: "+1 732 555 0100", shippingAddress, billingSameAsShipping: true, paymentMethod: "cod",
}), `ship-${Date.now()}-${++k}`);

describe("shipping pricing (pure)", () => {
  const line = (n: number, free = false) => ({ lineTotal: n, freeShipping: free, available: true });
  it("uses the destination's flat fee and free-over amount", () => {
    expect(computePricing([line(10_000)], { flat: 150_000, freeOver: 1_000_000 }).shipping).toBe(150_000);
    expect(computePricing([line(1_000_000)], { flat: 150_000, freeOver: 1_000_000 }).shipping).toBe(0);
  });
  it("a rate with no free-over amount is never free by value; free-shipping items still are", () => {
    expect(computePricing([line(99_999_999)], { flat: 150_000, freeOver: null }).shipping).toBe(150_000);
    expect(computePricing([line(10_000, true)], { flat: 150_000, freeOver: null }).shipping).toBe(0);
  });
});

describe("shipping by country", () => {
  const MODELS = [Order, Product, ShippingRate, Counter];
  const wipe = () => Promise.all(MODELS.map((m) => (m as unknown as typeof Order).deleteMany({})));
  beforeAll(async () => {
    await connectDB();
    if (mongoose.connection.name !== "godpuja_test") throw new Error(`Refusing to run on ${mongoose.connection.name}`);
    await Promise.all(MODELS.map((m) => (m as unknown as typeof Order).syncIndexes()));
  });
  beforeEach(async () => { await flushNotifications(); await wipe(); });
  afterAll(async () => { await flushNotifications(); await wipe(); await mongoose.disconnect(); });

  it("an active rate opens a country and sets its price; switching it off closes it again", async () => {
    const p = await createProduct(prod("brass-diya"));
    await fails(order(p.id), "VALIDATION_ERROR"); // not in SHIPPING_COUNTRIES and no rate yet
    const rate = await createShippingRate(shippingRateSchema.parse({ country: "US", flatFee: 150_000, freeOver: null }));
    expect(await deliverableCountries()).toContain("US");
    const o = await order(p.id);
    expect((await Order.findById(o.orderId).lean())!.pricing.shipping).toBe(150_000);
    await updateShippingRate(rate.id, { ...shippingRateSchema.parse({ country: "US", flatFee: 150_000, isActive: false }), baseUpdatedAt: rate.updatedAt });
    expect(await deliverableCountries()).not.toContain("US");
    await fails(order(p.id), "VALIDATION_ERROR");
    expect(await shippingTermsFor("IN")).toMatchObject({ flat: expect.any(Number) }); // defaults for unrated countries
  });

  it("a product that cannot go to a country is flagged in the cart and refused at checkout", async () => {
    await createShippingRate(shippingRateSchema.parse({ country: "US", flatFee: 150_000 }));
    const p = await createProduct(prod("sandalwood-oil", { restrictedCountries: ["us"] }));
    expect((await getProduct(p.id)).shipping.restrictedCountries).toEqual(["US"]); // kept for the editor
    const cart = await validateCart([{ productId: p.id, qty: 1 }], { country: "US" });
    expect(cart.items[0].available).toBe(false);
    expect(cart.issues[0].message).toBe("This item can't be delivered to United States.");
    expect((await validateCart([{ productId: p.id, qty: 1 }], { country: "IN" })).items[0].available).toBe(true);
    await fails(order(p.id), "CONFLICT");
    expect((await Product.findById(p.id).lean())!.stock).toBe(10); // nothing taken
  });

  it("one rate per country, and its country cannot be changed", async () => {
    const r = await createShippingRate(shippingRateSchema.parse({ country: "GB", flatFee: 90_000 }));
    await fails(createShippingRate(shippingRateSchema.parse({ country: "GB", flatFee: 1 })), "CONFLICT");
    await fails(updateShippingRate(r.id, { ...shippingRateSchema.parse({ country: "FR", flatFee: 1 }), baseUpdatedAt: r.updatedAt }), "VALIDATION_ERROR");
  });
});
