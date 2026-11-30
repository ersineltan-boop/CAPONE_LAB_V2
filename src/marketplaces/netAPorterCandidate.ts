import { collectNetAPorterScope, type NetAPorterScopeReport } from "../collector/netAPorter";
import { mergeProductRecords } from "../collector/mergeProducts";
import type { PilotProduct } from "../collector/types";
import { isExcludedMarketplaceBrand } from "./marketplacePolicy";
import type { MarketplaceRefreshCandidate } from "./automation";
import type { VerifiedCategoryScope } from "./verifiedCategoryScopes";

export function buildNetAPorterCandidate(results: readonly NetAPorterScopeReport[]): MarketplaceRefreshCandidate {
  const products = new Map<string, PilotProduct>();
  const verifiedScopes: VerifiedCategoryScope[] = [];
  const errors = results.flatMap(result => result.errors);
  for (const result of results) {
    if (result.status !== "FULL" || result.errors.length || !result.paginationExhausted ||
        result.sourceTotal === null || result.sourceTotal !== result.products.length ||
        result.rawCollected !== result.sourceTotal) continue;
    for (const product of result.products) {
      const previous = products.get(product.productUrl);
      products.set(product.productUrl, previous ? mergeProductRecords(previous, product) : product);
    }
    verifiedScopes.push({
      url: result.scope,
      sourceTotal: result.sourceTotal,
      rawCollected: result.rawCollected,
      productUrls: result.products.map(product => product.productUrl),
      checkedAt: result.checkedAt,
      coverageStatus: "FULL",
      paginationExhausted: true,
    });
  }

  const verified = verifiedScopes.length > 0;
  const rows = [...products.values()];
  return {
    sourceId: "net-a-porter",
    products: rows,
    coverageStatus: verified ? "PARTIAL" : "FAILED",
    sourceTotal: verified ? rows.length : null,
    rawCollected: rows.length,
    eligibleTotal: rows.filter(product => !isExcludedMarketplaceBrand(product.brand)).length,
    paginationExhausted: verified && results.every(result => result.paginationExhausted),
    errors,
    publicationMode: verified ? "verified-categories" : undefined,
    verifiedScopes: verified ? verifiedScopes : undefined,
  };
}

export async function collectNetAPorterCandidate(): Promise<MarketplaceRefreshCandidate> {
  const results: NetAPorterScopeReport[] = [];
  for (const scope of ["espadrilles", "ballet-flats", "loafers"] as const) {
    const result = await collectNetAPorterScope({ scope });
    results.push(result);
    if (result.errors.some(error => /HTTP (401|403|429)\b|human verification/i.test(error))) break;
  }
  return buildNetAPorterCandidate(results);
}
