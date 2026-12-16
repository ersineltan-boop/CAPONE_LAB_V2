import { createNotVerifiedNewness } from "../newArrivals/newness";
import type { ModelFamily, ModelFamilyVariant } from "../modelFamily/types";
import type { PrimaryFootwearCategory } from "../taxonomy/types";
import type { CollectionAttemptResult } from "./collectWithFallback";
import type { FootwearCategory, PilotProduct } from "./types";
import { REIKE_NEN_BRAND, REIKE_NEN_ORIGIN, REIKE_NEN_SHOES_PATH } from "./reikeNen";
import { prepareFirstBrandBaseline } from "../onboarding/activate";
import { auditFootwearLeakage } from "../onboarding/validate";

export type ReikeNenCollectStatus = "FULL" | "PARTIAL" | "BLOCKED" | "ACCESS_DENIED";

export interface ReikeNenPageCensus {
  total: number | null;
  cards: number | null;
  page2Cards: number | null;
}

export interface ReikeNenCatalog {
  collectedAt: string;
  status: ReikeNenCollectStatus;
  blocker: string | null;
  errors: string[];
  shoesAtStart: ReikeNenPageCensus;
  shoesAtEnd: ReikeNenPageCensus;
  viewAllAtStart: ReikeNenPageCensus;
  viewAllAtEnd: ReikeNenPageCensus;
  pagesVisited: number;
  paginationExhausted: boolean;
  listedCount: number | null;
  excludedCount: number;
  listingNewBadges: number;
  products: PilotProduct[];
}

export interface ReikeNenGateReport {
  full: boolean;
  reconciliation: boolean;
  paginationExhausted: boolean;
  ownGallery100: boolean;
  zeroLeakage: boolean;
  baselineNewZero: boolean;
  identityAndSizeSkus: boolean;
  soldOutRetained: boolean;
}

const EMPTY_CENSUS: ReikeNenPageCensus = { total: null, cards: null, page2Cards: null };
const IMAGE_URL =
  /^https:\/\/ecimg\.cafe24img\.com\/pg1152b99573041068\/reikenen001\/web\/product\/(?:big|extra\/big)\/\d{8}\/([a-f0-9]{32})\.jpg$/i;
const MODEL_CODE = /^P[0-9A-Z]{7}000A$/;

const PRIMARY_BY_CATEGORY: Record<FootwearCategory, PrimaryFootwearCategory> = {
  BOOT: "BOOT",
  ANKLE_BOOT: "BOOT",
  SNEAKER: "SNEAKER",
  SANDAL: "SANDAL",
  THONG: "SANDAL",
  WEDGE: "SANDAL",
  MULE: "MULE",
  LOAFER: "LOAFER",
  PUMP: "PUMP",
  SLINGBACK: "PUMP",
  BALLERINA: "BALLET_FLAT",
  MARY_JANE: "BALLET_FLAT",
  OTHER_FOOTWEAR: "UNCLASSIFIED",
};

export function emptyReikeNenCensus(): ReikeNenPageCensus {
  return { ...EMPTY_CENSUS };
}

function imageFile(url: string): string | null {
  return url.match(IMAGE_URL)?.[1]?.toLowerCase() ?? null;
}

function isSoldOut(product: PilotProduct): boolean {
  const tagged = product.sourceProductTags?.includes("Sold out") === true;
  const sizes = product.sourceSizes ?? [];
  const allUnselectable = sizes.length > 0 && sizes.every((size) => size.selectable === false);
  return tagged || allUnselectable;
}

function stockAgrees(product: PilotProduct): boolean {
  const tagged = product.sourceProductTags?.includes("Sold out") === true;
  const sizes = product.sourceSizes ?? [];
  const allUnselectable = sizes.length > 0 && sizes.every((size) => size.selectable === false);
  return tagged === allUnselectable;
}

