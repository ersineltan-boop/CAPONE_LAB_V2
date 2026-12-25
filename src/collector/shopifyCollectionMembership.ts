import { fetchJson, sleep } from "./http";
import { mergeProductCatalog } from "./mergeProducts";
import {
  listShopifyCollections,
  shopifyProductToPilot,
} from "./shopify";
import type { PilotProduct, PilotSourceConfig } from "./types";
import { isWomensNewArrivalsCollection, planWomensCollections } from "../brands/wave50/collections";
import { isNewArrivalsCollectionPath } from "../newArrivals/detectNewness";
import { slugifyCategoryId } from "../source/sourceCategories";
import { normalizeProductImageUrls } from "../images/resolveImageQuality";
import {
  FULL_COLLECTION_CRAWL_CAP,
  FULL_COLLECTION_PAGE_CAP,
  FULL_PRODUCTS_PER_PAGE,
} from "./fullCoveragePaths";
import {
  collectionCrawlRank,
  isLikelyProductNamedCollection,
  isPromoFootwearCollection,
  isWomensFootwearCollection,
} from "./shopifyCollectionFilter";

export {
  isLikelyProductNamedCollection,
  isPromoFootwearCollection,
  isWomensFootwearCollection,
};

interface ShopifyListingProduct {
  title: string;
  handle: string;
  images?: Array<{ src?: string }>;
  variants?: Array<{ featured_image?: { src?: string } | null }>;
}

export interface ShopifyCollectionMeta {
  handle: string;
  title: string;
  productsCount: number;
  path: string;
  url: string;
}

function canonicalProductUrl(baseUrl: string, handle: string): string {
  return `${baseUrl.replace(/\/$/, "")}/products/${handle}`;
}

function collectionCategory(
  baseUrl: string,
  path: string,
  title: string,
): NonNullable<PilotProduct["sourceCategories"]>[number] {
  return {
    categoryId: slugifyCategoryId(title),
    categoryName: title,
    categoryPath: path,
    categoryUrl: `${baseUrl.replace(/\/$/, "")}${path}`,
  };
}

function overlayMembershipProduct(
  raw: ShopifyListingProduct,
  config: PilotSourceConfig,
  discoveredAt: string,
  collection: ShopifyCollectionMeta,
): PilotProduct {
  const category = collectionCategory(config.baseUrl, collection.path, collection.title);
  const images = normalizeProductImageUrls([
    ...(raw.images ?? []).map((image) => image.src),
    ...(raw.variants ?? []).map((variant) => variant.featured_image?.src),
  ]);
  return {
    source: config.id,
    brand: config.brand,
    productName: raw.title,
    productUrl: canonicalProductUrl(config.baseUrl, raw.handle),
    imageUrl: images[0] ?? null,
    images,
    category: "OTHER_FOOTWEAR",
    color: null,
    material: null,
    toeShape: null,
    heelType: null,
    heelHeight: null,
    details: null,
    discoveredAt,
    collectionPath: collection.path,
    collectionLabel: collection.title,
    sourceCategoryId: category.categoryId,
    sourceCategoryName: category.categoryName,
    sourceCategoryPath: collection.path,
    sourceCategoryUrl: category.categoryUrl,
    sourceCategories: [category],
    isNewArrivalsCollection: isNewArrivalsCollectionPath(collection.path) ||
      isNewArrivalsCollectionPath(collection.handle) ||
      isNewArrivalsCollectionPath(collection.title),
    hasNewBadge: false,
    variants: [],
  };
}

function checkMembershipTime(deadline?: number) {
  if (deadline !== undefined && Date.now() >= deadline) throw new Error("Collection membership deadline reached");
}

