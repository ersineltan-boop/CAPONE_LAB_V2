import { inferFootwearCategoryFromSignals } from "../collector/footwearGate";
import { collectModaOperandiAllShoes, MODA_OPERANDI_ALL_SHOES_URL, MODA_OPERANDI_NEW_IN_URL, type ModaOperandiNewInReport } from "../collector/modaOperandiNewIn";
import type { MarketplaceRefreshCandidate } from "./automation";
import { isExcludedMarketplaceBrand } from "./marketplacePolicy";

export function buildModaOperandiCandidate(result: ModaOperandiNewInReport): MarketplaceRefreshCandidate {
  const verified = result.status === "FULL" && result.scope === MODA_OPERANDI_NEW_IN_URL &&
    !result.errors.length && result.paginationExhausted && result.listingReplayed &&
    result.sourceTotal !== null && result.rawCollected === result.sourceTotal && result.products.length === result.sourceTotal;
  const products = verified ? result.products.map(product => ({
    ...product,
    category: product.category === "OTHER_FOOTWEAR"
      ? inferFootwearCategoryFromSignals({ title: product.productName, productType: product.sourceProductType }) ?? product.category
      : product.category,
    collectionPath: product.sourceCategoryPath ?? null,
    collectionLabel: product.sourceCategoryName ?? null,
    isNewArrivalsCollection: false,
    hasNewBadge: false,
    sourceCategories: [{
      categoryId: "new-in",
      categoryName: "New In",
      categoryPath: "/women/products/new/shoes",
      categoryUrl: MODA_OPERANDI_NEW_IN_URL,
    }, ...(product.sourceCategories ?? [])],
  })) : [];
  return {
    sourceId: "moda-operandi",
    products,
    coverageStatus: verified ? "PARTIAL" : "FAILED",
    sourceTotal: result.sourceTotal,
    rawCollected: result.rawCollected,
    eligibleTotal: products.filter(product => !isExcludedMarketplaceBrand(product.brand)).length,
    paginationExhausted: result.paginationExhausted,
    errors: result.errors,
    publicationMode: verified ? "verified-categories" : undefined,
    verifiedScopes: verified ? [{
      url: result.scope,
      sourceTotal: result.sourceTotal!,
      rawCollected: result.rawCollected,
      productUrls: products.map(product => product.productUrl),
      checkedAt: result.checkedAt,
      coverageStatus: "FULL",
      paginationExhausted: true,
    }] : undefined,
  };
}

export async function collectModaOperandiCandidate(
  collect: typeof collectModaOperandiAllShoes = collectModaOperandiAllShoes,
): Promise<MarketplaceRefreshCandidate> {
  const { products, checkedAt, sourceTotal } = await collect();
  return {
    sourceId: "moda-operandi",
    products,
    coverageStatus: "PARTIAL",
    sourceTotal,
    rawCollected: products.length,
    eligibleTotal: products.filter(product => !isExcludedMarketplaceBrand(product.brand)).length,
    paginationExhausted: true,
    errors: [],
    publicationMode: "verified-categories",
    verifiedScopes: [{
      url: MODA_OPERANDI_ALL_SHOES_URL,
      sourceTotal,
      rawCollected: products.length,
      productUrls: products.map(product => product.productUrl),
      checkedAt,
      coverageStatus: "FULL",
      paginationExhausted: true,
    }],
  };
}
