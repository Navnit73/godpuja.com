// Phase 3 advanced search: temples, temple poojas and Pandits in results, spelling variants, typo correction, Hindi words.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import mongoose from "mongoose";

import { connectDB } from "@/server/db";
import { Pandit } from "@/server/models/Pandit";
import { Product } from "@/server/models/Product";
import { Temple } from "@/server/models/Temple";
import { TempleService, TempleSlot } from "@/server/models/TempleService";
import { createPandit } from "@/server/services/pandits";
import { createProduct, suggestProducts } from "@/server/services/products";
import { createTemple, setTempleControls } from "@/server/services/temples";
import { createTempleService } from "@/server/services/temple-services";
import { _resetVocabulary, correctedQuery, searchServices, suggestAll } from "@/server/services/search";
import { panditInputSchema } from "@/lib/validation/pandits";
import { templeControlSchema, templeInputSchema, templeServiceInputSchema } from "@/lib/validation/temples";
import type { ProductInput } from "@/lib/validation/catalog";
import { emptySeo } from "@/lib/validation/pages";

const admin = { _id: new mongoose.Types.ObjectId(), name: "Admin", role: "admin" as const, templeIds: [] as string[] };
const MODELS = [Temple, TempleService, TempleSlot, Pandit, Product];
const prod = (name: string, slug: string): ProductInput => ({
  name, slug, sku: slug.toUpperCase().slice(0, 30), shortDescription: "", description: "", images: [{ url: "https://example.com/a.jpg", alt: name }], category: null, brand: "",
  price: 10000, salePrice: null, stock: 10, lowStockThreshold: 1, status: "active", isFeatured: false, attributes: [], variants: [],
  shipping: { weightGrams: 0, length: 0, width: 0, height: 0, freeShipping: false }, seo: { ...emptySeo },
});

describe("advanced search", () => {
  const wipe = () => Promise.all(MODELS.map((m) => (m as unknown as typeof Temple).deleteMany({})));
  beforeAll(async () => {
    await connectDB();
    if (mongoose.connection.name !== "godpuja_test") throw new Error(`Refusing to run on ${mongoose.connection.name}`);
    await Promise.all(MODELS.map((m) => (m as unknown as typeof Temple).syncIndexes()));
  });
  beforeEach(async () => {
    await wipe(); _resetVocabulary();
    const t = await createTemple(admin, templeInputSchema.parse({ name: "Siddhivinayak Temple", country: "IN", city: "Mumbai", deity: "Ganesha" }));
    await setTempleControls(admin, t.id, templeControlSchema.parse({ status: "published", bookingEnabled: true, bookingResponsibility: "Temple office", verification: { status: "verified", reviewer: "Ops", evidence: "Deed" } }));
    await createTempleService(admin, t.id, templeServiceInputSchema.parse({ name: "Ganesh Abhishek", deity: "Ganesha", price: 50100, cancellationPolicy: "Free cancellation up to a day before." }));
    await createTempleService(admin, t.id, templeServiceInputSchema.parse({ name: "Rudrabhishek", deity: "Shiva", price: 110000, cancellationPolicy: "Free cancellation up to a day before." }));
    await createTemple(admin, templeInputSchema.parse({ name: "Hidden Ganesh Mandir", country: "IN", city: "Pune", deity: "Ganesha" })); // unverified
    await createPandit(panditInputSchema.parse({ name: "Pt. Joshi", services: ["ganesh", "havan"], languages: ["Marathi"], coverage: { cities: ["Mumbai"], homeVisits: true }, verification: { status: "verified", reviewer: "Ops", evidence: "ID" } }));
  });
  afterAll(async () => { await wipe(); await mongoose.disconnect(); });

  it("finds public temples, their poojas and verified Pandits; never unverified temples", async () => {
    const r = await searchServices("ganesh");
    expect(r.temples.items.map((t) => t.name)).toEqual(["Siddhivinayak Temple"]); // matched by deity; the hidden one is not public
    expect(r.poojas.items.map((p) => p.name)).toEqual(["Ganesh Abhishek"]);
    expect(r.poojas.items[0].href).toBe("/temples/in/mumbai/siddhivinayak-temple/ganesh-abhishek");
    expect(r.pandits.items.map((p) => p.name)).toEqual(["Pt. Joshi"]);
    expect((await suggestAll("siddhi")).temples.map((t) => t.name)).toEqual(["Siddhivinayak Temple"]);
  });

  it("understands common spelling variants", async () => {
    expect((await searchServices("ganpati")).poojas.items.map((p) => p.name)).toEqual(["Ganesh Abhishek"]);
    expect((await searchServices("ganpati havan")).pandits.total).toBe(1);
  });

  it("suggests a correction from words the site uses", async () => {
    expect(await correctedQuery("rudrabishek")).toBe("rudrabhishek");
    expect(await correctedQuery("siddhivinayk temple")).toBe("siddhivinayak temple");
    expect(await correctedQuery("rudrabhishek")).toBeNull();
  });

  it("matches whole Hindi words in product search (vowel signs are part of the word)", async () => {
    await createProduct(prod("गणेश मूर्ति", "ganesh-murti-hindi"));
    await createProduct(prod("गणपति दीया", "ganpati-diya-hindi"));
    expect((await suggestProducts("गणेश")).map((p) => p.slug)).toEqual(["ganesh-murti-hindi"]);
    expect((await suggestProducts("मूर्ति")).map((p) => p.slug)).toEqual(["ganesh-murti-hindi"]);
  });
});