export async function paginateShopifyCollectionProducts(
  config: PilotSourceConfig,
  collection: ShopifyCollectionMeta,
  options: {
    discoveredAt: string;
    knownUrls: Set<string>;
    maxPages?: number;
    deadline?: number;
  },
): Promise<{ products: PilotProduct[]; pagesTraversed: number; errors: string[] }> {
  const products: PilotProduct[] = [];
  const errors: string[] = [];
  const maxPages = options.maxPages ?? FULL_COLLECTION_PAGE_CAP;
  let pagesTraversed = 0;
  const seenHandles = new Set<string>();

  for (let page = 1; page <= maxPages; page += 1) {
    checkMembershipTime(options.deadline);
    const url = `${config.baseUrl.replace(/\/$/, "")}${collection.path}/products.json?limit=${FULL_PRODUCTS_PER_PAGE}&page=${page}`;
    const result = await fetchJson<{ products?: ShopifyListingProduct[] }>(url, 900);
    pagesTraversed = page;
    checkMembershipTime(options.deadline);
    if (!result.ok || !result.data) {
      errors.push(result.error ?? `Failed ${url}`);
      break;
    }
    if (!Array.isArray(result.data.products)) {
      errors.push(`Invalid Shopify membership products payload: ${url}`);
      break;
    }
    const batch = result.data.products;
    if (batch.length === 0) break;
    let newHandles = 0;
    for (const raw of batch) {
      const productUrl = canonicalProductUrl(config.baseUrl, raw.handle);
      const key = productUrl.toLowerCase().replace(/\/$/, "");
      if (seenHandles.has(key)) continue;
      seenHandles.add(key);
      newHandles += 1;
      const mapped = shopifyProductToPilot(
        raw,
        config,
        options.discoveredAt,
        collection.path,
        collection.title,
      );
      if (mapped) {
        mapped.isNewArrivalsCollection = Boolean(mapped.isNewArrivalsCollection) ||
          isWomensNewArrivalsCollection(collection.handle, collection.title);
        products.push(mapped);
        continue;
      }
      if (options.knownUrls.has(key)) {
        products.push(overlayMembershipProduct(raw, config, options.discoveredAt, collection));
      }
    }
    if (newHandles === 0 || batch.length < FULL_PRODUCTS_PER_PAGE) break;
    if (page === maxPages) errors.push(`Membership page cap reached for ${collection.path}`);
    await sleep(550);
  }

  return { products, pagesTraversed, errors };
}

export interface ShopifyMembershipResult {
  products: PilotProduct[];
  discoveredCollections: ShopifyCollectionMeta[];
  crawledCollections: ShopifyCollectionMeta[];
  skippedCollections: ShopifyCollectionMeta[];
  pagesTraversed: number;
  errors: string[];
  verifiedNewArrivalPaths?: string[];
}

