import { createNotVerifiedNewness } from "../../newArrivals/newness";
import type { ModelFamily, ModelFamilyVariant } from "../../modelFamily/types";
import type { PrimaryFootwearCategory } from "../../taxonomy/types";
import type { FootwearCategory, PilotProduct } from "../../collector/types";
import { AQUAZZURA_EXCLUDED_DEPARTMENTS, AQUAZZURA_SCOPE } from "./scope";
import type { AquazzuraCatalog, AquazzuraColorway } from "./types";

export interface AquazzuraDepartmentProof {
  acceptedOverlap: number;
  sourceTotal: number | null;
}

export interface AquazzuraGateReport {
  full: boolean;
  reconciliation: boolean;
  paginationExhausted: boolean;
  ownGallery100: boolean;
  zeroLeakage: boolean;
  baselineNewZero: boolean;
  identityAndSizeSkus: boolean;
}

function imageFile(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
  } catch {
    return "";
  }
}

function imageBelongsToSku(url: string, sku: string): boolean {
  const file = imageFile(url);
  return file.startsWith(`${sku}_`) || file.startsWith(`${sku}.`);
}

/**
 * Each required gate is named. Callers must check these fields directly.
 * A true `gates` object with an extra unused key cannot make delivery succeed.
 */
export function evaluateAquazzuraGates(input: {
  catalog: AquazzuraCatalog;
  departments: readonly AquazzuraDepartmentProof[];
}): AquazzuraGateReport {
  const { catalog } = input;
  const excludedIds = new Set(AQUAZZURA_EXCLUDED_DEPARTMENTS.map((department) => department.id));
  const urls = new Set<string>();
  const skus = new Set<string>();
  let identity = catalog.accepted.length > 0;
  let galleries = catalog.accepted.length > 0;
  let sizes = catalog.accepted.length > 0;
  let siblingImages = 0;
  let verifiedNew = 0;
  let newArrivalsTreatedAsNew = 0;
  let departmentCategoryLeak = 0;
  for (const product of catalog.accepted) {
    if (urls.has(product.productUrl) || skus.has(product.sku)) identity = false;
    urls.add(product.productUrl);
    skus.add(product.sku);
    const officialUrl = product.productUrl.startsWith(`${AQUAZZURA_SCOPE.origin}/${AQUAZZURA_SCOPE.storefront}/`);
    if (!officialUrl || !product.modelCode || !product.color || !product.colorwayCode || product.colorwayCode !== product.sku) {
      identity = false;
    }
    if (product.images.length === 0 || product.images.some((image) => !imageBelongsToSku(image, product.sku))) {
      galleries = false;
    }
    const related = new Set(product.relatedColorways.map((colorway) => colorway.sku));
    for (const image of product.images) {
      const file = imageFile(image);
      for (const sibling of related) {
        if (sibling !== product.sku && (file.startsWith(`${sibling}_`) || file.startsWith(`${sibling}.`))) {
          siblingImages += 1;
        }
      }
    }
    if (product.sizes.length === 0 || product.sizes.some((size) => !size.sku.startsWith(product.colorwayCode) || size.size.trim().length === 0)) {
      sizes = false;
    }
    if (product.isNew || product.hasNewBadge) verifiedNew += 1;
    if (product.listedInNewArrivalsShoes && (product.isNew || product.hasNewBadge)) newArrivalsTreatedAsNew += 1;
    if (product.categoryIds.some((id) => excludedIds.has(id))) departmentCategoryLeak += 1;
  }
  const reconciled = catalog.sourceReportedTotal !== null
    && catalog.sourceReportedTotal === catalog.sourceReportedTotalAtEnd
    && catalog.listedCount === catalog.sourceReportedTotal
    && catalog.accepted.length + catalog.excluded.length === catalog.listedCount;
  const departmentsClean = input.departments.length > 0
    && input.departments.every((department) => department.acceptedOverlap === 0 && department.sourceTotal !== null);
  return {
    full: catalog.status === "FULL" && catalog.blocker === null && catalog.errors.length === 0,
    reconciliation: reconciled,
    paginationExhausted: catalog.paginationExhausted && !catalog.hitPageCap && catalog.errors.length === 0,
    ownGallery100: galleries && siblingImages === 0,
    zeroLeakage: departmentCategoryLeak === 0 && siblingImages === 0 && departmentsClean,
    baselineNewZero: verifiedNew === 0 && newArrivalsTreatedAsNew === 0 && catalog.accepted.length > 0,
    identityAndSizeSkus: identity && sizes,
  };
}

export function aquazzuraDeliveryAllowed(gates: AquazzuraGateReport): boolean {
  return gates.full
    && gates.reconciliation
    && gates.paginationExhausted
    && gates.ownGallery100
    && gates.zeroLeakage
    && gates.baselineNewZero
    && gates.identityAndSizeSkus;
}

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

