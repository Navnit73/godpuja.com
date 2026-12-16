import { beforeEach, describe, expect, it, vi } from "vitest";

const { revalidateTagMock } = vi.hoisted(() => ({
  revalidateTagMock: vi.fn(),
}));

vi.mock("next/cache", () => ({
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
  revalidateTag: revalidateTagMock,
}));

import {
  invalidateCategories,
  invalidateProductReviews,
  invalidateProducts,
  invalidateProductsStock,
} from "@/server/public/catalog";
import { invalidateDevotional } from "@/server/public/devotional";
import { invalidatePages } from "@/server/public/pages";
import { invalidateTheme } from "@/server/public/theme";
import { invalidateVidhi } from "@/server/public/vidhi";

describe("granular cache tag invalidation", () => {
  beforeEach(() => {
    revalidateTagMock.mockClear();
  });

  it("invalidateProducts expires only edited product slugs, product-list, and sitemap (never unrelated PDPs)", () => {
    invalidateProducts("brass-diya", "brass-diya", "puja-thali", undefined);
    expect(revalidateTagMock).toHaveBeenCalledWith("product-list", { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledWith("sitemap", { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledWith("product:brass-diya", { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledWith("product:puja-thali", { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledTimes(4);
  });

  it("invalidateProductsStock uses SWR for listings and immediate expire only for purchased PDPs", () => {
    invalidateProductsStock("brass-diya");
    expect(revalidateTagMock).toHaveBeenCalledWith("product-list", "max");
    expect(revalidateTagMock).toHaveBeenCalledWith("product:brass-diya", { expire: 0 });
    expect(revalidateTagMock).not.toHaveBeenCalledWith("sitemap", expect.anything());
  });

  it("invalidateProductReviews refreshes only the target product reviews + rating and SWR-refreshes listings", () => {
    invalidateProductReviews("brass-diya");
    expect(revalidateTagMock).toHaveBeenCalledWith("product-list", "max");
    expect(revalidateTagMock).toHaveBeenCalledWith("reviews:brass-diya", { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledWith("product:brass-diya", { expire: 0 });
  });

  it("invalidateCategories expires categories + product-list and SWR-refreshes sitemap", () => {
    invalidateCategories();
    expect(revalidateTagMock).toHaveBeenCalledWith("categories", { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledWith("product-list", { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledWith("sitemap", "max");
  });

  it("invalidatePages targets only edited page slugs plus list, sitemap, menus and footer", () => {
    invalidatePages("about-us");
    expect(revalidateTagMock).toHaveBeenCalledWith("page-list", { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledWith("sitemap", { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledWith("page:about-us", { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledWith("nav", { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledWith("footer", { expire: 0 });
  });

  it("invalidateVidhi supports slug-level immediate invalidation and empty-slug SWR ref refresh", () => {
    invalidateVidhi("ganesh-puja");
    expect(revalidateTagMock).toHaveBeenCalledWith("vidhi:ganesh-puja", { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledWith("vidhi-list", { expire: 0 });
    expect(revalidateTagMock).not.toHaveBeenCalledWith("vidhi-refs", "max");

    revalidateTagMock.mockClear();
    invalidateVidhi();
    expect(revalidateTagMock).toHaveBeenCalledWith("vidhi-refs", "max");
    expect(revalidateTagMock).toHaveBeenCalledWith("vidhi-list", { expire: 0 });
  });

  it("invalidateDevotional expires only target devotional slug plus list, sitemap and menus", () => {
    invalidateDevotional("ganesh-aarti");
    expect(revalidateTagMock).toHaveBeenCalledWith("devotional:ganesh-aarti", { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledWith("devotional-list", { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledWith("sitemap", { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledWith("nav", { expire: 0 });
  });

  it("invalidateTheme isolates per-key theme tags while refreshing global theme tag", () => {
    invalidateTheme();
    expect(revalidateTagMock).toHaveBeenCalledWith("theme", { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledWith("theme:main", { expire: 0 });

    revalidateTagMock.mockClear();
    invalidateTheme("brand-b");
    expect(revalidateTagMock).toHaveBeenCalledWith("theme", { expire: 0 });
    expect(revalidateTagMock).toHaveBeenCalledWith("theme:brand-b", { expire: 0 });
    expect(revalidateTagMock).not.toHaveBeenCalledWith("theme:main", expect.anything());
  });
});
