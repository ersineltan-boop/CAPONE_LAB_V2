import { describe, expect, it, vi } from "vitest";
import { brandEntries } from "../data/brands";
import { collectBrandByCollectorType } from "../collection/collectByType";

const { collectAglWithDetails } = vi.hoisted(() => ({ collectAglWithDetails: vi.fn() }));
vi.mock("../../collector/agl", () => ({ collectAglWithDetails }));

const entry = brandEntries.find(brand => brand.id === "agl")!;
const product = { productUrl: "https://www.agl.com/products/test-shoe", color: "Red" };
const catalog = {
  root: "https://www.agl.com/collections/shoes", total: 1, endTotal: 1, products: [product],
  detailLabelsVerified: true, paginationExhausted: true, errors: [], excluded: [],
};

describe("AGL registry routing", () => {
  it("uses the detail-verified collector for the official shoes collection", async () => {
    expect(entry).toMatchObject({
      brand: "AGL", country: "İtalya", officialUrl: "https://www.agl.com",
      collectionPaths: ["/collections/shoes"], collectorType: "CUSTOM_ADAPTER",
      collectionStatus: "READY_AUTOMATIC", productLimit: 320, isActive: true,
    });
    collectAglWithDetails.mockResolvedValueOnce(catalog);
    const result = await collectBrandByCollectorType(entry);
    expect(result).toMatchObject({
      method: "custom-adapter", products: [product], errors: [], collectionsCrawled: [catalog.root],
      sourceReportedProductCount: 1, rawProductUrlsDiscovered: 1, paginationExhausted: true,
    });
    expect([...result.discoveredLinks]).toEqual([product.productUrl]);
  });

  it.each([
    { detailLabelsVerified: false },
    { paginationExhausted: false },
    { endTotal: 2 },
    { total: 0, endTotal: 0, products: [] },
    { products: [] },
    { products: [product, product], total: 2, endTotal: 2 },
    { errors: ["unavailable"] },
    { excluded: [{ url: product.productUrl, reason: "unverified" }] },
  ])("does not expose an incomplete AGL result %#", async change => {
    collectAglWithDetails.mockResolvedValueOnce({ ...catalog, ...change });
    const result = await collectBrandByCollectorType(entry);
    expect(result.products).toEqual([]);
    expect(result.errors.length).toBeGreaterThan(0);
  });
});
