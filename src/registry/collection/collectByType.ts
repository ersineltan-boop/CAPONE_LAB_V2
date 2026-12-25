import { resolveCollectionPaths } from "../../collector/discoverPaths";
import {
  discoverVerifiedFootwearCollections,
  pickPreferredFootwearCollectionPaths,
} from "../../collector/discoverFootwearCollections";
import { collectHtmlListingProducts } from "../../collector/htmlListing";
import { collectSchemaOrgProducts } from "../../collector/schemaOrg";
import {
  collectShopifyCollectionProducts,
  collectShopifyFootwearBackfill,
} from "../../collector/shopify";
import type { CollectionAttemptResult } from "../../collector/collectWithFallback";
import type { CollectionMethod, PilotSourceConfig } from "../../collector/types";
import type { BrandRegistryEntry, CollectorType } from "../types/brand";
import { brandToPilotSourceConfig, resolveBrandBaseUrl } from "./brandToCollector";
import { mergeFullCoverageCollectionPaths, FULL_COLLECTION_CRAWL_CAP } from "../../collector/fullCoveragePaths";
import { isNewArrivalsCollectionPath } from "../../newArrivals/detectNewness";
import { collectDriesVanNoten, DRIES_BRAND_ID } from "../../collector/driesVanNoten";
import { collectZara, ZARA_BRAND_ID } from "../../collector/zara";
import { parseInditexLocale } from "../../onboarding/adapters";
import { collectInditexLikeBrand } from "../../onboarding/inditexLike";
import { defaultOnboardingHttp } from "../../onboarding/http";
import { collectSergioRossi } from "../../collector/sergioRossi";

export interface FootwearCollectionConfigResult {
  config: PilotSourceConfig | null;
  discoveryStatus: BrandRegistryEntry["collectionDiscoveryStatus"] | null;
  footwearCollectionPath: string | null;
  footwearCollectionUrl: string | null;
}

async function resolveFootwearCollectionConfig(
  entry: BrandRegistryEntry,
  config: PilotSourceConfig,
  options?: { fullCoverage?: boolean },
): Promise<FootwearCollectionConfigResult> {
  const preferredPaths = pickPreferredFootwearCollectionPaths(
    entry.footwearCollectionHandles,
    entry.footwearCollectionUrls?.map((url) => {
      try {
        return new URL(url).pathname.replace(/\/$/, "");
      } catch {
        return url;
      }
    }),
    config.collectionPaths,
  );

  const newArrivalPaths = [
    ...(entry.newArrivalUrls ?? []).map((url) => {
      try {
        return new URL(url).pathname.replace(/\/$/, "");
      } catch {
        return url;
      }
    }),
    ...(entry.newArrivalCollectionHandles ?? []).map((handle) =>
      handle.startsWith("/") ? handle : `/collections/${handle}`,
    ),
    ...config.collectionPaths.filter((path) => isNewArrivalsCollectionPath(path)),
  ];

  const hasPersistedDiscovery =
    (entry.collectionDiscoveryStatus === "VERIFIED" ||
      entry.collectionDiscoveryStatus === "AUTO_DISCOVERED") &&
    preferredPaths.length > 0;

  if (hasPersistedDiscovery && !options?.fullCoverage) {
    const paths = preferredPaths;
    return {
      config: {
        ...config,
        collectionPaths: paths,
        verifiedFootwearPaths: paths,
      },
      discoveryStatus: entry.collectionDiscoveryStatus ?? null,
      footwearCollectionPath: paths[0] ?? null,
      footwearCollectionUrl: entry.footwearCollectionUrls?.[0] ?? null,
    };
  }

  const baseUrl = resolveBrandBaseUrl(entry);
  if (!baseUrl) {
    return {
      config: null,
      discoveryStatus: null,
      footwearCollectionPath: null,
      footwearCollectionUrl: null,
    };
  }

  if (options?.fullCoverage) {
    return {
      config: {
        ...config,
        collectionPaths: preferredPaths.length > 0 ? preferredPaths : [...config.collectionPaths],
        verifiedFootwearPaths: preferredPaths,
      },
      discoveryStatus: entry.collectionDiscoveryStatus ?? "UNKNOWN",
      footwearCollectionPath: preferredPaths[0] ?? null,
      footwearCollectionUrl: entry.footwearCollectionUrls?.[0] ?? null,
    };
  }

  const discovered = await discoverVerifiedFootwearCollections({
    baseUrl,
    existingPaths:
      preferredPaths.length > 0
        ? [...preferredPaths, ...config.collectionPaths]
        : await resolveCollectionPaths(config),
    fullCoverage: options?.fullCoverage === true,
    maxCandidates: options?.fullCoverage ? FULL_COLLECTION_CRAWL_CAP : 16,
  });

  const mergedPaths = mergeFullCoverageCollectionPaths({
    persistedPaths: preferredPaths,
    collectionPaths: config.collectionPaths,
    discoveredPaths: discovered.verifiedPaths,
    newArrivalPaths,
  });

  if (mergedPaths.length === 0) {
    return {
      config: null,
      discoveryStatus: discovered.status,
      footwearCollectionPath: null,
      footwearCollectionUrl: null,
    };
  }

  return {
    config: {
      ...config,
      collectionPaths: mergedPaths,
      verifiedFootwearPaths: discovered.verifiedPaths.length > 0
        ? discovered.verifiedPaths
        : preferredPaths,
    },
    discoveryStatus: discovered.status,
    footwearCollectionPath: mergedPaths[0] ?? null,
    footwearCollectionUrl: entry.footwearCollectionUrls?.[0] ?? null,
  };
}

