import { fetchText } from "../collector/http";
import {
  collectLevelShoes, LEVEL_SHOES_BASE, LEVEL_SHOES_ID, levelShoesAccessChallenge, levelShoesItemToPilot, levelShoesListing,
} from "../collector/levelShoes";
import { mergeProductRecords, normalizeProductUrl } from "../collector/mergeProducts";
import type { PilotProduct } from "../collector/types";
import type { MarketplaceRefreshCandidate } from "./automation";
import { isExcludedMarketplaceBrand } from "./marketplacePolicy";
import {
  assertDesignerListing, designerCategoryId, designerDirectoryUrl, designerUrl, labelKey, levelDesignerLeaves,
  levelDesigners, resolveLevelDesignerRoutes,
  type LevelDesigner, type LevelDesignerScope,
} from "./levelShoesDesigners";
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
  // Some public PDP links (e.g. love-65-pumps) have no extension. They
  // must still agree with the card's pdp action, path, VPN and group ID.
  return /^https:\/\/www\.levelshoes\.com\/(?:[a-z0-9-]+\.html|[a-z0-9]+(?:-[a-z0-9]+){2,})$/i.test(url);
}

type Window = { url: string; request: string; designer?: LevelDesignerScope };
const designerWindow = (designer: LevelDesignerScope): Window => {
  const url = designerUrl(designer);
  return { url, request: url + "?page=2", designer };
};

async function storefront(request: string) {
  const response = await fetchText(request, { delayMs: 1000 });
  if ((response.ok || response.status === 503) && levelShoesAccessChallenge(response.text)) {
    throw new Error("access blocked by a challenge");
  }
  if (!response.ok) throw new Error("HTTP " + response.status);
  if (response.url !== request) throw new Error("unexpected public listing URL");
  return response.text;
}

async function listing(scope: Window, navigationOnly = false) {
  const state = levelShoesListing(await storefront(scope.request));
  if (!state) throw new Error("unverified storefront URL or country");
  if (scope.designer) assertDesignerListing(state, scope.designer, navigationOnly);
  return state;
}

async function readScope(scope: Window, at: string) {
  const state = await listing(scope);
  const path = new URL(scope.url).pathname.slice(1);
  const total = state.pagination?.totalCount;
  if ((!scope.designer && (state.urlPath !== path + ".html" || state.analytics?.categoryPath !== path)) ||
      state.pagination?.page !== 0 || !total || !Number.isSafeInteger(total) || state.pagination.size !== total ||
      state.products.length !== total || total > 100) {
    throw new Error("unverified storefront scope or incomplete window (" + state.products.length + "/" + (total ?? "?") + ")");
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
    if (scope.designer) {
      // A shoe may have both a category URL and a designer URL. Retain both
      // source references even when the product taxonomy is identical.
      const categoryId = designerCategoryId(scope.designer, product.sourceCategoryName);
      product.sourceCategoryId = categoryId;
      product.sourceCategories = product.sourceCategories?.map(ref => ({ ...ref, categoryId }));
    }
    ids.add(id);
    urls.add(normalizeProductUrl(url));
    return { id, product: {
      ...product, isNewArrivalsCollection: false, hasNewBadge: false,
      variants: product.variants.map(variant => ({ ...variant, sku, imageUrl: product.imageUrl, images: product.images })),
    } };
  });
}

