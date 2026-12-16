import { fetchText } from "../collector/http";
import {
  collectLevelShoes, LEVEL_SHOES_BASE, LEVEL_SHOES_ID, levelShoesAccessChallenge, levelShoesItemToPilot, levelShoesListing,
} from "../collector/levelShoes";
import { mergeProductRecords, normalizeProductUrl } from "../collector/mergeProducts";
import type { PilotProduct } from "../collector/types";
import type { MarketplaceRefreshCandidate } from "./automation";
import { isExcludedMarketplaceBrand } from "./marketplacePolicy";
import type { VerifiedCategoryScope } from "./verifiedCategoryScopes";

// These links come from the official women's shoes category navigation. On the
// public www storefront ?page=2 expands the initial window to at most 100 cards.
// Only a single window containing the entire category can qualify for replay.
const scopes = [
  "espadrilles", "sneakers/ballet", "sneakers/high-tops",
  "sports-performance/hiking", "sports-performance/racquet-sports", "sports-performance/training",
].map(path => {
  const url = `${LEVEL_SHOES_BASE}/women/shoes/${path}`;
  return { url, request: path.startsWith("sports-performance/") ? url : `${url}?page=2` };
});
export const LEVEL_SHOES_VERIFIED_CATEGORY_URLS = new Set(scopes.map(scope => scope.url));
const blocked = /HTTP (?:401|403|429)\b|access blocked|human verification/i;

export function isLevelShoesProductUrl(url: string): boolean {
  return /^https:\/\/www\.levelshoes\.com\/[a-z0-9-]+\.html$/i.test(url);
}

async function readScope(scope: typeof scopes[number], at: string) {
  const response = await fetchText(scope.request, { delayMs: 1000 });
  if ((response.ok || response.status === 503) && levelShoesAccessChallenge(response.text)) {
    throw new Error("access blocked by a challenge");
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const state = levelShoesListing(response.text);
  const path = new URL(scope.url).pathname.slice(1);
  const total = state?.pagination?.totalCount;
  if (response.url !== scope.request || state?.urlPath !== `${path}.html` ||
      state.analytics?.categoryPath !== path || state.pagination?.page !== 0 ||
      !total || !Number.isSafeInteger(total) || state.pagination.size !== total ||
      state.products.length !== total || total > 100) {
    throw new Error(`unverified storefront scope or incomplete window (${state?.products.length ?? 0}/${total ?? "?"})`);
  }
  const ids = new Set<number>();
  const urls = new Set<string>();
  return state.products.map(item => {
    const id = item.id;
    const sku = item.vpn?.trim();
    const url = item.action?.url;
    if (!id || !Number.isSafeInteger(id) || id < 1 || ids.has(id) ||
        String(id) !== item.analytics?.productGroupID || item.analytics.category1 !== "Shoes" ||
        !/^(?:Women|Unisex)$/i.test(item.analytics.gender ?? "") ||
        !sku || sku !== item.analytics.sku || sku !== item.action?.vpn ||
        !url || !isLevelShoesProductUrl(url) || urls.has(normalizeProductUrl(url)) ||
        item.action.type !== "pdp" || url !== `${LEVEL_SHOES_BASE}/${item.action.urlPath}` ||
        !item.name?.trim() || !item.brandName?.trim() ||
        !item.imagePreviewGallery?.every(image => image.url?.startsWith("https://assets.levelshoes.com/"))) {
      throw new Error("unverified or repeated product identity");
    }
    const product = levelShoesItemToPilot(item, scope.url, at);
    if (!product || product.brand !== item.brandName.trim() || (product.images?.length ?? 0) < 2) {
      throw new Error("missing source product or gallery");
    }
    ids.add(id);
    urls.add(normalizeProductUrl(url));
    return { id, product: {
      ...product, isNewArrivalsCollection: false, hasNewBadge: false,
      variants: product.variants.map(variant => ({ ...variant, sku, imageUrl: product.imageUrl, images: product.images })),
    } };
  });
}

export async function collectLevelShoesCandidate(): Promise<MarketplaceRefreshCandidate> {
  const root = await collectLevelShoes({ requireStorefront: true, maxDurationMs: 10 * 60_000 });
  const errors = [...root.errors];
  const eligible = (products: PilotProduct[]) => products.filter(p => !isExcludedMarketplaceBrand(p.brand)).length;
  if (root.coverageStatus === "FULL" || root.coverageStatus === "FAILED" || errors.some(e => blocked.test(e))) {
    return {
      sourceId: LEVEL_SHOES_ID, products: root.products, coverageStatus: root.coverageStatus,
      sourceTotal: root.sourceReportedProductCount, rawCollected: root.uniqueSourceProducts,
      eligibleTotal: root.sourceReportedProductCount == null ? null :
        root.sourceReportedProductCount - (root.products.length - eligible(root.products)),
      paginationExhausted: root.paginationExhausted, errors, newnessVerified: root.coverageStatus === "FULL",
    };
  }

  const verifiedScopes: VerifiedCategoryScope[] = [];
  const products = new Map<string, PilotProduct>();
  for (const scope of scopes) {
    const epochStartedAt = new Date().toISOString();
    try {
      const rows = await readScope(scope, epochStartedAt);
      const replay = await readScope(scope, epochStartedAt);
      if (JSON.stringify(rows) !== JSON.stringify(replay)) throw new Error("category changed during replay");
      for (const { product } of rows) {
        const key = normalizeProductUrl(product.productUrl);
        const previous = products.get(key);
        products.set(key, previous ? mergeProductRecords(previous, product) : product);
      }
      verifiedScopes.push({
        url: scope.url, epochStartedAt, checkedAt: new Date().toISOString(),
        sourceTotal: rows.length, rawCollected: rows.length, productUrls: rows.map(row => row.product.productUrl),
        coverageStatus: "FULL", paginationExhausted: true,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      errors.push(`${scope.url}: ${reason}`);
      if (blocked.test(reason)) break;
    }
  }
  const rows = [...products.values()];
  const verified = rows.length > 0 && !errors.some(e => blocked.test(e));
  return {
    sourceId: LEVEL_SHOES_ID, products: verified ? rows : [],
    coverageStatus: verified ? "PARTIAL" : "FAILED",
    publicationMode: verified ? "verified-categories" : undefined,
    verifiedScopes: verified ? verifiedScopes : undefined,
    sourceTotal: root.sourceReportedProductCount, rawCollected: verified ? rows.length : 0,
    eligibleTotal: verified ? eligible(rows) : null, paginationExhausted: false, newnessVerified: false,
    collectionProgress: { rootProducts: root.uniqueSourceProducts, rootTotal: root.sourceReportedProductCount },
    errors,
  };
}
