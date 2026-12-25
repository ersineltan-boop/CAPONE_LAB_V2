import { describe, expect, it } from "vitest";
import { brandEntries } from "../data/brands";
import { collectBrandByCollectorType } from "../collection/collectByType";

describe("CHARLOTTE STONE dedicated collection routing", () => {
  it("uses exactly one active registered official US source", () => {
    const matches=brandEntries.filter(brand=>brand.id==="charlotte-stone"||brand.brand==="CHARLOTTE STONE");
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      brand:"CHARLOTTE STONE", officialUrl:"https://charlotte-stone.com", collectionPaths:["/collections/all-shoes"],
      collectorType:"CUSTOM_ADAPTER", collectionStatus:"READY_AUTOMATIC", productLimit:576, isActive:true,
    });
  });
  it("withholds generic collection; only the cooldown-aware dedicated refresh may access and publish the source", async () => {
    const result=await collectBrandByCollectorType(brandEntries.find(brand=>brand.id==="charlotte-stone")!);
    expect(result.products).toEqual([]);
    expect(result.errors).toContain("CHARLOTTE STONE: use the dedicated refresh-charlotte-stone.ts lane");
    expect(result.paginationExhausted).toBe(false);
    expect(result.sourceReportedProductCount).toBeNull();
  });
});
