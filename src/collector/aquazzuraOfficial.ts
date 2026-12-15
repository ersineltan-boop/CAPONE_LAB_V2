import type { CollectionAttemptResult } from "./collectWithFallback";
import { defaultOnboardingHttp } from "../onboarding/http";
import { aquazzuraPilotProducts } from "../brands/aquazzura/delivery";
import { collectAquazzuraWomensShoes } from "../brands/aquazzura/collect";
import { AQUAZZURA_SCOPE } from "../brands/aquazzura/scope";

/** Registry collect. A catalog that is not FULL returns no products and keeps the error. */
export async function collectAquazzuraOfficial(): Promise<CollectionAttemptResult> {
  const catalog = await collectAquazzuraWomensShoes(defaultOnboardingHttp);
  const full = catalog.status === "FULL";
  return {
    products: full ? aquazzuraPilotProducts(catalog) : [],
    discoveredLinks: new Set(catalog.accepted.map((product) => product.productUrl)),
    errors: full ? [] : [catalog.blocker ?? catalog.errors[0] ?? catalog.status],
    method: "custom-adapter",
    pagesTraversed: catalog.pagesVisited,
    rawProductUrlsDiscovered: catalog.listedCount,
    paginationExhausted: catalog.paginationExhausted,
    sourceReportedProductCount: catalog.sourceReportedTotal,
    hitCollectionCrawlCap: catalog.hitPageCap,
    collectionsCrawled: [AQUAZZURA_SCOPE.shoesPath],
    excludedOutOfScopeCount: catalog.excluded.length,
  };
}
