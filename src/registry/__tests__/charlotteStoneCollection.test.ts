import { describe, expect, it, vi } from "vitest";
import { brandEntries } from "../data/brands";
import { collectBrandByCollectorType } from "../collection/collectByType";

const { collectCharlotteStone, CHARLOTTE_STONE_ROOT, verifyCharlotteStonePdp } = vi.hoisted(() => ({
  collectCharlotteStone: vi.fn(), verifyCharlotteStonePdp: vi.fn(async()=>({})), CHARLOTTE_STONE_ROOT: "https://charlotte-stone.com/collections/all-shoes",
}));
vi.mock("../../collector/charlotteStone", () => ({ collectCharlotteStone, CHARLOTTE_STONE_ROOT }));

vi.mock("../../collector/charlotteStoneVerification", () => ({ verifyCharlotteStonePdp }));

const entry = brandEntries.find(brand => brand.id === "charlotte-stone")!;
const products = Array.from({ length: 135 }, (_, i) => ({ productUrl: "https://charlotte-stone.com/products/sample-" + i }));
const catalog = {
  root: CHARLOTTE_STONE_ROOT, total: 135, endTotal: 135, products, excluded: [], paginationExhausted: true, errors: [],
};

describe("CHARLOTTE STONE registry routing", () => {
  it("uses one existing brand entry and the official US women's shoes collection", async () => {
    expect(brandEntries.filter(brand => brand.id === "charlotte-stone" || brand.brand === "CHARLOTTE STONE")).toHaveLength(1);
    expect(entry).toMatchObject({
      brand: "CHARLOTTE STONE", officialUrl: "https://charlotte-stone.com", collectionPaths: ["/collections/all-shoes"],
      collectorType: "CUSTOM_ADAPTER", collectionStatus: "READY_AUTOMATIC", productLimit: 576, isActive: true,
    });
    collectCharlotteStone.mockResolvedValueOnce(catalog);
    const result = await collectBrandByCollectorType(entry);
    expect(result).toMatchObject({
      method: "custom-adapter", products, errors: [], collectionsCrawled: [CHARLOTTE_STONE_ROOT],
      sourceReportedProductCount: 135, rawProductUrlsDiscovered: 135, paginationExhausted: true,
    });
    expect(verifyCharlotteStonePdp).toHaveBeenCalledWith(catalog);
    expect([...result.discoveredLinks]).toEqual(products.map(product => product.productUrl));
  });

  it("withholds data if PDP/gallery verification fails",async()=>{
    collectCharlotteStone.mockResolvedValueOnce(catalog);
    verifyCharlotteStonePdp.mockRejectedValueOnce(new Error("PDP/Gallery failure"));
    const result=await collectBrandByCollectorType(entry);
    expect(result.products).toEqual([]);expect(result.errors).toContain("PDP/Gallery failure");
  });
  it.each([
    { paginationExhausted: false },
    { endTotal: 134 },
    { total: 136, endTotal: 136 },
    { products: [], total: 0, endTotal: 0 },
    { products: [products[1], ...products.slice(1)] },
    { errors: ["unavailable"] },
    { excluded: [{ url: products[0].productUrl }] },
    { root: "https://charlotte-stone.com/en-us/c/bags" },
  ])("withholds incomplete CHARLOTTE STONE results %#", async change => {
    collectCharlotteStone.mockResolvedValueOnce({ ...catalog, ...change });
    const result = await collectBrandByCollectorType(entry);
    expect(result.products).toEqual([]);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.paginationExhausted).toBe(false);
  });
});