function foldName(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Official titles sometimes differ only by accents or capitals. Keep the accented, non-shouting form. */
function canonicalModelName(names: readonly string[]): string {
  const folded = new Set(names.map(foldName));
  if (folded.size !== 1) {
    throw new Error(`AQUAZZURA model name conflict: ${names.join(" | ")}`);
  }
  return [...names].sort((left, right) => {
    const shout = Number(left === left.toUpperCase()) - Number(right === right.toUpperCase());
    if (shout !== 0) return shout;
    const leftMarks = /\p{M}/u.test(left.normalize("NFD"));
    const rightMarks = /\p{M}/u.test(right.normalize("NFD"));
    if (leftMarks !== rightMarks) return leftMarks ? -1 : 1;
    return left.localeCompare(right, "en");
  })[0]!;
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
 * Official colorways become one model family per Magento model code.
 * New-arrivals shoes membership is not a NEW badge. An explicit product flag
 * is the only NEW evidence, and a first baseline has none.
 */
export function aquazzuraModelFamilies(catalog: AquazzuraCatalog): ModelFamily[] {
  if (catalog.status !== "FULL") {
    throw new Error(`AQUAZZURA delivery requires a FULL catalog (${catalog.blocker ?? catalog.status})`);
  }
  const groups = new Map<string, AquazzuraColorway[]>();
  for (const product of catalog.accepted) {
    const list = groups.get(product.modelCode) ?? [];
    list.push(product);
    groups.set(product.modelCode, list);
  }

  const families: ModelFamily[] = [];
  for (const [modelCode, colorways] of groups) {
    const ordered = [...colorways].sort((a, b) => a.sku.localeCompare(b.sku, "en"));
    const canonicalName = canonicalModelName(ordered.map((product) => product.productName));
    const categories = new Set(ordered.map((product) => product.category));
    if (categories.size !== 1) {
      throw new Error(`AQUAZZURA model ${modelCode} mixes silhouettes`);
    }
    const category = ordered[0]!.category;
    const primaryCategory = PRIMARY_BY_CATEGORY[category];
    const variants: ModelFamilyVariant[] = ordered.map((product) => ({
      productId: product.productUrl,
      title: product.productName,
      url: product.productUrl,
      color: product.color,
      material: null,
      images: [...product.images],
      sku: product.sku,
      modelCode: product.modelCode,
    }));
    const images = uniqueImages(variants.map((variant) => variant.images));
    const sourceCategories = [...new Map(ordered.map((product) => [
      product.sourceCategoryId,
      {
        categoryId: product.sourceCategoryId,
        categoryName: product.sourceCategoryName,
        categoryPath: product.sourceCategoryPath,
        categoryUrl: `${AQUAZZURA_SCOPE.origin}${product.sourceCategoryPath}`,
      },
    ])).values()];
    families.push({
      modelFamilyId: `aquazzura--${modelCode.toLowerCase()}`,
      brand: "AQUAZZURA",
      canonicalName,
      category,
      primaryCategory,
      hybridInfluences: [],
      representativeProductId: variants[0]!.productId,
      representativeImage: images[0] ?? null,
      representativeImages: images,
      variantCount: variants.length,
      variants,
      allImages: images,
      sourceProductIds: variants.map((variant) => variant.productId),
      sourceCategoryRefs: sourceCategories.map((categoryRef) => ({
        sourceId: AQUAZZURA_SCOPE.slug,
        ...categoryRef,
      })),
      groupingConfidence: "HIGH",
      groupingReason: "official-model-code",
      modelFamilyFirstSeenAt: catalog.collectedAt,
      sourceSightings: [{
        sourceId: AQUAZZURA_SCOPE.slug,
        sourceLabel: "AQUAZZURA",
        sourceKind: "BRAND_OFFICIAL",
        firstSeenAt: catalog.collectedAt,
        lastSeenAt: catalog.collectedAt,
        newness: createNotVerifiedNewness(),
        sourceCategories,
      }],
    });
  }
  return families.sort((left, right) => left.modelFamilyId.localeCompare(right.modelFamilyId, "en"));
}

export function aquazzuraPilotProducts(catalog: AquazzuraCatalog): PilotProduct[] {
  return catalog.accepted.map((product) => ({
    source: AQUAZZURA_SCOPE.slug,
    brand: "AQUAZZURA",
    sourceModelCode: product.modelCode,
    sourceProductType: product.sourceCategoryName,
    sourceSizes: product.sizes.map((size) => ({
      size: size.size,
      displaySize: size.displaySize,
      sku: size.sku,
      selectable: size.selectable,
    })),
    productName: product.productName,
    productUrl: product.productUrl,
    imageUrl: product.images[0] ?? null,
    images: [...product.images],
    category: product.category,
    color: product.color,
    material: null,
    toeShape: null,
    heelType: product.heelClass,
    heelHeight: product.heelHeight,
    details: null,
    discoveredAt: catalog.collectedAt,
    collectionPath: AQUAZZURA_SCOPE.shoesPath,
    collectionLabel: "Shoes",
    sourceCategoryId: product.sourceCategoryId,
    sourceCategoryName: product.sourceCategoryName,
    sourceCategoryPath: product.sourceCategoryPath,
    sourceCategoryUrl: `${AQUAZZURA_SCOPE.origin}${product.sourceCategoryPath}`,
    isNewArrivalsCollection: false,
    hasNewBadge: false,
    variants: [{
      title: product.productName,
      color: product.color,
      sku: product.sku,
      imageUrl: product.images[0] ?? null,
      images: [...product.images],
    }],
  }));
}
