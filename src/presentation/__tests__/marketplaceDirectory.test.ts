import { describe, expect, it } from "vitest";
import type { CatalogMarketplaceSummary } from "../../catalog/types";
import { marketplaceCountry, marketplaceDirectory } from "../marketplaceDirectory";

function entry(sourceId: string, name: string, country?: string): CatalogMarketplaceSummary {
  return {
    sourceId, name, country, brandCount: 8, productCount: 10, categoryCount: 5,
    verifiedNewCount: 0, images: [],
  };
}

describe("marketplace directory", () => {
  it.each([
    ["farfetch", "UK", "GB", "Birleşik Krallık"],
    ["level-shoes", "AE", "AE", "Birleşik Arap Emirlikleri"],
    ["24s", "FR", "FR", "Fransa"],
    ["moda-operandi", "US", "US", "ABD"],
  ])("labels %s with the registry country and flag", (sourceId, country, code, label) => {
    expect(marketplaceCountry(entry(sourceId, sourceId, country))).toEqual({ code, label });
  });

  it("can read older summaries without inventing a country for unknown sources", () => {
    expect(marketplaceCountry(entry("level-shoes", "Level Shoes")).code).toBe("AE");
    expect(marketplaceCountry(entry("other", "Unknown"))).toEqual({ code: undefined, label: "Belirtilmemiş" });
  });

  it("combines a name search and country filter, hides empty entries and preserves the input", () => {
    const uk = entry("net-a-porter", "NET-A-PORTER", "UK");
    const us = entry("free-people", "Free People", "US");
    const fr = entry("24s", "24S", "FR");
    const hidden = { ...entry("empty", "A", "AE"), productCount: 0 };
    const rows = [uk, hidden, fr, us];
    expect(marketplaceDirectory(rows)).toEqual([fr, us, uk]);
    expect(marketplaceDirectory(rows, "Net A porter", "GB")).toEqual([uk]);
    expect(marketplaceDirectory(rows, "net", "US")).toEqual([]);
    expect(marketplaceDirectory(rows, "", "AE")).toEqual([]);
    expect(rows).toEqual([uk, hidden, fr, us]);
  });
});
