import type { ModelFamily } from "../modelFamily/types";

// Some legacy Chie Mihara references consist of digits only. Use the full
// official title for a single article in both the brand view and All Styles.
// Keep the archive, family ID, product codes and saved links unchanged.
export function withOfficialDisplayName(family: ModelFamily): ModelFamily {
  if (family.brand !== "CHIE MIHARA" || !/^\d+$/.test(family.canonicalName) ||
      family.modelFamilyId !== "chie-mihara--" + family.canonicalName ||
      family.variantCount !== 1 || family.variants.length !== 1) return family;
  const article = family.variants[0]!;
  const title = article.title.trim();
  if (article.productId !== family.representativeProductId || article.modelCode !== family.canonicalName ||
      !article.styleCode?.startsWith(article.modelCode + "_") || !/\p{L}/u.test(title)) return family;
  return { ...family, canonicalName: title };
}
