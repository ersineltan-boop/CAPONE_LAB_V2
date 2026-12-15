export { assessAquazzuraCatalog, decideAquazzuraPublish } from "./coverage";
export { aquazzuraModelFamilies, aquazzuraPilotProducts } from "./delivery";
export { collectAquazzuraWomensShoes, fetchAquazzuraCategoryTotal } from "./collect";
export { mapAquazzuraListingItem, officialProductPageAgrees, parseAquazzuraListing } from "./parse";
export {
  AQUAZZURA_EXCLUDED_DEPARTMENTS,
  AQUAZZURA_PAGE_SIZE,
  AQUAZZURA_SCOPE,
  AQUAZZURA_SHOE_CATEGORIES,
  aquazzuraListingUrl,
  aquazzuraProductUrl,
} from "./scope";

/**
 * Official AQUAZZURA EU women's shoes adapter.
 * Scope is https://www.aquazzura.com/eu_en/shoes (Magento category 3) only.
 * Bridal shoes in that category stay. Bags, jewelry, sunglasses, home, and
 * bridal bags/jewelry are separate categories and are not the shoes total.
 * This module does not activate the brand and does not write the production catalog.
 */
export const AQUAZZURA_ACTIVATION = {
  active: false,
  writesProductionCatalog: false,
} as const;
