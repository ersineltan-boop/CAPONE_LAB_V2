import type { FootwearCategory } from "../../collector/types";
import type { AquazzuraScope } from "./types";

export const AQUAZZURA_SCOPE: AquazzuraScope = {
  brand: "AQUAZZURA",
  slug: "aquazzura",
  storefront: "eu_en",
  origin: "https://www.aquazzura.com",
  shoesCategoryId: "3",
  shoesPath: "/eu_en/shoes",
  shoesUrl: "https://www.aquazzura.com/eu_en/shoes",
  listingPath: "/magento/eu_en/filters",
  mediaRoot: "https://media.aquazzura.com/media/catalog/product",
};

/** Customer-visible shoes silhouettes under /eu_en/shoes. Bridal shoes stay in scope. */
export const AQUAZZURA_SHOE_CATEGORIES: Readonly<
  Record<string, { name: string; path: string; category: FootwearCategory | null }>
> = {
  "3": { name: "Shoes", path: "/eu_en/shoes", category: null },
  "14": { name: "Pumps", path: "/eu_en/shoes/pumps", category: "PUMP" },
  "8": { name: "Sandals", path: "/eu_en/shoes/sandals", category: "SANDAL" },
  "40": { name: "Flats", path: "/eu_en/shoes/flats", category: "BALLERINA" },
  "18": { name: "Booties", path: "/eu_en/shoes/booties", category: "ANKLE_BOOT" },
  "22": { name: "Boots", path: "/eu_en/shoes/boots", category: "BOOT" },
  "128": { name: "Boots & Booties", path: "/eu_en/shoes/boots-booties", category: "BOOT" },
  "139": { name: "Mules", path: "/eu_en/shoes/mules", category: "MULE" },
  "41": { name: "Slides & Mules", path: "/eu_en/shoes/slides-mules", category: "MULE" },
  "15": { name: "Platforms", path: "/eu_en/shoes/platforms", category: null },
  "127": { name: "Wedges", path: "/eu_en/shoes/wedges", category: "WEDGE" },
  "129": { name: "Platforms & Wedges", path: "/eu_en/shoes/platforms-wedges", category: null },
  "20": { name: "Bridal shoes", path: "/eu_en/shoes/bridal", category: null },
  "35": { name: "Essentials", path: "/eu_en/shoes/essentials", category: null },
};

export const AQUAZZURA_NEW_ARRIVALS_SHOES_CATEGORY_ID = "73";

/** Official non-shoe departments on the same origin. They are not the shoes total. */
export const AQUAZZURA_EXCLUDED_DEPARTMENTS: ReadonlyArray<{
  id: string;
  name: string;
  path: string;
  reason: "bag" | "jewelry" | "home" | "accessory";
}> = [
  { id: "77", name: "Bags", path: "/eu_en/bags", reason: "bag" },
  { id: "88", name: "New Arrivals bags", path: "/eu_en/new-arrivals/bags", reason: "bag" },
  { id: "94", name: "Bridal bags and jewelry", path: "/eu_en/bridal/bags-jewelry", reason: "bag" },
  { id: "48", name: "Jewelry", path: "/eu_en/jewelry", reason: "jewelry" },
  { id: "74", name: "New Arrivals jewelry", path: "/eu_en/new-arrivals/jewelry", reason: "jewelry" },
  { id: "58", name: "Home", path: "/eu_en/home", reason: "home" },
  { id: "75", name: "New Arrivals home", path: "/eu_en/new-arrivals/home", reason: "home" },
  { id: "132", name: "Sunglasses", path: "/eu_en/accessories/sunglasses", reason: "accessory" },
  { id: "133", name: "New Arrivals sunglasses", path: "/eu_en/new-arrivals/sunglasses", reason: "accessory" },
  { id: "5", name: "Accessories", path: "/eu_en/accessories", reason: "accessory" },
];

const BAG_CATEGORY_IDS = new Set(["77", "80", "84", "82", "101", "100", "83", "142", "147", "141", "154", "85", "87", "86", "88", "94"]);
const JEWELRY_CATEGORY_IDS = new Set(["48", "131", "74"]);
const HOME_CATEGORY_IDS = new Set(["58", "65", "67", "68", "98", "99", "69", "124", "64", "61", "60", "63", "59", "62", "75"]);
const ACCESSORY_CATEGORY_IDS = new Set(["5", "132", "133", "148", "146"]);

export const AQUAZZURA_PAGE_SIZE = 48;
export const AQUAZZURA_PAGE_CAP = 40;
export const AQUAZZURA_REQUEST_TIMEOUT_MS = 45_000;

const LISTING_PARAMS = new Set(["category_id", "asc", "page", "pageSize"]);

export function aquazzuraListingUrl(page: number, pageSize = AQUAZZURA_PAGE_SIZE): string {
  return aquazzuraCategoryListingUrl(AQUAZZURA_SCOPE.shoesCategoryId, page, pageSize);
}

export function aquazzuraCategoryListingUrl(categoryId: string, page: number, pageSize = AQUAZZURA_PAGE_SIZE): string {
  const url = new URL(AQUAZZURA_SCOPE.listingPath, AQUAZZURA_SCOPE.origin);
  url.searchParams.set("category_id", categoryId);
  url.searchParams.set("asc", "popular");
  url.searchParams.set("pageSize", String(pageSize));
  url.searchParams.set("page", String(page));
  return url.toString();
}

export function aquazzuraProductUrl(urlKey: string): string {
  return `${AQUAZZURA_SCOPE.origin}/${AQUAZZURA_SCOPE.storefront}/${urlKey}`;
}

export function aquazzuraImageUrl(file: string): string | null {
  if (!file.startsWith("/") || file.includes("..") || file.includes("\\") || file.includes("://")) return null;
  return `${AQUAZZURA_SCOPE.mediaRoot}${file}`;
}

export function isOfficialAquazzuraListingUrl(url: string, categoryId: string): boolean {
  let resolved: URL;
  try {
    resolved = new URL(url);
  } catch {
    return false;
  }
  if (resolved.protocol !== "https:") return false;
  if (resolved.hostname !== "www.aquazzura.com") return false;
  if (resolved.pathname.replace(/\/$/, "") !== AQUAZZURA_SCOPE.listingPath) return false;
  if (resolved.searchParams.get("category_id") !== categoryId) return false;
  if (resolved.searchParams.get("asc") !== "popular") return false;
  const page = Number(resolved.searchParams.get("page"));
  const pageSize = Number(resolved.searchParams.get("pageSize"));
  if (!Number.isInteger(page) || page < 1) return false;
  if (!Number.isInteger(pageSize) || pageSize < 1) return false;
  for (const key of resolved.searchParams.keys()) {
    if (!LISTING_PARAMS.has(key)) return false;
  }
  return true;
}

export function departmentForCategoryIds(categoryIds: readonly string[]): {
  reason: "bag" | "jewelry" | "home" | "accessory";
  id: string;
} | null {
  for (const id of categoryIds) {
    if (BAG_CATEGORY_IDS.has(id)) return { reason: "bag", id };
    if (JEWELRY_CATEGORY_IDS.has(id)) return { reason: "jewelry", id };
    if (HOME_CATEGORY_IDS.has(id)) return { reason: "home", id };
    if (ACCESSORY_CATEGORY_IDS.has(id)) return { reason: "accessory", id };
  }
  return null;
}

export function shoeSilhouetteIds(categoryIds: readonly string[]): string[] {
  return categoryIds.filter((id) => id !== "3" && AQUAZZURA_SHOE_CATEGORIES[id] != null);
}
