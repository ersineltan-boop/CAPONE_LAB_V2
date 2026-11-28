import { collectNetAPorterScope } from "../collector/netAPorter";
import { isExcludedMarketplaceBrand } from "./marketplacePolicy";
import type { MarketplaceRefreshCandidate } from "./automation";

export async function collectNetAPorterCandidate(): Promise<MarketplaceRefreshCandidate> {
  const result = await collectNetAPorterScope();
  const verified = result.status === "FULL" && result.paginationExhausted && result.sourceTotal !== null;
  return {
    sourceId: result.sourceId,
    products: result.products,
    coverageStatus: verified ? "PARTIAL" : "FAILED",
    sourceTotal: result.sourceTotal,
    rawCollected: result.rawCollected,
    eligibleTotal: result.products.filter(product => !isExcludedMarketplaceBrand(product.brand)).length,
    paginationExhausted: result.paginationExhausted,
    errors: result.errors,
    publicationMode: verified ? "verified-categories" : undefined,
    verifiedScopes: verified ? [{
      url: result.scope,
      sourceTotal: result.sourceTotal!,
      rawCollected: result.rawCollected,
      productUrls: result.products.map(product => product.productUrl),
      checkedAt: result.checkedAt,
      coverageStatus: "FULL",
      paginationExhausted: true,
    }] : undefined,
  };
}
