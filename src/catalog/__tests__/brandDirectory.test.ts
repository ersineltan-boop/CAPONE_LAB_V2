import { describe, expect, it } from "vitest";
import { brandDirectoryEntries } from "../brandIndexFromSummary";
import type { CatalogBrandSummary } from "../types";

function card(brandName: string, productCount = 1): CatalogBrandSummary {
  return { brandId: brandName, brandName, country: "Italy", productCount, verifiedNewCount: 0, images: [] };
}

describe("brandDirectoryEntries", () => {
  it("orders names alphabetically without changing the supplied list or ranking by model count", () => {
    const cards = Object.freeze([card("ZARA", 300), card("AEYDE"), card("4CCCCEES"), card("A.EMERY")]);
    expect(brandDirectoryEntries(cards, "  ").map((item) => item.brandName))
      .toEqual(["4CCCCEES", "A.EMERY", "AEYDE", "ZARA"]);
  });

  it.each([
    ["ESSĒN", "essen"],
    ["ALAÏA", "alaia"],
    ["ST. AGNI", " st agnı "],
    ["St. Agni", "ST-AGNİ"],
    ["İPEK", "ıpe"],
    ["K.JACQUES", "k jac"],
  ])("finds %s when typing %s and preserves its original spelling", (name, query) => {
    const match = card(name);
    expect(brandDirectoryEntries([card("PRADA"), match], query)).toEqual([match]);
  });

  it("searches only the names in the current selection and returns ordered matches", () => {
    const cards = [card("SIMONE ROCHA"), card("JIL SANDER"), card("ISABEL MARANT")];
    expect(brandDirectoryEntries(cards, "İ").map((item) => item.brandName))
      .toEqual(["ISABEL MARANT", "JIL SANDER", "SIMONE ROCHA"]);
    expect(brandDirectoryEntries(cards, "Italy")).toEqual([]);
    expect(brandDirectoryEntries([], "")).toEqual([]);
  });
});