function emptyResult(errors: string[] = []): CollectionAttemptResult {
  return {
    products: [],
    discoveredLinks: new Set<string>(),
    errors,
    method: "none",
  };
}

async function collectStructuredOnly(
  config: PilotSourceConfig,
): Promise<CollectionAttemptResult> {
  const collectionPaths = await resolveCollectionPaths(config);
  if (collectionPaths.length === 0) {
    return emptyResult([`No collection paths discovered for ${config.brand}`]);
  }

  const resolvedConfig: PilotSourceConfig = { ...config, collectionPaths };
  const schema = await collectSchemaOrgProducts(resolvedConfig, collectionPaths);
  if (schema.products.length > 0) {
    return { ...schema, method: "schema-org" };
  }

  const listing = await collectHtmlListingProducts(resolvedConfig, collectionPaths);
  if (listing.products.length > 0) {
    return { ...listing, method: "html-listing" };
  }

  return emptyResult([
    ...schema.errors,
    ...listing.errors,
    `Structured collection returned zero footwear products for ${config.brand}`,
  ]);
}

export async function collectBrandByCollectorType(
  entry: BrandRegistryEntry,
  options: { mode?: "legacy" | "backfill" | "incremental" | "full" } = {},
): Promise<
  CollectionAttemptResult & {
    discoveryStatus?: BrandRegistryEntry["collectionDiscoveryStatus"] | null;
    footwearCollectionPath?: string | null;
    footwearCollectionUrl?: string | null;
    hitBackfillLimit?: boolean;
    catalogFootwearCount?: number;
    pagesTraversed?: number;
    rawProductUrlsDiscovered?: number;
    duplicateCount?: number;
    paginationExhausted?: boolean;
    sourceReportedProductCount?: number | null;
    hitCollectionCrawlCap?: boolean;
    collectionsCrawled?: string[];
  }