function statusFrom(input: {
  failure: string | null;
  result: CollectionAttemptResult | null;
}): ReikeNenCollectStatus {
  const errors = [...(input.result?.errors ?? []), ...(input.failure ? [input.failure] : [])];
  if (errors.some((error) => error.includes("ACCESS_DENIED"))) return "ACCESS_DENIED";
  if (errors.some((error) => /PAGINATION|PAGE_CAP|REPEATED_PAGE/.test(error))) return "PARTIAL";
  if (errors.length > 0) return "BLOCKED";
  if (!input.result?.paginationExhausted || input.result.hitCollectionCrawlCap) return "PARTIAL";
  if ((input.result.sourceReportedProductCount ?? 0) <= 0) return "BLOCKED";
  if (input.result.products.length !== input.result.sourceReportedProductCount) return "PARTIAL";
  return "FULL";
}

function censusAgrees(catalog: Pick<ReikeNenCatalog, "shoesAtStart" | "shoesAtEnd" | "viewAllAtStart" | "viewAllAtEnd" | "listedCount" | "excludedCount" | "products">): boolean {
  const totals = [
    catalog.shoesAtStart.total,
    catalog.shoesAtEnd.total,
    catalog.viewAllAtStart.total,
    catalog.viewAllAtEnd.total,
    catalog.listedCount,
  ];
  const total = totals[0];
  if (total === null || total === undefined || total <= 0) return false;
  if (totals.some((value) => value !== total)) return false;
  const cards = [
    catalog.shoesAtStart.cards,
    catalog.shoesAtEnd.cards,
    catalog.viewAllAtStart.cards,
    catalog.viewAllAtEnd.cards,
  ];
  return cards.every((value) => value === total)
    && catalog.products.length + catalog.excludedCount === total;
}

/**
 * A collect that is not FULL keeps its error and does not become a publishable product list.
 * The first baseline clears listing badges so membership is not verified NEW.
 */
export function assembleReikeNenCatalog(input: {
  collectedAt: string;
  start: { shoes: ReikeNenPageCensus; viewAll: ReikeNenPageCensus } | null;
  end: { shoes: ReikeNenPageCensus; viewAll: ReikeNenPageCensus } | null;
  result: CollectionAttemptResult | null;
  failure: string | null;
}): ReikeNenCatalog {
  let status = statusFrom(input);
  const raw = input.result?.products ?? [];
  const listingNewBadges = raw.filter((product) => product.hasNewBadge || product.isNewArrivalsCollection).length;
  const products = status === "FULL" ? prepareFirstBrandBaseline(raw) : [];
  const errors = [...(input.result?.errors ?? []), ...(input.failure ? [input.failure] : [])];
  const catalog: ReikeNenCatalog = {
    collectedAt: input.collectedAt,
    status,
    blocker: status === "FULL" ? null : (errors[0] ?? status),
    errors,
    shoesAtStart: input.start?.shoes ?? emptyReikeNenCensus(),
    shoesAtEnd: input.end?.shoes ?? emptyReikeNenCensus(),
    viewAllAtStart: input.start?.viewAll ?? emptyReikeNenCensus(),
    viewAllAtEnd: input.end?.viewAll ?? emptyReikeNenCensus(),
    pagesVisited: input.result?.pagesTraversed ?? 0,
    paginationExhausted: input.result?.paginationExhausted === true && !input.result.hitCollectionCrawlCap,
    listedCount: input.start?.shoes.total ?? input.result?.sourceReportedProductCount ?? null,
    excludedCount: input.result?.excludedOutOfScopeCount ?? 0,
    listingNewBadges,
    products,
  };
  if (status === "FULL" && !censusAgrees(catalog)) {
    catalog.status = "BLOCKED";
    catalog.blocker = "REIKE_NEN_STOREFRONT_CHANGED";
    catalog.errors = [...catalog.errors, "REIKE_NEN_STOREFRONT_CHANGED"];
    catalog.products = [];
    catalog.paginationExhausted = false;
  }
  const page2 = [
    catalog.shoesAtStart.page2Cards,
    catalog.shoesAtEnd.page2Cards,
    catalog.viewAllAtStart.page2Cards,
    catalog.viewAllAtEnd.page2Cards,
  ];
  if (catalog.status === "FULL" && page2.some((count) => count !== 0)) {
    catalog.status = "PARTIAL";
    catalog.blocker = "REIKE_NEN_PAGINATION";
    catalog.errors = [...catalog.errors, "REIKE_NEN_PAGINATION"];
    catalog.products = [];
    catalog.paginationExhausted = false;
  }
  return catalog;
}