export async function collectLevelShoesCandidate(options: {
  designerBudgetMs?: number;
  // Optional recovery run restricted to selected root facet values.
  designerSlugs?: ReadonlySet<string>;
} = {}): Promise<MarketplaceRefreshCandidate> {
  let designers: LevelDesigner[] = [];
  const start = Date.now();
  const root = await collectLevelShoes({
    requireStorefront: true, maxDurationMs: 10 * 60_000,
    onStorefrontRoot: state => { designers = levelDesigners(state); },
  });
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
  const ids = new Map<number, string>();
  const keys = new Map<string, number>();
  const failed = (url: string, error: unknown) => {
    const reason = error instanceof Error ? error.message : String(error);
    errors.push(url + ": " + reason);
    return blocked.test(reason);
  };
  async function admit(scope: Window) {
    const epochStartedAt = new Date().toISOString();
    const rows = await readScope(scope, epochStartedAt);
    const replay = await readScope(scope, epochStartedAt);
    if (JSON.stringify(rows) !== JSON.stringify(replay)) throw new Error("category changed during replay");
    for (const { id, product } of rows) {
      const key = normalizeProductUrl(product.productUrl);
      const existing = products.get(key);
      if (existing && (labelKey(existing.brand) !== labelKey(product.brand) ||
          existing.variants[0]?.sku !== product.variants[0]?.sku)) {
        throw new Error("conflicting designer or SKU across categories");
      }
      if ((ids.has(id) && ids.get(id) !== key) || (keys.has(key) && keys.get(key) !== id)) {
        throw new Error("conflicting identity across categories");
      }
    }
    for (const { id, product } of rows) {
      const key = normalizeProductUrl(product.productUrl);
      keys.set(key, id);
      ids.set(id, key);
      const previous = products.get(key);
      products.set(key, previous ? mergeProductRecords(previous, product) : product);
    }
    verifiedScopes.push({
      url: scope.url, epochStartedAt, checkedAt: new Date().toISOString(),
      sourceTotal: rows.length, rawCollected: rows.length, productUrls: rows.map(row => row.product.productUrl),
      ...(scope.designer ? { levelDesigner: scope.designer } : {}),
      coverageStatus: "FULL", paginationExhausted: true,
    });
  }
  for (const scope of options.designerSlugs ? [] : scopes) {
    try { await admit(scope); }
    catch (error) { if (failed(scope.url, error)) break; }
  }

  const deadline = start + Math.min(27 * 60_000, options.designerBudgetMs ?? 22 * 60_000);
  const selected = designers.filter(d => !isExcludedMarketplaceBrand(d.name) &&
    (!options.designerSlugs || options.designerSlugs.has(d.slug)));
  let eligibleDesigners = selected;
  if (selected.length && !errors.some(e=>blocked.test(e)) && Date.now() < deadline) {
    try { eligibleDesigners = resolveLevelDesignerRoutes(await storefront(designerDirectoryUrl), selected); }
    catch (error) { failed(designerDirectoryUrl, error); }
  }
  let attempted = 0;
  let stopped = errors.some(e => blocked.test(e));
  // Rotate the first designer between runs so a bounded cycle never starves
  // the same tail. Prefer the most complete windows within each designer.
  const offset = Math.floor(start / 86_400_000) * 71 % (eligibleDesigners.length || 1);
  outer: for (const designer of [...eligibleDesigners.slice(offset), ...eligibleDesigners.slice(0, offset)]) {
    if (stopped || Date.now() >= deadline) break;
    const parent = { ...designer, path: "shoes", expected: designer.count };
    attempted++;
    const url = designerUrl(parent);
    try {
      if (designer.count <= 100) {
        try { await admit(designerWindow(parent)); continue; }
        catch (error) {
          if (failed(url, error)) { stopped = true; break; }
          // An unavailable/changed page cannot supply safe navigation.
          if (!(error instanceof Error) ||
              !/incomplete designer window|unexpected designer|unverified or repeated product identity|missing source product or gallery/.test(error.message)) continue;
        }
      }
      if (Date.now() >= deadline) break;
      const leaves = levelDesignerLeaves(await listing(designerWindow(parent), true), designer);
      if (!leaves.length) throw new Error("no complete footwear subcategories");
      for (const leaf of leaves.sort((a,b) => b.expected - a.expected)) {
        if (Date.now() >= deadline) break outer;
        const scope = designerWindow(leaf);
        try { await admit(scope); }
        catch (error) { if (failed(scope.url, error)) { stopped = true; break outer; } }
      }
    } catch (error) { stopped = failed(url, error); }
  }
  if (!stopped && Date.now() >= deadline && designers.length) errors.push("Level Shoes designer time budget reached");
  const rows = [...products.values()];
  const verified = rows.length > 0 && !errors.some(e => blocked.test(e));
  return {
    sourceId: LEVEL_SHOES_ID, products: verified ? rows : [],
    coverageStatus: verified ? "PARTIAL" : "FAILED",
    publicationMode: verified ? "verified-categories" : undefined,
    verifiedScopes: verified ? verifiedScopes : undefined,
    sourceTotal: root.sourceReportedProductCount, rawCollected: verified ? rows.length : 0,
    eligibleTotal: verified ? eligible(rows) : null, paginationExhausted: false, newnessVerified: false,
    collectionProgress: { rootProducts: root.uniqueSourceProducts, rootTotal: root.sourceReportedProductCount,
      designers: designers.length, eligibleDesigners: eligibleDesigners.length, attemptedDesigners: attempted,
      designerWindows: verifiedScopes.filter(s => s.levelDesigner).length },
    errors,
  };
}
