import type { ModelFamily } from "../modelFamily/types";

export interface CatalogBrandSummary {
  brandId: string;
  brandName: string;
  country: string;
  productCount: number;
  verifiedNewCount: number;
  images: string[];
  previewModels?: Array<{ name: string; image: string }>;
  brandFreshness?: CatalogSourceFreshness;
}

export interface CatalogMarketplaceSummary {
  sourceId: string;
  name: string;
  country?: string;
  productCount: number;
  brandCount: number;
  categoryCount: number;
  verifiedNewCount: number;
  images: string[];
  previewModels?: Array<{ name: string; brand: string; image: string }>;
  marketplaceFreshness?: CatalogSourceFreshness;
  marketplaceCoverage?: CatalogShard["coverage"];
  refreshAttempt?: MarketplaceRefreshAttempt;
}

export const MARKETPLACE_REFRESH_STATUS_PATH = "data/multibrand/model-families/marketplace-refresh-status.json";

export interface MarketplaceRefreshAttempt {
  /** Earliest permitted retry after an actual access denial, not a scheduled run. */
  retryAt?: string;
  at: string;
  outcome: "updated" | "access" | "verification" | "error";
}

export interface CatalogSummary {
  generatedAt: string;
  brands: CatalogBrandSummary[];
  marketplaces: CatalogMarketplaceSummary[];
}

export interface CatalogSourceFreshness {
  kind: "verified-update" | "official-product-check";
  at: string;
}

export interface CatalogShard {
  brandFreshness?: CatalogSourceFreshness;
  marketplaceFreshness?: CatalogSourceFreshness;
  coverage?: {
    status: "FULL" | "PARTIAL";
    ready: number;
    pending: number;
    addedProducts?: number;
    unmapped?: number;
    lastVerifiedAt?: string;
    verifiedProductCount?: number;
    refreshedCategories?: Array<{ url: string; products: number; checkedAt: string }>;
  };
  id: string;
  kind: "brand" | "marketplace";
  families: ModelFamily[];
}

export interface BrandUpdateEvidence {
  cloudVerifiedAt?: string;
  officialCheckedAt?: string;
  verifiedAt?: string;
  coverage?: CatalogShard["coverage"];
}

export interface FamilyLocator {
  brandId?: string;
  marketplaceId?: string;
}

export interface CatalogIdIndex {
  generatedAt: string;
  families: Record<string, FamilyLocator>;
}

export const CATALOG_PUBLIC_BASE = "/data/catalog";
export const VISUAL_PUBLIC_BASE = "/data/catalog/visual";
export const MAX_BRAND_CARD_IMAGES = 1;
export const MAX_DELIVERY_IMAGES = 24;
export const MAX_VISUAL_CARD_IMAGES = 8;
export const MAX_VARIANT_IMAGES = 8;
export const BRAND_DETAIL_BATCH = 48;
export const VISUAL_DETAIL_BATCH = 48;