/**
 * Each required gate is named. Callers must check these fields directly.
 * A true report with an extra unused key cannot make delivery succeed.
 */
export function evaluateReikeNenGates(catalog: ReikeNenCatalog): ReikeNenGateReport {
  const urls = new Set<string>();
  const codes = new Set<string>();
  const sizeSkus = new Set<string>();
  const imageOwners = new Map<string, string>();
  let identity = catalog.products.length > 0;
  let galleries = catalog.products.length > 0;
  let sharedImages = 0;
  for (const product of catalog.products) {
    let officialUrl = false;
    try {
      const url = new URL(product.productUrl);
      officialUrl = url.origin === REIKE_NEN_ORIGIN && /\/product\/[^/]+\/\d+\/$/.test(url.pathname);
    } catch {
      officialUrl = false;
    }
    const code = product.sourceModelCode ?? "";
    if (urls.has(product.productUrl) || codes.has(code) || !officialUrl || !MODEL_CODE.test(code)) identity = false;
    urls.add(product.productUrl);
    codes.add(code);
    if (product.brand !== REIKE_NEN_BRAND || product.color === undefined) identity = false;
    const sizes = product.sourceSizes ?? [];
    const stem = code.slice(0, -4);
    if (sizes.length === 0 || sizes.some((size) =>
      size.size.trim().length === 0 || !size.sku || !size.sku.startsWith(stem) || sizeSkus.has(size.sku)
    )) {
      identity = false;
    }
    for (const size of sizes) if (size.sku) sizeSkus.add(size.sku);
    const images = product.images ?? [];
    const files = images.map(imageFile);
    if (images.length < 2 || files.some((file) => !file) || new Set(files).size !== files.length) galleries = false;
    for (const file of files) {
      if (!file) continue;
      const owner = imageOwners.get(file);
      if (owner && owner !== product.productUrl) sharedImages += 1;
      imageOwners.set(file, product.productUrl);
    }
  }
  const page2Clear = [
    catalog.shoesAtStart.page2Cards,
    catalog.shoesAtEnd.page2Cards,
    catalog.viewAllAtStart.page2Cards,
    catalog.viewAllAtEnd.page2Cards,
  ].every((count) => count === 0);
  return {
    full: catalog.status === "FULL" && catalog.blocker === null && catalog.errors.length === 0,
    reconciliation: censusAgrees(catalog),
    paginationExhausted: catalog.paginationExhausted && page2Clear && catalog.errors.length === 0,
    ownGallery100: galleries && sharedImages === 0,
    zeroLeakage: catalog.products.length > 0
      && auditFootwearLeakage(catalog.products).length === 0
      && catalog.products.every((product) => product.category !== null && product.category !== "OTHER_FOOTWEAR")
      && sharedImages === 0,
    baselineNewZero: catalog.products.length > 0
      && catalog.products.every((product) => product.hasNewBadge !== true && product.isNewArrivalsCollection !== true),
    identityAndSizeSkus: identity,
    soldOutRetained: catalog.products.length > 0 && catalog.products.every(stockAgrees),
  };
}

export function reikeNenDeliveryAllowed(gates: ReikeNenGateReport): boolean {
  return gates.full
    && gates.reconciliation
    && gates.paginationExhausted
    && gates.ownGallery100
    && gates.zeroLeakage
    && gates.baselineNewZero
    && gates.identityAndSizeSkus
    && gates.soldOutRetained;
}

function uniqueImages(groups: readonly (readonly string[])[]): string[] {
  const seen = new Set<string>();
  const images: string[] = [];
  for (const group of groups) {
    for (const image of group) {
      if (!image || seen.has(image)) continue;
      seen.add(image);
      images.push(image);
    }
  }
  return images;
}