export async function collectShopifyCollectionMembership(
  config: PilotSourceConfig,
  options?: { knownProductUrls?: Iterable<string>; maxCollections?: number; onlyNewCollections?: boolean; deadline?: number },
): Promise<ShopifyMembershipResult> {
  const discoveredAt = new Date().toISOString();
  checkMembershipTime(options?.deadline);
  const pinnedNewPaths = config.verifiedNewArrivalPaths ?? [];
  // A pinned refresh needs only the approved roots, not thousands of unrelated
  // brand/campaign collections. Validate each pinned resource independently.
  const listed = options?.onlyNewCollections && pinnedNewPaths.length
    ? await (async () => {
      const collections: Array<{handle: string; title: string; productsCount: number}> = [];
      const errors: string[] = [];
      for (const path of pinnedNewPaths) {
        checkMembershipTime(options?.deadline);
        const response = await fetchJson<{collection?: {handle?: string; title?: string; products_count?: number}}>(`${config.baseUrl.replace(/\/$/, "")}${path}.json`, 300);
        const collection = response.data?.collection;
        if (!response.ok || !collection?.handle || `/collections/${collection.handle}` !== path) {
          errors.push(response.error ?? `Verified New Arrivals collection missing or changed: ${path}`);
          continue;
        }
        collections.push({handle: collection.handle, title: collection.title ?? collection.handle, productsCount: collection.products_count ?? 0});
      }
      return {collections, errors};
    })()
    : await listShopifyCollections(config.baseUrl, options?.deadline);
  checkMembershipTime(options?.deadline);
  // In the scheduled scan even a partial membership cannot be applied. Stop
  // at the first failed request, preserving the other stores' time and data.
  if (options?.deadline !== undefined && listed.errors.length) throw new Error(listed.errors[0]);
  const discovered: ShopifyCollectionMeta[] = listed.collections.map((collection) => ({
    handle: collection.handle,
    title: collection.title,
    productsCount: collection.productsCount,
    path: `/collections/${collection.handle}`,
    url: `${config.baseUrl.replace(/\/$/, "")}/collections/${collection.handle}`,
  }));
  // Official collection names establish membership evidence; products still pass
  // the footwear gate (or match a previously known footwear URL).
  const verifiedNewPaths = new Set(pinnedNewPaths.length
    ? pinnedNewPaths
    : planWomensCollections(discovered).newArrivalsPaths);
  const footwear = discovered
    .filter((collection) => collection.productsCount > 0 || verifiedNewPaths.has(collection.path))
    .filter(
      (collection) =>
        verifiedNewPaths.has(collection.path) || !isLikelyProductNamedCollection(
          collection.handle,
          collection.title,
          collection.productsCount,
        ),
    )
    .filter((collection) =>
      isWomensFootwearCollection(collection.handle, collection.title) ||
      verifiedNewPaths.has(collection.path),
    )
    .filter((collection) => !options?.onlyNewCollections || verifiedNewPaths.has(collection.path))
    .sort(
      (a, b) =>
        collectionCrawlRank(a) - collectionCrawlRank(b) || b.productsCount - a.productsCount,
    );
  const maxCollections = options?.maxCollections ?? FULL_COLLECTION_CRAWL_CAP;
  const crawled = footwear.slice(0, maxCollections);
  const skipped = footwear.slice(maxCollections);
  if (options?.deadline !== undefined && skipped.length) {
    throw new Error(`Membership collection cap reached; ${skipped.length} would be skipped`);
  }
  const knownUrls = new Set(
    [...(options?.knownProductUrls ?? [])].map((url) => url.toLowerCase().replace(/\/$/, "")),
  );

  let products: PilotProduct[] = [];
  let pagesTraversed = 0;
  const errors = [...listed.errors];
  for (const path of config.verifiedNewArrivalPaths ?? []) {
    if (!discovered.some((collection) => collection.path === path)) {
      errors.push(`Verified New Arrivals collection missing: ${path}`);
    }
  }

  if (options?.deadline !== undefined && errors.length) throw new Error(errors[0]);
  for (const collection of crawled) {
    const page = await paginateShopifyCollectionProducts(config, collection, {
      discoveredAt,
      knownUrls,
      deadline: options?.deadline,
    });
    if (options?.deadline !== undefined && page.errors.length) throw new Error(page.errors[0]);
    if (verifiedNewPaths.has(collection.path)) {
      for (const product of page.products) product.isNewArrivalsCollection = true;
    }
    pagesTraversed += page.pagesTraversed;
    errors.push(...page.errors);
    products = mergeProductCatalog(products, page.products);
    await sleep(400);
  }

  checkMembershipTime(options?.deadline);
  return {
    products,
    discoveredCollections: discovered,
    crawledCollections: crawled,
    skippedCollections: skipped,
    pagesTraversed,
    errors,
    verifiedNewArrivalPaths: [...verifiedNewPaths],
  };
}

/** Apply a complete pinned New Arrivals scan without deleting research products. */
export function mergeVerifiedShopifyMembership(
  config: PilotSourceConfig,
  catalog: readonly PilotProduct[],
  collected: ShopifyMembershipResult,
): PilotProduct[] {
  const pinned = [...new Set([
    ...(config.verifiedNewArrivalPaths ?? []),
    ...(collected.verifiedNewArrivalPaths ?? []),
  ])];
  if (pinned.length === 0) return mergeProductCatalog(catalog, collected.products);
  if (collected.errors.length > 0 || !pinned.every((path) =>
    collected.crawledCollections.some((collection) => collection.path === path),
  )) return [...catalog];

  const currentNewUrls = new Set(collected.products
    .filter((product) => product.isNewArrivalsCollection)
    .map((product) => product.productUrl.toLowerCase().replace(/\/$/, "")));
  return mergeProductCatalog(catalog, collected.products).map((product) => {
    if (product.source !== config.id) return product;
    if (currentNewUrls.has(product.productUrl.toLowerCase().replace(/\/$/, ""))) {
      return { ...product, isNewArrivalsCollection: true };
    }
    const oldNewPath = isNewArrivalsCollectionPath(product.collectionPath);
    const oldNewSourcePath = isNewArrivalsCollectionPath(product.sourceCategoryPath);
    return {
      ...product,
      isNewArrivalsCollection: false,
      ...(oldNewPath ? { collectionPath: null, collectionLabel: null } : {}),
      ...(oldNewSourcePath ? {
        sourceCategoryId: null, sourceCategoryName: null,
        sourceCategoryPath: null, sourceCategoryUrl: null,
      } : {}),
      sourceCategories: (product.sourceCategories ?? []).filter((category) =>
        !isNewArrivalsCollectionPath(category.categoryPath ?? category.categoryUrl),
      ),
    };
  });
}
