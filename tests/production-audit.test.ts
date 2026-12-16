import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import robots from "@/app/robots";
import { getAuthState, resetAuthState, setAuthState } from "@/lib/auth-state";
import {
  auditThemeContrast,
  contrastRatio,
  DEFAULT_THEME,
  sanitizeTheme,
  THEME_PRESETS,
  themeToCssRule,
  themeToCssVars,
} from "@/lib/theme";
import { storeThemeSchema } from "@/lib/validation/theme";
import { emptyCategory, type ProductInput } from "@/lib/validation/catalog";
import { emptySeo } from "@/lib/validation/pages";
import { ApiError, handle, ok } from "@/server/api";
import { can } from "@/server/auth/permissions";
import { connectDB } from "@/server/db";
import { Category } from "@/server/models/Category";
import { Page } from "@/server/models/Page";
import { Product } from "@/server/models/Product";
import { Redirect } from "@/server/models/Redirect";
import { Theme } from "@/server/models/Theme";
import {
  _resetRouteCache,
  _routeCacheKeys,
  _setRouteCacheMax,
  checkPath,
  invalidateRedirectCache,
  invalidateRouteCache,
  redirectFor,
} from "@/server/route-check";
import { createCategory } from "@/server/services/categories";
import { createPage, setPublishState } from "@/server/services/pages";
import {
  adjustStock,
  countAllProducts,
  createProduct,
  findPublicProducts,
  listProducts,
} from "@/server/services/products";
import { createRedirect } from "@/server/services/redirects";
import { searchContentOverview } from "@/server/services/search";
import { findPublicTheme, getAdminTheme, updateThemeSettings } from "@/server/services/theme";

const prod = (over: Partial<ProductInput> = {}): ProductInput => ({
  name: "Brass Diya",
  slug: "brass-diya",
  sku: "BD-01",
  shortDescription: "Handcrafted temple brass diya",
  description: "",
  images: [],
  category: null,
  brand: "GodPuja",
  price: 59900,
  salePrice: 49900,
  stock: 10,
  lowStockThreshold: 5,
  status: "active",
  isFeatured: false,
  attributes: [{ name: "Material", value: "Brass" }],
  variants: [],
  shipping: { weightGrams: 250, length: 0, width: 0, height: 0, freeShipping: false },
  seo: { ...emptySeo },
  ...over,
});

describe("design system tokens, WCAG contrast & CSS injection safety", () => {
  it("every curated starter preset passes all 12 WCAG 2.1 AA contrast checks and Zod validation", () => {
    for (const preset of THEME_PRESETS) {
      const checks = auditThemeContrast(preset.theme);
      expect(checks).toHaveLength(12);
      const failing = checks.filter((c) => !c.pass);
      expect(failing, `Preset ${preset.id} contrast failures`).toEqual([]);
      expect(storeThemeSchema.safeParse(preset.theme).success, preset.id).toBe(true);
    }
  });

  it("rejects low-contrast themes with actionable per-field errors", () => {
    // White text on light yellow CTA fails 4.5:1
    const badCta = storeThemeSchema.safeParse({ ...DEFAULT_THEME, cta: "#fff4b8", ctaForeground: "#ffffff" });
    expect(badCta.success).toBe(false);
    if (!badCta.success) {
      expect(badCta.error.issues.some((i) => i.path[0] === "ctaForeground" && i.message.includes("WCAG AA"))).toBe(true);
    }

    // Light grey body text on white background fails 4.5:1
    const badBody = storeThemeSchema.safeParse({ ...DEFAULT_THEME, foreground: "#bbbbbb", background: "#ffffff" });
    expect(badBody.success).toBe(false);

    // Light darkPanel fails contrast against sandal-200 header/footer text
    const badDark = storeThemeSchema.safeParse({ ...DEFAULT_THEME, darkPanel: "#cccccc" });
    expect(badDark.success).toBe(false);

    // Low-contrast focus accent fails 3:1 UI component rule
    const badAccent = storeThemeSchema.safeParse({ ...DEFAULT_THEME, accent: "#e5e5e5" });
    expect(badAccent.success).toBe(false);
  });

  it("blocks CSS injection payloads and emits zero bytes when default visual theme is active", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 1);
    expect(themeToCssRule(DEFAULT_THEME)).toBe("");

    // Even if DB values were somehow corrupted with CSS injection strings, sanitizeTheme strips them to safe defaults
    const malicious = sanitizeTheme({
      cta: "#ffb21e; } body { display: none; } :root { --x: #000" as string,
      fontDisplay: "evil-font; background: url(javascript:alert(1))" as never,
      radiusPreset: "99px;}" as never,
    });
    expect(malicious.cta).toBe(DEFAULT_THEME.cta);
    expect(malicious.fontDisplay).toBe(DEFAULT_THEME.fontDisplay);
    expect(malicious.radiusPreset).toBe(DEFAULT_THEME.radiusPreset);
    expect(themeToCssRule(malicious)).toBe("");

    // Non-default theme produces compact CSS rule
    const crimson = THEME_PRESETS.find((p) => p.id === "temple-crimson")!.theme;
    const css = themeToCssRule(crimson);
    expect(css).toContain(":root{");
    expect(css).toContain("--cta:#9b1c1c");
    expect(css).toContain("--theme-font-display:var(--font-playfair)");
    expect(themeToCssVars(crimson)["--btn-primary-bg"]).toBe("#9b1c1c");
  });

  it("settings:write permission restricts theme customization to admin & superadmin", () => {
    expect(can("superadmin", "settings:write")).toBe(true);
    expect(can("admin", "settings:write")).toBe(true);
    expect(can("content_manager", "settings:write")).toBe(false);
    expect(can("store_manager", "settings:write")).toBe(false);
    expect(can("customer", "settings:write")).toBe(false);
  });
});

