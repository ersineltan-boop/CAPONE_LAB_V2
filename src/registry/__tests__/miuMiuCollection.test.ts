import { describe, expect, it, vi } from "vitest";
import { brandEntries } from "../data/brands";
import { collectBrandByCollectorType } from "../collection/collectByType";

const { collectMiuMiu, MIU_ROOT } = vi.hoisted(() => ({
  collectMiuMiu: vi.fn(), MIU_ROOT: "https://www.miumiu.com/us/en/shoes/c/10207US",
}));
vi.mock("../../collector/miuMiu", () => ({ collectMiuMiu, MIU_ROOT }));

const entry = brandEntries.find(brand => brand.id === "miu-miu")!;
const products = Array.from({ length: 135 }, (_, i) => ({ productUrl: "https://www.miumiu.com/us/en/p/shoe/" + i }));
const catalog = {
  root: MIU_ROOT, total: 135, endTotal: 135, products, excluded: [], paginationExhausted: true, errors: [],
};

describe("MIU MIU registry routing", () => {
  it("uses one existing brand entry and the official US women's shoes collection", async () => {
    expect(brandEntries.filter(brand => brand.id === "miu-miu" || brand.brand === "MIU MIU")).toHaveLength(1);
    expect(entry).toMatchObject({
      brand: "MIU MIU", officialUrl: "https://www.miumiu.com", collectionPaths: ["/us/en/shoes/c/10207US"],
      collectorType: "CUSTOM_ADAPTER", collectionStatus: "READY_AUTOMATIC", productLimit: 360, isActive: true,
    });
    collectMiuMiu.mockResolvedValueOnce(catalog);
    const result = await collectBrandByCollectorType(entry);
    expect(result).toMatchObject({
      method: "custom-adapter", products, errors: [], collectionsCrawled: [MIU_ROOT],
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
    { root: "https://www.miumiu.com/us/en/womens/bags" },
  ])("withholds incomplete MIU MIU results %#", async change => {
    collectMiuMiu.mockResolvedValueOnce({ ...catalog, ...change });
    const result = await collectBrandByCollectorType(entry);
    expect(result.products).toEqual([]);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.paginationExhausted).toBe(false);
  });
});
