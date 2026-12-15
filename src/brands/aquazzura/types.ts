import type { FootwearCategory } from "../../collector/types";

export type AquazzuraCatalogStatus = "FULL" | "PARTIAL" | "BLOCKED" | "FAILED";

/** Justified exclusions stay reconcilable. Blocking reasons close FULL. */
export type AquazzuraExclusionReason =
  | "bag"
  | "jewelry"
  | "home"
  | "accessory"
  | "mens"
  | "kids"
  | "non-footwear"
  | "not-visible"
  | "ambiguous-product-type"
  | "missing-identity"
  | "missing-gallery"
  | "missing-size"
  | "missing-color";

export interface AquazzuraScope {
  brand: "AQUAZZURA";
  slug: "aquazzura";
  /** Official EU English storefront. Other locales are a different catalog. */
  storefront: "eu_en";
  origin: "https://www.aquazzura.com";
  shoesCategoryId: "3";
  shoesPath: "/eu_en/shoes";
  shoesUrl: "https://www.aquazzura.com/eu_en/shoes";
  listingPath: "/magento/eu_en/filters";
  mediaRoot: "https://media.aquazzura.com/media/catalog/product";
}

export interface AquazzuraSize {
  size: string;
  displaySize: string;
  sku: string;
  ean: string | null;
  selectable: boolean | null;
}

export interface AquazzuraRelatedColorway {
  sku: string;
  productUrl: string;
  color: string | null;
}

export interface AquazzuraColorway {
  productId: string;
  sku: string;
  modelCode: string;
  colorwayCode: string;
  productName: string;
  productUrl: string;
  color: string;
  category: FootwearCategory;
  sourceCategoryId: string;
  sourceCategoryName: string;
  sourceCategoryPath: string;
  categoryIds: string[];
  images: string[];
  sizes: AquazzuraSize[];
  heelHeight: string | null;
  heelClass: string | null;
  sizeGuide: string | null;
  priceEur: number | null;
  /** Explicit Magento flag only. New-arrivals category membership is not a badge. */
  isNew: boolean;
  hasNewBadge: boolean;
  listedInNewArrivalsShoes: boolean;
  relatedColorways: AquazzuraRelatedColorway[];
}

export interface AquazzuraExclusion {
  productId: string;
  sku: string | null;
  productName: string | null;
  productUrl: string | null;
  reason: AquazzuraExclusionReason;
  detail: string;
}

export interface AquazzuraCatalog {
  scope: AquazzuraScope;
  collectedAt: string;
  status: AquazzuraCatalogStatus;
  blocker: string | null;
  sourceReportedTotal: number | null;
  sourceReportedTotalAtEnd: number | null;
  pagesVisited: number;
  paginationExhausted: boolean;
  hitPageCap: boolean;
  listedCount: number;
  accepted: AquazzuraColorway[];
  excluded: AquazzuraExclusion[];
  errors: string[];
  families: number;
  newProducts: number;
  listedInNewArrivalsShoes: number;
  categoryCounts: Record<string, number>;
}

export interface AquazzuraPublishDecision {
  publish: boolean;
  retainPrevious: boolean;
  blocker: string | null;
}

export interface AquazzuraHttpResult {
  ok: boolean;
  status: number;
  text: string;
  url: string;
  error?: string;
}

export interface AquazzuraHttp {
  fetchText(
    url: string,
    options?: { delayMs?: number; timeoutMs?: number },
  ): Promise<AquazzuraHttpResult>;
}
