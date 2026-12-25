import { describe, expect, it } from "vitest";
import type { ModelFamily } from "../../modelFamily/types";
import { withOfficialDisplayName } from "../officialDisplayName";

function family(): ModelFamily {
  const id = "official-article";
  return {
    modelFamilyId: "chie-mihara--10004", brand: "CHIE MIHARA", canonicalName: "10004",
    category: null, representativeProductId: id, representativeImage: null, representativeImages: [],
    allImages: [], sourceProductIds: [id], variantCount: 1, groupingConfidence: "HIGH",
    groupingReason: "official-model-code",
    variants: [{
      productId: id, title: "PENCA WHITE", url: id, color: "White", material: null, images: [],
      styleCode: "10004_15", modelCode: "10004",
    }],
  };
}

describe("official display names", () => {
  it("uses the single article title without changing the numeric identity or archived row", () => {
    const original = family();
    const result = withOfficialDisplayName(original);
    expect(result).toEqual({ ...family(), canonicalName: "PENCA WHITE" });
    expect(original).toEqual(family());
  });

  it("leaves named models, ambiguous titles and other brands unchanged", () => {
    const row = family();
    for (const data of [
      { ...row, brand: "OTHER" },
      { ...row, canonicalName: "PENCA" },
      { ...row, modelFamilyId: "chie-mihara--10005" },
      { ...row, representativeProductId: "different" },
      { ...row, variantCount: 2, variants: [...row.variants, ...row.variants] },
      { ...row, variants: [{ ...row.variants[0]!, title: "10004" }] },
      { ...row, variants: [{ ...row.variants[0]!, styleCode: "10005_15" }] },
    ]) expect(withOfficialDisplayName(data)).toBe(data);
  });
});
