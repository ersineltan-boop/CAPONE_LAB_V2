import { describe, expect, it, vi } from "vitest";
import { brandEntries } from "../data/brands";
import { collectBrandByCollectorType } from "../collection/collectByType";

const { collectChloe, CHLOE_ROOT } = vi.hoisted(() => ({
  collectChloe: vi.fn(), CHLOE_ROOT: "https://www.chloe.com/en-us/c/shoes",
}));
vi.mock("../../collector/chloe", () => ({ collectChloe, CHLOE_ROOT }));

const entry = brandEntries.find(brand => brand.id === "chlo")!;
const products = Array.from({ length: 135 }, (_, i) => ({ productUrl: "https://www.chloe.com/en-us/p/shoes/ballerinas/" + i }));
const catalog = {
  root: CHLOE_ROOT, total: 135, endTotal: 135, products, excluded: [], paginationExhausted: true, errors: [],
};

describe("CHLOÉ registry routing", () => {
  it("uses one existing brand entry and the official US women's shoes collection", async () => {
    expect(brandEntries.filter(brand => brand.id === "chlo" || brand.brand === "CHLOÉ")).toHaveLength(1);
    expect(entry).toMatchObject({
      brand: "CHLOÉ", officialUrl: "https://www.chloe.com", collectionPaths: ["/en-us/c/shoes"],
      collectorType: "CUSTOM_ADAPTER", collectionStatus: "READY_AUTOMATIC", productLimit: 360, isActive: true,
    });
    collectChloe.mockResolvedValueOnce(catalog);
    const result = await collectBrandByCollectorType(entry);
    expect(result).toMatchObject({
      method: "custom-adapter", products, errors: [], collectionsCrawled: [CHLOE_ROOT],
      sourceReportedProductCount: 135, rawProductUrlsDiscovered: 135, paginationExhausted: true,
    });
    expect([...result.discoveredLinks]).toEqual(products.map(product => product.productUrl));
  });

  it.each([
    { paginationExhausted: false },
    { endTotal: 134 },
    { total: 136, endTotal: 136 },
    { products: [], total: 0, endTotal: 0 },
    { products: [products[1], ...products.slice(1)] },
    { errors: ["unavailable"] },
    { excluded: [{ url: products[0].productUrl }] },
    { root: "https://www.chloe.com/en-us/c/bags" },
  ])("withholds incomplete CHLOÉ results %#", async change => {
    collectChloe.mockResolvedValueOnce({ ...catalog, ...change });
    const result = await collectBrandByCollectorType(entry);
    expect(result.products).toEqual([]);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.paginationExhausted).toBe(false);
  });
});