/**
 * One official model code is one colorway. Colors are not folded together.
 * Listing NEW badges are not verified NEW. Sold-out shoes stay, with stock on the size rows.
 */
export function reikeNenModelFamilies(catalog: ReikeNenCatalog): ModelFamily[] {
  if (catalog.status !== "FULL") {
    throw new Error(`REIKE NEN delivery requires a FULL catalog (${catalog.blocker ?? catalog.status})`);
  }
  const families: ModelFamily[] = [];
  const seen = new Set<string>();
  for (const product of catalog.products) {
    const modelCode = product.sourceModelCode ?? "";
    if (!modelCode || seen.has(modelCode)) throw new Error(`REIKE NEN duplicate model ${modelCode || product.productUrl}`);
    seen.add(modelCode);
    const category = product.category;
    if (!category || category === "OTHER_FOOTWEAR") throw new Error(`REIKE NEN unproven footwear ${product.productUrl}`);
    const images = [...(product.images ?? [])];
    const soldOut = isSoldOut(product);
    const variant: ModelFamilyVariant = {
      productId: product.productUrl,
      title: product.productName,
      url: product.productUrl,
      color: product.color,
      material: product.material,
      images,
      sku: modelCode,
      modelCode,
      soldOut,
      sizes: (product.sourceSizes ?? []).map((size) => ({
        size: size.size,
        sku: size.sku ?? "",
        selectable: size.selectable === true,
      })),
    };
    const sourceCategories = (product.sourceCategories?.length
      ? product.sourceCategories
      : [{
        categoryId: product.sourceCategoryId ?? "shoes",
        categoryName: product.sourceCategoryName ?? "Shoes",
        categoryPath: product.sourceCategoryPath ?? REIKE_NEN_SHOES_PATH,
        categoryUrl: product.sourceCategoryUrl ?? new URL(REIKE_NEN_SHOES_PATH, REIKE_NEN_ORIGIN).toString(),
      }]).map((categoryRef) => ({
      categoryId: categoryRef.categoryId,
      categoryName: categoryRef.categoryName,
      categoryPath: categoryRef.categoryPath ?? null,
      categoryUrl: categoryRef.categoryUrl ?? null,
    }));
    families.push({
      modelFamilyId: `reike-nen--${modelCode.toLowerCase()}`,
      brand: REIKE_NEN_BRAND,
      canonicalName: product.productName,
      category,
      primaryCategory: PRIMARY_BY_CATEGORY[category],
      hybridInfluences: [],
      representativeProductId: product.productUrl,
      representativeImage: images[0] ?? null,
      representativeImages: images,
      variantCount: 1,
      variants: [variant],
      allImages: uniqueImages([images]),
      sourceProductIds: [product.productUrl],
      sourceCategoryRefs: sourceCategories.map((categoryRef) => ({
        sourceId: "reike-nen",
        ...categoryRef,
      })),
      groupingConfidence: "HIGH",
      groupingReason: "official-model-code",
      modelFamilyFirstSeenAt: catalog.collectedAt,
      sourceSightings: [{
        sourceId: "reike-nen",
        sourceLabel: REIKE_NEN_BRAND,
        sourceKind: "BRAND_OFFICIAL",
        firstSeenAt: catalog.collectedAt,
        lastSeenAt: catalog.collectedAt,
        newness: createNotVerifiedNewness(),
        sourceCategories,
      }],
    });
  }
  const soldOutUrls = new Set(catalog.products.filter(isSoldOut).map((product) => product.productUrl));
  for (const family of families) {
    for (const variant of family.variants) {
      if (soldOutUrls.has(variant.url) && variant.soldOut !== true) {
        throw new Error(`REIKE NEN dropped sold-out stock for ${variant.url}`);
      }
    }
  }
  const published = new Set(families.map((family) => family.representativeProductId));
  if (catalog.products.some((product) => !published.has(product.productUrl))) {
    throw new Error("REIKE NEN delivery dropped a shoe");
  }
  return families.sort((left, right) => left.modelFamilyId.localeCompare(right.modelFamilyId, "en"));
}
