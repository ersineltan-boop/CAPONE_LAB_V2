import { describe, expect, it, vi } from "vitest";
import { brandEntries } from "../data/brands";
import { collectBrandByCollectorType } from "../collection/collectByType";

const { collectLabucq } = vi.hoisted(() => ({ collectLabucq: vi.fn() }));
vi.mock("../../collector/labucq", () => ({
  collectLabucq, LABUCQ_ROOT: "https://labucq.com/collections/shop-all-1",
}));

const entry = brandEntries.find(brand => brand.id === "labucq")!;
const products = Array.from({ length: 83 }, (_, i) => ({ productUrl: "https://labucq.com/products/test-shoe-" + i }));
const excluded = Array.from({ length: 36 }, (_, i) => ({ url: "https://labucq.com/products/test-belt-" + i, reason: "belt" }));
const catalog = {
  root: "https://labucq.com/collections/shop-all-1", total: 119, endTotal: 119, products, excluded,
  paginationExhausted: true, errors: [],
};

describe("LABUCQ registry routing", () => {
  it("counts only footwear toward coverage while preserving the mixed collection total", async () => {
    expect(entry).toMatchObject({
      brand: "LABUCQ", country: "ABD", officialUrl: "https://labucq.com",
      collectionPaths: ["/collections/shop-all-1"], collectorType: "CUSTOM_ADAPTER",
      collectionStatus: "READY_AUTOMATIC", productLimit: 600, isActive: true,
    });
    collectLabucq.mockResolvedValueOnce(catalog);
    const result = await collectBrandByCollectorType(entry);
    expect(result).toMatchObject({
      method: "custom-adapter", products, errors: [], collectionsCrawled: [catalog.root],
      sourceReportedProductCount: 83, rawProductUrlsDiscovered: 119, excludedOutOfScopeCount: 36,
      paginationExhausted: true,
    });
    expect([...result.discoveredLinks]).toEqual(products.map(product => product.productUrl));
  });

  it.each([
    { paginationExhausted: false },
    { endTotal: 118 },
    { total: 120, endTotal: 120 },
    { total: 36, endTotal: 36, products: [] },
    { errors: ["unavailable"] },
    { root: "https://labucq.com/collections/other" },
    { products: [products[1], ...products.slice(1)] },
    { excluded: [{ url: products[0].productUrl, reason: "belt" }, ...excluded.slice(1)] },
    { excluded: [{ ...excluded[0], reason: " " }, ...excluded.slice(1)] },
  ])("rejects an unreconciled LABUCQ result %#", async change => {
    collectLabucq.mockResolvedValueOnce({ ...catalog, ...change });
    const result = await collectBrandByCollectorType(entry);
    expect(result.products).toEqual([]);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.paginationExhausted).toBe(false);
  });
});
