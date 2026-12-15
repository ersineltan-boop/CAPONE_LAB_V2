import { createNotVerifiedNewness } from "../../newArrivals/newness";
import type { ModelFamily, ModelFamilyVariant } from "../../modelFamily/types";
import type { PrimaryFootwearCategory } from "../../taxonomy/types";
import type { FootwearCategory, PilotProduct } from "../../collector/types";
import { AQUAZZURA_SCOPE } from "./scope";
import type { AquazzuraCatalog, AquazzuraColorway } from "./types";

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