describe("API CSRF hardening, Cache-Control headers, robots & auth-state store", () => {
  it("blocks cross-site Sec-Fetch-Site and mismatched Origin on mutations while allowing same-origin", async () => {
    const handler = handle(async () => ok({ ok: true }, { headers: { "Cache-Control": "public, s-maxage=60" } }));

    // Cross-site fetch metadata blocked even without Origin header
    const crossFetch = await handler(new Request("https://godpuja.com/api/test", {
      method: "POST",
      headers: { host: "godpuja.com", "sec-fetch-site": "cross-site" },
    }));
    expect(crossFetch.status).toBe(403);

    // Mismatched Origin blocked
    const crossOrigin = await handler(new Request("https://godpuja.com/api/test", {
      method: "POST",
      headers: { host: "godpuja.com", origin: "https://evil.example" },
    }));
    expect(crossOrigin.status).toBe(403);

    // Same-origin mutation passes and returns custom headers
    const sameOrigin = await handler(new Request("https://godpuja.com/api/test", {
      method: "POST",
      headers: { host: "godpuja.com", origin: "https://godpuja.com", "sec-fetch-site": "same-origin" },
    }));
    expect(sameOrigin.status).toBe(200);
    expect(sameOrigin.headers.get("cache-control")).toBe("public, s-maxage=60");

    // Server-to-server webhook (no Origin, no Sec-Fetch-Site) passes
    const serverToServer = await handler(new Request("https://godpuja.com/api/payments/webhook", {
      method: "POST",
      headers: { host: "godpuja.com" },
    }));
    expect(serverToServer.status).toBe(200);
  });

  it("robots.ts disallows account, auth, checkout, admin and API routes", () => {
    const r = robots();
    const rules = Array.isArray(r.rules) ? r.rules[0] : r.rules;
    const disallow = Array.isArray(rules.disallow) ? rules.disallow : [];
    for (const p of ["/admin", "/api/", "/account", "/cart", "/checkout", "/login", "/register", "/forgot-password", "/reset-password", "/verify-email"]) {
      expect(disallow, `robots disallow missing ${p}`).toContain(p);
    }
  });

  it("client auth-state store defaults to unknown and transitions cleanly", () => {
    resetAuthState();
    expect(getAuthState()).toBe("unknown");
    setAuthState("out");
    expect(getAuthState()).toBe("out");
    setAuthState("in");
    expect(getAuthState()).toBe("in");
    resetAuthState();
    expect(getAuthState()).toBe("unknown");
  });
});

