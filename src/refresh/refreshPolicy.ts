import { isTrackedModelFamilyDatasetPath } from "../modelFamily/dataset";
import type { ModelFamily, RawAnalyzedProduct } from "../modelFamily/types";
import { retainModelFamilyArchive } from "../modelFamily/refreshIdentity";
import type { BrandRegistryEntry } from "../registry/types/brand";
import {
  brandToPilotSourceConfig,
  getCollectableBrands,
} from "../registry/collection/brandToCollector";
import {
  browsableMarketplaces,
  type MarketplaceRegistryEntry,
} from "../registry/data/marketplaces";
import type { CollectionReport, PilotProduct, SourceCollectionReport } from "../collector/types";
import { globalDedupe } from "../collector/dedupe";
import { mergeProductCatalog, normalizeProductUrl } from "../collector/mergeProducts";

/**
 * Cloud daily refresh sequence. Local text analysis is required for Model Families.
 * OpenAI / Vision / Radar / taxonomy-vision are intentionally excluded.
 *
 * Model Families persist as `data/multibrand/model-families/` shards.
 * Do not stage or commit `data/multibrand/model-families.json`.
 * Do not introduce Git LFS in this pipeline.
 */
export const CLOUD_REFRESH_STEPS = [
  "collect-active-brands",
  "collect-active-marketplaces",
  "refresh-source-memberships",
  "local-analyze",
  "rebuild-model-families",
  "regenerate-coverage-reports",
] as const;

export const CLOUD_REFRESH_EXCLUDED_WORKFLOWS = [
  "openai",
  "openai-vision",
  "taxonomy-vision",
  "radar",
] as const;

export const CLOUD_REFRESH_CORE_DATA_PATHS = [
  "data/multibrand/products.json",
  "data/multibrand/analyzed-products.json",
  "data/multibrand/product-image-galleries.json",
] as const;

export const CLOUD_REFRESH_MODEL_FAMILY_DIR = "data/multibrand/model-families";

// The cycle copies these into its per-lane audit directory. The tracked
// collection-report.json, by contrast, retains evidence across lanes.
export const CLOUD_REFRESH_AUDIT_PATHS = [
  "logs/cloud-refresh-report.json",
  "logs/cloud-collection-report.json",
] as const;

export function preserveUnrefreshedModelFamilies(
  rebuilt: readonly ModelFamily[],
  prior: readonly ModelFamily[],
  refreshedBrands: ReadonlySet<string>,
  products: readonly RawAnalyzedProduct[] = [],
): ModelFamily[] {
  // Successful collection also retains absent research models and stable IDs.
  // NEW exits are established by source membership, never by archive deletion.
  void refreshedBrands;
  return retainModelFamilyArchive(rebuilt, prior, products);
}

export const CLOUD_REFRESH_TRACKED_DATA_PATHS = [
  "data/multibrand/products.json",
  "data/multibrand/collection-report.json",
  "data/multibrand/collect-state.json",
  "data/multibrand/analyzed-products.json",
  "data/multibrand/market-analysis.json",
  "data/multibrand/model-family-report.json",
  "data/multibrand/dries-coverage.json",
  "data/multibrand/level-shoes-coverage.json",
  "data/multibrand/the-webster-coverage.json",
  "data/multibrand/product-image-galleries.json",
  "data/registry/source-coverage-report.json",
  "data/registry/source-category-coverage-report.json",
  "data/registry/product-image-coverage-report.json",
  "data/registry/visual-other-audit.json",
  "data/registry/new-arrivals-probe-report.json",
] as const;

const BLOCKED_STAGE_PREFIXES = [
  "public/data/catalog/",
  "dist/",
  "node_modules/",
  "logs/",
] as const;

const BLOCKED_STAGE_FILES = new Set([".env", ".env.local"]);

export type CloudSourceStatus = "success" | "partial" | "failed" | "skipped";