> {
  const config = brandToPilotSourceConfig(entry);
  if (!config) {
    return emptyResult([`${entry.brand}: officialUrl/collectionUrl missing`]);
  }

  const mode = options.mode ?? config.collectMode ?? "legacy";

  if (entry.id === "bata") {
    const { collectBata } = await import("../../collector/collectBata");
    return collectBata();
  }

  if (entry.id === "bobbies") {
    const { collectBobbies } = await import("../../collector/bobbies");
    return collectBobbies(config);
  }

  if (entry.id === "unisa") {
    const { collectUnisa } = await import("../../collector/unisa");
    return collectUnisa();
  }

  if (entry.id === "vagabond-shoemakers") {
    const { collectVagabond } = await import("../../collector/vagabond");
    return collectVagabond(config);
  }

  if (entry.id === "petite-jolie") {
    const { collectPetiteJolie } = await import("../../collector/petiteJolie");
    return collectPetiteJolie();
  }

  if (entry.id === "ganni") {
    const { collectGanni } = await import("../../collector/ganni");
    return collectGanni();
  }

  if (entry.id === "manolo-blahnik") {
    const { collectManoloBlahnik } = await import("../../collector/manoloBlahnik");
    return collectManoloBlahnik();
  }

  if (entry.id === "reike-nen") {
    const { collectReikeNen } = await import("../../collector/reikeNen");
    return collectReikeNen();
  }

  if (entry.id === "essen-the-label") {
    const { collectEssen } = await import("../../collector/essen");
    const c = await collectEssen();
    return {
      method: "custom-adapter", products: c.products, errors: c.errors, collectionsCrawled: [c.root],
      discoveredLinks: new Set(c.products.map(p => p.productUrl)), sourceReportedProductCount: c.total,
      rawProductUrlsDiscovered: c.total, paginationExhausted: c.paginationExhausted,
    };
  }

  if (entry.id === "agl") {
    const { collectAglWithDetails } = await import("../../collector/agl");
    const c = await collectAglWithDetails();
    const discoveredLinks = new Set(c.products.map(product => product.productUrl));
    const complete = c.detailLabelsVerified && c.paginationExhausted && c.total > 0 &&
      c.total === c.endTotal && c.total === c.products.length && discoveredLinks.size === c.total &&
      c.errors.length === 0 && c.excluded.length === 0;
    return {
      method: "custom-adapter", products: complete ? c.products : [],
      errors: complete || c.errors.length ? c.errors : ["AGL: incomplete footwear or colour verification"],
      collectionsCrawled: [c.root], discoveredLinks, sourceReportedProductCount: c.total,
      rawProductUrlsDiscovered: c.total, paginationExhausted: c.paginationExhausted,
    };
  }

  if (entry.id === "labucq") {
    const { collectLabucq, LABUCQ_ROOT } = await import("../../collector/labucq");
    const c = await collectLabucq();
    const discoveredLinks = new Set(c.products.map(product => product.productUrl));
    const allUrls = new Set([...discoveredLinks, ...c.excluded.map(item => item.url)]);
    const complete = c.root === LABUCQ_ROOT && c.paginationExhausted && c.errors.length === 0 &&
      c.products.length > 0 && c.total === c.endTotal && c.total === allUrls.size &&
      c.total === c.products.length + c.excluded.length && c.excluded.every(item => item.reason.trim());
    if (!complete) {
      return {
        ...emptyResult(c.errors.length ? c.errors : ["LABUCQ: incomplete Shop All reconciliation"]),
        method: "custom-adapter", paginationExhausted: false, sourceReportedProductCount: null,
      };
    }
    // The mixed storefront total includes accessories. Only shoes count toward footwear coverage.
    return {
      method: "custom-adapter", products: c.products, errors: [], collectionsCrawled: [c.root],
      discoveredLinks, sourceReportedProductCount: c.products.length, rawProductUrlsDiscovered: c.total,
      excludedOutOfScopeCount: c.excluded.length, paginationExhausted: true,
    };
  }

  if (entry.id === "prada") {
    const { collectPrada, PRADA_ROOT } = await import("../../collector/prada");
    const c = await collectPrada();
    const discoveredLinks = new Set(c.products.map(product => product.productUrl));
    const complete = c.root === PRADA_ROOT && c.paginationExhausted && c.errors.length === 0 &&
      c.excluded.length === 0 && c.total > 0 && c.total === c.endTotal &&
      c.total === c.products.length && c.total === discoveredLinks.size;
    if (!complete) {
      return {
        ...emptyResult(c.errors.length ? c.errors : ["PRADA: incomplete women's footwear collection"]),
        method: "custom-adapter", paginationExhausted: false, sourceReportedProductCount: null,
      };
    }
    return {
      method: "custom-adapter", products: c.products, errors: [], collectionsCrawled: [c.root],
      discoveredLinks, sourceReportedProductCount: c.total, rawProductUrlsDiscovered: c.total,
      paginationExhausted: true,
    };
  }

  if (entry.id === "chie-mihara") {
    const { collectChieMihara } = await import("../../collector/chieMihara");
    return collectChieMihara();
  }

  if (entry.id === "miu-miu") {
    const { collectMiuMiu, MIU_ROOT } = await import("../../collector/miuMiu");
    const c = await collectMiuMiu();
    const discoveredLinks = new Set(c.products.map(product => product.productUrl));
    const complete = c.root === MIU_ROOT && c.paginationExhausted && c.errors.length === 0 &&
      c.excluded.length === 0 && c.total > 0 && c.total === c.endTotal &&
      c.total === c.products.length && c.total === discoveredLinks.size;
    if (!complete) {
      return {
        ...emptyResult(c.errors.length ? c.errors : ["MIU MIU: incomplete women's footwear collection"]),
        method: "custom-adapter", paginationExhausted: false, sourceReportedProductCount: null,
      };
    }
    return {
      method: "custom-adapter", products: c.products, errors: [], collectionsCrawled: [c.root],
      discoveredLinks, sourceReportedProductCount: c.total, rawProductUrlsDiscovered: c.total,
      paginationExhausted: true,
    };
  }

  if (entry.id === "chlo") {
    const { collectChloe, CHLOE_ROOT } = await import("../../collector/chloe");
    const c = await collectChloe();
    const discoveredLinks = new Set(c.products.map(product => product.productUrl));
    const complete = c.root === CHLOE_ROOT && c.paginationExhausted && c.errors.length === 0 &&
      c.excluded.length === 0 && c.total > 0 && c.total === c.endTotal &&
      c.total === c.products.length && c.total === discoveredLinks.size;
    if (!complete) {
      return {
        ...emptyResult(c.errors.length ? c.errors : ["CHLOÉ: incomplete women's footwear collection"]),
        method: "custom-adapter", paginationExhausted: false, sourceReportedProductCount: null,
      };
    }
    return {
      method: "custom-adapter", products: c.products, errors: [], collectionsCrawled: [c.root],
      discoveredLinks, sourceReportedProductCount: c.total, rawProductUrlsDiscovered: c.total,
      paginationExhausted: true,
    };
  }

  if (entry.id === "charlotte-stone") {
    const { collectCharlotteStone, CHARLOTTE_STONE_ROOT } = await import("../../collector/charlotteStone");
    try { const { assertCharlotteStoneRetryDue } = await import("../../collector/charlotteStoneRetry"); await assertCharlotteStoneRetryDue(process.cwd()); }
    catch (error) { return { ...emptyResult([error instanceof Error ? error.message : String(error)]), method: "custom-adapter", paginationExhausted: false, sourceReportedProductCount: null }; }
    const c = await collectCharlotteStone();
    const discoveredLinks = new Set(c.products.map(product => product.productUrl));
    const complete = c.root === CHARLOTTE_STONE_ROOT && c.paginationExhausted && c.errors.length === 0 &&
      c.excluded.length === 0 && c.total > 0 && c.total === c.endTotal &&
      c.total === c.products.length && c.total === discoveredLinks.size;
    if (!complete) {
      return {
        ...emptyResult(c.errors.length ? c.errors : ["CHARLOTTE STONE: incomplete women's footwear collection"]),
        method: "custom-adapter", paginationExhausted: false, sourceReportedProductCount: null,
      };
    }
    try {
      const { verifyCharlotteStonePdp } = await import("../../collector/charlotteStoneVerification");
      await verifyCharlotteStonePdp(c);
    } catch (error) {
      return { ...emptyResult([error instanceof Error ? error.message : String(error)]), method: "custom-adapter", paginationExhausted: false, sourceReportedProductCount: null };
    }
    return {
      method: "custom-adapter", products: c.products, errors: [], collectionsCrawled: [c.root],
      discoveredLinks, sourceReportedProductCount: c.total, rawProductUrlsDiscovered: c.total,
      paginationExhausted: true,
    };
  }

  if (entry.id === "gianvito-rossi") {
    const { collectGianvitoRossi } = await import("../../collector/gianvitoRossi");
    return collectGianvitoRossi();
  }

  if (entry.id === "aquazzura") {
    const { collectAquazzuraOfficial } = await import("../../collector/aquazzuraOfficial");
    return collectAquazzuraOfficial();
  }

  if (entry.id === "casadei" || entry.id === "jil-sander") {
    const { collectOfficialSalesforce } = await import("../../collector/salesforceCommerce/integration");
    return collectOfficialSalesforce(config);
  }

  if (entry.id === "margaux") {
    const { collectMargaux } = await import("../../collector/margaux");
    return collectMargaux(config);
  }

  if (entry.id === "jw-anderson") {
    const { collectJwAnderson } = await import("../../collector/jwAnderson");
    return collectJwAnderson(config);
  }

  if (entry.id === "hispanitas") {
    const { collectHispanitas } = await import("../../collector/hispanitas");
    return collectHispanitas();
  }

  if (entry.id === "sergio-rossi") {
    return collectSergioRossi(config);
  }

  const { officialWaveScope, collectOfficialBrandWave } = await import("../../collector/officialBrandWave");
  if (officialWaveScope(entry.id)) return collectOfficialBrandWave(config);
  if (entry.id === DRIES_BRAND_ID) {
    const collected = await collectDriesVanNoten(entry);
    return {
      ...collected,
      hitBackfillLimit: false,
    };
  }

  if (entry.id === ZARA_BRAND_ID) {
    const collected = await collectZara(entry);
    return {
      ...collected,
      hitBackfillLimit: false,
    };
  }

  const inditexLocale = parseInditexLocale(entry.notes);
  if (inditexLocale && entry.id !== ZARA_BRAND_ID && entry.id !== DRIES_BRAND_ID) {
    const collected = await collectInditexLikeBrand(entry, defaultOnboardingHttp, inditexLocale);
    return {
      ...collected,
      hitBackfillLimit: false,
    };
  }

  switch (entry.collectorType) {
    case "SHOPIFY_PUBLIC":
    case "SHOPIFY_JSON":
    case "UNKNOWN": {
      const resolved = await resolveFootwearCollectionConfig(entry, config, {
        fullCoverage: mode === "full",
      });
      if (!resolved.config) {
        return {
          ...emptyResult([
            `${entry.brand}: güvenilir footwear collection bulunamadı (${resolved.discoveryStatus ?? "NEEDS_FOOTWEAR_CONFIG"})`,
          ]),
          discoveryStatus: resolved.discoveryStatus,
          footwearCollectionPath: resolved.footwearCollectionPath,
          footwearCollectionUrl: resolved.footwearCollectionUrl,
        };
      }

      if (mode === "backfill" || mode === "incremental" || mode === "full") {
        const resolvedConfig =
          mode === "full"
            ? { ...resolved.config, collectMode: "full" as const }
            : resolved.config;
        const backfill = await collectShopifyFootwearBackfill(resolvedConfig);
        if (backfill.products.length > 0) {
          return {
            ...backfill,
            method: "shopify",
            discoveryStatus: resolved.discoveryStatus,
            footwearCollectionPath: resolved.footwearCollectionPath,
            footwearCollectionUrl: resolved.footwearCollectionUrl,
            hitBackfillLimit: backfill.hitBackfillLimit,
            catalogFootwearCount: backfill.catalogFootwearCount,
          };
        }
        const structured = await collectStructuredOnly(resolved.config);
        return {
          ...structured,
          discoveryStatus: resolved.discoveryStatus,
          footwearCollectionPath: resolved.footwearCollectionPath,
          footwearCollectionUrl: resolved.footwearCollectionUrl,
        };
      }

      const shopify = await collectShopifyCollectionProducts(resolved.config);
      if (shopify.products.length > 0) {
        return {
          ...shopify,
          method: "shopify",
          discoveryStatus: resolved.discoveryStatus,
          footwearCollectionPath: resolved.footwearCollectionPath,
          footwearCollectionUrl: resolved.footwearCollectionUrl,
        };
      }

      const structured = await collectStructuredOnly(resolved.config);
      return {
        ...structured,
        discoveryStatus: resolved.discoveryStatus,
        footwearCollectionPath: resolved.footwearCollectionPath,
        footwearCollectionUrl: resolved.footwearCollectionUrl,
      };
    }
    case "STRUCTURED_DATA":
      return collectStructuredOnly(config);
    case "CUSTOM_ADAPTER":
      return emptyResult([
        `${entry.brand}: CUSTOM_ADAPTER — otomatik collector yok`,
      ]);
    case "LINK_ONLY":
      return emptyResult([`${entry.brand}: LINK_ONLY — scrape yapılmıyor`]);
    case "UNSUPPORTED":
      return emptyResult([`${entry.brand}: UNSUPPORTED collector`]);
    default:
      return emptyResult([`${entry.brand}: bilinmeyen collectorType`]);
  }
}

export function collectorTypeLabel(type: CollectorType): string {
  return type;
}

export function resolveMethodLabel(method: CollectionMethod): string {
  return method;
}

export { resolveFootwearCollectionConfig };
