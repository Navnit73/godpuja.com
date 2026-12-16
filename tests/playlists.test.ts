// Phase 3 — favourites, playlists (with sharing) and "recommended for you".
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import mongoose from "mongoose";

import { connectDB } from "@/server/db";
import { ApiError } from "@/server/api";
import { Devotional } from "@/server/models/Devotional";
import { DevotionalFavorite, Playlist } from "@/server/models/Playlist";
import { Product } from "@/server/models/Product";
import { WishlistItem } from "@/server/models/WishlistItem";
import { createDevotional, setDevotionalPublishState } from "@/server/services/devotional";
import { createProduct } from "@/server/services/products";
import { addToWishlist } from "@/server/services/wishlist";
import {
  addFavorite, addToPlaylist, createPlaylist, deletePlaylist, favoriteIds, findSharedPlaylist, getMyPlaylist, listFavorites, listMyPlaylists, PLAYLIST_ITEMS_MAX,
  recommendedDevotionals, removeFavorite, updatePlaylist,
} from "@/server/services/playlists";
import { recommendedProducts } from "@/server/services/recommendations";
import { devotionalInputSchema, emptyDevotional, type DevotionalInput } from "@/lib/validation/devotional";
import type { ProductInput } from "@/lib/validation/catalog";
import { emptySeo } from "@/lib/validation/pages";

const fails = async (p: Promise<unknown>, code: string) => {
  const err = await p.then(() => null, (e) => e);
  expect(err).toBeInstanceOf(ApiError);
  expect((err as ApiError).code).toBe(code);
};
const REVIEWED = { reviewer: "Pt. Sharma", reviewedAt: "2026-11-01T00:00:00+05:30" };
const rights = { source: "Recorded for GodPuja", licence: "original", reference: "", expiresAt: "", withdrawn: false };
async function item(slug: string, over: Partial<DevotionalInput> = {}, live = true) {
  const d = await createDevotional(devotionalInputSchema.parse({ ...emptyDevotional, title: slug, slug, type: "aarti", deity: "Ganesha", language: "hindi", lyrics: "जय गणेश", ...REVIEWED, ...over }));
  if (live) await setDevotionalPublishState(d.id, { action: "publish" });
  return d.id;
}
const prod = (n: string, over: Partial<ProductInput> = {}): ProductInput => ({
  name: n, slug: n, sku: n.toUpperCase(), shortDescription: "", description: "", images: [{ url: "https://example.com/a.jpg", alt: n }], category: null, brand: "",
  price: 10000, salePrice: null, stock: 10, lowStockThreshold: 1, status: "active", isFeatured: false, attributes: [], variants: [],
  shipping: { weightGrams: 0, length: 0, width: 0, height: 0, freeShipping: false }, seo: { ...emptySeo }, ...over,
});
const me = String(new mongoose.Types.ObjectId());
const other = String(new mongoose.Types.ObjectId());
const MODELS = [Devotional, DevotionalFavorite, Playlist, Product, WishlistItem];