export interface CloudSourceOutcome {
  id: string;
  name: string;
  kind: "brand" | "marketplace" | "membership";
  status: CloudSourceStatus;
  coverageStatus?: "FULL" | "PARTIAL" | "FAILED" | "NEEDS_PROBE";
  parsedProducts: number;
  errors: string[];
}

export interface CloudRefreshSummary {
  startedAt: string;
  finishedAt: string;
  brandCount: number;
  marketplaceCount: number;
  modelFamilyCount: number;
  successfulSources: string[];
  partialSources: string[];
  failedSources: string[];
  skippedSources: string[];
  dataChanged?: boolean;
  testsPassed?: boolean | null;
  productionBuildPassed?: boolean | null;
  commitCreated?: boolean | null;
}

export interface CloudRefreshPlan {
  steps: typeof CLOUD_REFRESH_STEPS;
  excludedWorkflows: typeof CLOUD_REFRESH_EXCLUDED_WORKFLOWS;
  brands: BrandRegistryEntry[];
  marketplaces: MarketplaceRegistryEntry[];
  membershipBrands: BrandRegistryEntry[];
}

const BRAND_AUTOMATION_DISCOVERY_SOURCES = new Set(["wave50", "brand-automation"]);

export function isBrandAutomationOwned(entry: BrandRegistryEntry): boolean {
  return entry.discoverySources.some((source) =>
    BRAND_AUTOMATION_DISCOVERY_SOURCES.has(source.trim().toLowerCase()),
  );
}

/** Official catalogs with their own last-good lane. The generic cloud crawl must not rebuild them. */
export const DEDICATED_OFFICIAL_REFRESH_IDS: ReadonlySet<string> = new Set([
  "aquazzura", "reike-nen", "gianvito-rossi", "essen-the-label", "agl", "labucq", "prada", "miu-miu", "chie-mihara", "chlo", "charlotte-stone",
]);

export function getCloudRefreshBrands(
  entries: readonly BrandRegistryEntry[],
): BrandRegistryEntry[] {
  return getCollectableBrands(entries).filter((entry) =>
    !isBrandAutomationOwned(entry) && !DEDICATED_OFFICIAL_REFRESH_IDS.has(entry.id),
  );
}

export function getCloudRefreshMarketplaces(
  entries: readonly MarketplaceRegistryEntry[] = browsableMarketplaces(),
): MarketplaceRegistryEntry[] {
  return entries.filter(
    (entry) =>
      entry.isActive &&
      (entry.discoveryStatus === "ACTIVE" || entry.discoveryStatus === "PARTIAL"),
  );
}

export function getMembershipRefreshBrands(
  entries: readonly BrandRegistryEntry[],
): BrandRegistryEntry[] {
  return getCloudRefreshBrands(entries).filter((entry) => {
    if (entry.collectorType !== "SHOPIFY_PUBLIC" && entry.collectorType !== "SHOPIFY_JSON") {
      return false;
    }
    return brandToPilotSourceConfig(entry) !== null;
  });
}

export function buildCloudRefreshPlan(input: {
  brands: readonly BrandRegistryEntry[];
  marketplaces?: readonly MarketplaceRegistryEntry[];
  includeMarketplaces?: boolean;
  onlyBrandIds?: readonly string[];
}): CloudRefreshPlan {
  const eligible = getCloudRefreshBrands(input.brands);
  const only = input.onlyBrandIds;
  const brands = only === undefined ? eligible : eligible.filter((brand) => only.includes(brand.id));
  if (only !== undefined && (!only.length || brands.length !== only.length)) {
    throw new Error("Expected a non-empty list of distinct active cloud brand IDs");
  }
  const marketplaces = only !== undefined || input.includeMarketplaces === false
    ? []
    : getCloudRefreshMarketplaces(input.marketplaces ?? browsableMarketplaces());
  return {
    steps: CLOUD_REFRESH_STEPS,
    excludedWorkflows: CLOUD_REFRESH_EXCLUDED_WORKFLOWS,
    brands,
    marketplaces,
    membershipBrands: getMembershipRefreshBrands(brands),
  };
}

