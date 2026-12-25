import { describe, expect, it, vi } from "vitest";
import { brandEntries } from "../data/brands";
import { collectBrandByCollectorType } from "../collection/collectByType";

const collect = vi.hoisted(() => vi.fn());
vi.mock("../../collector/chieMihara", () => ({collectChieMihara:collect}));

describe("Chie Mihara registry", () => {
  it("uses one official entry, preserving both successful and incomplete adapter responses", async () => {
    const rows = brandEntries.filter(b => b.id === "chie-mihara" || b.brand === "CHIE MIHARA");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id:"chie-mihara", brand:"CHIE MIHARA", officialUrl:"https://www.chiemihara.com",
      collectionPaths:["/en/footwear-57"], collectorType:"CUSTOM_ADAPTER",
      collectionStatus:"READY_AUTOMATIC", productLimit:1200, isActive:true,
    });
    for (const complete of [true,false]) {
      const result={method:"custom-adapter",paginationExhausted:complete,
        errors:complete?[]:["listing changed"],products:complete?[{source:"chie-mihara"}]:[]};
      collect.mockResolvedValueOnce(result);
      expect(await collectBrandByCollectorType(rows[0]!)).toEqual(result);
    }
    expect(collect).toHaveBeenCalledTimes(2);
  });
});