describe("favourites, playlists and recommendations", () => {
  const wipe = () => Promise.all(MODELS.map((m) => (m as unknown as typeof Playlist).deleteMany({})));
  beforeAll(async () => {
    await connectDB();
    if (mongoose.connection.name !== "godpuja_test") throw new Error(`Refusing to run on ${mongoose.connection.name}`);
    await Promise.all(MODELS.map((m) => (m as unknown as typeof Playlist).syncIndexes()));
  });
  beforeEach(wipe);
  afterAll(async () => { await wipe(); await mongoose.disconnect(); });

  it("favourites: only published items, idempotent, private to each customer", async () => {
    const a = await item("ganesh-aarti");
    const draft = await item("draft-aarti", {}, false);
    expect(await addFavorite(me, a)).toEqual({ added: true });
    expect(await addFavorite(me, a)).toEqual({ added: false });
    await fails(addFavorite(me, draft), "NOT_FOUND");
    expect(await favoriteIds(me)).toEqual([a]);
    expect(await favoriteIds(other)).toEqual([]);
    expect((await removeFavorite(me, a)).removed).toBe(true);
    expect(await listFavorites(me)).toEqual([]);
  });

  it("playlists keep order, only play licensed audio, and only the owner can change them", async () => {
    const withAudio = await item("lakshmi-aarti", { audioUrl: "https://cdn.example.com/l.mp3", rights } as never);
    const expired = await item("shiv-aarti", { audioUrl: "https://cdn.example.com/s.mp3", rights: { ...rights, expiresAt: "2020-01-01T00:00:00+05:30" } } as never);
    const lyricsOnly = await item("hanuman-aarti");
    const p = await createPlaylist(me, "Evening", withAudio);
    await addToPlaylist(me, p.id, expired);
    await addToPlaylist(me, p.id, lyricsOnly);
    expect(await addToPlaylist(me, p.id, lyricsOnly)).toEqual({ added: false }); // no duplicates
    await fails(addToPlaylist(other, p.id, lyricsOnly), "NOT_FOUND");
    await fails(getMyPlaylist(other, p.id), "NOT_FOUND");

    let view = await getMyPlaylist(me, p.id);
    expect(view.tracks.map((t) => t.slug)).toEqual(["lakshmi-aarti", "shiv-aarti", "hanuman-aarti"]);
    expect(view.tracks.map((t) => !!t.audio)).toEqual([true, false, false]); // expired rights never play

    await updatePlaylist(me, p.id, { items: [lyricsOnly, withAudio] }); // reorder + remove
    view = await getMyPlaylist(me, p.id);
    expect(view.tracks.map((t) => t.slug)).toEqual(["hanuman-aarti", "lakshmi-aarti"]);
    await fails(updatePlaylist(me, p.id, { items: [lyricsOnly, String(new mongoose.Types.ObjectId())] }), "VALIDATION_ERROR"); // cannot smuggle new items in
  });

  it("sharing makes a link that shows the playlist without its owner; switching it off kills the link", async () => {
    const a = await item("ganesh-aarti");
    const p = await createPlaylist(me, "Morning", a);
    expect(p.shareToken).toBeNull();
    const on = await updatePlaylist(me, p.id, { shared: true });
    const shared = await findSharedPlaylist(on.shareToken!);
    expect(shared).toEqual({ name: "Morning", tracks: [expect.objectContaining({ slug: "ganesh-aarti" })] });
    expect(JSON.stringify(shared)).not.toContain(me);
    await updatePlaylist(me, p.id, { shared: false });
    expect(await findSharedPlaylist(on.shareToken!)).toBeNull();
    await deletePlaylist(me, p.id);
    expect(await listMyPlaylists(me)).toEqual([]);
  });

  it("a playlist cannot grow past its limit", async () => {
    const a = await item("ganesh-aarti");
    const b = await item("lakshmi-aarti");
    const p = await createPlaylist(me, "Full", a);
    await Playlist.updateOne({ _id: p.id }, { $set: { items: Array.from({ length: PLAYLIST_ITEMS_MAX }, () => new mongoose.Types.ObjectId()) } });
    await fails(addToPlaylist(me, p.id, b), "CONFLICT");
  });

  it("recommends related products and aartis from what the customer saved or viewed, never what they have", async () => {
    const deity = [{ name: "Deity", value: "Ganesha" }];
    const saved = await createProduct(prod("ganesh-idol", { attributes: deity }));
    const related = await createProduct(prod("ganesh-diya", { attributes: deity }));
    await createProduct(prod("unrelated-bell"));
    await addToWishlist(me, saved.id);
    const r = await recommendedProducts({ userId: me });
    expect(r.products.map((p) => p.slug)).toEqual(["ganesh-diya"]);
    expect(r.deities).toEqual(["ganesha"]);
    // a guest gets the same from recently viewed slugs only
    expect((await recommendedProducts({ recentSlugs: ["ganesh-idol"] })).products.map((p) => p.slug)).toEqual(["ganesh-diya"]);
    expect((await recommendedProducts({})).products).toEqual([]); // nothing to go on: no filler
    expect(related.id).toBeTruthy();

    const fav = await item("ganesh-aarti");
    await item("ganesh-chalisa", { type: "chalisa" });
    await item("durga-aarti", { deity: "Durga" });
    await addFavorite(me, fav);
    expect((await recommendedDevotionals(me)).map((d) => d.slug)).toEqual(["ganesh-chalisa"]);
  });
});