export interface CloudCollectionSource extends SourceCollectionReport {
  brandId?: string;
  /** Latest attempted check, including an unsuccessful or partial collection. */
  checkedAt?: string;
  /** Last successful, uncapped, nonempty collection after membership checks.
   * Preserved on later failures. Never evidence of NEW or full coverage. */
  verifiedAt?: string;
}

export interface CloudCollectionReport extends CollectionReport {
  sources: CloudCollectionSource[];
}

export function isVerifiedCloudCollection(source: SourceCollectionReport): boolean {
  return source.status === "success" && source.parsedProducts > 0 && !source.errors.length &&
    !source.hitLegacyCap && !source.hitCollectionCrawlCap && source.paginationExhausted !== false;
}

/** Keep each source's own time. An old aggregate timestamp proves no individual success. */
export function mergeCloudCollectionReports(
  previous: CloudCollectionReport | null,
  current: CollectionReport,
  brands: readonly BrandRegistryEntry[],
): { latest: CloudCollectionReport; merged: CloudCollectionReport } {
  const key = (name: string) => name.trim().toUpperCase();
  const brandIds = new Map(brands.map(brand => [key(brand.brand), brand.id]));
  const rows = new Map((previous?.sources ?? []).map(source => [key(source.source), source]));
  const fresh = current.sources.map((source): CloudCollectionSource => {
    const name = key(source.source);
    const prior = rows.get(name);
    const brandId = brandIds.get(name);
    const checkedAt = current.runFinishedAt;
    if (prior?.checkedAt && Date.parse(prior.checkedAt) > Date.parse(checkedAt)) {
      throw new Error(`Stale cloud collection for ${name}`);
    }
    const verifiedAt = brandId && isVerifiedCloudCollection(source)
      ? checkedAt
      : brandId && prior?.brandId === brandId ? prior.verifiedAt : undefined;
    const row = { ...source, brandId, checkedAt, verifiedAt };
    rows.set(name, row);
    return row;
  });
  function report(sources: CloudCollectionSource[]): CloudCollectionReport {
    return {
      ...current,
      sources,
      failedBrands: sources.filter(source => source.status === "failed").map(source => source.source),
      successfulBrands: sources.filter(source => source.status === "success").map(source => source.source),
    };
  }
  return { latest: report(fresh), merged: report([...rows.values()]) };
}

/** Apply only the selected sources' verified rows to the latest on-disk
 * archive. A conflicting URL may never transfer between sources. */
export function retainScopedCloudProducts(
  previous: readonly PilotProduct[],
  candidate: readonly PilotProduct[],
  acceptedIds: ReadonlySet<string>,
): PilotProduct[] {
  const incoming = new Map(candidate.filter(product => acceptedIds.has(product.source))
    .map(product => [normalizeProductUrl(product.productUrl), product]));
  const retained = previous.map(product => {
    const key = normalizeProductUrl(product.productUrl);
    const update = incoming.get(key);
    incoming.delete(key);
    return update?.source === product.source ? update : product;
  });
  return [...retained, ...incoming.values()];
}