describe("Theme persistence, denormalized catalog flags, lean search & LRU route cache (godpuja_test)", () => {
  const wipe = () =>
    Promise.all([
      Theme.deleteMany({}),
      Product.deleteMany({}),
      Category.deleteMany({}),
      Page.deleteMany({}),
      Redirect.deleteMany({}),
    ]);

  beforeAll(async () => {
    await connectDB();
    if (mongoose.connection.name !== "godpuja_test") throw new Error("wrong db");
    await Promise.all([Theme.syncIndexes(), Product.syncIndexes(), Category.syncIndexes(), Page.syncIndexes(), Redirect.syncIndexes()]);
  });

  beforeEach(async () => {
    await wipe();
    _resetRouteCache();
  });

  afterAll(async () => {
    await wipe();
    await mongoose.disconnect();
  });

  it("Theme CRUD enforces optimistic concurrency and supports isolated future brand keys", async () => {
    const initial = await getAdminTheme();
    expect(initial.updatedAt).toBeNull();
    expect(initial.cta).toBe(DEFAULT_THEME.cta);

    const crimson = THEME_PRESETS.find((p) => p.id === "temple-crimson")!.theme;
    const saved = await updateThemeSettings({ ...crimson, baseUpdatedAt: null });
    expect(saved.updatedAt).toBeTruthy();
    expect(saved.cta).toBe("#9b1c1c");
    expect((await findPublicTheme()).cta).toBe("#9b1c1c");

    // Duplicate create-only call -> 409 CONFLICT
    const dupErr = await updateThemeSettings({ ...DEFAULT_THEME, baseUpdatedAt: null }).then(() => null, (e) => e);
    expect(dupErr).toBeInstanceOf(ApiError);
    expect((dupErr as ApiError).code).toBe("CONFLICT");

    // Update with current updatedAt succeeds; stale updatedAt -> 409
    const updated = await updateThemeSettings({ ...DEFAULT_THEME, baseUpdatedAt: saved.updatedAt });
    expect(updated.cta).toBe(DEFAULT_THEME.cta);
    const staleErr = await updateThemeSettings({ ...crimson, baseUpdatedAt: saved.updatedAt }).then(() => null, (e) => e);
    expect(staleErr).toBeInstanceOf(ApiError);
    expect((staleErr as ApiError).code).toBe("CONFLICT");

    // Multi-brand key isolation (ready for future multi-brand activation)
    const tulsi = THEME_PRESETS.find((p) => p.id === "tulsi-emerald")!.theme;
    await updateThemeSettings({ ...tulsi, baseUpdatedAt: null }, "brand-tulsi");
    expect((await findPublicTheme("main")).primary).toBe(DEFAULT_THEME.primary);
    expect((await findPublicTheme("brand-tulsi")).primary).toBe("#0f5c3a");
  });

  it("maintains denormalized inStock, isLowStock & facetTokens across create, insertMany, adjustStock & legacy fallback", async () => {
    const cat = await createCategory({ ...emptyCategory, name: "Diyas", slug: "diyas" });
    const p1 = await createProduct(prod({ category: cat.id, stock: 10, lowStockThreshold: 5 }));
    const raw1 = await Product.findById(p1.id).lean();
    expect(raw1?.inStock).toBe(true);
    expect(raw1?.isLowStock).toBe(false);
    expect(raw1?.facetTokens).toEqual(["material:brass"]);

    // adjustStock down to low stock (3 <= 5) -> isLowStock: true, inStock: true
    await adjustStock(p1.id, { delta: -7 });
    const rawLow = await Product.findById(p1.id).lean();
    expect(rawLow?.inStock).toBe(true);
    expect(rawLow?.isLowStock).toBe(true);
    expect((await listProducts({ lowStock: "1", page: 1, limit: 20 })).items.map((x) => x.id)).toContain(p1.id);

    // adjustStock to 0 -> inStock: false, still flagged low-stock (0 <= threshold 5) until replenished
    await adjustStock(p1.id, { delta: -3 });
    const rawOut = await Product.findById(p1.id).lean();
    expect(rawOut?.inStock).toBe(false);
    expect(rawOut?.isLowStock).toBe(true);

    // replenish to 20 -> inStock: true, isLowStock: false
    await adjustStock(p1.id, { set: 20 });
    const rawRestocked = await Product.findById(p1.id).lean();
    expect(rawRestocked?.inStock).toBe(true);
    expect(rawRestocked?.isLowStock).toBe(false);

    // insertMany hook populates denormalized fields automatically
    await Product.insertMany([
      {
        name: "Copper Kalash",
        slug: "copper-kalash",
        sku: "CK-01",
        price: 75000,
        effectivePrice: 75000,
        stock: 4,
        lowStockThreshold: 5,
        status: "active",
        category: new mongoose.Types.ObjectId(cat.id),
        attributes: [{ name: "Material", value: "Copper" }],
      },
    ]);
    const inserted = await Product.findOne({ slug: "copper-kalash" }).lean();
    expect(inserted?.inStock).toBe(true);
    expect(inserted?.isLowStock).toBe(true);
    expect(inserted?.facetTokens).toEqual(["material:copper"]);

    // Indexed attribute + inStock filter returns exact match
    const filtered = await findPublicProducts({
      stock: "1",
      material: "Copper",
      sort: "newest",
      page: 1,
      limit: 12,
    });
    expect(filtered.items.map((x) => x.slug)).toEqual(["copper-kalash"]);

    // Backward-compatibility fallback when legacy Atlas document lacks denormalized fields
    await Product.updateOne({ slug: "copper-kalash" }, { $unset: { inStock: "", facetTokens: "" } });
    const legacyFiltered = await findPublicProducts({
      stock: "1",
      material: "Copper",
      sort: "newest",
      page: 1,
      limit: 12,
    });
    expect(legacyFiltered.items.map((x) => x.slug)).toEqual(["copper-kalash"]);

    // countAllProducts matches exact total
    expect(await countAllProducts()).toBe(2);

    // Lean searchContentOverview returns matching published guides/posts in one parallel batch
    const pg = await createPage({
      kind: "guide",
      title: "Copper Kalash Guide",
      slug: "copper-kalash-guide",
      description: "How to purify copper",
      sections: [],
      seo: { ...emptySeo },
    });
    await setPublishState(pg.id, { action: "publish" });
    const overview = await searchContentOverview("copper");
    expect(overview.posts.map((x) => x.slug)).toContain("copper-kalash-guide");
  });

  it("route-check uses true LRU eviction and supports immediate targeted & prefix invalidation", async () => {
    const cat = await createCategory({ ...emptyCategory, name: "Kits", slug: "kits" });
    await createProduct(prod({ slug: "alpha", sku: "A1", category: cat.id }));
    await createProduct(prod({ slug: "beta", sku: "B1", category: cat.id }));
    await createProduct(prod({ slug: "gamma", sku: "G1", category: cat.id }));

    _setRouteCacheMax(2);
    expect((await checkPath("/product/alpha")).kind).toBe("ok");
    expect((await checkPath("/product/beta")).kind).toBe("ok");
    // Touch alpha so beta becomes least-recently-used
    expect((await checkPath("/product/alpha")).kind).toBe("ok");
    expect((await checkPath("/product/gamma")).kind).toBe("ok");
    expect(_routeCacheKeys()).toEqual(["p:alpha", "p:gamma"]);

    // Prefix invalidation clears categories without dropping products
    _setRouteCacheMax(100);
    expect((await checkPath("/shop/kits")).kind).toBe("ok");
    expect(_routeCacheKeys()).toContain("c:kits");
    invalidateRouteCache(["c:"]);
    expect(_routeCacheKeys()).not.toContain("c:kits");
    expect(_routeCacheKeys()).toContain("p:alpha");

    // Redirect invalidation takes effect immediately
    expect(await redirectFor("/legacy-path")).toBeNull();
    await createRedirect({ from: "/legacy-path", to: "/shop/kits" });
    expect(await redirectFor("/legacy-path")).toBeNull(); // still cached before invalidation
    invalidateRedirectCache();
    expect(await redirectFor("/legacy-path")).toBe("/shop/kits");
  });
});
