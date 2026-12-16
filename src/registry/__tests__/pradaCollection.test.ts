import { describe, expect, it, vi } from "vitest";
import { brandEntries } from "../data/brands";
import { collectBrandByCollectorType } from "../collection/collectByType";

const { collectPrada, PRADA_ROOT } = vi.hoisted(() => ({
  collectPrada: vi.fn(), PRADA_ROOT: "https://www.prada.com/us/en/womens/shoes/c/10070US",
}));
vi.mock("../../collector/prada", () => ({ collectPrada, PRADA_ROOT }));

const entry = brandEntries.find(brand => brand.id === "prada")!;
const products = Array.from({ length: 236 }, (_, i) => ({ productUrl: "https://www.prada.com/us/en/p/shoe/" + i }));
const catalog = {
  root: PRADA_ROOT, total: 236, endTotal: 236, products, excluded: [], paginationExhausted: true, errors: [],
};

describe("PRADA registry routing", () => {
  it("uses one existing brand entry and the official US women's shoes collection", async () => {
    expect(brandEntries.filter(brand => brand.id === "prada" || brand.brand === "PRADA")).toHaveLength(1);
    expect(entry).toMatchObject({
      brand: "PRADA", officialUrl: "https://www.prada.com", collectionPaths: ["/us/en/womens/shoes/c/10070US"],
      collectorType: "CUSTOM_ADAPTER", collectionStatus: "READY_AUTOMATIC", productLimit: 320, isActive: true,
    });
    collectPrada.mockResolvedValueOnce(catalog);
    const result = await collectBrandByCollectorType(entry);
    expect(result).toMatchObject({
      method: "custom-adapter", products, errors: [], collectionsCrawled: [PRADA_ROOT],
      sourceReportedProductCount: 236, rawProductUrlsDiscovered: 236, paginationExhausted: true,
    });
    expect([...result.discoveredLinks]).toEqual(products.map(product => product.productUrl));
  });

  it.each([
    { paginationExhausted: false },
    { endTotal: 235 },
    { total: 237, endTotal: 237 },
    { products: [], total: 0, endTotal: 0 },
    { products: [products[1], ...products.slice(1)] },
    { errors: ["unavailable"] },
    { excluded: [{ url: products[0].productUrl }] },
    { root: "https://www.prada.com/us/en/womens/bags" },
  ])("withholds incomplete PRADA results %#", async change => {
    collectPrada.mockResolvedValueOnce({ ...catalog, ...change });
    const result = await collectBrandByCollectorType(entry);
    expect(result.products).toEqual([]);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.paginationExhausted).toBe(false);
  });
});