export function normalizeRepoPath(path: string): string {
  return path.replaceAll("\\", "/").replace(/^\.\//, "");
}

export function isDatedHistorySnapshotPath(path: string): boolean {
  const normalized = normalizeRepoPath(path);
  return /^data\/history\/[^/]+\//.test(normalized);
}

export function isCloudRefreshCoreDataPath(path: string): boolean {
  const normalized = normalizeRepoPath(path);
  if (isTrackedModelFamilyDatasetPath(normalized)) return true;
  return (CLOUD_REFRESH_CORE_DATA_PATHS as readonly string[]).includes(normalized);
}

export function shouldStageCloudRefreshPath(path: string): boolean {
  const normalized = normalizeRepoPath(path);
  if (!normalized) return false;
  if (normalized === "data/multibrand/model-families.json") return false;
  if (BLOCKED_STAGE_FILES.has(normalized.split("/").pop() ?? "")) return false;
  if (normalized.startsWith(".env")) return false;
  if (BLOCKED_STAGE_PREFIXES.some((prefix) => normalized.startsWith(prefix))) return false;
  if (normalized.endsWith(".log")) return false;
  if (normalized.includes("/products.pre-")) return false;
  if (isDatedHistorySnapshotPath(normalized)) return false;
  if (normalized.startsWith("data/history/") && normalized !== "data/history/latest-change-report.json") {
    return false;
  }
  if (isTrackedModelFamilyDatasetPath(normalized)) return true;
  return (CLOUD_REFRESH_TRACKED_DATA_PATHS as readonly string[]).includes(normalized);
}

export function coverageToSourceStatus(
  coverage: "FULL" | "PARTIAL" | "FAILED" | "NEEDS_PROBE" | string,
  parsedProducts: number,
): CloudSourceStatus {
  if (coverage === "NEEDS_PROBE" || coverage === "NEEDS_CUSTOM_ADAPTER") return "skipped";
  if (coverage === "FAILED" || parsedProducts === 0) return "failed";
  if (coverage === "PARTIAL") return "partial";
  if (coverage === "FULL") return "success";
  if (parsedProducts > 0) return "partial";
  return "failed";
}

export function marketplacePublishStatus(status: CloudSourceStatus): CloudSourceStatus {
  return status === "partial" ? "failed" : status;
}

export function mergeIncomingSourceIntoCatalog(input: {
  existing: readonly PilotProduct[];
  incoming: readonly PilotProduct[];
  status: CloudSourceStatus;
}): PilotProduct[] {
  if (input.status === "failed" || input.status === "skipped") {
    return [...input.existing];
  }
  return globalDedupe(mergeProductCatalog(input.existing, input.incoming));
}

export function summarizeSourceOutcomes(
  outcomes: readonly CloudSourceOutcome[],
): Pick<
  CloudRefreshSummary,
  "successfulSources" | "partialSources" | "failedSources" | "skippedSources"
> {
  const collection = outcomes.filter(
    (item) => item.kind === "brand" || item.kind === "marketplace",
  );
  return {
    successfulSources: collection
      .filter((item) => item.status === "success")
      .map((item) => item.name),
    partialSources: collection
      .filter((item) => item.status === "partial")
      .map((item) => item.name),
    failedSources: collection
      .filter((item) => item.status === "failed")
      .map((item) => item.name),
    skippedSources: collection
      .filter((item) => item.status === "skipped")
      .map((item) => item.name),
  };
}

export function renderCloudRefreshMarkdown(summary: CloudRefreshSummary): string {
  const lines = [
    "## CAPONE cloud daily refresh",
    "",
    `- Start: ${summary.startedAt}`,
    `- End: ${summary.finishedAt}`,
    `- Successful sources: ${summary.successfulSources.length ? summary.successfulSources.join(", ") : "(none)"}`,
    `- Partial sources: ${summary.partialSources.length ? summary.partialSources.join(", ") : "(none)"}`,
    `- Failed sources: ${summary.failedSources.length ? summary.failedSources.join(", ") : "(none)"}`,
    `- Brand count: ${summary.brandCount}`,
    `- Marketplace count: ${summary.marketplaceCount}`,
    `- Model Family count: ${summary.modelFamilyCount}`,
    `- Data changed: ${formatGate(summary.dataChanged)}`,
    `- Tests passed: ${formatGate(summary.testsPassed)}`,
    `- Production build passed: ${formatGate(summary.productionBuildPassed)}`,
    `- Commit/push created: ${formatGate(summary.commitCreated)}`,
    "",
  ];
  return lines.join("\n");
}

function formatGate(value: boolean | null | undefined): string {
  if (value === true) return "yes";
  if (value === false) return "no";
  return "pending";
}
